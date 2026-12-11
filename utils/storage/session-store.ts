import type {
  CuratedDocument,
  ExportClip,
  ExportScope,
  PendingQuoteAnchor,
} from '../core/models';

const DOC_PREFIX = 'cc_doc_v1:';
const ANCHOR_PREFIX = 'cc_anchors_v1:';
const AI_SETTINGS_KEY = 'cc_ai_settings_v1';

export type AIProviderType = 'openai-compatible' | 'gemini';

export interface AISettings {
  provider: AIProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'openai-compatible',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
};

function hasExtensionStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.storage && chrome.storage.local)
  );
}

async function getRaw<T>(key: string): Promise<T | null> {
  if (hasExtensionStorage()) {
    const res = await chrome.storage.local.get(key);
    return (res[key] as T | undefined) ?? null;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function setRaw<T>(key: string, value: T): Promise<void> {
  if (hasExtensionStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略隐私模式配额异常
  }
}

async function removeRaw(key: string): Promise<void> {
  if (hasExtensionStorage()) {
    await chrome.storage.local.remove(key);
    return;
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export async function loadCuratedDocument(
  conversationKey: string
): Promise<CuratedDocument | null> {
  return getRaw<CuratedDocument>(`${DOC_PREFIX}${conversationKey}`);
}

export async function saveCuratedDocument(doc: CuratedDocument): Promise<void> {
  await setRaw(`${DOC_PREFIX}${doc.conversationKey}`, doc);
}

export async function clearCuratedDocument(
  conversationKey: string
): Promise<void> {
  await removeRaw(`${DOC_PREFIX}${conversationKey}`);
}

export async function loadPendingAnchors(
  conversationKey: string
): Promise<PendingQuoteAnchor[]> {
  return (
    (await getRaw<PendingQuoteAnchor[]>(`${ANCHOR_PREFIX}${conversationKey}`)) ??
    []
  );
}

export async function appendPendingAnchor(
  anchor: PendingQuoteAnchor
): Promise<void> {
  const list = await loadPendingAnchors(anchor.conversationKey);
  const next = [...list.slice(-49), anchor];
  await setRaw(`${ANCHOR_PREFIX}${anchor.conversationKey}`, next);
}

export async function loadAISettings(): Promise<AISettings> {
  const saved = await getRaw<Partial<AISettings>>(AI_SETTINGS_KEY);
  return { ...DEFAULT_AI_SETTINGS, ...(saved ?? {}) };
}

export async function saveAISettings(settings: AISettings): Promise<void> {
  await setRaw(AI_SETTINGS_KEY, settings);
}

// ───────────────────────── 选择性导出：摘录篮 ─────────────────────────

const CLIPS_PREFIX = 'cc_clips_v1:';
const UI_PREFS_KEY = 'cc_ui_prefs_v1';
export const CLIPS_CHANGED_EVENT = 'cc:clips-changed';

/** 默认导出范围：auto = 有摘录时仅导出摘录，否则导出全部 */
export type DefaultExportScope = 'auto' | ExportScope;

export interface UIPrefs {
  defaultExportScope: DefaultExportScope;
  /** 鼠标移到 AI 回答段落左侧时显示「+」加入导出按钮 */
  showBlockHoverButton: boolean;
}

export const DEFAULT_UI_PREFS: UIPrefs = {
  defaultExportScope: 'auto',
  showBlockHoverButton: true,
};

export async function loadUIPrefs(): Promise<UIPrefs> {
  const saved = await getRaw<Partial<UIPrefs>>(UI_PREFS_KEY);
  return { ...DEFAULT_UI_PREFS, ...(saved ?? {}) };
}

export async function saveUIPrefs(prefs: UIPrefs): Promise<void> {
  await setRaw(UI_PREFS_KEY, prefs);
}

function notifyClipsChanged(conversationKey: string, clips: ExportClip[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CLIPS_CHANGED_EVENT, { detail: { conversationKey, clips } })
  );
}

export async function loadClips(conversationKey: string): Promise<ExportClip[]> {
  return (await getRaw<ExportClip[]>(`${CLIPS_PREFIX}${conversationKey}`)) ?? [];
}

async function saveClips(
  conversationKey: string,
  clips: ExportClip[]
): Promise<ExportClip[]> {
  if (clips.length === 0) {
    await removeRaw(`${CLIPS_PREFIX}${conversationKey}`);
  } else {
    await setRaw(`${CLIPS_PREFIX}${conversationKey}`, clips);
  }
  notifyClipsChanged(conversationKey, clips);
  return clips;
}

/** 判断两条摘录是否指向同一内容（同一段落块，或同一轮里完全相同的选区） */
export function isSameClipTarget(a: ExportClip, b: Omit<ExportClip, 'id' | 'createdAt'>): boolean {
  if (a.turnIndex !== b.turnIndex || a.kind !== b.kind) return false;
  if (a.kind === 'block') return a.blockFingerprint === b.blockFingerprint;
  if (a.highlight && b.highlight) {
    return a.highlight.rootKey === b.highlight.rootKey &&
      a.highlight.start === b.highlight.start && a.highlight.end === b.highlight.end;
  }
  return a.markdown.trim() === b.markdown.trim();
}

/**
 * 添加摘录；若已存在相同目标则不重复添加。
 * 返回 { added, clips }
 */
export async function addClip(
  clip: Omit<ExportClip, 'id' | 'createdAt'>
): Promise<{ added: boolean; clips: ExportClip[] }> {
  const list = await loadClips(clip.conversationKey);
  const existing = list.find((c) => isSameClipTarget(c, clip));
  if (existing) {
    // Re-selecting an old clip upgrades it with a restorable location.
    if (!existing.highlight && clip.highlight) {
      existing.highlight = clip.highlight;
      return { added: false, clips: await saveClips(clip.conversationKey, list) };
    }
    return { added: false, clips: list };
  }
  const next: ExportClip[] = [
    ...list,
    {
      ...clip,
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    },
  ].slice(-300);
  return { added: true, clips: await saveClips(clip.conversationKey, next) };
}

export async function removeClip(
  conversationKey: string,
  clipId: string
): Promise<ExportClip[]> {
  const list = await loadClips(conversationKey);
  return saveClips(
    conversationKey,
    list.filter((c) => c.id !== clipId)
  );
}

export async function clearClips(conversationKey: string): Promise<void> {
  await saveClips(conversationKey, []);
}
