// Construction des fiches de séance détaillées (échauffement, corps, retour au calme…).
import type { Exercise, Intensity, SessionType, Step, Workout } from '../lib/types';
import { fmtPace } from '../lib/format';
import type { HrZones, LevelIndex, Paces } from './fitness';

export interface WorkoutContext {
  level: LevelIndex;
  paces: Paces | null;
  zones: HrZones | null;
  raceDistanceKm: number;
}

const DEFAULT_EASY: Record<LevelIndex, number> = { 1: 465, 2: 420, 3: 375, 4: 340, 5: 300 };

function paceFor(ctx: WorkoutContext, i: Intensity): number {
  const p = ctx.paces;
  const easy = p ? (p.easy[0] + p.easy[1]) / 2 : DEFAULT_EASY[ctx.level];
  switch (i) {
    case 'walk':
      return 600;
    case 'very_easy':
      return easy + 25;
    case 'easy':
      return easy;
    case 'steady':
      return p ? p.steady : easy * 0.92;
    case 'threshold':
      return p ? p.threshold : easy * 0.86;
    case 'interval':
      return p ? p.interval : easy * 0.8;
    case 'race':
      return p ? p.race10k : easy * 0.88;
    case 'strides':
      return p ? p.strides : easy * 0.75;
    default:
      return easy;
  }
}

function paceText(ctx: WorkoutContext, i: Intensity): string | null {
  const p = ctx.paces;
  if (!p) return null;
  switch (i) {
    case 'very_easy':
      return `plus lent que ${fmtPace(p.easy[1])} /km`;
    case 'easy':
      return `${fmtPace(p.easy[0])} – ${fmtPace(p.easy[1])} /km`;
    case 'steady':
      return `≈ ${fmtPace(p.steady)} /km`;
    case 'threshold':
      return `≈ ${fmtPace(p.threshold)} /km (±5 s)`;
    case 'interval':
      return `≈ ${fmtPace(p.interval)} /km (±5 s)`;
    case 'race':
      return `≈ ${fmtPace(p.race10k)} /km`;
    case 'strides':
      return 'rapide mais relâché, sans sprinter';
    default:
      return null;
  }
}

function hrText(ctx: WorkoutContext, i: Intensity): string | null {
  const z = ctx.zones;
  if (!z) return null;
  const sfx = z.source === 'estimated' ? ' (FC max estimée : fie-toi surtout aux sensations)' : '';
  const r = (x: [number, number]) => `${x[0]}–${x[1]} bpm${sfx}`;
  switch (i) {
    case 'very_easy':
      return `< ${z.easy[0] + 5} bpm${sfx}`;
    case 'easy':
      return r(z.easy);
    case 'steady':
      return r(z.steady);
    case 'threshold':
    case 'race':
      return r(z.threshold);
    case 'interval':
      return r(z.interval);
    default:
      return null;
  }
}

const FEEL: Record<Intensity, string> = {
  walk: 'Marche active',
  very_easy: 'Très facile — respiration calme',
  easy: 'Facile — tu peux parler en phrases complètes',
  steady: 'Modéré — conversation possible mais moins fluide',
  threshold: 'Soutenu et contrôlé — phrases courtes',
  interval: 'Rapide — quelques mots seulement',
  race: 'Allure course — soutenu mais tenable',
  strides: 'Accélération progressive, relâché',
  strength: 'Renforcement',
};

function block(ctx: WorkoutContext, label: string, sec: number, intensity: Intensity, extra?: string): Step {
  const parts: string[] = [FEEL[intensity]];
  const pt = paceText(ctx, intensity);
  if (pt) parts.push(pt);
  if (extra) parts.push(extra);
  return { kind: 'block', label, durationSec: Math.round(sec), intensity, detail: parts.join(' · ') };
}

function repeat(label: string, count: number, work: Step, recovery: Step): Step {
  return { kind: 'repeat', label, count, work, recovery };
}

function stepSeconds(s: Step): number {
  if (s.kind === 'repeat') return (s.count ?? 1) * ((s.work?.durationSec ?? 0) + (s.recovery?.durationSec ?? 0));
  return s.durationSec ?? 0;
}

function stepKm(ctx: WorkoutContext, s: Step): number {
  if (s.kind === 'repeat') return (s.count ?? 1) * (stepKm(ctx, s.work!) + stepKm(ctx, s.recovery!));
  if (!s.durationSec || !s.intensity || s.intensity === 'strength') return 0;
  return s.durationSec / paceFor(ctx, s.intensity);
}

function finalize(
  ctx: WorkoutContext,
  w: Omit<Workout, 'totalMin' | 'distanceKm' | 'paceHint' | 'hrHint'> & { mainIntensity: Intensity; noDistance?: boolean },
): Workout {
  const all = [...w.warmup, ...w.main, ...w.cooldown];
  const totalSec = all.reduce((s, x) => s + stepSeconds(x), 0) + (w.exercises ? 0 : 0);
  const km = all.reduce((s, x) => s + stepKm(ctx, x), 0);
  const { mainIntensity, noDistance, ...rest } = w;
  return {
    ...rest,
    totalMin: Math.round(totalSec / 60),
    distanceKm: noDistance ? null : Math.round(km * 10) / 10,
    paceHint: paceText(ctx, mainIntensity),
    hrHint: hrText(ctx, mainIntensity),
  };
}

const min = (m: number) => m * 60;

/** Minutes réellement courues (hors marche et étirements). */
export function runMinutes(w: Workout): number {
  const sec = (st: Step): number => {
    if (st.kind === 'repeat') return (st.count ?? 1) * (sec(st.work!) + sec(st.recovery!));
    return st.intensity && st.intensity !== 'walk' && st.intensity !== 'strength' ? st.durationSec ?? 0 : 0;
  };
  return Math.round([...w.warmup, ...w.main, ...w.cooldown].reduce((s, x) => s + sec(x), 0) / 60);
}

function standardWarmup(ctx: WorkoutContext, quality: boolean): Step[] {
  if (ctx.level <= 2) {
    return [
      block(ctx, 'Marche active', min(5), 'walk', 'grands pas, bras actifs'),
      block(ctx, 'Footing très lent', min(quality ? 8 : 3), 'very_easy'),
    ];
  }
  const steps = [block(ctx, 'Footing progressif', min(quality ? 12 : 10), 'easy', 'démarre plus lentement que ton allure facile')];
  if (quality) {
    steps.push({
      kind: 'block',
      label: 'Gammes',
      durationSec: min(2),
      intensity: 'easy',
      detail: 'montées de genoux, talons-fesses, pas chassés : 2 × 20 m chacun',
    });
    steps.push(repeat('Lignes droites', 3, block(ctx, 'Accélération', 20, 'strides'), block(ctx, 'Retour en marchant', 40, 'walk')));
  }
  return steps;
}

function standardCooldown(ctx: WorkoutContext, quality: boolean): Step[] {
  const s: Step[] = [];
  if (quality) s.push(block(ctx, 'Footing de retour au calme', min(ctx.level <= 2 ? 5 : 8), 'very_easy'));
  s.push(block(ctx, 'Marche', min(ctx.level <= 2 ? 4 : 2), 'walk', 'laisse redescendre la respiration'));
  s.push({ kind: 'block', label: 'Étirements doux', durationSec: min(5), intensity: 'walk', detail: 'mollets, quadriceps, ischios, fessiers : 30 s chacun, sans forcer' });
  return s;
}

// ─── Séances ───────────────────────────────────────────────────

export function easyRun(ctx: WorkoutContext, totalMin: number, opts: { strides?: boolean } = {}): Workout {
  const wu = [block(ctx, 'Marche puis footing très lent', min(ctx.level <= 2 ? 5 : 5), ctx.level <= 2 ? 'walk' : 'very_easy')];
  const cd = [block(ctx, 'Marche', min(3), 'walk')];
  const stridesSec = opts.strides ? 6 * 80 : 0;
  const mainMin = Math.max(10, totalMin - 8 - stridesSec / 60);
  const main: Step[] = [block(ctx, 'Course en endurance fondamentale', min(mainMin), 'easy')];
  if (opts.strides) main.push(repeat('Lignes droites', 6, block(ctx, 'Accélération progressive', 20, 'strides'), block(ctx, 'Récupération en marchant', 60, 'walk')));
  return finalize(ctx, {
    objective: opts.strides
      ? "Développer l'endurance de base et entretenir la vitesse de foulée sans fatigue."
      : "Développer l'endurance de base (cœur, capillaires, économie de course) en restant facile.",
    warmup: wu,
    main,
    cooldown: cd,
    intensityLabel: 'Endurance fondamentale',
    rpe: [3, 4],
    mainIntensity: 'easy',
    tips: [
      "Test de la parole : si tu ne peux pas dire une phrase complète, ralentis.",
      'Ralentir est toujours autorisé ; accélérer ne l’est pas aujourd’hui.',
      ...(opts.strides ? ['Les lignes droites ne sont pas des sprints : accélère sur 20 s en restant relâché.'] : []),
    ],
  });
}

export function recoveryRun(ctx: WorkoutContext, totalMin: number): Workout {
  return finalize(ctx, {
    objective: 'Faire circuler le sang et récupérer activement, sans ajouter de fatigue.',
    warmup: [block(ctx, 'Marche', min(5), 'walk')],
    main: [block(ctx, 'Footing très lent', min(Math.max(10, totalMin - 10)), 'very_easy', 'tu peux alterner avec de la marche si besoin')],
    cooldown: [block(ctx, 'Marche', min(5), 'walk')],
    intensityLabel: 'Récupération',
    rpe: [2, 3],
    mainIntensity: 'very_easy',
    tips: ['Cette séance doit te laisser plus frais qu’avant.', 'En cas de fatigue marquée, remplace-la par 30 min de marche.'],
  });
}

export function runWalk(ctx: WorkoutContext, totalMin: number, runMin: number, walkMin: number, isLong = false): Workout {
  const wu = [block(ctx, 'Marche active', min(5), 'walk', 'grands pas, bras actifs')];
  const cd = [block(ctx, 'Marche', min(5), 'walk'), { kind: 'block' as const, label: 'Étirements doux', durationSec: min(3), intensity: 'walk' as Intensity, detail: 'mollets, quadriceps, fessiers' }];
  const mainMin = Math.max(10, totalMin - 13);
  const cycle = runMin + walkMin;
  const reps = Math.max(2, Math.round(mainMin / cycle));
  const main = [
    repeat(
      `${reps} × (${fmtM(runMin)} course / ${fmtM(walkMin)} marche)`,
      reps,
      block(ctx, 'Course facile', min(runMin), 'easy'),
      block(ctx, 'Marche active', min(walkMin), 'walk', 'ne t’arrête pas, marche vite'),
    ),
  ];
  return finalize(ctx, {
    objective: isLong
      ? 'Allonger le temps passé debout en mouvement : la base de ton endurance pour le jour J.'
      : 'Construire la capacité à courir en continu, bloc après bloc, sans te mettre dans le rouge.',
    warmup: wu,
    main,
    cooldown: cd,
    intensityLabel: isLong ? 'Sortie longue course/marche' : 'Course/marche',
    rpe: [3, 5],
    mainIntensity: 'easy',
    tips: [
      'Les pauses marchées font partie de l’entraînement : ce n’est pas un échec.',
      'Si un bloc de course est trop dur, raccourcis-le plutôt que d’accélérer la marche.',
      'Respiration : tu dois pouvoir parler pendant les blocs de course.',
    ],
  });
}

function fmtM(m: number): string {
  if (m < 1) return `${Math.round(m * 60)} s`;
  const whole = Math.floor(m);
  const sec = Math.round((m - whole) * 60);
  return sec ? `${whole} min ${sec}` : `${whole} min`;
}

export function longRun(ctx: WorkoutContext, totalMin: number, opts: { steadyFinishMin?: number } = {}): Workout {
  const finish = opts.steadyFinishMin ?? 0;
  const main: Step[] = [block(ctx, 'Course longue en endurance', min(Math.max(15, totalMin - 8 - finish)), 'easy', 'régulier du début à la fin')];
  if (finish) main.push(block(ctx, 'Fin légèrement plus soutenue', min(finish), 'steady', 'seulement si tout va bien'));
  return finalize(ctx, {
    objective: 'Développer l’endurance et habituer le corps à durer. C’est la séance clé de ta préparation.',
    warmup: [block(ctx, 'Footing très lent', min(5), 'very_easy')],
    main,
    cooldown: [block(ctx, 'Marche', min(3), 'walk'), { kind: 'block', label: 'Étirements doux', durationSec: min(5), intensity: 'walk', detail: 'mollets, quadriceps, ischios, fessiers' }],
    intensityLabel: 'Sortie longue',
    rpe: [4, 5],
    mainIntensity: 'easy',
    tips: [
      'Pars plus lentement que tu ne le penses : la fin doit rester confortable.',
      totalMin >= 60 ? 'Au-delà d’1 h : emporte de l’eau, bois quelques gorgées toutes les 15-20 min.' : 'Bois un verre d’eau avant de partir.',
      'Une courte pause marchée de 30 s pour boire est autorisée.',
    ],
  });
}

export function intervals(ctx: WorkoutContext, reps: number, workSec: number, recSec: number, intensity: 'interval' | 'race' = 'interval'): Workout {
  const label = `${reps} × ${fmtM(workSec / 60)} ${intensity === 'race' ? 'allure course' : 'rapide'} / ${fmtM(recSec / 60)} récupération`;
  return finalize(ctx, {
    objective:
      intensity === 'race'
        ? 'Mémoriser ton allure de course et apprendre à la tenir de façon économique.'
        : 'Développer ta vitesse et ta VMA de façon contrôlée : le cœur apprend à travailler plus haut.',
    warmup: standardWarmup(ctx, true),
    main: [
      repeat(
        label,
        reps,
        block(ctx, intensity === 'race' ? 'Effort à allure course' : 'Effort rapide', workSec, intensity),
        block(ctx, 'Récupération en trottinant', recSec, recSec >= 90 ? 'very_easy' : 'walk', recSec >= 90 ? 'trot très lent (ou marche si besoin)' : 'marche ou trot très lent'),
      ),
    ],
    cooldown: standardCooldown(ctx, true),
    intensityLabel: intensity === 'race' ? 'Fractionné allure course' : 'Fractionné',
    rpe: intensity === 'race' ? [6, 7] : [7, 8],
    mainIntensity: intensity,
    tips: [
      'La dernière répétition doit être aussi rapide que la première, pas plus.',
      'Si tu ne tiens plus l’allure, arrête la série : une répétition de moins vaut mieux qu’une blessure.',
      'Récupération : ne reste pas immobile, trottine ou marche.',
    ],
  });
}

export function tempo(ctx: WorkoutContext, blocks: number, blockMin: number, recMin: number): Workout {
  const main: Step[] =
    blocks === 1
      ? [block(ctx, `${blockMin} min allure seuil`, min(blockMin), 'threshold')]
      : [
          repeat(
            `${blocks} × ${blockMin} min allure seuil / ${fmtM(recMin)} récupération`,
            blocks,
            block(ctx, 'Allure seuil', min(blockMin), 'threshold'),
            block(ctx, 'Récupération en trottinant', min(recMin), 'very_easy'),
          ),
        ];
  return finalize(ctx, {
    objective: 'Repousser le seuil : l’allure à laquelle tu peux courir longtemps sans t’asphyxier. Clé pour le 10 km.',
    warmup: standardWarmup(ctx, true),
    main,
    cooldown: standardCooldown(ctx, true),
    intensityLabel: 'Allure seuil (tempo)',
    rpe: [6, 7],
    mainIntensity: 'threshold',
    tips: [
      '« Confortablement difficile » : tu pourrais tenir ce rythme environ 1 h en compétition.',
      'Régularité avant tout : ne pars pas trop vite sur le premier bloc.',
    ],
  });
}

export function fartlek(ctx: WorkoutContext, reps: number, workSec: number, recSec: number): Workout {
  return finalize(ctx, {
    objective: 'Découvrir les changements de rythme en douceur, au ressenti, sans pression chronométrique.',
    warmup: standardWarmup(ctx, ctx.level >= 3),
    main: [
      repeat(
        `${reps} × ${fmtM(workSec / 60)} un peu plus vite / ${fmtM(recSec / 60)} facile`,
        reps,
        block(ctx, 'Un peu plus vite', workSec, 'steady', 'respiration plus marquée mais contrôlée'),
        block(ctx, 'Course facile', recSec, 'easy'),
      ),
    ],
    cooldown: standardCooldown(ctx, true),
    intensityLabel: 'Fartlek (jeu d’allures)',
    rpe: [5, 6],
    mainIntensity: 'steady',
    tips: ['Pas de chrono : accélère juste assez pour sentir la différence.', 'Garde une foulée relâchée et des épaules basses.'],
  });
}

export function startTest(ctx: WorkoutContext): Workout {
  const beginner = ctx.level <= 2;
  return finalize(ctx, {
    objective:
      'Calibrer ton niveau sans effort maximal : je mesure ce que tu fais à allure confortable pour fixer tes allures et doser les premières semaines.',
    warmup: [block(ctx, 'Marche active', min(5), 'walk'), block(ctx, 'Footing très lent', min(5), 'very_easy')],
    main: beginner
      ? [
          block(
            ctx,
            '20 min en course facile',
            min(20),
            'easy',
            'si tu dois marcher, marche 1 min puis repars ; note combien de fois tu as marché',
          ),
        ]
      : [block(ctx, '20 min en course régulière', min(20), 'easy', 'allure « conversation », la plus régulière possible')],
    cooldown: [block(ctx, 'Marche', min(5), 'walk')],
    intensityLabel: 'Test de départ (non maximal)',
    rpe: [3, 5],
    mainIntensity: 'easy',
    tips: [
      'Ce n’est PAS un test de vitesse : reste à une allure où tu peux parler.',
      'Note la distance parcourue pendant les 20 min (montre, appli ou parcours connu).',
      'Dans le compte rendu : indique si tu as dû marcher et ton ressenti (1-10).',
    ],
  });
}

export function shakeout(ctx: WorkoutContext, totalMin: number): Workout {
  return finalize(ctx, {
    objective: 'Garder les jambes vives à l’approche de la course, sans aucune fatigue.',
    warmup: [block(ctx, 'Footing très lent', min(5), 'very_easy')],
    main: [
      block(ctx, 'Footing facile', min(Math.max(8, totalMin - 12)), 'easy'),
      repeat('Accélérations', 4, block(ctx, 'Allure course', 30, 'race'), block(ctx, 'Récupération en marchant', 60, 'walk')),
    ],
    cooldown: [block(ctx, 'Marche', min(3), 'walk')],
    intensityLabel: 'Activation pré-course',
    rpe: [3, 4],
    mainIntensity: 'easy',
    tips: ['On ne gagne plus rien en forme cette semaine, on peut seulement perdre de la fraîcheur.', 'Couche-toi tôt les 2 nuits précédant la course.'],
  });
}

export function raceDay(ctx: WorkoutContext, distanceKm: number, targetPace: number | null, runwalk: { run: number; walk: number } | null): Workout {
  const wu: Step[] =
    ctx.level <= 2
      ? [block(ctx, 'Marche active', min(8), 'walk'), block(ctx, 'Footing très lent', min(5), 'very_easy')]
      : [
          block(ctx, 'Footing très facile', min(10), 'very_easy'),
          { kind: 'block', label: 'Gammes', durationSec: min(3), intensity: 'easy', detail: 'montées de genoux, talons-fesses, 2 × 20 m' },
          repeat('Lignes droites', 3, block(ctx, 'Accélération', 15, 'race'), block(ctx, 'Retour en marchant', 45, 'walk')),
        ];
  const raceSec = targetPace ? targetPace * distanceKm : distanceKm * paceFor(ctx, 'race');
  // (la distance affichée est celle de la course, hors échauffement)
  const main: Step[] = [
    {
      kind: 'block',
      label: `Course : ${distanceKm} km`,
      durationSec: Math.round(raceSec),
      intensity: 'race',
      detail: runwalk
        ? `Stratégie course/marche : ${fmtM(runwalk.run)} course / ${fmtM(runwalk.walk)} marche dès le départ`
        : targetPace
          ? `Allure cible ≈ ${fmtPace(targetPace)} /km, départ 5-10 s/km plus lent`
          : 'Allure régulière, départ prudent',
    },
  ];
  const w = finalize(ctx, {
    objective: 'Le jour J ! Tout le travail est fait : place à une course intelligente.',
    warmup: wu,
    main,
    cooldown: [block(ctx, 'Marche', min(10), 'walk', 'puis boire et manger')],
    intensityLabel: 'Course',
    rpe: [7, 9],
    mainIntensity: 'race',
    tips: ['Ne pars pas trop vite : les 2 premiers km doivent te sembler faciles.', 'Consulte la fiche « Jour de course » pour la stratégie complète.'],
  });
  return { ...w, distanceKm: distanceKm };
}

// ─── Renforcement ──────────────────────────────────────────────

export function strength(level: LevelIndex, weekIndex: number): Workout {
  const sets = weekIndex < 2 ? 2 : 3;
  const holdBase = level <= 2 ? 20 : 30;
  const hold = holdBase + Math.min(weekIndex, 4) * 5;
  const ex: Exercise[] = [
    { name: 'Squat au poids du corps', dose: `${sets} × ${level <= 2 ? 10 : 15}`, cue: 'genoux dans l’axe des pieds, dos droit, descendre lentement' },
    { name: 'Fentes alternées', dose: `${sets} × ${level <= 2 ? 6 : 10} par jambe`, cue: 'buste vertical, genou avant au-dessus de la cheville' },
    { name: 'Pont fessier', dose: `${sets} × 12`, cue: 'serrer les fessiers en haut 2 s, ne pas cambrer' },
    { name: 'Gainage ventral (planche)', dose: `${sets} × ${hold} s`, cue: 'corps aligné, nombril rentré, respirer' },
    { name: 'Gainage latéral', dose: `${sets} × ${Math.max(15, hold - 10)} s par côté`, cue: 'hanches hautes, sur les genoux si trop dur' },
    { name: 'Montées sur pointes (mollets)', dose: `${sets} × 15`, cue: 'monter vite, descendre lentement (3 s) ; sur une marche si facile' },
    { name: 'Équilibre sur une jambe', dose: `${sets} × 30 s par jambe`, cue: 'genou légèrement fléchi ; yeux fermés pour progresser (chevilles)' },
    { name: 'Clamshell (coquillage)', dose: `${sets} × 12 par côté`, cue: 'allongé sur le côté, ouvrir le genou sans bouger le bassin' },
  ];
  const totalMin = Math.round(5 + ex.length * sets * 0.85 + 3);
  return {
    objective: 'Renforcer gainage, fessiers, mollets et chevilles pour mieux encaisser les chocs et limiter les blessures.',
    warmup: [{ kind: 'block', label: 'Échauffement articulaire', durationSec: 300, intensity: 'walk', detail: 'rotations chevilles, genoux, hanches, épaules + 1 min de montées de genoux sur place' }],
    main: [],
    exercises: ex,
    cooldown: [{ kind: 'block', label: 'Étirements doux', durationSec: 180, intensity: 'walk', detail: 'fessiers, mollets, quadriceps' }],
    totalMin,
    distanceKm: null,
    intensityLabel: 'Renforcement musculaire',
    rpe: [4, 6],
    paceHint: null,
    hrHint: null,
    tips: ['Aucun matériel nécessaire : un tapis ou une serviette suffit.', '45 s de repos entre les séries.', 'La qualité du mouvement prime sur le nombre de répétitions.'],
  };
}

export const SESSION_LABEL: Record<SessionType, string> = {
  easy: 'Endurance fondamentale',
  recovery: 'Récupération',
  long: 'Sortie longue',
  intervals: 'Fractionné',
  tempo: 'Allure seuil',
  fartlek: 'Fartlek',
  runwalk: 'Course / marche',
  strength: 'Renforcement',
  test: 'Test de départ',
  shakeout: 'Activation',
  race: 'Course',
};

export const EXPECTED_RPE: Record<SessionType, [number, number]> = {
  easy: [3, 4],
  recovery: [2, 3],
  long: [4, 5],
  intervals: [7, 8],
  tempo: [6, 7],
  fartlek: [5, 6],
  runwalk: [3, 5],
  strength: [4, 6],
  test: [3, 5],
  shakeout: [3, 4],
  race: [7, 10],
};

export const HARD_TYPES: SessionType[] = ['intervals', 'tempo', 'long', 'race', 'fartlek'];
export const isHard = (t: SessionType) => HARD_TYPES.includes(t);
export const isRunType = (t: SessionType) => t !== 'strength';
