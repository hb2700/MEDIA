import { guard, json } from '../_lib/http.js';
import { garminGet, GarminError, mapActivity } from '../_lib/garmin.js';

// Liste des dernières activités Garmin, converties au format de l'app (lecture seule).
export async function GET(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const limit = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 30));
  try {
    const raw = await garminGet(`/activitylist-service/activities/search/activities?start=0&limit=${limit}`);
    const list = Array.isArray(raw) ? raw : Array.isArray((raw as { activityList?: unknown[] })?.activityList) ? (raw as { activityList: unknown[] }).activityList : [];
    const activities = list.map((r) => mapActivity(r as Record<string, unknown>)).filter((a) => a !== null);
    return json({ activities });
  } catch (e) {
    if (e instanceof GarminError) return json({ error: e.message }, e.status);
    return json({ error: 'erreur inattendue côté serveur' }, 500);
  }
}
