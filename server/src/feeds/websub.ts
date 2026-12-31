import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { fetch as undiciFetch } from "undici";
import { config } from "../config.js";
import { db } from "../db/index.js";
import { hasUserCapability } from "../auth/capabilities.js";
import { escapeHtml } from "../oauth/pages.js";
import { enqueueNewItemNotifications, startPushOutbox } from "../pushOutbox.js";
import { assertPublicFeedUrl } from "./blockedHosts.js";
import { createPublicDispatcher } from "./ssrfGuard.js";
import { detectFeedKind, formatFeedAuthor } from "./feedParser.js";
import { parseFeedBodyAdaptive } from "./extractorPool.js";
import { orderItemsForInsertion } from "./poller.js";
import { findFeedById, listSubscriberIds, updateFeedAfterPoll, upsertItemsBatched, type Feed } from "./repository.js";
import { readPollSettings } from "./pollSettings.js";

const DEFAULT_LEASE_SECONDS = 432_000; // 5 days
const MIN_LEASE_SECONDS = 60;
const MAX_LEASE_SECONDS = 2_592_000; // 30 days
const RENEW_AHEAD_MS = 24 * 60 * 60 * 1000; // 24 hours
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const SAFE_CHALLENGE_RE = /^[A-Za-z0-9._~:+/=-]{1,512}$/;

const websubVerifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

const websubPushLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

export interface WebSubSubscriptionRow {
  feed_id: number;
  hub_url: string;
  topic_url: string;
  callback_token: string;
  secret: string;
  status: string;
  lease_seconds: number | null;
  expires_at: string | null;
  last_subscribe_at: string | null;
  last_push_at: string | null;
  last_error: string | null;
}

export function isWebSubEnabled(): boolean {
  if (process.env.WEBSUB_ENABLED === "false") return false;
  if (process.env.WEBSUB_ENABLED === "true") return true;
  try {
    const parsed = new URL(config.publicUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "[::1]";
  } catch {
    return false;
  }
}

export function websubCallbackUrl(token: string): string {
  const base = config.publicUrl.replace(/\/+$/, "");
  return `${base}/websub/callback/${encodeURIComponent(token)}`;
}

export function verifyWebSubSignature(secret: string, body: Buffer, signatureHeader: string | undefined): boolean {
  if (!secret) return true;
  if (!signatureHeader) return false;
  const match = /^(sha256|sha1)=([0-9a-f]+)$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const algorithm = match[1].toLowerCase();
  const receivedHex = match[2].toLowerCase();
  const expectedHex = createHmac(algorithm, secret).update(body).digest("hex");
  const receivedBuf = Buffer.from(receivedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (receivedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(receivedBuf, expectedBuf);
}

function clampLeaseSeconds(raw: unknown): number {
  const parsed = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LEASE_SECONDS;
  return Math.min(MAX_LEASE_SECONDS, Math.max(MIN_LEASE_SECONDS, Math.round(parsed)));
}

function hasActiveSyncSubscriber(feedId: number): boolean {
  return listSubscriberIds(feedId).some((userId) => hasUserCapability(userId, "sync"));
}

async function sendHubSubscription(hubUrl: string, topicUrl: string, token: string, secret: string, mode: "subscribe" | "unsubscribe"): Promise<void> {
  const validated = await assertPublicFeedUrl(hubUrl);
  if (validated.protocol !== "https:" && process.env.ALLOW_PRIVATE_FEEDS !== "true") {
    throw new Error("WebSub hub must use HTTPS");
  }
  const dispatcher = createPublicDispatcher();
  try {
    const body = new URLSearchParams({
      "hub.callback": websubCallbackUrl(token),
      "hub.mode": mode,
      "hub.topic": topicUrl,
      "hub.secret": secret,
      "hub.lease_seconds": String(DEFAULT_LEASE_SECONDS),
    });
    const response = await undiciFetch(validated.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": readPollSettings().userAgent,
      },
      body: body.toString(),
      redirect: "error",
      dispatcher,
      signal: AbortSignal.timeout(SUBSCRIBE_TIMEOUT_MS),
    });
    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel();
      throw new Error(`Hub responded with HTTP ${response.status}`);
    }
    await response.body?.cancel();
  } finally {
    await dispatcher.destroy();
  }
}

/**
 * Registers or refreshes a WebSub hub subscription for a feed when a hub is announced
 * and WebSub is enabled on this server. Best-effort; never blocks feed polling.
 */
export async function syncWebSubSubscription(feed: Feed, hubUrl: string | undefined, topicUrl: string): Promise<void> {
  if (!isWebSubEnabled() || !hubUrl || !hasActiveSyncSubscriber(feed.id)) return;

  const existing = db
    .prepare<[number], WebSubSubscriptionRow>("SELECT * FROM websub_subscriptions WHERE feed_id = ?")
    .get(feed.id);

  if (existing && existing.hub_url === hubUrl && existing.topic_url === topicUrl && existing.status === "active" && existing.expires_at) {
    const expiresMs = Date.parse(existing.expires_at);
    if (Number.isFinite(expiresMs) && expiresMs - Date.now() > RENEW_AHEAD_MS) {
      return;
    }
  }

  const token = existing?.callback_token ?? randomUUID();
  const secret = existing?.secret ?? randomBytes(24).toString("hex");
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO websub_subscriptions (feed_id, hub_url, topic_url, callback_token, secret, status, last_subscribe_at, last_error)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)
     ON CONFLICT (feed_id) DO UPDATE SET
       hub_url = excluded.hub_url,
       topic_url = excluded.topic_url,
       status = 'pending',
       last_subscribe_at = excluded.last_subscribe_at,
       last_error = NULL`,
  ).run(feed.id, hubUrl, topicUrl, token, secret, nowIso);

  try {
    await sendHubSubscription(hubUrl, topicUrl, token, secret, "subscribe");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    db.prepare("UPDATE websub_subscriptions SET status = 'failed', last_error = ? WHERE feed_id = ?").run(message.slice(0, 500), feed.id);
  }
}

/** Renews WebSub leases expiring within 24 hours. */
export async function renewDueWebSubSubscriptions(): Promise<void> {
  if (!isWebSubEnabled()) return;
  const threshold = new Date(Date.now() + RENEW_AHEAD_MS).toISOString();
  const due = db
    .prepare<[string], WebSubSubscriptionRow>(
      `SELECT * FROM websub_subscriptions
       WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?
       ORDER BY expires_at ASC LIMIT 10`,
    )
    .all(threshold);

  for (const sub of due) {
    const feed = findFeedById(sub.feed_id);
    if (!feed || !hasActiveSyncSubscriber(feed.id)) continue;
    await syncWebSubSubscription(feed, sub.hub_url, sub.topic_url);
  }
}

export const websubPublicRouter = Router();

websubPublicRouter.get("/callback/:token", websubVerifyLimiter, (req, res) => {
  const token = typeof req.params.token === "string" ? req.params.token : "";
  const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
  const topic = typeof req.query["hub.topic"] === "string" ? req.query["hub.topic"] : "";
  const challenge = typeof req.query["hub.challenge"] === "string" ? req.query["hub.challenge"] : "";
  const reason = typeof req.query["hub.reason"] === "string" ? req.query["hub.reason"] : "";

  const sub = db
    .prepare<[string], WebSubSubscriptionRow>("SELECT * FROM websub_subscriptions WHERE callback_token = ?")
    .get(token);

  if (!sub || sub.topic_url !== topic) {
    res.status(404).end();
    return;
  }

  if (mode === "subscribe") {
    if (!SAFE_CHALLENGE_RE.test(challenge)) {
      res.status(400).end();
      return;
    }
    const lease = clampLeaseSeconds(req.query["hub.lease_seconds"]);
    const expiresAt = new Date(Date.now() + lease * 1000).toISOString();
    db.prepare(
      "UPDATE websub_subscriptions SET status = 'active', lease_seconds = ?, expires_at = ?, last_error = NULL WHERE feed_id = ?",
    ).run(lease, expiresAt, sub.feed_id);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.status(200).send(escapeHtml(challenge));
    return;
  }

  if (mode === "unsubscribe") {
    if (!SAFE_CHALLENGE_RE.test(challenge)) {
      res.status(400).end();
      return;
    }
    db.prepare("DELETE FROM websub_subscriptions WHERE feed_id = ?").run(sub.feed_id);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.status(200).send(escapeHtml(challenge));
    return;
  }

  if (mode === "denied") {
    db.prepare("UPDATE websub_subscriptions SET status = 'failed', last_error = ? WHERE feed_id = ?")
      .run((reason || "denied").slice(0, 500), sub.feed_id);
    res.status(200).end();
    return;
  }

  res.status(400).end();
});

const WEBSUB_PARSE_TIMEOUT_MS = 15_000;
const feedWriteLocks = new Map<number, Promise<void>>();

function serializeFeedWrite<T>(feedId: number, work: () => Promise<T>): Promise<T> {
  const previous = feedWriteLocks.get(feedId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  const cleanup = next.then(() => undefined, () => undefined).finally(() => {
    if (feedWriteLocks.get(feedId) === cleanup) feedWriteLocks.delete(feedId);
  });
  feedWriteLocks.set(feedId, cleanup);
  return next;
}

websubPublicRouter.post(
  "/callback/:token",
  websubPushLimiter,
  express.raw({ type: "*/*", limit: "5mb" }),
  async (req, res) => {
    const token = typeof req.params.token === "string" ? req.params.token : "";
    const sub = db
      .prepare<[string], WebSubSubscriptionRow>("SELECT * FROM websub_subscriptions WHERE callback_token = ?")
      .get(token);

    if (!sub) {
      res.status(404).end();
      return;
    }

    const feed = findFeedById(sub.feed_id);
    if (!feed || !hasActiveSyncSubscriber(feed.id)) {
      res.status(410).end();
      return;
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === "string" ? req.body : "");
    const signature = typeof req.headers["x-hub-signature"] === "string" ? req.headers["x-hub-signature"] : undefined;
    if (!verifyWebSubSignature(sub.secret, rawBody, signature)) {
      res.status(403).end();
      return;
    }

    const bodyText = rawBody.toString("utf8").trim();
    if (!bodyText) {
      res.status(202).end();
      return;
    }

    try {
      const parsed = await parseFeedBodyAdaptive(bodyText, AbortSignal.timeout(WEBSUB_PARSE_TIMEOUT_MS));
      const newItems = await serializeFeedWrite(feed.id, async () => {
        const current = findFeedById(feed.id);
        if (!current) return null;
        const items = parsed.items.slice(0, readPollSettings().maxItemsPerPoll).map((item) => ({
          guid: item.guid,
          title: item.title,
          link: item.link,
          contentSnippet: item.contentSnippet,
          contentHtml: item.contentHtml,
          publishedAt: item.publishedAt,
          imageUrl: item.imageUrl,
          author: formatFeedAuthor(item.authors, current.title, current.site_url ?? current.url),
          enclosureUrl: item.enclosureUrl,
          enclosureType: item.enclosureType,
          enclosureDurationSeconds: item.enclosureDurationSeconds,
          chaptersUrl: item.chaptersUrl,
          commentsUrl: item.commentsUrl,
        }));
        const feedKind = detectFeedKind(current.url, items);
        const nowIso = new Date().toISOString();

        const count = await upsertItemsBatched(feed.id, orderItemsForInsertion(items));
        return db.transaction(() => {
          updateFeedAfterPoll(feed.id, {
            title: parsed.title,
            siteUrl: parsed.link,
            description: parsed.description,
            artworkUrl: parsed.artworkUrl,
            detectedKind: feedKind,
            error: null,
          });
          db.prepare("UPDATE websub_subscriptions SET last_push_at = ? WHERE feed_id = ?").run(nowIso, feed.id);
          if (count > 0 && current.last_success_at) enqueueNewItemNotifications(feed.id, count);
          return count;
        })();
      });

      if (newItems === null) {
        res.status(410).end();
        return;
      }
      if (newItems > 0) startPushOutbox();
      res.status(202).end();
    } catch (error) {
      console.warn(JSON.stringify({ event: "websub_push_error", feedId: feed.id, message: error instanceof Error ? error.message : String(error) }));
      res.status(202).end();
    }
  },
);
