import { appCodeConfigured, isAuthorized, json } from './_lib/http.js';
import { garminConfigured } from './_lib/garmin.js';

// État du serveur. Sans code valide, ne révèle que le minimum.
export function GET(req: Request): Response {
  const authorized = isAuthorized(req);
  return json({
    appCodeConfigured: appCodeConfigured(),
    authorized,
    garmin: { configured: authorized && garminConfigured() },
    ai: { configured: authorized && !!process.env.ANTHROPIC_API_KEY, model: authorized && process.env.ANTHROPIC_API_KEY ? process.env.COACH_MODEL || 'claude-opus-5-5' : null },
  });
}
