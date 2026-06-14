import { Plugin, Notice, addIcon } from "obsidian";
import { LinkHealerSettings, DEFAULT_SETTINGS, LinkHealerSettingTab } from "./settings";
import { DeadLinkScanner } from "./scanner";
import { RepairEngine } from "./repair-engine";
import { AiAdapter } from "./ai-adapter";
import { LinkHealerMainView, VIEW_TYPE_LINKHEALER } from "./views/main-view";
import { BatchAiModal } from "./views/batch-modal";

const BROKEN_LINK_SVG = [
  "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\"",
  " stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"",
  " stroke-linejoin=\"round\">",
  "<path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/>",
  "<path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/>",
  "</svg>",
].join("");

export default class LinkHealerPlugin extends Plugin {
  settings!: LinkHealerSettings;
  private mainView!: LinkHealerMainView;

  async onload(): Promise<void> {
    await this.loadSettings();
    addIcon("broken-link", BROKEN_LINK_SVG);

    this.registerView(VIEW_TYPE_LINKHEALER, (leaf) => {
      this.mainView = new LinkHealerMainView(leaf, this.app.vault, this.settings);
      return this.mainView;
    });

    this.addRibbonIcon("broken-link", "LinkHealer", () => this.activateView());
    this.addCommand({ id: "open-linkhealer-view", name: "打开 LinkHealer", callback: () => this.activateView() });
    this.addCommand({ id: "scan-dead-links", name: "扫描全库死链", callback: () => this.activateView() });

    const settingTab = new LinkHealerSettingTab(this.app, this);
    this.addSettingTab(settingTab);

    const statusBar = this.addStatusBarItem();
    statusBar.setText("LinkHealer");
    statusBar.addClass("linkhealer-status-bar");
  }

  onunload(): void { this.app.workspace.detachLeavesOfType(VIEW_TYPE_LINKHEALER); }

  async loadSettings(): Promise<void> { this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()); }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    if (this.mainView) this.mainView.refreshSettings(this.settings);
  }

  async activateView(): Promise<void> {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_LINKHEALER)[0];
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false);
      if (leaf) await leaf.setViewState({ type: VIEW_TYPE_LINKHEALER, active: true });
    }
    if (leaf) this.app.workspace.revealLeaf(leaf);
  }
}