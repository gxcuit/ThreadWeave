import React, { useState } from 'react';
import {
  Ban,
  Code2,
  Eye,
  FileCode2,
  GripVertical,
  ListFilter,
  Pin,
  RotateCcw,
  Unlink,
} from 'lucide-react';
import type { CurationAction } from '@/utils/core/curation-reducer';
import type {
  CuratedDocument,
  NestedRenderStyle,
  TurnDisposition,
} from '@/utils/core/models';
import { MarkdownPreview } from './MarkdownPreview';

interface Props {
  doc: CuratedDocument;
  markdownPreview: string;
  dispatch: React.Dispatch<CurationAction>;
  pendingMountTurnId: string | null;
  onSelectTurnForMount: (turnId: string) => void;
}

type StreamFilter = 'all' | TurnDisposition;

export const TurnStreamSidebar: React.FC<Props> = ({
  doc,
  markdownPreview,
  dispatch,
  pendingMountTurnId,
  onSelectTurnForMount,
}) => {
  const [activeTab, setActiveTab] = useState<'stream' | 'preview'>('stream');
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [previewRenderMode, setPreviewRenderMode] = useState<
    'rendered' | 'source'
  >('rendered');

  const mountBySource = new Map(doc.mounts.map((m) => [m.sourceTurnId, m]));
  const turnById = new Map(doc.turns.map((t) => [t.id, t]));

  const filteredTurns = doc.turns.filter((t) =>
    filter === 'all' ? true : t.disposition === filter
  );

  const counts = {
    all: doc.turns.length,
    main: doc.turns.filter((t) => t.disposition === 'main').length,
    mounted: doc.turns.filter((t) => t.disposition === 'mounted').length,
    excluded: doc.turns.filter((t) => t.disposition === 'excluded').length,
  };

  return (
    <aside className="flex h-full flex-col border-l border-slate-200 bg-slate-50/90">
      {/* 右栏顶部 Tab 切换 */}
      <div className="flex border-b border-slate-200 bg-white px-3 pt-2.5">
        <button
          type="button"
          onClick={() => setActiveTab('stream')}
          className={`flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-xs font-semibold transition ${
            activeTab === 'stream'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ListFilter className="h-3.5 w-3.5" />
          <span>对话流分拣 ({doc.turns.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('preview')}
          className={`flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-xs font-semibold transition ${
            activeTab === 'preview'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          <span>Markdown 实时预览</span>
        </button>
      </div>

      {activeTab === 'stream' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* 状态筛选胶囊 + 拖拽提示 */}
          <div className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2.5 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `全部 (${counts.all})`],
                  ['main', `主干 (${counts.main})`],
                  ['mounted', `已挂载 (${counts.mounted})`],
                  ['excluded', `跑偏剔除 (${counts.excluded})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    filter === key
                      ? 'bg-slate-800 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              提示：按住卡片可直接<strong>拖拽</strong>到左侧任意段落/列表项下，或点击「挂载到段落」点选目标。
            </p>
          </div>

          {/* 轮次卡片列表 */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 cc-scrollbar">
            {filteredTurns.map((turn) => {
              const isExcluded = turn.disposition === 'excluded';
              const isMounted = turn.disposition === 'mounted';
              const isPending = pendingMountTurnId === turn.id;
              const mountInfo = mountBySource.get(turn.id);
              const targetTurn = mountInfo
                ? turnById.get(mountInfo.targetTurnId)
                : undefined;
              const targetBlockIdx =
                targetTurn && mountInfo
                  ? targetTurn.assistantBlocks.findIndex(
                      (b) => b.id === mountInfo.targetBlockId
                    )
                  : -1;

              return (
                <div
                  key={turn.id}
                  draggable={!isExcluded}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/cc-turn-id', turn.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  className={`rounded-xl border p-3 transition ${
                    isPending
                      ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-300'
                      : isExcluded
                      ? 'border-slate-200 bg-slate-100/70 opacity-65'
                      : isMounted
                      ? 'border-indigo-200 bg-indigo-50/40'
                      : 'border-slate-200 bg-white shadow-sm hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {!isExcluded && (
                        <span
                          className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
                          title="按住拖拽至左侧目标段落"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        #{turn.index + 1}
                      </span>
                      {isExcluded && (
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                          已剔除跑偏
                        </span>
                      )}
                      {isMounted && targetTurn && (
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
                          已挂至 #{targetTurn.index + 1}·块{targetBlockIdx + 1}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {!isExcluded && !isMounted && counts.main > 1 && (
                        <button
                          type="button"
                          onClick={() => onSelectTurnForMount(turn.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                            isPending
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-600'
                          }`}
                        >
                          <Pin className="h-3 w-3" />
                          <span>{isPending ? '点选左栏中…' : '挂载到段落'}</span>
                        </button>
                      )}

                      {isMounted && (
                        <button
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'UNMOUNT_TURN',
                              sourceTurnId: turn.id,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                        >
                          <Unlink className="h-3 w-3" />
                          <span>放回主干</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_TURN_EXCLUDED',
                            turnId: turn.id,
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
                          isExcluded
                            ? 'border-emerald-300 bg-emerald-50 font-medium text-emerald-700 hover:bg-emerald-100'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600'
                        }`}
                      >
                        {isExcluded ? (
                          <>
                            <RotateCcw className="h-3 w-3" />
                            <span>恢复</span>
                          </>
                        ) : (
                          <>
                            <Ban className="h-3 w-3" />
                            <span>跑偏</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {turn.quotedSnippets.length > 0 && (
                    <p className="mt-1.5 truncate rounded border-l-2 border-indigo-300 bg-slate-100/80 px-2 py-0.5 text-[11px] text-slate-500">
                      引用：“{turn.quotedSnippets[0]}”
                    </p>
                  )}

                  <p
                    className={`mt-1.5 line-clamp-2 text-xs font-medium ${
                      isExcluded
                        ? 'line-through text-slate-400'
                        : 'text-slate-800'
                    }`}
                  >
                    {turn.cleanUserPrompt}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Markdown 实时预览与格式设置 */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-2.5 border-b border-slate-200 bg-white p-3.5 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                追问嵌套渲染样式
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['callout', 'Callout [!NOTE]'],
                    ['details', '<details> 折叠'],
                    ['blockquote', '> 标准引用'],
                  ] as Array<[NestedRenderStyle, string]>
                ).map(([styleKey, styleLabel]) => (
                  <button
                    key={styleKey}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'UPDATE_EXPORT_OPTIONS',
                        patch: { nestedStyle: styleKey },
                      })
                    }
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      doc.exportOptions.nestedStyle === styleKey
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {styleLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-[11px] text-slate-700">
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
                <span>保留主干提问标题</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={doc.exportOptions.showMountedQuestion}
                  onChange={(e) =>
                    dispatch({
                      type: 'UPDATE_EXPORT_OPTIONS',
                      patch: { showMountedQuestion: e.target.checked },
                    })
                  }
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>嵌套块显示追问问题</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 bg-slate-800 px-3.5 py-1.5 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3 w-3" />
              {previewRenderMode === 'rendered'
                ? 'Markdown 渲染预览'
                : '导出源码预览'}
              （{markdownPreview.length} 字符）
            </span>
            <div
              className="inline-flex items-center rounded-md bg-slate-900/90 p-0.5"
              role="group"
              aria-label="预览展示模式"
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
              <MarkdownPreview content={markdownPreview} />
            </div>
          ) : (
            <pre className="flex-1 overflow-auto bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100 cc-scrollbar whitespace-pre-wrap">
              {markdownPreview}
            </pre>
          )}
        </div>
      )}
    </aside>
  );
};
