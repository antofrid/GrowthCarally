-- 16/12/2026 (D-46) : demande d'Antonio contre le classement Gmail « Promotions » : signature d'un prénom,
-- texte brut sans gras, sans la phrase d'accroche du 1er mail réparateurs. Rejouable sans effet de bord.
alter table public.campaigns alter column sender_name set default 'Thomas – CarAlly';
update public.campaigns set sender_name = 'Thomas – CarAlly' where sender_name = 'L''équipe CarAlly' and status <> 'terminee';
update public.email_templates
   set body = replace(replace(body, E'*De nouveaux clients, à vos tarifs et selon vos disponibilités.*\n\n', ''), '*', ''),
       subject = replace(subject, '*', '')
 where position('*' in body || subject) > 0;
