import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  ExternalLink,
  Flame,
  Globe2,
  Languages,
  MapPin,
  Users,
  X,
  Check,
  Sparkles,
} from 'lucide-react';
import type {
  CityPrayerState,
  CountryDetailResponse,
  SelectedLocation,
} from '../types';
import {
  buildPrayerPrompts,
  formatCompactNumber,
  formatCountdown,
  formatExactNumber,
  formatLocalTime,
  formatPercent,
  getGlowStageLabel,
} from '../utils/format';

interface LocationDrawerProps {
  selected: SelectedLocation;
  cities: CityPrayerState[];
  countryDetail: CountryDetailResponse | null;
  countryLoading: boolean;
  prayingCityId: string | null;
  cooldownUntilByCity: Record<string, number>;
  justPrayedCityId: string | null;
  onClose: () => void;
  onPrayForCity: (city: CityPrayerState) => void;
  onSelectCity: (city: CityPrayerState) => void;
}

export function LocationDrawer({
  selected,
  cities,
  countryDetail,
  countryLoading,
  prayingCityId,
  cooldownUntilByCity,
  justPrayedCityId,
  onClose,
  onPrayForCity,
  onSelectCity,
}: LocationDrawerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every second for live 24-hour reset countdown, city local clock, and cooldown seconds
  useEffect(() => {
    if (!selected) return;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [selected]);

  const activeCity = useMemo(() => {
    if (!selected || selected.kind !== 'city') return null;
    return cities.find((c) => c.id === selected.cityId) ?? null;
  }, [selected, cities]);

  const countryIso3 = activeCity?.iso3 ?? (selected?.kind === 'country' ? selected.iso3 : null);

  const countryCities = useMemo(() => {
    if (!countryIso3) return [];
    return cities
      .filter((c) => c.iso3 === countryIso3)
      .sort((a, b) => {
        if (b.active24hCount !== a.active24hCount) return b.active24hCount - a.active24hCount;
        if (Boolean(b.isCapital) !== Boolean(a.isCapital)) return b.isCapital ? 1 : -1;
        return b.population - a.population;
      });
  }, [cities, countryIso3]);

  const primaryPrayCity = useMemo(() => {
    if (activeCity) return activeCity;
    if (countryCities.length === 0) return null;
    return countryCities.find((c) => c.isCapital) ?? countryCities[0];
  }, [activeCity, countryCities]);

  if (!selected) return null;

  const jp = countryDetail?.country ?? null;
  const unreachedGroups = countryDetail?.unreachedPeopleGroups ?? [];
  const displayCountryName = activeCity?.countryName ?? jp?.name ?? (selected.kind === 'country' ? selected.countryName : '');
  const displayPlaceName = activeCity ? activeCity.name : displayCountryName;

  const countryTotal24h = countryCities.reduce((sum, c) => sum + c.active24hCount, 0);
  const countryTotalAllTime = countryCities.reduce((sum, c) => sum + c.allTimeCount, 0);

  const prayTarget = primaryPrayCity;
  const cooldownUntil = prayTarget ? cooldownUntilByCity[prayTarget.id] ?? 0 : 0;
  const cooldownRemainingSec = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));
  const isSubmitting = Boolean(prayTarget && prayingCityId === prayTarget.id);
  const showJustPrayed = Boolean(prayTarget && justPrayedCityId === prayTarget.id);

  const glowStage = getGlowStageLabel(activeCity ? activeCity.active24hCount : countryTotal24h);
  const prompts = buildPrayerPrompts(displayPlaceName, displayCountryName, jp, activeCity);

  // Build religion segments for visual breakdown bar
  const religionSegments = jp
    ? [
        { label: 'Christian', value: jp.percentChristian, color: '#f59e0b' },
        { label: 'Islam', value: jp.percentIslam, color: '#38bdf8' },
        { label: 'Hinduism', value: jp.percentHinduism, color: '#fb923c' },
        { label: 'Buddhism', value: jp.percentBuddhism, color: '#eab308' },
        { label: 'Ethnic / Traditional', value: jp.percentEthnicReligions, color: '#34d399' },
        { label: 'Non-Religious', value: jp.percentNonReligious, color: '#64748b' },
      ].filter((s) => s.value >= 0.4)
    : [];

  return (
    <aside className="location-drawer" aria-label={`Details for ${displayPlaceName}`}>
      {/* Drawer Header */}
      <div className="drawer-header">
        <div className="drawer-heading-group">
          <div className="drawer-eyebrow">
            {activeCity ? (
              <>
                <MapPin size={12} />
                <span>
                  {activeCity.countryName} · {activeCity.region}
                </span>
              </>
            ) : (
              <>
                <Globe2 size={12} />
                <span>{jp?.regionName || 'Nation Overview'}</span>
              </>
            )}
          </div>
          <h2 className="drawer-title">{displayPlaceName}</h2>
          {activeCity && (
            <div className="drawer-submeta">
              <span>Pop. {formatCompactNumber(activeCity.population)}</span>
              <span>·</span>
              <span>Local time {formatLocalTime(activeCity.timezone, nowMs)}</span>
            </div>
          )}
        </div>
        <button
          id="btn-close-drawer"
          type="button"
          className="drawer-close"
          onClick={onClose}
          aria-label="Close panel"
        >
          <X size={18} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="drawer-scroll">
        {/* 1. Prayer Counter & 24h Illumination Section */}
        <section className={`prayer-panel prayer-panel--${glowStage.tone}`}>
          <div className="prayer-panel-top">
            <span className={`glow-status glow-status--${glowStage.tone}`}>
              <Flame size={13} />
              {glowStage.label}
            </span>
            {activeCity && (
              <span className="countdown-chip" title="Rolling 24-hour glow reset clock">
                <Clock size={12} />
                <span>{formatCountdown(activeCity.darkAtMs, nowMs)}</span>
              </span>
            )}
          </div>

          <div className="prayer-metrics-row">
            <div className="prayer-metric">
              <div className="prayer-metric-num" id="drawer-active-prayers">
                {formatExactNumber(activeCity ? activeCity.active24hCount : countryTotal24h)}
              </div>
              <div className="prayer-metric-label">Prayers (last 24h)</div>
            </div>
            <div className="prayer-metric-divider" />
            <div className="prayer-metric">
              <div className="prayer-metric-num prayer-metric-num--muted">
                {formatExactNumber(activeCity ? activeCity.allTimeCount : countryTotalAllTime)}
              </div>
              <div className="prayer-metric-label">All-time prayers</div>
            </div>
          </div>

          {prayTarget ? (
            <button
              id="btn-pray-action"
              type="button"
              className={`btn-pray ${showJustPrayed ? 'btn-pray--lit' : ''}`}
              disabled={isSubmitting || cooldownRemainingSec > 0}
              onClick={() => onPrayForCity(prayTarget)}
            >
              {showJustPrayed ? (
                <>
                  <Check size={17} />
                  <span>
                    Light Sent to {prayTarget.name}
                    {cooldownRemainingSec > 0 ? ` · ${cooldownRemainingSec}s` : ''}
                  </span>
                </>
              ) : isSubmitting ? (
                <>
                  <Flame size={17} />
                  <span>Lighting {prayTarget.name}…</span>
                </>
              ) : cooldownRemainingSec > 0 ? (
                <>
                  <Flame size={17} />
                  <span>Pray Again in {cooldownRemainingSec}s</span>
                </>
              ) : (
                <>
                  <Flame size={17} />
                  <span>I Prayed for {prayTarget.name}</span>
                </>
              )}
            </button>
          ) : (
            <div className="no-city-note">
              This territory has no major city pin mapped yet—explore its Joshua Project profile below.
            </div>
          )}

          <p className="prayer-clock-note">
            Each prayer illuminates {prayTarget ? prayTarget.name : displayPlaceName} and its surrounding region for 24 hours before gently returning to dark.
          </p>
        </section>

        {/* 2. Guided Prayer Prompts */}
        <section className="drawer-section">
          <h3 className="section-heading">
            <Sparkles size={13} />
            <span>How to Pray</span>
          </h3>
          <ul className="prompt-list">
            {prompts.map((prompt, idx) => (
              <li key={idx} className="prompt-item">
                {prompt}
              </li>
            ))}
          </ul>
        </section>

        {/* 3. Major Cities in Country (especially helpful when a country polygon is clicked) */}
        {countryCities.length > 0 && (
          <section className="drawer-section">
            <h3 className="section-heading">
              <MapPin size={13} />
              <span>Major Cities in {displayCountryName}</span>
            </h3>
            <div className="city-chip-list">
              {countryCities.map((c) => {
                const isSelected = activeCity?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`city-chip ${isSelected ? 'city-chip--active' : ''} ${c.active24hCount > 0 ? 'city-chip--lit' : ''}`}
                    onClick={() => onSelectCity(c)}
                  >
                    <span className="city-chip-name">
                      {c.name}
                      {c.isCapital ? ' ★' : ''}
                    </span>
                    <span className="city-chip-meta">
                      {c.active24hCount > 0
                        ? `${c.active24hCount} lit`
                        : formatCompactNumber(c.population)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 4. Joshua Project Country Demographics */}
        <section className="drawer-section">
          <div className="section-heading-row">
            <h3 className="section-heading">
              <Users size={13} />
              <span>Demographics · Joshua Project</span>
            </h3>
            {jp?.window1040 && <span className="window-tag">10/40 Window</span>}
          </div>

          {countryLoading ? (
            <div className="skeleton-stack">
              <div className="skeleton-line" />
              <div className="skeleton-line skeleton-line--short" />
              <div className="skeleton-line" />
            </div>
          ) : jp ? (
            <>
              <div className="demo-grid">
                <div className="demo-stat">
                  <span className="demo-label">Population</span>
                  <span className="demo-value">{formatCompactNumber(jp.population)}</span>
                </div>
                <div className="demo-stat">
                  <span className="demo-label">Primary Religion</span>
                  <span className="demo-value">{jp.primaryReligion}</span>
                </div>
                <div className="demo-stat">
                  <span className="demo-label">Christian / Evang.</span>
                  <span className="demo-value">
                    {formatPercent(jp.percentChristian)}
                    <span className="demo-sub"> / {formatPercent(jp.percentEvangelical)}</span>
                  </span>
                </div>
                <div className="demo-stat">
                  <span className="demo-label">Unreached Groups</span>
                  <span className="demo-value demo-value--amber">
                    {formatExactNumber(jp.unreachedPeopleGroups)}
                    <span className="demo-sub"> of {formatExactNumber(jp.totalPeopleGroups)}</span>
                  </span>
                </div>
              </div>

              {/* Religion Breakdown Bar */}
              {religionSegments.length > 0 && (
                <div className="religion-block">
                  <div className="religion-bar" role="img" aria-label="Religious demographic breakdown">
                    {religionSegments.map((seg) => (
                      <div
                        key={seg.label}
                        className="religion-seg"
                        style={{ width: `${Math.max(1.5, seg.value)}%`, backgroundColor: seg.color }}
                        title={`${seg.label}: ${formatPercent(seg.value)}`}
                      />
                    ))}
                  </div>
                  <div className="religion-legend">
                    {religionSegments.map((seg) => (
                      <span key={seg.label} className="legend-item">
                        <span className="legend-dot" style={{ backgroundColor: seg.color }} />
                        <span>
                          {seg.label} {formatPercent(seg.value)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Languages & Scripture Quick Facts */}
              <div className="fact-row">
                <span className="fact-item">
                  <Languages size={13} />
                  <span>
                    {jp.officialLanguage ? `${jp.officialLanguage} · ` : ''}
                    {formatExactNumber(jp.primaryLanguagesCount)} languages
                  </span>
                </span>
                <span className="fact-item">
                  <BookOpen size={13} />
                  <span>
                    {jp.jpScaleText || 'Missions Profile'} · {formatCompactNumber(jp.unreachedPopulation)} unreached
                  </span>
                </span>
              </div>

              <a
                href={jp.countryUrl}
                target="_blank"
                rel="noreferrer"
                className="jp-external-link"
              >
                <span>View full {jp.name} profile on Joshua Project</span>
                <ExternalLink size={12} />
              </a>
            </>
          ) : (
            <p className="empty-note">
              Detailed Joshua Project statistics are currently unavailable for this selection.
            </p>
          )}
        </section>

        {/* 5. Top Unreached People Groups in Country */}
        {!countryLoading && unreachedGroups.length > 0 && (
          <section className="drawer-section">
            <h3 className="section-heading">
              <Globe2 size={13} />
              <span>
                {unreachedGroups.some((g) => g.leastReached)
                  ? `Unreached People Groups in ${displayCountryName}`
                  : `People Groups in ${displayCountryName}`}
              </span>
            </h3>
            <div className="pg-list">
              {unreachedGroups.slice(0, 6).map((pg) => (
                <a
                  key={`${pg.peopleId3}-${pg.rog3}`}
                  href={pg.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pg-row"
                >
                  {pg.photoUrl ? (
                    <img
                      src={pg.photoUrl}
                      alt={pg.name}
                      className="pg-avatar"
                      loading="lazy"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="pg-avatar pg-avatar--fallback">
                      {pg.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="pg-info">
                    <div className="pg-name-row">
                      <span className="pg-name">{pg.name}</span>
                      {pg.leastReached && <span className="pg-unreached-dot" title="Unreached" />}
                    </div>
                    <div className="pg-meta">
                      Pop. {formatCompactNumber(pg.population)} · {pg.primaryReligion} · {pg.primaryLanguage}
                    </div>
                    <div className="pg-sub">
                      {formatPercent(pg.percentEvangelical)} Evangelical · {pg.bibleStatus}
                    </div>
                  </div>
                  <ExternalLink size={13} className="pg-link-icon" />
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
