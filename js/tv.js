import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { holidayOn, upcomingHolidays } from './holidays.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const firstName = (n) => String(n || '').split(' ')[0];
const DAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const key = new URLSearchParams(location.search).get('key') || '';

// Lijn-iconen in plaats van emoji's
const PATHS = {
  crown: '<path d="M2 8l5 4 5-7 5 7 5-4-2 11H4z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  partly: '<path d="M8 4.5a4 4 0 0 1 6.3 2.4"/><path d="M3.5 8.5h1.5M6 3l1 1.2"/><path d="M7 19h10a4 4 0 0 0 .3-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 19z"/>',
  cloud: '<path d="M7 19h10a4.5 4.5 0 0 0 .4-9 6 6 0 0 0-11.6 1.6A3.8 3.8 0 0 0 7 19z"/>',
  fog: '<path d="M4 9h16M2 13h20M4 17h16"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .3-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  snow: '<path d="M7 14h10a4 4 0 0 0 .3-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z"/><path d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01"/>',
  storm: '<path d="M7 14h10a4 4 0 0 0 .3-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z"/><path d="M12 15l-2 4h3l-2 4"/>'
};
const ico = (n, size = 40, color = 'currentColor') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0">${PATHS[n] || ''}</svg>`;
const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' };

// ---- Schaal 1920x1080 naar elk scherm ----
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  const st = $('stage');
  st.style.transform = `scale(${s})`;
  st.style.left = `${(innerWidth - 1920 * s) / 2}px`;
  st.style.top = `${(innerHeight - 1080 * s) / 2}px`;
}
addEventListener('resize', fit); fit();

// ---- Klok ----
function clock() {
  const n = new Date();
  $('clock').textContent = hm(n);
  const d = n.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('date').textContent = d.charAt(0).toUpperCase() + d.slice(1);
  const h = n.getHours();
  $('greet').textContent = h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond';
}
setInterval(clock, 1000); clock();

// ---- Gegevens uit de app ----
let data = null, slides = [], slideIdx = 0, socialIdx = 0, clockSkew = 0;

async function loadFeed() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/tv_feed`, { method: 'POST', headers, body: JSON.stringify({ k: key }) });
    if (!r.ok) throw new Error(r.status === 400 || r.status === 404 ? 'Ongeldige of verlopen TV-link. Vraag een nieuwe link aan via Beheer > TV-scherm.' : 'Geen verbinding');
    // Klok van de TV kan afwijken: reken met de tijd van de server
    const server = Date.parse(r.headers.get('date') || '');
    if (!isNaN(server)) clockSkew = server - Date.now();
    const first = !data;
    data = await r.json();
    $('error').style.display = 'none';
    paint();
    if (first) loadWeather();
  } catch (e) {
    if (!data) { $('error').style.display = 'flex'; $('error').textContent = e.message; }
  }
}

function paint() {
  const d = data;
  const now = Date.now() + clockSkew;

  // ---- Ruimtes ----
  $('rooms').innerHTML = (d.rooms || []).map(r => {
    const list = (r.today || []).filter(b => new Date(b.end) > now);
    const cur = list.find(b => new Date(b.start) <= now);
    const next = list.find(b => new Date(b.start) > now);
    const soon = !cur && next && new Date(next.start) - now <= 15 * 60000; // begint binnen 15 minuten
    const status = cur ? `bezet tot ${hm(cur.end)}` : soon ? `gereserveerd ${hm(next.start)}` : next ? `vrij tot ${hm(next.start)}` : 'vrij';
    const upcoming = list.filter(b => b !== cur).slice(0, cur ? 0 : 1); // compact: nu, of de eerstvolgende
    return `<li class="room" style="flex-wrap:wrap"><span class="dot" style="background:${cur ? '#E5482D' : soon ? '#F2A33A' : '#0FA3B8'}"></span>
      <span style="flex:1;font-size:24px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.name)}</span>
      <span style="font-size:20px;color:${cur ? '#C9D7E4' : '#9EE3EC'};white-space:nowrap">${status}</span>
      ${cur || upcoming.length ? `<span style="flex-basis:100%;padding-left:30px;font-size:20px;color:#C9D7E4;line-height:1.35">
        ${cur ? `<span style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Nu: ${esc(cur.title)}${cur.who ? ` · ${esc(cur.who)}` : ''}${list.find(b => b !== cur) ? ` · daarna ${hm(list.find(b => b !== cur).start)}` : ''}</span>` : ''}
        ${upcoming.map(b => `<span style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${hm(b.start)}–${hm(b.end)} ${esc(b.title)}${b.who ? ` · ${esc(b.who)}` : ''}</span>`).join('')}
      </span>` : ''}</li>`;
  }).join('');

  // ---- Vandaag ----
  const todayDate = new Date(now);
  const todayKey = dayKey(todayDate);
  const week = (d.week || []).map(w => ({ ...w, at: new Date(w.at) }));
  const today = [];
  const hol = holidayOn(todayDate);
  if (hol) today.push(['Feestdag', hol]);
  (d.birthdays || []).filter(b => b.date === d.today).forEach(b => today.push(['Jarig', firstName(b.name)]));
  const from = d.duties_from || {};
  if (d.duties?.tafel) today.push(['Tafel', `${firstName(d.duties.tafel)}${from.tafel ? ` (nam over van ${firstName(from.tafel)})` : ''}`]);
  if (d.snack_day && d.duties?.airfryer) today.push(['Airfryer', `${firstName(d.duties.airfryer)}${from.airfryer ? ` (nam over van ${firstName(from.airfryer)})` : ''}`]);
  (d.agenda || []).forEach(a => today.push([hm(a.time), a.title + (a.location ? ` · ${a.location}` : '')]));
  $('agenda').innerHTML = today.length
    ? today.slice(0, 4).map(([t, s]) => `<li class="wk"><strong>${esc(t)}</strong><span class="clamp" style="-webkit-line-clamp:1">${esc(s)}</span></li>`).join('')
    : '<li class="muted" style="font-size:22px">Geen bijzonderheden</li>';

  // ---- Deze week (morgen t/m 6 dagen vooruit) ----
  const rows = [];
  upcomingHolidays(7, todayDate).filter(h => dayKey(h.date) !== todayKey).forEach(h => rows.push({ at: h.date, t: h.name }));
  week.filter(w => dayKey(w.at) !== todayKey).forEach(w => rows.push({
    at: w.at,
    t: w.kind === 'verjaardag' ? `${firstName(w.title)} jarig` : `${hm(w.at)} ${w.title}${w.location ? ` · ${w.location}` : ''}${w.going ? ` (${w.going})` : ''}`
  }));
  (d.polls || []).filter(p => p.closes_at).forEach(p => rows.push({ at: new Date(p.closes_at), t: `Poll sluit: ${p.question}` }));
  rows.sort((a, b) => a.at - b.at);
  $('week').innerHTML = rows.length
    ? rows.slice(0, 4).map(r => `<li class="wk"><strong>${DAYS[r.at.getDay()]} ${r.at.getDate()}</strong><span class="clamp" style="-webkit-line-clamp:1">${esc(r.t)}</span></li>`).join('')
    : '<li class="muted" style="font-size:22px">Nog niets gepland</li>';

  // ---- Collega van de week + darts ----
  const w = d.last_winner, dc = d.darts_champ;
  $('winner').innerHTML = w || dc ? `<div style="display:flex;gap:12px;margin-top:14px">
      ${w ? winnerTile('crown', firstName(w.name), `collega vorige week · ${w.points} pt`) : ''}
      ${dc ? winnerTile('target', firstName(dc.name), `dartkampioen · ${dc.wins} winst`) : ''}</div>`
    : `<div class="muted" style="font-size:22px;margin-top:10px">Verdien punten met klusjes, koffie en de lunchtafel!</div>`;
  const medal = ['#FFC857', '#C9D2DC', '#E9A27A'];
  const row = (name, val, i) => `<li class="rank">
      <span class="badge sm" style="${i < 3 ? `background:${medal[i]};color:#0B2E4F` : ''}">${i + 1}</span>
      <span style="flex:1;font-size:24px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(firstName(name))}</span>
      <span style="font-size:20px;font-weight:700;color:#9EE3EC">${val}</span></li>`;
  $('ranking').innerHTML = (d.ranking || []).slice(0, 4).map((r, i) => row(r.name, `${r.points} pt`, i)).join('')
    || '<li class="muted" style="font-size:20px">Nog geen punten</li>';
  $('darts').innerHTML = (d.darts_ranking || []).filter(r => r.wins > 0 || r.played > 0).slice(0, 4).map((r, i) => row(r.name, `${r.wins}/${r.played}`, i)).join('')
    || '<li class="muted" style="font-size:20px">Nog geen potjes</li>';

  buildSlides(now);
  buildSocial();
}

function winnerTile(ic, name, sub) {
  return `<div style="flex:1;display:flex;align-items:center;gap:12px;padding:12px 14px;background:#0B2E4F;border-radius:18px;min-width:0">
    ${ico(ic, 36, '#FFC857')}
    <span style="min-width:0"><strong class="display" style="display:block;font-size:36px;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(name)}</strong>
    <span class="muted" style="font-size:18px">${esc(sub)}</span></span></div>`;
}

// ---- LinkedIn / Instagram (laatste 2 maanden), om de beurt ----
let socialItems = [];
function buildSocial() {
  socialItems = (data.social || []).map(p => ({ kind: p.platform, img: p.image_url, body: p.body }));
  paintSocial();
}

function paintSocial() {
  const el = $('socialcard');
  if (!socialItems.length) {
    el.innerHTML = `<div class="eyebrow" style="color:#0B7285">Volg Overdevest</div>
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:12px;font-size:30px;font-weight:600">
        <span>Volg ons op LinkedIn en Instagram</span><span style="font-size:22px;color:#4A5A6B">linkedin.com/company/overdevestadviseurs</span></div>`;
    return;
  }
  const p = socialItems[socialIdx % socialItems.length];
  const li = p.kind === 'linkedin';
  // De eerste 6 woorden groot als kop, de rest klein (hoeft niet van afstand leesbaar)
  const words = String(p.body || '').trim().split(/\s+/).filter(Boolean);
  const head = words.slice(0, 6).join(' ') + (words.length > 6 ? '…' : '');
  const rest = words.slice(6).join(' ');
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div class="eyebrow" style="color:#0B7285">Volg Overdevest</div>
      <span style="font-size:20px;font-weight:700;color:#fff;border-radius:14px;padding:6px 14px;background:${li ? '#0B2E4F' : '#C93A1F'}">${li ? 'LinkedIn' : 'Instagram'}</span>
    </div>
    ${p.img ? `<img src="${esc(p.img)}" alt="" style="flex:1;min-height:0;width:100%;object-fit:cover;margin-top:14px;border-radius:18px">` : ''}
    <div style="font-size:26px;font-weight:700;line-height:1.25;margin-top:14px;flex-shrink:0">${esc(head)}</div>
    ${rest ? `<div class="clamp" style="-webkit-line-clamp:${p.img ? 2 : 10};font-size:17px;font-weight:500;line-height:1.4;color:#4A5A6B;margin-top:6px;flex-shrink:0">${esc(rest)}</div>` : ''}`;
}

// Foto's bij berichten uit de app (privé opslag; de TV mag foto's van de laatste 30 dagen zien)
const photoCache = new Map(); // pad -> object-URL, 'laden' of ''
async function loadPhoto(path) {
  if (photoCache.has(path)) return;
  photoCache.set(path, 'laden');
  try {
    const r = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/photos/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (!r.ok) throw new Error();
    photoCache.set(path, URL.createObjectURL(await r.blob()));
    lastSig = ''; buildSlides(Date.now() + clockSkew);
  } catch { photoCache.set(path, ''); }
}

// ---- Spotlight (midden) ----
function buildSlides(now) {
  const d = data;
  slides = [];
  const hour = new Date(now).getHours();

  // Lunch: wie dekt de tafel, airfryer op snackdag
  if (hour < 15 && (d.duties?.tafel || d.snack_day)) {
    const totals = Object.entries(d.snack_totals || {}).map(([k, v]) => `${v}× ${k.toLowerCase()}`).join(' · ');
    const t = d.duties?.tafel ? firstName(d.duties.tafel) : null, a = d.duties?.airfryer ? firstName(d.duties.airfryer) : null;
    const from = d.duties_from || {};
    slides.push(`<div class="slide" style="background:${d.snack_day ? '#C93A1F' : '#123A60'}">
      <span class="ring" style="right:-80px;top:-90px;width:380px;height:420px;border-width:56px;border-color:${d.snack_day ? '#0B2E4F' : '#E5482D'};border-radius:96px"></span>
      <div class="eyebrow" style="position:relative;color:#fff">${d.snack_day ? 'Airfryer-lunch' : 'Lunch vandaag'}${d.lunch_count ? ` · ${d.lunch_count} eten mee` : ''}${from.tafel ? ` · overgenomen van ${esc(firstName(from.tafel))}` : ''}</div>
      <div class="big" style="position:relative">${t ? `${esc(t)} dekt<br>de tafel` : 'Kroket of<br>frikandel?'}</div>
      <div class="sub" style="position:relative">${a ? `Airfryer: ${esc(a)}${from.airfryer ? ` (nam over van ${esc(firstName(from.airfryer))})` : ''}` : ''}${a && (totals || d.snack_day) ? ' · ' : ''}${d.snack_day ? (totals ? esc(totals) : `Bestel in de app vóór ${esc(d.lunch_deadline)}`) : ''}${!a && !d.snack_day ? 'Niet gekund? Neem een beurt over in de app en verdien punten' : ''}</div></div>`);
  }

  // Polls
  (d.polls || []).forEach(p => {
    const total = p.votes || 0;
    const opts = [...(p.options || [])].sort((x, y) => y.votes - x.votes).slice(0, 4);
    slides.push(`<div class="slide" style="background:#0FA3B8;color:#0B2E4F;justify-content:center">
      <div class="eyebrow" style="color:#0B2E4F">Poll · stem in de app${p.closes_at ? ` · sluit ${new Date(p.closes_at).toLocaleDateString('nl-NL', { weekday: 'long' })}` : ''}</div>
      <div class="big" style="font-size:72px;margin-bottom:28px">${esc(p.question)}</div>
      ${opts.map(o => { const pct = total ? Math.round(o.votes / total * 100) : 0; return `
        <div style="position:relative;background:rgba(255,255,255,.35);border-radius:18px;height:64px;margin-top:12px;overflow:hidden">
          <div style="position:absolute;inset:0 auto 0 0;width:${pct}%;background:#fff"></div>
          <div style="position:relative;display:flex;justify-content:space-between;align-items:center;height:100%;padding:0 22px;font-size:30px;font-weight:700"><span>${esc(o.label)}</span><span>${pct}%</span></div>
        </div>`; }).join('')}
      <div style="font-size:24px;margin-top:16px;font-weight:600">${total} stem${total === 1 ? '' : 'men'}</div></div>`);
  });

  // Activiteiten (eerstvolgende 2 deze week)
  (d.week || []).filter(w => w.kind === 'activiteit').slice(0, 2).forEach(a => {
    const t = new Date(a.at);
    slides.push(`<div class="slide" style="background:#123A60">
      <span style="position:absolute;right:150px;top:-10px;width:56px;height:170px;background:#0FA3B8;transform:skewX(22deg);transform-origin:bottom"></span>
      <span style="position:absolute;right:230px;top:-10px;width:56px;height:170px;background:#E5482D;transform:skewX(-22deg);transform-origin:bottom"></span>
      <span class="ring" style="right:70px;top:150px;width:290px;height:330px;border-width:56px;border-color:#E5482D;border-radius:72px"></span>
      <div class="eyebrow" style="position:relative">${esc(t.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }))} · ${hm(t)}${a.location ? ' · ' + esc(a.location) : ''}</div>
      <div class="big" style="position:relative;max-width:900px">${esc(a.title)}</div>
      <div class="sub muted" style="position:relative">${a.going} aanmelding${a.going === 1 ? '' : 'en'} · meld je aan via Agenda</div></div>`);
  });

  // Berichten uit de app (Social), voor updates aan iedereen
  const CAT = { algemeen: 'Algemeen', projecten: 'Project', kantoor: 'Kantoor', activiteiten: 'Activiteit', foto: 'Foto' };
  (d.posts || []).slice(0, 4).forEach(p => {
    if (p.image_path) loadPhoto(p.image_path);
    const img = p.image_path ? photoCache.get(p.image_path) : '';
    const hasImg = img && img !== 'laden';
    slides.push(`<div class="slide" style="background:#fff;color:#0B2E4F;flex-direction:row;align-items:stretch;justify-content:flex-start;gap:40px;padding:48px">
      ${hasImg ? `<img src="${esc(img)}" alt="" style="width:50%;object-fit:cover;border-radius:24px;flex-shrink:0">` : ''}
      <div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0;position:relative">
        ${hasImg ? '' : '<span class="ring" style="right:-110px;top:-110px;width:300px;height:330px;border-width:48px;border-color:#0FA3B8;border-radius:80px"></span>'}
        <div class="eyebrow" style="position:relative;color:#C93A1F">${esc(CAT[p.category] || 'Bericht')} · ${esc(p.name)}</div>
        <div class="clamp" style="position:relative;-webkit-line-clamp:${hasImg ? 9 : 6};font-size:${hasImg ? 34 : 52}px;font-weight:600;line-height:1.25;margin-top:14px">${esc(p.body || '')}</div>
        <div class="sub" style="position:relative;color:#4A5A6B;font-size:24px">Bekijk en reageer in de app${p.likes ? ` · ${p.likes} likes` : ''}</div>
      </div></div>`);
  });

  // Verjaardagen
  (d.birthdays || []).slice(0, 2).forEach(b => {
    const today = b.date === d.today;
    slides.push(`<div class="slide" style="background:#0FA3B8;color:#0B2E4F">
      <span class="ring" style="right:-60px;top:-80px;width:360px;height:400px;border-width:56px;border-color:#fff;border-radius:96px;opacity:.6"></span>
      <div class="eyebrow" style="position:relative;color:#0B2E4F">Hoera!</div>
      <div class="big" style="position:relative">${esc(firstName(b.name))} is<br>${today ? 'vandaag' : 'binnenkort'} jarig</div>
      <div class="sub" style="position:relative">Feliciteer in de app</div></div>`);
  });

  if (d.photo_of_week) {
    const p = d.photo_of_week;
    slides.push(`<div class="slide" style="background:#fff;color:#0B2E4F">
      <span class="ring" style="right:-60px;top:-70px;width:300px;height:330px;border-width:48px;border-color:#E5482D;border-radius:80px"></span>
      <div class="eyebrow" style="position:relative;color:#C93A1F">Foto van de week</div>
      <div class="big" style="position:relative">${esc(firstName(p.name))}</div>
      <div class="sub" style="position:relative;color:#4A5A6B">${esc((p.body || '').slice(0, 90))} · ${p.likes} likes · bekijk in de app</div></div>`);
  }

  if (!slides.length) {
    slides.push(`<div class="slide" style="background:#123A60">
      <span class="ring" style="right:-80px;top:-90px;width:380px;height:420px;border-width:56px;border-color:#E5482D;border-radius:96px"></span>
      <div class="eyebrow" style="position:relative">Overdevest App</div>
      <div class="big" style="position:relative">Bestel, boek<br>en deel</div>
      <div class="sub muted" style="position:relative">Alles voor kantoor in één app op je telefoon</div></div>`);
  }
  // Alleen opnieuw tekenen als er iets veranderd is (anders begint de animatie steeds opnieuw)
  const sig = slides.join('');
  if (sig === lastSig) return;
  lastSig = sig;
  slideIdx = slideIdx % slides.length;
  showSlide();
}
let lastSig = '';

function showSlide() {
  $('slide').innerHTML = slides[slideIdx];
  $('dots').innerHTML = slides.map((_, i) => `<div class="${i === slideIdx ? 'on' : ''}"></div>`).join('');
}

setInterval(() => {
  if (!slides.length) return;
  slideIdx = (slideIdx + 1) % slides.length;
  showSlide();
}, 12000);
setInterval(() => { socialIdx++; paintSocial(); }, 15000);

// ---- Weer (Open-Meteo, geen sleutel nodig) ----
const WMO = [
  [[0], 'sun', 'Zonnig'], [[1], 'partly', 'Licht bewolkt'], [[2], 'partly', 'Half bewolkt'], [[3], 'cloud', 'Bewolkt'],
  [[45, 48], 'fog', 'Mist'], [[51, 53, 55, 56, 57], 'rain', 'Motregen'], [[61, 63, 65, 66, 67, 80, 81, 82], 'rain', 'Regen'],
  [[71, 73, 75, 77, 85, 86], 'snow', 'Sneeuw'], [[95, 96, 99], 'storm', 'Onweer']
];
const wmo = (c) => WMO.find(([codes]) => codes.includes(c)) || [[], 'cloud', ''];

async function loadWeather() {
  const w = data?.weather;
  if (!w?.lat) { $('weather').style.display = 'none'; return; }
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FAmsterdam&forecast_days=2`;
    const r = await fetch(u).then(x => x.json());
    const c = r.current, dl = r.daily;
    const [, ic, txt] = wmo(c.weather_code);
    const later = new Date().getHours() >= 16; // na 16:00 de verwachting voor morgen
    const i = later ? 1 : 0;
    const [, ic2] = wmo(dl.weather_code[i]);
    $('weather').innerHTML = `
      ${ico(ic, 84, '#fff')}
      <span><span class="display" style="display:block;font-size:72px;font-weight:700;line-height:.9">${Math.round(c.temperature_2m)}°</span>
      <span class="muted" style="font-size:22px;font-weight:600">${esc(txt)} · ${esc(w.name)}</span></span>
      <span style="border-left:2px solid rgba(255,255,255,.2);padding-left:22px;font-size:22px;line-height:1.45" class="muted">
        <strong style="color:#fff;display:inline-flex;align-items:center;gap:8px">${later ? 'Morgen' : 'Vandaag'} ${ico(ic2, 26, '#fff')}</strong><br>
        ${Math.round(dl.temperature_2m_min[i])}° / ${Math.round(dl.temperature_2m_max[i])}°<br>
        ${dl.precipitation_probability_max[i] ?? 0}% kans op regen</span>`;
    $('weather').style.display = 'flex';
  } catch { /* geen weer, geen probleem */ }
}

// Beide nieuwsbalken lopen even snel: de duur hangt af van de lengte van de tekst
const TICK_SPEED = 90; // pixels per seconde
function setSpeed(t) {
  requestAnimationFrame(() => {
    const w = t.scrollWidth / 2; // de inhoud staat er twee keer in
    t.style.setProperty('--dur', `${Math.max(20, Math.round(w / TICK_SPEED))}s`);
  });
}

// ---- NOS-nieuws via de Supabase-functie "nos" ----
async function loadNews() {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/nos`, { headers });
    if (!r.ok) throw new Error();
    const items = await r.json();
    if (!items.length) throw new Error();
    const html = items.slice(0, 12).map(i => `<span><strong style="color:#C93A1F">${hm(i.date)}</strong> ${esc(i.title)}</span>`).join('');
    const t = $('ticker');
    t.innerHTML = html + html;
    setSpeed(t);
  } catch {
    $('ticker').innerHTML = '<span>Het laatste nieuws lees je op nos.nl</span><span>Het laatste nieuws lees je op nos.nl</span>';
  }
}

// ---- Installatie Radar (branchenieuws) via de Supabase-functie "radar" ----
async function loadRadar() {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/radar`, { headers });
    if (!r.ok) throw new Error();
    const items = await r.json();
    if (!items.length) throw new Error();
    const html = items.map(i => `<span><strong style="color:#0B7285">${esc(i.source)}</strong> ${esc(i.title)}</span>`).join('');
    const t = $('radar');
    t.innerHTML = html + html;
    $('radarbar').style.display = 'flex';
    setSpeed(t);
  } catch {
    $('radarbar').style.display = 'none';
  }
}

loadFeed(); loadNews(); loadRadar();
setInterval(loadRadar, 15 * 60 * 1000);
// Elke 20 seconden nieuwe gegevens, en meteen als het scherm weer zichtbaar wordt
setInterval(loadFeed, 20 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadFeed(); });
setInterval(loadNews, 5 * 60 * 1000);
setInterval(loadWeather, 15 * 60 * 1000);

// Nieuwe versie van het TV-scherm online gezet? Dan zelf herladen (elke 5 minuten controleren)
let tvVersion = null;
setInterval(async () => {
  try {
    const t = await (await fetch(new URL('./tv.js', import.meta.url), { cache: 'no-store' })).text();
    if (tvVersion && t !== tvVersion) location.reload();
    tvVersion = t;
  } catch {}
}, 5 * 60 * 1000);
// Elke nacht verversen
setInterval(() => { if (new Date().getHours() === 4 && new Date().getMinutes() === 0) location.reload(); }, 60 * 1000);
