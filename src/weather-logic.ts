export type IconKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

export interface CodeInfo {
  kind: IconKind;
  label: string;
}

/** WMO-Wettercode (Open-Meteo) → Symbolart und deutsche Beschreibung, siehe
 *  https://open-meteo.com/en/docs#weathervariables */
export function describeCode(code: number): CodeInfo {
  if (code === 0) return { kind: 'clear', label: 'Klarer Himmel' };
  if (code === 1) return { kind: 'clear', label: 'Überwiegend klar' };
  if (code === 2) return { kind: 'partly', label: 'Teils bewölkt' };
  if (code === 3) return { kind: 'cloudy', label: 'Bedeckt' };
  if (code === 45 || code === 48) return { kind: 'fog', label: 'Nebel' };
  if (code >= 51 && code <= 57) return { kind: 'drizzle', label: 'Nieselregen' };
  if (code === 61 || code === 80) return { kind: 'rain', label: 'Leichter Regen' };
  if (code === 63 || code === 81) return { kind: 'rain', label: 'Regen' };
  if (code === 65 || code === 82 || code === 66 || code === 67) return { kind: 'rain', label: 'Starker Regen' };
  if (code === 71 || code === 85) return { kind: 'snow', label: 'Leichter Schneefall' };
  if (code === 73 || code === 86) return { kind: 'snow', label: 'Schneefall' };
  if (code === 75 || code === 77) return { kind: 'snow', label: 'Starker Schneefall' };
  if (code >= 95 && code <= 99) return { kind: 'thunder', label: 'Gewitter' };
  return { kind: 'cloudy', label: 'Bewölkt' };
}

export interface CurrentWeather {
  temp: number;
  feelsLike: number | null;
  code: number;
  isDay: boolean;
  wind: number | null;
}

export interface HourPoint {
  /** Volle Stunde, 0–23. */
  hour: number;
  temp: number;
  code: number;
  isDay: boolean;
  precipProbability: number | null;
}

export interface DayPoint {
  /** Kurzer Wochentag, z. B. "Sa.". */
  weekday: string;
  code: number;
  max: number;
  min: number;
  precipProbability: number | null;
}

export interface Forecast {
  current: CurrentWeather;
  todayMax: number | null;
  todayMin: number | null;
  hourly: HourPoint[];
  daily: DayPoint[];
  /** Kurzer Klartext zum Niederschlag, z. B. "Ab 15 Uhr Regen". */
  outlook: string;
}

/** Ab dieser Wahrscheinlichkeit gilt eine Stunde als nass, auch wenn der
 *  Wettercode noch "bedeckt" meldet (beides stammt aus verschiedenen Modellen
 *  und widerspricht sich gelegentlich). */
const WET_PROBABILITY = 70;
const OUTLOOK_HOURS = 12;

function isWetKind(kind: IconKind): boolean {
  return kind === 'drizzle' || kind === 'rain' || kind === 'snow' || kind === 'thunder';
}

/** Symbol einer Stunde, passend zur angezeigten Regenwahrscheinlichkeit. */
export function hourIconKind(h: Pick<HourPoint, 'code' | 'temp' | 'precipProbability'>): IconKind {
  const kind = describeCode(h.code).kind;
  if (isWetKind(kind) || (h.precipProbability ?? 0) < WET_PROBABILITY) return kind;
  return h.temp <= 0 ? 'snow' : 'drizzle';
}

function precipWord(kind: IconKind): string {
  if (kind === 'snow') return 'Schnee';
  if (kind === 'thunder') return 'Gewitter';
  return 'Regen';
}

/** Der eine Satz, den man im Vorbeigehen braucht. `hours` sind die nächsten
 *  vollen Stunden nach `nowHour`. */
export function precipOutlook(currentCode: number, nowHour: number, hours: HourPoint[]): string {
  if (hours.length === 0) return '';
  const wet = hours.map((h) => isWetKind(hourIconKind(h)));
  const currentKind = describeCode(currentCode).kind;

  if (isWetKind(currentKind)) {
    // Erst zwei trockene Stunden in Folge zählen als Ende, nicht jede Lücke.
    const end = wet.findIndex((w, i) => !w && i + 1 < wet.length && !wet[i + 1]);
    const word = precipWord(currentKind);
    return end === -1 ? `${word} hält an` : `${word} bis ${hours[end].hour} Uhr`;
  }

  const start = wet.indexOf(true);
  if (start === -1) return 'Bleibt trocken';
  const { hour } = hours[start];
  const word = precipWord(hourIconKind(hours[start]));
  if (hour < nowHour) return `${hour < 5 ? 'Nachts' : 'Morgen'} ab ${hour} Uhr ${word}`;
  return `Ab ${hour} Uhr ${word}`;
}

/** Antwort von Open-Meteo, nur die verwendeten Felder. */
interface OpenMeteoResponse {
  current?: {
    time?: string;
    temperature_2m?: number;
    apparent_temperature?: number;
    weather_code?: number;
    is_day?: number;
    wind_speed_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    weather_code?: number[];
    is_day?: number[];
    precipitation_probability?: (number | null)[];
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: (number | null)[];
  };
}

const WEEKDAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];

/** "2026-10-10" → "Sa." ohne Zeitzonenfallen (Datum wird als lokales Datum
 *  der Orts-Zeitzone gelesen, nicht als UTC). */
export function weekdayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Bereitet die Open-Meteo-Antwort für die Anzeige auf: aktuelle Werte, die
 *  nächsten `hourlyCount` vollen Stunden und die nächsten `dailyCount` Tage
 *  (ohne heute — heute steckt im aktuellen Block). Gibt null zurück, wenn
 *  die Antwort nicht brauchbar ist. */
export function buildForecast(
  data: OpenMeteoResponse | null | undefined,
  hourlyCount: number,
  dailyCount: number,
): Forecast | null {
  const cur = data?.current;
  if (!cur || typeof cur.temperature_2m !== 'number' || typeof cur.weather_code !== 'number') return null;

  const current: CurrentWeather = {
    temp: cur.temperature_2m,
    feelsLike: typeof cur.apparent_temperature === 'number' ? cur.apparent_temperature : null,
    code: cur.weather_code,
    isDay: Number(cur.is_day) === 1,
    wind: typeof cur.wind_speed_10m === 'number' ? cur.wind_speed_10m : null,
  };

  const upcoming: HourPoint[] = [];
  const h = data?.hourly;
  if (h?.time && h.temperature_2m && h.weather_code && cur.time) {
    // Zeitstrings sind lokale Ortszeit ("2026-10-10T16:00"); ein
    // Stringvergleich bis zur Stunde genügt und umgeht Zeitzonenumrechnung.
    const currentHour = cur.time.slice(0, 13);
    for (let i = 0; i < h.time.length && upcoming.length < Math.max(hourlyCount, OUTLOOK_HOURS); i++) {
      if (h.time[i].slice(0, 13) <= currentHour) continue;
      upcoming.push({
        hour: Number(h.time[i].slice(11, 13)),
        temp: h.temperature_2m[i],
        code: h.weather_code[i],
        isDay: h.is_day ? Number(h.is_day[i]) === 1 : true,
        precipProbability: h.precipitation_probability?.[i] ?? null,
      });
    }
  }

  const hourly = upcoming.slice(0, hourlyCount);
  const nowHour = Number(cur.time?.slice(11, 13) ?? 0);
  const outlook = precipOutlook(current.code, nowHour, upcoming.slice(0, OUTLOOK_HOURS));

  const daily: DayPoint[] = [];
  const d = data?.daily;
  let todayMax: number | null = null;
  let todayMin: number | null = null;
  if (d?.time && d.temperature_2m_max && d.temperature_2m_min && d.weather_code) {
    todayMax = d.temperature_2m_max[0] ?? null;
    todayMin = d.temperature_2m_min[0] ?? null;
    for (let i = 1; i < d.time.length && daily.length < dailyCount; i++) {
      daily.push({
        weekday: weekdayShort(d.time[i]),
        code: d.weather_code[i],
        max: d.temperature_2m_max[i],
        min: d.temperature_2m_min[i],
        precipProbability: d.precipitation_probability_max?.[i] ?? null,
      });
    }
  }

  return { current, todayMax, todayMin, hourly, daily, outlook };
}

/** 13.6 → "14°" (ganze Grad, "−" statt "-" für Minuswerte). */
export function formatTemp(value: number): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? '−' : ''}${Math.abs(rounded)}°`;
}
