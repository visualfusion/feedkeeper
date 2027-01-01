import { type NoiseStats, pruneEmpty } from "../shared.js";
import { type CharOffsetIndex, createCharOffsetIndex } from "../dom.js";

export interface ReaderContext {
  readonly title: string | null | undefined;
  readonly author: string | null | undefined;
  readonly url: string | null | undefined;
  readonly total: number;
  readonly chars: CharOffsetIndex;
  readonly stats: NoiseStats;
  changed: boolean;
  drop(element: Element, rule: string): void;
  markChanged(): void;
}

export function createReaderContext(
  root: DocumentFragment,
  title: string | null | undefined,
  stats: NoiseStats,
  author?: string | null,
  url?: string | null,
): ReaderContext {
  const chars = createCharOffsetIndex(root);
  const ctx: ReaderContext = {
    title,
    author,
    url,
    total: (root.textContent ?? "").length,
    chars,
    stats,
    changed: false,
    drop(element: Element, rule: string) {
      if (!element.parentNode) return;
      const parent = element.parentNode;
      element.remove();
      pruneEmpty(parent);
      chars.invalidate();
      stats[rule] = (stats[rule] ?? 0) + 1;
      ctx.changed = true;
    },
    markChanged() {
      ctx.changed = true;
    },
  };
  return ctx;
}
