// Séances manquées, reportées ou déplacées : réorganisation intelligente de la semaine.
import type { Availability, CoachDecision, Plan, PlannedSession } from '../lib/types';
import { addDays, DAY_LONG, diffDays, mondayOf, weekday } from '../lib/dates';
import { isHard, SESSION_LABEL } from './workouts';

const active = (s: PlannedSession) => s.status === 'todo' || s.status === 'done';

/** Marque comme manquées les séances passées non réalisées. */
export function detectMissed(plan: Plan, ref: string): { plan: Plan; missed: PlannedSession[] } {
  const missed: PlannedSession[] = [];
  const sessions = plan.sessions.map((s) => {
    if (s.status === 'todo' && s.date < ref) {
      const m = { ...s, status: 'missed' as const };
      missed.push(m);
      return m;
    }
    return s;
  });
  return { plan: { ...plan, sessions }, missed };
}

function hardNeighbour(sessions: PlannedSession[], date: string, ignoreId: string): boolean {
  return sessions.some((s) => s.id !== ignoreId && active(s) && isHard(s.type) && Math.abs(diffDays(s.date, date)) <= 1);
}

/**
 * Après une séance manquée ou reportée : si c'était une séance clé (sortie longue, qualité),
 * on cherche un jour restant de la semaine qui ne crée pas deux séances dures consécutives,
 * en remplaçant au besoin une séance facile. Sinon on l'abandonne : pas de cumul.
 */
export function reorganizeAfterMiss(
  plan: Plan,
  missedId: string,
  ref: string,
  av: Availability,
): { plan: Plan; decision: CoachDecision } {
  const now = new Date().toISOString();
  const missed = plan.sessions.find((s) => s.id === missedId);
  if (!missed) return { plan, decision: { date: now, kind: 'info', message: 'Séance introuvable.' } };
  const label = SESSION_LABEL[missed.type];

  if (!missed.key || missed.type === 'race') {
    return {
      plan,
      decision: {
        date: now,
        kind: 'reschedule',
        message: `${label} manquée : pas de rattrapage, ce n'est pas une séance clé. Le reste de la semaine ne change pas.`,
      },
    };
  }

  const weekEnd = addDays(mondayOf(missed.date), 6);
  const sessions = plan.sessions.slice();
  const raceDate = plan.raceDate;
  type Cand = { date: string; replace: PlannedSession | null; score: number };
  const cands: Cand[] = [];
  for (let d = ref > missed.date ? ref : addDays(missed.date, 1); d <= weekEnd; d = addDays(d, 1)) {
    if (d >= raceDate || diffDays(raceDate, d) < 3) continue;
    const onDay = sessions.filter((s) => s.date === d && active(s) && s.type !== 'strength');
    if (onDay.some((s) => s.status === 'done' || isHard(s.type))) continue;
    if (hardNeighbour(sessions, d, missed.id)) continue;
    // une séance de qualité ne doit pas tomber la veille de la sortie longue
    if (missed.type !== 'long' && sessions.some((s) => s.type === 'long' && active(s) && diffDays(s.date, d) === 1)) continue;
    const replace = onDay[0] ?? null;
    let score = 0;
    if (!av.days.includes(weekday(d))) score += 10;
    if (replace) score += 2;
    score += diffDays(d, ref) * 0.1;
    cands.push({ date: d, replace, score });
  }
  cands.sort((a, b) => a.score - b.score);
  const best = cands[0];
  if (!best) {
    return {
      plan,
      decision: {
        date: now,
        kind: 'reschedule',
        message: `${label} manquée : impossible de la replacer cette semaine sans enchaîner deux séances exigeantes. On ne la rattrape pas — la suite du programme est recalculée en tenant compte de la charge réellement effectuée.`,
      },
    };
  }

  const moved: PlannedSession = {
    ...missed,
    id: missed.id + '_r',
    date: best.date,
    status: 'todo',
    movedFrom: missed.date,
    locked: true,
    note: `Replacée depuis le ${DAY_LONG[weekday(missed.date)]} (séance manquée).`,
  };
  // raccourcir la sortie longue si elle tombe sur un jour de semaine contraint
  let out = sessions.map((s) => (s.id === missed.id ? { ...s, status: s.status === 'todo' ? ('skipped' as const) : s.status, movedTo: missed.id + '_r' } : s));
  if (best.replace) {
    out = out.map((s) =>
      s.id === best.replace!.id ? { ...s, status: 'skipped' as const, note: `Remplacée par la ${label.toLowerCase()} manquée.` } : s,
    );
  }
  out.push(moved);
  out.sort((a, b) => a.date.localeCompare(b.date));
  const msg = best.replace
    ? `${label} manquée : je la replace ${DAY_LONG[weekday(best.date)]} à la place de la séance facile prévue, pour ne pas cumuler deux entraînements.`
    : `${label} manquée : je la replace ${DAY_LONG[weekday(best.date)]}, un jour libre qui laisse assez de récupération autour.`;
  return { plan: { ...plan, sessions: out }, decision: { date: now, kind: 'reschedule', message: msg } };
}

export interface MoveResult {
  plan: Plan;
  warnings: string[];
  ok: boolean;
}

/** Déplacement manuel d'une séance. Échange avec la séance du jour cible si besoin. */
export function moveSession(plan: Plan, id: string, newDate: string, ref: string): MoveResult {
  const s = plan.sessions.find((x) => x.id === id);
  if (!s) return { plan, warnings: ['Séance introuvable.'], ok: false };
  if (newDate < ref) return { plan, warnings: ['Impossible de déplacer une séance dans le passé.'], ok: false };
  if (newDate > plan.raceDate || (newDate === plan.raceDate && s.type !== 'race')) return { plan, warnings: ['Ce jour est après ou le jour de la course.'], ok: false };
  if (s.type === 'race') return { plan, warnings: ['La date de course se modifie depuis ton objectif (Profil).'], ok: false };
  const target = plan.sessions.find((x) => x.date === newDate && x.status === 'todo' && x.id !== id && x.type !== 'strength');
  if (target && target.type === 'race') return { plan, warnings: ['Ce jour est celui de la course.'], ok: false };
  const sessions = plan.sessions.map((x) => {
    if (x.id === id) return { ...x, date: newDate, movedFrom: x.movedFrom ?? x.date, locked: true };
    if (target && x.id === target.id) return { ...x, date: s.date, movedFrom: x.movedFrom ?? x.date, locked: true };
    return x;
  });
  const warnings: string[] = [];
  const check = (sess: PlannedSession) => {
    if (!isHard(sess.type)) return;
    const near = sessions.filter((o) => o.id !== sess.id && active(o) && isHard(o.type) && Math.abs(diffDays(o.date, sess.date)) === 1);
    for (const o of near) warnings.push(`${SESSION_LABEL[sess.type]} et ${SESSION_LABEL[o.type].toLowerCase()} se retrouvent sur deux jours consécutifs : prévois une séance plus facile ou décale l'une des deux.`);
  };
  const ms = sessions.find((x) => x.id === id)!;
  check(ms);
  if (target) check(sessions.find((x) => x.id === target.id)!);
  if (sessions.filter((x) => x.date === newDate && active(x) && x.type !== 'strength').length > 1) warnings.push('Deux séances de course le même jour.');
  return { plan: { ...plan, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)) }, warnings: [...new Set(warnings)], ok: true };
}
