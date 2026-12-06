// Coach IA (facultatif). La clé ANTHROPIC_API_KEY reste côté serveur.
// L'IA ne calcule pas le programme : elle interprète et explique à partir des données
// fournies par le moteur de règles. Les signaux d'alerte médicaux sont traités côté app avant.
import Anthropic from '@anthropic-ai/sdk';
import { guard, json } from './_lib/http.js';

const SYSTEM = `Tu es le coach running personnel de l'utilisateur, dans son application. Réponds en français, tutoiement, ton chaleureux mais honnête et direct. Réponses courtes (3 à 8 phrases), concrètes, adaptées au téléphone, sans titres markdown.

Règles impératives :
- Base-toi UNIQUEMENT sur le contexte JSON fourni (profil, objectif, programme, historique, état du coach). N'invente jamais de séance, de statistique ni de progression. Si une donnée manque, dis-le.
- Le programme est calculé par un moteur de règles sportives. Tu ne modifies pas le programme toi-même : tu peux recommander une action (alléger, reporter, repos) que l'utilisateur appliquera avec les boutons de l'app.
- Santé avant performance. Pas d'augmentation brutale de charge (≈10 %/semaine max). Pas d'objectif chronométrique irréaliste : si un objectif ne l'est pas, dis-le avec bienveillance.
- Douleur : recommande d'arrêter la course, repos, et un avis médical (médecin, kiné) si la douleur est vive, persiste plus de quelques jours ou modifie la foulée. Tu ne poses pas de diagnostic.
- Symptômes graves (douleur thoracique, malaise, palpitations, essoufflement anormal) : arrêt immédiat et appel du 15 ou du 112.
- Si la question sort du running/santé sportive, recentre gentiment.`;

interface Body {
  message?: unknown;
  history?: unknown;
  context?: unknown;
}

export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'coach IA non configuré (ANTHROPIC_API_KEY absente)' }, 503);

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return json({ error: 'requête invalide' }, 400);
  }
  const message = typeof body.message === 'string' ? body.message.slice(0, 2000) : '';
  const context = typeof body.context === 'string' ? body.context.slice(0, 40000) : '{}';
  if (!message.trim()) return json({ error: 'message vide' }, 400);
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  // l'API attend une alternance commençant par « user »
  while (history.length && history[0].role !== 'user') history.shift();
  const merged: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of history) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += '\n' + m.content;
    else merged.push({ ...m });
  }
  if (merged.length && merged[merged.length - 1].role === 'user') merged.pop();

  const model = process.env.COACH_MODEL || 'claude-opus-5-5';
  const client = new Anthropic();
  // repli côté serveur en cas de refus de sécurité (modèles Opus/Fable récents)
  const useFallbacks = /^claude-(opus-5|fable-5)/.test(model);
  try {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 1500,
      system: SYSTEM,
      output_config: { effort: 'low' },
      ...(useFallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      messages: [...merged, { role: 'user', content: `Contexte de l'application (JSON) :\n${context}\n\nMessage de l'utilisateur :\n${message}` }],
    });
    if (response.stop_reason === 'refusal') return json({ error: 'le coach IA n’a pas pu répondre à cette demande' }, 422);
    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('\n')
      .trim();
    if (!text) return json({ error: 'réponse vide du coach IA' }, 502);
    return json({ text: response.stop_reason === 'max_tokens' ? text + '…' : text });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'clé API Anthropic invalide' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'trop de requêtes, réessaie dans un instant' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `erreur du service IA (${e.status ?? '?'})` }, 502);
    return json({ error: 'erreur inattendue côté serveur' }, 500);
  }
}
