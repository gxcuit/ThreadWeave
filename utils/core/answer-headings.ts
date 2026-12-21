/**
 * Each answer starts at H2, regardless of the site's first heading level.
 * Only a deeper source heading opens a subsection; skipped levels stay compact.
 */
export function createAnswerHeadingLevel() {
  const ancestors: number[] = [];
  return (sourceLevel: number) => {
    while (ancestors.length && ancestors[ancestors.length - 1] >= sourceLevel) {
      ancestors.pop();
    }
    ancestors.push(sourceLevel);
    return Math.min(6, 1 + ancestors.length);
  };
}
