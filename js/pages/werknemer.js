import { sb, q, personName, loadPeople } from '../sb.js';
import { esc, icon, ring, avatar, ago, toast, sheet } from '../ui.js';
import { getSettings } from './shared.js';
import { currentRound, previousRounds, roundLabel, timeLeft, scores, topTied, roundTabs } from './rounds.js';

let picked = null;
let draftReason = null;

// Standaard snelknoppen (beheerders passen ze aan in Beheer > Punten)
export const TASKS = [
  ['Afval weggebracht', 5],
  ['Vaatwasser in- of uitgeruimd', 3],
  ['Keuken opgeruimd', 3],
  ['Boodschappen gehaald', 3],
  ['Koffie of thee rondgebracht', 2],
  ['Collega uit de brand geholpen', 3],
  ['Planten water gegeven', 1]
];

const medal = ['#FFC857', '#C9D2DC', '#E9A27A'];
const first = (id) => personName(id).split(' ')[0];

export async function render(el, ctx) {
  const me = ctx.me;
  const round = await currentRound();
  const past = previousRounds(round, 6);
  const month = round.slice(0, 7);

  const [people, points, noms, pastPoints, pastNoms, monthPoints, monthNoms] = await Promise.all([
    loadPeople(),
    q(sb.from('points').select('*').eq('round', round).order('created_at', { ascending: false })),
    q(sb.from('nominations').select('*').eq('week', round)),
    q(sb.from('points').select('round, user_id, amount').in('round', past)),
    q(sb.from('nominations').select('week, nominee').in('week', past)),
    q(sb.from('points').select('user_id, amount').like('round', month + '%')),
    q(sb.from('nominations').select('nominee').like('week', month + '%'))
  ]);

  const ranking = scores(points, noms, people);
  const winners = past.map(r => ({
    round: r,
    top: topTied(scores(pastPoints.filter(p => p.round === r), pastNoms.filter(n => n.week === r), people))
  })).filter(w => w.top.length);
  const last = winners[0]?.round === past[0] ? winners[0] : null;
  const monthRanking = scores(monthPoints, monthNoms, people);
  const myRow = ranking.find(r => r.id === me.id);
  const myPlace = myRow ? ranking.indexOf(myRow) + 1 : 0;

  const mine = noms.find(n => n.nominator === me.id);
  const colleagues = Object.values(people).filter(p => p.active && p.id !== me.id);
  if (!picked || !colleagues.some(c => c.id === picked)) picked = mine?.nominee || null;
  const lastName = last ? last.top.map(t => first(t.id)).join(' & ') : '';

  el.innerHTML = `
    <section class="page-head">
      <h1>Collega van de week</h1>
      <p>Verdien punten met klusjes en nominaties · winnaar bekend ${roundLabel(round)} om 17:00</p>
    </section>
    ${roundTabs('werknemer')}

    <section class="section hero" style="min-height:186px">
      <span aria-hidden="true" style="position:absolute;right:46px;top:-8px;width:20px;height:58px;background:#0FA3B8;transform:skewX(22deg);transform-origin:bottom"></span>
      <span aria-hidden="true" style="position:absolute;right:76px;top:-8px;width:20px;height:58px;background:#E5482D;transform:skewX(-22deg);transform-origin:bottom"></span>
      ${ring('right:22px;top:44px;width:104px;height:120px;border-width:18px;border-color:#E5482D;border-radius:26px')}
      ${last ? `<span class="avatar c0" aria-hidden="true" style="position:absolute;right:40px;top:62px;width:68px;height:84px;border-radius:12px;font-size:22px">${esc(personName(last.top[0].id).split(' ').map(s => s[0]).join('').slice(0, 2))}</span>` : ''}
      <div class="eyebrow">Collega van vorige week</div>
      ${last ? `
        <div class="display" style="font-size:${lastName.length > 12 ? 32 : 44}px;line-height:1;margin-top:6px;max-width:200px">${esc(lastName)}</div>
        <div style="font-size:15px;font-weight:600;margin-top:4px">${last.top[0].points} punten${last.top.length > 1 ? ' · gedeelde winst' : ''}</div>`
      : `<div class="display" style="font-size:30px;line-height:1.05;margin-top:8px;max-width:200px">Nog geen winnaar</div>
         <p style="margin-top:8px;font-size:14px;opacity:.9;max-width:200px">Doe een klusje of nomineer een collega. Vrijdag om 17:00 staat de winnaar hier.</p>`}
    </section>

    <section class="section card" style="display:flex;gap:12px;align-items:center">
      <span class="avatar md c1" aria-hidden="true">${icon('trophy', 20, '#0B2E4F')}</span>
      <div style="flex:1"><strong>${myRow ? `Jij staat ${myPlace}e met ${myRow.points} punt${myRow.points === 1 ? '' : 'en'}` : 'Jij hebt deze week nog geen punten'}</strong>
        <div class="small muted">Winnaar bekend ${timeLeft(round)} (${roundLabel(round)}, 17:00)</div></div>
    </section>

    <section class="section card" style="padding-bottom:8px">
      <div class="row" style="justify-content:space-between"><h2 class="display" style="font-size:21px">Stand deze week</h2><span class="small muted">punten</span></div>
      <ul class="list" style="margin-top:4px">
        ${ranking.length ? ranking.slice(0, 10).map((r, i) => `<li>
          <span style="width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;${i < 3 ? `background:${medal[i]}` : 'color:#5B6B7C'}">${i + 1}</span>
          ${avatar(r.id, personName(r.id))}
          <span style="flex:1"><span style="font-weight:600">${esc(personName(r.id))}${r.id === me.id ? ' (jij)' : ''}</span>
            <span class="small muted" style="display:block">${[r.tasks ? `${r.tasks} klus${r.tasks === 1 ? '' : 'sen'}` : '', r.nominations ? `${r.nominations} nominatie${r.nominations === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span></span>
          <strong style="font-size:18px">${r.points}</strong></li>`).join('') : '<li class="empty">Nog geen punten deze week.</li>'}
      </ul>
    </section>

    ${me.is_admin ? `<section class="section">
      <button class="btn primary block" data-act="give">${icon('plus', 20)} Punten geven</button>
      <p class="small muted" style="margin-top:6px">Alleen beheerders zien deze knop. Jezelf punten geven kan niet.</p>
    </section>` : ''}

    <section class="section card" style="padding-bottom:8px">
      <h2 style="margin-bottom:4px">Zo zijn de punten verdiend</h2>
      <ul class="list">
        ${points.length ? points.slice(0, 15).map(p => `<li>
          ${avatar(p.user_id, personName(p.user_id))}
          <span style="flex:1"><span style="font-weight:600">${esc(first(p.user_id))}</span> · ${esc(p.reason || 'punten')}
            <span class="small muted" style="display:block">${p.awarded_by ? `van ${esc(first(p.awarded_by))}` : 'automatisch'} · ${ago(p.created_at)}</span></span>
          <strong style="color:${p.amount > 0 ? '#0B7285' : '#C93A1F'}">${p.amount > 0 ? '+' : ''}${p.amount}</strong>
          ${me.is_admin ? `<button class="iconbtn" data-act="undo" data-id="${p.id}" aria-label="Punten weghalen">${icon('trash', 18)}</button>` : ''}</li>`).join('')
        : '<li class="empty">Nog niks deze week. Afval weggebracht? Vraag Lucas of Dennis om punten!</li>'}
      </ul>
    </section>

    <section class="section card">
      <h2 style="margin-bottom:4px">Nomineer een collega</h2>
      <p class="small muted" style="margin-bottom:10px">Elke nominatie is 1 punt waard.</p>
      ${mine ? `<div style="background:#E3F5F8;border-radius:14px;padding:12px 14px;margin-bottom:12px">
        Je hebt <strong>${esc(personName(mine.nominee))}</strong> genomineerd. Je kunt dit nog wijzigen.</div>` : ''}
      <div class="chips" role="group" aria-label="Kies een collega">
        ${colleagues.map(c => `<button class="chip" data-act="pick" data-id="${c.id}" aria-pressed="${picked === c.id}">${esc(c.full_name)}</button>`).join('') || '<span class="empty">Nog geen collega’s aangemeld.</span>'}
      </div>
      <label class="field" for="reason">Waarom verdient ${picked ? esc(first(picked)) : 'diegene'} het?</label>
      <textarea class="input" id="reason" rows="2" placeholder="Bijv. hielp me uit de brand met de DO-tekeningen">${esc(draftReason ?? mine?.reason ?? '')}</textarea>
      <button class="btn primary block" data-act="send" style="margin-top:12px" ${picked ? '' : 'disabled'}>${mine ? 'Nominatie bijwerken' : 'Nominatie versturen'}</button>
      ${mine ? `<button class="linkbtn" data-act="withdraw" style="margin-top:4px">Nominatie intrekken</button>` : ''}
      <p class="small muted" style="margin-top:8px">Eén nominatie per week. Jezelf nomineren kan niet.</p>
    </section>

    ${monthRanking.length ? `<section class="section card" style="padding-bottom:8px">
      <div class="row" style="justify-content:space-between"><h2 class="display" style="font-size:21px">Collega van de maand</h2><span class="small muted">tussenstand</span></div>
      <ul class="list" style="margin-top:4px">
        ${monthRanking.slice(0, 3).map((r, i) => `<li>
          <span style="width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;background:${medal[i]}">${i + 1}</span>
          ${avatar(r.id, personName(r.id))}<span style="flex:1;font-weight:600">${esc(personName(r.id))}</span><strong>${r.points}</strong></li>`).join('')}
      </ul>
    </section>` : ''}

    ${winners.length ? `<h2 class="section-title">Eerdere winnaars</h2>
    <div style="display:flex;gap:10px;overflow-x:auto;padding:0 16px 4px">
      ${winners.map(w => `<div class="card" style="flex-shrink:0;width:112px;padding:12px;text-align:center">
        <div style="display:flex;justify-content:center;margin-bottom:6px">${avatar(w.top[0].id, personName(w.top[0].id), 'md')}</div>
        <div style="font-weight:700;font-size:15px">${esc(w.top.map(t => first(t.id)).join(' & '))}</div>
        <div class="small muted">${roundLabel(w.round)} · ${w.top[0].points} pt</div></div>`).join('')}
    </div>` : ''}
    <div style="height:16px"></div>
  `;

  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'pick') { draftReason = el.querySelector('#reason').value; picked = b.dataset.id; render(el, ctx); }
      if (b.dataset.act === 'send') {
        const reason = el.querySelector('#reason').value.trim();
        await q(sb.from('nominations').upsert({ week: round, nominator: me.id, nominee: picked, reason }, { onConflict: 'week,nominator' }));
        draftReason = null; toast('Nominatie verstuurd'); render(el, ctx);
      }
      if (b.dataset.act === 'withdraw') {
        await q(sb.from('nominations').delete().eq('week', round).eq('nominator', me.id));
        picked = null; toast('Nominatie ingetrokken'); render(el, ctx);
      }
      if (b.dataset.act === 'give') givePoints(colleagues, round, () => render(el, ctx));
      if (b.dataset.act === 'undo') {
        if (!confirm('Deze punten weghalen?')) return;
        await q(sb.from('points').delete().eq('id', b.dataset.id));
        toast('Punten weggehaald'); render(el, ctx);
      }
    } catch (err) { toast(err.message, true); }
  };
}

async function givePoints(colleagues, round, done) {
  const tasks = (await getSettings()).point_tasks || TASKS;
  const s = sheet(`<form><h2>Punten geven</h2>
    <label class="field" for="who">Aan wie?</label>
    <select class="input" id="who" name="who" required>
      <option value="">Kies een collega</option>
      ${colleagues.map(c => `<option value="${c.id}">${esc(c.full_name)}</option>`).join('')}
    </select>
    <label class="field">Waarvoor?</label>
    <div class="chips" role="group" aria-label="Kies een klus">
      ${tasks.map(([t, n], i) => `<button type="button" class="chip" data-task="${i}" aria-pressed="false">${esc(t)} · ${n}</button>`).join('')}
    </div>
    <label class="field" for="rs">Omschrijving</label>
    <input class="input" id="rs" name="reason" required maxlength="120" placeholder="Bijv. afval weggebracht">
    <label class="field" for="am">Aantal punten</label>
    <input class="input" id="am" name="amount" type="number" required min="-20" max="50" step="1" value="3">
    <p class="small muted" style="margin-top:6px">Een min-getal haalt punten af, bijv. als iets niet klopte.</p>
    <button class="btn primary block" type="submit" style="margin-top:16px">Punten geven</button>
    <button class="btn ghost block" type="button" data-close style="margin-top:8px">Annuleren</button></form>`,
    async (fd) => {
      const amount = Number(fd.get('amount'));
      if (!fd.get('who')) throw new Error('Kies een collega.');
      if (!amount) throw new Error('Vul een aantal punten in.');
      await q(sb.from('points').insert({ user_id: fd.get('who'), amount, reason: fd.get('reason').trim(), round }));
      toast(`${amount > 0 ? '+' : ''}${amount} punten voor ${first(fd.get('who'))}`);
      done();
    });
  s.el.querySelectorAll('[data-task]').forEach(btn => btn.addEventListener('click', () => {
    const [t, n] = tasks[btn.dataset.task];
    s.el.querySelectorAll('[data-task]').forEach(x => x.setAttribute('aria-pressed', String(x === btn)));
    s.el.querySelector('#rs').value = t;
    s.el.querySelector('#am').value = n;
  }));
}
