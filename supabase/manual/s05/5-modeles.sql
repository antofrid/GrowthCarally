-- ---------------------------------------------------------------------------
-- Modèles de départ (à relire et adapter ; aucune promesse chiffrée sur CarAlly).
-- ---------------------------------------------------------------------------
insert into public.email_templates(segment, name, subject, body, created_by) values
('repairer', 'Réparateurs · J0 · Présentation', 'CarAlly : des demandes de réparation de professionnels près de {{ville}}',
'{{salutation}}

Je me permets de vous écrire au sujet de {{entreprise}}. CarAlly met en relation les garages et carrosseries avec des professionnels qui ont des véhicules à faire entretenir ou réparer (artisans, transporteurs, sociétés de services).

Vous recevez les demandes de votre secteur, vous envoyez votre devis, et vous restez libre d''accepter ou non.

L''inscription se fait ici : {{lien_inscription}}

Je peux aussi vous appeler pour vous présenter le fonctionnement en quelques minutes, si vous préférez.

Bien cordialement,
{{expediteur}}', null),
('repairer', 'Réparateurs · J7 · Relance', 'Re : CarAlly pour {{entreprise}}',
'{{salutation}}

Je reviens vers vous au sujet de CarAlly, la plateforme qui transmet aux réparateurs les demandes de professionnels ayant des véhicules.

Si le sujet vous intéresse, l''inscription prend quelques minutes : {{lien_inscription}}
Et si ce n''est pas le bon moment, une simple réponse « non merci » suffit.

Bien cordialement,
{{expediteur}}', null),
('repairer', 'Réparateurs · J15 · Dernier message', 'Dernier message au sujet de CarAlly',
'{{salutation}}

Je ne veux pas encombrer votre boîte : c''est mon dernier message. Si vous souhaitez recevoir des demandes de réparation de professionnels autour de {{ville}}, vous pouvez vous inscrire à tout moment : {{lien_inscription}}

Bonne continuation,
{{expediteur}}', null),
('fleet', 'Professionnels · J0 · Présentation', 'Entretien et réparation de vos véhicules près de {{ville}}',
'{{salutation}}

Je me permets de vous écrire au sujet des véhicules de {{entreprise}}. CarAlly permet aux professionnels de déposer une demande d''entretien ou de réparation et de recevoir les devis de garages de leur secteur.

Vous comparez, vous choisissez, et vous gardez l''historique de vos véhicules au même endroit.

Pour essayer : {{lien_inscription}}

Bien cordialement,
{{expediteur}}', null),
('fleet', 'Professionnels · J7 · Relance', 'Re : vos véhicules et CarAlly',
'{{salutation}}

Je reviens vers vous au sujet de CarAlly : une demande en ligne, et les garages de votre secteur vous envoient leur devis.

Si cela peut vous être utile : {{lien_inscription}}
Sinon, une simple réponse « non merci » suffit.

Bien cordialement,
{{expediteur}}', null),
('fleet', 'Professionnels · J15 · Dernier message', 'Dernier message au sujet de CarAlly',
'{{salutation}}

C''est mon dernier message à ce sujet. Si vous avez un jour besoin de devis pour l''entretien ou la réparation d''un véhicule de {{entreprise}}, CarAlly reste disponible : {{lien_inscription}}

Bonne continuation,
{{expediteur}}', null);

insert into supabase_migrations.schema_migrations(version, name) values ('20261218000001', 's05_campagnes');
