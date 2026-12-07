import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Send,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PlatformAdapter } from '@/utils/adapters/chatgpt';
import { requestAIRestructure } from '@/utils/ai/messaging';
import {
  buildAIRestructurePrompts,
  type AIRestructurePreset,
} from '@/utils/ai/prompt-builder';
import type { CurationAction } from '@/utils/core/curation-reducer';
import type { CuratedDocument } from '@/utils/core/models';
import {
  DEFAULT_AI_SETTINGS,
  loadAISettings,
  saveAISettings,
  type AISettings,
} from '@/utils/storage/session-store';

interface Props {
  doc: CuratedDocument;
  adapter: PlatformAdapter;
  dispatch: React.Dispatch<CurationAction>;
  onCloseStudio: () => void;
}

const PROVIDER_PRESETS: Array<{
  label: string;
  patch: Partial<AISettings>;
}> = [
  {
    label: 'OpenAI',
    patch: {
      provider: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    },
  },
  {
    label: 'DeepSeek',
    patch: {
      provider: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
  },
  {
    label: '本地 Ollama (免Key)',
    patch: {
      provider: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'qwen2.5:7b',
    },
  },
  {
    label: 'Google Gemini',
    patch: {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
    },
  },
];

export const AIRestructurePanel: React.FC<Props> = ({
  doc,
  adapter,
  dispatch,
  onCloseStudio,
}) => {
  const [preset, setPreset] =
    useState<AIRestructurePreset>('curate-restructure');
  const [customInstruction, setCustomInstruction] = useState('');
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSavedHint, setSettingsSavedHint] = useState(false);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  useEffect(() => {
    loadAISettings().then(setSettings);
  }, []);

  const built = buildAIRestructurePrompts(doc, { preset, customInstruction });

  const handleSaveSettings = async () => {
    await saveAISettings(settings);
    setSettingsSavedHint(true);
    window.setTimeout(() => setSettingsSavedHint(false), 1800);
  };

  const handleRunDirectAI = async () => {
    setErrorMsg(null);
    setRunning(true);
    try {
      await saveAISettings(settings);
      const markdown = await requestAIRestructure(settings, {
        systemPrompt: built.systemPrompt,
        userMessage: built.userMessage,
      });
      dispatch({ type: 'SET_AI_DRAFT', markdown });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '调用 AI 重构失败';
      setErrorMsg(msg);
      setShowSettings(true);
    } finally {
      setRunning(false);
    }
  };

  const handleCopyPromptBundle = async () => {
    await navigator.clipboard.writeText(built.combinedWebPrompt);
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 2200);
  };

  const handleSendToHostComposer = async () => {
    const textbox = document.querySelector<
      HTMLElement | HTMLTextAreaElement
    >(
      '#prompt-textarea, rich-textarea .ql-editor, div[contenteditable="true"][role="textbox"], textarea'
    );

    if (textbox instanceof HTMLTextAreaElement) {
      textbox.value = built.combinedWebPrompt;
      textbox.focus();
      textbox.dispatchEvent(new Event('input', { bubbles: true }));
      onCloseStudio();
      return;
    }

    if (textbox instanceof HTMLElement) {
      textbox.focus();
      textbox.textContent = built.combinedWebPrompt;
      textbox.dispatchEvent(new Event('input', { bubbles: true }));
      onCloseStudio();
      return;
    }

    // 兜底使用 adapter 引用插入或复制到剪贴板
    await navigator.clipboard.writeText(built.combinedWebPrompt);
    setCopiedPrompt(true);
  };

  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-4 p-6 overflow-y-auto cc-scrollbar">
      {/* 顶部模式与手动触发控制卡片 */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-slate-50 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              <span>AI 纠偏与结构化重构（按需手动执行）</span>
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              将读取当前保留的 <strong>{built.includedTurnCount} 轮</strong>对话（已自动排除你标记跑偏的{' '}
              <strong>{built.skippedExcludedCount} 轮</strong>，并附带{' '}
              <strong>{doc.mounts.length} 处</strong>段落挂载关系作为上下文提示）。生成结果独立保存在下方，不会覆盖左侧原话画布。
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-3.5 w-3.5 text-slate-500" />
            <span>API / 模型配置</span>
          </button>
        </div>

        {/* 重构模式单选 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setPreset('curate-restructure')}
            className={`rounded-xl border p-3.5 text-left transition ${
              preset === 'curate-restructure'
                ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-bold text-slate-900">
              🎯 纠偏过滤 + 追问就近归位（推荐）
            </div>
            <p className="mt-1 text-[11px] text-slate-600">
              自动剔除剩余跑偏废话，将追问补充归入对应段落，遇到前后勘误直接采用正确代码/参数，完整保留代码块与数学公式。
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPreset('summary-note')}
            className={`rounded-xl border p-3.5 text-left transition ${
              preset === 'summary-note'
                ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-bold text-slate-900">
              📚 提炼为结构化知识笔记
            </div>
            <p className="mt-1 text-[11px] text-slate-600">
              去除「一问一答」对话外壳，将多轮探讨总结重组为层次分明的技术文章或学习笔记。
            </p>
          </button>
        </div>

        {/* 可选附加要求 */}
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            附加整理要求（可选）
          </label>
          <input
            type="text"
            value={customInstruction}
            onChange={(e) => setCustomInstruction(e.target.value)}
            placeholder="例如：重点保留 Python 实现方案，忽略前面关于 Java 的顺带讨论…"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* 可折叠 API 设置抽屉 */}
        {showSettings && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                模型连接参数（仅保存在浏览器本地 storage）
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PROVIDER_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({ ...prev, ...p.patch }))
                    }
                    className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                  >
                    快速填入: {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  接口协议类型
                </label>
                <select
                  value={settings.provider}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      provider: e.target.value as AISettings['provider'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="openai-compatible">
                    OpenAI 兼容 (OpenAI / DeepSeek / OpenRouter / Ollama)
                  </option>
                  <option value="gemini">Google Gemini API</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  模型名称 (Model)
                </label>
                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) =>
                    setSettings({ ...settings, model: e.target.value })
                  }
                  placeholder="gpt-4o-mini / deepseek-chat / gemini-2.5-flash"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  API Base URL
                </label>
                <input
                  type="text"
                  value={settings.baseUrl}
                  onChange={(e) =>
                    setSettings({ ...settings, baseUrl: e.target.value })
                  }
                  placeholder="https://api.openai.com/v1"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  API Key（本地 Ollama 可留空）
                </label>
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) =>
                    setSettings({ ...settings, apiKey: e.target.value })
                  }
                  placeholder="sk-... 或 AIza..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {settingsSavedHint && (
                <span className="text-[11px] font-medium text-emerald-600">
                  ✓ 已保存到本地
                </span>
              )}
              <button
                type="button"
                onClick={handleSaveSettings}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900"
              >
                保存配置
              </button>
            </div>
          </div>
        )}

        {/* 执行按钮组：支持直连重构 + 免 Key 网页借力 */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={running || built.includedTurnCount === 0}
            onClick={handleRunDirectAI}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在纠偏与重构中…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>立即调用 AI 重构</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyPromptBundle}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {copiedPrompt ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-emerald-700">已复制完整重构指令包</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                <span>免 Key：复制重构 Prompt + 对话内容</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSendToHostComposer}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title={`将组装好的重构指令直接填入当前 ${adapter.label} 网页输入框`}
          >
            <Send className="h-3.5 w-3.5 text-indigo-600" />
            <span>免 Key：填入当前 {adapter.label} 输入框</span>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}
      </div>

      {/* 下方 AI 重构结果编辑与预览区 */}
      <div className="flex min-h-[320px] flex-1 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <span className="text-xs font-semibold text-slate-800">
            ✨ AI 重构稿（可直接微调内容，点击右上角「复制 Markdown」或「下载 .md」即导出此稿）
          </span>
          {doc.aiDraftMarkdown && (
            <button
              type="button"
              onClick={() =>
                dispatch({ type: 'SET_AI_DRAFT', markdown: undefined })
              }
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="h-3 w-3" />
              <span>清空重构稿</span>
            </button>
          )}
        </div>

        <textarea
          value={doc.aiDraftMarkdown ?? ''}
          onChange={(e) =>
            dispatch({ type: 'SET_AI_DRAFT', markdown: e.target.value })
          }
          placeholder="点击上方「立即调用 AI 重构」在此直接生成结构化 Markdown；或者使用「免 Key 复制重构指令包」把当前网页端 AI 生成的结果粘贴回此处统一保存导出。"
          className="flex-1 resize-none bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none cc-scrollbar"
        />
      </div>
    </div>
  );
};
