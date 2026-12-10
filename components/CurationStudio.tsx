import React, { useEffect, useId, useMemo, useReducer, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Copy,
  Download,
  Layers,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { PlatformAdapter } from '@/utils/adapters/types';
import { renderClipsMarkdown } from '@/utils/core/clip-exporter';
import { curationReducer } from '@/utils/core/curation-reducer';
import {
  renderCuratedMarkdown,
  sanitizeFilename,
} from '@/utils/core/markdown-exporter';
import type {
  ConversationTurn,
  CuratedDocument,
  ExportClip,
  ExportScope,
  PendingQuoteAnchor,
} from '@/utils/core/models';
import {
  clearCuratedDocument,
  saveCuratedDocument,
} from '@/utils/storage/session-store';
import { t } from '@/utils/i18n';
import { AIRestructurePanel } from './AIRestructurePanel';
import { ClipsExportView } from './ClipsExportView';
import { DocumentCanvas } from './DocumentCanvas';
import { TurnStreamSidebar } from './TurnStreamSidebar';

interface Props {
  initialDoc: CuratedDocument;
  rawTurns: ConversationTurn[];
  pendingAnchors: PendingQuoteAnchor[];
  initialScope?: ExportScope;
  limited?: boolean;
  clips?: ExportClip[];
  adapter: PlatformAdapter;
  onClose: () => void;
}

type StudioTab = 'manual' | 'clips' | 'ai';

export const CurationStudio: React.FC<Props> = ({
  initialDoc,
  rawTurns,
  pendingAnchors,
  initialScope = 'all',
  limited = false,
  clips = [],
  adapter,
  onClose,
}) => {
  const [doc, dispatch] = useReducer(curationReducer, initialDoc);
  const [activeMode, setActiveMode] = useState<StudioTab>(
    initialScope === 'clips' ? 'clips' : 'manual'
  );
  const [pendingMountTurnId, setPendingMountTurnId] = useState<string | null>(
    null
  );
  const editorSelectId = useId();
  const [editorTurnId, setEditorTurnId] = useState<string | null>(null);
  const editorTurns = doc.turns.filter(turn => turn.disposition === 'main' && turn.id !== pendingMountTurnId);
  const editorTurn = editorTurns.find(turn => turn.id === editorTurnId);
  function closeEditor() {
    setEditorTurnId(null);
    setPendingMountTurnId(null);
  }

  // Virtualized pages may only have a slice of the conversation mounted. Never
  // use the full-document index to scroll a potentially unrelated DOM element.
  function revealOriginal(turnId: string): boolean {
    const raw = rawTurns.find(turn => turn.id === turnId);
    if (!raw) return false;
    const matches = adapter.extractTurns(document).filter(turn =>
      turn.cleanUserPrompt === raw.cleanUserPrompt &&
      turn.assistantBlocks.length === raw.assistantBlocks.length &&
      turn.assistantBlocks.every((block, index) => block.fingerprint === raw.assistantBlocks[index].fingerprint)
    );
    if (matches.length !== 1) return false;
    const target = adapter.getAssistantElementsByTurn(document)[matches[0].index]?.[0];
    if (!target?.scrollIntoView) return false;
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  // 当从 Popup 再次指定打开范围时同步切换
  useEffect(() => {
    setActiveMode(initialScope === 'clips' ? 'clips' : 'manual');
  }, [initialScope]);

  // 自动持久化当前会话编排状态
  useEffect(() => {
    if (!limited) void saveCuratedDocument(doc);
  }, [doc, limited]);

  // Reserve a reading column without reparenting or cloning the site's chat.
  // Remove only our own stylesheet on close, navigation and StrictMode cleanup.
  useEffect(() => {
    const style = document.createElement('style');
    style.dataset.threadweaveDock = '';
    style.textContent = `@media (min-width: 1024px) {
      html { --threadweave-dock-space: clamp(340px, 29vw, 400px); }
      html > body { max-width: calc(100% - var(--threadweave-dock-space) - 16px) !important; margin-right: auto !important; margin-left: 0 !important; }
    }`;
    document.head.append(style);
    return () => style.remove();
  }, []);

  // 支持按 Esc 关闭工作台（输入焦点在文本框时除外）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const origin = e.composedPath()[0];
        if (origin instanceof HTMLElement && (origin.isContentEditable || origin.closest('input, textarea, select'))) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const clipsMarkdown = useMemo(
    () => activeMode === 'clips' ?
      renderClipsMarkdown(
        {
          title: doc.title,
          platform: doc.platform,
          sourceUrl: doc.sourceUrl,
        },
        clips,
        doc.exportOptions
      ) : '',
    [activeMode, doc.title, doc.platform, doc.sourceUrl, doc.exportOptions, clips]
  );

  // 根据当前所在模式决定复制/下载导出的目标内容
  const getExportMarkdown = () =>
    activeMode === 'clips'
      ? clipsMarkdown
      : activeMode === 'ai' && doc.aiDraftMarkdown?.trim()
      ? doc.aiDraftMarkdown
      : renderCuratedMarkdown(doc);

  const stats = useMemo(() => {
    const main = doc.turns.filter((t) => t.disposition === 'main').length;
    const mounted = doc.turns.filter((t) => t.disposition === 'mounted').length;
    const excluded = doc.turns.filter(
      (t) => t.disposition === 'excluded'
    ).length;
    return { main, mounted, excluded };
  }, [doc.turns]);

  const handleCopyMarkdown = async () => {
    await navigator.clipboard.writeText(getExportMarkdown());
    setCopiedFeedback(true);
    window.setTimeout(() => setCopiedFeedback(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    const suffix =
      activeMode === 'clips'
        ? '-clips'
        : activeMode === 'ai' && doc.aiDraftMarkdown?.trim()
        ? '-ai-curated'
        : '';
    const filename = sanitizeFilename(`${doc.title}${suffix}`);
    const blob = new Blob([getExportMarkdown()], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReset = async () => {
    if (!limited) await clearCuratedDocument(doc.conversationKey);
    closeEditor();
    dispatch({
      type: 'RESET_CURATION',
      rawTurns,
      pendingAnchors,
    });
  };

  return (
    <section aria-label="会话编排工作台" className="cc-root cc-studio-dock flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-xl">
        <header className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white p-2">
          {/* 左侧：标题与统计 */}
          <div className="flex w-full min-w-0 items-center gap-1.5">
            <img
              src={
                typeof chrome !== 'undefined' && chrome.runtime?.getURL
                  ? chrome.runtime.getURL('/icon/128.png')
                  : '/icon/128.png'
              }
              alt="语织 · ThreadWeave"
              title="语织 · ThreadWeave"
              className="h-6 w-6 shrink-0 rounded-lg shadow-xs"
            />
            <div className="min-w-0 flex-1">
              <input
                type="text"
                aria-label="导出文档标题"
                value={doc.title}
                onChange={(e) =>
                  dispatch({ type: 'SET_TITLE', title: e.target.value })
                }
                className="w-full truncate rounded border border-transparent px-1.5 py-0.5 text-sm font-bold text-slate-900 hover:border-slate-200 focus:border-indigo-500 focus:outline-none"
                title="点击修改导出文档标题"
              />
              <div className="flex flex-wrap items-center gap-2 px-1.5 text-[11px] text-slate-500">
                <span>平台: {adapter.label}</span>
                <span>·</span>
                <span className="text-slate-700 font-medium">
                  主干 {stats.main} 轮
                </span>
                <span>·</span>
                <span className="text-indigo-600 font-medium">
                  段落挂载 {stats.mounted} 处
                </span>
                <span>·</span>
                <span className="text-rose-600 font-medium">
                  剔除跑偏 {stats.excluded} 轮
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="关闭 (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 中部：全部会话编排 vs 仅导出已选摘录 vs ✨ AI 纠偏与重构 */}
          <div className="flex flex-wrap items-center rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setActiveMode('manual')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeMode === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-indigo-600" />
              <span>全部会话编排</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMode('clips')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeMode === 'clips'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <BookmarkCheck className="h-3.5 w-3.5" />
              <span>仅导出已选 ({clips.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMode('ai')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeMode === 'ai'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-indigo-700 hover:bg-indigo-50'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>✨ AI 纠偏与重构</span>
              {doc.aiDraftMarkdown?.trim() && (
                <span className="ml-0.5 h-2 w-2 rounded-full bg-emerald-400" />
              )}
            </button>
          </div>

          {/* 右侧：重置、复制、下载、关闭 */}
          <div className="flex items-center gap-2">
            {activeMode === 'manual' && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                title="清空手动修改并重新运行引用自动匹配"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyMarkdown}
              disabled={activeMode === 'clips' && clips.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {copiedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>
                    {activeMode === 'clips'
                      ? `复制已选 (${clips.length})`
                      : activeMode === 'ai' && doc.aiDraftMarkdown?.trim()
                      ? '复制 AI 稿'
                      : '复制 Markdown'}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              disabled={activeMode === 'clips' && clips.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-600 transition disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>下载 .md</span>
            </button>

          </div>
        </header>

        {limited && <p role="status" className="shrink-0 bg-amber-50 px-2 py-1 text-xs text-amber-900">{t('turnScanLimited')}</p>}

        {/* 主体视图 */}
        {activeMode === 'manual' ? (
          editorTurn ? (
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain cc-scrollbar">
              <div className="sticky top-0 z-30 flex items-center gap-2 border-b bg-white p-2 text-xs">
                <button type="button" onClick={closeEditor} className="shrink-0 rounded border px-2 py-1">返回轮次</button>
                <label className="shrink-0" htmlFor={editorSelectId}>{pendingMountTurnId ? '目标轮次' : '编辑轮次'}</label>
                <select id={editorSelectId} className="min-w-0 flex-1 rounded border p-1"
                  value={editorTurn.id} onChange={e => setEditorTurnId(e.target.value)}>
                  {editorTurns.map(turn => <option key={turn.id} value={turn.id}>#{turn.index + 1} {turn.cleanUserPrompt.slice(0, 60)}</option>)}
                </select>
              </div>
              <DocumentCanvas key={editorTurn.id} turnId={editorTurn.id}
                doc={doc} dispatch={dispatch} pendingMountTurnId={pendingMountTurnId}
                onCancelPendingMount={closeEditor} onCompletePendingMount={closeEditor} />
            </div>
          ) : (
            <div className="min-h-0 flex-1">
              <TurnStreamSidebar doc={doc} dispatch={dispatch}
                onRevealOriginal={revealOriginal}
                onEditTurn={id => { setPendingMountTurnId(null); setEditorTurnId(id); }}
                onSelectTurnForMount={id => {
                  const target = doc.turns.find(turn => turn.id !== id && turn.disposition === 'main');
                  if (target) { setPendingMountTurnId(id); setEditorTurnId(target.id); }
                }} />
            </div>
          )
        ) : activeMode === 'clips' ? (
          <ClipsExportView
            doc={doc}
            clips={clips}
            clipsMarkdown={clipsMarkdown}
            dispatch={dispatch}
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden">
            <AIRestructurePanel
              doc={doc}
              adapter={adapter}
              dispatch={dispatch}
              onCloseStudio={onClose}
            />
          </div>
        )}
    </section>
  );
};
