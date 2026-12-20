use rusqlite::Connection;
use std::path::PathBuf;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            get_link_preview_state,
            fetch_relay_models,
            request_relay_chat
        ])
        .setup(|app| {
            // 从源头关闭 WKWebView 的链接预览（Live Text 快速操作）。
            // 只读诊断发现 WKWebView 上唯一的 gesture recognizer 是
            // NSImmediateActionGestureRecognizer；setEnabled(false) 会被 WebKit
            // 的 _cancelImmediateAction 重新打开，因此改用公开 API
            // setAllowsLinkPreview(false)，让 WebKit 不再挂载该 recognizer。
            #[cfg(target_os = "macos")]
            disable_link_preview_at_setup(app);

            // 启动时直接在 Rust 端跑 migration，避免 webview 侧的
            // tauri-plugin-sql proxy 在某些环境下不可靠的问题。
            // db 文件放在 app data dir 下，与 tauri-plugin-sql 默认位置一致。
            if let Ok(dir) = app.path().app_data_dir() {
                let db_path = dir.join("app.db");
                if let Err(e) = run_migration_at(&db_path) {
                    eprintln!("[tongqu_lib] migration failed: {e:?}");
                } else {
                    eprintln!("[tongqu_lib] migration OK at {}", db_path.display());
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[derive(serde::Serialize)]
struct RelayModelsHttpResponse {
    status: u16,
    body: String,
}

/// Fetch the OpenAI-compatible model catalog outside the WebView so relay
/// servers do not need to enable browser CORS for a desktop application.
#[tauri::command]
async fn fetch_relay_models(
    endpoint: String,
    api_key: String,
) -> Result<RelayModelsHttpResponse, String> {
    let url = reqwest::Url::parse(&endpoint).map_err(|_| "模型接口地址无效".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("模型接口地址必须使用 http 或 https".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| "无法初始化桌面端网络请求".to_string())?;
    let mut request = client.get(url).header(reqwest::header::ACCEPT, "application/json");
    if !api_key.trim().is_empty() {
        request = request.bearer_auth(api_key.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|_| "无法连接模型列表，请检查中转站地址与网络".to_string())?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|_| "无法读取中转站响应内容".to_string())?;
    Ok(RelayModelsHttpResponse { status, body })
}

/// Run OpenAI-compatible relay chat requests outside the WebView to avoid
/// desktop CORS failures. The selected model and messages are passed unchanged.
#[tauri::command]
async fn request_relay_chat(
    endpoint: String,
    api_key: String,
    request_body: serde_json::Value,
) -> Result<RelayModelsHttpResponse, String> {
    let url = reqwest::Url::parse(&endpoint).map_err(|_| "模型接口地址无效".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("模型接口地址必须使用 http 或 https".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| "无法初始化桌面端网络请求".to_string())?;
    let mut request = client
        .post(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .json(&request_body);
    if !api_key.trim().is_empty() {
        request = request.bearer_auth(api_key.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("无法连接中转站：{error}"))?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|_| "无法读取中转站响应内容".to_string())?;
    Ok(RelayModelsHttpResponse { status, body })
}

/// 在 setup 阶段通过 with_webview 关闭 WKWebView 的链接预览。
///
/// Tauri 在 `RuntimeRunEvent::Ready` 时才调用 setup，此时窗口与 webview 已由
/// config 创建完成；with_webview 会把闭包作为消息投递到事件循环并在主线程执行。
#[cfg(target_os = "macos")]
fn disable_link_preview_at_setup(app: &tauri::App) {
    use tauri::Manager;

    let Some(window) = app.get_webview_window("main") else {
        eprintln!("[link_preview] 未找到 main 窗口，跳过");
        return;
    };

    let result = window.with_webview(|webview| unsafe {
        let wk_webview: &objc2_web_kit::WKWebView = &*webview.inner().cast();
        let before = wk_webview.allowsLinkPreview();
        // 公开 API：从源头禁止 Live Text 快速操作手势。
        wk_webview.setAllowsLinkPreview(false);
        let after = wk_webview.allowsLinkPreview();
        let count = wk_webview.gestureRecognizers().count();
        eprintln!(
            "[link_preview] allowsLinkPreview: {} -> {}, recognizers={}",
            before, after, count
        );

        // 关键盲区：`recognizers=0` 只是 WKWebView 自己这一层。
        // WKContentView 是它的子视图，挂着自己独立的一套 recognizer
        // （文本选择 / 长按 / immediate action 都在那一层），从未被枚举过。
        // 这里把整棵视图树逐层打出来，供「按住不动 80% 卡」的归因使用。
        let lines = describe_interaction_state(wk_webview, true);
        for line in &lines {
            if line.contains("[LONGPRESS-CANDIDATE]") {
                eprintln!("[LONGPRESS-CANDIDATE] {line}");
            } else {
                eprintln!("[gesturerec] {line}");
            }
        }
    });
    if let Err(error) = result {
        eprintln!("[link_preview] with_webview 投递失败: {error:?}");
    }

    // 关键：setup 阶段页面尚未完成加载，WKContentView 还没被 WebKit 创建
    // （上面的视图树里只有 WryWebView + WKFlippedView）。
    // WKContentView 是懒创建的，它才是挂「长按 / 文本选择 / immediate action」
    // recognizer 的那一层。这里延后 4 秒再枚举一次，等页面加载完。
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        let Some(window) = handle.get_webview_window("main") else {
            eprintln!("[gesturerec:delayed] 未找到 main 窗口，跳过");
            return;
        };
        let result = window.with_webview(|webview| unsafe {
            let wk_webview: &objc2_web_kit::WKWebView = &*webview.inner().cast();
            let lines = describe_interaction_state(wk_webview, false);
            for line in &lines {
                if line.contains("[LONGPRESS-CANDIDATE]") {
                    eprintln!("[LONGPRESS-CANDIDATE:delayed] {line}");
                } else {
                    eprintln!("[gesturerec:delayed] {line}");
                }
            }
        });
        if let Err(error) = result {
            eprintln!("[gesturerec:delayed] with_webview 投递失败: {error:?}");
        }
    });
}

/// 把任意 Objective-C 对象的运行期类名取出来（等价于 `class_getName`）。
#[cfg(target_os = "macos")]
fn objc_class_name(obj: &objc2::runtime::AnyObject) -> String {
    obj.class().name().to_string_lossy().into_owned()
}

/// 把具体类引用降级成 `&AnyObject`。
///
/// objc2 的 `extern_class!` 类型都是单字段 `#[repr(C)]` 包装（首字段即父类，
/// 一路收敛到 `AnyObject` 的 isa 指针），所以裸指针转换与 `AsRef` 等价，
/// 但不需要为每个类写死泛型参数。
#[cfg(target_os = "macos")]
fn as_any<T: objc2::Message>(obj: &T) -> &objc2::runtime::AnyObject {
    // SAFETY: 见上；这些类型都是 repr(C) 单字段包装，布局首地址即对象地址。
    unsafe { &*(obj as *const T as *const objc2::runtime::AnyObject) }
}

/// 该对象（其实例方法）是否响应某个 selector —— 读私有/未导出属性前必须先问。
#[cfg(target_os = "macos")]
fn responds(obj: &objc2::runtime::AnyObject, sel_name: &std::ffi::CStr) -> bool {
    obj.class()
        .responds_to(objc2::runtime::Sel::register(sel_name))
}

/// 判断某个 recognizer 的类名是否属于「长按 / 文本选择」嫌疑名单。
#[cfg(target_os = "macos")]
fn is_longpress_candidate(class_name: &str) -> bool {
    const HINTS: [&str; 7] = [
        "Press",
        "ImmediateAction",
        "TextSelection",
        "TextInteraction",
        "ForceTouch",
        "ContextMenu",
        "LongPress",
    ];
    HINTS.iter().any(|hint| class_name.contains(hint))
}

/// 描述单个 gesture recognizer 的关键状态。
///
/// 只读、绝不修改：`state` / `buttonMask` / `delaysPrimaryMouseButtonEvents`
/// 在 objc2 绑定里没有导出 getter（`state` 甚至只有 setter），
/// 所以这里用 `msg_send!` 直接发消息 —— 全部先经 `responds` 判定，
/// 读不到就写 "n/a"，不猜、不编造。
#[cfg(target_os = "macos")]
fn describe_recognizer(rec: &objc2::runtime::AnyObject) -> String {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;

    let class_name = objc_class_name(rec);

    // isEnabled 在所有 NSGestureRecognizer 上都有。
    let enabled: bool = unsafe { msg_send![rec, isEnabled] };

    // state: 0 Possible / 1 Began / 2 Changed / 3 Ended / 4 Cancelled / 5 Failed
    let state_text = if responds(rec, c"state") {
        let state: objc2::ffi::NSInteger = unsafe { msg_send![rec, state] };
        match state {
            0 => "Possible",
            1 => "Began",
            2 => "Changed",
            3 => "Ended",
            4 => "Cancelled",
            5 => "Failed",
            _ => "Unknown",
        }
        .to_string()
    } else {
        "n/a".to_string()
    };

    // allowedTouchTypes: 位掩码，bit0=Direct(触屏) / bit1=Indirect(触控板)
    let touch_text = if responds(rec, c"allowedTouchTypes") {
        let mask: objc2::ffi::NSUInteger = unsafe { msg_send![rec, allowedTouchTypes] };
        format!("0b{mask:b}")
    } else {
        "n/a".to_string()
    };

    // allowedPressTypes: NSArray<NSNumber*>。这里只打印原始整数，
    // 不臆断语义（AppKit 未公开这套枚举的稳定语义）。
    let press_text = if responds(rec, c"allowedPressTypes") {
        let array: *mut AnyObject = unsafe { msg_send![rec, allowedPressTypes] };
        if array.is_null() {
            "nil".to_string()
        } else {
            // SAFETY: AppKit 保证该 selector 在响应时返回 NSArray 或 nil。
            let array = unsafe { &*array };
            let count: objc2::ffi::NSUInteger = unsafe { msg_send![array, count] };
            let mut values: Vec<String> = Vec::with_capacity(count);
            for index in 0..count {
                let item: *mut AnyObject =
                    unsafe { msg_send![array, objectAtIndex: index] };
                if item.is_null() {
                    values.push("nil".to_string());
                    continue;
                }
                // SAFETY: NSArray 元素在这里恒为 NSNumber。
                let item = unsafe { &*item };
                if responds(item, c"integerValue") {
                    let value: objc2::ffi::NSInteger =
                        unsafe { msg_send![item, integerValue] };
                    values.push(value.to_string());
                } else {
                    values.push("?".to_string());
                }
            }
            format!("[{}]", values.join(","))
        }
    } else {
        "n/a".to_string()
    };

    // NSPressGestureRecognizer 的触发阈值：长按多少秒才 Began。
    let press_duration_text = if responds(rec, c"minimumPressDuration") {
        let seconds: f64 = unsafe { msg_send![rec, minimumPressDuration] };
        format!("{seconds:.2}s")
    } else {
        "n/a".to_string()
    };

    // 是否延后主键鼠标事件下发 —— 这是「mousedown 后 1~17ms 才派发」的直接嫌疑。
    let delays_text = if responds(rec, c"delaysPrimaryMouseButtonEvents") {
        let delays: bool = unsafe { msg_send![rec, delaysPrimaryMouseButtonEvents] };
        delays.to_string()
    } else {
        "n/a".to_string()
    };

    let candidate = if is_longpress_candidate(&class_name) {
        " [LONGPRESS-CANDIDATE]"
    } else {
        ""
    };

    format!(
        "{class_name} enabled={enabled} state={state_text} touch={touch_text} \
         press={press_text} pressDur={press_duration_text} delaysPrimary={delays_text}{candidate}"
    )
}

/// 递归枚举视图树的 recognizer（深度上限 5，避免刷屏）。
#[cfg(target_os = "macos")]
fn dump_view_recognizers(
    view: &objc2_app_kit::NSView,
    depth: usize,
    out: &mut Vec<String>,
) {
    const MAX_DEPTH: usize = 5;
    if depth > MAX_DEPTH {
        return;
    }
    let indent = "  ".repeat(depth);
    let view_class = objc_class_name(as_any(view));
    let tag = if view_class.contains("WKContent") {
        " [WKCONTENT]"
    } else {
        ""
    };

    let recognizers = view.gestureRecognizers();
    let recognizer_count = recognizers.count();
    out.push(format!(
        "{indent}view {view_class}{tag} subviews={} recognizers={recognizer_count}",
        view.subviews().count()
    ));
    for index in 0..recognizer_count {
        let recognizer = recognizers.objectAtIndex(index);
        // Retained<T> -> &T 后再降级成 &AnyObject（NSGestureRecognizer 是具体类）。
        out.push(format!(
            "{indent}  - {}",
            describe_recognizer(as_any(&*recognizer))
        ));
    }

    let subviews = view.subviews();
    for index in 0..subviews.count() {
        let subview = subviews.objectAtIndex(index);
        dump_view_recognizers(&subview, depth + 1, out);
    }
}

/// 探测 WKContentView 到底存不存在、挂在哪。
///
/// 这是本轮的核心盲区：`recognizers=0` 只说明 WKWebView 自身没有 recognizer，
/// 而 WKContentView 是真正承载「长按 / 文本选择 / immediate action」的视图。
/// 若它能被找到，就继续枚举它自己的 recognizer；找不到就如实记录。
///
/// 注意：macOS 15 + wry 0.55 实测 `WKWebView.subviews` 只有一层
/// `WKFlippedView(subviews=0)`，WKContentView 不在这一支上 —— 它挂在
/// WKWebView 的父视图（wry 的 WryWebView）之下的另一支。
/// 所以这里从 WKWebView 的 `superview` 往上走，再从那一层递归整棵子树。
#[cfg(target_os = "macos")]
fn probe_content_view(wk_webview: &objc2_web_kit::WKWebView, out: &mut Vec<String>) {
    // 往上找到带多个子视图的祖先（wry 的容器），从那里递归才能覆盖整棵窗口树。
    let mut cursor: Option<objc2::rc::Retained<objc2_app_kit::NSView>> =
        unsafe { wk_webview.superview() };
    let mut hops = 0usize;
    while let Some(view) = cursor.as_deref() {
        hops += 1;
        if hops > 6 {
            break;
        }
        let subview_count = view.subviews().count();
        if subview_count > 1 {
            out.push(format!(
                "—— 从祖先视图（上溯 {hops} 层，subviews={subview_count}）递归整棵树 ——"
            ));
            let before = out.len();
            dump_view_recognizers(view, 0, out);

            let mut content_hits = 0usize;
            let mut recognizer_total = 0usize;
            for line in &out[before..] {
                if line.contains("WKContent") {
                    content_hits += 1;
                }
                if let Some(rest) = line.split("recognizers=").nth(1) {
                    if let Some(num) = rest.split_whitespace().next() {
                        recognizer_total += num.parse::<usize>().unwrap_or(0);
                    }
                }
            }
            out.push(format!(
                "视图树汇总：WKContent 视图 {content_hits} 个，recognizer 合计 {recognizer_total} 个"
            ));
            return;
        }
        // SAFETY: superview 是 weak，Retained 会 retain；此处仅用于遍历。
        cursor = unsafe { view.superview() };
    }
    out.push("contentView 探测：上溯不到带兄弟视图的祖先，跳过".to_string());
}

/// 当前 NSTextInputContext 的 client 是谁 —— 长按时若 IMK 介入，这里会露出线索。
#[cfg(target_os = "macos")]
fn probe_text_input_context(out: &mut Vec<String>) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;

    let Some(marker) = objc2::MainThreadMarker::new() else {
        out.push("NSTextInputContext=非主线程，跳过".to_string());
        return;
    };
    match objc2_app_kit::NSTextInputContext::currentInputContext(marker) {
        Some(context) => {
            let client: *mut AnyObject = unsafe { msg_send![&*context, client] };
            let client_name = if client.is_null() {
                "nil".to_string()
            } else {
                // SAFETY: 非空即有效对象，只读类名。
                objc_class_name(unsafe { &*client })
            };
            out.push(format!("NSTextInputContext.client={client_name}"));
        }
        None => out.push("NSTextInputContext=无当前上下文".to_string()),
    }
}

/// 汇总 webview 的全部交互相关状态，供启动日志与自检命令共用。
///
/// `include_event`：是否读取 `NSApp.currentEvent`。
/// ⚠️ 只在 setup 阶段（事件循环尚未开始派发）传 true；
/// 延迟复查时传 false —— 此时主线程正处于派发过程中，
/// `currentEvent()` 取到的 NSEvent 会被 AppKit 在返回后立即回收，
/// objc2 的 `Retained` 再 retain 它就会触发 ObjC 异常，
/// 而 Rust 无法跨 FFI 捕获 → `fatal runtime error: Rust cannot catch foreign exceptions`。
/// （本轮实测踩到，延迟复查因此整段 abort。）
#[cfg(target_os = "macos")]
fn describe_interaction_state(
    wk_webview: &objc2_web_kit::WKWebView,
    include_event: bool,
) -> Vec<String> {
    use objc2::msg_send;

    let mut out: Vec<String> = Vec::new();

    // 1) WKWebView 自身
    out.push(format!(
        "WKWebView recognizers={}",
        wk_webview.gestureRecognizers().count()
    ));

    // 1b) 页面加载状态 —— 用于证明「视图树为空」不是因为页面还没起来。
    //     如果 isLoading=true 或 URL 为空，那么「找不到 WKContentView」这个
    //     结论就不成立，必须先排除。
    let page_url = unsafe { wk_webview.URL() }
        .and_then(|url| url.absoluteString())
        .map(|text| text.to_string())
        .unwrap_or_else(|| "nil".to_string());
    let page_title = unsafe { wk_webview.title() }
        .map(|title| title.to_string())
        .unwrap_or_else(|| "nil".to_string());
    out.push(format!(
        "页面状态 isLoading={} progress={:.2} URL={} title={}",
        unsafe { wk_webview.isLoading() },
        unsafe { wk_webview.estimatedProgress() },
        page_url,
        page_title
    ));

    // 2) configuration / preferences 上与长按、文本交互相关的开关
    let configuration = unsafe { wk_webview.configuration() };
    let preferences = unsafe { configuration.preferences() };

    let text_interaction = if responds(as_any(&*preferences), c"isTextInteractionEnabled") {
        // SAFETY: 上面刚确认该 selector 可用。
        unsafe { preferences.isTextInteractionEnabled() }.to_string()
    } else {
        "n/a".to_string()
    };
    out.push(format!("preferences.isTextInteractionEnabled={text_interaction}"));

    let inspectable = if responds(as_any(wk_webview), c"isInspectable") {
        unsafe { wk_webview.isInspectable() }.to_string()
    } else {
        "n/a".to_string()
    };
    let back_forward = if responds(as_any(wk_webview), c"allowsBackForwardNavigationGestures") {
        unsafe { wk_webview.allowsBackForwardNavigationGestures() }.to_string()
    } else {
        "n/a".to_string()
    };
    out.push(format!(
        "allowsBackForwardNavigationGestures={back_forward} isInspectable={inspectable}"
    ));

    // dataDetectorTypes 是 WKWebView 的私有/非公开属性，
    // objc2-web-kit 0.3.2 只导出了 WKDataDetectorTypes 常量、没有 getter。
    // 有就读，没有就如实写 n/a —— 不硬编造。
    let data_detector = if responds(as_any(wk_webview), c"_dataDetectorTypes") {
        let mask: objc2::ffi::NSUInteger = unsafe { msg_send![wk_webview, _dataDetectorTypes] };
        format!("0b{mask:b}")
    } else if responds(as_any(wk_webview), c"dataDetectorTypes") {
        let mask: objc2::ffi::NSUInteger = unsafe { msg_send![wk_webview, dataDetectorTypes] };
        format!("0b{mask:b}")
    } else {
        "n/a".to_string()
    };
    out.push(format!("dataDetectorTypes={data_detector}"));

    // 3) WKWebView 自身的视图树（通常只有 WKFlippedView）
    dump_view_recognizers(wk_webview, 0, &mut out);

    // 3b) 从 NSWindow.contentView 递归整棵窗口视图树 —— WKContentView 在这里
    probe_content_view(wk_webview, &mut out);

    // 3c) 文本输入上下文
    probe_text_input_context(&mut out);

    // 4) 当前正在处理的 NSEvent（setup 阶段通常为 nil）。
    //    只在 include_event=true 时读，理由见函数文档。
    if include_event {
        let event_line = read_current_event();
        out.push(event_line);
    } else {
        out.push("NSApp.currentEvent=跳过（延迟复查阶段读取会抛 ObjC 异常）".to_string());
    }

    out
}

/// 读取 `NSApp.currentEvent` 的简要描述。
///
/// 单独成函数是为了把「可能抛异常的系统调用」隔离在一个小栈帧里，
/// 便于定位问题；任何一步失败都退化成一行文本，不让诊断本身拖垮应用。
#[cfg(target_os = "macos")]
fn read_current_event() -> String {
    let Some(marker) = objc2::MainThreadMarker::new() else {
        return "NSApp.currentEvent=非主线程，跳过".to_string();
    };
    let app = objc2_app_kit::NSApplication::sharedApplication(marker);
    match app.currentEvent() {
        Some(event) => {
            let kind = event.r#type();
            format!(
                "NSApp.currentEvent type={:?} pressure={:.3}",
                kind,
                event.pressure()
            )
        }
        None => "NSApp.currentEvent=nil".to_string(),
    }
}

/// 只读自检：返回 allowsLinkPreview 当前值与 WKWebView 上的 recognizer 数量。
#[cfg(target_os = "macos")]
#[tauri::command]
fn get_link_preview_state(app: tauri::AppHandle) -> String {
    use tauri::Manager;

    let Some(window) = app.get_webview_window("main") else {
        return "main 窗口不存在".to_string();
    };

    // with_webview 的结果通过同步通道回传，避免异步竞态。
    let (tx, rx) = std::sync::mpsc::channel();
    let result = window.with_webview(move |webview| unsafe {
        let wk_webview: &objc2_web_kit::WKWebView = &*webview.inner().cast();
        let mut lines = vec![format!(
            "allowsLinkPreview={}, recognizers={}",
            wk_webview.allowsLinkPreview(),
            wk_webview.gestureRecognizers().count()
        )];
        // 复用 setup 阶段的同一份枚举逻辑，便于随时比对「启动后是否被 WebKit 重建」。
        lines.extend(describe_interaction_state(wk_webview, false));
        let _ = tx.send(lines.join("\n"));
    });
    if let Err(error) = result {
        return format!("with_webview 投递失败: {error:?}");
    }
    rx.recv()
        .unwrap_or_else(|_| "读取超时".to_string())
}

/// 非 macOS 平台的空实现。
#[cfg(not(target_os = "macos"))]
#[tauri::command]
fn get_link_preview_state() -> String {
    "仅在 macOS 上可用".to_string()
}

/// 内联 migration SQL（与 apps/desktop/drizzle/0000_init.sql 等价）。
/// 直接放在 Rust 里是为了避免 dev 模式下 webview → tauri-plugin-sql 的
/// execute 链路出现「no such table」的诡异 bug —— 这里走 rusqlite 直连。
const INIT_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS "projects" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "owner_id" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "thumbnail_hue" integer NOT NULL DEFAULT 217,
  "created_at" integer,
  "updated_at" integer,
  "opened_at" integer,
  FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS "users" (
  "id" text PRIMARY KEY NOT NULL,
  "username" text NOT NULL,
  "password_hash" text NOT NULL,
  "is_guest" integer NOT NULL DEFAULT false,
  "created_at" integer
);
CREATE UNIQUE INDEX IF NOT EXISTS "users_username_unique" ON "users" ("username");
"#;

fn run_migration_at(path: &PathBuf) -> rusqlite::Result<()> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    // 显式 scope 保证 conn 在函数返回前 drop，释放 SQLite 文件锁
    // —— 这样 tauri-plugin-sql 之后才能打开同一个文件。
    {
        let conn = Connection::open(path)?;
        conn.execute_batch(INIT_SQL)?;
        // conn 在这里 drop
    }
    Ok(())
}
