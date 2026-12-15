// Tests de l'enrichissement web sur des pages fictives (aucune donnée réelle, aucun accès réseau).
import { describe, expect, it } from 'vitest';
import {
  candidateDomains, decodeCfEmail, extractEmails, extractLinks, extractPhones, htmlToText, isOwnSite,
  mentionsNameAndPostcode, mentionsSiren, normalizePhone, pickSubpages, robotsAllows,
} from './web.ts';
import { siteSummary, targetsFromRecords } from './site.ts';
import type { CollectedRecord } from './types.ts';

describe('domaines candidats', () => {
  it('construit des domaines à partir du nom, sans forme juridique', () => {
    const d = candidateDomains(['GARAGE DU TEST SARL']);
    expect(d).toEqual(['garage-test.fr', 'garage-test.com', 'garagetest.fr', 'garagetest.com']);
  });
  it('ignore les noms trop génériques ou trop longs', () => {
    expect(candidateDomains(['GARAGE AUTO'])).toEqual([]);
    expect(candidateDomains(['A B C D E F G H'])).toEqual([]);
    expect(candidateDomains(['Carrosserie Fictivo 78']).length).toBeLessThanOrEqual(8);
  });
  it('ajoute « garage-nom » pour un réparateur sans mot du métier', () => {
    expect(candidateDomains(['SARL FICTIVO'], 'repairer')).toEqual(['fictivo.fr', 'fictivo.com', 'garage-fictivo.fr', 'garage-fictivo.com', 'fictivo-auto.fr', 'fictivo-auto.com']);
    expect(candidateDomains(['SARL FICTIVO'])).toEqual(['fictivo.fr', 'fictivo.com']);
  });
});

describe('extraction', () => {
  const html = `<html><head><style>.a{}</style><script>var t="01 99 99 99 99";</script></head><body>
    <a href="tel:+33130000001">Appeler</a> Tél. 01 30 00 00 01 · Fax : 01.30.00.00.02
    <a href="mailto:contact@garage-test.fr">Écrire</a> agence@webagence.fr
    <a href="/contact">Contact</a> <a href="/mentions-legales">Mentions légales</a> <a href="https://facebook.com/x">FB</a>
    <span class="__cf_email__" data-cfemail="${cf('atelier@garage-test.fr')}">[email protected]</span>
    SIREN : 000 111 222 — 1 rue Fictive 78000 Versailles</body></html>`;
  const text = htmlToText(html);

  it('retire scripts et styles', () => { expect(text).not.toContain('01 99 99 99 99'); });
  it('normalise les téléphones et privilégie les liens tel:', () => {
    expect(normalizePhone('01.30.00.00.01')).toBe('+33 1 30 00 00 01');
    expect(normalizePhone('+33 (0)1 30 00 00 01')).toBe('+33 1 30 00 00 01');
    expect(normalizePhone('0000000000')).toBeNull();
    expect(normalizePhone('12345')).toBeNull();
    expect(extractPhones(html, text)[0]).toBe('+33 1 30 00 00 01');
  });
  it('garde les e-mails du domaine, rejette ceux d’un tiers sans lien mailto', () => {
    const e = extractEmails(html, text, 'garage-test.fr', false);
    expect(e).toContain('contact@garage-test.fr');
    expect(e).toContain('atelier@garage-test.fr');
    expect(e).not.toContain('agence@webagence.fr');
    expect(extractEmails('<a href="mailto:x@hebergeur.com">x</a>', '', 'garage-test.fr', true)).toEqual([]);
    expect(extractEmails('', 'garage.test@gmail.com image@2x.png', 'garage-test.fr', true)).toEqual(['garage.test@gmail.com']);
  });
  it('décode les adresses protégées par Cloudflare', () => {
    expect(decodeCfEmail(cf('a@b.fr'))).toBe('a@b.fr');
  });
  it('trouve les pages contact et mentions légales du même site', () => {
    const s = pickSubpages(extractLinks(html), 'https://www.garage-test.fr/');
    expect(s).toEqual({ contact: 'https://www.garage-test.fr/contact', legal: 'https://www.garage-test.fr/mentions-legales' });
  });
  it('confirme par SIREN, ou par nom + code postal', () => {
    expect(mentionsSiren(text, '000111222')).toBe(true);
    expect(mentionsSiren('RCS 000 111 222 00015', '000111222')).toBe(true);
    expect(mentionsSiren('1000111222', '000111222')).toBe(false);
    expect(mentionsNameAndPostcode('Garage du Test, 78000 Versailles', ['GARAGE DU TEST'], '78000')).toBe(true);
    expect(mentionsNameAndPostcode('Garage du Test, 75001 Paris', ['GARAGE DU TEST'], '78000')).toBe(false);
    expect(mentionsNameAndPostcode('Garage, 78000', ['GARAGE AUTO'], '78000')).toBe(false);
    expect(mentionsNameAndPostcode('Garage du Test à Versailles', ['GARAGE DU TEST'], '78000', 'VERSAILLES')).toBe(true);
  });
  it('écarte réseaux sociaux, annuaires et pages parking', () => {
    expect(isOwnSite('https://www.facebook.com/garage')).toBe(false);
    expect(isOwnSite('https://www.pagesjaunes.fr/pros/1')).toBe(false);
    expect(isOwnSite('https://www.garage-test.fr/')).toBe(true);
  });
});

describe('robots.txt', () => {
  const robots = `User-agent: *\nDisallow: /admin\nAllow: /admin/contact\n\nUser-agent: BadBot\nDisallow: /`;
  it('applique le groupe * et la règle la plus précise', () => {
    expect(robotsAllows(robots, '/contact')).toBe(true);
    expect(robotsAllows(robots, '/admin/x')).toBe(false);
    expect(robotsAllows(robots, '/admin/contact')).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow: /', '/')).toBe(false);
    expect(robotsAllows('User-agent: growth-collector\nDisallow: /\nUser-agent: *\nDisallow:', '/')).toBe(false);
    expect(robotsAllows('', '/')).toBe(true);
  });
});

describe('cibles et compteurs', () => {
  const rec = (over: Partial<CollectedRecord> = {}): CollectedRecord => ({
    segment: 'repairer', matchKey: 'siret:00011122200015', displayName: 'GARAGE DU TEST', city: 'VERSAILLES', sources: ['sirene'],
    company: { fields: { siren: { v: '000111222', src: 'sirene', lvl: 'verifie' } } },
    establishment: { fields: { siret: { v: '00011122200015', src: 'sirene', lvl: 'verifie' }, postal_code: { v: '78000', src: 'sirene', lvl: 'verifie' } } },
    categories: [], excludedReason: null, queries: [], lat: null, lon: null, ...over,
  });
  it('transforme une collecte en cibles (hors cible exclus)', () => {
    const t = targetsFromRecords([rec(), rec({ excludedReason: 'lavage' })]);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ key: 'siret:00011122200015', siren: '000111222', postalCode: '78000', names: ['GARAGE DU TEST'] });
  });
  it('calcule la couverture avant → après', () => {
    const [t] = targetsFromRecords([rec()]);
    const s = siteSummary([t], [{ target: t, site: 'https://garage-test.fr/', method: 'siren', pages: [],
      fields: { phone: { v: '+33 1 30 00 00 01', src: 'site', lvl: 'declare' } } }], { apiCalls: { site: 3 }, queryTotals: {}, notes: [] }, 0);
    expect(s.total).toBe(1);
    expect(s.pct.phone).toBe('0 % → 100 %');
    expect(s.site.trouves_siren).toBe(1);
  });
});

function cf(email: string): string {
  const key = 0x2a;
  return key.toString(16) + [...email].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join('');
}
