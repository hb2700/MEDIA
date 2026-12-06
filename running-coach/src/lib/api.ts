// Appels aux fonctions serveur (Vercel). Aucun secret Garmin/Anthropic ne transite par ici :
// le navigateur n'envoie que le code d'accès personnel de l'application.
import type { Activity } from './types';

async function call<T>(path: string, code: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-app-code': code, ...(init.headers ?? {}) },
    });
  } catch {
    throw new Error('serveur injoignable (hors connexion ?)');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* réponse non JSON (ex. serveur de dev local sans fonctions) */
  }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? (res.status === 404 ? 'fonctions serveur non déployées' : `erreur ${res.status}`);
    throw new Error(msg);
  }
  return body as T;
}

export interface ServerStatus {
  appCodeConfigured: boolean;
  authorized: boolean;
  garmin: { configured: boolean };
  ai: { configured: boolean; model: string | null };
}

export interface GarminStatus {
  configured: boolean;
  connected: boolean;
  tokenExpiresAt: string | null;
  error: string | null;
}

export const api = {
  status: (code: string) => call<ServerStatus>('/api/status', code),
  garminStatus: (code: string) => call<GarminStatus>('/api/garmin/status', code),
  garminActivities: (code: string, limit = 30) =>
    call<{ activities: Omit<Activity, 'id' | 'createdAt'>[] }>(`/api/garmin/activities?limit=${limit}`, code),
  coach: (code: string, payload: { message: string; history: { role: 'user' | 'assistant'; content: string }[]; context: string }) =>
    call<{ text: string }>('/api/coach', code, { method: 'POST', body: JSON.stringify(payload) }),
};
