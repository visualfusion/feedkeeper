import { sendArticleImage } from "../imageResponse.js";
import { enqueueArticleContents } from "../../feeds/fullTextQueue.js";
import { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { FULL_TEXT_STATUS } from "../items.js";
import { findArchivedImage, fetchItemImage, itemImageUrls, withArchivedImages, withProxiedImages } from "../../feeds/archive.js";
import { warmReaderHtmlForResponse } from "../../feeds/articleContent.js";
import { ImageCacheBusyError } from "../../feeds/imageCache.js";
import { discoverFeeds } from "../../feeds/discovery.js";
import { loadFullText } from "../../feeds/fullText.js";
import { loadItemChapters } from "../../feeds/chapters.js";
import { loadItemDiscussion } from "../../feeds/discussions.js";
import { generateOpml, importOpmlFeeds } from "../../feeds/opml.js";
import { pickFeedListLanguage, resolveFeedLists } from "../../feeds/feedLists.js";
import { pollFeed, pollFeeds } from "../../feeds/poller.js";
import { canAccessFeed, loadFeedIcon, loadSiteIcon } from "../../feeds/feedIcon.js";
import {
  addMutedKeyword,
  canAccessItem,
  createFolder,
  deleteFolder,
  deleteItemNote,
  findFeedById,
  findFolderById,
  findItemForUser,
  findItemsForUser,
  findSubscriptionForUser,
  findItemNote,
  noteConflictState,
  isUserSubscribed,
  itemsWithNotes,
  listFoldersForUser,
  listItemsForUser,
  listMutedKeywords,
  listNotesForUser,
  listSubscriptionsForUser,
  markAllRead,
  removeMutedKeyword,
  reorderSubscriptions,
  searchItemsForUser,
  setItemNote,
  updateFolder,
} from "../../feeds/repository.js";
import { saveToInbox, deleteInboxItem } from "../../feeds/inbox.js";
import { changeFeedUrl, FeedError, MultipleFeedsFoundError, subscribeToFeed, unsubscribeFromFeed, updateFeedSettings } from "../../feeds/service.js";
import { SsrfBlockedError, normalizeUrlCandidate } from "../../feeds/ssrfGuard.js";
import { blockedUrlBody } from "../../feeds/blockedHosts.js";
import { MAX_SUBSCRIPTION_BATCH, fetchStatusFor, subscribeBatch } from "../../feeds/batchSubscribe.js";
import { buildOverview } from "../../mcp/digest.js";
import { decodeCursor, encodeCursor } from "../../mcp/items.js";
import { imageFocus, type ImageFocus } from "../../feeds/imageFocus.js";
import { readingMinutesOf } from "../../feeds/readingTime.js";
import { readingPositions, serializeItem, serializeSubscriptionDetail } from "./serialize.js";
import { mediaPositions, upsertMediaPosition } from "../../feeds/mediaPosition.js";
import { dismissEdition, editionCandidates, ensureEditionSchema, getArchivedEdition, getEdition, getEditionState, listEditionArchive, type ServerEdition } from "../../native/editions.js";
import { downgradeEditionLayoutToV1 } from "../../native/editionLayout.js";
import { getEditionFeedback, resetEditionFeedback, setEditionFeedback } from "../../native/editionFeedback.js";
import { getNativePreferences, patchNativePreferences } from "../../native/preferences.js";
import { NativeError } from "../../native/requests.js";
import { capabilityDenial, hasUserCapability, requireCapability } from "../../auth/capabilities.js";

export const resourcesRouter = Router();

const API_BASE = "/api/v1";
const origin = (req: Request) => `${req.protocol}://${req.get("host")}`;
const imageLimiter = rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false });

const urlField = z.preprocess((val) => (typeof val === "string" ? normalizeUrlCandidate(val) : val), z.string().url());
const invalid = (res: import("express").Response, details?: unknown) => void res.status(400).json({ error: "invalid_input", ...(details ? { details } : {}) });

function subscriptionOf(userId: number, id: number) {
  const subscription = findSubscriptionForUser(userId, id);
  return subscription ? serializeSubscriptionDetail(subscription) : null;
}

// ---- Account -------------------------------------------------------------

resourcesRouter.get("/overview", (req, res) => {
  res.json(buildOverview(req.user!.id));
});

// ---- Feed lists ------------------------------------------------------------

// Hand-picked feeds by interest, with a short description each, in the language asked for (`?lang=`, else `Accept-Language`).
resourcesRouter.get("/feed-lists", (req, res) => {
  const requested = typeof req.query.lang === "string" ? req.query.lang : req.get("accept-language");
  res.json({ lists: resolveFeedLists(pickFeedListLanguage(requested)) });
});

// ---- Subscriptions -------------------------------------------------------

resourcesRouter.get("/subscriptions", (req, res) => {
  res.json(listSubscriptionsForUser(req.user!.id, { includeInbox: true }).map(serializeSubscriptionDetail));
});

const subscribeSchema = z.object({
  url: urlField,
  label: z.string().max(200).nullable().optional(),
  folderId: z.number().int().positive().nullable().optional(),
});

resourcesRouter.post("/subscriptions", requireCapability("sync"), async (req, res) => {
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  try {
    const created = await subscribeToFeed(req.user!.id, parsed.data.url, parsed.data.label ?? null, parsed.data.folderId ?? null);
    res.status(201).json(subscriptionOf(req.user!.id, created.id));
  } catch (error) {
    if (error instanceof SsrfBlockedError) return void res.status(400).json(blockedUrlBody(error));
    if (error instanceof MultipleFeedsFoundError) return void res.status(409).json({ error: "multiple_feeds_found", feeds: error.feeds });
    if (error instanceof FeedError) return void res.status(error.message === "already_subscribed" ? 409 : 400).json({ error: error.message });
    res.status(400).json({ error: "invalid_feed", message: error instanceof Error ? error.message : String(error) });
  }
});

const batchSchema = z.object({
  items: z.array(z.object({
    url: z.string().min(1).max(2048),
    label: z.string().max(200).nullable().optional(),
    folder: z.string().max(100).nullable().optional(),
  })).min(1).max(MAX_SUBSCRIPTION_BATCH),
});

// Many feeds at once, e.g. an OPML file or a list of recommended feeds. The feeds are stored and queued, not read first; see subscribeBatch.
resourcesRouter.post("/subscriptions/batch", requireCapability("sync"), async (req, res) => {
  const parsed = batchSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const results = await subscribeBatch(req.user!.id, parsed.data.items);
  const count = (status: string) => results.filter((result) => result.status === status).length;
  res.json({ results, added: count("added"), exists: count("exists"), invalid: count("invalid") });
});

// How far the first fetch of freshly added feeds has come: counts only, cheap enough to ask every few seconds during a big import.
resourcesRouter.get("/subscriptions/status", (req, res) => {
  const raw = typeof req.query.ids === "string" ? req.query.ids.split(",") : [];
  const ids = [...new Set(raw.map(Number))];
  if (raw.length === 0 || ids.length > MAX_SUBSCRIPTION_BATCH * 5 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    return invalid(res, `ids must list 1 to ${MAX_SUBSCRIPTION_BATCH * 5} subscription ids`);
  }
  res.json(fetchStatusFor(req.user!.id, ids));
});

const reorderSchema = z.object({ ids: z.array(z.number().int().positive()) });

resourcesRouter.put("/subscriptions/order", (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  const visible = listSubscriptionsForUser(req.user!.id).map((subscription) => subscription.id);
  const all = listSubscriptionsForUser(req.user!.id, { includeInbox: true }).map((subscription) => subscription.id);
  const ids = parsed.success ? parsed.data.ids : [];
  const matches = (expected: number[]) =>
    ids.length === expected.length && new Set(ids).size === expected.length && ids.every((id) => expected.includes(id));
  if (!parsed.success || (!matches(visible) && !matches(all))) {
    return invalid(res, "ids must list every subscription exactly once");
  }
  reorderSubscriptions(req.user!.id, ids);
  res.status(204).end();
});

const updateSchema = z.object({
  url: urlField.optional(),
  label: z.string().max(200).nullable().optional(),
  folderId: z.number().int().positive().nullable().optional(),
  pollIntervalMinutes: z.number().int().positive().max(10080).optional(),
  fullTextMode: z.enum(["auto", "never"]).optional(),
  kindOverride: z.enum(["article", "audio", "video"]).nullable().optional(),
  notify: z.boolean().optional(),
  badge: z.boolean().optional(),
});

resourcesRouter.patch("/subscriptions/:id", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const { url, ...settings } = parsed.data;
  if (url && !hasUserCapability(req.user!.id, "sync")) {
    return void res.status(403).json(capabilityDenial(req.user!.id, "sync"));
  }
  try {
    let targetId = id;
    if (url) targetId = (await changeFeedUrl(req.user!.id, id, url)).subscription.id;
    updateFeedSettings(req.user!.id, targetId, settings);
    res.json(subscriptionOf(req.user!.id, targetId));
  } catch (error) {
    if (error instanceof MultipleFeedsFoundError) return void res.status(409).json({ error: "multiple_feeds_found", feeds: error.feeds });
    if (error instanceof SsrfBlockedError) return void res.status(400).json(blockedUrlBody(error));
    if (error instanceof FeedError) return void res.status(error.message === "not_subscribed" ? 404 : 400).json({ error: error.message });
    res.status(400).json({ error: "invalid_feed", message: error instanceof Error ? error.message : String(error) });
  }
});

resourcesRouter.delete("/subscriptions/:id", (req, res) => {
  try {
    unsubscribeFromFeed(req.user!.id, Number(req.params.id));
    res.status(204).end();
  } catch (error) {
    if (error instanceof FeedError) return void res.status(404).json({ error: error.message });
    throw error;
  }
});

async function refresh(userId: number, id: number) {
  const feed = findFeedById(id);
  if (!feed || feed.is_system_inbox || !isUserSubscribed(userId, id)) return null;
  const result = await pollFeed(feed);
  return { subscription: subscriptionOf(userId, id), ...result };
}

resourcesRouter.post("/subscriptions/:id/refresh", requireCapability("sync"), async (req, res) => {
  const result = await refresh(req.user!.id, Number(req.params.id));
  if (!result) return void res.status(404).json({ error: "not_found" });
  res.json(result);
});

resourcesRouter.post("/subscriptions/:id/accept-move", requireCapability("sync"), async (req, res) => {
  const id = Number(req.params.id);
  const existing = findSubscriptionForUser(req.user!.id, id);
  if (!existing) return void res.status(404).json({ error: "not_found" });
  if (!existing.suggested_url) return void res.status(404).json({ error: "no_suggested_url" });
  try {
    const moved = await changeFeedUrl(req.user!.id, id, existing.suggested_url);
    res.json({ subscription: subscriptionOf(req.user!.id, moved.subscription.id) });
  } catch (error) {
    if (error instanceof MultipleFeedsFoundError) return void res.status(409).json({ error: "multiple_feeds_found", feeds: error.feeds });
    if (error instanceof SsrfBlockedError) return void res.status(400).json(blockedUrlBody(error));
    if (error instanceof FeedError) return void res.status(error.message === "not_subscribed" ? 404 : 400).json({ error: error.message });
    res.status(400).json({ error: "invalid_feed", message: error instanceof Error ? error.message : String(error) });
  }
});

resourcesRouter.post("/refresh", requireCapability("sync"), async (req, res) => {
  const subscriptions = listSubscriptionsForUser(req.user!.id);
  const { newItems, errors, deferred } = await pollFeeds(subscriptions);

  res.json({ refreshed: subscriptions.length, newItems, errors, deferred });
});

resourcesRouter.get("/subscriptions/:id/icon", imageLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const icon = canAccessFeed(req.user!.id, id) ? await loadFeedIcon(id) : null;
  if (!icon) return void res.status(404).json({ error: "not_found" });

  if (icon.hash) {
    res.setHeader("ETag", `"${icon.hash}"`);
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch === `"${icon.hash}"` || ifNoneMatch === icon.hash) {
      return void res.status(304).end();
    }
  }

  const v = typeof req.query.v === "string" ? req.query.v : "";
  if (v && v === icon.hash) {
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
  } else {
    res.setHeader("Cache-Control", "private, max-age=86400");
  }

  // SVG icons must never run scripts, even when opened directly.
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.type(icon.mime).send(icon.buffer);
});

resourcesRouter.get("/items/:id/icon", imageLimiter, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return void res.status(404).json({ error: "not_found" });

  const item = findItemForUser(req.user!.id, id);
  if (!item || !item.link) return void res.status(404).json({ error: "not_found" });

  const icon = await loadSiteIcon(item.link);
  if (!icon) return void res.status(404).json({ error: "not_found" });

  if (icon.hash) {
    res.setHeader("ETag", `"${icon.hash}"`);
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch === `"${icon.hash}"` || ifNoneMatch === icon.hash) {
      return void res.status(304).end();
    }
  }

  res.setHeader("Cache-Control", "private, max-age=86400");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.type(icon.mime).send(icon.buffer);
});

resourcesRouter.post("/discover", requireCapability("sync"), async (req, res) => {
  const parsed = z.object({ url: urlField }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  try {
    res.json({ feeds: await discoverFeeds(parsed.data.url) });
  } catch (error) {
    if (error instanceof SsrfBlockedError) return void res.status(400).json(blockedUrlBody(error));
    res.status(400).json({ error: "discovery_failed", message: error instanceof Error ? error.message : String(error) });
  }
});

resourcesRouter.get("/opml", (req, res) => {
  res.setHeader("Content-Type", "text/x-opml; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="feedkeeper-subscriptions.opml"');
  res.send(generateOpml(req.user!.id));
});

resourcesRouter.post("/opml", requireCapability("sync"), async (req, res) => {
  const xml = typeof req.body === "string" ? req.body : typeof req.body?.opml === "string" ? req.body.opml : "";
  if (!xml.trim()) return void res.status(400).json({ error: "missing_opml_content" });
  try {
    res.json(await importOpmlFeeds(req.user!.id, xml));
  } catch (error) {
    res.status(400).json({ error: "invalid_opml", message: error instanceof Error ? error.message : String(error) });
  }
});

// ---- Folders and muted keywords -----------------------------------------

const serializeFolder = (folder: ReturnType<typeof listFoldersForUser>[number]) => ({
  id: folder.id,
  name: folder.name,
  iconSymbol: folder.icon_symbol ?? null,
  subscriptionCount: folder.feed_count,
  unreadCount: folder.unread_count,
});

export const SF_SYMBOL_REGEX = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/i;

const sfSymbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(SF_SYMBOL_REGEX, "Invalid SF Symbol name")
  .transform((val) => val.toLowerCase());

const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  iconSymbol: sfSymbolSchema.nullable().optional(),
});

const patchFolderSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    iconSymbol: sfSymbolSchema.nullable().optional(),
  })
  .refine((data) => data.name !== undefined || data.iconSymbol !== undefined, {
    message: "Must provide name or iconSymbol",
  });

resourcesRouter.get("/folders", (req, res) => {
  res.json(listFoldersForUser(req.user!.id).map(serializeFolder));
});

resourcesRouter.post("/folders", (req, res) => {
  const parsed = createFolderSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  if (parsed.data.iconSymbol !== undefined && !hasUserCapability(req.user!.id, "sync")) {
    return void res.status(403).json(capabilityDenial(req.user!.id, "sync"));
  }
  const folder = createFolder(req.user!.id, parsed.data.name, parsed.data.iconSymbol);
  const detail = listFoldersForUser(req.user!.id).find((entry) => entry.id === folder.id)!;
  res.status(201).json(serializeFolder(detail));
});

resourcesRouter.patch("/folders/:id", (req, res) => {
  const id = Number(req.params.id);
  const parsed = patchFolderSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  if (parsed.data.iconSymbol !== undefined && !hasUserCapability(req.user!.id, "sync")) {
    return void res.status(403).json(capabilityDenial(req.user!.id, "sync"));
  }
  if (!findFolderById(req.user!.id, id)) return void res.status(404).json({ error: "folder_not_found" });
  try {
    updateFolder(req.user!.id, id, parsed.data);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE")) throw error;
    return void res.status(409).json({ error: "folder_name_taken" });
  }
  const folder = listFoldersForUser(req.user!.id).find((item) => item.id === id);
  if (!folder) return void res.status(404).json({ error: "folder_not_found" });
  res.json(serializeFolder(folder));
});

resourcesRouter.delete("/folders/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!findFolderById(req.user!.id, id)) return void res.status(404).json({ error: "folder_not_found" });
  deleteFolder(req.user!.id, id);
  res.status(204).end();
});

resourcesRouter.get("/muted-keywords", (req, res) => {
  res.json(listMutedKeywords(req.user!.id).map((keyword) => ({ id: keyword.id, keyword: keyword.keyword })));
});

resourcesRouter.post("/muted-keywords", (req, res) => {
  const parsed = z.object({ keyword: z.string().trim().min(1).max(100) }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const created = addMutedKeyword(req.user!.id, parsed.data.keyword);
  res.status(201).json({ id: created.id, keyword: created.keyword });
});

resourcesRouter.delete("/muted-keywords/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return invalid(res);
  removeMutedKeyword(req.user!.id, id);
  res.status(204).end();
});

// ---- Articles ------------------------------------------------------------

const dateInput = z.union([z.string().datetime({ offset: true }), z.string().date()]);
const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const itemsQuery = z.object({
  subscriptionId: z.coerce.number().int().positive().optional(),
  folderId: z.coerce.number().int().positive().optional(),
  unread: flag.optional(),
  saved: flag.optional(),
  q: z.string().max(200).optional(),
  since: dateInput.optional(),
  until: dateInput.optional(),
  after: z.string().max(256).optional(),
  before: z.string().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  include: z.enum(["content"]).optional(),
  images: z.enum(["original", "proxy"]).default("original"),
});

type Row = ReturnType<typeof listItemsForUser>[number];

/** Rows ready for a native client: images served by this server where it keeps copies. */
function prepare(rows: Row[], req: Request, images: "original" | "proxy", withContent = true): Row[] {
  const archived = withArchivedImages(rows, origin(req), API_BASE, withContent);
  return images === "proxy" ? withProxiedImages(archived, origin(req), API_BASE, withContent) : archived;
}

const searchQuery = z.object({
  q: z.string().trim().min(1).max(200),
  subscriptionId: z.coerce.number().int().positive().optional(),
  folderId: z.coerce.number().int().positive().optional(),
  unread: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  saved: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  include: z.enum(["content"]).optional(),
  images: z.enum(["original", "proxy"]).default("proxy"),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
  sort: z.enum(["relevance", "date"]).default("relevance"),
});

resourcesRouter.get("/search", requireCapability("search.fts"), async (req, res) => {
  const parsed = searchQuery.safeParse(req.query);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const query = parsed.data;
  const withContent = query.include === "content";
  const limit = withContent ? Math.min(query.limit, 50) : query.limit;

  const { items: rows, total } = searchItemsForUser(req.user!.id, {
    query: query.q,
    feedId: query.subscriptionId,
    folderId: query.folderId,
    unreadOnly: query.unread,
    bookmarkedOnly: query.saved,
    sort: query.sort,
    limit,
    offset: query.offset,
  });

  const progress = readingPositions(req.user!.id, rows.map((row) => row.id));
  const mediaProgress = mediaPositions(req.user!.id, rows.map((row) => row.id));
  const hasNotes = itemsWithNotes(req.user!.id, rows.map((row) => row.id));
  const prepared = prepare(rows, req, query.images, withContent);
  if (withContent && !(await warmReaderHtmlForResponse(prepared, res))) return;

  res.json({
    query: query.q,
    total,
    items: prepared.map((row) => serializeItem(row, progress, withContent, hasNotes.has(row.id), mediaProgress)),
  });
});

resourcesRouter.get("/items", async (req, res) => {
  const parsed = itemsQuery.safeParse(req.query);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const query = parsed.data;
  const withContent = query.include === "content";
  const limit = withContent ? Math.min(query.limit, 50) : query.limit;
  let rows: Row[];
  try {
    rows = listItemsForUser(req.user!.id, {
      feedId: query.subscriptionId,
      folderId: query.folderId,
      unreadOnly: query.unread,
      bookmarkedOnly: query.saved,
      search: query.q,
      publishedSince: query.since,
      publishedUntil: query.until,
      before: query.before ? decodeCursor(query.before) : undefined,
      after: query.after ? decodeCursor(query.after) : undefined,
      sortByAdded: true,
      limit: limit + 1,
    });
  } catch {
    return void res.status(400).json({ error: "invalid_cursor" });
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const progress = readingPositions(req.user!.id, page.map((row) => row.id));
  const mediaProgress = mediaPositions(req.user!.id, page.map((row) => row.id));
  const hasNotes = itemsWithNotes(req.user!.id, page.map((row) => row.id));
  const prepared = prepare(page, req, query.images, withContent);
  if (withContent && !(await warmReaderHtmlForResponse(prepared, res))) return;
  res.json({
    items: prepared.map((row) => serializeItem(row, progress, withContent, hasNotes.has(row.id), mediaProgress)),
    newestCursor: page[0] ? encodeCursor(page[0]) : null,
    nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]) : null,
  });
});

// Several articles with all their content in one request, for storing offline copies.
resourcesRouter.get("/items/bundle", async (req, res) => {
  const parsed = z.object({ ids: z.string().regex(/^\d+(,\d+){0,49}$/), images: z.enum(["original", "proxy"]).default("proxy") }).safeParse(req.query);
  if (!parsed.success) return invalid(res, "ids: up to 50 comma separated article ids");
  const ids = [...new Set(parsed.data.ids.split(",").map(Number))];
  const byId = new Map(findItemsForUser(req.user!.id, ids).map((row) => [row.id, row]));
  const rows = ids.map((id) => byId.get(id)).filter((row): row is NonNullable<typeof row> => Boolean(row));
  const progress = readingPositions(req.user!.id, rows.map((row) => row.id));
  const mediaProgress = mediaPositions(req.user!.id, rows.map((row) => row.id));
  const hasNotes = itemsWithNotes(req.user!.id, rows.map((row) => row.id));
  const prepared = prepare(rows, req, parsed.data.images, true);
  if (!(await warmReaderHtmlForResponse(prepared, res))) return;
  res.json({ items: prepared.map((row) => serializeItem(row, progress, true, hasNotes.has(row.id), mediaProgress)) });
});

// Explicit extraction side effect; read-only devices continue to consume the shared cache.
resourcesRouter.post("/items/prepare", requireCapability("fulltext"), async (req, res) => {
  const parsed = z.object({ ids: z.array(z.number().int().positive()).min(1).max(50) }).strict().safeParse(req.body);
  if (!parsed.success) return invalid(res);
  try {
    const queued = enqueueArticleContents(req.user!.id, parsed.data.ids);
    res.status(202).json({ queued });
  } catch (error) {
    const code = error instanceof Error ? error.message : "preparation_failed";
    res.status(code === "item_not_found" ? 404 : code === "capability_not_available" ? 403 : code === "queue_full" ? 503 : 500).json({ error: code });
  }
});

resourcesRouter.get("/items/:id", async (req, res) => {
  const parsed = z.object({ images: z.enum(["original", "proxy"]).default("original") }).safeParse(req.query);
  const row = parsed.success ? findItemForUser(req.user!.id, Number(req.params.id)) : undefined;
  if (!parsed.success) return invalid(res);
  if (!row) return void res.status(404).json({ error: "item_not_found" });
  const progress = readingPositions(req.user!.id, [row.id]);
  const mediaProgress = mediaPositions(req.user!.id, [row.id]);
  const hasNotes = itemsWithNotes(req.user!.id, [row.id]);
  const [prepared] = prepare([row], req, parsed.data.images);
  if (!(await warmReaderHtmlForResponse([prepared], res))) return;
  res.json(serializeItem(prepared, progress, true, hasNotes.has(row.id), mediaProgress));
});

resourcesRouter.get("/items/:id/chapters", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return invalid(res);
  const result = await loadItemChapters(req.user!.id, id);
  if (result.status === "not_found") return void res.status(404).json({ error: "item_not_found" });
  if (result.status === "unavailable") return void res.status(502).json({ error: "chapters_unavailable" });
  res.json({ chapters: result.chapters });
});

resourcesRouter.get("/items/:id/discussion", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return invalid(res);
  const result = await loadItemDiscussion(req.user!.id, id);
  if (result.status === "not_found") return void res.status(404).json({ error: "item_not_found" });
  if (result.status === "unsupported") return void res.status(404).json({ error: "discussion_not_supported" });
  if (result.status === "unavailable") return void res.status(502).json({ error: "discussion_unavailable" });
  res.json({ discussion: result.discussion });
});

const mediaPositionSchema = z.object({
  positionSeconds: z.number().min(0).max(864_000),
  durationSeconds: z.number().min(0).max(864_000).nullable().optional(),
  completed: z.boolean().optional(),
  updatedAt: z.string().datetime({ offset: true }).optional(),
});

resourcesRouter.put("/items/:id/media-position", requireCapability("sync"), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0 || !canAccessItem(req.user!.id, id)) {
    return void res.status(404).json({ error: "item_not_found" });
  }
  const parsed = mediaPositionSchema.safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const saved = upsertMediaPosition(req.user!.id, id, parsed.data);
  res.json({ itemId: id, ...saved });
});

resourcesRouter.post("/items/:id/full-text", requireCapability("fulltext"), async (req, res) => {
  const id = Number(req.params.id);
  const result = await loadFullText(req.user!.id, id, { force: req.query.force === "true" });
  if (!result.ok) {
    return void res.status(FULL_TEXT_STATUS[result.error]).json({ error: result.error, ...(result.error === "capability_not_available" ? { capability: "fulltext" } : {}), ...(result.message ? { message: result.message } : {}) });
  }
  const row = findItemForUser(req.user!.id, id);
  if (!row) return void res.status(404).json({ error: "item_not_found" });
  const mediaProgress = mediaPositions(req.user!.id, [id]);
  const hasNotes = itemsWithNotes(req.user!.id, [id]);
  const [prepared] = prepare([row], req, req.query.images === "proxy" ? "proxy" : "original");
  if (!(await warmReaderHtmlForResponse([prepared], res))) return;
  res.json(serializeItem(prepared, readingPositions(req.user!.id, [id]), true, hasNotes.has(id), mediaProgress));
});

const readAllSchema = z.object({ subscriptionId: z.number().int().positive().optional(), folderId: z.number().int().positive().optional() });

resourcesRouter.post("/items/read-all", requireCapability("sync"), (req, res) => {
  const parsed = readAllSchema.safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  res.json({ marked: markAllRead(req.user!.id, { feedId: parsed.data.subscriptionId, folderId: parsed.data.folderId }) });
});

// ---- Article Notes --------------------------------------------------------

const noteSchema = z.object({
  content: z.string().max(100_000),
  expectedRevision: z.number().int().nonnegative().optional(),
});

resourcesRouter.get("/items/:id/note", (req, res) => {
  const id = Number(req.params.id);
  if (!canAccessItem(req.user!.id, id)) return void res.status(404).json({ error: "item_not_found" });
  const note = findItemNote(req.user!.id, id);
  if (!note) return void res.status(404).json({ error: "note_not_found", current: noteConflictState(req.user!.id, id) });
  res.json({
    itemId: note.item_id,
    content: note.content,
    revision: note.revision,
    createdAt: note.created_at,
    updatedAt: note.updated_at,
  });
});

resourcesRouter.put("/items/:id/note", requireCapability("notes"), (req, res) => {
  const id = Number(req.params.id);
  if (!canAccessItem(req.user!.id, id)) return void res.status(404).json({ error: "item_not_found" });
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const result = setItemNote(req.user!.id, id, parsed.data.content, parsed.data.expectedRevision);
  if ("conflict" in result) {
    return void res.status(409).json({ error: "revision_conflict", current: result.conflict });
  }
  const n = result.note;
  res.json({
    itemId: n.item_id,
    content: n.content,
    revision: n.revision,
    createdAt: n.created_at,
    updatedAt: n.updated_at,
  });
});

resourcesRouter.delete("/items/:id/note", (req, res) => {
  const id = Number(req.params.id);
  if (!canAccessItem(req.user!.id, id)) return void res.status(404).json({ error: "item_not_found" });
  const parsed = z.object({ expectedRevision: z.number().int().nonnegative().optional() }).safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  const result = deleteItemNote(req.user!.id, id, parsed.data.expectedRevision);
  if ("conflict" in result) return void res.status(409).json({ error: "revision_conflict", current: result.conflict });
  res.status(204).end();
});

resourcesRouter.get("/items/:id/note.md", (req, res) => {
  const id = Number(req.params.id);
  if (!canAccessItem(req.user!.id, id)) return void res.status(404).json({ error: "item_not_found" });
  const note = findItemNote(req.user!.id, id);
  if (!note) return void res.status(404).json({ error: "note_not_found" });
  const item = findItemForUser(req.user!.id, id);
  const title = item?.title ?? `Article #${id}`;
  const url = item?.link ? `Source: ${item.link}\n\n` : "";
  const md = `# ${title}\n\n${url}${note.content}\n`;
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="note-${id}.md"`);
  res.send(md);
});

resourcesRouter.get("/notes/export", (req, res) => {
  const notes = listNotesForUser(req.user!.id);
  const sections = notes.map((note) => {
    const title = note.item_title ?? `Article #${note.item_id}`;
    const link = note.item_link ? `- Link: ${note.item_link}\n` : "";
    const feed = note.feed_title ? `- Feed: ${note.feed_title}\n` : "";
    const updated = `- Updated: ${note.updated_at}\n`;
    return `## ${title}\n${link}${feed}${updated}\n${note.content}`;
  });
  const md = `# FeedKeeper Notes\n\nExported: ${new Date().toISOString()}\nTotal notes: ${notes.length}\n\n---\n\n${sections.join("\n\n---\n\n")}\n`;
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="feedkeeper-notes.md"');
  res.send(md);
});

// ---- Curated Edition ("Deine Zeitung") ------------------------------------

/**
 * The picture a story shows in the newspaper: the feed's picture, else the first picture of the article's text.
 * Served next to `imageUrl`, which stays as it is for every other use, so all clients set the same issue.
 */
function layoutImages(rows: Row[], req: Request): Map<number, { url: string | null; focus: ImageFocus | null }> {
  const chosen = rows.map((row) => ({ ...row, image_url: row.image_url ?? itemImageUrls(row)[0] ?? null }));
  const prepared = prepare(chosen, req, req.query.images === "proxy" ? "proxy" : "original", false);
  const originals = new Map(chosen.map((row) => [row.id, row.image_url]));
  return new Map(prepared.map((row) => [row.id, { url: row.image_url ?? null, focus: imageFocus(originals.get(row.id)) }]));
}

function requestedLayoutVersion(req: Request): 1 | 2 {
  return req.query.layoutVersion === "2" ? 2 : 1;
}

function forClientLayout(edition: ServerEdition, version: 1 | 2): ServerEdition {
  if (version === 1 && edition.layout?.version === 2) {
    return { ...edition, layout: downgradeEditionLayoutToV1(edition.layout, edition.overview, edition.itemIds) };
  }
  return edition;
}

function editionResponse(req: Request, edition: ServerEdition) {
  const localized = forClientLayout(edition, requestedLayoutVersion(req));
  const byId = new Map(findItemsForUser(req.user!.id, localized.itemIds).map((row) => [row.id, row]));
  const rows = localized.itemIds
    .map((id) => byId.get(id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  const progress = readingPositions(req.user!.id, rows.map((r) => r.id));
  const mediaProgress = mediaPositions(req.user!.id, rows.map((r) => r.id));
  const hasNotes = itemsWithNotes(req.user!.id, rows.map((r) => r.id));
  const prepared = prepare(rows, req, req.query.images === "proxy" ? "proxy" : "original", false);
  const layoutImage = layoutImages(rows, req);
  return {
    ...localized,
    items: prepared.map((row) => ({
      ...serializeItem(row, progress, false, hasNotes.has(row.id), mediaProgress),
      readingMinutes: readingMinutesOf(row),
      layoutImageUrl: layoutImage.get(row.id)?.url ?? null,
      layoutImageFocus: layoutImage.get(row.id)?.focus ?? null,
    })),
  };
}

function nativeAction(res: import("express").Response, action: () => void) {
  res.setHeader("Cache-Control", "private, no-store");
  try { action(); } catch (error) {
    if (!(error instanceof NativeError)) throw error;
    res.status(error.status).json({ error: error.code, ...(error.current !== undefined ? { current: error.current } : {}) });
  }
}

resourcesRouter.get("/native-preferences", (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(getNativePreferences(req.user!.id));
});

resourcesRouter.patch("/native-preferences", requireCapability("sync"), (req, res) => {
  nativeAction(res, () => res.json(patchNativePreferences(req.user!.id, req.body)));
});

resourcesRouter.get("/edition", (req, res) => {
  nativeAction(res, () => {
    const edition = getEdition(req.user!.id);
    if (!edition) return void res.status(404).json({ error: "no_edition", current: getEditionState(req.user!.id) });
    res.json(editionResponse(req, edition));
  });
});

resourcesRouter.get("/edition/state", (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const state = getEditionState(req.user!.id);
  res.json(state.edition ? { ...state, edition: forClientLayout(state.edition, requestedLayoutVersion(req)) } : state);
});

resourcesRouter.get("/edition/archive", (req, res) => {
  const parsed = z.object({ days: z.coerce.number().int().min(1).max(30).default(7) }).safeParse(req.query);
  if (!parsed.success) return invalid(res);
  res.setHeader("Cache-Control", "private, no-store");
  const rawEntries = listEditionArchive(req.user!.id, parsed.data.days);
  const leadIds = [...new Set(rawEntries.map((entry) => entry.leadItemId).filter((id): id is number => id !== null))];
  const leadRows = leadIds.length ? findItemsForUser(req.user!.id, leadIds) : [];
  const leadMedia = leadRows.length ? layoutImages(leadRows, req) : new Map<number, { url: string | null; focus: ImageFocus | null }>();
  const editions = rawEntries.map(({ leadItemId, ...entry }) => ({
    ...entry,
    leadImageUrl: leadItemId !== null ? (leadMedia.get(leadItemId)?.url ?? null) : null,
    leadImageFocus: leadItemId !== null ? (leadMedia.get(leadItemId)?.focus ?? null) : null,
  }));
  res.json({ days: parsed.data.days, editions });
});

resourcesRouter.get("/edition/archive/:editionId", (req, res) => {
  const parsed = z.string().trim().min(1).max(100).safeParse(req.params.editionId);
  if (!parsed.success) return invalid(res);
  nativeAction(res, () => {
    const edition = getArchivedEdition(req.user!.id, parsed.data);
    if (!edition) return void res.status(404).json({ error: "edition_not_found" });
    res.json(editionResponse(req, edition));
  });
});

resourcesRouter.get("/edition/candidates", requireCapability("editions"), (req, res) => {
  const parsed = z.object({ limit: z.coerce.number().int().min(1).max(200).default(100) }).safeParse(req.query);
  if (!parsed.success) return invalid(res);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ preferences: getNativePreferences(req.user!.id), current: getEditionState(req.user!.id), candidates: editionCandidates(req.user!.id, new Date(), parsed.data.limit) });
});

// Older clients may still ensure an edition before reading. Keep that request read-only.
resourcesRouter.post("/edition/generate", requireCapability("editions"), (req, res) => {
  const parsed = ensureEditionSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  nativeAction(res, () => {
    const current = getEditionState(req.user!.id);
    if (parsed.data.expectedRevision !== undefined && parsed.data.expectedRevision !== current.revision) {
      throw new NativeError("revision_conflict", 409, current);
    }
    const edition = getEdition(req.user!.id);
    if (!edition) return void res.status(404).json({ error: "no_edition", current });
    res.json(editionResponse(req, edition));
  });
});

resourcesRouter.delete("/edition", (req, res) => {
  const parsed = z.object({ expectedRevision: z.number().int().min(0).optional(), requestId: z.uuid().optional() }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res);
  nativeAction(res, () => {
    dismissEdition(req.user!.id, parsed.data);
    res.status(204).end();
  });
});

resourcesRouter.get("/edition/feedback", (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const edition = getEdition(req.user!.id);
  const itemIds = edition ? edition.itemIds : undefined;
  res.json(getEditionFeedback(req.user!.id, itemIds));
});

const editionFeedbackSchema = z.object({
  itemId: z.number().int().positive(),
  vote: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
}).strict();

resourcesRouter.post("/edition/feedback", requireCapability("editions"), (req, res) => {
  const parsed = editionFeedbackSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  nativeAction(res, () => {
    const result = setEditionFeedback(req.user!.id, parsed.data.itemId, parsed.data.vote);
    res.json({ ok: true, ...result });
  });
});

resourcesRouter.delete("/edition/feedback", requireCapability("editions"), (req, res) => {
  nativeAction(res, () => {
    resetEditionFeedback(req.user!.id);
    res.status(204).end();
  });
});

// ---- Universal Inbox ("Save to FeedKeeper") -------------------------------

const httpUrlSchema = z.string().url().max(2000).refine(
  (value) => {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  },
  { message: "Only http:// and https:// URLs without credentials are allowed" },
);

const saveInboxSchema = z
  .object({
    url: httpUrlSchema.optional(),
    title: z.string().max(500).optional(),
    contentHtml: z.string().optional(),
    textContent: z.string().optional(),
    pageHtml: z.string().max(500_000).optional(),
    imageUrl: httpUrlSchema.optional(),
    description: z.string().max(2000).optional(),
    note: z.string().max(20000).optional(),
  })
  .refine((data) => Boolean(data.url || data.contentHtml || data.textContent), {
    message: "At least one of url, contentHtml, or textContent must be provided",
  });

resourcesRouter.post("/inbox", requireCapability("inbox"), async (req, res) => {
  const parsed = saveInboxSchema.safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res, parsed.error.flatten());

  try {
    const result = await saveToInbox(req.user!.id, parsed.data);
    const progress = readingPositions(req.user!.id, [result.itemId]);
    const mediaProgress = mediaPositions(req.user!.id, [result.itemId]);
    const prepared = prepare([result.item], req, "original");
    res.status(201).json(serializeItem(prepared[0], progress, true, result.hasNote, mediaProgress));
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return void res.status(400).json(blockedUrlBody(error));
    }
    throw error;
  }
});

resourcesRouter.delete("/inbox/:id", requireCapability("inbox"), (req, res) => {
  const id = Number(req.params.id);
  const deleted = deleteInboxItem(req.user!.id, id);
  if (!deleted) {
    return void res.status(404).json({ error: "item_not_found" });
  }
  res.status(204).end();
});

// ---- Images --------------------------------------------------------------

resourcesRouter.get("/items/:id/image", imageLimiter, async (req, res) => {
  const src = typeof req.query.src === "string" ? req.query.src : "";
  try {
    const image = await fetchItemImage(req.user!.id, Number(req.params.id), src);
    if (image === "forbidden") return void res.status(404).json({ error: "not_found" });
    if (image === "unsupported") return void res.status(415).json({ error: "unsupported_image" });
    sendArticleImage(req, res, image);
  } catch (error) {
    if (error instanceof ImageCacheBusyError) {
      res.setHeader("Retry-After", "1");
      res.status(503).json({ error: "image_busy" });
      return;
    }
    console.error("[image_proxy] Failed to fetch image for item %s (%s):", req.params.id, src, error instanceof Error ? error.message : error);
    res.status(502).json({ error: "image_unavailable" });
  }
});

resourcesRouter.get("/archive/images/:imageId", (req, res) => {
  const image = findArchivedImage(req.user!.id, Number(req.params.imageId));
  if (!image) return void res.status(404).json({ error: "not_found" });
  res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
  res.type(image.mime).sendFile(image.path, (error) => {
    if (error && !res.headersSent) res.status(404).json({ error: "not_found" });
  });
});
