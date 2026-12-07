import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Check, MessageSquareQuote } from 'lucide-react';
import { buildSelectionClip } from '@/utils/adapters/block-clipper';
import type { PlatformAdapter } from '@/utils/adapters/chatgpt';
import type { ExportClip } from '@/utils/core/models';
import {
  addClip,
  appendPendingAnchor,
} from '@/utils/storage/session-store';

interface SelectionState {
  x: number;
  y: number;
  turnIndex: number;
  blockFingerprint: string;
  quotedText: string;
  clipPayload: Omit<ExportClip, 'id' | 'createdAt'> | null;
}

interface Props {
  adapter: PlatformAdapter;
  studioOpen: boolean;
}

export const SelectionQuotePill: React.FC<Props> = ({ adapter, studioOpen }) => {
  const [selState, setSelState] = useState<SelectionState | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (studioOpen) {
      setSelState(null);
      return;
    }

    const evaluateSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setSelState(null);
        return;
      }

      const resolved = adapter.resolveSelectionBlock(selection, document);
      if (!resolved) {
        setSelState(null);
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setSelState(null);
        return;
      }

      const convKey = adapter.getConversationKey(
        new URL(window.location.href),
        document
      );
      const clipPayload = buildSelectionClip(
        selection,
        adapter,
        document,
        convKey
      );

      const pillWidth = 248;
      const clampedX = Math.max(
        16,
        Math.min(
          window.innerWidth - pillWidth - 16,
          rect.left + rect.width / 2 - pillWidth / 2
        )
      );
      const preferBelow = adapter.id === 'chatgpt';
      const placeBelow = preferBelow
        ? rect.bottom <= window.innerHeight - 56
        : rect.top < 56;
      const posY = placeBelow ? rect.bottom + 10 : rect.top - 42;

      setSelState({
        x: clampedX,
        y: Math.max(12, posY),
        ...resolved,
        clipPayload,
      });
    };

    const handleMouseUp = () => {
      window.setTimeout(evaluateSelection, 20);
    };

    const handleScrollOrResize = () => {
      setSelState(null);
    };

    document.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [adapter, studioOpen]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2600);
  };

  const handleQuoteAndAnchor = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selState) return;

    const convKey = adapter.getConversationKey(
      new URL(window.location.href),
      document
    );

    await appendPendingAnchor({
      id: `anc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      conversationKey: convKey,
      targetTurnIndex: selState.turnIndex,
      targetBlockFingerprint: selState.blockFingerprint,
      quotedText: selState.quotedText,
      createdAt: Date.now(),
    });

    const inserted = adapter.insertQuoteToComposer(
      selState.quotedText,
      document
    );
    window.getSelection()?.removeAllRanges();
    setSelState(null);

    if (!inserted && navigator.clipboard) {
      await navigator.clipboard.writeText(`> ${selState.quotedText}\n\n`);
      showToast('已记录段落锚点并复制引用文本（请粘贴到输入框追问）');
    } else {
      showToast(`已绑定至第 ${selState.turnIndex + 1} 轮对应段落并填入输入框`);
    }
  };

  const handleAddSelectionToExport = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selState) return;

    const convKey = adapter.getConversationKey(
      new URL(window.location.href),
      document
    );

    const payload: Omit<ExportClip, 'id' | 'createdAt'> =
      selState.clipPayload ?? {
        conversationKey: convKey,
        kind: 'selection',
        turnIndex: selState.turnIndex,
        blockIndex: 0,
        blockFingerprint: selState.blockFingerprint,
        markdown: selState.quotedText,
        userPrompt: '',
      };

    const { added, clips } = await addClip(payload);
    window.getSelection()?.removeAllRanges();
    setSelState(null);

    if (added) {
      showToast(`已添加所选内容至导出清单（共 ${clips.length} 项）`);
    } else {
      showToast(`该选区已在导出清单中（共 ${clips.length} 项）`);
    }
  };

  return (
    <>
      {selState && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          style={{
            position: 'fixed',
            left: `${selState.x}px`,
            top: `${selState.y}px`,
            zIndex: 2147483645,
          }}
          className="flex items-center overflow-hidden rounded-full bg-slate-900 p-0.5 text-xs font-medium text-white shadow-lg ring-1 ring-indigo-400/40"
        >
          <button
            type="button"
            onClick={handleQuoteAndAnchor}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 transition hover:bg-indigo-600"
          >
            <MessageSquareQuote className="h-3.5 w-3.5 text-indigo-300" />
            <span>针对此段追问</span>
          </button>

          <span className="h-3.5 w-px bg-white/15" />

          <button
            type="button"
            onClick={handleAddSelectionToExport}
            title="仅将当前划词选中的内容加入选择性导出清单"
            className="flex items-center gap-1 rounded-full px-3 py-1.5 text-emerald-200 transition hover:bg-emerald-600 hover:text-white"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>加入导出</span>
          </button>
        </div>
      )}

      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: '80px',
            right: '24px',
            zIndex: 2147483645,
          }}
          className="flex items-center gap-2 rounded-lg bg-emerald-900/95 px-3.5 py-2 text-xs font-medium text-emerald-50 shadow-xl ring-1 ring-emerald-400/40"
        >
          <Check className="h-4 w-4 text-emerald-300" />
          <span>{toastMsg}</span>
        </div>
      )}
    </>
  );
};
