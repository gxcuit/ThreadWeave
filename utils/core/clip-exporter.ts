import { createAnswerFormatter, summarizePromptOneLine } from './markdown-exporter';
import type { ExportClip, ExportOptions } from './models';

export interface ClipExportMeta {
  title: string;
  platform: string;
  sourceUrl: string;
}

/** 按原文顺序排序：轮次 → 段落序号 → 添加时间 */
export function sortClipsByDocumentOrder(clips: ExportClip[]): ExportClip[] {
  return [...clips].sort(
    (a, b) =>
      a.turnIndex - b.turnIndex ||
      a.blockIndex - b.blockIndex ||
      a.createdAt - b.createdAt
  );
}

/**
 * 仅将用户选中的「摘录」导出为 Markdown（按原对话顺序，按轮次分组）
 */
export function renderClipsMarkdown(
  meta: ClipExportMeta,
  clips: ExportClip[],
  options: Pick<ExportOptions, 'includeFrontmatter' | 'includeUserPrompts'>
): string {
  const sorted = sortClipsByDocumentOrder(clips);
  const lines: string[] = [];

  if (options.includeFrontmatter) {
    const safeTitle = meta.title.replace(/"/g, '\\"');
    lines.push(
      '---',
      `title: "${safeTitle}"`,
      `platform: ${meta.platform}`,
      `source: "${meta.sourceUrl}"`,
      `exported_at: "${new Date().toISOString()}"`,
      `export_scope: "clips=${sorted.length}"`,
      '---',
      ''
    );
  }

  if (!options.includeUserPrompts || !sorted.some(clip => clip.markdown.trim() && clip.userPrompt.trim())) {
    lines.push(`# ${meta.title}`, '');
  }

  let formatAnswer = createAnswerFormatter(false);
  let currentTurn = -1;
  let sectionNo = 0;
  let prevClip: ExportClip | null = null;

  for (const clip of sorted) {
    const body = clip.markdown.trim();
    if (!body) continue;

    if (clip.turnIndex !== currentTurn) {
      currentTurn = clip.turnIndex;
      sectionNo += 1;
      prevClip = null;
      const showPrompt = options.includeUserPrompts && !!clip.userPrompt.trim();
      formatAnswer = createAnswerFormatter(showPrompt);
      if (showPrompt) {
        lines.push(`# ${sectionNo}. ${summarizePromptOneLine(clip.userPrompt)}`, '');
      } else if (sectionNo > 1) {
        lines.push('---', '');
      }
    }

    // 同一轮中相邻的列表项紧凑相连，保持列表连续
    const compactWithPrev =
      prevClip?.blockType === 'list-item' &&
      clip.blockType === 'list-item' &&
      clip.blockIndex === prevClip.blockIndex + 1;

    if (compactWithPrev && lines[lines.length - 1] === '') {
      lines.pop();
    }
    lines.push(formatAnswer(body), '');
    prevClip = clip;
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
