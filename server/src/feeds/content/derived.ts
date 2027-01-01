import { JSDOM } from "jsdom";
import { SNIPPET_BYLINES, SNIPPET_IMAGE_CREDIT, SNIPPET_IMAGE_FILENAME, SNIPPET_IMAGE_METADATA, SNIPPET_MARKERS } from "./patterns/snippet-metadata/index.js";
import { type NoiseStats, flat } from "./shared.js";
import {
  BYLINE,
  PLACEHOLDER,
  TAIL_CHARACTERS,
  leafBlocks,
  normalized,
} from "./dom.js";
import { removeReaderNoise } from "./reader/index.js";

const DISCLOSURE_PATTERNS: RegExp[] = [
  /^※?\s*(本ページ|当サイト|この記事|本記事)[^。\n]{0,40}(アフィリエイト|広告|プロモーション)/,
  /^(This (post|article|page) (contains|includes) (some )?affiliate links|Dieser (Beitrag|Artikel) enthält (Affiliate|Werbe)[- ]?links?)/i,
];

/** What a text field holds when a feed generator printed an empty value. */

const CREDIT_PATTERNS: RegExp[] = [
  /^(©|\(c\)\s|copyright\b)/i,
  /^[([]?(Bild|Foto|Fotos|Bildquelle|Bildrechte|Bildnachweis|Titelbild|Beitragsbild|Photo|Image|Credits?|Grafik|Illustration|Source|Quelle)[)\]]?\s*[:/|]/i,
  /^(?:Image|Photo)\s+source\s*[,:]/i,
  /^صدر الصورة\s*[،,:]/,
  /\|\s*(Image|Photo|Foto|Bild|Credit)s?\s*:/i,
  /\(\s*(Bildquelle|Bildrechte|Foto|Bild|Photo|Image|Credit|Quelle)\s*:[^)]{1,60}\)\s*\.?$/i,
  /\bBildrechte:\s*(Bildrechte:\s*)?[^.]{1,60}$/i,
  /©[^\n]{1,40}$/,
  /\/\s*(Getty Images|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago)\s*$/i,
  /\bvia (REUTERS|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Getty Images|Imagen)\s*$/,
  /^Quelle:?\s*\S{0,40}$/i,
  /^(?:Symbolbild|Archivbild)(?:\s*[-–—:]\s*[^.!?\n]{1,40})?$/i,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’ -]{1,35}$/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago|Alamy|Unsplash|iStock)\s*$/iu,
  /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+[\p{Lu}][\p{L}\p{N}.'&-]{1,20}){0,2}$/u,
  /\b(?:Bildquelle|Bildnachweis|Fotoquelle|Photo credit|Image credit)\s*:\s*[^.!?\n]{2,60}$/i,
];
const HEAD_META_PATTERNS: RegExp[] = [
  /^(Stand|Aktualisiert|Zuletzt aktualisiert|Ver(ö|oe)ffentlicht|Updated|Published|Posted)\b.{0,40}\d/i,
  /^公開日時\s*[:：]\s*\d{4}[/年-]\d{1,2}[/月-]\d{1,2}/,
  /^von\s+.{2,40}\s[I|]\s+\d{1,2}\.\d{1,2}\.\d{2,4}/i,
  /^(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/,
  /^\p{L}[\p{L}\p{N} .&-]{0,30}\s(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/u,
  /^(Kommentare|Kommentieren|Comments|Teilen|Share|Drucken|Print|Merken|Vorlesen)$/i,
  /^(Schlagw(ö|oe)rter|Schlagworte|Tags?|Keywords|Themen)\s*:?\s+[^.!?]{0,160}$/i,
  /^(?:table\s+of\s+contents|inhaltsverzeichnis|目次)\s*[:：]?$/i,
  /^Audio\s+will\s+be\s+available\s+later\s+today\.?$/i,
  /^[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}(?:\s*,\s*[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}){1,5}$/u,
  /^[^\n]{0,40}バックナンバー\s+最新号を読む/,
  /^\d{1,3}分で読める$/,
  /^\d{1,3}分で読め(?:る|ます)\s+(?:公開日時|更新日時|投稿日時|配信日時)\s*[:：]\s*\d{4}/u,
  /^\[[A-Za-z0-9 ._-]{2,24}\]$/,
];
const AD_PATTERNS: RegExp[] = [
  /^(Anzeige|Werbung|Advertisement|Advertorial|Sponsored|Gesponsert|Promoted)\s*:?$/i,
  /\b(affiliate|partner)[- ]?links?\b/i,
  /\bwe (may|might) (receive|earn) a commission\b/i,
  /^FTC:/i,
  /\bClick Here to Buy\b/i,
  /^Hurry,/i,
  /^Worth checking out on Amazon/i,
  /\bProvision\b.{0,60}\b(Links?|Einkäufe|Käufe)\b/i,
];
const SOCIAL_NETWORKS = ["Facebook", "Instagram", "Reddit", "Threads", "Twitter", "Mastodon", "YouTube", "TikTok", "Google News", "Flipboard", "WhatsApp", "LinkedIn"];
const CALL_TO_ACTION_PATTERNS: RegExp[] = [
  /\b(bevorzugte[nr]?\s+(Google-)?Quelle|bei Google bevorzugen|preferred source)\b/i,
  /\bWo du uns folgen kannst\b/i,
  /^Folge[nt]? uns\b/i,
  /\bFolge uns auch auf\b/i,
  /\bUns auf Google folgen\b/i,
  /\bfollow us\b/i,
  /\bFügt uns doch bei Google\b/i,
  /\bAuf dem Laufenden bleiben\?/i,
  /\bNewsletter\b.{0,240}\b(Anmeldung|anmelden|abonnier\w*|subscribe)\b/i,
  /\b(subscribe|abonnier\w+)\b.{0,60}\b(newsletter|YouTube|channel|Kanal)\b/i,
  /\bBy subscribing\b/i,
  /^SUBSCRIBE NOW$/i,
  /^Hier geht'?s zur Anmeldung!?$/i,
  /^★.+★$/,
];
const COMMENT_PATTERNS: RegExp[] = [
  /\b(let us know|tell us) .{0,40}in the comments\b/i,
  /\bNur angemeldete Benutzer können kommentieren\b/i,
];

const TAG_LABEL = /^(Schlagw(ö|oe)rter|Schlagworte|Tags?|Keywords|Themen|Topics)\s*:?$/i;
const VIDEO_CARD = /^\d{1,2}:\d{2}(:\d{2})?(?=\D)\s*\S/;
const SECTION_LABEL = /^(Auch interessant|Das könnte (dich|Sie|euch) (auch )?interessieren|Mehr zum Thema|Lesen Sie auch|Lies auch|Lest auch|Aktuelle News|Top-Artikel|Weitere (Artikel|Meldungen|News)|Popular Stories|Related (Stories|Articles|Posts|Reading)|More (Stories|from)|Top Stories|Meistgelesen|Topaktuell|Regeln für Kommentare|Kommentare|Comments?|下に関連記事が続きます|あなたにおすすめ)\b\s*:?/i;

const MIN_KEPT_CHARACTERS = 150;
const HEAD_BLOCKS = 6;
const TAIL_CUT_FROM = 0.6;

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some(pattern => pattern.test(text));
}

function isSocialList(text: string): boolean {
  return text.length <= 200 && SOCIAL_NETWORKS.filter(name => text.includes(name)).length >= 3;
}

function isLinkOnly(block: Element, text: string): boolean {
  const anchors = block.querySelectorAll("a");
  return anchors.length === 1 && flat(anchors[0].textContent) === text;
}

/**
 * Plain, single-line publisher text without page chrome: for snippets, search, teasers and curation, never for
 * display as a page. Falls back to the plain flattening when cleaning would leave almost nothing.
 */
export function derivedText(html: string | null | undefined, title?: string | null, stats: NoiseStats = {}): string {
  if (!html) return "";
  const root = JSDOM.fragment(html);
  const headImgAlts = [...root.querySelectorAll("img[alt]")]
    .slice(0, 3)
    .map(img => normalized(flat(img.getAttribute("alt"))))
    .filter(alt => alt.length >= 25);
  root.querySelectorAll("script, style, noscript, nav, footer, iframe, rt, rp").forEach(node => node.remove());
  for (const header of [...root.querySelectorAll("header")]) {
    const headerText = flat(header.textContent);
    if (headerText.includes("ORCID:") || headerText.includes("Cite this article") || header.querySelectorAll("ul sup").length >= 4) {
      header.remove();
    }
  }
  root.querySelectorAll("br").forEach(node => node.replaceWith(" "));
  const plain = () => {
    root.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6, blockquote").forEach(node => node.append(" "));
    return flat(root.textContent);
  };
  removeReaderNoise(root, title, stats);
  root.querySelectorAll("figcaption").forEach(node => node.remove());

  const entries = leafBlocks(root)
    .filter(element => !/^H[1-6]$/.test(element.tagName))
    .map(element => ({ element, text: flat(element.textContent) }))
    .filter(entry => entry.text);
  const total = entries.reduce((sum, entry) => sum + entry.text.length, 0);
  if (entries.length === 0 || total < 2 * MIN_KEPT_CHARACTERS) return plain();

  const dropped = new Set<number>();
  const mark = (index: number, rule: string) => {
    if (dropped.has(index)) return;
    dropped.add(index);
    stats[rule] = (stats[rule] ?? 0) + 1;
  };
  let before = 0;
  let cutAt = -1;
  entries.forEach((entry, index) => {
    const { text } = entry;
    const early = index < HEAD_BLOCKS || before <= 600;
    const late = total - before - text.length <= TAIL_CHARACTERS || index >= entries.length - 8;
    const position = before / total;
    before += text.length;
    if (cutAt >= 0) return;

    if (SECTION_LABEL.test(text) && text.length <= 400) {
      if (position >= TAIL_CUT_FROM && before - text.length >= MIN_KEPT_CHARACTERS) { cutAt = index; stats["recommendations"] = (stats["recommendations"] ?? 0) + 1; return; }
      mark(index, "recommendations");
      for (let next = index + 1; next < entries.length && isLinkOnly(entries[next].element, entries[next].text); next++) mark(next, "recommendations");
      return;
    }
    if (TAG_LABEL.test(text)) {
      mark(index, "head-meta");
      for (let next = index + 1; next < entries.length && isLinkOnly(entries[next].element, entries[next].text); next++) mark(next, "head-meta");
      return;
    }
    if (text.length > 400) return;
    if (text.length <= 160 && VIDEO_CARD.test(text) && entry.element.querySelector("a")) mark(index, "player");
    else if (matchesAny(text, AD_PATTERNS)) mark(index, "advertising");
    else if (text.length <= 300 && (early || late) && matchesAny(text, CALL_TO_ACTION_PATTERNS)) mark(index, "call-to-action");
    else if (text.length <= 300 && late && matchesAny(text, COMMENT_PATTERNS)) mark(index, "comments");
    else if (isSocialList(text)) mark(index, "call-to-action");
    else if (early && text.length <= 300 && matchesAny(text, DISCLOSURE_PATTERNS)) mark(index, "disclosure");
    else if (PLACEHOLDER.test(text)) mark(index, "placeholder");
    else if (early && text.length <= 160 && matchesAny(text, HEAD_META_PATTERNS)) mark(index, "head-meta");
    else if (early && headImgAlts.some(alt => {
      const norm = normalized(text);
      return norm.length >= 25 && (norm === alt || norm.startsWith(alt));
    })) mark(index, "credit");
    else if (early && text.length <= 60 && (BYLINE.test(text) || /^By(?=\p{Lu})[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){1,3}$/u.test(text)) && !/[.!?。！？]/.test(text) && text.split(/\s+/).length <= 6) {
      mark(index, "byline");
      const next = entries[index + 1];
      if (next && next.text.length <= 45 && !/[.!?。！？]/.test(next.text) && /\b(?:reporter|correspondent|editor|writer|journalist|analyst|columnist|redakteur(?:in)?|korrespondent(?:in)?)\b/i.test(next.text)) {
        mark(index + 1, "byline");
      }
    }
    else if ((early || late) && text.length <= 300 && matchesAny(text, CREDIT_PATTERNS)) {
      mark(index, "credit");
      // In the head a credit line follows the caption it belongs to.
      const caption = entries[index - 1];
      if (early && caption && index - 1 < HEAD_BLOCKS && caption.text.length <= 200 && /^(©|\(c\)|copyright|Bildrechte|Bildquelle|Foto|Photo|Image|Credit)/i.test(text)) mark(index - 1, "credit");
    }
  });

  const kept = entries.filter((_, index) => !dropped.has(index) && (cutAt < 0 || index < cutAt));
  // Drop a standalone single-word section/kicker label when it is the very first block and prose follows.
  const LEADING_KICKER_ONLY = /^(?:Hintergrund|Marktbericht|Analyse|Kommentar|Interview|Gastbeitrag|Einordnung|Faktencheck|Presseschau|science|politics|economy|tech|opinion|analysis|review|news|offbeat|解説|分析|特集|速報)$/iu;
  if (kept.length > 1 && LEADING_KICKER_ONLY.test(kept[0]!.text)) {
    kept.shift();
  }
  let text = "";
  for (let i = 0; i < kept.length; i++) {
    const entry = kept[i]!;
    if (i > 0) {
      const prev = kept[i - 1]!;
      let sep = " ";
      if (prev.element.tagName === "LI" && entry.element.tagName === "LI" && !/[.!?。！？:;·]$/.test(prev.text)) {
        sep = " · ";
      } else if (
        (/^H[1-6]$/.test(prev.element.tagName) || prev.text.length <= 140) &&
        !/[.!?。！？:;·–—]$/.test(prev.text)
      ) {
        sep = " — ";
      }
      text += sep;
    }
    text += entry.text;
  }
  if (text.length < Math.min(MIN_KEPT_CHARACTERS, total) && text.length < total * 0.7) return plain();
  return text;
}

const SNIPPET_LINE_PATTERNS: RegExp[] = [
  /^(Der|Die|Das) Beitrag .+ (erschien|wurde) zuerst\b.*$/i,
  /^(?:The|This) (?:post|article) .+ (?:first appeared|appeared first) on\b.*$/i,
  /^This article, ".+" first appeared on\b.*$/i,
  /^.{3,200}\s+was originally published in\s+.{2,80}\s+on Medium(?:, where people are continuing the conversation[^\n]*)?\.?$/i,
  /^Discuss this article in our forums\.?$/i,
  /^Read (the )?full story( here| at .+)?\.?$/i,
  /^Zum Beitrag:.*$/i,
  /^(more…|more\.\.\.|Mehr|Weiterlesen|Read more)$/i,
  /^(Related Roundup|Related Forum|Tags?|Buyer's Guide):.*$/i,
  /^★.+★$/,
  /^Wo du uns folgen kannst:.*$/i,
  /^Auf dem Laufenden bleiben\?$/i,
  /^Fügt uns doch bei Google.*$/i,
  PLACEHOLDER,
  // The date a content system prints under the title: "Wed, 10/28/2026 - 15:00".
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}:\d{2}$/i,
  ...DISCLOSURE_PATTERNS,
];
const SNIPPET_INLINE_PATTERNS: RegExp[] = [
  /\s*(Der|Die|Das) Beitrag [^\n]+? (erschien|wurde) zuerst (auf|bei|beim) [^\n]*?\.(?=\s|$)(\s*(Folge uns auch auf|Über unseren Newsletter)[^\n]*?\.(?=\s|$))*/gi,
  /\s*Über unseren Newsletter [^\n]*?\.(?=\s|$)/gi,
  /\s*(?:The|This) (?:post|article) [^\n]+? (?:first appeared|appeared first) on [^\n.]+(?:\.(?=\s|$)|(?=\n|$))/gi,
  /\s*[^\n]{3,200}\s+was originally published in\s+[^\n]{2,80}\s+on Medium(?:, where people are continuing the conversation[^\n.]*)?(?:\.(?=\s|$)|(?=\n|$))/gi,
  /^[–—-]\s*:\s*[^\n]{2,80}?(?:Unsplash|Pixabay|Pexels|Wikimedia|CC[- ]?BY[^\n]{0,20})\s*(?=\p{Lu})/iu,
  // Raw or escaped iframe embed blocks and trailing "Download Embed" leftovers from audio players.
  /\s*(?:Download\s+)?(?:Embed\s*)?(?:<iframe\b[^>]*>(?:[\s\S]*?<\/iframe>)?|&lt;iframe\b[\s\S]*?&lt;\/iframe&gt;)/gi,
  /\s*Download\s+Embed(?=\s|$)/gi,
  // Newsletter intros at the start of a summary or lead (EN/DE).
  /^(?:Good\s+(?:morning|afternoon|evening)\.\s+)?You['’]re\s+reading\s+(?:the\s+)?[^.!?\n]{2,60}\s+newsletter\.\s*(?:[^.!?\n]{0,200}\b(?:inbox|podcast|subscribe|sign\s+up|start\s+your\s+day)[^.!?\n]*\.\s*)*/i,
  /^Stay\s+up\s+to\s+date\s+with\s+our\s+[^.!?\n]{2,60}\s+newsletter(?:,\s*[^.!?\n]{2,80})?\.\s*/i,
  /^(?:Guten\s+(?:Morgen|Tag|Abend)\.\s+)?(?:Du\s+liest|Sie\s+lesen)\s+(?:gerade\s+)?(?:den|unseren)\s+[^.!?\n]{2,60}[- ]?Newsletter\.\s*/i,
  /^Bleib(?:e|en\s+Sie)?\s+mit\s+unserem\s+[^.!?\n]{2,60}[- ]?Newsletter\s+auf\s+dem\s+Laufenden\.\s*/i,
  // Generic login/account prompts at the start or inline inside a summary or lead (EN/DE/JA).
  /\s*(?:Sign|Log)\s+in\s+to\s+your\s+[\w.-]+\s+account\.?(?=\s|$)/gi,
  /\s*Melde\s+dich\s+in\s+deinem\s+[\w.-]+[- ]?Konto\s+an\.?(?=\s|$)/gi,
  /\s*[\w.-]+アカウントにログイン(?:してください)?[。.]?/gu,
  // Leading standalone German section/kicker word before prose.
  /^(?:Hintergrund|Marktbericht|Analyse|Kommentar|Interview|Gastbeitrag|Einordnung|Faktencheck|Presseschau)\s+(?=\p{Lu}[\p{L}]+(?:\s+\p{Ll}|\s+\p{Lu}))/u,
  // Leading standalone media prefix ("Video", "Audio", "Liveticker") before prose.
  /^(?:Video|Audio|Liveticker)\s+(?=\p{Lu}[\p{L}]+(?:\s+[\p{L}\p{N}]))/u,
  // Leading section/kicker tag separated by a dash (e.g. "offbeat — ").
  /^(?:science|politics|economy|tech|opinion|analysis|review|news|offbeat)\s+[—–-]\s+(?=\S)/i,
  // Leading photo caption ending with an agency credit (incl. duplicated Getty credit) before " — ".
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,280}\s*\|\s*(?:AFP-JIJI|AFP|AP|Reuters|Kyodo|Jiji(?: Press)?|Getty Images|dpa)[^\n—]{0,40}\s+(?:(?:Reuters|AP|AFP|dpa)\s+[—–-]\s+)?(?=\S)/i,
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,260}\/(?:Getty Images(?:\s+North America)?|AP|Reuters|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Shutterstock|Imago|Alamy)[^\n—]{0,80}\s+[—–-]\s+(?=\S)/i,
  // Leading sponsor disclosure on video descriptions (kept visible in the full description).
  /^#(?:ad|sponsored|werbung|anzeige)\b[^\n]{5,240}?(?:\.\s*(?:(?:Get|Use|Save|Try|Visit|Check out)\b[^\n]{5,200}?(?:\([^)]*(?:commission|affiliate|provision)[^)]*\)\s*|\.\s+))?|\)\s+)(?=\S)/i,
  // Leading broadcaster follow-station promo sentence (e.g. NPR member stations).
  /^(?:[—–-]\s+)?For\s+all\s+the\s+latest\s+news,\s+follow\s+[^.\n]{5,120}\.\s+(?=\S)/i,
  // Inline byline + English month date + reading time (e.g. "thomai tsimpou December 30, 2026 11 min — ").
  /(?<=^|\s)[\p{L}'’-]+(?:\s+[\p{L}'’-]+){1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2},\s+\d{4}\s+\d{1,2}\s+min(?:\s+read)?\s*(?:[—–-]\s*)?/giu,
  // Inline Japanese related-article marker.
  /\s*[（(]関連記事[）)]\s*/gu,
  // Japanese book-excerpt / reprint notice and English "posted at" dateline.
  /^この記事は[^\n。]{5,180}(?:編集を加えて転載したものです|再編集したものです)[^。\n]*。\s*(?:なお、[^\n。]{0,80}(?:出版当時|公開当時)のものです。\s*)*/u,
  /^\d{4}\.\d{1,2}\.\d{1,2}\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+posted\s+at\s+\d{1,2}:\d{2}(?:\s+[A-Z]{2,5})?\s*(?:[—–-]\s*)?(?=\S)/i,
  // Audio placeholder notices and raw table-of-contents labels at the start.
  /^Audio\s+will\s+be\s+available\s+later\s+today\.?\s+(?=\S)/i,
  /^(?:table\s+of\s+contents|inhaltsverzeichnis|目次)\s*[:：]?\s+(?=\S)/i,
  // Image notices such as "Symbolbild - KI-generiert" before the first sentence.
  /^(?:Symbolbild|Archivbild)(?:\s*[-–—:]\s*(?:KI-generiert|AI-generated|dpa|imago|Getty))?\s+(?=\S)/i,
  // Short photo/illustration credits before the lead when prose follows.
  /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:The\s+)?[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+(?!(?:The|A|An|In|On|At|For)\s+\p{Ll})[\p{Lu}][\p{L}\p{N}.'&-]{1,20})?\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,2}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’-]{2,25}\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock)\s+(?=\S)/iu,
  /^[^|\n]{10,220}\s*\|\s*(?:Photo|Image|Illustration|Credit)\s*:\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock|[\p{Lu}][\p{L}'’.-]+(?:\s+(?:\/|by|for|[\p{Lu}][\p{L}'’.-]+)){0,3})\s+(?=\S)/u,
  // Leading caption + agency credit + "hide caption" toggle (e.g. NPR).
  /^[^\n]{0,260}\/(?:AP|Reuters|Getty Images|AFP|NPR|dpa|Shutterstock|Imago)\s+(?:hide|toggle)\s+caption\s+(?=\S)/i,
  /\s*\b(?:hide|toggle)\s+caption\b\s*/gi,
  // Leading press/contract release header and APOD boilerplate.
  /^(?:[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+)?(?:CONTRACT\s+RELEASE|PRESS\s+RELEASE|MEDIA\s+ADVISORY|NEWS\s+RELEASE)\s*[A-Z]?\d{1,3}[-–]\d{2,4}\s+(?=\S)/u,
  /^(?:APOD\s+)?(?:Astronomy Picture of the Day\s+)?Discover the cosmos!\s+Each day a different image or photograph of our fascinating universe is featured,\s+along with a brief explanation written by a professional astronomer\.\s*(?:[^\n]{0,120}?\bExplanation:\s*)?(?=\S)/i,
  // Leading kicker + byline + date/time (e.g. "Auch für das Familienabo Von Nicolas 29. Dez. 2026 um 19:56 Uhr ...").
  /^(?:[^.!?\n]{2,50}\s+)?(?:Von|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s+(?:\d{1,2}\.\s*(?:Jan|Feb|Mrz|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez|Januar|Februar|März|April|Juni|Juli|August|September|Oktober|November|Dezember)\.?\s*\d{4}(?:\s+(?:um\s+)?\d{1,2}[:.]\d{2}(?:\s*Uhr)?)?)\s+(?=\S)/iu,
  // Leading caption ending in Bildquelle:/Bildnachweis:/Fotoquelle: before prose.
  /^[^\n]{0,160}\b(?:Bildquelle|Bildnachweis|Fotoquelle)\s*:\s*[\p{L}\p{N}.'’/&-]+(?:\s+(?!(?:Seit|Der|Die|Das|Ein|Eine|Im|In|Nach|Bei|Vor|Am|Mit|Auf|Für|Über|Von|Auch|The|A|An)\s+\p{Ll})[\p{Lu}\p{N}][\p{L}\p{N}.'’/&-]*){0,3}\s+(?=\S)/u,
  // Leading duplicate "Buy PR" badges.
  /^(?:Buy\s+PR\s+){1,3}(?=\S)/i,
  // Inline trailing RSS links and ethics disclaimers.
  /\s*weiterlesen\s+auf\s+[\w.-]+\s*$/i,
  /\s+more(?:…|\.\.\.)\s*$/i,
  /\s*(?:[A-Z]{2,10}\s+)?does not offer or accept money for coverage or interviews\.[^\n]*$/i,
  // Short author bio sentence at the very start when actual article text follows.
  /^[\p{Lu}][\p{L}'’.-]+\s+[\p{Lu}][\p{L}'’.-]+\s+(?:is\s+a\s+|writes\s+about\s+|covers\s+|reports\s+on\s+)[^.!?\n]{10,160}\.\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+\s+[\p{Lu}][\p{L}'’.-]+\s+(?:schreibt\s+über\s+|berichtet\s+über\s+|ist\s+Redakteur(?:in)?\s+)[^.!?\n]{10,160}\.\s+(?=\S)/u,
  // Japanese magazine paywall/navigation boilerplate at head and tail.
  /^[^\n]{0,40}バックナンバー\s+最新号を読む[^)\n）]*[)）]?\s*/u,
  /^[（(]\s*\d{4}年\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2})?\s*(?:更新|公開|配信)\s*[）)]\s*(?=\S)/u,
  /^\d{4}年\d{1,2}月\d{1,2}日の記事を[^\n。]{0,20}(?:再掲載|再公開)しています[。.]?\s*(?=\S)/u,
  /\s*\d{1,3}分で読める\s*/gu,
  /\s*公開日時\s*[:：]\s*\d{4}[/年-]\d{1,2}[/月-]\d{1,2}(?:\s+\d{1,2}:\d{2})?\s*/gu,
  /\s*(?:\.{2,}|…)?\s*(?:ログインして)?続きを読む[\s\S]*$/u,
  /\s*下に関連記事が続きます[\s\S]*$/u,
  /\s*あなたにおすすめ[\s\S]*$/u,
  // "Titel[mehr]": a feed ends its summary with the words of the link to the article.
  // "Source: Apple. Text …": the credit of the picture ahead of the summary.
  /^(Source|Quelle|Image|Photo|Bild|Foto|Credit)s?( credit)?:\s*[^.\n]{1,40}\.\s+(?=\S)/gim,
  // "Nature, Published online: 28 October 2026; doi:10.1038/…": the reference a journal puts ahead of the abstract.
  /^[^\n]{0,40}Published (online|in print):\s*[^;\n]{4,30};\s*doi:\S+\s*/gim,
  // Medium: "Continue reading on Name »".
  /\s*Continue reading on [^\n»]{2,60}»\s*$/gim,
  // The notice that the page carries affiliate links, as the first sentence of a text.
  /^※?\s*(本ページ|当サイト|この記事|本記事)[^。\n]{0,40}(アフィリエイト|広告|プロモーション)[^。\n]*。\s*/gm,
  /\s*[[(«]\s*(mehr|mehr lesen|weiterlesen|more|read more|continue reading|続きを読む|もっと見る)\s*[\])»]\s*$/gim,
];

/**
 * A feed's summary without the footers feed plugins append ("The post … appeared first on …", "Read the full
 * story at …"), without a repeated headline and with whitespace collapsed to paragraphs.
 */
export function cleanSnippet(snippet: string | null | undefined, title?: string | null): string | null {
  if (snippet === null || snippet === undefined) return null;
  let text = snippet.replace(/\r\n?/g, "\n").replace(/[ \t\u00a0]+/g, " ");
  for (const pattern of SNIPPET_INLINE_PATTERNS) text = text.replace(pattern, "");
  const headline = normalized(title ?? "");
  let inMetadata = true;
  let afterImageFilename = false;
  text = text.split("\n").filter(line => {
    const value = line.trim();
    if (!value) return false;
    if (inMetadata && SNIPPET_IMAGE_FILENAME.test(value)) { afterImageFilename = true; return false; }
    if (inMetadata && afterImageFilename && SNIPPET_IMAGE_CREDIT.test(value)) { afterImageFilename = false; return false; }
    afterImageFilename = false;
    if (inMetadata && (matchesAny(value, SNIPPET_BYLINES) || matchesAny(value, SNIPPET_IMAGE_METADATA) ||
        (headline && normalized(value) === headline))) return false;
    if (inMetadata && matchesAny(value, SNIPPET_MARKERS)) return true;
    inMetadata = false;
    return true;
  }).join("\n");
  const lines = text.split("\n").map(line => line.trim()).filter((line, index) =>
    line && !SNIPPET_LINE_PATTERNS.some(pattern => pattern.test(line)) && !isSocialList(line) &&
    !/^(?:\[?comments\]?|(?:article url|comments url|points|#\s*comments):.*)$/i.test(line) &&
    !(index === 0 && headline && normalized(line) === headline));
  return lines.join("\n")
    .replace(/^\s*\d+\s+points?\s+by\s+\S+.*?(?:\|\s*(?:hide|past|favorite|flag|discuss|\d+\s+comments?)\s*)+\s*/is, "")
    .replace(/(?:^|\s)(?:(?:Article URL|Comments URL):\s*https?:\/\/\S+|Points:\s*\d+(?:\s+#\s*Comments:\s*\d+)?|#\s*Comments:\s*\d+)/gi, "")
    .replace(/\s*(?:Consider applying for YC['’]s\b|Guidelines\s*\|\s*FAQ\s*\|\s*Lists\b).*$/is, "")
    .replace(/^(?:[—–-]\s+)+/, "")
    .trim();
}

/** Raised whenever the rules above change what they remove, so stored leads are derived again. */
export const LEAD_VERSION = 18;
const LEAD_LENGTH = 600;

const NON_SENTENCE_ORDINAL_RE = /(?:^|[^\d])\d{1,2}$/;
const NON_SENTENCE_INITIAL_RE = /(?:^|[\s(])[\p{L}]$/u;
const NON_SENTENCE_ABBREV_RE = /(?:^|[\s(])(?:dr|prof|mr|mrs|ms|st|vs|ca|bzw|usw|etc|nr|mio|mrd|tel|vgl|inkl|zzgl|ggf|evtl|mind|max|min|inc|ltd|corp|co|dept|fig|no|vol|jan|feb|mrz|mär|apr|jun|jul|aug|sep|sept|okt|oct|nov|dez|dec)$/iu;

function isNonSentencePeriod(slice: string, dotIndex: number): boolean {
  const before = slice.slice(0, dotIndex);
  return NON_SENTENCE_ORDINAL_RE.test(before) || NON_SENTENCE_INITIAL_RE.test(before) || NON_SENTENCE_ABBREV_RE.test(before);
}

function lastSentenceEnd(slice: string, minIndex: number): number {
  for (let i = slice.length - 1; i >= minIndex; i -= 1) {
    const ch = slice[i];
    if (ch === "。" || ch === "！" || ch === "？") return i;
    if ((ch === "!" || ch === "?") && slice[i + 1] === " ") return i;
    if (ch === "." && slice[i + 1] === " " && !isNonSentencePeriod(slice, i)) return i;
  }
  return -1;
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  let slice = text.slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(slice)) slice = slice.slice(0, -1);
  // Japanese and Chinese text has no spaces: a sentence ends at its own full stop, and a clause at its comma.
  const sentence = lastSentenceEnd(slice, Math.ceil(max * 0.5));
  if (sentence >= max * 0.5) return slice.slice(0, sentence + 1);
  const clause = Math.max(slice.lastIndexOf("、"), slice.lastIndexOf("，"));
  if (clause >= max * 0.5) return slice.slice(0, clause) + "…";
  const space = slice.lastIndexOf(" ");
  return (space >= max * 0.5 ? slice.slice(0, space) : slice).replace(/[\s,;:–-]+$/, "") + "…";
}

/**
 * The beginning of an article as one plain line, for teasers: the cleaned body, or the cleaned feed summary when
 * that says more (a failed download leaves only the summary).
 */
const DATE_STAMP = /\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}:\d{2}\s*$/;
const HUMAN_NAME = /^\p{Lu}[\p{L}'’.-]+(\s+\p{Lu}[\p{L}'’.-]+){1,3}$/u;

/** A text that is the headline, the author and a date stamp ("Titel Saskia Trebing Wed, 10/28/2026 - 15:00") says nothing beyond the headline. */
function withoutHeadlineEcho(text: string, title: string | null | undefined): string {
  const headline = (title ?? "").trim();
  if (!headline || !text.startsWith(headline) || !DATE_STAMP.test(text)) return text;
  const rest = text.slice(headline.length).replace(DATE_STAMP, "").trim();
  return rest === "" || HUMAN_NAME.test(rest) ? "" : text;
}

export function leadText(parts: { html?: string | null; snippet?: string | null; title?: string | null }, max = LEAD_LENGTH): string {
  const body = derivedText(parts.html, parts.title);
  const summary = flat(cleanSnippet(parts.snippet, parts.title));
  const chosen = withoutHeadlineEcho(body.length >= summary.length ? body : summary, parts.title);
  // What is shown has gone through the same clean-up as a summary, whichever of the two it came from.
  const lead = shorten(flat(cleanSnippet(chosen, parts.title)), max);
  return PLACEHOLDER.test(lead) ? "" : lead;
}
