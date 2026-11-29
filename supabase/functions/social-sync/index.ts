// Supabase Edge Function "social-sync": haalt automatisch de nieuwste posts van Overdevest op.
// - Instagram: de JSON-feed van Behold (behold.so), zet de link in Beheer > LinkedIn & Insta
// - LinkedIn: een RSS- of JSON-feed van RSS.app (rss.app), zet de link ook daar
// Draait elke 2 uur via pg_cron (zie supabase/social-sync.sql). Een beheerder kan ook "Nu ophalen" kiezen.
// Deploy: Edge Functions > Deploy a new function > Via Editor, naam "social-sync", Verify JWT uit.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const MIN_GAP_MS = 20 * 60 * 1000; // niet vaker dan eens per 20 minuten (spaart het gratis tegoed van de feeds)
const KEEP = 6;

type Item = { external_id: string; platform: 'instagram' | 'linkedin'; url: string; body: string; image_url: string; posted_on: string };

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

function clean(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 400);
}
const day = (d: string | undefined) => {
  const t = d ? new Date(d) : new Date();
  return (isNaN(+t) ? new Date() : t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
};

// Behold JSON-feed: { posts: [...] } (nieuw) of [...] (oud)
function parseBehold(j: any): Item[] {
  const posts = Array.isArray(j) ? j : (j?.posts ?? []);
  return posts.map((p: any) => ({
    external_id: 'ig:' + p.id,
    platform: 'instagram' as const,
    url: p.permalink ?? '',
    body: clean(p.prunedCaption ?? p.caption ?? ''),
    image_url: p.sizes?.medium?.mediaUrl ?? (p.mediaType === 'VIDEO' ? p.thumbnailUrl : p.mediaUrl) ?? p.thumbnailUrl ?? '',
    posted_on: day(p.timestamp),
  }));
}

// RSS.app: JSON Feed ({ items: [...] }) of RSS-XML
function parseFeed(text: string): Item[] {
  const t = text.trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    return (j.items ?? []).map((i: any) => ({
      external_id: 'li:' + (i.id ?? i.url),
      platform: 'linkedin' as const,
      url: i.url ?? '',
      body: clean(i.content_text ?? i.summary ?? i.title ?? i.content_html ?? ''),
      image_url: i.image ?? i.banner_image ?? i.attachments?.[0]?.url ?? '',
      posted_on: day(i.date_published ?? i.date_modified),
    }));
  }
  return [...t.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = (n: string) => it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] ?? '';
    const img = it.match(/<(?:media:content|media:thumbnail|enclosure)[^>]*url="([^"]+)"/)?.[1]
      ?? clean(tag('description')).match(/https?:\/\/\S+\.(?:jpe?g|png|webp)/i)?.[0]
      ?? tag('description').match(/<img[^>]+src="([^"]+)"/)?.[1] ?? '';
    const link = clean(tag('link'));
    return {
      external_id: 'li:' + (clean(tag('guid')) || link),
      platform: 'linkedin' as const,
      url: link,
      body: clean(tag('description') || tag('title')),
      image_url: img.replace(/&amp;/g, '&'),
      posted_on: day(clean(tag('pubDate'))),
    };
  });
}

// Afbeelding kopiëren naar onze eigen opslag (links van LinkedIn verlopen na een tijdje)
async function keepImage(item: Item): Promise<string> {
  if (!item.image_url) return '';
  try {
    const r = await fetch(item.image_url);
    if (!r.ok) return item.image_url;
    const type = r.headers.get('content-type') ?? 'image/jpeg';
    if (!type.startsWith('image/')) return item.image_url;
    const path = `social/auto-${item.external_id.replace(/[^a-z0-9]+/gi, '-').slice(0, 80)}.${type.includes('png') ? 'png' : 'jpg'}`;
    const { error } = await db.storage.from('public-media').upload(path, await r.arrayBuffer(), { contentType: type, upsert: true });
    if (error) return item.image_url;
    return db.storage.from('public-media').getPublicUrl(path).data.publicUrl;
  } catch { return item.image_url; }
}

async function isAdmin(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return false;
  const { data: p } = await db.from('profiles').select('is_admin, active').eq('id', data.user.id).maybeSingle();
  return !!(p?.is_admin && p?.active);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  const { data: rows, error: readError } = await db.from('settings').select('key, value').in('key', ['instagram_feed', 'linkedin_feed', 'social_sync']);
  if (readError) return reply({ error: 'instellingen lezen lukte niet: ' + readError.message }, 500);
  const s = Object.fromEntries((rows ?? []).map((r) => [r.key, r.value]));
  const last = s.social_sync?.at ? Date.parse(s.social_sync.at) : 0;
  const force = (await req.json().catch(() => ({})))?.force === true && await isAdmin(req);
  if (!force && Date.now() - last < MIN_GAP_MS) return reply({ skipped: true, last: s.social_sync });

  const result: Record<string, string> = {};
  // Per platform één of meer links (één per regel)
  const links = (v: unknown) => (typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : []);
  const feeds: [string, 'instagram' | 'linkedin'][] = [
    ...links(s.instagram_feed).map((u) => [u, 'instagram'] as [string, 'instagram']),
    ...links(s.linkedin_feed).map((u) => [u, 'linkedin'] as [string, 'linkedin']),
  ];
  const parts: Record<string, string[]> = { instagram: [], linkedin: [] };
  for (const [url, platform] of feeds) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Overdevest-App/1.0', Accept: 'application/json, application/rss+xml, application/xml, text/xml' } });
      if (!r.ok) throw new Error(`feed gaf ${r.status}`);
      const text = await r.text();
      const items = (platform === 'instagram' ? parseBehold(JSON.parse(text)) : parseFeed(text))
        .filter((i) => i.external_id && (i.url || i.body)).slice(0, KEEP);
      if (!items.length) throw new Error('geen posts gevonden in de feed');
      const { data: known } = await db.from('social_highlights').select('external_id').in('external_id', items.map((i) => i.external_id));
      const have = new Set((known ?? []).map((k) => k.external_id));
      const fresh = items.filter((i) => !have.has(i.external_id));
      for (const i of fresh) i.image_url = await keepImage(i);
      if (fresh.length) {
        const { error } = await db.from('social_highlights').insert(fresh);
        if (error) throw new Error(error.message);
      }
      parts[platform].push(`ok, ${fresh.length} nieuw`);
    } catch (e) {
      parts[platform].push('fout: ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  for (const p of ['instagram', 'linkedin']) {
    const l = parts[p];
    result[p] = !l.length ? 'uit' : l.length === 1 ? l[0] : l.map((t, i) => `feed ${i + 1} ${t}`).join('; ');
  }

  const status = { at: new Date().toISOString(), ...result };
  const { error: saveError } = await db.from('settings').upsert({ key: 'social_sync', value: status });
  if (saveError) return reply({ ...status, error: 'status opslaan lukte niet: ' + saveError.message }, 500);
  return reply(status);
});
