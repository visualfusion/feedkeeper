import { decodeEntities } from "../feeds/text.js";

export interface EditionContent {
  title: string | null;
  content_snippet: string | null;
  content_html?: string | null;
  full_content_html?: string | null;
  content_lead?: string | null;
}

const PROMPTS = new Set([
  "mehr", "weiterlesen", "mehr lesen", "read more", "more", "continue reading",
  "video", "zum video", "video ansehen", "video abspielen", "watch video", "watch the video", "play video",
  "audio", "zum audio", "audio anhören", "listen", "listen now", "listen to audio",
  "続きを読む", "もっと読む", "動画を見る", "動画を再生", "音声を聞く",
]);

const DROPPED_BLOCKS = /<(script|style|noscript|nav|footer|video|audio|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const PROMPT_ELEMENT = /<(a|p|span|h[1-4])\b[^>]*>([^<]*)<\/\1\s*>/gi;
const BLOCK_BOUNDARY = /<\/?(?:p|div|br|li|h[1-4]|blockquote|figcaption)\b[^>]*>/gi;
const ANY_TAG = /<[^>]+>/g;
const MAX_SCAN_CHARS = 16_000;

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function sourceHasText(source: string, normalizedTitle: string): boolean {
  const sample = source.length > MAX_SCAN_CHARS ? source.slice(0, MAX_SCAN_CHARS) : source;
  const cleaned = sample
    .replace(DROPPED_BLOCKS, "\n")
    .replace(PROMPT_ELEMENT, (match, _tag, inner: string) => {
      const text = normalize(decodeEntities(inner) ?? "");
      return text === normalizedTitle || PROMPTS.has(text) ? "\n" : match;
    })
    .replace(BLOCK_BOUNDARY, "\n")
    .replace(ANY_TAG, " ");
  const decoded = decodeEntities(cleaned) ?? cleaned;
  return decoded.split(/\n/).some((line) => {
    const text = normalize(line);
    return text !== "" && text !== normalizedTitle && !PROMPTS.has(text);
  });
}

/** No length threshold: a short news sentence is useful, a media player or read-more link alone is not. */
export function hasEditionText(item: EditionContent): boolean {
  const title = normalize(decodeEntities(item.title) ?? "");
  if (item.content_lead && sourceHasText(item.content_lead, title)) return true;
  return [item.content_snippet, item.content_html, item.full_content_html].some((source) =>
    Boolean(source) && sourceHasText(source!, title),
  );
}
