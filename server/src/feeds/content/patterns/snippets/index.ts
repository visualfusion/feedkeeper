import { PLACEHOLDER } from "../../dom.js";
import { DISCLOSURE_PATTERNS } from "../ad-labels/index.js";
import de from "./de.js";
import en from "./en.js";
import ja from "./ja.js";

const LANGUAGES = [de, en, ja];

const SHARED_LINES: readonly RegExp[] = [
  /^★.+★$/,
  PLACEHOLDER,
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}:\d{2}$/i,
  ...DISCLOSURE_PATTERNS,
];

/** Preserves the original ordering across shared and per-language inline cleanup passes. */
const SHARED_INLINE_HEAD: readonly RegExp[] = [
  /^[–—-]\s*:\s*[^\n]{2,80}?(?:Unsplash|Pixabay|Pexels|Wikimedia|CC[- ]?BY[^\n]{0,20})\s*(?=\p{Lu})/iu,
  /\s*(?:Download\s+)?(?:Embed\s*)?(?:<iframe\b[^>]*>(?:[\s\S]*?<\/iframe>)?|&lt;iframe\b[\s\S]*?&lt;\/iframe&gt;)/gi,
  /\s*Download\s+Embed(?=\s|$)/gi,
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,280}\s*\|\s*(?:AFP-JIJI|AFP|AP|Reuters|Kyodo|Jiji(?: Press)?|Getty Images|dpa)[^\n—]{0,40}\s+(?:(?:Reuters|AP|AFP|dpa)\s+[—–-]\s+)?(?=\S)/i,
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,260}\/(?:Getty Images(?:\s+North America)?|AP|Reuters|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Shutterstock|Imago|Alamy)[^\n—]{0,80}\s+[—–-]\s+(?=\S)/i,
  /^#(?:ad|sponsored|werbung|anzeige)\b[^\n]{5,240}?(?:\.\s*(?:(?:Get|Use|Save|Try|Visit|Check out)\b[^\n]{5,200}?(?:\([^)]*(?:commission|affiliate|provision)[^)]*\)\s*|\.\s+))?|\)\s+)(?=\S)/i,
  /(?<=^|\s)[\p{L}'’-]+(?:\s+[\p{L}'’-]+){1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2},\s+\d{4}\s+\d{1,2}\s+min(?:\s+read)?\s*(?:[—–-]\s*)?/giu,
  /^\d{4}\.\d{1,2}\.\d{1,2}\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+posted\s+at\s+\d{1,2}:\d{2}(?:\s+[A-Z]{2,5})?\s*(?:[—–-]\s*)?(?=\S)/i,
  /^(?:table\s+of\s+contents|inhaltsverzeichnis|目次)\s*[:：]?\s+(?=\S)/i,
  /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:The\s+)?[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+(?!(?:The|A|An|In|On|At|For)\s+\p{Ll})[\p{Lu}][\p{L}\p{N}.'&-]{1,20})?\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,2}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’-]{2,25}\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock)\s+(?=\S)/iu,
  /^[^|\n]{10,220}\s*\|\s*(?:Photo|Image|Illustration|Credit)\s*:\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock|[\p{Lu}][\p{L}'’.-]+(?:\s+(?:\/|by|for|[\p{Lu}][\p{L}'’.-]+)){0,3})\s+(?=\S)/u,
  /^[^\n]{0,260}\/(?:AP|Reuters|Getty Images|AFP|NPR|dpa|Shutterstock|Imago)\s+(?:hide|toggle)\s+caption\s+(?=\S)/i,
  /\s*\b(?:hide|toggle)\s+caption\b\s*/gi,
  /^(?:[^.!?\n]{2,50}\s+)?(?:Von|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s+(?:\d{1,2}\.\s*(?:Jan|Feb|Mrz|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez|Januar|Februar|März|April|Juni|Juli|August|September|Oktober|November|Dezember)\.?\s*\d{4}(?:\s+(?:um\s+)?\d{1,2}[:.]\d{2}(?:\s*Uhr)?)?)\s+(?=\S)/iu,
];

const SHARED_INLINE_TAIL: readonly RegExp[] = [
  /^(Source|Quelle|Image|Photo|Bild|Foto|Credit)s?( credit)?:\s*[^.\n]{1,40}\.\s+(?=\S)/gim,
  /\s*[[(«]\s*(mehr|mehr lesen|weiterlesen|more|read more|continue reading|続きを読む|もっと見る)\s*[\])»]\s*$/gim,
];

export const SNIPPET_LINE_PATTERNS: readonly RegExp[] = [...LANGUAGES.flatMap(l => l.lines), ...SHARED_LINES];
export const SNIPPET_INLINE_PATTERNS: readonly RegExp[] = [...SHARED_INLINE_HEAD, ...LANGUAGES.flatMap(l => l.inline), ...SHARED_INLINE_TAIL];
