import { describe, expect, it } from 'vitest';
import { generatePlan } from './planner';
import { INITIAL_COACH } from './adaptation';
import type { Profile } from '../lib/types';

const p: Profile = { firstName: '', age: 27, heightCm: 178, weightKg: 72, sex: '', constraints: '', selfLevel: 'intermediaire', runningSince: '3a12mois', currentSessionsPerWeek: 2, longestRecentKm: null, best5kSec: null, best10kSec: null, avgPaceSecPerKm: null, continuousRunMin: 25, hrRest: null, hrMax: null, createdAt: '', updatedAt: '' };

describe('démarrage en fin de semaine', () => {
  it('un programme créé un dimanche commence lundi par le test de départ', () => {
    const plan = generatePlan({ profile: p, goal: { id: 'g', name: '10 km', type: 'finish', distanceKm: 10, raceDate: '2027-01-17', targetTimeSec: null, secondary: [], status: 'active', createdAt: '' }, availability: { sessionsPerWeek: 3, days: [1, 3, 5], longRunDay: 6, maxSessionMin: 60, maxLongRunMin: 90, includeStrength: true }, activities: [], coach: INITIAL_COACH, ref: '2026-12-06' });
    const runs = plan.sessions.filter((s) => s.type !== 'strength').sort((a, b) => a.date.localeCompare(b.date));
    expect(plan.weeks[0].start).toBe('2026-12-07');
    expect(runs[0].type).toBe('test');
    expect(runs[0].date >= '2026-12-07').toBe(true);
  });
});

import { reviewSession } from './adaptation';
describe('après le test de départ', () => {
  it('pas de séance de qualité ajoutée la semaine du test', () => {
    const goal = { id: 'g', name: '10 km', type: 'finish' as const, distanceKm: 10, raceDate: '2027-01-17', targetTimeSec: null, secondary: [], status: 'active' as const, createdAt: '' };
    const av = { sessionsPerWeek: 3 as const, days: [1, 3, 6], longRunDay: 6, maxSessionMin: 60, maxLongRunMin: 90, includeStrength: true };
    const plan0 = generatePlan({ profile: p, goal, availability: av, activities: [], coach: INITIAL_COACH, ref: '2026-12-08' });
    const test = plan0.sessions.find((s) => s.type === 'test')!;
    expect(test.date).toBe('2026-12-08');
    const act = { id: 'a1', source: 'manual' as const, startTime: '2026-12-08T17:00:00Z', date: '2026-12-08', sport: 'run' as const, title: 't', distanceKm: 5.2, durationSec: 2100, avgHr: null, maxHr: null, rpe: 4, fatigue: 3, feeling: null, pain: null, comment: '', isTest: true, plannedSessionId: test.id, createdAt: '' };
    const coach = reviewSession(act, test, [], INITIAL_COACH).coach;
    const existing = { ...plan0, sessions: plan0.sessions.map((s) => (s.id === test.id ? { ...s, status: 'done' as const, activityId: 'a1' } : s)) };
    const plan1 = generatePlan({ profile: p, goal, availability: av, activities: [act], coach, ref: '2026-12-08', existing });
    const wk0 = plan1.sessions.filter((s) => s.weekIndex === 0 && s.type !== 'strength').map((s) => s.type);
    expect(wk0).toContain('test');
    expect(wk0.some((t) => t === 'intervals' || t === 'tempo' || t === 'fartlek')).toBe(false);
    expect(wk0.length).toBe(3);
  });
});
