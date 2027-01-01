import { flat } from "./shared.js";

const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, dt, dd, td, th, pre";

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const BLOCK_TAGS = new Set(["P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "FIGCAPTION", "DT", "DD", "TD", "TH", "PRE"]);

function leafBlocks(root: ParentNode): Element[] {
  const hasBlockDescendant = new Set<Element>();
  const candidates: Element[] = [];
  const doc = root.ownerDocument;
  if (!doc) return candidates;
  const walker = doc.createTreeWalker(root, 1);
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    const tag = node.tagName;
    const isBlock = BLOCK_TAGS.has(tag);
    if (!isBlock && tag !== "DIV") continue;
    candidates.push(node);
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (isBlock || parent.tagName === "DIV") hasBlockDescendant.add(parent);
    }
  }
  return candidates.filter((element) => !hasBlockDescendant.has(element));
}

function createCharOffsetIndex(root: DocumentFragment): { before(element: Element): number; invalidate(): void } {
  const offsets = new Map<Element, number>();
  let dirty = true;
  const rebuild = () => {
    offsets.clear();
    let count = 0;
    let hadNonSpace = false;
    let pendingSpace = false;
    const walker = root.ownerDocument.createTreeWalker(root, 1 | 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 1) {
        offsets.set(node as Element, count);
        continue;
      }
      const collapsed = ((node as Text).data ?? "").replace(/\s+/g, " ");
      if (collapsed === "") continue;
      if (collapsed === " ") {
        if (hadNonSpace) pendingSpace = true;
        continue;
      }
      const startsSpace = collapsed.startsWith(" ");
      const endsSpace = collapsed.endsWith(" ");
      const coreLen = collapsed.length - (startsSpace ? 1 : 0) - (endsSpace ? 1 : 0);
      if (coreLen > 0) {
        if (hadNonSpace && (pendingSpace || startsSpace)) count += 1;
        count += coreLen;
        hadNonSpace = true;
        pendingSpace = endsSpace;
      }
    }
    dirty = false;
  };
  return {
    before(element: Element): number {
      if (dirty) rebuild();
      const cached = offsets.get(element);
      if (cached !== undefined) return cached;
      const range = root.ownerDocument.createRange();
      range.setStart(root, 0);
      range.setEndBefore(element);
      return flat(range.toString()).length;
    },
    invalidate() {
      dirty = true;
    },
  };
}


export type CharOffsetIndex = ReturnType<typeof createCharOffsetIndex>;
export { BLOCKS, BLOCK_TAGS, normalized, leafBlocks, createCharOffsetIndex };

const PRODUCT_CARD_CHARACTERS = 220;
/** An amount of money: `88,89 EUR`, `$199`, `19.99 €`. */
const PRICE = /(?:\d[\d.,]*\s?(?:€|EUR|\$|USD|£|GBP|CHF)|(?:€|\$|£)\s?\d)/;
const MONTHS = "Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|June|July|October|December|Jan|Feb|Mar|Mrz|Mrz\\.|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Okt|Okt\\.|Nov|Dec|Dez|Dez\\.|Jan\\.|Feb\\.";
const TIME_OF_DAY = "(?:(?:[,\\s•·|-]+|\\s+um\\s+)\\d{1,2}[:.]\\d{2}(?::\\d{2})?(?:\\s?(?:Uhr|[ap]\\.?m\\.?))?)?";
const DATE_PREFIX = "(?:(?:am|on|stand|zuletzt aktualisiert|aktualisiert(?:\\s+am)?|ver(?:ö|oe)ffentlicht(?:\\s+am)?|erschienen(?:\\s+am)?|updated(?:\\s+on)?|published(?:\\s+on)?|posted(?:\\s+on)?)\\s*[:·|•-]*\\s*)?";
const WEEKDAY_PREFIX = "(?:(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\\.?,?\\s+)?";
/** A whole line that is a date, with or without a time or status prefix: `Stand: 19.10.2026 • 14:34 Uhr`, `15. Oktober 2026, 10:51 Uhr`, `Oct 15, 2026`. */
const DATE_PART = `(?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4}|\\d{1,2}\\.?\\s(?:${MONTHS})\\.?\\s\\d{4}|(?:${MONTHS})\\.?\\s\\d{1,2},?\\s\\d{4})`;
const DATE_ONLY = new RegExp(`^${DATE_PREFIX}${WEEKDAY_PREFIX}${DATE_PART}${TIME_OF_DAY}(?:\\s*[·•|])?$`, "iu");
/** The date at the end of a byline (`von Michael Bartl I 15.10.2026 - 11:41`): the author stays, the date is in the reader's head. */
const BYLINE = /^(?:(?:von|by|text|autor(?:in)?|author|written by|words by|story by|report(?:ed)? by|posted by|photo(?:s)? by)\b|著者|文)/i;
const BYLINE_DATE_TAIL = new RegExp(`(?:^|\\s)[|•·–—I-]\\s*${DATE_PART}${TIME_OF_DAY}\\s*$`, "iu");
const EMPTY_BYLINE_PART = new RegExp(
  `(?:^(?:(?:von|by|text|autor(?:in)?|author|written by|words by|story by|report(?:ed)? by|posted by|photo(?:s)? by)\\b|著者|文)|${DATE_PART}${TIME_OF_DAY}|\\d{4}[-/年]\\d{1,2}[-/月]\\d{1,2}日?${TIME_OF_DAY}|\\b(?:kommentieren|kommentare?|comments?|leave a comment)\\b|コメント(?:する)?)`,
  "giu"
);

function isEmptyBylineMetadata(text: string): boolean {
  if (!BYLINE.test(text) || text.length > 120) return false;
  return text.replace(EMPTY_BYLINE_PART, "").replace(/[\s|•·–—I:/-]+/g, "") === "";
}


export { MONTHS, TIME_OF_DAY, DATE_PREFIX, WEEKDAY_PREFIX, DATE_PART, DATE_ONLY, BYLINE, BYLINE_DATE_TAIL, EMPTY_BYLINE_PART, isEmptyBylineMetadata, PRODUCT_CARD_CHARACTERS, PRICE };

export const READING_TIME_ONLY = /^(?:Lesezeit:?\s*)?\d{1,3}\s*(?:min\.?|minuten?|leseminuten?|minutes?)(?:\s*(?:Lesezeit|read|lesen))?$|^\d{1,3}分で読める$|^\d{1,3}分で読めます$|^読了目安\s*\d{1,3}\s*分$|^مدة القراءة\s*[:：]?\s*\d{1,3}\s*(?:دقيقة|دقائق|دقيقتين|دقيق)\.?$/i;
export const DATE_AND_READING_TIME = new RegExp(`^${DATE_PREFIX}${DATE_PART}${TIME_OF_DAY}\\s*[·•|/–—-]\\s*(?:(?:Lesezeit:?\\s*)?\\d{1,3}\\s*(?:min\\.?|minuten?|leseminuten?|minutes?)(?:\\s*(?:Lesezeit|read|lesen))?|\\d{1,3}分で読め(?:る|ます)|読了目安\\s*\\d{1,3}\\s*分)$`, "iu");
export const JA_PUBLISH_DATELINE = /^(?:(?:\d{1,3}分で読め(?:る|ます)|読了目安\s*\d{1,3}\s*分)\s+)?(?:公開日時|更新日時|投稿日時|配信日時)\s*[:：]\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}[:時]\d{2}分?)?$/u;

export const PLACEHOLDER = /^(none|null|undefined|nan|n\/a|\(null\)|\[object Object\])$/i;
export const TAIL_CHARACTERS = 1500;
export const AD_LABEL = /^(Anzeige|Werbung|Advertisement|Advertising|Advertorial|Ads?|Sponsored( content| post)?|Paid (content|post)|Buy\s+PR|Special\s*PR|Gesponsert|Promoted|広告|広告掲載|スポンサー(?:記事|コンテンツ)?|宣伝|PR)\s*[:：]?$/i;
export const AD_SLOT_LABEL = /^(Anzeige|Werbung|Advertisement|Advertising|Ads?|広告|広告掲載|宣伝)\s*[:：]?$/i;
export const PRODUCT_LABEL = /^(Produkthinweis|Produktempfehlung|Product (notice|recommendation)|商品紹介|商品案内|製品紹介)\s*[:：]?$/i;
export const COMMENT_RULES_HEADING = /^(Regeln für Kommentare|Kommentarregeln|Kommentar-Richtlinien|Community[- ]Richtlinien|(Comment(ing)?|Community|Discussion|House) (rules|guidelines|policy|policies)|Rules for comments|Commenting rules)\s*:?$/i;
export const CONSENT_WALL_HEADING = /^(?:Weiter mit Werbung|Mit Werbung weitersurfen|Weiterlesen mit Werbung|Zustimmen und weiter(?:lesen)?|Zustimmung erforderlich|Willkommen bei [^.!?]{2,40}!?|Einwilligung zu (?:Cookies|Tracking|Datenverarbeitung)|Cookie[- ]Einstellungen|Datenschutzoptionen|Continue with (?:ads|advertising|personalized advertising)|(?:Accept|Agree) and continue|Welcome to [^.!?]{2,40}!?|Cookie (?:and|&) (?:privacy|tracking) settings|Privacy (?:and|&) cookie policy|広告(?:付き|に同意して)で?続ける|同意して(?:続ける|進む)|.+へようこそ!?|Cookie(?:と|および)プライバシーの?設定)\s*:?$/i;
