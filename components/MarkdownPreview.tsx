import React from 'react';

interface MarkdownPreviewProps {
  content: string;
  compact?: boolean;
  className?: string;
}

type CalloutKind = 'NOTE' | 'WARNING' | 'TIP' | 'IMPORTANT' | 'CAUTION';

const CALLOUT_STYLES: Record<
  CalloutKind,
  { container: string; title: string }
> = {
  NOTE: {
    container: 'border-indigo-300 bg-indigo-50/70 text-slate-800',
    title: 'text-indigo-800',
  },
  WARNING: {
    container: 'border-amber-300 bg-amber-50/70 text-slate-800',
    title: 'text-amber-900',
  },
  TIP: {
    container: 'border-emerald-300 bg-emerald-50/70 text-slate-800',
    title: 'text-emerald-800',
  },
  IMPORTANT: {
    container: 'border-purple-300 bg-purple-50/70 text-slate-800',
    title: 'text-purple-800',
  },
  CAUTION: {
    container: 'border-rose-300 bg-rose-50/70 text-slate-800',
    title: 'text-rose-800',
  },
};

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  );
}

/**
 * 解析行内 Markdown：行内代码、链接、粗体、斜体、删除线、行内公式
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // 匹配优先级：行内代码 > 链接 > 粗体 > 删除线 > 斜体 > 行内公式
  const tokenRegex =
    /`([^`\n]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|\*([^*\n]+?)\*|\$([^$\n]+?)\$/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-i-${tokenIdx++}`;
    if (match[1] !== undefined) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-slate-200/75 px-1 py-0.5 font-mono text-[0.88em] text-rose-700"
        >
          {match[1]}
        </code>
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (isSafeUrl(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-800"
          >
            {renderInline(label, `${key}-a`)}
          </a>
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[4] !== undefined || match[5] !== undefined) {
      const inner = match[4] ?? match[5];
      nodes.push(
        <strong key={key} className="font-semibold text-slate-900">
          {renderInline(inner, `${key}-b`)}
        </strong>
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <del key={key} className="text-slate-400 line-through">
          {renderInline(match[6], `${key}-s`)}
        </del>
      );
    } else if (match[7] !== undefined) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[7], `${key}-em`)}
        </em>
      );
    } else if (match[8] !== undefined) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-indigo-50 px-1 py-0.5 font-mono text-[0.88em] text-indigo-800"
        >
          {match[8]}
        </code>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function renderLinesWithBreaks(
  lines: string[],
  keyPrefix: string
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) out.push(<br key={`${keyPrefix}-br-${idx}`} />);
    out.push(...renderInline(line, `${keyPrefix}-l-${idx}`));
  });
  return out;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return (
    cells.length > 0 &&
    cells.every((c) => /^:?-{3,}:?$/.test(c))
  );
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right'> {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^```/.test(trimmed)) return true;
  if (/^\$\$/.test(trimmed)) return true;
  if (/^>/.test(trimmed)) return true;
  if (/^<details(?:\s|>|$)/i.test(trimmed)) return true;
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return true;
  if (/^(\s*)([-*+]|\d+\.)\s+/.test(line)) return true;
  if (
    trimmed.includes('|') &&
    idx + 1 < lines.length &&
    isTableSeparator(lines[idx + 1])
  ) {
    return true;
  }
  return false;
}

function renderBlocks(
  raw: string,
  keyPrefix: string,
  compact: boolean
): React.ReactNode[] {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  // 1. YAML Frontmatter（仅在文首出现）
  if (
    keyPrefix === 'root' &&
    lines[0]?.trim() === '---'
  ) {
    let endIdx = -1;
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === '---') {
        endIdx = j;
        break;
      }
    }
    if (endIdx > 0) {
      const fmLines = lines
        .slice(1, endIdx)
        .map((l) => l.trim())
        .filter(Boolean);
      elements.push(
        <div
          key={`${keyPrefix}-fm`}
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600"
        >
          <div className="mb-1 font-semibold uppercase tracking-wide text-slate-400">
            Frontmatter
          </div>
          <div className="space-y-0.5 font-mono">
            {fmLines.map((fmLine, idx) => (
              <div key={idx} className="break-all">
                {fmLine}
              </div>
            ))}
          </div>
        </div>
      );
      i = endIdx + 1;
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const blockKey = `${keyPrefix}-b-${i}`;

    // 2. Fenced code block
    const fenceMatch = trimmed.match(/^```([\w.+-]*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      elements.push(
        <div
          key={blockKey}
          className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900 text-slate-100"
        >
          {lang && (
            <div className="border-b border-slate-800 bg-slate-950/60 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed cc-scrollbar">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // 3. Display Math block $$ ... $$
    if (trimmed.startsWith('$$')) {
      const mathLines: string[] = [];
      if (trimmed.length > 2 && trimmed.endsWith('$$')) {
        mathLines.push(trimmed.slice(2, -2).trim());
        i++;
      } else {
        const restFirst = trimmed.slice(2).trim();
        if (restFirst) mathLines.push(restFirst);
        i++;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) {
          mathLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) {
          const closing = lines[i].trim().slice(0, -2).trim();
          if (closing) mathLines.push(closing);
          i++;
        }
      }
      elements.push(
        <pre
          key={blockKey}
          className="overflow-x-auto rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2 font-mono text-xs text-indigo-900 cc-scrollbar"
        >
          {mathLines.join('\n')}
        </pre>
      );
      continue;
    }

    // 4. <details> ... </details>
    if (/^<details(?:\s|>|$)/i.test(trimmed)) {
      const detailLines: string[] = [];
      i++;
      let depth = 1;
      while (i < lines.length && depth > 0) {
        const curTrim = lines[i].trim();
        if (/^<details(?:\s|>|$)/i.test(curTrim)) {
          depth++;
          detailLines.push(lines[i]);
        } else if (/^<\/details>/i.test(curTrim)) {
          depth--;
          if (depth > 0) detailLines.push(lines[i]);
        } else {
          detailLines.push(lines[i]);
        }
        i++;
      }

      let summaryText = '展开详情';
      const bodyLines: string[] = [];
      let foundSummary = false;
      for (const dl of detailLines) {
        const sumMatch = dl.trim().match(/^<summary>(.*?)<\/summary>$/i);
        if (!foundSummary && sumMatch) {
          summaryText = sumMatch[1].trim() || summaryText;
          foundSummary = true;
        } else {
          bodyLines.push(dl);
        }
      }

      elements.push(
        <details
          key={blockKey}
          open
          className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
        >
          <summary className="cursor-pointer select-none text-xs font-semibold text-slate-800">
            {renderInline(summaryText, `${blockKey}-sum`)}
          </summary>
          <div className="mt-2 space-y-2 border-t border-slate-200/70 pt-2">
            {renderBlocks(bodyLines.join('\n'), `${blockKey}-det`, true)}
          </div>
        </details>
      );
      continue;
    }

    // 5. Heading (# ~ ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClasses: Record<number, string> = {
        1: compact
          ? 'text-base font-bold text-slate-900'
          : 'text-lg font-bold text-slate-900 border-b border-slate-200 pb-1',
        2: compact
          ? 'text-sm font-bold text-slate-900'
          : 'text-base font-bold text-slate-900 pt-1',
        3: 'text-sm font-semibold text-slate-800',
        4: 'text-xs font-semibold text-slate-800',
        5: 'text-xs font-semibold text-slate-700',
        6: 'text-xs font-medium text-slate-600',
      };
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      elements.push(
        <Tag key={blockKey} className={headingClasses[level]}>
          {renderInline(text, `${blockKey}-h`)}
        </Tag>
      );
      i++;
      continue;
    }

    // 6. Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(
        <hr key={blockKey} className="my-2 border-t border-slate-200" />
      );
      i++;
      continue;
    }

    // 7. Blockquote / Callout (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }

      const calloutMatch = quoteLines[0]?.match(
        /^\[!(NOTE|WARNING|TIP|IMPORTANT|CAUTION)\]\s*(.*)$/i
      );

      if (calloutMatch) {
        const kind = calloutMatch[1].toUpperCase() as CalloutKind;
        const calloutTitle = calloutMatch[2].trim() || kind;
        const style = CALLOUT_STYLES[kind] ?? CALLOUT_STYLES.NOTE;
        const innerMd = quoteLines.slice(1).join('\n');
        elements.push(
          <div
            key={blockKey}
            className={`rounded-lg border-l-4 border px-3 py-2 text-xs ${style.container}`}
          >
            <div className={`font-semibold ${style.title}`}>
              {renderInline(calloutTitle, `${blockKey}-ct`)}
            </div>
            {innerMd.trim() && (
              <div className="mt-1.5 space-y-1.5">
                {renderBlocks(innerMd, `${blockKey}-cb`, true)}
              </div>
            )}
          </div>
        );
      } else {
        elements.push(
          <blockquote
            key={blockKey}
            className="space-y-1.5 border-l-3 border-slate-300 bg-slate-50/70 py-1.5 pl-3 pr-2 text-slate-700"
          >
            {renderBlocks(quoteLines.join('\n'), `${blockKey}-bq`, true)}
          </blockquote>
        );
      }
      continue;
    }

    // 8. GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      const aligns = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim().includes('|') &&
        lines[i].trim() !== ''
      ) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }

      elements.push(
        <div
          key={blockKey}
          className="overflow-x-auto rounded-lg border border-slate-200 cc-scrollbar"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-100/90 text-slate-700">
              <tr>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    style={{ textAlign: aligns[hIdx] ?? 'left' }}
                    className="border-b border-slate-200 px-2.5 py-1.5 font-semibold"
                  >
                    {renderInline(h, `${blockKey}-th-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/70">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      style={{ textAlign: aligns[cIdx] ?? 'left' }}
                      className="px-2.5 py-1.5 text-slate-700"
                    >
                      {renderInline(row[cIdx] ?? '', `${blockKey}-td-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 9. List (ordered / unordered) with nested indented continuation support
    const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const baseIndent = listMatch[1].length;
      const isOrdered = /^\d+\.$/.test(listMatch[2]);
      const startNum = isOrdered ? parseInt(listMatch[2], 10) || 1 : 1;
      const items: Array<{ firstLine: string; extraLines: string[] }> = [];

      while (i < lines.length) {
        const curLine = lines[i];
        const curMatch = curLine.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
        if (
          curMatch &&
          curMatch[1].length === baseIndent &&
          /^\d+\.$/.test(curMatch[2]) === isOrdered
        ) {
          items.push({ firstLine: curMatch[3], extraLines: [] });
          i++;
          continue;
        }

        // 列表项内部的缩进续行（例如挂载在列表项下的 callout / details / 子列表）
        if (items.length > 0) {
          if (curLine.trim() === '') {
            // 仅在下一行仍属于该列表项缩进或同级列表项时消费空行
            let lookAhead = i + 1;
            while (lookAhead < lines.length && lines[lookAhead].trim() === '') {
              lookAhead++;
            }
            const nextNonEmpty = lines[lookAhead];
            if (nextNonEmpty) {
              const nextIndent = nextNonEmpty.match(/^(\s*)/)?.[1].length ?? 0;
              const nextSameList = nextNonEmpty.match(/^(\s*)([-*+]|\d+\.)\s+/);
              if (nextIndent > baseIndent) {
                items[items.length - 1].extraLines.push('');
                i++;
                continue;
              }
              if (
                nextSameList &&
                nextSameList[1].length === baseIndent &&
                /^\d+\.$/.test(nextSameList[2]) === isOrdered
              ) {
                i++;
                continue;
              }
            }
            break;
          }

          const leadingSpaces = curLine.match(/^(\s*)/)?.[1].length ?? 0;
          if (leadingSpaces > baseIndent) {
            const stripCount = Math.min(leadingSpaces, baseIndent + 3);
            items[items.length - 1].extraLines.push(curLine.slice(stripCount));
            i++;
            continue;
          }
        }

        break;
      }

      const ListTag = isOrdered ? 'ol' : 'ul';
      elements.push(
        <ListTag
          key={blockKey}
          start={isOrdered && startNum !== 1 ? startNum : undefined}
          className={`${
            isOrdered ? 'list-decimal' : 'list-disc'
          } space-y-1.5 pl-5 text-slate-800`}
        >
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              <div>
                {renderInline(item.firstLine, `${blockKey}-li-${idx}`)}
              </div>
              {item.extraLines.some((l) => l.trim() !== '') && (
                <div className="mt-1.5 space-y-1.5">
                  {renderBlocks(
                    item.extraLines.join('\n'),
                    `${blockKey}-li-${idx}-sub`,
                    true
                  )}
                </div>
              )}
            </li>
          ))}
        </ListTag>
      );
      continue;
    }

    // 10. Normal paragraph
    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    elements.push(
      <p key={blockKey} className="leading-relaxed text-slate-800 break-words">
        {renderLinesWithBreaks(paraLines, `${blockKey}-p`)}
      </p>
    );
  }

  return elements;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`${
        compact ? 'space-y-1.5 text-sm' : 'space-y-3 text-sm'
      } text-slate-800 ${className}`}
    >
      {renderBlocks(content, 'root', compact)}
    </div>
  );
};
