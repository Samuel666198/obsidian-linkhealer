import { PluginSettingTab, Setting, App, Plugin, Modal, Notice } from "obsidian";
import { OllamaModel, IgnoreEntry } from "./types";

export interface LinkHealerSettings {
  excludePaths: string;
  ollamaEndpoint: string;
  ollamaModel: string;
  aiMaxTokens: number;
  aiTemperature: number;
  autoBackup: boolean;
  enableAiSuggestion: boolean;
  ignoreList: IgnoreEntry[];
}

export const DEFAULT_SETTINGS: LinkHealerSettings = {
  excludePaths: ".git\nnode_modules\n.obsidian\ntmp",
  ollamaEndpoint: "http://localhost:11434",
  ollamaModel: "",
  aiMaxTokens: 512,
  aiTemperature: 0.3,
  autoBackup: true,
  enableAiSuggestion: true,
  ignoreList: [],
};

export class LinkHealerSettingTab extends PluginSettingTab {
  plugin: Plugin & { settings: LinkHealerSettings };

  constructor(app: App, plugin: Plugin & { settings: LinkHealerSettings }) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "LinkHealer 设置" });

    // ---- 扫描设置 ----
    containerEl.createEl("h3", { text: "扫描设置" });

    // 排除路径 — textarea 换行分割
    const excludeSetting = new Setting(containerEl)
      .setName("排除路径")
      .setDesc("每行一个，不扫描的目录或文件路径");

    const textarea = excludeSetting.controlEl.createEl("textarea", {
      attr: {
        rows: "4",
        placeholder: ".git\nnode_modules\n.obsidian\ntmp",
      }
    });
    textarea.style.width = "100%";
    textarea.style.minHeight = "80px";
    textarea.style.padding = "6px 8px";
    textarea.style.borderRadius = "4px";
    textarea.style.border = "1px solid var(--background-modifier-border)";
    textarea.style.fontFamily = "monospace";
    textarea.style.fontSize = "var(--font-small)";
    textarea.value = this.plugin.settings.excludePaths;

    textarea.addEventListener("input", async () => {
      this.plugin.settings.excludePaths = textarea.value;
      await this.plugin.saveData(this.plugin.settings);
    });

    // ---- Ollama 设置 ----
    containerEl.createEl("h3", { text: "Ollama 设置" });
    new Setting(containerEl)
      .setName("API 地址")
      .setDesc("Ollama 服务地址，默认 http://localhost:11434")
      .addText((text) =>
        text.setPlaceholder("http://localhost:11434").setValue(this.plugin.settings.ollamaEndpoint)
          .onChange(async (v) => { this.plugin.settings.ollamaEndpoint = v; await this.plugin.saveData(this.plugin.settings); })
      );

    const modelSetting = new Setting(containerEl)
      .setName("模型")
      .setDesc("选择已下载的 Ollama 模型，或手动输入");

    // 原生 DOM 创建输入框，避免闭包问题
    const modelInputContainer = modelSetting.controlEl.createDiv();
    modelInputContainer.style.flex = "1 1 auto";
    const modelInput = modelInputContainer.createEl("input", {
      type: "text",
      attr: { placeholder: "llama3", value: this.plugin.settings.ollamaModel }
    });
    modelInput.style.width = "100%";
    modelInput.style.padding = "4px 8px";
    modelInput.style.borderRadius = "4px";
    modelInput.style.border = "1px solid var(--background-modifier-border)";
    modelInput.addEventListener("input", async () => {
      this.plugin.settings.ollamaModel = modelInput.value;
      await this.plugin.saveData(this.plugin.settings);
    });

    modelSetting.addButton((btn) =>
      btn.setButtonText("刷新列表").setCta().onClick(async () => {
        btn.setDisabled(true); btn.setButtonText("加载中...");
        try {
          const models = await this.fetchOllamaModels(this.plugin.settings.ollamaEndpoint);
          if (models.length > 0) {
            new ModelSelectModal(this.app, models, (name) => {
              modelInput.value = name;
              this.plugin.settings.ollamaModel = name;
              this.plugin.saveData(this.plugin.settings);
            }).open();
          }
        } catch (e) { /* ignore */ }
        btn.setDisabled(false); btn.setButtonText("刷新列表");
      })
    );

    new Setting(containerEl)
      .setName("最大 Token").setDesc("AI 回复长度上限")
      .addText((text) =>
        text.setPlaceholder("512").setValue(String(this.plugin.settings.aiMaxTokens))
          .onChange(async (v) => { const n = parseInt(v); if (!isNaN(n)) { this.plugin.settings.aiMaxTokens = n; await this.plugin.saveData(this.plugin.settings); } })
      );

    new Setting(containerEl)
      .setName("温度").setDesc("越低越稳定（0.1-0.5）")
      .addSlider((slider) =>
        slider.setLimits(0.1, 1.0, 0.05).setValue(this.plugin.settings.aiTemperature).setDynamicTooltip()
          .onChange(async (v) => { this.plugin.settings.aiTemperature = v; await this.plugin.saveData(this.plugin.settings); })
      );

    new Setting(containerEl)
      .setName("启用 AI 建议").setDesc("死链无法自动匹配时使用 Ollama 分析")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableAiSuggestion)
          .onChange(async (v) => { this.plugin.settings.enableAiSuggestion = v; await this.plugin.saveData(this.plugin.settings); })
      );

    // ---- 修复设置 ----
    containerEl.createEl("h3", { text: "修复设置" });
    new Setting(containerEl)
      .setName("自动备份").setDesc("修复前自动备份被修改的文件")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoBackup)
          .onChange(async (v) => { this.plugin.settings.autoBackup = v; await this.plugin.saveData(this.plugin.settings); })
      );

    // ---- 忽略管理 ----
    containerEl.createEl("h3", { text: "忽略管理" });
    new Setting(containerEl)
      .setName("管理已忽略的链接")
      .setDesc("查看和恢复被忽略的死链")
      .addButton((btn) =>
        btn.setButtonText("打开忽略管理").setCta().onClick(() => {
          new IgnoreManagerModal(this.app, this.plugin.settings.ignoreList, async (newList) => {
            this.plugin.settings.ignoreList = newList;
            await this.plugin.saveData(this.plugin.settings);
            this.display();
          }).open();
        })
      );

    // 显示忽略数目
    if (this.plugin.settings.ignoreList.length > 0) {
      containerEl.createEl("p", {
        text: "当前已忽略 " + this.plugin.settings.ignoreList.length + " 条死链",
        attr: { style: "font-size: var(--font-small); color: var(--text-muted); margin-top: 4px;" }
      });
    }
  }

  async fetchOllamaModels(endpoint: string): Promise<OllamaModel[]> {
    try {
      const resp = await fetch(endpoint + "/api/tags");
      const data = await resp.json();
      return (data.models || []).map((m: any) => ({
        name: m.name,
        modified_at: m.modified_at,
        size: m.size,
      }));
    } catch {
      new Notice("无法连接 Ollama");
      return [];
    }
  }
}

/** 模型选择弹窗 */
class ModelSelectModal extends Modal {
  constructor(app: App, private models: OllamaModel[], private onSelect: (name: string) => void) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "选择 Ollama 模型" });
    const list = contentEl.createDiv();
    list.style.maxHeight = "400px";
    list.style.overflowY = "auto";

    for (const model of this.models) {
      const item = list.createDiv();
      item.style.padding = "8px 12px";
      item.style.margin = "4px 0";
      item.style.borderRadius = "6px";
      item.style.cursor = "pointer";
      item.style.border = "1px solid var(--background-modifier-border)";
      item.createEl("div", { text: model.name, attr: { style: "font-weight: bold;" } });
      item.createEl("div", { text: (model.size / 1024 / 1024).toFixed(1) + " MB", attr: { style: "font-size: var(--font-small); color: var(--text-muted);" } });
      item.addEventListener("mouseenter", () => item.style.background = "var(--background-modifier-hover)");
      item.addEventListener("mouseleave", () => item.style.background = "");
      item.addEventListener("click", () => { this.onSelect(model.name); this.close(); });
    }
  }
  onClose(): void { this.contentEl.empty(); }
}

/** 忽略管理弹窗 */
class IgnoreManagerModal extends Modal {
  constructor(
    app: App,
    private ignoreList: IgnoreEntry[],
    private onUpdate: (list: IgnoreEntry[]) => void
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "已忽略的链接 (" + this.ignoreList.length + ")" });

    if (this.ignoreList.length === 0) {
      contentEl.createEl("p", { text: "暂没有已忽略的链接" });
      return;
    }

    const list = contentEl.createDiv();
    list.style.maxHeight = "500px";
    list.style.overflowY = "auto";

    for (let i = 0; i < this.ignoreList.length; i++) {
      const item = this.ignoreList[i];
      const row = list.createDiv();
      row.style.display = "flex";
      row.style.justifyContent = "space-between";
      row.style.alignItems = "center";
      row.style.padding = "6px 8px";
      row.style.margin = "4px 0";
      row.style.borderRadius = "4px";
      row.style.border = "1px solid var(--background-modifier-border)";
      row.style.fontSize = "var(--font-small)";

      const info = row.createSpan();
      info.setText(item.file + " -> [[" + item.target + "]]");

      const btn = row.createEl("button", { text: "恢复", cls: "clickable-icon" });
      btn.style.color = "var(--interactive-accent)";
      btn.addEventListener("click", () => {
        this.ignoreList.splice(i, 1);
        this.onUpdate([...this.ignoreList]);
        this.close();
      });
    }

    // 清空全部
    contentEl.createEl("hr");
    const clearRow = contentEl.createDiv();
    clearRow.style.display = "flex";
    clearRow.style.gap = "8px";
    clearRow.style.marginTop = "12px";

    const clearBtn = clearRow.createEl("button", { text: "清空全部忽略" });
    clearBtn.style.padding = "6px 16px";
    clearBtn.style.borderRadius = "4px";
    clearBtn.style.cursor = "pointer";
    clearBtn.addEventListener("click", () => {
      this.onUpdate([]);
      this.close();
    });

    const closeBtn = clearRow.createEl("button", { text: "关闭" });
    closeBtn.style.padding = "6px 16px";
    closeBtn.style.borderRadius = "4px";
    closeBtn.style.cursor = "pointer";
    closeBtn.addEventListener("click", () => this.close());
  }

  onClose(): void { this.contentEl.empty(); }
}