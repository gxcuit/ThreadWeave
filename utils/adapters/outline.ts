export interface OutlineEntry {
  element: Element;
  turnKey?: string;
  text: string;
  /** 0 marks a user prompt; 1–6 mark answer heading levels. */
  level: number;
}

const OMIT = 'nav, aside, form, [hidden], [inert], [aria-hidden="true"], details:not([open]), .sr-only, .visually-hidden, .screen-reader-only, .cdk-visually-hidden, [data-cc-ignore], [data-markdown-copy="exclude"], model-thoughts';

export function readMountedOutline(
  scope: ParentNode,
  prompts: string,
  answers: string,
  answerFallback?: string,
  turnKey?: (node: Element) => string | undefined,
): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  for (const node of scope.querySelectorAll(`${prompts}, h1, h2, h3, h4, h5, h6`)) {
    if (node.closest(OMIT)) continue;
    const prompt = node.matches(prompts);
    if (prompt) {
      if (node.querySelector(prompts)) continue;
    } else {
      const role = node.closest(`${prompts}, ${answers}`);
      if (role ? !role.matches(answers) : !answerFallback || !node.closest(answerFallback)) continue;
    }

    const label = node.cloneNode(true) as Element;
    label.querySelectorAll(`${OMIT}, button, svg, script, style${prompt ? `, ${answers}` : ''}`).forEach(child => child.remove());
    label.querySelectorAll('br, p, div, li, h1, h2, h3, h4, h5, h6').forEach(child => {
      child.before(' ');
      child.after(' ');
    });
    const text = (label.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) entries.push({ element: node, turnKey: turnKey?.(node), text, level: prompt ? 0 : Number(node.tagName[1]) });
  }
  return entries;
}

export function findTranscriptScroller(doc: Document, selectors: string): HTMLElement | null {
  const candidates = Array.from(doc.querySelectorAll<HTMLElement>(selectors)).filter(el =>
    !el.closest(OMIT));
  return candidates.find(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight)
    ?? candidates.find(el => el.clientHeight > 0) ?? candidates[0] ?? null;
}

export function scrollTranscriptToEdge(scroller: Element, edge: 'top' | 'bottom'): void {
  const reverse = scroller.ownerDocument.defaultView?.getComputedStyle(scroller).flexDirection === 'column-reverse';
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const top = reverse ? (edge === 'top' ? -max : 0) : (edge === 'top' ? 0 : max);
  scroller.scrollTo({ top, behavior: 'instant' });
}
