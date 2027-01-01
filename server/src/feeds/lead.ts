import { createHash } from "node:crypto";
import { db } from "../db/index.js";
import { LEAD_VERSION, leadText } from "./contentNoise.js";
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
  if (item.lead_version === LEAD_VERSION) return item.content_lead || null;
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

let leadBackfillTimer: NodeJS.Timeout | undefined;
let leadBackfillStopped = false;

/** Works through the backlog in small steps so polling and requests are never held up for long. */
export function startLeadBackfill(): void {
  if (leadBackfillTimer) return;
  leadBackfillStopped = false;
  let total = 0;
  const step = () => {
    leadBackfillTimer = undefined;
    if (leadBackfillStopped) return;
    const started = Date.now();
    const handled = backfillLeads();
    const elapsed = Date.now() - started;
    total += handled;
    if (handled === BACKFILL_BATCH && !leadBackfillStopped) {
      const pauseMs = Math.min(5_000, Math.max(BACKFILL_PAUSE_MS, elapsed * 4));
      leadBackfillTimer = setTimeout(step, pauseMs);
      leadBackfillTimer.unref();
    } else if (total > 0) {
      console.log(`[db] derived the lead of ${total} stored items`);
    }
  };
  leadBackfillTimer = setTimeout(step, 1000);
  leadBackfillTimer.unref();
}

export function stopLeadBackfill(): void {
  leadBackfillStopped = true;
  if (leadBackfillTimer) {
    clearTimeout(leadBackfillTimer);
    leadBackfillTimer = undefined;
  }
}
