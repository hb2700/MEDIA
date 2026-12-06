// Détection des signaux d'alerte. Le coach ne pose jamais de diagnostic :
// il suspend les recommandations d'effort et oriente vers un professionnel de santé.
import type { Activity } from '../lib/types';
import { normalizeText } from '../lib/format';

export type PainSeverity = 'none' | 'mild' | 'alert';

export interface PainEvaluation {
  severity: PainSeverity;
  reason: string;
}

/** Évalue la douleur rapportée dans un compte rendu, en tenant compte des séances précédentes. */
export function evaluatePain(activity: Activity, history: Activity[]): PainEvaluation {
  const p = activity.pain;
  if (!p || p.kind === 'aucune' || p.level <= 0) return { severity: 'none', reason: '' };
  if (p.kind === 'aigue') return { severity: 'alert', reason: 'douleur vive / aiguë signalée' };
  if (p.level >= 5) return { severity: 'alert', reason: `douleur importante (${p.level}/10)` };
  const loc = normalizeText(p.location || '');
  const recent = history
    .filter((a) => a.id !== activity.id && a.date <= activity.date && a.pain && a.pain.level >= 2)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  const sameSpot = recent.filter((a) => !loc || !a.pain!.location || normalizeText(a.pain!.location).includes(loc) || loc.includes(normalizeText(a.pain!.location)));
  if (p.level >= 3 && sameSpot.length >= 1) return { severity: 'alert', reason: 'douleur qui persiste sur plusieurs séances' };
  if (p.kind === 'douleur' && sameSpot.length >= 1) return { severity: 'alert', reason: 'douleur qui revient' };
  return { severity: 'mild', reason: p.kind === 'gene' ? 'gêne légère' : `douleur légère (${p.level}/10)` };
}

export interface RedFlag {
  urgent: boolean;
  topic: string;
}

const URGENT_PATTERNS: [RegExp, string][] = [
  [/douleur.{0,20}poitrine|poitrine.{0,20}(douleur|serre|oppress)|thorax|thoracique/, 'douleur thoracique'],
  [/malaise|evanoui|perte de connaissance|tombe dans les pommes/, 'malaise'],
  [/palpitation|coeur (qui )?(bat|s emballe)|rythme cardiaque (bizarre|irregulier)|arythmie/, 'palpitations'],
  [/vertige|tete qui tourne|vision (trouble|floue)/, 'vertiges'],
  [/essouffl\w* (anormal|inhabituel|au repos)|n arrive (plus|pas) a respirer|difficulte(s)? a respirer/, 'essoufflement anormal'],
];

const PAIN_PATTERNS = /\b(douleur|douleurs|mal (au|a la|aux|a l)|j ai mal|blesse|blessure|tendin|tendon|entorse|claquage|contracture|fracture|periostite|genou|cheville|hanche|tibia|mollet|achille|voute plantaire|aponevrosite|lombaire|dos bloque|boite|boiter)\b/;

export function detectRedFlags(text: string): RedFlag | null {
  const t = normalizeText(text);
  for (const [re, topic] of URGENT_PATTERNS) if (re.test(t)) return { urgent: true, topic };
  if (PAIN_PATTERNS.test(t) && !/(pas|plus) (de )?(douleur|mal)\b/.test(t)) return { urgent: false, topic: 'douleur' };
  return null;
}

export const URGENT_MESSAGE =
  "⚠️ Ce que tu décris peut être un signal d'alerte. Arrête toute activité physique. Si les symptômes sont présents maintenant ou ont été intenses, appelle le 15 (SAMU) ou le 112. Dans tous les cas, consulte un médecin avant de reprendre l'entraînement. Je mets les recommandations d'effort en pause.";

export const PAIN_ADVICE = [
  'Je ne peux pas poser de diagnostic, mais je peux t’aider à faire la différence :',
  '• Fatigue normale : jambes lourdes, courbatures diffuses des deux côtés, qui diminuent en 24-72 h et en s’échauffant.',
  '• Difficulté d’entraînement : séance plus dure que prévu, essoufflement, sans douleur localisée.',
  '• Signal d’alerte : douleur localisée (un point précis), qui augmente pendant l’effort, qui te fait boiter, qui revient à chaque sortie ou qui est présente au repos / la nuit.',
  'En cas de signal d’alerte : stop course, repos relatif (marche si indolore), et avis d’un médecin ou kinésithérapeute si ça ne s’améliore pas en quelques jours.',
].join('\n');
