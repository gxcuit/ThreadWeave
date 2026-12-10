import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    scrollHeight: { value: height }, clientHeight: { value: viewport }, scrollTo: { value: scrollTo },
  });
  return scrollTo;
}

describe('mounted conversation outline', () => {
  it('reads ChatGPT prompts and answer headings in DOM order, including an isolated mounted answer', () => {
    const entries = chatgptAdapter.getMountedOutline(fixture(transcript));
    expect(entries.map(({ text, level }) => [text, level])).toEqual([
      ['How does this work? Prompt heading', 0], ['Overview', 2], ['Another mounted answer', 3],
    ]);
  });

  it('excludes the Gemini sidebar and thought headings, and supports reverse transcript edges', () => {
    const doc = fixture(`
      <infinite-scroller><user-query>Wrong container</user-query></infinite-scroller>
      <infinite-scroller class="chat-history">
        <user-query><span class="cdk-visually-hidden">You said:</span>Question</user-query>
        <model-response><model-thoughts><h2>Thought</h2></model-thoughts><message-content><h1>Answer</h1></message-content></model-response>
      </infinite-scroller>`);
    expect(geminiAdapter.getMountedOutline(doc).map(entry => entry.text)).toEqual(['Question', 'Answer']);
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
