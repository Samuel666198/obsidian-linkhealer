import { requestUrl } from "obsidian";
import { DeadLink, AiAnalysisResponse, OllamaModel } from "./types";

export interface AiAdapterConfig {
  endpoint: string;
  model: string;
  maxTokens: number;
  temperature: number;
}

export class AiAdapter {
  constructor(private config: AiAdapterConfig) {}

  async fetchModels(): Promise<OllamaModel[]> {
    try {
      const resp = await requestUrl({
        url: this.config.endpoint + "/api/tags",
        method: "GET"
      });
      const data = resp.json;
      return (data.models || []).map((m: any) => ({
        name: m.name,
        modified_at: m.modified_at || "",
        size: m.size || 0,
      }));
    } catch {
      return [];
    }
  }

  async analyzeDeadLink(deadLink: DeadLink, allFiles: string[]): Promise<AiAnalysisResponse> {
    const prompt = this.buildPrompt(deadLink, allFiles);
    try {
      const response = await requestUrl({
        url: this.config.endpoint + "/api/chat",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: "你是 Obsidian 知识库的死链修复助手。只输出 JSON。格式: { fixType: \"replace\" | \"ignore\" | \"remove_link\", suggestedTarget: string, confidence: number, reason: string }" },
            { role: "user", content: prompt }
          ],
          stream: false,
          options: { temperature: this.config.temperature, num_predict: this.config.maxTokens }
        })
      });
      const data = response.json;
      const aiContent = (data.message && data.message.content) || "";
      return this.parseAiResponse(aiContent);
    } catch (err) {
      console.error("AI 分析失败:", err);
      return { fixType: "ignore", confidence: 0, reason: "AI 调用失败: " + (err.message || "未知错误") };
    }
  }

  async batchAnalyze(deadLinks: DeadLink[], allFiles: string[]): Promise<AiAnalysisResponse[]> {
    const results: AiAnalysisResponse[] = [];
    for (const link of deadLinks) {
      results.push(await this.analyzeDeadLink(link, allFiles));
      await new Promise((r) => setTimeout(r, 200));
    }
    return results;
  }

  private buildPrompt(deadLink: DeadLink, allFiles: string[]): string {
    const fileList = allFiles.filter((f) => f.endsWith(".md")).slice(0, 50).map((f) => "- " + (f.split("/").pop() || "").replace(/\.md$/, "") + " (" + f + ")").join("\n");
    return "死链上下文：\n[所在文件] " + deadLink.sourceFile + "\n[上下文] " + deadLink.context + "\n[死链] [[" + deadLink.linkTarget + "]]\n\n参考文件列表：\n" + fileList;
  }

  private parseAiResponse(content: string): AiAnalysisResponse {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { fixType: "ignore", confidence: 0, reason: "AI 返回格式异常" };
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      return { fixType: parsed.fixType || "ignore", suggestedTarget: parsed.suggestedTarget, confidence: parsed.confidence || 0, reason: parsed.reason || "" };
    } catch { return { fixType: "ignore", confidence: 0, reason: "AI JSON 解析失败" }; }
  }

  updateConfig(config: Partial<AiAdapterConfig>): void { Object.assign(this.config, config); }
}