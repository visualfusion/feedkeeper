import { Router } from "express";
import { z } from "zod";
import { requireSession } from "../auth/middleware.js";
import { createPersonalAccessToken, deleteToken, listTokensForUser, updateTokenScope } from "../auth/tokens.js";

export const tokensRouter = Router();
tokensRouter.use(requireSession);

tokensRouter.get("/", (req, res) => {
  res.json(listTokensForUser(req.user!.id));
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  scope: z.enum(["read", "write"]).default("read"),
});

tokensRouter.post("/", (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  // The plaintext token is only ever returned here, right after creation.
  const { id, token } = createPersonalAccessToken(req.user!.id, parsed.data.name, parsed.data.scope);
  res.status(201).json({ id, token });
});

const updateScopeSchema = z.object({
  scope: z.enum(["read", "write"]),
});

tokensRouter.patch("/:tokenId", (req, res) => {
  const tokenId = Number(req.params.tokenId);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const parsed = updateScopeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const updated = updateTokenScope(req.user!.id, tokenId, parsed.data.scope);
  if (!updated) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json(updated);
});

tokensRouter.delete("/:tokenId", (req, res) => {
  deleteToken(req.user!.id, Number(req.params.tokenId));
  res.status(204).end();
});
