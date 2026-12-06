// ─────────────────────────────────────────────────────────────
// Modèle de données. Chaque domaine est stocké séparément :
//   - profile   : données personnelles + niveau déclaré
//   - goals     : objectifs (course 10 km, futurs objectifs…)
//   - activities: séances réalisées (données sportives)
//   - plan      : programme d'entraînement généré
//   - coach     : état d'adaptation (logique de progression)
//   - chat      : historique de la discussion avec le coach
//   - settings  : préférences + connexions externes
// ─────────────────────────────────────────────────────────────

export type ISODate = string; // 'YYYY-MM-DD' (date locale)
export type ISODateTime = string; // ISO 8601 complet

export type Sex = 'homme' | 'femme' | 'autre' | '';
export type RunningSince = 'jamais' | 'moins3mois' | '3a12mois' | '1a3ans' | 'plus3ans';
export type SelfLevel = 'debutant' | 'intermediaire' | 'confirme';

export interface Profile {
  firstName: string;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  sex: Sex;
  constraints: string; // blessures / contraintes physiques
  selfLevel: SelfLevel;
  runningSince: RunningSince;
  currentSessionsPerWeek: number;
  longestRecentKm: number | null;
  best5kSec: number | null;
  best10kSec: number | null;
  avgPaceSecPerKm: number | null;
  continuousRunMin: number | null; // capacité à courir sans marcher
  hrRest: number | null;
  hrMax: number | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type GoalType = 'finish' | 'time' | 'pr';

export interface RaceResult {
  timeSec: number;
  date: ISODate;
  feeling: string;
  comment: string;
}

export interface Goal {
  id: string;
  name: string;
  type: GoalType;
  distanceKm: number;
  raceDate: ISODate;
  targetTimeSec: number | null;
  secondary: string[];
  status: 'active' | 'done' | 'archived';
  result?: RaceResult;
  createdAt: ISODateTime;
}

export interface Availability {
  sessionsPerWeek: 2 | 3 | 4;
  days: number[]; // jours possibles, 0 = lundi … 6 = dimanche
  longRunDay: number | null; // jour préféré pour la sortie longue
  maxSessionMin: number; // durée max d'une séance en semaine
  maxLongRunMin: number; // durée max de la sortie longue
  includeStrength: boolean; // renforcement musculaire complémentaire
}

export type Sport = 'run' | 'walk' | 'strength' | 'bike' | 'other';
export type ActivitySource = 'manual' | 'fit' | 'gpx' | 'tcx' | 'csv' | 'garmin';
export type Feeling = 'excellent' | 'bon' | 'moyen' | 'difficile' | 'tres_difficile';
export type PainKind = 'aucune' | 'gene' | 'douleur' | 'aigue';
export type Completion = 'full' | 'partial' | 'no';

export interface Pain {
  level: number; // 0-10
  location: string;
  kind: PainKind;
}

export interface Activity {
  id: string;
  source: ActivitySource;
  externalId?: string;
  startTime: ISODateTime;
  date: ISODate;
  sport: Sport;
  title: string;
  distanceKm: number | null;
  durationSec: number;
  movingSec?: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGain?: number | null;
  // Ressenti (saisi par l'utilisateur)
  rpe: number | null; // 1-10
  fatigue: number | null; // 1-10
  feeling: Feeling | null;
  pain: Pain | null;
  comment: string;
  walkBreaks?: boolean | null; // a dû marcher pendant la course
  completion?: Completion | null;
  plannedSessionId?: string | null;
  isTest?: boolean;
  isRace?: boolean;
  analysis?: string[];
  createdAt: ISODateTime;
}

export type SessionType =
  | 'easy'
  | 'recovery'
  | 'long'
  | 'intervals'
  | 'tempo'
  | 'fartlek'
  | 'runwalk'
  | 'strength'
  | 'test'
  | 'shakeout'
  | 'race';

export type Intensity = 'walk' | 'very_easy' | 'easy' | 'steady' | 'threshold' | 'interval' | 'race' | 'strides' | 'strength';

export interface Step {
  kind: 'block' | 'repeat';
  label: string;
  durationSec?: number;
  distanceM?: number;
  intensity?: Intensity;
  detail?: string;
  // pour kind === 'repeat'
  count?: number;
  work?: Step;
  recovery?: Step;
}

export interface Exercise {
  name: string;
  dose: string; // "3 × 12", "3 × 30 s"…
  cue: string;
}

export interface Workout {
  objective: string;
  warmup: Step[];
  main: Step[];
  cooldown: Step[];
  exercises?: Exercise[];
  totalMin: number;
  distanceKm: number | null;
  intensityLabel: string;
  rpe: [number, number];
  paceHint: string | null;
  hrHint: string | null;
  tips: string[];
}

export type SessionStatus = 'todo' | 'done' | 'skipped' | 'missed';

export interface PlannedSession {
  id: string;
  date: ISODate;
  weekIndex: number;
  type: SessionType;
  title: string;
  key: boolean; // séance importante de la semaine
  status: SessionStatus;
  activityId?: string | null;
  workout: Workout;
  note?: string;
  movedFrom?: ISODate | null;
  movedTo?: string | null; // séance replacée ailleurs (id de la copie)
  locked?: boolean; // déplacée/modifiée : conservée lors des recalculs
}

export type Phase = 'test' | 'base' | 'build' | 'deload' | 'peak' | 'taper' | 'race';

export interface PlanWeek {
  index: number;
  start: ISODate; // lundi
  phase: Phase;
  targetMin: number; // volume de course visé (minutes)
  longRunMin: number;
  qualityLevel: number;
  note: string;
}

export interface PlanChange {
  date: ISODateTime;
  reason: string;
}

export interface Plan {
  id: string;
  goalId: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  startDate: ISODate;
  raceDate: ISODate;
  weeks: PlanWeek[];
  sessions: PlannedSession[];
  changes: PlanChange[];
}

export interface CoachDecision {
  date: ISODateTime;
  kind: 'progress' | 'maintain' | 'reduce' | 'recover' | 'alert' | 'reschedule' | 'info';
  message: string;
}

export interface CoachState {
  volumeFactor: number; // 0.7 – 1.08, multiplie les volumes futurs
  intensityStep: number; // -2 … +2, décale la progression des séances de qualité
  continuousGainMin: number; // progrès mesurés en course continue (débutants)
  recoverUntil: ISODate | null; // récupération renforcée jusqu'à cette date
  alert: { since: ISODateTime; message: string; location: string } | null;
  decisions: CoachDecision[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'coach';
  text: string;
  date: ISODateTime;
  actions?: ChatAction[];
  source?: 'local' | 'ai';
}

export type ChatAction =
  | { type: 'open'; label: string; route: string }
  | { type: 'easy'; label: string; sessionId: string }
  | { type: 'postpone'; label: string; sessionId: string }
  | { type: 'rest'; label: string; sessionId: string }
  | { type: 'report_pain'; label: string };

export interface Settings {
  theme: 'dark' | 'light';
  appCode: string; // code d'accès aux fonctions serveur (pas un secret Garmin)
  garminSync: boolean;
  garminLastSync: ISODateTime | null;
  useAiCoach: boolean;
  onboarded: boolean;
}

export interface AppData {
  profile: Profile | null;
  goals: Goal[];
  availability: Availability;
  activities: Activity[];
  plan: Plan | null;
  coach: CoachState;
  chat: ChatMessage[];
  settings: Settings;
}
