import { createHash } from "node:crypto";
import { db } from "../db/index.js";
import { LEAD_VERSION, leadText } from "./contentNoise.js";
import { prepareLeadsInWorker } from "./extractorPool.js";
import type { Item } from "./repository.js";
import { isEmptyGallery } from "./galleryContent.js";

type LeadSource = Pick<Item, "title" | "content_snippet" | "content_html" | "full_content_html">;
type StoredLead = LeadSource & Pick<Item, "content_lead" | "lead_version">;

const BACKFILL_BATCH = 10;
const BACKFILL_PAUSE_MS = 400;
const COMPUTED_LIMIT = 300;
const computed = new Map<string, string>();

export function computeLead(item: LeadSource): string {
  return leadText({ html: item.full_content_html || item.content_html, snippet: item.content_snippet, title: item.title });
}

/** Derive and store the lead of one item; call after its title, summary or content was written. */
export function refreshLead(itemId: number): void {
  const item = db.prepare<[number], LeadSource & Pick<Item, "link">>("SELECT title, link, content_snippet, content_html, full_content_html FROM items WHERE id = ?").get(itemId);
  if (!item) return;
  db.prepare("UPDATE items SET content_lead = ?, lead_version = ?, is_empty_gallery = ? WHERE id = ?")
    .run(computeLead(item), LEAD_VERSION, Number(isEmptyGallery(item)), itemId);
}

/** A changed feed summary/link can affect visibility while the lead still belongs to the retained full text. */
export function refreshGalleryClassification(itemId: number): void {
  const item = db.prepare<[number], Pick<Item, "link" | "content_snippet" | "content_html" | "full_content_html">>(
    "SELECT link, content_snippet, content_html, full_content_html FROM items WHERE id = ?").get(itemId);
  if (item) db.prepare("UPDATE items SET is_empty_gallery = ? WHERE id = ?").run(Number(isEmptyGallery(item)), itemId);
}

/**
 * The lead to serve: the stored one while its rules are current, otherwise derived on the spot, so an article is
 * never served without one just because the backfill has not reached it.
 */
export function leadOf(item: StoredLead): string | null {
  if (item.lead_version !== null) return item.content_lead || null;
  const key = createHash("sha1").update(item.title ?? "").update("\0").update(item.content_snippet ?? "").update("\0")
    .update(item.full_content_html || item.content_html || "").digest("base64");
  let lead = computed.get(key);
  if (lead === undefined) {
    lead = computeLead(item);
    if (computed.size >= COMPUTED_LIMIT) computed.delete(computed.keys().next().value as string);
    computed.set(key, lead);
  }
  return lead || null;
}

/** SQLite skips `idx_items_lead_version` for `<>`, so split into `<` and `>` to use MULTI-INDEX OR instead of a full scan. */
export const LEAD_BACKFILL_SELECT_SQL =
  "SELECT id, title, link, content_snippet, content_html, full_content_html FROM items WHERE lead_version IS NULL OR lead_version < ? OR lead_version > ? LIMIT ?";

/** Derive leads for items that have none or were derived by older rules; returns how many were handled. */
export function backfillLeads(limit = BACKFILL_BATCH): number {
  const rows = db.prepare<[number, number, number], LeadSource & Pick<Item, "link"> & { id: number }>(
    LEAD_BACKFILL_SELECT_SQL,
  ).all(LEAD_VERSION, LEAD_VERSION, limit);
  const update = db.prepare("UPDATE items SET content_lead = ?, lead_version = ?, is_empty_gallery = ? WHERE id = ?");
  db.transaction(() => { for (const row of rows) update.run(computeLead(row), LEAD_VERSION, Number(isEmptyGallery(row)), row.id); })();
  return rows.length;
}

/** Derive leads for outdated items in the worker pool and write them back without stalling the event loop. */
export async function backfillLeadsAsync(limit = BACKFILL_BATCH, signal?: AbortSignal): Promise<number> {
  const rows = db.prepare<[number, number, number], LeadSource & Pick<Item, "link"> & { id: number }>(
    LEAD_BACKFILL_SELECT_SQL,
  ).all(LEAD_VERSION, LEAD_VERSION, limit);
  if (rows.length === 0) return 0;
  const prepared = await prepareLeadsInWorker(
    rows.map((row) => ({
      title: row.title,
      link: row.link,
      contentSnippet: row.content_snippet,
      contentHtml: row.content_html,
      fullContentHtml: row.full_content_html,
    })),
    signal,
  );
  if (signal?.aborted || leadBackfillStopped) return 0;
  const update = db.prepare(
    "UPDATE items SET content_lead = ?, lead_version = ?, is_empty_gallery = ? WHERE id = ? AND (lead_version IS NULL OR lead_version != ?)",
  );
  db.transaction(() => {
    for (let i = 0; i < rows.length; i++) {
      const entry = prepared[i]!;
      update.run(entry.contentLead, entry.leadVersion, Number(entry.isEmptyGallery), rows[i]!.id, LEAD_VERSION);
    }
  })();
  return rows.length;
}

let leadBackfillTimer: NodeJS.Timeout | undefined;
let leadBackfillAbort: AbortController | undefined;
let leadBackfillStopped = false;

/** Works through the backlog in small worker-pool steps so polling and requests are never held up for long. */
export function startLeadBackfill(): void {
  if (leadBackfillTimer || leadBackfillAbort) return;
  leadBackfillStopped = false;
  const controller = new AbortController();
  leadBackfillAbort = controller;
  let total = 0;
  const step = async () => {
    leadBackfillTimer = undefined;
    if (leadBackfillStopped || controller.signal.aborted) return;
    const started = Date.now();
    let handled: number;
    try {
      handled = await backfillLeadsAsync(BACKFILL_BATCH, controller.signal);
    } catch {
      if (leadBackfillStopped || controller.signal.aborted) return;
      leadBackfillTimer = setTimeout(() => { void step(); }, 5_000);
      leadBackfillTimer.unref();
      return;
    }
    if (leadBackfillStopped || controller.signal.aborted) return;
    const elapsed = Date.now() - started;
    total += handled;
    if (handled === BACKFILL_BATCH && !leadBackfillStopped) {
      const pauseMs = Math.min(5_000, Math.max(BACKFILL_PAUSE_MS, elapsed * 2));
      leadBackfillTimer = setTimeout(() => { void step(); }, pauseMs);
      leadBackfillTimer.unref();
    } else {
      leadBackfillAbort = undefined;
      if (total > 0) console.log(`[db] derived the lead of ${total} stored items`);
    }
  };
  leadBackfillTimer = setTimeout(() => { void step(); }, 1000);
  leadBackfillTimer.unref();
}

export function stopLeadBackfill(): void {
  leadBackfillStopped = true;
  leadBackfillAbort?.abort();
  leadBackfillAbort = undefined;
  if (leadBackfillTimer) {
    clearTimeout(leadBackfillTimer);
    leadBackfillTimer = undefined;
  }
}
