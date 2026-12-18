import assert from "node:assert/strict";
import { test } from "node:test";
import { imageFocus } from "../src/feeds/imageFocus.js";

test("the focus of a picture is read from its address when the publisher names one", () => {
  assert.deepEqual(imageFocus("https://cdn.prod.www.spiegel.de/images/78054805_w520_r2.08_fpx44_fpy50.jpg"), { x: 0.44, y: 0.5 });
  assert.deepEqual(imageFocus("https://cdn.prod.www.spiegel.de/images/x_w520_r2.08_fpx47.5_fpy48.25.jpg"), { x: 0.475, y: 0.483 });
  assert.deepEqual(imageFocus("https://img.test/a.jpg?w=800&fp-x=0.25&fp-y=0.75"), { x: 0.25, y: 0.75 });
  assert.deepEqual(imageFocus("https://img.test/a.jpg?fp-x=3&fp-y=-1"), { x: 1, y: 0 }, "values outside the picture are clamped");
  assert.equal(imageFocus("https://img.test/a.jpg?fp-x=0.2"), null, "one coordinate is no point");
  assert.equal(imageFocus("https://platform.theverge.com/a.jpg?quality=90&crop=0,0,100,100"), null, "a crop rectangle is no focus");
  assert.equal(imageFocus("not a url"), null);
  assert.equal(imageFocus(null), null);
});
