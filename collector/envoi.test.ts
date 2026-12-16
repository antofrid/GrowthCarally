import { describe, expect, it } from 'vitest';
import { buildBrevoPayload, classifyBrevoError, sendOne, toHtml, toText } from './envoi.ts';

const CFG = { senderEmail: 'contact@carally.fr', replyTo: 'contact@carally.fr', appUrl: 'https://growth.carally.fr/' };
const MSG = { id: 'm1', to: 'p@garage-p.example', subject: 'Bonjour', sender_name: 'L’équipe CarAlly', unsubscribe_token: 'tok-1',
  body: 'Bonjour <Garage> & co,\n*Commissions offertes* : https://carally.fr/reparateurs.\nPour ne plus recevoir nos messages : https://growth.carally.fr/desinscription?t=tok-1' };

describe('envoi automatique (Brevo)', () => {
  it('texte sans gras, HTML échappé avec gras et liens', () => {
    expect(toText(MSG.body)).toContain('Commissions offertes :');
    const h = toHtml(MSG.body);
    expect(h).toContain('&lt;Garage&gt; &amp; co');
    expect(h).toContain('<strong>Commissions offertes</strong>');
    expect(h).toContain('<a href="https://carally.fr/reparateurs">https://carally.fr/reparateurs</a>.');
    expect(h).toContain('<br>');
  });
  it('requête Brevo : texte seul, sans en-tête ni étiquette par défaut (S06 bis)', () => {
    const p0 = buildBrevoPayload(MSG, CFG);
    expect('htmlContent' in p0).toBe(false);
    expect('tags' in p0).toBe(false);
    expect(p0.headers['List-Unsubscribe']).toBeUndefined();
    expect(p0.textContent).toContain('desinscription?t=tok-1');
  });
  it('requête Brevo : expéditeur, réponse, en-tête de désinscription si demandé', () => {
    const p = buildBrevoPayload(MSG, { ...CFG, listUnsubscribeHeader: true });
    expect(p.sender).toEqual({ name: MSG.sender_name, email: 'contact@carally.fr' });
    expect(p.to).toEqual([{ email: MSG.to }]);
    expect(p.headers['List-Unsubscribe']).toBe('<https://growth.carally.fr/desinscription?t=tok-1>, <mailto:contact@carally.fr?subject=desinscription>');
    // D-45 : message sans lien accepté, et sans en-tête même si demandé.
    expect(buildBrevoPayload({ ...MSG, body: 'sans lien' }, { ...CFG, listUnsubscribeHeader: true }).headers['List-Unsubscribe']).toBeUndefined();
  });
  it('classe les erreurs Brevo', () => {
    expect(classifyBrevoError(401, '')).toEqual({ permanent: false, stop: true });
    expect(classifyBrevoError(402, 'not enough credits')).toEqual({ permanent: false, stop: true });
    expect(classifyBrevoError(400, 'email is not valid')).toEqual({ permanent: true, stop: false });
    expect(classifyBrevoError(503, '')).toEqual({ permanent: false, stop: true });
  });
  it('appelle l’API avec la clé et lit messageId (aucun appel réseau réel)', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ messageId: '<x@brevo>' }), { status: 201 }); }) as unknown as typeof fetch;
    const r = await sendOne(MSG, CFG, 'cle-test', fake);
    expect(r).toEqual({ ok: true, messageId: '<x@brevo>' });
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((calls[0].init.headers as Record<string, string>)['api-key']).toBe('cle-test');
    const bad = (async () => new Response('{"message":"Key not found"}', { status: 401 })) as unknown as typeof fetch;
    expect(await sendOne(MSG, CFG, 'x', bad)).toMatchObject({ ok: false, stop: true, permanent: false });
  });
});
