import assert from "node:assert/strict";
import { test } from "node:test";
import { readingMinutesOf, readingMinutesOfText } from "../src/feeds/readingTime.js";

const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

test("reading time counts words per 220 and Japanese characters per 450, at least one minute", () => {
  assert.equal(readingMinutesOfText(""), 1);
  assert.equal(readingMinutesOfText(words(220)), 1);
  assert.equal(readingMinutesOfText(words(221)), 2);
  assert.equal(readingMinutesOfText(words(441)), 3);
  assert.equal(readingMinutesOfText("あ".repeat(450)), 1);
  assert.equal(readingMinutesOfText("あ".repeat(451)), 2);
  assert.equal(readingMinutesOfText(`${words(220)} ${"あ".repeat(450)}`), 2);
  assert.equal(readingMinutesOfText("12 34 56 — … 78"), 1, "tokens without a letter are not words");
});

test("an item's reading time prefers the full text and ignores markup, scripts and entities", () => {
  const item = { content_snippet: "Short summary", content_html: `<p>${words(10)}</p>`, full_content_html: `<p>${words(300)}</p><script>${words(900)}</script><style>${words(900)}</style>` };
  assert.equal(readingMinutesOf(item), 2);
  assert.equal(readingMinutesOf({ ...item, full_content_html: null }), 1);
  assert.equal(readingMinutesOf({ content_snippet: "Only a summary &amp; more", content_html: null, full_content_html: null }), 1);
  assert.equal(readingMinutesOf({ content_snippet: null, content_html: null, full_content_html: null }), 1);
});
