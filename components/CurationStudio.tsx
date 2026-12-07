import React, { useEffect, useMemo, useReducer, useState } from 'react';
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
import type { PlatformAdapter } from '@/utils/adapters/chatgpt';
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
import { AIRestructurePanel } from './AIRestructurePanel';
import { ClipsExportView } from './ClipsExportView';
import { DocumentCanvas } from './DocumentCanvas';
import { TurnStreamSidebar } from './TurnStreamSidebar';

interface Props {
  initialDoc: CuratedDocument;
  rawTurns: ConversationTurn[];
  pendingAnchors: PendingQuoteAnchor[];
  initialScope?: ExportScope;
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
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  // 当从 Popup 再次指定打开范围时同步切换
  useEffect(() => {
    setActiveMode(initialScope === 'clips' ? 'clips' : 'manual');
  }, [initialScope]);

  // 自动持久化当前会话编排状态
  useEffect(() => {
    saveCuratedDocument(doc);
  }, [doc]);

  // 支持按 Esc 关闭工作台（输入焦点在文本框时除外）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag === 'input' || activeTag === 'textarea') return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const curatedMarkdown = useMemo(() => renderCuratedMarkdown(doc), [doc]);

  const clipsMarkdown = useMemo(
    () =>
      renderClipsMarkdown(
        {
          title: doc.title,
          platform: doc.platform,
          sourceUrl: doc.sourceUrl,
        },
        clips,
        doc.exportOptions
      ),
    [doc.title, doc.platform, doc.sourceUrl, doc.exportOptions, clips]
  );

  // 根据当前所在模式决定复制/下载导出的目标内容
  const effectiveExportMarkdown =
    activeMode === 'clips'
      ? clipsMarkdown
      : activeMode === 'ai' && doc.aiDraftMarkdown?.trim()
      ? doc.aiDraftMarkdown
      : curatedMarkdown;

  const stats = useMemo(() => {
    const main = doc.turns.filter((t) => t.disposition === 'main').length;
    const mounted = doc.turns.filter((t) => t.disposition === 'mounted').length;
    const excluded = doc.turns.filter(
      (t) => t.disposition === 'excluded'
    ).length;
    return { main, mounted, excluded };
  }, [doc.turns]);

  const handleCopyMarkdown = async () => {
    await navigator.clipboard.writeText(effectiveExportMarkdown);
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
    const blob = new Blob([effectiveExportMarkdown], {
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
    await clearCuratedDocument(doc.conversationKey);
    setPendingMountTurnId(null);
    dispatch({
      type: 'RESET_CURATION',
      rawTurns,
      pendingAnchors,
    });
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483646,
      }}
      className="cc-root flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs"
    >
      <div className="flex h-full max-h-[94vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl">
        {/* 顶栏 */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          {/* 左侧：标题与统计 */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <img
              src={
                typeof chrome !== 'undefined' && chrome.runtime?.getURL
                  ? chrome.runtime.getURL('/icon/128.png')
                  : '/icon/128.png'
              }
              alt="语织 · ThreadWeave"
              title="语织 · ThreadWeave"
              className="h-8 w-8 shrink-0 rounded-lg shadow-xs"
            />
            <div className="min-w-0 flex-1 max-w-md">
              <input
                type="text"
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
          </div>

          {/* 中部：全部会话编排 vs 仅导出已选摘录 vs ✨ AI 纠偏与重构 */}
          <div className="flex items-center rounded-xl bg-slate-100 p-1">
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

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="关闭 (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* 主体视图 */}
        {activeMode === 'manual' ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
            <main className="overflow-y-auto lg:col-span-7 xl:col-span-8 cc-scrollbar">
              <DocumentCanvas
                doc={doc}
                dispatch={dispatch}
                pendingMountTurnId={pendingMountTurnId}
                onCancelPendingMount={() => setPendingMountTurnId(null)}
                onCompletePendingMount={() => setPendingMountTurnId(null)}
              />
            </main>
            <div className="min-h-0 lg:col-span-5 xl:col-span-4">
              <TurnStreamSidebar
                doc={doc}
                markdownPreview={curatedMarkdown}
                dispatch={dispatch}
                pendingMountTurnId={pendingMountTurnId}
                onSelectTurnForMount={(tId) =>
                  setPendingMountTurnId((prev) => (prev === tId ? null : tId))
                }
              />
            </div>
          </div>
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
      </div>
    </div>
  );
};
