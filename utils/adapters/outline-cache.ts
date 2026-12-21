import type { OutlineEntry } from './outline';

type Label = Pick<OutlineEntry, 'text' | 'level'>;
export interface CachedGroup {
  key: string;
  top: number;
  entries: Label[];
}

// A turn is refreshed as a unit: streaming headings can change or disappear,
// and identical headings in different turns must remain separate targets.
export function groupOutline(entries: OutlineEntry[]) {
  const groups: { key: string; entries: OutlineEntry[] }[] = [];
  const occurrences = new Map<string, number>();
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && (entry.turnKey ? last.entries[0].turnKey === entry.turnKey : entry.level > 1)) {
      last.entries.push(entry);
      continue;
    }
    const id = entry.turnKey ? `turn:${entry.turnKey}` : `${entry.level}:${entry.text}`;
    const index = occurrences.get(id) ?? 0;
    occurrences.set(id, index + 1);
    groups.push({ key: `${index}:${id}`, entries: [entry] });
  }
  return groups;
}

export function mergeOutline(previous: CachedGroup[], mounted: OutlineEntry[], top: number, edge?: 'top' | 'bottom'): CachedGroup[] {
  if (!mounted.length) return previous;
  // Never retain detached message trees in the cache. The scroll position lets
  // us remount a window and resolve a fresh element when a label is clicked.
  const incoming = groupOutline(mounted).map(({ key, entries }) => ({
    key, top, entries: entries.map(({ text, level }) => ({ text, level })),
  }));
  const keys = new Set(incoming.map(group => group.key));
  const remaining = previous.filter(group => !keys.has(group.key));
  // Anchor overlapping windows by turn, not by pixels (pagination shifts offsets).
  let at = previous.findIndex(group => keys.has(group.key));
  if (at < 0) {
    at = remaining.findIndex(group => group.top > top || (group.top === top && edge === 'top'));
    if (at < 0) at = remaining.length;
  }
  const next = [...remaining.slice(0, at), ...incoming, ...remaining.slice(at)];
  return previous.length === next.length && previous.every((group, i) => {
    const other = next[i];
    return group === other || (group.key === other.key && group.top === other.top &&
      group.entries.length === other.entries.length && group.entries.every((entry, j) =>
        entry.text === other.entries[j].text && entry.level === other.entries[j].level));
  }) ? previous : next;
}
