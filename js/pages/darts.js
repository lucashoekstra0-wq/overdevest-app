import { sb, q, personName, loadPeople } from '../sb.js';
import { esc, icon, ring, avatar, ago, toast } from '../ui.js';
import { currentRound, previousRounds, roundLabel, timeLeft, dartsTable, topTied, roundTabs } from './rounds.js';

let winner = null;
let losers = new Set();

const medal = ['#FFC857', '#C9D2DC', '#E9A27A'];
const first = (id) => personName(id).split(' ')[0];
const pct = (r) => Math.round((r.wins / r.played) * 100);

export async function render(el, ctx) {
  const me = ctx.me;
  const round = await currentRound();
  const past = previousRounds(round, 6);

  const [people, games, pastGames] = await Promise.all([
    loadPeople(),
    q(sb.from('darts_games').select('*').eq('round', round).order('created_at', { ascending: false })),
    q(sb.from('darts_games').select('round, winner, losers').in('round', past))
  ]);

  const table = dartsTable(games, people);
  const champs = past.map(r => ({ round: r, top: topTied(dartsTable(pastGames.filter(g => g.round === r), people), 'darts') }))
    .filter(c => c.top.length);
  const last = champs[0]?.round === past[0] ? champs[0] : null;
  const players = Object.values(people).filter(p => p.active);
  if (winner && !players.some(p => p.id === winner)) winner = null;
  losers.delete(winner);
  const lastName = last ? last.top.map(t => first(t.id)).join(' & ') : '';

  el.innerHTML = `
    <section class="page-head">
      <h1>Darts</h1>
      <p>Pauzepotjes bijhouden · dartkampioen bekend ${roundLabel(round)} om 17:00</p>
    </section>
    ${roundTabs('darts')}

    <section class="section hero teal" style="min-height:150px">
      ${ring('right:-30px;top:-34px;width:150px;height:150px;border-width:22px;border-color:#0B2E4F;border-radius:75px')}
      ${ring('right:22px;top:22px;width:46px;height:46px;border-width:12px;border-color:#E5482D;border-radius:23px')}
      <div class="eyebrow">Dartkampioen vorige week</div>
      ${last ? `
        <div class="display" style="font-size:${lastName.length > 12 ? 32 : 44}px;line-height:1;margin-top:6px;max-width:210px">${esc(lastName)}</div>
        <div style="font-size:15px;font-weight:600;margin-top:4px">${last.top[0].wins} van ${last.top[0].played} gewonnen</div>`
      : `<div class="display" style="font-size:30px;line-height:1.05;margin-top:8px;max-width:210px">Nog geen kampioen</div>
         <p style="margin-top:8px;font-size:14px;max-width:210px">Gooi een potje in de pauze en zet de uitslag hieronder.</p>`}
    </section>

    <section class="section card">
      <h2 style="margin-bottom:4px">Potje invoeren</h2>
      <label class="field">Wie heeft gewonnen?</label>
      <div class="chips" role="group" aria-label="Winnaar">
        ${players.map(p => `<button class="chip" data-act="win" data-id="${p.id}" aria-pressed="${winner === p.id}">${esc(p.full_name)}${p.id === me.id ? ' (ik)' : ''}</button>`).join('')}
      </div>
      <label class="field">Tegen wie?</label>
      <div class="chips" role="group" aria-label="Verliezers">
        ${players.filter(p => p.id !== winner).map(p => `<button class="chip" data-act="lose" data-id="${p.id}" aria-pressed="${losers.has(p.id)}">${esc(p.full_name)}${p.id === me.id ? ' (ik)' : ''}</button>`).join('')}
      </div>
      <button class="btn primary block" data-act="save" style="margin-top:14px" ${winner && losers.size ? '' : 'disabled'}>
        ${winner && losers.size ? `${esc(first(winner))} wint van ${[...losers].map(first).map(esc).join(', ')}` : 'Kies winnaar en tegenstander'}</button>
      <p class="small muted" style="margin-top:8px">Met meer mensen tegelijk gegooid? Kies dan alle verliezers. Foutje? Je kunt je eigen invoer hieronder weghalen.</p>
    </section>

    <section class="section card" style="padding-bottom:8px">
      <div class="row" style="justify-content:space-between"><h2 class="display" style="font-size:21px">Stand deze week</h2><span class="small muted">${timeLeft(round)}</span></div>
      <ul class="list" style="margin-top:4px">
        ${table.length ? table.slice(0, 10).map((r, i) => `<li>
          <span style="width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;${i < 3 && r.wins ? `background:${medal[i]}` : 'color:#5B6B7C'}">${i + 1}</span>
          ${avatar(r.id, personName(r.id))}
          <span style="flex:1"><span style="font-weight:600">${esc(personName(r.id))}${r.id === me.id ? ' (jij)' : ''}</span>
            <span class="small muted" style="display:block">${r.played} gespeeld · ${pct(r)}% gewonnen</span></span>
          <strong style="font-size:18px">${r.wins}</strong></li>`).join('') : '<li class="empty">Nog geen potjes deze week.</li>'}
      </ul>
      ${table.length ? '<p class="small muted" style="margin:4px 0 8px">Meeste overwinningen wint. Gelijk? Dan telt het winstpercentage.</p>' : ''}
    </section>

    <section class="section card" style="padding-bottom:8px">
      <h2 style="margin-bottom:4px">Laatste potjes</h2>
      <ul class="list">
        ${games.length ? games.slice(0, 12).map(g => `<li>
          ${avatar(g.winner, personName(g.winner))}
          <span style="flex:1"><strong style="display:inline">${esc(first(g.winner))}</strong> won van ${g.losers.map(first).map(esc).join(', ')}
            <span class="small muted" style="display:block">${ago(g.created_at)} · ingevoerd door ${esc(first(g.created_by))}</span></span>
          ${g.created_by === me.id || me.is_admin ? `<button class="iconbtn" data-act="del" data-id="${g.id}" aria-label="Potje weghalen">${icon('trash', 18)}</button>` : ''}</li>`).join('')
        : '<li class="empty">Nog geen potjes deze week.</li>'}
      </ul>
    </section>

    ${champs.length ? `<h2 class="section-title">Eerdere kampioenen</h2>
    <div style="display:flex;gap:10px;overflow-x:auto;padding:0 16px 4px">
      ${champs.map(c => `<div class="card" style="flex-shrink:0;width:112px;padding:12px;text-align:center">
        <div style="display:flex;justify-content:center;margin-bottom:6px">${avatar(c.top[0].id, personName(c.top[0].id), 'md')}</div>
        <div style="font-weight:700;font-size:15px">${esc(c.top.map(t => first(t.id)).join(' & '))}</div>
        <div class="small muted">${roundLabel(c.round)} · ${c.top[0].wins} winst</div></div>`).join('')}
    </div>` : ''}
    <div style="height:16px"></div>
  `;

  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'win') { winner = winner === b.dataset.id ? null : b.dataset.id; render(el, ctx); }
      if (b.dataset.act === 'lose') { losers.has(b.dataset.id) ? losers.delete(b.dataset.id) : losers.add(b.dataset.id); render(el, ctx); }
      if (b.dataset.act === 'save') {
        b.disabled = true;
        await q(sb.from('darts_games').insert({ winner, losers: [...losers], round }));
        toast(`Genoteerd: ${first(winner)} wint!`);
        winner = null; losers = new Set();
        render(el, ctx);
      }
      if (b.dataset.act === 'del') {
        if (!confirm('Dit potje weghalen?')) return;
        await q(sb.from('darts_games').delete().eq('id', b.dataset.id));
        toast('Potje weggehaald'); render(el, ctx);
      }
    } catch (err) { toast(err.message, true); b.disabled = false; }
  };
}
