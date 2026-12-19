import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CITIES, CITIES_BY_ID } from './data/cities.js';
import { aggregateCityPrayers, PRAYER_WINDOW_MS } from './prayerMath.js';
import type { BootstrapResponse, CityPrayerState, GlobalStats } from './types.js';

export class PrayerDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS prayers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        city_id TEXT NOT NULL,
        country_iso3 TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_prayers_created_at
        ON prayers (created_at_ms);

      CREATE INDEX IF NOT EXISTS idx_prayers_city_created
        ON prayers (city_id, created_at_ms);

      CREATE TABLE IF NOT EXISTS city_totals (
        city_id TEXT PRIMARY KEY,
        all_time_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS jp_cache (
        cache_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        fetched_at_ms INTEGER NOT NULL
      );
    `);
  }

  public recordPrayer(cityId: string, nowMs: number = Date.now()): CityPrayerState {
    const seed = CITIES_BY_ID.get(cityId);
    if (!seed) {
      throw new Error(`Unknown cityId: ${cityId}`);
    }

    const insertPrayer = this.db.prepare(
      'INSERT INTO prayers (city_id, country_iso3, created_at_ms) VALUES (?, ?, ?)'
    );
    const upsertTotal = this.db.prepare(`
      INSERT INTO city_totals (city_id, all_time_count)
      VALUES (?, 1)
      ON CONFLICT(city_id) DO UPDATE SET all_time_count = all_time_count + 1
    `);

    this.db.exec('BEGIN');
    try {
      insertPrayer.run(seed.id, seed.iso3, nowMs);
      upsertTotal.run(seed.id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getCityState(cityId, nowMs);
  }

  public getCityState(cityId: string, nowMs: number = Date.now()): CityPrayerState {
    const seed = CITIES_BY_ID.get(cityId);
    if (!seed) {
      throw new Error(`Unknown cityId: ${cityId}`);
    }

    const cutoff = nowMs - PRAYER_WINDOW_MS;
    const rows = this.db
      .prepare('SELECT created_at_ms FROM prayers WHERE city_id = ? AND created_at_ms > ?')
      .all(cityId, cutoff) as Array<{ created_at_ms: number }>;

    const totalRow = this.db
      .prepare('SELECT all_time_count FROM city_totals WHERE city_id = ?')
      .get(cityId) as { all_time_count: number } | undefined;

    const agg = aggregateCityPrayers(
      rows.map((r) => Number(r.created_at_ms)),
      nowMs
    );

    return {
      ...seed,
      ...agg,
      allTimeCount: totalRow ? Number(totalRow.all_time_count) : 0,
    };
  }

  public getBootstrapState(nowMs: number = Date.now()): BootstrapResponse {
    const cutoff = nowMs - PRAYER_WINDOW_MS;
    const activeRows = this.db
      .prepare('SELECT city_id, created_at_ms FROM prayers WHERE created_at_ms > ?')
      .all(cutoff) as Array<{ city_id: string; created_at_ms: number }>;

    const totalRows = this.db
      .prepare('SELECT city_id, all_time_count FROM city_totals')
      .all() as Array<{ city_id: string; all_time_count: number }>;

    const timestampsByCity = new Map<string, number[]>();
    for (const row of activeRows) {
      const list = timestampsByCity.get(row.city_id);
      if (list) {
        list.push(Number(row.created_at_ms));
      } else {
        timestampsByCity.set(row.city_id, [Number(row.created_at_ms)]);
      }
    }

    const totalsByCity = new Map<string, number>();
    let allTimePrayers = 0;
    for (const row of totalRows) {
      const count = Number(row.all_time_count);
      totalsByCity.set(row.city_id, count);
      allTimePrayers += count;
    }

    let active24hPrayers = 0;
    let litCitiesCount = 0;

    const cities: CityPrayerState[] = CITIES.map((seed) => {
      const timestamps = timestampsByCity.get(seed.id) ?? [];
      const agg = aggregateCityPrayers(timestamps, nowMs);
      active24hPrayers += agg.active24hCount;
      if (agg.active24hCount > 0) {
        litCitiesCount += 1;
      }
      return {
        ...seed,
        ...agg,
        allTimeCount: totalsByCity.get(seed.id) ?? 0,
      };
    });

    const global: GlobalStats = {
      active24hPrayers,
      litCitiesCount,
      totalCitiesCount: CITIES.length,
      allTimePrayers,
      serverTimeMs: nowMs,
    };

    return { cities, global };
  }

  public getGlobalStats(nowMs: number = Date.now()): GlobalStats {
    const cutoff = nowMs - PRAYER_WINDOW_MS;
    const activeRow = this.db
      .prepare(
        'SELECT COUNT(*) as active_count, COUNT(DISTINCT city_id) as lit_cities FROM prayers WHERE created_at_ms > ?'
      )
      .get(cutoff) as { active_count: number; lit_cities: number };

    const totalRow = this.db
      .prepare('SELECT COALESCE(SUM(all_time_count), 0) as total_count FROM city_totals')
      .get() as { total_count: number };

    return {
      active24hPrayers: Number(activeRow.active_count),
      litCitiesCount: Number(activeRow.lit_cities),
      totalCitiesCount: CITIES.length,
      allTimePrayers: Number(totalRow.total_count),
      serverTimeMs: nowMs,
    };
  }

  /**
   * Prunes expired prayer rows older than 48h to keep SQLite lean while preserving all-time counts in city_totals.
   */
  public pruneExpiredPrayers(nowMs: number = Date.now()): number {
    const pruneCutoff = nowMs - PRAYER_WINDOW_MS * 2;
    const result = this.db
      .prepare('DELETE FROM prayers WHERE created_at_ms < ?')
      .run(pruneCutoff);
    return Number(result.changes);
  }

  public getCache<T>(key: string): { payload: T; fetchedAtMs: number } | null {
    const row = this.db
      .prepare('SELECT payload_json, fetched_at_ms FROM jp_cache WHERE cache_key = ?')
      .get(key) as { payload_json: string; fetched_at_ms: number } | undefined;

    if (!row) return null;
    try {
      return {
        payload: JSON.parse(row.payload_json) as T,
        fetchedAtMs: Number(row.fetched_at_ms),
      };
    } catch {
      return null;
    }
  }

  public setCache<T>(key: string, payload: T, fetchedAtMs: number = Date.now()): void {
    this.db
      .prepare(`
        INSERT INTO jp_cache (cache_key, payload_json, fetched_at_ms)
        VALUES (?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          payload_json = excluded.payload_json,
          fetched_at_ms = excluded.fetched_at_ms
      `)
      .run(key, JSON.stringify(payload), fetchedAtMs);
  }

  public close(): void {
    this.db.close();
  }
}
