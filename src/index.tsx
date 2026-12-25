import React from 'react';
import type { PluginComponentProps } from './hs-plugin';
import { hostFrameStyle } from './host-style';
import { buildForecast, describeCode, formatTemp, hourIconKind, type Forecast } from './weather-logic';
import { ICON_KEYFRAMES, WeatherIcon } from './weather-icons';

const PLUGIN_ID = 'weather-animated';
const DEFAULT_LAT = 48.1371;
const DEFAULT_LON = 11.5754;

type PluginFetch = (
  pluginId: string,
  options: { url: string; method?: string; headers?: Record<string, string>; cacheTtlMs?: number },
) => Promise<Response>;

function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && value !== '' && value !== null ? n : fallback;
}

/** Holt Aktuell-, Stunden- und Tageswerte in einem Open-Meteo-Aufruf (kostenlos,
 *  ohne API-Key) über den serverseitigen `pluginFetch`-Proxy des Hosts. Bei
 *  einem Fehler bleiben die zuletzt geladenen Werte stehen. */
function useForecast(lat: number, lon: number, hourlyCount: number, dailyCount: number, refreshMs: number) {
  const [forecast, setForecast] = React.useState<Forecast | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const pluginFetch = window.__HS_SDK__?.pluginFetch as PluginFetch | undefined;
        if (!pluginFetch) throw new Error('SDK nicht verfügbar');
        const params = new URLSearchParams({
          latitude: String(lat),
          longitude: String(lon),
          current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m',
          hourly: 'temperature_2m,weather_code,is_day,precipitation_probability',
          daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
          timezone: 'auto',
          forecast_days: String(Math.min(16, dailyCount + 2)),
          wind_speed_unit: 'kmh',
        });
        const res = await pluginFetch(PLUGIN_ID, {
          url: `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
          cacheTtlMs: Math.max(60000, refreshMs - 60000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const built = buildForecast(await res.json(), hourlyCount, dailyCount);
        if (cancelled) return;
        if (built) {
          setForecast(built);
          setFailed(false);
        } else {
          setFailed(true);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }

    load();
    const id = setInterval(load, refreshMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [lat, lon, hourlyCount, dailyCount, refreshMs]);

  return { forecast, failed };
}

/** Breite Kachel: Aktuell | Stunden | Tage als Liste. Schmale Kachel (unter
 *  1200 px): Tage rutschen als eine Zeile unter die Stunden. */
const LAYOUT_CSS = `
.hsw { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 2em; width: 100%; height: 100%; }
.hsw-now { display: flex; align-items: center; gap: 1.1em; }
.hsw-temp { font-size: 5.6em; }
.hsw-outlook { font-size: 1.9em; }
.hsw-hours { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); padding: 0 1.4em; border-left: 1px solid rgba(255,255,255,0.14); border-right: 1px solid rgba(255,255,255,0.14); }
.hsw-hour { display: flex; flex-direction: column; align-items: center; gap: 0.35em; }
.hsw-h { font-size: 1.3em; opacity: 0.8; }
.hsw-t { font-size: 1.9em; font-weight: 600; line-height: 1.1; }
.hsw-p { font-size: 1.25em; font-weight: 500; color: #93c5fd; min-height: 1.2em; }
.hsw-days { display: flex; flex-direction: column; gap: 0.5em; }
.hsw-day { display: flex; align-items: center; gap: 0.6em; font-size: 1.5em; white-space: nowrap; }
.hsw-wd { width: 1.8em; opacity: 0.8; }
@container (max-width: 1200px) {
  .hsw { grid-template-columns: auto minmax(0, 1fr); column-gap: 1.2em; row-gap: 0.6em; }
  .hsw-now { grid-row: 1 / 3; flex-direction: column; align-items: flex-start; gap: 0.3em; }
  .hsw-now svg { width: 4.6em; height: 4.6em; }
  .hsw-temp { font-size: 4.4em; }
  .hsw-outlook { font-size: 1.45em; }
  .hsw-hours { padding: 0 0 0 0.8em; border-right: 0; }
  .hsw-hour svg { width: 2.5em; height: 2.5em; }
  .hsw-t { font-size: 1.6em; }
  .hsw-days { flex-direction: row; justify-content: space-around; padding-left: 0.8em; border-left: 1px solid rgba(255,255,255,0.14); }
  .hsw-day { font-size: 1.1em; gap: 0.35em; }
  .hsw-day svg { width: 1.7em; height: 1.7em; }
  .hsw-wd { width: auto; }
  .hsw-day:nth-child(n+4) { display: none; }
}
`;

export default function WeatherAnimatedPlugin({ config, style }: PluginComponentProps) {
  const lat = num(config.latitude, DEFAULT_LAT);
  const lon = num(config.longitude, DEFAULT_LON);
  const hourlyCount = Math.min(12, Math.max(0, Math.round(num(config.hourlyCount, 6))));
  const dailyCount = Math.min(7, Math.max(0, Math.round(num(config.dailyCount, 4))));
  const refreshMs = Math.max(300000, num(config.refreshIntervalMs, 600000));
  const location = typeof config.locationName === 'string' ? config.locationName.trim() : 'München';

  const { forecast, failed } = useForecast(lat, lon, hourlyCount, dailyCount, refreshMs);

  const root: React.CSSProperties = {
    ...hostFrameStyle(style),
    containerType: 'size',
  };

  if (!forecast) {
    return (
      <div style={root}>
        <span style={{ opacity: 0.6, fontSize: '0.9em' }}>
          {failed ? 'Wetterdaten momentan nicht verfügbar' : 'Lade Wetter…'}
        </span>
      </div>
    );
  }

  const { current, todayMax, todayMin, hourly, daily, outlook } = forecast;
  const info = describeCode(current.code);
  const details = [
    location,
    info.label,
    todayMax !== null && todayMin !== null ? `${formatTemp(todayMax)} / ${formatTemp(todayMin)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div style={root}>
      <style>{ICON_KEYFRAMES + LAYOUT_CSS}</style>
      <div className="hsw">
        <div className="hsw-now">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.8em' }}>
            <WeatherIcon kind={info.kind} isDay={current.isDay} size="8.5em" />
            <div className="hsw-temp" style={{ fontWeight: 300, lineHeight: 1 }}>
              {formatTemp(current.temp)}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35em' }}>
            <div className="hsw-outlook" style={{ fontWeight: 600, lineHeight: 1.15 }}>
              {outlook || info.label}
            </div>
            <div style={{ fontSize: '1.1em', opacity: 0.8 }}>{details}</div>
            {current.feelsLike !== null && (
              <div style={{ fontSize: '1.1em', opacity: 0.8 }}>Gefühlt {formatTemp(current.feelsLike)}</div>
            )}
          </div>
        </div>

        {hourly.length > 0 && (
          <div className="hsw-hours">
            {hourly.map((h) => (
              <div className="hsw-hour" key={h.hour}>
                <span className="hsw-h">{h.hour} Uhr</span>
                <WeatherIcon kind={hourIconKind(h)} isDay={h.isDay} size="3.6em" />
                <span className="hsw-t">{formatTemp(h.temp)}</span>
                <span className="hsw-p">
                  {h.precipProbability !== null && h.precipProbability >= 30 ? `${Math.round(h.precipProbability)} %` : ''}
                </span>
              </div>
            ))}
          </div>
        )}

        {daily.length > 0 && (
          <div className="hsw-days">
            {daily.map((d) => (
              <div className="hsw-day" key={d.weekday}>
                <span className="hsw-wd">{d.weekday}</span>
                <WeatherIcon kind={describeCode(d.code).kind} isDay size="1.8em" />
                <span>
                  <b style={{ fontWeight: 600 }}>{formatTemp(d.max)}</b>
                  <span style={{ opacity: 0.7 }}> / {formatTemp(d.min)}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
