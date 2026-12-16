// S06 — Envoi automatique des e-mails de campagne par l'API Brevo (GitHub Actions, service_role).
// Préparé mais ÉTEINT : sans BREVO_API_KEY, ou tant que le paramètre auto_send.enabled est faux,
// le script ne fait rien. Il n'envoie que les messages validés un par un dans l'application (niveau 1).
// Les rebonds, désinscriptions et signalements spam remontés par Brevo alimentent la liste d'exclusion.
import { env } from 'node:process';
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const BREVO = 'https://api.brevo.com/v3';
const MAX_PER_RUN = 25;
const BREVO_EVENTS = ['hardBounces', 'invalid', 'blocked', 'spam', 'unsubscribed'] as const;

export interface QueuedMessage { id: string; to: string; subject: string; body: string; sender_name: string; unsubscribe_token: string }
export interface SenderConfig { senderEmail: string; replyTo: string; appUrl: string; listUnsubscribeHeader?: boolean }

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Version texte : le gras `*texte*` (D-40) est retiré. */
export const toText = (body: string) => body.replace(/\*([^*\n]+)\*/g, '$1');

/** Version HTML simple (plus envoyée depuis S06 bis ; gardée pour un retour éventuel) : échappement, `*gras*` → <strong>, liens cliquables, retours à la ligne. */
export function toHtml(body: string): string {
  const html = escapeHtml(body)
    .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
    .replace(/https:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`)
    .replace(/\r?\n/g, '<br>\n');
  return `<!DOCTYPE html><html lang="fr"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">${html}</body></html>`;
}

export const unsubscribeLink = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, '')}/desinscription?t=${token}`;

/**
 * Corps de la requête Brevo POST /v3/smtp/email. S06 bis (contre le classement Gmail « Promotions ») :
 * texte simple seulement (pas d'HTML, donc pas de pixel d'ouverture ni de liens réécrits par Brevo),
 * comme un e-mail écrit à la main ; pas d'en-tête List-Unsubscribe.
 */
export function buildBrevoPayload(m: QueuedMessage, cfg: SenderConfig) {
  // D-45 : plus de lien de désinscription obligatoire (choix d'Antonio) ; l'en-tête n'est mis que si le lien est là.
  const headers: Record<string, string> = { 'X-Growth-Message': m.id };
  if (cfg.listUnsubscribeHeader && m.body.includes(m.unsubscribe_token)) {
    headers['List-Unsubscribe'] = `<${unsubscribeLink(cfg.appUrl, m.unsubscribe_token)}>, <mailto:${cfg.replyTo}?subject=desinscription>`;
  }
  return {
    sender: { name: m.sender_name, email: cfg.senderEmail },
    to: [{ email: m.to }],
    replyTo: { email: cfg.replyTo, name: m.sender_name },
    subject: m.subject,
    textContent: toText(m.body),
    headers,
  };
}

/** Réponse HTTP de Brevo → suite à donner. `stop` : inutile d'essayer les messages suivants de ce passage. */
export function classifyBrevoError(status: number, text: string): { permanent: boolean; stop: boolean } {
  if (status === 401 || status === 403) return { permanent: false, stop: true };   // clé invalide ou compte bloqué
  if (status === 402 || status === 429) return { permanent: false, stop: true };   // quota ou débit
  if (status === 400 && /email|recipient|invalid/i.test(text)) return { permanent: true, stop: false };
  if (status >= 500) return { permanent: false, stop: true };
  return { permanent: false, stop: false };
}

type Fetch = typeof fetch;

export async function sendOne(m: QueuedMessage, cfg: SenderConfig, apiKey: string, f: Fetch = fetch) {
  const res = await f(`${BREVO}/smtp/email`, {
    method: 'POST', headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(buildBrevoPayload(m, cfg)),
  });
  const text = await res.text();
  if (res.ok) {
    const id = (JSON.parse(text || '{}') as { messageId?: string }).messageId ?? null;
    return { ok: true as const, messageId: id };
  }
  return { ok: false as const, status: res.status, error: `HTTP ${res.status} ${text.slice(0, 300)}`, ...classifyBrevoError(res.status, text) };
}

function check<T>(r: { data: unknown; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

async function readEvents(sb: SupabaseClient, apiKey: string) {
  let applied = 0;
  for (const event of BREVO_EVENTS) {
    const p = new URLSearchParams({ days: '3', event, limit: '500', sort: 'desc' });
    const res = await fetch(`${BREVO}/smtp/statistics/events?${p}`, { headers: { 'api-key': apiKey, accept: 'application/json' } });
    if (!res.ok) { console.log(`::warning title=Envoi::Événements Brevo ${event} : HTTP ${res.status}`); continue; }
    const data = (await res.json()) as { events?: { messageId: string; event: string; reason?: string; date: string }[] };
    for (const e of data.events ?? []) {
      const r = check<string>(await sb.rpc('auto_send_event', { p_external_id: e.messageId, p_event: event, p_reason: e.reason ?? null, p_at: e.date }));
      if (r === 'exclu') applied++;
    }
  }
  return applied;
}

async function main() {
  const apiKey = env.BREVO_API_KEY;
  if (!apiKey) { console.log('::notice title=Envoi::Secret BREVO_API_KEY absent : envoi automatique non configuré, rien à faire.'); return; }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Secrets SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY absents');
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const cfg: SenderConfig = {
    senderEmail: env.SENDER_EMAIL || 'contact@carally.fr',
    replyTo: env.REPLY_TO || env.SENDER_EMAIL || 'contact@carally.fr',
    appUrl: env.APP_URL || 'https://growth.carally.fr',
    listUnsubscribeHeader: env.LIST_UNSUBSCRIBE_HEADER === 'true',
  };

  const claim = check<{ enabled: boolean; reason?: string; messages: QueuedMessage[] }>(await sb.rpc('auto_send_claim', { p_max: MAX_PER_RUN }));
  if (!claim.enabled) { console.log(`::notice title=Envoi::${claim.reason ?? 'Éteint'} : rien n'est envoyé.`); return; }

  let sent = 0; let failed = 0;
  for (const [i, m] of claim.messages.entries()) {
    let r: Awaited<ReturnType<typeof sendOne>>;
    try { r = await sendOne(m, cfg, apiKey); }
    catch (e) { r = { ok: false, status: 0, error: (e as Error).message, permanent: false, stop: true }; }
    if (r.ok) { sent++; check(await sb.rpc('auto_send_done', { p_message: m.id, p_ok: true, p_external_id: r.messageId })); }
    else {
      failed++;
      check(await sb.rpc('auto_send_done', { p_message: m.id, p_ok: false, p_error: r.error, p_permanent: r.permanent }));
      if (r.stop) {
        // Les messages réservés restants reviennent en file, sans compter un essai.
        for (const rest of claim.messages.slice(i + 1)) check(await sb.rpc('auto_send_done', { p_message: rest.id, p_ok: false, p_release: true }));
        console.log(`::warning title=Envoi::Arrêt du passage : ${r.error}`);
        break;
      }
    }
    await new Promise((ok) => setTimeout(ok, 1200));   // étalement
  }
  const excluded = await readEvents(sb, apiKey);
  console.log(`::notice title=Envoi::${sent} envoyé(s), ${failed} échec(s)${claim.reason ? ` (${claim.reason})` : ''} ; ${excluded} adresse(s) exclue(s) d'après Brevo.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => { console.log(`::error title=Envoi::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
