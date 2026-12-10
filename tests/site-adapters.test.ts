import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatgptAdapter } from '../utils/adapters/chatgpt';
import { geminiAdapter } from '../utils/adapters/gemini';
import { resolveAdapter } from '../utils/adapters/registry';
import { siteForUrl, siteMatches } from '../utils/adapters/sites';
import { t } from '../utils/i18n';
import en from '../public/_locales/en/messages.json';
import zh from '../public/_locales/zh_CN/messages.json';
import tw from '../public/_locales/zh_TW/messages.json';

const fixture = (body: string) => new DOMParser().parseFromString(body, 'text/html');
const page = new URL('https://chatgpt.com/g/g-test/c/now');
const gemini = new URL('https://gemini.google.com/u/2/app/now');
const viewport = (el: HTMLElement, height: () => number) => Object.defineProperties(el, {
  clientHeight: { value: 100 }, scrollHeight: { get: height },
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('site routing and localization', () => {
  it('uses the injected HTTPS hosts and preserves the playground override', () => {
    for (const match of siteMatches) expect(siteForUrl(new URL(match))).toBeDefined();
    const doc = fixture('');
    expect(resolveAdapter(page, doc)).toBe(chatgptAdapter);
    expect(resolveAdapter(gemini, doc)).toBe(geminiAdapter);
    expect(resolveAdapter(new URL('https://example.org/?chatgpt.com'), doc)).toBeNull();
    expect(resolveAdapter(new URL('http://gemini.google.com'), doc)).toBeNull();
    expect(geminiAdapter.getConversationKey(gemini, doc)).toBe('gemini:now');
    doc.documentElement.dataset.ccPlatform = 'chatgpt';
    doc.documentElement.dataset.ccConvKey = 'playground:test';
    expect(resolveAdapter(new URL('chrome-extension://test/playground.html'), doc)).toBe(chatgptAdapter);
  });
  it('keeps locale keys in sync and uses browser messages with an English fallback', () => {
    for (const catalog of [zh, tw]) expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
    vi.stubGlobal('chrome', { i18n: { getMessage: (key: string) => key === 'organize' ? zh.organize.message : '' } });
    expect(t('organize')).toBe(zh.organize.message);
    expect(t('openStudio')).toBe(en.openStudio.message);
  });
});

it('reuses normalized answer blocks until the DOM changes', () => {
  const doc = fixture('<user-query>Question</user-query><model-response><message-content><p><a href="https://example.org/old">Link</a></p></message-content></model-response>');
  expect(geminiAdapter.extractTurnAt(doc, 0)?.assistantBlocks[0].rawMarkdown).toContain('/old');
  doc.querySelector('a')!.setAttribute('href', 'https://example.org/new');
  expect(geminiAdapter.extractTurnAt(doc, 0)?.assistantBlocks[0].rawMarkdown).toContain('/new');
  doc.querySelector('a')!.firstChild!.textContent = 'Updated';
  expect(geminiAdapter.extractTurns(doc)[0].assistantBlocks[0].rawMarkdown).toContain('[Updated]');
});

it('preloads older Gemini turns in transcript order and retains the reading position', async () => {
  vi.useFakeTimers();
  const pair = (q: string) => `<conversation-container><user-query>${q}</user-query><model-response><p>Answer</p></model-response></conversation-container>`;
  const doc = fixture(`<infinite-scroller class="chat-history">${pair('Newest')}</infinite-scroller>`);
  const scroll = doc.querySelector<HTMLElement>('infinite-scroller')!;
  viewport(scroll, () => scroll.childElementCount * 300);
  scroll.scrollTop = 170;
  scroll.addEventListener('scroll', () => {
    if (scroll.scrollTop === 0 && scroll.childElementCount === 1) scroll.insertAdjacentHTML('afterbegin', pair('Older'));
  });
  const result = geminiAdapter.extractAllTurnsAsync!(doc);
  await vi.runAllTimersAsync();
  expect((await result).map(t => t.cleanUserPrompt)).toEqual(['Older', 'Newest']);
  expect(scroll.scrollTop).toBe(470);

  const scrollEvent = vi.fn();
  scroll.addEventListener('scroll', scrollEvent);
  scroll.insertAdjacentHTML('beforeend', pair('Just added'));
  // Recent settled prefix: no scrolling, but the new turn still appears.
  const immediate = await geminiAdapter.extractAllTurnsAsync!(doc);
  expect(immediate.map(t => t.cleanUserPrompt)).toEqual(['Older', 'Newest', 'Just added']);
  expect(scrollEvent).not.toHaveBeenCalled();
  expect(scroll.scrollTop).toBe(470);
});
