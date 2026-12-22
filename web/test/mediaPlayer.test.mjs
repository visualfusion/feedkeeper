import assert from "node:assert/strict";
import { test } from "node:test";
import { isYouTubeLetterboxThumbnail } from "../src/components/MediaPlayer.tsx";

test("isYouTubeLetterboxThumbnail detects 4:3 YouTube thumbnail variants", () => {
  assert.equal(isYouTubeLetterboxThumbnail("https://i4.ytimg.com/vi/abc123/hqdefault.jpg"), true);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/sddefault.jpg"), true);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/default.jpg"), true);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi_webp/abc123/hqdefault.webp"), true);
  assert.equal(isYouTubeLetterboxThumbnail("https://img.youtube.com/vi/abc123/0.jpg"), true);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/hqdefault.jpg?sqp=123"), true);
});

test("isYouTubeLetterboxThumbnail ignores 16:9 YouTube and non-YouTube URLs", () => {
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/mqdefault.jpg"), false);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/maxresdefault.jpg"), false);
  assert.equal(isYouTubeLetterboxThumbnail("https://i.ytimg.com/vi/abc123/hq720.jpg"), false);
  assert.equal(isYouTubeLetterboxThumbnail("https://example.com/hqdefault.jpg"), false);
  assert.equal(isYouTubeLetterboxThumbnail(null), false);
  assert.equal(isYouTubeLetterboxThumbnail(undefined), false);
  assert.equal(isYouTubeLetterboxThumbnail(""), false);
});
