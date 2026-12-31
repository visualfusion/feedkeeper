import crypto from "node:crypto";
import zlib from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { extractLargestImageAsPng } from "@humanwhocodes/ico-to-png";
import { db } from "../db/index.js";
import { fetchImage } from "./fetcher.js";
import { discoverIconUrls } from "./icon.js";
import { readPollSettings } from "./pollSettings.js";
import { EDITION_ARCHIVE_WINDOW_SQL, EDITION_HISTORY_NOT_DISMISSED_SQL } from "./repository.js";
import { detectImageType } from "./archive.js";

const MAX_ICON_BYTES = 1024 * 1024;
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHED = 500;

export interface FeedIcon {
  buffer: Buffer;
  mime: string;
  hash: string;
}

const cache = new Map<number, { icon: FeedIcon | null; fetchedAt: number }>();

/** Compute stable content hash for versioning and caching. */
export function hashIconBuffer(buffer: Uint8Array): string {
  return crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);
}

/** Icons are small, so besides raster images the formats typical for favicons are accepted. */
export function detectIconType(buffer: Uint8Array): string | null {
  const raster = detectImageType(buffer);
  if (raster) return raster.mime;
  if (buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) return "image/x-icon";
  const head = Buffer.from(buffer.subarray(0, 512)).toString("utf8").trimStart();
  return /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(head) ? "image/svg+xml" : null;
}

/** Whether the user subscribes to the feed or has saved, annotated, or curated one of its articles. */
export function canAccessFeed(userId: number, feedId: number): boolean {
  return Boolean(
    db.prepare(
      `SELECT 1 FROM feeds f WHERE f.id = ?
         AND (EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = f.id AND s.user_id = ?)
           OR EXISTS (SELECT 1 FROM items i JOIN item_bookmarks b ON b.item_id = i.id WHERE i.feed_id = f.id AND b.user_id = ?)
           OR EXISTS (SELECT 1 FROM items i JOIN item_notes n ON n.item_id = i.id WHERE i.feed_id = f.id AND n.user_id = ?)
           OR EXISTS (SELECT 1 FROM items i, editions e, json_each(e.item_ids) selected WHERE i.feed_id = f.id AND e.user_id = ?
             AND selected.value = i.id AND e.source = 'curated' AND e.status <> 'dismissed')
           OR EXISTS (SELECT 1 FROM items i, edition_history eh, json_each(eh.item_ids) selected WHERE i.feed_id = f.id AND eh.user_id = ?
             AND selected.value = i.id AND eh.created_at >= ${EDITION_ARCHIVE_WINDOW_SQL} AND ${EDITION_HISTORY_NOT_DISMISSED_SQL}))`,
    ).get(feedId, userId, userId, userId, userId, userId),
  );
}

/**
 * Declared icons first, then the stored one, then the well-known files of the site, and last the feed's own logo (`<image>` of an RSS channel):
 * a channel logo is often a wide or transparent banner and no icon, so it only serves when the site offers nothing better.
 */
const FEED_PROXY_HOSTS = new Set(["feeds.feedburner.com", "feedproxy.google.com", "news.google.com"]);

function isFeedProxyUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    return FEED_PROXY_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function fallbackArticleOrigin(feedId: number): string | null {
  const rows = db.prepare<[number], { link: string }>(
    "SELECT link FROM items WHERE feed_id = ? AND link IS NOT NULL AND link != '' ORDER BY published_at DESC, id DESC LIMIT 5",
  ).all(feedId);
  for (const row of rows) {
    try {
      const parsed = new URL(row.link);
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !FEED_PROXY_HOSTS.has(parsed.hostname.toLowerCase())) {
        return parsed.origin;
      }
    } catch {
      // Try the next stored item link.
    }
  }
  return null;
}

function candidates(
  feed: { icon_url: string | null; site_url: string | null; url: string },
  declaredUrls: string[],
  logoUrls: string[],
  fallbackOrigin?: string | null,
): string[] {
  const urls = new Set<string>(declaredUrls);
  if (feed.icon_url && !logoUrls.includes(feed.icon_url)) urls.add(feed.icon_url);
  const origins = new Set<string>();
  for (const source of [feed.site_url, fallbackOrigin, feed.url]) {
    if (!source || isFeedProxyUrl(source)) continue;
    try {
      const origin = new URL(source).origin;
      if (origins.has(origin)) continue;
      origins.add(origin);
      urls.add(`${origin}/apple-touch-icon.png`);
      urls.add(`${origin}/favicon.svg`);
      urls.add(`${origin}/favicon.png`);
      urls.add(`${origin}/favicon.ico`);
    } catch {
      // Try the next source.
    }
  }
  for (const url of logoUrls) urls.add(url);
  return [...urls];
}

const MAX_PNG_DIMENSION = 4096;
const MAX_PNG_PIXELS = 4_194_304;
const MAX_PNG_INFLATE_BYTES = 16 * 1024 * 1024;

/** Rejects oversized PNGs, decompression bombs, all-transparent PNGs, and completely white PNGs. */
function hasVisiblePngPixels(buffer: Buffer): boolean {
  if (buffer.length < 33) return false;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  const interlace = buffer[28];
  if (width < 1 || height < 1 || width > MAX_PNG_DIMENSION || height > MAX_PNG_DIMENSION || width * height > MAX_PNG_PIXELS) {
    return false;
  }
  if (interlace !== 0 || bitDepth !== 8 || (colorType !== 0 && colorType !== 2 && colorType !== 4 && colorType !== 6)) return true;
  const checkWhite = width >= 8 && height >= 8;

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const stride = width * bpp + 1;
  const expectedBytes = height * stride;
  if (expectedBytes > MAX_PNG_INFLATE_BYTES) return false;

  const chunks: Buffer[] = [];
  let pos = 8;
  while (pos + 8 <= buffer.length) {
    const len = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    if (pos + 12 + len > buffer.length) break;
    if (type === "IDAT") chunks.push(buffer.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  if (chunks.length === 0) return true;

  try {
    const raw = zlib.inflateSync(Buffer.concat(chunks), {
      finishFlush: zlib.constants.Z_SYNC_FLUSH,
      maxOutputLength: expectedBytes,
    });
    const prev = new Uint8Array(width * bpp);
    const curr = new Uint8Array(width * bpp);
    for (let y = 0; y < height; y++) {
      const rowStart = y * stride;
      if (rowStart + stride > raw.length) break;
      const filter = raw[rowStart];
      for (let i = 0; i < width * bpp; i++) {
        const x = raw[rowStart + 1 + i];
        const a = i >= bpp ? curr[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        let val = x;
        if (filter === 1) val = (x + a) & 0xff;
        else if (filter === 2) val = (x + b) & 0xff;
        else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          val = (x + pr) & 0xff;
        }
        curr[i] = val;
      }
      if (colorType === 6) {
        for (let px = 0; px < width * 4; px += 4) {
          if (curr[px + 3] > 0 && (!checkWhite || curr[px] < 250 || curr[px + 1] < 250 || curr[px + 2] < 250)) return true;
        }
      } else if (colorType === 4) {
        for (let px = 0; px < width * 2; px += 2) {
          if (curr[px + 1] > 0 && (!checkWhite || curr[px] < 250)) return true;
        }
      } else if (colorType === 2) {
        for (let px = 0; px < width * 3; px += 3) {
          if (!checkWhite || curr[px] < 250 || curr[px + 1] < 250 || curr[px + 2] < 250) return true;
        }
      } else {
        for (let px = 0; px < width; px += 1) {
          if (!checkWhite || curr[px] < 250) return true;
        }
      }
      prev.set(curr);
    }
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ERR_BUFFER_TOO_LARGE") return false;
    return true;
  }
}

/** Keep the same raster icon in every client, including clients without SVG or ICO support. */
function rasterIcon(buffer: Buffer, mime: string): { buffer: Buffer; mime: string } {
  if (mime === "image/svg+xml") {
    const svg = new Resvg(buffer, { fitTo: { mode: "width", value: 512 }, font: { loadSystemFonts: false } });
    if (svg.width > 4096 || svg.height > 4096 || svg.width < 1 || svg.height < 1 ||
        svg.width / svg.height > 8 || svg.height / svg.width > 8) throw new Error("Invalid SVG icon size");
    buffer = svg.render().asPng();
    mime = "image/png";
  } else if (mime === "image/x-icon") {
    const image = extractLargestImageAsPng(buffer);
    if (!image) throw new Error("Invalid ICO icon");
    buffer = Buffer.from(image.data);
    mime = "image/png";
  }
  if (mime === "image/png" && !hasVisiblePngPixels(buffer)) {
    throw new Error("Blank transparent icon");
  }
  return { buffer, mime };
}

/** Store or update feed icon in database, only notifying subscribers when its content changes. */
export function storeFeedIcon(feedId: number, buffer: Buffer, mime: string): FeedIcon {
  ({ buffer, mime } = rasterIcon(buffer, mime));
  const hash = hashIconBuffer(buffer);
  db.prepare(
    `INSERT INTO feed_icons (feed_id, data, mime, hash, updated_at)
     VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (feed_id) DO UPDATE SET data = excluded.data, mime = excluded.mime, hash = excluded.hash, updated_at = excluded.updated_at
     WHERE feed_icons.hash != excluded.hash OR feed_icons.mime != excluded.mime`,
  ).run(feedId, buffer, mime, hash);

  const icon: FeedIcon = { buffer, mime, hash };
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(feedId, { icon, fetchedAt: Date.now() });
  return icon;
}

/** Re-check remote candidates during the weekly feed poll, even if a stored icon exists. */
const refreshing = new Map<number, Promise<FeedIcon | null>>();
export function refreshFeedIcon(feedId: number, siteUrl?: string | null, declaredUrls: string[] = [], signal?: AbortSignal, logoUrls: string[] = [], discoverOnDemand = false): Promise<FeedIcon | null> {
  const current = refreshing.get(feedId);
  if (current) return current;
  if (refreshing.size >= readPollSettings().maxWaiters) return Promise.resolve(null);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException("Icon deadline exceeded", "TimeoutError")), readPollSettings().attemptTimeoutMs);
  const deadline = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const promise = refreshIcon(feedId, siteUrl, declaredUrls, deadline, logoUrls, discoverOnDemand).finally(() => {
    clearTimeout(timeout);
    refreshing.delete(feedId);
  });
  refreshing.set(feedId, promise);
  return promise;
}
async function refreshIcon(feedId: number, siteUrl: string | null | undefined, declaredUrls: string[], signal: AbortSignal, logoUrls: string[], discoverOnDemand: boolean): Promise<FeedIcon | null> {
  const feed = db.prepare<[number], { icon_url: string | null; site_url: string | null; url: string }>(
    "SELECT icon_url, site_url, url FROM feeds WHERE id = ?",
  ).get(feedId);
  if (!feed) return null;

  const tryUrls = async (urls: string[]): Promise<FeedIcon | null> => {
    for (const url of urls) {
      if (signal.aborted) break;
      try {
        const { buffer } = await fetchImage(url, MAX_ICON_BYTES, signal);
        const mime = detectIconType(buffer);
        if (mime) {
          const icon = storeFeedIcon(feedId, buffer, mime);
          db.prepare("UPDATE feeds SET icon_url = ? WHERE id = ?").run(url, feedId);
          return icon;
        }
      } catch {
        // Keep the last good icon and try the next candidate.
      }
    }
    return null;
  };

  const articleOrigin = fallbackArticleOrigin(feedId);
  const directCandidates = candidates({ ...feed, site_url: siteUrl ?? feed.site_url }, declaredUrls, logoUrls, articleOrigin);
  const direct = await tryUrls(directCandidates);
  if (direct) return direct;

  if (discoverOnDemand && declaredUrls.length === 0 && !feed.icon_url && !signal.aborted) {
    const discoveryTargets: string[] = [];
    const seenOrigins = new Set<string>();
    for (const target of [siteUrl ?? feed.site_url, articleOrigin, feed.url]) {
      if (!target || isFeedProxyUrl(target)) continue;
      try {
        const origin = new URL(target).origin;
        if (seenOrigins.has(origin)) continue;
        seenOrigins.add(origin);
        discoveryTargets.push(target);
      } catch {
        // Ignore invalid URLs.
      }
    }
    for (const target of discoveryTargets) {
      if (signal.aborted) break;
      const discovered = (await discoverIconUrls(target, signal)).filter((url) => !directCandidates.includes(url));
      if (discovered.length > 0) {
        const icon = await tryUrls(discovered);
        if (icon) return icon;
      }
    }
  }
  return null;
}

/** Retrieve icon hash from database without reading full blob. */
export function getFeedIconHash(feedId: number): string | null {
  const row = db.prepare<[number], { hash: string }>("SELECT hash FROM feed_icons WHERE feed_id = ?").get(feedId);
  return row?.hash ?? null;
}

/**
 * The feed's icon, fetched by this server so the browser and native apps can keep it for offline use
 * without asking third-party sites. Stored persistently in the database and cached in memory.
 */
export async function loadFeedIcon(feedId: number): Promise<FeedIcon | null> {
  const known = cache.get(feedId);
  if (known && Date.now() - known.fetchedAt < TTL_MS) return known.icon;

  // Check persistent storage
  const row = db.prepare<[number], { data: Buffer; mime: string; hash: string }>(
    "SELECT data, mime, hash FROM feed_icons WHERE feed_id = ?",
  ).get(feedId);
  if (row) {
    // Icons stored by older versions may still be SVG or ICO.
    let icon: FeedIcon;
    try {
      icon = row.mime === "image/svg+xml" || row.mime === "image/x-icon"
        ? storeFeedIcon(feedId, row.data, row.mime)
        : { buffer: row.data, mime: row.mime, hash: row.hash };
    } catch {
      return refreshFeedIcon(feedId, undefined, [], undefined, [], true);
    }
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
    cache.set(feedId, { icon, fetchedAt: Date.now() });
    return icon;
  }
  // Capacity pressure is temporary, not evidence that the publisher has no icon.
  // Do not poison the 24-hour negative cache when another refresh can try shortly.
  if (!refreshing.has(feedId) && refreshing.size >= readPollSettings().maxWaiters) return null;
  const icon = await refreshFeedIcon(feedId, undefined, [], undefined, [], true);
  if (!icon) {
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
    cache.set(feedId, { icon: null, fetchedAt: Date.now() });
  }
  return icon;
}

/** Forget remembered icons (tests). */
export function clearIconCache(feedId?: number): void {
  if (feedId !== undefined) {
    cache.delete(feedId);
    db.prepare("DELETE FROM feed_icons WHERE feed_id = ?").run(feedId);
  } else {
    cache.clear();
    db.prepare("DELETE FROM feed_icons").run();
    siteCache.clear();
    db.prepare("DELETE FROM site_icons").run();
  }
}

const siteCache = new Map<string, { icon: FeedIcon | null; fetchedAt: number }>();
const refreshingSite = new Map<string, Promise<FeedIcon | null>>();

function normalizeSiteOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function storeSiteIcon(origin: string, buffer: Buffer, mime: string): FeedIcon {
  ({ buffer, mime } = rasterIcon(buffer, mime));
  const hash = hashIconBuffer(buffer);
  db.prepare(
    `INSERT INTO site_icons (origin, data, mime, hash, updated_at)
     VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (origin) DO UPDATE SET data = excluded.data, mime = excluded.mime, hash = excluded.hash, updated_at = excluded.updated_at
     WHERE site_icons.hash != excluded.hash OR site_icons.mime != excluded.mime`,
  ).run(origin, buffer, mime, hash);

  const icon: FeedIcon = { buffer, mime, hash };
  if (siteCache.size >= MAX_CACHED) siteCache.delete(siteCache.keys().next().value!);
  siteCache.set(origin, { icon, fetchedAt: Date.now() });
  return icon;
}

async function fetchSiteIcon(origin: string, targetUrl: string, signal: AbortSignal): Promise<FeedIcon | null> {
  const discovered = await discoverIconUrls(targetUrl, signal);
  const candidates = new Set<string>([
    ...discovered,
    `${origin}/apple-touch-icon.png`,
    `${origin}/favicon.ico`,
  ]);
  for (const url of candidates) {
    if (signal.aborted) break;
    try {
      const { buffer } = await fetchImage(url, MAX_ICON_BYTES, signal);
      const mime = detectIconType(buffer);
      if (mime) {
        return storeSiteIcon(origin, buffer, mime);
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

/**
 * Fetches and caches a website's favicon by origin for saved inbox items whose source is not a subscribed feed.
 */
export async function loadSiteIcon(targetUrl: string): Promise<FeedIcon | null> {
  const origin = normalizeSiteOrigin(targetUrl);
  if (!origin) return null;

  const known = siteCache.get(origin);
  if (known && Date.now() - known.fetchedAt < TTL_MS) return known.icon;

  const row = db.prepare<[string], { data: Buffer; mime: string; hash: string }>(
    "SELECT data, mime, hash FROM site_icons WHERE origin = ?",
  ).get(origin);
  if (row) {
    try {
      const icon = row.mime === "image/svg+xml" || row.mime === "image/x-icon"
        ? storeSiteIcon(origin, row.data, row.mime)
        : { buffer: row.data, mime: row.mime, hash: row.hash };
      if (siteCache.size >= MAX_CACHED) siteCache.delete(siteCache.keys().next().value!);
      siteCache.set(origin, { icon, fetchedAt: Date.now() });
      return icon;
    } catch {
      // Stored icon is invalid; re-fetch below.
    }
  }

  const current = refreshingSite.get(origin);
  if (current) return current;
  if (refreshingSite.size >= readPollSettings().maxWaiters) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException("Icon deadline exceeded", "TimeoutError")), readPollSettings().attemptTimeoutMs);
  const promise = fetchSiteIcon(origin, targetUrl, controller.signal).finally(() => {
    clearTimeout(timeout);
    refreshingSite.delete(origin);
  });
  refreshingSite.set(origin, promise);

  const icon = await promise;
  if (!icon) {
    if (siteCache.size >= MAX_CACHED) siteCache.delete(siteCache.keys().next().value!);
    siteCache.set(origin, { icon: null, fetchedAt: Date.now() });
  }
  return icon;
}
