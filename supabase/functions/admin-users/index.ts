// Supabase Edge Function "admin-users": beheerders kunnen het wachtwoord van een collega resetten.
// De collega krijgt een tijdelijk wachtwoord en kiest bij de volgende keer inloggen zelf een nieuw wachtwoord.
// Deploy: Edge Functions > Deploy a new function > Via Editor, naam "admin-users" (Verify JWT mag aan blijven).

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

// Leesbaar tijdelijk wachtwoord zonder verwarrende tekens (geen 0/O, 1/l/I)
function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const s = Array.from(bytes, (b) => abc[b % abc.length]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const { data: who } = await db.auth.getUser(token);
    if (!who?.user) return reply({ error: 'Log eerst in' }, 401);
    const { data: me } = await db.from('profiles').select('is_admin, active').eq('id', who.user.id).maybeSingle();
    if (!me?.is_admin || !me?.active) return reply({ error: 'Alleen beheerders mogen dit' }, 403);

    const { action, user_id } = await req.json().catch(() => ({}));
    if (action !== 'reset' || !user_id) return reply({ error: 'Onbekende opdracht' }, 400);
    if (user_id === who.user.id) return reply({ error: 'Je eigen wachtwoord wijzig je via je profiel' }, 400);

    const password = tempPassword();
    const { error } = await db.auth.admin.updateUserById(user_id, { password });
    if (error) return reply({ error: error.message }, 500);
    await db.from('profiles').update({ must_reset: true }).eq('id', user_id);
    return reply({ password });
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
