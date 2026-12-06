// Migration V2.1.1 → V2.2 : les données de production doivent être reprises intégralement.
// Même clé (planning_state_v21), même format ; la V2.2 n'ajoute que des champs facultatifs.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadState, saveState, parseImport, STORAGE_KEY } from './storage.js';
import { applyActions } from './actions.js';

const DEFAULT = { categories: [], recurringRules: [], events: [], dayNotes: [], backgrounds: [], settings: { vacationPeriod: 'civil', theme: 'auto' } };

// Données telles que la V2.1.1 les enregistre (sans backgrounds, sans couleurs par événement)
const PROD_V21 = {
  categories: [
    { id: 'cat_1', name: 'Montalvo', pillColor: '#34C759', cellColor: null, kind: 'work', subkind: 'stage' },
    { id: 'cat_2', name: 'vacances', pillColor: null, cellColor: '#FFE5E5', kind: 'vacation', subkind: null },
    { id: 'cat_3', name: 'HAD', pillColor: '#A29BFE', cellColor: '#E5DEFF', kind: 'work', subkind: 'regular' },
  ],
  recurringRules: [
    { id: 'rule_1', categoryId: 'cat_1', weekdays: [0, 1, 2, 3, 4], startDate: '2026-11-02', endDate: '2027-04-30', exceptions: ['2026-12-24', '2026-12-31'] },
  ],
  events: [{ id: 'evt_1', categoryId: 'cat_2', label: 'Les Ardentes', startDate: '2026-12-20', endDate: '2027-01-03' }],
  dayNotes: [{ id: 'note_1', date: '2026-12-10', text: 'appeler le secrétariat' }],
  settings: { vacationPeriod: { startMonth: 11, startDay: 1, endMonth: 10, endDay: 31 }, theme: 'dark' },
};

beforeEach(() => {
  const mem = {};
  globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
});

describe('migration des données de production', () => {
  it('lit les données V2.1.1 telles quelles (catégories, règles + exceptions, vacances, notes, réglages)', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(PROD_V21));
    const s = loadState(DEFAULT);
    for (const k of ['categories', 'recurringRules', 'events', 'dayNotes', 'settings']) expect(s[k]).toEqual(PROD_V21[k]);
    expect(s.backgrounds).toEqual([]);
  });
  it('réenregistre sans rien perdre', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(PROD_V21));
    saveState(loadState(DEFAULT));
    const back = JSON.parse(localStorage.getItem(STORAGE_KEY));
    for (const k of Object.keys(PROD_V21)) expect(back[k]).toEqual(PROD_V21[k]);
  });
  it('accepte le fichier du bouton d\'export de la V2.1.1', () => {
    const file = JSON.stringify({ app: 'planning', format: 'planning_state_v21', exportedAt: '2026-12-06T10:00:00.000Z', data: PROD_V21 });
    const { state, error } = parseImport(file, DEFAULT);
    expect(error).toBeUndefined();
    for (const k of Object.keys(PROD_V21)) expect(state[k]).toEqual(PROD_V21[k]);
  });
  it('une action sur ces données ne touche pas au reste', () => {
    const s = loadState(DEFAULT);
    const { newState } = applyActions({ ...DEFAULT, ...PROD_V21 }, [{ type: 'add_note', date: '2026-12-11', text: 'x' }]);
    expect(newState.recurringRules).toEqual(PROD_V21.recurringRules);
    expect(newState.categories).toEqual(PROD_V21.categories);
    expect(newState.events).toEqual(PROD_V21.events);
    expect(s).toBeTruthy();
  });
});
