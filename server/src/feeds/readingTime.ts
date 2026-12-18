import { decodeEntities, stripHtmlTags } from "./text.js";

const WORDS_PER_MINUTE = 220;
const KANA_AND_HAN_PER_MINUTE = 450;

interface ReadingSource {
  content_snippet: string | null;
  content_html: string | null;
  full_content_html: string | null;
}

/**
 * Reading time of a plain text in whole minutes, at least one. Words are the runs of text that contain an ASCII letter,
 * Japanese text counts by character. Clients show and decide with this number, so it has one definition: the native apps
 * and the web version use the value served by the API instead of estimating it themselves.
 */
export function readingMinutesOfText(text: string): number {
  let cjk = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x3400 && code <= 0x9fff)) cjk++;
  }
  const words = text.split(/\s+/).filter((word) => /[A-Za-z]/.test(word)).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE + cjk / KANA_AND_HAN_PER_MINUTE));
}

/** Reading time of an item: its full text if known, otherwise the feed's content or summary. */
export function readingMinutesOf(item: ReadingSource): number {
  const html = item.full_content_html || item.content_html || item.content_snippet || "";
  const withoutScripts = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  return readingMinutesOfText(decodeEntities(stripHtmlTags(withoutScripts, " ")));
}
