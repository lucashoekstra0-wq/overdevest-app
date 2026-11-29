import { sb, q, configured, loadPeople, personName } from './sb.js';
import { ALLOWED_DOMAIN } from './config.js';
import { esc, icon, initials, colorIndex, toast } from './ui.js';

const app = document.getElementById('app');

const ROUTES = {
  home:      { tab: 'home',      load: () => import('./pages/home.js') },
  lunch:     { tab: 'lunch',     load: () => import('./pages/lunch.js') },
  agenda:    { tab: 'agenda',    load: () => import('./pages/agenda.js') },
  social:    { tab: 'social',    load: () => import('./pages/social.js') },
  werknemer: { tab: 'werknemer', load: () => import('./pages/werknemer.js') },
  darts:     { tab: 'werknemer', load: () => import('./pages/darts.js') },
  koffie:    { tab: 'home', sub: 'Koffie aanvragen', load: () => import('./pages/koffie.js') },
  profiel:   { tab: null,   sub: 'Mijn profiel',     load: () => import('./pages/profiel.js') },
  beheer:    { tab: null,   sub: 'Beheer',           load: () => import('./pages/beheer.js'), admin: true }
};

const TABS = [
  ['home', 'Home', 'home'],
  ['lunch', 'Lunch', 'lunch'],
  ['agenda', 'Agenda', 'agenda'],
  ['social', 'Social', 'social'],
  ['werknemer', 'Punten', 'trophy']
];

const ctx = {
  me: null,
  go: (route) => { location.hash = '#/' + route; },
  refresh: () => render(),
  pendingCoffee: 0
};

// ------------------------------------------------------------------
//  Start
// ------------------------------------------------------------------
async function start() {
  if (!configured) {
    app.innerHTML = `<div class="login"><div class="hero">
      <img src="img/logo-white.png" alt="Overdevest" style="height:18px;width:112px">
      <div class="big" style="font-size:32px;margin-top:16px">Bijna klaar</div>
      <p style="margin-top:8px">Vul je Supabase-gegevens in <code>js/config.js</code> in. Zie README.md voor de stappen.</p>
    </div></div>`;
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  sb.auth.onAuthStateChange((event, s) => {
    if (event === 'SIGNED_IN' && !ctx.me) boot(s);
    if (event === 'SIGNED_OUT') { ctx.me = null; showLogin(); }
  });
  if (session) await boot(session); else showLogin();
}

async function boot(session) {
  try {
    const me = await q(sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle());
    if (!me) throw new Error('Je account is nog niet compleet. Neem contact op met een beheerder.');
    if (!me.active) throw new Error('Je account wacht op goedkeuring door een beheerder. Zodra je bent goedgekeurd, kun je hier opnieuw inloggen.');
    // Na een wachtwoord-reset eerst zelf een nieuw wachtwoord kiezen, daarna (eenmalig) de voorwaarden
    if (me.must_reset) return showNewPassword(me, session);
    if (!me.terms_at) return showTerms(me, session);
    ctx.me = me;
    await loadPeople();
    if (location.hash.includes('access_token') || !location.hash.startsWith('#/')) history.replaceState(null, '', '#/home');
    listenRealtime();
    render();
  } catch (e) {
    const pending = e.message.includes('goedkeuring');
    app.innerHTML = `<div class="login"><div class="card"><h2>${pending ? 'Bijna binnen' : 'Er ging iets mis'}</h2><p class="muted" style="margin-top:6px">${esc(e.message)}</p>
      ${pending ? '<button class="btn primary block" style="margin-top:16px" id="retry">Opnieuw proberen</button>' : ''}
      <button class="btn navy block" style="margin-top:10px" id="logout">Uitloggen</button></div></div>`;
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    document.getElementById('logout').onclick = () => sb.auth.signOut();
  }
}

// ------------------------------------------------------------------
//  Nieuw wachtwoord kiezen (na een reset door een beheerder)
// ------------------------------------------------------------------
function showNewPassword(me, session) {
  app.innerHTML = `<div class="login"><form class="card" id="npw">
    <h2>Kies een nieuw wachtwoord</h2>
    <p class="muted small" style="margin-top:6px">Je wachtwoord is gereset door een beheerder. Kies nu je eigen wachtwoord.</p>
    <label class="field" for="p1">Nieuw wachtwoord</label>
    <input class="input" id="p1" type="password" minlength="8" required autocomplete="new-password" placeholder="Minimaal 8 tekens">
    <label class="field" for="p2">Herhaal wachtwoord</label>
    <input class="input" id="p2" type="password" minlength="8" required autocomplete="new-password">
    <button class="btn primary block" type="submit" style="margin-top:14px">Opslaan</button>
    <button class="linkbtn" type="button" id="out" style="margin-top:6px">Uitloggen</button></form></div>`;
  document.getElementById('out').onclick = () => sb.auth.signOut();
  document.getElementById('npw').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const pw = e.target.p1.value;
      if (pw !== e.target.p2.value) throw new Error('De wachtwoorden zijn niet hetzelfde.');
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) throw new Error(/same/i.test(error.message) ? 'Kies een ander wachtwoord dan het tijdelijke.' : 'Kies een sterker wachtwoord van minimaal 8 tekens.');
      await q(sb.from('profiles').update({ must_reset: false }).eq('id', me.id));
      toast('Nieuw wachtwoord opgeslagen');
      boot(session);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });
}

// ------------------------------------------------------------------
//  Gebruiksvoorwaarden (eenmalig)
// ------------------------------------------------------------------
export const TERMS = `
  <p>De Overdevest App is er voor collega's van Overdevest Adviseurs: lunch, koffie, ruimtes, activiteiten en wat er verder op kantoor speelt.</p>
  <ul style="padding-left:18px;margin:10px 0;display:flex;flex-direction:column;gap:6px">
    <li><strong>Wat we bewaren:</strong> je naam en werkadres, en wat je zelf invult (aanwezigheid, lunch, reserveringen, berichten, foto's, punten). Je verjaardag alleen als je die invult.</li>
    <li><strong>Wie het ziet:</strong> alleen collega's met een goedgekeurd account. Op het TV-scherm in de kantine staan alleen voornamen. Ideeën uit de ideeënbox leest alleen de directie. Legt de directie een idee voor aan collega's om te stemmen, dan staat jouw naam er niet bij.</li>
    <li><strong>Netjes gebruiken:</strong> deel geen vertrouwelijke informatie van klanten of projecten en plaats alleen foto's waarvoor dat mag. Wees respectvol; beheerders kunnen berichten weghalen.</li>
    <li><strong>Meldingen:</strong> je zet ze zelf aan of uit, via je profiel.</li>
    <li><strong>Uit dienst:</strong> dan wordt je account uitgezet. Wil je dat je gegevens verwijderd worden, vraag het een beheerder.</li>
  </ul>
  <p>Vragen? Stel ze aan een beheerder.</p>`;

function showTerms(me, session) {
  app.innerHTML = `<div class="login"><div class="card">
    <h2>Welkom, ${esc(me.full_name.split(' ')[0])}!</h2>
    <p class="small muted" style="margin-top:4px">Lees even de spelregels van de app.</p>
    <div style="font-size:15px;margin-top:10px">${TERMS}</div>
    <button class="btn primary block" id="ok" style="margin-top:16px">Akkoord, aan de slag</button>
    <button class="linkbtn" id="out" style="margin-top:6px">Uitloggen</button></div></div>`;
  document.getElementById('out').onclick = () => sb.auth.signOut();
  document.getElementById('ok').onclick = async (e) => {
    e.target.disabled = true;
    try {
      await q(sb.from('profiles').update({ terms_at: new Date().toISOString() }).eq('id', me.id));
      sessionStorage.setItem('askPush', '1');
      boot(session);
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
}

// ------------------------------------------------------------------
//  Inloggen met e-mailadres en wachtwoord (nieuwe accounts: goedkeuring door beheerder)
// ------------------------------------------------------------------
function showLogin(step = 'login', email = '') {
  app.innerHTML = `
    <div class="login">
      <div class="hero" style="margin-bottom:16px">
        <span class="ring" aria-hidden="true" style="right:-40px;top:-46px;width:140px;height:156px;border-width:20px;border-color:#E5482D;border-radius:38px"></span>
        <span class="ring" aria-hidden="true" style="right:-26px;bottom:-60px;width:90px;height:100px;border-width:14px;border-color:#0FA3B8;border-radius:28px"></span>
        <img src="img/logo-white.png" alt="Overdevest" style="height:20px;width:124px;display:block">
        <div class="big" style="font-size:36px;margin-top:22px;max-width:230px">Welkom bij de Overdevest App</div>
        <p style="margin-top:8px;opacity:.85;max-width:240px">Lunch, koffie, agenda en alles wat er op kantoor speelt.</p>
      </div>
      <form class="card" id="loginForm">
        <h2 style="margin-bottom:4px">${step === 'signup' ? 'Account aanmaken' : 'Inloggen'}</h2>
        <label class="field" for="email">Je werk-e-mailadres</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" required placeholder="naam@${esc(ALLOWED_DOMAIN)}" value="${esc(email)}">
        <label class="field" for="password">Wachtwoord</label>
        <input class="input" id="password" name="password" type="password" required minlength="8"
          autocomplete="${step === 'signup' ? 'new-password' : 'current-password'}" placeholder="${step === 'signup' ? 'Minimaal 8 tekens' : ''}">
        ${step === 'signup' ? `
          <label class="field" for="password2">Herhaal wachtwoord</label>
          <input class="input" id="password2" name="password2" type="password" required minlength="8" autocomplete="new-password">
          <button class="btn primary block" type="submit" style="margin-top:14px">Account aanmaken</button>
          <p class="small muted" style="margin-top:10px">Alleen @${esc(ALLOWED_DOMAIN)}-adressen. Na het aanmaken keurt een beheerder je account goed.</p>
          <button class="linkbtn" type="button" id="switch" style="margin-top:6px">Ik heb al een account</button>
        ` : `
          <button class="btn primary block" type="submit" style="margin-top:14px">Inloggen</button>
          <button class="linkbtn" type="button" id="switch" style="margin-top:6px">Nog geen account? Maak er een aan</button>
          <p class="small muted" style="margin-top:6px">Wachtwoord vergeten? Vraag een beheerder om je wachtwoord te resetten.</p>
        `}
      </form>
    </div>`;

  const form = document.getElementById('loginForm');
  document.getElementById('switch').addEventListener('click', () =>
    showLogin(step === 'signup' ? 'login' : 'signup', form.email.value.trim()));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const addr = form.email.value.trim().toLowerCase();
      const password = form.password.value;
      if (ALLOWED_DOMAIN && !addr.endsWith('@' + ALLOWED_DOMAIN)) throw new Error(`Gebruik je @${ALLOWED_DOMAIN}-adres.`);
      if (step === 'signup') {
        if (password !== form.password2.value) throw new Error('De wachtwoorden zijn niet hetzelfde.');
        const { data, error } = await sb.auth.signUp({ email: addr, password });
        if (error) throw new Error(
          error.message.includes('Database error') ? 'Dit e-mailadres heeft geen toegang.' :
          /already registered|already exists/i.test(error.message) ? 'Voor dit adres bestaat al een account. Log in met je wachtwoord.' :
          /password/i.test(error.message) ? 'Kies een sterker wachtwoord van minimaal 8 tekens.' : error.message);
        if (!data.session) throw new Error('Voor dit adres bestaat al een account. Log in met je wachtwoord.');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: addr, password });
        if (error) throw new Error('E-mailadres of wachtwoord klopt niet.');
      }
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  });
}

// ------------------------------------------------------------------
//  Router en schermopbouw
// ------------------------------------------------------------------
window.addEventListener('hashchange', () => ctx.me && render());

async function render() {
  const name = (location.hash.replace('#/', '').split('?')[0]) || 'home';
  const route = ROUTES[name] || ROUTES.home;
  if (route.admin && !ctx.me.is_admin) return ctx.go('home');

  const me = ctx.me;
  const top = route.sub
    ? `<header class="topbar sub">
         <a class="iconbtn" href="#/home" aria-label="Terug">${icon('back', 24)}</a>
         <span class="title">${esc(route.sub)}</span>
       </header>`
    : `<header class="topbar">
         <img class="logo" src="img/logo-navy.png" alt="Overdevest">
         <div class="row" style="gap:2px">
           <a class="iconbtn" href="#/koffie" aria-label="Koffieverzoeken${ctx.pendingCoffee ? ', ' + ctx.pendingCoffee + ' open' : ''}">
             ${icon('coffee', 22)}${ctx.pendingCoffee ? '<span class="dot"></span>' : ''}</a>
           <a class="iconbtn" href="#/profiel" aria-label="Mijn profiel"><span class="avatar c${colorIndex(me.id)}">${esc(initials(me.full_name))}</span></a>
         </div>
       </header>`;

  const tabs = `<nav class="tabbar" aria-label="Hoofdmenu">${TABS.map(([r, label, ic]) =>
    `<a href="#/${r}" class="tab ${route.tab === r ? 'on' : ''}" ${route.tab === r ? 'aria-current="page"' : ''}><span class="ic">${icon(ic, 22)}</span>${label}</a>`).join('')}</nav>`;

  app.innerHTML = `${top}<main class="page" id="page"><div class="loading">Laden…</div></main>${tabs}`;
  window.scrollTo(0, 0);
  const el = document.getElementById('page');
  try {
    const mod = await route.load();
    await mod.render(el, ctx);
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="section card"><h2>Kon niet laden</h2><p class="muted" style="margin-top:6px">${esc(e.message)}</p>
      <button class="btn navy" style="margin-top:12px" onclick="location.reload()">Opnieuw proberen</button></div>`;
  }
}

// ------------------------------------------------------------------
//  Live meldingen in de app (koffie)
// ------------------------------------------------------------------
async function countCoffee() {
  const since = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
  const { count } = await sb.from('coffee_requests').select('id', { count: 'exact', head: true }).eq('status', 'nieuw').gte('created_at', since);
  ctx.pendingCoffee = count || 0;
}

function listenRealtime() {
  countCoffee();
  sb.channel('kantoor')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'coffee_requests' }, async ({ new: r }) => {
      await countCoffee();
      if (r.requester !== ctx.me.id) showCoffeeNotice(r);
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'coffee_requests' }, async ({ new: r }) => {
      await countCoffee();
      if (r.requester === ctx.me.id && r.handler && r.handler !== ctx.me.id) {
        const msg = { geaccepteerd: `${personName(r.handler)} pakt je koffie op`, onderweg: `${personName(r.handler)} komt eraan met de koffie`, gebracht: 'Je koffie is gebracht. Geniet ervan!' }[r.status];
        if (msg) toast(msg);
      }
      if (location.hash.startsWith('#/koffie')) render();
    })
    .subscribe();
}

function showCoffeeNotice(r) {
  const n = Object.values(r.items || {}).reduce((a, b) => a + Number(b), 0);
  const box = document.createElement('div');
  box.className = 'notice';
  box.innerHTML = `<div class="card" role="alert" style="box-shadow:0 10px 30px rgba(11,46,79,.25);display:flex;gap:12px;align-items:center">
      <span class="avatar md c0">${icon('coffee', 20, '#0B2E4F')}</span>
      <div style="flex:1"><strong>${esc(personName(r.requester))} vraagt ${n} drankjes</strong><div class="small muted">Wie pakt het op?</div></div>
      <a class="btn primary sm" href="#/koffie">Bekijk</a>
    </div>`;
  document.body.appendChild(box);
  box.querySelector('a').addEventListener('click', () => box.remove());
  setTimeout(() => box.remove(), 12000);
}

start();
