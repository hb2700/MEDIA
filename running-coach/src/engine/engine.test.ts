import { describe, expect, it } from 'vitest';
import type { Activity, Availability, Goal, Plan, Profile } from '../lib/types';
import { addDays, diffDays, weekday } from '../lib/dates';
import { estimateFitness, predictTime, vdotFromRace, pacesFromVdot } from './fitness';
import { assessProfile } from './assessment';
import { generatePlan } from './planner';
import { INITIAL_COACH, reviewSession } from './adaptation';
import { detectMissed, moveSession, reorganizeAfterMiss } from './reschedule';
import { isHard } from './workouts';
import { detectIntent, localCoachReply } from './coach';
import { raceStrategy, readiness } from './race';
import { DEFAULT_DATA } from '../lib/db';

const REF = '2026-12-07'; // lundi
const goal: Goal = {
  id: 'g1',
  name: '10 km de janvier',
  type: 'finish',
  distanceKm: 10,
  raceDate: '2027-01-17',
  targetTimeSec: null,
  secondary: [],
  status: 'active',
  createdAt: '2026-12-06T10:00:00Z',
};
const av3: Availability = { sessionsPerWeek: 3, days: [1, 3, 5, 6], longRunDay: 6, maxSessionMin: 60, maxLongRunMin: 90, includeStrength: true };

function profile(over: Partial<Profile> = {}): Profile {
  return {
    firstName: 'Test',
    age: 30,
    heightCm: 178,
    weightKg: 72,
    sex: '',
    constraints: '',
    selfLevel: 'intermediaire',
    runningSince: '3a12mois',
    currentSessionsPerWeek: 2,
    longestRecentKm: 6,
    best5kSec: 28 * 60,
    best10kSec: null,
    avgPaceSecPerKm: 6 * 60 + 30,
    continuousRunMin: 40,
    hrRest: 58,
    hrMax: 192,
    createdAt: '',
    updatedAt: '',
    ...over,
  };
}

function act(over: Partial<Activity>): Activity {
  return {
    id: Math.random().toString(36).slice(2),
    source: 'manual',
    startTime: '',
    date: REF,
    sport: 'run',
    title: 'run',
    distanceKm: 5,
    durationSec: 1800,
    avgHr: null,
    maxHr: null,
    rpe: 4,
    fatigue: 3,
    feeling: 'bon',
    pain: null,
    comment: '',
    createdAt: '',
    ...over,
  };
}

function hardBackToBack(plan: Plan): string[] {
  const hard = plan.sessions.filter((s) => (s.status === 'todo' || s.status === 'done') && isHard(s.type)).sort((a, b) => a.date.localeCompare(b.date));
  const bad: string[] = [];
  for (let i = 1; i < hard.length; i++) if (diffDays(hard[i].date, hard[i - 1].date) < 2 && hard[i].type !== 'race') bad.push(`${hard[i - 1].date} ${hard[i - 1].type} / ${hard[i].date} ${hard[i].type}`);
  return bad;
}

describe('physiologie', () => {
  it('VDOT et prédictions cohérents avec les tables de référence', () => {
    const v = vdotFromRace(5000, 25 * 60);
    expect(v).toBeGreaterThan(37.5);
    expect(v).toBeLessThan(39.5);
    const t10 = predictTime(v, 10000);
    expect(t10 / 60).toBeGreaterThan(51);
    expect(t10 / 60).toBeLessThan(53.5);
    const p = pacesFromVdot(v);
    expect(p.easy[0]).toBeGreaterThan(5.6 * 60);
    expect(p.easy[1]).toBeLessThan(7.6 * 60);
    expect(p.threshold).toBeLessThan(p.easy[0]);
    expect(p.interval).toBeLessThan(p.threshold);
  });

  it('niveau débutant si course continue courte', () => {
    const f = estimateFitness(profile({ continuousRunMin: 10, best5kSec: null, avgPaceSecPerKm: null, selfLevel: 'debutant' }), [], REF);
    expect(f.level).toBe(1);
    expect(f.vdot).toBeNull();
  });
});

describe('évaluation', () => {
  it('propose un test quand il manque les références', () => {
    const a = assessProfile(profile({ best5kSec: null, avgPaceSecPerKm: null, continuousRunMin: null }), goal, av3, [], REF);
    expect(a.needsTest).toBe(true);
    expect(a.testReason).toBeTruthy();
  });
  it('signale un chrono irréaliste', () => {
    const a = assessProfile(profile(), { ...goal, type: 'time', targetTimeSec: 42 * 60 }, av3, [], REF);
    expect(a.goalCheck?.realistic).toBe(false);
  });
  it('stratégie course/marche pour un grand débutant à 6 semaines', () => {
    const a = assessProfile(profile({ continuousRunMin: 8, best5kSec: null, avgPaceSecPerKm: null, selfLevel: 'debutant', runningSince: 'moins3mois' }), goal, av3, [], REF);
    expect(a.prediction.strategy).toBe('runwalk');
  });
});

describe('génération du programme', () => {
  const plan = generatePlan({ profile: profile(), goal, availability: av3, activities: [], coach: INITIAL_COACH, ref: REF });

  it('couvre toutes les semaines jusqu’à la course avec une séance « course »', () => {
    expect(plan.weeks.length).toBe(6);
    expect(plan.weeks[plan.weeks.length - 1].phase).toBe('race');
    expect(plan.sessions.some((s) => s.type === 'race' && s.date === goal.raceDate)).toBe(true);
  });

  it('respecte le nombre de séances de course par semaine et les jours choisis', () => {
    for (const w of plan.weeks.slice(0, -1)) {
      const runs = plan.sessions.filter((s) => s.weekIndex === w.index && s.type !== 'strength');
      expect(runs.length).toBeLessThanOrEqual(3);
      expect(runs.length).toBeGreaterThanOrEqual(2);
      for (const r of runs) expect(av3.days).toContain(weekday(r.date));
    }
  });

  it('jamais deux séances dures consécutives', () => {
    expect(hardBackToBack(plan)).toEqual([]);
  });

  it('progression du volume ≤ 10 %/semaine et affûtage avant la course', () => {
    const t = plan.weeks.map((w) => w.targetMin);
    for (let i = 1; i < t.length; i++) if (plan.weeks[i].phase === 'build' || plan.weeks[i].phase === 'peak') expect(t[i]).toBeLessThanOrEqual(Math.ceil(t[i - 1] * 1.11));
    expect(t[t.length - 2]).toBeLessThan(Math.max(...t.slice(0, -2)));
    expect(t[t.length - 1]).toBeLessThan(t[t.length - 2]);
    const longs = plan.weeks.map((w) => w.longRunMin).filter((x) => x > 0);
    for (let i = 1; i < longs.length; i++) expect(longs[i] - longs[i - 1]).toBeLessThanOrEqual(10);
  });

  it('fiches détaillées : échauffement, corps, retour au calme, durée', () => {
    for (const s of plan.sessions) {
      expect(s.workout.totalMin).toBeGreaterThan(0);
      if (s.type !== 'strength' && s.type !== 'race') {
        expect(s.workout.warmup.length + s.workout.main.length).toBeGreaterThan(0);
        expect(s.workout.cooldown.length).toBeGreaterThan(0);
      }
      if (s.type === 'intervals') {
        const rep = s.workout.main.find((m) => m.kind === 'repeat');
        expect(rep?.count).toBeGreaterThan(1);
        expect(rep?.work?.durationSec).toBeGreaterThan(0);
        expect(rep?.recovery?.durationSec).toBeGreaterThan(0);
      }
    }
  });

  it('passer de 2 à 4 séances recalcule le programme', () => {
    const p2 = generatePlan({ profile: profile(), goal, availability: { ...av3, sessionsPerWeek: 2 }, activities: [], coach: INITIAL_COACH, ref: REF });
    const p4 = generatePlan({ profile: profile(), goal, availability: { ...av3, sessionsPerWeek: 4, days: [0, 1, 3, 5, 6] }, activities: [], coach: INITIAL_COACH, ref: REF });
    const count = (p: Plan) => p.sessions.filter((s) => s.weekIndex === 1 && s.type !== 'strength').length;
    expect(count(p2)).toBe(2);
    expect(count(p4)).toBe(4);
    expect(hardBackToBack(p4)).toEqual([]);
    // le volume hebdo est réparti, pas simplement augmenté d'une séance
    expect(p4.weeks[1].targetMin).toBeLessThan(p2.weeks[1].targetMin * 1.6);
  });

  it('débutant : séances course/marche, pas de fractionné, test de départ', () => {
    const p = generatePlan({
      profile: profile({ continuousRunMin: null, best5kSec: null, avgPaceSecPerKm: null, selfLevel: 'debutant', runningSince: 'jamais', currentSessionsPerWeek: 0, longestRecentKm: null }),
      goal,
      availability: av3,
      activities: [],
      coach: INITIAL_COACH,
      ref: REF,
    });
    expect(p.sessions.some((s) => s.type === 'test')).toBe(true);
    expect(p.sessions.filter((s) => s.weekIndex <= 1).some((s) => s.type === 'intervals' || s.type === 'tempo')).toBe(false);
    expect(p.sessions.some((s) => s.type === 'runwalk' || s.title.includes('course/marche'))).toBe(true);
  });
});

describe('adaptation', () => {
  const base = generatePlan({ profile: profile(), goal, availability: av3, activities: [], coach: INITIAL_COACH, ref: REF });
  const first = base.sessions.find((s) => s.type !== 'strength')!;

  it('séance très difficile → réduction et récupération', () => {
    const a = act({ date: first.date, rpe: 9, fatigue: 8, completion: 'partial', plannedSessionId: first.id });
    const r = reviewSession(a, first, [], INITIAL_COACH);
    expect(['recover', 'reduce']).toContain(r.decision.kind);
    expect(r.coach.volumeFactor).toBeLessThan(1);
  });

  it('douleur aiguë → alerte et suspension des séances', () => {
    const a = act({ date: first.date, pain: { level: 6, location: 'genou', kind: 'aigue' } });
    const r = reviewSession(a, first, [], INITIAL_COACH);
    expect(r.decision.kind).toBe('alert');
    const p = generatePlan({ profile: profile(), goal, availability: av3, activities: [a], coach: r.coach, existing: base, ref: REF });
    const nextWeek = p.sessions.filter((s) => s.date >= REF && s.date <= addDays(REF, 7) && s.status === 'todo');
    expect(nextWeek.every((s) => s.type === 'recovery' || s.type === 'strength')).toBe(true);
  });

  it('deux séances réussies → légère progression', () => {
    const prev = act({ date: addDays(REF, -2), rpe: 4, fatigue: 3 });
    const a = act({ date: REF, rpe: 4, fatigue: 2, plannedSessionId: first.id, completion: 'full', durationSec: first.workout.totalMin * 60 });
    const r = reviewSession(a, first, [prev], INITIAL_COACH);
    expect(r.decision.kind).toBe('progress');
    expect(r.coach.intensityStep).toBe(1);
    expect(r.coach.volumeFactor).toBeLessThanOrEqual(1.03);
  });

  it('le programme réel change après une baisse de charge', () => {
    const coach = { ...INITIAL_COACH, volumeFactor: 0.85 };
    const p = generatePlan({ profile: profile(), goal, availability: av3, activities: [], coach, existing: base, ref: REF });
    expect(p.weeks[2].targetMin).toBeLessThan(base.weeks[2].targetMin);
  });
});

describe('séances manquées et déplacements', () => {
  const base = generatePlan({ profile: profile(), goal, availability: { ...av3, days: [0, 2, 4, 5, 6] }, activities: [], coach: INITIAL_COACH, ref: REF });

  it('une sortie longue manquée est replacée sans créer deux séances dures consécutives', () => {
    const wk1 = base.sessions.filter((s) => s.weekIndex === 1);
    const key = wk1.find((s) => s.type === 'long') ?? wk1.find((s) => s.key)!;
    const ref = addDays(key.date, 1);
    const { plan, missed } = detectMissed(base, ref);
    expect(missed.find((m) => m.id === key.id)).toBeTruthy();
    const r = reorganizeAfterMiss(plan, key.id, ref, av3);
    expect(r.decision.kind).toBe('reschedule');
    expect(hardBackToBack(r.plan)).toEqual([]);
    const sameDay = new Map<string, number>();
    r.plan.sessions.filter((s) => s.status === 'todo' && s.type !== 'strength').forEach((s) => sameDay.set(s.date, (sameDay.get(s.date) ?? 0) + 1));
    expect([...sameDay.values()].every((n) => n <= 1)).toBe(true);
  });

  it('déplacement manuel avec avertissement si deux séances dures se suivent', () => {
    const long = base.sessions.find((s) => s.type === 'long' && s.weekIndex === 1)!;
    const quality = base.sessions.find((s) => s.weekIndex === 1 && ['intervals', 'tempo', 'fartlek'].includes(s.type))!;
    const r = moveSession(base, quality.id, addDays(long.date, -1), REF);
    expect(r.ok).toBe(true);
    expect(r.warnings.length).toBeGreaterThan(0);
    const again = generatePlan({ profile: profile(), goal, availability: av3, activities: [], coach: INITIAL_COACH, existing: r.plan, ref: REF });
    expect(again.sessions.find((s) => s.id === quality.id)?.date).toBe(addDays(long.date, -1));
  });
});

describe('coach local', () => {
  it('détecte les intentions des questions types', () => {
    expect(detectIntent('Est-ce que je peux remplacer ma séance de demain ?')).toBe('replace');
    expect(detectIntent('J’ai eu du mal à terminer mon dernier entraînement, que faire ?')).toBe('struggled');
    expect(detectIntent('Est-ce que je progresse suffisamment ?')).toBe('progress');
    expect(detectIntent('Je suis fatigué aujourd’hui, dois-je courir ?')).toBe('tired');
    expect(detectIntent('Est-ce que je peux essayer d’augmenter mon allure ?')).toBe('pace');
    expect(detectIntent('Combien de kilomètres dois-je être capable de courir avant ma course ?')).toBe('distance');
    expect(detectIntent("J'ai mal au genou depuis hier")).toBe('pain');
    expect(detectIntent("J'ai eu une douleur dans la poitrine en courant")).toBe('urgent');
  });

  it('n’invente pas de progression sans données', () => {
    const plan = generatePlan({ profile: profile(), goal, availability: av3, activities: [], coach: INITIAL_COACH, ref: REF });
    const d = { ...DEFAULT_DATA, profile: profile(), goals: [goal], plan };
    const r = localCoachReply('Est-ce que je progresse ?', d, REF);
    expect(r.text).toMatch(/pas encore assez de données/i);
  });
});

describe('course', () => {
  it('splits cohérents avec le chrono cible', () => {
    const s = raceStrategy(profile(), goal, null, [], REF);
    expect(s.splits.length).toBe(10);
    const last = s.splits[s.splits.length - 1].cumulative!;
    expect(Math.abs(last - s.targetSec!)).toBeLessThan(2);
    expect(s.splits[0].pace!).toBeGreaterThan(s.splits[5].pace!);
  });
  it('préparation : pas de score inventé sans données', () => {
    const r = readiness(profile({ continuousRunMin: null }), goal, null, [], REF);
    expect(r.score).toBeNull();
  });
});
