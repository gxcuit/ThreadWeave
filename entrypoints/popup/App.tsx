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

import { siteForUrl } from '@/utils/adapters/sites';
import { t } from '@/utils/i18n';

function isSupportedTabUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return Boolean(siteForUrl(url)) || url.href === chrome.runtime.getURL('/playground.html');
  } catch { return false; }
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
        setStatusNote(t('noTab'));
        return;
      }

      if (!isSupportedTabUrl(tab.url)) {
        setStatusNote(
          t('unsupported')
        );
        return;
      }

      await chrome.tabs.sendMessage(tab.id, {
        type: 'CC_OPEN_STUDIO',
      } satisfies ExtensionRuntimeMessage);
      window.close();
    } catch {
      setStatusNote(t('refresh'));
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
          alt=""
          className="h-8 w-8 shrink-0 rounded-lg shadow-xs"
        />
        <div>
          <h1 className="text-sm font-bold text-slate-900">{t('extShortName')}</h1>
          <p className="text-[11px] text-slate-500">
            {t('tagline')}
          </p>
        </div>
      </div>

      {/* 页内选择性摘录开关选项 */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-slate-800">
          <span>{t('hoverClips')}</span>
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
          {t('clipHint')}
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
          <span>{t('openStudio')} (Alt+Shift+E)</span>
        </button>

        <button
          type="button"
          onClick={handleOpenPlayground}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <FlaskConical className="h-3.5 w-3.5 text-indigo-600" />
          <span>{t('openSandbox')}</span>
          <ExternalLink className="h-3 w-3 text-slate-400" />
        </button>
      </div>

      {statusNote && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          {statusNote}
        </div>
      )}

      {/* AI 接口设置 */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
        <div className="text-xs font-semibold text-slate-800">
          {t('aiSettings')}
        </div>
        <label htmlFor="cc-ai-provider" className="block text-xs">{t('provider')}</label>
        <select id="cc-ai-provider"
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
            {t('compatible')}
          </option>
          <option value="gemini">Google Gemini API</option>
        </select>

        <label htmlFor="cc-base-url" className="block text-xs">{t('baseUrl')}</label>
        <input id="cc-base-url"
          type="url"
          value={settings.baseUrl}
          onChange={(e) =>
            setSettings({ ...settings, baseUrl: e.target.value })
          }
          placeholder="https://api.openai.com/v1"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        <label htmlFor="cc-model" className="block text-xs">{t('model')}</label>
        <input id="cc-model"
          type="text"
          value={settings.model}
          onChange={(e) => setSettings({ ...settings, model: e.target.value })}
          placeholder="gpt-4o-mini / deepseek-chat"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        <label htmlFor="cc-key" className="block text-xs">{t('apiKey')}</label>
        <input id="cc-key"
          type="password"
          value={settings.apiKey}
          onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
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
              <span>{t('saved')}</span>
            </>
          ) : (
            <span>{t('save')}</span>
          )}
        </button>
      </div>
    </div>
  );
};
