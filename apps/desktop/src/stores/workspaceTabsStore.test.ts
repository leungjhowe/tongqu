import { describe, it, expect, beforeEach } from "vitest";
import {
  useWorkspaceTabsStore,
  pickNextActive,
  type WorkspaceTab,
} from "./workspaceTabsStore";

const tab = (id: string, name = id): WorkspaceTab => ({
  projectId: id,
  name,
  dirty: false,
  openedAt: 0,
});

beforeEach(() => {
  useWorkspaceTabsStore.setState({ tabs: [], activeId: null });
});

describe("pickNextActive", () => {
  it("只剩一个标签时关闭后返回 null", () => {
    expect(pickNextActive([tab("a")], "a", "a")).toBeNull();
  });

  it("关闭当前标签 → 交给左邻居", () => {
    expect(pickNextActive([tab("a"), tab("b"), tab("c")], "b", "b")).toBe("a");
  });

  it("关闭最左标签 → 交给右邻居", () => {
    expect(pickNextActive([tab("a"), tab("b")], "a", "a")).toBe("b");
  });

  it("关闭后台标签 → 前台保持不动", () => {
    expect(pickNextActive([tab("a"), tab("b"), tab("c")], "c", "a")).toBe("a");
  });

  it("关闭不存在的标签 → 前台不变", () => {
    expect(pickNextActive([tab("a"), tab("b")], "zzz", "a")).toBe("a");
  });
});

describe("useWorkspaceTabsStore", () => {
  it("openTab 新增并激活", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "项目 A");
    const st = useWorkspaceTabsStore.getState();
    expect(st.tabs).toHaveLength(1);
    expect(st.tabs[0].name).toBe("项目 A");
    expect(st.activeId).toBe("a");
  });

  it("openTab 已存在的标签只激活，不重复添加、不改顺序", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "A");
    s.openTab("b", "B");
    s.openTab("a", "改名了");
    const st = useWorkspaceTabsStore.getState();
    expect(st.tabs.map((t) => t.projectId)).toEqual(["a", "b"]);
    expect(st.tabs[0].name).toBe("A"); // 名字不被覆盖
    expect(st.activeId).toBe("a");
  });

  it("closeTab 关掉当前标签后激活左邻居", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "A");
    s.openTab("b", "B");
    s.openTab("c", "C");
    const next = useWorkspaceTabsStore.getState().closeTab("c");
    expect(next).toBe("b");
    expect(useWorkspaceTabsStore.getState().activeId).toBe("b");
    expect(useWorkspaceTabsStore.getState().tabs).toHaveLength(2);
  });

  it("closeTab 关掉后台标签不动前台", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "A");
    s.openTab("b", "B");
    s.setActive("a");
    useWorkspaceTabsStore.getState().closeTab("b");
    expect(useWorkspaceTabsStore.getState().activeId).toBe("a");
  });

  it("closeTab 关掉最后一个标签 → activeId 归 null", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    expect(useWorkspaceTabsStore.getState().closeTab("a")).toBeNull();
    expect(useWorkspaceTabsStore.getState().activeId).toBeNull();
    expect(useWorkspaceTabsStore.getState().tabs).toHaveLength(0);
  });

  it("setActive 忽略不存在的标签", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    useWorkspaceTabsStore.getState().setActive("不存在");
    expect(useWorkspaceTabsStore.getState().activeId).toBe("a");
  });

  it("setDirty 标记未保存改动", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    useWorkspaceTabsStore.getState().setDirty("a", true);
    expect(useWorkspaceTabsStore.getState().tabs[0].dirty).toBe(true);
    useWorkspaceTabsStore.getState().setDirty("a", false);
    expect(useWorkspaceTabsStore.getState().tabs[0].dirty).toBe(false);
  });

  it("setDirty 无变化时不改 tabs 引用（避免全量重渲染）", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    const before = useWorkspaceTabsStore.getState().tabs;
    useWorkspaceTabsStore.getState().setDirty("a", false); // 本来就是 false
    expect(useWorkspaceTabsStore.getState().tabs).toBe(before);
  });

  it("setDirty 对不存在的标签是 no-op", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    const before = useWorkspaceTabsStore.getState().tabs;
    useWorkspaceTabsStore.getState().setDirty("zzz", true);
    expect(useWorkspaceTabsStore.getState().tabs).toBe(before);
  });

  it("renameTab 同步项目名", () => {
    useWorkspaceTabsStore.getState().openTab("a", "旧名");
    useWorkspaceTabsStore.getState().renameTab("a", "新名");
    expect(useWorkspaceTabsStore.getState().tabs[0].name).toBe("新名");
  });

  it("renameTab 同名时不动 tabs 引用", () => {
    useWorkspaceTabsStore.getState().openTab("a", "同名");
    const before = useWorkspaceTabsStore.getState().tabs;
    useWorkspaceTabsStore.getState().renameTab("a", "同名");
    expect(useWorkspaceTabsStore.getState().tabs).toBe(before);
  });

  it("closeOthers 只留指定标签并激活它", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "A");
    s.openTab("b", "B");
    s.openTab("c", "C");
    useWorkspaceTabsStore.getState().closeOthers("b");
    const st = useWorkspaceTabsStore.getState();
    expect(st.tabs.map((t) => t.projectId)).toEqual(["b"]);
    expect(st.activeId).toBe("b");
  });

  it("closeOthers 对不存在的标签是 no-op", () => {
    useWorkspaceTabsStore.getState().openTab("a", "A");
    useWorkspaceTabsStore.getState().closeOthers("zzz");
    expect(useWorkspaceTabsStore.getState().tabs).toHaveLength(1);
  });

  it("closeAll 清空", () => {
    const s = useWorkspaceTabsStore.getState();
    s.openTab("a", "A");
    s.openTab("b", "B");
    useWorkspaceTabsStore.getState().closeAll();
    const st = useWorkspaceTabsStore.getState();
    expect(st.tabs).toHaveLength(0);
    expect(st.activeId).toBeNull();
  });
});
