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

test("RequestGate escalates repeated throttle cooldowns per host and resets on clearThrottle", () => {
  const gate = new RequestGate(readPollSettings());
  const deferred: Array<[string, number]> = [];
  gate.defer = (host, until) => { deferred.push([host, until]); };
  const base = 60_000;
  const now = 1_000_000;

  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now), now + 60_000);
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 61_000), now + 61_000 + 120_000);
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 182_000), now + 182_000 + 240_000);
  // Caps at 30 minutes even after many consecutive throttles.
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 430_000), now + 430_000 + 480_000);
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 920_000), now + 920_000 + 960_000);
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 1_900_000), now + 1_900_000 + 1_800_000);
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 3_750_000), now + 3_750_000 + 1_800_000);

  // A successful response resets the streak back to base cooldown.
  gate.clearThrottle("www.youtube.com");
  assert.equal(gate.recordThrottle("www.youtube.com", base, undefined, now + 3_800_000), now + 3_800_000 + 60_000);
  assert.equal(deferred.length, 8);
  gate.stop();
});
