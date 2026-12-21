// ============================================================
// PÉRIODE DE DÉCOMPTE (vacances, stages, travail)
// Réglage settings.vacationPeriod :
//   'civil' | 'university'
//   | { startDay, startMonth, endDay, endMonth }                       (ancien format : revient chaque année)
//   | { startDay, startMonth, startYear, endDay, endMonth, endYear }   (dates fixes, avec l'année)
// ============================================================
import { pad } from './dates.js';

export function isCustomPeriod(setting) {
  return typeof setting === 'object' && setting !== null;
}

export function getPeriodBounds(setting, refDate) {
  const y = refDate.getFullYear();
  if (isCustomPeriod(setting)) {
    if (setting.startYear && setting.endYear) {
      return {
        start: new Date(setting.startYear, setting.startMonth - 1, setting.startDay),
        end: new Date(setting.endYear, setting.endMonth - 1, setting.endDay),
      };
    }
    // Ancien format sans année : période qui revient chaque année
    const start = new Date(y, setting.startMonth - 1, setting.startDay);
    if (setting.endMonth < setting.startMonth || (setting.endMonth === setting.startMonth && setting.endDay < setting.startDay)) {
      if (refDate < start) {
        return { start: new Date(y - 1, setting.startMonth - 1, setting.startDay), end: new Date(y, setting.endMonth - 1, setting.endDay) };
      }
      return { start, end: new Date(y + 1, setting.endMonth - 1, setting.endDay) };
    }
    return { start, end: new Date(y, setting.endMonth - 1, setting.endDay) };
  }
  if (setting === 'university') {
    if (refDate.getMonth() >= 10) return { start: new Date(y, 10, 1), end: new Date(y + 1, 9, 31) };
    return { start: new Date(y - 1, 10, 1), end: new Date(y, 9, 31) };
  }
  return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
}

// Période personnalisée complète (avec années) à partir du réglage actuel :
// un ancien réglage sans année reçoit les années de la période en cours.
export function withYears(setting, refDate) {
  if (isCustomPeriod(setting) && setting.startYear && setting.endYear) return setting;
  const { start, end } = getPeriodBounds(setting, refDate);
  return {
    startDay: start.getDate(), startMonth: start.getMonth() + 1, startYear: start.getFullYear(),
    endDay: end.getDate(), endMonth: end.getMonth() + 1, endYear: end.getFullYear(),
  };
}

// Libellé court : « 2026 », « 2025-2026 », « 01/03/2026 → 28/02/2027 »
export function periodLabel(setting, start, end) {
  if (isCustomPeriod(setting)) {
    const f = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    return `${f(start)} → ${f(end)}`;
  }
  if (setting === 'university') return `${start.getFullYear()}-${end.getFullYear()}`;
  return `${start.getFullYear()}`;
}
