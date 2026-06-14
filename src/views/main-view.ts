import { ItemView, WorkspaceLeaf, Vault, TFile, Notice, Modal, App } from "obsidian";
import { DeadLink, DeadLinkType, IgnoreEntry } from "../types";
import { DeadLinkScanner } from "../scanner";
import { RepairEngine } from "../repair-engine";
import { AiAdapter } from "../ai-adapter";
import type { LinkHealerSettings } from "../settings";

export const VIEW_TYPE_LINKHEALER = "linkhealer-main-view";

type SortMode = "by-type" | "by-file";

export class LinkHealerMainView extends ItemView {
  private scanner: DeadLinkScanner;
  private repairEngine: RepairEngine;
  private aiAdapter: AiAdapter;
  private deadLinks: DeadLink[] = [];
  private invalidLinks: DeadLink[] = [];
  private allFiles: string[] = [];
  private scanStats: any = null;
  private sortMode: SortMode = "by-type";
  private currentFilter: string = "all";
  private settings: LinkHealerSettings;

  constructor(leaf: WorkspaceLeaf, private vault: Vault, settings: LinkHealerSettings) {
    super(leaf);
    this.settings = settings;
    this.scanner = new DeadLinkScanner(vault, settings.excludePaths, settings.ignoreList || []);
    this.repairEngine = new RepairEngine(vault);
    this.aiAdapter = new AiAdapter({ endpoint: settings.ollamaEndpoint, model: settings.ollamaModel, maxTokens: settings.aiMaxTokens, temperature: settings.aiTemperature });
  }

  getViewType(): string { return VIEW_TYPE_LINKHEALER; }
  getDisplayText(): string { return "LinkHealer"; }
  getIcon(): string { return "link"; }

  async onOpen(): Promise<void> { this.renderView(); }

  refreshSettings(settings: LinkHealerSettings): void {
    this.settings = settings;
    this.scanner = new DeadLinkScanner(this.vault, settings.excludePaths, settings.ignoreList || []);
    this.aiAdapter.updateConfig({ endpoint: settings.ollamaEndpoint, model: settings.ollamaModel, maxTokens: settings.aiMaxTokens, temperature: settings.aiTemperature });
  }

  /** 确认弹窗，返回 true/false */
  private async showConfirm(title: string, lines: string[]): Promise<boolean> {
    return new Promise((resolve) => {
      const container = document.body.createDiv({ cls: "modal-container" });
      container.createDiv({ cls: "modal-bg" });
      const modalEl = container.createDiv({ cls: "modal" });
      modalEl.style.padding = "16px";
      modalEl.style.maxWidth = "480px";

      modalEl.createEl("h3", { text: title });
      const msgEl = modalEl.createEl("pre");
      msgEl.style.whiteSpace = "pre-wrap";
      msgEl.style.fontSize = "var(--font-small)";
      msgEl.style.margin = "8px 0";
      msgEl.style.padding = "8px";
      msgEl.style.background = "var(--background-primary-alt)";
      msgEl.style.borderRadius = "6px";
      msgEl.setText(lines.join("\n"));

      const btnRow = modalEl.createDiv();
      btnRow.style.display = "flex";
      btnRow.style.gap = "8px";
      btnRow.style.justifyContent = "flex-end";
      btnRow.style.marginTop = "12px";

      const cancelBtn = btnRow.createEl("button", { text: "取消" });
      cancelBtn.style.padding = "6px 16px";
      cancelBtn.style.borderRadius = "4px";
      cancelBtn.style.cursor = "pointer";

      const confirmBtn = btnRow.createEl("button", { text: "确认修复" });
      confirmBtn.style.padding = "6px 16px";
      confirmBtn.style.borderRadius = "4px";
      confirmBtn.style.cursor = "pointer";
      confirmBtn.style.background = "var(--interactive-accent)";
      confirmBtn.style.color = "var(--text-on-accent)";
      confirmBtn.style.border = "none";

      const close = (r: boolean) => { container.remove(); resolve(r); };
      cancelBtn.onclick = () => close(false);
      confirmBtn.onclick = () => close(true);
      container.querySelector(".modal-bg")!.addEventListener("click", () => close(false));
    });
  }

  private async confirmAndRepair(link: DeadLink, newTarget: string): Promise<void> {
    const lines = [
      "文件: " + link.sourceFile + ":" + (link.lineNumber + 1),
      "旧链接: [[" + link.linkTarget + "]]",
      "新链接: [[" + newTarget + "]]",
      link.confidence ? "匹配度: " + (link.confidence * 100).toFixed(0) + "%" : "",
      link.aiReason ? "AI 理由: " + link.aiReason : "",
      "",
      "确认执行修复？",
    ].filter(Boolean);

    const confirmed = await this.showConfirm("确认修复死链", lines);
    if (!confirmed) { new Notice("已取消"); return; }

    const ok = await this.repairEngine.repairLink(link, newTarget);
    if (ok) {
      new Notice("已修复: [[" + link.linkTarget + "]] -> [[" + newTarget + "]]");
      this.deadLinks = this.deadLinks.filter((l) => l.id !== link.id);
      this.renderResults();
    }
  }

  private renderView(): void {
    const { containerEl } = this;
    containerEl.empty();

    const header = containerEl.createDiv();
    header.style.display = "flex";
    header.style.alignItems = "center";
    header.style.justifyContent = "space-between";
    header.style.marginBottom = "12px";

    header.createEl("h3", { text: "LinkHealer", attr: { style: "margin: 0;" } });

    const refreshBtn = header.createEl("button", { text: "扫描" });
    refreshBtn.style.padding = "4px 12px";
    refreshBtn.style.borderRadius = "6px";
    refreshBtn.style.cursor = "pointer";
    refreshBtn.style.fontSize = "var(--font-small)";
    refreshBtn.style.background = "var(--interactive-accent)";
    refreshBtn.style.color = "var(--text-on-accent)";
    refreshBtn.style.border = "none";

    const statusEl = containerEl.createDiv();
    statusEl.style.padding = "8px 12px";
    statusEl.style.borderRadius = "6px";
    statusEl.style.marginBottom = "8px";
    statusEl.style.fontSize = "var(--font-small)";
    statusEl.style.background = "var(--background-primary-alt)";
    statusEl.setText("就绪");

    // 工具栏
// 工具栏
    const toolbar = containerEl.createDiv();
    toolbar.style.display = "flex";
    toolbar.style.gap = "6px";
    toolbar.style.marginBottom = "8px";
    toolbar.style.flexWrap = "wrap";

    // 搜索框
    const searchInput = toolbar.createEl("input", {
      attr: { type: "text", placeholder: "搜索死链..." }
    });
    searchInput.style.flex = "1 1 auto";
    searchInput.style.minWidth = "120px";
    searchInput.style.padding = "4px 8px";
    searchInput.style.borderRadius = "4px";
    searchInput.style.border = "1px solid var(--background-modifier-border)";
    searchInput.style.fontSize = "var(--font-small)";
    searchInput.addEventListener("input", () => { this.searchQuery = searchInput.value; this.renderResults(); });

    const sortBtn = toolbar.createEl("button", { text: "按文件分组" });
    sortBtn.style.padding = "2px 10px";
    sortBtn.style.borderRadius = "12px";
    sortBtn.style.fontSize = "var(--font-smallest)";
    sortBtn.style.cursor = "pointer";
    sortBtn.style.border = "1px solid var(--background-modifier-border)";
    sortBtn.style.background = "transparent";
    sortBtn.onclick = () => {
      this.sortMode = this.sortMode === "by-file" ? "none" : "by-file";
      sortBtn.setText(this.sortMode === "by-file" ? "展开全部" : "按文件分组");
      this.renderResults();
    };

    // 刷新列表按钮
    const refreshListBtn = toolbar.createEl("button", { text: "刷新列表" });
    refreshListBtn.style.padding = "2px 10px";
    refreshListBtn.style.borderRadius = "12px";
    refreshListBtn.style.fontSize = "var(--font-smallest)";
    refreshListBtn.style.cursor = "pointer";
    refreshListBtn.style.border = "1px solid var(--background-modifier-border)";
    refreshListBtn.style.background = "var(--interactive-accent)";
    refreshListBtn.style.color = "var(--text-on-accent)";
    refreshListBtn.onclick = () => {
      this.renderResults();
    };

    const resultContainer = containerEl.createDiv({ cls: "linkhealer-results" });
    resultContainer.style.overflowY = "auto";
    resultContainer.style.maxHeight = "calc(100vh - 200px)";

    refreshBtn.onclick = async () => {
      refreshBtn.setText("扫描中...");
      (refreshBtn as HTMLButtonElement).disabled = true;
      statusEl.setText("扫描中...");

      try {
        const stats = await this.scanner.scanAll();
        this.scanStats = stats;
        this.deadLinks = stats.brokenLinks;
        this.invalidLinks = stats.invalidLinks || [];
        this.allFiles = this.vault.getFiles().map((f) => f.path);

        const extra = stats.ignoredCount > 0 ? " (" + stats.ignoredCount + " 已忽略)" : "";
        const invCount = stats.invalidLinks ? stats.invalidLinks.length : 0;
        const invStr = invCount > 0 ? " | 无效链接: " + invCount : "";
        statusEl.setText("完成 - " + stats.totalFiles + " 文件, " + this.deadLinks.length + " 死链" + extra + invStr);
      } catch (err) {
        statusEl.setText("出错: " + (err.message || ""));
      } finally {
        refreshBtn.setText("扫描");
        (refreshBtn as HTMLButtonElement).disabled = false;
      }
    };
  }

  private renderResults(): void {
    const container = this.containerEl.querySelector(".linkhealer-results") as HTMLElement;
    if (!container) return;
    container.empty();

    let links = [...this.deadLinks];

    // 搜索过滤
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      links = links.filter((l) =>
        l.linkTarget.toLowerCase().includes(q) ||
        l.sourceFile.toLowerCase().includes(q) ||
        (l.suggestedFix && l.suggestedFix.toLowerCase().includes(q))
      );
    }

    // 无效链接/占位符
    if (this.invalidLinks.length > 0) {
      this.renderGroup(container, "无效链接 (" + this.invalidLinks.length + ")", this.invalidLinks, "#a855f7");
    }

    if (links.length === 0) {
      if (this.invalidLinks.length === 0) {
        const empty = container.createDiv();
        empty.style.textAlign = "center";
        empty.style.padding = "32px";
        empty.style.color = "var(--text-muted)";
        empty.setText(this.scanStats ? "无死链" : "尚未扫描");
      }
      return;
    }

    if (this.sortMode === "by-file") {
      this.renderByFile(container, links);
    } else {
      this.renderFlat(container, links);
    }
  }
  private renderFlat(c: HTMLElement, links: DeadLink[]): void {
    const sorted = [...links].sort((a, b) => {
      const ac = a.confidence || 0;
      const bc = b.confidence || 0;
      return bc - ac;
    });
    for (const link of sorted) this.renderCard(c, link, "var(--background-modifier-border)");
  }

  private renderByFile(c: HTMLElement, links: DeadLink[]): void {
    const map = new Map<string, DeadLink[]>();
    for (const l of links) {
      if (!map.has(l.sourceFile)) map.set(l.sourceFile, []);
      map.get(l.sourceFile)!.push(l);
    }
    for (const [f, ls] of map) {
      const group = c.createDiv();
      group.style.marginBottom = "12px";

      const hdr = group.createDiv();
      hdr.style.padding = "4px 8px";
      hdr.style.fontSize = "var(--font-small)";
      hdr.style.fontWeight = "bold";
      hdr.style.color = "var(--text-muted)";
      hdr.style.background = "var(--background-primary-alt)";
      hdr.style.borderRadius = "4px";
      hdr.style.marginBottom = "4px";
      hdr.setText(f + " (" + ls.length + ")");

      for (const link of ls) this.renderCard(group, link, "var(--background-modifier-border)");
    }
  }

  private refreshPluginSettings(): void {
    const plugin = (this.app as any).plugins?.plugins?.["linkhealer"];
    if (plugin?.saveSettings) plugin.saveSettings();
  }


  private renderGroup(container: HTMLElement, title: string, links: DeadLink[], color: string): void {
    const group = container.createDiv();
    group.style.marginBottom = "16px";
    const hdr = group.createDiv();
    hdr.style.display = "flex";
    hdr.style.alignItems = "center";
    hdr.style.justifyContent = "space-between";
    hdr.style.padding = "6px 10px";
    hdr.style.borderRadius = "6px";
    hdr.style.cursor = "pointer";
    hdr.style.background = "var(--background-primary-alt)";
    hdr.style.borderLeft = "3px solid " + color;
    hdr.style.marginBottom = "6px";
    const titleSpan = hdr.createSpan();
    titleSpan.innerHTML = "<strong>" + title + "</strong>";
    titleSpan.style.fontSize = "var(--font-small)";
    const list = group.createDiv();
    let collapsed = false;
    hdr.onclick = () => { collapsed = !collapsed; list.style.display = collapsed ? "none" : "block"; };
    if (links.length > 0 && links[0].type === "invalid") {
      const btns = hdr.createDiv();
      btns.style.display = "flex";
      btns.style.gap = "4px";
      const allBacktickBtn = btns.createEl("button", { text: "全部加反引号" });
      allBacktickBtn.style.fontSize = "10px";
      allBacktickBtn.style.cursor = "pointer";
      allBacktickBtn.style.padding = "2px 8px";
      allBacktickBtn.style.borderRadius = "4px";
      allBacktickBtn.style.border = "1px solid var(--interactive-accent)";
      allBacktickBtn.style.background = "transparent";
      allBacktickBtn.style.color = "var(--interactive-accent)";
      allBacktickBtn.onclick = async () => {
        const lines = ["将为以下 " + links.length + " 个链接添加反引号:"];
        for (const l of links.slice(0, 10)) lines.push("  " + l.sourceFile + ":" + (l.lineNumber + 1) + "  [[" + l.linkTarget + "]]");
        if (links.length > 10) lines.push("  ...等" + links.length + " 处");
        const ok = await this.showConfirm("批量添加反引号", lines);
        if (!ok) return;
        let count = 0;
        for (const l of links) {
          const ok2 = await this.backtickLink(l);
          if (ok2) count++;
        }
        new Notice("已处理 " + count + "/" + links.length + " 处");
        this.invalidLinks = this.invalidLinks.filter((l) => !links.find((ll) => ll.id === l.id));
        this.renderResults();
      };
    }
    for (const link of links) this.renderCard(list, link, color);
  }

  private renderCard(container: HTMLElement, link: DeadLink, color: string): void {
    const card = container.createDiv();
    card.style.padding = "8px 10px";
    card.style.margin = "4px 0";
    card.style.borderRadius = "6px";
    card.style.border = "1px solid " + color;
    card.style.background = "var(--background-primary)";

    // 行1: 文件路径 + 行号
    const r1 = card.createDiv();
    r1.style.display = "flex";
    r1.style.justifyContent = "space-between";
    r1.style.alignItems = "center";
    r1.style.marginBottom = "4px";

    const fileEl = r1.createEl("span");
    fileEl.setText(link.sourceFile + ":" + (link.lineNumber + 1));
    fileEl.style.fontSize = "var(--font-smallest)";
    fileEl.style.color = "var(--text-muted)";

    const actions = r1.createDiv();
    actions.style.display = "flex";
    actions.style.gap = "4px";

    const jumpBtn = actions.createEl("button", { text: "跳转" });
    jumpBtn.style.fontSize = "10px";
    jumpBtn.style.cursor = "pointer";
    jumpBtn.onclick = () => {
      const f = this.vault.getAbstractFileByPath(link.sourceFile);
      if (f instanceof TFile) this.app.workspace.getLeaf().openFile(f);
    };

    const ignoreBtn = actions.createEl("button", { text: "忽略" });
    ignoreBtn.style.fontSize = "10px";
    ignoreBtn.style.cursor = "pointer";
    ignoreBtn.style.color = "var(--text-muted)";
    ignoreBtn.onclick = async () => {
      const entry: IgnoreEntry = { file: link.sourceFile, target: link.linkTarget, timestamp: Date.now() };
      if (!this.settings.ignoreList) this.settings.ignoreList = [];
      this.settings.ignoreList.push(entry);
      this.refreshPluginSettings();
      this.deadLinks = this.deadLinks.filter((l) => l.id !== link.id);
      this.renderResults();
    };

    // 行2: 死链目标
    const r2 = card.createDiv();
    const target = r2.createEl("code", { text: "[[" + link.linkTarget + "]]" });
    target.style.color = "var(--text-error)";
    target.style.background = "var(--background-primary-alt)";
    target.style.padding = "1px 4px";
    target.style.borderRadius = "3px";
    target.style.fontSize = "var(--font-small)";

    if (link.displayAlias) {
      const alias = r2.createEl("span", { text: " -> " + link.displayAlias });
      alias.style.fontSize = "var(--font-small)";
      alias.style.color = "var(--text-muted)";
    }

    // 行3: 操作区域（每条死链独立显示）
    if (link.type === "invalid") {
      // 无效链接：显示加反引号按钮
      const r3 = card.createDiv();
      r3.style.marginTop = "6px";
      r3.style.display = "flex";
      r3.style.alignItems = "center";
      r3.style.gap = "6px";
      r3.style.flexWrap = "wrap";
      r3.createEl("span", {
        text: "示例/占位符",
        attr: { style: "font-size: var(--font-smallest); color: var(--text-muted);" }
      });
      const btBtn = r3.createEl("button", { text: "添加反引号" });
      btBtn.style.fontSize = "var(--font-smallest)";
      btBtn.style.cursor = "pointer";
      btBtn.style.padding = "2px 8px";
      btBtn.style.borderRadius = "4px";
      btBtn.style.border = "1px solid #a855f7";
      btBtn.style.background = "transparent";
      btBtn.style.color = "#a855f7";
      btBtn.onclick = async () => {
        const ok = await this.showConfirm("添加反引号", [
          "文件: " + link.sourceFile + ":" + (link.lineNumber + 1),
          "链接: [[" + link.linkTarget + "]]",
          "将改为: " + "`[[" + link.linkTarget + "]]`",
          "", "确认添加反引号？"
        ]);
        if (!ok) return;
        const done = await this.backtickLink(link);
        if (done) {
          new Notice("已添加反引号");
          this.invalidLinks = this.invalidLinks.filter((l) => l.id !== link.id);
          this.renderResults();
        }
      };

      // 手动选择（对无效链接同样可用）
      const manualBtn = r3.createEl("button", { text: "手动选择" });
      manualBtn.style.fontSize = "var(--font-smallest)";
      manualBtn.style.cursor = "pointer";
      manualBtn.style.padding = "2px 8px";
      manualBtn.style.borderRadius = "4px";
      manualBtn.style.border = "1px solid var(--interactive-accent)";
      manualBtn.style.background = "transparent";
      manualBtn.style.color = "var(--interactive-accent)";
      manualBtn.onclick = () => {
        new LinkSuggestModal(this.app, this.allFiles, [link], (l, selectedFile) => {
          l.suggestedFix = selectedFile.replace(/\.md$/i, "").split("/").pop() || selectedFile;
          l.confidence = 0.9;
          l.aiReason = "用户手动选择";
          this.renderResults();
        }).open();
      };
    } else {
      // 死链：显示修复建议 + 手动选择 + 推荐修复（AI）
      const r3 = card.createDiv();
      r3.style.display = "flex";
      r3.style.alignItems = "center";
      r3.style.gap = "8px";
      r3.style.marginTop = "6px";

      if (link.suggestedFix && link.confidence && link.confidence > 0.6) {
        const badge = r3.createEl("span");
        badge.style.background = "#22c55e20";
        badge.style.color = "#22c55e";
        badge.style.padding = "2px 8px";
        badge.style.borderRadius = "10px";
        badge.style.fontSize = "var(--font-smallest)";
        badge.setText("建议: [[" + link.suggestedFix + "]] " + (link.confidence * 100).toFixed(0) + "%");

        const fixBtn = r3.createEl("button", { text: "修复" });
        fixBtn.style.background = "#22c55e";
        fixBtn.style.color = "#fff";
        fixBtn.style.border = "none";
        fixBtn.style.padding = "2px 10px";
        fixBtn.style.borderRadius = "4px";
        fixBtn.style.cursor = "pointer";
        fixBtn.style.fontSize = "var(--font-smallest)";
        fixBtn.onclick = async (e) => {
          e.stopPropagation();
          await this.confirmAndRepair(link, link.suggestedFix!);
        };
      }

      // 推荐修复（AI）按钮
      const manualFixBtn = r3.createEl("button", { text: "手动选择" });
      manualFixBtn.style.fontSize = "var(--font-smallest)";
      manualFixBtn.style.cursor = "pointer";
      manualFixBtn.style.padding = "2px 8px";
      manualFixBtn.style.borderRadius = "4px";
      manualFixBtn.style.border = "1px solid var(--interactive-accent)";
      manualFixBtn.style.background = "transparent";
      manualFixBtn.style.color = "var(--interactive-accent)";
      manualFixBtn.onclick = () => {
        new LinkSuggestModal(this.app, this.allFiles, [link], (l, selectedFile) => {
          l.suggestedFix = selectedFile.replace(/\.md$/i, "").split("/").pop() || selectedFile;
          l.confidence = 0.9;
          l.aiReason = "用户手动选择";
          this.renderResults();
        }).open();
      };
    }

    // 行4: 来源说明
    if (link.aiReason) {
      const r4 = card.createDiv();
      r4.style.marginTop = "4px";
      r4.style.fontSize = "var(--font-smallest)";
      r4.style.color = "var(--text-faint)";
      r4.style.fontStyle = "italic";
      r4.setText("来源: " + link.aiReason);
    }
  }

  private async backtickLink(link: DeadLink): Promise<boolean> {
    try {
      const file = this.vault.getAbstractFileByPath(link.sourceFile);
      if (!(file instanceof TFile)) return false;
      const content = await this.vault.read(file);
      const fl = content.split("\n");
      const line = fl[link.lineNumber];
      const bt = "\u0060" + link.rawLink + "\u0060";
      fl[link.lineNumber] = line.replace(link.rawLink, bt);
      await this.vault.modify(file, fl.join("\n"));
      return true;
    } catch (err) {
      console.error("backtickLink error:", err);
      new Notice("反引号处理失败: " + (err.message || "未知错误"));
      return false;
    }
  }
}
class LinkSuggestModal extends Modal {
  private searchInput: HTMLInputElement;
  private listEl: HTMLElement;
  private allCandidates: string[] = [];
  private filtered: string[] = [];

  constructor(
    app: App,
    allFiles: string[],
    private links: DeadLink[],
    private onSelect: (link: DeadLink, selectedFile: string) => void
  ) {
    super(app);
    const allNames = new Set<string>();
    for (const f of allFiles) {
      if (f.endsWith(".md")) {
        const name = f.replace(/\.md$/i, "").split("/").pop() || "";
        if (name) allNames.add(name);
      }
    }
    this.allCandidates = Array.from(allNames).sort();
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.style.padding = "16px";
    contentEl.style.minWidth = "400px";
    contentEl.style.maxHeight = "500px";
    contentEl.style.display = "flex";
    contentEl.style.flexDirection = "column";

    contentEl.createEl("h3", { text: "选择目标文件" });

    this.searchInput = contentEl.createEl("input", {
      attr: { type: "text", placeholder: "搜索文件..." }
    });
    this.searchInput.style.width = "100%";
    this.searchInput.style.padding = "6px 8px";
    this.searchInput.style.borderRadius = "4px";
    this.searchInput.style.border = "1px solid var(--background-modifier-border)";
    this.searchInput.style.marginBottom = "8px";
    this.searchInput.style.fontSize = "var(--font-small)";
    this.searchInput.focus();

    const current = contentEl.createDiv();
    current.style.fontSize = "var(--font-smallest)";
    current.style.color = "var(--text-muted)";
    current.style.marginBottom = "8px";
    current.style.padding = "4px 8px";
    current.style.background = "var(--background-primary-alt)";
    current.style.borderRadius = "4px";
    current.setText("待修复: " + this.links[0].linkTarget);

    this.listEl = contentEl.createDiv();
    this.listEl.style.overflowY = "auto";
    this.listEl.style.flex = "1";

    this.filtered = [...this.allCandidates];
    this.renderList();

    this.searchInput.addEventListener("input", () => {
      const q = this.searchInput.value.toLowerCase();
      this.filtered = this.allCandidates.filter((c) => c.toLowerCase().includes(q));
      this.renderList();
    });
  }

  private renderList(): void {
    this.listEl.empty();
    for (const candidate of this.filtered.slice(0, 100)) {
      const item = this.listEl.createDiv();
      item.style.padding = "6px 10px";
      item.style.margin = "2px 0";
      item.style.borderRadius = "4px";
      item.style.cursor = "pointer";
      item.style.fontSize = "var(--font-small)";
      item.style.border = "1px solid transparent";
      item.setText(candidate);
      item.addEventListener("mouseenter", () => { item.style.background = "var(--background-modifier-hover)"; });
      item.addEventListener("mouseleave", () => { item.style.background = ""; });
      item.addEventListener("click", () => {
        this.onSelect(this.links[0], candidate);
        this.links.shift();
        if (this.links.length > 0) {
          this.onOpen();
        } else {
          this.close();
        }
      });
    }
    if (this.filtered.length === 0) {
      this.listEl.createEl("p", {
        text: "未找到匹配的文件",
        attr: { style: "font-size: var(--font-small); color: var(--text-muted); text-align: center; padding: 16px;" }
      });
    }
  }

  onClose(): void { this.contentEl.empty(); }
}




