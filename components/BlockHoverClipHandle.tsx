import React, { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import {
  resolveHoveredBlock,
  type HoveredBlockCandidate,
} from '@/utils/adapters/block-clipper';
import type { PlatformAdapter } from '@/utils/adapters/chatgpt';
import type { ExportClip } from '@/utils/core/models';
import { addClip, removeClip } from '@/utils/storage/session-store';

interface Props {
  adapter: PlatformAdapter;
  studioOpen: boolean;
  enabled: boolean;
  clips: ExportClip[];
}

interface AnchorPosition {
  left: number;
  top: number;
  candidate: HoveredBlockCandidate;
}

export const BlockHoverClipHandle: React.FC<Props> = ({
  adapter,
  studioOpen,
  enabled,
  clips,
}) => {
  const [anchor, setAnchor] = useState<AnchorPosition | null>(null);
  const [hoveringHandle, setHoveringHandle] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!enabled || studioOpen) {
      setAnchor(null);
      return;
    }

    let rafId: number | null = null;

    const handleMouseMove = (e: MouseEvent) => {
      if (hoveringHandle) return;
      if (rafId !== null) return;

      const target = e.target;
      const clientX = e.clientX;
      const clientY = e.clientY;

      rafId = window.requestAnimationFrame(() => {
        rafId = null;

        // 当用户正在划词拖拽选区时，不弹出左侧段落按钮避免干扰
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) {
          return;
        }

        const candidate = resolveHoveredBlock(target, adapter, document);
        if (candidate) {
          clearHideTimer();
          const { rect } = candidate;
          const btnLeft = Math.max(8, rect.left - 34);
          const btnTop = Math.max(
            12,
            Math.min(window.innerHeight - 40, rect.top + 2)
          );
          setAnchor({ left: btnLeft, top: btnTop, candidate });
          return;
        }

        // 若鼠标位于当前已激活段落的左侧过渡热区（按钮与段落之间），保持按钮显示
        setAnchor((prev) => {
          if (!prev) return null;
          const r = prev.candidate.element.getBoundingClientRect();
          const inLeftBridge =
            clientX >= Math.max(0, r.left - 48) &&
            clientX <= r.right &&
            clientY >= r.top - 8 &&
            clientY <= r.bottom + 8;
          if (inLeftBridge) {
            return prev;
          }
          if (hideTimerRef.current === null) {
            hideTimerRef.current = window.setTimeout(() => {
              hideTimerRef.current = null;
              setAnchor(null);
            }, 180);
          }
          return prev;
        });
      });
    };

    const handleScrollOrResize = () => {
      setAnchor(null);
    };

    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      clearHideTimer();
      document.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [adapter, enabled, studioOpen, hoveringHandle]);

  if (!enabled || studioOpen || !anchor) return null;

  const { candidate } = anchor;
  const existingClip = clips.find(
    (c) =>
      c.kind === 'block' &&
      c.turnIndex === candidate.turnIndex &&
      c.blockFingerprint === candidate.block.fingerprint
  );
  const isClipped = Boolean(existingClip);

  const handleToggleBlockClip = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const convKey = adapter.getConversationKey(
      new URL(window.location.href),
      document
    );

    if (existingClip) {
      await removeClip(convKey, existingClip.id);
    } else {
      await addClip({
        conversationKey: convKey,
        kind: 'block',
        turnIndex: candidate.turnIndex,
        blockIndex: candidate.blockIndex,
        blockFingerprint: candidate.block.fingerprint,
        blockType: candidate.block.type,
        markdown: candidate.formattedMarkdown,
        userPrompt: candidate.userPrompt,
      });
    }
  };

  return (
    <button
      type="button"
      onMouseEnter={() => {
        clearHideTimer();
        setHoveringHandle(true);
      }}
      onMouseLeave={() => {
        setHoveringHandle(false);
        hideTimerRef.current = window.setTimeout(() => {
          hideTimerRef.current = null;
          setAnchor(null);
        }, 160);
      }}
      onClick={handleToggleBlockClip}
      style={{
        position: 'fixed',
        left: `${anchor.left}px`,
        top: `${anchor.top}px`,
        zIndex: 2147483644,
      }}
      title={
        isClipped
          ? '已加入导出清单（点击取消此段）'
          : '添加此段到导出清单（针对此段导出）'
      }
      aria-label={isClipped ? '从导出清单移除此段' : '添加此段到导出清单'}
      className={`group flex h-6 items-center gap-1 rounded-full px-1.5 text-[11px] font-medium shadow-md ring-1 transition-all ${
        isClipped
          ? 'bg-emerald-600 text-white ring-emerald-400/60 hover:bg-rose-600'
          : 'bg-white/95 text-slate-600 ring-slate-300/90 hover:bg-indigo-600 hover:text-white hover:ring-indigo-500'
      }`}
    >
      {isClipped ? (
        <>
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden group-hover:inline pr-0.5">已加·移除</span>
        </>
      ) : (
        <>
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden group-hover:inline pr-0.5">添加此段</span>
        </>
      )}
    </button>
  );
};
