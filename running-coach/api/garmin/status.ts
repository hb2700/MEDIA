import { guard, json } from '../_lib/http.js';
import { garminConfigured, GarminError, getToken } from '../_lib/garmin.js';

export async function GET(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  if (!garminConfigured()) return json({ configured: false, connected: false, tokenExpiresAt: null, error: null });
  try {
    const t = await getToken();
    return json({ configured: true, connected: true, tokenExpiresAt: new Date(t.expiresAt).toISOString(), error: null });
  } catch (e) {
    return json({ configured: true, connected: false, tokenExpiresAt: null, error: e instanceof GarminError ? e.message : 'erreur inattendue' });
  }
}
