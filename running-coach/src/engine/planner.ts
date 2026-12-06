// Générateur de programme : périodisation, volumes, sortie longue, séances de qualité, placement des jours.
// 100 % déterministe : mêmes entrées → même programme. L'IA n'intervient pas ici.
import type {
  Activity,
  Availability,
  CoachState,
  Goal,
  Phase,
  Plan,
  PlannedSession,
  PlanWeek,
  Profile,
  SessionType,
  Workout,
} from '../lib/types';
import { addDays, diffDays, mondayOf, today, uid, weekday } from '../lib/dates';
import { clamp, round5 } from '../lib/format';
import { estimateFitness, hrZones, predictTime, type FitnessEstimate, type LevelIndex } from './fitness';
import { actualWeeklyRunMin } from './load';
import * as W from './workouts';

export interface PlanInput {
  profile: Profile;
  goal: Goal;
  availability: Availability;
  activities: Activity[];
  coach: CoachState;
  existing?: Plan | null;
  ref?: string;
  reason?: string;
}

type Role = 'long' | 'quality' | 'easy' | 'recovery' | 'test' | 'strength' | 'shakeout' | 'race';

const ROLE_PRIORITY: Record<Role, number> = { race: 0, test: 1, long: 2, quality: 3, easy: 4, shakeout: 5, recovery: 6, strength: 7 };

export function roleOf(t: SessionType): Role {
  switch (t) {
    case 'long':
      return 'long';
    case 'intervals':
    case 'tempo':
    case 'fartlek':
      return 'quality';
    case 'recovery':
      return 'recovery';
    case 'strength':
      return 'strength';
    case 'test':
      return 'test';
    case 'shakeout':
      return 'shakeout';
    case 'race':
      return 'race';
    default:
      return 'easy';
  }
}

const HARD_ROLES: Role[] = ['long', 'quality', 'race', 'test'];

// ─── Paramètres par niveau ────────────────────────────────────

const SESSION_BASE: Record<LevelIndex, number> = { 1: 25, 2: 30, 3: 35, 4: 40, 5: 45 };
const SESSION_CAP: Record<LevelIndex, number> = { 1: 40, 2: 45, 3: 55, 4: 60, 5: 70 };
const LONG_PEAK_10K: Record<LevelIndex, number> = { 1: 50, 2: 60, 3: 75, 4: 85, 5: 95 };
const GROWTH: Record<LevelIndex, number> = { 1: 1.08, 2: 1.08, 3: 1.1, 4: 1.1, 5: 1.1 };
const LONG_INC: Record<LevelIndex, number> = { 1: 5, 2: 5, 3: 8, 4: 10, 5: 10 };

function distanceFactor(km: number): number {
  if (km <= 6) return 0.75;
  if (km <= 12) return 1;
  if (km <= 25) return 1.4;
  return 1.8;
}

export interface WeekSkeleton extends PlanWeek {
  continuousTarget: number; // course continue visée (débutants)
}

/** Calcule la structure de toutes les semaines (phases, volumes, sortie longue). */
export function buildSkeleton(
  f: FitnessEstimate,
  goal: Goal,
  av: Availability,
  coach: CoachState,
  planStart: string,
  needsTest: boolean,
  anchor: { fromWeek: number; weeklyMin: number } | null,
): WeekSkeleton[] {
  const firstMonday = mondayOf(planStart);
  const raceMonday = mondayOf(goal.raceDate);
  const N = Math.max(1, Math.floor(diffDays(raceMonday, firstMonday) / 7) + 1);
  const n = av.sessionsPerWeek;
  const L = f.level;

  // Phases
  const phases: Phase[] = [];
  for (let i = 0; i < N; i++) {
    let p: Phase;
    if (i === N - 1) p = 'race';
    else if (N >= 4 && i === N - 2) p = 'taper';
    else if (N >= 12 && i === N - 3) p = 'taper';
    else if (i === 0) p = needsTest ? 'test' : 'base';
    else if (N >= 8 && i % 4 === 3) p = 'deload';
    else if (i < Math.max(1, Math.round(N * 0.3))) p = 'base';
    else p = 'build';
    phases.push(p);
  }
  // Semaine « pic » : la dernière semaine de construction avant l'affûtage
  const lastBuild = phases.lastIndexOf('build');
  if (lastBuild >= 2) phases[lastBuild] = 'peak';

  // Volumes (minutes de course par semaine)
  const minStart = n * SESSION_BASE[L] * 0.8;
  const capPerSession = Math.min(SESSION_CAP[L], av.maxSessionMin);
  const longPeak = Math.min(av.maxLongRunMin, Math.round(LONG_PEAK_10K[L] * distanceFactor(goal.distanceKm)));
  const peakCap = (n - 1) * capPerSession + longPeak;
  let startVol = clamp(Math.max(f.weeklyMinRecent, minStart), minStart, peakCap * 0.85);
  // sécurité : jamais plus de +15 % par rapport à ce qui est réellement couru aujourd'hui (si connu)
  if (f.weeklyMinRecent > 0) startVol = Math.min(startVol, Math.max(minStart, f.weeklyMinRecent * 1.15));

  const g = GROWTH[L];
  const vf = coach.volumeFactor;
  const out: WeekSkeleton[] = [];
  let vol = startVol;
  let prevBuildVol = startVol;
  let longPrev = clamp(f.longestRecentMin || SESSION_BASE[L], 20, longPeak);
  let quality = 0;
  let cont = Math.max(3, f.continuousMin);
  let peakVol = startVol;

  for (let i = 0; i < N; i++) {
    const phase = phases[i];
    let target: number;
    let longMin: number;
    if (phase === 'race') {
      target = peakVol * 0.5;
      longMin = 0;
    } else if (phase === 'taper') {
      target = peakVol * (N >= 12 && i === N - 3 ? 0.85 : 0.75);
      longMin = Math.round(longPrev * 0.75);
    } else if (phase === 'deload') {
      target = prevBuildVol * 0.8;
      longMin = Math.round(longPrev * 0.8);
    } else {
      if (i === 0) vol = startVol;
      else vol = Math.min(peakCap, prevBuildVol * g);
      if (anchor && i >= anchor.fromWeek) {
        // ancrage sur la charge réellement effectuée (jamais une hausse brutale après une période creuse)
        const anchored = Math.max(minStart, anchor.weeklyMin * Math.pow(g, i - anchor.fromWeek + 1));
        vol = Math.min(vol, anchored);
      }
      prevBuildVol = vol;
      target = vol;
      const share = n === 2 ? 0.55 : n === 3 ? 0.45 : 0.4;
      longMin = Math.round(Math.min(longPeak, longPrev + (i === 0 ? 0 : LONG_INC[L]), target * share));
      longMin = Math.max(longMin, Math.min(longPrev, longPeak));
      longPrev = longMin;
      if (i > 0 || phase !== 'test') quality += 1;
      peakVol = Math.max(peakVol, vol);
    }
    target = Math.round(target * (i === 0 ? 1 : vf));
    longMin = Math.round(longMin * (i === 0 ? 1 : Math.min(1, vf)));
    out.push({
      index: i,
      start: addDays(firstMonday, 7 * i),
      phase,
      targetMin: Math.round(target),
      longRunMin: longMin,
      qualityLevel: Math.max(0, quality - 1 + coach.intensityStep),
      continuousTarget: Math.round(cont),
      note: phaseNote(phase, L),
    });
    if (phase !== 'deload' && phase !== 'race') cont = Math.min(90, cont * 1.17 + coach.continuousGainMin);
  }
  return out;
}

function phaseNote(p: Phase, L: LevelIndex): string {
  switch (p) {
    case 'test':
      return 'Semaine de calibrage : test de départ puis reprise en douceur.';
    case 'base':
      return L <= 2 ? 'Construction de la régularité et de la course continue.' : 'Base aérobie : beaucoup de facile, un peu de rythme.';
    case 'build':
      return 'Développement : volume en légère hausse et séances de qualité.';
    case 'peak':
      return 'Semaine la plus chargée de la préparation.';
    case 'deload':
      return 'Semaine allégée : le corps assimile le travail des semaines précédentes.';
    case 'taper':
      return 'Affûtage : volume réduit, un peu d’intensité pour rester vif.';
    case 'race':
      return 'Semaine de course : fraîcheur avant tout.';
  }
}

// ─── Séances de qualité ───────────────────────────────────────

interface Built {
  type: SessionType;
  title: string;
  workout: Workout;
}

function qualitySession(ctx: W.WorkoutContext, q: number, phase: Phase, canRunContinuous: boolean, budgetRunMin: number): Built {
  const L = ctx.level;
  if (!canRunContinuous) {
    // pas encore de fractionné : on reste sur du course/marche
    return { type: 'runwalk', title: W.SESSION_LABEL.runwalk, workout: W.runWalk(ctx, 35, 3, 1.5) };
  }
  const bonus = L >= 4 ? 1 : 0;
  const r = (base: number, sc: number, minReps: number) => Math.max(minReps, Math.round(base * sc));
  type Make = (sc: number) => Built;
  let make: Make;
  if (phase === 'deload') make = (sc) => ({ type: 'fartlek', title: 'Fartlek léger', workout: W.fartlek(ctx, r(5, sc, 3), 60, 120) });
  else if (phase === 'taper') {
    const reps = L <= 2 ? 3 : L === 3 ? 4 : 5;
    make = (sc) => ({ type: 'intervals', title: 'Rappel allure course', workout: W.intervals(ctx, r(reps, sc, 3), 180, 90, 'race') });
  } else {
    const ladder: Make[] =
      L <= 2
        ? [
            (sc) => ({ type: 'fartlek', title: 'Fartlek découverte', workout: W.fartlek(ctx, r(5, sc, 3), 60, 120) }),
            (sc) => ({ type: 'fartlek', title: 'Fartlek', workout: W.fartlek(ctx, r(6, sc, 4), 60, 90) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné court', workout: W.intervals(ctx, r(5, sc, 3), 120, 120, 'race') }),
            (sc) => ({ type: 'tempo', title: 'Allure seuil', workout: W.tempo(ctx, 2, r(6, sc, 4), 2) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné allure course', workout: W.intervals(ctx, r(4, sc, 3), 240, 120, 'race') }),
            (sc) => ({ type: 'tempo', title: 'Allure seuil', workout: W.tempo(ctx, 2, r(8, sc, 5), 2) }),
          ]
        : [
            (sc) => ({ type: 'fartlek', title: 'Fartlek', workout: W.fartlek(ctx, r(6 + bonus * 2, sc, 4), 60, 90) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné court', workout: W.intervals(ctx, r(6 + bonus * 2, sc, 4), 120, 90) }),
            (sc) => ({ type: 'tempo', title: 'Allure seuil', workout: W.tempo(ctx, 2, r(8 + bonus * 2, sc, 5), 2) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné', workout: W.intervals(ctx, r(5 + bonus, sc, 3), 180, 120) }),
            (sc) => ({ type: 'tempo', title: 'Allure seuil', workout: W.tempo(ctx, sc < 0.8 ? 2 : 3, r(8 + bonus * 2, sc, 6), 2) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné allure course', workout: W.intervals(ctx, r(4 + bonus, sc, 3), 300, 90, 'race') }),
            (sc) => ({ type: 'tempo', title: 'Seuil long', workout: W.tempo(ctx, 2, r(12 + bonus * 3, sc, 8), 3) }),
            (sc) => ({ type: 'intervals', title: 'Fractionné', workout: W.intervals(ctx, r(6 + bonus, sc, 4), 180, 120) }),
            (sc) => ({ type: 'intervals', title: 'Blocs allure course', workout: W.intervals(ctx, sc < 0.8 ? 2 : 3, 480 + bonus * 120, 120, 'race') }),
          ];
    make = ladder[clamp(q, 0, ladder.length - 1)];
  }
  // On réduit le nombre de répétitions jusqu'à tenir dans le budget de la semaine (jamais en dessous du minimum utile)
  let built = make(1);
  for (let sc = 0.9; sc >= 0.5 && W.runMinutes(built.workout) > budgetRunMin; sc -= 0.1) built = make(sc);
  return built;
}

// ─── Placement des jours ──────────────────────────────────────

interface Slot {
  role: Role;
  date: string;
}

function* combinations<T>(arr: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield acc.slice();
    return;
  }
  for (let i = start; i < arr.length; i++) {
    acc.push(arr[i]);
    yield* combinations(arr, k, i + 1, acc);
    acc.pop();
  }
}

function* permutations<T>(arr: T[]): Generator<T[]> {
  if (arr.length <= 1) {
    yield arr.slice();
    return;
  }
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) yield [arr[i], ...p];
  }
}

export function scheduleRoles(
  roles: Role[],
  candidateDates: string[],
  fixedHard: string[],
  fixedAny: string[],
  longDay: number | null,
  previous: Map<Role, string>,
  easyFirst = false,
): Slot[] {
  const candidates = candidateDates.filter((d) => !fixedAny.includes(d));
  // premier jour d'un nouveau programme : on commence par une séance facile plutôt que par la plus exigeante
  const prio = (r: Role) => (easyFirst && r === 'easy' ? 1.5 : ROLE_PRIORITY[r]);
  const sorted = roles.slice().sort((a, b) => prio(a) - prio(b));
  for (let k = Math.min(sorted.length, candidates.length); k >= 1; k--) {
    const use = sorted.slice(0, k);
    let best: { score: number; slots: Slot[] } | null = null;
    const uniqueRoles = use;
    for (const combo of combinations(candidates, k)) {
      for (const perm of permutations(uniqueRoles)) {
        const slots = perm.map((role, i) => ({ role, date: combo[i] }));
        const score = scoreSlots(slots, fixedHard, longDay, previous);
        if (!best || score < best.score) best = { score, slots };
      }
    }
    if (best && best.score < 1000) return best.slots;
  }
  return [];
}

function scoreSlots(slots: Slot[], fixedHard: string[], longDay: number | null, previous: Map<Role, string>): number {
  let s = 0;
  const hard = [...slots.filter((x) => HARD_ROLES.includes(x.role)).map((x) => x.date), ...fixedHard].sort();
  for (let i = 1; i < hard.length; i++) {
    const gap = diffDays(hard[i], hard[i - 1]);
    if (gap <= 0) s += 5000;
    else if (gap === 1) s += 1500; // jamais deux séances dures consécutives
    else if (gap === 2) s += 5;
  }
  const all = slots.map((x) => x.date).sort();
  for (let i = 1; i < all.length; i++) if (diffDays(all[i], all[i - 1]) === 1) s += 12; // préférer des jours espacés
  for (const sl of slots) {
    if (sl.role === 'long') {
      const wd = weekday(sl.date);
      if (longDay != null) s += wd === longDay ? -30 : Math.abs(wd - longDay) * 6; // au plus près du jour préféré
      else s += wd >= 5 ? -20 : 0;
    }
    if (sl.role === 'quality') {
      const lg = slots.find((x) => x.role === 'long');
      if (lg && diffDays(lg.date, sl.date) === 1) s += 80;
    }
    const prev = previous.get(sl.role);
    if (prev && prev === sl.date) s -= 25; // conserver les jours déjà prévus (stabilité)
  }
  return s;
}

// ─── Génération ───────────────────────────────────────────────

export function generatePlan(input: PlanInput): Plan {
  const { profile, goal, availability: av, activities, coach } = input;
  const ref = input.ref ?? today();
  const existing = input.existing && input.existing.goalId === goal.id ? input.existing : null;
  const f = estimateFitness(profile, activities, ref);
  const zones = hrZones(profile);
  const ctx: W.WorkoutContext = { level: f.level, paces: f.paces, zones, raceDistanceKm: goal.distanceKm };
  const hasTest = activities.some((a) => a.isTest);
  const needsTest = !hasTest && (f.vdot == null || !f.continuousKnown);
  // Nouveau programme : s'il reste moins de 3 jours dans la semaine, on démarre lundi prochain
  // (sinon la semaine de calibrage serait tronquée et le test de départ sauterait).
  const daysLeftInWeek = 7 - weekday(ref);
  const planStart = existing ? existing.startDate : daysLeftInWeek < 3 ? addDays(mondayOf(ref), 7) : ref;

  // Ancrage sur la charge réelle : si la semaine écoulée a été nettement moins chargée que prévu
  let anchor: { fromWeek: number; weeklyMin: number } | null = null;
  if (existing && diffDays(ref, existing.startDate) >= 7) {
    const curWeek = Math.floor(diffDays(mondayOf(ref), mondayOf(existing.startDate)) / 7);
    const plannedPast = existing.sessions.filter((s) => s.date < ref && s.date >= addDays(ref, -14) && s.type !== 'strength');
    const plannedMin = plannedPast.reduce((m, s) => m + s.workout.totalMin, 0) / 2;
    const actual = actualWeeklyRunMin(activities, addDays(ref, -1), 2);
    if (plannedMin > 0 && actual < plannedMin * 0.75) anchor = { fromWeek: curWeek, weeklyMin: Math.max(actual, 1) };
  }

  const skeleton = buildSkeleton(f, goal, av, coach, planStart, needsTest, anchor);
  const raceSec = f.vdot ? predictTime(f.vdot, goal.distanceKm * 1000) : null;

  // Séances conservées : passées, réalisées/manquées, ou déplacées/verrouillées par l'utilisateur
  const kept: PlannedSession[] = existing
    ? existing.sessions.filter((s) => s.date < ref || s.status !== 'todo' || s.locked)
    : [];
  const sessions: PlannedSession[] = [...kept];
  const alertActive = coach.alert != null;
  const recoverUntil = coach.recoverUntil;

  let qOffset: number | null = null;
  for (const wk of skeleton) {
    const weekEnd = addDays(wk.start, 6);
    if (weekEnd < ref) continue;
    const keptThisWeek = kept.filter((s) => s.date >= wk.start && s.date <= weekEnd);
    const consumed = keptThisWeek.filter((s) => !s.movedTo).map((s) => roleOf(s.type));

    // Rôles de la semaine
    let roles: Role[] = [];
    const n = av.sessionsPerWeek;
    if (wk.phase === 'race') {
      roles = n >= 3 ? ['easy', 'shakeout'] : ['shakeout'];
    } else {
      roles = n === 2 ? ['long', 'quality'] : n === 3 ? ['easy', 'quality', 'long'] : ['easy', 'quality', 'recovery', 'long'];
      if (wk.phase === 'test') roles[roles.indexOf('quality')] = 'test';
      if (f.level <= 2 && n === 4 && wk.phase !== 'test') roles[roles.indexOf('quality')] = 'easy';
    }
    for (const c of consumed) {
      let i = roles.indexOf(c);
      // un test déjà fait occupe la place de la séance de qualité de la semaine
      if (i < 0 && c === 'test') i = roles.indexOf('quality');
      if (i >= 0) roles.splice(i, 1);
      else if (c !== 'strength' && c !== 'race') {
        const j = roles.findIndex((r) => r === 'easy' || r === 'recovery');
        if (j >= 0) roles.splice(j, 1);
      }
    }
    const strengthCount = av.includeStrength && wk.phase !== 'race' ? (n === 2 && wk.phase !== 'taper' ? 2 : 1) : 0;
    const strengthDone = consumed.filter((c) => c === 'strength').length;

    // Jours disponibles
    const from = wk.start > ref ? wk.start : ref;
    const days: string[] = [];
    for (let d = from; d <= weekEnd; d = addDays(d, 1)) {
      if (wk.phase === 'race' && d >= goal.raceDate) continue;
      if (wk.phase === 'race' && diffDays(goal.raceDate, d) < 1) continue;
      if (av.days.includes(weekday(d))) days.push(d);
    }
    const fixedAny = keptThisWeek.map((s) => s.date);
    const fixedHard = [
      ...keptThisWeek.filter((s) => HARD_ROLES.includes(roleOf(s.type)) && s.status !== 'missed' && s.status !== 'skipped').map((s) => s.date),
      ...sessions.filter((s) => s.date >= addDays(wk.start, -2) && s.date < wk.start && HARD_ROLES.includes(roleOf(s.type)) && s.status !== 'missed').map((s) => s.date),
    ];
    if (wk.phase === 'race') fixedHard.push(goal.raceDate);
    const previous = new Map<Role, string>();
    existing?.sessions
      .filter((s) => s.date >= wk.start && s.date <= weekEnd && s.status === 'todo')
      .forEach((s) => previous.set(roleOf(s.type), s.date));

    let slots: Slot[];
    if (wk.phase === 'race') {
      // semaine de course : endurance en début de semaine, activation 1 à 3 jours avant (idéalement 2)
      slots = [];
      if (roles.includes('shakeout')) {
        const sd = days.filter((d) => diffDays(goal.raceDate, d) >= 1 && diffDays(goal.raceDate, d) <= 3).sort((a, b) => Math.abs(diffDays(goal.raceDate, a) - 2) - Math.abs(diffDays(goal.raceDate, b) - 2));
        if (sd[0]) slots.push({ role: 'shakeout', date: sd[0] });
      }
      if (roles.includes('easy')) {
        const used = slots.map((x) => x.date);
        const ed = days
          .filter((d) => diffDays(goal.raceDate, d) >= 3 && !used.includes(d) && !used.some((u) => Math.abs(diffDays(u, d)) <= 1))
          .sort((a, b) => Math.abs(diffDays(goal.raceDate, a) - 5) - Math.abs(diffDays(goal.raceDate, b) - 5));
        if (ed[0]) slots.push({ role: 'easy', date: ed[0] });
      }
    } else {
      const firstFresh = !existing && wk.index === 0 && days.length < roles.length;
      slots = scheduleRoles(roles, days, fixedHard, fixedAny, av.longRunDay, previous, firstFresh);
    }

    // Dimensionnement : la sortie longue est fixée, les séances faciles ont un minimum,
    // la séance de qualité s'adapte au budget restant de la semaine.
    const runRoles = slots.filter((s) => s.role !== 'strength');
    const longMin = wk.longRunMin;
    const canRunContinuous = f.level >= 3 || wk.continuousTarget >= 25;
    if (canRunContinuous && qOffset == null) qOffset = wk.qualityLevel;
    const hasLong = slots.some((s) => s.role === 'long');
    const hasQ = slots.some((s) => s.role === 'quality');
    const easyCount = runRoles.filter((s) => s.role === 'easy').length + runRoles.filter((s) => s.role === 'recovery').length * 0.7;
    const capS = Math.min(SESSION_CAP[f.level], av.maxSessionMin);
    const easyFloor = f.level <= 2 ? 20 : 25;
    const qBudget = clamp(wk.targetMin - (hasLong ? longMin : 0) - easyCount * easyFloor, f.level <= 2 ? 28 : 40, capS);
    const qIndex = Math.max(0, wk.qualityLevel - (f.level <= 2 ? qOffset ?? 0 : 0));
    const q = qualitySession(ctx, qIndex, wk.phase, canRunContinuous, qBudget);
    const qRun = hasQ ? W.runMinutes(q.workout) : 0;
    // une séance facile ne dépasse jamais ~80 % de la sortie longue (ni la capacité de course continue pour les coureurs confirmés)
    const easyCap = Math.max(easyFloor, Math.min(capS, round5(Math.max(longMin, wk.longRunMin, 30) * 0.8), f.level >= 3 ? round5(wk.continuousTarget) : capS));
    const easyMin = easyCount > 0 ? clamp(round5((wk.targetMin - (hasLong ? longMin : 0) - qRun) / easyCount), easyFloor, easyCap) : 0;
    let stridesGiven = false;

    for (const slot of slots) {
      let built: Built;
      const inRecovery = recoverUntil != null && slot.date <= recoverUntil;
      switch (slot.role) {
        case 'test':
          built = { type: 'test', title: W.SESSION_LABEL.test, workout: W.startTest(ctx) };
          break;
        case 'long': {
          const lm = inRecovery ? Math.round(longMin * 0.7) : longMin;
          if (!canRunContinuous || wk.continuousTarget < lm * 0.85) {
            const run = clamp(Math.round(wk.continuousTarget * 0.6), 2, 12);
            built = { type: 'long', title: 'Sortie longue course/marche', workout: W.runWalk(ctx, Math.max(30, lm), run, run >= 6 ? 1 : 1.5, true) };
          } else {
            const finish = wk.phase === 'peak' && f.level >= 3 ? 10 : 0;
            built = { type: 'long', title: W.SESSION_LABEL.long, workout: W.longRun(ctx, lm, { steadyFinishMin: finish }) };
          }
          break;
        }
        case 'quality':
          built = inRecovery ? { type: 'easy', title: 'Endurance (au lieu du fractionné)', workout: W.easyRun(ctx, Math.min(easyMin || 30, 35)) } : q;
          if (!canRunContinuous) built = { ...built, workout: W.runWalk(ctx, Math.max(easyMin, 30), clamp(Math.round(wk.continuousTarget * 0.5), 1, 10), 1.5) };
          break;
        case 'recovery':
          built = { type: 'recovery', title: W.SESSION_LABEL.recovery, workout: W.recoveryRun(ctx, Math.max(20, Math.round(easyMin * 0.7))) };
          break;
        case 'shakeout':
          built = { type: 'shakeout', title: W.SESSION_LABEL.shakeout, workout: W.shakeout(ctx, f.level <= 2 ? 20 : 25) };
          break;
        default: {
          const dur = wk.phase === 'race' ? Math.min(easyMin || 30, 30) : inRecovery ? Math.min(easyMin, 30) : easyMin || 30;
          const continuous = f.level >= 3 || (canRunContinuous && wk.continuousTarget >= dur * 0.85);
          if (!continuous) {
            const run = clamp(Math.round(wk.continuousTarget * 0.5), 1, 10);
            built = { type: 'runwalk', title: W.SESSION_LABEL.runwalk, workout: W.runWalk(ctx, Math.max(25, dur), run, run >= 6 ? 1 : run >= 3 ? 1.5 : 2) };
          } else {
            const strides = !stridesGiven && f.level >= 3 && !inRecovery && (wk.phase === 'build' || wk.phase === 'base' || wk.phase === 'race' || wk.phase === 'peak');
            if (strides) stridesGiven = true;
            built = { type: 'easy', title: strides ? 'Endurance + lignes droites' : W.SESSION_LABEL.easy, workout: W.easyRun(ctx, dur, { strides }) };
          }
        }
      }
      sessions.push(makeSession(slot.date, wk.index, built, slot.role === 'long' || slot.role === 'quality' || slot.role === 'test'));
    }

    // Jour de course
    if (wk.phase === 'race' && !kept.some((s) => s.type === 'race')) {
      const strategyRunWalk = !canRunContinuous || wk.continuousTarget < (raceSec ? raceSec / 60 : goal.distanceKm * 8) * 0.9;
      const rw = strategyRunWalk ? { run: clamp(Math.round(wk.continuousTarget * 0.6), 3, 10), walk: 1 } : null;
      const pace = raceSec ? raceSec / goal.distanceKm : null;
      sessions.push(makeSession(goal.raceDate, wk.index, { type: 'race', title: goal.name, workout: W.raceDay(ctx, goal.distanceKm, pace, rw) }, true));
    }

    // Renforcement sur des jours sans course, jamais la veille d'une séance dure si possible
    if (strengthCount - strengthDone > 0) {
      const used = new Set(sessions.filter((s) => s.date >= wk.start && s.date <= weekEnd).map((s) => s.date));
      const hardDates = sessions.filter((s) => s.date >= wk.start && s.date <= addDays(weekEnd, 1) && HARD_ROLES.includes(roleOf(s.type))).map((s) => s.date);
      const free: string[] = [];
      for (let d = from; d <= weekEnd; d = addDays(d, 1)) if (!used.has(d)) free.push(d);
      const isAvail = (d: string) => av.days.includes(weekday(d));
      const beforeHard = (d: string) => hardDates.includes(addDays(d, 1));
      const placedStrength = sessions.filter((x) => x.type === 'strength' && x.date >= addDays(wk.start, -3) && x.date <= weekEnd).map((x) => x.date);
      let placed = 0;
      while (placed < strengthCount - strengthDone) {
        const cand = free
          .filter((d) => !(wk.phase === 'taper' && diffDays(goal.raceDate, d) < 5) && !placedStrength.includes(d))
          .map((d) => {
            const gap = placedStrength.length ? Math.min(...placedStrength.map((p) => Math.abs(diffDays(p, d)))) : 7;
            return { d, score: (isAvail(d) ? 0 : 3) + (beforeHard(d) ? 2 : 0) + (gap < 2 ? 6 : gap < 3 ? 1 : 0) };
          })
          .sort((a, b) => a.score - b.score || a.d.localeCompare(b.d));
        if (!cand.length) break;
        const d = cand[0].d;
        sessions.push(makeSession(d, wk.index, { type: 'strength', title: W.SESSION_LABEL.strength, workout: W.strength(f.level, wk.index) }, false));
        placedStrength.push(d);
        placed++;
      }
    }
  }

  // Alerte douleur : aucune séance de course recommandée pendant 7 jours
  if (alertActive) {
    const until = addDays(ref, 7);
    for (const s of sessions) {
      if (s.date >= ref && s.date <= until && s.status === 'todo' && !s.locked && s.type !== 'race') {
        s.type = 'recovery';
        s.title = 'Pause course — marche douce si indolore';
        s.key = false;
        s.workout = {
          ...W.recoveryRun(ctx, 20),
          objective: 'Douleur signalée : on suspend la course. Marche uniquement si elle ne provoque aucune douleur, sinon repos complet.',
          main: [{ kind: 'block', label: 'Marche facile', durationSec: 1200, intensity: 'walk', detail: 'stoppe immédiatement si la douleur apparaît' }],
          warmup: [],
          cooldown: [],
          totalMin: 20,
          distanceKm: null,
          intensityLabel: 'Pause',
          tips: ['Demande un avis médical (médecin, kiné) si la douleur persiste plus de quelques jours ou augmente.'],
        };
      }
    }
  }

  sessions.sort((a, b) => a.date.localeCompare(b.date) || ROLE_PRIORITY[roleOf(a.type)] - ROLE_PRIORITY[roleOf(b.type)]);

  const now = new Date().toISOString();
  const weeks: PlanWeek[] = skeleton.map(({ continuousTarget: _c, ...w }) => w);
  return {
    id: existing?.id ?? uid('plan_'),
    goalId: goal.id,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    startDate: planStart,
    raceDate: goal.raceDate,
    weeks,
    sessions,
    changes: [...(existing?.changes ?? []), ...(input.reason ? [{ date: now, reason: input.reason }] : [])].slice(-50),
  };
}

function makeSession(date: string, weekIndex: number, b: Built, key: boolean): PlannedSession {
  return { id: uid('s_'), date, weekIndex, type: b.type, title: b.title, key, status: 'todo', activityId: null, workout: b.workout, movedFrom: null };
}
