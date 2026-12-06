// Client de l'API personnelle Garmin Connect (officielle, lecture seule).
// La clé (GARMIN_PERSONAL_API_KEY) reste côté serveur ; elle est échangée contre un jeton
// d'accès valable ~24 h, gardé en mémoire de la fonction et renouvelé automatiquement.

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

let cached: { token: string; expiresAt: number } | null = null;

export function garminConfigured(): boolean {
  return !!process.env.GARMIN_PERSONAL_API_KEY;
}

function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export class GarminError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function exchangeToken(): Promise<{ token: string; expiresAt: number }> {
  const key = process.env.GARMIN_PERSONAL_API_KEY;
  if (!key) throw new GarminError('clé API Garmin non configurée', 503);
  const res = await fetch(BASE + TOKEN_PATH, { method: 'POST', headers: { Authorization: `ApiKey ${key}`, Accept: 'text/plain, application/json' } });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new GarminError('clé API Garmin refusée (expirée ou révoquée ?)', 401);
    throw new GarminError(`échange de jeton Garmin impossible (HTTP ${res.status})`, 502);
  }
  let text = (await res.text()).trim();
  // selon la version, le jeton peut arriver en texte brut ou dans un objet JSON
  if (text.startsWith('{')) {
    const o = JSON.parse(text);
    text = o.token ?? o.access_token ?? o.accessToken ?? '';
  }
  text = text.replace(/^"|"$/g, '');
  if (!text) throw new GarminError('réponse de jeton Garmin vide', 502);
  const expiresAt = jwtExpiry(text) ?? Date.now() + 23 * 3600 * 1000;
  cached = { token: text, expiresAt };
  return cached;
}

export async function getToken(force = false): Promise<{ token: string; expiresAt: number }> {
  if (!force && cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) return cached;
  return exchangeToken();
}

/** GET authentifié, avec un renouvellement du jeton en cas de 401. */
export async function garminGet(path: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { token } = await getToken(attempt > 0);
    const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (res.status === 401 && attempt === 0) {
      cached = null;
      continue;
    }
    if (!res.ok) throw new GarminError(`Garmin a répondu HTTP ${res.status}`, res.status === 429 ? 429 : 502);
    return res.json();
  }
  throw new GarminError('authentification Garmin impossible', 401);
}

// ─── Conversion d'une activité Garmin vers le format de l'app ───

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function sportOf(typeKey: string): 'run' | 'walk' | 'strength' | 'bike' | 'other' {
  const k = typeKey.toLowerCase();
  if (k.includes('run') || k.includes('track')) return 'run';
  if (k.includes('walk') || k.includes('hik')) return 'walk';
  if (k.includes('strength') || k.includes('fitness_equipment') || k.includes('hiit') || k.includes('yoga') || k.includes('pilates')) return 'strength';
  if (k.includes('cycl') || k.includes('bik')) return 'bike';
  return 'other';
}

function toIso(local: unknown, gmt: unknown): { startTime: string; date: string } | null {
  // startTimeLocal : « 2026-12-01 18:30:00 » (heure locale) → date locale fiable
  const l = typeof local === 'string' ? local : null;
  const g = typeof gmt === 'string' ? gmt : null;
  const date = (l ?? g)?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const startTime = g ? new Date(g.replace(' ', 'T') + 'Z').toISOString() : new Date((l as string).replace(' ', 'T')).toISOString();
  return { startTime, date };
}

export function mapActivity(r: Raw) {
  const id = r.activityId ?? r.activityUUID;
  const when = toIso(r.startTimeLocal, r.startTimeGMT);
  const duration = num(r.duration) ?? num(r.elapsedDuration) ?? num(r.movingDuration);
  if (id == null || !when || !duration) return null;
  const typeKey = String((r.activityType as Raw | undefined)?.typeKey ?? 'other');
  const sport = sportOf(typeKey);
  const dist = num(r.distance);
  return {
    externalId: `garmin:${id}`,
    source: 'garmin' as const,
    startTime: when.startTime,
    date: when.date,
    sport,
    title: typeof r.activityName === 'string' && r.activityName ? r.activityName : sport === 'run' ? 'Course' : 'Activité',
    distanceKm: dist && dist > 0 ? Math.round(dist) / 1000 : null,
    durationSec: Math.round(duration),
    avgHr: num(r.averageHR) != null ? Math.round(num(r.averageHR)!) : null,
    maxHr: num(r.maxHR) != null ? Math.round(num(r.maxHR)!) : null,
    elevationGain: num(r.elevationGain),
    rpe: null,
    fatigue: null,
    feeling: null,
    pain: null,
    comment: '',
    plannedSessionId: null,
  };
}
