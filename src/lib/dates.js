// ============================================================
// DATES — fonctions communes (dates locales, format AAAA-MM-JJ)
// ============================================================
export const pad = n => String(n).padStart(2, '0');
export function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parseDate(s) { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd); }
export function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
export const mondayIdx = d => (d.getDay() + 6) % 7;          // 0 = lundi … 6 = dimanche
export const uid = (p) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

// Dimanche de Pâques (algorithme de Meeus / Jones / Butcher)
export function easterDate(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}
