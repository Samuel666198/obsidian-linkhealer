import { Vault, TFile, Notice } from "obsidian";
import { DeadLink, RepairSnapshot, RepairChange } from "./types";

export class RepairEngine {
  private snapshots: RepairSnapshot[] = [];
  private static snapshotCounter = 0;

  constructor(private vault: Vault) {}

  async repairLink(deadLink: DeadLink, newTarget: string): Promise<boolean> {
    try {
      const file = this.vault.getAbstractFileByPath(deadLink.sourceFile);
      if (!(file instanceof TFile)) { new Notice("文件不存在"); return false; }
      const content = await this.vault.read(file);
      const lines = content.split("\n");
      const newLink = deadLink.displayAlias ? "[[" + newTarget + "|" + deadLink.displayAlias + "]]" : "[[" + newTarget + "]]";
      lines[deadLink.lineNumber] = lines[deadLink.lineNumber].replace(deadLink.rawLink, newLink);
      await this.vault.modify(file, lines.join("\n"));
      return true;
    } catch (err) { console.error(err); new Notice("修复失败"); return false; }
  }

  async batchRepair(fixes: { deadLink: DeadLink; newTarget: string }[]): Promise<{ success: number; failed: number }> {
    let success = 0, failed = 0;
    const changes: RepairChange[] = [];
    for (const f of fixes) {
      const file = this.vault.getAbstractFileByPath(f.deadLink.sourceFile);
      if (file instanceof TFile) changes.push({ file: f.deadLink.sourceFile, line: f.deadLink.lineNumber, oldText: f.deadLink.rawLink, newText: "[[" + f.newTarget + "]]" });
    }
    for (const f of fixes) { if (await this.repairLink(f.deadLink, f.newTarget)) success++; else failed++; }
    if (success > 0) this.recordSnapshot("批量修复 " + success + " 条", changes);
    return { success, failed };
  }

  recordSnapshot(description: string, changes: RepairChange[]): string {
    RepairEngine.snapshotCounter++;
    const id = "snap-" + Date.now() + "-" + RepairEngine.snapshotCounter;
    this.snapshots.push({ id, timestamp: Date.now(), description, changes: [...changes] });
    return id;
  }

  getSnapshots(): RepairSnapshot[] { return [...this.snapshots]; }

  async rollback(snapshotId: string): Promise<boolean> {
    const snapshot = this.snapshots.find((s) => s.id === snapshotId);
    if (!snapshot) { new Notice("快照未找到"); return false; }
    try {
      for (const change of snapshot.changes) {
        const file = this.vault.getAbstractFileByPath(change.file);
        if (!(file instanceof TFile)) continue;
        const content = await this.vault.read(file);
        const lines = content.split("\n");
        lines[change.line] = lines[change.line].replace(change.newText, change.oldText);
        await this.vault.modify(file, lines.join("\n"));
      }
      new Notice("已回滚"); return true;
    } catch (err) { new Notice("回滚失败"); return false; }
  }
}