// Analyse du profil : niveau, points forts / faibles, potentiel réaliste, besoin d'un test.
import type { Activity, Availability, Goal, Profile } from '../lib/types';
import { diffDays, today } from '../lib/dates';
import { fmtDuration, fmtPace } from '../lib/format';
import { estimateFitness, LEVEL_LABELS, predictTime, projectedVdotGain, type FitnessEstimate } from './fitness';

export interface Assessment {
  fitness: FitnessEstimate;
  levelLabel: string;
  enduranceLabel: string;
  enduranceScore: number; // 0-100
  strengths: string[];
  improvements: string[];
  recommendations: string[];
  needsTest: boolean;
  testReason: string | null;
  missing: string[];
  weeksToRace: number;
  prediction: {
    now: [number, number] | null; // fourchette de chrono actuelle (s)
    atRace: [number, number] | null;
    strategy: 'continuous' | 'runwalk';
    text: string;
  };
  goalCheck: { realistic: boolean | null; text: string } | null;
}

export function assessProfile(
  profile: Profile,
  goal: Goal | null,
  availability: Availability,
  activities: Activity[],
  ref: string = today(),
): Assessment {
  const f = estimateFitness(profile, activities, ref);
  const weeksToRace = goal ? Math.max(0, Math.floor(diffDays(goal.raceDate, ref) / 7)) : 0;
  const distM = (goal?.distanceKm ?? 10) * 1000;

  const missing: string[] = [];
  if (profile.continuousRunMin == null && !activities.some((a) => a.sport === 'run')) missing.push('capacité à courir en continu');
  if (!profile.best5kSec && !profile.best10kSec && !profile.avgPaceSecPerKm) missing.push('allure ou chrono de référence');
  if (!profile.hrMax) missing.push('fréquence cardiaque maximale (facultatif)');

  const hasTest = activities.some((a) => a.isTest);
  const needsTest = !hasTest && (f.vdot == null || !f.continuousKnown);
  const testReason = needsTest
    ? f.vdot == null
      ? "Je n'ai pas de chrono ni d'allure de référence : un test doux me permettra de calibrer tes allures."
      : 'Je ne connais pas ta capacité à courir en continu : un test doux me permettra de doser les premières séances.'
    : null;

  // Endurance (0-100) : capacité continue rapportée au temps de course visé
  const raceMinEstimate = f.vdot ? predictTime(f.vdot, distM) / 60 : (goal?.distanceKm ?? 10) * 7.5;
  const enduranceScore = Math.round(Math.min(100, (f.continuousMin / raceMinEstimate) * 85 + Math.min(15, f.weeklyMinRecent / 12)));
  const enduranceLabel =
    enduranceScore >= 85 ? 'Solide' : enduranceScore >= 60 ? 'Correcte' : enduranceScore >= 35 ? 'En construction' : 'À développer';

  const strengths: string[] = [];
  const improvements: string[] = [];
  const recommendations: string[] = [];

  if (f.continuousMin >= raceMinEstimate) strengths.push(`Tu cours déjà ${f.continuousMin} min sans t'arrêter : la distance est à ta portée.`);
  else if (f.continuousMin >= 30) strengths.push(`Bonne base : ${f.continuousMin} min de course continue.`);
  if ((profile.currentSessionsPerWeek ?? 0) >= 3) strengths.push(`Régularité : ${profile.currentSessionsPerWeek} séances par semaine actuellement.`);
  if (profile.runningSince === '1a3ans' || profile.runningSince === 'plus3ans') strengths.push('Plusieurs années de pratique : tes tendons et articulations sont habitués à la course.');
  if (f.vdot && f.vdot >= 45) strengths.push('Bonne capacité aérobie de départ.');
  if (profile.hrRest && profile.hrRest < 60) strengths.push(`FC de repos basse (${profile.hrRest} bpm) : bon indicateur de forme cardiovasculaire.`);
  if (!strengths.length) strengths.push('Tu démarres avec un objectif clair et une date : la meilleure motivation pour être régulier.');

  if (f.continuousMin < raceMinEstimate) improvements.push(`Endurance : passer de ${f.continuousMin} min à ${Math.round(raceMinEstimate)} min de course continue.`);
  if ((profile.currentSessionsPerWeek ?? 0) < 2) improvements.push('Régularité : installer au moins 2 sorties par semaine.');
  if (profile.runningSince === 'jamais' || profile.runningSince === 'moins3mois')
    improvements.push("Adaptation des tendons et articulations : ils progressent moins vite que le cœur, d'où une hausse de volume très progressive.");
  if (f.vdot && f.level >= 3) improvements.push('Aisance à allure soutenue : quelques séances de qualité courtes et contrôlées.');
  if (profile.constraints.trim()) improvements.push(`Contrainte à surveiller : ${profile.constraints.trim()}.`);

  // Potentiel
  const weeks = weeksToRace;
  let now: [number, number] | null = null;
  let atRace: [number, number] | null = null;
  let strategy: 'continuous' | 'runwalk' = 'continuous';
  const neededGrowth = raceMinEstimate - f.continuousMin;
  // gain de course continue réaliste : ~ +15-20 %/semaine chez le débutant, plafonné
  const reachableContinuous = f.continuousMin * Math.pow(1.17, Math.max(0, weeks - 1));
  if (neededGrowth > 0 && reachableContinuous < raceMinEstimate * 0.95) strategy = 'runwalk';

  if (f.vdot) {
    const t = predictTime(f.vdot, distM);
    now = [t * 0.98, t * 1.04];
    const gain = projectedVdotGain(f.level, weeks);
    const tr = predictTime(f.vdot + gain, distM);
    atRace = [tr * 0.98, Math.min(t * 1.02, tr * 1.04)];
    if (strategy === 'runwalk') atRace = [atRace[0] * 1.05, atRace[1] * 1.1];
  } else if (strategy === 'runwalk' || f.level <= 2) {
    // estimation grossière : course/marche à ~7:30-8:30/km
    atRace = [(goal?.distanceKm ?? 10) * 7.5 * 60, (goal?.distanceKm ?? 10) * 8.7 * 60];
  }

  const distLabel = `${goal?.distanceKm ?? 10} km`;
  let text: string;
  if (strategy === 'runwalk') {
    text = `En ${weeks} semaines, viser de courir tout le ${distLabel} sans marcher demanderait de progresser trop vite. Objectif réaliste : terminer en alternant course et courtes marches planifiées (ex. 8 min / 1 min), en bon état.`;
  } else if (atRace) {
    text = `Estimation réaliste le jour J : entre ${fmtDuration(atRace[0])} et ${fmtDuration(atRace[1])} sur ${distLabel}, si la préparation se déroule sans interruption.`;
  } else {
    text = `Le test de départ me permettra d'estimer ton chrono sur ${distLabel}.`;
  }

  // Vérification du chrono visé
  let goalCheck: Assessment['goalCheck'] = null;
  if (goal?.targetTimeSec) {
    if (!atRace) goalCheck = { realistic: null, text: 'Je pourrai juger ton chrono cible après le test de départ.' };
    else if (goal.targetTimeSec >= atRace[0] * 0.995)
      goalCheck = { realistic: true, text: `Ton objectif de ${fmtDuration(goal.targetTimeSec)} est cohérent avec ton niveau actuel et le temps disponible.` };
    else
      goalCheck = {
        realistic: false,
        text: `Ton objectif de ${fmtDuration(goal.targetTimeSec)} me paraît trop ambitieux en ${weeks} semaines. Je te propose de viser plutôt ${fmtDuration(atRace[1])}, puis de chercher le record sur une prochaine course.`,
      };
  }

  // Recommandations
  if (needsTest) recommendations.push('Commence par le test de départ : un footing facile, sans chercher la performance.');
  recommendations.push('80 % de tes minutes doivent être faciles : tu dois pouvoir parler en courant.');
  if (strategy === 'runwalk') recommendations.push('On construit la course continue par blocs course/marche qui s’allongent chaque semaine.');
  if (availability.sessionsPerWeek === 2) recommendations.push('Avec 2 séances, la régularité compte plus que tout : évite de sauter une semaine.');
  if (availability.sessionsPerWeek === 4 && f.level <= 2) recommendations.push("4 séances, c'est beaucoup pour démarrer : une des 4 sera très légère (récupération).");
  if (f.paces) recommendations.push(`Allure facile actuelle : ${fmtPace(f.paces.easy[0])} à ${fmtPace(f.paces.easy[1])} /km.`);
  if (profile.constraints.trim()) recommendations.push('Avec une contrainte physique déclarée, signale toute douleur dans le compte rendu : le programme s’adaptera.');
  recommendations.push('Le renforcement (gainage, fessiers, mollets) réduit le risque de blessure : 15-20 min, 1 à 2 fois par semaine.');

  return {
    fitness: f,
    levelLabel: LEVEL_LABELS[f.level],
    enduranceLabel,
    enduranceScore,
    strengths,
    improvements,
    recommendations,
    needsTest,
    testReason,
    missing,
    weeksToRace,
    prediction: { now, atRace, strategy, text },
    goalCheck,
  };
}
