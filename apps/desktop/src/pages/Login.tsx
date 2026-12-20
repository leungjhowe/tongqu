import { useId, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowRight, Database, Eye, EyeOff, FileOutput, GitBranch, Layers3, Loader2, Route } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import "@/styles/home.scss";

gsap.registerPlugin(useGSAP);

export default function Login() {
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const loginAsGuest = useAuthStore((s) => s.loginAsGuest);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const isLoading = useAuthStore((s) => s.isLoading);
  const lastGuestUsername = useAuthStore((s) => s.lastGuestUsername);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [mode, setMode] = useState<"password" | "guest">(() => lastGuestUsername ? "guest" : "password");
  const [guestName, setGuestName] = useState(lastGuestUsername ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const displayError = localError ?? error;

  useGSAP(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.from(".tq-login-brand-copy, .tq-login-form", { opacity: 0, y: 10, duration: 0.34, stagger: 0.04, ease: "power2.out" });
  }, { scope: rootRef, revertOnUpdate: true });



  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading) return;
    setLocalError(null);
    if (mode === "password") {
      if (!username.trim() || !password.trim()) {
        setLocalError("请填写用户名和密码");
        return;
      }
      if (await login(username, password)) navigate("/app/home", { replace: true });
    } else {
      if (!guestName.trim()) {
        setLocalError("请输入游客用户名");
        return;
      }
      if (await loginAsGuest(guestName)) navigate("/app/home", { replace: true });
    }
  };

  const dismissError = () => {
    if (localError) setLocalError(null);
    if (error) clearError();
  };

  return (
    <div className="tq-login" ref={rootRef}>
      <section className="tq-login-brand" aria-labelledby="login-brand-heading">
        <header className="tq-login-brand-header">
          <div className="tq-wordmark"><span className="tq-brand-mark"><Route size={23} strokeWidth={1.6} aria-hidden /></span><span>通衢<span className="tq-wordmark-latin">TONGQU</span></span></div>
          <span className="tq-brand-edition">交通规划AI工作流系统</span>
        </header>
        <div className="tq-login-brand-copy">
          <p className="tq-eyebrow"><span className="instrument-login__locator" aria-hidden /> 交通空间分析</p>
          <h1 id="login-brand-heading">让交通分析<br />形成清晰的路径<span>。</span></h1>
          <p className="tq-login-brand-description">将数据、空间分析与成果表达连接起来。<br />在一个工作台中，构建可追溯、可复用的规划流程。</p>
          <div className="tq-method-sheet" aria-label="工作方式：组织数据，连接分析，沉淀成果">
            <div className="tq-method-sheet-heading"><GitBranch size={16} aria-hidden /><span>从数据到规划成果</span></div>
            <ol className="tq-method-list">
              <li><span className="tq-method-icon"><Database size={19} strokeWidth={1.5} aria-hidden /></span><div><strong>组织数据</strong><span>接入表格与空间数据，明确分析依据</span></div></li>
              <li><span className="tq-method-icon"><Layers3 size={19} strokeWidth={1.5} aria-hidden /></span><div><strong>连接分析</strong><span>用节点串联清洗、计算与地图表达</span></div></li>
              <li><span className="tq-method-icon"><FileOutput size={19} strokeWidth={1.5} aria-hidden /></span><div><strong>沉淀成果</strong><span>保存工作流，复用方法并导出报告</span></div></li>
            </ol>
          </div>
        </div>
        <footer className="tq-login-brand-footer"><span>为交通规划的每一步，保留依据。</span><span>Tongqu / TPS</span></footer>
      </section>

      <main className="tq-login-main">
        <div className="tq-login-mobile-brand"><Route size={20} aria-hidden /><strong>通衢</strong><span>交通规划工作台</span></div>
        <form className="tq-login-form" onSubmit={(e) => void onSubmit(e)} noValidate aria-busy={isLoading}>
          <div className="tq-login-form-heading"><p className="tq-eyebrow tq-eyebrow--muted"><span className="instrument-login__locator" aria-hidden /> 本地工作空间</p><h2>进入工作区</h2><p>{mode === "password" ? "登录后继续你的交通空间分析。" : "使用游客用户名，开始体验工作台。"}</p></div>
          <div className="tq-login-mode-label"><span>{mode === "password" ? "账号密码登录" : "游客模式"}</span></div>
          <fieldset className="tq-login-fields" key={mode} disabled={isLoading}>
            {mode === "password" ? <>
              <div className="tq-login-field"><label htmlFor={`${id}-username`}>用户名</label><input id={`${id}-username`} className="ui-input" name="username" autoComplete="username" autoFocus value={username} onChange={(e) => { setUsername(e.target.value); dismissError(); }} placeholder="输入用户名" aria-invalid={!!displayError} aria-describedby={displayError ? `${id}-error` : undefined} required /></div>
              <div className="tq-login-field"><label htmlFor={`${id}-password`}>密码</label><div className="tq-password-field"><input id={`${id}-password`} className="ui-input" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); dismissError(); }} placeholder="输入密码" aria-invalid={!!displayError} aria-describedby={displayError ? `${id}-error` : undefined} required /><button type="button" aria-label={showPassword ? "隐藏输入内容" : "显示输入内容"} title={showPassword ? "隐藏密码" : "显示密码"} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}</button></div></div>
            </> : <div className="tq-login-field"><label htmlFor={`${id}-guest`}>游客用户名</label><input id={`${id}-guest`} className="ui-input" name="guestName" autoComplete="off" autoFocus value={guestName} onChange={(e) => { setGuestName(e.target.value); dismissError(); }} placeholder="为你的工作区起一个名字" aria-invalid={!!displayError} aria-describedby={`${id}-guest-help${displayError ? ` ${id}-error` : ""}`} required /><p id={`${id}-guest-help`} className="tq-login-field-help">使用相同的游客用户名，可继续访问此前的项目。</p></div>}
          </fieldset>
          {displayError && <p className="tq-login-error" id={`${id}-error`} role="alert">{displayError}</p>}
          <button type="submit" className="ui-button ui-button--primary tq-login-submit" disabled={isLoading}>{isLoading ? <><Loader2 size={16} className="tq-spin" aria-hidden />进入中</> : <>{mode === "password" ? "进入系统" : "游客进入"}<ArrowRight size={17} aria-hidden /></>}</button>
          <div className="tq-login-divider"><span>或</span></div>
          <button type="button" className="ui-button ui-button--secondary tq-login-mode-toggle" disabled={isLoading} onClick={() => { setMode((current) => current === "password" ? "guest" : "password"); setLocalError(null); clearError(); }}>{mode === "password" ? "以游客身份进入 →" : "← 用账号密码登录"}</button>
          <footer className="tq-login-form-footer"><span>本地模式</span><span>TPS v0.1.0</span></footer>
        </form>
        <p className="tq-login-bottom-note">AI 辅助分析，专业判断始终由你掌握。</p>
      </main>
    </div>
  );
}
