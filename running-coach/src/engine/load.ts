// Charge d'entraînement : session-RPE (durée × effort perçu), semaines, ratio aigu/chronique.
import type { Activity, Plan } from '../lib/types';
import { addDays, diffDays, mondayOf, today } from '../lib/dates';

export function activityLoad(a: Activity): { load: number; estimated: boolean } {
  const min = a.durationSec / 60;
  if (a.rpe != null) return { load: min * a.rpe, estimated: false };
  // sans ressenti : effort supposé modéré (4/10) pour la course, 3 pour la marche
  const guess = a.sport === 'run' ? 4 : a.sport === 'strength' ? 4 : 3;
  return { load: min * guess, estimated: true };
}

export interface WeekSummary {
  start: string;
  runMin: number;
  runKm: number;
  sessions: number;
  load: number;
  plannedMin: number;
  plannedSessions: number;
  doneSessions: number;
  longestMin: number;
  avgEasyPace: number | null; // s/km des sorties faciles avec distance
  avgRpe: number | null;
}

export function weeklySummaries(activities: Activity[], plan: Plan | null, weeks: number, ref: string = today()): WeekSummary[] {
  const out: WeekSummary[] = [];
  const thisMonday = mondayOf(ref);
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisMonday, -7 * i);
    const end = addDays(start, 6);
    const acts = activities.filter((a) => a.date >= start && a.date <= end);
    const runs = acts.filter((a) => a.sport === 'run');
    const easy = runs.filter((a) => a.distanceKm && a.distanceKm > 0.5 && (a.rpe == null || a.rpe <= 5) && !a.isRace);
    const planned = plan ? plan.sessions.filter((s) => s.date >= start && s.date <= end && s.type !== 'strength') : [];
    const rpes = acts.filter((a) => a.rpe != null).map((a) => a.rpe!);
    out.push({
      start,
      runMin: Math.round(runs.reduce((s, a) => s + a.durationSec / 60, 0)),
      runKm: Math.round(runs.reduce((s, a) => s + (a.distanceKm ?? 0), 0) * 10) / 10,
      sessions: acts.length,
      load: Math.round(acts.reduce((s, a) => s + activityLoad(a).load, 0)),
      plannedMin: Math.round(planned.reduce((s, p) => s + p.workout.totalMin, 0)),
      plannedSessions: planned.length,
      doneSessions: planned.filter((p) => p.status === 'done').length,
      longestMin: Math.round(runs.reduce((m, a) => Math.max(m, a.durationSec / 60), 0)),
      avgEasyPace: easy.length
        ? easy.reduce((s, a) => s + a.durationSec, 0) / easy.reduce((s, a) => s + (a.distanceKm ?? 0), 0)
        : null,
      avgRpe: rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null,
    });
  }
  return out;
}

export interface LoadStatus {
  acute: number; // charge 7 derniers jours
  chronic: number | null; // moyenne hebdo des 28 derniers jours
  ratio: number | null;
  label: string;
  level: 'low' | 'ok' | 'high' | 'very_high' | 'unknown';
  historyDays: number;
}

export function loadStatus(activities: Activity[], ref: string = today()): LoadStatus {
  const sum = (from: string) =>
    activities.filter((a) => a.date > from && a.date <= ref).reduce((s, a) => s + activityLoad(a).load, 0);
  const acute = sum(addDays(ref, -7));
  const first = activities.reduce<string | null>((m, a) => (m == null || a.date < m ? a.date : m), null);
  const historyDays = first ? diffDays(ref, first) + 1 : 0;
  if (historyDays < 21) {
    return { acute: Math.round(acute), chronic: null, ratio: null, label: 'Historique insuffisant (moins de 3 semaines)', level: 'unknown', historyDays };
  }
  const chronic = sum(addDays(ref, -28)) / 4;
  const ratio = chronic > 0 ? acute / chronic : null;
  let level: LoadStatus['level'] = 'ok';
  let label = 'Charge équilibrée';
  if (ratio == null) {
    level = 'unknown';
    label = 'Pas de charge récente';
  } else if (ratio > 1.5) {
    level = 'very_high';
    label = 'Hausse de charge trop brutale';
  } else if (ratio > 1.3) {
    level = 'high';
    label = 'Charge en hausse marquée';
  } else if (ratio < 0.7) {
    level = 'low';
    label = 'Charge en baisse';
  }
  return { acute: Math.round(acute), chronic: Math.round(chronic), ratio: ratio == null ? null : Math.round(ratio * 100) / 100, label, level, historyDays };
}

/** Volume de course moyen (min/semaine) réellement effectué sur les N dernières semaines complètes. */
export function actualWeeklyRunMin(activities: Activity[], ref: string, weeks = 2): number {
  const from = addDays(ref, -7 * weeks);
  return activities.filter((a) => a.sport === 'run' && a.date > from && a.date <= ref).reduce((s, a) => s + a.durationSec / 60, 0) / weeks;
}
