import { beforeEach, describe, expect, it } from 'vitest';
import { DemoStore, type KeyValueStorage } from '../demo/demoStore';
import { DEMO_ADMIN_ID, DEMO_MEMBER_ID } from '../demo/seed';
import type { Contact, Establishment } from '../data/types';
import { DEFAULT_TEMPLATES } from './defaultTemplates';
import {
  afterSend, buildVars, checkSteps, checkTemplate, cleanEmail, findSuppression, formatMobile, frMobile, isDue, mailtoUrl, parisDayStart, pickEmail, renderEmail, unsubscribeUrl, whatsappUrl,
} from './campaigns';

class Mem implements KeyValueStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const camp = { sender_name: 'Antonio · CarAlly', signup_url: 'https://carally.fr' };

describe('modèles et rendu', () => {
  it('variables remplacées, pied obligatoire avec lien de désinscription', () => {
    const vars = buildVars({ company_name: 'Garage Test', city: 'Versailles', contact_name: 'Jean Test' }, camp);
    const r = renderEmail({ subject: 'Pour {{entreprise}} à {{ville}}', body: '{{salutation}}\n\nInscription : {{lien_inscription}}\n{{expediteur}}' },
      vars, camp, unsubscribeUrl('https://growth.carally.fr/', 'tok-123'));
    expect(r.problems).toEqual([]);
    expect(r.subject).toBe('Pour Garage Test à Versailles');
    expect(r.body).toContain('Bonjour Jean Test,');
    expect(r.body).toContain('https://growth.carally.fr/desinscription?t=tok-123');
    expect(r.body).toContain('Pour ne plus recevoir nos messages : https://growth.carally.fr/desinscription?t=tok-123');
    expect(r.body).not.toContain('sources publiques');
  });
  it('variable inconnue ou vide signalée', () => {
    const vars = buildVars({ company_name: 'Garage', city: null, contact_name: null }, camp);
    expect(vars.salutation).toBe('Bonjour,');
    const r = renderEmail({ subject: 'À {{ville}}', body: 'Prix {{tarif}}' }, vars, camp, 'u');
    expect(r.problems).toContain('Variable inconnue : {{tarif}}');
    expect(r.problems).toContain('Variable vide pour ce destinataire : {{ville}}');
    expect(checkTemplate('{{ entreprise }} {{x}}').unknown).toEqual(['x']);
  });
  it('les modèles de départ n’utilisent que des variables connues', () => {
    for (const t of DEFAULT_TEMPLATES) expect(checkTemplate(t.subject + t.body).unknown).toEqual([]);
  });
});

describe('adresses et exclusions', () => {
  const est = (p: Partial<Establishment>) => ({ id: 'e', company_id: 'c', is_head_office: false, email: null, ...p }) as Establishment;
  const contact = (p: Partial<Contact>) => ({ id: 'k', company_id: 'c', full_name: 'X', opposition: false, created_at: '2026-01-01', email: null, ...p }) as Contact;
  it('contact sans opposition d’abord, sinon siège', () => {
    expect(pickEmail([contact({ email: 'A@B.fr ' })], [est({ email: 'x@y.fr' })])?.email).toBe('a@b.fr');
    expect(pickEmail([contact({ email: 'a@b.fr', opposition: true })], [est({ email: 'x@y.fr' }), est({ email: 'siege@y.fr', is_head_office: true })])?.email).toBe('siege@y.fr');
    expect(pickEmail([], [est({ email: 'pas une adresse' })])).toBeNull();
    expect(cleanEmail('x@y')).toBeNull();
  });
  it('exclusion par adresse, domaine ou SIREN', () => {
    const list = [{ id: '1', kind: 'domaine' as const, value: 'exclu.fr', reason: 'manuel' as const, note: null, created_at: '' },
      { id: '2', kind: 'siren' as const, value: '000111222', reason: 'opposition' as const, note: null, created_at: '' }];
    expect(findSuppression(list, 'a@exclu.fr', null)?.id).toBe('1');
    expect(findSuppression(list, 'a@ok.fr', '000111222')?.id).toBe('2');
    expect(findSuppression(list, 'a@ok.fr', '000999999')).toBeUndefined();
  });
});

describe('séquence', () => {
  const steps = [{ day: 0, template_id: 'a' }, { day: 7, template_id: 'b' }, { day: 15, template_id: 'c' }];
  it('J0 → J7 → J15 → terminé', () => {
    const t = new Date('2026-12-15T10:00:00Z');
    expect(afterSend(steps, 0, t)).toEqual({ next_step: 1, next_due_at: '2026-12-22T10:00:00.000Z', state: 'actif' });
    expect(afterSend(steps, 1, t).next_due_at).toBe('2026-12-23T10:00:00.000Z');
    expect(afterSend(steps, 2, t).state).toBe('termine');
    expect(isDue({ state: 'actif', next_due_at: '2026-12-15T09:00:00Z' }, t)).toBe(true);
    expect(isDue({ state: 'arrete', next_due_at: '2026-12-15T09:00:00Z' }, t)).toBe(false);
  });
  it('étapes contrôlées', () => {
    const tpl = [{ id: 'a' }, { id: 'b' }] as never[];
    expect(checkSteps([{ day: 0, template_id: 'a' }, { day: 7, template_id: 'b' }], tpl)).toEqual([]);
    expect(checkSteps([{ day: 3, template_id: 'a' }], tpl)).toContain('La première étape doit être J0.');
    expect(checkSteps([{ day: 0, template_id: 'a' }, { day: 0, template_id: 'z' }], tpl).length).toBe(2);
  });
  it('minuit à Paris (heure d’hiver et d’été)', () => {
    expect(parisDayStart(new Date('2026-12-15T23:30:00Z')).toISOString()).toBe('2026-12-15T23:00:00.000Z');
    expect(parisDayStart(new Date('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-06-30T22:00:00.000Z');
  });
});

describe('campagne en mode démo (simulation)', () => {
  let user = DEMO_ADMIN_ID;
  let store: DemoStore;
  beforeEach(() => { user = DEMO_ADMIN_ID; store = new DemoStore(new Mem(), () => user); });

  it('ajout, validation, relance, arrêts et désinscription simulée', async () => {
    const templates = (await store.listTemplates()).filter((t) => t.segment === 'repairer');
    expect(templates).toHaveLength(3);
    const id = await store.saveCampaign({ name: 'Test', segment: 'repairer', steps: [{ day: 0, template_id: templates[0].id }, { day: 7, template_id: templates[1].id }] });
    const rows = await store.listProspects({ segment: 'repairer' });
    const fleet = await store.listProspects({ segment: 'fleet' });
    const sum = await store.addRecipients(id, [...rows.map((r) => r.company.id), fleet[0].company.id]);
    expect(sum.skipped.autre_segment).toBe(1);
    expect(sum.added).toBeGreaterThan(1);
    expect((await store.addRecipients(id, [rows[0].company.id])).added).toBe(0);

    let rec = await store.listRecipients(id);
    const [a, b] = rec.filter((r) => r.email);
    const body = (r: typeof a) => `Corps ${unsubscribeUrl('https://x', r.unsubscribe_token)}`;
    expect(await store.recordSend(a.id, 'Objet', body(a))).toMatchObject({ ok: false });   // brouillon
    await store.setCampaignStatus(id, 'active');
    await expect(store.recordSend(a.id, 'Objet', 'sans lien')).rejects.toThrow(/désinscription/);
    expect(await store.recordSend(a.id, 'Objet', body(a))).toMatchObject({ ok: true });
    expect(await store.recordSend(a.id, 'Objet', body(a))).toMatchObject({ ok: false, reason: 'Étape pas encore due' });
    await store.simulateTime(id, 7);
    expect(await store.recordSend(a.id, 'Relance', body(a))).toMatchObject({ ok: true });
    rec = await store.listRecipients(id);
    expect(rec.find((r) => r.id === a.id)?.state).toBe('termine');
    expect((await store.listMessages({ campaignId: id })).every((m) => m.mode === 'simulation')).toBe(true);
    expect(await store.unsubscribe(a.unsubscribe_token)).toBe('simulation');
    expect(await store.unsubscribe('inconnu')).toBe('invalide');

    // Statut « Inscrit sur CarAlly » → arrêt ; exclusion → arrêt ; retrait impossible après un envoi.
    const inscrit = (await store.listStatuses('repairer')).find((s) => s.label === 'Inscrit sur CarAlly')!;
    await store.setStatus(b.company_id, inscrit.id);
    rec = await store.listRecipients(id);
    expect(rec.find((r) => r.id === b.id)).toMatchObject({ state: 'arrete', stop_reason: 'Statut : Inscrit sur CarAlly' });
    const c = rec.find((r) => r.state === 'actif' && r.email)!;
    await store.addSuppression({ kind: 'email', value: c.email!.toUpperCase(), reason: 'demande_suppression', note: null });
    expect((await store.listRecipients(id)).find((r) => r.id === c.id)?.state).toBe('arrete');
    await expect(store.removeRecipient(a.id)).rejects.toThrow(/Retrait impossible/);
    await expect(store.addSuppression({ kind: 'email', value: c.email!, reason: 'manuel', note: null })).rejects.toThrow(/déjà/);

    // Pause : plus aucune validation ; membre : ne retire pas d'exclusion.
    await store.setCampaignStatus(id, 'en_pause');
    const d = (await store.listRecipients(id)).find((r) => r.state === 'actif');
    if (d) expect(await store.recordSend(d.id, 'Objet', body(d))).toMatchObject({ ok: false });
    user = DEMO_MEMBER_ID;
    const [s] = await store.listSuppressions();
    await expect(store.removeSuppression(s.id)).rejects.toThrow(/administrateur/);
  });

  it('plafond quotidien', async () => {
    const [t] = (await store.listTemplates()).filter((x) => x.segment === 'repairer');
    const id = await store.saveCampaign({ name: 'Cap', segment: 'repairer', steps: [{ day: 0, template_id: t.id }], daily_cap: 1 });
    await store.addRecipients(id, (await store.listProspects({ segment: 'repairer' })).map((r) => r.company.id));
    await store.setCampaignStatus(id, 'active');
    const [a, b] = (await store.listRecipients(id)).filter((r) => r.email);
    expect(await store.recordSend(a.id, 'O', `x ${a.unsubscribe_token}`)).toMatchObject({ ok: true });
    expect(await store.recordSend(b.id, 'O', `x ${b.unsubscribe_token}`)).toMatchObject({ ok: false, reason: 'Plafond du jour atteint (1)' });
  });
});

describe('envoi manuel assisté', () => {
  it('portables, liens préremplis', () => {
    expect(frMobile('06 12 34 56 78')).toBe('33612345678');
    expect(frMobile('+33 7 98 76 54 32')).toBe('33798765432');
    expect(frMobile('01 30 00 00 00')).toBeNull();
    expect(formatMobile('33612345678')).toBe('+33 6 12 34 56 78');
    expect(whatsappUrl('33612345678', 'Bonjour & à bientôt')).toBe('https://wa.me/33612345678?text=Bonjour%20%26%20%C3%A0%20bient%C3%B4t');
    expect(mailtoUrl('a@b.fr', 'Objet', 'L1\nL2')).toBe('mailto:a%40b.fr?subject=Objet&body=L1%0AL2');
    expect(mailtoUrl('a@b.fr', 'O', '*Gratuit*, sans *engagement*')).toBe('mailto:a%40b.fr?subject=O&body=Gratuit%2C%20sans%20engagement');
    expect(whatsappUrl('33611223344', '*Gratuit*')).toContain('text=*Gratuit*');
    const vars = buildVars({ company_name: 'G', city: 'V', contact_name: null }, camp);
    expect(renderEmail({ subject: 'S', body: 'Texte' }, vars, { ...camp, manual: true }, 'https://x/desinscription?t=tok').body).toBe('Texte');
    expect(renderEmail({ subject: 'S', body: 'Texte' }, vars, camp, 'https://x/desinscription?t=tok').body).toContain('tok');
    const est = { id: 'e', company_id: 'c', is_head_office: true, email: null, phone: '07 11 22 33 44' } as unknown as Establishment;
    expect(pickEmail([], [est])).toMatchObject({ email: null, phone: '33711223344' });
  });

  it('campagne manuelle : WhatsApp seul, historique, désinscription réelle', async () => {
    let user = DEMO_ADMIN_ID;
    const store = new DemoStore(new Mem(), () => user);
    const [t] = (await store.listTemplates()).filter((x) => x.segment === 'repairer');
    const id = await store.saveCampaign({ name: 'Voyage', segment: 'repairer', steps: [{ day: 0, template_id: t.id }, { day: 7, template_id: t.id }], manual: true });
    const camp = (await store.getCampaign(id))!;
    expect(camp).toMatchObject({ simulation: false, manual: true });
    await store.addRecipients(id, (await store.listProspects({ segment: 'repairer' })).map((r) => r.company.id));
    await store.setCampaignStatus(id, 'active');
    const rec = await store.listRecipients(id);
    const wa = rec.find((r) => r.phone && !r.email)!;
    expect(wa).toBeTruthy();
    expect(await store.recordSend(wa.id, 'O', `x ${wa.unsubscribe_token}`, 'email')).toMatchObject({ ok: false });
    expect(await store.recordSend(wa.id, 'O', 'x sans lien', 'whatsapp')).toMatchObject({ ok: true });
    const [m] = await store.listMessages({ campaignId: id });
    expect(m).toMatchObject({ mode: 'manuel', status: 'envoye', channel: 'whatsapp' });
    const detail = (await store.getCompany(wa.company_id))!;
    expect(detail.interactions.some((i) => i.kind === 'sms_manuel' && i.content?.includes('Campagne « Voyage », étape 1/2 (WhatsApp)'))).toBe(true);
    await expect(store.simulateTime(id, 7)).rejects.toThrow(/réelle/);
    expect(await store.unsubscribe(wa.unsubscribe_token)).toBe('ok');
    expect(await store.unsubscribe(wa.unsubscribe_token)).toBe('deja');
    expect((await store.listRecipients(id)).find((r) => r.id === wa.id)?.state).toBe('arrete');
    user = DEMO_MEMBER_ID;
  });
});

describe('envoi automatique (S06, démo)', () => {
  it('validation = mise en file, lien obligatoire, e-mail seulement, retrait possible', async () => {
    const store = new DemoStore(new Mem(), () => DEMO_ADMIN_ID);
    const [t] = (await store.listTemplates()).filter((x) => x.segment === 'repairer');
    const id = await store.saveCampaign({ name: 'Grande campagne', segment: 'repairer', steps: [{ day: 0, template_id: t.id }], auto: true });
    expect(await store.getCampaign(id)).toMatchObject({ simulation: false, manual: false });
    await store.addRecipients(id, (await store.listProspects({ segment: 'repairer' })).map((r) => r.company.id));
    await store.setCampaignStatus(id, 'active');
    const rec = (await store.listRecipients(id)).filter((r) => r.email);
    // D-45 : pas de lien de désinscription en envoi automatique.
    expect(renderEmail({ subject: 'S', body: 'Texte' }, buildVars(rec[0], (await store.getCampaign(id))!), (await store.getCampaign(id))!, 'https://x/desinscription?t=tok').body).toBe('Texte');
    expect(await store.recordSend(rec[0].id, 'O', `x ${rec[0].unsubscribe_token}`, 'whatsapp')).toMatchObject({ ok: false });
    expect(await store.recordSend(rec[0].id, 'O', 'x sans lien', 'email')).toMatchObject({ ok: true, queued: true });
    const [m] = await store.listMessages({ campaignId: id });
    expect(m).toMatchObject({ mode: 'reel', status: 'a_envoyer' });
    expect(await store.cancelQueued(m.id)).toBe(true);
    expect(await store.cancelQueued(m.id)).toBe(false);
    expect((await store.listMessages({ campaignId: id }))[0].status).toBe('annule');
  });
});
