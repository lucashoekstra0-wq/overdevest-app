// Rondes voor Collega van de week en Darts: van vrijdag 17:00 tot vrijdag 17:00.
// De code van een ronde is de datum van de vrijdag waarop hij eindigt ('2026-12-04').
import { sb, q } from '../sb.js';

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

// De server bepaalt de ronde (Nederlandse tijd), zo klopt het op elk apparaat
export async function currentRound() {
  return await q(sb.rpc('round_code'));
}

// Vorige rondes: steeds 7 dagen terug
export function previousRounds(code, n) {
  const out = [];
  const d = new Date(code + 'T12:00:00Z');
  for (let i = 1; i <= n; i++) {
    const x = new Date(d.getTime() - 7 * i * 86400000);
    out.push(x.toISOString().slice(0, 10));
  }
  return out;
}

export function roundLabel(code) {
  const [, m, d] = code.split('-').map(Number);
  return `vr ${d} ${MONTHS[m - 1]}`;
}

// Tijd tot de winnaar bekend is (vrijdag 17:00)
export function timeLeft(code) {
  const end = new Date(code + 'T17:00:00');
  const s = Math.max(0, (end - Date.now()) / 1000);
  const days = Math.floor(s / 86400), hours = Math.floor((s % 86400) / 3600), mins = Math.floor((s % 3600) / 60);
  if (days >= 1) return `nog ${days} dag${days === 1 ? '' : 'en'} en ${hours} uur`;
  if (hours >= 1) return `nog ${hours} uur en ${mins} min`;
  return `nog ${mins} min`;
}

// Stand: punten van beheerders + 1 punt per nominatie (zelfde regels als round_scores in de database)
export function scores(points, nominations, people) {
  const m = {};
  const row = (id) => (m[id] ||= { id, points: 0, tasks: 0, nominations: 0 });
  points.forEach(p => { const r = row(p.user_id); r.points += p.amount; r.tasks += 1; });
  nominations.forEach(n => { const r = row(n.nominee); r.points += 1; r.nominations += 1; });
  return Object.values(m)
    .filter(r => r.points > 0 && people[r.id]?.active !== false)
    .sort((a, b) => b.points - a.points || b.nominations - a.nominations || (people[a.id]?.full_name || '').localeCompare(people[b.id]?.full_name || ''));
}

// Darts-stand: meeste winstpartijen, daarna hoogste winstpercentage
export function dartsTable(games, people) {
  const m = {};
  const row = (id) => (m[id] ||= { id, wins: 0, played: 0 });
  games.forEach(g => {
    row(g.winner).wins += 1; row(g.winner).played += 1;
    (g.losers || []).forEach(l => { row(l).played += 1; });
  });
  return Object.values(m).sort((a, b) =>
    b.wins - a.wins || (b.wins / b.played) - (a.wins / a.played) || (people[a.id]?.full_name || '').localeCompare(people[b.id]?.full_name || ''));
}

// Alle winnaars bij een gelijke stand (gedeelde eerste plaats)
export function topTied(rows, kind) {
  const first = rows[0];
  if (!first) return [];
  if (kind === 'darts') return first.wins ? rows.filter(r => r.wins === first.wins && r.played === first.played) : [];
  return rows.filter(r => r.points === first.points && r.nominations === first.nominations);
}

export function roundTabs(active) {
  return `<div class="chips scroll" role="tablist" style="margin-top:4px">
    <a class="chip" href="#/werknemer" role="tab" aria-pressed="${active === 'werknemer'}" style="display:inline-flex;align-items:center;text-decoration:none">Collega van de week</a>
    <a class="chip" href="#/darts" role="tab" aria-pressed="${active === 'darts'}" style="display:inline-flex;align-items:center;text-decoration:none">Darts</a>
  </div>`;
}
