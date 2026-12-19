import type { CityPrayerState, JoshuaProjectCountry } from '../types';

export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return n.toLocaleString();
}

export function formatExactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString();
}

export function formatPercent(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0%';
  if (n < 0.1) return '<0.1%';
  if (n < 10) return `${n.toFixed(1)}%`;
  return `${Math.round(n)}%`;
}

export function formatCountdown(darkAtMs: number | null, nowMs: number): string {
  if (!darkAtMs) return 'Dark · Ready for prayer';
  const remaining = Math.max(0, darkAtMs - nowMs);
  if (remaining <= 0) return 'Resetting to dark…';

  const totalSeconds = Math.floor(remaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatLocalTime(timezone: string, nowMs: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(nowMs));
  } catch {
    return '—';
  }
}

export function getGlowStageLabel(active24hCount: number): { label: string; tone: 'dark' | 'ember' | 'glow' | 'radiant' } {
  if (active24hCount <= 0) return { label: 'Dark · Unprayed', tone: 'dark' };
  if (active24hCount === 1) return { label: 'First Ember Lit', tone: 'ember' };
  if (active24hCount < 10) return { label: 'Warm City Glow', tone: 'glow' };
  return { label: 'Radiant Beacon', tone: 'radiant' };
}

export function buildPrayerPrompts(
  placeName: string,
  countryName: string,
  jpCountry: JoshuaProjectCountry | null,
  city?: CityPrayerState | null
): string[] {
  const prompts: string[] = [];

  if (city) {
    prompts.push(
      `Pray for peace, hope, and spiritual awakening among the ${formatCompactNumber(city.population)} people living across ${city.name} and its surrounding communities.`
    );
  } else {
    prompts.push(
      `Lift up the people, families, and leaders of ${countryName}—asking for peace, justice, and open hearts across every city and village.`
    );
  }

  if (jpCountry) {
    if (jpCountry.unreachedPeopleGroups > 0) {
      prompts.push(
        `Intercede for the ${formatExactNumber(jpCountry.unreachedPeopleGroups)} unreached people groups in ${jpCountry.name} (${formatCompactNumber(jpCountry.unreachedPopulation)} people), where ${jpCountry.primaryReligion} is the primary faith tradition.`
      );
    } else {
      prompts.push(
        `Pray for believers and local churches in ${jpCountry.name} (${formatPercent(jpCountry.percentChristian)} Christian) to serve their neighbors with compassion and renewed faith.`
      );
    }

    if (jpCountry.translationNeeded > 0) {
      prompts.push(
        `Ask God to strengthen Bible translators and local storytellers serving the ${jpCountry.primaryLanguagesCount} languages spoken in ${jpCountry.name}, especially where Scripture is still needed.`
      );
    } else {
      prompts.push(
        `Pray for a fresh outpouring of grace and healing over ${placeName}, that light would shine brightly into every neighborhood and home.`
      );
    }
  } else {
    prompts.push(
      `Pray for local communities, workers, and families in ${placeName} to encounter hope, kindness, and lasting peace today.`
    );
    prompts.push(
      `Ask that compassionate servants and peacemakers would be strengthened across ${countryName}.`
    );
  }

  return prompts;
}
