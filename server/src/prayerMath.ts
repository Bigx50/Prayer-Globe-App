export const PRAYER_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
export const PRAYER_FULL_GLOW_MS = 18 * 60 * 60 * 1000; // Full brightness for 18 hours, smooth fade over final 6 hours
export const PRAYER_COOLDOWN_MS = 5 * 1000; // Gentle 5-second per-city cooldown

/**
 * Computes the glow weight [0, 1] of a single prayer based on its age in milliseconds.
 * - Full weight (1.0) during the first 18 hours.
 * - Smoothly eases down to 0 over the final 6 hours (18h -> 24h).
 * - Exactly 0 at or beyond 24 hours.
 */
export function computeSinglePrayerWeight(ageMs: number): number {
  if (ageMs < 0) return 1;
  if (ageMs >= PRAYER_WINDOW_MS) return 0;
  if (ageMs <= PRAYER_FULL_GLOW_MS) return 1;

  const fadeDuration = PRAYER_WINDOW_MS - PRAYER_FULL_GLOW_MS;
  const progress = (ageMs - PRAYER_FULL_GLOW_MS) / fadeDuration; // 0..1
  // Smooth ease-out curve so aging glow dims gracefully
  const remaining = 1 - progress;
  return Math.max(0.0005, Number((remaining * remaining).toFixed(6)));
}

/**
 * Maps a city's active decay-weighted prayer count to a visual glow intensity in [0, 1].
 * - 0 prayers  -> 0 (completely dark)
 * - 1 prayer   -> ~0.29 (warm glowing ember)
 * - 5 prayers  -> ~0.55 (lit city)
 * - 20 prayers -> ~0.78 (vibrant golden metro glow)
 * - 100+       -> ~0.96..1.0 (radiant regional beacon)
 */
export function computeGlowIntensity(weightedCount: number): number {
  if (weightedCount <= 0.0001) return 0;
  // Smooth logarithmic saturation curve: 1 prayer ~= 0.23, 5 ~= 0.49, 20 ~= 0.75, 100+ ~= 1.0
  const raw = Math.log1p(weightedCount * 2.2) / Math.log1p(160);
  return Math.min(1, Math.max(0.08, Number(raw.toFixed(4))));
}

/**
 * Aggregates an array of prayer timestamps (ms) for a single city at reference time `nowMs`.
 */
export function aggregateCityPrayers(timestampsMs: number[], nowMs: number): {
  active24hCount: number;
  weightedCount: number;
  glowIntensity: number;
  lastPrayedAtMs: number | null;
  darkAtMs: number | null;
} {
  let active24hCount = 0;
  let weightedCount = 0;
  let lastPrayedAtMs: number | null = null;

  for (const ts of timestampsMs) {
    const age = nowMs - ts;
    if (age < PRAYER_WINDOW_MS) {
      active24hCount += 1;
      weightedCount += computeSinglePrayerWeight(Math.max(0, age));
      if (lastPrayedAtMs === null || ts > lastPrayedAtMs) {
        lastPrayedAtMs = ts;
      }
    }
  }

  return {
    active24hCount,
    weightedCount: Number(weightedCount.toFixed(4)),
    glowIntensity: computeGlowIntensity(weightedCount),
    lastPrayedAtMs,
    darkAtMs: lastPrayedAtMs !== null ? lastPrayedAtMs + PRAYER_WINDOW_MS : null,
  };
}
