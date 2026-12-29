import { Router } from "express";
import { z } from "zod";
import { requireSession } from "../auth/middleware.js";
import { deleteGrant, listGrantsForUser, updateGrantScope } from "../oauth/store.js";

/** Apps (ChatGPT, Claude, ...) that signed in through OAuth; the owner can disconnect them. */
export const oauthGrantsRouter = Router();
oauthGrantsRouter.use(requireSession);

oauthGrantsRouter.get("/", (req, res) => {
  res.json(listGrantsForUser(req.user!.id));
});

const updateScopeSchema = z.object({
  scope: z.enum(["read", "write"]),
});

oauthGrantsRouter.patch("/:grantId", (req, res) => {
  const grantId = Number(req.params.grantId);
  if (!Number.isInteger(grantId) || grantId <= 0) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const parsed = updateScopeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const updated = updateGrantScope(req.user!.id, grantId, parsed.data.scope);
  if (!updated) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json(updated);
});

oauthGrantsRouter.delete("/:grantId", (req, res) => {
  deleteGrant(req.user!.id, Number(req.params.grantId));
  res.status(204).end();
});
