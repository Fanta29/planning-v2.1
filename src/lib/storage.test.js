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

// Réparation du 2026-12-21 : « stages Goff » créé en loisir (pluriel non reconnu)
describe('réparation des catégories au pluriel', () => {
  const avant = {
    ...PROD_V21,
    categories: [
      ...PROD_V21.categories,
      { id: 'g', name: 'stages Goff', pillColor: '#FFCC00', cellColor: null, kind: 'neutral', subkind: null },
      { id: 'r', name: 'réunions SASPAS', pillColor: '#FF3B30', cellColor: null, kind: 'neutral', subkind: null },
      { id: 'p', name: 'cours de piano', pillColor: '#007AFF', cellColor: null, kind: 'neutral', subkind: null },
      { id: 'f', name: 'foot', pillColor: '#34C759', cellColor: null, kind: 'neutral', subkind: null },
    ],
    recurringRules: [...PROD_V21.recurringRules, { id: 'rg', categoryId: 'g', weekdays: [1], startDate: '2026-12-01', endDate: '2027-04-30', exceptions: ['2026-12-22'] }],
  };
  it('range « stages Goff » en stage ; « réunions SASPAS » n\'est pas compté (G4) ; rien d\'autre ne change', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(avant));
    const s = loadState(DEFAULT);
    const by = Object.fromEntries(s.categories.map(c => [c.name, c]));
    expect(by['stages Goff']).toEqual({ ...avant.categories.find(c => c.id === 'g'), kind: 'work', subkind: 'stage' });
    expect(by['réunions SASPAS']).toMatchObject({ kind: 'neutral', pillColor: '#FF3B30' });
    expect(by['cours de piano'].kind).toBe('neutral');
    expect(by['foot'].kind).toBe('neutral');
    for (const c of PROD_V21.categories) expect(by[c.name]).toEqual(c);
    for (const k of ['recurringRules', 'events', 'dayNotes', 'settings']) expect(s[k]).toEqual(avant[k]);
  });
  it('s\'applique aussi à un fichier importé', () => {
    const { state } = parseImport(JSON.stringify({ app: 'planning', data: avant }), DEFAULT);
    expect(state.categories.find(c => c.id === 'g')).toMatchObject({ kind: 'work', subkind: 'stage' });
  });
});

describe('G4 : réunions déjà rangées en travail → non comptées', () => {
  it('« réunion SASPAS » (travail) devient non compté ; « HAD » et « consultations » restent du travail', () => {
    const d = { ...PROD_V21, categories: [
      { id: 'a', name: 'réunion SASPAS', pillColor: '#FF3B30', cellColor: null, kind: 'work', subkind: 'regular' },
      { id: 'b', name: 'HAD', pillColor: '#A29BFE', cellColor: null, kind: 'work', subkind: 'regular' },
      { id: 'c', name: 'consultations', pillColor: '#007AFF', cellColor: null, kind: 'work', subkind: 'regular' },
      { id: 'd', name: 'stages Goff', pillColor: '#FFCC00', cellColor: null, kind: 'work', subkind: 'stage' },
    ] };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    const by = Object.fromEntries(loadState(DEFAULT).categories.map(c => [c.name, c]));
    expect(by['réunion SASPAS']).toMatchObject({ kind: 'neutral', subkind: null, pillColor: '#FF3B30' });
    expect(by['HAD'].kind).toBe('work');
    expect(by['consultations'].kind).toBe('work');
    expect(by['stages Goff']).toMatchObject({ kind: 'work', subkind: 'stage' });
  });
});

