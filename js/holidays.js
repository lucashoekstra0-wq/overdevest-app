// Nederlandse feestdagen (en een paar leuke dagen) voor een jaar, als { 'YYYY-MM-DD': naam }
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const cache = {};

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

export function holidays(y) {
  if (cache[y]) return cache[y];
  const e = easter(y);
  const plus = (n) => { const d = new Date(e); d.setDate(d.getDate() + n); return key(d); };
  const koning = new Date(y, 3, 27);
  if (koning.getDay() === 0) koning.setDate(26);
  return (cache[y] = {
    [`${y}-01-01`]: 'Nieuwjaarsdag',
    [plus(-2)]: 'Goede Vrijdag',
    [plus(0)]: 'Eerste Paasdag',
    [plus(1)]: 'Tweede Paasdag',
    [key(koning)]: 'Koningsdag',
    [`${y}-05-05`]: 'Bevrijdingsdag',
    [plus(39)]: 'Hemelvaartsdag',
    [plus(49)]: 'Eerste Pinksterdag',
    [plus(50)]: 'Tweede Pinksterdag',
    [`${y}-12-05`]: 'Sinterklaasavond',
    [`${y}-12-25`]: 'Eerste Kerstdag',
    [`${y}-12-26`]: 'Tweede Kerstdag',
    [`${y}-12-31`]: 'Oudejaarsdag'
  });
}

export const holidayOn = (d) => holidays(d.getFullYear())[key(d)] || null;

// Feestdagen van vandaag t/m over `days` dagen: [{ date: Date, name }]
export function upcomingHolidays(days = 7, from = new Date()) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const n = holidayOn(d);
    if (n) out.push({ date: d, name: n });
  }
  return out;
}
