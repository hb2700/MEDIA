// Coach conversationnel local : répond à partir des données réelles (profil, programme, historique).
// Fonctionne hors connexion et sans API payante. Les règles de sécurité passent toujours en premier.
import type { AppData, ChatAction, PlannedSession } from '../lib/types';
import { addDays, diffDays, fmtRelativeDay, today } from '../lib/dates';
import { fmtDuration, fmtKm, fmtMin, fmtPace, normalizeText } from '../lib/format';
import { estimateFitness, predictTime } from './fitness';
import { loadStatus, weeklySummaries } from './load';
import { readiness } from './race';
import { detectRedFlags, PAIN_ADVICE, URGENT_MESSAGE } from './safety';
import { EXPECTED_RPE, isHard, SESSION_LABEL } from './workouts';

export interface CoachReply {
  text: string;
  actions?: ChatAction[];
  intent: string;
}

type Intent =
  | 'urgent'
  | 'pain'
  | 'tired'
  | 'replace'
  | 'struggled'
  | 'progress'
  | 'pace'
  | 'distance'
  | 'missed'
  | 'race'
  | 'nutrition'
  | 'next'
  | 'why'
  | 'greeting'
  | 'unknown';

const RULES: [Intent, RegExp][] = [
  ['tired', /fatigu|creve|epuise|naze|mal dormi|pas en forme|dois.je courir|est.ce que je cours|courir aujourd hui|lessive|sans energie|malade|rhume|fievre/],
  ['replace', /remplac|changer (ma|la|de) seance|a la place|echanger|decaler|deplacer|velo|natation|nager|piscine|elliptique|autre sport/],
  ['struggled', /du mal|difficile|dur |trop dur|pas reussi|pas pu (finir|terminer)|abandonne|arrete en cours|galere|n ai pas tenu|pas tenu/],
  ['missed', /rate|manque|loupe|saute|pas pu (courir|faire)|pas eu le temps/],
  ['progress', /progress|progres|ameliore|evolution|suffisamment|en avance|en retard|ca avance/],
  ['pace', /allure|plus vite|accelerer|vitesse|rythme|augmenter (mon|l)|chrono/],
  ['distance', /combien de (km|kilometres)|quelle distance|distance (max|maximale|avant)|capable de courir|courir combien|sortie longue/],
  ['race', /course|jour j|strategie|depart|dossard|competition|10 ?km/],
  ['nutrition', /manger|boire|hydrat|nutrition|gel|petit.dej|repas|alimentation|eau/],
  ['why', /pourquoi|explique|c est quoi|a quoi sert|interet/],
  ['next', /prochaine|demain|aujourd hui|cette semaine|programme|quoi faire|seance du jour/],
  ['greeting', /^(salut|bonjour|hello|coucou|hey|yo)\b/],
];

export function detectIntent(text: string): Intent {
  const flag = detectRedFlags(text);
  if (flag?.urgent) return 'urgent';
  if (flag) return 'pain';
  const t = normalizeText(text) + ' ';
  for (const [intent, re] of RULES) if (re.test(t)) return intent;
  return 'unknown';
}

function nextSession(d: AppData, ref: string): PlannedSession | null {
  return d.plan?.sessions.filter((s) => s.date >= ref && s.status === 'todo').sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

function sessLine(s: PlannedSession): string {
  return `${fmtRelativeDay(s.date)} : ${s.title} (${fmtMin(s.workout.totalMin)}${s.workout.distanceKm ? `, ~${fmtKm(s.workout.distanceKm)} km` : ''})`;
}

export function localCoachReply(message: string, d: AppData, ref: string = today()): CoachReply {
  const intent = detectIntent(message);
  const goal = d.goals.find((g) => g.status === 'active') ?? null;
  const profile = d.profile;
  const f = profile ? estimateFitness(profile, d.activities, ref) : null;
  const next = nextSession(d, ref);
  const todays = d.plan?.sessions.find((s) => s.date === ref && s.status === 'todo') ?? null;
  const runs = d.activities.filter((a) => a.sport === 'run').sort((a, b) => b.date.localeCompare(a.date));
  const last = runs[0] ?? null;
  const load = loadStatus(d.activities, ref);
  const daysToRace = goal ? diffDays(goal.raceDate, ref) : null;

  switch (intent) {
    case 'urgent':
      return { intent, text: URGENT_MESSAGE, actions: [{ type: 'report_pain', label: 'Mettre l’entraînement en pause' }] };

    case 'pain': {
      const lines = ['Merci de me le signaler. Tant qu’une douleur est présente, je ne te recommande pas d’effort de course.', '', PAIN_ADVICE];
      if (d.coach.alert) lines.push('', `Une alerte douleur est déjà active depuis le ${d.coach.alert.since.slice(0, 10)} : les séances de course sont suspendues. Quand la douleur a disparu (ou après avis médical), lève l’alerte depuis l’accueil.`);
      return { intent, text: lines.join('\n'), actions: d.coach.alert ? [] : [{ type: 'report_pain', label: 'Signaler une douleur et suspendre la course' }] };
    }

    case 'tired': {
      const recent = d.activities.filter((a) => a.fatigue != null && diffDays(ref, a.date) <= 7);
      const avgFat = recent.length ? recent.reduce((s, a) => s + a.fatigue!, 0) / recent.length : null;
      const ill = /malade|fievre|rhume|grippe/.test(normalizeText(message));
      const lines: string[] = [];
      if (ill) {
        lines.push('Si tu as de la fièvre ou des symptômes sous le cou (toux grasse, courbatures générales) : pas de course. Avec un simple rhume sans fièvre, un footing très facile est possible, mais le repos n’est jamais une erreur.');
      }
      if (!todays) {
        lines.push(next ? `Tu n’as pas de séance prévue aujourd’hui. Prochaine séance : ${sessLine(next)}. Profite de la journée pour récupérer.` : 'Aucune séance prévue aujourd’hui : repos !');
        return { intent, text: lines.join('\n') };
      }
      const hard = isHard(todays.type);
      lines.push(`Aujourd’hui : ${todays.title} (${fmtMin(todays.workout.totalMin)}).`);
      if (avgFat != null) lines.push(`Ta fatigue déclarée cette semaine : ${avgFat.toFixed(1)}/10 en moyenne.`);
      if (load.level === 'high' || load.level === 'very_high') lines.push(`Ta charge récente est élevée (${load.label.toLowerCase()}).`);
      lines.push('');
      lines.push('Petit test : après 10 min d’échauffement très lent, si les jambes restent lourdes et le souffle court, rentre. Ce sera une séance de récupération, pas un échec.');
      if ((avgFat != null && avgFat >= 7) || load.level === 'very_high' || ill) {
        lines.push('Vu tes données, je te conseille plutôt le repos aujourd’hui. Une séance ratée par fatigue coûte plus cher qu’une séance sautée.');
      } else if (hard) {
        lines.push('C’est une séance exigeante : je te propose de la transformer en endurance facile courte. La séance de qualité ne sera pas rattrapée pour éviter d’accumuler.');
      } else {
        lines.push('C’est une séance facile : elle peut même t’aider à te sentir mieux, à condition de rester vraiment lent.');
      }
      const actions: ChatAction[] = [];
      if (hard) actions.push({ type: 'easy', label: 'Transformer en séance facile', sessionId: todays.id });
      actions.push({ type: 'rest', label: 'Prendre un jour de repos', sessionId: todays.id });
      return { intent, text: lines.join('\n'), actions };
    }

    case 'replace': {
      const s = /demain/.test(normalizeText(message)) ? d.plan?.sessions.find((x) => x.date === addDays(ref, 1) && x.status === 'todo') ?? next : todays ?? next;
      if (!s) return { intent, text: 'Je ne vois pas de séance à venir dans ton programme.' };
      const lines = [`Séance concernée : ${sessLine(s)}.`];
      const alt = /velo|natation|nager|piscine|elliptique/.test(normalizeText(message));
      if (alt) {
        lines.push(`Oui, ponctuellement. Équivalence approximative : ${Math.round(s.workout.totalMin * 1.3)} min de vélo ou ${Math.round(s.workout.totalMin)} min d’elliptique à effort comparable (${EXPECTED_RPE[s.type][0]}-${EXPECTED_RPE[s.type][1]}/10). Ça entretient le cardio, mais pas l’adaptation des tendons à la course : ne le fais pas plus d’une fois par semaine.`);
      }
      if (s.type === 'long') lines.push('La sortie longue est la séance la plus importante de ta préparation. Si tu dois la remplacer, déplace-la plutôt à un autre jour (au moins 48 h après une séance difficile).');
      else if (isHard(s.type)) lines.push('Tu peux la remplacer par une endurance facile si tu manques de fraîcheur. Ne la remplace pas par une autre séance difficile.');
      else lines.push('C’est une séance facile : la remplacer par de la marche rapide, du vélo ou simplement la décaler n’a pas de conséquence.');
      lines.push('Tu peux déplacer n’importe quelle séance depuis l’onglet Programme : je te préviens si ça crée deux séances dures consécutives.');
      const actions: ChatAction[] = [{ type: 'open', label: 'Voir la séance', route: `#/session/${s.id}` }];
      if (isHard(s.type)) actions.push({ type: 'easy', label: 'Remplacer par une séance facile', sessionId: s.id });
      actions.push({ type: 'postpone', label: 'Reporter et réorganiser', sessionId: s.id });
      return { intent, text: lines.join('\n'), actions };
    }

    case 'struggled': {
      if (!last) return { intent, text: 'Je n’ai pas encore de séance enregistrée. Fais ton compte rendu après la séance (ressenti, fatigue) et je pourrai t’aider précisément.' };
      const planned = d.plan?.sessions.find((s) => s.activityId === last.id) ?? null;
      const exp = planned ? EXPECTED_RPE[planned.type] : null;
      const lines = [`Ta dernière séance (${fmtRelativeDay(last.date)}) : ${fmtDuration(last.durationSec, { short: true })}${last.distanceKm ? `, ${fmtKm(last.distanceKm)} km` : ''}${last.rpe != null ? `, effort ${last.rpe}/10` : ''}${exp ? ` (attendu ${exp[0]}-${exp[1]})` : ''}.`];
      const causes: string[] = [];
      if (last.distanceKm && f?.paces) {
        const p = last.durationSec / last.distanceKm;
        if (planned && (planned.type === 'easy' || planned.type === 'long') && p < f.paces.easy[0] - 5) causes.push(`allure trop rapide pour une séance facile (${fmtPace(p)} /km alors que ta zone facile est ${fmtPace(f.paces.easy[0])}–${fmtPace(f.paces.easy[1])})`);
      }
      if (last.fatigue != null && last.fatigue >= 7) causes.push(`fatigue élevée au départ (${last.fatigue}/10)`);
      if (load.level === 'high' || load.level === 'very_high') causes.push('charge des 7 derniers jours en forte hausse');
      if (causes.length) lines.push(`Causes probables d’après tes données : ${causes.join(' ; ')}.`);
      else lines.push('Je ne vois pas de cause évidente dans tes données : sommeil, stress, alimentation, chaleur ou simple mauvais jour jouent aussi. Une séance difficile isolée n’est pas inquiétante.');
      const dec = d.coach.decisions[0];
      if (dec) lines.push(`Ce que j’ai ajusté : ${dec.message}`);
      lines.push('Si ça se répète sur 2-3 séances, je réduis davantage la charge. N’hésite pas à raccourcir une séance plutôt qu’à forcer.');
      return { intent, text: lines.join('\n') };
    }

    case 'progress': {
      const weeks = weeklySummaries(d.activities, d.plan, 6, ref).filter((w) => w.runMin > 0);
      if (runs.length < 3 || weeks.length < 2) {
        return { intent, text: `Je n’ai pas encore assez de données pour juger ta progression (${runs.length} sortie(s) enregistrée(s)). Il me faut au moins 2 semaines de séances avec ressenti. Je préfère te le dire plutôt que d’inventer une tendance.` };
      }
      const first = weeks[0];
      const lastW = weeks[weeks.length - 1];
      const lines: string[] = [];
      lines.push(`Volume : ${fmtMin(first.runMin)} la semaine du ${first.start.slice(5).split('-').reverse().join('/')} → ${fmtMin(lastW.runMin)} la plus récente.`);
      lines.push(`Plus longue sortie : ${fmtMin(Math.max(...weeks.map((w) => w.longestMin)))}.`);
      const paced = weeks.filter((w) => w.avgEasyPace);
      if (paced.length >= 2) {
        const p0 = paced[0].avgEasyPace!;
        const p1 = paced[paced.length - 1].avgEasyPace!;
        lines.push(`Allure moyenne des sorties faciles : ${fmtPace(p0)} → ${fmtPace(p1)} /km${p0 - p1 > 5 ? ' (plus rapide pour un effort facile : bon signe)' : p1 - p0 > 5 ? ' (plus lente : fatigue ou meilleur respect de l’allure facile)' : ' (stable)'}.`);
      }
      if (goal && profile) {
        const r = readiness(profile, goal, d.plan, d.activities, ref);
        if (r.score != null) lines.push(`Niveau de préparation pour ${goal.name} : ${r.score}/100 (${r.label.toLowerCase()}).`);
      }
      const plannedPast = d.plan?.sessions.filter((s) => s.date < ref && s.type !== 'strength' && !s.movedTo) ?? [];
      if (plannedPast.length) {
        const rate = plannedPast.filter((s) => s.status === 'done').length / plannedPast.length;
        lines.push(`Assiduité : ${Math.round(rate * 100)} % des séances prévues réalisées.`);
        lines.push(rate >= 0.8 ? 'Tu es régulier : c’est le facteur n°1 de progression.' : 'Honnêtement, la régularité est ton principal levier : plusieurs séances ont été manquées.');
      }
      lines.push('Sur quelques semaines, le progrès se voit surtout dans l’aisance (même allure pour moins d’effort), pas encore dans le chrono.');
      return { intent, text: lines.join('\n') };
    }

    case 'pace': {
      if (!f) return { intent, text: 'Complète d’abord ton profil.' };
      const lines: string[] = [];
      const easyRuns = runs.filter((a) => a.rpe != null && a.distanceKm).slice(0, 5);
      const highEasy = easyRuns.filter((a) => a.rpe! >= 6).length;
      if (f.paces) lines.push(`Tes allures actuelles : facile ${fmtPace(f.paces.easy[0])}–${fmtPace(f.paces.easy[1])}, seuil ≈ ${fmtPace(f.paces.threshold)}, 10 km ≈ ${fmtPace(f.paces.race10k)} /km.`);
      if (highEasy >= 2) {
        lines.push('Non, pas maintenant : plusieurs de tes sorties récentes ont été ressenties à 6/10 ou plus. Tes séances faciles doivent d’abord redevenir faciles.');
      } else if (f.level <= 2) {
        lines.push('Pas encore : ta priorité est d’allonger la course continue. La vitesse viendra presque seule quand l’endurance sera là. Accélérer maintenant augmente surtout le risque de blessure.');
      } else {
        lines.push('Oui, mais au bon endroit : la vitesse se travaille dans les séances de qualité (fractionné, seuil), que je fais progresser si tu les réussis. Les sorties faciles et longues restent lentes : c’est ce qui te permet de bien réussir les séances rapides.');
        lines.push('Si une séance de qualité te paraît facile (effort ≤ 6/10 et dernière répétition aisée), dis-le dans le compte rendu : je monterai la difficulté.');
      }
      if (goal?.targetTimeSec && f.vdot) {
        const pred = predictTime(f.vdot, goal.distanceKm * 1000);
        lines.push(`Ton chrono visé (${fmtDuration(goal.targetTimeSec)}) vs estimation actuelle (${fmtDuration(pred)}) : ${goal.targetTimeSec >= pred * 0.98 ? 'cohérent.' : 'encore ambitieux, ne cherche pas à le forcer à l’entraînement.'}`);
      }
      return { intent, text: lines.join('\n') };
    }

    case 'distance': {
      if (!goal || !d.plan) return { intent, text: 'Définis ton objectif pour que je calcule tes repères de distance.' };
      const longs = d.plan.sessions.filter((s) => s.type === 'long');
      const peak = longs.reduce<PlannedSession | null>((m, s) => (!m || s.workout.totalMin > m.workout.totalMin ? s : m), null);
      const upcoming = longs.filter((s) => s.date >= ref && s.status === 'todo');
      const lines = [];
      lines.push(`Pour un ${goal.distanceKm} km, pas besoin de courir la distance complète à l’entraînement. Le repère : être capable de courir environ ${f?.vdot ? fmtMin(predictTime(f.vdot, goal.distanceKm * 1000) / 60) : 'la durée de la course'} en endurance facile, 2-3 semaines avant la course.`);
      if (peak) lines.push(`Ta plus longue sortie prévue : ${fmtMin(peak.workout.totalMin)} (~${fmtKm(peak.workout.distanceKm ?? 0)} km), ${fmtRelativeDay(peak.date).toLowerCase()}.`);
      if (upcoming.length) lines.push(`Sorties longues restantes : ${upcoming.map((s) => `${fmtMin(s.workout.totalMin)}`).join(', ')}.`);
      lines.push('La dernière semaine, on réduit volontairement : arriver frais vaut plus qu’un dernier long.');
      return { intent, text: lines.join('\n'), actions: [{ type: 'open', label: 'Voir la préparation course', route: '#/race' }] };
    }

    case 'missed': {
      const missed = d.plan?.sessions.filter((s) => (s.status === 'missed' || s.status === 'skipped') && diffDays(ref, s.date) <= 7) ?? [];
      const lines = [];
      if (missed.length) lines.push(`Séance(s) manquée(s) récemment : ${missed.map((s) => `${s.title} (${s.date.slice(8)}/${s.date.slice(5, 7)})`).join(', ')}.`);
      lines.push('Règle d’or : on ne rattrape pas en cumulant. Si une séance clé (sortie longue, fractionné) peut être replacée sans enchaîner deux séances dures, je la replace ; sinon on la saute et je recalcule la suite à partir de ce que tu as réellement fait.');
      const reschedules = d.coach.decisions.filter((x) => x.kind === 'reschedule').slice(0, 2);
      if (reschedules.length) lines.push(`Dernières réorganisations : ${reschedules.map((r) => r.message).join(' / ')}`);
      return { intent, text: lines.join('\n') };
    }

    case 'race': {
      if (!goal) return { intent, text: 'Aucun objectif de course actif.' };
      const lines = [`${goal.name} : ${daysToRace != null && daysToRace >= 0 ? `dans ${daysToRace} jours` : 'date passée'}.`];
      if (f?.vdot) lines.push(`Estimation actuelle : ${fmtDuration(predictTime(f.vdot, goal.distanceKm * 1000))} (${fmtPace(predictTime(f.vdot, goal.distanceKm * 1000) / goal.distanceKm)} /km).`);
      lines.push('Clés du jour J : départ prudent (5-10 s/km plus lent les 2 premiers km), allure régulière, accélération seulement dans les 2 derniers km.');
      lines.push('Toute la stratégie (échauffement, allures km par km, hydratation, check-list) est dans la fiche « Jour de course ».');
      return { intent, text: lines.join('\n'), actions: [{ type: 'open', label: 'Fiche jour de course', route: '#/race' }] };
    }

    case 'nutrition':
      return {
        intent,
        text: [
          'Au quotidien : alimentation variée, féculents aux repas avant les séances longues, et hydratation régulière dans la journée.',
          'Avant une séance : repas léger 2-3 h avant, ou petite collation (banane) 1 h avant.',
          'Pendant : rien de nécessaire en dessous d’1 h ; au-delà, quelques gorgées d’eau toutes les 15-20 min.',
          'Après : eau + un en-cas avec glucides et protéines dans l’heure (yaourt, fruit, pain).',
          'Le jour de course : rien de nouveau. Petit-déjeuner habituel 2 h 30-3 h avant.',
          'Je ne remplace pas un diététicien : pour un besoin spécifique (poids, digestion, régime), demande un avis professionnel.',
        ].join('\n'),
      };

    case 'why': {
      const dec = d.coach.decisions[0];
      const lines = [
        'Ma logique repose sur quelques règles :',
        '• 80 % du temps en facile : c’est ce qui développe l’endurance sans fatigue excessive.',
        '• Volume en hausse de 8 à 10 % maximum par semaine, sortie longue +5 à +10 min maximum.',
        '• Jamais deux séances difficiles consécutives.',
        '• Semaine allégée avant la course pour arriver frais.',
        '• Après chaque séance, j’ajuste selon ton ressenti, ta fatigue, tes douleurs et ta charge des 4 dernières semaines.',
      ];
      if (dec) lines.push('', `Dernière décision : ${dec.message}`);
      return { intent, text: lines.join('\n') };
    }

    case 'next':
    case 'greeting': {
      if (!d.plan || !next) return { intent, text: 'Bonjour ! Ton programme n’est pas encore généré : termine ton profil pour commencer.' };
      const lines = [intent === 'greeting' ? `Salut${profile?.firstName ? ' ' + profile.firstName : ''} !` : ''];
      lines.push(`Prochaine séance — ${sessLine(next)}.`);
      lines.push(`Objectif : ${next.workout.objective}`);
      if (d.coach.alert) lines.push('⚠️ Alerte douleur active : pas de course tant qu’elle n’est pas levée.');
      if (daysToRace != null && daysToRace >= 0) lines.push(`Course dans ${daysToRace} jours.`);
      return { intent, text: lines.filter(Boolean).join('\n'), actions: [{ type: 'open', label: 'Voir ma séance', route: `#/session/${next.id}` }] };
    }

    default:
      return {
        intent,
        text: [
          'Je peux t’aider sur :',
          '• « Je suis fatigué, dois-je courir ? »',
          '• « Est-ce que je peux remplacer ma séance de demain ? »',
          '• « J’ai eu du mal à finir ma dernière séance »',
          '• « Est-ce que je progresse ? »',
          '• « Puis-je augmenter mon allure ? »',
          '• « Combien de km dois-je courir avant la course ? »',
          '• Douleurs, séances manquées, stratégie de course, alimentation.',
          next ? `\nEn attendant : ${sessLine(next)}.` : '',
        ].join('\n'),
      };
  }
}

/** Contexte compact envoyé au coach IA (côté serveur) : uniquement ce qui est utile. */
export function buildAiContext(d: AppData, ref: string = today()): string {
  const goal = d.goals.find((g) => g.status === 'active');
  const p = d.profile;
  const f = p ? estimateFitness(p, d.activities, ref) : null;
  const upcoming = d.plan?.sessions.filter((s) => s.date >= ref && s.status === 'todo').slice(0, 8) ?? [];
  const recent = d.activities.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const load = loadStatus(d.activities, ref);
  return JSON.stringify({
    date: ref,
    profil: p && {
      age: p.age,
      taille: p.heightCm,
      poids: p.weightKg,
      contraintes: p.constraints,
      pratique: p.runningSince,
      seancesActuelles: p.currentSessionsPerWeek,
      fcRepos: p.hrRest,
      fcMax: p.hrMax,
    },
    niveau: f && { niveau: f.level, vdot: f.vdot && Math.round(f.vdot * 10) / 10, courseContinueMin: f.continuousMin, volumeHebdoMin: f.weeklyMinRecent, allures: f.paces && { facile: f.paces.easy.map(fmtPace), seuil: fmtPace(f.paces.threshold), course10k: fmtPace(f.paces.race10k) } },
    objectif: goal && { nom: goal.name, distanceKm: goal.distanceKm, date: goal.raceDate, type: goal.type, chronoVise: goal.targetTimeSec && fmtDuration(goal.targetTimeSec) },
    disponibilites: d.availability,
    prochainesSeances: upcoming.map((s) => ({ date: s.date, type: SESSION_LABEL[s.type], titre: s.title, dureeMin: s.workout.totalMin, distanceKm: s.workout.distanceKm, objectif: s.workout.objective })),
    dernieresSeances: recent.map((a) => ({ date: a.date, sport: a.sport, dureeMin: Math.round(a.durationSec / 60), distanceKm: a.distanceKm, allure: a.distanceKm ? fmtPace(a.durationSec / a.distanceKm) : null, fcMoy: a.avgHr, rpe: a.rpe, fatigue: a.fatigue, ressenti: a.feeling, douleur: a.pain, commentaire: a.comment })),
    charge: load,
    alerteDouleur: d.coach.alert,
    decisionsRecentes: d.coach.decisions.slice(0, 5).map((x) => x.message),
  });
}
