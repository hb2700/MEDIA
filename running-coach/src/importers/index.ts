// Import d'activités : FIT (Garmin), GPX, TCX, CSV. Déduplication incluse.
import type * as FitSdk from '@garmin/fitsdk';
import type { Activity, Sport } from '../lib/types';
import { toISODate, uid } from '../lib/dates';
import { parseDuration } from '../lib/format';

// Le SDK FIT est volumineux : chargé seulement à l'import d'un fichier .fit
let fitSdk: typeof FitSdk | null = null;
export async function loadFitSdk(): Promise<typeof FitSdk> {
  fitSdk ??= await import('@garmin/fitsdk');
  return fitSdk;
}

export type ImportedActivity = Omit<Activity, 'id' | 'createdAt'>;

function base(partial: Partial<ImportedActivity> & Pick<ImportedActivity, 'startTime' | 'durationSec' | 'source'>): ImportedActivity {
  const start = new Date(partial.startTime);
  return {
    externalId: partial.externalId,
    source: partial.source,
    startTime: start.toISOString(),
    date: toISODate(start),
    sport: partial.sport ?? 'run',
    title: partial.title ?? 'Course importée',
    distanceKm: partial.distanceKm ?? null,
    durationSec: Math.round(partial.durationSec),
    movingSec: partial.movingSec ?? null,
    avgHr: partial.avgHr != null ? Math.round(partial.avgHr) : null,
    maxHr: partial.maxHr != null ? Math.round(partial.maxHr) : null,
    elevationGain: partial.elevationGain ?? null,
    rpe: null,
    fatigue: null,
    feeling: null,
    pain: null,
    comment: '',
    walkBreaks: null,
    completion: null,
    plannedSessionId: null,
  };
}

export function mapSport(s: string | undefined | null): Sport {
  const t = (s ?? '').toLowerCase();
  if (/run|course|trail|treadmill|tapis|footing|jogging/.test(t)) return 'run';
  if (/walk|marche|hik|rando/.test(t)) return 'walk';
  if (/strength|renfo|muscu|training|fitness/.test(t)) return 'strength';
  if (/bik|cycl|velo|vélo/.test(t)) return 'bike';
  return t ? 'other' : 'run';
}

// ─── FIT ───────────────────────────────────────────────────────

export function parseFit(buf: ArrayBuffer, sdk: typeof FitSdk): ImportedActivity[] {
  const { Decoder, Stream } = sdk;
  const stream = Stream.fromArrayBuffer(buf);
  if (!Decoder.isFIT(stream)) throw new Error('Ce fichier n’est pas un fichier FIT valide.');
  const decoder = new Decoder(stream);
  const { messages, errors } = decoder.read({ convertDateTimesToDates: true, mergeHeartRates: false, expandComponents: true });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = messages as any;
  const sessions: any[] = m.sessionMesgs ?? [];
  if (!sessions.length) {
    if (errors?.length) throw new Error('Fichier FIT illisible : ' + String(errors[0]));
    throw new Error('Aucune séance trouvée dans ce fichier FIT.');
  }
  const fileId = m.fileIdMesgs?.[0];
  return sessions.map((s, i) => {
    const start: Date = s.startTime instanceof Date ? s.startTime : new Date(s.startTime);
    const ext = fileId ? `fit:${fileId.serialNumber ?? ''}:${fileId.timeCreated instanceof Date ? fileId.timeCreated.getTime() : fileId.timeCreated}:${i}` : undefined;
    const sport = mapSport(String(s.sport ?? ''));
    return base({
      source: 'fit',
      externalId: ext,
      startTime: start.toISOString(),
      sport,
      title: sport === 'run' ? 'Course (FIT)' : `Activité ${s.sport ?? ''} (FIT)`,
      durationSec: s.totalElapsedTime ?? s.totalTimerTime ?? 0,
      movingSec: s.totalTimerTime ?? null,
      distanceKm: s.totalDistance != null ? s.totalDistance / 1000 : null,
      avgHr: s.avgHeartRate ?? null,
      maxHr: s.maxHeartRate ?? null,
      elevationGain: s.totalAscent ?? null,
    });
  });
}

// ─── GPX / TCX (XML) ──────────────────────────────────────────

function haversine(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function byLocal(el: Element | Document, name: string): Element[] {
  return Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name);
}

function firstText(el: Element, name: string): string | null {
  const f = byLocal(el, name)[0];
  return f?.textContent?.trim() ?? null;
}

interface TrackPoint {
  t: number | null;
  lat: number | null;
  lon: number | null;
  ele: number | null;
  hr: number | null;
}

function summarizePoints(points: TrackPoint[]) {
  let dist = 0;
  let gain = 0;
  let moving = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    let d = 0;
    if (a.lat != null && a.lon != null && b.lat != null && b.lon != null) {
      d = haversine([a.lat, a.lon], [b.lat, b.lon]);
      dist += d;
    }
    if (a.ele != null && b.ele != null && b.ele > a.ele) gain += b.ele - a.ele;
    if (a.t != null && b.t != null) {
      const dt = (b.t - a.t) / 1000;
      if (dt > 0 && dt < 30 && d / dt > 0.8) moving += dt; // > ~3 km/h
    }
  }
  const hrs = points.map((p) => p.hr).filter((x): x is number => x != null && x > 30);
  const times = points.map((p) => p.t).filter((x): x is number => x != null);
  return {
    distanceKm: dist / 1000,
    elevationGain: Math.round(gain),
    movingSec: Math.round(moving),
    avgHr: hrs.length ? hrs.reduce((a, b) => a + b, 0) / hrs.length : null,
    maxHr: hrs.length ? Math.max(...hrs) : null,
    start: times.length ? Math.min(...times) : null,
    end: times.length ? Math.max(...times) : null,
  };
}

export function parseGpx(xml: string): ImportedActivity[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier GPX invalide.');
  const tracks = byLocal(doc, 'trk');
  if (!tracks.length) throw new Error('Aucune trace trouvée dans ce fichier GPX.');
  return tracks.map((trk) => {
    const pts: TrackPoint[] = byLocal(trk, 'trkpt').map((p) => {
      const time = firstText(p, 'time');
      const hr = firstText(p, 'hr');
      const ele = firstText(p, 'ele');
      return {
        t: time ? Date.parse(time) : null,
        lat: Number(p.getAttribute('lat')),
        lon: Number(p.getAttribute('lon')),
        ele: ele != null ? Number(ele) : null,
        hr: hr != null ? Number(hr) : null,
      };
    });
    const s = summarizePoints(pts);
    if (s.start == null || s.end == null) throw new Error('Le fichier GPX ne contient pas d’horodatage : impossible de calculer la durée.');
    const type = firstText(trk, 'type');
    const name = firstText(trk, 'name');
    return base({
      source: 'gpx',
      startTime: new Date(s.start).toISOString(),
      durationSec: (s.end - s.start) / 1000,
      movingSec: s.movingSec || null,
      distanceKm: Math.round(s.distanceKm * 100) / 100,
      avgHr: s.avgHr,
      maxHr: s.maxHr,
      elevationGain: s.elevationGain,
      sport: mapSport(type ?? 'running'),
      title: name || 'Course (GPX)',
    });
  });
}

export function parseTcx(xml: string): ImportedActivity[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier TCX invalide.');
  const acts = byLocal(doc, 'Activity');
  if (!acts.length) throw new Error('Aucune activité trouvée dans ce fichier TCX.');
  return acts.map((act) => {
    const laps = byLocal(act, 'Lap');
    let time = 0;
    let dist = 0;
    let maxHr: number | null = null;
    let hrWeighted = 0;
    let hrTime = 0;
    for (const lap of laps) {
      const t = Number(firstText(lap, 'TotalTimeSeconds') ?? 0);
      time += t;
      dist += Number(firstText(lap, 'DistanceMeters') ?? 0);
      const avg = byLocal(lap, 'AverageHeartRateBpm')[0];
      const mx = byLocal(lap, 'MaximumHeartRateBpm')[0];
      if (avg) {
        hrWeighted += Number(firstText(avg, 'Value')) * t;
        hrTime += t;
      }
      if (mx) maxHr = Math.max(maxHr ?? 0, Number(firstText(mx, 'Value')));
    }
    const pts: TrackPoint[] = byLocal(act, 'Trackpoint').map((p) => {
      const pos = byLocal(p, 'Position')[0];
      const hr = byLocal(p, 'HeartRateBpm')[0];
      const tm = firstText(p, 'Time');
      const ele = firstText(p, 'AltitudeMeters');
      return {
        t: tm ? Date.parse(tm) : null,
        lat: pos ? Number(firstText(pos, 'LatitudeDegrees')) : null,
        lon: pos ? Number(firstText(pos, 'LongitudeDegrees')) : null,
        ele: ele != null ? Number(ele) : null,
        hr: hr ? Number(firstText(hr, 'Value')) : null,
      };
    });
    const s = summarizePoints(pts);
    const startText = firstText(act, 'Id') ?? laps[0]?.getAttribute('StartTime');
    const start = startText ? Date.parse(startText) : s.start;
    if (start == null || isNaN(start)) throw new Error('Date de début introuvable dans le fichier TCX.');
    return base({
      source: 'tcx',
      externalId: startText ? `tcx:${startText}` : undefined,
      startTime: new Date(start).toISOString(),
      durationSec: time || (s.end && s.start ? (s.end - s.start) / 1000 : 0),
      distanceKm: Math.round(((dist || s.distanceKm * 1000) / 1000) * 100) / 100,
      avgHr: hrTime ? hrWeighted / hrTime : s.avgHr,
      maxHr: maxHr ?? s.maxHr,
      elevationGain: s.elevationGain || null,
      sport: mapSport(act.getAttribute('Sport') ?? 'running'),
      title: 'Course (TCX)',
    });
  });
}

// ─── CSV ───────────────────────────────────────────────────────

export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (c === sep && !q) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const H = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const COLS: Record<string, string[]> = {
  date: ['date', 'start time', 'heure de debut', 'debut', 'start'],
  type: ['activity type', 'type d activite', 'type', 'sport', 'activite'],
  title: ['title', 'titre', 'name', 'nom'],
  distance: ['distance', 'distance km', 'km'],
  time: ['time', 'temps', 'duration', 'duree', 'elapsed time', 'temps ecoule', 'moving time', 'duree km'],
  avgHr: ['avg hr', 'fc moyenne', 'frequence cardiaque moyenne', 'average heart rate', 'avg heart rate', 'fc moy'],
  maxHr: ['max hr', 'fc max', 'frequence cardiaque maximale', 'max heart rate', 'fc maximale'],
  ascent: ['total ascent', 'ascension totale', 'elevation gain', 'denivele positif', 'd'],
};

function findCol(headers: string[], key: string): number {
  const cands = COLS[key];
  for (const c of cands) {
    const i = headers.findIndex((h) => h === c);
    if (i >= 0) return i;
  }
  for (const c of cands) {
    if (c.length < 3) continue;
    const i = headers.findIndex((h) => h.startsWith(c));
    if (i >= 0) return i;
  }
  return -1;
}

function num(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.replace(/\s/g, '').replace(/[^0-9,.-]/g, '');
  if (!t || t === '--') return null;
  // "1,234.5" (US) ou "1 234,5" (FR)
  const normalized = t.includes(',') && t.includes('.') ? t.replace(/,/g, '') : t.replace(',', '.');
  const n = Number(normalized);
  return isNaN(n) ? null : n;
}

function parseDate(s: string): Date | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T]?(\d{2})?:?(\d{2})?:?(\d{2})?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0));
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T]?(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0));
  const d = new Date(t);
  return isNaN(d.getTime()) ? null : d;
}

export function parseCsv(text: string): { activities: ImportedActivity[]; skipped: number } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('Fichier CSV vide.');
  const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const headers = splitCsvLine(lines[0], sep).map(H);
  const ci = Object.fromEntries(Object.keys(COLS).map((k) => [k, findCol(headers, k)])) as Record<string, number>;
  if (ci.date < 0 || ci.time < 0) throw new Error('Colonnes « date » et « durée/temps » introuvables. Colonnes attendues : date, distance (km), durée (hh:mm:ss), fc moyenne, fc max.');
  const out: ImportedActivity[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const c = splitCsvLine(line, sep);
    const d = parseDate(c[ci.date] ?? '');
    const dur = c[ci.time] ? parseDuration(c[ci.time]) : null;
    if (!d || !dur) {
      skipped++;
      continue;
    }
    let distance = ci.distance >= 0 ? num(c[ci.distance]) : null;
    if (distance != null && distance > 200) distance = distance / 1000; // mètres
    const type = ci.type >= 0 ? c[ci.type] : 'running';
    out.push(
      base({
        source: 'csv',
        startTime: d.toISOString(),
        durationSec: dur,
        distanceKm: distance,
        avgHr: ci.avgHr >= 0 ? num(c[ci.avgHr]) : null,
        maxHr: ci.maxHr >= 0 ? num(c[ci.maxHr]) : null,
        elevationGain: ci.ascent >= 0 ? num(c[ci.ascent]) : null,
        sport: mapSport(type),
        title: (ci.title >= 0 && c[ci.title]) || 'Course (CSV)',
      }),
    );
  }
  return { activities: out, skipped };
}

// ─── Déduplication ────────────────────────────────────────────

export function isDuplicate(a: Pick<Activity, 'startTime' | 'distanceKm' | 'durationSec' | 'externalId'>, b: Pick<Activity, 'startTime' | 'distanceKm' | 'durationSec' | 'externalId'>): boolean {
  if (a.externalId && b.externalId && a.externalId === b.externalId) return true;
  const dt = Math.abs(Date.parse(a.startTime) - Date.parse(b.startTime)) / 60000;
  if (dt > 5) return false;
  if (a.distanceKm && b.distanceKm) return Math.abs(a.distanceKm - b.distanceKm) / Math.max(a.distanceKm, b.distanceKm) < 0.05;
  return Math.abs(a.durationSec - b.durationSec) / Math.max(a.durationSec, b.durationSec, 1) < 0.05;
}

export interface ImportResult {
  added: Activity[];
  duplicates: number;
  errors: string[];
  skipped: number;
}

export async function importFiles(files: File[], existing: Activity[]): Promise<ImportResult> {
  const result: ImportResult = { added: [], duplicates: 0, errors: [], skipped: 0 };
  const pool: Activity[] = existing.slice();
  for (const file of files) {
    const name = file.name.toLowerCase();
    try {
      let parsed: ImportedActivity[] = [];
      if (name.endsWith('.fit')) parsed = parseFit(await file.arrayBuffer(), await loadFitSdk());
      else if (name.endsWith('.gpx')) parsed = parseGpx(await file.text());
      else if (name.endsWith('.tcx')) parsed = parseTcx(await file.text());
      else if (name.endsWith('.csv')) {
        const r = parseCsv(await file.text());
        parsed = r.activities;
        result.skipped += r.skipped;
      } else throw new Error('Format non pris en charge (FIT, GPX, TCX ou CSV).');
      for (const p of parsed) {
        if (p.durationSec <= 0) {
          result.skipped++;
          continue;
        }
        if (pool.some((e) => isDuplicate(e, p))) {
          result.duplicates++;
          continue;
        }
        const act: Activity = { ...p, id: uid('a_'), createdAt: new Date().toISOString() };
        pool.push(act);
        result.added.push(act);
      }
    } catch (e) {
      result.errors.push(`${file.name} : ${(e as Error).message}`);
    }
  }
  return result;
}
