import { PrayerDatabase } from '../db.js';
import { findNearestCity } from '../data/cities.js';
import type {
  CountryDetailResponse,
  DailyUnreachedResponse,
  JoshuaProjectCountry,
  JoshuaProjectPeopleGroup,
} from '../types.js';

const JP_BASE_URL = 'https://api.joshuaproject.net/v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function toNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Number.parseFloat(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = toNumber(val);
  return Number.isFinite(n) ? n : null;
}

function formatBibleStatus(raw: Record<string, unknown>): string {
  if (raw.BibleYear) return `Complete Bible (${raw.BibleYear})`;
  if (raw.NTYear) return `New Testament (${raw.NTYear})`;
  if (raw.PortionsYear) return 'Scripture Portions';
  const status = toNumber(raw.BibleStatus);
  switch (status) {
    case 5:
      return 'Complete Bible';
    case 4:
      return 'New Testament';
    case 3:
      return 'Scripture Portions';
    case 2:
      return 'Translation In Progress';
    case 1:
      return 'Translation Needed';
    default:
      return 'Status Unspecified';
  }
}

function normalizeCountry(raw: Record<string, unknown>): JoshuaProjectCountry {
  const rog3 = String(raw.ROG3 ?? '').trim();
  const iso3 = String(raw.ISO3 ?? '').trim().toUpperCase();
  return {
    iso3,
    iso2: String(raw.ISO2 ?? '').trim().toUpperCase(),
    rog3,
    name: String(raw.Ctry ?? iso3),
    capital: String(raw.Capital ?? ''),
    regionName: String(raw.RegionName ?? ''),
    population: Math.round(toNumber(raw.Population)),
    unreachedPopulation: Math.round(toNumber(raw.PoplPeoplesLR)),
    totalPeopleGroups: Math.round(toNumber(raw.CntPeoples)),
    unreachedPeopleGroups: Math.round(toNumber(raw.CntPeoplesLR)),
    frontierPeopleGroups: Math.round(toNumber(raw.CntPeoplesFPG)),
    primaryLanguagesCount: Math.round(toNumber(raw.CntPrimaryLanguages)),
    officialLanguage: String(raw.OfficialLang ?? ''),
    primaryReligion: String(raw.ReligionPrimary ?? 'Unknown'),
    percentChristian: Number(toNumber(raw.PercentChristianity).toFixed(2)),
    percentEvangelical: Number(toNumber(raw.PercentEvangelical).toFixed(2)),
    percentIslam: Number(toNumber(raw.PercentIslam).toFixed(2)),
    percentHinduism: Number(toNumber(raw.PercentHinduism).toFixed(2)),
    percentBuddhism: Number(toNumber(raw.PercentBuddhism).toFixed(2)),
    percentEthnicReligions: Number(toNumber(raw.PercentEthnicReligions).toFixed(2)),
    percentNonReligious: Number(toNumber(raw.PercentNonReligious).toFixed(2)),
    window1040: String(raw.Window1040 ?? '').toUpperCase() === 'Y',
    jpScale: Math.round(toNumber(raw.JPScaleCtry)),
    jpScaleText: String(raw.JPScaleText ?? ''),
    bibleComplete: Math.round(toNumber(raw.BibleComplete)),
    bibleNewTestament: Math.round(toNumber(raw.BibleNewTestament)),
    biblePortions: Math.round(toNumber(raw.BiblePortions)),
    translationNeeded: Math.round(toNumber(raw.TranslationNeeded)),
    countryUrl: rog3 ? `https://joshuaproject.net/countries/${rog3}` : 'https://joshuaproject.net/',
  };
}

function normalizePeopleGroup(raw: Record<string, unknown>): JoshuaProjectPeopleGroup {
  const peopleId3 = Math.round(toNumber(raw.PeopleID3));
  const rog3 = String(raw.ROG3 ?? '').trim();
  const photoRaw = String(raw.PeopleGroupPhotoURL ?? '').trim();
  const photoAddress = String(raw.PhotoAddress ?? '').trim();
  const photoUrl = photoRaw
    ? photoRaw
    : photoAddress
      ? `https://joshuaproject.net/assets/media/profiles/photos/${photoAddress}`
      : null;

  const profileUrl =
    String(raw.PeopleGroupURL ?? '').trim() ||
    (peopleId3 && rog3
      ? `https://joshuaproject.net/people_groups/${peopleId3}/${rog3}`
      : 'https://joshuaproject.net/');

  return {
    peopleId3,
    rog3,
    iso3: String(raw.ISO3 ?? '').trim().toUpperCase(),
    name: String(raw.PeopNameInCountry ?? raw.PeopNameAcrossCountries ?? 'People Group'),
    countryName: String(raw.Ctry ?? ''),
    population: Math.round(toNumber(raw.Population)),
    primaryReligion: String(raw.PrimaryReligion ?? 'Unknown'),
    primaryLanguage: String(raw.PrimaryLanguageName ?? 'Unknown'),
    percentChristian: Number(toNumber(raw.PercentAdherents).toFixed(2)),
    percentEvangelical: Number(toNumber(raw.PercentEvangelical).toFixed(2)),
    jpScale: Math.round(toNumber(raw.JPScale)),
    leastReached: String(raw.LeastReached ?? '').toUpperCase() === 'Y',
    photoUrl,
    profileUrl,
    lat: toNullableNumber(raw.Latitude),
    lng: toNullableNumber(raw.Longitude),
    locationInCountry: raw.LocationInCountry ? String(raw.LocationInCountry).trim() : null,
    bibleStatus: formatBibleStatus(raw),
    hasJesusFilm: String(raw.HasJesusFilm ?? '').toUpperCase() === 'Y',
    hasAudioRecordings: String(raw.HasAudioRecordings ?? '').toUpperCase() === 'Y',
  };
}

export class JoshuaProjectService {
  private readonly apiKey: string;
  private readonly db: PrayerDatabase;
  private inflightCountries: Promise<Record<string, JoshuaProjectCountry>> | null = null;

  constructor(db: PrayerDatabase, apiKey: string) {
    this.db = db;
    this.apiKey = apiKey.trim();
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0 && this.apiKey !== 'your_joshua_project_api_key_here';
  }

  private async fetchJson<T>(endpointPath: string, params: Record<string, string | number> = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('JOSHUA_PROJECT_API_KEY is not configured');
    }

    const url = new URL(`${JP_BASE_URL}${endpointPath}`);
    url.searchParams.set('api_key', this.apiKey);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Joshua Project API responded with HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private async getCountriesMap(): Promise<{
    map: Record<string, JoshuaProjectCountry>;
    source: 'live' | 'cache';
    fetchedAtMs: number;
  }> {
    const cacheKey = 'jp:countries:all:v1';
    const cached = this.db.getCache<Record<string, JoshuaProjectCountry>>(cacheKey);
    const now = Date.now();

    if (cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
      return { map: cached.payload, source: 'cache', fetchedAtMs: cached.fetchedAtMs };
    }

    if (!this.inflightCountries) {
      this.inflightCountries = (async () => {
        const rawList = await this.fetchJson<Array<Record<string, unknown>>>('/countries.json', {
          limit: 300,
        });
        const map: Record<string, JoshuaProjectCountry> = {};
        for (const item of rawList) {
          const normalized = normalizeCountry(item);
          if (normalized.iso3) {
            map[normalized.iso3] = normalized;
          }
        }
        this.db.setCache(cacheKey, map, Date.now());
        return map;
      })().finally(() => {
        this.inflightCountries = null;
      });
    }

    try {
      const map = await this.inflightCountries;
      return { map, source: 'live', fetchedAtMs: Date.now() };
    } catch (err) {
      if (cached) {
        return { map: cached.payload, source: 'cache', fetchedAtMs: cached.fetchedAtMs };
      }
      throw err;
    }
  }

  public async getCountryDetail(iso3Raw: string): Promise<CountryDetailResponse> {
    const iso3 = iso3Raw.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(iso3)) {
      return { country: null, unreachedPeopleGroups: [], source: 'unavailable', fetchedAtMs: null };
    }

    try {
      const { map, source: countrySource, fetchedAtMs } = await this.getCountriesMap();
      const country = map[iso3] ?? null;

      if (!country) {
        return { country: null, unreachedPeopleGroups: [], source: countrySource, fetchedAtMs };
      }

      const pgCacheKey = `jp:pg:${country.rog3}:v1`;
      const pgCached = this.db.getCache<JoshuaProjectPeopleGroup[]>(pgCacheKey);
      const now = Date.now();

      if (pgCached && now - pgCached.fetchedAtMs < CACHE_TTL_MS) {
        return {
          country,
          unreachedPeopleGroups: pgCached.payload,
          source: countrySource === 'live' ? 'live' : 'cache',
          fetchedAtMs: pgCached.fetchedAtMs,
        };
      }

      try {
        let rawGroups = await this.fetchJson<Array<Record<string, unknown>>>('/people_groups.json', {
          countries: country.rog3,
          least_reached: 'Y',
          limit: 150,
        });

        // If a nation has no least-reached groups, fetch its largest people groups for context
        if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
          rawGroups = await this.fetchJson<Array<Record<string, unknown>>>('/people_groups.json', {
            countries: country.rog3,
            limit: 50,
          });
        }

        const groups = (Array.isArray(rawGroups) ? rawGroups : [])
          .map(normalizePeopleGroup)
          .sort((a, b) => {
            if (a.leastReached !== b.leastReached) return a.leastReached ? -1 : 1;
            return b.population - a.population;
          })
          .slice(0, 12);

        this.db.setCache(pgCacheKey, groups, now);
        return {
          country,
          unreachedPeopleGroups: groups,
          source: 'live',
          fetchedAtMs: now,
        };
      } catch {
        return {
          country,
          unreachedPeopleGroups: pgCached?.payload ?? [],
          source: 'cache',
          fetchedAtMs: pgCached?.fetchedAtMs ?? fetchedAtMs,
        };
      }
    } catch {
      return { country: null, unreachedPeopleGroups: [], source: 'unavailable', fetchedAtMs: null };
    }
  }

  public async getDailyUnreached(): Promise<DailyUnreachedResponse> {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const cacheKey = `jp:daily_unreached:${todayUtc}:v1`;
    const cached = this.db.getCache<JoshuaProjectPeopleGroup>(cacheKey);

    if (cached) {
      const pg = cached.payload;
      const nearest =
        pg.lat !== null && pg.lng !== null
          ? findNearestCity(pg.lat, pg.lng, pg.iso3)
          : findNearestCity(0, 0, pg.iso3);
      return {
        peopleGroup: pg,
        nearestCityId: nearest?.id ?? null,
        source: 'cache',
      };
    }

    try {
      const raw = await this.fetchJson<Array<Record<string, unknown>>>(
        '/people_groups/daily_unreached.json'
      );
      const first = Array.isArray(raw) ? raw[0] : null;
      if (!first) {
        return { peopleGroup: null, nearestCityId: null, source: 'unavailable' };
      }

      const pg = normalizePeopleGroup(first);
      this.db.setCache(cacheKey, pg, Date.now());
      const nearest =
        pg.lat !== null && pg.lng !== null
          ? findNearestCity(pg.lat, pg.lng, pg.iso3)
          : findNearestCity(0, 0, pg.iso3);

      return {
        peopleGroup: pg,
        nearestCityId: nearest?.id ?? null,
        source: 'live',
      };
    } catch {
      return { peopleGroup: null, nearestCityId: null, source: 'unavailable' };
    }
  }
}
