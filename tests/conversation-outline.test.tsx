import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConversationOutline } from '../components/ConversationOutline';
import { chatgptAdapter } from '../utils/adapters/chatgpt';
import { geminiAdapter } from '../utils/adapters/gemini';
import { scrollTranscriptToEdge } from '../utils/adapters/outline';

const transcript = `
  <nav><div data-message-author-role="user">Sidebar entry</div></nav>
  <main class="thread-scroll-container">
    <div data-turn="user">
      <div data-message-author-role="user"><span class="sr-only">You said:</span>How does this work?<h4>Prompt heading</h4></div>
      <div data-message-author-role="assistant"><h2>Overview</h2><details><h3>Hidden</h3></details></div>
    </div>
    <div data-turn="assistant"><h3>Another mounted answer</h3></div>
  </main>`;

const fixture = (html: string) => new DOMParser().parseFromString(html, 'text/html');

function stubScroll(element: Element, height = 500, viewport = 120) {
  const scrollTo = vi.fn();
  Object.defineProperties(element, {
    scrollHeight: { value: height, configurable: true }, clientHeight: { value: viewport }, scrollTo: { value: scrollTo },
  });
  return scrollTo;
}

function virtualChat(olderCount = 0) {
  const main = document.createElement('main');
  main.className = 'thread-scroll-container';
  document.body.append(main);
  const scrollTo = stubScroll(main, 1500, 500);
  const center = vi.fn();
  const renderWindow = () => {
    if (main.scrollTop === 0 && olderCount) {
      Object.defineProperty(main, 'scrollHeight', { value: main.scrollHeight + olderCount * 500 });
      olderCount = 0;
    }
    const index = olderCount + Math.floor(main.scrollTop / 500);
    main.innerHTML = `<div data-virtualized-turn><div data-turn-key="turn-${index}">
      <div data-turn="user">Question ${index}</div>
      <div data-turn="assistant"><h2>Summary</h2></div>
    </div></div>`;
    main.querySelector('h2')!.scrollIntoView = () => center(index);
  };
  main.addEventListener('scroll', renderWindow);
  scrollTo.mockImplementation(({ top }) => {
    main.scrollTop = top;
    renderWindow();
  });
  main.scrollTop = 1000;
  renderWindow();
  const view = render(<ConversationOutline adapter={chatgptAdapter} href={window.location.href} />);
  const panel = screen.getByRole('navigation', { name: 'Outline' });
  const toggle = (newState: string) => fireEvent(panel, Object.assign(new Event('toggle'), { newState }));
  toggle('open');
  return {
    main, center, toggle, scrollTo,
    labels: () => Array.from(panel.querySelectorAll('li'), item => item.textContent),
    click: (name: string) => fireEvent.click(within(panel).getByRole('button', { name })),
    cleanup: () => { view.unmount(); main.remove(); },
  };
}

describe('mounted conversation outline', () => {
  it('starts with the latest window, fills gaps on Top and retains navigable entries after Bottom and reopen', async () => {
    vi.useFakeTimers();
    const chat = virtualChat();
    try {
      expect(chat.labels()).toEqual(['Question 2', 'Summary']);
      expect(chat.scrollTo).not.toHaveBeenCalled();
      chat.click('Top');
      await act(async () => vi.advanceTimersByTimeAsync(1500));
      expect(chat.main.scrollTop).toBe(0);
      const all = ['Question 0', 'Summary', 'Question 1', 'Summary', 'Question 2', 'Summary'];
      expect(chat.labels()).toEqual(all);
      chat.click('Bottom');
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(chat.main.scrollTop).toBe(1000);
      expect(chat.labels()).toEqual(all);
      chat.toggle('closed');
      chat.toggle('open');
      expect(chat.labels()).toEqual(all);
      fireEvent.click(screen.getAllByRole('button', { name: 'Summary' })[1]);
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(chat.center).toHaveBeenCalledWith(1);
      expect(chat.labels()).toEqual(all);
    } finally {
      chat.cleanup();
      vi.useRealTimers();
    }
  });

  it('fills a prepended virtual page and adjusts cached jump positions', async () => {
    vi.useFakeTimers();
    const chat = virtualChat(3);
    try {
      chat.click('Top');
      await act(async () => vi.advanceTimersByTimeAsync(2000));
      expect(chat.labels().filter(text => text !== 'Summary')).toEqual([
        'Question 0', 'Question 1', 'Question 2', 'Question 3', 'Question 4', 'Question 5',
      ]);
      chat.click('Question 4');
      expect(Math.floor(chat.main.scrollTop / 500)).toBe(4);
    } finally {
      chat.cleanup();
      vi.useRealTimers();
    }
  });

  it('caches manually visited windows, updates headings in place and stops walking when Bottom is clicked', async () => {
    vi.useFakeTimers();
    const chat = virtualChat();
    try {
      chat.scrollTo({ top: 500 });
      await act(async () => vi.advanceTimersByTimeAsync(300));
      chat.main.querySelector('h2')!.textContent = 'Edited';
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(chat.labels()).toEqual(['Question 1', 'Edited', 'Question 2', 'Summary']);
      chat.click('Top');
      await act(async () => vi.advanceTimersByTimeAsync(50));
      chat.click('Bottom');
      await act(async () => vi.advanceTimersByTimeAsync(1500));
      expect(chat.main.scrollTop).toBe(1000);
      expect(chat.labels()).not.toContain('Question 0');
    } finally {
      chat.cleanup();
      vi.useRealTimers();
    }
  });

  it('loads older Gemini pages on Top and leaves the reverse scroller at the oldest message', async () => {
    vi.useFakeTimers();
    const main = document.createElement('infinite-scroller');
    main.className = 'chat-history';
    main.style.flexDirection = 'column-reverse';
    document.body.append(main);
    const prepend = (name: string) => {
      main.insertAdjacentHTML('afterbegin', `<user-query>${name}</user-query>`);
    };
    prepend('Newest');
    Object.defineProperties(main, {
      scrollHeight: { get: () => main.childElementCount * 400 },
      clientHeight: { value: 300 },
      scrollTo: { value: ({ top }: ScrollToOptions) => { main.scrollTop = top!; } },
    });
    main.addEventListener('scroll', () => {
      if (main.scrollTop === -100) prepend('Middle');
      if (main.scrollTop === -500) prepend('Oldest');
    });
    const view = render(<ConversationOutline adapter={geminiAdapter} href={window.location.href} />);
    try {
      const panel = screen.getByRole('navigation', { name: 'Outline' });
      fireEvent(panel, Object.assign(new Event('toggle'), { newState: 'open' }));
      expect(main.scrollTop).toBe(0);
      fireEvent.click(within(panel).getByRole('button', { name: 'Top' }));
      await act(async () => vi.advanceTimersByTimeAsync(3200));
      expect(main.scrollTop).toBe(-900);
      fireEvent.click(within(panel).getByRole('button', { name: 'Bottom' }));
      expect(main.scrollTop).toBe(0);
      expect(Array.from(panel.querySelectorAll('li'), el => el.textContent)).toEqual(['Oldest', 'Middle', 'Newest']);
    } finally {
      view.unmount();
      main.remove();
      vi.useRealTimers();
    }
  });

  it('reads ChatGPT prompts and answer headings in DOM order, including an isolated mounted answer', () => {
    const entries = chatgptAdapter.getMountedOutline(fixture(transcript));
    expect(entries.map(({ text, level }) => [text, level])).toEqual([
      ['How does this work? Prompt heading', 1], ['Overview', 2], ['Another mounted answer', 2],
    ]);
  });

  it('starts each answer at level two and nests subsections without skipping levels', () => {
    const doc = fixture(`<main>
      <div data-turn="user">First</div>
      <div data-turn="assistant"><h1>A</h1><h3>B</h3><h4>C</h4><h1>D</h1></div>
      <div data-turn="user">Second</div>
      <div data-turn="assistant"><h4>E</h4><h5>F</h5></div>
    </main>`);
    expect(chatgptAdapter.getMountedOutline(doc).map(entry => entry.level)).toEqual([1, 2, 3, 4, 2, 1, 2, 3]);
  });

  it('adds one jump target for a plain answer or introduction, skipping hidden content', () => {
    const doc = fixture(`<main>
      <user-query>Question</user-query>
      <model-response><message-content><p>Plain answer</p></message-content></model-response>
      <user-query>Next</user-query>
      <model-response><message-content>Intro<h3>Details</h3></message-content></model-response>
      <model-response><model-thoughts>Hidden</model-thoughts><button>Copy</button></model-response>
    </main>`);
    const entries = geminiAdapter.getMountedOutline(doc);
    expect(entries.map(({ text, level }) => [text, level])).toEqual([
      ['Question', 1], ['AI answer', 2], ['Next', 1], ['AI answer', 2], ['Details', 2],
    ]);
    expect(entries[1].element).toBe(doc.querySelector('message-content p'));
  });

  it('excludes the Gemini sidebar and thought headings, and supports reverse transcript edges', () => {
    const doc = fixture(`
      <infinite-scroller><user-query>Wrong container</user-query></infinite-scroller>
      <infinite-scroller class="chat-history">
        <user-query><span class="cdk-visually-hidden">You said:</span>Question</user-query>
        <model-response><model-thoughts><h2>Thought</h2></model-thoughts><message-content><h1>Answer</h1></message-content></model-response>
      </infinite-scroller>`);
    expect(geminiAdapter.getMountedOutline(doc).map(({ text, level }) => [text, level])).toEqual([
      ['Question', 1], ['Answer', 2],
    ]);
    const scroller = geminiAdapter.getTranscriptScroller(doc)!;
    document.body.append(scroller);
    try {
      scroller.style.flexDirection = 'column-reverse';
      const scrollTo = stubScroll(scroller);
      scrollTranscriptToEdge(scroller, 'top');
      scrollTranscriptToEdge(scroller, 'bottom');
      expect(scrollTo.mock.calls).toEqual([[{ top: -380, behavior: 'instant' }], [{ top: 0, behavior: 'instant' }]]);
    } finally {
      scroller.remove();
    }
  });

  it('jumps to mounted nodes and edges and refreshes recycled rows without a full scan', async () => {
    const source = document.createElement('div');
    source.innerHTML = transcript;
    document.body.append(source);
    const scroller = source.querySelector('main')!;
    const scrollTo = stubScroll(scroller);
    const heading = scroller.querySelector('h2')!;
    const scrollIntoView = vi.fn();
    Object.defineProperty(heading, 'scrollIntoView', { value: scrollIntoView });
    const getMountedOutline = vi.fn(chatgptAdapter.getMountedOutline);
    const extractTurns = vi.fn();
    const extractAllTurnsAsync = vi.fn();
    const adapter = { ...chatgptAdapter, getMountedOutline, extractTurns, extractAllTurnsAsync };
    const view = render(<ConversationOutline adapter={adapter} href={window.location.href} />);
    try {
      expect(getMountedOutline).not.toHaveBeenCalled();
      const panel = screen.getByRole('navigation', { name: 'Outline' });
      expect(screen.getByRole('button', { name: 'Outline' }).getAttribute('popovertarget')).toBe(panel.id);
      fireEvent(panel, Object.assign(new Event('toggle', { bubbles: true }), { newState: 'open' }));
      const outline = within(panel);
      expect(outline.getAllByRole('listitem').map(item => item.getAttribute('aria-level'))).toEqual(['1', '2', '2']);
      fireEvent.click(outline.getByRole('button', { name: 'Overview' }));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'center' });
      expect(scrollTo).not.toHaveBeenCalled();
      fireEvent.click(outline.getByRole('button', { name: 'Top' }));
      fireEvent.click(outline.getByRole('button', { name: 'Bottom' }));
      expect(scrollTo.mock.calls).toEqual([[{ top: 0, behavior: 'instant' }], [{ top: 380, behavior: 'instant' }]]);

      heading.textContent = 'Recycled heading';
      fireEvent.click(outline.getByRole('button', { name: 'Overview' }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(outline.getByRole('button', { name: 'Recycled heading' })).toBeTruthy());
      expect(extractTurns).not.toHaveBeenCalled();
      expect(extractAllTurnsAsync).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      source.remove();
    }
  });
});
