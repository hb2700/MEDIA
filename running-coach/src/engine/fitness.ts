// Physiologie de course : VDOT (modèle Daniels-Gilbert), allures d'entraînement,
// zones cardiaques et estimation du niveau. Fonctions pures.
import type { Activity, Profile } from '../lib/types';
import { addDays, diffDays, today } from '../lib/dates';
import { clamp } from '../lib/format';

/** Coût en O2 (ml/kg/min) à une vitesse v (m/min). */
export function vo2AtVelocity(v: number): number {
  return -4.6 + 0.182258 * v + 0.000104 * v * v;
}

/** Fraction de VO2max soutenable pendant t minutes. */
export function fractionForDuration(tMin: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);
}

export function vdotFromRace(distanceM: number, timeSec: number): number {
  const tMin = timeSec / 60;
  const v = distanceM / tMin;
  return vo2AtVelocity(v) / fractionForDuration(tMin);
}

/** Vitesse (m/min) correspondant à une consommation d'O2 donnée. */
export function velocityForVo2(vo2: number): number {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/** Allure (s/km) pour un pourcentage de VDOT. */
export function paceAtFraction(vdot: number, fraction: number): number {
  const v = velocityForVo2(vdot * fraction);
  return 60000 / v;
}

/** Prédiction de chrono (s) sur une distance pour un VDOT donné. */
export function predictTime(vdot: number, distanceM: number): number {
  let lo = 60;
  let hi = 6 * 3600;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdotFromRace(distanceM, mid) > vdot) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface Paces {
  easy: [number, number]; // s/km (rapide, lente)
  long: [number, number];
  steady: number;
  threshold: number;
  interval: number;
  race10k: number;
  strides: number;
}

export function pacesFromVdot(vdot: number): Paces {
  return {
    easy: [paceAtFraction(vdot, 0.74), paceAtFraction(vdot, 0.62)],
    long: [paceAtFraction(vdot, 0.72), paceAtFraction(vdot, 0.62)],
    steady: paceAtFraction(vdot, 0.8),
    threshold: paceAtFraction(vdot, 0.88),
    interval: paceAtFraction(vdot, 0.975),
    race10k: predictTime(vdot, 10000) / 10,
    strides: paceAtFraction(vdot, 1.05),
  };
}

export interface HrZones {
  source: 'karvonen' | 'hrmax' | 'estimated';
  hrMax: number;
  easy: [number, number];
  steady: [number, number];
  threshold: [number, number];
  interval: [number, number];
}

export function hrZones(profile: Profile | null): HrZones | null {
  if (!profile) return null;
  let hrMax = profile.hrMax;
  let source: HrZones['source'] = 'hrmax';
  if (!hrMax) {
    if (!profile.age) return null;
    hrMax = Math.round(208 - 0.7 * profile.age); // Tanaka — estimation imprécise (±10 bpm)
    source = 'estimated';
  }
  const rest = profile.hrRest;
  const z = (lo: number, hi: number): [number, number] => {
    if (rest && source !== 'estimated') {
      return [Math.round(rest + (hrMax! - rest) * lo), Math.round(rest + (hrMax! - rest) * hi)];
    }
    // sans FC de repos : % FCmax (bornes un peu plus hautes que Karvonen)
    return [Math.round(hrMax! * (lo * 0.6 + 0.4)), Math.round(hrMax! * (hi * 0.6 + 0.4))];
  };
  if (rest && source !== 'estimated') source = 'karvonen';
  return {
    source,
    hrMax,
    easy: z(0.6, 0.72),
    steady: z(0.72, 0.8),
    threshold: z(0.83, 0.88),
    interval: z(0.9, 0.95),
  };
}

// ─── Estimation du niveau ─────────────────────────────────────

export type LevelIndex = 1 | 2 | 3 | 4 | 5;
export const LEVEL_LABELS: Record<LevelIndex, string> = {
  1: 'Débutant',
  2: 'Débutant actif',
  3: 'Intermédiaire',
  4: 'Confirmé',
  5: 'Avancé',
};

export interface FitnessEstimate {
  vdot: number | null;
  vdotSource: 'race' | 'test' | 'pace' | 'activities' | null;
  vdotConfidence: 'bonne' | 'moyenne' | 'faible' | null;
  continuousMin: number; // capacité de course continue estimée (min)
  continuousKnown: boolean;
  longestRecentMin: number; // plus longue sortie récente (min)
  weeklyMinRecent: number; // volume hebdo récent (min)
  level: LevelIndex;
  paces: Paces | null;
}

const RUN_TYPES = new Set(['run']);

function recentRuns(activities: Activity[], days: number, ref: string): Activity[] {
  const from = addDays(ref, -days);
  return activities.filter((a) => RUN_TYPES.has(a.sport) && a.date >= from && a.date <= ref && !a.isRace);
}

export function estimateFitness(profile: Profile | null, activities: Activity[], ref: string = today()): FitnessEstimate {
  let vdot: number | null = null;
  let vdotSource: FitnessEstimate['vdotSource'] = null;
  let vdotConfidence: FitnessEstimate['vdotConfidence'] = null;

  // 1. Course récente (activité marquée « course ») ou record déclaré
  const races = activities.filter((a) => a.isRace && a.distanceKm && diffDays(ref, a.date) <= 120);
  if (races.length) {
    const best = races
      .map((r) => vdotFromRace(r.distanceKm! * 1000, r.durationSec))
      .reduce((a, b) => Math.max(a, b), 0);
    vdot = best;
    vdotSource = 'race';
    vdotConfidence = 'bonne';
  } else if (profile?.best5kSec || profile?.best10kSec) {
    const cands: number[] = [];
    if (profile.best5kSec) cands.push(vdotFromRace(5000, profile.best5kSec));
    if (profile.best10kSec) cands.push(vdotFromRace(10000, profile.best10kSec));
    vdot = Math.max(...cands);
    vdotSource = 'race';
    vdotConfidence = 'bonne';
  }

  // 2. Test de départ (effort facile, contrôlé)
  const tests = activities.filter((a) => a.isTest && a.distanceKm && a.durationSec > 0).sort((a, b) => b.date.localeCompare(a.date));
  if (!vdot && tests.length) {
    const t = tests[0];
    const pace = t.durationSec / t.distanceKm!;
    // Course continue à allure de conversation ≈ 68-72 % VDOT ; si l'effort a été jugé dur, l'allure est plus proche de 78 %.
    const frac = t.rpe != null && t.rpe >= 6 ? 0.78 : t.walkBreaks ? 0.66 : 0.7;
    vdot = vo2AtVelocity(60000 / pace) / frac;
    vdotSource = 'test';
    vdotConfidence = 'moyenne';
  }

  // 3. Allure moyenne habituelle déclarée
  if (!vdot && profile?.avgPaceSecPerKm) {
    vdot = vo2AtVelocity(60000 / profile.avgPaceSecPerKm) / 0.72;
    vdotSource = 'pace';
    vdotConfidence = 'faible';
  }

  // 4. Activités enregistrées (sorties en endurance, ressenti modéré)
  const runs = recentRuns(activities, 42, ref).filter((a) => a.distanceKm && a.durationSec > 600);
  if (!vdot && runs.length >= 2) {
    const ests = runs
      .filter((a) => a.rpe == null || a.rpe <= 6)
      .map((a) => vo2AtVelocity(60000 / (a.durationSec / a.distanceKm!)) / 0.72)
      .sort((a, b) => b - a);
    if (ests.length) {
      vdot = ests[Math.floor(ests.length / 3)];
      vdotSource = 'activities';
      vdotConfidence = 'faible';
    }
  }
  if (vdot != null) vdot = clamp(vdot, 18, 80);

  // Capacité de course continue
  const continuousFromRuns = recentRuns(activities, 28, ref)
    .filter((a) => !a.walkBreaks && a.completion !== 'no')
    .map((a) => (a.movingSec ?? a.durationSec) / 60)
    .reduce((m, v) => Math.max(m, v), 0);
  const declared = profile?.continuousRunMin ?? null;
  const continuousKnown = declared != null || continuousFromRuns > 0;
  let continuousMin = Math.max(declared ?? 0, continuousFromRuns);
  if (!continuousKnown) {
    continuousMin = profile?.runningSince === 'jamais' ? 5 : profile?.selfLevel === 'confirme' ? 45 : profile?.selfLevel === 'intermediaire' ? 30 : 15;
  }

  const longestRecentMin = Math.max(
    recentRuns(activities, 28, ref).reduce((m, a) => Math.max(m, a.durationSec / 60), 0),
    profile?.longestRecentKm && vdot ? (profile.longestRecentKm * paceAtFraction(vdot, 0.68)) / 60 : profile?.longestRecentKm ? profile.longestRecentKm * 7 : 0,
    continuousMin,
  );

  // Volume hebdomadaire récent
  const last14 = recentRuns(activities, 14, ref);
  const loggedWeekly = last14.reduce((s, a) => s + a.durationSec / 60, 0) / 2;
  const declaredWeekly = (profile?.currentSessionsPerWeek ?? 0) * Math.min(Math.max(continuousMin, 20), 50);
  const weeklyMinRecent = last14.length >= 2 ? loggedWeekly : Math.max(loggedWeekly, declaredWeekly * 0.9);

  // Niveau
  let level: LevelIndex;
  if (continuousMin < 15) level = 1;
  else if (continuousMin < 30) level = 2;
  else if (continuousMin < 50) level = 3;
  else level = 4;
  if (vdot != null) {
    if (vdot >= 50 && continuousMin >= 45) level = 5;
    else if (vdot >= 40 && level === 3 && continuousMin >= 40) level = 4;
    else if (vdot < 33 && level >= 4) level = 3;
  }

  return {
    vdot,
    vdotSource,
    vdotConfidence,
    continuousMin: Math.round(continuousMin),
    continuousKnown,
    longestRecentMin: Math.round(longestRecentMin),
    weeklyMinRecent: Math.round(weeklyMinRecent),
    level,
    paces: vdot ? pacesFromVdot(vdot) : null,
  };
}

/**
 * Progression réaliste du VDOT sur une période donnée.
 * Valeurs volontairement prudentes : en quelques semaines, l'essentiel du gain vient de l'endurance.
 */
export function projectedVdotGain(level: LevelIndex, weeks: number): number {
  const perWeek = { 1: 0.45, 2: 0.4, 3: 0.3, 4: 0.2, 5: 0.12 }[level];
  const cap = { 1: 4, 2: 3.5, 3: 2.5, 4: 1.8, 5: 1.2 }[level];
  return Math.min(cap, perWeek * Math.max(0, weeks));
}
