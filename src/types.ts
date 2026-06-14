export enum DeadLinkType {
  NotFound = "not-found",
  Ambiguous = "ambiguous",
}

export interface DeadLink {
  id: string;
  type: DeadLinkType;
  sourceFile: string;
  lineNumber: number;
  colNumber: number;
  rawLink: string;
  linkTarget: string;
  displayAlias?: string;
  context: string;
  suggestedFix?: string;
  confidence?: number;
  aiReason?: string;
  ignored?: boolean;
  /** 链接中的前缀路径，如 concepts/ */
  linkPath?: string;
}

export interface RepairSnapshot {
  id: string;
  timestamp: number;
  description: string;
  changes: RepairChange[];
}

export interface RepairChange {
  file: string;
  line: number;
  oldText: string;
  newText: string;
}

export interface AiAnalysisResponse {
  fixType: "replace" | "ignore" | "remove_link";
  suggestedTarget?: string;
  confidence: number;
  reason: string;
}

export interface ScanStats {
  totalFiles: number;
  totalLinks: number;
  deadLinks: number;
  ambiguousLinks: number;
  ignoredCount: number;
  brokenLinks: DeadLink[];
  invalidLinks: DeadLink[];
}

export interface OllamaModel {
  name: string;
  modified_at: string;
  size: number;
}

export interface IgnoreEntry {
  file: string;
  target: string;
  timestamp: number;
}
