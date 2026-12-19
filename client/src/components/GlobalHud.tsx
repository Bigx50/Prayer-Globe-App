import { useMemo, useState } from 'react';
import {
  Compass,
  Flame,
  Globe2,
  MapPin,
  Search,
  Sparkles,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { CityPrayerState, DailyUnreachedResponse, GlobalStats } from '../types';
import { formatCompactNumber, formatExactNumber } from '../utils/format';

interface GlobalHudProps {
  cities: CityPrayerState[];
  global: GlobalStats;
  dailyUnreached: DailyUnreachedResponse | null;
  liveFeedText: string | null;
  drawerOpen: boolean;
  onSelectCity: (city: CityPrayerState) => void;
  onSelectCountryByIso3: (iso3: string, countryName: string, lat: number, lng: number) => void;
  onFlyToDarkCity: () => void;
  onFlyToDailyUnreached: () => void;
}

interface SearchItem {
  kind: 'city' | 'country';
  id: string;
  title: string;
  subtitle: string;
  active24h: number;
  city?: CityPrayerState;
  countryIso3?: string;
  countryName?: string;
  lat: number;
  lng: number;
}

export function GlobalHud({
  cities,
  global,
  dailyUnreached,
  liveFeedText,
  drawerOpen,
  onSelectCity,
  onSelectCountryByIso3,
  onFlyToDarkCity,
  onFlyToDailyUnreached,
}: GlobalHudProps) {
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [dailyCollapsed, setDailyCollapsed] = useState(false);

  const searchResults = useMemo<SearchItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results: SearchItem[] = [];
    const seenCountries = new Set<string>();

    // Matching cities first
    for (const c of cities) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.countryName.toLowerCase().includes(q) ||
        c.region.toLowerCase().includes(q)
      ) {
        results.push({
          kind: 'city',
          id: `city:${c.id}`,
          title: c.name,
          subtitle: `${c.countryName} · ${formatCompactNumber(c.population)}`,
          active24h: c.active24hCount,
          city: c,
          lat: c.lat,
          lng: c.lng,
        });
      }
      if (!seenCountries.has(c.iso3) && c.countryName.toLowerCase().includes(q)) {
        seenCountries.add(c.iso3);
        const countryCities = cities.filter((x) => x.iso3 === c.iso3);
        const primary = countryCities.find((x) => x.isCapital) ?? countryCities[0];
        const total24h = countryCities.reduce((s, x) => s + x.active24hCount, 0);
        results.push({
          kind: 'country',
          id: `country:${c.iso3}`,
          title: c.countryName,
          subtitle: `Nation · ${countryCities.length} major cit${countryCities.length === 1 ? 'y' : 'ies'}`,
          active24h: total24h,
          countryIso3: c.iso3,
          countryName: c.countryName,
          lat: primary.lat,
          lng: primary.lng,
        });
      }
    }

    return results
      .sort((a, b) => {
        const aStarts = a.title.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.title.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        if (a.kind !== b.kind) return a.kind === 'country' ? -1 : 1;
        return a.title.localeCompare(b.title);
      })
      .slice(0, 8);
  }, [query, cities]);

  const handlePickResult = (item: SearchItem) => {
    setQuery('');
    setSearchFocused(false);
    if (item.kind === 'city' && item.city) {
      onSelectCity(item.city);
    } else if (item.kind === 'country' && item.countryIso3 && item.countryName) {
      onSelectCountryByIso3(item.countryIso3, item.countryName, item.lat, item.lng);
    }
  };

  const daily = dailyUnreached?.peopleGroup ?? null;

  return (
    <>
      {/* Top Floating Bar */}
      <header className={`hud-top ${drawerOpen ? 'hud-top--shifted' : ''}`}>
        {/* Brand & Search */}
        <div className="hud-brand-group">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <Flame size={18} strokeWidth={1.9} />
            </div>
            <div>
              <h1 className="brand-title">Prayer Globe</h1>
              <p className="brand-subtitle">Light up the nations · 24h rolling watch</p>
            </div>
          </div>

          <div className="search-wrap">
            <Search size={15} className="search-icon" aria-hidden="true" />
            <input
              id="globe-search-input"
              type="text"
              className="search-input"
              placeholder="Search city or country…"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search for a city or country on the globe"
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}

            {searchFocused && searchResults.length > 0 && (
              <div className="search-dropdown" role="listbox">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="search-option"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickResult(item);
                    }}
                  >
                    <span className="search-option-icon">
                      {item.kind === 'country' ? <Globe2 size={14} /> : <MapPin size={14} />}
                    </span>
                    <span className="search-option-text">
                      <span className="search-option-title">{item.title}</span>
                      <span className="search-option-sub">{item.subtitle}</span>
                    </span>
                    {item.active24h > 0 && (
                      <span className="search-option-glow">
                        {item.active24h} lit
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live Global Stats + Pray for a Dark City */}
        <div className="hud-stats-group">
          <div className="stats-strip" aria-label="Live global prayer statistics">
            <div className="stat-cell">
              <span className="stat-label">24h Prayers</span>
              <span className="stat-value stat-value--amber" id="global-active-prayers">
                {formatExactNumber(global.active24hPrayers)}
              </span>
            </div>
            <div className="stat-divider" />
            <div className="stat-cell">
              <span className="stat-label">Cities Lit</span>
              <span className="stat-value" id="global-lit-cities">
                {global.litCitiesCount}
                <span className="stat-denom"> / {global.totalCitiesCount}</span>
              </span>
            </div>
            <div className="stat-divider" />
            <div className="stat-cell">
              <span className="stat-label">All-Time</span>
              <span className="stat-value" id="global-alltime-prayers">
                {formatExactNumber(global.allTimePrayers)}
              </span>
            </div>
          </div>

          <button
            id="btn-dark-city"
            type="button"
            className="btn-dark-city"
            onClick={onFlyToDarkCity}
            title="Fly to an unprayed dark city to light it up"
          >
            <Compass size={15} />
            <span>Pray for a Dark City</span>
          </button>
        </div>
      </header>

      {/* Bottom-Left: Joshua Project Unreached of the Day Spotlight */}
      {daily && (
        <aside className="daily-card" aria-label="Joshua Project Unreached People Group of the Day">
          <div className="daily-card-header">
            <span className="daily-eyebrow">
              <Sparkles size={12} />
              Unreached of the Day · Joshua Project
            </span>
            <button
              type="button"
              className="daily-toggle"
              onClick={() => setDailyCollapsed((v) => !v)}
              aria-label={dailyCollapsed ? 'Expand Unreached of the Day' : 'Collapse Unreached of the Day'}
            >
              {dailyCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>

          {!dailyCollapsed && (
            <div className="daily-card-body">
              <div className="daily-profile-row">
                {daily.photoUrl && (
                  <img
                    src={daily.photoUrl}
                    alt={`${daily.name} people group`}
                    className="daily-photo"
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
                <div className="daily-meta">
                  <div className="daily-name">{daily.name}</div>
                  <div className="daily-country">{daily.countryName}</div>
                  <div className="daily-facts">
                    <span>Pop. {formatCompactNumber(daily.population)}</span>
                    <span>·</span>
                    <span>{daily.primaryReligion}</span>
                  </div>
                </div>
              </div>
              <button
                id="btn-fly-daily-unreached"
                type="button"
                className="daily-cta"
                onClick={onFlyToDailyUnreached}
              >
                Fly &amp; Pray for {daily.name}
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Subtle Live Pulse Toast (top-center below HUD) & Explore Hint (bottom-center when drawer closed) */}
      {liveFeedText && (
        <div className={`hud-live-toast-wrap ${drawerOpen ? 'hud-live-toast-wrap--shifted' : ''}`}>
          <div className="live-toast" role="status">
            <span className="live-dot" />
            <span>{liveFeedText}</span>
          </div>
        </div>
      )}

      {!drawerOpen && !liveFeedText && (
        <div className="hud-bottom-pill">
          <div className="explore-hint">
            Drag to orbit · Scroll to zoom · Click any city or country to explore &amp; light it in prayer
          </div>
        </div>
      )}
    </>
  );
}
