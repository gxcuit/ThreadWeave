import { t } from '../i18n';
import { createAnswerHeadingLevel } from './answer-headings';
import type {
  ContentBlock,
  ConversationTurn,
  CuratedDocument,
  MountRelation,
  NestedRenderStyle,
} from './models';

export function formatBlockForMarkdown(block: ContentBlock): string {
  const body = (block.editedMarkdown ?? block.rawMarkdown).trim();
  if (block.type === 'list-item' && block.listMeta) {
    // 若用户编辑时已自行带上了列表符号，则不重复拼接
    if (/^(\d+\.|[-*+])\s+/.test(body)) {
      return body;
    }
    const indentSpaces = ' '.repeat(Math.max(0, block.listMeta.indent - block.listMeta.marker.length - 1));
    return `${indentSpaces}${block.listMeta.marker} ${body}`;
  }
  return body;
}

/** Format one answer in block order, including multi-block selections and edits. */
export function createAnswerFormatter(addHeading: boolean) {
  const headingLevel = createAnswerHeadingLevel();
  let started = false;

  return (markdown: string) => {
    if (!markdown) return '';
    let fence = '';
    const lines = markdown.split('\n');
    for (const [index, line] of lines.entries()) {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,}|\$\$(?=\s*$))/)?.[1];
      if (fence) {
        if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
        continue;
      }
      if (marker) {
        fence = marker;
        continue;
      }
      lines[index] = line.replace(/^( {0,3})(#{1,6})(?=[ \t]|$)/, (_, indent, marks) =>
        indent + '#'.repeat(headingLevel(marks.length))
      );
    }
    if (!started && addHeading && !/^##(?:[ \t]|$)/.test(lines[0])) {
      lines.unshift(`## ${t('answerHeading')}`, '');
    }
    started = true;
    return lines.join('\n');
  };
}

export function summarizePromptOneLine(prompt: string): string {
  const oneLine = prompt.replace(/\s+/g, ' ').trim();
  return oneLine.length > 90 ? `${oneLine.slice(0, 88)}…` : oneLine;
}

function formatTurnBlocksBody(blocks: ContentBlock[]): string {
  const activeBlocks = blocks.filter((b) => !b.deleted);
  const parts: string[] = [];
  const formatAnswer = createAnswerFormatter(false);
  for (let i = 0; i < activeBlocks.length; i++) {
    const curr = activeBlocks[i];
    const prev = i > 0 ? activeBlocks[i - 1] : null;
    const formatted = formatAnswer(formatBlockForMarkdown(curr));
    if (!formatted) continue;

    if (prev && prev.type === 'list-item' && curr.type === 'list-item') {
      parts.push(formatted);
    } else if (parts.length > 0) {
      parts.push('', formatted);
    } else {
      parts.push(formatted);
    }
  }
  return parts.join('\n');
}

function prefixBlockquoteLines(content: string): string {
  return content
    .split('\n')
    .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
    .join('\n');
}

function indentEveryLine(content: string, spaces: number): string {
  if (spaces <= 0) return content;
  const pad = ' '.repeat(spaces);
  return content
    .split('\n')
    .map((line) => (line.trim() === '' ? '' : `${pad}${line}`))
    .join('\n');
}

function renderSingleMount(
  mount: MountRelation,
  sourceTurn: ConversationTurn,
  style: NestedRenderStyle,
  globalShowQuestion: boolean
): string {
  const showQuestion = globalShowQuestion && mount.includeQuestion;
  const question = sourceTurn.cleanUserPrompt.trim();
  const qSummary = summarizePromptOneLine(question);
  const answer = formatTurnBlocksBody(sourceTurn.assistantBlocks);
  // A nested label is only a preview, just like a main-turn heading.
  const answerBody = showQuestion && qSummary !== question
    ? `${prefixBlockquoteLines(question)}\n\n${answer}`
    : answer;
  const isCorrection = mount.mode === 'correction';

  if (style === 'details') {
    const label = isCorrection
      ? `🛠️ 修正${showQuestion ? `：${qSummary}` : '说明'}`
      : `💡 追问${showQuestion ? `：${qSummary}` : '补充'}`;
    return [
      '<details>',
      `<summary>${label}</summary>`,
      '',
      answerBody,
      '',
      '</details>',
    ].join('\n');
  }

  if (style === 'blockquote') {
    const header = isCorrection
      ? `**🛠️ 修正${showQuestion ? `：${qSummary}` : '说明'}**`
      : `**💡 追问${showQuestion ? `：${qSummary}` : '补充'}**`;
    return [
      `> ${header}`,
      '>',
      prefixBlockquoteLines(answerBody),
    ].join('\n');
  }

  // 默认 'callout' 风格（兼容 Obsidian / GitHub Alerts）
  const calloutTag = isCorrection ? '[!WARNING]' : '[!NOTE]';
  const titleText = isCorrection
    ? `🛠️ 修正${showQuestion ? `：${qSummary}` : '说明'}`
    : `💡 追问${showQuestion ? `：${qSummary}` : '补充'}`;

  return [
    `> ${calloutTag} ${titleText}`,
    prefixBlockquoteLines(answerBody),
  ].join('\n');
}

/**
 * 将编排后的 CuratedDocument 导出为结构化 Markdown 字符串
 */
export function renderCuratedMarkdown(doc: CuratedDocument): string {
  const { exportOptions } = doc;
  const turnMap = new Map(doc.turns.map((t) => [t.id, t]));
  const mountsByBlock = new Map<string, MountRelation[]>();

  for (const mount of doc.mounts) {
    // 若已将修正内容直接替换进原段落块正文，则不再在段落下方重复渲染同一条回答
    if (mount.mode === 'correction' && mount.applyReplacement) {
      continue;
    }
    const list = mountsByBlock.get(mount.targetBlockId) ?? [];
    list.push(mount);
    mountsByBlock.set(mount.targetBlockId, list);
  }

  for (const list of mountsByBlock.values()) {
    list.sort((a, b) => a.order - b.order);
  }

  const mainTurns = doc.turns.filter((t) => t.disposition === 'main');
  const excludedCount = doc.turns.filter((t) => t.disposition === 'excluded').length;
  const mountedCount = doc.turns.filter((t) => t.disposition === 'mounted').length;

  const lines: string[] = [];

  if (exportOptions.includeFrontmatter) {
    const safeTitle = doc.title.replace(/"/g, '\\"');
    lines.push(
      '---',
      `title: "${safeTitle}"`,
      `platform: ${doc.platform}`,
      `source: "${doc.sourceUrl}"`,
      `exported_at: "${new Date(doc.updatedAt || Date.now()).toISOString()}"`,
      `curation_stats: "main=${mainTurns.length}, mounted=${mountedCount}, excluded=${excludedCount}"`,
      '---',
      ''
    );
  }

  if (!exportOptions.includeUserPrompts || !mainTurns.some(turn => turn.cleanUserPrompt.trim())) {
    lines.push(`# ${doc.title}`, '');
  }

  mainTurns.forEach((turn, mainIdx) => {
    const showPrompt = exportOptions.includeUserPrompts && !!turn.cleanUserPrompt.trim();
    if (showPrompt) {
      const promptLines = turn.cleanUserPrompt.trim().split('\n');
      const headingSummary = summarizePromptOneLine(promptLines[0]);
      lines.push(`# ${mainIdx + 1}. ${headingSummary}`, '');
      if (promptLines.length > 1 || promptLines[0].length > 90) {
        lines.push(prefixBlockquoteLines(turn.cleanUserPrompt.trim()), '');
      }
    } else if (mainIdx > 0) {
      lines.push('---', '');
    }

    const formatAnswer = createAnswerFormatter(showPrompt);
    const blocks = turn.assistantBlocks.filter((b) => !b.deleted);
    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const block = blocks[bIdx];
      const nextBlock = bIdx + 1 < blocks.length ? blocks[bIdx + 1] : null;
      const renderedBlock = formatAnswer(formatBlockForMarkdown(block));
      if (renderedBlock) {
        lines.push(renderedBlock);
      }

      const attachedMounts = (mountsByBlock.get(block.id) ?? []).filter((m) =>
        turnMap.has(m.sourceTurnId)
      );

      if (attachedMounts.length > 0) {
        // 若挂载在列表项下，自动对齐该列表项正文的缩进空格，保证后续 2. / 3. 不断号！
        const nestIndent =
          block.type === 'list-item' && block.listMeta
            ? Math.max(2, block.listMeta.indent)
            : 0;

        for (const m of attachedMounts) {
          const sourceTurn = turnMap.get(m.sourceTurnId)!;
          const nestedMd = renderSingleMount(
            m,
            sourceTurn,
            exportOptions.nestedStyle,
            exportOptions.showMountedQuestion
          );
          lines.push('', indentEveryLine(nestedMd, nestIndent));
        }
        lines.push('');
      } else {
        // 相邻同级列表项之间紧凑相连，其余块之间保留空行分隔
        const bothListItems =
          block.type === 'list-item' && nextBlock?.type === 'list-item';
        if (!bothListItems) {
          lines.push('');
        }
      }
    }
  });

  return (
    lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

export function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return `${cleaned || 'curated-ai-chat'}.md`;
}
