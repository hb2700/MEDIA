// Utilitaires communs aux fonctions serveur (Vercel, runtime Node.js, gestionnaires Web Request/Response).
import { createHash, timingSafeEqual } from 'node:crypto';

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Le code APP_ACCESS_CODE est-il défini côté serveur ? */
export function appCodeConfigured(): boolean {
  return (process.env.APP_ACCESS_CODE ?? '').length >= 6;
}

/** Comparaison à temps constant de l'en-tête x-app-code avec APP_ACCESS_CODE. */
export function isAuthorized(req: Request): boolean {
  const expected = process.env.APP_ACCESS_CODE ?? '';
  if (expected.length < 6) return false; // jamais ouvert sans code configuré
  const given = req.headers.get('x-app-code') ?? '';
  return timingSafeEqual(digest(given), digest(expected));
}

/** Renvoie une réponse d'erreur si la requête n'est pas autorisée, sinon null. */
export function guard(req: Request): Response | null {
  if (!appCodeConfigured()) return json({ error: 'APP_ACCESS_CODE non configuré sur le serveur' }, 503);
  if (!isAuthorized(req)) return json({ error: 'code d’accès invalide' }, 401);
  return null;
}
