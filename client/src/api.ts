import type {
  BootstrapResponse,
  CountryDetailResponse,
  DailyUnreachedResponse,
  PrayerRecordedResponse,
} from './types';

function getClientId(): string {
  const key = 'prayer_globe_client_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `pg-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const res = await fetch('/api/bootstrap');
  if (!res.ok) {
    throw new Error(`Failed to load Prayer Globe state (${res.status})`);
  }
  return (await res.json()) as BootstrapResponse;
}

export async function recordPrayer(cityId: string): Promise<PrayerRecordedResponse> {
  const res = await fetch('/api/prayers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-client-id': getClientId(),
    },
    body: JSON.stringify({ cityId }),
  });

  if (res.status === 429) {
    const body = (await res.json()) as { error?: string; retryAfterMs?: number };
    const err = new Error(body.error ?? 'Please wait a moment before praying again.') as Error & {
      retryAfterMs?: number;
      status?: number;
    };
    err.retryAfterMs = body.retryAfterMs ?? 3000;
    err.status = 429;
    throw err;
  }

  if (!res.ok) {
    throw new Error(`Failed to record prayer (${res.status})`);
  }
  return (await res.json()) as PrayerRecordedResponse;
}

export async function fetchCountryDetail(iso3: string): Promise<CountryDetailResponse> {
  const res = await fetch(`/api/jp/country/${encodeURIComponent(iso3)}`);
  if (!res.ok) {
    throw new Error(`Failed to load country data (${res.status})`);
  }
  return (await res.json()) as CountryDetailResponse;
}

export async function fetchDailyUnreached(): Promise<DailyUnreachedResponse> {
  const res = await fetch('/api/jp/daily-unreached');
  if (!res.ok) {
    throw new Error(`Failed to load Unreached of the Day (${res.status})`);
  }
  return (await res.json()) as DailyUnreachedResponse;
}
