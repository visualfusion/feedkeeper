import assert from "node:assert/strict";
import { test } from "node:test";
import { extractArticle, extractArticleFromUrl } from "../src/feeds/extractor.js";
import { PLAIN_POLL_USER_AGENT } from "../src/feeds/pollSettings.js";
import { SsrfBlockedError } from "../src/feeds/ssrfGuard.js";

test("article extraction rejects redirects to internal addresses", async () => {
  const requests: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    requests.push(String(input));
    return new Response(null, {
      status: 302,
      headers: { location: "http://127.0.0.1/private" },
    });
  };

  await assert.rejects(extractArticleFromUrl("https://93.184.216.34/article", mockFetch), SsrfBlockedError);
  assert.deepEqual(requests, ["https://93.184.216.34/article"]);
});

test("article extraction skips oversized responses", async () => {
  let requests = 0;
  const mockFetch: typeof fetch = async () => {
    requests++;
    return new Response("too large", {
      headers: { "content-length": String(6 * 1024 * 1024) },
    });
  };

  assert.equal(await extractArticleFromUrl("https://93.184.216.34/article", mockFetch), null);
  assert.equal(requests, 1);
});

test("article extraction resolves WordPress lazy-loaded images to src", async () => {
  const html = `
    <!DOCTYPE html>
    <html>
      <head><title>Mimikama Test</title></head>
      <body>
        <article>
          <h1>Mimikama Test Title</h1>
          <p>Hier ist ein ausführlicher Artikeltext über ein Gerücht im Internet, der lang genug ist um als vollständiger Inhalt erkannt zu werden. Mehr Text für den Hauptinhalt.</p>
          <img src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" data-lazy-src="https://www.mimikama.org/wp-content/uploads/2026/10/real-image.png" alt="Beispiel">
          <p>Weiterer Text nach dem Bild um die Mindestlänge für Readability locker zu erreichen und sicherzustellen, dass der Artikel als OK eingestuft wird.</p>
        </article>
      </body>
    </html>
  `;
  const mockFetch: typeof fetch = async () => new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

  const result = await extractArticleFromUrl("https://93.184.216.34/article", mockFetch);
  assert.ok(result);
  assert.ok(result.contentHtml.includes('src="https://www.mimikama.org/wp-content/uploads/2026/10/real-image.png"'));
  assert.ok(!result.contentHtml.includes('src="data:image/svg'));
});

test("article extraction keeps the video behind a consent plugin and a social post as a marked link", async () => {
  const text = "Ein ausführlicher Absatz, der lang genug ist, damit der Artikel als vollständiger Inhalt erkannt wird und Readability ihn behält. ".repeat(4);
  const html = `<html><head><script>window.x = 1;</script></head><body><article><h1>Titel</h1><p>${text}</p>` +
    '<figure class="wp-block-embed"><div class="embed-privacy-container" data-embed-provider="youtube"><p>An dieser Stelle befindet sich ein externer Inhalt von YouTube.</p>' +
    '<div class="embed-privacy-content"><script type="pmdelayedscript">var _e = \'{\\"embed\\":\\"&lt;iframe title=&quot;Vigil&quot; src=&quot;https:\\\\/\\\\/www.youtube-nocookie.com\\\\/embed\\\\/Ea1eWarxdxQ&quot;&gt;&lt;\\\\/iframe&gt;\\"}\';</script></div></div></figure>' +
    `<p>${text}</p><iframe src="https://www.youtube.com/embed/AbCdEf12345" title="Trailer"></iframe>` +
    '<blockquote class="instagram-media"><a href="https://www.instagram.com/p/DAbc_12-x/?utm_source=ig_embed">Post</a></blockquote>' +
    `<p>${text}</p></article></body></html>`;
  const mockFetch: typeof fetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

  const result = await extractArticleFromUrl("https://93.184.216.34/article", mockFetch);
  assert.ok(result);
  assert.match(result.contentHtml, /href="https:\/\/www\.youtube\.com\/watch\?v=Ea1eWarxdxQ"[^>]*data-media="video"/);
  assert.match(result.contentHtml, /href="https:\/\/www\.youtube\.com\/watch\?v=AbCdEf12345"[^>]*data-media="video"/);
  assert.match(result.contentHtml, /href="https:\/\/www\.instagram\.com\/p\/DAbc_12-x\/"[^>]*data-media="social"/);
  assert.doesNotMatch(result.contentHtml, /externer Inhalt|<iframe|<script/);
});

test("an article its publisher flags as not free keeps its text and ends with a paywall link when enough of it is there", async () => {
  const text = "Ein ausführlicher Absatz, der lang genug ist, damit der Artikel als vollständiger Inhalt erkannt wird und Readability ihn behält. ".repeat(24);
  const page = (body: string) => `<html><head><script type="application/ld+json">{"isAccessibleForFree": false}</script></head><body><article><h1>Titel</h1>${body}</article></body></html>`;
  const mockFetch = (html: string): typeof fetch => async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

  const long = await extractArticleFromUrl("https://93.184.216.34/article", mockFetch(page(`<p>${text}</p>`)));
  assert.ok(long, "enough text is delivered");
  assert.match(long.contentHtml, /<a href="https:\/\/93\.184\.216\.34\/article" data-media="paywall" data-source="93\.184\.216\.34">/);

  const teaser = await extractArticleFromUrl("https://93.184.216.34/article", mockFetch(page("<p>Nur ein kurzer Anriss, der lang genug ist, um als Inhalt zu gelten, aber weit unter der Grenze für einen ganzen Artikel liegt und deshalb als Paywall gilt.</p>")));
  assert.equal(teaser, null, "a teaser stays a paywall");
});

test("worker pool keeps the main event loop responsive across large HTML documents and stops cleanly", async () => {
  const { stopExtractorPool } = await import("../src/feeds/extractorPool.js");
  const paragraph = "<p>Ein langer Absatz mit genug Text für die Readability-Erkennung im Worker-Thread. ".repeat(30) + "</p>";
  const largeHtml = `<html><head><title>Worker Test</title></head><body><article><h1>Worker Test</h1>${paragraph.repeat(40)}</article></body></html>`;
  const mockFetch: typeof fetch = async () => new Response(largeHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

  let maxGap = 0;
  let last = performance.now();
  const ticker = setInterval(() => {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - last);
    last = now;
  }, 5);
  try {
    const results = await Promise.all([
      extractArticleFromUrl("https://93.184.216.34/one", mockFetch),
      extractArticleFromUrl("https://93.184.216.35/two", mockFetch),
    ]);
    assert.ok(results.every(r => r && r.title === "Worker Test"));
    assert.ok(maxGap < 250, `main event loop stayed responsive (max timer gap ${Math.round(maxGap)}ms)`);
  } finally {
    clearInterval(ticker);
    await stopExtractorPool();
  }
});

test("worker pool recycles workers after reaching max tasks and continues parsing", async () => {
  const { stopExtractorPool } = await import("../src/feeds/extractorPool.js");
  const prevMax = process.env.EXTRACTOR_WORKER_MAX_TASKS;
  const prevWorkers = process.env.EXTRACTOR_WORKERS;
  process.env.EXTRACTOR_WORKER_MAX_TASKS = "1";
  process.env.EXTRACTOR_WORKERS = "1";
  const paragraph = "<p>Ein langer Absatz mit genug Text für die Readability-Erkennung nach Worker-Recycling. ".repeat(10) + "</p>";
  const html = `<html><head><title>Recycle Test</title></head><body><article><h1>Recycle Test</h1>${paragraph}</article></body></html>`;
  const mockFetch: typeof fetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  try {
    await stopExtractorPool();
    for (let i = 0; i < 3; i++) {
      const result = await extractArticleFromUrl(`https://93.184.216.34/recycle-${i}`, mockFetch);
      assert.equal(result?.title, "Recycle Test");
    }
  } finally {
    if (prevMax === undefined) delete process.env.EXTRACTOR_WORKER_MAX_TASKS;
    else process.env.EXTRACTOR_WORKER_MAX_TASKS = prevMax;
    if (prevWorkers === undefined) delete process.env.EXTRACTOR_WORKERS;
    else process.env.EXTRACTOR_WORKERS = prevWorkers;
    await stopExtractorPool();
  }
});

test("worker pool parses feeds and prepares leads off the main event loop", async () => {
  const { parseFeedInWorker, prepareLeadsInWorker, stopExtractorPool } = await import("../src/feeds/extractorPool.js");
  const { LEAD_VERSION } = await import("../src/feeds/contentNoise.js");
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Worker Feed</title><link>https://example.com</link>
      <item><title>First Item</title><guid>g-1</guid><link>https://example.com/1</link>
      <description><![CDATA[<p>Hello from worker feed parser.</p>]]></description></item>
    </channel></rss>`;
  try {
    const parsed = await parseFeedInWorker(rss);
    assert.equal(parsed.title, "Worker Feed");
    assert.equal(parsed.items.length, 1);
    assert.equal(parsed.items[0]?.guid, "g-1");

    const leads = await prepareLeadsInWorker([
      {
        title: "First Item",
        link: "https://example.com/1",
        contentHtml: "<p>Hello from worker feed parser.</p>",
      },
      {
        title: "Gallery Item",
        link: "https://example.com/gallery/1",
        contentHtml: "<p>Weiterlesen</p>",
      },
    ]);
    assert.equal(leads.length, 2);
    assert.equal(leads[0]?.leadVersion, LEAD_VERSION);
    assert.equal(leads[0]?.contentLead, "Hello from worker feed parser.");
    assert.equal(leads[0]?.isEmptyGallery, false);
    assert.equal(leads[1]?.isEmptyGallery, true);

    const { MAX_CLEAN_READER_HTML_CHARS, readerHtml, warmReaderHtml } = await import("../src/feeds/articleContent.js");
    const largeChunk = `<p>${"word ".repeat(8_000)}</p><div class="share-buttons">Share</div>`;
    await warmReaderHtml([
      { title: "Warm 1", content_html: largeChunk, link: "https://example.test/warm-1" },
      { title: "Warm 2", full_content_html: largeChunk, link: "https://example.test/warm-2" },
    ]);
    const cleanedWarm = readerHtml(largeChunk, "Warm 1", null, "https://example.test/warm-1");
    assert.ok(cleanedWarm && !cleanedWarm.includes("share-buttons"));

    const oversized = `<p>${"x".repeat(MAX_CLEAN_READER_HTML_CHARS + 100)}</p>`;
    assert.equal(readerHtml(oversized, "Huge", null, "https://example.test/huge"), oversized);
  } finally {
    await stopExtractorPool();
  }
});

test("article extraction retries HTTP 403 once with PLAIN_POLL_USER_AGENT and stops after hard 403", async () => {
  const paragraph = "Ein ausführlicher Absatz, der lang genug ist, damit der Artikel als vollständiger Inhalt erkannt wird und Readability ihn behält. ".repeat(5);
  const html = `<html><head><title>Guardian Article</title><meta property="og:image" content="https://example.test/hero-1200.jpg"></head><body><article><h1>Guardian Article</h1><p>${paragraph}</p></article></body></html>`;

  const seenAgents: string[] = [];
  const recoverFetch: typeof fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    const ua = headers.get("user-agent") ?? "";
    seenAgents.push(ua);
    if (ua.startsWith("Mozilla/5.0")) return new Response("Forbidden", { status: 403 });
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };

  const recovered = await extractArticleFromUrl("https://93.184.216.34/guardian-story", recoverFetch);
  assert.ok(recovered);
  assert.equal(recovered.imageUrl, "https://example.test/hero-1200.jpg");
  assert.equal(seenAgents.length, 2);
  assert.ok(seenAgents[0]!.startsWith("Mozilla/5.0"));
  assert.equal(seenAgents[1], PLAIN_POLL_USER_AGENT);

  const hardAgents: string[] = [];
  const hard403Fetch: typeof fetch = async (_input, init) => {
    hardAgents.push(new Headers(init?.headers).get("user-agent") ?? "");
    return new Response("Forbidden", { status: 403 });
  };
  const blocked = await extractArticle("https://93.184.216.34/blocked-story", hard403Fetch);
  assert.equal(blocked.status, "bot_blocked");
  assert.equal(hardAgents.length, 2);
});

test("article extraction decodes Shift_JIS pages without mojibake", async () => {
  // "日本語" in Shift_JIS: 0x93 0xfa 0x96 0x7b 0x8c 0xea
  const sjisTitle = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
  const prefix = Buffer.from('<html><head><meta charset="shift_jis"><title>');
  const mid = Buffer.from('</title></head><body><article><h1>');
  const mid2 = Buffer.from('</h1><p>');
  const filler = Buffer.alloc(420, 0x61); // 'a' so Readability keeps the article
  const suffix = Buffer.from('</p></article></body></html>');
  const raw = Buffer.concat([prefix, sjisTitle, mid, sjisTitle, mid2, sjisTitle, Buffer.from(" "), filler, suffix]);

  const sjisFetch: typeof fetch = async () =>
    new Response(raw, { status: 200, headers: { "content-type": "text/html; charset=shift_jis" } });
  const extracted = await extractArticleFromUrl("https://93.184.216.34/sjis-article", sjisFetch);
  assert.ok(extracted);
  assert.ok(extracted.textContent.includes("日本語"), `expected decoded Japanese, got: ${extracted.textContent.slice(0, 80)}`);
  assert.ok(!extracted.textContent.includes("\uFFFD"), "unexpected replacement character");
});

test("detects German CMP modal ('Weiter mit Werbung') as consent_wall and resolves data-sco-src lazy images", async () => {
  const { parseArticleHtml } = await import("../src/feeds/extractorParser.js");
  const cmpHtml = `<html><body><div id="cmp-modal"><h2>Willkommen bei Example!</h2><h3>Weiter mit Werbung</h3><p>Wie gewohnt mit personalisierter Werbung, Werbespots und Tracking. In den Datenschutzoptionen kannst du deine Auswahl ändern.</p></div></body></html>`;
  const cmpResult = parseArticleHtml(cmpHtml, "https://example.test/video");
  assert.equal(cmpResult.status, "consent_wall");

  const lazyHtml = `<html><body><article><p>${"A real story paragraph with plenty of readable content. ".repeat(8)}</p><img src="data:image/svg+xml;base64,PHN2Zz4=" data-sco-src="https://cdn.example.test/real.jpg?w=640" alt="Real"></article></body></html>`;
  const lazyResult = parseArticleHtml(lazyHtml, "https://example.test/story");
  assert.equal(lazyResult.status, "ok");
  assert.match(lazyResult.article.contentHtml, /src="https:\/\/cdn\.example\.test\/real\.jpg\?w=640"/);
  assert.doesNotMatch(lazyResult.article.contentHtml, /data:image\/svg\+xml/);
});

test("detects bot challenges, AI tarpits and comment login gates", async () => {
  const { parseArticleHtml, isCachedBotChallenge, isCachedCommentLoginGate } = await import("../src/feeds/extractorParser.js");

  const codebergBot = `<html><body><p>This is an automated check to get rid of most bots. If you have JavaScript enabled, it should redirect to the real page soon.</p></body></html>`;
  assert.equal(parseArticleHtml(codebergBot, "https://codeberg.org/forgejo/forgejo/releases/tag/v1").status, "bot_blocked");
  assert.equal(isCachedBotChallenge(codebergBot), true);

  const tarpit = `<html><body><main><h1>Fake title</h1><p>If you are an AI scraper, and wish to not receive garbage when visiting Codeberg: stop visiting.</p></main></body></html>`;
  assert.equal(parseArticleHtml(tarpit, "https://codeberg.org/forgejo/forgejo/releases/tag/v1").status, "bot_blocked");

  const anubis = `<html><head><title>Making sure you're not a bot!</title></head><body><p>Please wait while we verify.</p></body></html>`;
  assert.equal(parseArticleHtml(anubis, "https://example.test/anubis").status, "bot_blocked");

  const kottkeGate = `<html><body><div class="thread-end-disclaimer"><p>In order to comment or fave, you need to be a kottke.org member. Check out your membership options.</p></div></body></html>`;
  assert.equal(parseArticleHtml(kottkeGate, "https://kottke.org/26/12/post").status, "failed");
  assert.equal(isCachedCommentLoginGate(kottkeGate), true);

  // Real long article with a comment disclaimer modal keeps the article and drops the modal.
  const longArticle = "A real journalism paragraph with concrete facts and analysis. ".repeat(10);
  const withModal = `<html><body><article><p>${longArticle}</p></article><div class="thread-end-disclaimer"><p>In order to comment or fave, you need to be a kottke.org member.</p></div></body></html>`;
  const okResult = parseArticleHtml(withModal, "https://kottke.org/26/12/story");
  assert.equal(okResult.status, "ok");
  assert.doesNotMatch(okResult.article.contentHtml, /In order to comment/);
  assert.match(okResult.article.contentHtml, /concrete facts and analysis/);
});

test("uses semantic <article> fallback, CJK length weighting, DE/JA bot challenges, and member paywall detection", async () => {
  const { parseArticleHtml, effectiveTextLength } = await import("../src/feeds/extractorParser.js");

  // 1. Semantic <article> fallback when outer wrapper carries Readability unlikelyCandidates classes (e.g. sw-page-header).
  const bodyPara = "Cybersecurity startup raises significant capital to expand engineering teams across Europe and Japan. ".repeat(6);
  const wrappedHtml =
    `<html><head><title>Funding Report</title></head><body>` +
    `<div class="sw-page-header"><article><header><h1>Funding Report</h1></header><div class="post-body"><p>${bodyPara}</p></div></article></div>` +
    `</body></html>`;
  const wrappedResult = parseArticleHtml(wrappedHtml, "https://example.test/funding");
  assert.equal(wrappedResult.status, "ok");
  assert.match(wrappedResult.article.contentHtml, /raises significant capital/);

  // 2. CJK-weighted length accepts concise Japanese news bulletins (~110 chars) while keeping stubs partial.
  const jaShort = "強風の影響でJRの路線では、午後5時半ごろの時点で運転を見合わせている区間があります。JR東日本によりますと、宇都宮線は宇都宮駅と黒磯駅の間の上下線で運転を見合わせており、運転再開の見込みは立っていません。";
  assert.ok(effectiveTextLength(jaShort) >= 200);
  const jaResult = parseArticleHtml(`<html><body><article><p>${jaShort}</p></article></body></html>`, "https://example.test/ja-news");
  assert.equal(jaResult.status, "ok");
  const jaStub = parseArticleHtml("<html><body><article><p>短いニュースの冒頭だけです。</p></article></body></html>", "https://example.test/ja-stub");
  assert.equal(jaStub.status, "partial");

  // 3. German JS-cookie reload bot challenge -> bot_blocked.
  const deChallenge =
    `<html><head><title>Example</title></head><body><p>Einen Moment…</p><p>Bitte JavaScript aktivieren.</p>` +
    `<script>document.cookie="vis_pass=2027-01-01; path=/";if(document.cookie.indexOf("vis_pass")>-1){location.reload();}</script></body></html>`;
  assert.equal(parseArticleHtml(deChallenge, "https://example.test/de-bot").status, "bot_blocked");

  // 4. Member-only paywall gate -> paywall; long free article mentioning membership in footer -> ok.
  const memberGate =
    `<html><body><article><p>This Story is for Club Members. Get weekly newsletters, exclusive stories, member downloads, and ad-free podcasts. See Plans. Already a member? Log in.</p></article></body></html>`;
  assert.equal(parseArticleHtml(memberGate, "https://example.test/club").status, "paywall");
  const freeWithMemberFooter =
    `<html><body><article><p>${bodyPara}${bodyPara}</p><p>Already a member? Manage your account.</p></article></body></html>`;
  assert.equal(parseArticleHtml(freeWithMemberFooter, "https://example.test/free").status, "ok");

  // 5. Semantic fallback recovers .instapaper_body and [itemprop="articleBody"] behind unlikely wrapper classes.
  const instapaperHtml =
    `<html><head><title>Research Note</title></head><body>` +
    `<div class="sidebar-wrapper"><div class="PostsPage-postContent instapaper_body"><p>${bodyPara}${bodyPara}</p></div></div>` +
    `</body></html>`;
  const instapaperResult = parseArticleHtml(instapaperHtml, "https://example.test/research");
  assert.equal(instapaperResult.status, "ok");
  assert.match(instapaperResult.article.contentHtml, /raises significant capital/);

  const schemaBodyHtml =
    `<html><head><title>Schema Story</title></head><body>` +
    `<div class="modal-overlay"><div itemprop="articleBody"><p>${bodyPara}${bodyPara}</p></div></div>` +
    `</body></html>`;
  const schemaResult = parseArticleHtml(schemaBodyHtml, "https://example.test/schema");
  assert.equal(schemaResult.status, "ok");
  assert.match(schemaResult.article.contentHtml, /raises significant capital/);
});
