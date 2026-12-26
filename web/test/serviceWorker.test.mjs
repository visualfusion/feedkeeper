import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

/** Runs the service worker source with stand-ins for its globals and returns what its fetch handler does. */
async function loadWorker() {
  const source = await readFile(new URL("../sw/sw.js", import.meta.url), "utf8");
  const handlers = {};
  const scope = { addEventListener: (type, handler) => { handlers[type] = handler; }, location: { origin: "https://rss.example" }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  const cache = { match: async () => undefined, put: async () => {}, add: async () => {}, delete: async () => true, keys: async () => [] };
  new Function("self", "caches", "fetch", source)(scope, { keys: async () => [], open: async () => cache, match: async () => undefined }, async () => { throw new Error("offline"); });
  return (pathname, init = {}) => {
    let answered = false;
    handlers.fetch({
      request: { method: "GET", mode: "cors", url: `https://rss.example${pathname}`, ...init },
      respondWith: (answer) => { answered = true; Promise.resolve(answer).catch(() => {}); },
    });
    return answered;
  };
}

test("the worker answers app files from its cache and leaves everything else to the network", async () => {
  const answers = await loadWorker();
  for (const path of ["/assets/index-abc.js", "/logo.svg", "/theme-init.js", "/manifest.webmanifest", "/favicon-32.png", "/api/auth/me", "/api/feeds/3/icon"]) {
    assert.equal(answers(path), true, `${path} is served by the worker`);
  }
  assert.equal(answers("/index.html", { mode: "navigate" }), true, "navigations still get the app shell");
});

test("paths that answer per signed-in user are never cached", async () => {
  const answers = await loadWorker();
  // Anything a hosting product adds outside /api/ falls here, as do the core's own dynamic routes.
  for (const path of ["/cloud/billing/status", "/billing/status", "/admin/users", "/export/opml", "/mcp", "/oauth/authorize", "/.well-known/oauth-authorization-server", "/api/auth/users", "/api/tokens"]) {
    assert.equal(answers(path), false, `${path} goes straight to the network`);
  }
  assert.equal(answers("/api/items", { method: "POST" }), false, "only GET requests are handled");
});

async function imageWorker() {
  const source = await readFile(new URL("../sw/sw.js", import.meta.url), "utf8");
  const handlers = {}; const entries = new Map(); const calls = [];
  let respond = async () => { throw new Error("offline"); };
  const key = request => typeof request === "string" ? request : request.url;
  const cache = { match: async req => entries.get(key(req))?.clone(), put: async (req,res) => entries.set(key(req), res.clone()), delete: async req => entries.delete(key(req)), keys: async () => [...entries.keys()].map(url => new Request(url)) };
  const scope = { addEventListener: (type, handler) => { handlers[type] = handler; }, location: { origin: "https://rss.example" } };
  new Function("self", "caches", "fetch", source)(scope, { open: async () => cache }, async req => { calls.push(req); return respond(req); });
  return { entries, calls, respond: value => { respond = value; }, fetch: path => {
    let result; handlers.fetch({ request: new Request(`https://rss.example${path}`), respondWith: value => { result = value; } }); return result;
  } };
}

test("ordinary cached images expire, revalidate and update while archive images stay fixed", async () => {
  const worker = await imageWorker(); const path = "/api/items/42/image?src=fixture&v=2"; const url = `https://rss.example${path}`;
  const headers = { "date": new Date().toUTCString(), "cache-control": "private, max-age=21600", etag: '"one"' };
  worker.entries.set(url, new Response("one", { headers }));
  assert.equal(await (await worker.fetch(path)).text(), "one"); assert.equal(worker.calls.length, 0);
  worker.entries.set(url, new Response("one", { headers: { ...headers, date: new Date(Date.now()-7*3600_000).toUTCString(), "cache-control": "private, max-age=31536000, immutable" } }));
  worker.respond(async req => { assert.equal(req.headers.get("if-none-match"), '"one"'); return new Response(null, { status:304, headers }); });
  assert.equal(await (await worker.fetch(path)).text(), "one"); assert.equal(worker.calls.length, 1);
  worker.entries.set(url, new Response("one", { headers: { ...headers, date: new Date(0).toUTCString() } }));
  worker.respond(async () => new Response("two", { headers: { ...headers, etag: '"two"' } }));
  assert.equal(await (await worker.fetch(path)).text(), "two");
  worker.entries.set(url, new Response("two", { headers: { ...headers, date: new Date(0).toUTCString() } }));
  worker.respond(async () => { throw new Error("offline"); });
  assert.equal(await (await worker.fetch(path)).text(), "two");
  worker.respond(async () => new Response(null, { status:403 }));
  assert.equal((await worker.fetch(path)).status, 403);
  worker.respond(async () => new Response("temporary", { headers: { "cache-control": "no-store" } }));
  assert.equal(await (await worker.fetch(path)).text(), "temporary"); assert.equal(worker.entries.has(url), false);
  worker.entries.set("https://rss.example/api/archive/images/7", new Response("archive"));
  const before = worker.calls.length;
  assert.equal(await (await worker.fetch("/api/archive/images/7")).text(), "archive"); assert.equal(worker.calls.length, before);
});

async function sessionWorker() {
  const source = await readFile(new URL("../sw/sw.js", import.meta.url), "utf8");
  const handlers = {};
  const stores = new Map();
  const key = request => typeof request === "string" ? new URL(request, "https://rss.example").href : request.url;
  const storage = {
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    open: async name => {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          match: async request => entries.get(key(request))?.clone(),
          put: async (request, response) => entries.set(key(request), response.clone()),
          delete: async request => entries.delete(key(request)),
          keys: async () => [...entries.keys()].map(url => new Request(url)),
        });
      }
      return stores.get(name);
    },
  };
  let respond = async () => { throw new Error("offline"); };
  const scope = { addEventListener: (type, handler) => { handlers[type] = handler; }, location: { origin: "https://rss.example" }, clients: { claim: async () => {} } };
  new Function("self", "caches", "fetch", source)(scope, storage, request => respond(request));
  return {
    storage,
    respond: callback => { respond = callback; },
    fetch: (path, method = "GET") => {
      let result;
      handlers.fetch({ request: new Request(`https://rss.example${path}`, { method }), respondWith: value => { result = value; } });
      return result;
    },
    activate: () => { let result; handlers.activate({ waitUntil: value => { result = value; } }); return result; },
  };
}
const json = value => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });

test("a fresh login cannot fall back to another account's articles or images", async () => {
  const worker = await sessionWorker();
  worker.respond(async request => request.url.endsWith("/auth/me") ? json({ id: 1 }) : json([{ title: "Admin article" }]));
  await worker.fetch("/api/auth/me");
  await worker.fetch("/api/items");
  const cache = await worker.storage.open("fk-api");
  await cache.put("/api/archive/images/7", new Response("Admin image"));
  worker.respond(async () => json({ id: 2 }));
  assert.equal((await (await worker.fetch("/api/auth/me")).json()).id, 2);
  worker.respond(async () => { throw new Error("offline"); });
  await assert.rejects(worker.fetch("/api/items"), /offline/);
  await assert.rejects(worker.fetch("/api/archive/images/7"), /offline/);
});

test("a login drops caches even when the previous session expired without logout", async () => {
  const worker = await sessionWorker();
  await (await worker.storage.open("fk-api")).put("/api/items", json([{ title: "Admin article" }]));
  worker.respond(async () => json({ ok: true }));
  await worker.fetch("/api/auth/login", "POST");
  worker.respond(async () => { throw new Error("offline"); });
  await assert.rejects(worker.fetch("/api/items"), /offline/);
});

test("late article responses cannot refill the cache after another login", async () => {
  const worker = await sessionWorker();
  let finish;
  let started;
  const began = new Promise(resolve => { started = resolve; });
  worker.respond(request => {
    if (request.url.endsWith("/items") && !finish) { started(); return new Promise(resolve => { finish = resolve; }); }
    if (request.url.endsWith("/items")) return Promise.resolve(json([{ title: "New article" }]));
    return Promise.resolve(json({ ok: true }));
  });
  const pending = worker.fetch("/api/items");
  await began;
  await worker.fetch("/api/auth/login", "POST");
  finish(json([{ title: "Admin article" }]));
  const answer = await (await pending).json();
  assert.equal(answer[0].title, "New article", "the old session's answer is dropped and the request is asked again");
  const cached = await (await worker.storage.open("fk-api")).match("/api/items");
  assert.equal((await cached.json())[0].title, "New article");
});

test("parallel session checks during a login do not fail when another one resets the cache", async () => {
  const worker = await sessionWorker();
  worker.respond(async () => json({ id: 1 }));
  await worker.fetch("/api/auth/me");
  let calls = 0;
  worker.respond(async () => {
    const delay = calls++ * 10;
    await new Promise(resolve => setTimeout(resolve, delay));
    return json({ id: 2 });
  });
  const checks = await Promise.all([worker.fetch("/api/auth/me"), worker.fetch("/api/auth/me"), worker.fetch("/api/auth/me")]);
  for (const check of checks) assert.equal((await check.json()).id, 2);
});

test("an expired session and worker upgrades discard personal legacy responses", async () => {
  const worker = await sessionWorker();
  await (await worker.storage.open("fk-api")).put("/api/items", json([{ title: "Admin article" }]));
  worker.respond(async () => new Response(null, { status: 401 }));
  assert.equal((await worker.fetch("/api/auth/me")).status, 401);
  assert.equal(await (await worker.storage.open("fk-api")).match("/api/items"), undefined);
  await worker.storage.open("fk-offline");
  await worker.activate();
  assert.equal((await worker.storage.keys()).includes("fk-offline"), false);
  assert.equal((await worker.storage.keys()).includes("fk-api"), false);
});

test("uncached API requests wait past the 4s fallback timeout while cached requests fall back fast", async (t) => {
  const realSetTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) =>
    realSetTimeout(fn, ms === 4000 ? 1 : ms, ...args),
  );

  const worker = await sessionWorker();
  worker.respond(async () => {
    await new Promise((resolve) => realSetTimeout(resolve, 25));
    return json([{ id: 1, title: "Fresh article" }]);
  });
  const fresh = await worker.fetch("/api/items");
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json())[0].id, 1);

  await (await worker.storage.open("fk-api")).put("https://rss.example/api/items", json([{ id: 2, title: "Cached article" }]));
  worker.respond(async () => {
    await new Promise((resolve) => realSetTimeout(resolve, 40));
    return json([{ id: 3, title: "Too slow" }]);
  });
  const cached = await worker.fetch("/api/items");
  assert.equal(cached.status, 200);
  assert.equal((await cached.json())[0].id, 2);
});

test("navigate only updates app shell for SPA HTML and never caches landing pages", async () => {
  const answers = await loadWorker();
  assert.equal(answers("/de/", { mode: "navigate" }), false, "non-SPA landing routes bypass SW navigation handler");
  assert.equal(answers("/support", { mode: "navigate" }), false);
  assert.equal(answers("/items", { mode: "navigate" }), true);

  const source = await readFile(new URL("../sw/sw.js", import.meta.url), "utf8");
  const handlers = {};
  const stores = new Map();
  const key = (request) => (typeof request === "string" ? new URL(request, "https://rss.example").href : request.url);
  const storage = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          match: async (req) => entries.get(key(req))?.clone(),
          put: async (req, res) => entries.set(key(req), res.clone()),
          delete: async (req) => entries.delete(key(req)),
          keys: async () => [...entries.keys()].map((url) => new Request(url)),
        });
      }
      return stores.get(name);
    },
  };
  let nextResponse = new Response("<html><body>Landing page</body></html>", { headers: { "content-type": "text/html" } });
  const scope = { addEventListener: (type, handler) => { handlers[type] = handler; }, location: { origin: "https://rss.example" }, clients: { claim: async () => {} } };
  new Function("self", "caches", "fetch", source)(scope, storage, async () => nextResponse.clone());

  const nav = (path) => {
    let result;
    handlers.fetch({ request: { method: "GET", mode: "navigate", url: `https://rss.example${path}` }, respondWith: (v) => { result = v; } });
    return result;
  };
  const staticCache = await storage.open("fk-static-__BUILD_ID__");
  await staticCache.put("/index.html", new Response('<div id="root"></div>', { headers: { "content-type": "text/html" } }));

  // Proxy/landing HTML without #root at "/" must not overwrite the cached app shell.
  await nav("/");
  assert.equal(await (await staticCache.match("/index.html")).text(), '<div id="root"></div>');

  // Valid SPA HTML with #root updates the shell.
  nextResponse = new Response('<!doctype html><div id="root">v2</div>', { headers: { "content-type": "text/html" } });
  await nav("/items");
  assert.equal(await (await staticCache.match("/index.html")).text(), '<!doctype html><div id="root">v2</div>');
});

test("GET auth handoff, clear-private-cache message and non-JSON /api/auth/me never leak prior user cache", async () => {
  const source = await readFile(new URL("../sw/sw.js", import.meta.url), "utf8");
  const handlers = {};
  const stores = new Map();
  const key = (request) => (typeof request === "string" ? new URL(request, "https://rss.example").href : request.url);
  const storage = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          match: async (req) => entries.get(key(req))?.clone(),
          put: async (req, res) => entries.set(key(req), res.clone()),
          delete: async (req) => entries.delete(key(req)),
          keys: async () => [...entries.keys()].map((url) => new Request(url)),
        });
      }
      return stores.get(name);
    },
  };
  let respond = async () => json({ id: 1 });
  const scope = { addEventListener: (type, handler) => { handlers[type] = handler; }, location: { origin: "https://rss.example" }, clients: { claim: async () => {} } };
  new Function("self", "caches", "fetch", source)(scope, storage, (req) => respond(req));
  const call = (path) => {
    let result;
    handlers.fetch({ request: new Request(`https://rss.example${path}`), respondWith: (v) => { result = v; } });
    return result;
  };

  await call("/api/auth/me");
  assert.ok(await (await storage.open("fk-api")).match("/api/auth/me"));

  // Non-JSON proxy error page on /api/auth/me must return the HTML error rather than cached user 1.
  respond = async () => new Response("<html>502 Proxy</html>", { status: 200, headers: { "content-type": "text/html" } });
  const proxyRes = await call("/api/auth/me");
  assert.equal(await proxyRes.text(), "<html>502 Proxy</html>");

  // GET /api/auth/handoff drops fk-api.
  respond = async () => new Response(null, { status: 302 });
  await call("/api/auth/handoff?token=abc");
  assert.equal(await (await storage.open("fk-api")).match("/api/auth/me"), undefined);

  // clear-private-cache message drops fk-api.
  await (await storage.open("fk-api")).put("/api/items", json([{ id: 99 }]));
  let msgDone;
  handlers.message({ data: { type: "clear-private-cache" }, waitUntil: (p) => { msgDone = p; } });
  await msgDone;
  assert.equal(await (await storage.open("fk-api")).match("/api/items"), undefined);
});
