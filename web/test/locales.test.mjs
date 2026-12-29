import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const locales = ["en", "de", "ja", "ru"];
const load = (code) => JSON.parse(readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), "utf8"));

function keysOf(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) =>
    child && typeof child === "object" ? keysOf(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

function entriesOf(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) =>
    child && typeof child === "object" ? entriesOf(child, `${prefix}${key}.`) : [[`${prefix}${key}`, String(child)]],
  );
}

const reference = new Set(keysOf(load("en")));

// Plural suffixes allowed for languages with complex plural rules (like Russian)
const pluralSuffixes = { ru: ["_one", "_few", "_many", "_other"] };

for (const code of locales.filter((code) => code !== "en")) {
  test(`${code} has the same text keys as en`, () => {
    const keys = new Set(keysOf(load(code)));
    // For languages with plural suffixes, strip them before comparing
    const suffixes = pluralSuffixes[code] || [];
    // Strip plural suffixes to get base keys for comparison
    const baseKeysInEn = new Set([...reference].map((k) => suffixes.length > 0 && suffixes.some((s) => k.endsWith(s)) ? k.replace(/_(one|few|many|other)$/, "") : k));
    const baseKeysInCode = new Set([...keys].map((k) => suffixes.length > 0 && suffixes.some((s) => k.endsWith(s)) ? k.replace(/_(one|few|many|other)$/, "") : k));

    // Check missing keys (base keys in en not present in code, ignoring plural variants)
    assert.deepEqual([...baseKeysInEn].filter((key) => !baseKeysInCode.has(key)), [], `missing base keys in ${code}.json`);
    // Check unknown/stale keys (base keys in code not present in en)
    assert.deepEqual([...baseKeysInCode].filter((key) => !baseKeysInEn.has(key)), [], `unknown base keys in ${code}.json`);
    // Allow extra plural variants in code
  });
}

test("locales and OAuth pages follow terminology and typography rules across de, en and ja", () => {
  const forbiddenEn = ["cancelled", "Cancelled", "cancelling", "Cancelling", "customise", "minimise", "synchronise"];
  const forbiddenJa = [
    "サインイン",
    "サインアウト",
    "2要素認証",
    "２要素認証",
    "2ファクタ認証",
    "お試し期間",
    "トライアル",
    "単語フィルター",
    "ミュートキーワード",
    "Web表示",
    "広告ブロック",
    "リーディングリスト",
    "ウィッシュリスト",
    "リーガルノーティス",
    "データ保護",
    "カテゴリ",
    "フォルダー",
    "フォルダ",
    "ブックマーク",
    "アーカイブ",
    "フィード登録",
    "フィードを登録",
    "フィードの登録",
  ];
  const spaceBeforeUnit = /\d\s+[%€]/;
  const halfWidthPunctuationAfterJa = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー][?!]/u;
  const halfWidthColonAfterJa = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー]:\s/u;
  const browserWithoutLongVowel = /ブラウザ(?!ー)/;
  const legacyFolderOrCategoryEn = /\b(?:folder|folders|category|categories|uncategorized)\b/i;

  for (const code of locales) {
    for (const [key, text] of entriesOf(load(code))) {
      assert.doesNotMatch(text, spaceBeforeUnit, `${code}.json (${key}): no space before % or €`);
      if (code === "en") {
        for (const term of forbiddenEn) {
          assert.ok(!text.includes(term), `en.json (${key}): forbidden term "${term}" in "${text}"`);
        }
        assert.doesNotMatch(text, legacyFolderOrCategoryEn, `en.json (${key}): use Section/Sections instead of folder/category in "${text}"`);
      }
      if (code === "ja") {
        for (const term of forbiddenJa) {
          assert.ok(!text.includes(term), `ja.json (${key}): forbidden term "${term}" in "${text}"`);
        }
        assert.doesNotMatch(text, browserWithoutLongVowel, `ja.json (${key}): use ブラウザー instead of ブラウザ`);
        assert.doesNotMatch(text, halfWidthPunctuationAfterJa, `ja.json (${key}): use full-width ？/！ in "${text}"`);
        assert.doesNotMatch(text, halfWidthColonAfterJa, `ja.json (${key}): use full-width ： in "${text}"`);
      }
    }
  }

  const oauthPages = readFileSync(new URL("../../server/src/oauth/pages.ts", import.meta.url), "utf8");
  assert.doesNotMatch(oauthPages, spaceBeforeUnit, "oauth/pages.ts: no space before % or €");
  assert.doesNotMatch(oauthPages, halfWidthPunctuationAfterJa, "oauth/pages.ts: use full-width ？/！");
  assert.doesNotMatch(oauthPages, halfWidthColonAfterJa, "oauth/pages.ts: use full-width ：");
  for (const term of forbiddenJa) {
    assert.ok(!oauthPages.includes(term), `oauth/pages.ts: forbidden Japanese term "${term}"`);
  }
  assert.doesNotMatch(oauthPages, legacyFolderOrCategoryEn, "oauth/pages.ts: use sections instead of folders/categories");
  assert.doesNotMatch(oauthPages, browserWithoutLongVowel, "oauth/pages.ts: use ブラウザー instead of ブラウザ");
});
