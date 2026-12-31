import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import { cleanPage } from "./content/index.js";
import { isGenericPlaceholderImageUrl } from "./heroImage.js";
import { lazyImageSourceFromElement, lazySrcsetFromElement, SCRIPT_IMAGE_SOURCE } from "./imageSources.js";

export interface ExtractedArticle {
  title: string | null;
  byline: string | null;
  contentHtml: string;
  textContent: string;
  excerpt: string | null;
  siteName: string | null;
  imageUrl?: string | null;
  plainTextLength?: number;
  preparedLead?: { contentLead: string; leadVersion: number; isEmptyGallery: boolean };
}

export type WorkerExtractionResult =
  | { status: "ok"; article: ExtractedArticle }
  | { status: "consent_wall" }
  | { status: "bot_blocked" }
  | { status: "partial"; article: ExtractedArticle }
  | { status: "paywall" | "failed" };

const CONSENT_SELECTORS = [
  "#onetrust-consent-sdk",
  "#cmpbox",
  "#cmp-modal",
  "#usercentrics-root",
  "[id*='sp_message_container']",
  "[class*='cookie-banner']",
  "[class*='cookie-consent']",
  "[class*='consent-banner']",
  "[id*='cookie-notice']",
  "[id*='cookie-banner']",
  ".qc-cmp2-container",
  "#didomi-host",
  "dialog[open]",
  ".cookie-wall",
  ".consent-wall",
  "[data-nosnippet]",
];

const OVERLAY_MODAL_SELECTORS = [
  "[aria-modal='true']",
  "[role='dialog']",
  ".modal",
  ".modal-content",
  "[class*='thread-end-disclaimer']",
];

/** From this many characters of text, a page that calls itself not free still holds the article, and its text is kept. */
const PAYWALL_TEXT_MIN = 2500;

function cleanConsentDom(doc: Document): void {
  for (const sel of CONSENT_SELECTORS) {
    try {
      doc.querySelectorAll(sel).forEach((el) => el.remove());
    } catch {
      // ignore invalid selector in edge environments
    }
  }
  for (const sel of OVERLAY_MODAL_SELECTORS) {
    try {
      doc.querySelectorAll(sel).forEach((el) => {
        if (el.querySelector("article, main")) return;
        if ((el.textContent ?? "").trim().length < 1000) el.remove();
      });
    } catch {
      // ignore invalid selector in edge environments
    }
  }
}

function isSafeSource(value: string | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 4000 || /^javascript:/i.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed) || /^data:image\//i.test(trimmed) || trimmed.startsWith("/");
}

function resolveLazyImages(doc: Document): void {
  const images = doc.querySelectorAll("img");
  for (const img of images) {
    const src = img.getAttribute("src");
    if (!src || src.startsWith("data:") || src.length < 10 || SCRIPT_IMAGE_SOURCE.test(src)) {
      const lazySrc = lazyImageSourceFromElement(img);
      if (isSafeSource(lazySrc)) {
        img.setAttribute("src", encodeURI(lazySrc.trim()));
      }
    }
    const srcset = img.getAttribute("srcset");
    if (!srcset || srcset.startsWith("data:")) {
      const lazySrcset = lazySrcsetFromElement(img);
      if (isSafeSource(lazySrcset)) {
        img.setAttribute("srcset", encodeURI(lazySrcset.trim()));
      }
    }
  }
  const sources = doc.querySelectorAll("source");
  for (const source of sources) {
    const lazySrcset = lazySrcsetFromElement(source);
    if (isSafeSource(lazySrcset)) {
      source.setAttribute("srcset", encodeURI(lazySrcset.trim()));
    }
  }
}

/**
 * Checks if a given URL or extracted HTML/text is a cookie / consent wall rather than article content.
 */
export function isConsentContent(finalUrl: string, html: string, title?: string | null, text?: string | null): boolean {
  if (
    /\/zustimmung[/?]/i.test(finalUrl) ||
    /\/consent[/?]/i.test(finalUrl) ||
    /\/cookie-wall/i.test(finalUrl) ||
    /\/pur-abo[/?]/i.test(finalUrl) ||
    /\/cmp[/?]/i.test(finalUrl) ||
    /\/privacy-wall/i.test(finalUrl)
  ) {
    return true;
  }

  const combined = `${title || ""} ${text || ""} ${html}`.toLowerCase();
  const strongSignatures = [
    "cookies zustimmen",
    "nutzung aller cookies",
    "tracking zustimmen",
    "einwilligung verwalten",
    "werbung und tracking, indem sie",
    "zustimmen & weiter",
    "weiter mit werbung",
    "mit personalisierter werbung",
    "werbespots und tracking",
    "datenschutzoptionen",
    "bevor sie fortfahren",
    "accept all cookies",
    "continue with ads",
    "personalized ads and tracking",
    "cookie-einstellungen",
    "alle cookies akzeptieren",
    "cookies akzeptieren",
    "we value your privacy",
  ];

  const headText = `${title || ""} ${text || ""}`.toLowerCase().slice(0, 600);

  const hits = strongSignatures.filter(sig => combined.includes(sig));
  if (hits.length === 0) return false;
  const heading = (title || "").toLowerCase();
  if (strongSignatures.some(sig => heading.includes(sig))) return true;
  const textLen = (text || "").length;
  const hasHeadHit = hits.some(sig => headText.includes(sig));
  return hasHeadHit && ((textLen < 1200 && hits.length >= 2) || (textLen < 2500 && hits.length >= 3));
}

/**
 * Checks cached HTML to see if it was a saved consent banner instead of real article content.
 */
export function isCachedConsentSnippet(html: string): boolean {
  return isConsentContent("", html, "", html.replace(/<[^>]+>/g, " "));
}

const SHORT_BOT_SIGNATURES = [
  "this is an automated check to get rid of most bots",
  "making sure you're not a bot",
  "making sure you are not a bot",
  "checking your browser before accessing",
  "enable javascript and cookies to continue",
];

const AI_TARPIT_SIGNATURE = "if you are an ai scraper, and wish to not receive garbage";

/**
 * Checks if a page or extracted article is a bot challenge or anti-scraper tarpit rather than article content.
 */
export function isBotChallengeContent(html: string, title?: string | null, text?: string | null): boolean {
  const combined = `${title || ""} ${text || ""} ${html}`.toLowerCase();
  const heading = (title || "").toLowerCase();
  const textLen = (text || "").length;
  const headText = `${title || ""} ${text || ""}`.toLowerCase().slice(0, 800);
  const hasNoindex = /<meta[^>]+name\s*=\s*["']?robots["']?[^>]+content\s*=\s*["']?[^"'>]*noindex/i.test(html);
  if (combined.includes(AI_TARPIT_SIGNATURE) && (headText.includes(AI_TARPIT_SIGNATURE) || hasNoindex)) return true;
  if (heading.includes("attention required! | cloudflare")) return true;
  if (heading.includes("just a moment") && textLen < 1200) return true;
  if (textLen < 2000 && SHORT_BOT_SIGNATURES.some(sig => combined.includes(sig))) return true;
  if (
    (combined.includes("please verify you are a human") || combined.includes("verify you are human")) &&
    (textLen < 800 || /\b(?:captcha|javascript|security check)\b/.test(combined))
  ) {
    return true;
  }
  return false;
}

export function isCachedBotChallenge(html: string): boolean {
  return isBotChallengeContent(html, "", html.replace(/<[^>]+>/g, " "));
}

const COMMENT_LOGIN_GATE_RE =
  /(?:in order to comment|you need to be a .{1,40} member|log in to comment|sign in to comment|anmelden,?\s+um zu kommentieren|コメントするにはログイン)/i;

/**
 * Checks if extracted short text is merely a comment/member login gate rather than the article itself.
 */
export function isCommentLoginGate(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length < 700 && COMMENT_LOGIN_GATE_RE.test(trimmed.slice(0, 300));
}

export function isCachedCommentLoginGate(html: string): boolean {
  return isCommentLoginGate(html.replace(/<[^>]+>/g, " "));
}

/** The link at the end of an article whose publisher flags it as behind a paywall; clients show it as a card. */
function paywallNotice(pageUrl: string): string {
  const address = new URL(pageUrl);
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<p><a href="${escape(address.href)}" data-media="paywall" data-source="${escape(address.hostname.replace(/^www\./, ""))}">${escape(address.hostname.replace(/^www\./, ""))}</a></p>`;
}

/** Extracts a safe http(s) og:image or twitter:image URL from document metadata. */
function extractMetaImageUrl(doc: Document, baseUrl: string): string | null {
  const selectors = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="twitter:image"]',
  ];
  for (const selector of selectors) {
    const raw = doc.querySelector(selector)?.getAttribute("content")?.trim();
    if (!raw || raw.length > 4000) continue;
    try {
      const resolved = new URL(raw, baseUrl);
      if ((resolved.protocol === "http:" || resolved.protocol === "https:") && !isGenericPlaceholderImageUrl(resolved.toString())) {
        return resolved.toString();
      }
    } catch {
      // Ignore malformed meta image URLs.
    }
  }
  return null;
}

/** Pure CPU-bound JSDOM + Readability extraction so worker threads can run it off the HTTP event loop. */
export function parseArticleHtml(html: string, url: string): WorkerExtractionResult {
  const dom = new JSDOM(html, { url });
  let parsed;
  const metaImageUrl = extractMetaImageUrl(dom.window.document, url);
  const paywalled = /"isAccessibleForFree"\s*:\s*(?:false|"false")/i.test(html);
  const rawConsentText = dom.window.document.body?.textContent ?? "";
  const rawTitle = dom.window.document.title || null;
  try {
    if (isBotChallengeContent(html, rawTitle, rawConsentText)) {
      return { status: "bot_blocked" };
    }
    // The content rules run first: players and consent plugins keep the address of an embed in the very tags removed next.
    cleanPage(dom.window.document);
    dom.window.document.querySelectorAll("script, style, svg, iframe, noscript").forEach(element => element.remove());
    cleanConsentDom(dom.window.document);
    resolveLazyImages(dom.window.document);

    parsed = new Readability(dom.window.document, { charThreshold: 60 }).parse();
    if (isBotChallengeContent(parsed?.content ?? html, parsed?.title ?? rawTitle, parsed?.textContent ?? rawConsentText)) {
      return { status: "bot_blocked" };
    }
    if (isConsentContent(url, parsed?.content ?? html, parsed?.title ?? rawTitle, parsed?.textContent ?? rawConsentText)) {
      return { status: "consent_wall" };
    }
    if (parsed?.textContent && isCommentLoginGate(parsed.textContent)) {
      return { status: "failed" };
    }
    // Publishers flag a whole article as not free although the page carries its text; enough of it is the article.
    if (
      (paywalled && (parsed?.textContent?.length ?? 0) < PAYWALL_TEXT_MIN) ||
      ((parsed?.textContent?.length ?? 0) < PAYWALL_TEXT_MIN &&
        /(?:subscribe to (?:continue|read)|sign in to (?:continue|read)|abonnieren und weiterlesen|nur für abonnenten|jetzt abonnieren.{0,40}weiterlesen)/i.test(
          parsed?.textContent ?? "",
        ))
    ) {
      return { status: "paywall" };
    }
    if (!parsed?.content) return { status: "failed" };
  } finally {
    dom.window.close();
  }

  return {
    status: (parsed.textContent?.trim().length ?? 0) < 200 ? "partial" : "ok",
    article: {
      title: parsed.title || null,
      byline: parsed.byline || null,
      contentHtml: paywalled ? `${parsed.content}${paywallNotice(url)}` : parsed.content,
      textContent: parsed.textContent || "",
      excerpt: parsed.excerpt || null,
      siteName: parsed.siteName || null,
      imageUrl: metaImageUrl,
    },
  };
}
