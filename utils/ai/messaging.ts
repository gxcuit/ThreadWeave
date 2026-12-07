import type { ExportScope } from '../core/models';
import type { AISettings, UIPrefs } from '../storage/session-store';
import { executeAIRestructureRequest } from './llm-client';

export interface ActiveTabSessionSummary {
  supported: boolean;
  conversationKey: string;
  title: string;
  platform: string;
  sourceUrl: string;
  clipCount: number;
  hasActiveSelection: boolean;
}

export type ExtensionRuntimeMessage =
  | {
      type: 'CC_RUN_AI_RESTRUCTURE';
      settings: AISettings;
      systemPrompt: string;
      userMessage: string;
    }
  | {
      type: 'CC_OPEN_STUDIO';
      scope?: ExportScope;
    }
  | {
      type: 'CC_GET_SESSION_SUMMARY';
    }
  | {
      type: 'CC_ADD_CURRENT_SELECTION';
    }
  | {
      type: 'CC_CLEAR_SESSION_CLIPS';
    }
  | {
      type: 'CC_EXPORT_MARKDOWN_NOW';
      scope: ExportScope;
    }
  | {
      type: 'CC_UI_PREFS_UPDATED';
      prefs: UIPrefs;
    };

export type AIRestructureResponse =
  | { ok: true; markdown: string }
  | { ok: false; error: string };

/**
 * 优先通过扩展 Background Service Worker 发起请求以彻底绕开 ChatGPT/Gemini 页面 CSP 限制；
 * 在纯网页沙盒或测试环境中自动回退为本地直接请求。
 */
export async function requestAIRestructure(
  settings: AISettings,
  payload: { systemPrompt: string; userMessage: string }
): Promise<string> {
  if (
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    typeof chrome.runtime.sendMessage === 'function' &&
    chrome.runtime.id
  ) {
    const response = (await chrome.runtime.sendMessage({
      type: 'CC_RUN_AI_RESTRUCTURE',
      settings,
      systemPrompt: payload.systemPrompt,
      userMessage: payload.userMessage,
    } satisfies ExtensionRuntimeMessage)) as AIRestructureResponse | undefined;

    if (response) {
      if (!response.ok) {
        throw new Error(response.error);
      }
      return response.markdown;
    }
  }

  return executeAIRestructureRequest(settings, payload);
}
