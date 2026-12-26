import { requireCapability } from "../auth/capabilities.js";
import { Router } from "express";
import { z } from "zod";
import { requireSession } from "../auth/middleware.js";
import {
  listFoldersForUser,
  createFolder,
  updateFolder,
  deleteFolder,
  findFolderById,
  markAllRead,
} from "../feeds/repository.js";

export const foldersRouter = Router();
foldersRouter.use(requireSession);

const SF_SYMBOL_REGEX = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/i;

const sfSymbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(SF_SYMBOL_REGEX, "Invalid SF Symbol name")
  .transform((val) => val.toLowerCase());

const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  icon_symbol: sfSymbolSchema.nullable().optional(),
});

const patchFolderSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    icon_symbol: sfSymbolSchema.nullable().optional(),
  })
  .refine((data) => data.name !== undefined || data.icon_symbol !== undefined, {
    message: "Must provide name or icon_symbol",
  });

foldersRouter.get("/", (req, res) => {
  const folders = listFoldersForUser(req.user!.id);
  res.json({ folders });
});

foldersRouter.post("/", requireCapability("sync"), (req, res) => {
  const parsed = createFolderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input", details: parsed.error.flatten() });
    return;
  }

  const folder = createFolder(req.user!.id, parsed.data.name, parsed.data.icon_symbol);
  res.status(201).json(listFoldersForUser(req.user!.id).find((entry) => entry.id === folder.id));
});

foldersRouter.patch("/:folderId", (req, res) => {
  const folderId = Number(req.params.folderId);
  const existing = findFolderById(req.user!.id, folderId);
  if (!existing) {
    res.status(404).json({ error: "folder_not_found" });
    return;
  }

  const parsed = patchFolderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input", details: parsed.error.flatten() });
    return;
  }

  try {
    const updated = updateFolder(req.user!.id, folderId, {
      name: parsed.data.name,
      iconSymbol: parsed.data.icon_symbol,
    });
    res.json(updated);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE")) throw error;
    res.status(409).json({ error: "folder_name_taken" });
  }
});

foldersRouter.delete("/:folderId", (req, res) => {
  const folderId = Number(req.params.folderId);
  deleteFolder(req.user!.id, folderId);
  res.json({ success: true });
});

foldersRouter.post("/:folderId/read", requireCapability("sync"), (req, res) => {
  const folderId = Number(req.params.folderId);
  if (!Number.isInteger(folderId) || folderId <= 0) {
    res.status(400).json({ error: "invalid_folder_id" });
    return;
  }
  if (!findFolderById(req.user!.id, folderId)) {
    res.status(404).json({ error: "folder_not_found" });
    return;
  }
  const updatedCount = markAllRead(req.user!.id, { folderId });
  res.json({ read: updatedCount });
});
