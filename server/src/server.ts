import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { securityHeaderOptions } from "./securityHeaders.js";
import cors from "cors";
import cookieSession from "cookie-session";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import { clientAddressFromHeader } from "./clientAddress.js";
import { runMigrations } from "./db/index.js";
import { apiRouter } from "./api/index.js";
import { mcpRouter } from "./mcp/http.js";
import { oauthAuthorizeRouter, oauthPublicRouter } from "./oauth/routes.js";
import { websubPublicRouter } from "./feeds/websub.js";
import { startFullTextScheduler } from "./feeds/fullTextQueue.js";
import { installPollingShutdown, startPollingScheduler } from "./feeds/poller.js";
import { startCleanupScheduler } from "./feeds/cleanup.js";
import { repairEncodedText } from "./feeds/repository.js";
import { pruneArchive, scheduleMissingArchives } from "./feeds/archive.js";
import { startNativeRequestCleanup } from "./native/requests.js";
import { startLeadBackfill } from "./feeds/lead.js";
import { purgeBlockedFeeds } from "./feeds/blockedFeeds.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIST = join(__dirname, "../../web/dist");

runMigrations();
const repairedItems = repairEncodedText();
if (repairedItems > 0) console.log(`[db] decoded HTML entities in ${repairedItems} stored items`);
const blockedFeeds = purgeBlockedFeeds();
if (blockedFeeds.feeds > 0) console.log(`[feeds] ${blockedFeeds.feeds} feeds are on the block list; removed ${blockedFeeds.items} of their articles`);
startLeadBackfill();
pruneArchive();
const pendingArchives = scheduleMissingArchives();
if (pendingArchives > 0) console.log(`[archive] archiving ${pendingArchives} saved articles in the background`);
startPollingScheduler();
startFullTextScheduler();
startCleanupScheduler();
startNativeRequestCleanup();

const app = express();

// Express validates the addresses here, so a mistyped TRUST_PROXY list stops the server at startup.
if (config.trustProxy !== false) {
  app.set("trust proxy", config.trustProxy);
}
if (config.clientIpHeader && !Array.isArray(config.trustProxy)) {
  console.warn("[config] CLIENT_IP_HEADER is ignored: it needs TRUST_PROXY to list the trusted proxies");
}
// Before every rate limiter, so limits count the CDN's client rather than its edge.
app.use(clientAddressFromHeader(config.clientIpHeader, config.trustProxy));

app.use(helmet(securityHeaderOptions(config.publicUrl)));
// Send X-Robots-Tag to ensure all HTTP endpoints disallow indexing even outside HTML
app.use((_req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  next();
});
// Connector backends and browser tools call these without our cookies, so they sit before the same-origin CORS rule.
app.use(oauthPublicRouter);
app.use("/websub", websubPublicRouter);
// Bearer-only MCP endpoint manages its own open CORS and JSON parser before the same-origin cookie rule.
app.use("/mcp", mcpRouter);
app.use(
  cors({
    origin: config.publicUrl,
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.text({ type: ["application/xml", "text/xml", "text/x-opml", "application/opml+xml", "text/plain"], limit: "5mb" }));
app.use(
  cookieSession({
    name: "feedkeeper.sid",
    secret: config.sessionSecret,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
    secure: config.publicUrl.startsWith("https://"),
  }),
);

// CSRF defense for cookie-authenticated mutating requests:
// Bearer-token requests (native apps, MCP, API clients) are immune to browser cross-site forgery.
app.use((req: Request, res: Response, next: NextFunction): void => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (req.headers.authorization) return next();
  const site = req.headers["sec-fetch-site"];
  if (site === "cross-site") {
    res.status(403).json({ error: "csrf_forbidden" });
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      const publicOrigin = new URL(config.publicUrl).origin;
      if (new URL(origin).origin !== publicOrigin) {
        res.status(403).json({ error: "csrf_forbidden" });
        return;
      }
    } catch {
      res.status(403).json({ error: "csrf_forbidden" });
      return;
    }
  }
  next();
});

// Generic API rate limit as defense in depth on top of the stricter
// per-route limiter on /api/auth/login.
app.use(
  "/api",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    // Lists load many article images and feed icons at once; those routes have their own, higher limit.
    skip: (req) => /^\/(v1\/)?(items\/\d+\/(image|icon)|feeds\/\d+\/icon|subscriptions\/\d+\/icon|archive\/images\/\d+)$/.test(req.path),
  }),
);

app.use("/api", apiRouter);
app.use("/api", (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const status = typeof (err as { status?: unknown })?.status === "number"
    ? (err as { status: number }).status
    : typeof (err as { statusCode?: unknown })?.statusCode === "number"
      ? (err as { statusCode: number }).statusCode
      : 500;
  if (status === 413) {
    res.status(413).json({ error: "payload_too_large" });
    return;
  }
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: "invalid_request" });
    return;
  }
  console.error(JSON.stringify({ event: "api_unhandled_error", message: err instanceof Error ? err.message : String(err) }));
  res.status(500).json({ error: "internal_error" });
});
app.use(oauthAuthorizeRouter);

if (existsSync(WEB_DIST)) {
  app.use(
    express.static(WEB_DIST, {
      setHeaders(res, filePath) {
        // Hashed build files never change; the service worker must always be re-checked.
        if (filePath.includes(`${sep}assets${sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        if (filePath.endsWith(`${sep}sw.js`)) res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );
  app.get(/(.*)/, (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/mcp") || req.path.startsWith("/oauth") || req.path.startsWith("/.well-known")) return next();
    res.sendFile(join(WEB_DIST, "index.html"));
  });
}

const server = app.listen(config.port, () => {
  console.log(`[feedkeeper] listening on port ${config.port}`);
});

installPollingShutdown(server);
