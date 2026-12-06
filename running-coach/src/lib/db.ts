// Persistance locale (IndexedDB) : chaque domaine dans sa propre clé.
// Les données restent sur l'appareil ; une sauvegarde JSON permet de les exporter/restaurer.
import { createStore, get, set, del } from 'idb-keyval';
import type { AppData } from './types';
import { INITIAL_COACH } from '../engine/adaptation';

const store = createStore('running-coach', 'data');

const KEYS = ['profile', 'goals', 'availability', 'activities', 'plan', 'coach', 'chat', 'settings'] as const;
type Key = (typeof KEYS)[number];

export const DEFAULT_DATA: AppData = {
  profile: null,
  goals: [],
  availability: {
    sessionsPerWeek: 3,
    days: [1, 3, 6],
    longRunDay: 6,
    maxSessionMin: 60,
    maxLongRunMin: 90,
    includeStrength: true,
  },
  activities: [],
  plan: null,
  coach: INITIAL_COACH,
  chat: [],
  settings: {
    theme: 'dark',
    appCode: '',
    garminSync: false,
    garminLastSync: null,
    useAiCoach: false,
    onboarded: false,
  },
};

export async function loadAll(): Promise<AppData> {
  const values = await Promise.all(KEYS.map((k) => get(k, store)));
  const data: AppData = { ...DEFAULT_DATA };
  KEYS.forEach((k, i) => {
    if (values[i] !== undefined) (data as unknown as Record<Key, unknown>)[k] = values[i];
  });
  data.settings = { ...DEFAULT_DATA.settings, ...data.settings };
  data.coach = { ...INITIAL_COACH, ...data.coach };
  data.availability = { ...DEFAULT_DATA.availability, ...data.availability };
  // Demande au navigateur de ne pas purger le stockage (Safari/iOS : PWA installée)
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* ignore */
  }
  return data;
}

export async function saveKeys(data: AppData, keys: Key[]): Promise<void> {
  await Promise.all(keys.map((k) => set(k, (data as unknown as Record<Key, unknown>)[k], store)));
}

export async function saveAll(data: AppData): Promise<void> {
  await saveKeys(data, [...KEYS]);
}

export async function clearAll(): Promise<void> {
  await Promise.all(KEYS.map((k) => del(k, store)));
}

export function exportJson(data: AppData): string {
  const { settings, ...rest } = data;
  return JSON.stringify({ app: 'running-coach', version: 1, exportedAt: new Date().toISOString(), data: { ...rest, settings: { ...settings, appCode: '' } } }, null, 2);
}

export function parseBackup(text: string): AppData {
  const j = JSON.parse(text);
  if (j?.app !== 'running-coach' || !j.data) throw new Error('Ce fichier n’est pas une sauvegarde Running Coach.');
  return { ...DEFAULT_DATA, ...j.data };
}

export type { Key as DataKey };
export { KEYS };
