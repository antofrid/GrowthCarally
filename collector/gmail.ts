// S07 — Lecture de la boîte Gmail (IMAP, LECTURE SEULE) pour noter sur les fiches les e-mails
// envoyés aux prospects et leurs réponses (GitHub Actions, toutes les 2 h).
// Rien sans GMAIL_USER + GMAIL_APP_PASSWORD. Le dossier est ouvert en lecture seule : aucun message
// n'est modifié, déplacé, marqué lu ni envoyé. Seuls les messages échangés avec une adresse connue
// d'un prospect sont transmis à la base (objet, date, et pour une réponse un court extrait).
import { env } from 'node:process';
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ImapFlow, type FetchMessageObject, type MessageAddressObject, type MessageStructureObject } from 'imapflow';

export type Direction = 'envoye' | 'recu' | 'auto';
export interface MailItem { gm_id: string; direction: Direction; address: string; subject: string; at: string; snippet?: string }
export interface Cursor { uidvalidity?: string; last_uid?: number }

const FIRST_RUN_DAYS = 30;      // première lecture : 30 derniers jours
const BATCH = 100;

export const norm = (a?: string | null) => (a ?? '').trim().toLowerCase();
const addrs = (l?: MessageAddressObject[]) => (l ?? []).map((a) => norm(a.address)).filter((a) => a.includes('@'));

/** Lit un en-tête dans un bloc d'en-têtes brut (lignes repliées comprises). */
export function headerValue(raw: string, name: string): string | null {
  const re = new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t].*)*)`, 'im');
  const m = raw.match(re);
  return m ? m[1].replace(/\r?\n[ \t]+/g, ' ').trim() : null;
}

/** Réponse automatique (absence, accusé de réception) : notée mais n'arrête pas la séquence. */
export function isAutoReply(rawHeaders: string, subject: string): boolean {
  const auto = headerValue(rawHeaders, 'auto-submitted');
  if (auto && !/^no\b/i.test(auto)) return true;
  if (headerValue(rawHeaders, 'x-autoreply') || headerValue(rawHeaders, 'x-autorespond')) return true;
  if (/^(auto_reply|auto-reply|bulk|junk)$/i.test(headerValue(rawHeaders, 'precedence') ?? '')) return true;
  return /^(r[ée]ponse automatique|absence|out of office|automatic reply|auto(matic)?[- ]?reply|accus[ée] de r[ée]ception)\b/i.test(subject.trim());
}

/**
 * Classe un message. `own` : adresses d'Antonio (Gmail + « envoyer en tant que »).
 * Envoyé par lui → une ligne par prospect destinataire (À, Cc, Cci). Reçu d'un prospect → une ligne.
 * Tout le reste (messages personnels, lettres d'information…) est ignoré et ne quitte pas le script.
 */
export function classify(
  msg: { id: string; from: string[]; to: string[]; subject: string; date: Date; rawHeaders: string },
  own: Set<string>, known: Set<string>,
): MailItem[] {
  const at = msg.date.toISOString();
  const subject = msg.subject.slice(0, 200);
  const from = msg.from[0] ?? '';
  if (own.has(from)) {
    return [...new Set(msg.to)].filter((a) => known.has(a) && !own.has(a))
      .map((address) => ({ gm_id: msg.id, direction: 'envoye' as const, address, subject, at }));
  }
  if (known.has(from)) {
    return [{ gm_id: msg.id, direction: isAutoReply(msg.rawHeaders, subject) ? 'auto' : 'recu', address: from, subject, at }];
  }
  return [];
}

/** Extrait court d'une réponse : sans la citation du message d'origine, ni signature mobile. */
export function cleanSnippet(text: string, max = 500): string {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const l = line.trim();
    if (/^>/.test(l)) break;
    if (/^(le .{3,120} a écrit\s*:|on .{3,120} wrote:|-{2,}\s*(message d'origine|original message)|de\s*:.*@|from:.*@)/i.test(l)) break;
    if (/^(envoyé de mon|sent from my|-- ?$)/i.test(l)) break;
    out.push(l);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Premier corps text/plain non joint. */
export function findTextPart(node?: MessageStructureObject): string | null {
  if (!node) return null;
  if (node.childNodes?.length) {
    for (const c of node.childNodes) { const p = findTextPart(c); if (p) return p; }
    return null;
  }
  if (node.type === 'text/plain' && node.disposition !== 'attachment') return node.part ?? '1';
  return null;
}

/** Première lecture : SINCE ; ensuite les UID après la dernière position (relance si UIDVALIDITY change). */
export function searchPlan(cursor: Cursor, uidValidity: string, now = new Date()): { since?: Date; fromUid?: number } {
  if (cursor.uidvalidity === uidValidity && typeof cursor.last_uid === 'number') return { fromUid: cursor.last_uid + 1 };
  return { since: new Date(now.getTime() - FIRST_RUN_DAYS * 86_400_000) };
}

function check<T>(r: { data: unknown; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

async function readSnippet(client: ImapFlow, m: FetchMessageObject): Promise<string> {
  const part = findTextPart(m.bodyStructure);
  if (!part) return '';
  const d = await client.download(String(m.uid), part, { uid: true, maxBytes: 8000 });
  if (!('content' in d) || !d.content) return '';
  const chunks: Buffer[] = [];
  for await (const c of d.content) chunks.push(c as Buffer);
  return cleanSnippet(Buffer.concat(chunks).toString('utf8'));
}

async function main() {
  const user = env.GMAIL_USER; const pass = env.GMAIL_APP_PASSWORD;
  if (!user || !pass) { console.log('::notice title=Gmail::Secrets GMAIL_USER / GMAIL_APP_PASSWORD absents : lecture Gmail non configurée, rien à faire.'); return; }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Secrets SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY absents');
  const dry = env.DRY_RUN === 'true';
  const sb: SupabaseClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const own = new Set([norm(user), ...(env.OWN_ADDRESSES || 'contact@carally.fr').split(',').map(norm)].filter(Boolean));

  const start = check<{ run_id: string; cursor: Cursor }>(await sb.rpc('gmail_sync_start', { p_mode: dry ? 'dry' : 'write' }));
  const finish = (ok: boolean, cursor: Cursor | null, rows: number, stats: object, error: string | null) =>
    sb.rpc('gmail_sync_finish', { p_run: start.run_id, p_ok: ok, p_cursor: cursor, p_rows: rows, p_stats: stats, p_error: error });

  // IMAP_HOST / IMAP_PORT / IMAP_SECURE : seulement pour les essais locaux (serveur IMAP fictif).
  const client = new ImapFlow({ host: env.IMAP_HOST || 'imap.gmail.com', port: Number(env.IMAP_PORT || 993),
    secure: env.IMAP_SECURE !== 'false', auth: { user, pass }, logger: false });
  try {
    const known = new Set(check<string[]>(await sb.rpc('gmail_known_addresses')).map(norm));
    await client.connect();
    const all = (await client.list()).find((b) => b.specialUse === '\\All');
    if (!all) throw new Error('Dossier « Tous les messages » introuvable (IMAP)');
    const box = await client.mailboxOpen(all.path, { readOnly: true });
    const uidValidity = String(box.uidValidity);
    const plan = searchPlan(start.cursor ?? {}, uidValidity);
    const uids = plan.since
      ? ((await client.search({ since: plan.since }, { uid: true })) || [])
      : ((await client.search({ uid: `${plan.fromUid}:*` }, { uid: true })) || []).filter((u) => u >= plan.fromUid!);
    uids.sort((a, b) => a - b);

    // Messages arrivés après l'ouverture : UID ≥ uidNext, lus au prochain passage.
    let lastUid = Math.max(start.cursor?.uidvalidity === uidValidity ? start.cursor.last_uid ?? 0 : 0, Number(box.uidNext) - 1);
    const items: MailItem[] = [];
    for (let i = 0; i < uids.length; i += BATCH) {
      const range = uids.slice(i, i + BATCH).join(',');
      const fetched: FetchMessageObject[] = [];
      for await (const m of client.fetch(range, { uid: true, envelope: true, internalDate: true, emailId: true,
        headers: ['auto-submitted', 'x-autoreply', 'x-autorespond', 'precedence'] }, { uid: true })) fetched.push(m);
      for (const m of fetched) {
        lastUid = Math.max(lastUid, m.uid);
        const e = m.envelope ?? {};
        const date = e.date ? new Date(e.date) : (m.internalDate ? new Date(m.internalDate) : new Date());
        const found = classify({
          id: m.emailId ?? e.messageId ?? `${uidValidity}:${m.uid}`,
          from: addrs(e.from), to: [...addrs(e.to), ...addrs(e.cc), ...addrs(e.bcc)],
          subject: e.subject ?? '', date: isNaN(date.getTime()) ? new Date() : date,
          rawHeaders: m.headers ? m.headers.toString('utf8') : '',
        }, own, known);
        if (found.some((f) => f.direction === 'recu')) {
          const full = await client.fetchOne(String(m.uid), { uid: true, bodyStructure: true }, { uid: true });
          const snippet = full ? await readSnippet(client, full).catch(() => '') : '';
          for (const f of found) f.snippet = snippet;
        }
        items.push(...found);
      }
    }

    const stats: Record<string, number> = { lus: uids.length, retenus: items.length };
    if (!dry) {
      for (let i = 0; i < items.length; i += 50) {
        const r = check<Record<string, number>>(await sb.rpc('gmail_record', { p_items: items.slice(i, i + 50) }));
        for (const [k, v] of Object.entries(r)) stats[k] = (stats[k] ?? 0) + v;
      }
    } else {
      for (const d of ['envoye', 'recu', 'auto'] as const) stats[d] = items.filter((x) => x.direction === d).length;
    }
    check(await finish(true, { uidvalidity: uidValidity, last_uid: lastUid }, uids.length, stats, null));
    console.log(`::notice title=Gmail${dry ? ' (essai, rien écrit)' : ''}::${uids.length} message(s) lu(s), ${items.length} échange(s) avec des prospects. ${JSON.stringify(stats)}`);
  } catch (e) {
    const x = e as { message?: string; responseText?: string; authenticationFailed?: boolean };
    const msg = x.authenticationFailed
      ? `Connexion Gmail refusée : vérifier GMAIL_USER et GMAIL_APP_PASSWORD (mot de passe d'application). ${x.responseText ?? ''}`.trim()
      : (x.responseText || x.message || String(e));
    await finish(false, null, 0, {}, msg);
    throw new Error(msg);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.log(`::error title=Gmail::${e instanceof Error ? e.message : String(e)}`); process.exit(1);
  });
}
