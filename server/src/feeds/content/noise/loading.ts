import { LOADING_LABELS } from "../patterns/loading/index.js";
import { type ContentRule, count, flat, pruneEmpty } from "../shared.js";

/**
 * A script fills these blocks with content ("wird geladen …", "Loading…"). A reader does not run it, so the placeholder would stay in the
 * story as a line of text. Only a block that holds nothing but the label goes: no link, no picture, no other words.
 */
export const loadingPlaceholders: ContentRule = {
  name: "loading-placeholders",
  description: "Blocks that hold only a loading label such as \"wird geladen …\" or \"Loading…\" are removed.",
  apply(root, stats) {
    let changed = false;
    for (const block of [...root.querySelectorAll("p, div, span, li")]) {
      if (!root.contains(block) || block.querySelector("a[href], img, picture, video, audio, iframe")) continue;
      if (!LOADING_LABELS.some(pattern => pattern.test(flat(block.textContent)))) continue;
      // The innermost block that holds the label: a wrapper with more blocks inside is looked at on its own.
      if (block.querySelector("p, div, li")) continue;
      const text = flat(block.textContent);
      // A compact multi-block JS-required / browser-settings warning box goes as a whole so its heading doesn't stay orphaned.
      const container = /javascript/i.test(text) ? block.parentElement : null;
      if (
        container &&
        container.matches("div, section, aside") &&
        !container.querySelector("article, main, img, picture, video, audio, iframe, a[href], table, ul, ol") &&
        flat(container.textContent).length <= 320 &&
        container.querySelectorAll("p, h2, h3, h4, h5, h6, div").length <= 3
      ) {
        const parent = container.parentNode;
        container.remove();
        pruneEmpty(parent);
      } else {
        const parent = block.parentNode;
        block.remove();
        pruneEmpty(parent);
      }
      count(stats, "loading-placeholders");
      changed = true;
    }
    return changed;
  },
};
