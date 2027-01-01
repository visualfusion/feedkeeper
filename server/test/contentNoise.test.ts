import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { cleanPage } from "../src/feeds/content/index.js";
import { cleanReaderHtml, cleanSnippet, derivedText, leadText, type NoiseStats } from "../src/feeds/contentNoise.js";

const BODY = [
  "The ministry confirmed on Tuesday that the new rules apply from the first of November, after months of consultation with the affected associations and several regional authorities.",
  "Operators have until the end of the year to adapt their systems; smaller providers may apply for an extension if they can show a concrete plan for the migration of their existing contracts.",
  "Critics argue that the timetable is too tight, while the ministry points to a transition period that was agreed with industry representatives during the summer negotiations.",
].map(text => `<p>${text}</p>`).join("");

const HEAD = '<ol data-k5a-pos="west_breadcrumb"><li><a href="https://example.test/">example</a></li><li><a href="https://example.test/news/">News</a></li>' +
  '<li><a href="https://example.test/news/series/">Series</a></li></ol>' +
  '<p><span><span>Stand: </span><time datetime="2026-10-14 08:54">14.10.2026, 08:54 Uhr</time></span></p>' +
  '<p><a href="#id-Comments">Kommentieren</a></p>';

test("the reader loses breadcrumbs, dateline and jump links but keeps what a publisher monetises", () => {
  const stats: NoiseStats = {};
  const html = HEAD + '<p><a href="https://example.test/follow">Uns auf Google folgen</a></p>' + BODY +
    '<p>Anzeige</p><p>Jetzt das Angebot entdecken (Affiliate-Link).</p><p>© dpa | 14.10.2026 06:43</p>' +
    '<p>Der Newsletter informiert Sie täglich. Hier geht’s zur Anmeldung!</p>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /<ol/);
  assert.doesNotMatch(cleaned, /Stand:/);
  assert.doesNotMatch(cleaned, /#id-Comments/);
  assert.doesNotMatch(cleaned, /Uns auf Google folgen/);
  for (const kept of ["Anzeige", "Affiliate-Link", "© dpa", "Newsletter informiert", "ministry confirmed"]) {
    assert.ok(cleaned.includes(kept), `reader should keep: ${kept}`);
  }
  assert.deepEqual(stats, { breadcrumb: 1, dateline: 1, "section-chip": 1, boilerplate: 1 }, "the jump link is a short link before the text");
});

test("a headline repeated at the start of the body and player leftovers are removed from the reader", () => {
  const html = "<h1>Elon as Wario</h1><p>1:49 Something else plays Autoplay</p><p>Audiobeitrag</p>" + BODY;
  const cleaned = cleanReaderHtml(html, "Elon as Wario");
  assert.doesNotMatch(cleaned, /Elon as Wario/);
  assert.doesNotMatch(cleaned, /Autoplay|Audiobeitrag/);
  assert.match(cleaned, /ministry confirmed/);
});

test("consent placeholders of embedded content go with their companion lines only", () => {
  const html = BODY + "<div><p>Empfohlener redaktioneller Inhalt</p><p>An dieser Stelle findest du einen externen Inhalt von Reddit, der den Artikel ergänzt.</p>" +
    "<p>Reddit-Inhalte erlauben</p><p>Ich bin damit einverstanden, dass mir Inhalte von Reddit angezeigt werden.</p><p>Link zum Reddit-Inhalt</p></div>" +
    "<p>Ich bin damit einverstanden, dass dies ein normaler Satz im Artikel ist.</p>";
  const cleaned = cleanReaderHtml(html, null);
  assert.doesNotMatch(cleaned, /externen Inhalt|erlauben|Link zum Reddit/);
  assert.match(cleaned, /normaler Satz im Artikel/);
});

test("a language switcher is dropped but a sentence naming two languages is not", () => {
  const switcher = "<p>English 日本語 简体字 繁體字 Français Español</p>";
  assert.doesNotMatch(cleanReaderHtml(switcher + BODY, null), /日本語/);
  const sentence = "<p>The guide is available in English and Deutsch.</p>";
  assert.match(cleanReaderHtml(sentence + BODY, null), /available in English/);
});

test("html without noise is returned untouched", () => {
  assert.equal(cleanReaderHtml(BODY, "Title"), BODY);
});

test("derived text drops credits, calls to action, advertising and recommendation tails", () => {
  const html = "<p>Science 14.10.2026</p><figure><figcaption>Das ist der City-Adventskalender (Bildquelle: LEGO).</figcaption></figure>" + BODY +
    "<p>Click Here to Buy Now: $59 $90 ($31 off). Hurry, only a few left!</p>" +
    "<p>Wählen Sie FUTUREZONE als bevorzugte Google-Quelle</p>" +
    "<p>Facebook, Reddit, Google News, X, Threads</p><p>© dpa | 14.10.2026 06:43</p>" +
    "<p>Auch interessant:</p><p><a href='/a'>Another story</a></p><p><a href='/b'>And another one</a></p><p>Sales Manager B2B Recruiting GmbH in Düsseldorf</p>";
  const stats: NoiseStats = {};
  const text = derivedText(html, "Title", stats);
  assert.match(text, /ministry confirmed/);
  assert.match(text, /smaller providers may apply/);
  for (const dropped of ["Bildquelle", "Hurry", "bevorzugte Google-Quelle", "Threads", "© dpa", "Another story", "Sales Manager", "Science 14.10.2026"]) {
    assert.ok(!text.includes(dropped), `derived text should drop: ${dropped}`);
  }
  assert.ok(stats["recommendations"] >= 1 && stats["advertising"] >= 1 && stats["call-to-action"] >= 1 && stats["boilerplate"] >= 1 && stats["credit"] >= 1);
});

test("a label in the middle of an article only removes its own links", () => {
  const html = BODY + "<p>Aktuelle News:</p><p><a href='/x'>A related headline</a></p>" + BODY.replace(/ministry/g, "agency");
  const text = derivedText(html, null);
  assert.ok(!text.includes("A related headline"));
  assert.match(text, /agency confirmed/);
});

test("derived text keeps sentences that merely mention newsletters or credits inside the story", () => {
  const long = "<p>" + "Der Verlag hat den Newsletter abonniert und die Anmeldung für alle Leser gestrichen, weil die Zahl der Beschwerden stark gestiegen war und ein Teil der Abonnenten den Dienst nicht mehr nutzen wollte, wie das Unternehmen am Dienstag mitteilte. ".repeat(2) + "</p>";
  const text = derivedText(long + BODY, null);
  assert.match(text, /Newsletter abonniert/);
});

test("cleaning never leaves an article with nothing", () => {
  const onlyChrome = "<p>Anzeige</p><p>Auch interessant:</p><p>FTC: We use income earning auto affiliate links.</p>";
  const text = derivedText(onlyChrome + "<p>Short but real.</p>", null);
  assert.match(text, /Short but real/);
});

test("snippet footers of feed plugins are removed whatever the site", () => {
  const cases: [string, string, string | null][] = [
    ["Mit der kostenlosen App lassen sich Lautsprecher nutzen. […]\n★ iPhone-Ticker bei Google bevorzugen ★\nDer Beitrag Gratis-App bringt Durchsagen wurde zuerst auf iphone-ticker.de veröffentlicht.", "Gratis-App bringt Durchsagen", "Mit der kostenlosen App lassen sich Lautsprecher nutzen. […]"],
    ["Der neue HomePod mini 2 lässt sich nutzen […]\nDer Beitrag HomePod Mini 2 am Mac erschien zuerst auf appgefahren.de.", "HomePod Mini 2 am Mac", "Der neue HomePod mini 2 lässt sich nutzen […]"],
    ["Der Beitrag Kein Wind erschien zuerst beim Online-Magazin BASIC thinking. Über unseren Newsletter UPDATE startest du jeden Morgen bestens informiert in den Tag.\nWährend viele Nationen diskutieren […]\nDer Beitrag Kein Wind erschien zuerst auf BASIC thinking. Folge uns auch auf Google News und Flipboard oder abonniere unseren Newsletter UPDATE.", "Kein Wind", "Während viele Nationen diskutieren […]"],
    ["If you damage the hub, the fees are $39.\r\n\r\nRelated Roundup: Apple HomeView\nTag: AppleCare\nBuyer's Guide: HomeView (Buy Now)\nThis article, \"Repair Fees\" first appeared on MacRumors.com\nDiscuss this article in our forums", "Repair Fees", "If you damage the hub, the fees are $39."],
    ["Kyoto is full of temples.\nThe post Our 11 Favorites appeared first on Japan Cheapo.", "Our 11 Favorites", "Kyoto is full of temples."],
    ["An OpenAI engineer was arrested.\nRead the full story at The Verge.", "OpenAI", "An OpenAI engineer was arrested."],
    ["The ministry said Wednesday.\nRead full story here", "x", "The ministry said Wednesday."],
    ["Apple is asking a judge to overturn a verdict. Here are the details.\nmore…", "x", "Apple is asking a judge to overturn a verdict. Here are the details."],
    ["Zwei ehemalige Mitarbeiter erinnern sich.\n Mehr", "x", "Zwei ehemalige Mitarbeiter erinnern sich."],
    ["Moss has been on this planet for around 450 million years.", "Moss glows", "Moss has been on this planet for around 450 million years."],
    ["Yanko Moss glows\nMoss has been on this planet for around 450 million years...", "Yanko Moss glows", "Moss has been on this planet for around 450 million years..."],
    ["Vivid baut sein Angebot aus.\nZum Beitrag: Vivid\r\n\r\nWo du uns folgen kannst:\r\nFacebook, Reddit, Google News, X, Threads\r\n\r\n\r\n    Auf dem Laufenden bleiben?\r\n    \n\r\n    Fügt uns doch bei Google als bevorzugte Quelle hinzu!", "Vivid", "Vivid baut sein Angebot aus."],
    ["Kyoto isn’t just full of stunning temples.\n\n\t\t\t\t\n\t\t\t\t\t\tJump to:\n\t\t\t\t\t1. Aiyo!", "x", "Kyoto isn’t just full of stunning temples.\nJump to:\n1. Aiyo!"],
  ];
  for (const [input, title, expected] of cases) assert.equal(cleanSnippet(input, title), expected, input.slice(0, 40));
  assert.equal(cleanSnippet(null), null);
  assert.equal(cleanSnippet("The post Only Footer appeared first on Site."), "");
});

const STORY = "<p>Ein Feuerwerkskörper, ein Wohnungsbrand und am Ende der Tod einer Frau: Gut zehn Monate nach dem Feuer beginnt heute der Prozess gegen den mutmaßlichen Verursacher, dem fahrlässige Tötung vorgeworfen wird.</p>" +
  "<p>Die Rakete soll auf dem Balkon eines Mehrfamilienhauses gelandet sein und dort einen Brand ausgelöst haben, der sich bis zur Wohnung der Bewohnerin ausbreitete, wie die Staatsanwaltschaft mitteilte.</p>";

test("a broadcaster page head: caption twice, credit, tag list, audio label, separator, date, headline", () => {
  const caption = "Nach einem Balkonbrand war an Silvester eine Seniorin ums Leben gekommen.";
  const html = '<figure><img src="https://img.test/a.jpg"></figure>' +
    `<section><p>Bild</p><p>${caption}</p><p>Bildrechte: Bildrechte: Mona Böhm / BR</p></section>` +
    '<section><p>Schlagwörter</p><ul><li><a href="/s?q=Brand">Brand</a></li><li><a href="/s?q=Feuer">Feuer</a></li></ul></section>' +
    `<div><p><span>Bildrechte: Bildrechte: Mona Böhm / BR</span></p><p>Audiobeitrag</p><p>${caption}</p></div>` +
    '<section><div><p><time datetime="2026-10-14T07:10">14.10.2026, 07:10 Uhr</time></p><p>Audiobeitrag</p></div><div><!-- --> <p><span>&gt;</span></p></div>' +
    "<h2>Prozess gegen Mann nach Brand</h2>" + STORY + "</section>" +
    '<section><p><em>"Hier ist Bayern": Der Newsletter informiert Sie immer montags bis freitags zum Feierabend über das Wichtigste vom Tag in Ihrem privaten Postfach. </em><a href="/n">Hier geht’s zur Anmeldung!</a></p></section>';
  const reader = cleanReaderHtml(html, "Prozess gegen Mann nach Brand");
  assert.doesNotMatch(reader, /Audiobeitrag|<h2>|14\.10\.2026|&gt;|<p>Bild<\/p>/);
  assert.equal((reader.match(/Nach einem Balkonbrand/g) ?? []).length, 1);
  assert.equal((reader.match(/Mona Böhm/g) ?? []).length, 1);
  assert.match(reader, /Schlagwörter/);
  assert.match(reader, /Newsletter informiert/);

  const text = derivedText(html, "Prozess gegen Mann nach Brand");
  assert.ok(text.startsWith("Ein Feuerwerkskörper"), text.slice(0, 80));
  assert.doesNotMatch(text, /Schlagwörter|Brand Feuer|Bildrechte|Newsletter|Audiobeitrag/);
});

test("a games site: video card with its autoplay label and a consent block of an embedded post", () => {
  const html = '<p><span><picture><img src="https://img.test/z.jpg"></picture></span><span>Der Werbe-Zeppelin stammt von Goodyear.</span></p>' +
    STORY +
    '<p><span><a href="https://example.test/videos/a,1.html" data-videoid="1"><span><img src="https://static.test/play.svg" alt="Video starten"></span><span><i></i>14:39</span></a></span>' +
    '<a href="https://example.test/videos/a,1.html"><span>Wird GTA 6 jetzt zur Dating-Sim?</span></a></p><div><p><label for="toggle-autoplay-1">Autoplay</label></p></div>' +
    '<h2>So sieht der Marketing-Gag aus</h2><p>Ein Bild vom Zeppelin seht ihr zum Beispiel hier bei Reddit, wo ein User das Luftschiff gesehen hat:</p>' +
    '<div data-embed-type="reddit"><div><p>Empfohlener redaktioneller Inhalt</p><p>An dieser Stelle findest du einen externen Inhalt von Reddit, der den Artikel ergänzt.<br>Du kannst ihn dir mit einem Klick anzeigen lassen und wieder ausblenden.</p>' +
    '<div><p><label for="toggle-embed-reddit">Reddit-Inhalte erlauben</label></p></div><p>Ich bin damit einverstanden, dass mir Inhalte von Reddit angezeigt werden.</p>' +
    '<p>Personenbezogene Daten können an Drittplattformen übermittelt werden. Mehr dazu in unserer <a href="/datenschutz/">Datenschutzerklärung</a>.</p></div></div>' +
    '<p>Link zum <a href="https://reddit.test/r/1">Reddit-Inhalt</a></p>' + STORY;
  const reader = cleanReaderHtml(html, "GTA 6");
  assert.doesNotMatch(reader, /Autoplay|externen Inhalt|Reddit-Inhalte erlauben|Drittplattformen|Link zum/);
  assert.match(reader, /<a href="https:\/\/example\.test\/videos\/a,1\.html" data-media="video">Wird GTA 6 jetzt zur Dating-Sim\?<\/a>/);
  assert.doesNotMatch(reader, /14:39|play\.svg/, "the duration was part of the player, whose picture a reader cannot show");
  assert.match(reader, /So sieht der Marketing-Gag aus/);
  const text = derivedText(html, "GTA 6");
  assert.doesNotMatch(text, /14:39|Autoplay|Reddit-Inhalt/);
  assert.match(text, /Ein Bild vom Zeppelin/);
});

test("the reader keeps structure and emphasis but no fonts, sizes, colours or classes", () => {
  const html = '<div class="article" style="font-family: Georgia"><h2 style="font-size: 30px">Heading</h2>' +
    '<p style="text-align: justify; color: #333" class="lead"><font face="Arial" size="4"><b>Bold</b> and <i>italic</i> text</font> with ' +
    '<span style="font-weight: bold; font-size: 14px">styled bold</span> and <span style="font-style: italic">styled italic</span>.</p>' +
    '<p align="center"><big>Big</big> <small>small</small> <u>underlined</u></p>' +
    '<table width="600" border="1"><tr><td width="50%" bgcolor="#eee">Cell</td></tr></table>' +
    '<img src="https://img.test/a.jpg" width="640" height="360" alt="A" style="float:left">' +
    '<style>p { font-size: 40px }</style><p id="note-1"><span id="fn">Footnote</span> <a href="#fn">1</a></p></div>';
  const cleaned = cleanReaderHtml(html, null);
  assert.doesNotMatch(cleaned, /style=|class=|face=|size=|color=|align=|bgcolor=|border=|<font|<span id="x"|<big|<small|<u>|<style/i);
  assert.match(cleaned, /<h2>Heading<\/h2>/);
  assert.match(cleaned, /<b>Bold<\/b> and <i>italic<\/i> text/);
  assert.match(cleaned, /<strong>styled bold<\/strong>/);
  assert.match(cleaned, /<em>styled italic<\/em>/);
  assert.match(cleaned, /<img src="https:\/\/img.test\/a.jpg" width="640" height="360" alt="A">/);
  assert.match(cleaned, /<table><tbody><tr><td>Cell<\/td>/);
  assert.match(cleaned, /<span id="fn">Footnote<\/span>/);
});

test("tracking attributes and unused ids are dropped while links, rel and lazy sources stay", () => {
  const html = '<p id="intro" data-id-ec="{&quot;a&quot;:1}" aria-label="x" role="note" onclick="track()">See <a href="https://shop.test/p?aff=1" rel="sponsored noopener" target="_blank" data-trk-label="x" aria-hidden="false">the offer</a> and <a href="#fn1">a note</a>.</p>' +
    '<h2 id="topic">Topic</h2><p id="fn1">Footnote</p><img src="data:image/gif;base64,R0lGOD" data-src="https://img.test/real.jpg" data-nimg="fill" alt="Real">';
  const cleaned = cleanReaderHtml(html, null);
  assert.doesNotMatch(cleaned, /data-id-ec|aria-|role=|onclick|data-trk|data-nimg|id="intro"|id="topic"/);
  assert.match(cleaned, /id="fn1"/);
  assert.match(cleaned, /rel="sponsored noopener"/);
  assert.match(cleaned, /target="_blank"/);
  assert.match(cleaned, /data-src="https:\/\/img.test\/real.jpg"/);
});

test("a section chip and a standalone date before the first paragraph are dropped, a short link later is not", () => {
  const lead = "<p>Der Widerstand gegen Künstliche Intelligenz und die dafür gebauten Rechenzentren nimmt stetig zu, wie mehrere Berichte zeigen.</p>";
  const head = '<p><a href="/netzpolitik">Netzpolitik</a></p><p>14.10.2026</p>';
  const cleaned = cleanReaderHtml(head + lead + '<p><a href="/mehr">Mehr dazu</a></p>', null);
  assert.doesNotMatch(cleaned, /Netzpolitik|14\.10\.2026/);
  assert.match(cleaned, /Widerstand gegen/);
  assert.match(cleaned, /Mehr dazu/);
});

test("a wrapper element's picture address replaces the placeholder image inside it", () => {
  const html = `<figure><a-img alt="Portrait" src="/imgs/71/portrait.png" width="810"><img alt="Portrait" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E" width="810"></a-img><figcaption>Portrait</figcaption></figure><p>Text</p>`;
  const stats: Record<string, number> = {};
  const cleaned = cleanReaderHtml(html, null, stats);
  assert.match(cleaned, /<img[^>]*src="\/imgs\/71\/portrait\.png"/);
  assert.doesNotMatch(cleaned, /a-img|data:image/);
  assert.match(cleaned, /<figcaption>Portrait<\/figcaption>/);
  assert.equal(stats["custom-image"], 1);
  const bare = cleanReaderHtml(`<p><a-img alt="Chart" src="https://cdn.example.test/chart.png"></a-img></p><p>More text here.</p>`);
  assert.match(bare, /<img[^>]*src="https:\/\/cdn\.example\.test\/chart\.png"[^>]*>/);
  assert.equal(cleanReaderHtml(`<p><img src="/photo.jpg"></p>`), `<p><img src="/photo.jpg"></p>`);
});

test("a link that holds one badge in two colour schemes keeps its label as text instead of two large images", () => {
  const stats: NoiseStats = {};
  const badge = '<p><a target="_blank" rel="nofollow" href="https://google.com/preferences/source?q=https://example.test" aria-label="Add Example as a preferred source on Google">' +
    '<img src="https://example.test/theme/badge-dark.png" alt="Add Example as a preferred source on Google">' +
    '<img src="https://example.test/theme/badge-light.png" alt="Add Example as a preferred source on Google"></a></p>';
  const html = BODY + '<ul><li><a href="https://amzn.to/x">Affiliate item</a></li></ul>' + badge + '<p><em>FTC: We use income earning auto affiliate links.</em></p>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /badge-(dark|light)\.png/);
  assert.doesNotMatch(cleaned, /Add Example as a preferred source on Google/);
  for (const kept of ["Affiliate item", "FTC: We use income earning", "ministry confirmed"]) assert.match(cleaned, new RegExp(kept));
  assert.equal(stats["image-variants"], 1);
  assert.equal(stats["boilerplate"], 1);
});

test("links with one image, with different images or with text next to the images stay as they are", () => {
  const same = '<a href="https://example.test/a"><img src="https://example.test/a.png" alt="Logo"></a>';
  const different = '<a href="https://example.test/b"><img src="https://example.test/1.png" alt="Front"><img src="https://example.test/2.png" alt="Back"></a>';
  const withText = '<a href="https://example.test/c"><img src="https://example.test/3.png" alt="Pic"><img src="https://example.test/4.png" alt="Pic"> Gallery</a>';
  const cleaned = cleanReaderHtml(BODY + `<p>${same}</p><p>${different}</p><p>${withText}</p>`, "Title");
  for (const src of ["a.png", "1.png", "2.png", "3.png", "4.png"]) assert.match(cleaned, new RegExp(src.replace(".", "\\.")));
});

test("variants without a label collapse to the first image", () => {
  const html = BODY + '<p><a href="https://example.test/s"><img src="https://example.test/dark.png"><img src="https://example.test/light.png"></a></p>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /dark\.png/);
  assert.doesNotMatch(cleaned, /light\.png/);
});

test("structured data standing as text and a lone date or reading time near the start do not reach the reader", () => {
  const ld = JSON.stringify({ "@context": "https://schema.org", "@type": "ImageObject", url: "https://example.test/a.jpg", caption: "Ein Airbus über der Landebahn" });
  const stats: NoiseStats = {};
  const html = '<header><p>Die Lufthansa hat ihrem ersten Airbus einen Namen gegeben. Der Langstreckenjet kommt Mitte November nach München, sein erster Linienflug ist für Dezember geplant.</p>' +
    '<p>15. Oktober 2026, 10:51 Uhr</p><custom-list :article="1"><p>2 min</p></custom-list>' +
    `<figure><img src="https://example.test/a.jpg" alt="x"><figcaption>Ein Airbus über der Landebahn</figcaption><component :is="'script'" type="application/ld+json">${ld}</component></figure></header>` +
    `<div>${ld}</div>` + BODY + '<p>Der Termin steht für den 3. Dezember 2026 fest, wie die Fluggesellschaft mitteilte.</p>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /@context|schema\.org/);
  assert.doesNotMatch(cleaned, /15\. Oktober 2026/);
  assert.doesNotMatch(cleaned, />2 min</);
  for (const kept of ["Die Lufthansa hat ihrem ersten Airbus", "Ein Airbus über der Landebahn", "ministry confirmed", "Der Termin steht für den 3. Dezember 2026 fest"]) assert.match(cleaned, new RegExp(kept));
  assert.equal(stats["structured-data"], 2);
  assert.equal(stats["dateline"], 1);
  assert.equal(stats["reading-time"], 1);
});

test("dates and reading times inside the story stay", () => {
  const body = BODY + `<p>${"Weiterer Absatz mit ausreichend Text. ".repeat(25)}</p>` + '<p>Am 15. Oktober 2026 fiel die Entscheidung, die Frist läuft bis zum 3. Dezember 2026.</p><p>5 min</p><p>Oct 15, 2026</p>';
  const cleaned = cleanReaderHtml(body, "Title");
  assert.match(cleaned, /Am 15\. Oktober 2026 fiel die Entscheidung/);
  assert.match(cleaned, />5 min</, "far from the start a line like this may be part of the story");
  assert.match(cleaned, />Oct 15, 2026</);
});

test("a product card whose picture is a CSS background and whose price is a snapshot is dropped with its label", () => {
  const stats: NoiseStats = {};
  const card = '<div id="preview"><div class="header"><span>Produkthinweis</span></div><div class="content">' +
    '<div style="background: url(\'https://m.example.test/i/hue.jpg\') center center no-repeat; background-size: cover;"></div>' +
    '<div><span><a href="https://www.amazon.de/dp/B0FKH9CD5C?tag=x">Philips Hue Bridge Pro</a></span><span>88,89 EUR</span><span>99,99 EUR</span></div></div></div>';
  const html = BODY + card + '<p>Mehr dazu in der App-Beschreibung, die sich ausführlich mit den neuen Funktionen und der Bedienung beschäftigt.</p>' + card +
    '<p>Dieser Artikel enthält Affiliate-Links. Wer darüber einkauft unterstützt uns mit einem Teil des unveränderten Kaufpreises. <a href="https://example.test/affiliate">Was ist das?</a></p>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /Produkthinweis|Philips Hue|88,89|hue\.jpg/);
  for (const kept of ["ministry confirmed", "Mehr dazu in der App-Beschreibung", "Dieser Artikel enthält Affiliate-Links", "Was ist das?"]) assert.match(cleaned, new RegExp(kept));
  assert.equal(stats["product-card"], 2);
});

test("an image with a background inside a long text, or a price without a card, stays", () => {
  const shell = '<div style="background: url(https://example.test/hero.jpg)"></div>';
  const long = BODY + `<div>${shell}<p>${"Ein langer Absatz über die Preise. ".repeat(12)} Der Preis liegt bei 99 EUR. <a href="https://example.test/a">Mehr</a></p></div>`;
  assert.match(cleanReaderHtml(long, "Title"), /Der Preis liegt bei 99 EUR/);
  assert.match(cleanReaderHtml(BODY + '<p>Das Gerät kostet 199 EUR, mehr unter <a href="https://example.test/p">diesem Link</a>.</p>', "Title"), /kostet 199 EUR/);
});

const GAMESTAR_PLAYER = '<p><span><a href="https://www.gamestar.de/videos/wildwood,142205.html" data-videoid="142205" title="Wildwood im Trailer">' +
  '<span><span><img src="https://static.example.test/assets/images/play_icon.svg" alt="Video starten"></span><span><i></i>2:27</span></span></a></span>' +
  '<a href="https://www.gamestar.de/videos/wildwood,142205.html" title="Wildwood im Trailer"><span>Wildwood im Trailer</span></a></p>';

test("a player's play-button picture goes and its two links to the same video become one marked link", () => {
  const stats: NoiseStats = {};
  const cleaned = cleanReaderHtml(BODY + GAMESTAR_PLAYER, "Title", stats);
  assert.doesNotMatch(cleaned, /play_icon|2:27|<img/);
  assert.equal(cleaned.match(/<a /g)?.length, 1);
  assert.match(cleaned, /<a href="https:\/\/www\.gamestar\.de\/videos\/wildwood,142205\.html" title="Wildwood im Trailer" data-media="video">Wildwood im Trailer<\/a>/);
  assert.equal(stats["video"], 1);
});

test("a script-driven player button without an address is left out with its label", () => {
  const player = '<h3>Hier der zweite Trailer:</h3><div role="button" tabindex="0"><p>Watchmen - Trailer 2 (Deutsch)</p>' +
    '<p><img src="https://example.test/_next/static/abc.svg" alt="Abspielen" width="70" height="70"></p></div>';
  const cleaned = cleanReaderHtml(BODY + player + "<p>Die Handlung spielt im Jahr 1985, in dem Richard Nixon noch immer Präsident ist.</p>", "Title");
  assert.doesNotMatch(cleaned, /Watchmen|Abspielen|<img|role=/);
  assert.match(cleaned, /Hier der zweite Trailer/);
  assert.match(cleaned, /Richard Nixon/, "the article text around the player stays");
});

test("embedded players of the common video sites become a link, other embeds are left as they are", () => {
  const stats: NoiseStats = {};
  const html = BODY + '<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" title="Ein Clip" width="560"></iframe></div>' +
    '<iframe src="//player.vimeo.com/video/12345"></iframe><iframe src="https://www.example.test/widget"></iframe>' +
    '<video controls><source src="https://cdn.example.test/clip.mp4" type="video/mp4"></video>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.match(cleaned, /<a href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ" data-media="video">Ein Clip<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/vimeo\.com\/12345" data-media="video">Vimeo<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/cdn\.example\.test\/clip\.mp4" data-media="video">Video<\/a>/);
  assert.match(cleaned, /<iframe src="https:\/\/www\.example\.test\/widget"/);
  assert.doesNotMatch(cleaned, /youtube-nocookie|<source|<video/);
  assert.equal(stats["video"], 3);
});

test("pictures that merely have a play-like name inside running text are not taken for a player", () => {
  const html = BODY + '<p>Das <img src="https://example.test/photo.jpg" alt="Playstation 5"> ist zu sehen.</p>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /Playstation 5/);
});

test("a byline keeps its author and loses the date the reader already shows in its head", () => {
  const stats: NoiseStats = {};
  const html = '<p>von <a href="https://example.test/autor">Michael Bartl</a> I 15.10.2026 - 11:41</p>' + BODY + `<p>${"Wort ".repeat(220)}</p>` +
    "<p>von Anna Beispiel I 15.10.2026 - 11:41</p>";
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.match(cleaned, /^<p>von <a href="https:\/\/example\.test\/autor">Michael Bartl<\/a><\/p>/);
  assert.match(cleaned, /<p>von Anna Beispiel I 15\.10\.2026 - 11:41<\/p>/, "far from the start the line stays");
  assert.equal(stats["byline-date"], 1);
  assert.match(cleanReaderHtml("<p>Heute von Meier | 3. Mai 2026</p>" + BODY, "Title"), /Meier \| 3\. Mai 2026/, "only lines that begin as a byline");
});

test("standalone inline bylines lose repeated metadata in feed and extracted reader HTML", () => {
  const byline = 'von <a href="https://example.test/author">Hannes Könitzer</a> I 16.10.2026 - 12:14';
  const cases = [
    `<span class="submitted-by">von Hannes Könitzer I 16.10.2026 - 12:14</span><div>${BODY}</div>`,
    `<div><article><header><span property="dc:title" content="Title"></span></header><span>${byline}</span><div>${BODY}</div></article></div>`,
  ];
  for (const html of cases) {
    const stats: NoiseStats = {};
    const cleaned = cleanReaderHtml(html, "Title", stats, "Hannes Könitzer");
    assert.doesNotMatch(cleaned, /Hannes Könitzer|16\.10\.2026|12:14/);
    assert.match(cleaned, /ministry confirmed/);
    assert.equal(stats.byline, 1);
    assert.equal(cleanReaderHtml(cleaned, "Title", {}, "Hannes Könitzer"), cleaned);
  }
  const withoutAuthor = cleanReaderHtml(`<article><span>${byline}</span><div>${BODY}</div></article>`, "Title");
  assert.match(withoutAuthor, /Hannes Könitzer/);
  assert.doesNotMatch(withoutAuthor, /16\.10\.2026|12:14/);
});

test("inline author mentions inside prose and bylines far into the story are preserved", () => {
  const mention = '<span>von Hannes Könitzer I 16.10.2026 - 12:14</span>';
  for (const html of [
    `<p>Eine Meldung ${mention} wird hier besprochen.</p>${BODY}`,
    `<div>Eine Meldung ${mention} wird hier besprochen.${BODY}</div>`,
    `<div><strong>Eine Meldung </strong>${mention}<em> wird hier besprochen.</em>${BODY}</div>`,
    `${BODY}<p>${"More editorial text. ".repeat(50)}</p>${mention}`,
  ]) {
    assert.match(cleanReaderHtml(html, "Title", {}, "Hannes Könitzer"), /Hannes Könitzer I 16\.10\.2026 - 12:14/);
  }
});

test("a comment-rules block at the end of an article is left out of the reader with everything below it", () => {
  const stats: NoiseStats = {};
  const html = "<div>" + BODY + "<p>Der Film startet am 11. März 2027.</p><h2>Regeln für Kommentare:</h2><p>1. Seid nett zueinander.</p>" +
    "<p><strong>Nur angemeldete Benutzer können kommentieren.</strong></p></div>";
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.match(cleaned, /startet am 11\. März 2027/);
  assert.doesNotMatch(cleaned, /Regeln für Kommentare|Seid nett|angemeldete/);
  assert.equal(stats["comment-rules"], 1);
  const middle = cleanReaderHtml("<h2>Kommentarregeln</h2>" + BODY + "<p>" + "Wort ".repeat(400) + "</p>", "Title");
  assert.match(middle, /Kommentarregeln/, "a heading with plenty of text after it is not a footer");
});

test("an ad label with no ad behind it goes, an ad with content keeps its label", () => {
  const stats: NoiseStats = {};
  const bare = cleanReaderHtml(BODY + "<p>Anzeige</p><h3>Auch interessant:</h3><ul><li><a href=\"https://example.test/a\">Ein anderer Artikel</a></li></ul>", "Title", stats);
  assert.doesNotMatch(bare, /Anzeige/);
  assert.match(bare, /Auch interessant/);
  assert.equal(stats["empty-ad-label"], 1);
  const sponsored = cleanReaderHtml(BODY + '<p>Anzeige</p><p><a href="https://shop.test/x"><img src="https://shop.test/x.jpg" alt="Angebot"></a></p>', "Title");
  assert.match(sponsored, /Anzeige/);
  assert.match(cleanReaderHtml(BODY + "<p>Anzeige</p><p>Jetzt das Angebot entdecken (Affiliate-Link).</p>", "Title"), /Anzeige/, "text that follows is the ad");
});

test("the English forms of byline, comment rules and ad label are handled like the German ones", () => {
  const body = `<p>${"A long paragraph with plenty of text. ".repeat(8)}</p>`;
  assert.doesNotMatch(cleanReaderHtml("<p>By Anna Muster | Oct 15, 2026</p>" + body, "T"), /2026/);
  assert.match(cleanReaderHtml("<p>By Anna Muster | Oct 15, 2026</p>" + body, "T"), /By Anna Muster/);
  assert.doesNotMatch(cleanReaderHtml(body + "<h3>Comment Policy</h3><p>Be kind.</p>", "T"), /Policy|Be kind/);
  assert.doesNotMatch(cleanReaderHtml(body + "<h3>Community guidelines:</h3><p>Be kind.</p>", "T"), /guidelines/);
  for (const label of ["Advertisement", "Sponsored", "Sponsored content", "Ad", "Paid content"]) {
    assert.doesNotMatch(cleanReaderHtml(body + `<p>${label}</p><h3>Related</h3><ul><li><a href="https://example.test/a">Another story</a></li></ul>`, "T"), new RegExp(`<p>${label}</p>`), label);
  }
});

test("long product cards do not leave an orphan header in German, English or Japanese", () => {
  for (const label of ["Produkthinweis", "Produktempfehlung", "Product notice", "Product recommendation", "商品紹介", "商品案内", "製品紹介"]) {
    const name = "XREAL One Pro AR Brille mit X1 Chip, 171 Zoll 120Hz HD Display, Native 3DoF XR Brille 57 Grad Sichtfeld, X-Prism Optik und weiteres Zubehör".padEnd(205, "X");
    const content = `<div><div style="background: url(https://shop.test/product.jpg)"></div><div><a href="https://shop.test/product">${name}</a><span>599,00 EUR</span></div></div>`;
    const html = BODY + `<div><div><span>${label}</span></div>${content}</div><p>Dieser Artikel enthält Affiliate-Links.</p>`;
    const cleaned = cleanReaderHtml(html, "Title");
    assert.ok(!cleaned.includes(label), label);
    assert.doesNotMatch(cleaned, /XREAL|599,00/);
    assert.match(cleaned, /Dieser Artikel enthält Affiliate-Links/);
    assert.match(cleanReaderHtml(BODY + `<h2>${label}</h2><p>Ein redaktioneller Produkttest mit echten Informationen.</p>`, "Title"), new RegExp(label));
  }
});

test("empty nested ad slots disappear between story paragraphs in multiple languages", () => {
  for (const label of ["Anzeige", "Werbung", "Advertisement", "Advertising", "Ad", "Sponsored content", "広告", "広告掲載", "スポンサー記事", "PR"]) {
    const before = "Vor dem leeren Werbeplatz steht ein normaler Artikelabsatz.";
    const after = "Nach dem leeren Werbeplatz geht der Artikel unverändert weiter.";
    const slot = `<div class="ad"><span></span><div><div><font size="1">${label}</font><div id="slot"></div></div></div></div>`;
    const cleaned = cleanReaderHtml(BODY + `<p>${before}</p>${slot}<p>${after}</p>`, "Title");
    assert.ok(!cleaned.includes(label), label);
    assert.ok(cleaned.includes(before) && cleaned.includes(after));
    for (const ad of [
      '<a href="https://shop.test/ad">Jetzt kaufen / Buy now / 今すぐ購入</a>',
      '<img src="https://shop.test/ad.jpg">', '<iframe src="https://shop.test/ad"></iframe>',
      '<p>Ein gesponserter Beitrag. Sponsored article. スポンサーによる記事です。</p>',
    ]) {
      assert.ok(cleanReaderHtml(BODY + `<div>${label}<div></div>${ad}</div>`, "Title").includes(label), `${label}: ${ad}`);
    }
    assert.ok(cleanReaderHtml(BODY + `<p>${label}</p><p>Sponsored article / gesponserter Beitrag / 提供記事</p>`, "Title").includes(label));
  }
});

test("identical adjacent desktop and mobile photos collapse without losing surrounding text", () => {
  const image = '<img src="https://pictures.test/story.png" srcset="https://pictures.test/story.png?=1x 1x, https://pictures.test/story.png?=2x 2x" alt="">';
  for (const pair of [image + image, `<div>${image}</div><div>${image}</div>`, image + image + image, `<picture>${image}${image}</picture>`]) {
    const stats: NoiseStats = {};
    const cleaned = cleanReaderHtml(BODY + pair + '<p>Die Handlung geht hier weiter.</p>', "Title", stats);
    assert.equal((cleaned.match(/<img /g) ?? []).length, 1);
    assert.match(cleaned, /Die Handlung geht hier weiter/);
    assert.ok(stats["duplicate-image"] >= 1);
  }
});

test("image identity preserves query parameters, origins, paths, captions and editorial repetitions", () => {
  const image = '<img src="https://pictures.test/a/photo.jpg?id=1" alt="Photo">';
  for (const other of [
    '<img src="https://pictures.test/a/photo.jpg?id=2" alt="Photo">',
    '<img src="https://other.test/a/photo.jpg?id=1" alt="Photo">',
    '<img src="https://pictures.test/b/photo.jpg?id=1" alt="Photo">',
    '<img src="https://pictures.test/a/photo.jpg?id=1" alt="Different caption">',
    '<img src="https://pictures.test/a/photo.jpg?id=1" alt="Photo" srcset="https://pictures.test/other.jpg 2x">',
    `<p>Ein erklärender Absatz.</p>${image}`, `<figcaption>Bildunterschrift / Caption / 写真説明</figcaption>${image}`,
    `<video src="https://pictures.test/movie.mp4"></video>${image}`,
  ]) assert.equal((cleanReaderHtml(BODY + image + other, "Title").match(/<img /g) ?? []).length, 2, other);
  const links = `<a href="https://example.test/one">${image}</a><a href="https://example.test/two">${image}</a>`;
  assert.equal((cleanReaderHtml(BODY + links, "Title").match(/<img /g) ?? []).length, 2);
});


test("labels left in otherwise empty wrappers after extraction are removed without stripping disclosures", () => {
  for (const label of ["Anzeige", "Advertisement", "広告", "Produkthinweis", "Product notice", "商品紹介"]) {
    const html = BODY + `<div><p><span>${label}</span></p></div><p>Hier geht der redaktionelle Text weiter.</p>`;
    assert.ok(!cleanReaderHtml(html, "Title").includes(label), label);
  }
  for (const label of ["Sponsored content", "Paid content", "Advertorial", "Gesponsert", "スポンサー記事", "PR"]) {
    const html = BODY + `<div><p>${label}</p></div><p>Der zugehörige gesponserte Artikel.</p>`;
    assert.ok(cleanReaderHtml(html, "Title").includes(label), label);
  }
});

test("prefixed datelines without <time> and <picture> source wrappers are cleaned near the start", () => {
  const stats: NoiseStats = {};
  const html = "<picture><source type=\"image/webp\" srcset=\"https://images.example.test/a/16x9-big/photo.webp?width=640\"><img src=\"https://images.example.test/b/16x7/photo.jpg?width=1280\" alt=\"Photo\"></picture>" +
    "<p>Stand: 19.10.2026 • 14:34 Uhr</p>" +
    "<p>Updated: Oct 19, 2026 • 2:34 pm</p>" +
    BODY;
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /Stand:|Updated:|<picture|<source/);
  assert.match(cleaned, /<img src="https:\/\/images\.example\.test\/b\/16x7\/photo\.jpg\?width=1280" alt="Photo">/);
  assert.equal(stats.dateline, 2);
});


test("social posts become one marked link to the post, a placeholder without an address goes", () => {
  const stats: NoiseStats = {};
  const html = BODY +
    '<blockquote class="instagram-media" data-instgrm-permalink="x"><div><a href="https://www.instagram.com/p/DAbc_12-x/?utm_source=ig_embed"><svg viewBox="0 0 60 60"><path d="M0 0"/></svg></a></div></blockquote>' +
    '<blockquote class="twitter-tweet"><p lang="de">Ein kurzer Beitrag über die neue Regel.</p>&mdash; Ministerium (@bmx) <a href="https://twitter.com/bmx">Profil</a> <a href="https://twitter.com/bmx/status/1234567890?ref_src=twsrc">1. November 2026</a></blockquote>' +
    '<blockquote class="tiktok-embed" cite="https://www.tiktok.com/@user/video/7111111111"><section><a href="https://www.tiktok.com/@user">@user</a></section></blockquote>' +
    '<blockquote class="instagram-media"><div>Nothing to link here</div></blockquote>' +
    '<iframe src="https://open.spotify.com/embed/episode/abc123XYZ" title="Folge 12"></iframe>' +
    '<iframe src="https://platform.twitter.com/embed/Tweet.html?id=987654321"></iframe>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.doesNotMatch(cleaned, /<blockquote|<svg|<iframe/);
  assert.match(cleaned, /<a href="https:\/\/www\.instagram\.com\/p\/DAbc_12-x\/" data-media="social" data-source="Instagram">Instagram<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/twitter\.com\/bmx\/status\/1234567890" data-media="social" data-source="X">Ein kurzer Beitrag über die neue Regel\.<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/www\.tiktok\.com\/@user\/video\/7111111111" data-media="social" data-source="TikTok">TikTok<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/open\.spotify\.com\/episode\/abc123XYZ" data-media="audio" data-source="Spotify">Folge 12<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/x\.com\/i\/status\/987654321" data-media="social" data-source="X">X<\/a>/);
  assert.equal(stats["social"], 6);
});

test("an embed held back by a consent plugin becomes a link to its video, the notice and legal text go", () => {
  const stats: NoiseStats = {};
  const html = BODY + '<figure class="wp-block-embed is-provider-youtube"><div class="wp-block-embed__wrapper"><div class="embed-privacy-container is-disabled" data-embed-provider="youtube">' +
    '<button class="embed-privacy-enable screen-reader-text">Display content from YouTube</button><div class="embed-privacy-overlay"><p>An dieser Stelle befindet sich ein externer Inhalt von YouTube.</p>' +
    '<p>Ich bin damit einverstanden, dass mir dieser externe Inhalt angezeigt wird.</p></div><div class="embed-privacy-content">' +
    '<script type="pmdelayedscript">var _oembed_x = \'{\\"embed\\":\\"&lt;iframe title=&quot;Vigil&quot; width=&quot;780&quot; src=&quot;https:\\\\/\\\\/www.youtube-nocookie.com\\\\/embed\\\\/Ea1eWarxdxQ?feature=oembed&quot;&gt;&lt;\\\\/iframe&gt;\\"}\';</script></div></div></div></figure>' +
    '<div class="embed-privacy-container" data-embed-provider="twitter"><p>Externer Inhalt</p></div>' +
    '<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">https://youtu.be/AbCdEf12345</div></figure>';
  const cleaned = cleanReaderHtml(html, "Title", stats);
  assert.match(cleaned, /<a href="https:\/\/www\.youtube\.com\/watch\?v=Ea1eWarxdxQ" data-media="video" data-source="YouTube">Vigil<\/a>/);
  assert.match(cleaned, /<a href="https:\/\/www\.youtube\.com\/watch\?v=AbCdEf12345" data-media="video" data-source="YouTube">YouTube<\/a>/);
  assert.doesNotMatch(cleaned, /externer Inhalt|einverstanden|Display content|embed-privacy|Externer Inhalt/i);
  assert.equal(stats["consent-embed"], 3);
});

test("the Japanese forms of play labels and consent notices are handled like German and English", () => {
  const body = `<p>${"これは長い本文の段落です。十分に文章が含まれています。".repeat(8)}</p>`;

  // Play label & video
  const playOverlay = '<a href="https://example.test/video"><img src="https://example.test/thumb.jpg" alt="動画を再生"></a>';
  const cleanedPlay = cleanReaderHtml(body + playOverlay, "タイトル");
  assert.match(cleanedPlay, /data-media="video"/);

  // Consent placeholder
  const consentHtml = body + "<div><p>おすすめの外部コンテンツ</p><p>外部コンテンツの読み込みに同意する</p></div>";
  const cleanedConsent = cleanReaderHtml(consentHtml, "タイトル");
  assert.doesNotMatch(cleanedConsent, /おすすめの外部コンテンツ|外部コンテンツの読み込みに同意する/);
});

test("a consent wall and tracking choice at the end of the article are removed", () => {
  const body = `<p>${"Dies ist ein längerer Absatz der eigentlichen redaktionellen Geschichte. ".repeat(6)}</p>` +
    "<p><strong>Kanntet ihr diese Fakten schon?</strong></p>";
  const tail = '<p><img src="https://pixel.test/track.gif" width="1" height="1" alt=""></p>' +
    '<ul><li><a href="https://example.test/a">Artikel</a></li><li><a href="https://example.test/b">News</a></li><li><a href="https://example.test/c">Anime</a></li></ul>' +
    '<div><p><i></i> wird geladen ...</p></div>' +
    '<div><h2>Willkommen bei GamePro!</h2><p><img src="https://example.test/logo.svg" alt="Logo"></p></div>' +
    '<hr><div><h3>Weiter mit Werbung</h3><p>Wie gewohnt mit personalisierter Werbung, Werbespots und Tracking. In den <a href="#">Datenschutzoptionen</a> kannst du deine Einstellungen anpassen.</p></div>' +
    '<div><p>Für die Weiterentwicklung unseres Angebotes erheben wir personenbezogene Daten gemäß DSGVO und TDDDG.</p></div>';

  const cleaned = cleanReaderHtml(body + tail, "Kikis Abenteuer");
  assert.match(cleaned, /Kanntet ihr diese Fakten schon\?/);
  for (const removed of ["Weiter mit Werbung", "Willkommen bei GamePro", "Datenschutzoptionen", "wird geladen", "track.gif"]) {
    assert.ok(!cleaned.includes(removed), `reader should remove: ${removed}`);
  }
  assert.doesNotMatch(cleaned, /<ul|<ol/);
});

test("the marks of a media link survive a second pass over already cleaned HTML", () => {
  const once = cleanReaderHtml(BODY + '<blockquote class="twitter-tweet"><p>Hallo Welt</p><a href="https://x.com/a/status/123">x</a></blockquote>', "Title");
  assert.match(once, /data-media="social" data-source="X"/);
  assert.equal(cleanReaderHtml(once, "Title"), once);
});

test("consent notices of other sites go, and an embed kept as base64 in an attribute is found", () => {
  const encoded = Buffer.from('<blockquote class="instagram-media"><a href="https://www.instagram.com/reel/DezVcSbOXq6/?utm_source=ig_embed">Ein Beitrag</a></blockquote>').toString("base64");
  const html = BODY +
    `<div class="embed-wrapper" data-embed-code='${encoded}' data-embed-provider="instagram"><span>Externer Inhalt</span><span>An dieser Stelle befindet sich ein von unserer Redaktion empfohlener Inhalt von Instagram.</span></div>` +
    '<div><p>Empfohlener redaktioneller Inhalt</p><p>An dieser Stelle finden Sie einen von unseren Redakteuren ausgewählten, externen Inhalt, der den Artikel anreichert.</p>' +
    '<p>Externen Inhalt anzeigen</p><p>Ich bin damit einverstanden, dass mir der externe Inhalt angezeigt wird. Damit können Daten an Drittplattformen übermittelt werden.</p></div>' +
    '<div><p>Ein Klick für den Datenschutz</p><p>Für die Darstellung nutzen wir die Software von Datawrapper. Erst wenn Sie hier klicken, werden die Grafiken nachgeladen.</p></div>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /href="https:\/\/www\.instagram\.com\/reel\/DezVcSbOXq6\/" data-media="social" data-source="Instagram"/);
  assert.doesNotMatch(cleaned, /Redakteuren|Datenschutz|Externen? Inhalt|einverstanden|Datawrapper/);
});

test("metadata-only video landing pages become cards while editorial video articles stay intact", () => {
  const url = "https://publisher.test/video/video-123.html";
  for (const label of ["Video", "Video report", "動画ニュース"]) {
    const html = '<header><nav>Navigation</nav></header><main><p>' + label + '</p><p>Stand: 28.10.2026 • 12:19 Uhr</p><img src="https://cdn.test/poster.jpg"><p>Newsroom, Channel One, 28.10.2026 • 12:00 Uhr</p><ul><li><a href="/topic">Topic</a></li></ul><nav>Facebook WhatsApp Mail Drucken</nav></main>';
    const cleaned = cleanReaderHtml(html, "A video title", {}, null, url);
    assert.match(cleaned, /data-media="video"/);
    assert.match(cleaned, /Newsroom, Channel One/);
    assert.doesNotMatch(cleaned, /Navigation|Facebook|WhatsApp|Drucken|Topic|Stand:/);
    assert.equal(cleanReaderHtml(cleaned, "A video title", {}, null, url), cleaned);
    const article = html.replace("</main>", BODY + "</main>");
    assert.doesNotMatch(cleanReaderHtml(article, "A video title", {}, null, url), /data-media="video"/);
    assert.match(cleanReaderHtml(article, "A video title", {}, null, url), /ministry confirmed/);
    assert.doesNotMatch(cleanReaderHtml(html, "Text page", {}, null, "https://publisher.test/news/story"), /data-media="video"/);
  }
});

test("a section label followed by an explicit time element is a repeated dateline", () => {
  for (const label of ["News", "Nachrichten", "ニュース"]) {
    const cleaned = cleanReaderHtml('<p>' + label + ' <time datetime="2026-10-28T10:30:00+01:00">28.10.2026 um 10:30 Uhr</time></p>' + BODY);
    assert.doesNotMatch(cleaned, /<time/);
    assert.match(cleaned, /ministry confirmed/);
  }
});


test("plain feed summaries lose leading bylines, filenames and credits before leads are chosen", () => {
  const body = "Der Schauspieler, Regisseur und Drehbuchautor Walter Koenig ist am vergangenen Sonntag verstorben.";
  const bylines = [
    "von Michael Bartl I 28.10.2026 - 10:50",
    "By Michael Bartl | October 28, 2026 - 10:50",
    "執筆：山田 太郎 | 2026年10月28日 - 10:50",
  ];
  for (const byline of bylines) {
    const snippet = byline + "\n\n pavel_chekov_walter_koenig.jpg\n\n©Paramount\n\n" + body;
    assert.equal(cleanSnippet(snippet), body);
    assert.equal(leadText({ html: "<p>" + body + "</p>", snippet }), body);
  }
  for (const marker of ["AKTUALISIERT", "UPDATE", "更新"]) {
    const snippet = `By Jane Doe | October 28, 2026 - 10:50\n\n${marker}\n\n3 body problem series_example.jpg\n\n© Studio\n\n${body}`;
    assert.equal(cleanSnippet(snippet), `${marker}\n${body}`);
    assert.equal(cleanSnippet(cleanSnippet(snippet)), `${marker}\n${body}`);
  }
  assert.equal(cleanSnippet("UPDATE\nThe file photo.jpg was released today.\nphoto.jpg\n© Studio"), "UPDATE\nThe file photo.jpg was released today.\nphoto.jpg\n© Studio");
  for (const credit of ["© Example Bros.", "(c) Example Co., Ltd.", "© 株式会社サンプル."]) {
    assert.equal(cleanSnippet(`photo.jpg\n${credit}\n${body}`), body);
  }
  assert.equal(cleanSnippet(`© copyright is discussed in this article.\n${body}`), `© copyright is discussed in this article.\n${body}`);
  assert.equal(cleanSnippet(`${body}\nphoto.jpg\n© Example Bros.`), `${body}\nphoto.jpg\n© Example Bros.`);
  assert.equal(cleanSnippet("A report about image metadata.\nphoto.jpg\n©Photo agency"), "A report about image metadata.\nphoto.jpg\n©Photo agency");
  assert.equal(cleanSnippet("By Michael Bartl, the discussion had changed."), "By Michael Bartl, the discussion had changed.");
  assert.equal(cleanSnippet("© copyright is discussed in this article."), "© copyright is discussed in this article.");
});

test("empty list items and gutted image-only lists are removed while real lists keep their items", () => {
  const gutted = BODY + '<div><header></header><ol><li><a href="https://example.test/other"><img src="https://example.test/thumb.jpg" alt="Story"></a></li><li></li><li></li><li></li></ol></div>';
  const cleanedGutted = cleanReaderHtml(gutted);
  assert.doesNotMatch(cleanedGutted, /<ol|<li|thumb\.jpg|<header/);
  assert.match(cleanedGutted, /ministry confirmed/);

  const partial = BODY + "<ul><li>First item</li><li></li><li>Second item</li></ul>";
  const cleanedPartial = cleanReaderHtml(partial);
  assert.match(cleanedPartial, /<ul><li>First item<\/li><li>Second item<\/li><\/ul>/);
  assert.equal(cleanReaderHtml(cleanedPartial), cleanedPartial);
});

test("inline breadcrumb trails near the start are removed in English, German and Japanese", () => {
  const trails = [
    '<p>You are here: <a href="/">Home</a> » <a href="/tech/">Tech</a> » <strong>Article Title</strong></p>',
    '<p>Du bist hier: <a href="/">Startseite</a> » <a href="/news/">News</a> » <strong>Beitrag</strong></p>',
    '<p>現在位置：<a href="/">ホーム</a> › <a href="/tech/">技術</a> › <strong>記事</strong></p>',
    '<p><a href="/">Home</a> › <a href="/tech/">Tech</a> › <strong>Article Title</strong></p>',
  ];
  for (const trail of trails) {
    const cleaned = cleanReaderHtml(trail + BODY);
    assert.doesNotMatch(cleaned, /Home|Startseite|ホーム|Article Title/);
    assert.match(cleaned, /ministry confirmed/);
  }
  const late = BODY + '<p>You are here: <a href="/">Home</a> » <a href="/tech/">Tech</a></p>';
  assert.match(cleanReaderHtml(late), /You are here:/, "a trail later in the article is not treated as a page breadcrumb");
});

test("leading author bio cards with avatar and biography are removed when the feed already names the author", () => {
  const bio = '<div><p><a href="https://example.test/authors/jane-doe"><img alt="Jane Doe" width="36" height="36" src="https://example.test/avatar.jpg"></a></p><div><p>Jane Doe</p><p>writes about tech news, reviews gadgets, and covers consumer hardware.</p></div></div>';
  const cleaned = cleanReaderHtml(bio + BODY, "Headline", {}, "Jane Doe");
  assert.doesNotMatch(cleaned, /Jane Doe|avatar\.jpg|writes about tech news/);
  assert.match(cleaned, /ministry confirmed/);

  const later = BODY + bio;
  assert.match(cleanReaderHtml(later, "Headline", {}, "Jane Doe"), /writes about tech news/, "an author bio card at the end of a long article is kept");
});

test("empty bylines with only a date and comment link near the start are removed in German, English and Japanese", () => {
  const cases = [
    '<p>Von &nbsp;|&nbsp;<time datetime="2026-11-15 13:31">15.11.2026 13:31 Uhr</time>&nbsp;|&nbsp;<a href="#comments">Kommentieren</a></p>',
    '<p>By | <time>Nov 15, 2026</time> | <a href="#comments">Comments</a></p>',
    '<p>著者 | 2026年11月15日 | <a href="#comments">コメント</a></p>',
  ];
  for (const line of cases) {
    const cleaned = cleanReaderHtml(line + BODY);
    assert.doesNotMatch(cleaned, /Kommentieren|Comments|コメント|15\.11\.2026|Nov 15/);
    assert.match(cleaned, /ministry confirmed/);
  }
  const withAuthor = '<p>Von Max Mustermann | 15.11.2026 13:31 Uhr</p>' + BODY;
  assert.match(cleanReaderHtml(withAuthor), /Von Max Mustermann/, "a byline that names an author stays when the feed has none");
});

test("single-paragraph consent placeholders over 400 chars keep their embed as a marked card in German, English and Japanese", () => {
  const de = '<p>Empfohlener redaktioneller Inhalt <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">https://www.youtube.com/watch?v=dQw4w9WgXcQ</a> ' +
    'An dieser Stelle findest du externe Inhalte von YouTube. Zum Schutz deiner persönlichen Daten werden externe Einbindungen erst angezeigt, ' +
    'wenn du dies durch Klick auf "Alle externen Inhalte laden" bestätigst: Ich bin damit einverstanden, dass mir externe Inhalte angezeigt werden. ' +
    'Damit werden personenbezogene Daten an Drittplattformen übermittelt. Mehr dazu in unserer <a href="/datenschutz/">Datenschutzerklärung</a>.</p>';
  const en = '<p>Recommended editorial content <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">https://www.youtube.com/watch?v=dQw4w9WgXcQ</a> ' +
    'Here you can find external content from YouTube. To protect your personal data, external embeds are only shown once you confirm loading them: ' +
    'I agree to external content being displayed to me. Personal data may be transmitted to third-party platforms. ' +
    'More information in our <a href="/privacy/">privacy policy</a>.</p>';
  const ja = '<p>おすすめの外部コンテンツ <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">https://www.youtube.com/watch?v=dQw4w9WgXcQ</a> ' +
    '外部コンテンツを表示するには、個人データが外部プラットフォームに送信されることに同意する必要があります。外部コンテンツの表示に同意する場合はこちらをクリックしてください。' +
    '詳細は<a href="/privacy/">プライバシーポリシー</a>をご確認ください。' + 'あ'.repeat(260) + '</p>';

  for (const consent of [de, en, ja]) {
    const cleaned = cleanReaderHtml(BODY + consent);
    assert.match(cleaned, /<a href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ" data-media="video" data-source="YouTube">YouTube<\/a>/);
    assert.doesNotMatch(cleaned, /Datenschutzerklärung|privacy policy|プライバシーポリシー/);
    assert.equal(cleanReaderHtml(cleaned), cleaned, "cleaning must be idempotent");
  }
});

test("preferred-source, Google News and app-download calls with badge images at the end are removed in German, English and Japanese", () => {
  const de = BODY +
    '<div><p>Füge Beispielzeitung bei Google als bevorzugte Quelle hinzu, um mehr News zu sehen.</p>' +
    '<p><a href="https://example.test/pref"><img alt="Add as a preferred source on Google" src="https://example.test/a.png"></a></p></div>' +
    '<div><p>Noch mehr News? Dann folge Beispielzeitung bei Google News oder hol dir unsere App.</p>' +
    '<p><a href="https://example.test/play"><img alt="Beispielzeitung für Android bei Google Play" src="https://example.test/b.png"></a></p>' +
    '<p><a href="https://example.test/gnews"><img alt="Beispielzeitung bei Google News folgen" src="https://example.test/c.png"></a></p></div>';
  const ja = BODY +
    '<div><p>最新ニュースを見るにはGoogleでExample Newsを優先ソースとして追加してください。</p>' +
    '<p><a href="https://example.test/pref"><img alt="Googleで優先ソースとして追加" src="https://example.test/a.png"></a></p></div>' +
    '<div><p>さらに最新ニュース？GoogleニュースでExample Newsをフォローするか、公式アプリを入手。</p>' +
    '<p><a href="https://example.test/play"><img alt="Google PlayでExample Newsを入手" src="https://example.test/b.png"></a></p></div>';

  for (const sample of [de, ja]) {
    const dom = new JSDOM(`<!doctype html><html><body>${sample}</body></html>`);
    cleanPage(dom.window.document.body);
    const cleaned = dom.window.document.body.innerHTML;
    dom.window.close();
    assert.doesNotMatch(cleaned, /bevorzugte Quelle|Google News|Google Play|優先ソース|公式アプリ/);
    assert.match(cleaned, /ministry confirmed/);
  }
});

test("orphaned newsletter signup boxes in the second half are removed in German, English and Japanese", () => {
  const de = BODY + '<section><p>Kostenlos · der tägliche Beispiel-Newsletter</p><h2>Fakten direkt in dein Postfach.</h2><p>Jeden Morgen kostenlos und unabhängig.</p></section>';
  const en = BODY + '<section><p>Free · Daily Briefing Newsletter</p><h2>Facts directly in your inbox.</h2><p>Delivered every morning for free.</p></section>';
  const ja = BODY + '<section><p>無料・日刊ニュースレター</p><h2>毎朝の重要ニュースをメールボックスへ。</h2><p>毎日無料でお届けします。</p></section>';

  for (const sample of [de, en, ja]) {
    const cleaned = cleanReaderHtml(sample);
    assert.doesNotMatch(cleaned, /Postfach|inbox|メールボックス|Newsletter|ニュースレター/);
    assert.match(cleaned, /ministry confirmed/);
  }
});

test("standalone author profile avatars near the start are removed in German, English and Japanese", () => {
  const cases = [
    '<p><a href="https://example.test/korrespondenten/max-mustermann-100.html"><img alt="Max Mustermann" src="https://example.test/avatar.jpg"></a></p>',
    '<p><a href="https://example.test/correspondents/jane-doe"><img alt="Jane Doe" src="https://example.test/avatar.jpg"></a></p>',
    '<p><a href="https://example.test/著者/tanaka"><img alt="田中太郎" src="https://example.test/avatar.jpg"></a></p>',
  ];
  for (const avatar of cases) {
    const cleaned = cleanReaderHtml(avatar + BODY);
    assert.doesNotMatch(cleaned, /avatar\.jpg/);
    assert.match(cleaned, /ministry confirmed/);
  }
  const galleryPhoto = '<p><a href="https://example.test/gallery/1"><img alt="A robot in a lab" src="https://example.test/photo.jpg"></a></p>' + BODY;
  assert.match(cleanReaderHtml(galleryPhoto), /photo\.jpg/, "a normal linked photo at the start stays");
});

test("standalone section or aside holding only an ad label is removed even before an author card in DE, EN and JA", () => {
  const after = '<div><p><a href="https://example.test/author/jane"><img alt="Jane" src="https://example.test/jane.jpg"></a></p><p>Author bio text.</p></div>';
  for (const label of ["Anzeige", "Advertisement", "広告"]) {
    const html = `${BODY}<section><p>${label}</p></section>${after}`;
    const cleaned = cleanReaderHtml(html);
    assert.doesNotMatch(cleaned, new RegExp(label));
    assert.match(cleaned, /Author bio text/);
  }
});

test("with-your-consent external video notices are removed in German, English and Japanese", () => {
  const cases = [
    '<p>Mit Ihrer Zustimmung wird hier ein externes YouTube-Video (Example Corp) geladen.</p>',
    '<p>With your consent, an external YouTube video will be loaded here.</p>',
    '<p>同意すると、外部のYouTube動画が読み込まれます。</p>',
  ];
  for (const notice of cases) {
    const cleaned = cleanReaderHtml(BODY + notice);
    assert.doesNotMatch(cleaned, /Zustimmung|consent|同意すると/);
    assert.match(cleaned, /ministry confirmed/);
  }
});

test("orphaned recommendation headings with surrounding rules in the second half are removed in DE, EN and JA", () => {
  const after = "<p>Next section of the story continues here with real content.</p>";
  for (const heading of ["Topaktuell", "Trending Now", "関連記事"]) {
    const html = `${BODY}<hr><p><strong>${heading}</strong></p><hr>${after}`;
    const cleaned = cleanReaderHtml(html);
    assert.doesNotMatch(cleaned, new RegExp(heading));
    assert.doesNotMatch(cleaned, /<hr>/);
    assert.match(cleaned, /Next section of the story/);
  }
  const withList = `${BODY}<p><strong>Topaktuell</strong></p><ul><li><a href="https://example.test/a">Related article</a></li></ul>`;
  assert.match(cleanReaderHtml(withList), /Topaktuell/, "a heading followed by a real list stays");
});

test("standalone media type labels near the start are removed in DE, EN and JA", () => {
  for (const label of ["Bildbeitrag", "Bild", "Photo", "写真"]) {
    const cleaned = cleanReaderHtml(`<p>${label}</p>` + BODY);
    assert.doesNotMatch(cleaned, new RegExp(`^<p>${label}</p>`));
    assert.match(cleaned, /ministry confirmed/);
  }
});

test("standalone image filenames shown as headings or links are removed in reader HTML", () => {
  const html = '<h2><a href="/file/example-photo-01.jpg">example_photo_01.jpg</a></h2>' + BODY;
  const cleaned = cleanReaderHtml(html);
  assert.doesNotMatch(cleaned, /example_photo_01\.jpg/);
  assert.match(cleaned, /ministry confirmed/);
});

test("numeric and relative datelines, section kickers and pagers near the start are removed in DE, EN and JA", () => {
  const lines = ["2026-11-17", "2026.11.17 Tue", "2026-11-17 2026-11-17", "2026年11月17日 17時54分", "2026/11/17（火）", "17.11.2026 Di",
    "4分前", "vor 4 Minuten", "4 minutes ago", "gerade eben", "NEWS ｜ サウンド / 展覧会", "News | Sound / Exhibition", "Nachrichten | Technik / Netz", "1 / 1"];
  for (const line of lines) {
    const cleaned = cleanReaderHtml(`<p>${line}</p>` + BODY);
    assert.ok(!cleaned.includes(line), `the head line should be removed: ${line}`);
    assert.match(cleaned, /ministry confirmed/);
  }
  for (const kept of ["2026 was a year of change.", "He arrived 4 minutes ago and left.", "News | the new rules apply."]) {
    assert.ok(cleanReaderHtml(`<p>${kept}</p>` + BODY).includes(kept), `a sentence stays: ${kept}`);
  }
  assert.ok(cleanReaderHtml(BODY + BODY.replace(/ministry/g, "agency").replace(/Operators/g, "Providers").replace(/Critics/g, "Observers") + "<p>2026-11-17</p>").includes("2026-11-17"), "a date after the start of the text stays");
});

test("a dateline with a category link and a link to the story itself at the start are removed", () => {
  const withChip = cleanReaderHtml('<p><time datetime="2026-11-17T17:54:00+09:00">2026年11月17日 17時54分</time> <a href="https://example.test/c/ai/">AI</a></p>' + BODY);
  assert.doesNotMatch(withChip, /2026年11月17日|>AI</);
  const echo = cleanReaderHtml('<ul><li><a href="https://example.test/n/1">JUST IN Mayor resigns after twelve years in office (12:21)</a></li></ul>' + BODY, "Mayor resigns after twelve years in office");
  assert.doesNotMatch(echo, /JUST IN/);
  const stays = cleanReaderHtml('<p><a href="https://example.test/n/1">Mayor resigns after twelve years in office and announces a long list of plans for the coming months</a></p>' + BODY, "Mayor resigns after twelve years in office");
  assert.match(stays, /announces a long list/, "a longer line that merely contains the headline stays");
});

test("the tag cloud at the foot of a page and what follows it are removed in DE, EN and JA", () => {
  for (const heading of ["注目ワード", "Tags", "Schlagwörter"]) {
    const html = BODY + `<h3>${heading}</h3><p><a href="https://example.test/t/1">One</a><a href="https://example.test/t/2">Two</a></p><h2>Latest news</h2><ul><li><a href="https://example.test/n/1">Another story</a></li></ul>`;
    const cleaned = cleanReaderHtml(html);
    assert.doesNotMatch(cleaned, new RegExp(`${heading}|Another story|Latest news`), `tag cloud and tail go: ${heading}`);
    assert.match(cleaned, /ministry confirmed/);
  }
  const early = `<h3>Tags</h3><p>${"A long opening section. ".repeat(80)}</p>`;
  assert.match(cleanReaderHtml(early), /long opening section/, "a tag heading far from the end does not cut the story");
});

test("a saved video link labelled with the player's technical name shows the platform instead", () => {
  const html = '<p><a href="https://vimeo.com/1244728132" data-media="video">vimeo-player</a></p>' + BODY;
  assert.match(cleanReaderHtml(html), />Vimeo</);
  const named = '<p><a href="https://vimeo.com/1244728132" data-media="video">Making of the film</a></p>' + BODY;
  assert.match(cleanReaderHtml(named), /Making of the film/);
});

test("reddit atom feed layout tables unwrap prose and thumbnails while dropping forum footer chrome", () => {
  const stats: NoiseStats = {};
  const selfPost =
    '<table><tr>' +
    '<td><a href="https://www.reddit.com/r/swift/comments/abc123/test/"><img src="https://b.thumbs.redditmedia.com/thumb.jpg" alt="Post thumbnail"></a></td>' +
    '<td><!-- SC_OFF --><div class="md"><p>Here is a detailed write-up about Swift concurrency.</p><p>Second paragraph with details.</p></div><!-- SC_ON -->' +
    '<br> submitted by <a href="https://www.reddit.com/user/developer">/u/developer</a> <br>' +
    '<span><a href="https://www.reddit.com/r/swift/comments/abc123/test/">[link]</a></span> ' +
    '<span><a href="https://www.reddit.com/r/swift/comments/abc123/test/">[comments]</a></span></td>' +
    "</tr></table>";
  const cleanedSelf = cleanReaderHtml(selfPost, "Test", stats);
  assert.doesNotMatch(cleanedSelf, /<table|submitted by|\[link\]|\[comments\]|SC_OFF/);
  assert.match(cleanedSelf, /<img src="https:\/\/b\.thumbs\.redditmedia\.com\/thumb\.jpg"/);
  assert.match(cleanedSelf, /detailed write-up about Swift concurrency/);
  assert.equal(stats["reddit-post"], 1);
  assert.equal(cleanReaderHtml(cleanedSelf, "Test"), cleanedSelf, "second pass is idempotent");

  const linkPost =
    '<table><tr>' +
    '<td><!-- SC_OFF --><div class="md"></div><!-- SC_ON -->' +
    ' submitted by <a href="https://www.reddit.com/u/reader">/u/reader</a> ' +
    '<span><a href="https://www.example.com/articles/release-notes">[link]</a></span> ' +
    '<span><a href="https://www.reddit.com/r/swift/comments/def456/release/">[comments]</a></span></td>' +
    "</tr></table>";
  const cleanedLink = cleanReaderHtml(linkPost, "Release");
  assert.doesNotMatch(cleanedLink, /<table|submitted by|\[comments\]|\[link\]/);
  assert.match(cleanedLink, /↗ <a href="https:\/\/www\.example\.com\/articles\/release-notes">example\.com<\/a>/);
  assert.equal(cleanReaderHtml(cleanedLink, "Release"), cleanedLink, "link post second pass is idempotent");

  const normalTable = "<table><tr><td>Metric</td><td>42</td></tr></table>" + BODY;
  assert.match(cleanReaderHtml(normalTable, "Report"), /<table/);
});

test("derivedText and cleanSnippet remove scrape boilerplate, embeds and keep <br> spacing", () => {
  const withBr = "<p>Erhaltungszucht<br>Seltener Prinz-Alfred-Hirsch im Kölner Zoo geboren.</p>";
  assert.equal(derivedText(withBr), "Erhaltungszucht Seltener Prinz-Alfred-Hirsch im Kölner Zoo geboren.");

  const npr = cleanSnippet('Interview on trade policy. Download Embed <iframe src="https://www.npr.org/player/embed/12345"></iframe> More context follows.');
  assert.equal(npr, "Interview on trade policy. More context follows.");

  assert.equal(cleanSnippet("Sign in to your Polygon.com account Here is the actual game review text."), "Here is the actual game review text.");
  assert.equal(cleanSnippet("Audio will be available later today. Trade talks resumed in Geneva this morning."), "Trade talks resumed in Geneva this morning.");
  assert.equal(cleanSnippet("table of contents 40年にわたり続いた研究が新たな局面を迎えた。"), "40年にわたり続いた研究が新たな局面を迎えた。");
  assert.equal(cleanSnippet("Symbolbild - KI-generiert Künstliche Intelligenz wird im Krankenhaus getestet."), "Künstliche Intelligenz wird im Krankenhaus getestet.");
  assert.equal(cleanSnippet("Igor Bonifacic for Engadget The latest laptop ships next week with better battery life."), "The latest laptop ships next week with better battery life.");
  assert.equal(cleanSnippet("by Jess Weatherbed Illustration by Alex Castro / The Verge The feature rolls out today."), "The feature rolls out today.");
  assert.equal(cleanSnippet("Sheena Vasani writes about tech news, reviews gadgets, and covers gaming. The update launches tomorrow."), "The update launches tomorrow.");
  assert.equal(cleanSnippet("週刊東洋経済バックナンバー 最新号を読む（1/9号） 7分で読める 公開日時：2026/12/30 09:15 本文が始まる。 ...続きを読む 下に関連記事が続きます あなたにおすすめ"), "本文が始まる。");

  // False-positive guard: normal prose sentences stay intact.
  const prose = "The team built a tool for engineers to share notes reliably across time zones.";
  assert.equal(cleanSnippet(prose), prose);
  assert.equal(cleanSnippet("Accessibility, Testing, Tools and Performance matter for every web app."), "Accessibility, Testing, Tools and Performance matter for every web app.");

  // Audit follow-ups: credit/caption prefixes, Buy PR, inline tails, disclaimers, and reader chrome.
  assert.equal(cleanSnippet("PJ McDonnell/Shutterstock Whether you want to block distracting sites or fake pop-ups."), "Whether you want to block distracting sites or fake pop-ups.");
  assert.equal(cleanSnippet("Storage tanks stand in the evening sun. | Photo: Getty Images The administration announced new talks today."), "The administration announced new talks today.");
  assert.equal(cleanSnippet("Buy PR Buy PR イヤホンを長時間着けていると、耳への圧迫感が気になりませんか？"), "イヤホンを長時間着けていると、耳への圧迫感が気になりませんか？");
  assert.equal(cleanSnippet("Zahlreiche Gläubiger wollen ihr Geld zurück.weiterlesen auf t3n.de"), "Zahlreiche Gläubiger wollen ihr Geld zurück.");
  assert.equal(cleanSnippet("Apple revealed more details about the rollout today. more…"), "Apple revealed more details about the rollout today.");
  assert.equal(cleanSnippet("Reactions reflect sharply differing views. NPR does not offer or accept money for coverage or interviews."), "Reactions reflect sharply differing views.");

  const readerWithChrome =
    '<p>Wegfall von Tankrabatt Tankstellen rechnen mit Preissprung nach Silvester</p>' +
    '<p>Embed &lt;iframe src="https://www.npr.org/player/embed/1/2"&gt;&lt;/iframe&gt;</p>' +
    '<p>0 / 10 picked</p>' +
    '<p>Zum Jahreswechsel dürften Diesel und Benzin deutlich teurer werden. Wer sparen will, sollte vorher noch volltanken.</p>' +
    BODY +
    '<p>Copyright © ITmedia, Inc. All Rights Reserved.</p>' +
    '<p>Details</p><p>Last Updated</p><p>Location</p>';
  const cleanedChrome = cleanReaderHtml(readerWithChrome, "Tankstellen rechnen mit Preissprung nach Silvester");
  assert.doesNotMatch(cleanedChrome, /Wegfall von Tankrabatt|Embed <iframe|0 \/ 10 picked|All Rights Reserved|Last Updated/);
  assert.match(cleanedChrome, /Diesel und Benzin/);
});

test("derivedText skips headings, separates list items, drops standalone bylines and Bildquelle credits", () => {
  const ardHtml =
    "<h1>US-Außenminister Was Trumps Kuba-Vorgehen für Rubio bedeutet</h1>" +
    "<p>US-Außenminister Rubio ist der bekannteste Politiker des Landes mit kubanischen Wurzeln und gilt als eher vorsichtig in der Außenpolitik.</p>" +
    "<p>Von Cora Lanzerath</p>" +
    "<p>Dr. Doom. Oder sollten wir besser sagen: God Emperor Doom? Bildquelle: Disney/Marvel Studios</p>" +
    "<h2>Carl Icahn als Vorbild für Film-Finanzhai</h2>" +
    "<p>Von den DSV-Adlern schaffte es nur ein einziger Starter in die zweite Runde des Auftaktspringens in Oberstdorf.</p>";
  const text = derivedText(ardHtml, "Warum Rubio in der Kuba-Krise viel zu verlieren hat");
  assert.doesNotMatch(text, /Was Trumps Kuba-Vorgehen|Von Cora Lanzerath|Bildquelle|Carl Icahn als Vorbild/);
  assert.match(text, /US-Außenminister Rubio ist der bekannteste Politiker/);
  assert.match(text, /Von den DSV-Adlern schaffte es nur ein einziger Starter/);

  const liveblogHtml =
    "<p>Die wichtigsten Entwicklungen im Überblick und die neuesten Reaktionen aus mehreren Hauptstädten weltweit sowie Einschätzungen der Korrespondenten vor Ort:</p>" +
    "<ul><li>Lula bekundet Solidarität</li><li>Kim will weiter aufrüsten</li><li>Rubio: Wollen Kuba nicht übernehmen</li></ul>" +
    "<p>Weitere Informationen, Hintergründe und aktuelle Stimmen folgen fortlaufend im Laufe des Tages aus der Redaktion.</p>";
  assert.match(derivedText(liveblogHtml), /Lula bekundet Solidarität · Kim will weiter aufrüsten · Rubio: Wollen Kuba nicht übernehmen/);

  assert.equal(
    cleanSnippet("Auch für das Familienabo Von Nicolas 29. Dez. 2026 um 19:56 Uhr Apples Weihnachtsaktion geht in die letzte Runde."),
    "Apples Weihnachtsaktion geht in die letzte Runde.",
  );
  assert.equal(
    cleanSnippet("Dr. Doom. Oder sollten wir besser sagen: God Emperor Doom? Bildquelle: Disney/Marvel Studios Seit nunmehr zwei Wochen läuft der Film."),
    "Seit nunmehr zwei Wochen läuft der Film.",
  );
  assert.equal(
    cleanSnippet("People walk past a snow mound on Tuesday, Dec. 29, 2026, in Truckee, Calif. Brooke Hess-Homeier/AP hide caption LOS ANGELES — A series of monster storms arrived."),
    "LOS ANGELES — A series of monster storms arrived.",
  );
  assert.equal(
    cleanSnippet("Lauren E. Low CONTRACT RELEASEC26-019 NASA has selected X3M Systems, LLC for the award."),
    "NASA has selected X3M Systems, LLC for the award.",
  );
  assert.equal(
    cleanSnippet("APOD Astronomy Picture of the Day Discover the cosmos! Each day a different image or photograph of our fascinating universe is featured, along with a brief explanation written by a professional astronomer. Geminids Above the Road to a New Year Explanation: How does the Earth shower?"),
    "How does the Earth shower?",
  );
});

test("leadText does not treat ordinal dates, initials, or common abbreviations as sentence endings", () => {
  const tagesschau =
    "Zum Jahreswechsel dürften Diesel und Benzin deutlich teurer werden. Wer sparen will, sollte schnell noch volltanken, rät der Tankstellenverband. Der Tankstellen-Interessenverband sagt einen Preissprung bei Diesel und Benzin ab dem 1. Januar voraus. Super E10 koste ab Neujahr mutmaßlich um die zwei Euro, also etwa 20 Cent mehr als aktuell, sagte Verbandssprecher Herbert Rabl der Rheinischen Post. Beim Diesel gehe es wahrscheinlich hoch von aktuell etwa 2,05 Euro auf um die 2,30 Euro. \"Fahren Sie tanken\", rät Rabl Autofahrern. \".Am 30. Dezember vor 12 Uhr oder in der Nacht zu Silvester und am Silvestervormittag bis 12 Uhr sollten Autofahrer noch einmal tanken.";
  assert.equal(
    leadText({ snippet: tagesschau }, 555),
    "Zum Jahreswechsel dürften Diesel und Benzin deutlich teurer werden. Wer sparen will, sollte schnell noch volltanken, rät der Tankstellenverband. Der Tankstellen-Interessenverband sagt einen Preissprung bei Diesel und Benzin ab dem 1. Januar voraus. Super E10 koste ab Neujahr mutmaßlich um die zwei Euro, also etwa 20 Cent mehr als aktuell, sagte Verbandssprecher Herbert Rabl der Rheinischen Post. Beim Diesel gehe es wahrscheinlich hoch von aktuell etwa 2,05 Euro auf um die 2,30 Euro. \"Fahren Sie tanken\", rät Rabl Autofahrern.",
  );

  const abbrev =
    "Die Forschung schreitet in vielen Bereichen voran und liefert neue Erkenntnisse für den Alltag. Darauf weist Dr. Müller hin, wenn es z. B. um langfristige Studien und deren Bewertung durch unabhängige Teams geht.";
  const abbrevLead = leadText({ snippet: abbrev }, 128);
  assert.equal(
    abbrevLead,
    "Die Forschung schreitet in vielen Bereichen voran und liefert neue Erkenntnisse für den Alltag.",
  );

  const yearEnd =
    "Die neue Regelung gilt bundesweit für alle Betriebe mit mehr als zehn Mitarbeitenden im Jahr 2026. Danach soll sie anhand erster Erfahrungen aus der Praxis überprüft werden.";
  assert.equal(
    leadText({ snippet: yearEnd }, 120),
    "Die neue Regelung gilt bundesweit für alle Betriebe mit mehr als zehn Mitarbeitenden im Jahr 2026.",
  );
});

test("cleanSnippet removes leading Japanese update timestamps and repost notices", () => {
  assert.equal(
    cleanSnippet("(2026年12月30日 16:22更新) ことし最後の取引となった30日の東京株式市場。"),
    "ことし最後の取引となった30日の東京株式市場。",
  );
  assert.equal(
    cleanSnippet("2025年5月19日の記事を編集して再掲載しています。最新の環境に合わせて内容を更新しました。"),
    "最新の環境に合わせて内容を更新しました。",
  );
});

test("cleanReaderHtml removes sidebar headings followed by duration-only lists in DE, EN and JA", () => {
  const cases = [
    {
      label: "de",
      html: "<article><p>Erster Absatz.</p><div><p>Mehr zum Thema</p><ul><li><p>2 Min</p></li><li><p>4 Min</p></li><li><p>1 Min</p></li></ul></div><p>Zweiter Absatz.</p></article>",
      heading: "Mehr zum Thema",
      kept: ["Erster Absatz.", "Zweiter Absatz."],
      removed: ["2 Min", "4 Min", "1 Min"],
    },
    {
      label: "en",
      html: "<article><p>First paragraph.</p><div><p>Related articles</p><ul><li>2 min read</li><li>4 min read</li></ul></div><p>Second paragraph.</p></article>",
      heading: "Related articles",
      kept: ["First paragraph.", "Second paragraph."],
      removed: ["2 min read", "4 min read"],
    },
    {
      label: "ja",
      html: "<article><p>最初の段落です。</p><div><p>関連記事</p><ul><li>2分</li><li>4分</li></ul></div><p>次の段落です。</p></article>",
      heading: "関連記事",
      kept: ["最初の段落です。", "次の段落です。"],
      removed: ["2分", "4分"],
    },
  ];
  for (const row of cases) {
    const cleaned = cleanReaderHtml(row.html);
    assert.ok(!cleaned.includes(row.heading), `${row.label}: heading should be removed`);
    for (const part of row.kept) assert.ok(cleaned.includes(part), `${row.label}: kept text missing`);
    for (const part of row.removed) assert.ok(!cleaned.includes(part), `${row.label}: duration item should be removed`);
  }
});

test("Japanese publish date patterns match only intended separators", () => {
  assert.equal(cleanSnippet("公開日時: 2026/12/30 10:00 本文が続きます。"), "本文が続きます。");
  assert.equal(cleanSnippet("公開日時: 2026-12-30 本文が続きます。"), "本文が続きます。");
  assert.equal(cleanSnippet("公開日時：2026年12月30日 本文が続きます。"), "日 本文が続きます。");
  assert.equal(cleanSnippet("公開日時: 2026A12B30 本文が続きます。"), "公開日時: 2026A12B30 本文が続きます。");

  const withValidDate = derivedText("<p>公開日時: 2026/12/30</p>" + BODY, null);
  assert.doesNotMatch(withValidDate, /公開日時/);

  const withInvalidSep = derivedText("<p>公開日時: 2026A12B30</p>" + BODY, null);
  assert.match(withInvalidSep, /公開日時: 2026A12B30/);
});

test("newsletter intros, inline login prompts, German kickers, subheading separators, duplicate leads, and JA related markers are cleaned", () => {
  // EN & DE newsletter intros in cleanSnippet and cleanReaderHtml
  assert.equal(
    cleanSnippet("Good morning. You're reading the Up First newsletter. here to get it delivered to your inbox, and listen to the Up First podcast for all the news you need to start your day. Lawmakers met on Tuesday."),
    "Lawmakers met on Tuesday.",
  );
  assert.equal(
    cleanSnippet("Stay up to date with our Up First newsletter, sent every weekday morning. Fuel prices shifted in 2026."),
    "Fuel prices shifted in 2026.",
  );
  const deNewsletter = cleanReaderHtml("<p>Guten Morgen. Du liest den Morgen-Newsletter.</p>" + BODY);
  assert.doesNotMatch(deNewsletter, /Du liest den Morgen-Newsletter/);
  assert.match(deNewsletter, /ministry confirmed/);

  // Inline login prompts (EN/DE/JA)
  assert.equal(
    cleanSnippet("The Russo brothers released a new cut Sign in to your Polygon.com account The film returns to theaters."),
    "The Russo brothers released a new cut The film returns to theaters.",
  );
  assert.equal(
    cleanSnippet("Ein neuer Bericht Melde dich in deinem Example-Konto an Die Details folgen hier."),
    "Ein neuer Bericht Die Details folgen hier.",
  );
  assert.equal(
    cleanSnippet("新しい発表がありました。Example.jpアカウントにログインしてください。詳細は以下の通りです。"),
    "新しい発表がありました。詳細は以下の通りです。",
  );

  // Leading German section kicker words before prose
  assert.equal(cleanSnippet("Hintergrund Nach dem Militärschlag bleibt die Lage angespannt."), "Nach dem Militärschlag bleibt die Lage angespannt.");
  assert.equal(cleanSnippet("Marktbericht Ein turbulentes Börsenjahr geht zu Ende."), "Ein turbulentes Börsenjahr geht zu Ende.");
  assert.equal(cleanSnippet("Analyse Europas Währungshüter blicken vorsichtig nach vorn."), "Europas Währungshüter blicken vorsichtig nach vorn.");

  // Structural kicker removal and subheading separation in derivedText (needs >= 300 chars of body text)
  const longBody = "It took three spacewalks to complete the repair and restore cooling across the station modules while flight controllers monitored temperatures continuously from Houston and Munich during the winter maintenance window. ".repeat(2);
  assert.equal(
    derivedText(`<p>science</p><p>Three spacewalks = one restored cooling loop</p><p>${longBody}</p>`),
    `Three spacewalks = one restored cooling loop — ${longBody.trim()}`,
  );
  const arsBody = "2026 was a year of regulatory battles across multiple state courts as federal judges examined whether event contracts count as gambling under existing gaming statutes nationwide. ".repeat(2);
  assert.equal(
    derivedText(`<h2>Illegal gambling? No, this is just a swap</h2><p>${arsBody}</p>`),
    arsBody.trim(),
  );

  // Duplicate lead paragraph near the start (Sportschau style)
  const dup = "<p>Darts-Profi Max Hopp kämpfte sich stark ins Turnier zurück.</p>";
  const cleanedDup = cleanReaderHtml(dup + dup + BODY);
  assert.equal(cleanedDup.match(/Max Hopp kämpfte sich stark/g)?.length, 1);

  // Inline and standalone JA (関連記事)
  assert.equal(cleanSnippet("調査結果が公表された。(関連記事) 詳細は以下の通り。"), "調査結果が公表された。詳細は以下の通り。");
  assert.doesNotMatch(cleanReaderHtml("<p>(関連記事)</p>" + BODY), /関連記事/);
});

test("Japanese book-excerpt reprint notices and posted-at datelines are removed", () => {
  const reprint = "この記事は関根絵里（著）の書籍『カリフォルニアビジネス』（クロスメディア・パブリッシング、2026年）に、編集を加えて転載したものです（無断転載禁止）。なお、文中の内容・肩書などは全て出版当時のものです。";
  assert.equal(cleanSnippet(`${reprint} シリコンバレーの成長期に話を伺いました。`), "シリコンバレーの成長期に話を伺いました。");
  const cleanedReprint = cleanReaderHtml(`<p>${reprint}</p>` + BODY);
  assert.doesNotMatch(cleanedReprint, /編集を加えて転載したものです/);
  assert.match(cleanedReprint, /ministry confirmed/);

  const dateline = "2026.12.30 Wed posted at 16:10 JST";
  assert.equal(cleanSnippet(`${dateline} — 北京（CNN） キューバへの軍事攻撃を命じる前日。`), "北京（CNN） キューバへの軍事攻撃を命じる前日。");
  const cleanedDateline = cleanReaderHtml(`<p>${dateline}</p>` + BODY);
  assert.doesNotMatch(cleanedDateline, /posted at 16:10 JST/);
  assert.match(cleanedDateline, /ministry confirmed/);
});

test("leading em-dash, media prefixes, section tags, agency captions, follow promos, and inline reading-time bylines are stripped", () => {
  assert.equal(cleanSnippet("— Das in den Niederlanden ausgesprochene Verkaufsverbot."), "Das in den Niederlanden ausgesprochene Verkaufsverbot.");
  assert.equal(cleanSnippet("Video Die Towers aus Hamburg gewinnen am 14. Spieltag."), "Die Towers aus Hamburg gewinnen am 14. Spieltag.");
  assert.equal(cleanSnippet("Video Die 20-jährige Anna-Fay Scharfenberg sorgt für eine Überraschung."), "Die 20-jährige Anna-Fay Scharfenberg sorgt für eine Überraschung.");
  assert.equal(cleanSnippet("offbeat — BORK!BORK!BORK! Chrome wants Windows services."), "BORK!BORK!BORK! Chrome wants Windows services.");
  assert.equal(
    cleanSnippet("In an aerial view, Zorro Ranch is shown outside Santa Fe. Roberto E. Rosales/Getty Images North AmericaRoberto E. Rosales/Getty Images North America — Years after the probe began."),
    "Years after the probe began.",
  );
  assert.equal(
    cleanSnippet("— For all the latest news, follow NPR member stations, LAist and KQED in California. The New Years holiday could be memorable."),
    "The New Years holiday could be memorable.",
  );
  assert.equal(
    cleanSnippet("communal bathing in japan. thomai tsimpou December 30, 2026 11 min — Yuval Zohar talks about public space."),
    "communal bathing in japan. Yuval Zohar talks about public space.",
  );
});

test("removes 0x0 tracking pixels, raw scripts, icon-only buttons, empty headings and UI toolbars", () => {
  const html =
    '<p>Intro paragraph with real story text for testing cleanup rules cleanly.</p>' +
    '<img src="https://tracker.example/piwik.php?idsite=1" width="0" height="0" alt="">' +
    '<script async src="//www.instagram.com/embed.js"></script>' +
    '<button type="button"><svg viewBox="0 0 12 12"><path d="M0 0h12v12H0z"/></svg></button>' +
    '<h3></h3>' +
    '<ul><li><a href="#">Font Size</a><ul><li>S</li><li>M</li><li>L</li></ul></li><li>Print</li></ul>' +
    '<ul><li>merken</li><li>teilen</li><li>E-Mail</li></ul>' +
    '<ul><li>文字サイズ</li><li>印刷</li><li>共有</li></ul>' +
    '<p>Actual body sentence that must stay intact in the reader output.</p><p></p>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.doesNotMatch(cleaned, /piwik\.php|<script|<button|<h3|Font Size|Print|merken|teilen|文字サイズ|印刷/);
  assert.match(cleaned, /Intro paragraph with real story text/);
  assert.match(cleaned, /Actual body sentence that must stay intact/);
});

test("removes generic data-*-src lazy placeholders, dateline with reading time, Google add/Acast/follow footers and related colon headings", () => {
  const html =
    '<p><time datetime="2026-12-26">26. Dezember 2026</time> · 2 Min. Lesezeit</p>' +
    '<p><img src="data:image/svg+xml;base64,PHN2Zz4=" data-sco-src="https://cdn.example/photo.jpg" alt="Photo"></p>' +
    BODY +
    '<p>Add Example on Google:</p>' +
    '<p>Hosted on Acast. See acast.com/privacy for more information.</p>' +
    '<p>Auch interessant:</p><ul><li><a href="https://example.test/1">One</a></li><li><a href="https://example.test/2">Two</a></li></ul>' +
    '<p>Images ©Example ● Want to hear about Example’s latest articles? Follow us on Facebook and Twitter!</p>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /src="https:\/\/cdn\.example\/photo\.jpg"/);
  assert.doesNotMatch(cleaned, /data:image\/svg\+xml|2 Min\. Lesezeit|Add Example on Google|Hosted on Acast|Auch interessant|Follow us on Facebook/);
  assert.match(cleaned, /ministry confirmed/);
});

test("marks YouTube video URLs, Vimeo video URLs and Hacker News item URLs as feed_only", async () => {
  const { isFeedOnlyItem } = await import("../src/feeds/articleContent.js");
  assert.equal(isFeedOnlyItem({ link: "https://www.youtube.com/watch?v=7FQ-1j0UmYg" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://youtu.be/7FQ-1j0UmYg" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://vimeo.com/123456789" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://vimeo.com/channels/staffpicks/123456789" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://news.google.com/rss/articles/CBMiTEST123" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://news.ycombinator.com/item?id=51130681" }), true);
  assert.equal(isFeedOnlyItem({ link: "https://example.com/articles/story" }), false);
});

test("cleans ITmedia chrome, Medium footers, Quanta first-appeared, trailing Read More and netzpolitik license prefix", () => {
  const itmedia =
    '<div><p>公開 <time datetime="2026-12-24T08:49:52">2026年12月24日 08時49分</time></p><p>[ITmedia]</p></div>' +
    BODY +
    '<p>Copyright © ITmedia, Inc. All Rights Reserved.<br>本記事は制作段階でChatGPT等の生成系AIサービスを利用していますが、文責は編集部に帰属します。</p>' +
    '<div><p>SpecialPR</p></div>' +
    '<h2>この記事の著者</h2><div><p><img src="https://image.itmedia.co.jp/author/100720/logo.jpg" alt="岡田有花" width="180" height="180"></p></div>';
  const cleanedItmedia = cleanReaderHtml(itmedia, "Title");
  assert.doesNotMatch(cleanedItmedia, /2026年12月24日|SpecialPR|Copyright © ITmedia|この記事の著者/);
  assert.match(cleanedItmedia, /本記事は制作段階でChatGPT/);
  assert.match(cleanedItmedia, /ministry confirmed/);

  const mediumHtml = BODY + '<p><a href="https://example.test/post">Fact-Checking</a> was originally published in Netflix TechBlog on Medium, where people are continuing the conversation by highlighting and responding to this story.</p>';
  assert.doesNotMatch(cleanReaderHtml(mediumHtml), /was originally published in/);

  const nasaHtml = BODY + '<p><a href="https://www.nasa.gov/image-article/example/">Read More</a></p>';
  assert.doesNotMatch(cleanReaderHtml(nasaHtml), /Read More/);

  assert.equal(
    cleanSnippet("A breakthrough year in math. The post The Year Mathematics Changed Forever first appeared on Quanta Magazine"),
    "A breakthrough year in math.",
  );
  assert.equal(
    cleanSnippet("–   : Andreas Rasmussen - UnsplashWir haben unser Spendenziel erreicht!"),
    "Wir haben unser Spendenziel erreicht!",
  );
});

test("removes GIGAZINE related content list with leading bullet in paragraph heading", () => {
  const html =
    BODY +
    "<div><p><b>・関連コンテンツ</b></p><ul>" +
    '<li><p><a href="https://gigazine.net/news/20250918-a/"><img src="https://i.gzn.jp/img/a.jpg" alt=""></a></p></li>' +
    '<li><p><a href="https://gigazine.net/news/20210416-b/"><img src="https://i.gzn.jp/img/b.jpg" alt=""></a></p></li>' +
    "</ul></div>";
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /ministry confirmed/);
  assert.doesNotMatch(cleaned, /関連コンテンツ|i\.gzn\.jp\/img\/a\.jpg|i\.gzn\.jp\/img\/b\.jpg/);
});

test("removes short UI toggle buttons without media or links and keeps longer or linked buttons", () => {
  const html =
    '<button type="button">APOD<svg viewBox="0 0 12 12"><path d="M0 0h12v12H0z"/></svg></button>' +
    BODY +
    '<button type="button"><a href="https://example.test/doc">Open documentation</a></button>' +
    '<button type="button">This button unexpectedly wraps a long paragraph of readable story text that must stay intact.</button>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.doesNotMatch(cleaned, />APOD</);
  assert.match(cleaned, /Open documentation/);
  assert.match(cleaned, /long paragraph of readable story text/);
});

test("removes trailing Read full article and standalone comment links in the second half only", () => {
  const early =
    "<p>Opening paragraph with plenty of story context so the following link sits inside the first half of the article.</p>" +
    '<p><a href="https://example.test/story#comments">Comments</a></p>' +
    BODY +
    BODY +
    '<p><a href="https://example.test/story">Read full article</a></p>' +
    '<p><a href="https://example.test/story#comments">Comments</a></p>' +
    '<p><a href="https://example.test/story#comments">Kommentare</a></p>' +
    '<p><a href="https://example.test/story#comments">コメントを見る</a></p>';
  const cleaned = cleanReaderHtml(early, "Title");
  assert.equal((cleaned.match(/>Comments</g) ?? []).length, 1, "early comment link stays");
  assert.doesNotMatch(cleaned, /Read full article|Kommentare|コメントを見る/);

  const unlinked = BODY + "<h2>Comments</h2><p>Reader discussion summary paragraph inside the article itself.</p>";
  assert.match(cleanReaderHtml(unlinked, "Title"), /<h2>Comments<\/h2>/);
});

test("removes html comments, newsletter skip links, trailing follow/copyright lines, tag rows and orphan comments heading", () => {
  const html =
    '<a href="#EmailSignup-skip-link-12">skip past newsletter promotion</a>' +
    '<p id="EmailSignup-skip-link-12">after newsletter promotion</p>' +
    BODY +
    '<!-- <script type="text/javascript">var _gaq = _gaq || [];</script> --><!---->' +
    "<p>Found this article interesting? Follow us on Google News, Twitter and LinkedIn to read more exclusive content we post.</p>" +
    "<p>© 2001-2026 Ziff Davis, LLC., a Ziff Davis company. All Rights Reserved.</p>" +
    '<p><a rel="tag" href="https://example.test/tag/cocoa/">Cocoa</a> <a rel="tag" href="https://example.test/tag/ios/">iOS</a></p>' +
    "<h2><a></a>Comments</h2>";
  const cleaned = cleanReaderHtml(html, "Title");
  assert.doesNotMatch(cleaned, /<!--|<script|newsletter promotion|Found this article interesting|Ziff Davis|tag\/cocoa|Comments/i);
  assert.match(cleaned, /ministry confirmed/);

  const withSummary = BODY + "<h2>Comments</h2><p>Reader discussion summary paragraph inside the article itself.</p>";
  assert.match(cleanReaderHtml(withSummary, "Title"), /<h2>Comments<\/h2>/);
});

test("inlineCalls leaves mid-sentence subscribe links intact instead of mangling the sentence", () => {
  const html = BODY + '<div><b><a href="https://example.test/subscribe">Subscribe</a><strong> to Example Media for daily science dispatches, in-depth reporting, interviews, and discoveries from around the world.</strong></b></div>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /Subscribe.*to Example Media for daily science/i);
});

test("removes trailing 'The article ... appeared first on ...' footer cleanly while keeping preceding text", () => {
  const standalone = BODY + "<p>The article <a href=\"https://example.test/story\">Title</a> appeared first on <a href=\"https://example.test\">Example</a>.</p>";
  assert.doesNotMatch(cleanReaderHtml(standalone, "Title"), /appeared first on/i);

  const appended = BODY + '<p>Support independent arts publishing. The article <a href="https://example.test/story">Title</a> appeared first on <a href="https://example.test">Example</a>.</p>';
  const cleanedAppended = cleanReaderHtml(appended, "Title");
  assert.match(cleanedAppended, /Support independent arts publishing\./);
  assert.doesNotMatch(cleanedAppended, /appeared first on/i);

  const snippet = cleanSnippet("Support independent arts publishing. The article Title appeared first on Example.", "Title");
  assert.equal(snippet, "Support independent arts publishing.");
});

test("removes BBC-style byline metadata lists, empty rtl paragraphs and empty nbsp links", () => {
  const html =
    '<section><ul><li><ul><li>Author, </li><li>Role, Example Monitoring</li></ul></li><li><p>مدة القراءة: 6 دقائق</p></li></ul></section>' +
    '<p dir="rtl"></p><p>&nbsp;</p>' +
    '<p dir="rtl">هذا نص عربي طويل نسبياً يمثل فقرة من المقال يجب أن تبقى سليمة بالكامل داخل القارئ.</p>' +
    '<p><img src="https://example.test/photo.jpg" alt="Photo"></p>' +
    '<a href="https://example.test/feed.opml">&nbsp;</a>';
  const cleaned = cleanReaderHtml(html, "Title");
  assert.doesNotMatch(cleaned, /Author,|Role,|مدة القراءة|feed\.opml|<p dir="rtl"><\/p>|<p>&nbsp;<\/p>/i);
  assert.match(cleaned, /هذا نص عربي طويل/);
  assert.match(cleaned, /photo\.jpg/);
});

test("derivedText strips ruby annotations while cleanReaderHtml preserves them", () => {
  const html = '<p><ruby>羽田空港<rt>はねだくうこう</rt></ruby>で<ruby>雪<rp>（</rp><rt>ゆき</rt><rp>）</rp></ruby>を片づける訓練がありました。</p>';
  assert.match(cleanReaderHtml(html, "Title"), /<ruby>羽田空港<rt>はねだくうこう<\/rt><\/ruby>/);
  const plain = derivedText(html, "Title");
  assert.equal(plain, "羽田空港で雪を片づける訓練がありました。");
});

test("cleans Top-100 reader noise while keeping donation/support calls intact", () => {
  const html =
    '<header><p><a href="https://example.test/author/kat/">Kat Example</a> December 31, 2026 8 min</p></header>' +
    BODY +
    '<p>So verpassen Sie unsere Updates bei Google nicht mehr: Klicken Sie auf den Link, setzen Sie im Google-Menue das Haekchen neben example.de und speichern Sie.</p>' +
    '<p>Never miss our updates on Google News: follow Example Media in your preferences.</p>' +
    '<p>Googleニュースで最新記事を見逃さないようにフォローしてください。</p>' +
    '<img src="data:image/png;base64,AAAA" alt="tiny icon">' +
    '<p>None</p>' +
    '<section><div><p>Mentioned in this article</p></div><div><p><img src="https://example.test/cover.jpg" alt=""></p></div></section>' +
    '<p>Our best editor-vetted tech deals right now</p>' +
    '<p>Deals are selected by our commerce team</p>' +
    '<p>Donating = Loving</p>' +
    '<p>The Example has a free weekly newsletter. Sign up.</p>' +
    '<p><a href="https://example.test/typo">Report a typo</a></p>';
  const cleaned = cleanReaderHtml(html, "Title", {}, "Kat Example");
  assert.doesNotMatch(cleaned, /So verpassen Sie|Never miss our updates|見逃さない|data:image|Mentioned in this article|editor-vetted|commerce team|free weekly newsletter|Report a typo|Kat Example December/i);
  assert.doesNotMatch(cleaned, /<p>None<\/p>/);
  assert.match(cleaned, /Donating = Loving/);
  assert.match(cleaned, /ministry confirmed/);

  assert.equal(cleanReaderHtml('<a href="https://example.test/story"><img src="https://example.test/t.jpg"></a> None', "Title"), '<a href="https://example.test/story"><img src="https://example.test/t.jpg"></a>');
});

test("cleans Top-100 lead noise: glued bylines, img-alt captions, inline hide caption, ORCID headers, AFP-JIJI and #ad", () => {
  const bbcHtml =
    '<figure><p><img src="https://example.test/hero.jpg" alt="A commuter waiting at the station during the morning rush hour"></p><p>Image source, Getty Images</p></figure>' +
    '<div><p>ByJane Doe</p><p>Business reporter</p></div>' +
    '<p>The new rules take effect across the country on Monday after months of consultation with consumer groups and regulators. Companies must provide clearer cancellation notices before renewing annual plans, and customers gain a fourteen-day cooling-off period after free trials end.</p>';
  const bbcLead = derivedText(bbcHtml, "Title");
  assert.doesNotMatch(bbcLead, /ByJane Doe|Business reporter|Image source|commuter waiting/i);
  assert.match(bbcLead, /^The new rules take effect/);

  const nprHtml =
    '<div><img src="https://example.test/golf.jpg" alt="A golfer moves along the fairway past the stump of a felled tree in Washington."></div>' +
    '<div><p>A golfer moves along the fairway past the stump of a felled tree in Washington. <b><b>hide caption</b></b></p></div>' +
    '<p>The planning commission approved the renovation project after a heated public hearing late on Thursday evening. Opponents argued that the redesign threatens historic parkland, while supporters said upgrades are overdue after decades of deferred maintenance.</p>';
  assert.doesNotMatch(cleanReaderHtml(nprHtml, "Title"), /hide caption/i);
  assert.match(derivedText(nprHtml, "Title"), /^The planning commission approved/);

  const natureHtml =
    '<header><ul><li>Author Correction</li></ul><ul><li><a href="#a1">Alice Smith</a><sup>1</sup>, <a href="#a2">Bob Lee</a> ORCID: orcid.org/0000-0001-2345-6789<sup>2</sup></li></ul><p>Nature (2026) Cite this article</p></header>' +
    '<p>In the originally published article, an error occurred in the temperature calibration equation used for the deep-ocean measurements.</p>';
  assert.match(derivedText(natureHtml, "Title"), /^In the originally published article/);

  assert.equal(
    cleanSnippet("People gather in Tokyo on Thursday. | AFP-JIJI Reuters — TOKYO — Officials announced a new trade framework on Friday.", "Title"),
    "TOKYO — Officials announced a new trade framework on Friday.",
  );
  assert.equal(
    cleanSnippet("#ad ExampleCorp sponsored this video. Get 15% off with code DEMO: https://example.test/go (I may earn a commission.) Twenty practical tips worth trying this year.", "Title"),
    "Twenty practical tips worth trying this year.",
  );
});

test("cleans Japanese reader boilerplate, empty TOC paragraphs, datelines, and publisher tags without removing real prose", () => {
  const story = "東京都内で新しい交通システムの試験運用が始まり、利用者からは移動時間の短縮を評価する声が上がっている。今後の拡大に向けて関係機関が検証を進めている。";

  // 1. Google Search preferred-source callout (removed), editorial mention (kept).
  assert.doesNotMatch(
    cleanReaderHtml(`<p>${story}</p><p>Google検索で「毎日新聞」の記事を優先的に表示できます。</p>`, "Title"),
    /優先的に表示できます/,
  );
  assert.match(
    cleanReaderHtml(`<p>Google検索で情報を調べる利用者も多い。${story}</p>`, "Title"),
    /Google検索で情報を調べる/,
  );

  // 2. Reading-time + publish-date header line.
  const dated = cleanReaderHtml(`<p>12分で読める <time>公開日時：2027/01/01 10:00</time></p><p>${story}</p>`, "Title");
  assert.doesNotMatch(dated, /12分で読める|公開日時/);
  assert.match(dated, /新しい交通システム/);

  // 3. Related-box leftovers and orphan recommendation heading (removed without list, kept with list).
  const toyokeizai = cleanReaderHtml(`<p>${story}${story}</p><p>下に関連記事が続きます</p><h2>あなたにおすすめ</h2>`, "Title");
  assert.doesNotMatch(toyokeizai, /下に関連記事が続きます|あなたにおすすめ/);
  const withList = cleanReaderHtml(`<p>${story}${story}</p><h2>あなたにおすすめ</h2><ul><li><a href="https://example.jp/a">別記事A</a></li></ul>`, "Title");
  assert.match(withList, /あなたにおすすめ/);

  // 4. Series link and trailing orphan author heading (removed), author heading with bio (kept).
  const itmediaTail = cleanReaderHtml(
    `<p>${story}${story}</p><p><a href="https://www.itmedia.co.jp/news/series/1/">この連載の記事をもっと見る</a></p><p>この記事の著者</p>`,
    "Title",
  );
  assert.doesNotMatch(itmediaTail, /この連載の記事をもっと見る|この記事の著者/);
  const withBio = cleanReaderHtml(
    `<p>${story}${story}</p><p>この記事の著者</p><p>山田太郎：テックライターとして活動。</p>`,
    "Title",
  );
  assert.match(withBio, /この記事の著者/);
  assert.match(withBio, /山田太郎/);

  // 5. "Other articles by source" and WIRED-style trailing related pointer.
  assert.doesNotMatch(
    cleanReaderHtml(`<p>${story}${story}</p><p>仙台放送の他の記事</p>`, "Title"),
    /仙台放送の他の記事/,
  );
  assert.doesNotMatch(
    cleanReaderHtml(`<p>${story}${story}</p><p>※『WIRED』による<a href="https://wired.jp/tag/space/">宇宙の関連記事はこちら</a>。</p>`, "Title"),
    /関連記事はこちら/,
  );

  // 6. Empty TOC `<p>目次</p>` removed; TOC followed by a list stays.
  assert.doesNotMatch(cleanReaderHtml(`<p>目次</p><p>${story}</p>`, "Title"), /目次/);
  assert.match(cleanReaderHtml(`<p>目次</p><ul><li><a href="#s1">概要</a></li></ul><p>${story}</p>`, "Title"), /目次/);

  // 7. Bracketed publisher tag removed only when it matches the source host brand.
  const matchedTag = cleanReaderHtml(`<p>[ITmedia]</p><p>${story}</p>`, "Title", {}, null, "https://www.itmedia.co.jp/news/article/2612/31/1/");
  assert.doesNotMatch(matchedTag, /\[ITmedia\]/);
  const unmatchedTag = cleanReaderHtml(`<p>[PR TIMES]</p><p>${story}</p>`, "Title", {}, null, "https://www.itmedia.co.jp/news/article/2612/31/1/");
  assert.match(unmatchedTag, /\[PR TIMES\]/);
});

test("preserves details TOC lists, drops empty details, upgrades unsupported picture formats, and removes JS-required notices", () => {
  const tocHtml =
    '<details><summary>Contents 4 sections</summary><ol>' +
    '<li><a href="#s1">Section 1</a></li>' +
    '<li><a href="#s2">Section 2</a></li>' +
    '</ol></details><p>Long article body explaining the full technical background.</p>';
  const cleanedToc = cleanReaderHtml(tocHtml, "Title");
  assert.match(cleanedToc, /<details>/);
  assert.match(cleanedToc, /href="#s1"/);
  assert.match(cleanedToc, /href="#s2"/);

  const emptyDetails = cleanReaderHtml('<details><summary>Empty</summary></details><p>Story text stays.</p>', "Title");
  assert.doesNotMatch(emptyDetails, /<details>/);
  assert.match(emptyDetails, /Story text stays\./);

  const jxlPicture =
    '<figure><picture>' +
    '<source type="image/jxl" srcset="https://cdn.example.test/pic.jxl 1x">' +
    '<source type="image/avif" media="(max-width: 400px)" srcset="https://cdn.example.test/pic-sm.avif 1x">' +
    '<source type="image/avif" srcset="https://cdn.example.test/pic.avif 1x">' +
    '<source type="image/webp" media="(max-width: 400px)" srcset="https://cdn.example.test/pic-sm.webp 1x">' +
    '<source type="image/webp" srcset="https://cdn.example.test/pic-1x.webp 1x, https://cdn.example.test/pic-2x.webp 2x">' +
    '<img src="https://cdn.example.test/pic.jxl" alt="Diagram">' +
    '</picture></figure>';
  const cleanedJxl = cleanReaderHtml(jxlPicture, "Title");
  assert.doesNotMatch(cleanedJxl, /\.jxl/);
  assert.match(cleanedJxl, /src="https:\/\/cdn\.example\.test\/pic-2x\.webp"/);

  const jpgUntouched = cleanReaderHtml(
    '<picture><source type="image/webp" srcset="https://cdn.example.test/pic.webp"><img src="https://cdn.example.test/pic.jpg" alt="Photo"></picture>',
    "Title",
  );
  assert.match(jpgUntouched, /src="https:\/\/cdn\.example\.test\/pic\.jpg"/);

  const jsNotices = cleanReaderHtml(
    '<p>Article paragraph mentioning JavaScript frameworks in context.</p>' +
    '<p>(JavaScript is required to see this. Or maybe my stuff broke)</p>' +
    '<p>Bitte aktivieren Sie JavaScript, um diesen Inhalt zu sehen.</p>' +
    '<p>JavaScriptを有効にしてください。</p>',
    "Title",
  );
  assert.match(jsNotices, /Article paragraph mentioning JavaScript frameworks/);
  assert.doesNotMatch(jsNotices, /JavaScript is required|Bitte aktivieren Sie JavaScript|JavaScriptを有効にしてください/);
});

test("cleans German/EN/JA audit boilerplate, forms, dialogs, Deezer embeds, taxonomy rows, signup boxes, and ad custom elements while preserving editorial disclosures", () => {
  const story = "A detailed paragraph about science, software engineering, and European technology policy with enough length to serve as genuine article prose inside the reader. ".repeat(2);

  // 1. Google Preferred Source boxes (structural URL + small icon wrapper + linkless DE/EN text).
  const gBlock = cleanReaderHtml(
    `<p>${story}</p>` +
    `<div><p><img src="https://cdn.example.test/google_g.svg" width="44" height="44"></p>` +
    `<div><p>Example bei Google bevorzugt anzeigen</p>` +
    `<p>Lege example.de in deinem Google-Konto als bevorzugte Quelle fest - dann erscheinen unsere Artikel weiter oben.</p>` +
    `<p><a href="https://www.google.com/preferences/source?q=example.de">Als bevorzugte Quelle festlegen</a></p></div></div>`,
    "Title",
  );
  assert.match(gBlock, /detailed paragraph about science/);
  assert.doesNotMatch(gBlock, /bevorzugte Quelle|google_g\.svg/);

  const gInline = cleanReaderHtml(
    `<p>${story}</p><p>Ihr wollt mehr News? Einfach das <a href="https://www.google.com/preferences/source?q=example.de">Häkchen bei Example setzen</a>, uns als eure bevorzugte Quelle einstellen und fertig.</p>`,
    "Title",
  );
  assert.doesNotMatch(gInline, /bevorzugte Quelle|Häkchen/);

  const gLinkless = cleanReaderHtml(
    `<p>Set Example News as your preferred source on Google.</p><p>${story}</p>` +
    `<p>Hat dir der Beitrag gefallen? Folge uns auf MSN oder bevorzuge uns auf Google und verpasse keine Neuigkeit.</p>`,
    "Title",
  );
  assert.doesNotMatch(gLinkless, /preferred source|bevorzuge uns auf Google/);

  // 2. Interactive <form> and closed <dialog> removed; <dialog open> and prose-wrapping <form> kept.
  const formHtml = cleanReaderHtml(
    `<p>${story}</p><form action="/wp-comments-post.php" method="post"><p><label for="c">Kommentar *</label></p></form>` +
    `<dialog><p>Wie berechnen wir die Nährwerte?</p></dialog>` +
    `<dialog open><p>Important open disclosure stays visible.</p></dialog>`,
    "Title",
  );
  assert.doesNotMatch(formHtml, /<form|Kommentar \*|Wie berechnen wir die Nährwerte/);
  assert.match(formHtml, /Important open disclosure stays visible\./);

  // 3. Deezer iframe converts to audio card with clean Deezer label.
  const deezerHtml = cleanReaderHtml(
    `<p>${story}</p><iframe title="deezer-widget" src="https://widget.deezer.com/widget/dark/playlist/16134925543" frameborder="0"></iframe>`,
    "Title",
  );
  assert.doesNotMatch(deezerHtml, /<iframe/);
  assert.match(deezerHtml, /href="https:\/\/www\.deezer\.com\/playlist\/16134925543"/);
  assert.match(deezerHtml, /data-media="audio"/);
  assert.match(deezerHtml, /data-source="Deezer"/);
  assert.match(deezerHtml, />Deezer</);

  // 4. Widget error line and compact multi-block JS warning box (DE/EN/JA).
  const widgetErr = cleanReaderHtml(
    `<p>${story}</p><div><h2>Weitere Beiträge zum Thema</h2><div><p>Something went wrong. Please refresh the page and/or try again.</p></div></div>` +
    `<div><h3>Optimieren Sie Ihre Browsereinstellungen</h3><p>Example.ch benötigt JavaScript für wichtige Funktionen.</p><p>Bitte passen Sie die Einstellungen an.</p></div>`,
    "Title",
  );
  assert.doesNotMatch(widgetErr, /Something went wrong|Weitere Beiträge zum Thema|Optimieren Sie Ihre Browsereinstellungen|benötigt JavaScript/);

  // 5. Orphan headings & trailing empty Top-Kommentare.
  const orphans = cleanReaderHtml(
    `<p>${story}</p><p>Passend zum Artikel</p><p>Empfehlungen der Redaktion</p><h2>Kommentare</h2><h3>Top-Kommentare</h3>`,
    "Title",
  );
  assert.doesNotMatch(orphans, /Passend zum Artikel|Empfehlungen der Redaktion|Top-Kommentare|Kommentare/);

  // 6. Datelines ("am <Date> •"), reading time ("3 Leseminuten"), and labelled WP taxonomy rows with preceding <hr>.
  const metaHtml = cleanReaderHtml(
    `<p><em>am</em> <a href="https://example.test/post/" rel="bookmark"><time datetime="2026-12-31T14:54:15+01:00">Dezember 31, 2026</time></a> •</p>` +
    `<p>3 Leseminuten</p><p>${story}</p>` +
    `<hr><p>Kategorien: <a href="https://example.test/cat/a/" rel="category tag">Tech</a></p>` +
    `<p>Schlagwörter: <a href="https://example.test/tag/b/" rel="tag">AI</a>, <a href="https://example.test/tag/c/" rel="tag">Cloud</a></p>`,
    "Title",
  );
  assert.doesNotMatch(metaHtml, /Dezember 31, 2026|3 Leseminuten|Kategorien:|Schlagwörter:|<hr>/);

  // 7. Trailing newsletter signup paragraphs remain preserved in Reader HTML (existing policy contract).
  const brNewsletter = cleanReaderHtml(
    `<p>${story}</p><p><em>"Morgenlage": Der Example Newsletter informiert Sie immer montags bis freitags zum Feierabend über das Wichtigste vom Tag auf einen Blick – kompakt und direkt in Ihrem privaten Postfach. </em><a href="https://example.test/nl">Hier geht’s zur Anmeldung!</a></p>`,
    "Title",
  );
  assert.match(brNewsletter, /Newsletter informiert Sie/);

  // 8. Trailing registration promo box (EN/DE/JA).
  const signupPromo = cleanReaderHtml(
    `<p>${story}</p><div><p>Register as a new user and use Example more conveniently</p><ol><li>You get articles that match your needs</li><li>You can use dark theme</li></ol><p><a href="https://help.example.test/signup">What you can do with signing up</a></p></div>`,
    "Title",
  );
  assert.doesNotMatch(signupPromo, /Register as a new user|What you can do with signing up/);

  // 9. Ad custom elements removed while prose-wrapping custom elements stay intact.
  const customEls = cleanReaderHtml(
    `<app-static-advertisements><app-page-content><article><p>${story}</p></article><app-storyline-advertisement></app-storyline-advertisement><app-outbrain></app-outbrain><app-related-content-teaser-group><hmg-headline>Mehr zum Thema</hmg-headline></app-related-content-teaser-group></app-page-content></app-static-advertisements>`,
    "Title",
  );
  assert.match(customEls, /detailed paragraph about science/);
  assert.doesNotMatch(customEls, /app-storyline-advertisement|app-outbrain|Mehr zum Thema/);

  // 10. Editorial disclosures, donation calls, and genuine source lists must be preserved.
  const preserved = cleanReaderHtml(
    `<p>Präsentiert von: Partner GmbH</p><p>${story}</p>` +
    `<p><strong>Quellen:</strong></p><ul><li><a href="https://doi.org/10.1038/example">Studie</a></li></ul>` +
    `<p>Hat euch dieser Text gefallen? Dann unterstützt unsere Arbeit einmalig oder regelmäßig!</p>`,
    "Title",
  );
  assert.match(preserved, /Präsentiert von:/);
  assert.match(preserved, /Quellen:/);
  assert.match(preserved, /unterstützt unsere Arbeit/);
});

test("cleans podcast privacy/AdChoices footers, bare trailing WP footers, empty <p><br></p> spacers, and Ready for more? headings", () => {
  const showNotes = "In this episode we discuss operating systems, local-first software, hardware design, and the future of independent podcasting across Europe and Japan. ".repeat(6);

  const podFooters = cleanReaderHtml(
    `<p>${showNotes}</p>` +
    `<p>This episode is sponsored by: Example Corp.</p>` +
    `<p>00:12:30 Chapter Topic</p>` +
    `<p><br></p>` +
    `<p>Line 1<br>Line 2</p>` +
    `<hr><p>Hébergé par Acast. Visitez <a href="https://acast.com/privacy">acast.com/privacy</a> pour plus d'informations.</p>` +
    `<p>Hosted by Simplecast, an AdsWizz company. See <a href="https://pcm.adswizz.com">pcm.adswizz.com</a> for information about our collection and use of personal data for advertising.</p>` +
    `<p>Learn more about your ad choices. Visit <a href="https://megaphone.fm/adchoices">megaphone.fm/adchoices</a></p>` +
    `<p>Learn more about your ad choices. Visit <a href="https://podcastchoices.com/adchoices">podcastchoices.com/adchoices</a></p>` +
    `<p>See <a href="https://omnystudio.com/listener">omnystudio.com/listener</a> for privacy information.</p>` +
    `<p>See Privacy Policy at <a href="https://art19.com/privacy">https://art19.com/privacy</a> and California Privacy Notice at <a href="https://art19.com/privacy#do-not-sell-my-info">https://art19.com/privacy#do-not-sell-my-info</a>.</p>` +
    `<p>Erfahre mehr über deine Werbeoptionen. Besuche example.de/adchoices</p>` +
    `<p>広告の選択について詳しくは example.jp/adchoices をご覧ください。</p>` +
    `<p>Ready for more?</p>`,
    "Episode 42",
  );
  assert.match(podFooters, /This episode is sponsored by: Example Corp\./);
  assert.match(podFooters, /00:12:30 Chapter Topic/);
  assert.match(podFooters, /Line 1<br>Line 2/);
  assert.doesNotMatch(podFooters, /<p><br><\/p>/);
  assert.doesNotMatch(podFooters, /<hr>|acast\.com\/privacy|adswizz|megaphone\.fm|podcastchoices|omnystudio|art19\.com|Werbeoptionen|広告の選択|Ready for more\?/);

  const bareWp = cleanReaderHtml(
    `<p>${showNotes}</p> The post <a href="https://example.test/ep-1/">Episode 1</a> first appeared on <a href="https://example.test">Example Podcast Network</a>.`,
    "Episode 1",
  );
  assert.match(bareWp, /local-first software/);
  assert.doesNotMatch(bareWp, /first appeared on|Example Podcast Network/);
});

test("strips parenthesized Japanese update datelines near the start of an article", () => {
  const jaBody = "<p>強風の影響でJRの路線では、午後5時半ごろの時点で運転を見合わせている区間があります。JR東日本によりますと、宇都宮線は宇都宮駅と黒磯駅の間の上下線で運転を見合わせています。</p>";
  const cleaned = cleanReaderHtml(
    `<p>(<time datetime="2027-01-01T18:15:43+09:00">2027年1月1日 18:15</time>更新)</p>${jaBody}`,
    "首都圏の鉄道",
  );
  assert.doesNotMatch(cleaned, /2027年1月1日|更新\)/);
  assert.match(cleaned, /強風の影響でJRの路線では/);
});

test("cleans Substack and newsletter share/refer CTAs in EN/DE/JA while keeping normal links", () => {
  const prose = "An in-depth analysis of media business models, independent journalism, and subscription economics across North America and Europe. ".repeat(3);
  const html =
    `<p><a href="https://example.substack.com/?utm_source=substack&amp;action=share">Share Example Newsletter</a></p>` +
    `<p>${prose}</p>` +
    `<p><a href="https://example.test/report">Read the full report</a></p>` +
    `<p>Refer a friend</p>` +
    `<p>Thanks for reading Example News! This post is public so feel free to share it.</p>` +
    `<p>Freunde einladen</p>` +
    `<p>Danke fürs Lesen von Beispiel News! Dieser Beitrag ist öffentlich, du kannst ihn gerne teilen.</p>` +
    `<p>友達に紹介する</p>` +
    `<p>サンプルニュースをお読みいただきありがとうございます！この記事は公開されているので、自由に共有してください。</p>`;
  const cleaned = cleanReaderHtml(html, "Title");
  assert.match(cleaned, /Read the full report/);
  assert.doesNotMatch(cleaned, /Share Example Newsletter|Refer a friend|Thanks for reading|Freunde einladen|Danke fürs Lesen|友達に紹介|お読みいただきありがとうございます/);
});

test("cleans weekday-prefixed datelines, liked-this-article social follows, and orphan share headings", () => {
  const prose = "A detailed engineering update describing search indexing changes, crawler guidelines, and structured data updates published for web developers. ".repeat(3);
  const html =
    `<p>Tuesday, December 1, 2026</p><p>Dienstag, 1. Dezember 2026</p><p>${prose}</p>` +
    `<p>If you liked this article, follow us on LinkedIn, Reddit, X, Facebook, and YouTube.</p>` +
    `<p>Wenn dir dieser Artikel gefallen hat, folge uns auf LinkedIn, Reddit, X und YouTube.</p>` +
    `<p>この記事が気に入ったら、LinkedInやYouTubeでフォローしてください。</p>` +
    `<p>Share this story:</p><p>Diesen Artikel teilen:</p><p>この記事をシェア:</p>`;
  const cleaned = cleanReaderHtml(html, "Search Update");
  assert.match(cleaned, /detailed engineering update/);
  assert.doesNotMatch(cleaned, /Tuesday, December 1, 2026|Dienstag, 1\. Dezember 2026|follow us on LinkedIn|folge uns auf LinkedIn|LinkedInやYouTubeでフォロー|Share this story|Diesen Artikel teilen|この記事をシェア/);
});

test("cleans trailing author avatars, inline newsletter boxes, subscription appeals, and thumbnail-only sidebars", () => {
  const prose = "A detailed engineering update describing search indexing changes, crawler guidelines, and structured data updates published for web developers. ".repeat(3);

  const itmedia = cleanReaderHtml(
    `<p>${prose}</p><h2>この記事の著者</h2><div><p><img src="https://image.example.test/author.jpg" alt="岡田有花" width="180" height="180"></p></div>`,
    "ITmedia Story",
  );
  assert.match(itmedia, /detailed engineering update/);
  assert.doesNotMatch(itmedia, /この記事の著者|author\.jpg/);

  const netzpolitik = cleanReaderHtml(
    `<p>Introductory paragraph describing the legal context and historical works entering the public domain in Europe.</p>` +
    `<div><h3>Alles netzpolitisch Relevante</h3><p>Drei Mal pro Woche als Newsletter in deiner Inbox.</p></div>` +
    `<p>${prose}</p>`,
    "Public Domain Day",
  );
  assert.match(netzpolitik, /Introductory paragraph/);
  assert.match(netzpolitik, /detailed engineering update/);
  assert.doesNotMatch(netzpolitik, /Alles netzpolitisch Relevante|Newsletter in deiner Inbox/);

  const japanTimes = cleanReaderHtml(
    `<p>${prose}</p>` +
    `<p>In a time of both misinformation and too much information,<br> quality journalism is more crucial than ever.<br>By subscribing, you can help us get the story right.</p>` +
    `<p>In Zeiten von Desinformation ist Qualitätsjournalismus wichtiger denn je. Mit einem Abo hilfst du uns, unabhängig zu berichten.</p>` +
    `<p>誤情報が広がる時代だからこそ、質の高いジャーナリズムが重要です。定期購読することで、私たちの報道を支援できます。</p>`,
    "Japan Elections",
  );
  assert.match(japanTimes, /detailed engineering update/);
  assert.doesNotMatch(japanTimes, /By subscribing, you can help us|Mit einem Abo hilfst du uns|定期購読することで/);

  const bbcArabic = cleanReaderHtml(
    `<p>${prose}</p>` +
    `<div><p><strong>الأكثر قراءة</strong></p><ul>` +
    `<li><div><p><img src="https://ichef.example.test/1.webp" alt="Story 1"></p></div></li>` +
    `<li><div><p><img src="https://ichef.example.test/2.webp" alt="Story 2"></p></div></li>` +
    `</ul></div>`,
    "BBC Story",
  );
  assert.match(bbcArabic, /detailed engineering update/);
  assert.doesNotMatch(bbcArabic, /الأكثر قراءة|ichef\.example\.test/);
});
