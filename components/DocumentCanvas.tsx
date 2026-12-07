import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Code2,
  CornerDownRight,
  Edit3,
  Eye,
  Link2,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlink,
  Wrench,
} from 'lucide-react';
import type { CurationAction } from '@/utils/core/curation-reducer';
import { formatBlockForMarkdown } from '@/utils/core/markdown-exporter';
import type {
  ContentBlock,
  ConversationTurn,
  CuratedDocument,
  MatchOrigin,
  MountRelation,
} from '@/utils/core/models';
import { MarkdownPreview } from './MarkdownPreview';

interface Props {
  doc: CuratedDocument;
  dispatch: React.Dispatch<CurationAction>;
  pendingMountTurnId: string | null;
  onCancelPendingMount: () => void;
  onCompletePendingMount: () => void;
}

const BLOCK_TYPE_LABELS: Record<ContentBlock['type'], string> = {
  heading: '标题',
  paragraph: '段落',
  'list-item': '列表项',
  code: '代码块',
  table: '表格',
  blockquote: '引用',
  math: '公式',
};

const ORIGIN_BADGES: Record<
  MatchOrigin,
  { label: string; className: string }
> = {
  'selection-anchor': {
    label: '划词锚点绑定',
    className: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  },
  'quote-detected': {
    label: '引用自动识别',
    className: 'bg-sky-100 text-sky-700 border-sky-200',
  },
  manual: {
    label: '手动挂载',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  'ai-suggested': {
    label: 'AI 建议',
    className: 'bg-purple-100 text-purple-700 border-purple-200',
  },
};

export const DocumentCanvas: React.FC<Props> = ({
  doc,
  dispatch,
  pendingMountTurnId,
  onCancelPendingMount,
  onCompletePendingMount,
}) => {
  const [dragOverBlockId, setDragOverBlockId] = useState<string | null>(null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [renderMarkdown, setRenderMarkdown] = useState(true);

  const turnById = new Map<string, ConversationTurn>(
    doc.turns.map((t) => [t.id, t])
  );
  const mainTurns = doc.turns.filter((t) => t.disposition === 'main');
  const pendingSourceTurn = pendingMountTurnId
    ? turnById.get(pendingMountTurnId) ?? null
    : null;

  const mountsByBlock = new Map<string, MountRelation[]>();
  for (const m of doc.mounts) {
    const arr = mountsByBlock.get(m.targetBlockId) ?? [];
    arr.push(m);
    mountsByBlock.set(m.targetBlockId, arr);
  }
  for (const arr of mountsByBlock.values()) {
    arr.sort((a, b) => a.order - b.order);
  }

  const startEditBlock = (block: ContentBlock) => {
    setEditingBlockId(block.id);
    setEditDraft(block.editedMarkdown ?? block.rawMarkdown);
  };

  const saveEditBlock = (turnId: string, blockId: string) => {
    dispatch({
      type: 'EDIT_BLOCK_MARKDOWN',
      turnId,
      blockId,
      markdown: editDraft,
    });
    setEditingBlockId(null);
  };

  const handleDropOnBlock = (
    e: React.DragEvent,
    targetTurnId: string,
    targetBlockId: string
  ) => {
    e.preventDefault();
    setDragOverBlockId(null);
    const sourceTurnId = e.dataTransfer.getData('text/cc-turn-id');
    if (!sourceTurnId || sourceTurnId === targetTurnId) return;

    dispatch({
      type: 'MOUNT_TURN_TO_BLOCK',
      sourceTurnId,
      targetTurnId,
      targetBlockId,
      mode: 'followup',
      matchOrigin: 'manual',
    });
  };

  if (mainTurns.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-10 text-center text-slate-500">
        <p className="text-base font-medium text-slate-700">
          当前没有保留的主干对话轮次
        </p>
        <p className="mt-1 text-xs text-slate-500">
          请在右侧「对话流分拣」面板中恢复至少一轮主干对话。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* 顶部画布视图模式切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/90 px-4 py-2 text-xs">
        <span className="text-slate-500">
          支持对任意段落进行<strong>编辑</strong>、<strong>删除/恢复</strong>或<strong>挂载追问</strong>
        </span>
        <div
          className="inline-flex items-center rounded-lg bg-slate-100 p-0.5"
          role="group"
          aria-label="画布段落显示模式"
        >
          <button
            type="button"
            onClick={() => setRenderMarkdown(true)}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              renderMarkdown
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>渲染预览</span>
          </button>
          <button
            type="button"
            onClick={() => setRenderMarkdown(false)}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              !renderMarkdown
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Code2 className="h-3 w-3" />
            <span>Markdown 源码</span>
          </button>
        </div>
      </div>

      {pendingSourceTurn && (
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 rounded-xl border border-indigo-300 bg-indigo-50/95 px-4 py-3 shadow-sm backdrop-blur">
          <div className="text-xs text-indigo-900">
            <span className="font-semibold">
              正在为「轮次 #{pendingSourceTurn.index + 1}」选择目标段落：
            </span>
            <span className="ml-1 text-indigo-700">
              {pendingSourceTurn.cleanUserPrompt.slice(0, 65)}
              {pendingSourceTurn.cleanUserPrompt.length > 65 ? '…' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelPendingMount}
            className="shrink-0 rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
          >
            取消选择
          </button>
        </div>
      )}

      {mainTurns.map((turn, mainIdx) => {
        const deletedCount = turn.assistantBlocks.filter(
          (b) => b.deleted
        ).length;
        const activeCount = turn.assistantBlocks.length - deletedCount;

        return (
        <section
          key={turn.id}
          className="rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          {/* 主干提问头部 */}
          <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 rounded-t-2xl">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-white">
                  主干 #{mainIdx + 1}（原第 {turn.index + 1} 轮）
                </span>
                <span className="text-xs text-slate-400">
                  {deletedCount > 0
                    ? `保留 ${activeCount} / ${turn.assistantBlocks.length} 段（已删 ${deletedCount} 段）`
                    : `共 ${turn.assistantBlocks.length} 个可挂载语义块`}
                </span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm font-semibold text-slate-800">
                {turn.cleanUserPrompt}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                dispatch({ type: 'TOGGLE_TURN_EXCLUDED', turnId: turn.id })
              }
              className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
              title="将本轮标记为跑偏并从导出中剔除"
            >
              剔除本轮
            </button>
          </header>

          {/* 回答语义块列表 */}
          <div className="divide-y divide-slate-100 px-5 py-2">
            {turn.assistantBlocks.map((block, bIdx) => {
              const isDeleted = Boolean(block.deleted);
              const isDragTarget = !isDeleted && dragOverBlockId === block.id;
              const isEditing = !isDeleted && editingBlockId === block.id;
              const isEdited = block.editedMarkdown !== undefined;
              const attachedMounts = mountsByBlock.get(block.id) ?? [];
              const canAcceptPending =
                !isDeleted &&
                Boolean(pendingSourceTurn) &&
                pendingSourceTurn?.id !== turn.id;
              const formattedBlock = formatBlockForMarkdown(block);

              return (
                <div
                  key={block.id}
                  onDragOver={(e) => {
                    if (isDeleted) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverBlockId !== block.id) {
                      setDragOverBlockId(block.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverBlockId === block.id) {
                      setDragOverBlockId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (isDeleted) return;
                    handleDropOnBlock(e, turn.id, block.id);
                  }}
                  className={`group py-3.5 transition ${
                    isDragTarget
                      ? 'rounded-xl bg-indigo-50/80 px-3 ring-2 ring-dashed ring-indigo-500'
                      : isDeleted
                      ? 'opacity-65'
                      : ''
                  }`}
                >
                  {/* 段落元信息与快捷操作条 */}
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                        {block.type === 'list-item' && block.listMeta
                          ? `列表项 ${block.listMeta.marker}`
                          : `${BLOCK_TYPE_LABELS[block.type]} #${bIdx + 1}`}
                      </span>
                      {isDeleted && (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                          已删除（导出时跳过）
                        </span>
                      )}
                      {!isDeleted && isEdited && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          {block.replacedByTurnId
                            ? '已应用修正替换'
                            : '已手动修订'}
                        </span>
                      )}
                      {isDragTarget && (
                        <span className="text-xs font-medium text-indigo-600">
                          松开鼠标：将追问挂载到此段下方
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 opacity-80 transition group-hover:opacity-100">
                      {canAcceptPending && pendingSourceTurn && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              dispatch({
                                type: 'MOUNT_TURN_TO_BLOCK',
                                sourceTurnId: pendingSourceTurn.id,
                                targetTurnId: turn.id,
                                targetBlockId: block.id,
                                mode: 'followup',
                                matchOrigin: 'manual',
                              });
                              onCompletePendingMount();
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-indigo-700"
                          >
                            <CornerDownRight className="h-3 w-3" />
                            <span>作为追问嵌套于此</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dispatch({
                                type: 'MOUNT_TURN_TO_BLOCK',
                                sourceTurnId: pendingSourceTurn.id,
                                targetTurnId: turn.id,
                                targetBlockId: block.id,
                                mode: 'correction',
                                applyReplacement: true,
                                matchOrigin: 'manual',
                              });
                              onCompletePendingMount();
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-amber-700"
                          >
                            <Wrench className="h-3 w-3" />
                            <span>作为修正替换此段</span>
                          </button>
                        </>
                      )}

                      {!isDeleted && !isEditing && (
                        <button
                          type="button"
                          onClick={() => startEditBlock(block)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>编辑</span>
                        </button>
                      )}

                      {!isDeleted && isEdited && !isEditing && (
                        <button
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'RESTORE_ORIGINAL_BLOCK',
                              turnId: turn.id,
                              blockId: block.id,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 hover:bg-amber-100"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>恢复原文</span>
                        </button>
                      )}

                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingBlockId === block.id) {
                              setEditingBlockId(null);
                            }
                            dispatch({
                              type: 'TOGGLE_BLOCK_DELETED',
                              turnId: turn.id,
                              blockId: block.id,
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
                            isDeleted
                              ? 'border-emerald-300 bg-emerald-50 font-medium text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600'
                          }`}
                          title={
                            isDeleted
                              ? '恢复该段落到导出内容'
                              : '删除该段落（不导出，可随时恢复）'
                          }
                        >
                          {isDeleted ? (
                            <>
                              <RotateCcw className="h-3 w-3" />
                              <span>恢复段落</span>
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-3 w-3" />
                              <span>删除</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 段落正文或内联编辑器 */}
                  {isDeleted ? (
                    <div className="rounded-lg border border-dashed border-rose-200 bg-rose-50/40 px-3 py-1.5 text-xs text-slate-400 line-through truncate">
                      {formattedBlock}
                    </div>
                  ) : isEditing ? (
                    <div className="space-y-2 rounded-xl border border-indigo-200 bg-slate-50 p-3">
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={Math.max(3, editDraft.split('\n').length + 1)}
                        className="w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingBlockId(null)}
                          className="rounded-md border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEditBlock(turn.id, block.id)}
                          className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                        >
                          保存修改
                        </button>
                      </div>
                    </div>
                  ) : renderMarkdown ? (
                    <div className="rounded-lg bg-slate-50/60 px-3 py-2">
                      <MarkdownPreview content={formattedBlock} compact />
                    </div>
                  ) : (
                    <pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-50/60 px-3 py-2 font-mono text-xs leading-relaxed text-slate-800">
                      {formattedBlock}
                    </pre>
                  )}

                  {/* 挂载在此段落正下方的追问 / 修正卡片列表 */}
                  {attachedMounts.length > 0 && (
                    <div className="mt-2.5 ml-5 space-y-2.5 border-l-2 border-indigo-300 pl-3.5">
                      {attachedMounts.map((mount, mIdx) => {
                        const sourceTurn = turnById.get(mount.sourceTurnId);
                        if (!sourceTurn) return null;
                        const originBadge = ORIGIN_BADGES[mount.matchOrigin];
                        const isCorrection = mount.mode === 'correction';

                        return (
                          <div
                            key={mount.id}
                            className={`rounded-xl border p-3 text-xs shadow-sm ${
                              isCorrection
                                ? 'border-amber-200 bg-amber-50/60'
                                : 'border-indigo-100 bg-indigo-50/45'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                                    isCorrection
                                      ? 'bg-amber-200/80 text-amber-900'
                                      : 'bg-indigo-200/70 text-indigo-900'
                                  }`}
                                >
                                  {isCorrection ? (
                                    <Wrench className="h-3 w-3" />
                                  ) : (
                                    <Sparkles className="h-3 w-3" />
                                  )}
                                  <span>
                                    {isCorrection ? '修正轮次' : '追问补充'} #
                                    {sourceTurn.index + 1}
                                  </span>
                                </span>

                                <span
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${originBadge.className}`}
                                >
                                  <Link2 className="h-2.5 w-2.5" />
                                  {originBadge.label}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1">
                                {/* 模式切换：追问嵌套 / 修正说明块 / 直接替换原段 */}
                                <select
                                  value={
                                    mount.mode === 'correction' &&
                                    mount.applyReplacement
                                      ? 'replace'
                                      : mount.mode
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === 'replace') {
                                      dispatch({
                                        type: 'UPDATE_MOUNT',
                                        mountId: mount.id,
                                        patch: {
                                          mode: 'correction',
                                          applyReplacement: true,
                                        },
                                      });
                                    } else if (val === 'correction') {
                                      dispatch({
                                        type: 'UPDATE_MOUNT',
                                        mountId: mount.id,
                                        patch: {
                                          mode: 'correction',
                                          applyReplacement: false,
                                        },
                                      });
                                    } else {
                                      dispatch({
                                        type: 'UPDATE_MOUNT',
                                        mountId: mount.id,
                                        patch: {
                                          mode: 'followup',
                                          applyReplacement: false,
                                        },
                                      });
                                    }
                                  }}
                                  className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 focus:outline-none"
                                >
                                  <option value="followup">
                                    作为追问块嵌套
                                  </option>
                                  <option value="correction">
                                    作为修正说明块嵌套
                                  </option>
                                  <option value="replace">
                                    直接替换上方原段落
                                  </option>
                                </select>

                                {attachedMounts.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={mIdx === 0}
                                      onClick={() =>
                                        dispatch({
                                          type: 'MOVE_MOUNT_ORDER',
                                          mountId: mount.id,
                                          direction: 'up',
                                        })
                                      }
                                      className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-35"
                                      title="上移"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={
                                        mIdx === attachedMounts.length - 1
                                      }
                                      onClick={() =>
                                        dispatch({
                                          type: 'MOVE_MOUNT_ORDER',
                                          mountId: mount.id,
                                          direction: 'down',
                                        })
                                      }
                                      className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-35"
                                      title="下移"
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    dispatch({
                                      type: 'UNMOUNT_TURN',
                                      sourceTurnId: mount.sourceTurnId,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                                  title="取消挂载，放回主干列表"
                                >
                                  <Unlink className="h-3 w-3" />
                                  <span>取消挂载</span>
                                </button>
                              </div>
                            </div>

                            <p className="mt-1.5 font-medium text-slate-700">
                              问：{sourceTurn.cleanUserPrompt}
                            </p>

                            {mount.mode === 'correction' &&
                            mount.applyReplacement ? (
                              <p className="mt-1 text-[11px] text-amber-800">
                                ✓ 该轮修正内容已直接覆盖上方原段落（导出时不会重复输出本卡片）。
                              </p>
                            ) : (
                              <div className="mt-1.5 max-h-40 overflow-y-auto rounded bg-white/85 p-2 text-xs text-slate-700 cc-scrollbar">
                                {renderMarkdown ? (
                                  <MarkdownPreview
                                    content={sourceTurn.assistantBlocks
                                      .filter((b) => !b.deleted)
                                      .map((b) => formatBlockForMarkdown(b))
                                      .join('\n\n')}
                                    compact
                                  />
                                ) : (
                                  <div className="whitespace-pre-wrap font-mono">
                                    {sourceTurn.assistantBlocks
                                      .filter((b) => !b.deleted)
                                      .map((b) => formatBlockForMarkdown(b))
                                      .join('\n\n')}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        );
      })}
    </div>
  );
};
