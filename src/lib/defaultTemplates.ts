// Modèles de départ (copie de la migration S05, pour le mode démo). À relire et adapter.
import type { EmailTemplate } from '../data/types';

export const DEFAULT_TEMPLATES: Omit<EmailTemplate, 'id' | 'updated_at'>[] = [
  { segment: 'repairer', name: "Réparateurs · J0 · Présentation", subject: "CarAlly : des demandes de réparation de professionnels près de {{ville}}", active: true,
    body: "{{salutation}}\n\nJe me permets de vous écrire au sujet de {{entreprise}}. CarAlly met en relation les garages et carrosseries avec des professionnels qui ont des véhicules à faire entretenir ou réparer (artisans, transporteurs, sociétés de services).\n\nVous recevez les demandes de votre secteur, vous envoyez votre devis, et vous restez libre d'accepter ou non.\n\nL'inscription se fait ici : {{lien_inscription}}\n\nJe peux aussi vous appeler pour vous présenter le fonctionnement en quelques minutes, si vous préférez.\n\nBien cordialement,\n{{expediteur}}" },
  { segment: 'repairer', name: "Réparateurs · J7 · Relance", subject: "Re : CarAlly pour {{entreprise}}", active: true,
    body: "{{salutation}}\n\nJe reviens vers vous au sujet de CarAlly, la plateforme qui transmet aux réparateurs les demandes de professionnels ayant des véhicules.\n\nSi le sujet vous intéresse, l'inscription prend quelques minutes : {{lien_inscription}}\nEt si ce n'est pas le bon moment, une simple réponse « non merci » suffit.\n\nBien cordialement,\n{{expediteur}}" },
  { segment: 'repairer', name: "Réparateurs · J15 · Dernier message", subject: "Dernier message au sujet de CarAlly", active: true,
    body: "{{salutation}}\n\nJe ne veux pas encombrer votre boîte : c'est mon dernier message. Si vous souhaitez recevoir des demandes de réparation de professionnels autour de {{ville}}, vous pouvez vous inscrire à tout moment : {{lien_inscription}}\n\nBonne continuation,\n{{expediteur}}" },
  { segment: 'fleet', name: "Professionnels · J0 · Présentation", subject: "Entretien et réparation de vos véhicules près de {{ville}}", active: true,
    body: "{{salutation}}\n\nJe me permets de vous écrire au sujet des véhicules de {{entreprise}}. CarAlly permet aux professionnels de déposer une demande d'entretien ou de réparation et de recevoir les devis de garages de leur secteur.\n\nVous comparez, vous choisissez, et vous gardez l'historique de vos véhicules au même endroit.\n\nPour essayer : {{lien_inscription}}\n\nBien cordialement,\n{{expediteur}}" },
  { segment: 'fleet', name: "Professionnels · J7 · Relance", subject: "Re : vos véhicules et CarAlly", active: true,
    body: "{{salutation}}\n\nJe reviens vers vous au sujet de CarAlly : une demande en ligne, et les garages de votre secteur vous envoient leur devis.\n\nSi cela peut vous être utile : {{lien_inscription}}\nSinon, une simple réponse « non merci » suffit.\n\nBien cordialement,\n{{expediteur}}" },
  { segment: 'fleet', name: "Professionnels · J15 · Dernier message", subject: "Dernier message au sujet de CarAlly", active: true,
    body: "{{salutation}}\n\nC'est mon dernier message à ce sujet. Si vous avez un jour besoin de devis pour l'entretien ou la réparation d'un véhicule de {{entreprise}}, CarAlly reste disponible : {{lien_inscription}}\n\nBonne continuation,\n{{expediteur}}" },
];
