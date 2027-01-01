import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { PAGE_RULES } from "../src/feeds/content/index.js";

/**
 * Every rule of the content pipeline is checked against its fixtures: `test/fixtures/content/<rule name>/<case>.input.html`
 * is run through the rule and must equal `<case>.expected.html`, and a second run over the result must change nothing.
 * To add a case, write the input and run `UPDATE_FIXTURES=1 npx tsx --test test/contentRules.test.ts`: it writes a missing
 * expected file, which you then read and commit. See docs/content-rules.md.
 */
const ROOT = join(import.meta.dirname, "fixtures", "content");

function run(rule: (typeof PAGE_RULES)[number], html: string): string {
  const fragment = JSDOM.fragment(html);
  rule.apply(fragment, {});
  const holder = fragment.ownerDocument.createElement("div");
  holder.append(fragment);
  return holder.innerHTML.trim();
}

for (const rule of PAGE_RULES) {
  const folder = join(ROOT, rule.name);
  const cases = existsSync(folder) ? readdirSync(folder).filter(file => file.endsWith(".input.html")).map(file => file.replace(".input.html", "")) : [];

  test(`${rule.name} has fixtures and a description`, () => {
    assert.ok(rule.description.length > 20, "a rule says in a sentence what it removes");
    assert.ok(cases.length > 0, `add at least one fixture in ${folder}`);
  });

  for (const name of cases) {
    test(`${rule.name}: ${name}`, () => {
      const input = readFileSync(join(folder, `${name}.input.html`), "utf8");
      const expectedPath = join(folder, `${name}.expected.html`);
      const actual = run(rule, input);
      if (!existsSync(expectedPath) && process.env["UPDATE_FIXTURES"]) writeFileSync(expectedPath, `${actual}\n`);
      assert.equal(actual, readFileSync(expectedPath, "utf8").trim());
      assert.equal(run(rule, actual), actual, "a second run changes nothing");
    });
  }
}

test("cleanReaderHtml is idempotent across multi-language reader rules", async () => {
  const { cleanReaderHtml } = await import("../src/feeds/contentNoise.js");
  const prose = "A detailed engineering report covering web standards, local-first software, and European technology regulation with plenty of readable content. ".repeat(3);
  const cases: Array<[string, string | null, string | null, string | null]> = [
    [
      `<ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/tech">Tech</a></li></ol>` +
      `<p>Tuesday, December 1, 2026</p><p>3 Leseminuten</p>` +
      `<details><summary>Contents</summary><ol><li><a href="#s1">Intro</a></li></ol></details>` +
      `<p>${prose}</p>` +
      `<iframe title="deezer-widget" src="https://widget.deezer.com/widget/dark/playlist/16134925543"></iframe>` +
      `<p><a href="https://www.google.com/preferences/source?q=example.de">Als bevorzugte Quelle festlegen</a></p>` +
      `<form action="/wp-comments-post.php"><p><label>Kommentar *</label></p></form>` +
      `<dialog><p>Closed modal</p></dialog>` +
      `<p><br></p>` +
      `<hr><p>Kategorien: <a href="/c/tech" rel="category tag">Tech</a></p>` +
      `<p>Learn more about your ad choices. Visit <a href="https://megaphone.fm/adchoices">megaphone.fm/adchoices</a></p>` +
      `<p>Ready for more?</p>`,
      "Report",
      null,
      "https://example.de/report",
    ],
    [
      `<p>[ITmedia]</p><p>(<time datetime="2027-01-01T18:15:43+09:00">2027年1月1日 18:15</time>更新)</p>` +
      `<p>強風の影響でJRの路線では、午後5時半ごろの時点で運転を見合わせている区間があります。JR東日本によりますと、宇都宮線は宇都宮駅と黒磯駅の間の上下線で運転を見合わせています。</p>` +
      `<p>下に関連記事が続きます</p><p>この記事をシェア:</p>`,
      "首都圏の鉄道",
      null,
      "https://www.itmedia.co.jp/news/1",
    ],
    [
      `<app-static-advertisements><article><p>${prose}</p></article><app-outbrain></app-outbrain><app-related-content-teaser-group><hmg-headline>Mehr zum Thema</hmg-headline></app-related-content-teaser-group></app-static-advertisements>` +
      `<p>If you liked this article, follow us on LinkedIn, Reddit, X, Facebook, and YouTube.</p>` +
      ` The post <a href="https://example.test/p">Post</a> first appeared on <a href="https://example.test">Example Site</a>.`,
      "Story",
      null,
      "https://example.test/p",
    ],
  ];
  for (const [html, title, author, url] of cases) {
    const once = cleanReaderHtml(html, title, {}, author, url);
    const twice = cleanReaderHtml(once, title, {}, author, url);
    assert.equal(twice, once, `second pass changed reader HTML for ${title}`);
  }
});
