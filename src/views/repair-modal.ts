import { Modal, App, Setting } from "obsidian";
import { DeadLink } from "../types";

export class RepairModal extends Modal {
  private newTarget: string;

  constructor(app: App, private deadLink: DeadLink, private onConfirm: (t: string) => void) {
    super(app);
    this.newTarget = deadLink.linkTarget;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "修复" });
    contentEl.createEl("p", { text: this.deadLink.sourceFile + ":" + (this.deadLink.lineNumber + 1) + " " + this.deadLink.rawLink });
    new Setting(contentEl).setName("新文件名").addText((t) => t.setValue(this.newTarget).onChange((v) => { this.newTarget = v; }));
    new Setting(contentEl).addButton((b) => b.setButtonText("确认").setCta().onClick(() => { this.onConfirm(this.newTarget); this.close(); }));
    new Setting(contentEl).addButton((b) => b.setButtonText("取消").onClick(() => this.close()));
  }

  onClose(): void { this.contentEl.empty(); }
}