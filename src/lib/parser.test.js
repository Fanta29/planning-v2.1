// Tests du parser natif, écrits à partir des phrases réelles de l'utilisateur.
// Date de référence FIXE : jeudi 15 octobre 2026. Les dates relatives et les dates
// sans année donnent donc toujours le même résultat attendu.
import { describe, it, expect } from 'vitest';
import { interpret } from './parser.js';
import { applyActions } from './actions.js';

const TODAY = '2026-10-15'; // jeudi

const VIDE = { categories: [], recurringRules: [], events: [], dayNotes: [], settings: { vacationPeriod: 'civil', theme: 'auto' } };

// État « habituel » : foot (vert, vendredis), vacances (20 → 25/10), Montalvo (stage, lun-ven), stage
const ETAT = {
  categories: [
    { id: 'c_foot', name: 'foot', pillColor: '#34C759', cellColor: null, kind: 'neutral', subkind: null },
    { id: 'c_vac', name: 'vacances', pillColor: null, cellColor: '#FFE5E5', kind: 'vacation', subkind: null },
    { id: 'c_mont', name: 'Montalvo', pillColor: '#A29BFE', cellColor: null, kind: 'work', subkind: 'stage' },
    { id: 'c_stage', name: 'stage', pillColor: '#FF3B30', cellColor: null, kind: 'work', subkind: 'stage' },
  ],
  recurringRules: [
    { id: 'r_foot', categoryId: 'c_foot', weekdays: [4], startDate: null, endDate: null, exceptions: [] },
    { id: 'r_mont', categoryId: 'c_mont', weekdays: [0, 1, 2, 3, 4], startDate: '2026-09-01', endDate: null, exceptions: [] },
  ],
  events: [
    { id: 'e_vac', categoryId: 'c_vac', label: 'Vacances', startDate: '2026-10-20', endDate: '2026-10-25' },
  ],
  dayNotes: [],
  settings: { vacationPeriod: 'civil', theme: 'auto' },
};

const run = (text, state = VIDE) => interpret(text, state, TODAY);

// ------------------------------------------------------------
describe('date seule : il manque l\'événement (pas d\'IA)', () => {
  const cas = [
    ['le 10 aout', '2027-08-10'],
    ['le 10 août', '2027-08-10'],
    ['le 07/01', '2027-01-07'],
    ['10 juillet', '2027-07-10'],
    ['Le 10 juillet', '2027-07-10'],
    ['07 juillet', '2027-07-07'],
    ['09/10/2027', '2027-10-09'],
  ];
  for (const [phrase, date] of cas) {
    it(phrase, () => {
      const r = run(phrase);
      expect(r.status).toBe('missing');
      expect(r.intent.date).toEqual({ type: 'single', date });
      expect(r.intent.missing).toEqual(['evenement']);
      expect(r.message).toMatch(/Quel événement/);
    });
  }
  it('du 01/11 au 03/11', () => {
    const r = run('du 01/11 au 03/11');
    expect(r.status).toBe('missing');
    expect(r.intent.date).toEqual({ type: 'range', start: '2026-11-01', end: '2026-11-03' });
    expect(r.intent.missing).toEqual(['evenement']);
  });
});

// ------------------------------------------------------------
describe('mot seul ou couleur seule : message de ce qui manque (pas d\'IA)', () => {
  for (const phrase of ['vacance', 'VACANCES', 'VACS', 'congés']) {
    it(phrase, () => {
      const r = run(phrase);
      expect(r.status).toBe('missing');
      expect(r.intent.kind).toBe('vacation');
      expect(r.intent.missing).toEqual(['date']);
      expect(r.message).toMatch(/Quelles dates/);
    });
  }
  for (const phrase of ['rouge', 'en rouge']) {
    it(phrase, () => {
      const r = run(phrase);
      expect(r.status).toBe('missing');
      expect(r.intent.color).toMatchObject({ hex: '#FF3B30', target: 'pill' });
      expect(r.intent.missing).toEqual(['evenement', 'date']);
    });
  }
  it('inscription le', () => {
    const r = run('inscription le');
    expect(r.status).toBe('missing');
    expect(r.intent.label).toBe('inscription');
    expect(r.intent.missing).toEqual(['date']);
    expect(r.message).toMatch(/Quelle date/);
  });
  it('stage chez X en vert (pas de catégorie « stage chez X »)', () => {
    const r = run('stage chez X en vert');
    expect(r.status).toBe('missing');
    expect(r.intent.label).toBe('stage chez X');
    expect(r.intent.color).toMatchObject({ hex: '#34C759', target: 'pill' });
    expect(r.intent.missing).toEqual(['date']);
  });
  it('vert pastel', () => {
    const r = run('vert pastel');
    expect(r.status).toBe('missing');
    expect(r.intent.color).toMatchObject({ name: 'vert', shade: 'pastel', target: 'pill' });
  });
  it('jaune pastel', () => {
    const r = run('jaune pastel');
    expect(r.intent.color).toMatchObject({ name: 'jaune', shade: 'pastel', target: 'pill' });
  });
  it('fond orange', () => {
    const r = run('fond orange');
    expect(r.status).toBe('missing');
    expect(r.intent.color).toMatchObject({ name: 'orange', target: 'cell' });
  });
});

// ------------------------------------------------------------
describe('ajouts complets', () => {
  it('Rouge 07/10 stage chez X → 07/10/2027 (le 07/10/2026 est passé), rouge, travail', () => {
    const r = run('Rouge 07/10 stage chez X');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({
      action: 'add', date: { type: 'single', date: '2027-10-07' },
      color: { hex: '#FF3B30', target: 'pill' }, label: 'stage chez X', kind: 'work',
    });
  });

  it('VERT les mercredis du 7 juillet u 09/09 cours de sport → bornes respectées, neutre', () => {
    const r = run('VERT les mercredis du 7 juillet u 09/09 cours de sport');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({
      action: 'add',
      date: { type: 'recurring', weekdays: [2], start: '2027-07-07', end: '2027-09-09' },
      color: { hex: '#34C759', target: 'pill' }, label: 'cours de sport', kind: 'neutral',
    });
    expect(r.intent.confidence).toBe('medium'); // « u » corrigé en « au »
  });

  for (const phrase of ['tous les vendredis j\'ai foot', 'foot tous les vendredis']) {
    it(`${phrase} → chaque vendredi sans fin, couleur existante de foot`, () => {
      const r = run(phrase, ETAT);
      expect(r.status).toBe('ok');
      expect(r.intent).toMatchObject({ action: 'add', label: 'foot', kind: 'neutral', date: { type: 'recurring', weekdays: [4] } });
      expect(r.intent.date.end).toBeUndefined();
      expect(r.actions).toEqual([{ type: 'add_recurring', categoryName: 'foot', weekdays: [4] }]);
    });
  }
  it('foot tous les vendredis (catégorie inexistante) → couleur par défaut', () => {
    const r = run('foot tous les vendredis');
    expect(r.actions[0]).toMatchObject({ type: 'create_category', name: 'foot', pillColor: '#007AFF', kind: 'neutral' });
  });

  it('vacances du 07/10 au 06/11 → plage en cours (fin pas encore passée)', () => {
    const r = run('vacances du 07/10 au 06/11');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'add', kind: 'vacation', date: { type: 'range', start: '2026-10-07', end: '2026-11-06' } });
  });
  it('vacs du 20/12 au 05/01 → fin l\'année suivante', () => {
    const r = run('vacs du 20/12 au 05/01');
    expect(r.intent).toMatchObject({ kind: 'vacation', date: { type: 'range', start: '2026-12-20', end: '2027-01-05' } });
  });
  it('du 20/12 au 05/01 vacances', () => {
    const r = run('du 20/12 au 05/01 vacances');
    expect(r.intent).toMatchObject({ kind: 'vacation', date: { type: 'range', start: '2026-12-20', end: '2027-01-05' } });
  });
  it('vacances été du 1 au 15 août → vacances avec libellé « été »', () => {
    const r = run('vacances été du 1 au 15 août');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ kind: 'vacation', label: 'été', date: { type: 'range', start: '2027-08-01', end: '2027-08-15' } });
  });
  it('vacanes du 02/11 au 06/11 → faute tolérée', () => {
    const r = run('vacanes du 02/11 au 06/11');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ kind: 'vacation', confidence: 'medium' });
  });

  it('en bleu finale LDC le 10/06', () => {
    const r = run('en bleu finale LDC le 10/06');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({
      action: 'add', date: { type: 'single', date: '2027-06-10' },
      color: { hex: '#007AFF', target: 'pill' }, label: 'finale LDC', kind: 'neutral',
    });
  });

  it('mets moi en vacances du 02/11 au 06/11', () => {
    const r = run('mets moi en vacances du 02/11 au 06/11', ETAT);
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'add', kind: 'vacation', date: { type: 'range', start: '2026-11-02', end: '2026-11-06' } });
    expect(r.actions.find(a => a.type === 'add_event')).toMatchObject({ categoryName: 'vacances', startDate: '2026-11-02', endDate: '2026-11-06' });
  });
  it('mets moi en vacs le 30/10', () => {
    const r = run('mets moi en vacs le 30/10');
    expect(r.intent).toMatchObject({ kind: 'vacation', date: { type: 'single', date: '2026-10-30' } });
  });

  // Décision : un fond de case n'est ni une catégorie ni une pastille
  it('en fond vert les lundis → fond des cases du lundi en vert, sans catégorie ni pastille', () => {
    const r = run('en fond vert les lundis');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'add', label: null, date: { type: 'recurring', weekdays: [0] } });
    expect(r.intent.color).toMatchObject({ name: 'vert', target: 'cell' });
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ type: 'add_background', weekdays: [0] });
    expect(r.actions[0].color).toMatch(/^#[0-9A-F]{6}$/);
    const { newState } = applyActions(VIDE, r.actions);
    expect(newState.categories).toHaveLength(0);
    expect(newState.backgrounds).toHaveLength(1);
  });
  it('fond orange du 02/11 au 06/11 → fond des cases sur la période', () => {
    const r = run('fond orange du 02/11 au 06/11');
    expect(r.actions[0]).toMatchObject({ type: 'add_background', startDate: '2026-11-02', endDate: '2026-11-06' });
  });

  it('garde le 12/11 → travail (garde : jours fériés non exclus)', () => {
    const r = run('garde le 12/11');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'add', label: 'garde', kind: 'work', subkind: 'garde', date: { type: 'single', date: '2026-11-12' } });
  });
});

// ------------------------------------------------------------
describe('jour de la semaine seul = un seul événement, le prochain, aujourd\'hui inclus', () => {
  it('en vert dimanche nfl → dimanche 18/10', () => {
    const r = run('en vert dimanche nfl');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({
      action: 'add', date: { type: 'single', date: '2026-10-18' },
      color: { hex: '#34C759', target: 'pill' }, label: 'nfl',
    });
  });
  it('mercredi en rouge foot → mercredi 21/10, un seul événement', () => {
    const r = run('mercredi en rouge foot');
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ date: { type: 'single', date: '2026-10-21' }, color: { hex: '#FF3B30' }, label: 'foot' });
    expect(r.actions.some(a => a.type === 'add_recurring')).toBe(false);
  });
  it('jeudi foot → aujourd\'hui (jeudi 15/10)', () => {
    expect(run('jeudi foot').intent.date).toEqual({ type: 'single', date: '2026-10-15' });
  });
  it('tous les mercredis reste une règle récurrente', () => {
    expect(run('tous les mercredis foot').intent.date).toMatchObject({ type: 'recurring', weekdays: [2] });
  });
});

// ------------------------------------------------------------
describe('dates relatives', () => {
  it('demain foot', () => {
    expect(run('demain foot').intent).toMatchObject({ date: { type: 'single', date: '2026-10-16' }, label: 'foot' });
  });
  it('lundi prochain réunion → non compté (G2)', () => {
    expect(run('lundi prochain réunion').intent).toMatchObject({ date: { type: 'single', date: '2026-10-19' }, label: 'réunion', kind: 'neutral' });
  });
  it('ce week-end vacs → samedi + dimanche', () => {
    expect(run('ce week-end vacs').intent).toMatchObject({ kind: 'vacation', date: { type: 'range', start: '2026-10-17', end: '2026-10-18' } });
  });
  it('dans 2 semaines RCP → non compté (G2)', () => {
    expect(run('dans 2 semaines RCP').intent).toMatchObject({ date: { type: 'single', date: '2026-10-29' }, label: 'RCP', kind: 'neutral' });
  });
  it('après-demain foot', () => {
    expect(run('après-demain foot').intent.date).toEqual({ type: 'single', date: '2026-10-17' });
  });
});

// ------------------------------------------------------------
describe('heures', () => {
  it('foot tous les vendredis à 19h', () => {
    const r = run('foot tous les vendredis à 19h');
    expect(r.intent).toMatchObject({ label: 'foot', time: { start: '19:00' }, date: { type: 'recurring', weekdays: [4] } });
  });
  it('RDV dentiste le 12/11 à 14h30', () => {
    const r = run('RDV dentiste le 12/11 à 14h30');
    expect(r.intent).toMatchObject({ label: 'RDV dentiste', kind: 'neutral', time: { start: '14:30' }, date: { type: 'single', date: '2026-11-12' } });
  });
  it('réunion 9h-12h le 03/12', () => {
    const r = run('réunion 9h-12h le 03/12');
    expect(r.intent).toMatchObject({ label: 'réunion', kind: 'neutral', time: { start: '09:00', end: '12:00' }, date: { type: 'single', date: '2026-12-03' } });
  });
  it('l\'heure est lisible dans le résumé (9h-12h, pas 09h-12h)', () => {
    expect(run('réunion 9h-12h le 03/12').summary).toMatch(/ 9h-12h/);
  });
  it('de 9h à 12h formation le 03/12', () => {
    expect(run('de 9h à 12h formation le 03/12').intent.time).toEqual({ start: '09:00', end: '12:00' });
  });
});

// ------------------------------------------------------------
describe('suppressions', () => {
  it('retire les vacances du 20/10 au 25/10', () => {
    const r = run('retire les vacances du 20/10 au 25/10', ETAT);
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'remove', kind: 'vacation', date: { type: 'range', start: '2026-10-20', end: '2026-10-25' } });
    const { newState, changed } = applyActions(ETAT, r.actions);
    expect(changed).toBe(true);
    expect(newState.events).toHaveLength(0);
  });
  it('finalement je retire les vas prévues du 20/10 au 25/10 → vacances, par le contexte', () => {
    const r = run('finalement je retire les vas prévues du 20/10 au 25/10', ETAT);
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'remove', kind: 'vacation' });
    expect(applyActions(ETAT, r.actions).newState.events).toHaveLength(0);
  });
  it('retire les vacances du 22/10 au 23/10 → coupe la période en deux', () => {
    const r = run('retire les vacances du 22/10 au 23/10', ETAT);
    const ev = applyActions(ETAT, r.actions).newState.events.map(e => [e.startDate, e.endDate]);
    expect(ev).toEqual([['2026-10-20', '2026-10-21'], ['2026-10-24', '2026-10-25']]);
  });
  it('suppression d\'une date sans année passée : vise l\'événement existant', () => {
    const passe = { ...ETAT, events: [{ id: 'e1', categoryId: 'c_foot', label: 'foot', startDate: '2026-10-07', endDate: '2026-10-07' }] };
    const r = run('supprime foot le 07/10', passe);
    expect(r.intent.date).toEqual({ type: 'single', date: '2026-10-07' });
    expect(applyActions(passe, r.actions).newState.events).toHaveLength(0);
  });
});

// ------------------------------------------------------------
describe('modifications', () => {
  it('décale le foot au jeudi → la règle passe au jeudi', () => {
    const r = run('décale le foot au jeudi', ETAT);
    expect(r.status).toBe('ok');
    expect(r.intent).toMatchObject({ action: 'modify', change: { type: 'move' }, label: 'foot' });
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.recurringRules.find(x => x.id === 'r_foot').weekdays).toEqual([3]);
  });
  // Validé le 2026-12-21 (T1) : rien à venir → message, pas d'IA, rien ne change
  it('décale le foot au jeudi sans aucun foot à venir → « pas de foot à déplacer »', () => {
    const sansFoot = { ...ETAT, recurringRules: ETAT.recurringRules.filter(r => r.id !== 'r_foot'),
      events: [...ETAT.events, { id: 'e_old', categoryId: 'c_foot', label: 'foot', startDate: '2026-10-02', endDate: '2026-10-02' }] };
    const r = run('décale le foot au jeudi', sansFoot);
    expect(r.status).toBe('missing');
    expect(r.message).toBe("Il n'y a pas de foot à déplacer.");
    expect(r.actions || []).toHaveLength(0);
  });
  it('décale le foot au jeudi avec une règle foot déjà arrêtée → « pas de foot à déplacer »', () => {
    const arrete = { ...ETAT, recurringRules: ETAT.recurringRules.map(r => r.id === 'r_foot' ? { ...r, endDate: '2026-10-14' } : r) };
    const r = run('décale le foot au jeudi', arrete);
    expect(r.status).toBe('missing');
    expect(r.message).toBe("Il n'y a pas de foot à déplacer.");
  });
  // Validé le 2026-12-21 (T2) : deux règles → question, rien ne change
  it('décale le foot au jeudi avec foot mardi ET vendredi → question', () => {
    const deux = { ...ETAT, recurringRules: [...ETAT.recurringRules,
      { id: 'r_foot2', categoryId: 'c_foot', weekdays: [1], startDate: null, endDate: null, exceptions: [] }] };
    const r = run('décale le foot au jeudi', deux);
    expect(r.status).toBe('missing');
    expect(r.message).toBe('Quel foot déplacer : celui du mardi ou celui du vendredi ?');
    // la réponse attendue ensuite est comprise
    const r2 = run('décale le foot de vendredi à jeudi', deux);
    expect(r2.status).toBe('ok');
    expect(applyActions(deux, r2.actions).newState.recurringRules.find(x => x.id === 'r_foot').weekdays).toEqual([3]);
  });
  it('un foot ponctuel à venir est toujours déplacé', () => {
    const ponctuel = { ...ETAT, recurringRules: ETAT.recurringRules.filter(r => r.id !== 'r_foot'),
      events: [...ETAT.events, { id: 'e_f', categoryId: 'c_foot', label: 'foot', startDate: '2026-10-16', endDate: '2026-10-16' }] };
    const r = run('décale le foot au jeudi', ponctuel);
    expect(r.status).toBe('ok');
    expect(applyActions(ponctuel, r.actions).newState.events.find(e => e.id === 'e_f').startDate).toBe('2026-10-15');
  });
  // Décision : pas de changement de couleur pour l'instant → on le dit, sans IA
  for (const phrase of ['mets le stage en bleu', 'change la couleur du foot en vert pastel']) {
    it(`${phrase} → pas encore possible, rien ne change`, () => {
      const r = run(phrase, ETAT);
      expect(r.status).toBe('missing');
      expect(r.intent).toMatchObject({ action: 'modify', change: { type: 'color' } });
      expect(r.message).toMatch(/couleur/);
    });
  }
  it('les actions de l\'IA ne changent pas non plus la couleur d\'une catégorie existante', () => {
    const { newState } = applyActions(ETAT, [
      { type: 'create_category', name: 'foot', pillColor: '#FF0000', cellColor: '#00FF00', kind: 'neutral' },
      { type: 'update_category', name: 'stage', pillColor: '#000000' },
    ]);
    expect(newState.categories.find(c => c.id === 'c_foot')).toMatchObject({ pillColor: '#34C759', cellColor: null });
    expect(newState.categories.find(c => c.id === 'c_stage').pillColor).toBe('#FF3B30');
  });
});

// ------------------------------------------------------------
describe('régression : « X en vacances » ajoute des exceptions, pas des vacances perso', () => {
  it('Montalvo en vacances du 02/11 au 06/11', () => {
    const r = run('Montalvo en vacances du 02/11 au 06/11', ETAT);
    expect(r.status).toBe('ok');
    expect(r.actions).toEqual([{ type: 'add_exceptions_to_category', categoryName: 'Montalvo', start: '2026-11-02', end: '2026-11-06' }]);
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.events).toHaveLength(1); // aucune vacance perso ajoutée
    expect(newState.recurringRules.find(x => x.id === 'r_mont').exceptions).toEqual(
      ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
  });
});

// ------------------------------------------------------------
describe('synonymes et types', () => {
  it('« garde » et « astreinte » sont du travail (sous-type garde : fériés non exclus)', () => {
    for (const w of ['garde', 'gardes', 'astreinte']) expect(run(`${w} le 12/11`).intent).toMatchObject({ kind: 'work', subkind: 'garde' });
  });
  it('« permanence » et « rotation » restent neutres', () => {
    for (const w of ['permanence', 'rotation']) expect(run(`${w} le 12/11`).intent.kind).toBe('neutral');
  });
  it('« vacation pro » est du travail, pas des vacances', () => {
    expect(run('vacation pro le 12/11').intent.kind).toBe('work');
  });
  it('« tu vas » : « vas » (3 lettres) n\'est pas corrigé en vacances', () => {
    expect(run('tu vas au cinéma le 12/11').intent.kind).toBe('neutral');
  });
  it('« HAD » est du travail, « staff » non (G2)', () => {
    expect(run('HAD le 12/11').intent.kind).toBe('work');
    expect(run('staff le 12/11').intent.kind).toBe('neutral');   // G2 : plus du travail
  });
});

// ------------------------------------------------------------
// Décision : rythmes que les données ne savent pas encore stocker → message, pas d'IA
describe('rythmes pas encore possibles', () => {
  for (const p of ['foot un vendredi sur deux', 'foot les semaines paires', 'foot tous les 15 jours',
    'anniversaire Léa le 12/03 tous les ans', 'loyer le 1er de chaque mois', 'foot tous les mois', 'foot une semaine sur deux']) {
    it(p, () => {
      const r = run(p, ETAT);
      expect(r.status).toBe('missing');
      expect(r.message).toMatch(/pas encore possible/);
    });
  }
});

// ============================================================
// Couleurs (règle définitive) : chaque type garde sa couleur d'origine ; une couleur donnée
// pour un type existant ne vaut que pour cet événement-là.
// ============================================================
const ETAT_DRX = { ...ETAT, categories: [...ETAT.categories,
  { id: 'c_drx', name: 'stage chez Dr X', pillColor: '#007AFF', cellColor: null, kind: 'work', subkind: 'stage' }] };

describe('couleurs : propres à l\'événement pour un type existant', () => {
  it('mercredi en rouge foot (foot existe, vert) → cet événement en rouge, foot reste vert', () => {
    const r = run('mercredi en rouge foot', ETAT);
    expect(r.status).toBe('ok');
    expect(r.actions).toEqual([{ type: 'add_event', categoryName: 'foot', label: 'foot', startDate: '2026-10-21', endDate: '2026-10-21', pillColor: '#FF3B30' }]);
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.categories.find(c => c.id === 'c_foot').pillColor).toBe('#34C759');
    expect(newState.events.find(e => e.startDate === '2026-10-21').pillColor).toBe('#FF3B30');
    expect(newState.recurringRules.find(x => x.id === 'r_foot')).toEqual(ETAT.recurringRules[0]);
  });
  it('le 01/01 stage chez Dr X (sans couleur) → reprend le bleu d\'origine', () => {
    const r = run('le 01/01 stage chez Dr X', ETAT_DRX);
    expect(r.actions).toEqual([{ type: 'add_event', categoryName: 'stage chez Dr X', label: 'stage chez Dr X', startDate: '2027-01-01', endDate: '2027-01-01' }]);
  });
  it('stage chez Dr X en vert le 05/01 → cet événement en vert seulement', () => {
    const r = run('stage chez Dr X en vert le 05/01', ETAT_DRX);
    expect(r.actions).toEqual([{ type: 'add_event', categoryName: 'stage chez Dr X', label: 'stage chez Dr X', startDate: '2027-01-05', endDate: '2027-01-05', pillColor: '#34C759' }]);
    expect(applyActions(ETAT_DRX, r.actions).newState.categories.find(c => c.id === 'c_drx').pillColor).toBe('#007AFF');
  });
  it('foot en rouge tous les mardis → nouvelle règle en rouge, l\'ancienne règle ne change pas', () => {
    const r = run('foot en rouge tous les mardis', ETAT);
    expect(r.actions).toEqual([{ type: 'add_recurring', categoryName: 'foot', weekdays: [1], pillColor: '#FF3B30' }]);
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.recurringRules.find(x => x.id === 'r_foot').pillColor).toBeUndefined();
    expect(newState.recurringRules.find(x => x.weekdays[0] === 1).pillColor).toBe('#FF3B30');
  });
  it('vacances en fond orange du 02/11 au 06/11 (vacances existent) → fond orange pour ces vacances-là', () => {
    const r = run('vacances en fond orange du 02/11 au 06/11', ETAT);
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ type: 'add_event', categoryName: 'vacances', startDate: '2026-11-02', endDate: '2026-11-06' });
    expect(r.actions[0].cellColor).toMatch(/^#[0-9A-F]{6}$/);
  });
  it('le résumé indique que la couleur ne vaut que pour cet événement', () => {
    expect(run('mercredi en rouge foot', ETAT).summary).toMatch(/rouge \(cet événement seulement\)/);
  });
  it('nouveau type avec couleur → couleur d\'origine du type', () => {
    expect(run('tennis en violet le 12/11').actions[0]).toMatchObject({ type: 'create_category', name: 'tennis', pillColor: '#8B00FF' });
  });
});

// ============================================================
// « sauf » et ses équivalents
// ============================================================
describe('sauf : exceptions', () => {
  it('foot tous les vendredis sauf le 23/10 (règle existante) → exception ajoutée, pas de 2e règle', () => {
    const r = run('foot tous les vendredis sauf le 23/10', ETAT);
    expect(r.status).toBe('ok');
    expect(r.actions).toEqual([{ type: 'add_rule_exceptions', ruleId: 'r_foot', dates: ['2026-10-23'] }]);
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.recurringRules).toHaveLength(2);
    expect(newState.recurringRules.find(x => x.id === 'r_foot').exceptions).toEqual(['2026-10-23']);
  });
  it('foot tous les vendredis sauf le 23/10 (pas de règle) → nouvelle règle avec exception', () => {
    const r = run('foot tous les vendredis sauf le 23/10');
    expect(r.actions.find(a => a.type === 'add_recurring')).toEqual({ type: 'add_recurring', categoryName: 'foot', weekdays: [4], exceptions: ['2026-10-23'] });
  });
  for (const mot of ['à part', 'a part', 'excepté', 'hormis', 'mis à part', 'Sauf', 'SAUF']) {
    it(`équivalent : « ${mot} »`, () => {
      expect(run(`foot tous les vendredis ${mot} le 23/10`, ETAT).actions).toEqual([{ type: 'add_rule_exceptions', ruleId: 'r_foot', dates: ['2026-10-23'] }]);
    });
  }
  it('sauf le 23/10 et le 06/11 → 2 exceptions', () => {
    expect(run('foot tous les vendredis sauf le 23/10 et le 06/11', ETAT).actions[0].dates).toEqual(['2026-10-23', '2026-11-06']);
  });
  it('sauf du 20/12 au 05/01 → tous les jours de la période', () => {
    const d = run('foot tous les vendredis sauf du 20/12 au 05/01', ETAT).actions[0].dates;
    expect(d[0]).toBe('2026-12-20');
    expect(d[d.length - 1]).toBe('2027-01-05');
    expect(d).toHaveLength(17);
  });
  it('vacances du 20/12 au 05/01 sauf le 25/12 → deux périodes', () => {
    const r = run('vacances du 20/12 au 05/01 sauf le 25/12', ETAT);
    expect(r.status).toBe('ok');
    expect(r.actions.filter(a => a.type === 'add_event').map(a => [a.startDate, a.endDate]))
      .toEqual([['2026-12-20', '2026-12-24'], ['2026-12-26', '2027-01-05']]);
  });
  it('foot tous les vendredis sauf (rien après) → question', () => {
    const r = run('foot tous les vendredis sauf', ETAT);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/Sauf quand/);
  });
});

describe('jours : tous les jours, en semaine, week-ends', () => {
  const W = (p) => run(p).intent.date;
  it('tous les jours = 7 jours', () => expect(W('foot tous les jours')).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4, 5, 6] }));
  it('chaque jour = 7 jours', () => expect(W('foot chaque jour')).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4, 5, 6] }));
  it('en semaine = lundi → vendredi', () => expect(W('Montalvo en semaine')).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4] }));
  it('du lundi au vendredi = règle', () => expect(W('Montalvo du lundi au vendredi')).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4] }));
  it('tous les week-ends = samedi + dimanche', () => expect(W('foot tous les week-ends')).toMatchObject({ type: 'recurring', weekdays: [5, 6] }));
  for (const p of ['tous les jours sauf le week-end', 'tous les jours sauf le weekend', 'tous les jours sauf les week-ends',
    'tous les jours sauf les samedis et dimanches', 'tous les jours sauf le WE', 'tous les jours sauf le w-e']) {
    it(`foot ${p} → lundi → vendredi`, () => expect(W(`foot ${p}`)).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4] }));
  }
  it('Montalvo en semaine sauf le mercredi', () => {
    const r = run('Montalvo en semaine sauf le mercredi');
    expect(r.status).toBe('ok');
    expect(r.actions.find(a => a.type === 'add_recurring')).toEqual({ type: 'add_recurring', categoryName: 'Montalvo', weekdays: [0, 1, 3, 4] });
  });
});

// ============================================================
// « pas de X le … » : retire uniquement cette occurrence
// ============================================================
describe('pas de … : une seule occurrence', () => {
  it('pas de foot le 23/10 → exception sur la règle, la règle reste', () => {
    const r = run('pas de foot le 23/10', ETAT);
    expect(r.status).toBe('ok');
    const { newState } = applyActions(ETAT, r.actions);
    expect(newState.recurringRules.find(x => x.id === 'r_foot')).toMatchObject({ weekdays: [4], exceptions: ['2026-10-23'] });
  });
  it('pas de foot vendredi → vendredi 16/10', () => {
    const { newState } = applyActions(ETAT, run('pas de foot vendredi', ETAT).actions);
    expect(newState.recurringRules.find(x => x.id === 'r_foot').exceptions).toEqual(['2026-10-16']);
  });
  it('pas de foot le 22/10 (un jeudi, pas de foot ce jour-là) → message, rien ne change', () => {
    const r = run('pas de foot le 22/10', ETAT);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/pas de foot/i);
  });
  it('pas de garde le 12/11 (événement ponctuel) → seul cet événement est retiré', () => {
    const st = { ...VIDE, categories: [{ id: 'g', name: 'garde', pillColor: '#FF3B30', cellColor: null, kind: 'work', subkind: 'garde' }],
      events: [{ id: 'g1', categoryId: 'g', label: 'garde', startDate: '2026-11-12', endDate: '2026-11-12' },
        { id: 'g2', categoryId: 'g', label: 'garde', startDate: '2026-11-26', endDate: '2026-11-26' }] };
    const { newState } = applyActions(st, run('pas de garde le 12/11', st).actions);
    expect(newState.events.map(e => e.id)).toEqual(['g2']);
  });
});

// ============================================================
// Plusieurs dates dans une phrase
// ============================================================
describe('plusieurs dates', () => {
  const dates = (p, st = VIDE) => run(p, st).actions.filter(a => a.type === 'add_event').map(a => a.startDate === a.endDate ? a.startDate : `${a.startDate}→${a.endDate}`);
  it('Andro les 28 mai, 4, 10 et 11 juin → 4 événements', () => {
    expect(dates('Andro les 28 mai, 4, 10 et 11 juin')).toEqual(['2027-05-28', '2027-06-04', '2027-06-10', '2027-06-11']);
  });
  it('garde le 12/11 et le 26/11', () => expect(dates('garde le 12/11 et le 26/11')).toEqual(['2026-11-12', '2026-11-26']));
  it('RCP les 3, 10 et 17 novembre', () => expect(dates('RCP les 3, 10 et 17 novembre')).toEqual(['2026-11-03', '2026-11-10', '2026-11-17']));
  it('stage chez X du 02/11 au 06/11 et du 16/11 au 20/11', () => {
    expect(dates('stage chez X du 02/11 au 06/11 et du 16/11 au 20/11')).toEqual(['2026-11-02→2026-11-06', '2026-11-16→2026-11-20']);
  });
  it('foot mardi et le 12/11', () => expect(dates('foot mardi et le 12/11')).toEqual(['2026-10-20', '2026-11-12']));
  it('foot le 12 et le 13 → prochaine occurrence : 12 et 13 novembre', () => expect(dates('foot le 12 et le 13')).toEqual(['2026-11-12', '2026-11-13']));
  it('foot le 15 et le 16 → aujourd\'hui inclus', () => expect(dates('foot le 15 et le 16')).toEqual(['2026-10-15', '2026-10-16']));
  it('une seule catégorie créée', () => {
    expect(run('garde le 12/11 et le 26/11').actions.filter(a => a.type === 'create_category')).toHaveLength(1);
  });
});

// ============================================================
// « X en vacances » : X inconnu, ou sans jours récurrents → question, rien n'est retiré
// ============================================================
describe('en vacances : cas particuliers', () => {
  const ETAT_ANDRO = { ...ETAT,
    categories: [...ETAT.categories, { id: 'c_andro', name: 'Andro', pillColor: '#FF69B4', cellColor: null, kind: 'work', subkind: 'stage' }],
    events: [...ETAT.events, { id: 'e_andro', categoryId: 'c_andro', label: 'Andro', startDate: '2026-11-04', endDate: '2026-11-04' }] };
  it('Dupont en vacances (inconnu) → question', () => {
    const r = run('Dupont en vacances du 02/11 au 06/11', ETAT);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/Je ne connais pas « Dupont »/);
  });
  it('montalvo en vacs du 02/11 au 06/11 → exceptions (majuscules, synonyme)', () => {
    expect(run('montalvo en vacs du 02/11 au 06/11', ETAT).actions)
      .toEqual([{ type: 'add_exceptions_to_category', categoryName: 'Montalvo', start: '2026-11-02', end: '2026-11-06' }]);
  });
  it('Montalvo en vacances le 03/11 → un seul jour', () => {
    expect(run('Montalvo en vacances le 03/11', ETAT).actions)
      .toEqual([{ type: 'add_exceptions_to_category', categoryName: 'Montalvo', start: '2026-11-03', end: '2026-11-03' }]);
  });
  it('Andro en vacances (aucune règle) → question, rien n\'est supprimé', () => {
    const r = run('Andro en vacances du 02/11 au 06/11', ETAT_ANDRO);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/Andro/);
    expect(r.actions).toBeUndefined();
  });
});

// ------------------------------------------------------------
describe('notes', () => {
  it('note pour le 10 juin : appeler le secrétariat', () => {
    const r = run('note pour le 10 juin : appeler le secrétariat');
    expect(r.status).toBe('ok');
    expect(r.actions).toEqual([{ type: 'add_note', date: '2027-06-10', text: 'appeler le secrétariat' }]);
  });
});


// ============================================================
// Lot validé le 2026-12-06 : erreurs silencieuses (A), nouvelles formes (B), décisions (C)
// ============================================================
const last = (r) => r.actions[r.actions.length - 1];
const apply = (r, st = VIDE) => applyActions(st, r.actions).newState;
const evDates = (r, st = VIDE) => apply(r, st).events.map(e => e.startDate === e.endDate ? e.startDate : `${e.startDate}→${e.endDate}`);

describe('A — négations : plus de / pas / je n\'ai pas', () => {
  for (const p of ['plus de foot le 23/10', 'pas foot le 23/10', 'j\'ai plus foot le 23/10', 'je n\'ai pas foot le 23/10']) {
    it(`${p} → retire uniquement le 23/10`, () => {
      const r = run(p, ETAT);
      expect(r.status).toBe('ok');
      const st = apply(r, ETAT);
      expect(st.recurringRules.find(x => x.id === 'r_foot')).toMatchObject({ weekdays: [4], exceptions: ['2026-10-23'] });
      expect(st.categories).toHaveLength(ETAT.categories.length);
    });
  }
});

describe('A — plusieurs consignes dans une phrase', () => {
  it('foot vendredi et tennis mardi → 2 types, 2 événements', () => {
    const st = apply(run('foot vendredi et tennis mardi'));
    expect(st.categories.map(c => c.name)).toEqual(['foot', 'tennis']);
    expect(st.events.map(e => [st.categories.find(c => c.id === e.categoryId).name, e.startDate]))
      .toEqual([['foot', '2026-10-16'], ['tennis', '2026-10-20']]);
  });
  it('vacances du 21 au 25/12 et garde le 26/12 → vacances + garde séparées', () => {
    const st = apply(run('vacances du 21 au 25/12 et garde le 26/12'));
    const kinds = Object.fromEntries(st.categories.map(c => [c.name, c.kind]));
    expect(kinds).toEqual({ vacances: 'vacation', garde: 'work' });
    expect(st.events.map(e => [e.startDate, e.endDate])).toEqual([['2026-12-21', '2026-12-25'], ['2026-12-26', '2026-12-26']]);
  });
  it('foot tous les vendredis, tennis tous les mardis → 2 règles', () => {
    const st = apply(run('foot tous les vendredis, tennis tous les mardis'));
    expect(st.recurringRules.map(r => [st.categories.find(c => c.id === r.categoryId).name, r.weekdays])).toEqual([['foot', [4]], ['tennis', [1]]]);
  });
  it('garde le 12/11 et le 26/11 reste une seule consigne (2 dates)', () => {
    expect(evDates(run('garde le 12/11 et le 26/11'))).toEqual(['2026-11-12', '2026-11-26']);
  });
});

describe('A — jour de la semaine + date', () => {
  it('foot lundi 19 octobre → un seul événement', () => expect(evDates(run('foot lundi 19 octobre'))).toEqual(['2026-10-19']));
  it('foot le lundi 19/10 → un seul événement', () => expect(evDates(run('foot le lundi 19/10'))).toEqual(['2026-10-19']));
  it('foot mercredi 21 → mercredi 21 octobre', () => expect(evDates(run('foot mercredi 21'))).toEqual(['2026-10-21']));
  it('foot lundi 20/10 (un mardi) → question', () => {
    const r = run('foot lundi 20/10');
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/mardi/);
  });
});

describe('A — moments de la journée', () => {
  it('foot demain soir → demain, « foot (soir) », pas de couleur noire', () => {
    const r = run('foot demain soir');
    expect(r.intent.color).toBeNull();
    expect(last(r)).toMatchObject({ type: 'add_event', label: 'foot (soir)', startDate: '2026-10-16' });
  });
  it('foot ce soir → aujourd\'hui', () => expect(last(run('foot ce soir'))).toMatchObject({ label: 'foot (soir)', startDate: '2026-10-15' }));
  it('réunion demain matin → « réunion (matin) », non compté (G2)', () => {
    const r = run('réunion demain matin');
    expect(r.intent.kind).toBe('neutral');
    expect(last(r)).toMatchObject({ label: 'réunion (matin)', startDate: '2026-10-16' });
  });
  it('consultations le 12/11 après-midi', () => expect(last(run('consultations le 12/11 après-midi'))).toMatchObject({ label: 'consultations (après-midi)' }));
});

describe('A — sigles et libellés', () => {
  it('cours DES le 12/11 → « cours DES », travail', () => {
    const r = run('cours DES le 12/11');
    expect(r.intent).toMatchObject({ label: 'cours DES', kind: 'work' });
  });
  it('foot - vendredi → libellé « foot »', () => expect(run('foot - vendredi').intent.label).toBe('foot'));
});

describe('A — questions : pas d\'ajout', () => {
  for (const p of ['qu\'est-ce que j\'ai demain ?', 'quand est mon prochain foot ?', 'combien de jours de vacances ?', 'est-ce que j\'ai foot vendredi']) {
    it(p, () => {
      const r = run(p, ETAT);
      expect(r.status).toBe('missing');
      expect(r.message).toMatch(/questions/);
      expect(r.actions).toBeUndefined();
    });
  }
});

describe('A — mes vacances (je suis / je pars / je serai)', () => {
  for (const p of ['je suis en vacances du 02/11 au 06/11', 'je pars en vacances du 02/11 au 06/11', 'je serai en congés du 02/11 au 06/11', 'je prends des congés du 02/11 au 06/11']) {
    it(p, () => {
      const r = run(p, ETAT);
      expect(r.status).toBe('ok');
      expect(r.actions).toEqual([{ type: 'add_event', categoryName: 'vacances', label: 'Vacances', startDate: '2026-11-02', endDate: '2026-11-06' }]);
    });
  }
});

describe('A — jusqu\'au, à partir du, durée', () => {
  it('vacances jusqu\'au 25/10 → d\'aujourd\'hui au 25/10', () => expect(run('vacances jusqu\'au 25/10').intent.date).toEqual({ type: 'range', start: '2026-10-15', end: '2026-10-25' }));
  it('vacances jusqu au 25/10 (sans apostrophe)', () => expect(run('vacances jusqu au 25/10').intent.date).toEqual({ type: 'range', start: '2026-10-15', end: '2026-10-25' }));
  it('vacances à partir du 20/12 → question', () => {
    const r = run('vacances à partir du 20/12');
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/Jusqu'à quand/);
  });
  it('vacances 3 jours à partir du 20/12 → du 20 au 22/12', () => expect(run('vacances 3 jours à partir du 20/12').intent.date).toEqual({ type: 'range', start: '2026-12-20', end: '2026-12-22' }));
  it('vacances pendant 2 semaines à partir du 01/02', () => expect(run('vacances pendant 2 semaines à partir du 01/02').intent.date).toEqual({ type: 'range', start: '2027-02-01', end: '2027-02-14' }));
  it('foot tous les lundis à partir du 04/01 → règle qui commence le 04/01', () => {
    expect(run('foot tous les lundis à partir du 04/01').actions.find(a => a.type === 'add_recurring')).toEqual({ type: 'add_recurring', categoryName: 'foot', weekdays: [0], startDate: '2027-01-04', endDate: null });
  });
  it('foot tous les lundis jusqu\'au 31/01 → règle qui finit le 31/01', () => {
    expect(run('foot tous les lundis jusqu\'au 31/01').actions.find(a => a.type === 'add_recurring')).toEqual({ type: 'add_recurring', categoryName: 'foot', weekdays: [0], startDate: null, endDate: '2027-01-31' });
  });
  it('foot tous les lundis de janvier → du 01/01 au 31/01', () => {
    expect(run('foot tous les lundis de janvier').intent.date).toEqual({ type: 'recurring', weekdays: [0], start: '2027-01-01', end: '2027-01-31' });
  });
  it('foot tous les lundis en novembre', () => {
    expect(run('foot tous les lundis en novembre').intent.date).toEqual({ type: 'recurring', weekdays: [0], start: '2026-11-01', end: '2026-11-30' });
  });
});

describe('A — récurrences écrites autrement (C1 : « le lundi » = chaque lundi)', () => {
  for (const p of ['foot toutes les semaines le lundi', 'foot chaque semaine le lundi', 'foot tt les lundis', 'foot ts les lundis', 'foot le lundi', 'foot une fois par semaine le lundi']) {
    it(`${p} → chaque lundi`, () => {
      const r = run(p);
      expect(r.status).toBe('ok');
      expect(r.intent).toMatchObject({ label: 'foot', date: { type: 'recurring', weekdays: [0] } });
    });
  }
});

describe('A — déplacements', () => {
  for (const p of ['le foot passe au jeudi', 'foot jeudi au lieu de vendredi', 'décale le foot de vendredi à jeudi']) {
    it(`${p} → la règle du foot passe au jeudi`, () => {
      const r = run(p, ETAT);
      expect(r.status).toBe('ok');
      expect(apply(r, ETAT).recurringRules.find(x => x.id === 'r_foot').weekdays).toEqual([3]);
    });
  }
  it('déplace le foot du 23/10 au 24/10 → exception le 23, foot le 24', () => {
    const r = run('déplace le foot du 23/10 au 24/10', ETAT);
    expect(r.status).toBe('ok');
    const st = apply(r, ETAT);
    expect(st.recurringRules.find(x => x.id === 'r_foot').exceptions).toEqual(['2026-10-23']);
    expect(st.events.filter(e => e.categoryId === 'c_foot').map(e => e.startDate)).toEqual(['2026-10-24']);
  });
});

describe('A — fin d\'une règle (et C8 : « arrête le foot »)', () => {
  it('Montalvo se termine le 30/04 → fin de la règle le 30/04', () => {
    const r = run('Montalvo se termine le 30/04', ETAT);
    expect(r.status).toBe('ok');
    expect(apply(r, ETAT).recurringRules.find(x => x.id === 'r_mont').endDate).toBe('2027-04-30');
    expect(apply(r, ETAT).events).toHaveLength(ETAT.events.length);
  });
  it('Montalvo finit le 30/04', () => expect(apply(run('Montalvo finit le 30/04', ETAT), ETAT).recurringRules.find(x => x.id === 'r_mont').endDate).toBe('2027-04-30'));
  it('plus de foot à partir du 01/01 → dernier foot en 2026', () => {
    expect(apply(run('plus de foot à partir du 01/01', ETAT), ETAT).recurringRules.find(x => x.id === 'r_foot').endDate).toBe('2026-12-31');
  });
  it('arrête le foot → plus de foot à partir d\'aujourd\'hui, le passé reste', () => {
    expect(apply(run('arrête le foot', ETAT), ETAT).recurringRules.find(x => x.id === 'r_foot').endDate).toBe('2026-10-14');
  });
});

describe('A — week-end prochain, plages avec jours, durées', () => {
  it('foot le week-end prochain (un jeudi) → samedi 17 + dimanche 18', () => expect(run('foot le week-end prochain').intent.date).toEqual({ type: 'range', start: '2026-10-17', end: '2026-10-18' }));
  it('foot le week-end prochain (un samedi) → le suivant', () => expect(interpret('foot le week-end prochain', VIDE, '2026-10-17').intent.date).toEqual({ type: 'range', start: '2026-10-24', end: '2026-10-25' }));
  it('foot le WE prochain', () => expect(run('foot le WE prochain').intent.date).toEqual({ type: 'range', start: '2026-10-17', end: '2026-10-18' }));
  it('vacances du lundi 21 au vendredi 25 décembre', () => expect(run('vacances du lundi 21 au vendredi 25 décembre').intent.date).toEqual({ type: 'range', start: '2026-12-21', end: '2026-12-25' }));
});

describe('A — couleurs écrites autrement', () => {
  it('rouge vif', () => expect(run('tennis rouge vif le 12/11').intent).toMatchObject({ label: 'tennis', color: { hex: '#FF3B30' } }));
  it('orange pâle', () => expect(run('tennis en orange pâle le 12/11').intent).toMatchObject({ label: 'tennis', color: { name: 'orange', shade: 'pastel' } }));
  it('pastille verte', () => expect(run('tennis pastille verte le 12/11').intent).toMatchObject({ label: 'tennis', color: { hex: '#34C759', target: 'pill' } }));
  it('bleu-marine', () => expect(run('tennis en bleu-marine le 12/11').intent).toMatchObject({ label: 'tennis', color: { hex: '#000080' } }));
  it('code couleur #8E44AD', () => expect(run('tennis en #8E44AD le 12/11').intent).toMatchObject({ label: 'tennis', color: { hex: '#8E44AD' } }));
});

describe('A — garde-fou : jamais d\'ajout silencieux avec un mot non compris', () => {
  for (const p of ['je ne sais pas si foot le 23/10', 'foot peut-être vendredi', 'il faut que je pense au foot vendredi', 'Montalvo commence le 02/11', 'foot vendredi prochain ou samedi']) {
    it(p, () => expect(run(p, ETAT).status).toBe('ai'));
  }
});

describe('B — dates écrites autrement', () => {
  it('foot le 7-12', () => expect(run('foot le 7-12').intent.date).toEqual({ type: 'single', date: '2026-12-07' }));
  it('foot le 07.12', () => expect(run('foot le 07.12').intent.date).toEqual({ type: 'single', date: '2026-12-07' }));
  it('foot le premier novembre', () => expect(run('foot le premier novembre').intent.date).toEqual({ type: 'single', date: '2026-11-01' }));
  it('vacances 20-27/12', () => expect(run('vacances 20-27/12').intent.date).toEqual({ type: 'range', start: '2026-12-20', end: '2026-12-27' }));
  it('vacances 20/12-27/12', () => expect(run('vacances 20/12-27/12').intent.date).toEqual({ type: 'range', start: '2026-12-20', end: '2026-12-27' }));
  it('vacances entre le 20 et le 27/12', () => expect(run('vacances entre le 20 et le 27/12').intent.date).toEqual({ type: 'range', start: '2026-12-20', end: '2026-12-27' }));
  it('vacances tout le mois de janvier', () => expect(run('vacances tout le mois de janvier').intent.date).toEqual({ type: 'range', start: '2027-01-01', end: '2027-01-31' }));
  it('vacances en janvier', () => expect(run('vacances en janvier').intent.date).toEqual({ type: 'range', start: '2027-01-01', end: '2027-01-31' }));
  it('vacances cette semaine → lundi → dimanche', () => expect(run('vacances cette semaine').intent.date).toEqual({ type: 'range', start: '2026-10-12', end: '2026-10-18' }));
  it('vacances la semaine du 23/12 → lundi 21 → dimanche 27 (C7)', () => expect(run('vacances la semaine du 23/12').intent.date).toEqual({ type: 'range', start: '2026-12-21', end: '2026-12-27' }));
});

describe('B — fêtes', () => {
  const cas = [['foot à Noël', '2026-12-25'], ['repas le jour de l\'an', '2027-01-01'], ['foot à la Toussaint', '2026-11-01'],
    ['foot le lundi de Pâques', '2027-03-29'], ['foot à l\'Ascension', '2027-05-06'], ['foot à la Pentecôte', '2027-05-16'],
    ['foot le lundi de Pentecôte', '2027-05-17'], ['foot le 14 juillet', '2027-07-14'], ['repas pour la fête nationale', '2027-07-14']];
  for (const [p, d] of cas) it(p, () => expect(run(p).intent.date).toEqual({ type: 'single', date: d }));
  it('repas de Noël le 20/12 → la date écrite l\'emporte, « Noël » reste dans le nom', () => {
    expect(run('repas de Noël le 20/12').intent).toMatchObject({ label: 'repas de Noël', date: { type: 'single', date: '2026-12-20' } });
  });
});

describe('B — abréviations', () => {
  it('foot lun mer ven → 3 jours', () => expect(evDates(run('foot lun mer ven'))).toEqual(['2026-10-19', '2026-10-21', '2026-10-16']));
  it('foot du lun au ven → chaque jour de semaine', () => expect(run('foot du lun au ven').intent.date).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4] }));
  it('foot tlj → tous les jours', () => expect(run('foot tlj').intent.date).toMatchObject({ type: 'recurring', weekdays: [0, 1, 2, 3, 4, 5, 6] }));
  it('foot ds 2 semaines', () => expect(run('foot ds 2 semaines').intent.date).toEqual({ type: 'single', date: '2026-10-29' }));
  it('foot dem', () => expect(run('foot dem').intent.date).toEqual({ type: 'single', date: '2026-10-16' }));
  it('foot lundi pro', () => expect(run('foot lundi pro').intent).toMatchObject({ label: 'foot', date: { type: 'single', date: '2026-10-19' } }));
  it('vacances sem pro', () => expect(run('vacances sem pro').intent.date).toEqual({ type: 'range', start: '2026-10-19', end: '2026-10-25' }));
  it('dîner avec Sam le 12/11 → « Sam » n\'est pas samedi', () => expect(run('dîner avec Sam le 12/11').intent).toMatchObject({ label: 'dîner avec Sam', date: { type: 'single', date: '2026-11-12' } }));
  it('soirée jeu le 12/11 → « jeu » n\'est pas jeudi', () => expect(run('soirée jeu le 12/11').intent).toMatchObject({ label: 'soirée jeu', date: { type: 'single', date: '2026-11-12' } }));
});

describe('B — renommer', () => {
  it('renomme foot en football', () => {
    const r = run('renomme foot en football', ETAT);
    expect(r.status).toBe('ok');
    expect(apply(r, ETAT).categories.find(c => c.id === 'c_foot').name).toBe('football');
  });
});

describe('C — décisions du 2026-12-06', () => {
  for (const p of ['RTT le 12/11', 'off le 12/11', 'jour off le 12/11', 'pont le 12/11', 'récup le 12/11']) {
    it(`${p} → pas des vacances (C2)`, () => expect(run(p).intent.kind).toBe('neutral'));
  }
  for (const p of ['repos de garde le 13/11', 'repos post-garde le 13/11']) {
    it(`${p} → neutre (C3)`, () => expect(run(p).intent).toMatchObject({ kind: 'neutral', subkind: null }));
  }
  it('astreinte le week-end → question (C4)', () => {
    const r = run('astreinte le week-end');
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/tous les week-ends/);
  });
  it('astreinte ce week-end → ce week-end', () => expect(run('astreinte ce week-end').intent.date).toEqual({ type: 'range', start: '2026-10-17', end: '2026-10-18' }));
  it('foot dans quinze jours = 14 jours (C5)', () => expect(run('foot dans quinze jours').intent.date).toEqual({ type: 'single', date: '2026-10-29' }));
  it('foot dans 15 jours = 14 jours (C5)', () => expect(run('foot dans 15 jours').intent.date).toEqual({ type: 'single', date: '2026-10-29' }));
  for (const p of ['vacances fin décembre', 'vacances début janvier', 'vacances mi-janvier']) {
    it(`${p} → question (C6)`, () => {
      const r = run(p);
      expect(r.status).toBe('missing');
      expect(r.message).toMatch(/quelles dates/i);
    });
  }
  for (const p of ['annule', 'Annuler', 'annule ça', 'oups annule']) {
    it(`${p} → annule la dernière action (C9)`, () => expect(run(p).status).toBe('undo'));
  }
  it('annule le foot de vendredi reste une suppression', () => expect(run('annule le foot de vendredi', ETAT).intent.action).toBe('remove'));
  for (const p of ['bloc le 12/11', 'HDJ le 12/11', 'consultations le 12/11', 'urgences le 12/11', 'SAU le 12/11', 'réa le 12/11', 'DES le 12/11', 'contre-visite le 12/11']) {
    it(`${p} → travail (C10)`, () => expect(run(p).intent.kind).toBe('work'));
  }
  it('demi-garde le 12/11 → garde (C10)', () => expect(run('demi-garde le 12/11').intent).toMatchObject({ kind: 'work', subkind: 'garde' }));
});

// ------------------------------------------------------------
// Bug du 2026-12-21 : « stages Goff » (pluriel) était rangé en loisir, donc jamais compté
describe('mots du travail au pluriel', () => {
  const cas = [
    ['stages Goff les mardis', 'work', 'stage'],
    ['stages chez Goff le 01/12', 'work', 'stage'],
    ['internats les lundis', 'work', 'stage'],
    ['réunions SASPAS le 12/11', 'neutral', null],   // G2
    ['examens le 12/11', 'work', 'regular'],
    ['cours de piano les mardis', 'neutral', null],
    ['cours de sports les mardis', 'neutral', null],
  ];
  for (const [phrase, kind, subkind] of cas) {
    it(`${phrase} → ${kind}${subkind ? '/' + subkind : ''}`, () => {
      const r = run(phrase);
      const c = r.actions.find(a => a.type === 'create_category');
      expect(c).toMatchObject({ kind, subkind });
    });
  }
});

// ------------------------------------------------------------
// Bug du 2026-12-21 : le 21/12, « retire Aujoulat le 11/12 » (règle chaque vendredi) visait
// le 11/12/2027. Une date sans année à retirer = la date la plus proche d'aujourd'hui.
describe('retirer une date récente sans année', () => {
  const AUJ = { id: 'c_auj', name: 'Aujoulat', pillColor: '#34C759', cellColor: null, kind: 'work', subkind: 'stage' };
  const st = { ...ETAT, categories: [...ETAT.categories, AUJ],
    recurringRules: [...ETAT.recurringRules, { id: 'r_auj', categoryId: 'c_auj', weekdays: [4], startDate: '2026-11-01', endDate: '2027-04-30', exceptions: [] }] };
  for (const phrase of ['retire Aujoulat le 11/12', 'pas de Aujoulat le 11/12', 'supprime Aujoulat le 11 décembre']) {
    it(`${phrase} (le 21/12) → exception le 11/12/2026`, () => {
      const r = interpret(phrase, st, '2026-12-21');
      expect(r.status).toBe('ok');
      expect(applyActions(st, r.actions).newState.recurringRules.find(x => x.id === 'r_auj').exceptions).toEqual(['2026-12-11']);
    });
  }
  it('rien ce jour-là → message avec la bonne année', () => {
    const r = interpret('retire Aujoulat le 10/12', st, '2026-12-21');
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/10 décembre/);
    expect(r.message).not.toMatch(/2027/);
  });
  it('date à venir proche : inchangé (« pas de Aujoulat le 08/01 » → 08/01/2027)', () => {
    const r = interpret('pas de Aujoulat le 08/01', st, '2026-12-21');
    expect(applyActions(st, r.actions).newState.recurringRules.find(x => x.id === 'r_auj').exceptions).toEqual(['2027-01-08']);
  });
});


// ------------------------------------------------------------
// Tests M1–M6 validés le 2026-12-21 : le maître de stage est en vacances → les jours de stage
// sautent (exceptions sur la règle), ce ne sont PAS les vacances de l'utilisateur.
describe('maître de stage absent (M1–M6)', () => {
  const T = '2026-12-21';
  const GOFF = { id: 'c_goff', name: 'stages Goff', pillColor: '#FFCC00', cellColor: null, kind: 'work', subkind: 'stage' };
  const VAC = { id: 'c_vac', name: 'vacances', pillColor: null, cellColor: '#FFE5E5', kind: 'vacation', subkind: null };
  const base = { categories: [GOFF, VAC], events: [], dayNotes: [], settings: {},
    recurringRules: [{ id: 'r_goff', categoryId: 'c_goff', weekdays: [1], startDate: '2026-12-01', endDate: '2027-04-30', exceptions: [] }] };
  const exc = (st, r) => applyActions(st, r.actions).newState.recurringRules.find(x => x.id === 'r_goff').exceptions;
  const NOEL = ['2026-12-29', '2027-01-05'];   // mardis du 28/12 au 10/01
  const suspendu = (phrase, st = base) => {
    const r = interpret(phrase, st, T);
    expect(r.status).toBe('ok');
    expect(r.actions.every(a => a.type === 'add_exceptions_to_category' && a.categoryName === 'stages Goff')).toBe(true);
    expect(exc(st, r)).toEqual(expect.arrayContaining(NOEL));
    expect(applyActions(st, r.actions).newState.events).toHaveLength(0);   // pas de vacances perso
  };
  it('M1 « Goff en vacances du 28/12 au 10/01 » → stages Goff suspendu', () => suspendu('Goff en vacances du 28/12 au 10/01'));
  it('M1 plusieurs catégories avec « Goff » → question', () => {
    const st = { ...base, categories: [...base.categories, { id: 'c_rg', name: 'réunion Goff', pillColor: '#FF3B30', cellColor: null, kind: 'work', subkind: 'regular' }] };
    const r = interpret('Goff en vacances du 28/12 au 10/01', st, T);
    expect(r.status).toBe('missing');
    expect(r.message).toBe('Lequel : stages Goff ou réunion Goff ?');
  });
  it('M2 « Goff est en vacances du … »', () => suspendu('Goff est en vacances du 28/12 au 10/01'));
  it('M2 « Goff sera en vacances du … »', () => suspendu('Goff sera en vacances du 28/12 au 10/01'));
  it('M3 « mon maître de stage est en vacances du … » (un seul stage) → ce stage', () => suspendu('mon maître de stage est en vacances du 28/12 au 10/01'));
  it('M3 deux stages ces jours-là → question', () => {
    const st = { ...base, categories: [...base.categories, { id: 'c_x', name: 'stages Le Bris', pillColor: '#90CAF9', cellColor: null, kind: 'work', subkind: 'stage' }],
      recurringRules: [...base.recurringRules, { id: 'r_x', categoryId: 'c_x', weekdays: [3], startDate: '2026-12-01', endDate: '2027-04-30', exceptions: [] }] };
    const r = interpret('mon maître de stage est en vacances du 28/12 au 10/01', st, T);
    expect(r.status).toBe('missing');
    expect(r.message).toBe('Quel stage : stages Goff ou stages Le Bris ?');
  });
  it('M3 aucun stage ces jours-là → message', () => {
    const r = interpret('ma maîtresse de stage est en vacances du 10/05 au 20/05', base, T);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/^Il n'y a pas de stage/);
  });
  it('M4 « le maître de stage Goff est en vacances du … »', () => suspendu('le maître de stage Goff est en vacances du 28/12 au 10/01'));
  for (const p of ['Goff absent du 28/12 au 10/01', 'Goff absente du 28/12 au 10/01', 'Goff en congé du 28/12 au 10/01', 'Goff en congés du 28/12 au 10/01']) {
    it(`M5 « ${p} »`, () => suspendu(p));
  }
  it('M5 inconnu → question, aucune catégorie créée', () => {
    const r = interpret('Dupont absent du 28/12 au 10/01', base, T);
    expect(r.status).toBe('missing');
    expect(r.message).toMatch(/^Je ne connais pas « Dupont »/);
  });
  it('M6 « pas de stage Goff du … » (singulier) → retire les jours de stages Goff', () => {
    const r = interpret('pas de stage Goff du 28/12 au 10/01', base, T);
    expect(r.status).toBe('ok');
    expect(r.actions[0]).toMatchObject({ categoryName: 'stages Goff' });
  });
  it('« je suis en vacances du … » reste des vacances perso', () => {
    const r = interpret('je suis en vacances du 28/12 au 10/01', base, T);
    expect(r.status).toBe('ok');
    expect(r.actions.some(a => a.type === 'add_exceptions_to_category')).toBe(false);
  });
});

// Bug du 2026-12-21 : « GRIF » était corrigé en « gris » (couleur) → « Quel événement ? »
describe('sigles jamais corrigés', () => {
  it('GRIF le 12/01 → événement GRIF, sans couleur, pas compté', () => {
    const r = interpret('GRIF le 12/01', VIDE, '2026-12-21');
    expect(r.status).toBe('ok');
    expect(r.actions.find(a => a.type === 'create_category')).toMatchObject({ name: 'GRIF', kind: 'neutral' });
  });
});

// ------------------------------------------------------------
// G1–G4 validés le 2026-12-21 : seuls stages, gardes et vrais mots du travail sont comptés
describe('changer le décompte d\'une catégorie (G3)', () => {
  const GRIF = { id: 'c_grif', name: 'GRIF', pillColor: '#FFCC00', cellColor: null, kind: 'work', subkind: 'stage' };
  const st = { ...ETAT, categories: [...ETAT.categories, GRIF],
    events: [...ETAT.events, { id: 'e_g', categoryId: 'c_grif', label: 'GRIF', startDate: '2026-11-12', endDate: '2026-11-12' }] };
  const kindOf = (phrase) => {
    const r = run(phrase, st);
    expect(r.status).toBe('ok');
    const ns = applyActions(st, r.actions).newState;
    expect(ns.events).toEqual(st.events);   // jours inchangés
    const c = ns.categories.find(x => x.id === 'c_grif');
    expect(c.pillColor).toBe('#FFCC00');    // couleur inchangée
    return [c.kind, c.subkind];
  };
  for (const p of ['GRIF ne compte pas', 'le GRIF ne compte plus', "GRIF n'est pas un stage", "GRIF n'est ni un stage ni du travail", "GRIF n'est pas du travail"]) {
    it(`« ${p} » → non compté`, () => expect(kindOf(p)).toEqual(['neutral', null]));
  }
  it('« GRIF est un stage » → stage', () => expect(kindOf('GRIF est un stage')).toEqual(['work', 'stage']));
  it('« GRIF compte comme travail » → travail', () => expect(kindOf('GRIF compte comme travail')).toEqual(['work', 'regular']));
  it('« réunions SASPAS ne comptent pas » (catégorie au singulier) → non compté', () => {
    const s2 = { ...ETAT, categories: [...ETAT.categories, { id: 'c_r', name: 'réunion SASPAS', pillColor: '#FF3B30', cellColor: null, kind: 'work', subkind: 'regular' }] };
    const r = run('réunions SASPAS ne comptent pas', s2);
    expect(r.status).toBe('ok');
    expect(applyActions(s2, r.actions).newState.categories.find(c => c.id === 'c_r').kind).toBe('neutral');
  });
  it('inconnu → message', () => expect(run('Dupont ne compte pas', st).message).toBe('Je ne connais pas « Dupont ».'));
});

