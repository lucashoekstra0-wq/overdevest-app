-- Elke 2 uur automatisch de nieuwste LinkedIn- en Instagram-posts ophalen.
-- Eenmalig uitvoeren in Supabase > SQL Editor (na het plaatsen van de functie "social-sync").
-- Pas de projectlink aan als je een ander Supabase-project gebruikt.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('social-sync') where exists (select 1 from cron.job where jobname = 'social-sync');
select cron.schedule('social-sync', '7 */2 * * *', $$
  select net.http_post(
    url := 'https://fqrahjovljxagspzqtzs.supabase.co/functions/v1/social-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
