export type PlatformId = 'chatgpt' | 'gemini' | 'playground';

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'list-item'
  | 'code'
  | 'table'
  | 'blockquote'
  | 'math';

export type TurnDisposition =
  | 'main'      // 保留在主干对话流中
  | 'mounted'   // 已挂载到前文具体段落/列表项下，不在主干末尾重复输出
  | 'excluded'; // 标记为跑偏/错误轮次，在导出与 AI 重构上下文中剔除

export type MountMode =
  | 'followup'    // 追问补充：嵌套在目标块正下方
  | 'correction'; // 修正勘误：可展示为勘误块，或一键替换目标块原文

export type MatchOrigin =
  | 'selection-anchor' // 通过「💬 针对此段追问」精确记录的锚点
  | 'quote-detected'   // 从历史提问引用块自动识别匹配的锚点
  | 'manual'           // 用户通过拖拽或菜单手动挂载
  | 'ai-suggested';    // AI 辅助建议挂载

export type NestedRenderStyle = 'callout' | 'details' | 'blockquote';

export interface ListMeta {
  ordered: boolean;
  marker: string; // 例如 "1." 或 "-"
  indent: number; // 内容缩进空格数，如 "1. " 为 3，"- " 为 2
}

export interface ContentBlock {
  id: string;
  type: BlockType;
  rawMarkdown: string;
  editedMarkdown?: string;
  replacedByTurnId?: string;
  deleted?: boolean;
  fingerprint: string;
  listMeta?: ListMeta;
}

export interface MountRelation {
  id: string;
  sourceTurnId: string;
  targetTurnId: string;
  targetBlockId: string;
  mode: MountMode;
  applyReplacement: boolean;
  includeQuestion: boolean;
  matchOrigin: MatchOrigin;
  order: number;
}

export interface PendingQuoteAnchor {
  id: string;
  conversationKey: string;
  targetTurnIndex: number;
  targetBlockFingerprint: string;
  quotedText: string;
  createdAt: number;
}

/**
 * 选择性导出的「摘录」：来自划词选区或段落左侧「+」按钮
 */
export type ClipKind = 'selection' | 'block';

export interface SelectionHighlightAnchor {
  rootKey: string;
  start: number;
  end: number;
  text: string;
}

export interface ExportClip {
  /** Optional for compatibility with clips saved before highlighting was added. */
  highlight?: SelectionHighlightAnchor;
  id: string;
  conversationKey: string;
  kind: ClipKind;
  turnIndex: number;
  /** 所属段落块在该轮回答中的序号，用于按原文顺序排序 */
  blockIndex: number;
  blockFingerprint?: string;
  blockType?: BlockType;
  /** 已格式化好的 Markdown 片段（列表项含序号） */
  markdown: string;
  /** 该轮用户提问（用于导出时生成小节标题） */
  userPrompt: string;
  createdAt: number;
}

/** 导出范围：全部会话 / 仅摘录内容 */
export type ExportScope = 'all' | 'clips';

export interface ConversationTurn {
  id: string;
  index: number;
  userPrompt: string;
  cleanUserPrompt: string;
  quotedSnippets: string[];
  assistantBlocks: ContentBlock[];
  disposition: TurnDisposition;
}

export interface ExportOptions {
  nestedStyle: NestedRenderStyle;
  includeFrontmatter: boolean;
  includeUserPrompts: boolean;
  showMountedQuestion: boolean;
}

export interface CuratedDocument {
  conversationKey: string;
  platform: PlatformId;
  title: string;
  sourceUrl: string;
  turns: ConversationTurn[];
  mounts: MountRelation[];
  exportOptions: ExportOptions;
  aiDraftMarkdown?: string;
  updatedAt: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  nestedStyle: 'callout',
  includeFrontmatter: true,
  includeUserPrompts: true,
  showMountedQuestion: true,
};
