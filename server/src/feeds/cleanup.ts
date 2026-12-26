import { existsSync, statSync } from "node:fs";
import cron from "node-cron";
import { db } from "../db/index.js";
import { config } from "../config.js";
import { PROTECTED_CURATED_ITEM_IDS_SQL, removeUnusedFeeds } from "./repository.js";
import { pruneArchive } from "./archive.js";
import { pruneChangeLog } from "../sync/changeLog.js";

export interface RetentionSettings {
  retentionReadDays: number;
  retentionMaxDays: number;
  retentionMaxItemsPerFeed: number;
  retentionMinItemsPerFeed: number;
  autoCleanupEnabled: boolean;
}

export interface DatabaseStats {
  totalItems: number;
  readItems: number;
  feedsCount: number;
  oldestItemDate: string | null;
  databaseSizeBytes: number;
}

export interface CleanupResult {
  deletedReadItems: number;
  deletedOldItems: number;
  deletedPerFeedExcess: number;
  totalDeleted: number;
  sizeBefore: number;
  sizeAfter: number;
}

export function getDatabaseFileSizeBytes(): number {
  let size = 0;
  for (const path of [config.databasePath, `${config.databasePath}-wal`, `${config.databasePath}-shm`]) {
    if (existsSync(path)) {
      try {
        size += statSync(path).size;
      } catch {
        // ignore if concurrently removed
      }
    }
  }
  return size;
}

export function getDatabaseStats(): DatabaseStats {
  const totalItemsRow = db.prepare("SELECT COUNT(*) AS count FROM items").get() as { count: number };
  const readItemsRow = db.prepare("SELECT COUNT(DISTINCT item_id) AS count FROM item_reads").get() as { count: number };
  const feedsRow = db.prepare("SELECT COUNT(*) AS count FROM feeds").get() as { count: number };
  const oldestRow = db.prepare("SELECT MIN(COALESCE(published_at, created_at)) AS oldest FROM items").get() as { oldest: string | null };

  return {
    totalItems: totalItemsRow.count,
    readItems: readItemsRow.count,
    feedsCount: feedsRow.count,
    oldestItemDate: oldestRow.oldest,
    databaseSizeBytes: getDatabaseFileSizeBytes(),
  };
}

export function getRetentionSettings(): RetentionSettings {
  try {
    const rows = db.prepare<[], { key: string; value: string }>("SELECT key, value FROM system_settings").all();
    const map = new Map(rows.map((r) => [r.key, r.value]));

    return {
      retentionReadDays: Number(map.get("retention_read_days") ?? config.retentionReadDays),
      retentionMaxDays: Number(map.get("retention_max_days") ?? config.retentionMaxDays),
      retentionMaxItemsPerFeed: Number(map.get("retention_max_items_per_feed") ?? config.retentionMaxItemsPerFeed),
      retentionMinItemsPerFeed: Number(map.get("retention_min_items_per_feed") ?? config.retentionMinItemsPerFeed),
      autoCleanupEnabled: (map.get("auto_cleanup_enabled") ?? String(config.autoCleanupEnabled)) === "true",
    };
  } catch {
    return {
      retentionReadDays: config.retentionReadDays,
      retentionMaxDays: config.retentionMaxDays,
      retentionMaxItemsPerFeed: config.retentionMaxItemsPerFeed,
      retentionMinItemsPerFeed: config.retentionMinItemsPerFeed,
      autoCleanupEnabled: config.autoCleanupEnabled,
    };
  }
}

export function updateRetentionSettings(settings: Partial<RetentionSettings>): RetentionSettings {
  const updateStmt = db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );

  const apply = db.transaction(() => {
    if (settings.retentionReadDays !== undefined) {
      updateStmt.run("retention_read_days", String(Math.max(0, settings.retentionReadDays)));
    }
    if (settings.retentionMaxDays !== undefined) {
      updateStmt.run("retention_max_days", String(Math.max(0, settings.retentionMaxDays)));
    }
    if (settings.retentionMaxItemsPerFeed !== undefined) {
      updateStmt.run("retention_max_items_per_feed", String(Math.max(0, settings.retentionMaxItemsPerFeed)));
    }
    if (settings.retentionMinItemsPerFeed !== undefined) {
      updateStmt.run("retention_min_items_per_feed", String(Math.max(0, settings.retentionMinItemsPerFeed)));
    }
    if (settings.autoCleanupEnabled !== undefined) {
      updateStmt.run("auto_cleanup_enabled", String(settings.autoCleanupEnabled));
    }
  });

  apply();
  return getRetentionSettings();
}

/** Feeds poll at most weekly, so an article a feed still lists refreshes its tombstone long before this. */
const TOMBSTONE_RETENTION_DAYS = 90;
const CLEANUP_BATCH_SIZE = 250;
const FULL_VACUUM_MAX_DB_BYTES = 64 * 1024 * 1024;
const INCREMENTAL_VACUUM_PAGES = 4096;
const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));
let scheduledCleanupRunning = false;

const RETIRE_PROTECTION_SQL = `id NOT IN (SELECT item_id FROM item_bookmarks)
  AND id NOT IN (SELECT item_id FROM item_notes)
  AND feed_id NOT IN (SELECT id FROM feeds WHERE is_system_inbox = 1)
  AND id NOT IN (${PROTECTED_CURATED_ITEM_IDS_SQL})`;

const RETIRE_ALL_READ_SQL = `id IN (SELECT item_id FROM item_reads)
  AND NOT EXISTS (
    SELECT 1 FROM subscriptions s
    WHERE s.feed_id = items.feed_id
      AND NOT EXISTS (SELECT 1 FROM item_reads r WHERE r.item_id = items.id AND r.user_id = s.user_id)
  )`;

function selectRetireIds(where: string, params: unknown[]): number[] {
  return (db.prepare(`SELECT id FROM items WHERE ${where}`).all(...params) as { id: number }[]).map((row) => row.id);
}

function retireIdBatch(ids: number[], requireAllRead: boolean): number {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => "?").join(", ");
  // Re-verify protection predicates inside the transaction so items saved, annotated, curated,
  // or marked unread while `retireItemsAsync` yielded between batches are never deleted.
  const guardWhere = `id IN (${placeholders}) AND ${RETIRE_PROTECTION_SQL}${requireAllRead ? ` AND ${RETIRE_ALL_READ_SQL}` : ""}`;
  return db.transaction(() => {
    const stillEligible = (db.prepare(`SELECT id FROM items WHERE ${guardWhere}`).all(...ids) as { id: number }[]).map((row) => row.id);
    if (!stillEligible.length) return 0;
    const eligiblePlaceholders = stillEligible.map(() => "?").join(", ");
    db.prepare(
      `INSERT INTO item_tombstones (feed_id, guid)
       SELECT feed_id, guid FROM items WHERE id IN (${eligiblePlaceholders})
       ON CONFLICT (feed_id, guid) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
    ).run(...stillEligible);
    return db.prepare(`DELETE FROM items WHERE id IN (${eligiblePlaceholders})`).run(...stillEligible).changes;
  })();
}

/**
 * Deletes the matching articles and remembers them per feed. Retention cannot remove an article from the publisher's feed,
 * so without the tombstone the next poll would add it again as a new, unread article.
 */
function retireItems(where: string, requireAllRead: boolean, ...params: unknown[]): number {
  const ids = selectRetireIds(where, params);
  let deleted = 0;
  for (let i = 0; i < ids.length; i += CLEANUP_BATCH_SIZE) {
    deleted += retireIdBatch(ids.slice(i, i + CLEANUP_BATCH_SIZE), requireAllRead);
  }
  return deleted;
}

async function retireItemsAsync(where: string, requireAllRead: boolean, ...params: unknown[]): Promise<number> {
  const ids = selectRetireIds(where, params);
  let deleted = 0;
  for (let i = 0; i < ids.length; i += CLEANUP_BATCH_SIZE) {
    deleted += retireIdBatch(ids.slice(i, i + CLEANUP_BATCH_SIZE), requireAllRead);
    if (i + CLEANUP_BATCH_SIZE < ids.length) await yieldEventLoop();
  }
  return deleted;
}

/** Forgets articles their feed has stopped listing; those cannot come back. */
function pruneItemTombstones(): void {
  db.prepare("DELETE FROM item_tombstones WHERE last_seen_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)").run(`-${TOMBSTONE_RETENTION_DAYS} days`);
}

interface RetentionQueries {
  readWhere: string;
  readParams: unknown[];
  maxAgeWhere: string;
  maxAgeParams: unknown[];
  perFeedWhere: string;
  perFeedParams: unknown[];
}

function buildRetentionQueries(settings: RetentionSettings): RetentionQueries {
  const minKeep = settings.retentionMinItemsPerFeed > 0 ? settings.retentionMinItemsPerFeed : null;
  const minKeepClause = (idCol: string) =>
    minKeep !== null
      ? `AND ${idCol} NOT IN (
           SELECT id FROM (
             SELECT id, ROW_NUMBER() OVER (
               PARTITION BY feed_id
               ORDER BY COALESCE(julianday(published_at), julianday(created_at)) DESC, id DESC
             ) AS rn
             FROM items
           )
           WHERE rn <= ?
         )`
      : "";
  const minKeepParams = minKeep !== null ? [minKeep] : [];

  return {
    readWhere: `id IN (
       SELECT i.id
       FROM items i
       WHERE i.id NOT IN (SELECT item_id FROM item_bookmarks)
         AND i.id NOT IN (SELECT item_id FROM item_notes)
         AND i.feed_id NOT IN (SELECT id FROM feeds WHERE is_system_inbox = 1)
         AND i.id NOT IN (${PROTECTED_CURATED_ITEM_IDS_SQL})
         AND i.id IN (SELECT item_id FROM item_reads)
         AND NOT EXISTS (
           SELECT 1 FROM subscriptions s
           WHERE s.feed_id = i.feed_id
             AND NOT EXISTS (SELECT 1 FROM item_reads r WHERE r.item_id = i.id AND r.user_id = s.user_id)
         )
         AND COALESCE(julianday(i.published_at), julianday(i.created_at)) <= julianday('now', '-' || ? || ' days')
         ${minKeepClause("i.id")}
     )`,
    readParams: [settings.retentionReadDays, ...minKeepParams],
    maxAgeWhere: `${RETIRE_PROTECTION_SQL}
       AND COALESCE(julianday(published_at), julianday(created_at)) <= julianday('now', '-' || ? || ' days')
       ${minKeepClause("id")}`,
    maxAgeParams: [settings.retentionMaxDays, ...minKeepParams],
    perFeedWhere: `${RETIRE_PROTECTION_SQL}
       AND id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (
             PARTITION BY feed_id
             ORDER BY COALESCE(julianday(published_at), julianday(created_at)) DESC, id DESC
           ) as rn
           FROM items
         )
         WHERE rn > ?
       )`,
    perFeedParams: [settings.retentionMaxItemsPerFeed],
  };
}

function compactDatabase(totalDeleted: number, sizeBefore: number, allowFullVacuum: boolean): void {
  // Optimize query planning; avoid blocking the event loop with a full VACUUM on large databases.
  db.exec("PRAGMA optimize;");
  try {
    const autoVacuum = (db.pragma("auto_vacuum", { simple: true }) as number) ?? 0;
    if (autoVacuum === 2) {
      const freelist = (db.pragma("freelist_count", { simple: true }) as number) ?? 0;
      if (freelist > 0) {
        db.pragma(`incremental_vacuum(${INCREMENTAL_VACUUM_PAGES})`);
      }
    } else if (totalDeleted > 0 && allowFullVacuum && sizeBefore <= FULL_VACUUM_MAX_DB_BYTES) {
      const freelist = (db.pragma("freelist_count", { simple: true }) as number) ?? 0;
      if (freelist > 500) {
        db.exec("VACUUM;");
      }
    }
  } catch (err) {
    console.warn("[cleanup] VACUUM skipped or could not run:", err);
  }
  try {
    db.pragma("wal_checkpoint(PASSIVE)");
  } catch {
    // Best-effort passive WAL checkpoint.
  }
}

export function runCleanup(custom?: Partial<RetentionSettings>): CleanupResult {
  const settings = {
    ...getRetentionSettings(),
    ...custom,
  };

  const sizeBefore = getDatabaseFileSizeBytes();
  const queries = buildRetentionQueries(settings);
  let deletedReadItems = 0;
  let deletedOldItems = 0;
  let deletedPerFeedExcess = 0;

  if (settings.retentionReadDays > 0) {
    deletedReadItems = retireItems(queries.readWhere, true, ...queries.readParams);
  }
  if (settings.retentionMaxDays > 0) {
    deletedOldItems = retireItems(queries.maxAgeWhere, false, ...queries.maxAgeParams);
  }
  if (settings.retentionMaxItemsPerFeed > 0) {
    deletedPerFeedExcess = retireItems(queries.perFeedWhere, false, ...queries.perFeedParams);
  }

  pruneItemTombstones();
  // Feeds kept only for saved articles go once nothing of them is saved anymore.
  removeUnusedFeeds();
  pruneArchive();
  pruneChangeLog();

  const totalDeleted = deletedReadItems + deletedOldItems + deletedPerFeedExcess;
  compactDatabase(totalDeleted, sizeBefore, true);

  const sizeAfter = getDatabaseFileSizeBytes();

  return {
    deletedReadItems,
    deletedOldItems,
    deletedPerFeedExcess,
    totalDeleted,
    sizeBefore,
    sizeAfter,
  };
}

/** Yields between batches and maintenance steps so scheduled runs keep HTTP health checks responsive. */
export async function runCleanupAsync(custom?: Partial<RetentionSettings>): Promise<CleanupResult> {
  const settings = {
    ...getRetentionSettings(),
    ...custom,
  };

  const sizeBefore = getDatabaseFileSizeBytes();
  const queries = buildRetentionQueries(settings);
  let deletedReadItems = 0;
  let deletedOldItems = 0;
  let deletedPerFeedExcess = 0;

  if (settings.retentionReadDays > 0) {
    deletedReadItems = await retireItemsAsync(queries.readWhere, true, ...queries.readParams);
    await yieldEventLoop();
  }
  if (settings.retentionMaxDays > 0) {
    deletedOldItems = await retireItemsAsync(queries.maxAgeWhere, false, ...queries.maxAgeParams);
    await yieldEventLoop();
  }
  if (settings.retentionMaxItemsPerFeed > 0) {
    deletedPerFeedExcess = await retireItemsAsync(queries.perFeedWhere, false, ...queries.perFeedParams);
    await yieldEventLoop();
  }

  pruneItemTombstones();
  await yieldEventLoop();
  removeUnusedFeeds();
  await yieldEventLoop();
  pruneArchive();
  await yieldEventLoop();
  pruneChangeLog();
  await yieldEventLoop();

  const totalDeleted = deletedReadItems + deletedOldItems + deletedPerFeedExcess;
  compactDatabase(totalDeleted, sizeBefore, false);

  const sizeAfter = getDatabaseFileSizeBytes();

  return {
    deletedReadItems,
    deletedOldItems,
    deletedPerFeedExcess,
    totalDeleted,
    sizeBefore,
    sizeAfter,
  };
}

let cleanupTask: ReturnType<typeof cron.schedule> | undefined;

export function startCleanupScheduler(): void {
  if (cleanupTask) return;
  // Run daily at 03:00 AM server time
  cleanupTask = cron.schedule("0 3 * * *", () => {
    if (scheduledCleanupRunning) return;
    const settings = getRetentionSettings();
    if (!settings.autoCleanupEnabled) {
      return;
    }

    scheduledCleanupRunning = true;
    void (async () => {
      try {
        console.log("[cleanup] running daily automated housekeeping...");
        const result = await runCleanupAsync(settings);
        console.log(
          `[cleanup] automated housekeeping complete: ${result.totalDeleted} items deleted (read: ${result.deletedReadItems}, max age: ${result.deletedOldItems}, feed cap: ${result.deletedPerFeedExcess}). Database size: ${(result.sizeBefore / 1024 / 1024).toFixed(2)} MB -> ${(result.sizeAfter / 1024 / 1024).toFixed(2)} MB`,
        );
      } catch (err) {
        console.error("[cleanup] error during automated housekeeping:", err);
      } finally {
        scheduledCleanupRunning = false;
      }
    })();
  });
}

export function stopCleanupScheduler(): void {
  cleanupTask?.stop();
  cleanupTask = undefined;
}
