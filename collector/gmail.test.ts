import { describe, expect, it } from 'vitest';
import { classify, cleanSnippet, findTextPart, headerValue, isAutoReply, searchPlan } from './gmail.ts';

const own = new Set(['moi@gmail.example', 'contact@carally.fr']);
const known = new Set(['g1@garage-g1.example', 'patron@garage-g2.example']);
const base = { id: 'x1', subject: 'Bonjour', date: new Date('2026-12-17T10:00:00Z'), rawHeaders: '' };

describe('lecture Gmail (S07)', () => {
  it('envoi : une ligne par prospect destinataire (À, Cc, Cci), le reste ignoré', () => {
    const r = classify({ ...base, from: ['contact@carally.fr'], to: ['g1@garage-g1.example', 'ami@perso.example', 'patron@garage-g2.example', 'g1@garage-g1.example'] }, own, known);
    expect(r.map((x) => `${x.direction}:${x.address}`)).toEqual(['envoye:g1@garage-g1.example', 'envoye:patron@garage-g2.example']);
    expect(r[0].at).toBe('2026-12-17T10:00:00.000Z');
  });
  it('message personnel ou lettre d’information : rien ne sort du script', () => {
    expect(classify({ ...base, from: ['ami@perso.example'], to: ['moi@gmail.example'] }, own, known)).toEqual([]);
    expect(classify({ ...base, from: ['moi@gmail.example'], to: ['ami@perso.example'] }, own, known)).toEqual([]);
  });
  it('réponse d’un prospect ; réponse automatique reconnue', () => {
    expect(classify({ ...base, subject: 'Re: Bonjour', from: ['g1@garage-g1.example'], to: ['contact@carally.fr'] }, own, known)[0].direction).toBe('recu');
    expect(classify({ ...base, rawHeaders: 'Auto-Submitted: auto-replied\r\n', from: ['g1@garage-g1.example'], to: [] }, own, known)[0].direction).toBe('auto');
    expect(isAutoReply('', 'Réponse automatique : absent')).toBe(true);
    expect(isAutoReply('Auto-Submitted: no\r\n', 'Re: Bonjour')).toBe(false);
    expect(isAutoReply('Precedence: auto_reply\r\n', 'Re: Bonjour')).toBe(true);
  });
  it('en-têtes repliés', () => {
    expect(headerValue('Subject: a\r\nAuto-Submitted: auto-\r\n replied\r\n', 'auto-submitted')).toBe('auto- replied');
    expect(headerValue('Subject: a\r\n', 'x-autoreply')).toBeNull();
  });
  it('extrait de réponse sans la citation', () => {
    const t = 'Oui, rappelez-moi\r\nlundi.\r\n\r\nEnvoyé de mon iPhone\r\n\r\nLe 17 déc. 2026 à 10:00, Thomas <contact@carally.fr> a écrit :\r\n> Bonjour';
    expect(cleanSnippet(t)).toBe('Oui, rappelez-moi lundi.');
    expect(cleanSnippet('a'.repeat(900)).length).toBe(500);
  });
  it('partie texte d’un message multipart', () => {
    expect(findTextPart({ type: 'multipart/mixed', childNodes: [
      { type: 'multipart/alternative', childNodes: [{ type: 'text/plain', part: '1.1' }, { type: 'text/html', part: '1.2' }] },
      { type: 'text/plain', part: '2', disposition: 'attachment' }] })).toBe('1.1');
    expect(findTextPart({ type: 'text/html', part: '1' })).toBeNull();
  });
  it('position de lecture : 30 jours au départ, puis UID suivants ; relance si UIDVALIDITY change', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    expect(searchPlan({}, '5', now).since?.toISOString()).toBe('2026-11-17T00:00:00.000Z');
    expect(searchPlan({ uidvalidity: '5', last_uid: 41 }, '5', now)).toEqual({ fromUid: 42 });
    expect(searchPlan({ uidvalidity: '4', last_uid: 41 }, '5', now).since).toBeDefined();
  });
});
