-- Eenmalig uitvoeren in Supabase > SQL Editor, na schema.sql en na het plaatsen van de functie "push".
-- Pas de projectlink aan als je een ander Supabase-project gebruikt.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Pushmeldingen aanzetten
update public.settings set value = to_jsonb('https://fqrahjovljxagspzqtzs.supabase.co/functions/v1/push'::text)
where key = 'push_url';

-- Lunchroulette automatisch: op werkdagen elke 10 minuten tussen 8 en 14 uur (de functie wacht zelf op de roulettetijd)
select cron.unschedule('roulette') where exists (select 1 from cron.job where jobname = 'roulette');
select cron.schedule('roulette', '*/10 6-12 * * 1-5', $$ select public.run_roulette(); $$);
