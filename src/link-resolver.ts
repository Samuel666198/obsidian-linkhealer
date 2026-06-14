import { DeadLink } from "./types";

/**
 * 链接解析与匹配器
 * 提供多级匹配策略：精确 → 去扩展名 → 非严格 → 编辑距离
 */
export class LinkResolver {
  /**
   * 计算 Levenshtein 编辑距离
   */
  levenshtein(a: string, b: string): number {
    const matrix: number[][] = [];

    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }

    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1, // 替换
            matrix[i][j - 1] + 1,     // 插入
            matrix[i - 1][j] + 1      // 删除
          );
        }
      }
    }

    return matrix[b.length][a.length];
  }

  /**
   * 计算归一化相似度（0-1）
   */
  similarity(a: string, b: string): number {
    const dist = this.levenshtein(a.toLowerCase(), b.toLowerCase());
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - dist / maxLen;
  }

  /**
   * 对死链进行模糊匹配，返回 Top N 候选
   */
  fuzzyMatch(
    deadLink: DeadLink,
    allFiles: string[],
    topN: number = 3
  ): { basename: string; similarity: number; path: string }[] {
    const target = deadLink.linkTarget.toLowerCase();

    // 先做包含匹配（非严格）
    const candidates = allFiles
      .filter((f) => f.endsWith(".md"))
      .map((f) => {
        const basename = f.split("/").pop()?.replace(/\.md$/, "") || "";
        const baseLower = basename.toLowerCase();
        let sim = this.similarity(target, baseLower);

        // 包含匹配加成
        if (baseLower.includes(target) || target.includes(baseLower)) {
          sim = Math.max(sim, 0.7);
        }

        return { basename, similarity: sim, path: f };
      })
      .filter((c) => c.similarity > 0.3)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topN);

    return candidates;
  }

  /**
   * 返回修复建议（自动匹配结果）
   */
  autoSuggest(
    deadLink: DeadLink,
    allFiles: string[]
  ): { suggestedFix: string | undefined; confidence: number } {
    // 已经是精确匹配
    if (deadLink.confidence && deadLink.confidence >= 1) {
      return { suggestedFix: deadLink.suggestedFix, confidence: deadLink.confidence };
    }

    // 占位符不做自动匹配
    if (deadLink.type.toString() === "placeholder") {
      return { suggestedFix: undefined, confidence: 0 };
    }

    const matches = this.fuzzyMatch(deadLink, allFiles, 1);
    if (matches.length > 0 && matches[0].similarity > 0.6) {
      return {
        suggestedFix: matches[0].basename,
        confidence: matches[0].similarity,
      };
    }

    return { suggestedFix: undefined, confidence: 0 };
  }
}
