import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  FlaskConical,
  FolderKanban,
} from 'lucide-react';
import type { ExtensionRuntimeMessage } from '@/utils/ai/messaging';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_UI_PREFS,
  loadAISettings,
  loadUIPrefs,
  saveAISettings,
  saveUIPrefs,
  type AISettings,
  type UIPrefs,
} from '@/utils/storage/session-store';

function isSupportedTabUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.includes('chatgpt.com') ||
    url.includes('chat.openai.com') ||
    url.includes('gemini.google.com') ||
    url.includes('/playground.html')
  );
}

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [uiPrefs, setUiPrefs] = useState<UIPrefs>(DEFAULT_UI_PREFS);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const [loadedAI, loadedPrefs] = await Promise.all([
        loadAISettings(),
        loadUIPrefs(),
      ]);
      if (cancelled) return;
      setSettings(loadedAI);
      setUiPrefs(loadedPrefs);

      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (tab?.id && isSupportedTabUrl(tab.url)) {
          setActiveTabId(tab.id);
        }
      } catch {
        // ignore
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  const updatePrefs = async (patch: Partial<UIPrefs>) => {
    const next = { ...uiPrefs, ...patch };
    setUiPrefs(next);
    await saveUIPrefs(next);
    if (activeTabId) {
      try {
        await chrome.tabs.sendMessage(activeTabId, {
          type: 'CC_UI_PREFS_UPDATED',
          prefs: next,
        } satisfies ExtensionRuntimeMessage);
      } catch {
        // ignore
      }
    }
  };

  const handleOpenInCurrentTab = async () => {
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!tab?.id || !tab.url) {
        setStatusNote('未找到活动标签页');
        return;
      }

      if (!isSupportedTabUrl(tab.url)) {
        setStatusNote(
          '请先切换到 ChatGPT 或 Gemini 对话页，或点击下方演练沙盒体验。'
        );
        return;
      }

      await chrome.tabs.sendMessage(tab.id, {
        type: 'CC_OPEN_STUDIO',
      } satisfies ExtensionRuntimeMessage);
      window.close();
    } catch {
      setStatusNote('请刷新一次当前 ChatGPT / Gemini 页面使扩展脚本生效。');
    }
  };

  const handleOpenPlayground = () => {
    const url = chrome.runtime.getURL('/playground.html');
    chrome.tabs.create({ url });
    window.close();
  };

  const handleSave = async () => {
    await saveAISettings(settings);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  };

  return (
    <div className="cc-root w-[348px] bg-slate-50 p-4 text-slate-800 space-y-3">
      {/* 头部 */}
      <div className="flex items-center gap-2.5">
        <img
          src="/icon/128.png"
          alt="语织 · ThreadWeave"
          title="语织 · ThreadWeave"
          className="h-8 w-8 shrink-0 rounded-lg shadow-xs"
        />
        <div>
          <h1 className="text-sm font-bold text-slate-900">语织 · ThreadWeave</h1>
          <p className="text-[11px] text-slate-500">
            选择性摘录 · 追问段落归位 · AI 纠偏导出
          </p>
        </div>
      </div>

      {/* 页内选择性摘录开关选项 */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-slate-800">
          <span>鼠标移至段落左侧显示「+ 添加此段」</span>
          <input
            type="checkbox"
            checked={uiPrefs.showBlockHoverButton}
            onChange={(e) =>
              updatePrefs({ showBlockHoverButton: e.target.checked })
            }
            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
          />
        </label>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          划词选中文字或悬停段落左侧添加内容后，在页面右下角<strong>「整理并导出」</strong>中查看与导出。
        </p>
      </div>

      {/* 打开工作台与沙盒 */}
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={handleOpenInCurrentTab}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <FolderKanban className="h-4 w-4" />
          <span>打开当前页编排工作台 (Alt+Shift+E)</span>
        </button>

        <button
          type="button"
          onClick={handleOpenPlayground}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <FlaskConical className="h-3.5 w-3.5 text-indigo-600" />
          <span>打开内置演练沙盒 (Playground)</span>
          <ExternalLink className="h-3 w-3 text-slate-400" />
        </button>
      </div>

      {statusNote && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          {statusNote}
        </div>
      )}

      {/* AI 接口设置 */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
        <div className="text-xs font-semibold text-slate-800">
          ✨ AI 纠偏与重构接口设置（可选）
        </div>
        <select
          value={settings.provider}
          onChange={(e) =>
            setSettings({
              ...settings,
              provider: e.target.value as AISettings['provider'],
            })
          }
          className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs"
        >
          <option value="openai-compatible">
            OpenAI 兼容 / DeepSeek / Ollama
          </option>
          <option value="gemini">Google Gemini API</option>
        </select>

        <input
          type="text"
          value={settings.baseUrl}
          onChange={(e) =>
            setSettings({ ...settings, baseUrl: e.target.value })
          }
          placeholder="Base URL (如 https://api.openai.com/v1)"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        <input
          type="text"
          value={settings.model}
          onChange={(e) => setSettings({ ...settings, model: e.target.value })}
          placeholder="Model (如 gpt-4o-mini / deepseek-chat)"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        <input
          type="password"
          value={settings.apiKey}
          onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
          placeholder="API Key（免 Key 模式或本地 Ollama 可留空）"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        <button
          type="button"
          onClick={handleSave}
          className="flex w-full items-center justify-center gap-1 rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          {saved ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span>已保存</span>
            </>
          ) : (
            <span>保存 AI 设置</span>
          )}
        </button>
      </div>
    </div>
  );
};
