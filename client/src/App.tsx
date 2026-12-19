import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchBootstrap,
  fetchCountryDetail,
  fetchDailyUnreached,
  recordPrayer,
} from './api';
import {
  PrayerGlobeCanvas,
  type CameraTarget,
  type RipplePulse,
} from './components/PrayerGlobeCanvas';
import { GlobalHud } from './components/GlobalHud';
import { LocationDrawer } from './components/LocationDrawer';
import type {
  CityPrayerState,
  CountryDetailResponse,
  DailyUnreachedResponse,
  GlobalStats,
  PrayerSseEvent,
  SelectedLocation,
} from './types';

const INITIAL_GLOBAL: GlobalStats = {
  active24hPrayers: 0,
  litCitiesCount: 0,
  totalCitiesCount: 0,
  allTimePrayers: 0,
  serverTimeMs: Date.now(),
};

export function App() {
  const [cities, setCities] = useState<CityPrayerState[]>([]);
  const [globalStats, setGlobalStats] = useState<GlobalStats>(INITIAL_GLOBAL);
  const [selected, setSelected] = useState<SelectedLocation>(null);
  const [cameraTarget, setCameraTarget] = useState<CameraTarget | null>(null);
  const [ripples, setRipples] = useState<RipplePulse[]>([]);
  const [dailyUnreached, setDailyUnreached] = useState<DailyUnreachedResponse | null>(null);

  const [countryDetail, setCountryDetail] = useState<CountryDetailResponse | null>(null);
  const [countryLoading, setCountryLoading] = useState(false);

  const [prayingCityId, setPrayingCityId] = useState<string | null>(null);
  const [justPrayedCityId, setJustPrayedCityId] = useState<string | null>(null);
  const [cooldownUntilByCity, setCooldownUntilByCity] = useState<Record<string, number>>({});
  const [liveFeedText, setLiveFeedText] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const countryCacheRef = useRef<Map<string, CountryDetailResponse>>(new Map());
  const liveFeedTimerRef = useRef<number | null>(null);
  const justPrayedTimerRef = useRef<number | null>(null);

  const triggerRipple = useCallback((lat: number, lng: number, intensity = 0.6) => {
    const id = `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const pulse: RipplePulse = {
      id,
      lat,
      lng,
      maxR: 3.4 + intensity * 3.8,
      propagationSpeed: 2.1,
      repeatPeriod: 1200,
      createdAt: Date.now(),
    };
    setRipples((prev) => [...prev.slice(-14), pulse]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 3600);
  }, []);

  const showLiveFeed = useCallback((text: string) => {
    setLiveFeedText(text);
    if (liveFeedTimerRef.current) {
      window.clearTimeout(liveFeedTimerRef.current);
    }
    liveFeedTimerRef.current = window.setTimeout(() => {
      setLiveFeedText(null);
    }, 5200);
  }, []);

  // Initial bootstrap + daily unreached + periodic 24h decay sync
  useEffect(() => {
    let active = true;

    const loadBootstrap = async () => {
      try {
        const data = await fetchBootstrap();
        if (!active) return;
        setCities(data.cities);
        setGlobalStats(data.global);
        setBootError(null);
      } catch (err) {
        if (!active) return;
        setBootError(err instanceof Error ? err.message : 'Unable to reach Prayer Globe server');
      }
    };

    loadBootstrap();

    fetchDailyUnreached()
      .then((res) => {
        if (active) setDailyUnreached(res);
      })
      .catch(() => {
        // Daily spotlight is optional if API unavailable
      });

    // Periodic refresh so aging 24-hour glows smoothly decay and reset
    const syncInterval = window.setInterval(loadBootstrap, 30_000);

    return () => {
      active = false;
      window.clearInterval(syncInterval);
    };
  }, []);

  // Subscribe to Server-Sent Events for real-time global prayer updates
  useEffect(() => {
    const evtSource = new EventSource('/api/events');

    evtSource.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as PrayerSseEvent;
        if (msg.global) {
          setGlobalStats(msg.global);
        }
        if (msg.type === 'prayer' && msg.city) {
          const updatedCity = msg.city;
          setCities((prev) =>
            prev.map((c) => (c.id === updatedCity.id ? updatedCity : c))
          );
          triggerRipple(updatedCity.lat, updatedCity.lng, updatedCity.glowIntensity);
          showLiveFeed(
            `Prayer lifted for ${updatedCity.name}, ${updatedCity.countryName} · ${updatedCity.active24hCount} in 24h`
          );
        }
      } catch {
        // Ignore malformed frames
      }
    };

    return () => {
      evtSource.close();
    };
  }, [triggerRipple, showLiveFeed]);

  // Load Joshua Project country demographics whenever selected location changes
  const activeIso3 =
    selected?.kind === 'country'
      ? selected.iso3
      : selected?.kind === 'city'
        ? cities.find((c) => c.id === selected.cityId)?.iso3 ?? null
        : null;

  useEffect(() => {
    if (!activeIso3) {
      setCountryDetail(null);
      setCountryLoading(false);
      return;
    }

    const cached = countryCacheRef.current.get(activeIso3);
    if (cached) {
      setCountryDetail(cached);
      setCountryLoading(false);
      return;
    }

    let cancelled = false;
    setCountryLoading(true);
    setCountryDetail(null);

    fetchCountryDetail(activeIso3)
      .then((detail) => {
        if (cancelled) return;
        countryCacheRef.current.set(activeIso3, detail);
        setCountryDetail(detail);
      })
      .catch(() => {
        if (!cancelled) {
          setCountryDetail({
            country: null,
            unreachedPeopleGroups: [],
            source: 'unavailable',
            fetchedAtMs: null,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setCountryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeIso3]);

  const handleSelectCity = useCallback((city: CityPrayerState) => {
    setSelected({ kind: 'city', cityId: city.id });
    setCameraTarget({
      lat: city.lat,
      lng: city.lng,
      altitude: 1.45,
      nonce: Date.now(),
    });
  }, []);

  const handleSelectCountry = useCallback(
    (iso3: string, countryName: string, lat: number, lng: number) => {
      setSelected({ kind: 'country', iso3, countryName, lat, lng });
      setCameraTarget({
        lat,
        lng,
        altitude: 1.75,
        nonce: Date.now(),
      });
    },
    []
  );

  const handlePrayForCity = useCallback(
    async (city: CityPrayerState) => {
      setPrayingCityId(city.id);
      try {
        const res = await recordPrayer(city.id);
        setCities((prev) => prev.map((c) => (c.id === res.city.id ? res.city : c)));
        setGlobalStats(res.global);
        setCooldownUntilByCity((prev) => ({
          ...prev,
          [city.id]: Date.now() + res.cooldownMs,
        }));
        setJustPrayedCityId(city.id);
        if (justPrayedTimerRef.current) {
          window.clearTimeout(justPrayedTimerRef.current);
        }
        justPrayedTimerRef.current = window.setTimeout(() => {
          setJustPrayedCityId(null);
        }, 2800);

        triggerRipple(res.city.lat, res.city.lng, Math.max(0.45, res.city.glowIntensity));
        showLiveFeed(
          `Your prayer illuminated ${res.city.name}, ${res.city.countryName}`
        );
      } catch (err) {
        const typedErr = err as Error & { retryAfterMs?: number; status?: number };
        if (typedErr.status === 429 && typedErr.retryAfterMs) {
          setCooldownUntilByCity((prev) => ({
            ...prev,
            [city.id]: Date.now() + typedErr.retryAfterMs!,
          }));
        }
        showLiveFeed(typedErr.message || 'Unable to record prayer right now');
      } finally {
        setPrayingCityId(null);
      }
    },
    [triggerRipple, showLiveFeed]
  );

  const handleFlyToDarkCity = useCallback(() => {
    if (cities.length === 0) return;
    const darkCities = cities.filter((c) => c.active24hCount === 0);
    const pool = darkCities.length > 0 ? darkCities : [...cities].sort((a, b) => a.active24hCount - b.active24hCount).slice(0, 20);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) {
      handleSelectCity(pick);
      showLiveFeed(`Exploring ${pick.name}, ${pick.countryName} — currently dark`);
    }
  }, [cities, handleSelectCity, showLiveFeed]);

  const handleFlyToDailyUnreached = useCallback(() => {
    const pg = dailyUnreached?.peopleGroup;
    if (!pg) return;

    const nearestCity = dailyUnreached?.nearestCityId
      ? cities.find((c) => c.id === dailyUnreached.nearestCityId)
      : null;

    if (pg.lat !== null && pg.lng !== null) {
      triggerRipple(pg.lat, pg.lng, 0.75);
    }

    if (nearestCity) {
      setSelected({ kind: 'city', cityId: nearestCity.id });
      setCameraTarget({
        lat: pg.lat ?? nearestCity.lat,
        lng: pg.lng ?? nearestCity.lng,
        altitude: 1.4,
        nonce: Date.now(),
      });
    } else if (pg.iso3) {
      setSelected({
        kind: 'country',
        iso3: pg.iso3,
        countryName: pg.countryName,
        lat: pg.lat ?? 20,
        lng: pg.lng ?? 100,
      });
      setCameraTarget({
        lat: pg.lat ?? 20,
        lng: pg.lng ?? 100,
        altitude: 1.55,
        nonce: Date.now(),
      });
    }
    showLiveFeed(`Unreached of the Day: ${pg.name} in ${pg.countryName}`);
  }, [dailyUnreached, cities, triggerRipple, showLiveFeed]);

  return (
    <main className="app-shell">
      <PrayerGlobeCanvas
        cities={cities}
        selected={selected}
        cameraTarget={cameraTarget}
        ripples={ripples}
        onSelectCity={handleSelectCity}
        onSelectCountry={handleSelectCountry}
      />

      <GlobalHud
        cities={cities}
        global={globalStats}
        dailyUnreached={dailyUnreached}
        liveFeedText={liveFeedText}
        drawerOpen={selected !== null}
        onSelectCity={handleSelectCity}
        onSelectCountryByIso3={handleSelectCountry}
        onFlyToDarkCity={handleFlyToDarkCity}
        onFlyToDailyUnreached={handleFlyToDailyUnreached}
      />

      <LocationDrawer
        selected={selected}
        cities={cities}
        countryDetail={countryDetail}
        countryLoading={countryLoading}
        prayingCityId={prayingCityId}
        cooldownUntilByCity={cooldownUntilByCity}
        justPrayedCityId={justPrayedCityId}
        onClose={() => setSelected(null)}
        onPrayForCity={handlePrayForCity}
        onSelectCity={handleSelectCity}
      />

      {bootError && (
        <div className="error-banner" role="alert">
          {bootError}
        </div>
      )}
    </main>
  );
}

export default App;
