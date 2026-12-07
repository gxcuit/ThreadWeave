import { autoMatchTurnAnchors } from './anchor-matcher';
import type {
  ContentBlock,
  ConversationTurn,
  CuratedDocument,
  ExportOptions,
  MatchOrigin,
  MountMode,
  PendingQuoteAnchor,
} from './models';

export type CurationAction =
  | { type: 'SET_TITLE'; title: string }
  | { type: 'TOGGLE_TURN_EXCLUDED'; turnId: string }
  | {
      type: 'MOUNT_TURN_TO_BLOCK';
      sourceTurnId: string;
      targetTurnId: string;
      targetBlockId: string;
      mode?: MountMode;
      applyReplacement?: boolean;
      matchOrigin?: MatchOrigin;
    }
  | { type: 'UNMOUNT_TURN'; sourceTurnId: string }
  | {
      type: 'UPDATE_MOUNT';
      mountId: string;
      patch: Partial<{
        mode: MountMode;
        applyReplacement: boolean;
        includeQuestion: boolean;
      }>;
    }
  | { type: 'MOVE_MOUNT_ORDER'; mountId: string; direction: 'up' | 'down' }
  | {
      type: 'EDIT_BLOCK_MARKDOWN';
      turnId: string;
      blockId: string;
      markdown: string;
    }
  | { type: 'RESTORE_ORIGINAL_BLOCK'; turnId: string; blockId: string }
  | { type: 'TOGGLE_BLOCK_DELETED'; turnId: string; blockId: string }
  | { type: 'UPDATE_EXPORT_OPTIONS'; patch: Partial<ExportOptions> }
  | { type: 'SET_AI_DRAFT'; markdown: string | undefined }
  | {
      type: 'RESET_CURATION';
      rawTurns: ConversationTurn[];
      pendingAnchors?: PendingQuoteAnchor[];
    };

function summarizeTurnAnswerForBlockReplacement(
  sourceTurn: ConversationTurn,
  targetBlock: ContentBlock
): string {
  const joined = sourceTurn.assistantBlocks
    .filter((b) => !b.deleted)
    .map((b) => {
      if (b.type === 'list-item' && b.listMeta) {
        return `${b.listMeta.marker} ${b.rawMarkdown}`;
      }
      return b.rawMarkdown;
    })
    .join('\n\n')
    .trim();

  if (!joined) return targetBlock.rawMarkdown;
  return joined;
}

export function curationReducer(
  state: CuratedDocument,
  action: CurationAction
): CuratedDocument {
  const now = Date.now();

  switch (action.type) {
    case 'SET_TITLE': {
      return { ...state, title: action.title, updatedAt: now };
    }

    case 'TOGGLE_TURN_EXCLUDED': {
      const target = state.turns.find((t) => t.id === action.turnId);
      if (!target) return state;

      const willExclude = target.disposition !== 'excluded';

      // 若剔除某轮主干，挂在它下面的子追问恢复回 main，避免孤儿节点丢失
      const unmountedChildIds = new Set<string>();
      const remainingMounts = state.mounts.filter((m) => {
        if (m.sourceTurnId === action.turnId) return false;
        if (willExclude && m.targetTurnId === action.turnId) {
          unmountedChildIds.add(m.sourceTurnId);
          return false;
        }
        return true;
      });

      const nextTurns = state.turns.map((t) => {
        // 如果取消了应用过替换的挂载源，恢复目标块
        const cleanedBlocks = t.assistantBlocks.map((b) =>
          b.replacedByTurnId === action.turnId
            ? { ...b, editedMarkdown: undefined, replacedByTurnId: undefined }
            : b
        );

        if (t.id === action.turnId) {
          return {
            ...t,
            assistantBlocks: cleanedBlocks,
            disposition: willExclude ? ('excluded' as const) : ('main' as const),
          };
        }
        if (unmountedChildIds.has(t.id) && t.disposition === 'mounted') {
          return { ...t, assistantBlocks: cleanedBlocks, disposition: 'main' as const };
        }
        return { ...t, assistantBlocks: cleanedBlocks };
      });

      return {
        ...state,
        turns: nextTurns,
        mounts: remainingMounts,
        updatedAt: now,
      };
    }

    case 'MOUNT_TURN_TO_BLOCK': {
      const {
        sourceTurnId,
        targetTurnId,
        targetBlockId,
        mode = 'followup',
        applyReplacement = false,
        matchOrigin = 'manual',
      } = action;

      if (sourceTurnId === targetTurnId) return state;

      const sourceTurn = state.turns.find((t) => t.id === sourceTurnId);
      const targetTurn = state.turns.find((t) => t.id === targetTurnId);
      const targetBlock = targetTurn?.assistantBlocks.find(
        (b) => b.id === targetBlockId
      );

      if (!sourceTurn || !targetTurn || !targetBlock || targetBlock.deleted) return state;
      if (targetTurn.disposition !== 'main') return state;

      // 若源轮次之前自己挂载了别的子追问，先把那些子追问转挂到新的目标块或恢复为 main
      const orphanedChildIds = new Set<string>();
      const filteredMounts = state.mounts.filter((m) => {
        if (m.sourceTurnId === sourceTurnId) return false;
        if (m.targetTurnId === sourceTurnId) {
          orphanedChildIds.add(m.sourceTurnId);
          return false;
        }
        return true;
      });

      const maxOrder = filteredMounts
        .filter((m) => m.targetBlockId === targetBlockId)
        .reduce((max, m) => Math.max(max, m.order), 0);

      const newMount = {
        id: `mount_${sourceTurnId}_${targetBlockId}`,
        sourceTurnId,
        targetTurnId,
        targetBlockId,
        mode,
        applyReplacement: mode === 'correction' ? applyReplacement : false,
        includeQuestion: true,
        matchOrigin,
        order: maxOrder + 1,
      };

      const nextTurns = state.turns.map((t) => {
        let blocks = t.assistantBlocks.map((b) =>
          b.replacedByTurnId === sourceTurnId
            ? { ...b, editedMarkdown: undefined, replacedByTurnId: undefined }
            : b
        );

        if (t.id === targetTurnId && newMount.applyReplacement) {
          blocks = blocks.map((b) =>
            b.id === targetBlockId
              ? {
                  ...b,
                  editedMarkdown: summarizeTurnAnswerForBlockReplacement(
                    sourceTurn,
                    b
                  ),
                  replacedByTurnId: sourceTurnId,
                }
              : b
          );
        }

        if (t.id === sourceTurnId) {
          return { ...t, assistantBlocks: blocks, disposition: 'mounted' as const };
        }
        if (orphanedChildIds.has(t.id)) {
          return { ...t, assistantBlocks: blocks, disposition: 'main' as const };
        }
        return { ...t, assistantBlocks: blocks };
      });

      return {
        ...state,
        turns: nextTurns,
        mounts: [...filteredMounts, newMount],
        updatedAt: now,
      };
    }

    case 'UNMOUNT_TURN': {
      const remainingMounts = state.mounts.filter(
        (m) => m.sourceTurnId !== action.sourceTurnId
      );
      const nextTurns = state.turns.map((t) => {
        const blocks = t.assistantBlocks.map((b) =>
          b.replacedByTurnId === action.sourceTurnId
            ? { ...b, editedMarkdown: undefined, replacedByTurnId: undefined }
            : b
        );
        if (t.id === action.sourceTurnId && t.disposition === 'mounted') {
          return { ...t, assistantBlocks: blocks, disposition: 'main' as const };
        }
        return { ...t, assistantBlocks: blocks };
      });
      return {
        ...state,
        turns: nextTurns,
        mounts: remainingMounts,
        updatedAt: now,
      };
    }

    case 'UPDATE_MOUNT': {
      const existing = state.mounts.find((m) => m.id === action.mountId);
      if (!existing) return state;

      const nextMode = action.patch.mode ?? existing.mode;
      const nextApplyReplacement =
        nextMode === 'correction'
          ? (action.patch.applyReplacement ?? existing.applyReplacement)
          : false;

      const updatedMount = {
        ...existing,
        ...action.patch,
        mode: nextMode,
        applyReplacement: nextApplyReplacement,
      };

      const sourceTurn = state.turns.find((t) => t.id === existing.sourceTurnId);
      const nextTurns = state.turns.map((t) => {
        if (t.id !== existing.targetTurnId || !sourceTurn) return t;
        return {
          ...t,
          assistantBlocks: t.assistantBlocks.map((b) => {
            if (b.id !== existing.targetBlockId) return b;
            if (nextApplyReplacement) {
              return {
                ...b,
                editedMarkdown: summarizeTurnAnswerForBlockReplacement(
                  sourceTurn,
                  b
                ),
                replacedByTurnId: existing.sourceTurnId,
              };
            }
            if (b.replacedByTurnId === existing.sourceTurnId) {
              return {
                ...b,
                editedMarkdown: undefined,
                replacedByTurnId: undefined,
              };
            }
            return b;
          }),
        };
      });

      return {
        ...state,
        turns: nextTurns,
        mounts: state.mounts.map((m) =>
          m.id === action.mountId ? updatedMount : m
        ),
        updatedAt: now,
      };
    }

    case 'MOVE_MOUNT_ORDER': {
      const targetMount = state.mounts.find((m) => m.id === action.mountId);
      if (!targetMount) return state;

      const siblings = state.mounts
        .filter((m) => m.targetBlockId === targetMount.targetBlockId)
        .sort((a, b) => a.order - b.order);

      const idx = siblings.findIndex((m) => m.id === action.mountId);
      const swapIdx = action.direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return state;

      const orderA = siblings[idx].order;
      const orderB = siblings[swapIdx].order;

      return {
        ...state,
        mounts: state.mounts.map((m) => {
          if (m.id === siblings[idx].id) return { ...m, order: orderB };
          if (m.id === siblings[swapIdx].id) return { ...m, order: orderA };
          return m;
        }),
        updatedAt: now,
      };
    }

    case 'EDIT_BLOCK_MARKDOWN': {
      return {
        ...state,
        turns: state.turns.map((t) =>
          t.id !== action.turnId
            ? t
            : {
                ...t,
                assistantBlocks: t.assistantBlocks.map((b) =>
                  b.id !== action.blockId
                    ? b
                    : {
                        ...b,
                        editedMarkdown: action.markdown,
                        replacedByTurnId: undefined,
                      }
                ),
              }
        ),
        updatedAt: now,
      };
    }

    case 'RESTORE_ORIGINAL_BLOCK': {
      return {
        ...state,
        turns: state.turns.map((t) =>
          t.id !== action.turnId
            ? t
            : {
                ...t,
                assistantBlocks: t.assistantBlocks.map((b) =>
                  b.id !== action.blockId
                    ? b
                    : {
                        ...b,
                        editedMarkdown: undefined,
                        replacedByTurnId: undefined,
                      }
                ),
              }
        ),
        mounts: state.mounts.map((m) =>
          m.targetTurnId === action.turnId && m.targetBlockId === action.blockId
            ? { ...m, applyReplacement: false }
            : m
        ),
        updatedAt: now,
      };
    }

    case 'TOGGLE_BLOCK_DELETED': {
      const targetTurn = state.turns.find((t) => t.id === action.turnId);
      const targetBlock = targetTurn?.assistantBlocks.find(
        (b) => b.id === action.blockId
      );
      if (!targetTurn || !targetBlock) return state;

      const willDelete = !targetBlock.deleted;
      const unmountedSourceIds = new Set<string>();
      const remainingMounts = willDelete
        ? state.mounts.filter((m) => {
            if (
              m.targetTurnId === action.turnId &&
              m.targetBlockId === action.blockId
            ) {
              unmountedSourceIds.add(m.sourceTurnId);
              return false;
            }
            return true;
          })
        : state.mounts;

      const nextTurns = state.turns.map((t) => {
        if (t.id === action.turnId) {
          return {
            ...t,
            assistantBlocks: t.assistantBlocks.map((b) =>
              b.id !== action.blockId
                ? b
                : {
                    ...b,
                    deleted: willDelete ? true : undefined,
                  }
            ),
          };
        }
        if (unmountedSourceIds.has(t.id) && t.disposition === 'mounted') {
          return { ...t, disposition: 'main' as const };
        }
        return t;
      });

      return {
        ...state,
        turns: nextTurns,
        mounts: remainingMounts,
        updatedAt: now,
      };
    }

    case 'UPDATE_EXPORT_OPTIONS': {
      return {
        ...state,
        exportOptions: { ...state.exportOptions, ...action.patch },
        updatedAt: now,
      };
    }

    case 'SET_AI_DRAFT': {
      return {
        ...state,
        aiDraftMarkdown: action.markdown,
        updatedAt: now,
      };
    }

    case 'RESET_CURATION': {
      const resetInput = action.rawTurns.map((t) => ({
        ...t,
        disposition: 'main' as const,
        assistantBlocks: t.assistantBlocks.map((b) => ({
          ...b,
          editedMarkdown: undefined,
          replacedByTurnId: undefined,
          deleted: undefined,
        })),
      }));
      const matched = autoMatchTurnAnchors(
        resetInput,
        action.pendingAnchors ?? []
      );
      return {
        ...state,
        turns: matched.turns,
        mounts: matched.mounts,
        updatedAt: now,
      };
    }

    default:
      return state;
  }
}

/**
 * 当用户在页面中继续追加新对话后重新打开工作台时，无损合并之前的编排状态与新轮次
 */
export function mergeSavedWithFreshDocument(
  saved: CuratedDocument,
  freshRawTurns: ConversationTurn[],
  pendingAnchors: PendingQuoteAnchor[] = []
): CuratedDocument {
  // 检测历史存档是否为虚拟滚动局部尾部快照（例如旧存档仅含末尾 3 轮，现采集到完整 10 轮）
  const isShiftedPartialSnapshot =
    saved.turns.length > 0 &&
    saved.turns.length < freshRawTurns.length &&
    saved.turns[0].cleanUserPrompt.trim() !==
      freshRawTurns[0]?.cleanUserPrompt.trim();

  const savedTurnByIndex = new Map(saved.turns.map((t) => [t.index, t]));
  const usedSavedIds = new Set<string>();
  const oldToNewTurnId = new Map<string, string>();
  const oldToNewBlockId = new Map<string, string>();

  const findMatchingSavedTurn = (
    fresh: ConversationTurn
  ): ConversationTurn | undefined => {
    if (!isShiftedPartialSnapshot) {
      return savedTurnByIndex.get(fresh.index);
    }
    const freshPrompt = fresh.cleanUserPrompt.trim();
    return saved.turns.find(
      (st) =>
        !usedSavedIds.has(st.id) && st.cleanUserPrompt.trim() === freshPrompt
    );
  };

  const unmatchedIndices = new Set<number>();

  const mergedTurns: ConversationTurn[] = freshRawTurns.map((fresh) => {
    const prev = findMatchingSavedTurn(fresh);
    if (!prev) {
      unmatchedIndices.add(fresh.index);
      return fresh;
    }

    usedSavedIds.add(prev.id);
    const keepTurnId = isShiftedPartialSnapshot ? fresh.id : prev.id;
    oldToNewTurnId.set(prev.id, keepTurnId);

    const prevBlockByFp = new Map(
      prev.assistantBlocks.map((b) => [b.fingerprint, b])
    );

    return {
      ...fresh,
      id: keepTurnId,
      disposition: prev.disposition,
      assistantBlocks: fresh.assistantBlocks.map((fb, idx) => {
        const pb = prevBlockByFp.get(fb.fingerprint) ?? prev.assistantBlocks[idx];
        if (!pb) return fb;
        const keepBlockId = isShiftedPartialSnapshot ? fb.id : pb.id;
        oldToNewBlockId.set(pb.id, keepBlockId);
        return {
          ...fb,
          id: keepBlockId,
          editedMarkdown: pb.editedMarkdown,
          replacedByTurnId: pb.replacedByTurnId,
          deleted: pb.deleted,
        };
      }),
    };
  });

  // 修复跨轮替换标记与挂载表中的新旧 ID 映射
  const remappedTurns = mergedTurns.map((t) => ({
    ...t,
    assistantBlocks: t.assistantBlocks.map((b) =>
      b.replacedByTurnId && oldToNewTurnId.has(b.replacedByTurnId)
        ? { ...b, replacedByTurnId: oldToNewTurnId.get(b.replacedByTurnId) }
        : b
    ),
  }));

  const remappedSavedMounts = saved.mounts.map((m) => {
    const srcId = oldToNewTurnId.get(m.sourceTurnId) ?? m.sourceTurnId;
    const tgtTurnId = oldToNewTurnId.get(m.targetTurnId) ?? m.targetTurnId;
    const tgtBlockId = oldToNewBlockId.get(m.targetBlockId) ?? m.targetBlockId;
    return {
      ...m,
      id: isShiftedPartialSnapshot ? `mount_${srcId}_${tgtBlockId}` : m.id,
      sourceTurnId: srcId,
      targetTurnId: tgtTurnId,
      targetBlockId: tgtBlockId,
    };
  });

  // 针对所有尚未在历史存档中出现过的轮次（含新补齐的前序虚拟轮次与底部新增轮次）补充自动引用匹配
  if (unmatchedIndices.size > 0) {
    const autoResult = autoMatchTurnAnchors(remappedTurns, pendingAnchors);
    const existingSourceIds = new Set(
      remappedSavedMounts.map((m) => m.sourceTurnId)
    );
    const newMounts = autoResult.mounts.filter((m) => {
      const turn = remappedTurns.find((t) => t.id === m.sourceTurnId);
      return (
        turn &&
        unmatchedIndices.has(turn.index) &&
        !existingSourceIds.has(m.sourceTurnId)
      );
    });
    const newMountedIds = new Set(newMounts.map((m) => m.sourceTurnId));
    const validBlockIds = new Set(
      remappedTurns.flatMap((t) => t.assistantBlocks.map((b) => b.id))
    );
    const validTurnIds = new Set(remappedTurns.map((t) => t.id));
    const validPrevMounts = remappedSavedMounts.filter(
      (m) =>
        validTurnIds.has(m.sourceTurnId) && validBlockIds.has(m.targetBlockId)
    );

    return {
      ...saved,
      turns: remappedTurns.map((t) =>
        newMountedIds.has(t.id) ? { ...t, disposition: 'mounted' } : t
      ),
      mounts: [...validPrevMounts, ...newMounts],
      updatedAt: Date.now(),
    };
  }

  // 过滤任何因 DOM 变更失效的挂载引用
  const validBlockIds = new Set(
    remappedTurns.flatMap((t) => t.assistantBlocks.map((b) => b.id))
  );
  const validTurnIds = new Set(remappedTurns.map((t) => t.id));
  const validMounts = remappedSavedMounts.filter(
    (m) => validTurnIds.has(m.sourceTurnId) && validBlockIds.has(m.targetBlockId)
  );

  return {
    ...saved,
    turns: remappedTurns,
    mounts: validMounts,
    updatedAt: Date.now(),
  };
}
