import assert from "node:assert/strict";
import { test } from "node:test";
import { comparableImageKey, imageVariant, isGenericPlaceholderImageUrl, largerHeroImage, preferLargerImage } from "../src/feeds/heroImage.js";

const base = "https://images.example.test/2026/10/purchased-11_1791277144_g5wyjVXE__wide__";
const article = `<figure><picture>
  <source media="(max-width:360px)" srcset="${base}360?v=1, ${base}720?v=1 2x">
  <source media="(min-width:1024px)" srcset="${base}824?v=1, ${base}1648?v=1 2x">
  <img width="824" height="654" src="${base}824?v=1" alt="Lufthansa">
</picture></figure><p>Text</p>`;

test("sizes in a file name, in a WordPress name and in the query are recognised, other addresses are not", () => {
  assert.deepEqual(imageVariant(`${base}148`), { key: `https://images.example.test/2026/10/purchased-11_1791277144_g5wyjVXE__wide__#`, width: 148 });
  assert.equal(imageVariant("https://example.test/wp/photo-300x200.jpg")?.width, 300);
  assert.equal(imageVariant("https://example.test/photo_640x360.png")?.width, 640);
  assert.equal(imageVariant("https://example.test/photo.jpg?w=400&q=80")?.width, 400);
  assert.equal(imageVariant("https://example.test/photo.jpg"), null);
  assert.equal(imageVariant("not a url"), null);
  assert.equal(imageVariant("https://example.test/photo-300x200.jpg")?.key, imageVariant("https://example.test/photo-1024x683.jpg")?.key);
});

test("a thumbnail of the feed is replaced by the larger size the article shows, up to the hero width", () => {
  assert.equal(largerHeroImage(`${base}148`, article, "https://www.example.test/a"), `${base}1648?v=1`);
  const wide = article.replace(/__1648/g, "__2400");
  assert.equal(largerHeroImage(`${base}148`, wide, null), `${base}824?v=1`, "a size beyond the hero width is left out");
});

test("nothing changes without a clearly larger variant of the same picture", () => {
  assert.equal(largerHeroImage(`${base}824`, article, null), `${base}1648?v=1`, "double the width is clearly larger");
  assert.equal(largerHeroImage(`${base}1648`, article, null), null, "already the largest");
  assert.equal(largerHeroImage(`${base}700`, `<img src="${base}824">`, null), null, "824 is not clearly larger than 700");
  assert.equal(largerHeroImage("https://example.test/other-100x50.jpg", article, null), null, "a different picture");
  assert.equal(largerHeroImage("https://example.test/photo.jpg", article, null), null, "no recognised size");
  assert.equal(largerHeroImage(null, article, null), null);
  assert.equal(largerHeroImage(`${base}148`, "", null), null);
  assert.equal(largerHeroImage(`${base}148`, "plain text", null), null);
});

test("generic publisher fallback images are ignored while editorial photos stay", () => {
  assert.equal(isGenericPlaceholderImageUrl("https://media.npr.org/images/podcasts/primary/npr_generic_image_300.jpg?s=200"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/assets/default-og-image.png"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/img/placeholder_hero.webp"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://f.vimeocdn.com/cms/images/vimeo-logo-black.png"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://a.fsdn.com/sd/twitter_icon_large.png"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://daringfireball.net/graphics/df-wide-card.png"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/wide-landscape.jpg"), false);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/2026/12/logo-design.jpg"), false);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/2026/12/spacex-launch-1200x800.jpg"), false);
});

test("comparableImageKey and aspect-ratio crop path variants match across presets and formats", () => {
  const presetA = "https://images.example.test/images/site/4/gs-squadron-42_6444778.jpg";
  const presetB = "https://images.example.test/images/site/290/gs-squadron-42_6444778.jpg";
  assert.equal(comparableImageKey(presetA), comparableImageKey(presetB));
  const cropSmall = "https://images.example.test/image/id/base/cropA/16x7/photo-238.webp?width=640";
  const cropLarge = "https://images.example.test/image/id/base/cropB/16x9-big/photo-238.jpg?width=1920";
  assert.equal(comparableImageKey(cropSmall), comparableImageKey(cropLarge));
  assert.equal(largerHeroImage(cropSmall, `<img src="${cropLarge}">`, null), cropLarge);

  const focalSmall = "https://cdn.example.test/images/6f0f1c3a-3a07-4782-a5a6-cf3270ad98de_w520_r2.08_fpx41.99_fpy45.jpg";
  const focalLarge = "https://cdn.example.test/images/6f0f1c3a-3a07-4782-a5a6-cf3270ad98de_w960_r1.5_fpx41.99_fpy45.jpg";
  assert.equal(comparableImageKey(focalSmall), comparableImageKey(focalLarge));
  assert.equal(largerHeroImage(focalSmall, `<img src="${focalLarge}">`, null), focalLarge);
});

test("signed CDN variants match across signatures and social overlays do not overwrite clean photos", () => {
  const gu140 = "https://i.guim.co.uk/img/media/abc/491_0_3338_2671/master/3338.jpg?width=140&quality=85&auto=format&fit=max&s=aaa";
  const gu700 = "https://i.guim.co.uk/img/media/abc/491_0_3338_2671/master/3338.jpg?width=700&quality=85&auto=format&fit=max&s=bbb";
  const gu1200 = "https://i.guim.co.uk/img/media/abc/491_0_3338_2671/master/3338.jpg?width=1200&quality=85&auto=format&fit=max&s=ccc";
  const guOverlay = "https://i.guim.co.uk/img/media/abc/491_0_3338_2671/master/3338.jpg?width=1200&height=630&quality=85&auto=format&fit=crop&precrop=40:21&overlay-base64=abc&s=ddd";

  assert.equal(imageVariant(gu140)?.key, imageVariant(gu700)?.key);
  assert.equal(comparableImageKey(gu140), comparableImageKey(gu700));
  assert.equal(preferLargerImage(gu140, gu700), gu700);
  assert.equal(preferLargerImage(gu700, gu140), gu700);
  assert.equal(preferLargerImage(gu700, guOverlay), gu700);
  assert.equal(largerHeroImage(gu140, "<p>Text without img</p>", null, [gu1200]), gu1200);
  assert.equal(largerHeroImage(gu700, "<p>Text without img</p>", null, [guOverlay]), null);
});

test("path-width CDN variants like BBC ichef upgrade while date paths are ignored", () => {
  const small = "https://ichef.bbci.co.uk/ace/ws/240/cpsprodpb/f199/live/abc.png";
  const large = "https://ichef.bbci.co.uk/ace/ws/800/cpsprodpb/f199/live/abc.png.webp";
  assert.equal(largerHeroImage(small, `<img src="${large}">`, null), large);
  assert.equal(imageVariant("https://example.test/uploads/2026/12/photo.jpg"), null);
});

test("named WxH thumbnails like wide__148x84 match and upgrade cleanly", () => {
  const small = "https://img.example.test/news/2027-01/story-image-group/wide__148x84";
  const large = "https://img.example.test/news/2027-01/story-image-group/wide__1300x731";
  assert.equal(imageVariant(small)?.key, imageVariant(large)?.key);
  assert.equal(largerHeroImage(small, `<img src="${large}">`, null), large);
});

test("rejects generic -default images and WordPress theme logos while keeping editorial photos", () => {
  assert.equal(isGenericPlaceholderImageUrl("https://www.presseportal.de/some-default.jpg"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://www.lawblog.de/wp-content/themes/lawblog-neu/logo.png"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/wp-content/themes/news/site-logo.webp"), true);
  assert.equal(isGenericPlaceholderImageUrl("https://example.test/wp-content/uploads/2026/12/article-photo.jpg"), false);
});

