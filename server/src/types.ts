export interface CitySeed {
  id: string;
  name: string;
  countryName: string;
  iso3: string;
  iso2: string;
  region: string;
  lat: number;
  lng: number;
  population: number;
  timezone: string;
  isCapital?: boolean;
}

export interface CityPrayerState extends CitySeed {
  active24hCount: number;
  weightedCount: number;
  glowIntensity: number; // 0..1
  allTimeCount: number;
  lastPrayedAtMs: number | null;
  darkAtMs: number | null; // timestamp when last active prayer reaches 24h and city returns to dark
}

export interface GlobalStats {
  active24hPrayers: number;
  litCitiesCount: number;
  totalCitiesCount: number;
  allTimePrayers: number;
  serverTimeMs: number;
}

export interface BootstrapResponse {
  cities: CityPrayerState[];
  global: GlobalStats;
}

export interface PrayerRecordedResponse {
  city: CityPrayerState;
  global: GlobalStats;
  cooldownMs: number;
}

export interface JoshuaProjectPeopleGroup {
  peopleId3: number;
  rog3: string;
  iso3: string;
  name: string;
  countryName: string;
  population: number;
  primaryReligion: string;
  primaryLanguage: string;
  percentChristian: number;
  percentEvangelical: number;
  jpScale: number;
  leastReached: boolean;
  photoUrl: string | null;
  profileUrl: string;
  lat: number | null;
  lng: number | null;
  locationInCountry: string | null;
  bibleStatus: string;
  hasJesusFilm: boolean;
  hasAudioRecordings: boolean;
}

export interface JoshuaProjectCountry {
  iso3: string;
  iso2: string;
  rog3: string;
  name: string;
  capital: string;
  regionName: string;
  population: number;
  unreachedPopulation: number;
  totalPeopleGroups: number;
  unreachedPeopleGroups: number;
  frontierPeopleGroups: number;
  primaryLanguagesCount: number;
  officialLanguage: string;
  primaryReligion: string;
  percentChristian: number;
  percentEvangelical: number;
  percentIslam: number;
  percentHinduism: number;
  percentBuddhism: number;
  percentEthnicReligions: number;
  percentNonReligious: number;
  window1040: boolean;
  jpScale: number;
  jpScaleText: string;
  bibleComplete: number;
  bibleNewTestament: number;
  biblePortions: number;
  translationNeeded: number;
  countryUrl: string;
}

export interface CountryDetailResponse {
  country: JoshuaProjectCountry | null;
  unreachedPeopleGroups: JoshuaProjectPeopleGroup[];
  source: 'live' | 'cache' | 'unavailable';
  fetchedAtMs: number | null;
}

export interface DailyUnreachedResponse {
  peopleGroup: JoshuaProjectPeopleGroup | null;
  nearestCityId: string | null;
  source: 'live' | 'cache' | 'unavailable';
}

export interface PrayerSseEvent {
  type: 'prayer' | 'sync';
  city?: CityPrayerState;
  global: GlobalStats;
}
