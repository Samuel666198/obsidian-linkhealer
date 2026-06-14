import { TFile, Vault } from "obsidian";
import { DeadLink, DeadLinkType, ScanStats, IgnoreEntry } from "./types";
/**
 * 死链扫描器
 *
 * 核心原则：只有 [[链接目标]] 对应的 .md 文件不存在时，才判定为死链。
 * 精确匹配到现有文件的链接 → 完全跳过，不报告。
 * 模糊匹配（子串/编辑距离）→ 死链，附带建议供 AI/人工参考。
 * 完全无匹配 → 死链。
 *
 * 遵循 Obsidian Wiki 链接解析规则：
 * 1. [[文件]] → 搜索全库 basename 匹配（不区分大小写）
 * 2. [[路径/文件]] → 按相对路径搜索
 * 3. [[文件|显示名]] → | 前为链接目标
 * 4. [[文件#锚点]] / [[文件^块ID]] → #后为锚点/块引用，不影响文件匹配
 * 5. Obsidian 不支持子串匹配（只有精确 basename 匹配）
 */
export class DeadLinkScanner {
  private vaultFiles: TFile[] = [];
  /** key: 小写 basename, value: 文件列表 */
  private basenameIndex: Map<string, TFile[]> = new Map();
  /** key: 小写相对路径 (无 .md), value: 文件 */
  private pathIndex: Map<string, TFile> = new Map();
  /** 所有 basename 列表，用于子串模糊匹配 */
  private allBasenames: string[] = [];
  private excludeDirs: string[];
  private emptyFileNames: Set<string> = new Set();
  constructor(
    private vault: Vault,
    excludePaths: string,
    private ignoreList: IgnoreEntry[] = []
  ) {
    // 换行分割
    this.excludeDirs = excludePaths.split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length > 0);
  }
  async scanAll(): Promise<ScanStats> {
    this.vaultFiles = this.vault.getFiles().filter((f) => !this.isExcluded(f.path));
    this.buildIndex();
    this.emptyFileNames = new Set<string>();
    const allLinks: DeadLink[] = [];
    let totalLinks = 0;
    for (const file of this.vaultFiles) {
      if (file.extension !== "md") continue;
      const content = await this.vault.cachedRead(file);
      if (content.trim().length === 0) {
        this.emptyFileNames.add(file.basename.toLowerCase());
        this.emptyFileNames.add(file.path.replace(/\.md$/i, '').toLowerCase());
      }
      const links = this.extractLinks(content, file.path);
      totalLinks += links.length;
      allLinks.push(...links);
    }
    // 第一步：过滤掉占位符和已忽略
    let ignoredCount = 0;
    let invalidLinks: DeadLink[] = [];
    const filtered: DeadLink[] = [];
    for (const link of allLinks) {
      if (link.type === "placeholder") continue;
      if (link.type === "invalid") { invalidLinks.push(link); continue; }
      if (this.isIgnored(link)) { ignoredCount++; continue; }
      filtered.push(link);
    }
    // 第二步：对每个链接执行完整的死链判定
    const deadLinks: DeadLink[] = [];
    const ambiguousLinks: DeadLink[] = [];
    const falsePositives: DeadLink[] = []; // 精确命中，不应报告
    for (const link of filtered) {
      const result = this.resolveLink(link);
      if (result === "alive") {
        falsePositives.push(link);
      } else if (result === "dead" || result === "dead-with-suggestion") {
        deadLinks.push(link);
      } else if (result === "ambiguous") {
        ambiguousLinks.push(link);
      }
    }
    return {
      totalFiles: this.vaultFiles.length,
      totalLinks,
      deadLinks: deadLinks.length,
      ambiguousLinks: ambiguousLinks.length,
      ignoredCount,
      brokenLinks: [...deadLinks, ...ambiguousLinks],
      invalidLinks,
    };
  }
  /**
   * 解析链接，返回判定结果并直接修改 link 对象
   * - "alive": 链接正常，不应报告
   * - "dead": 死链
   * - "dead-with-suggestion": 死链但找到了模糊匹配建议
   * - "ambiguous": 存在多个同名文件，无法确定
   */
  private resolveLink(link: DeadLink): "alive" | "dead" | "dead-with-suggestion" | "ambiguous" {
    const targetLower = link.linkTarget.toLowerCase();
    const parts = targetLower.split("/");
    const fileName = parts[parts.length - 1].replace(/\.md$/i, "");
    const linkPath = parts.length > 1 ? parts.slice(0, -1).join("/") : undefined;

    // === ?? 1: ?????? ===
    // [[??/??]] ? ? pathIndex ???
    if (linkPath) {
      const pathKey = targetLower.replace(/\.md$/i, "");
      const pathMatch = this.pathIndex.get(pathKey);
      if (pathMatch) {
        // ???????????????
        if (this.emptyFileNames.has(pathKey)) {
          return "dead-with-suggestion";
        }
        return "alive";
      }
    }

    // === ?? 2: ?? basename ?? ===
    const exactFiles = this.basenameIndex.get(fileName);
    if (exactFiles && exactFiles.length > 0) {
      if (exactFiles.length === 1) {
        // ???????????????
        if (this.emptyFileNames.has(fileName)) {
          return "dead-with-suggestion";
        }
        return "alive";
      }
      // ?????? ? ??
      link.suggestedFix = exactFiles[0].basename;
      link.confidence = 0.5;
      link.linkPath = linkPath;
      return "ambiguous";
    }

    // === ?? 3: ???? ===
    const subStringMatches = this.allBasenames.filter((b) => b.includes(fileName) || fileName.includes(b));
    if (subStringMatches.length === 1) {
      const match = this.basenameIndex.get(subStringMatches[0])![0];
      link.suggestedFix = match.basename;
      link.confidence = 0.85;
      return "dead-with-suggestion";
    }
    if (subStringMatches.length > 1) {
      const first = this.basenameIndex.get(subStringMatches[0])![0];
      link.suggestedFix = first.basename;
      link.confidence = 0.4;
      link.linkPath = linkPath;
      return "ambiguous";
    }

    // === ?? 4: ???????? ===
    const fuzzy = this.fuzzyMatch(fileName);
    if (fuzzy) {
      link.suggestedFix = fuzzy.basename;
      link.confidence = fuzzy.similarity;
      return "dead-with-suggestion";
    }

    // === ????? ? ????? ===
    return "dead";
  }
  private isExcluded(path: string): boolean {
    return this.excludeDirs.some((dir) => {
      if (dir.endsWith("/") || dir.endsWith("\\")) {
        return path.startsWith(dir) || path.startsWith(dir.replace(/[\\/]$/, ""));
      }
      return path === dir || path.startsWith(dir + "/") || path.startsWith(dir + "\\");
    });
  }
  private isIgnored(link: DeadLink): boolean {
    return this.ignoreList.some((item) => item.file === link.sourceFile && item.target === link.linkTarget);
  }
  /** 建立文件名/路径索引 */
  private buildIndex(): void {
    this.basenameIndex.clear();
    this.pathIndex.clear();
    this.allBasenames = [];
    for (const file of this.vaultFiles) {
      const baseName = file.basename.toLowerCase();
      if (!this.basenameIndex.has(baseName)) {
        this.basenameIndex.set(baseName, []);
      }
      this.basenameIndex.get(baseName)!.push(file);
      this.allBasenames.push(baseName);
      // 路径索引：相对路径（无 .md 扩展名，小写）
      const pathKey = file.path.replace(/\.md$/i, "").toLowerCase();
      this.pathIndex.set(pathKey, file);
      // 也索引路径的每个段落（支持 [[concepts/笔记]] 中的 concepts/ 作为路径前缀）
      const pathParts = file.path.split("/");
      let prefix = "";
      for (let i = 0; i < pathParts.length - 1; i++) {
        prefix = prefix ? prefix + "/" + pathParts[i] : pathParts[i];
        const partialKey = prefix + "/" + file.basename.toLowerCase();
        if (!this.pathIndex.has(partialKey)) {
          this.pathIndex.set(partialKey, file);
        }
      }
    }
  }
  /** 从文本中提取链接 */
  private extractLinks(content: string, filePath: string): DeadLink[] {
    const links: DeadLink[] = [];
    const lines = content.split("\n");
    let inCodeBlock = false;
    let inMathBlock = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // 跳过代码块和数学块
      if (line.trimStart().startsWith("```")) { inCodeBlock = !inCodeBlock; continue; }
      if (line.trimStart().startsWith("$$")) { inMathBlock = !inMathBlock; continue; }
      if (inCodeBlock || inMathBlock) continue;
      // 跳过行内代码（反引号）
      const codeSegments: Array<{ start: number; end: number }> = [];
      let codeMatch: RegExpExecArray | null;
      const codeRe = /`+/g;
      while ((codeMatch = codeRe.exec(line)) !== null) {
        // 查找匹配的结束反引号
        const backtick = codeMatch[0];
        const endIdx = line.indexOf(backtick, codeMatch.index + backtick.length);
        if (endIdx !== -1) {
          codeSegments.push({ start: codeMatch.index, end: endIdx + backtick.length });
        }
      }
      // 提取所有 [[链接]]
      const wikiRegex = /\[\[([^\]]+?)(?:\|([^\]]+))?\]\]/g;
      let match: RegExpExecArray | null;
      while ((match = wikiRegex.exec(line)) !== null) {
        // 检查是否在反引号内
        const inCode = codeSegments.some((seg) => match!.index >= seg.start && match!.index < seg.end);
        if (inCode) continue;
        const fullMatch = match[0];
        const linkTarget = match[1].trim();
        const displayAlias = match[2] ? match[2].trim() : undefined;
        // 检查是否为占位符
        const isPlaceholder = this.isPlaceholder(linkTarget);
        if (isPlaceholder) {
          links.push({
            id: filePath + ":" + i + ":" + match.index,
            type: "invalid" as any,
            sourceFile: filePath,
            lineNumber: i,
            colNumber: match.index,
            rawLink: fullMatch,
            linkTarget,
            displayAlias,
            context: line.substring(0, 300),
          });
          continue;
        }
        links.push({
          id: filePath + ":" + i + ":" + match.index,
          type: DeadLinkType.NotFound,
          sourceFile: filePath,
          lineNumber: i,
          colNumber: match.index,
          rawLink: fullMatch,
          linkTarget,
          displayAlias,
          context: line.substring(0, 300),
        });
      }
    }
    return links;
  }
  /** Levenshtein 模糊匹配，取最佳且 > 0.7 */
  private fuzzyMatch(target: string): { basename: string; similarity: number } | null {
    let best: { basename: string; similarity: number } | null = null;
    for (const base of this.allBasenames) {
      const sim = this.similarity(target, base);
      if (sim > 0.7 && (!best || sim > best.similarity)) {
        best = { basename: base, similarity: sim };
      }
    }
    return best;
  }
  private levenshtein(a: string, b: string): number {
    const m: number[][] = [];
    for (let i = 0; i <= b.length; i++) m[i] = [i];
    for (let j = 0; j <= a.length; j++) m[0][j] = j;
    for (let i = 1; i <= b.length; i++)
      for (let j = 1; j <= a.length; j++)
        m[i][j] = b[i - 1] === a[j - 1] ? m[i - 1][j - 1] : Math.min(m[i - 1][j - 1] + 1, m[i][j - 1] + 1, m[i - 1][j] + 1);
    return m[b.length][a.length];
  }
  private similarity(a: string, b: string): number {
    const d = this.levenshtein(a.toLowerCase(), b.toLowerCase());
    const max = Math.max(a.length, b.length);
    return max === 0 ? 1 : 1 - d / max;
  }
  /** 占位符检测 */
  private isPlaceholder(target: string): boolean {
    const patterns = [
      /^文件\d*$/,
      /^文件名\d*$/,
      /^知识文件\d*$/,
      /^xxx$/i,
      /^example/i,
      /^示例/,
      /^占位/,
      /^\.\.\.$/,
      /^source\d*$/i,
      /^summary\d*$/i,
      /^filename$/i,
      /^概念\d*$/,
      /^来源\d*$/,
      /^论文\d*$/,
      /^主题页\d*$/,
      /^新文件$/,
      /^关联文件\d*$/,
      /^预期文件名$/,
      /^对应wiki文件名$/,
      /^concept\d*$/i,
      /^提取的概念页$/,
      /^预期的概念页$/,
      /^双向链接$/,
      /^projects\//i,
    ];
    return patterns.some((p) => p.test(target));
  }
}
/** 导出 Levenshtein 供 link-resolver 使用 */
export { DeadLinkScanner as Scanner };
