// Analyse d'une séance réalisée et adaptation de l'état du coach.
// Les décisions s'appuient sur l'historique (plusieurs séances + charge), pas seulement la dernière sortie.
import type { Activity, CoachDecision, CoachState, PlannedSession } from '../lib/types';
import { addDays } from '../lib/dates';
import { clamp, fmtPace } from '../lib/format';
import { loadStatus } from './load';
import { evaluatePain } from './safety';
import { EXPECTED_RPE } from './workouts';

export const INITIAL_COACH: CoachState = {
  volumeFactor: 1,
  intensityStep: 0,
  continuousGainMin: 0,
  recoverUntil: null,
  alert: null,
  decisions: [],
};

export type Signal = 'positive' | 'neutral' | 'hard' | 'very_hard';

export interface SessionReview {
  signal: Signal;
  analysis: string[];
  decision: CoachDecision;
  coach: CoachState;
  regenerate: boolean;
}

function pace(a: Activity): number | null {
  return a.distanceKm && a.distanceKm > 0.3 ? a.durationSec / a.distanceKm : null;
}

/** Classe le ressenti d'une séance par rapport à ce qui était attendu. */
export function classify(activity: Activity, planned: PlannedSession | null): Signal {
  const exp = planned ? EXPECTED_RPE[planned.type] : ([3, 5] as [number, number]);
  const rpe = activity.rpe;
  const fat = activity.fatigue;
  if (activity.completion === 'no') return 'very_hard';
  if (rpe != null && rpe >= exp[1] + 3) return 'very_hard';
  if (activity.completion === 'partial') return 'hard';
  if (rpe != null && rpe >= exp[1] + 2) return 'hard';
  if (fat != null && fat >= 8) return 'hard';
  if (activity.feeling === 'tres_difficile') return 'hard';
  if (rpe != null && rpe <= exp[1] && (fat == null || fat <= 5) && activity.feeling !== 'difficile') return 'positive';
  return 'neutral';
}

export function reviewSession(
  activity: Activity,
  planned: PlannedSession | null,
  history: Activity[],
  coach: CoachState,
  now: string = new Date().toISOString(),
): SessionReview {
  const analysis: string[] = [];
  const others = history.filter((a) => a.id !== activity.id && a.date <= activity.date);
  let next: CoachState = { ...coach, decisions: coach.decisions.slice() };
  const signal = classify(activity, planned);

  // ── Réalisé vs prévu
  if (planned && planned.type !== 'strength') {
    const ratio = activity.durationSec / 60 / Math.max(1, planned.workout.totalMin);
    if (ratio >= 0.9 && ratio <= 1.15) analysis.push(`Séance réalisée conformément au plan (${Math.round(activity.durationSec / 60)} min sur ${planned.workout.totalMin} prévues).`);
    else if (ratio < 0.9) analysis.push(`Séance plus courte que prévu : ${Math.round(activity.durationSec / 60)} min sur ${planned.workout.totalMin} prévues.`);
    else analysis.push(`Séance plus longue que prévu (${Math.round(activity.durationSec / 60)} min au lieu de ${planned.workout.totalMin}) : attention à ne pas en faire trop.`);
    const exp = EXPECTED_RPE[planned.type];
    if (activity.rpe != null) {
      if (activity.rpe > exp[1] + 1) analysis.push(`Effort ressenti ${activity.rpe}/10, au-dessus de l'attendu (${exp[0]}-${exp[1]}) : la séance a été plus coûteuse que prévu.`);
      else if (activity.rpe < exp[0] && (planned.type === 'intervals' || planned.type === 'tempo')) analysis.push(`Effort ressenti ${activity.rpe}/10 seulement : tu as de la marge sur ce type de séance.`);
      else analysis.push(`Effort ressenti ${activity.rpe}/10, dans la cible (${exp[0]}-${exp[1]}).`);
    }
  }

  // ── Comparaison avec une séance comparable
  if (activity.sport === 'run') {
    const sameType = others
      .filter((a) => a.sport === 'run' && a.distanceKm && Math.abs(a.durationSec - activity.durationSec) / activity.durationSec < 0.35)
      .sort((a, b) => b.date.localeCompare(a.date));
    const prev = sameType[0];
    const p1 = pace(activity);
    const p0 = prev ? pace(prev) : null;
    if (prev && p1 && p0) {
      const dp = p0 - p1; // > 0 : plus rapide
      const hrOk = activity.avgHr && prev.avgHr;
      const drpe = activity.rpe != null && prev.rpe != null ? activity.rpe - prev.rpe : null;
      if (dp > 5 && (drpe == null || drpe <= 0) && (!hrOk || activity.avgHr! <= prev.avgHr! + 2)) {
        analysis.push(`Allure moyenne ${fmtPace(p1)} /km contre ${fmtPace(p0)} lors d'une sortie comparable, pour un effort ${drpe == null ? 'non renseigné' : drpe < 0 ? 'plus faible' : 'équivalent'}${hrOk ? ` et une FC de ${activity.avgHr} bpm (contre ${prev.avgHr})` : ''} : signe de progression.`);
      } else if (hrOk && Math.abs(dp) <= 8 && activity.avgHr! < prev.avgHr! - 3) {
        analysis.push(`À allure similaire (${fmtPace(p1)} /km), ta FC moyenne baisse : ${activity.avgHr} bpm contre ${prev.avgHr}. Ton endurance progresse.`);
      } else if (dp < -10 && drpe != null && drpe > 0) {
        analysis.push(`Allure plus lente (${fmtPace(p1)} contre ${fmtPace(p0)} /km) avec un effort plus élevé : fatigue possible, à surveiller sur les prochaines sorties.`);
      } else {
        analysis.push(`Allure moyenne ${fmtPace(p1)} /km, proche de ta sortie comparable précédente (${fmtPace(p0)} /km).`);
      }
    } else if (p1) {
      analysis.push(`Allure moyenne ${fmtPace(p1)} /km. Il me faudra d'autres sorties comparables pour mesurer une évolution.`);
    }

    // Course continue
    if (!activity.walkBreaks && activity.completion !== 'no') {
      const prevMaxCont = others
        .filter((a) => a.sport === 'run' && !a.walkBreaks)
        .reduce((m, a) => Math.max(m, (a.movingSec ?? a.durationSec) / 60), 0);
      const cur = (activity.movingSec ?? activity.durationSec) / 60;
      if (prevMaxCont > 0 && cur > prevMaxCont + 2) {
        analysis.push(`Nouveau record de course continue : ${Math.round(cur)} min sans marcher (précédent : ${Math.round(prevMaxCont)} min).`);
        next.continuousGainMin = clamp(next.continuousGainMin + 1, 0, 4);
      }
    }
    if (activity.avgHr == null) analysis.push("Sans fréquence cardiaque, je m'appuie sur ton ressenti pour juger l'intensité.");
  }

  // ── Fatigue sur plusieurs séances
  const recent = [activity, ...others.sort((a, b) => b.date.localeCompare(a.date))].slice(0, 3);
  const fatigues = recent.filter((a) => a.fatigue != null).map((a) => a.fatigue!);
  const avgFatigue = fatigues.length ? fatigues.reduce((a, b) => a + b, 0) / fatigues.length : null;
  const hardCount = recent.filter((a) => a.rpe != null && a.rpe >= 8 && a.id !== activity.id).length + (signal === 'hard' || signal === 'very_hard' ? 1 : 0);

  // ── Charge
  const load = loadStatus([...others, activity], activity.date);

  // ── Douleur
  const pain = evaluatePain(activity, history);

  let decision: CoachDecision;
  let regenerate = true;

  if (pain.severity === 'alert') {
    next.alert = { since: now, message: pain.reason, location: activity.pain?.location ?? '' };
    next.volumeFactor = clamp(next.volumeFactor - 0.1, 0.7, 1.08);
    next.intensityStep = clamp(next.intensityStep - 1, -2, 2);
    decision = {
      date: now,
      kind: 'alert',
      message: `Douleur signalée (${pain.reason}). Je suspends les séances de course pendant 7 jours. Si la douleur persiste, augmente ou te fait boiter, consulte un médecin ou un kinésithérapeute avant de reprendre.`,
    };
    analysis.push('Douleur signalée : priorité à la récupération et à un avis médical si elle persiste.');
  } else if (signal === 'very_hard' || (avgFatigue != null && avgFatigue >= 7 && fatigues.length >= 2) || load.level === 'very_high') {
    next.volumeFactor = clamp(next.volumeFactor - 0.1, 0.7, 1.08);
    next.intensityStep = clamp(next.intensityStep - 1, -2, 2);
    next.recoverUntil = addDays(activity.date, 3);
    const why =
      load.level === 'very_high'
        ? `ta charge des 7 derniers jours a augmenté trop vite (ratio ${load.ratio})`
        : avgFatigue != null && avgFatigue >= 7
          ? `ta fatigue est élevée sur plusieurs séances (moyenne ${avgFatigue.toFixed(1)}/10)`
          : 'la séance a été nettement plus difficile que prévu';
    decision = {
      date: now,
      kind: 'recover',
      message: `Comme ${why}, j'ajoute de la récupération : les 3 prochains jours sont allégés, et le volume des semaines suivantes baisse d'environ 10 %.`,
    };
    if (pain.severity === 'mild') analysis.push('Gêne légère notée : surveille-la. Si elle revient ou s’accentue, signale-la.');
  } else if (signal === 'hard' || hardCount >= 2 || pain.severity === 'mild' || load.level === 'high') {
    next.volumeFactor = clamp(next.volumeFactor - 0.05, 0.7, 1.08);
    if (signal === 'hard') next.intensityStep = clamp(next.intensityStep - 1, -2, 2);
    const why =
      pain.severity === 'mild'
        ? 'tu signales une gêne légère'
        : load.level === 'high'
          ? `ta charge récente augmente vite (ratio ${load.ratio})`
          : 'la séance a été plus difficile que prévu';
    decision = {
      date: now,
      kind: 'reduce',
      message: `Comme ${why}, je réduis légèrement la charge à venir et je retarde la prochaine progression d'intensité.`,
    };
  } else if (signal === 'positive') {
    // Progression uniquement si les 2 dernières séances clés sont positives et la charge est maîtrisée
    const lastTwo = [activity, ...others.filter((a) => a.rpe != null).sort((a, b) => b.date.localeCompare(a.date))].slice(0, 2);
    const allGood = lastTwo.length === 2 && lastTwo.every((a) => classify(a, null) === 'positive' || (a.rpe != null && a.rpe <= 5));
    if (allGood && next.alert == null) {
      const before = next.intensityStep;
      next.intensityStep = clamp(next.intensityStep + 1, -2, 2);
      next.volumeFactor = clamp(next.volumeFactor + 0.03, 0.7, 1.08);
      decision = {
        date: now,
        kind: 'progress',
        message:
          before < next.intensityStep
            ? 'Deux séances bien maîtrisées d’affilée : on augmente légèrement la difficulté des prochaines séances de qualité (+3 % de volume max).'
            : 'Séances bien maîtrisées : on maintient la progression prévue, déjà au maximum raisonnable.',
      };
    } else {
      decision = { date: now, kind: 'maintain', message: 'Séance bien maîtrisée. On conserve la progression prévue pour consolider.' };
      regenerate = false;
    }
  } else {
    decision = { date: now, kind: 'maintain', message: 'Séance conforme à l’attendu : on conserve le programme prévu.' };
    regenerate = false;
  }

  // Une séance réussie efface progressivement la phase de récupération
  if (signal === 'positive' && next.recoverUntil && next.recoverUntil < activity.date) next.recoverUntil = null;

  next.decisions = [decision, ...next.decisions].slice(0, 40);
  return { signal, analysis, decision, coach: next, regenerate: regenerate || pain.severity !== 'none' };
}
