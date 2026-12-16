-- Textes d'Antonio du 16/12/2026 ; offre de lancement (commissions offertes, D-070 CarAlly) dans les 3 modèles réparateurs.
-- Met à jour les 6 modèles de départ par leur nom. Rejouable sans effet de bord.
-- Version 2 (16/12, D-40) : accroche et phrases de fin d'Antonio ; *texte* = gras dans WhatsApp (retiré dans Mail).
update public.email_templates set subject = $s$Développez votre clientèle sans changer votre façon de travailler$s$, body = $b${{salutation}}

*De nouveaux clients, à vos tarifs et selon vos disponibilités.*

Je vous contacte pour vous présenter CarAlly, une nouvelle plateforme de mise en relation entre réparateurs automobiles et professionnels ayant des véhicules à entretenir ou à réparer.

Nous développons actuellement notre réseau de réparateurs dans votre secteur.

CarAlly vous permet de :
- trouver de nouveaux clients professionnels ;
- proposer vos propres tarifs et délais ;
- choisir les interventions selon vos disponibilités.

*L'inscription est gratuite, sans abonnement ni engagement.* Et pendant toute la période de lancement, *les commissions sont offertes à tous les réparateurs*, sans limite de réservations.

Vous pouvez découvrir le fonctionnement de CarAlly ici : https://carally.fr/reparateurs

Je suis également disponible par téléphone ou pour un rendez-vous si vous souhaitez que je vous présente le service plus en détail.

Au plaisir d'échanger avec vous et de collaborer prochainement.

Bien cordialement,
{{expediteur}}$b$ where name = 'Réparateurs · J0 · Présentation';

update public.email_templates set subject = $s$Votre atelier et CarAlly$s$, body = $b${{salutation}}

Je me permets de revenir vers vous concernant CarAlly.

Notre objectif est de vous apporter de *nouveaux clients professionnels*, que ce soit pour compléter votre planning ou développer votre activité.

Vous restez libre de fixer vos tarifs et de choisir les interventions qui vous intéressent.

L'inscription est gratuite, sans abonnement ni engagement, et *les commissions sont offertes pendant la période de lancement*, quel que soit le nombre de réservations.

Pour découvrir le service : https://carally.fr/reparateurs

Si vous avez des questions, vous pouvez également me répondre directement afin que nous puissions en discuter.

J'espère que nous aurons bientôt l'occasion de vous apporter de nouveaux clients.

Bien cordialement,
{{expediteur}}$b$ where name = 'Réparateurs · J7 · Relance';

update public.email_templates set subject = $s$Rejoignez le réseau CarAlly$s$, body = $b${{salutation}}

Nous continuons à développer notre réseau de réparateurs autour de {{ville}}.

Même si votre planning est actuellement complet, vous pouvez *rejoindre gratuitement CarAlly* et consulter les demandes d'intervention lorsque vous avez des disponibilités.

Il n'y a aucun abonnement ni engagement, et pendant la période de lancement, *toutes les commissions vous sont offertes*, sans limite de réservations.

Vous trouverez toutes les informations sur notre site : https://carally.fr/reparateurs

Je reste à votre disposition si vous souhaitez échanger.

J'espère que nous aurons bientôt l'occasion de vous apporter de nouveaux clients.

Bien cordialement,
{{expediteur}}$b$ where name = 'Réparateurs · J15 · Dernier message';

update public.email_templates set subject = $s$Entretien et réparation de vos véhicules professionnels$s$, body = $b${{salutation}}

Je vous contacte pour vous présenter CarAlly, un nouveau service qui permet aux entreprises de trouver des réparateurs automobiles et de *comparer leurs devis*.

Que ce soit pour de la mécanique, de l'entretien, de la carrosserie ou toute autre intervention, il vous suffit de publier votre demande pour que les réparateurs intéressés puissent vous proposer leurs tarifs et leurs disponibilités.

Vous choisissez ensuite librement le réparateur qui vous convient.

L'inscription, la publication des demandes et la comparaison des devis sont *entièrement gratuites, sans abonnement ni engagement*.

Vous pouvez découvrir notre service sur https://carally.fr

Je suis également disponible par téléphone ou pour un rendez-vous si vous souhaitez en savoir davantage.

Bien cordialement,
{{expediteur}}$b$ where name = 'Professionnels · J0 · Présentation';

update public.email_templates set subject = $s$Vos prochaines réparations automobiles$s$, body = $b${{salutation}}

Je reviens vers vous concernant CarAlly, notre service de mise en relation avec des réparateurs automobiles.

Lors de votre prochaine réparation, vous pourrez *publier gratuitement votre demande* et comparer les propositions de différents réparateurs, sans avoir à les contacter individuellement.

Vous pouvez bien entendu continuer à travailler avec vos garages habituels et utiliser CarAlly uniquement lorsque vous en avez besoin.

Le service est *gratuit pour votre entreprise*, sans abonnement ni engagement.

Plus d'informations sur https://carally.fr

Bien cordialement,
{{expediteur}}$b$ where name = 'Professionnels · J7 · Relance';

update public.email_templates set subject = $s$CarAlly pour vos véhicules professionnels$s$, body = $b${{salutation}}

Même si vous travaillez déjà avec un garage habituel ou que vous n'avez pas de réparation à prévoir actuellement, CarAlly peut constituer une *solution complémentaire* pour votre entreprise.

En cas d'indisponibilité de votre réparateur ou simplement pour comparer un devis, vous pouvez *publier gratuitement une demande* auprès de notre réseau.

Aucun abonnement ni engagement.

Vous pouvez découvrir le service et créer votre compte sur https://carally.fr

Je reste disponible si vous souhaitez en discuter.

Bien cordialement,
{{expediteur}}$b$ where name = 'Professionnels · J15 · Dernier message';

select name, left(subject, 60) as objet from public.email_templates order by name;
