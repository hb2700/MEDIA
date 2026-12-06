// Préparation de course : niveau de préparation, stratégie d'allure, fiche jour J, bilan.
import type { Activity, Goal, Plan, Profile } from '../lib/types';
import { addDays, diffDays, today } from '../lib/dates';
import { clamp, fmtDuration, fmtPace } from '../lib/format';
import { estimateFitness, predictTime, vdotFromRace, type FitnessEstimate } from './fitness';

export interface Readiness {
  score: number | null; // 0-100
  label: string;
  components: { label: string; value: string; ok: boolean | null }[];
  focus: string[];
}

export function readiness(profile: Profile, goal: Goal, plan: Plan | null, activities: Activity[], ref: string = today()): Readiness {
  const f = estimateFitness(profile, activities, ref);
  const runs = activities.filter((a) => a.sport === 'run' && !a.isRace);
  const raceMin = f.vdot ? predictTime(f.vdot, goal.distanceKm * 1000) / 60 : goal.distanceKm * 7.5;
  const components: Readiness['components'] = [];
  const focus: string[] = [];

  if (!runs.length && !profile.continuousRunMin) {
    return { score: null, label: 'Pas encore de données', components: [], focus: ['Enregistre tes premières séances pour que j’évalue ta préparation.'] };
  }

  // 1. Course continue vs durée de course
  const contRatio = clamp(f.continuousMin / raceMin, 0, 1.2);
  components.push({ label: 'Course continue', value: `${f.continuousMin} min / ~${Math.round(raceMin)} min visées`, ok: contRatio >= 0.9 });
  if (contRatio < 0.9) focus.push(`Allonger la course continue jusqu’à ~${Math.round(raceMin * 0.9)} min.`);

  // 2. Plus longue sortie (28 j)
  const longest = runs.filter((a) => diffDays(ref, a.date) <= 28).reduce((m, a) => Math.max(m, a.durationSec / 60), 0);
  const longRatio = clamp(longest / raceMin, 0, 1.3);
  components.push({ label: 'Plus longue sortie (4 sem.)', value: longest ? `${Math.round(longest)} min` : '—', ok: longest ? longRatio >= 0.9 : null });
  if (longest && longRatio < 0.9) focus.push('Les sorties longues restantes sont prioritaires.');

  // 3. Assiduité (21 j)
  let adherence: number | null = null;
  if (plan) {
    const past = plan.sessions.filter((s) => s.date < ref && s.date >= addDays(ref, -21) && s.type !== 'strength' && !s.movedTo);
    if (past.length) {
      adherence = past.filter((s) => s.status === 'done').length / past.length;
      components.push({ label: 'Assiduité (3 sem.)', value: `${Math.round(adherence * 100)} %`, ok: adherence >= 0.75 });
      if (adherence < 0.75) focus.push('Régularité : mieux vaut une séance raccourcie qu’une séance sautée.');
    }
  }

  // 4. Douleurs récentes
  const recentPain = activities.filter((a) => diffDays(ref, a.date) <= 14 && a.pain && a.pain.level >= 3);
  components.push({ label: 'Douleurs (2 sem.)', value: recentPain.length ? `${recentPain.length} signalement(s)` : 'aucune', ok: recentPain.length === 0 });
  if (recentPain.length) focus.push('Douleurs signalées récemment : la santé passe avant le chrono.');

  const score = Math.round(
    100 * (0.4 * Math.min(1, contRatio) + 0.3 * Math.min(1, longest ? longRatio : contRatio * 0.8) + 0.2 * (adherence ?? 0.7) + 0.1 * (recentPain.length ? 0.3 : 1)),
  );
  const label = score >= 85 ? 'Prêt' : score >= 70 ? 'En bonne voie' : score >= 50 ? 'En construction' : 'Début de préparation';
  if (f.level >= 3 && !focus.length) focus.push('Continuer les séances au seuil et les rappels d’allure course.');
  if (!focus.length) focus.push('Continuer ainsi : régularité et séances faciles vraiment faciles.');
  return { score, label, components, focus };
}

export interface RaceStrategy {
  runWalk: { run: number; walk: number } | null;
  targetSec: number | null;
  targetPace: number | null;
  splits: { km: number; pace: number | null; cumulative: number | null; cue: string }[];
  warmup: string[];
  pacing: string[];
  hydration: string[];
  effort: string[];
  checklist: string[];
}

export function raceStrategy(profile: Profile, goal: Goal, plan: Plan | null, activities: Activity[], ref: string = today()): RaceStrategy {
  const f: FitnessEstimate = estimateFitness(profile, activities, ref);
  const predicted = f.vdot ? predictTime(f.vdot, goal.distanceKm * 1000) : null;
  // Cible : chrono visé seulement s'il est réaliste (≤ 2 % plus ambitieux que la prédiction)
  let targetSec = predicted;
  if (goal.targetTimeSec && predicted) targetSec = goal.targetTimeSec >= predicted * 0.98 ? goal.targetTimeSec : predicted;
  const raceMin = (predicted ?? goal.distanceKm * 7.5 * 60) / 60;
  const runWalk = f.continuousMin < raceMin * 0.85 || f.level <= 1 ? { run: clamp(Math.round(f.continuousMin * 0.6), 3, 10), walk: 1 } : null;
  const targetPace = targetSec ? targetSec / goal.distanceKm : null;

  const splits: RaceStrategy['splits'] = [];
  const kms = Math.ceil(goal.distanceKm);
  const plan_: { delta: number; cue: string; dist: number }[] = [];
  for (let k = 1; k <= kms; k++) {
    const frac = k / kms;
    const dist = k === kms ? goal.distanceKm - (kms - 1) : 1;
    if (k <= 2) plan_.push({ delta: 6, cue: 'Départ prudent, laisse partir les autres', dist });
    else if (frac <= 0.7) plan_.push({ delta: 0, cue: 'Allure cible, respiration contrôlée', dist });
    else if (k < kms) plan_.push({ delta: -2, cue: 'Tiens bon, relâche les épaules', dist });
    else plan_.push({ delta: -5, cue: 'Si tout va bien : accélère', dist });
  }
  // normalisation : la somme des splits redonne exactement le chrono cible
  const meanDelta = plan_.reduce((s, p) => s + p.delta * p.dist, 0) / goal.distanceKm;
  let cum = 0;
  plan_.forEach((p, i) => {
    const pace = targetPace ? targetPace + p.delta - meanDelta : null;
    if (pace) cum += pace * p.dist;
    splits.push({ km: i + 1, pace, cumulative: pace ? cum : null, cue: p.cue });
  });

  const warmup =
    f.level <= 2
      ? ['Arrive 45 min avant le départ.', '8-10 min de marche active, puis 5 min de footing très lent.', 'Mobilité : rotations de chevilles, hanches, balancés de jambes.', 'Rejoins le sas 10 min avant, reste en mouvement.']
      : ['Arrive 45-60 min avant le départ.', '10-12 min de footing très facile.', 'Gammes : montées de genoux, talons-fesses (2 × 20 m).', '3 lignes droites de 15 s à allure course.', 'Termine l’échauffement 10-15 min avant le départ, reste au chaud.'];

  const pacing: string[] = [];
  if (runWalk) {
    pacing.push(`Stratégie course/marche dès le départ : ${runWalk.run} min de course / ${runWalk.walk} min de marche active. Les pauses sont planifiées : c’est ce qui te permettra de finir fort.`);
  }
  if (targetPace) {
    pacing.push(`Allure cible : ${fmtPace(targetPace)} /km → chrono visé ≈ ${fmtDuration(targetSec)}.`);
    if (goal.targetTimeSec && predicted && goal.targetTimeSec < predicted * 0.98) pacing.push(`Ton objectif initial (${fmtDuration(goal.targetTimeSec)}) est plus rapide que ce que tes données indiquent : je te conseille ${fmtDuration(targetSec)}, plus réaliste.`);
  } else {
    pacing.push('Allure : celle de tes sorties longues au départ, au ressenti « je pourrais parler par phrases courtes ».');
  }
  pacing.push('Km 1-2 : 5 à 10 s/km PLUS LENT que l’allure cible. L’adrénaline te fera croire que c’est trop facile : c’est normal.');
  pacing.push(`Km 3-${Math.round(goal.distanceKm * 0.7)} : allure cible, régulière.`);
  pacing.push(`Derniers km : accélère seulement si tu te sens bien.`);

  const hydration = [
    'La veille : bois normalement tout au long de la journée, repas habituel riche en féculents, rien de nouveau.',
    'Le matin : petit-déjeuner habituel 2 h 30 à 3 h avant le départ.',
    '300 à 500 ml d’eau dans les 2 h précédant le départ, puis quelques gorgées 15 min avant.',
    goal.distanceKm >= 10 ? 'Ravitaillement : quelques gorgées d’eau au ravito, sans t’arrêter longtemps. Pas de gel nécessaire sur 10 km.' : 'Pas besoin de boire pendant la course sauf forte chaleur.',
    'Après : bois et mange dans l’heure qui suit.',
  ];

  const effort = [
    'Ne pars pas trop vite. C’est l’erreur n°1 sur 10 km.',
    'Découpe la course en 3 : départ prudent, milieu régulier, fin au courage.',
    'Si un point de côté arrive : ralentis, expire longuement, relâche le ventre.',
    'Coup de moins bien ? Raccourcis la foulée, relâche les épaules, concentre-toi sur le prochain km seulement.',
    runWalk ? 'Respecte les pauses marchées même si tu te sens bien au début.' : 'Reste dans ta bulle : ne cours pas l’allure des autres.',
  ];

  const checklist = [
    'Dossard + épingles, puce si fournie',
    'Chaussures déjà portées (jamais neuves)',
    'Tenue testée à l’entraînement, adaptée à la météo de janvier (couches, gants, bonnet)',
    'Montre chargée',
    'Vêtement chaud jetable ou à déposer pour l’attente',
    'Eau et une collation pour après',
  ];
  return { runWalk, targetSec, targetPace, splits, warmup, pacing, hydration, effort, checklist };
}

export interface RaceDebrief {
  vdot: number;
  predicted: number | null;
  diffSec: number | null;
  lines: string[];
  nextGoals: { name: string; distanceKm: number; type: 'time' | 'finish'; weeks: number; why: string }[];
}

export function raceDebrief(profile: Profile, goal: Goal, timeSec: number, activities: Activity[], ref: string): RaceDebrief {
  const before = estimateFitness(profile, activities.filter((a) => !a.isRace), addDays(ref, -1));
  const vdot = vdotFromRace(goal.distanceKm * 1000, timeSec);
  const predicted = before.vdot ? predictTime(before.vdot, goal.distanceKm * 1000) : null;
  const diffSec = predicted ? timeSec - predicted : null;
  const lines: string[] = [];
  lines.push(`Temps : ${fmtDuration(timeSec)} sur ${goal.distanceKm} km, soit ${fmtPace(timeSec / goal.distanceKm)} /km.`);
  if (predicted && diffSec != null) {
    if (diffSec < -30) lines.push(`C’est ${fmtDuration(-diffSec)} plus rapide que mon estimation (${fmtDuration(predicted)}) : tu as progressé plus que ce que mesuraient tes séances.`);
    else if (diffSec > 60) lines.push(`C’est ${fmtDuration(diffSec)} plus lent que mon estimation (${fmtDuration(predicted)}). Conditions, départ trop rapide ou fatigue ? Le ressenti de course nous le dira.`);
    else lines.push(`Conforme à mon estimation (${fmtDuration(predicted)}) : course bien gérée.`);
  }
  if (goal.targetTimeSec) lines.push(timeSec <= goal.targetTimeSec ? `Objectif de ${fmtDuration(goal.targetTimeSec)} atteint ✔︎` : `Objectif de ${fmtDuration(goal.targetTimeSec)} non atteint cette fois (écart ${fmtDuration(timeSec - goal.targetTimeSec)}).`);
  lines.push('Récupération : 3 à 5 jours sans séance intense, puis reprise progressive en endurance.');
  const t10 = predictTime(vdot + 1.5, 10000);
  const nextGoals: RaceDebrief['nextGoals'] = [
    { name: 'Améliorer mon 10 km', distanceKm: 10, type: 'time', weeks: 10, why: `Avec 10 semaines bien construites, viser ≈ ${fmtDuration(t10)} est réaliste.` },
    { name: 'Semi-marathon', distanceKm: 21.1, type: 'finish', weeks: 14, why: 'Préparation de 12 à 16 semaines, axée sur l’endurance et la sortie longue.' },
    { name: 'Construire mon endurance', distanceKm: 10, type: 'finish', weeks: 8, why: 'Bloc sans pression de chrono : volume progressif, plaisir et régularité.' },
  ];
  return { vdot, predicted, diffSec, lines, nextGoals };
}
