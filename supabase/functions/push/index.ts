// Supabase Edge Function "push": stuurt pushmeldingen naar telefoons van collega's.
// De database stuurt een seintje ({table, op, id}) bij nieuwe gebeurtenissen (zie push_event in schema.sql).
// De functie leest de gebeurtenis zelf opnieuw uit de database en stuurt elke melding maar één keer.
// De VAPID-sleutels maakt de functie de eerste keer zelf aan en bewaart ze in app_secrets.
// Deploy: Edge Functions > Deploy a new function > Via Editor, naam "push", Verify JWT uit.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

type Msg = { key: string; to: string[]; pref: string; title: string; body: string; url: string };

const first = (n?: string | null) => (n || '').split(' ')[0] || 'Een collega';
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const hm = (t: string) => new Date(t).toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });
const dayName = (t: string) => new Date(t).toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' });

let ready = false;
async function vapid(): Promise<string> {
  let { data } = await db.from('app_secrets').select('value').eq('key', 'vapid').maybeSingle();
  if (!data) {
    const keys = webpush.generateVAPIDKeys();
    await db.from('app_secrets').upsert({ key: 'vapid', value: keys }, { onConflict: 'key', ignoreDuplicates: true });
    ({ data } = await db.from('app_secrets').select('value').eq('key', 'vapid').single());
  }
  const keys = data!.value as { publicKey: string; privateKey: string };
  if (!ready) {
    webpush.setVapidDetails('https://lucashoekstra0-wq.github.io/overdevest-app/', keys.publicKey, keys.privateKey);
    const { data: pub } = await db.from('settings').select('value').eq('key', 'vapid_public').maybeSingle();
    if (pub?.value !== keys.publicKey) await db.from('settings').upsert({ key: 'vapid_public', value: keys.publicKey });
    ready = true;
  }
  return keys.publicKey;
}

async function members(except?: string | null) {
  const { data } = await db.from('profiles').select('id, is_admin').eq('active', true);
  return (data ?? []).filter((p) => p.id !== except);
}

async function events(table: string, op: string, id: string): Promise<Msg[]> {
  if (table === 'coffee_requests') {
    const { data: r } = await db.from('coffee_requests').select('*, rooms(name), requester_p:profiles!coffee_requests_requester_fkey(full_name), handler_p:profiles!coffee_requests_handler_fkey(full_name)').eq('id', id).maybeSingle();
    if (!r) return [];
    const room = r.rooms?.name ? ` in ${r.rooms.name}` : '';
    if (op === 'INSERT') {
      const n = Object.values(r.items ?? {}).reduce((a: number, b) => a + Number(b), 0);
      const { data: away } = await db.from('presence').select('user_id').eq('day', today()).in('status', ['thuis', 'vrij']);
      const skip = new Set((away ?? []).map((a) => a.user_id));
      const to = (await members(r.requester)).map((p) => p.id).filter((u) => !skip.has(u));
      return [{ key: `koffie:${id}:nieuw`, to, pref: 'koffie', title: 'Koffie gevraagd', body: `${first(r.requester_p?.full_name)} vraagt ${n} drankje${n === 1 ? '' : 's'}${room}. Wie pakt het op?`, url: '#/koffie' }];
    }
    const text: Record<string, string> = {
      geaccepteerd: `${first(r.handler_p?.full_name)} pakt je koffie op`,
      onderweg: `${first(r.handler_p?.full_name)} komt eraan met de koffie`,
      gebracht: 'Je koffie is gebracht. Geniet ervan!',
    };
    if (!text[r.status] || r.handler === r.requester) return [];
    return [{ key: `koffie:${id}:${r.status}`, to: [r.requester], pref: 'koffie', title: 'Koffie', body: text[r.status], url: '#/koffie' }];
  }

  if (table === 'duties') {
    const [day, kind] = id.split('|');
    if (day !== today()) return [];
    const { data: r } = await db.from('duties').select('*').eq('day', day).eq('kind', kind).maybeSingle();
    if (!r || r.done) return [];
    const what = kind === 'tafel' ? 'dekt vandaag de lunchtafel' : 'staat vandaag bij de airfryer';
    const out: Msg[] = [{ key: `beurt:${day}:${kind}:${r.user_id}`, to: [r.user_id], pref: 'lunch', title: 'Lunchroulette', body: `Jij ${what}.`, url: '#/lunch' }];
    if (r.original_user && r.original_user !== r.user_id) {
      const { data: p } = await db.from('profiles').select('full_name').eq('id', r.user_id).maybeSingle();
      out.push({ key: `overgenomen:${day}:${kind}:${r.user_id}`, to: [r.original_user], pref: 'lunch', title: 'Lunchroulette', body: `${first(p?.full_name)} neemt jouw beurt over. Top!`, url: '#/lunch' });
    }
    return out;
  }

  if (table === 'activities') {
    const { data: a } = await db.from('activities').select('*').eq('id', id).maybeSingle();
    if (!a) return [];
    const to = (await members(a.created_by)).map((p) => p.id);
    return [{ key: `activiteit:${id}`, to, pref: 'agenda', title: `Nieuw: ${a.title}`, body: `${dayName(a.starts_at)} om ${hm(a.starts_at)}${a.location ? ` · ${a.location}` : ''}. Meld je aan in de app.`, url: '#/agenda' }];
  }

  if (table === 'polls') {
    const { data: p } = await db.from('polls').select('*').eq('id', id).maybeSingle();
    if (!p) return [];
    const to = (await members(p.created_by)).map((x) => x.id);
    return [{ key: `poll:${id}`, to, pref: 'agenda', title: 'Nieuwe poll', body: `${p.question} Stem in de app.`, url: '#/agenda' }];
  }

  if (table === 'points') {
    const { data: p } = await db.from('points').select('*').eq('id', id).maybeSingle();
    if (!p || p.amount <= 0) return [];
    return [{ key: `punten:${id}`, to: [p.user_id], pref: 'werknemer', title: `+${p.amount} punt${p.amount === 1 ? '' : 'en'}`, body: p.reason || 'Goed bezig!', url: '#/werknemer' }];
  }

  if (table === 'profiles') {
    const { data: p } = await db.from('profiles').select('*').eq('id', id).maybeSingle();
    if (!p || p.active) return [];
    const to = (await members()).filter((m) => m.is_admin).map((m) => m.id);
    return [{ key: `account:${id}`, to, pref: 'beheer', title: 'Nieuw account', body: `${p.full_name} wacht op goedkeuring.`, url: '#/beheer' }];
  }

  if (table === 'ideas') {
    const { data: i } = await db.from('ideas').select('*, profiles(full_name)').eq('id', id).maybeSingle();
    if (!i) return [];
    if (op === 'UPDATE') {
      // De directie legt een idee voor: iedereen mag stemmen
      if (!i.open) return [];
      const to = (await members(i.author)).map((m) => m.id);
      return [
        { key: `idee-open:${id}`, to, pref: 'beheer', title: 'Stem mee op een idee', body: i.body.slice(0, 140), url: '#/' },
        { key: `idee-open-auteur:${id}`, to: [i.author], pref: 'beheer', title: 'Je idee wordt voorgelegd', body: 'De directie vraagt collega\'s om te stemmen op je idee.', url: '#/' },
      ];
    }
    const to = (await members(i.author)).filter((m) => m.is_admin).map((m) => m.id);
    return [{ key: `idee:${id}`, to, pref: 'beheer', title: `Nieuw idee van ${first(i.profiles?.full_name)}`, body: i.body.slice(0, 140), url: '#/beheer' }];
  }
  return [];
}

async function send(m: Msg) {
  if (!m.to.length) return 0;
  const { error: dup } = await db.from('push_log').insert({ key: m.key });
  if (dup) return 0; // al verstuurd
  const { data: profs } = await db.from('profiles').select('id, notify').in('id', m.to);
  const allowed = new Set((profs ?? []).filter((p) => (p.notify ?? {})[m.pref] !== false).map((p) => p.id));
  const { data: subs } = await db.from('push_subs').select('*').in('user_id', [...allowed]);
  const payload = JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.key });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);
    }
  }));
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const body = await req.json().catch(() => ({}));
    const publicKey = await vapid();
    if (body.type === 'init') return reply({ publicKey });

    if (body.type === 'test') {
      const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
      const { data } = await db.auth.getUser(token);
      if (!data?.user) return reply({ error: 'Log eerst in' }, 401);
      const { data: subs } = await db.from('push_subs').select('*').eq('user_id', data.user.id);
      let sent = 0;
      for (const s of subs ?? []) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: 'Overdevest App', body: 'Meldingen staan aan. Zo ziet een melding eruit!', url: '#/profiel', tag: 'test' }), { TTL: 600 });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);
        }
      }
      return reply({ sent });
    }

    if (!body.table || !body.id) return reply({ error: 'table en id nodig' }, 400);
    const msgs = await events(String(body.table), String(body.op ?? ''), String(body.id));
    let sent = 0;
    for (const m of msgs) sent += await send(m);
    // Opruimen: logboek ouder dan 30 dagen
    await db.from('push_log').delete().lt('created_at', new Date(Date.now() - 30 * 86400000).toISOString());
    return reply({ messages: msgs.length, sent });
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
