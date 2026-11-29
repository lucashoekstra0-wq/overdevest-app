import { sb, q, loadPeople, uploadPublic } from '../sb.js';
import { esc, icon, ymd, toast, sheet, longDate, fromYmd } from '../ui.js';
import { getSettings } from './shared.js';

let tab = 'mensen';

export async function render(el, ctx) {
  const want = location.hash.split('?')[1];
  if (want && ['mensen', 'punten', 'ideeen', 'lunch', 'ruimtes', 'social', 'tv'].includes(want)) { tab = want; history.replaceState(null, '', '#/beheer'); }
  el.innerHTML = `
    <section class="page-head"><h1>Beheer</h1><p>Alleen zichtbaar voor de directie</p></section>
    <div class="chips scroll" role="tablist">
      ${[['mensen', 'Medewerkers'], ['punten', 'Punten'], ['ideeen', 'Ideeën'], ['lunch', 'Lunch'], ['ruimtes', 'Ruimtes'], ['social', 'LinkedIn & Insta'], ['tv', 'TV-scherm']].map(([v, l]) =>
        `<button class="chip" role="tab" data-tab="${v}" aria-pressed="${tab === v}">${l}</button>`).join('')}
    </div>
    <div id="sub"><div class="loading">Laden…</div></div>`;
  const sub = el.querySelector('#sub');
  const views = { mensen, punten, ideeen, lunch, ruimtes, social, tv };
  // Bij een andere tab alleen de inhoud vervangen: de knoppenbalk blijft staan (en springt niet terug)
  el.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', async () => {
    if (tab === b.dataset.tab) return;
    tab = b.dataset.tab;
    el.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tab === tab));
    sub.style.minHeight = sub.offsetHeight + 'px';
    sub.onclick = null; sub.onchange = null; sub.oninput = null; sub.onsubmit = null;
    try { await views[tab](sub, ctx); } catch (err) { toast(err.message, true); }
    sub.style.minHeight = '';
  }));
  await views[tab](sub, ctx);
}

// ---------------- Medewerkers ----------------
async function mensen(el, ctx) {
  // Niet-actieve accounts (nieuw, wachten op goedkeuring) bovenaan
  const people = Object.values(await loadPeople(true)).sort((a, b) => a.active - b.active);
  const waiting = people.filter(p => !p.active).length;
  el.innerHTML = `
    ${waiting ? `<p class="section small" style="font-weight:700;color:#C93A1F">${waiting} ${waiting === 1 ? 'account wacht' : 'accounts wachten'} op goedkeuring. Ken je deze collega? Zet dan "Actief" aan.</p>` : ''}
    <section class="section card" style="padding:4px 16px">
      <ul class="list">
        ${people.map(p => `<li style="flex-wrap:wrap;padding:10px 0">
          <div style="flex:1;min-width:180px"><div style="font-weight:700">${esc(p.full_name)}${p.id === ctx.me.id ? ' (jij)' : ''}${p.active ? '' : ' <span class="small" style="color:#C93A1F">· niet actief</span>'}</div><div class="small muted">${esc(p.email)}</div></div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            ${toggle(p, 'is_admin', 'Beheerder', p.id === ctx.me.id)}
            ${toggle(p, 'in_roulette', 'Roulette')}
            ${toggle(p, 'active', 'Actief', p.id === ctx.me.id)}
            ${p.id === ctx.me.id ? '' : `<button class="chip" data-reset="${p.id}" style="min-height:36px;font-size:13px">Wachtwoord resetten</button>`}
          </div></li>`).join('')}
      </ul>
    </section>
    <p class="section small muted">Nieuwe collega's verschijnen hier zodra ze een account aanmaken, en kunnen pas iets na goedkeuring (Actief aan). Zet "Actief" uit voor collega's die uit dienst zijn. Wachtwoord vergeten: tik op "Wachtwoord resetten" en geef het tijdelijke wachtwoord door. Bij het inloggen kiest de collega zelf een nieuw wachtwoord.</p>`;
  el.onclick = async (e) => {
    const r = e.target.closest('[data-reset]');
    if (r) {
      const person = people.find(p => p.id === r.dataset.reset);
      if (!confirm(`Wachtwoord van ${person.full_name} resetten? Het oude wachtwoord werkt dan niet meer.`)) return;
      r.disabled = true;
      try {
        const { data, error } = await sb.functions.invoke('admin-users', { body: { action: 'reset', user_id: person.id } });
        if (error || !data?.password) throw new Error(data?.error || 'Resetten lukte niet. Staat de functie "admin-users" in Supabase?');
        const s = sheet(`<div><h2>Tijdelijk wachtwoord</h2>
          <p class="small muted" style="margin-top:4px">Geef dit door aan ${esc(person.full_name.split(' ')[0])} (bijvoorbeeld mondeling of via Teams). Bij het inloggen kiest die zelf een nieuw wachtwoord. Je ziet dit maar één keer.</p>
          <div class="display" style="font-size:30px;letter-spacing:2px;text-align:center;margin:16px 0;padding:14px;background:#F3F5F8;border-radius:14px">${esc(data.password)}</div>
          <button class="btn navy block" type="button" id="cp">Kopieer</button>
          <button class="btn ghost block" type="button" data-close style="margin-top:8px">Klaar</button></div>`);
        s.el.querySelector('#cp').onclick = async () => { await navigator.clipboard.writeText(data.password); toast('Gekopieerd'); };
      } catch (err) { toast(err.message, true); }
      r.disabled = false;
      return;
    }
    const b = e.target.closest('[data-flag]');
    if (!b) return;
    try {
      await q(sb.from('profiles').update({ [b.dataset.flag]: b.getAttribute('aria-pressed') !== 'true' }).eq('id', b.dataset.id));
      mensen(el, ctx);
    } catch (err) { toast(err.message, true); }
  };
}
function toggle(p, flag, label, disabled = false) {
  return `<button class="chip" data-flag="${flag}" data-id="${p.id}" aria-pressed="${!!p[flag]}" ${disabled ? 'disabled style="opacity:.6"' : ''} style="min-height:36px;font-size:13px">${label}</button>`;
}

// ---------------- Punten ----------------
async function punten(el, ctx) {
  const s = await getSettings(true);
  const pv = { beurt: 1, overnemen: 3, koffie: 1, koffie_max_dag: 3, ...(s.point_values || {}) };
  let tasks = (s.point_tasks || []).map(t => [...t]);
  const draw = () => {
    el.innerHTML = `
    <form class="section card" id="auto">
      <h2>Automatische punten</h2>
      <p class="small muted" style="margin-top:4px">Deze punten geeft de app zelf. Zet op 0 om uit te zetten.</p>
      <div class="grid2">
        <div><label class="field" for="b">Lunchtafel of airfryer gedaan</label><input class="input" id="b" name="beurt" type="number" min="0" max="50" value="${pv.beurt}"></div>
        <div><label class="field" for="o">Extra voor beurt overnemen</label><input class="input" id="o" name="overnemen" type="number" min="0" max="50" value="${pv.overnemen}"></div>
        <div><label class="field" for="k">Koffie gebracht</label><input class="input" id="k" name="koffie" type="number" min="0" max="50" value="${pv.koffie}"></div>
        <div><label class="field" for="m">Max. keer koffiepunten per dag</label><input class="input" id="m" name="koffie_max_dag" type="number" min="0" max="20" value="${pv.koffie_max_dag}"></div>
      </div>
      <button class="btn navy block" type="submit" style="margin-top:14px">Opslaan</button>
    </form>
    <section class="section card">
      <h2>Klusjes bij "Punten geven"</h2>
      <p class="small muted" style="margin-top:4px">Deze snelknoppen zie je als beheerder bij Punten → Punten geven.</p>
      <ul class="list" style="margin-top:6px">
        ${tasks.map(([t, n], i) => `<li style="gap:8px">
          <input class="input" data-t="${i}" value="${esc(t)}" maxlength="60" style="flex:1;min-height:40px" aria-label="Klus">
          <input class="input" data-n="${i}" type="number" min="-20" max="50" value="${n}" style="width:76px;min-height:40px" aria-label="Punten">
          <button class="iconbtn" type="button" data-del="${i}" aria-label="Weghalen">${icon('trash', 18, '#5B6B7C')}</button></li>`).join('')}
      </ul>
      <div class="grid2" style="margin-top:10px">
        <button class="btn soft" type="button" data-act="addtask">${icon('plus', 16)}Klus</button>
        <button class="btn navy" type="button" data-act="savetasks">Opslaan</button>
      </div>
    </section>`;
  };
  draw();
  const readTasks = () => tasks.map((_, i) => [el.querySelector(`[data-t="${i}"]`).value.trim(), Number(el.querySelector(`[data-n="${i}"]`).value)]);
  el.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const v = Object.fromEntries(['beurt', 'overnemen', 'koffie', 'koffie_max_dag'].map(k => [k, Math.max(0, Math.min(50, Number(fd.get(k)) || 0))]));
    try { await q(sb.from('settings').upsert({ key: 'point_values', value: v })); await getSettings(true); toast('Opgeslagen'); } catch (err) { toast(err.message, true); }
  };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act], [data-del]');
    if (!b) return;
    tasks = readTasks();
    if (b.dataset.del !== undefined) { tasks.splice(Number(b.dataset.del), 1); draw(); }
    if (b.dataset.act === 'addtask') { tasks.push(['', 2]); draw(); el.querySelector(`[data-t="${tasks.length - 1}"]`).focus(); }
    if (b.dataset.act === 'savetasks') {
      const clean = tasks.filter(([t, n]) => t && n && n >= -20 && n <= 50);
      try { await q(sb.from('settings').upsert({ key: 'point_tasks', value: clean })); await getSettings(true); tasks = clean; draw(); toast('Opgeslagen'); } catch (err) { toast(err.message, true); }
    }
  };
}

// ---------------- Ideeën ----------------
const IDEA_STATUS = [['nieuw', 'Nieuw'], ['bekeken', 'Bekeken'], ['gepland', 'Gepland'], ['gedaan', 'Gedaan'], ['niet', 'Niet']];
async function ideeen(el, ctx) {
  const [ideas, people] = await Promise.all([q(sb.from('ideas').select('*, idea_votes(user_id)').order('created_at', { ascending: false })), loadPeople()]);
  const total = Object.values(people).filter(p => p.active).length;
  el.innerHTML = `
    <p class="section small muted">Ideeën uit de ideeënbox op Home. Alleen de directie ziet ze; de status is alleen voor jullie. Wil je weten of er animo is? Leg een idee voor: dan kan iedereen stemmen, zonder dat de naam van de indiener erbij staat.</p>
    ${ideas.map(i => `<section class="section card" style="margin-top:0;margin-bottom:10px;${i.status === 'nieuw' ? 'border:2px solid #E5482D' : ''}">
      <div class="small muted">${esc(people[i.author]?.full_name || 'Onbekend')} · ${esc(longDate(i.created_at))}</div>
      <p style="margin-top:6px;white-space:pre-wrap">${esc(i.body)}</p>
      ${i.open || i.idea_votes?.length ? `<p class="small" style="margin-top:6px;font-weight:700;color:#0B7285">${i.open ? 'Voorgelegd' : 'Stemmen gesloten'} · ${i.idea_votes.length} van de ${total} collega's ${i.idea_votes.length === 1 ? 'vindt' : 'vinden'} het een goed idee</p>` : ''}
      <button class="btn ${i.open ? 'ghost' : 'soft'} sm" data-open="${i.id}" data-v="${!i.open}" style="margin-top:10px">${i.open ? 'Stemmen sluiten' : 'Voorleggen aan collega\'s'}</button>
      <div class="chips" style="margin-top:10px;flex-wrap:wrap">
        ${IDEA_STATUS.map(([v, l]) => `<button class="chip" data-id="${i.id}" data-st="${v}" aria-pressed="${i.status === v}" style="min-height:34px;font-size:13px">${l}</button>`).join('')}
        <button class="iconbtn" data-delidea="${i.id}" aria-label="Idee verwijderen">${icon('trash', 18, '#5B6B7C')}</button>
      </div></section>`).join('') || '<section class="section card"><p class="empty">Nog geen ideeën gedeeld.</p></section>'}`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-st], [data-delidea], [data-open]');
    if (!b) return;
    try {
      if (b.dataset.st) await q(sb.from('ideas').update({ status: b.dataset.st }).eq('id', b.dataset.id));
      if (b.dataset.open) {
        const open = b.dataset.v === 'true';
        await q(sb.from('ideas').update(open ? { open, opened_at: new Date().toISOString() } : { open }).eq('id', b.dataset.open));
        toast(open ? 'Voorgelegd: collega\'s kunnen nu stemmen op Home' : 'Stemmen gesloten');
      }
      if (b.dataset.delidea && confirm('Dit idee verwijderen?')) await q(sb.from('ideas').delete().eq('id', b.dataset.delidea));
      ideeen(el, ctx);
    } catch (err) { toast(err.message, true); }
  };
}

// ---------------- Lunch ----------------
async function lunch(el, ctx) {
  const s = await getSettings(true);
  const snacks = await q(sb.from('snacks').select('*').order('sort'));
  const people = await loadPeople();
  const today = ymd();
  const duties = await q(sb.from('duties').select('*').eq('day', today));
  const dayNames = ['', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag'];

  el.innerHTML = `
    <form class="section card" id="lf">
      <h2>Tijden</h2>
      <div class="grid2">
        <div><label class="field" for="dl">Bestellen tot</label><input class="input" type="time" id="dl" name="lunch_deadline" value="${esc(s.lunch_deadline)}"></div>
        <div><label class="field" for="rt">Roulette om</label><input class="input" type="time" id="rt" name="roulette_time" value="${esc(s.roulette_time)}"></div>
      </div>
      <label class="field" for="sd">Snackdag (airfryer)</label>
      <select class="input" id="sd" name="snack_day">${[1, 2, 3, 4, 5].map(d => `<option value="${d}" ${Number(s.snack_day) === d ? 'selected' : ''}>${dayNames[d]}</option>`).join('')}</select>
      <button class="btn navy block" type="submit" style="margin-top:14px">Opslaan</button>
    </form>

    <section class="section card">
      <div class="row" style="justify-content:space-between"><h2>Snacks</h2><button class="btn soft sm" data-act="addsnack">${icon('plus', 16)}Snack</button></div>
      <ul class="list" style="margin-top:6px">${snacks.map(sn => `<li>
        <span style="flex:1;font-weight:600;${sn.active ? '' : 'color:#5B6B7C;text-decoration:line-through'}">${esc(sn.name)}</span>
        <button class="chip" data-act="snack" data-id="${sn.id}" aria-pressed="${sn.active}" style="min-height:36px;font-size:13px">${sn.active ? 'Aan' : 'Uit'}</button></li>`).join('')}</ul>
    </section>

    <section class="section card">
      <h2>Taken vandaag aanpassen</h2>
      ${['tafel', 'airfryer'].map(k => {
        const d = duties.find(x => x.kind === k);
        return `<label class="field" for="du-${k}">${k === 'tafel' ? 'Tafel dekken' : 'Airfryer'}</label>
          <select class="input" id="du-${k}" data-duty="${k}"><option value="">${d ? '' : '— nog niet geloot —'}</option>
          ${Object.values(people).filter(p => p.active).map(p => `<option value="${p.id}" ${d?.user_id === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>`;
      }).join('')}
    </section>`;

  el.querySelector('#lf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await q(sb.from('settings').upsert([
        { key: 'lunch_deadline', value: fd.get('lunch_deadline') },
        { key: 'roulette_time', value: fd.get('roulette_time') },
        { key: 'snack_day', value: Number(fd.get('snack_day')) }
      ]));
      await getSettings(true);
      toast('Opgeslagen');
    } catch (err) { toast(err.message, true); }
  });
  el.querySelectorAll('[data-duty]').forEach(sel => sel.addEventListener('change', async () => {
    try {
      if (!sel.value) await q(sb.from('duties').delete().eq('day', today).eq('kind', sel.dataset.duty));
      else await q(sb.from('duties').upsert({ day: today, kind: sel.dataset.duty, user_id: sel.value }));
      toast('Taak aangepast');
    } catch (err) { toast(err.message, true); }
  }));
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'snack') { await q(sb.from('snacks').update({ active: b.getAttribute('aria-pressed') !== 'true' }).eq('id', b.dataset.id)); lunch(el, ctx); }
      if (b.dataset.act === 'addsnack') sheet(`<form><h2>Snack toevoegen</h2>
        <label class="field" for="sn">Naam</label><input class="input" id="sn" name="name" required>
        <button class="btn primary block" type="submit" style="margin-top:16px">Toevoegen</button>
        <button class="btn ghost block" type="button" data-close style="margin-top:8px">Annuleren</button></form>`,
        async (fd) => { await q(sb.from('snacks').insert({ name: fd.get('name').trim(), sort: snacks.length + 1 })); lunch(el, ctx); });
    } catch (err) { toast(err.message, true); }
  };
}

// ---------------- Ruimtes ----------------
async function ruimtes(el, ctx) {
  const rooms = await q(sb.from('rooms').select('*').order('sort'));
  el.innerHTML = `
    <section class="section card">
      <div class="row" style="justify-content:space-between"><h2>Ruimtes</h2><button class="btn soft sm" data-act="add">${icon('plus', 16)}Ruimte</button></div>
      <ul class="list" style="margin-top:6px">${rooms.map(r => `<li>
        <div style="flex:1"><div style="font-weight:700;${r.active ? '' : 'color:#5B6B7C'}">${esc(r.name)}</div><div class="small muted">${r.capacity} pers.${r.features ? ' · ' + esc(r.features) : ''}</div></div>
        <button class="linkbtn" data-act="edit" data-id="${r.id}">Wijzig</button>
        <button class="chip" data-act="toggle" data-id="${r.id}" aria-pressed="${r.active}" style="min-height:36px;font-size:13px">${r.active ? 'Actief' : 'Uit'}</button></li>`).join('')}</ul>
    </section>`;
  const form = (r = {}) => `<form><h2>${r.id ? 'Ruimte wijzigen' : 'Ruimte toevoegen'}</h2>
    <label class="field" for="rn">Naam</label><input class="input" id="rn" name="name" required value="${esc(r.name || '')}">
    <div class="grid2"><div><label class="field" for="rc">Personen</label><input class="input" type="number" min="1" id="rc" name="capacity" value="${r.capacity || 4}"></div>
    <div><label class="field" for="rs">Volgorde</label><input class="input" type="number" id="rs" name="sort" value="${r.sort ?? rooms.length + 1}"></div></div>
    <label class="field" for="rf">Voorzieningen</label><input class="input" id="rf" name="features" value="${esc(r.features || '')}" placeholder="Bijv. scherm, whiteboard">
    <button class="btn primary block" type="submit" style="margin-top:16px">Opslaan</button>
    <button class="btn ghost block" type="button" data-close style="margin-top:8px">Annuleren</button></form>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const r = rooms.find(x => String(x.id) === b.dataset.id);
    const save = async (fd) => {
      const row = { name: fd.get('name').trim(), capacity: Number(fd.get('capacity')), sort: Number(fd.get('sort')), features: fd.get('features').trim() };
      if (r) await q(sb.from('rooms').update(row).eq('id', r.id)); else await q(sb.from('rooms').insert(row));
      ruimtes(el, ctx);
    };
    try {
      if (b.dataset.act === 'add') sheet(form(), save);
      if (b.dataset.act === 'edit') sheet(form(r), save);
      if (b.dataset.act === 'toggle') { await q(sb.from('rooms').update({ active: !r.active }).eq('id', r.id)); ruimtes(el, ctx); }
    } catch (err) { toast(err.message, true); }
  };
}

// ---------------- LinkedIn & Instagram ----------------
async function social(el, ctx) {
  const list = await q(sb.from('social_highlights').select('*').order('posted_on', { ascending: false }).order('id', { ascending: false }).limit(30));
  const s = await getSettings(true);
  const sync = s.social_sync || {};
  const syncText = sync.at
    ? `Laatst opgehaald ${new Date(sync.at).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · Instagram: ${sync.instagram || '-'} · LinkedIn: ${sync.linkedin || '-'}`
    : 'Nog niet opgehaald.';
  el.innerHTML = `
    <form class="section card" id="feeds">
      <h2>Automatisch ophalen</h2>
      <p class="small muted" style="margin-top:4px">Vul een feed-link in, dan komen nieuwe posts elke 2 uur vanzelf in de app en op de TV. Leeg laten = uit; dan staan er alleen de links naar onze pagina's.</p>
      <label class="field" for="igf">Instagram-feed (JSON-link van behold.so)</label>
      <input class="input" type="url" id="igf" name="instagram_feed" placeholder="https://feeds.behold.so/…" value="${esc(s.instagram_feed || '')}">
      <label class="field" for="lif">LinkedIn-feeds (links van rss.app, één per regel)</label>
      <textarea class="input" id="lif" name="linkedin_feed" rows="3" style="font-size:14px" placeholder="https://rss.app/feeds/….xml">${esc(String(s.linkedin_feed || '').split(/\s+/).filter(Boolean).join('\n'))}</textarea>
      <p class="small muted" style="margin-top:4px">Bijvoorbeeld de pagina van Overdevest en die van partners of collega's. Maak per LinkedIn-pagina een feed op rss.app.</p>
      <div class="grid2" style="margin-top:12px">
        <button class="btn navy" type="submit">Opslaan</button>
        <button class="btn ghost" type="button" data-act="sync">Nu ophalen</button>
      </div>
      <p class="small muted" style="margin-top:8px" id="syncinfo">${esc(syncText)}</p>
    </form>
    <section class="section card">
      <h2>Post uitlichten</h2>
      <p class="small muted" style="margin-top:4px">Zet hier de nieuwste LinkedIn- of Instagram-post van Overdevest neer. De laatste van elk platform verschijnt op Social en op het TV-scherm.</p>
      <button class="btn primary block" data-act="add" style="margin-top:12px">${icon('plus', 18, '#fff')}Post toevoegen</button>
    </section>
    <section class="section card" style="padding:4px 16px">
      <ul class="list">${list.map(h => `<li>
        <span class="badge ${h.platform === 'linkedin' ? 'navy' : 'red'}">${h.platform === 'linkedin' ? 'LinkedIn' : 'Instagram'}</span>
        <div style="flex:1;min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(h.body || h.url || '(zonder tekst)')}</div><div class="small muted">${esc(longDate(fromYmd(h.posted_on)))}${h.external_id ? ' · automatisch' : ''}</div></div>
        <button class="iconbtn" data-act="del" data-id="${h.id}" aria-label="Verwijderen">${icon('trash', 18, '#5B6B7C')}</button></li>`).join('') || '<li class="empty">Nog niets toegevoegd.</li>'}</ul>
    </section>`;
  el.querySelector('#feeds').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      for (const k of ['instagram_feed', 'linkedin_feed']) {
        const links = String(fd.get(k) || '').split(/\s+/).filter(Boolean);
        if (links.some(v => !/^https:\/\//.test(v))) throw new Error('Een feed-link begint met https://');
        await q(sb.from('settings').upsert({ key: k, value: links.join('\n') }));
      }
      toast('Feed-links opgeslagen');
    } catch (err) { toast(err.message, true); }
  };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'sync') {
        b.disabled = true; el.querySelector('#syncinfo').textContent = 'Bezig met ophalen…';
        const { data, error } = await sb.functions.invoke('social-sync', { body: { force: true } });
        if (error) throw new Error('Ophalen lukte niet. Staat de functie "social-sync" in Supabase?');
        toast(data?.skipped ? 'Net al opgehaald' : `Instagram: ${data.instagram} · LinkedIn: ${data.linkedin}`);
        return social(el, ctx);
      }
      if (b.dataset.act === 'del' && confirm('Verwijderen?')) { await q(sb.from('social_highlights').delete().eq('id', b.dataset.id)); social(el, ctx); }
      if (b.dataset.act === 'add') sheet(`<form><h2>Post uitlichten</h2>
        <label class="field" for="pl">Platform</label>
        <select class="input" id="pl" name="platform"><option value="linkedin">LinkedIn</option><option value="instagram">Instagram</option></select>
        <label class="field" for="ur">Link naar de post</label><input class="input" type="url" id="ur" name="url" placeholder="https://www.linkedin.com/posts/…">
        <label class="field" for="bo">Tekst (eerste regels)</label><textarea class="input" id="bo" name="body" rows="3"></textarea>
        <label class="field" for="im">Afbeelding</label><input class="input" type="file" id="im" name="image" accept="image/*">
        <label class="field" for="po">Geplaatst op</label><input class="input" type="date" id="po" name="posted_on" value="${ymd()}">
        <button class="btn primary block" type="submit" style="margin-top:16px">Opslaan</button>
        <button class="btn ghost block" type="button" data-close style="margin-top:8px">Annuleren</button></form>`,
        async (fd) => {
          const file = fd.get('image');
          const image_url = file && file.size ? await uploadPublic(file) : '';
          await q(sb.from('social_highlights').insert({ platform: fd.get('platform'), url: fd.get('url').trim(), body: fd.get('body').trim(), image_url, posted_on: fd.get('posted_on') || ymd() }));
          toast('Toegevoegd'); social(el, ctx);
        });
    } catch (err) { toast(err.message, true); }
  };
}

// ---------------- TV ----------------
async function tv(el, ctx) {
  const row = await q(sb.from('settings').select('value').eq('key', 'tv_key').single());
  const weather = (await q(sb.from('settings').select('value').eq('key', 'weather').maybeSingle()))?.value || {};
  const radar = (await q(sb.from('settings').select('value').eq('key', 'radar_feeds').maybeSingle()))?.value || [];
  const key = row.value;
  const base = location.origin + location.pathname.replace(/index\.html$/, '');
  const url = `${base}tv.html?key=${encodeURIComponent(key)}`;
  el.innerHTML = `
    <section class="section card">
      <h2>Link voor het TV-scherm</h2>
      <p class="small muted" style="margin-top:4px">Open deze link in de browser van de TV (volledig scherm). De TV hoeft niet in te loggen. Deel de link alleen binnen kantoor.</p>
      <input class="input" readonly value="${esc(url)}" id="tvurl" style="margin-top:12px;font-size:14px" aria-label="TV-link">
      <div class="grid2" style="margin-top:10px">
        <button class="btn navy" data-act="copy">Kopieer link</button>
        <a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Open</a>
      </div>
      <button class="linkbtn" data-act="new" style="margin-top:8px">Nieuwe link maken (oude stopt met werken)</button>
    </section>
    <form class="section card" id="wf">
      <h2>Weer op de TV</h2>
      <p class="small muted" style="margin-top:4px">${weather.name ? `Nu: <strong>${esc(weather.name)}</strong>` : 'Nog niet ingesteld: de TV toont dan geen weer.'}</p>
      <label class="field" for="wp">Plaats van kantoor</label>
      <input class="input" id="wp" name="place" required placeholder="Bijv. Utrecht" value="${esc(weather.name || '')}">
      <button class="btn navy block" type="submit" style="margin-top:12px">Opslaan</button>
    </form>
    <form class="section card" id="rf">
      <h2>Installatie Radar</h2>
      <p class="small muted" style="margin-top:4px">Branchenieuws onder het NOS-nieuws op de TV. Eén feed per regel: naam | link naar de RSS-feed. Laat leeg om de balk te verbergen.</p>
      <textarea class="input" name="feeds" rows="6" style="margin-top:10px;font-size:14px" aria-label="Feeds">${esc(radar.map(f => `${f.name} | ${f.url}`).join('\n'))}</textarea>
      <button class="btn navy block" type="submit" style="margin-top:12px">Opslaan</button>
    </form>`;
  el.querySelector('#rf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const feeds = new FormData(e.target).get('feeds').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [a, b] = l.includes('|') ? l.split('|').map(x => x.trim()) : ['', l];
        const url = new URL(b); // geeft een fout bij een ongeldige link
        url.searchParams.delete('utm_source');
        return { name: a || url.hostname.replace(/^www\./, ''), url: url.href };
      });
      await q(sb.from('settings').upsert({ key: 'radar_feeds', value: feeds }));
      toast('Opgeslagen. De TV haalt het nieuws binnen een kwartier op.'); tv(el, ctx);
    } catch (err) { toast(err instanceof TypeError ? 'Een van de links is ongeldig.' : err.message, true); }
  });
  el.querySelector('#wf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get('place').trim();
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=nl&countryCode=NL`).then(x => x.json());
      const g = r.results?.[0];
      if (!g) throw new Error('Plaats niet gevonden. Probeer een andere schrijfwijze.');
      await q(sb.from('settings').upsert({ key: 'weather', value: { name: g.name, lat: g.latitude, lon: g.longitude } }));
      toast(`Weer voor ${g.name} ingesteld`); tv(el, ctx);
    } catch (err) { toast(err.message, true); }
  });
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'copy') { await navigator.clipboard.writeText(url); toast('Gekopieerd'); }
      if (b.dataset.act === 'new' && confirm('Nieuwe TV-link maken? De oude link werkt dan niet meer.')) {
        const k = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
        await q(sb.from('settings').update({ value: k }).eq('key', 'tv_key'));
        tv(el, ctx);
      }
    } catch (err) { toast(err.message, true); }
  };
}
