import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Activity, AppData, Availability, ChatMessage, CoachDecision, Goal, Plan, Profile, Settings } from './types';
import { clearAll, DEFAULT_DATA, loadAll, parseBackup, saveAll, saveKeys, type DataKey } from './db';
import { addDays, diffDays, mondayOf, today, uid } from './dates';
import { generatePlan } from '../engine/planner';
import { reviewSession, INITIAL_COACH } from '../engine/adaptation';
import { detectMissed, moveSession, reorganizeAfterMiss } from '../engine/reschedule';
import { localCoachReply, buildAiContext } from '../engine/coach';
import { detectRedFlags } from '../engine/safety';
import { easyRun } from '../engine/workouts';
import { estimateFitness, hrZones } from '../engine/fitness';
import { importFiles, isDuplicate, type ImportResult } from '../importers';
import { api } from './api';

interface Ctx {
  data: AppData;
  ready: boolean;
  toast: string | null;
  showToast: (m: string) => void;
  activeGoal: Goal | null;
  completeOnboarding: (p: Profile, g: Goal, av: Availability) => Promise<void>;
  updateProfile: (p: Profile) => Promise<void>;
  updateAvailability: (av: Availability) => Promise<void>;
  updateGoal: (g: Goal) => Promise<void>;
  startNewGoal: (g: Goal) => Promise<void>;
  logActivity: (a: Activity) => Promise<Activity>;
  updateActivity: (a: Activity) => Promise<Activity>;
  deleteActivity: (id: string) => Promise<void>;
  importActivityFiles: (files: File[]) => Promise<ImportResult>;
  addImported: (acts: Activity[]) => Promise<{ added: number; duplicates: number }>;
  move: (sessionId: string, date: string) => Promise<string[]>;
  postpone: (sessionId: string) => Promise<string>;
  makeEasy: (sessionId: string) => Promise<void>;
  restDay: (sessionId: string) => Promise<string>;
  reportPain: (location: string) => Promise<void>;
  clearAlert: () => Promise<void>;
  regenerate: (reason: string) => Promise<void>;
  sendChat: (text: string) => Promise<void>;
  clearChat: () => Promise<void>;
  updateSettings: (s: Partial<Settings>) => Promise<void>;
  syncGarmin: (limit?: number) => Promise<{ added: number; duplicates: number }>;
  recordRaceResult: (timeSec: number, feeling: string, comment: string) => Promise<void>;
  restoreBackup: (text: string) => Promise<void>;
  resetAll: () => Promise<void>;
}

const StoreContext = createContext<Ctx | null>(null);

export function useStore(): Ctx {
  const c = useContext(StoreContext);
  if (!c) throw new Error('StoreProvider manquant');
  return c;
}

function activeGoalOf(d: AppData): Goal | null {
  return d.goals.find((g) => g.status === 'active') ?? null;
}

function rebuild(d: AppData, reason: string, ref = today()): AppData {
  const goal = activeGoalOf(d);
  if (!d.profile || !goal) return d;
  const plan = generatePlan({ profile: d.profile, goal, availability: d.availability, activities: d.activities, coach: d.coach, existing: d.plan, ref, reason });
  return { ...d, plan };
}

function pushDecision(d: AppData, dec: CoachDecision): AppData {
  return { ...d, coach: { ...d.coach, decisions: [dec, ...d.coach.decisions].slice(0, 40) } };
}

/** Vérification quotidienne : séances manquées → réorganisation, puis recalcul. */
function dailyCheck(d: AppData, ref = today()): { data: AppData; changed: boolean } {
  if (!d.plan || !d.profile) return { data: d, changed: false };
  let changed = false;
  let next = d;
  const { plan, missed } = detectMissed(d.plan, ref);
  if (missed.length) {
    changed = true;
    let p: Plan = plan;
    let dd: AppData = { ...d, plan: p };
    for (const m of missed) {
      // on ne réorganise que la semaine en cours
      if (mondayOf(m.date) === mondayOf(ref) || diffDays(ref, m.date) <= 1) {
        const r = reorganizeAfterMiss(p, m.id, ref, d.availability);
        p = r.plan;
        dd = pushDecision({ ...dd, plan: p }, r.decision);
      }
    }
    next = rebuild({ ...dd, plan: p }, `${missed.length} séance(s) manquée(s)`, ref);
  }
  // levée automatique de la récupération renforcée
  if (next.coach.recoverUntil && next.coach.recoverUntil < addDays(ref, -1)) {
    next = { ...next, coach: { ...next.coach, recoverUntil: null } };
    changed = true;
  }
  return { data: next, changed };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(DEFAULT_DATA);
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const ref = useRef(data);
  ref.current = data;

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), 3200);
  }, []);

  const commit = useCallback(async (next: AppData, keys: DataKey[]) => {
    ref.current = next;
    setData(next);
    await saveKeys(next, keys);
  }, []);

  useEffect(() => {
    (async () => {
      const loaded = await loadAll();
      const { data: checked, changed } = dailyCheck(loaded);
      ref.current = checked;
      setData(checked);
      if (changed) await saveKeys(checked, ['plan', 'coach']);
      setReady(true);
    })();
  }, []);

  // re-vérification quand l'app revient au premier plan (PWA restée ouverte)
  useEffect(() => {
    const onVis = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data: checked, changed } = dailyCheck(ref.current);
      if (changed) await commit(checked, ['plan', 'coach']);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [commit]);

  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', data.settings.theme === 'light' ? '#f4f4f1' : '#0b0b0c');
  }, [data.settings.theme]);

  const actions = useMemo(() => {
    const cur = () => ref.current;

    const linkAndReview = (d: AppData, act: Activity): AppData => {
      let activities = d.activities;
      let plan = d.plan;
      const planned = plan && act.plannedSessionId ? plan.sessions.find((s) => s.id === act.plannedSessionId) ?? null : null;
      if (plan && planned) {
        plan = { ...plan, sessions: plan.sessions.map((s) => (s.id === planned.id ? { ...s, status: 'done' as const, activityId: act.id } : s)) };
      }
      const review = reviewSession(act, planned, activities, d.coach);
      const reviewed: Activity = { ...act, analysis: [...review.analysis, review.decision.message] };
      activities = activities.some((a) => a.id === act.id) ? activities.map((a) => (a.id === act.id ? reviewed : a)) : [...activities, reviewed];
      let next: AppData = { ...d, activities, plan, coach: review.coach };
      const testJustDone = act.isTest;
      if (review.regenerate || testJustDone) next = rebuild(next, testJustDone ? 'Test de départ réalisé : allures et volumes recalibrés' : review.decision.message);
      return next;
    };

    const a = {
      async completeOnboarding(p: Profile, g: Goal, av: Availability) {
        const d = cur();
        let next: AppData = {
          ...d,
          profile: p,
          goals: [...d.goals.filter((x) => x.id !== g.id).map((x) => (x.status === 'active' ? { ...x, status: 'archived' as const } : x)), g],
          availability: av,
          coach: d.coach ?? INITIAL_COACH,
          plan: null,
          settings: { ...d.settings, onboarded: true },
        };
        next = rebuild(next, 'Programme initial');
        await commit(next, ['profile', 'goals', 'availability', 'plan', 'coach', 'settings']);
      },
      async updateProfile(p: Profile) {
        const next = rebuild({ ...cur(), profile: { ...p, updatedAt: new Date().toISOString() } }, 'Profil mis à jour');
        await commit(next, ['profile', 'plan']);
        showToast('Profil enregistré, programme recalculé');
      },
      async updateAvailability(av: Availability) {
        const before = cur().availability;
        const reason =
          before.sessionsPerWeek !== av.sessionsPerWeek
            ? `Passage de ${before.sessionsPerWeek} à ${av.sessionsPerWeek} séances par semaine`
            : 'Disponibilités modifiées';
        // les séances déplacées à la main sont conservées ; le reste est recalculé
        const next = rebuild({ ...cur(), availability: av }, reason);
        await commit(next, ['availability', 'plan']);
        showToast('Programme recalculé');
      },
      async updateGoal(g: Goal) {
        const d = cur();
        const dateChanged = d.goals.find((x) => x.id === g.id)?.raceDate !== g.raceDate;
        let next: AppData = { ...d, goals: d.goals.map((x) => (x.id === g.id ? g : x)) };
        if (dateChanged && next.plan) {
          // nouvelle date : on supprime la séance « course » future pour la recréer
          next = { ...next, plan: { ...next.plan, raceDate: g.raceDate, sessions: next.plan.sessions.filter((s) => !(s.type === 'race' && s.status === 'todo')) } };
        }
        next = rebuild(next, 'Objectif modifié');
        await commit(next, ['goals', 'plan']);
        showToast('Objectif enregistré');
      },
      async startNewGoal(g: Goal) {
        const d = cur();
        let next: AppData = {
          ...d,
          goals: [...d.goals.map((x) => (x.status === 'active' ? { ...x, status: 'done' as const } : x)), g],
          plan: null,
          coach: { ...d.coach, volumeFactor: 1, intensityStep: 0, recoverUntil: null },
        };
        next = rebuild(next, `Nouvel objectif : ${g.name}`);
        await commit(next, ['goals', 'plan', 'coach']);
        showToast('Nouveau programme généré');
      },
      async logActivity(a: Activity) {
        const next = linkAndReview(cur(), a);
        await commit(next, ['activities', 'plan', 'coach']);
        return next.activities.find((x) => x.id === a.id)!;
      },
      async updateActivity(a: Activity) {
        const d = cur();
        const prev = d.activities.find((x) => x.id === a.id);
        let base = d;
        if (prev?.plannedSessionId && prev.plannedSessionId !== a.plannedSessionId && d.plan) {
          base = { ...d, plan: { ...d.plan, sessions: d.plan.sessions.map((s) => (s.id === prev.plannedSessionId ? { ...s, status: s.date < today() ? ('missed' as const) : ('todo' as const), activityId: null } : s)) } };
        }
        const next = linkAndReview(base, a);
        await commit(next, ['activities', 'plan', 'coach']);
        return next.activities.find((x) => x.id === a.id)!;
      },
      async deleteActivity(id: string) {
        const d = cur();
        const a = d.activities.find((x) => x.id === id);
        let plan = d.plan;
        if (plan && a?.plannedSessionId) {
          plan = { ...plan, sessions: plan.sessions.map((s) => (s.id === a.plannedSessionId ? { ...s, status: s.date < today() ? ('missed' as const) : ('todo' as const), activityId: null } : s)) };
        }
        const next = rebuild({ ...d, plan, activities: d.activities.filter((x) => x.id !== id) }, 'Séance supprimée');
        await commit(next, ['activities', 'plan']);
      },
      async importActivityFiles(files: File[]) {
        const d = cur();
        const res = await importFiles(files, d.activities);
        if (res.added.length) await a.addImported(res.added, true);
        return res;
      },
      async addImported(acts: Activity[], alreadyDeduped = false) {
        const d = cur();
        let duplicates = 0;
        const fresh = alreadyDeduped
          ? acts
          : acts.filter((a) => {
              const dup = d.activities.some((e) => isDuplicate(e, a));
              if (dup) duplicates++;
              return !dup;
            });
        let next = d;
        for (const a of fresh.sort((x, y) => x.startTime.localeCompare(y.startTime))) {
          // association automatique à la séance prévue du même jour
          const planned =
            a.sport === 'run' || a.sport === 'strength'
              ? next.plan?.sessions.find((s) => s.date === a.date && (s.status === 'todo' || s.status === 'missed') && (a.sport === 'strength' ? s.type === 'strength' : s.type !== 'strength'))
              : null;
          next = linkAndReview(next, { ...a, plannedSessionId: planned?.id ?? null, isTest: planned?.type === 'test' });
        }
        await commit(next, ['activities', 'plan', 'coach']);
        return { added: fresh.length, duplicates };
      },
      async move(sessionId: string, date: string) {
        const d = cur();
        if (!d.plan) return ['Pas de programme'];
        const r = moveSession(d.plan, sessionId, date, today());
        if (!r.ok) return r.warnings;
        const next = pushDecision({ ...d, plan: r.plan }, { date: new Date().toISOString(), kind: 'reschedule', message: 'Séance déplacée manuellement.' + (r.warnings.length ? ' ' + r.warnings[0] : '') });
        await commit(next, ['plan', 'coach']);
        return r.warnings;
      },
      async postpone(sessionId: string) {
        const d = cur();
        if (!d.plan) return '';
        let plan: Plan = { ...d.plan, sessions: d.plan.sessions.map((s) => (s.id === sessionId ? { ...s, status: 'skipped' as const, note: 'Reportée' } : s)) };
        const r = reorganizeAfterMiss(plan, sessionId, today(), d.availability);
        plan = r.plan;
        let next = pushDecision({ ...d, plan }, r.decision);
        next = rebuild(next, 'Séance reportée');
        await commit(next, ['plan', 'coach']);
        return r.decision.message;
      },
      async makeEasy(sessionId: string) {
        const d = cur();
        if (!d.plan || !d.profile) return;
        const f = estimateFitness(d.profile, d.activities);
        const goal = activeGoalOf(d);
        const ctx = { level: f.level, paces: f.paces, zones: hrZones(d.profile), raceDistanceKm: goal?.distanceKm ?? 10 };
        const plan = {
          ...d.plan,
          sessions: d.plan.sessions.map((s) =>
            s.id === sessionId ? { ...s, type: 'easy' as const, title: 'Endurance facile (allégée)', key: false, locked: true, workout: easyRun(ctx, Math.min(35, Math.max(20, Math.round(s.workout.totalMin * 0.7)))), note: 'Allégée à ta demande' } : s,
          ),
        };
        const next = pushDecision({ ...d, plan }, { date: new Date().toISOString(), kind: 'reduce', message: 'Séance transformée en endurance facile. La séance de qualité n’est pas rattrapée pour éviter d’accumuler la fatigue.' });
        await commit(next, ['plan', 'coach']);
        showToast('Séance allégée');
      },
      async restDay(sessionId: string) {
        const d = cur();
        if (!d.plan) return '';
        const s = d.plan.sessions.find((x) => x.id === sessionId);
        let plan: Plan = { ...d.plan, sessions: d.plan.sessions.map((x) => (x.id === sessionId ? { ...x, status: 'skipped' as const, note: 'Repos décidé (fatigue)' } : x)) };
        let message = 'Repos noté. ';
        if (s?.key) {
          const r = reorganizeAfterMiss(plan, sessionId, today(), d.availability);
          plan = r.plan;
          message += r.decision.message;
        } else message += 'Séance facile : pas de rattrapage.';
        let next = pushDecision({ ...d, plan }, { date: new Date().toISOString(), kind: 'recover', message });
        next = { ...next, coach: { ...next.coach, recoverUntil: addDays(today(), 1) } };
        next = rebuild(next, 'Jour de repos (fatigue)');
        await commit(next, ['plan', 'coach']);
        return message;
      },
      async reportPain(location: string) {
        const d = cur();
        const now = new Date().toISOString();
        let next: AppData = {
          ...d,
          coach: {
            ...d.coach,
            alert: { since: now, message: 'douleur signalée', location },
            volumeFactor: Math.max(0.7, d.coach.volumeFactor - 0.1),
            intensityStep: Math.max(-2, d.coach.intensityStep - 1),
          },
        };
        next = pushDecision(next, { date: now, kind: 'alert', message: 'Douleur signalée : course suspendue 7 jours, marche uniquement si indolore. Consulte un médecin ou un kinésithérapeute si la douleur persiste ou augmente.' });
        next = rebuild(next, 'Alerte douleur');
        await commit(next, ['plan', 'coach']);
      },
      async clearAlert() {
        const d = cur();
        let next: AppData = { ...d, coach: { ...d.coach, alert: null, recoverUntil: addDays(today(), 3) } };
        // on retire les séances « pause » pour reconstruire une reprise progressive
        if (next.plan) next = { ...next, plan: { ...next.plan, sessions: next.plan.sessions.filter((s) => !(s.status === 'todo' && s.title.startsWith('Pause course'))) } };
        next = pushDecision(next, { date: new Date().toISOString(), kind: 'info', message: 'Alerte levée : reprise progressive (3 jours allégés, volume réduit).' });
        next = rebuild(next, 'Reprise après douleur');
        await commit(next, ['plan', 'coach']);
      },
      async regenerate(reason: string) {
        await commit(rebuild(cur(), reason), ['plan']);
      },
      async sendChat(text: string) {
        const d = cur();
        const userMsg: ChatMessage = { id: uid('m_'), role: 'user', text, date: new Date().toISOString() };
        let next: AppData = { ...d, chat: [...d.chat, userMsg] };
        await commit(next, ['chat']);
        const flag = detectRedFlags(text);
        let reply: ChatMessage | null = null;
        // Sécurité : les signaux d'alerte sont toujours traités par les règles locales
        if (d.settings.useAiCoach && d.settings.appCode && !flag) {
          try {
            const history = d.chat.slice(-10).map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), content: m.text }));
            const r = await api.coach(d.settings.appCode, { message: text, history, context: buildAiContext(d) });
            const local = localCoachReply(text, d);
            reply = { id: uid('m_'), role: 'coach', text: r.text, date: new Date().toISOString(), actions: local.actions, source: 'ai' };
          } catch (e) {
            const local = localCoachReply(text, d);
            reply = { id: uid('m_'), role: 'coach', text: `${local.text}\n\n(Coach IA indisponible : ${(e as Error).message}. Réponse du coach local.)`, date: new Date().toISOString(), actions: local.actions, source: 'local' };
          }
        }
        if (!reply) {
          const local = localCoachReply(text, d);
          reply = { id: uid('m_'), role: 'coach', text: local.text, date: new Date().toISOString(), actions: local.actions, source: 'local' };
        }
        next = { ...cur(), chat: [...cur().chat, reply].slice(-200) };
        await commit(next, ['chat']);
      },
      async clearChat() {
        await commit({ ...cur(), chat: [] }, ['chat']);
      },
      async updateSettings(s: Partial<Settings>) {
        await commit({ ...cur(), settings: { ...cur().settings, ...s } }, ['settings']);
      },
      async syncGarmin(limit = 30) {
        const code = cur().settings.appCode;
        if (!code) throw new Error('code d’accès non renseigné');
        const r = await api.garminActivities(code, limit);
        const now = new Date().toISOString();
        const acts: Activity[] = r.activities.map((x) => ({ ...x, id: uid('a_'), createdAt: now }));
        const res = await a.addImported(acts);
        await commit({ ...cur(), settings: { ...cur().settings, garminLastSync: now } }, ['settings']);
        return res;
      },
      async recordRaceResult(timeSec: number, feeling: string, comment: string) {
        const d = cur();
        const goal = activeGoalOf(d);
        if (!goal) return;
        const raceSession = d.plan?.sessions.find((s) => s.type === 'race');
        const act: Activity = {
          id: uid('a_'),
          source: 'manual',
          startTime: new Date(goal.raceDate + 'T10:00:00').toISOString(),
          date: goal.raceDate,
          sport: 'run',
          title: goal.name,
          distanceKm: goal.distanceKm,
          durationSec: timeSec,
          avgHr: null,
          maxHr: null,
          rpe: 9,
          fatigue: null,
          feeling: null,
          pain: null,
          comment,
          isRace: true,
          plannedSessionId: raceSession?.id ?? null,
          createdAt: new Date().toISOString(),
        };
        const existingRace = d.activities.find((a) => a.isRace && a.date === goal.raceDate);
        const activities = existingRace ? d.activities.map((a) => (a.id === existingRace.id ? { ...act, id: existingRace.id } : a)) : [...d.activities, act];
        const plan = d.plan && raceSession ? { ...d.plan, sessions: d.plan.sessions.map((s) => (s.id === raceSession.id ? { ...s, status: 'done' as const, activityId: existingRace?.id ?? act.id } : s)) } : d.plan;
        const goals = d.goals.map((g) => (g.id === goal.id ? { ...g, result: { timeSec, date: goal.raceDate, feeling, comment } } : g));
        await commit({ ...d, activities, plan, goals }, ['activities', 'plan', 'goals']);
      },
      async restoreBackup(text: string) {
        const restored = parseBackup(text);
        restored.settings = { ...restored.settings, appCode: cur().settings.appCode };
        ref.current = restored;
        setData(restored);
        await saveAll(restored);
      },
      async resetAll() {
        await clearAll();
        ref.current = DEFAULT_DATA;
        setData(DEFAULT_DATA);
      },
    };
    return a;
  }, [commit, showToast]);

  const value: Ctx = { data, ready, toast, showToast, activeGoal: activeGoalOf(data), ...actions };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
