import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRAYER_FULL_GLOW_MS,
  PRAYER_WINDOW_MS,
  aggregateCityPrayers,
  computeGlowIntensity,
  computeSinglePrayerWeight,
} from '../prayerMath.js';
import { PrayerDatabase } from '../db.js';
import { CITIES } from '../data/cities.js';

test('single prayer weight stays 1.0 until 18h, fades smoothly, and resets to 0 at 24h', () => {
  assert.equal(computeSinglePrayerWeight(0), 1);
  assert.equal(computeSinglePrayerWeight(PRAYER_FULL_GLOW_MS), 1);

  const at21h = computeSinglePrayerWeight(21 * 60 * 60 * 1000);
  assert.ok(at21h > 0.2 && at21h < 0.3, `Expected ~0.25 at 21h, got ${at21h}`);

  const at23h59m = computeSinglePrayerWeight(PRAYER_WINDOW_MS - 60_000);
  assert.ok(at23h59m > 0 && at23h59m < 0.01, `Expected tiny positive weight at 23h59m, got ${at23h59m}`);

  assert.equal(computeSinglePrayerWeight(PRAYER_WINDOW_MS), 0);
  assert.equal(computeSinglePrayerWeight(PRAYER_WINDOW_MS + 60_000), 0);
});

test('glow intensity scales smoothly from dark (0) to radiant (1)', () => {
  assert.equal(computeGlowIntensity(0), 0);
  const one = computeGlowIntensity(1);
  const five = computeGlowIntensity(5);
  const twenty = computeGlowIntensity(20);
  const hundred = computeGlowIntensity(100);

  assert.ok(one > 0.15 && one < 0.35, `Expected warm ember for 1 prayer, got ${one}`);
  assert.ok(five > one && twenty > five && hundred > twenty, 'Glow must strictly increase with prayers');
  assert.ok(hundred <= 1, 'Glow must never exceed 1.0');
});

test('SQLite database persists prayers, tracks rolling 24h window, and resets to dark after 24h', () => {
  const db = new PrayerDatabase(':memory:');
  const t0 = 1_750_000_000_000;
  const cityId = 'tokyo-jpn';

  // Initially dark
  const initial = db.getBootstrapState(t0);
  assert.equal(initial.cities.length, CITIES.length);
  assert.equal(initial.global.active24hPrayers, 0);
  assert.equal(initial.global.litCitiesCount, 0);

  // Record 2 prayers at t0
  db.recordPrayer(cityId, t0);
  const stateAfter2 = db.recordPrayer(cityId, t0 + 10_000);
  assert.equal(stateAfter2.active24hCount, 2);
  assert.equal(stateAfter2.allTimeCount, 2);
  assert.ok(stateAfter2.glowIntensity > 0.25);
  assert.equal(stateAfter2.darkAtMs, t0 + 10_000 + PRAYER_WINDOW_MS);

  // At t0 + 21h: both prayers are fading but still active
  const stateAt21h = db.getCityState(cityId, t0 + 21 * 60 * 60 * 1000);
  assert.equal(stateAt21h.active24hCount, 2);
  assert.ok(stateAt21h.glowIntensity < stateAfter2.glowIntensity, 'Glow should dim after 18h');
  assert.ok(stateAt21h.glowIntensity > 0);

  // At t0 + 24h + 15s: both prayers have expired -> city resets to dark, allTimeCount preserved
  const stateExpired = db.getCityState(cityId, t0 + PRAYER_WINDOW_MS + 15_000);
  assert.equal(stateExpired.active24hCount, 0);
  assert.equal(stateExpired.glowIntensity, 0);
  assert.equal(stateExpired.darkAtMs, null);
  assert.equal(stateExpired.allTimeCount, 2);

  const bootstrapExpired = db.getBootstrapState(t0 + PRAYER_WINDOW_MS + 15_000);
  assert.equal(bootstrapExpired.global.active24hPrayers, 0);
  assert.equal(bootstrapExpired.global.litCitiesCount, 0);
  assert.equal(bootstrapExpired.global.allTimePrayers, 2);

  db.close();
});

test('aggregateCityPrayers returns darkAtMs based on newest active prayer', () => {
  const t0 = 1_750_000_000_000;
  const agg = aggregateCityPrayers([t0 - 10_000_000, t0 - 1_000], t0);
  assert.equal(agg.active24hCount, 2);
  assert.equal(agg.darkAtMs, t0 - 1_000 + PRAYER_WINDOW_MS);
});
