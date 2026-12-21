import { createAnswerHeadingLevel } from '../core/answer-headings';
import { t } from '../i18n';

export interface OutlineEntry {
  element: Element;
  turnKey?: string;
  text: string;
  /** 1 marks a user prompt; 2–6 mark answer heading levels. */
  level: number;
}

const OMIT = 'nav, aside, form, [hidden], [inert], [aria-hidden="true"], details:not([open]), .sr-only, .visually-hidden, .screen-reader-only, .cdk-visually-hidden, [data-cc-ignore], [data-markdown-copy="exclude"], model-thoughts';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const OMIT_LABEL = `${OMIT}, button, svg, script, style`;

// Stop at the first visible text or heading, without extracting the answer body.
function answerIntroTarget(answer: Element): Element | null {
  const walker = answer.ownerDocument.createTreeWalker(answer, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.nodeValue?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      const element = node as Element;
      if (element.matches(OMIT_LABEL)) return NodeFilter.FILTER_REJECT;
      return element.matches(HEADINGS) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  const first = walker.nextNode();
  return first?.nodeType === Node.TEXT_NODE ? first.parentElement : null;
}

export function readMountedOutline(
  scope: ParentNode,
  prompts: string,
  answers: string,
  answerFallback?: string,
  turnKey?: (node: Element) => string | undefined,
): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  let currentAnswer: Element | null = null;
  let headingLevel = createAnswerHeadingLevel();
  for (const node of scope.querySelectorAll(`${prompts}, ${answers}, ${HEADINGS}`)) {
    if (node.closest(OMIT)) continue;
    const prompt = node.matches(prompts);
    if (prompt) {
      if (node.querySelector(prompts)) continue;
      currentAnswer = null;
    } else if (node.matches(answers)) {
      // Sites nest answer containers; only the innermost one owns the label.
      if (node.querySelector(answers)) continue;
      const intro = answerIntroTarget(node);
      if (intro) entries.push({ element: intro, turnKey: turnKey?.(node), text: t('answerHeading'), level: 2 });
      continue;
    } else {
      const role = node.closest(`${prompts}, ${answers}`);
      const answer = role ?? (answerFallback && node.closest(answerFallback));
      if (!answer || (role && !role.matches(answers))) continue;
      if (answer !== currentAnswer) {
        currentAnswer = answer;
        headingLevel = createAnswerHeadingLevel();
      }
    }

    const label = node.cloneNode(true) as Element;
    label.querySelectorAll(`${OMIT_LABEL}${prompt ? `, ${answers}` : ''}`).forEach(child => child.remove());
    label.querySelectorAll(`br, p, div, li, ${HEADINGS}`).forEach(child => {
      child.before(' ');
      child.after(' ');
    });
    const text = (label.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) entries.push({ element: node, turnKey: turnKey?.(node), text, level: prompt ? 1 : headingLevel(Number(node.tagName[1])) });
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
