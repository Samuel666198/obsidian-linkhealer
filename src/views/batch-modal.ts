import { Modal, App, Setting, Notice } from "obsidian";
import { DeadLink } from "../types";
import { AiAdapter } from "../ai-adapter";

export class BatchAiModal extends Modal {
  private results: any[] = [];

  constructor(app: App, private deadLinks: DeadLink[], private aiAdapter: AiAdapter, private allFiles: string[], private onBatchFix: (fixes: any[]) => void) {
    super(app);
    this.results = deadLinks.map((l) => ({ deadLink: l }));
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "AI 批量分析" });
    const loadingEl = contentEl.createEl("p", { text: "请求 Ollama..." });
    try {
      const responses = await this.aiAdapter.batchAnalyze(this.deadLinks, this.allFiles);
      loadingEl.remove();
      this.results = this.deadLinks.map((l, i) => ({ deadLink: l, aiResponse: responses[i] }));
      this.renderResults(contentEl);
    } catch (err) { loadingEl.setText("失败: " + (err.message || "")); }
  }

  private renderResults(container: HTMLElement): void {
    container.empty();
    container.createEl("h3", { text: "AI 建议 (点击采纳后仍需在主面板确认修复)" });
    for (const r of this.results) {
      const item = container.createDiv();
      item.createEl("div", { text: "[" + r.deadLink.sourceFile + ":" + (r.deadLink.lineNumber + 1) + "] [[" + r.deadLink.linkTarget + "]]" });
      if (r.aiResponse) {
        item.createEl("div", { text: "建议: " + (r.aiResponse.fixType === "replace" ? "替换" : r.aiResponse.fixType) + (r.aiResponse.suggestedTarget ? " -> " + r.aiResponse.suggestedTarget : "") + " (" + (r.aiResponse.confidence * 100).toFixed(0) + "%)" });
        item.createEl("div", { text: "理由: " + r.aiResponse.reason, attr: { style: "font-size: var(--font-small); color: var(--text-faint);" } });
        if (r.aiResponse.fixType === "replace" && r.aiResponse.suggestedTarget) {
          const btn = item.createEl("button", { text: r.userChoice === "accept" ? "已采纳" : "采纳" });
          if (r.userChoice !== "accept") btn.addEventListener("click", () => { r.userChoice = "accept"; r.deadLink.suggestedFix = r.aiResponse.suggestedTarget; r.deadLink.confidence = r.aiResponse.confidence; r.deadLink.aiReason = r.aiResponse.reason; this.renderResults(container); });
        }
      }
    }
    const count = this.results.filter((r) => r.userChoice === "accept").length;
    if (count > 0) {
      new Setting(container).addButton((b) => b.setButtonText("应用 " + count + " 条建议到主面板").setCta().onClick(() => {
        new Notice("AI 建议已应用，请到主面板逐条确认修复");
        this.close();
      }));
    }
  }

  onClose(): void { this.contentEl.empty(); }
}