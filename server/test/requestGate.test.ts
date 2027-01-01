import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestGate } from "../src/feeds/requestGate.js";
import { readPollSettings } from "../src/feeds/pollSettings.js";

test("RequestGate reschedules its gap timer when another host has a shorter remaining wait", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10_000 });
  const gate = new RequestGate(readPollSettings());
  const controller = new AbortController();

  // Warm up both rate-limited hosts so each enforces its configured requestGapMs
  // (hnrss.org: 3000 ms, news.ycombinator.com: 2000 ms).
  const r1 = await gate.acquire("hnrss.org", controller.signal);
  r1();
  const r2 = await gate.acquire("news.ycombinator.com", controller.signal);
  r2();

  // Queue the slower host first (sets timer at +3000 ms), then the faster host (+2000 ms).
  let hnDirectAcquired = false;
  let hnAcquired = false;
  const pHn = gate.acquire("hnrss.org", controller.signal).then((release) => {
    hnAcquired = true;
    release();
  });
  const pHnDirect = gate.acquire("news.ycombinator.com", controller.signal).then((release) => {
    hnDirectAcquired = true;
    release();
  });

  // At 2000 ms the shorter-wait host must wake without waiting for the 3000 ms host.
  t.mock.timers.tick(2_000);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(hnDirectAcquired, true, "shorter-gap host should be acquired at 2000 ms");
  assert.equal(hnAcquired, false, "longer-gap host should still wait until 3000 ms");

  t.mock.timers.tick(1_000);
  await Promise.all([pHn, pHnDirect]);
  assert.equal(hnAcquired, true);
  gate.stop();
});
