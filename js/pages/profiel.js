import { sb, q, loadPeople } from '../sb.js';
import { esc, icon, ring, avatar, toast, sheet } from '../ui.js';
import { pushState, enablePush, disablePush, testPush } from '../push.js';
import { VERSION, CHANGES } from '../version.js';
import { TERMS } from '../app.js';

const PREFS = [
  ['koffie', 'Koffie', 'Als iemand koffie vraagt, en de status van jouw verzoek'],
  ['lunch', 'Lunchroulette', 'Als jij de tafel dekt of bij de airfryer staat'],
  ['agenda', 'Activiteiten en polls', 'Als er iets nieuws gepland of gevraagd wordt'],
  ['werknemer', 'Punten', 'Als je punten krijgt']
];

export async function render(el, ctx) {
  const me = ctx.me;
  const [priv, push] = await Promise.all([
    q(sb.from('private_profiles').select('birthday').eq('user_id', me.id).maybeSingle()),
    pushState().catch(() => 'niet')
  ]);
  const prefs = me.notify || {};
  const prefList = me.is_admin ? [...PREFS, ['beheer', 'Beheer', 'Nieuwe accounts en ideeën']] : PREFS;
  const pushText = { aan: 'Meldingen staan aan op dit apparaat.', uit: 'Meldingen staan uit op dit apparaat.', geblokkeerd: 'Meldingen zijn geblokkeerd. Zet ze aan via de instellingen van je telefoon of browser.', installeren: 'Op een iPhone werken meldingen alleen als de app op je beginscherm staat.', niet: 'Deze browser ondersteunt geen meldingen.' }[push];
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  el.innerHTML = `
    <section class="section hero" style="margin-top:16px;padding:20px">
      ${ring('right:-44px;bottom:-50px;width:140px;height:150px;border-width:18px;border-color:#0FA3B8;border-radius:36px')}
      <img src="img/logo-white.png" alt="" style="display:block;height:14px;width:87px;opacity:.85">
      <div class="row" style="gap:14px;margin-top:16px">
        ${avatar(me.id, me.full_name, 'lg')}
        <div>
          <div class="display" style="font-size:26px;line-height:1.1">${esc(me.full_name)}</div>
          <div class="small" style="opacity:.85">${esc(me.email)}</div>
          ${me.is_admin ? '<span class="badge red" style="display:inline-block;margin-top:6px">Beheerder</span>' : ''}
        </div>
      </div>
    </section>

    <form class="section card" id="pf">
      <h2>Mijn gegevens</h2>
      <label class="field" for="nm">Naam zoals collega's die zien</label>
      <input class="input" id="nm" name="full_name" required value="${esc(me.full_name)}">
      <label class="field" for="bd">Verjaardag</label>
      <input class="input" type="date" id="bd" name="birthday" value="${esc(priv?.birthday || '')}">
      <div class="row" style="margin-top:14px">
        <div style="flex:1"><div style="font-weight:600">Verjaardag tonen</div><div class="small muted">Collega's zien je verjaardag en kunnen je feliciteren</div></div>
        <button type="button" class="switch" role="switch" id="sb" aria-checked="${me.show_birthday}" aria-label="Verjaardag tonen"></button>
      </div>
      <button class="btn navy block" type="submit" style="margin-top:16px">Opslaan</button>
    </form>

    <section class="section card">
      <h2>Meldingen</h2>
      <p class="small muted" style="margin-top:4px">${pushText}</p>
      ${push === 'uit' ? '<button class="btn primary block" data-act="pushon" style="margin-top:12px">Meldingen aanzetten</button>' : ''}
      ${push === 'aan' ? `
        ${prefList.map(([k, l, d]) => `<div class="row" style="margin-top:14px">
          <div style="flex:1"><div style="font-weight:600">${l}</div><div class="small muted">${d}</div></div>
          <button type="button" class="switch" role="switch" data-pref="${k}" aria-checked="${prefs[k] !== false}" aria-label="${l}"></button></div>`).join('')}
        <div class="grid2" style="margin-top:14px">
          <button class="btn soft" data-act="pushtest">Testmelding</button>
          <button class="btn ghost" data-act="pushoff">Uitzetten</button>
        </div>` : ''}
    </section>

    ${!standalone ? `<section class="section card" style="border:1.5px dashed #0B7285">
      <h2>Zet de app op je beginscherm</h2>
      <p class="small" style="margin-top:6px">${ios
        ? 'Tik in Safari op de deelknop (vierkantje met pijl) en kies <strong>Zet op beginscherm</strong>.'
        : 'Tik in Chrome op het menu (drie puntjes) en kies <strong>App installeren</strong> of <strong>Toevoegen aan startscherm</strong>.'}</p>
    </section>` : ''}

    ${me.is_admin ? `<section class="section card" style="padding:4px 16px">
      <a href="#/beheer" class="row" style="min-height:56px;text-decoration:none">
        ${icon('settings', 22)}<span style="flex:1;font-weight:700">Beheer</span>${icon('chevron', 18, '#5B6B7C')}</a>
    </section>` : ''}

    <div class="section" style="margin-top:20px">
      <button class="btn danger block" id="logout">Uitloggen</button>
      <button class="btn ghost block" id="pw" style="margin-top:10px">Wachtwoord wijzigen</button>
      <p class="small muted" style="text-align:center;margin-top:12px">Overdevest App · versie ${VERSION}</p>
      <p style="text-align:center"><button class="linkbtn" id="news">Wat is er nieuw?</button> · <button class="linkbtn" id="terms">Gebruiksvoorwaarden</button></p>
    </div>
  `;

  const sw = el.querySelector('#sb');
  sw.addEventListener('click', () => sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') !== 'true'));
  el.querySelector('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const updated = await q(sb.from('profiles').update({ full_name: fd.get('full_name').trim(), show_birthday: sw.getAttribute('aria-checked') === 'true' }).eq('id', me.id).select().single());
      await q(sb.from('private_profiles').upsert({ user_id: me.id, birthday: fd.get('birthday') || null }));
      Object.assign(me, updated);
      await loadPeople(true);
      toast('Opgeslagen');
    } catch (err) { toast(err.message, true); }
  });
  el.querySelector('#logout').addEventListener('click', () => sb.auth.signOut());
  el.querySelector('#news').addEventListener('click', () => sheet(`<div><h2>Wat is er nieuw?</h2>
    ${CHANGES.map(([v, d, list]) => `<h3 style="margin-top:14px;font-size:16px">Versie ${v} <span class="small muted" style="font-weight:400">· ${d}</span></h3>
      <ul style="padding-left:18px;margin:6px 0 0;font-size:14px">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}
    <button class="btn ghost block" type="button" data-close style="margin-top:16px">Sluiten</button></div>`));
  el.querySelector('#terms').addEventListener('click', () => sheet(`<div><h2>Gebruiksvoorwaarden</h2><div style="font-size:14px;margin-top:8px">${TERMS}</div>
    <button class="btn ghost block" type="button" data-close style="margin-top:16px">Sluiten</button></div>`));
  el.querySelector('#pw').addEventListener('click', () => sheet(`<form><h2>Wachtwoord wijzigen</h2>
    <label class="field" for="p1">Nieuw wachtwoord</label><input class="input" id="p1" name="p1" type="password" minlength="8" required autocomplete="new-password" placeholder="Minimaal 8 tekens">
    <label class="field" for="p2">Herhaal wachtwoord</label><input class="input" id="p2" name="p2" type="password" minlength="8" required autocomplete="new-password">
    <button class="btn primary block" type="submit" style="margin-top:16px">Opslaan</button>
    <button class="btn ghost block" type="button" data-close style="margin-top:8px">Annuleren</button></form>`,
    async (fd) => {
      if (fd.get('p1') !== fd.get('p2')) throw new Error('De wachtwoorden zijn niet hetzelfde.');
      const { error } = await sb.auth.updateUser({ password: fd.get('p1') });
      if (error) throw new Error(/same/i.test(error.message) ? 'Dat is je huidige wachtwoord.' : 'Kies een sterker wachtwoord van minimaal 8 tekens.');
      toast('Wachtwoord gewijzigd');
    }));
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act], [data-pref]');
    if (!b) return;
    try {
      if (b.dataset.pref) {
        const on = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', on);
        const notify = { ...(me.notify || {}), [b.dataset.pref]: on };
        await q(sb.from('profiles').update({ notify }).eq('id', me.id));
        me.notify = notify;
        return;
      }
      b.disabled = true;
      if (b.dataset.act === 'pushon') { await enablePush(me.id); toast('Meldingen staan aan'); }
      if (b.dataset.act === 'pushoff') { await disablePush(); toast('Meldingen staan uit'); }
      if (b.dataset.act === 'pushtest') { await testPush(); toast('Testmelding verstuurd'); }
      if (b.dataset.act !== 'pushtest') render(el, ctx);
    } catch (err) { toast(err.message, true); }
    b.disabled = false;
  };
}
