// Période de décompte (vacances, stages, travail) — réglage settings.vacationPeriod
import { describe, it, expect } from 'vitest';
import { getPeriodBounds, withYears, periodLabel } from './period.js';
import { fmtDate } from './dates.js';

const REF = new Date(2026, 11, 21); // lundi 21/12/2026
const b = (setting, ref = REF) => { const { start, end } = getPeriodBounds(setting, ref); return [fmtDate(start), fmtDate(end)]; };

describe('période de décompte', () => {
  it('année civile et universitaire : période en cours', () => {
    expect(b('civil')).toEqual(['2026-01-01', '2026-12-31']);
    expect(b('university')).toEqual(['2026-11-01', '2027-10-31']);
    expect(b('university', new Date(2026, 5, 1))).toEqual(['2025-11-01', '2026-10-31']);
  });
  it('personnalisée AVEC année : dates fixes, quelle que soit la date du jour', () => {
    const p = { startDay: 1, startMonth: 11, startYear: 2025, endDay: 1, endMonth: 5, endYear: 2026 };
    expect(b(p)).toEqual(['2025-11-01', '2026-05-01']);
    expect(b(p, new Date(2030, 0, 1))).toEqual(['2025-11-01', '2026-05-01']);
    expect(periodLabel(p, ...Object.values(getPeriodBounds(p, REF)))).toBe('01/11/2025 → 01/05/2026');
  });
  it('période sur plus d\'un an possible', () => {
    expect(b({ startDay: 1, startMonth: 11, startYear: 2025, endDay: 31, endMonth: 10, endYear: 2027 })).toEqual(['2025-11-01', '2027-10-31']);
  });
  it('ancien réglage sans année (données de production) : inchangé, revient chaque année', () => {
    const old = { startMonth: 11, startDay: 1, endMonth: 5, endDay: 1 };
    expect(b(old)).toEqual(['2026-11-01', '2027-05-01']);
    expect(b(old, new Date(2026, 2, 1))).toEqual(['2025-11-01', '2026-05-01']);
  });
  it('à l\'ouverture des réglages, l\'ancien réglage reçoit les années de la période en cours', () => {
    expect(withYears({ startMonth: 11, startDay: 1, endMonth: 5, endDay: 1 }, REF))
      .toEqual({ startDay: 1, startMonth: 11, startYear: 2026, endDay: 1, endMonth: 5, endYear: 2027 });
    expect(withYears('civil', REF)).toEqual({ startDay: 1, startMonth: 1, startYear: 2026, endDay: 31, endMonth: 12, endYear: 2026 });
  });
});
