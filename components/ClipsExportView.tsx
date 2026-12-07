import React, { useState } from 'react';
import {
  BookmarkCheck,
  Code2,
  Eye,
  PlusCircle,
  Trash2,
  X,
} from 'lucide-react';
import { sortClipsByDocumentOrder } from '@/utils/core/clip-exporter';
import type { CurationAction } from '@/utils/core/curation-reducer';
import { formatBlockForMarkdown } from '@/utils/core/markdown-exporter';
import type { CuratedDocument, ExportClip } from '@/utils/core/models';
import {
  addClip,
  clearClips,
  removeClip,
} from '@/utils/storage/session-store';
import { MarkdownPreview } from './MarkdownPreview';

interface Props {
  doc: CuratedDocument;
  clips: ExportClip[];
  clipsMarkdown: string;
  dispatch: React.Dispatch<CurationAction>;
}

export const ClipsExportView: React.FC<Props> = ({
  doc,
  clips,
  clipsMarkdown,
  dispatch,
}) => {
  const sortedClips = sortClipsByDocumentOrder(clips);
  const [previewRenderMode, setPreviewRenderMode] = useState<
    'rendered' | 'source'
  >('rendered');

  const handleClearAll = async () => {
    await clearClips(doc.conversationKey);
  };

  const handleRemoveOne = async (clipId: string) => {
    await removeClip(doc.conversationKey, clipId);
  };

  const handleQuickAddBlock = async (
    turnIndex: number,
    blockIndex: number
  ) => {
    const turn = doc.turns.find((t) => t.index === turnIndex);
    const block = turn?.assistantBlocks[blockIndex];
    if (!turn || !block) return;

    await addClip({
      conversationKey: doc.conversationKey,
      kind: 'block',
      turnIndex,
      blockIndex,
      blockFingerprint: block.fingerprint,
      blockType: block.type,
      markdown: formatBlockForMarkdown(block),
      userPrompt: turn.cleanUserPrompt,
    });
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
      {/* 左栏：已选摘录管理 + 快速从对话段落点选补充 */}
      <main className="overflow-y-auto p-5 lg:col-span-7 xl:col-span-7 cc-scrollbar space-y-5">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookmarkCheck className="h-4 w-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-900">
                仅导出已选内容（共 {sortedClips.length} 项摘录）
              </h2>
            </div>
            {sortedClips.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空已选</span>
              </button>
            )}
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            你可以在对话页面中：① <strong>划词选中任意文字</strong>点击「加入导出」；②{' '}
            <strong>鼠标移动到任意段落左侧</strong>点击「+ 添加此段」；也可以直接在下方快速勾选任意段落。
          </p>
        </div>

        {/* 已选摘录卡片列表 */}
        {sortedClips.length > 0 ? (
          <div className="space-y-3">
            {sortedClips.map((clip, i) => (
              <div
                key={clip.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                      摘录 {i + 1}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      第 {clip.turnIndex + 1} 轮 ·{' '}
                      {clip.kind === 'selection' ? '划词选区' : '整段添加'}
                    </span>
                    {clip.userPrompt && (
                      <span className="truncate max-w-[260px] text-[11px] text-slate-400">
                        {clip.userPrompt}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveOne(clip.id)}
                    title="移除此条摘录"
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 font-mono text-xs text-slate-800 cc-scrollbar">
                  {clip.markdown}
                </pre>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              当前还没有添加任何摘录片段
            </p>
            <p className="text-xs text-slate-500">
              关闭工作台回到对话页，划词点击「加入导出」或悬停段落左侧点击「+」，或在下方直接点选段落加入。
            </p>
          </div>
        )}

        {/* 工作台内快捷段落点选区 */}
        <details className="rounded-xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 select-none">
            在工作台内直接按段落快速勾选 / 取消（共 {doc.turns.length} 轮对话）
          </summary>
          <div className="mt-3 space-y-3">
            {doc.turns.map((turn) => (
              <div
                key={turn.id}
                className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 space-y-2"
              >
                <div className="text-xs font-semibold text-slate-700">
                  #{turn.index + 1} {turn.cleanUserPrompt}
                </div>
                <div className="space-y-1.5">
                  {turn.assistantBlocks.map((b, bIdx) => {
                    const matched = clips.find(
                      (c) =>
                        c.kind === 'block' &&
                        c.turnIndex === turn.index &&
                        c.blockFingerprint === b.fingerprint
                    );
                    const preview = formatBlockForMarkdown(b);
                    return (
                      <div
                        key={b.id}
                        className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          matched
                            ? 'border-emerald-300 bg-emerald-50/80'
                            : 'border-slate-200 bg-white hover:border-indigo-300'
                        }`}
                      >
                        <span className="line-clamp-2 flex-1 text-slate-700 font-mono text-[11px]">
                          {preview}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            matched
                              ? handleRemoveOne(matched.id)
                              : handleQuickAddBlock(turn.index, bIdx)
                          }
                          className={`shrink-0 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                            matched
                              ? 'bg-emerald-600 text-white hover:bg-rose-600'
                              : 'bg-slate-100 text-slate-700 hover:bg-indigo-600 hover:text-white'
                          }`}
                        >
                          <PlusCircle className="h-3 w-3" />
                          <span>{matched ? '已选' : '添加此段'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </details>
      </main>

      {/* 右栏：摘录导出预览与格式控制 */}
      <aside className="flex min-h-0 flex-col border-l border-slate-200 bg-slate-50/90 lg:col-span-5 xl:col-span-5">
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-b border-slate-200 bg-white p-3.5 text-xs text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={doc.exportOptions.includeFrontmatter}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_EXPORT_OPTIONS',
                  patch: { includeFrontmatter: e.target.checked },
                })
              }
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>YAML Frontmatter</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={doc.exportOptions.includeUserPrompts}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_EXPORT_OPTIONS',
                  patch: { includeUserPrompts: e.target.checked },
                })
              }
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>保留所属轮次提问标题</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 bg-slate-800 px-3.5 py-1.5 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3 w-3" />
            选择性导出预览（{clipsMarkdown.length} 字符）
          </span>
          <div
            className="inline-flex items-center rounded-md bg-slate-900/90 p-0.5"
            role="group"
            aria-label="摘录预览模式"
          >
            <button
              type="button"
              onClick={() => setPreviewRenderMode('rendered')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                previewRenderMode === 'rendered'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Eye className="h-3 w-3" />
              <span>渲染预览</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewRenderMode('source')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                previewRenderMode === 'source'
                  ? 'bg-slate-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Code2 className="h-3 w-3" />
              <span>源码</span>
            </button>
          </div>
        </div>

        {previewRenderMode === 'rendered' ? (
          <div className="flex-1 overflow-auto bg-white p-4 cc-scrollbar">
            <MarkdownPreview content={clipsMarkdown} />
          </div>
        ) : (
          <pre className="flex-1 overflow-auto bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100 cc-scrollbar whitespace-pre-wrap">
            {clipsMarkdown}
          </pre>
        )}
      </aside>
    </div>
  );
};
