import { z } from "zod";
import { NativeError } from "./requests.js";

/**
 * A presentation plan for an edition. It says what the issue's writer considers important and what belongs together,
 * never how a screen draws it: clients map the roles onto their own columns, sizes and type.
 *
 * Versioned and strict. A client that meets a block type it does not know sets that block's stories as plain ones.
 */
const itemId = z.number().int().positive();
/** A short label above a headline: a classification, not a statement. */
const kicker = z.string().trim().min(1).max(40)
  .refine((value) => !/[\r\n]/.test(value) && !/[.!?:;,]$/.test(value), "A kicker is one short phrase without closing punctuation");
const story = { itemId, kicker: kicker.optional() };

const block = z.discriminatedUnion("type", [
  /** The story of the day; only once and only first. */
  z.object({ type: z.literal("lead"), ...story }).strict(),
  /** One overview topic (1-based position in `overview`) with the stories it is about. */
  z.object({ type: z.literal("dossier"), topic: z.number().int().min(1).max(5), itemIds: z.array(itemId).min(1).max(4) }).strict(),
  /** A section header grouping the following stories by topic or folder (layout v2). */
  z.object({ type: z.literal("section"), title: z.string().trim().min(1).max(60) }).strict(),
  /** An asymmetric 2/3 + 1/3 spread: the first story leads, 1–2 others sit beside it (layout v2). */
  z.object({ type: z.literal("spread"), stories: z.array(z.object(story).strict()).min(2).max(3) }).strict(),
  z.object({ type: z.literal("feature"), ...story }).strict(),
  z.object({ type: z.literal("standard"), stories: z.array(z.object(story).strict()).min(1).max(3) }).strict(),
  z.object({ type: z.literal("briefs"), itemIds: z.array(itemId).min(2).max(8), title: z.string().trim().min(1).max(60).optional() }).strict(),
  z.object({ type: z.literal("photo"), itemId }).strict(),
  /** A statement of an article set large. The issuer vouches that the text is quoted from the article. */
  z.object({ type: z.literal("quote"), itemId, text: z.string().trim().min(1).max(160) }).strict(),
]);

export const editionLayoutSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  character: z.enum(["dominant", "calm", "briefing"]),
  blocks: z.array(block).min(1).max(40),
}).strict();
export type EditionLayout = z.infer<typeof editionLayoutSchema>;

function blockItemIds(block: EditionLayout["blocks"][number]): number[] {
  switch (block.type) {
    case "section": return [];
    case "standard":
    case "spread": return block.stories.map((entry) => entry.itemId);
    case "dossier":
    case "briefs": return block.itemIds;
    default: return [block.itemId];
  }
}

/**
 * Checks a well-formed plan against the issue it is published with: every story is in the issue and appears once,
 * the lead stands first, and every topic exists and has one dossier at most.
 */
export function checkEditionLayout(layout: EditionLayout, itemIds: number[], topicCount: number): void {
  const allowed = new Set(itemIds);
  const used = new Set<number>();
  const topics = new Set<number>();
  layout.blocks.forEach((block, index) => {
    if (block.type === "lead" && index !== 0) throw new NativeError("invalid_layout");
    if (block.type === "dossier") {
      if (block.topic > topicCount) throw new NativeError("invalid_layout_reference");
      if (topics.has(block.topic)) throw new NativeError("invalid_layout");
      topics.add(block.topic);
    }
    for (const id of blockItemIds(block)) {
      if (!allowed.has(id)) throw new NativeError("invalid_layout_reference");
      if (used.has(id)) throw new NativeError("invalid_layout");
      used.add(id);
    }
  });
}

/**
 * Downgrades a v2 presentation plan deterministically to v1 for older clients that do not understand `section` or
 * `spread` blocks and only render `overview` entries through `dossier` blocks.
 */
export function downgradeEditionLayoutToV1(
  layout: EditionLayout,
  overview: { segments: { itemId?: number }[] }[] | null,
  itemIds: number[],
): EditionLayout {
  if (layout.version === 1) return layout;

  const allowed = new Set(itemIds);
  const leadId = layout.blocks[0]?.type === "lead" ? layout.blocks[0].itemId : null;
  const existingTopics = new Set<number>();
  const claimed = new Set<number>();
  if (leadId !== null) claimed.add(leadId);

  for (const entry of layout.blocks) {
    if (entry.type === "dossier") {
      existingTopics.add(entry.topic);
      for (const id of entry.itemIds) claimed.add(id);
    }
  }

  // Overview topics without a dossier in v2 are re-wrapped as v1 dossier blocks at their first member's position.
  const dossiersByFirst = new Map<number, { topic: number; itemIds: number[] }>();
  const rewrapped = new Set<number>();
  (overview ?? []).slice(0, 5).forEach((topic, index) => {
    const topicNumber = index + 1;
    if (existingTopics.has(topicNumber)) return;
    const linked = new Set(topic.segments.flatMap((segment) => (segment.itemId === undefined ? [] : [segment.itemId])));
    const members = itemIds.filter((id) => linked.has(id) && allowed.has(id) && !claimed.has(id)).slice(0, 4);
    if (!members.length) return;
    for (const id of members) {
      claimed.add(id);
      rewrapped.add(id);
    }
    dossiersByFirst.set(members[0], { topic: topicNumber, itemIds: members });
  });

  const out: EditionLayout["blocks"] = [];
  const pushItemBlock = (entry: EditionLayout["blocks"][number]) => {
    if (entry.type === "section") return;
    if (entry.type === "dossier") {
      out.push(entry);
      return;
    }
    if (entry.type === "lead") {
      out.push(entry);
      return;
    }
    if (entry.type === "spread" || entry.type === "standard") {
      const kept: EditionLayout["blocks"][number] & { type: "standard" } = { type: "standard", stories: [] };
      const flushKept = () => {
        if (kept.stories.length) {
          out.push({ type: "standard", stories: kept.stories.splice(0) });
        }
      };
      for (const s of entry.stories) {
        const d = dossiersByFirst.get(s.itemId);
        if (d) {
          flushKept();
          out.push({ type: "dossier", topic: d.topic, itemIds: d.itemIds });
        } else if (!rewrapped.has(s.itemId)) {
          kept.stories.push(s);
        }
      }
      flushKept();
      return;
    }
    if (entry.type === "briefs") {
      const kept: number[] = [];
      const flushKept = () => {
        if (kept.length >= 2) out.push({ type: "briefs", itemIds: kept.splice(0), ...(entry.title ? { title: entry.title } : {}) });
        else if (kept.length === 1) out.push({ type: "standard", stories: [{ itemId: kept.pop()! }] });
      };
      for (const id of entry.itemIds) {
        const d = dossiersByFirst.get(id);
        if (d) {
          flushKept();
          out.push({ type: "dossier", topic: d.topic, itemIds: d.itemIds });
        } else if (!rewrapped.has(id)) {
          kept.push(id);
        }
      }
      flushKept();
      return;
    }
    const id = entry.itemId;
    const d = dossiersByFirst.get(id);
    if (d) out.push({ type: "dossier", topic: d.topic, itemIds: d.itemIds });
    else if (!rewrapped.has(id)) out.push(entry);
  };

  for (const entry of layout.blocks) pushItemBlock(entry);

  // Respect v1's 24-block limit by repacking consecutive standard blocks into 3s and briefs into 8s.
  let merged = out;
  if (merged.length > 24) {
    const compacted: EditionLayout["blocks"] = [];
    for (let i = 0; i < merged.length; ) {
      const entry = merged[i];
      if (entry.type === "standard") {
        const stories: { itemId: number; kicker?: string }[] = [];
        while (i < merged.length && merged[i].type === "standard") {
          stories.push(...(merged[i] as EditionLayout["blocks"][number] & { type: "standard" }).stories);
          i += 1;
        }
        for (let offset = 0; offset < stories.length; offset += 3) {
          compacted.push({ type: "standard", stories: stories.slice(offset, offset + 3) });
        }
        continue;
      }
      if (entry.type === "briefs") {
        const ids: number[] = [];
        const title = entry.title;
        while (i < merged.length && merged[i].type === "briefs") {
          ids.push(...(merged[i] as EditionLayout["blocks"][number] & { type: "briefs" }).itemIds);
          i += 1;
        }
        for (let offset = 0; offset < ids.length; offset += 8) {
          const slice = ids.slice(offset, offset + 8);
          if (slice.length >= 2) compacted.push({ type: "briefs", itemIds: slice, ...(title ? { title } : {}) });
          else compacted.push({ type: "standard", stories: [{ itemId: slice[0] }] });
        }
        continue;
      }
      compacted.push(entry);
      i += 1;
    }
    merged = compacted.slice(0, 24);
  }

  return { version: 1, character: layout.character, blocks: merged };
}
