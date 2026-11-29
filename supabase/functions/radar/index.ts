// Supabase Edge Function "radar": de Installatie Radar voor het TV-scherm.
// Haalt de nieuwste koppen op uit de branchefeeds die beheerders instellen in Beheer > TV-scherm
// (instelling "radar_feeds") en voegt ze samen, nieuwste eerst.
// Deploy: Edge Functions > Deploy a new function > Via Editor, naam "radar", Verify JWT uit.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

type Item = { source: string; title: string; date: string; link: string };
let cache: { at: number; key: string; items: Item[] } | null = null;

function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;|&#8217;|&#8216;/g, "'").replace(/&#8211;|&#8212;/g, '-').replace(/&#8220;|&#8221;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
    .trim();
}

async function readFeed(name: string, url: string): Promise<Item[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Overdevest-TV/1.0)', Accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!r.ok) return [];
    const xml = await r.text();
    return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].slice(0, 8).map(([, it]) => {
      const tag = (n: string) => it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] ?? '';
      const d = new Date(decode(tag('pubDate')) || decode(tag('dc:date')));
      return { source: name, title: decode(tag('title')), date: isNaN(+d) ? new Date(0).toISOString() : d.toISOString(), link: decode(tag('link')) };
    }).filter((i) => i.title);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { data } = await db.from('settings').select('value').eq('key', 'radar_feeds').maybeSingle();
  const feeds = (Array.isArray(data?.value) ? data!.value : []) as { name: string; url: string }[];
  const key = JSON.stringify(feeds);

  if (!cache || cache.key !== key || Date.now() - cache.at > 15 * 60 * 1000) {
    const lists = await Promise.all(feeds.filter((f) => f?.url).map((f) => readFeed(f.name || new URL(f.url).hostname, f.url)));
    // Per bron de nieuwste, om en om, zodat één drukke bron niet alles vult
    const sorted = lists.map((l) => l.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6));
    const items: Item[] = [];
    for (let i = 0; i < 6; i++) for (const l of sorted) if (l[i]) items.push(l[i]);
    if (items.length || !cache) cache = { at: Date.now(), key, items };
  }

  return new Response(JSON.stringify(cache.items), {
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  });
});
