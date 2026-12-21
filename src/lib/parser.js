// ============================================================
// PARSER NATIF — comprend une phrase sans IA, hors ligne.
//
// La phrase est découpée en « pièces » indépendantes de l'ordre des mots :
//   ACTION (ajouter, retirer, modifier), DATE (jour, plage, récurrence), HEURE,
//   COULEUR (teinte + nuance + cible), TYPE (travail / vacances / neutre), LIBELLÉ
//   (ce qui reste une fois les mots de remplissage retirés).
//
// interpret(texte, état, aujourdhui 'AAAA-MM-JJ') renvoie :
//   { status: 'ok',      intent, actions, summary }  → appliquer les actions
//   { status: 'missing', intent, message }           → dire ce qui manque, sans IA
//   { status: 'ai',      intent, reason }            → confier la phrase à l'IA
// ============================================================
import { fmtDate, parseDate, addDays, mondayIdx, easterDate } from './dates.js';
import { daysBetween, ruleActiveOn, applyActions } from './actions.js';

// ---------- normalisation ----------
export const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- vocabulaire ----------
const MONTHS = {
  janvier: 1, janv: 1, jan: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, sep: 9, octobre: 10, oct: 10,
  novembre: 11, nov: 11, decembre: 12, dec: 12,
};
const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = { lundi: 0, mardi: 1, mercredi: 2, jeudi: 3, vendredi: 4, samedi: 5, dimanche: 6 };
const WEEKDAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const VACATION_WORDS = ['vacances', 'vacance', 'vacs', 'vac', 'conges', 'conge', 'cp', 'repos'];

// Travail : exclusion automatique des fériés pour les récurrences.
// Garde et astreinte : du travail (comptées, masquées pendant les vacances) mais sous-type
// « garde » : les jours fériés ne sont PAS exclus (il y a des gardes les jours fériés).
// Permanence et rotation restent des événements ordinaires.
const GARDE_WORDS = ['garde', 'gardes', 'astreinte', 'astreintes', 'demi-garde', 'demi-gardes'];
const WORK_WORDS = [
  'travail', 'travailler', 'taf', 'taffer', 'boulot', 'bosser', 'job', 'taffe', 'work', 'working',
  'stage', 'internat', 'externat', 'consultation', 'consult', 'rdv pro', 'rendez-vous pro',
  'examen', 'partiel', 'oral', 'soutenance', 'mission', 'contrat', 'prestation',
  'mandat', 'deplacement pro', 'voyage pro', 'deplacement professionnel', 'business trip', 'had',
  'visite', 'tournee', 'vacation pro',
  // vocabulaire hospitalier (décision du 2026-12-06) ; « DES » en majuscules est vérifié à part
  'bloc', 'hdj', 'hopital de jour', 'consultations', 'urgences', 'urgence', 'sau', 'rea', 'reanimation',
  'contre-visite', 'contre visite',
];
// « repos de garde » : ni vacances ni travail (décision du 2026-12-06)
const REST_AFTER_GARDE = [' repos de garde ', ' repos post-garde ', ' repos post garde ', ' repos de securite '];
const STAGE_WORDS = ['stage', 'internat', 'externat'];
// Réunions, formations, cours… : NE SONT PLUS du travail (décision G2 du 2026-12-21) — pas comptés
const NOT_WORK_ANYMORE = ['reunion', 'meeting', 'briefing', 'presentation', 'formation', 'seminaire', 'conf',
  'conference', 'cours', 'td', 'tp', 'rcp', 'staff', 'seance', 'atelier pro'];
// « cours de sport » est un loisir, pas du travail
const LEISURE_WORDS = ['sport', 'foot', 'football', 'yoga', 'danse', 'musique', 'piano', 'guitare', 'tennis',
  'natation', 'piscine', 'gym', 'muscu', 'boxe', 'escalade', 'running', 'cuisine', 'theatre', 'dessin',
  'peinture', 'chant', 'equitation', 'pilates', 'judo', 'karate'];

// Couleurs vives (pastille). Nuances calculées : pastel, clair, foncé.
const COLORS = {
  rouge: '#FF3B30', vert: '#34C759', bleu: '#007AFF', jaune: '#FFCC00', orange: '#FF9500',
  violet: '#8B00FF', mauve: '#A29BFE', rose: '#FF69B4', turquoise: '#40E0D0', bordeaux: '#800020',
  kaki: '#728C00', beige: '#C8AD7F', gris: '#8E8E93', marron: '#8B4513', noir: '#000000', blanc: '#FFFFFF',
  cyan: '#00BFFF', indigo: '#4B0082', fuchsia: '#FF00FF', magenta: '#FF00FF', lilas: '#C8A2C8',
  prune: '#8E4585', corail: '#FF6F61', saumon: '#FA8072', olive: '#808000', emeraude: '#50C878',
  or: '#FFD700', dore: '#FFD700', moutarde: '#D4A017', ocre: '#CC7722', framboise: '#C72C48',
  cerise: '#DE3163', lavande: '#B57EDC', menthe: '#3EB489', chocolat: '#7B3F00', taupe: '#483C32',
  anthracite: '#383E42', ardoise: '#708090', peche: '#FFB07C', abricot: '#FBA055', citron: '#FFF44F',
  aubergine: '#614051', pourpre: '#800080', carmin: '#960018', brique: '#A03A2E', marine: '#000080',
  sable: '#E0C9A6', camel: '#C19A6B', argent: '#C0C0C0',
};
// « bleu marine », « vert pomme »… : teinte de base + précision
const COMPOUND = {
  'bleu marine': '#000080', 'bleu ciel': '#1E90FF', 'bleu nuit': '#191970', 'bleu roi': '#4169E1',
  'bleu canard': '#048B9A', 'bleu petrole': '#1D5C63', 'bleu electrique': '#2C75FF',
  'vert pomme': '#8DB600', 'vert sapin': '#0B6623', 'vert olive': '#808000', 'vert menthe': '#3EB489',
  'vert emeraude': '#50C878', 'vert kaki': '#728C00', 'vert foret': '#228B22',
  'rose fuchsia': '#FF00FF', 'rose bonbon': '#F9429E', 'rouge brique': '#A03A2E', 'rouge bordeaux': '#800020',
  'jaune moutarde': '#D4A017', 'jaune citron': '#FFF44F',
};
const COLOR_FORMS = { verte: 'vert', bleue: 'bleu', violette: 'violet', grise: 'gris', blanche: 'blanc', noire: 'noir', doree: 'dore' };
const SHADES = { pastel: 'pastel', pastels: 'pastel', clair: 'clair', claire: 'clair', clairs: 'clair', claires: 'clair',
  fonce: 'fonce', foncee: 'fonce', fonces: 'fonce', foncees: 'fonce', pale: 'pastel', pales: 'pastel' };
const VIVID = ['vif', 'vive', 'vifs', 'vives', 'fluo', 'flashy'];

const REMOVE_VERBS = ['retire', 'retirer', 'retires', 'supprime', 'supprimer', 'supprimes', 'enleve', 'enlever',
  'enleves', 'efface', 'effacer', 'annule', 'annuler', 'vire', 'virer'];
const MOVE_VERBS = ['decale', 'decaler', 'deplace', 'deplacer', 'bouge', 'bouger'];
const RENAME_VERBS = ['renomme', 'renommer'];
const CHANGE_VERBS = ['change', 'changer', 'modifie', 'modifier', 'mets', 'met', 'mettre', 'passe', 'passer'];
const ADD_VERBS = ['ajoute', 'ajouter', 'rajoute', 'rajouter', 'cree', 'creer', 'programme', 'planifie', 'prevois'];
// Fin d'une règle : « Montalvo se termine le 30/04 », « arrête le foot »
const END_VERBS = ['termine', 'terminer', 'finit', 'finir', 'arrete', 'arreter', 'stoppe', 'stopper'];
// « je suis / je pars / je serai en vacances », « je prends des congés »
const PERSONAL_VERBS = ['suis', 'serai', 'pars', 'partirai', 'prends', 'prendrai', 'pose', 'poserai'];
// Après « pas » / « plus », ces mots ne font pas une négation (« pas si », « plus tard »)
const NOT_NEGATION = ['si', 'que', "qu'", 'encore', 'tard', 'trop', 'sur', 'beaucoup', 'mal', 'besoin', 'possible',
  'assez', 'envie', 'bien', 'top', 'grave', 'cher', 'vite', 'tot'];
// Moments de la journée : ajoutés au libellé (« foot (soir) »)
const MOMENTS = { matin: 'matin', matins: 'matin', midi: 'midi', soir: 'soir', soirs: 'soir', aprem: 'après-midi',
  'apres-midi': 'après-midi', 'apres-midis': 'après-midi' };
// Fêtes : date fixe [jour, mois] ou décalage depuis Pâques
const HOLIDAYS = [
  { words: ['noel'], dm: [25, 12] }, { words: ['jour', 'de', "l'", 'an'], dm: [1, 1] }, { words: ['jour', 'de', 'l', 'an'], dm: [1, 1] }, { words: ['nouvel', 'an'], dm: [1, 1] },
  { words: ['toussaint'], dm: [1, 11] }, { words: ['fete', 'nationale'], dm: [14, 7] }, { words: ['fete', 'du', 'travail'], dm: [1, 5] },
  { words: ['assomption'], dm: [15, 8] }, { words: ['armistice'], dm: [11, 11] },
  { words: ['lundi', 'de', 'paques'], easter: 1 }, { words: ['paques'], easter: 0 }, { words: ['ascension'], easter: 39 },
  { words: ['lundi', 'de', 'pentecote'], easter: 50 }, { words: ['pentecote'], easter: 49 },
];
// Abréviations remplacées avant l'analyse
const ABBREV = { tt: 'tous', ts: 'tous', tte: 'toute', ttes: 'toutes', ds: 'dans', dem: 'demain', sem: 'semaine' };
const DAY_ABBREV = { lun: 'lundi', mar: 'mardi', mer: 'mercredi', jeu: 'jeudi', ven: 'vendredi', sam: 'samedi', dim: 'dimanche' };

// Mots de remplissage retirés du libellé
const FILLERS = new Set(['je', "j'", "j'ai", 'ai', 'moi', 'me', "m'", 'mets-moi', 'met-moi', 'finalement', 'prevu',
  'prevue', 'prevus', 'prevues', 'le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'de', "d'", 'au', 'aux', 'a',
  'en', 'pour', 'et', 'il', 'y', "y'a", 'svp', 'stp', 'aussi', 'encore', 'alors', 'bon', 'ok', 'donc', 'mon', 'ma',
  'mes', 'ce', 'cet', 'cette', 'couleur', 'case', 'cases', 'jai', 'tout', 'toute', 'nouveau', 'nouvelle',
  'ne', "n'", 'se', "s'", 'pastille', 'pastilles', 'j', 'n']);   // « j ai », « n ai » tapés sans apostrophe
// Mots toujours retirés, même au milieu du libellé
const ALWAYS_DROP = new Set(["j'ai", 'jai', 'finalement', 'prevu', 'prevue', 'prevus', 'prevues', 'svp', 'stp']);

// Mots qui changent le sens d'une manière que le parser ne gère pas → IA
const AI_WORDS = new Set(['paire', 'paires', 'pairs', 'impaire', 'impaires', 'impairs',
  'ou', 'puis', 'ensuite', 'entre', 'avant', 'apres', 'si', 'quand', 'lorsque', 'sinon', 'alternance', 'chaque']);

// GARDE-FOU : si l'un de ces mots reste dans le libellé, la phrase n'a pas été comprise en entier.
// On n'ajoute alors rien en silence : la phrase part à l'IA (ou une question hors ligne).
const GUARD_WORDS = new Set(['suis', 'es', 'est', 'sont', 'serai', 'sera', 'seras', 'etais', 'etait', 'pars', 'part',
  'partir', 'partirai', 'passe', 'passer', 'passera', 'termine', 'terminer', 'finit', 'finir', 'fini', 'arrete',
  'arreter', 'commence', 'commencer', 'debute', 'debuter', 'reprend', 'reprendre', 'plus', 'pas', 'lieu', 'jusqu',
  "jusqu'au", "jusqu'a", 'jusqua', 'prochain', 'prochaine', 'mois', 'semaine', 'semaines', 'annee', 'annees', 'ans',
  'an', 'toutes', 'tous', 'quand', 'combien', 'comment', 'pourquoi', 'quel', 'quelle', 'quels', 'quelles', 'avant',
  'depuis', 'pendant', 'durant', 'environ', 'peut-etre', 'peut', 'peux', 'pourrait', 'doit', 'dois', 'devrait',
  'faut', 'fallait', 'sais', 'sait', 'savoir', 'veux', 'voudrais', 'aimerais', 'souhaite', 'demande', 'rappelle']);

const NUMBER_WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15 };

// Mots qui peuvent être corrigés s'ils sont mal tapés (jamais ceux de 3 lettres ou moins)
const CORRECTABLE = [
  ...Object.keys(MONTHS).filter(w => w.length >= 4), ...Object.keys(WEEKDAYS), ...Object.keys(WEEKDAYS).map(w => w + 's'),
  'vacances', 'vacance', 'conges', ...REMOVE_VERBS, ...MOVE_VERBS, ...RENAME_VERBS, ...ADD_VERBS,
  ...Object.keys(COLORS).filter(w => w.length >= 4), 'pastel', 'demain', 'semaine', 'semaines', 'prochain', 'prochaine',
];
// Vrais mots courts proches d'un mot du vocabulaire : ne jamais les « corriger »
const NEVER_CORRECT = new Set(['vers', 'mais', 'sous', 'sans', 'avec', 'chez', 'dans', 'pour', 'tout', 'tous', 'mars',
  'roue', 'vert', 'vers', 'nord', 'mois', 'jour', 'jours', 'fois', 'gris', 'rose', 'mardi', 'lundi', 'moins', 'plus',
  'match', 'merci', 'demi', 'menu', 'mauvais', 'rouges', 'rousse', 'sauce', 'bleus', 'cours', 'court', 'avion',
  'soir', 'soirs', 'matin', 'matins', 'midi', 'nuit', 'nuits', 'aprem', 'pale', 'pales', 'bloc', 'pont', 'noel',
  'fois', 'pense', 'peut', 'sais', 'faut', 'veux', 'lieu', 'fete', 'paques', 'ascension', 'pentecote', 'toussaint']);

// ---------- outils ----------
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

function mix(hex, target, t) {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  const tg = target === 'white' ? 255 : 0;
  return '#' + c.map(v => Math.round(v + (tg - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function colorHex(base, shade, target) {
  if (target === 'cell') return shade === 'fonce' ? mix(base, 'white', 0.55) : mix(base, 'white', 0.8);
  if (shade === 'pastel') return mix(base, 'white', 0.65);
  if (shade === 'clair') return mix(base, 'white', 0.4);
  if (shade === 'fonce') return mix(base, 'black', 0.35);
  return base;
}

const dateOk = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; };
const ymd = (y, m, d) => fmtDate(new Date(y, m - 1, d));

// ---------- découpage ----------
function tokenize(text) {
  const t = text.replace(/[’`]/g, "'")
    .replace(/\b(bleu|vert|rouge|rose|jaune|gris|violet)-(\p{L}+)/giu, '$1 $2')   // bleu-marine → bleu marine
    .replace(/\bjusqu\s+(au|a|à)\b/giu, "jusqu'$1")                            // jusqu au → jusqu'au
    .replace(/\b([ljmdtsnc]|qu)'(?=\p{L})/giu, "$1' ")   // l'internat → l' internat
    .replace(/[,;!?]/g, ' ')
    .replace(/(\d)\s*-\s*(\d)/g, '$1-$2');
  return t.split(/\s+/).filter(Boolean).map(raw => {
    const clean = raw.replace(/^[("«]+|[)".»:]+$/g, '');
    return { raw: clean, n: norm(clean), used: false };
  }).filter(tok => tok.raw && !/^[-–—•·*_=+~]+$/.test(tok.raw));   // « foot - vendredi »
}

// Abréviations : tt/ts → tous, ds → dans, dem → demain, sem → semaine, pro → prochain(e),
// tlj → tous les jours ; lun/mar/mer/jeu/ven/sam/dim → jour, seulement si le contexte le
// confirme (« soirée jeu », « dîner avec Sam » restent tels quels).
function expandAbbrev(toks) {
  const out = [];
  for (const t of toks) {
    if (t.n === 'tlj') { out.push({ raw: 'tous', n: 'tous' }, { raw: 'les', n: 'les' }, { raw: 'jours', n: 'jours' }); continue; }
    if (ABBREV[t.n]) { out.push({ ...t, n: ABBREV[t.n] }); continue; }
    out.push({ ...t });
  }
  const WD = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const isAbbr = i => out[i] && DAY_ABBREV[out[i].n] && out[i].raw === out[i].raw.toLowerCase();
  const isDayish = i => out[i] && (WD.includes(out[i].n) || isAbbr(i));
  const CTX = ['du', 'au', 'a', 'les', 'le', 'ce', 'chaque', 'tous', 'et', 'de'];
  for (let i = 0; i < out.length; i++) {
    if (!isAbbr(i)) continue;
    const ok = CTX.includes(out[i - 1]?.n) || isDayish(i - 1) || isDayish(i + 1) || /^\d/.test(out[i + 1]?.n || '');
    if (ok) out[i].n = DAY_ABBREV[out[i].n];
  }
  // « pro » / « proch » après un jour, « semaine », « week-end », « mois »
  for (let i = 1; i < out.length; i++) {
    if (!['pro', 'proch'].includes(out[i].n)) continue;
    const prev = out[i - 1].n;
    if (prev === 'semaine') out[i].n = 'prochaine';
    else if (WD.includes(prev) || WEEKEND_WORDS.includes(prev) || prev === 'mois') out[i].n = 'prochain';
  }
  return out.map(t => ({ ...t, used: false }));
}

// ============================================================
// ANALYSE
// ============================================================
// « sauf » et ses équivalents : la phrase est coupée en deux, la partie après le mot
// donne les exceptions (dates, période, jours de la semaine, week-end).
const WEEKEND_WORDS = ['week-end', 'week-ends', 'weekend', 'weekends', 'we', 'w-e', 'wk', 'wkd'];
function findExceptWord(toks) {
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].n, nx = toks[i + 1]?.n, nx2 = toks[i + 2]?.n;
    if (w === 'sauf' || w === 'hormis' || /^excepte[es]{0,2}$/.test(w)) return { at: i, len: 1 };
    if (w === 'mis' && nx === 'a' && nx2 === 'part') return { at: i, len: 3 };
    if (w === 'a' && nx === 'part') return { at: i, len: 2 };
    if (w === 'en' && nx === 'dehors' && ['de', 'du', "d'", 'des'].includes(nx2)) return { at: i, len: 2 };
  }
  return null;
}

export function parsePhrase(text, todayStr) {
  const toks = tokenize(text);
  const ex = findExceptWord(toks);
  if (!ex) return parseMain(text, todayStr);
  const main = toks.slice(0, ex.at).map(t => t.raw).join(' ');
  const rest = toks.slice(ex.at + ex.len).map(t => t.raw).join(' ');
  const intent = parseMain(main, todayStr);
  intent.except = parseExcept(rest, todayStr);
  return intent;
}

// Partie « sauf … » : jours de la semaine (« le mercredi », « le week-end ») et/ou dates
function parseExcept(text, todayStr) {
  const toks = tokenize(text);
  const weekdays = new Set();
  const rest = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].n;
    if (WEEKEND_WORDS.includes(w)) { weekdays.add(5); weekdays.add(6); continue; }
    const base = w.endsWith('s') && w.slice(0, -1) in WEEKDAYS ? w.slice(0, -1) : w;
    if (base in WEEKDAYS) { weekdays.add(WEEKDAYS[base]); continue; }
    rest.push(toks[i].raw);
  }
  const r = rest.length ? parseMain(rest.join(' '), todayStr) : null;
  const items = !r || !r.date ? [] : r.date.type === 'multiple' ? r.date.items : [r.date];
  const dates = [];
  for (const it of items) {
    if (it.type === 'single') dates.push(it.date);
    else if (it.type === 'range') {
      for (let d = parseDate(it.start); fmtDate(d) <= it.end; d = addDays(d, 1)) dates.push(fmtDate(d));
    }
  }
  return { weekdays: [...weekdays].sort(), dates: [...new Set(dates)].sort(), empty: !weekdays.size && !dates.length };
}

function parseMain(text, todayStr) {
  const today = parseDate(todayStr);
  const toks = expandAbbrev(tokenize(text));
  // Une phrase écrite tout en majuscules n'a pas de sigles ; sinon « DES », « SAU »… en sont
  const hasLower = /\p{Ll}/u.test(text);
  const isAcronym = t => hasLower && /^[A-ZÀ-ÖØ-Þ]{2,}$/.test(t.raw);
  const intent = {
    action: 'add', date: null, time: null, color: null, label: null, kind: 'neutral', subkind: null,
    confidence: 'high', missing: [], change: null, vacationOf: null, aiReason: null,
  };
  const at = i => toks[i] && !toks[i].used ? toks[i].n : null;
  const use = (...idx) => idx.forEach(i => { if (toks[i]) toks[i].used = true; });
  const dateSpecs = [];
  const qualifiers = {};   // position d'une date → jour de semaine écrit devant (« lundi 19/10 »)

  // --- 0. fautes de frappe (mots de 4 lettres ou plus, vocabulaire connu uniquement) ---
  for (const tok of toks) {
    const w = tok.n;
    // Sigle en majuscules (« GRIF », « SASPAS ») : jamais corrigé (« GRIF » n'est pas « gris »)
    if (w.length < 4 || NEVER_CORRECT.has(w) || /\d/.test(w) || isAcronym(tok)) continue;
    if (CORRECTABLE.includes(w) || COLORS[w] || COLOR_FORMS[w] || SHADES[w] || FILLERS.has(w)) continue;
    const max = w.length >= 8 ? 2 : 1;
    let best = null, bestD = max + 1;
    for (const v of CORRECTABLE) {
      const dd = editDistance(w, v, max);
      if (dd < bestD) { best = v; bestD = dd; }
    }
    if (best && bestD <= max) { tok.n = best; tok.corrected = true; intent.confidence = 'medium'; }
  }

  // --- 1. heures ---
  const timeOf = w => {
    let m = /^(\d{1,2})(?:h|:)(\d{2})?$/.exec(w);
    if (!m) m = /^(\d{1,2})h(\d{2})?$/.exec(w);
    if (!m) return null;
    const h = +m[1], mi = m[2] ? +m[2] : 0;
    if (h > 23 || mi > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  };
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    if (!w) continue;
    let m = /^(\d{1,2}h\d{0,2})-(\d{1,2}h\d{0,2})$/.exec(w);
    if (m && timeOf(m[1]) && timeOf(m[2])) { intent.time = { start: timeOf(m[1]), end: timeOf(m[2]) }; use(i); continue; }
    const t = timeOf(w);
    if (!t) continue;
    use(i);
    intent.time = { start: t };
    if ((at(i - 1) === 'a' || at(i - 1) === 'vers' || at(i - 1) === 'de' || at(i - 1) === 'des')) use(i - 1);
    // « de 9h à 12h », « 9h - 12h »
    if ((at(i + 1) === 'a' || at(i + 1) === '-' || at(i + 1) === 'jusqu\'a') && at(i + 2) && timeOf(at(i + 2))) {
      intent.time.end = timeOf(at(i + 2)); use(i + 1, i + 2);
    }
  }

  // --- 1b. moments de la journée (« demain soir », « ce matin », « le 12/11 après-midi ») ---
  for (let i = 0; i < toks.length; i++) {
    let w = at(i), len = 1;
    if (w === 'apres' && at(i + 1) === 'midi') { w = 'apres-midi'; len = 2; }
    if (!w || !MOMENTS[w]) continue;
    // « tous les matins », « tous les soirs » : chaque jour
    if (/s$/.test(w) && at(i - 1) === 'les' && at(i - 2) === 'tous') { intent._everyDay = true; use(i - 1, i - 2); }
    intent.moment = MOMENTS[w];
    use(...Array.from({ length: len }, (_, k) => i + k));
    if (at(i - 1) === 'vers' || at(i - 1) === 'le' || at(i - 1) === "l'") use(i - 1);
    // « ce soir », « cet après-midi » : aujourd'hui
    if (at(i - 1) === 'ce' || at(i - 1) === 'cet') { use(i - 1); dateSpecs.push({ type: 'single', date: todayStr, pos: i }); }
  }

  // --- 1c. fêtes (seulement si aucune date n'est écrite : « repas de Noël le 20/12 » garde sa date) ---
  const writtenDate = toks.some(t => /^\d{1,2}([\/.\-]\d{1,2})/.test(t.n) || (MONTHS[t.n] && t.n.length > 3));
  if (!writtenDate) {
    for (const h of HOLIDAYS) {
      for (let i = 0; i < toks.length; i++) {
        if (!h.words.every((w, k) => at(i + k) === w)) continue;
        const y0 = today.getFullYear();
        const dateFor = y => h.dm ? new Date(y, h.dm[1] - 1, h.dm[0]) : addDays(easterDate(y), h.easter);
        let d = dateFor(y0);
        if (fmtDate(d) < todayStr) d = dateFor(y0 + 1);
        use(...h.words.map((_, k) => i + k));
        for (const k of [i - 1, i - 2]) if (['a', 'la', "l'", 'le', 'pour', 'de'].includes(at(k))) use(k);
        dateSpecs.push({ type: 'single', date: fmtDate(d), pos: i });
      }
    }
  }

  // --- 2. dates ---
  function weekdayOfTok(w) {
    if (!w) return null;
    if (w in WEEKDAYS) return { wd: WEEKDAYS[w], plural: false };
    if (w.endsWith('s') && w.slice(0, -1) in WEEKDAYS) return { wd: WEEKDAYS[w.slice(0, -1)], plural: true };
    return null;
  }
  // Lit une date à la position i : 07/10, 07/10/2027, 7 juillet, 1er août 2027. Renvoie {d,m,y,len}.
  const readDate = (i, allowBareDay = false) => {
    const w = at(i);
    if (!w) return null;
    let m = /^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2}|\d{4}))?$/.exec(w);
    if (m) {
      let y = m[3] ? +m[3] : null;
      if (y !== null && y < 100) y += 2000;
      return { d: +m[1], m: +m[2], y, len: 1 };
    }
    m = /^(\d{1,2})(er)?$/.exec(w) || (w === 'premier' ? [w, '1'] : null);
    if (m && +m[1] >= 1 && +m[1] <= 31) {
      const mon = at(i + 1) && MONTHS[at(i + 1)];
      if (mon) {
        const yr = at(i + 2) && /^\d{4}$/.test(at(i + 2)) ? +at(i + 2) : null;
        return { d: +m[1], m: mon, y: yr, len: yr ? 3 : 2 };
      }
      if (allowBareDay) return { d: +m[1], m: null, y: null, len: 1 };
    }
    return null;
  };

  // 2a. plages : « 20-27/12 », « 20/12-27/12 » (écrites collées)
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    if (!w) continue;
    let m = /^(\d{1,2})-(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(w);
    if (m) {
      const y = m[4] ? (+m[4] < 100 ? +m[4] + 2000 : +m[4]) : null;
      use(i); if (at(i - 1) === 'du' || at(i - 1) === 'le') use(i - 1);
      dateSpecs.push({ type: 'range', a: { d: +m[1], m: +m[3], y }, b: { d: +m[2], m: +m[3], y }, pos: i });
      continue;
    }
    m = /^(\d{1,2})\/(\d{1,2})-(\d{1,2})\/(\d{1,2})$/.exec(w);
    if (m) {
      use(i); if (at(i - 1) === 'du' || at(i - 1) === 'le') use(i - 1);
      dateSpecs.push({ type: 'range', a: { d: +m[1], m: +m[2], y: null }, b: { d: +m[3], m: +m[4], y: null }, pos: i });
    }
  }
  // Jour de semaine écrit devant une date (« du lundi 21 au vendredi 25 ») : on le saute, on vérifiera
  const dateAfterWeekday = (i, bare) => {
    const wk = weekdayOfTok(at(i));
    if (wk && !wk.plural) { const d = readDate(i + 1, bare); if (d) return { ...d, len: d.len + 1, expectWd: wk.wd }; }
    return readDate(i, bare);
  };
  // 2a. plages « du X au Y », « entre le X et le Y »
  for (let i = 0; i < toks.length; i++) {
    const open = at(i);
    if (open !== 'du' && open !== 'depuis' && open !== 'entre') continue;
    let p = i + 1;
    if (open === 'entre' && at(p) === 'le') p++;
    const a = dateAfterWeekday(p, true);
    if (!a) continue;
    let j = p + a.len;
    const sep = at(j);
    const seps = open === 'entre' ? ['et'] : ['au', 'u', 'a', "jusqu'au", 'jusqua', '-'];
    if (!seps.includes(sep)) continue;
    let q = j + 1;
    if (open === 'entre' && at(q) === 'le') q++;
    const b = dateAfterWeekday(q, false);
    if (!b) continue;
    if (a.m === null) { a.m = b.m; a.y = a.y || b.y; }
    if (sep === 'u') intent.confidence = 'medium';
    use(...Array.from({ length: q + b.len - i }, (_, k) => i + k));
    dateSpecs.push({ type: 'range', a, b, pos: i });
  }

  // 2a-bis. « la semaine du 23/12 » (lundi → dimanche), « cette semaine »
  const mondayOf = d => addDays(d, -mondayIdx(d));
  for (let i = 0; i < toks.length; i++) {
    if (at(i) !== 'semaine') continue;
    if (at(i + 1) === 'du') {
      const d = readDate(i + 2, true);
      if (!d) continue;
      use(i, i + 1, ...Array.from({ length: d.len }, (_, k) => i + 2 + k));
      if (at(i - 1) === 'la') use(i - 1);
      if (at(i - 2) === 'toute') use(i - 2);
      dateSpecs.push({ type: 'week', raw: d, pos: i });
    } else if (at(i - 1) === 'cette') {
      const mon = mondayOf(today);
      use(i, i - 1); if (at(i - 2) === 'toute') use(i - 2);
      dateSpecs.push({ type: 'range', start: fmtDate(mon), end: fmtDate(addDays(mon, 6)), pos: i });
    }
  }

  // 2b. jours de la semaine
  const weekdayOf = weekdayOfTok;
  // « toutes les semaines le lundi », « chaque semaine », « une fois par semaine » : simple répétition
  let weeklyHint = false;
  for (let i = 0; i < toks.length; i++) {
    if (at(i) === 'semaines' && at(i - 1) === 'les' && at(i - 2) === 'toutes') { use(i, i - 1, i - 2); weeklyHint = true; }
    else if (at(i) === 'semaine' && at(i - 1) === 'chaque') { use(i, i - 1); weeklyHint = true; }
    else if (at(i) === 'semaine' && at(i - 1) === 'par' && at(i - 2) === 'fois' && ['une', 'un', '1'].includes(at(i - 3))) { use(i, i - 1, i - 2, i - 3); weeklyHint = true; }
  }
  let weekdayPair = null;   // « de vendredi à jeudi » (utile pour « décale … de X à Y »)
  const recurringDays = [];
  if (intent._everyDay) recurringDays.push(0, 1, 2, 3, 4, 5, 6);
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    if (!w) continue;
    // « tous les jours », « chaque jour »
    if ((w === 'jours' && at(i - 1) === 'les' && at(i - 2) === 'tous') || (w === 'jour' && at(i - 1) === 'chaque')) {
      recurringDays.push(0, 1, 2, 3, 4, 5, 6);
      use(i, i - 1); if (w === 'jours') use(i - 2);
      continue;
    }
    // « en semaine »
    if (w === 'semaine' && at(i - 1) === 'en' && at(i + 1) !== 'prochaine') { recurringDays.push(0, 1, 2, 3, 4); use(i, i - 1); continue; }
    // « tous les week-ends », « les week-ends », « chaque week-end »
    if (WEEKEND_WORDS.includes(w) && (/s$/.test(w) || at(i - 1) === 'chaque' || (at(i - 1) === 'les'))) {
      recurringDays.push(5, 6);
      use(i); if (at(i - 1) === 'les' || at(i - 1) === 'chaque') use(i - 1); if (at(i - 2) === 'tous') use(i - 2);
      continue;
    }
    // « du lundi au vendredi », « de lundi à vendredi »
    if ((w === 'du' || w === 'de') && weekdayOf(at(i + 1)) && ['au', 'a'].includes(at(i + 2)) && weekdayOf(at(i + 3))) {
      const a = weekdayOf(at(i + 1)).wd, b = weekdayOf(at(i + 3)).wd;
      weekdayPair = [a, b];
      for (let d = a; ; d = (d + 1) % 7) { recurringDays.push(d); if (d === b) break; }
      use(i, i + 1, i + 2, i + 3);
      if (at(i - 1) === 'jours' && at(i - 2) === 'les' && at(i - 3) === 'tous') use(i - 1, i - 2, i - 3);
      continue;
    }
  }
  for (let i = 0; i < toks.length; i++) {
    const wk = weekdayOf(at(i));
    if (!wk) continue;
    const before = at(i - 1), before2 = at(i - 2);
    // « lundi 19/10 », « mercredi 21 » : le jour précise la date qui suit (vérifié plus loin)
    if (!wk.plural && readDate(i + 1, true)) {
      qualifiers[i + 1] = wk.wd;
      use(i);
      continue;
    }
    const nextIsProchain = at(i + 1) === 'prochain' || at(i + 1) === 'prochaine';
    // « le lundi » sans date = chaque lundi (décision du 2026-12-06), comme « toutes les semaines le lundi »
    const isRec = wk.plural || before === 'chaque' || (before === 'les' && before2 === 'tous') || before === 'les'
      || ((before === 'le' || weeklyHint) && !nextIsProchain);
    if (isRec) {
      recurringDays.push(wk.wd);
      use(i);
      if (before === 'les' || before === 'chaque' || before === 'le') use(i - 1);
      if (before === 'les' && before2 === 'tous') use(i - 2);
      if (before === 'et' && recurringDays.length > 1) use(i - 1);
      continue;
    }
    // jour seul : un seul événement, le prochain (aujourd'hui inclus) ; « lundi prochain » : strictement après
    const next = at(i + 1) === 'prochain' || at(i + 1) === 'prochaine';
    let delta = (wk.wd - mondayIdx(today) + 7) % 7;
    if (next && delta === 0) delta = 7;
    use(i);
    if (next) use(i + 1);
    if (before === 'ce') use(i - 1);
    // « décale le foot au jeudi » : on garde aussi le jour visé
    dateSpecs.push({ type: 'single', date: fmtDate(addDays(today, delta)), weekday: wk.wd, pos: i });
  }
  // « les lundis et jeudis » : « et » entre deux jours récurrents
  if (recurringDays.length) {
    toks.forEach((t, i) => { if (!t.used && t.n === 'et' && toks[i - 1]?.used && weekdayOf(toks[i + 1]?.n)?.plural) t.used = true; });
  }

  // 2c. dates relatives
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    if (!w) continue;
    if (w === "aujourd'hui" || w === 'aujourdhui' || w === 'auj' || w === 'ajd') { use(i); dateSpecs.push({ type: 'single', date: todayStr }); continue; }
    if (w === 'demain') { use(i); dateSpecs.push({ type: 'single', date: fmtDate(addDays(today, 1)) }); continue; }
    if (w === 'apres-demain' || (w === 'apres' && at(i + 1) === 'demain')) {
      use(i); if (w === 'apres') use(i + 1);
      dateSpecs.push({ type: 'single', date: fmtDate(addDays(today, 2)) }); continue;
    }
    if (['week-end', 'weekend', 'we', 'w-e'].includes(w)) {
      const wd = mondayIdx(today);
      if (at(i + 1) === 'prochain') {
        // le samedi + dimanche qui suivent (strictement après aujourd'hui)
        const sat = addDays(today, ((5 - wd + 7) % 7) || 7);
        use(i, i + 1); if (at(i - 1) === 'le') use(i - 1);
        dateSpecs.push({ type: 'range', start: fmtDate(sat), end: fmtDate(addDays(sat, 1)), pos: i }); continue;
      }
      if (at(i - 1) === 'ce') {
        const sat = wd === 6 ? today : addDays(today, (5 - wd + 7) % 7);
        use(i, i - 1);
        dateSpecs.push({ type: 'range', start: fmtDate(sat), end: fmtDate(wd === 6 ? today : addDays(sat, 1)), pos: i }); continue;
      }
      // « astreinte le week-end » : ce week-end ou tous les week-ends ? (décision : on demande)
      use(i); if (at(i - 1) === 'le') use(i - 1);
      dateSpecs.push({ type: 'ask', message: 'Ce week-end seulement, ou tous les week-ends ?', pos: i }); continue;
    }
    if (w === 'semaine' && (at(i + 1) === 'prochaine')) {
      const mon = addDays(today, 7 - mondayIdx(today));
      use(i, i + 1); if (at(i - 1) === 'la') use(i - 1);
      dateSpecs.push({ type: 'range', start: fmtDate(mon), end: fmtDate(addDays(mon, 6)) }); continue;
    }
    if (w === 'dans') {
      const nRaw = at(i + 1);
      const n = nRaw && (/^\d+$/.test(nRaw) ? +nRaw : NUMBER_WORDS[nRaw]);
      const unit = at(i + 2);
      if (n && unit) {
        let d = null;
        if (/^jours?$/.test(unit)) d = addDays(today, n === 15 ? 14 : n);   // « dans quinze jours » = 2 semaines
        else if (/^semaines?$/.test(unit)) d = addDays(today, 7 * n);
        else if (unit === 'mois') { d = new Date(today); d.setMonth(d.getMonth() + n); }
        if (d) { use(i, i + 1, i + 2); dateSpecs.push({ type: 'single', date: fmtDate(d) }); continue; }
      }
    }
  }

  // 2e. « à partir du X » (avec durée : « 3 jours à partir du 20/12 »), « jusqu'au X », « dès le X »
  for (let i = 0; i < toks.length; i++) {
    let start = -1, len = 0;
    if (at(i) === 'a' && at(i + 1) === 'partir') { start = i; len = 2; if (['du', 'de', "d'", 'le'].includes(at(i + 2))) len = 3; }
    else if (toks[i] && !toks[i].used && norm(toks[i].raw) === 'des' && toks[i].raw.toLowerCase() === 'dès') { start = i; len = 1; if (at(i + 1) === 'le') len = 2; }
    if (start < 0) continue;
    const d = readDate(start + len, true);
    const wk = !d && weekdayOf(at(start + len));
    if (!d && !(wk && !wk.plural)) continue;
    use(...Array.from({ length: len + (d ? d.len : 1) }, (_, k) => start + k));
    const spec = { type: 'from', pos: start };
    if (d) spec.raw = d; else spec.date = fmtDate(addDays(today, (wk.wd - mondayIdx(today) + 7) % 7));
    // durée juste avant : « (pendant|pour) 3 jours », « 2 semaines »
    const unit = at(start - 1), nTok = at(start - 2);
    const n = nTok && (/^\d+$/.test(nTok) ? +nTok : NUMBER_WORDS[nTok]);
    if (n && unit && /^(jours?|nuits?|semaines?)$/.test(unit)) {
      spec.days = /^semaines?$/.test(unit) ? 7 * n : n;
      use(start - 1, start - 2);
      if (['pendant', 'pour', 'durant'].includes(at(start - 3))) use(start - 3);
    }
    dateSpecs.push(spec);
  }
  for (let i = 0; i < toks.length; i++) {
    if (!["jusqu'au", "jusqu'a", 'jusqua'].includes(at(i))) continue;
    let p = i + 1;
    if (at(p) === 'le') p++;
    const d = readDate(p, true);
    if (!d) continue;
    use(...Array.from({ length: p - i + d.len }, (_, k) => i + k));
    dateSpecs.push({ type: 'until', raw: d, pos: i });
  }

  // 2d. dates simples restantes (« le 07/10 », « 10 août », « 09/10/2027 »)
  for (let i = 0; i < toks.length; i++) {
    const dt = readDate(i);
    if (!dt) continue;
    use(...Array.from({ length: dt.len }, (_, k) => i + k));
    if (at(i - 1) === 'le' || at(i - 1) === 'pour') use(i - 1);
    dateSpecs.push({ type: 'single', raw: dt, pos: i, expectWd: qualifiers[i] });
  }
  // Jours sans mois dans une énumération : « les 28 mai, 4, 10 et 11 juin », « le 12 et le 13 »
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    const m = w && /^(\d{1,2})(er)?$/.exec(w);
    if (!m || +m[1] < 1 || +m[1] > 31) continue;
    const prev = toks[i - 1];
    const prevOk = prev && (['le', 'les', 'et'].includes(prev.n) || qualifiers[i] !== undefined
      || (prev.used && (/^\d/.test(prev.n) || MONTHS[prev.n])));
    if (!prevOk) continue;
    use(i);
    if (prev && !prev.used && (prev.n === 'le' || prev.n === 'les')) prev.used = true;
    // mois : celui de la date explicite suivante, sinon de la précédente, sinon aucun
    const withMonth = dateSpecs.filter(sp => sp.raw && sp.raw.m);
    const nextSp = withMonth.filter(sp => sp.pos > i).sort((a, b) => a.pos - b.pos)[0];
    const prevSp = withMonth.filter(sp => sp.pos < i).sort((a, b) => b.pos - a.pos)[0];
    const ref = nextSp || prevSp;
    dateSpecs.push({ type: 'single', raw: { d: +m[1], m: ref ? ref.raw.m : null, y: ref ? ref.raw.y : null }, pos: i, expectWd: qualifiers[i] });
  }

  // 2f. mois : « en janvier », « de janvier », « tout le mois de janvier » ;
  //     « fin décembre », « début janvier », « mi-janvier » : trop vague → question
  for (let i = 0; i < toks.length; i++) {
    let w = at(i);
    if (!w) continue;
    const mi = /^mi-(.+)$/.exec(w);
    const mon = MONTHS[mi ? mi[1] : w];
    if (!mon || (!mi && w.length <= 3)) continue;
    const prev = at(i - 1), prev2 = at(i - 2);
    const vague = mi ? 'Mi-' : prev === 'fin' || prev2 === 'fin' ? 'Fin' : prev === 'debut' || prev2 === 'debut' ? 'Début' : prev === 'mi' ? 'Mi-' : null;
    const yr = at(i + 1) && /^\d{4}$/.test(at(i + 1)) ? +at(i + 1) : null;
    use(i); if (yr) use(i + 1);
    for (const k of [i - 1, i - 2, i - 3, i - 4]) {
      if (['en', 'de', "d'", 'du', 'mois', 'le', 'tout', 'pendant', 'durant', 'fin', 'debut', 'mi'].includes(at(k))) use(k); else break;
    }
    if (vague) {
      dateSpecs.push({ type: 'ask', message: `${vague}${vague === 'Mi-' ? '' : ' '}${MONTH_NAMES[mon - 1]} : quelles dates exactement ?`, pos: i });
      continue;
    }
    dateSpecs.push({ type: 'month', m: mon, y: yr, pos: i });
  }
  // « inscription le » : un « le » final sans date
  if (at(toks.length - 1) === 'le') use(toks.length - 1);

  // --- 3. couleur ---
  const colors = [];
  for (let i = 0; i < toks.length; i++) {
    let w = at(i);
    if (!w) continue;
    // code couleur « #8E44AD »
    if (/^#[0-9a-f]{6}$/.test(w)) {
      use(i); if (at(i - 1) === 'en') use(i - 1);
      colors.push({ name: toks[i].raw.toUpperCase(), shade: null, target: 'pill', hex: toks[i].raw.toUpperCase() });
      continue;
    }
    let base = COLORS[w] ? w : COLOR_FORMS[w] || (w.endsWith('s') && (COLORS[w.slice(0, -1)] ? w.slice(0, -1) : COLOR_FORMS[w.slice(0, -1)])) || null;
    if (!base || !COLORS[base]) continue;
    // « or » est un mot courant : seulement après « en »
    if (base === 'or' && at(i - 1) !== 'en') continue;
    let hex = COLORS[base], len = 1;
    const comp = at(i + 1) && COMPOUND[`${base} ${at(i + 1)}`];
    if (comp) { hex = comp; len = 2; }
    let shade = null;
    const after = at(i + len);
    if (after && SHADES[after]) { shade = SHADES[after]; len++; }
    if (at(i + len) && VIVID.includes(at(i + len))) len++;   // « rouge vif » = rouge
    use(...Array.from({ length: len }, (_, k) => i + k));
    // « pastille verte », « badge rouge » : pastille (cible par défaut)
    for (const k of [i - 1, i - 2]) if (['pastille', 'pastilles', 'badge'].includes(at(k))) use(k);
    // cible : « fond », « en fond », « fond de case », « cases vertes »
    let target = 'pill';
    for (let k = Math.max(0, i - 4); k <= Math.min(toks.length - 1, i + len + 2); k++) {
      if (!toks[k].used && ['fond', 'case', 'cases'].includes(toks[k].n)) { target = 'cell'; toks[k].used = true; }
    }
    if (target === 'cell') toks.forEach((t, k) => { if (!t.used && t.n === 'de' && ['fond', 'case'].includes(toks[k - 1]?.n) ) t.used = true; });
    if (at(i - 1) === 'en') use(i - 1);
    colors.push({ name: comp ? `${base} ${toks[i + 1].n}` : base, shade, target, hex: colorHex(hex, shade, target) });
  }
  if (colors.length > 1) {
    const targets = new Set(colors.map(c => c.target));
    if (targets.size < colors.length) intent.aiReason = 'deux couleurs';
  }
  // garde la pastille comme couleur principale, le fond en complément
  intent.color = colors.find(c => c.target === 'pill') || colors[0] || null;
  intent.cellColor = colors.length > 1 ? colors.find(c => c.target === 'cell') : null;

  // --- 4. verbes d'action ---
  let verb = null;
  // « le foot passe au jeudi » : déplacement
  for (let i = 0; i < toks.length; i++) {
    if (['passe', 'passer', 'bascule'].includes(at(i)) && ['au', 'a', 'le'].includes(at(i + 1)) && weekdayOf(toks[i + 2]?.n)) { verb = 'move'; use(i, i + 1); }
  }
  // fin d'une règle : « se termine », « finit », « s'arrête », « arrête le foot », « prend fin »
  for (let i = 0; i < toks.length; i++) {
    if (END_VERBS.includes(at(i)) || (at(i) === 'prend' && at(i + 1) === 'fin')) {
      verb = verb && verb !== 'end' ? 'conflict' : 'end';
      use(i); if (at(i) === null && toks[i + 1]?.n === 'fin') use(i + 1);
      if (['se', "s'"].includes(at(i - 1))) use(i - 1);
    }
  }
  for (let i = 0; i < toks.length; i++) {
    const w = at(i);
    if (!w) continue;
    const base = w.replace(/-moi$/, '');
    if (REMOVE_VERBS.includes(base)) verb = verb && verb !== 'remove' ? 'conflict' : 'remove';
    else if (MOVE_VERBS.includes(base)) verb = verb && verb !== 'move' ? 'conflict' : 'move';
    else if (RENAME_VERBS.includes(base)) verb = 'rename';
    else if (CHANGE_VERBS.includes(base)) { if (!verb) verb = 'change'; else if (verb === 'move') { /* « passe au jeudi » */ } }
    else if (ADD_VERBS.includes(base)) { if (!verb) verb = 'add'; }
    else continue;
    use(i);
  }
  // Négations : « pas de foot le 23/10 », « plus de foot », « pas foot », « j'ai plus foot »,
  // « je n'ai pas foot » → retirer cette occurrence. « pas si », « plus tard » ne comptent pas.
  for (let i = 0; i < toks.length; i++) {
    if (at(i) !== 'pas' && at(i) !== 'plus') continue;
    const nx = at(i + 1);
    if (!nx || NOT_NEGATION.includes(nx) || /^\d/.test(nx)) continue;
    verb = verb && verb !== 'remove' && verb !== 'end' ? 'conflict' : (verb || 'remove');
    use(i); if (nx === 'de' || nx === "d'") use(i + 1);
    intent._negation = true;
  }
  // « au lieu de / du X » : X est ce qu'on remplace (déplacement)
  let insteadAt = -1;
  for (let i = 0; i < toks.length; i++) {
    if (at(i) === 'lieu' && at(i - 1) === 'au') {
      insteadAt = i; use(i, i - 1); if (['de', 'du', "d'"].includes(at(i + 1))) use(i + 1);
      verb = 'move';
    }
  }
  if (verb === 'conflict') intent.aiReason = 'actions contradictoires';

  // --- 5. vacances, « X en vacances », moi ---
  let vacationIdx = -1, enVacances = false;
  for (let i = 0; i < toks.length; i++) {
    if (at(i) === 'repos' && (at(i + 1) === 'post-garde' || (['de', 'post'].includes(at(i + 1)) && ['garde', 'securite'].includes(at(i + 2))))) continue;
    if (at(i) && VACATION_WORDS.includes(at(i))) {
      vacationIdx = i; use(i);
      if (at(i - 1) === 'en') { use(i - 1); enVacances = true; }   // « X en vacances »
    }
  }
  // « vas » (3 lettres) jamais corrigé seul ; mais « retire les vas … du X au Y » : contexte = vacances
  let hasMoi = toks.some(t => t.n === 'moi' || /-moi$/.test(t.n));
  if (vacationIdx >= 0) {
    for (let i = 0; i < toks.length; i++) {
      if (PERSONAL_VERBS.includes(at(i))) { use(i); hasMoi = true; if (['je', "j'"].includes(at(i - 1))) use(i - 1); }
    }
  }

  // --- 6. libellé : ce qui reste, sans les mots de remplissage ---
  const segments = [];
  let cur = [];
  for (const t of toks) {
    if (t.used) { if (cur.length) segments.push(cur); cur = []; continue; }
    cur.push(t);
  }
  if (cur.length) segments.push(cur);
  const words = [];
  for (let seg of segments) {
    seg = seg.filter(t => !ALWAYS_DROP.has(t.n) && t.n !== 'moi' && !/-moi$/.test(t.n));
    const filler = t => FILLERS.has(t.n) && !isAcronym(t);   // « cours DES » : le sigle reste
    while (seg.length && filler(seg[0])) seg = seg.slice(1);
    while (seg.length && filler(seg[seg.length - 1])) seg = seg.slice(0, -1);
    words.push(...seg);
  }
  intent.label = words.length ? words.map(t => t.raw).join(' ') : null;
  const leftover = words.map(t => t.n);

  // --- 7. type ---
  if (vacationIdx >= 0) intent.kind = 'vacation';
  const labelN = ` ${leftover.join(' ')} `;
  // mot présent tel quel ou au pluriel (« stages », « réunions », « examens »…)
  const has = (list) => list.some(w => labelN.includes(` ${w} `) || labelN.includes(` ${w}s `) || labelN.includes(` ${w}x `));
  if (intent.kind !== 'vacation' && intent.label) {
    const isWork = has(WORK_WORDS) || words.some(t => t.raw === 'DES');
    const isLeisure = has(LEISURE_WORDS);
    if (REST_AFTER_GARDE.some(w => labelN.includes(w))) {
      // « repos de garde » : neutre
    } else if (GARDE_WORDS.some(w => labelN.includes(` ${w} `))) {
      intent.kind = 'work';
      intent.subkind = 'garde';
    } else if (isWork && !isLeisure) {
      intent.kind = 'work';
      intent.subkind = has(STAGE_WORDS) ? 'stage' : 'regular';
    }
  }
  if (intent.kind === 'vacation' && intent.label && enVacances && !hasMoi) {
    // « Montalvo en vacances » : la personne / catégorie nommée est suspendue
    intent.vacationOf = intent.label;
  }

  // --- 8. mots non gérés qui changent le sens → IA ---
  const aiWord = leftover.find(w => AI_WORDS.has(w));
  if (aiWord) intent.aiReason = `mot « ${aiWord} »`;
  if (/\bsur (deux|2|trois|3)\b/.test(leftover.join(' ')) || toks.some((t, i) => t.n === 'sur' && /^(deux|2|trois|3)$/.test(toks[i + 1]?.n || ''))) intent.aiReason = 'fréquence (un sur deux)';
  if (words.length > 8) intent.aiReason = 'phrase longue';
  const guard = words.find(t => GUARD_WORDS.has(t.n) && !isAcronym(t));
  if (guard && !intent.aiReason) intent.aiReason = `mot non compris « ${guard.raw} »`;

  // --- 9. résolution des dates (années) ---
  // « au lieu de X » : X est ce qu'on déplace, le reste est la destination
  if (insteadAt >= 0) {
    const src = dateSpecs.filter(sp => (sp.pos ?? -1) > insteadAt);
    for (const sp of src) dateSpecs.splice(dateSpecs.indexOf(sp), 1);
    if (src[0] && src[0].weekday !== undefined) intent._moveFrom = { weekday: src[0].weekday };
    else if (src[0]) { const r = resolveDates([src[0]], [], today, false); if (r.date) intent._moveFrom = { date: r.date.date || r.date.start }; }
  }
  // « décale le foot de vendredi à jeudi »
  if (verb === 'move' && weekdayPair) {
    intent._moveFrom = { weekday: weekdayPair[0] };
    intent._moveTo = { weekday: weekdayPair[1] };
    recurringDays.length = 0;
  }
  const resolved = resolveDates(dateSpecs, recurringDays, today, verb === 'remove');
  if (resolved.error) intent.aiReason = resolved.error;
  if (resolved.ask) intent.ask = resolved.ask;
  intent.date = resolved.date;
  intent._from = resolved.from || null;
  intent._candidates = resolved.candidates;
  intent._weekday = dateSpecs.find(s => s.weekday !== undefined)?.weekday;
  if (intent.date && intent.date.type === 'recurring' && intent.date.weekdays.length === 1) intent._weekday ??= intent.date.weekdays[0];

  // --- 10. action ---
  if (verb === 'end') intent.action = 'end';
  else if (verb === 'remove') intent.action = 'remove';
  else if (verb === 'move') { intent.action = 'modify'; intent.change = { type: 'move' }; }
  else if (verb === 'rename') { intent.action = 'modify'; intent.change = { type: 'rename' }; }
  else if (intent.color && !intent.date && (verb === 'change' || leftover.length === 0 || toks.some(t => t.n === 'couleur'))) {
    if (verb === 'change' || toks.some(t => t.n === 'couleur')) { intent.action = 'modify'; intent.change = { type: 'color' }; }
  }
  intent._verb = verb;
  intent._hasMoi = hasMoi;
  return intent;
}

// Années : date sans année = prochaine occurrence (aujourd'hui inclus). Plage : celle dont
// la fin n'est pas encore passée. Pour une suppression, toutes les années proches sont
// proposées (l'événement existant tranchera).
function resolveDates(specsIn, recurringDays, today, isRemove) {
  const todayStr = fmtDate(today);
  const y0 = today.getFullYear();
  const singleOf = (raw, y) => (dateOk(y, raw.m, raw.d) ? ymd(y, raw.m, raw.d) : null);
  const nextSingle = raw => {
    if (raw.y) return { date: singleOf(raw, raw.y), candidates: [singleOf(raw, raw.y)] };
    const cands = [y0, y0 + 1, y0 - 1].map(y => singleOf(raw, y)).filter(Boolean);
    const next = cands.slice(0, 2).find(d => d >= todayStr) || cands[0];
    return { date: next, candidates: cands };
  };
  const rangeOf = (a, b) => {
    const build = y => {
      const ya = a.y || y;
      let yb = b.y || ya;
      if (!b.y && (b.m < a.m || (b.m === a.m && b.d < a.d))) yb = ya + 1;
      const s = dateOk(ya, a.m, a.d) ? ymd(ya, a.m, a.d) : null;
      const e = dateOk(yb, b.m, b.d) ? ymd(yb, b.m, b.d) : null;
      return s && e ? { start: s, end: e } : null;
    };
    if (a.y || b.y) { const r = build(a.y || b.y); return { range: r, candidates: [r] }; }
    const cands = [y0, y0 + 1, y0 - 1].map(build).filter(Boolean);
    const next = cands.slice(0, 2).find(r => r.end >= todayStr) || cands[0];
    return { range: next, candidates: cands };
  };
  // Jour sans mois (« le 12 ») : prochaine occurrence de ce jour du mois, aujourd'hui inclus
  const nextDayOfMonth = d => {
    for (let k = 0; k < 13; k++) {
      const x = new Date(y0, today.getMonth() + k, 1);
      if (dateOk(x.getFullYear(), x.getMonth() + 1, d)) {
        const s = ymd(x.getFullYear(), x.getMonth() + 1, d);
        if (s >= todayStr) return s;
      }
    }
    return null;
  };
  const resolveRaw = raw => (raw.m ? nextSingle(raw).date : nextDayOfMonth(raw.d));
  // « lundi 20/10 » alors que le 20/10 est un mardi : on demande
  let mismatch = null;
  const checkWd = (ds, wd) => {
    if (wd === undefined || !ds || mismatch) return;
    const real = mondayIdx(parseDate(ds));
    if (real !== wd) {
      const d = parseDate(ds);
      mismatch = `Le ${WEEKDAY_NAMES[real]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} n'est pas un ${WEEKDAY_NAMES[wd]} : quelle date voulez-vous ?`;
    }
  };

  const ask = specsIn.find(s => s.type === 'ask');
  if (ask) return { ask: ask.message, date: null };

  // Formes particulières ramenées à des plages
  const fromSp = specsIn.find(s => s.type === 'from');
  const untilSp = specsIn.find(s => s.type === 'until');
  const monthSp = specsIn.find(s => s.type === 'month');
  let fromDate = fromSp ? (fromSp.date || resolveRaw(fromSp.raw)) : null;
  let untilDate = untilSp ? resolveRaw(untilSp.raw) : null;
  if (fromDate && untilDate && untilDate < fromDate) {
    const u = parseDate(untilDate); u.setFullYear(u.getFullYear() + 1); untilDate = fmtDate(u);
  }
  let monthRange = null;
  if (monthSp) {
    const y = monthSp.y || (monthSp.m >= today.getMonth() + 1 ? y0 : y0 + 1);
    monthRange = { start: ymd(y, monthSp.m, 1), end: fmtDate(new Date(y, monthSp.m, 0)) };
  }
  const specs = specsIn.filter(s => !['from', 'until', 'month'].includes(s.type)).map(sp => {
    if (sp.type !== 'week') return sp;
    const d = parseDate(resolveRaw(sp.raw));
    const mon = addDays(d, -mondayIdx(d));
    return { type: 'range', start: fmtDate(mon), end: fmtDate(addDays(mon, 6)), pos: sp.pos };
  });
  if (fromSp && fromSp.days) {
    specs.push({ type: 'range', start: fromDate, end: fmtDate(addDays(parseDate(fromDate), fromSp.days - 1)), pos: fromSp.pos });
    fromDate = null;
  }

  const singles = specs.filter(s => s.type === 'single').sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  const ranges = specs.filter(s => s.type === 'range');
  const rangeItem = sp => {
    if (sp.start) return { type: 'range', start: sp.start, end: sp.end };
    const r = rangeOf(sp.a, sp.b).range;
    if (!r) return null;
    checkWd(r.start, sp.a.expectWd); checkWd(r.end, sp.b.expectWd);
    return { type: 'range', ...r };
  };
  const singleItem = sp => {
    const d = sp.date || resolveRaw(sp.raw);
    checkWd(d, sp.expectWd);
    return d && { type: 'single', date: d };
  };

  if (recurringDays.length) {
    const date = { type: 'recurring', weekdays: [...new Set(recurringDays)].sort() };
    if (ranges[0]) {
      const r = rangeItem(ranges[0]);
      if (r) { date.start = r.start; date.end = r.end; }
    } else if (monthRange) { date.start = monthRange.start; date.end = monthRange.end; }
    else if (fromDate || untilDate) { date.start = fromDate || null; date.end = untilDate || null; }
    if (singles.length) return { error: 'récurrence et date', date };
    return mismatch ? { ask: mismatch, date: null } : { date };
  }
  if (singles.length + ranges.length > 1) {
    const items = [...singles, ...ranges].sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0)).map(sp => (sp.type === 'range' ? rangeItem(sp) : singleItem(sp)));
    if (items.some(x => !x)) return { error: 'date invalide', date: null };
    return mismatch ? { ask: mismatch, date: null } : { date: { type: 'multiple', items } };
  }
  if (ranges[0]) {
    if (ranges[0].start) return { date: { type: 'range', start: ranges[0].start, end: ranges[0].end } };
    const r = rangeOf(ranges[0].a, ranges[0].b);
    if (!r.range) return { error: 'date invalide', date: null };
    checkWd(r.range.start, ranges[0].a.expectWd); checkWd(r.range.end, ranges[0].b.expectWd);
    if (mismatch) return { ask: mismatch, date: null };
    return { date: { type: 'range', ...r.range }, candidates: isRemove ? r.candidates.map(c => ({ type: 'range', ...c })) : null };
  }
  if (singles[0]) {
    const sp = singles[0];
    if (sp.date) { checkWd(sp.date, sp.expectWd); return mismatch ? { ask: mismatch, date: null } : { date: { type: 'single', date: sp.date } }; }
    if (!sp.raw.m) {
      const d = nextDayOfMonth(sp.raw.d);
      checkWd(d, sp.expectWd);
      if (mismatch) return { ask: mismatch, date: null };
      return d ? { date: { type: 'single', date: d } } : { error: 'date invalide', date: null };
    }
    const s = nextSingle(sp.raw);
    if (!s.date) return { error: 'date invalide', date: null };
    checkWd(s.date, sp.expectWd);
    if (mismatch) return { ask: mismatch, date: null };
    return { date: { type: 'single', date: s.date }, candidates: isRemove ? s.candidates.map(d => ({ type: 'single', date: d })) : null };
  }
  if (monthRange) return { date: { type: 'range', ...monthRange } };
  if (untilDate) return { date: { type: 'range', start: fromDate || todayStr, end: untilDate } };
  if (fromDate) return { date: null, from: fromDate };
  return { date: null };
}

// ============================================================
// INTERPRÉTATION : intention + état → actions, ou message
// ============================================================
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);
function frDate(s) {
  const d = parseDate(s);
  return `${WEEKDAY_NAMES[mondayIdx(d)]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
}
export function describeDate(date) {
  if (!date) return '';
  if (date.type === 'single') return frDate(date.date);
  if (date.type === 'range') return `du ${frDate(date.start)} au ${frDate(date.end)}`;
  if (date.type === 'multiple') return date.items.map(describeDate).join(', ').replace(/, ([^,]*)$/, ' et $1');
  const w = date.weekdays.join(',');
  const days = w === '0,1,2,3,4,5,6' ? 'tous les jours' : w === '0,1,2,3,4' ? 'en semaine (du lundi au vendredi)'
    : w === '5,6' ? 'chaque week-end'
    : 'chaque ' + date.weekdays.map(x => WEEKDAY_NAMES[x]).join(', ').replace(/, ([^,]*)$/, ' et $1');
  const bounds = date.start && date.end ? ` du ${frDate(date.start)} au ${frDate(date.end)}`
    : date.start ? ` à partir du ${frDate(date.start)}` : date.end ? ` jusqu'au ${frDate(date.end)}` : '';
  return days + bounds;
}
const colorLabel = c => c ? `${c.target === 'cell' ? 'fond ' : ''}${c.name}${c.shade ? ' ' + ({ fonce: 'foncé' }[c.shade] || c.shade) : ''}` : '';

// « Foot garde sa couleur verte » : nom de la couleur la plus proche, accordé au féminin
const FEMININE = { vert: 'verte', bleu: 'bleue', violet: 'violette', gris: 'grise', blanc: 'blanche', noir: 'noire', dore: 'dorée' };
// Pastels déjà utilisés par l'IA dans les données existantes (ancien prompt)
const KNOWN_PASTELS = {
  '#FFE5E5': 'rouge pastel', '#FFE5C5': 'orange pastel', '#FFD8C7': 'saumon pastel', '#FFD5C5': 'pêche pastel',
  '#FFF9C5': 'jaune pastel', '#FFFFC5': 'citron pastel', '#FFF5D5': 'crème', '#F5F0DC': 'vanille',
  '#D5F5D5': 'vert pastel', '#C5F5D5': 'menthe pastel', '#C5E5D5': "vert d'eau", '#C5F5F5': 'turquoise pastel',
  '#D5E5FF': 'bleu pastel', '#C5DEFF': 'bleu ciel pastel', '#E5DEFF': 'lavande pastel', '#E5D5FF': 'violet pastel',
  '#DCC5FF': 'mauve pastel', '#E5D8F5': 'lilas pastel', '#FFD5E5': 'rose pastel', '#F8D5DC': 'rose poudré',
  '#FFCCDD': 'rose bonbon pastel', '#E5E5EA': 'gris pastel', '#F0E5D0': 'beige pastel',
};
export function colorName(hex) {
  if (!hex) return null;
  if (KNOWN_PASTELS[hex.toUpperCase()]) return KNOWN_PASTELS[hex.toUpperCase()];
  const rgb = h => [0, 2, 4].map(i => parseInt(h.replace('#', '').slice(i, i + 2), 16));
  const [r, g, b] = rgb(hex);
  let best = null, bestD = Infinity;
  for (const [name, h] of Object.entries(COLORS)) {
    if (name === 'magenta' || name === 'dore') continue;
    const [r2, g2, b2] = rgb(h);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bestD) { best = name; bestD = d; }
  }
  // couleur très claire (fond pastel) : on cherche la teinte d'origine
  if (Math.min(r, g, b) > 190 && bestD > 0) {
    for (const [name, h] of Object.entries(COLORS)) {
      if (name === 'blanc') continue;
      const p = rgb(mix(h, 'white', 0.8));
      const d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
      if (d < bestD) { best = name + ' pastel'; bestD = d; }
    }
  }
  const [base, extra] = best.split(' ');
  return (FEMININE[base] || base) + (extra ? ' ' + extra : '');
}
function keepsColor(cat) {
  if (cat.pillColor) return `garde sa couleur ${colorName(cat.pillColor)}`;
  if (cat.cellColor) return `garde sa couleur de fond ${colorName(cat.cellColor)}`;
  return 'garde sa couleur actuelle';
}

function findCategory(state, label) {
  if (!label) return null;
  const n = norm(label).trim();
  const cats = state.categories || [];
  const sing = x => norm(x).trim().split(/\s+/).map(w => w.replace(/(?<=..)[sx]$/, '')).join(' ');
  return cats.find(c => norm(c.name).trim() === n)
    || cats.find(c => norm(c.name).startsWith(n + ' ') || n.startsWith(norm(c.name) + ' '))
    // « stage Goff » = « stages Goff » (singulier / pluriel ; validé M6, 2026-12-21)
    || cats.find(c => sing(c.name) === sing(label))
    || null;
}
const overlaps = (e, start, end) => (e.endDate || e.startDate) >= start && e.startDate <= end;
const itemsOf = date => !date ? [] : date.type === 'multiple' ? date.items : [date];
const startOf = d => d.start || d.date;
const endOf = d => d.end || d.date;
// Le type (catégorie) a-t-il une occurrence sur la période : événement ou règle ?
function occurs(state, ids, start, end) {
  if ((state.events || []).some(e => ids.includes(e.categoryId) && overlaps(e, start, end))) return true;
  const rules = (state.recurringRules || []).filter(r => ids.includes(r.categoryId));
  if (!rules.length) return false;
  return daysBetween(start, end).some(ds => rules.some(r => ruleActiveOn(r, ds) && !(r.exceptions || []).includes(ds)));
}
// Période moins des jours exclus → sous-périodes
function splitRange(start, end, excluded) {
  const out = [];
  let cur = null;
  for (const ds of daysBetween(start, end)) {
    if (excluded(ds)) { if (cur) { out.push(cur); cur = null; } continue; }
    if (!cur) cur = { start: ds, end: ds }; else cur.end = ds;
  }
  if (cur) out.push(cur);
  return out;
}
const sameDays = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Annuler la dernière action (« annule », « oups annule »…) — décision du 2026-12-06
const UNDO_PHRASES = new Set(['annule', 'annuler', 'annule ca', 'annule ça', 'oups annule', 'oups', 'annule la derniere',
  'annule la derniere action', 'annuler la derniere action', 'retour en arriere', 'defais', 'defaire', 'undo',
  'annule ce que je viens de faire', 'non annule', 'annule stp', 'annule svp']);
const QUESTION_RE = /^(qu'|qu |quand\b|combien\b|comment\b|pourquoi\b|quel|est-ce\b|est ce\b|ou est\b|ou sont\b|c'est quand\b|a quelle\b|ai-je\b)/;
// Rythmes que les données ne savent pas encore stocker
const UNSUPPORTED_RE = [
  /\btous les (\d+|deux|trois|quatre|quinze) (jours|semaines|mois)\b/, /\b(un|une) (\S+ )?sur (deux|2|trois|3|quatre|4)\b/,
  /\bsemaines? (paires?|impaires?)\b/, /\b(tous les|chaque) (mois|ans|annees?)\b/, /\bde chaque mois\b/,
  /\btous les \d+ du mois\b/, /\b(une|1) fois par (mois|an)\b/, /\b(mensuel|annuel|bimensuel)/,
];
const UNSUPPORTED_MSG = "Ce rythme n'est pas encore possible (tous les 15 jours, une semaine sur deux, tous les mois, tous les ans). "
  + 'Ajoutez les dates une par une, par exemple « foot le 12/11 et le 26/11 ».';

// Une phrase peut contenir plusieurs consignes : « foot vendredi et tennis mardi ».
// On la coupe seulement si CHAQUE morceau est compris seul (sinon c'est une seule consigne,
// par exemple « garde le 12/11 et le 26/11 »). Les morceaux s'enchaînent sur le même état.
export function interpret(text, state, todayStr) {
  const t = (text || '').trim();
  const nt = norm(t).replace(/[’`]/g, "'").replace(/[!.\s]+$/, '').replace(/\s+/g, ' ');
  if (UNDO_PHRASES.has(nt)) return { status: 'undo', intent: { action: 'undo' }, summary: 'Annulé.' };
  if (/\?\s*$/.test(t) || QUESTION_RE.test(nt)) {
    return { status: 'missing', intent: { action: 'question' }, message: 'Je ne sais pas encore répondre aux questions. Pour ajouter quelque chose, écrivez par exemple « foot vendredi ».' };
  }
  const counting = interpretCounting(t, state);
  if (counting) return counting;
  const absence = interpretAbsence(t, state, todayStr);
  if (absence) return absence;
  const splits = [/\s*[,;]\s*|\s+(?:et|puis)\s+/i, /\s+(?:et|puis)\s+/i, /\s*[,;]\s*/];
  for (const re of splits) {
    const parts = t.split(re).map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    let st = state;
    const results = [];
    for (const part of parts) {
      const r = interpretOne(part, st, todayStr);
      // chaque morceau doit être une vraie consigne : un nom avec des lettres (« 10 » seul n'en est pas une)
      if (r.status !== 'ok' || (!(r.intent.label && /\p{L}/u.test(r.intent.label)) && r.intent.kind !== 'vacation')) break;
      results.push(r);
      st = applyActions(st, r.actions).newState;
    }
    if (results.length === parts.length) {
      return { status: 'ok', intent: { action: 'several', parts: results.map(r => r.intent) },
        actions: results.flatMap(r => r.actions), summary: results.map(r => r.summary).join(' · ') };
    }
  }
  return interpretOne(t, state, todayStr);
}

function interpretOne(text, state, todayStr) {
  const nt = norm(text).replace(/[’`]/g, "'");
  if (UNSUPPORTED_RE.some(re => re.test(nt))) return { status: 'missing', intent: { action: 'unsupported' }, message: UNSUPPORTED_MSG };
  const intent = parsePhrase(text || '', todayStr);
  const out = (status, extra) => ({ status, intent, ...extra });
  if (intent.aiReason) return out('ai', { reason: intent.aiReason });
  if (intent.ask) return out('missing', { message: intent.ask });

  // Note : « note pour le 10 juin : appeler le secrétariat »
  const noteM = /^\s*(?:ajoute\s+(?:une\s+)?)?note\s+(?:pour\s+)?(.+?)\s*:\s*(.+)$/i.exec(text || '');
  if (noteM) {
    const d = parsePhrase(noteM[1], todayStr).date;
    if (d && d.type === 'single') {
      intent.action = 'note';
      return out('ok', { actions: [{ type: 'add_note', date: d.date, text: noteM[2].trim() }], summary: `Note ajoutée : ${frDate(d.date)}` });
    }
  }

  // « sauf » sans rien derrière : on demande
  if (intent.except && intent.except.empty) return out('missing', { message: 'Sauf quand ?' });

  const { color, label, kind } = intent;
  const vacCat = (state.categories || []).find(c => c.kind === 'vacation');

  // ---------- FIN D'UNE RÈGLE : « Montalvo se termine le 30/04 », « arrête le foot »,
  //            « plus de foot à partir du 01/01 » ----------
  const endRule = (cat, endDate) => {
    const rules = (state.recurringRules || []).filter(r => r.categoryId === cat.id);
    if (!rules.length) return out('missing', { message: `« ${cat.name} » n'a pas de jours récurrents à arrêter.` });
    return out('ok', { actions: rules.map(r => ({ type: 'end_rule', ruleId: r.id, endDate })),
      summary: `${capital(cat.name)} s'arrête : dernier jour le ${frDate(endDate)}` });
  };
  const yesterday = fmtDate(addDays(parseDate(todayStr), -1));
  if (intent.action === 'end') {
    const cat = findCategory(state, label);
    if (!label) return out('missing', { message: 'Qu\'est-ce qui s\'arrête ?' });
    if (!cat) return out('missing', { message: `Je ne trouve pas « ${label} ».` });
    if (intent.date && intent.date.type !== 'single') return out('ai', { reason: 'fin de règle avec plage' });
    return endRule(cat, intent.date ? intent.date.date : yesterday);
  }
  if (intent.action === 'remove' && !intent.date && intent._from && intent._negation) {
    const cat = findCategory(state, label);
    if (cat) return endRule(cat, fmtDate(addDays(parseDate(intent._from), -1)));
  }

  // ---------- SUPPRESSION (dont « pas de foot le 23/10 ») ----------
  if (intent.action === 'remove') {
    let target = null, targetKind = null;
    const date = intent.date;
    if (kind === 'vacation') targetKind = 'vacation';
    else {
      target = findCategory(state, label);
      // « retire les vas prévues du … au … » : mot court inconnu + vacances existantes sur la période
      if (!target && label && date && date.type !== 'recurring' && vacCat) {
        const short = norm(label).split(' ').find(w => w.length <= 3 && VACATION_WORDS.some(v => editDistance(w, v, 1) <= 1));
        const cands = intent._candidates || [date];
        const hit = cands.find(c => (state.events || []).some(e => e.categoryId === vacCat.id && overlaps(e, startOf(c), endOf(c))));
        if (short && hit) { targetKind = 'vacation'; intent.kind = 'vacation'; intent.confidence = 'medium'; if (hit !== date) intent.date = hit; }
      }
    }
    if (!target && !targetKind) {
      if (!label) return out('missing', { message: 'Que faut-il retirer ?' });
      return out('ai', { reason: 'cible de suppression inconnue' });
    }
    const ids = targetKind ? (state.categories || []).filter(c => c.kind === targetKind).map(c => c.id) : [target.id];
    const name = targetKind ? 'vacances' : target.name;
    if (!intent.date) {
      if (target) return out('ok', { actions: [{ type: 'delete_category', name: target.name }], summary: `Supprimé : ${target.name} (tout)` });
      return out('missing', { message: 'Quelles dates retirer ?' });
    }
    if (intent.date.type === 'recurring') return out('ai', { reason: 'suppression récurrente' });
    // année : celle où une occurrence existe (événement ou règle)
    let items;
    if (intent.date.type === 'multiple') items = intent.date.items;
    else {
      // Date sans année : on vise la date la plus proche d'aujourd'hui, passée ou future
      // (« retire X le 11/12 » le 21/12 = le 11/12 de cette année ; bug corrigé le 2026-12-21).
      // Une autre année seulement pour retrouver un événement ponctuel existant.
      const cands = intent._candidates || [intent.date];
      const dist = c => Math.abs(parseDate(startOf(c)) - parseDate(todayStr));
      const byDist = [...cands].sort((a, b) => dist(a) - dist(b));
      const nearest = byDist[0];
      const evHit = byDist.find(c => (state.events || []).some(e => ids.includes(e.categoryId) && overlaps(e, startOf(c), endOf(c))));
      items = [occurs(state, ids, startOf(nearest), endOf(nearest)) ? nearest : (evHit || nearest)];
      intent.date = items[0];
    }
    const found = items.filter(it => occurs(state, ids, startOf(it), endOf(it)));
    if (!found.length) {
      const d = items.length === 1 ? describeDate(items[0]) : describeDate(intent.date);
      return out('missing', { message: `Il n'y a pas de ${name} ${d.startsWith('du ') ? d : 'le ' + d} : rien n'a été retiré.` });
    }
    const actions = found.map(it => targetKind
      ? { type: 'remove_range', kind: targetKind, start: startOf(it), end: endOf(it) }
      : { type: 'remove_range', categoryName: target.name, start: startOf(it), end: endOf(it) });
    return out('ok', { actions, summary: `Retiré : ${name}, ${describeDate(found.length === 1 ? found[0] : { type: 'multiple', items: found })}` });
  }

  // ---------- RENOMMER : « renomme foot en football » ----------
  if (intent.action === 'modify' && intent.change.type === 'rename') {
    const m = /renomm\S*\s+(?:le |la |les |l'|l’)?(.+?)\s+(?:en|par|→|->)\s+(.+)$/i.exec(text || '');
    if (!m) return out('missing', { message: 'Écrivez par exemple « renomme foot en football ».' });
    const cat = findCategory(state, m[1].trim());
    if (!cat) return out('missing', { message: `Je ne trouve pas « ${m[1].trim()} ».` });
    const newName = m[2].trim().replace(/[.!]+$/, '');
    return out('ok', { actions: [{ type: 'update_category', name: cat.name, newName }], summary: `Renommé : ${cat.name} → ${newName}` });
  }

  // ---------- MODIFICATION ----------
  if (intent.action === 'modify') {
    const date = intent.date;
    const cat = findCategory(state, label);
    if (!label) return out('missing', { message: 'Quel événement modifier ?' });
    if (!cat) return out('missing', { message: `Je ne trouve pas « ${label} ».` });
    if (intent.change.type === 'color') {
      // Pas de changement de couleur d'un type pour l'instant (idée pour plus tard)
      return out('missing', { message: `Changer une couleur n'est pas encore possible : ${cat.name} ${keepsColor(cat)}.` });
    }
    if (intent.change.type === 'move') {
      const rules = (state.recurringRules || []).filter(r => r.categoryId === cat.id);
      const fromWd = intent._moveFrom && intent._moveFrom.weekday;
      const toWd = intent._moveTo ? intent._moveTo.weekday : intent._weekday;
      // Jour de la règle : « foot jeudi au lieu de vendredi », « décale le foot de vendredi à jeudi »
      if (toWd !== undefined && fromWd !== undefined) {
        const rule = rules.find(r => (r.weekdays || []).includes(fromWd));
        if (!rule) return out('missing', { message: `« ${cat.name} » n'a pas lieu le ${WEEKDAY_NAMES[fromWd]}.` });
        const weekdays = [...new Set(rule.weekdays.map(w => (w === fromWd ? toWd : w)))].sort();
        return out('ok', { actions: [{ type: 'move_rule', ruleId: rule.id, weekdays }], summary: `Déplacé : ${cat.name}, ${WEEKDAY_NAMES[fromWd]} → ${WEEKDAY_NAMES[toWd]}` });
      }
      // Une occurrence : « déplace le foot du 23/10 au 24/10 », « foot le 24/10 au lieu du 23/10 »
      const fromDate = intent._moveFrom && intent._moveFrom.date ? intent._moveFrom.date : (date && date.type === 'range' ? date.start : null);
      const toDate = date && date.type === 'range' && !(intent._moveFrom && intent._moveFrom.date) ? date.end : (date && date.date);
      if (fromDate && toDate) {
        const rule = rules.find(r => ruleActiveOn(r, fromDate) && !(r.exceptions || []).includes(fromDate));
        if (rule) {
          return out('ok', { actions: [{ type: 'add_rule_exceptions', ruleId: rule.id, dates: [fromDate] },
            { type: 'add_event', categoryName: cat.name, label: cat.name, startDate: toDate, endDate: toDate }],
            summary: `Déplacé : ${cat.name} du ${frDate(fromDate)} au ${frDate(toDate)}` });
        }
        const ev = (state.events || []).find(e => e.categoryId === cat.id && overlaps(e, fromDate, fromDate));
        if (ev) return out('ok', { actions: [{ type: 'move_event', eventId: ev.id, date: toDate }], summary: `Déplacé : ${cat.name} du ${frDate(fromDate)} au ${frDate(toDate)}` });
        return out('missing', { message: `Il n'y a pas de ${cat.name} le ${frDate(fromDate)} : rien n'a été déplacé.` });
      }
      // Règles encore en cours ou à venir (une règle arrêtée ne se déplace plus)
      const liveRules = rules.filter(r => !r.endDate || r.endDate >= todayStr);
      const upcomingEvents = (state.events || []).filter(e => e.categoryId === cat.id && (e.endDate || e.startDate) >= todayStr);
      // « décale le foot au jeudi », « le foot passe au jeudi » : règle à un seul jour
      if (toWd !== undefined && liveRules.length === 1) {
        return out('ok', { actions: [{ type: 'move_rule', ruleId: liveRules[0].id, weekdays: [toWd] }], summary: `Déplacé : ${cat.name}, chaque ${WEEKDAY_NAMES[toWd]}` });
      }
      // Plusieurs règles : on ne devine pas laquelle déplacer (validé le 2026-12-21)
      if (toWd !== undefined && liveRules.length > 1) {
        const choix = [...liveRules].sort((a, b) => Math.min(...(a.weekdays || [7])) - Math.min(...(b.weekdays || [7]))).map(r => `celui du ${(r.weekdays || []).map(w => WEEKDAY_NAMES[w]).join(' et ')}`);
        const liste = choix.length === 2 ? choix.join(' ou ') : `${choix.slice(0, -1).join(', ')} ou ${choix[choix.length - 1]}`;
        return out('missing', { message: `Quel ${cat.name} déplacer : ${liste} ?` });
      }
      // Rien à venir : rien à déplacer (validé le 2026-12-21)
      if (liveRules.length === 0 && upcomingEvents.length === 0) {
        return out('missing', { message: `Il n'y a pas de ${cat.name} à déplacer.` });
      }
      if (!date || date.type !== 'single') return out('missing', { message: `Quand déplacer « ${cat.name} » ?` });
      const nextEv = (state.events || []).filter(e => e.categoryId === cat.id && (e.endDate || e.startDate) >= todayStr)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
      if (nextEv) return out('ok', { actions: [{ type: 'move_event', eventId: nextEv.id, date: date.date }], summary: `Déplacé : ${cat.name} au ${frDate(date.date)}` });
      return out('ai', { reason: 'déplacement ambigu' });
    }
    return out('ai', { reason: 'renommage' });
  }

  // ---------- « X en vacances » : exceptions à la règle de X ----------
  if (intent.vacationOf) {
    const date = intent.date;
    const cat = findCategory(state, intent.vacationOf);
    if (!cat) {
      return out('missing', { message: `Je ne connais pas « ${intent.vacationOf} ». S'il s'agit de vos vacances, écrivez « vacances ${date ? describeDate(date) : 'du … au …'} ».` });
    }
    const hasRules = (state.recurringRules || []).some(r => r.categoryId === cat.id);
    if (!hasRules) {
      return out('missing', { message: `« ${cat.name} » n'a pas de jours récurrents à suspendre : rien n'a été retiré. Pour retirer ses événements, écrivez « retire ${cat.name} ${date ? describeDate(date) : 'du … au …'} ».` });
    }
    if (!date) return out('missing', { message: `Quelles dates pour « ${cat.name} » en vacances ?` });
    const actions = itemsOf(date).map(it => ({ type: 'add_exceptions_to_category', categoryName: cat.name, start: startOf(it), end: endOf(it) }));
    return out('ok', { actions, summary: `${cat.name} suspendu ${describeDate(date)}` });
  }

  // ---------- AJOUT ----------
  if (!intent.date && intent._from) {
    return out('missing', { message: `Jusqu'à quand, à partir du ${frDate(intent._from)} ?` });
  }
  let date = intent.date;
  // Fond de case seul (« en fond vert les lundis ») : ni catégorie, ni pastille
  const backgroundOnly = !label && kind !== 'vacation' && color && color.target === 'cell';
  // Libellé optionnel : vacances, ou fond de case
  const labelOptional = kind === 'vacation' || backgroundOnly;
  if (!label && !labelOptional) intent.missing.push('evenement');
  if (!date) intent.missing.push('date');
  if (intent.missing.length) {
    let message;
    if (intent.missing.length === 2) message = 'Quel événement et quelle date ?';
    else if (intent.missing[0] === 'evenement') message = `Quel événement ${describeDate(date)} ?`;
    else message = kind === 'vacation' ? 'Quelles dates pour les vacances ?' : `Quelle date pour « ${label} » ?`;
    return out('missing', { message });
  }

  // Exceptions (« sauf … ») appliquées à la date
  const ex = intent.except;
  let ruleExceptions = [];
  if (ex) {
    if (date.type === 'recurring') {
      const weekdays = date.weekdays.filter(w => !ex.weekdays.includes(w));
      if (!weekdays.length) return out('missing', { message: 'Plus aucun jour ne reste : quels jours garder ?' });
      date = { ...date, weekdays };
      ruleExceptions = ex.dates;
    } else if (date.type === 'range') {
      const parts = splitRange(date.start, date.end, ds => ex.dates.includes(ds) || ex.weekdays.includes((parseDate(ds).getDay() + 6) % 7));
      if (!parts.length) return out('missing', { message: 'Il ne reste aucun jour : quelles dates garder ?' });
      date = parts.length === 1 ? { type: 'range', ...parts[0] } : { type: 'multiple', items: parts.map(p => ({ type: 'range', ...p })) };
    } else {
      return out('ai', { reason: 'exception sur une date simple' });
    }
    intent.date = date;
  }

  if (backgroundOnly) {
    const a = { type: 'add_background', color: color.hex };
    if (date.type === 'recurring') {
      a.weekdays = date.weekdays;
      if (date.start) { a.startDate = date.start; a.endDate = date.end; }
      if (ruleExceptions.length) a.exceptions = ruleExceptions;
      return out('ok', { actions: [a], summary: `Fond ${color.name}${color.shade ? ' ' + color.shade : ''} : ${describeDate(date)}` });
    }
    const actions = itemsOf(date).map(it => ({ type: 'add_background', color: color.hex, startDate: startOf(it), endDate: endOf(it) }));
    return out('ok', { actions, summary: `Fond ${color.name}${color.shade ? ' ' + color.shade : ''} : ${describeDate(date)}` });
  }

  const actions = [];
  let catName;
  // Type existant : il garde sa couleur d'origine ; une couleur donnée ne vaut que pour cet événement
  const existingCat = kind === 'vacation' ? vacCat : findCategory(state, label);
  const own = {};
  if (existingCat) {
    catName = existingCat.name;
    if (color) own[color.target === 'cell' ? 'cellColor' : 'pillColor'] = color.hex;
  } else if (kind === 'vacation') {
    catName = 'vacances';
    const cell = color && color.target === 'cell' ? color.hex : (color ? null : '#FFE5E5');
    const pill = color && color.target === 'pill' ? color.hex : null;
    actions.push({ type: 'create_category', name: catName, pillColor: pill, cellColor: cell, kind: 'vacation', subkind: null });
  } else {
    catName = label;
    const pill = color && color.target === 'pill' ? color.hex : (color ? null : '#007AFF');
    const cell = color && color.target === 'cell' ? color.hex : (intent.cellColor ? intent.cellColor.hex : null);
    actions.push({ type: 'create_category', name: catName, pillColor: pill, cellColor: cell, kind, subkind: intent.subkind });
  }

  // Heure : pas encore de champ dédié dans les données → ajoutée au libellé des événements ponctuels
  const hm = t => t.replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h');   // 09:00 → 9h, 14:30 → 14h30
  const timeTxt = intent.time ? ' ' + hm(intent.time.start) + (intent.time.end ? '-' + hm(intent.time.end) : '') : '';
  const momentTxt = intent.moment ? ` (${intent.moment})` : '';
  const evLabel = (kind === 'vacation' ? (label || 'Vacances') : (label || catName)) + momentTxt + timeTxt;

  if (date.type === 'recurring') {
    // « foot tous les vendredis sauf le 23/10 » alors que la règle existe : on lui ajoute l'exception
    const sameRule = existingCat && ruleExceptions.length && !color && (state.recurringRules || []).find(r =>
      r.categoryId === existingCat.id && sameDays([...(r.weekdays || [])].sort(), date.weekdays) &&
      (r.startDate || null) === (date.start || null) && (r.endDate || null) === (date.end || null));
    if (sameRule) {
      return out('ok', { actions: [{ type: 'add_rule_exceptions', ruleId: sameRule.id, dates: ruleExceptions }],
        summary: `Exception ajoutée : ${catName}, ${ruleExceptions.length === 1 ? 'le ' + frDate(ruleExceptions[0]) : ruleExceptions.length + ' jours'}` });
    }
    const a = { type: 'add_recurring', categoryName: catName, weekdays: date.weekdays };
    if (date.start || date.end) { a.startDate = date.start || null; a.endDate = date.end || null; }
    if (ruleExceptions.length) a.exceptions = ruleExceptions;
    Object.assign(a, own);
    actions.push(a);
  } else {
    for (const it of itemsOf(date)) {
      actions.push({ type: 'add_event', categoryName: catName, label: evLabel, startDate: startOf(it), endDate: endOf(it), ...own });
    }
  }
  const parts = [kind === 'vacation' ? (label ? `vacances (${label})` : 'vacances') : label + momentTxt, describeDate(date)];
  if (intent.time) parts.push(timeTxt.trim());
  if (color) parts.push(existingCat ? `${colorLabel(color)} (cet événement seulement)` : colorLabel(color));
  if (ruleExceptions.length) parts.push(`sauf ${ruleExceptions.length === 1 ? 'le ' + frDate(ruleExceptions[0]) : ruleExceptions.length + ' jours'}`);
  return out('ok', { actions, summary: `Ajouté : ${parts.join(', ')}` });
}

// ------------------------------------------------------------
// Réparation des données (2026-12-21) : avant la prise en compte du pluriel, une catégorie
// comme « stages Goff » était créée en loisir (neutral) et n'était jamais comptée.
// On ne touche qu'à ce cas précis : catégorie neutre dont le nom contient un mot du travail
// AU PLURIEL (et aucun mot de loisir, de garde ou de vacances). Rien d'autre ne change.
export function repairPluralWorkKinds(categories) {
  if (!Array.isArray(categories)) return { categories, repaired: [] };
  const repaired = [];
  const out = categories.map(c => {
    if (!c || !c.name) return c;
    if (c.kind === 'work' && c.subkind === 'regular') {
      // G4 : réunions, formations, cours… ne sont plus du travail → non comptés, sauf si le nom
      // contient aussi un vrai mot du travail
      const n2 = ` ${norm(c.name).replace(/[^a-z0-9-]+/g, ' ').trim()} `;
      const anyW = list => list.some(w => n2.includes(` ${w} `) || n2.includes(` ${w}s `) || n2.includes(` ${w}x `));
      if (anyW(NOT_WORK_ANYMORE) && !anyW(WORK_WORDS) && !/\bDES\b/.test(c.name)) {
        repaired.push(c.name);
        return { ...c, kind: 'neutral', subkind: null };
      }
      return c;
    }
    if (c.kind !== 'neutral') return c;
    const n = ` ${norm(c.name).replace(/[^a-z0-9-]+/g, ' ').trim()} `;
    const plural = list => list.some(w => n.includes(` ${w}s `) || n.includes(` ${w}x `));
    const any = list => list.some(w => n.includes(` ${w} `) || n.includes(` ${w}s `) || n.includes(` ${w}x `));
    // G4 (2026-12-21) : uniquement les stages au pluriel (« stages Goff »)
    if (!plural(STAGE_WORDS) || any(LEISURE_WORDS) || any(GARDE_WORDS) || any(VACATION_WORDS)) return c;
    repaired.push(c.name);
    return { ...c, kind: 'work', subkind: 'stage' };
  });
  return { categories: out, repaired };
}

// ------------------------------------------------------------
// ABSENCE D'UNE PERSONNE / D'UN STAGE (tests M1–M5 validés le 2026-12-21)
// « Goff (est|sera) en vacances du … », « mon maître de stage est en vacances du … »,
// « Goff absent du … » : les jours de la catégorie sautent (exceptions sur sa règle),
// ce ne sont PAS les vacances de l'utilisateur. On réécrit en « <catégorie> en vacances … ».
const ABSENCE_RE = /^(.*?)\s+(?:(?:est|sera|seront|sont|serait|etait)\s+)?(?:en\s+(?:vacances|vacance|vacs|vac|conges|conge|cp|repos)|absente?s?)(?:\s+(.*))?$/;
const SELF_SUBJECTS = new Set(['je', "j'", 'moi', 'on', 'nous', 'tu', 'il', 'elle', 'ils', 'elles', 'vous']);
function interpretAbsence(text, state, todayStr) {
  const n = norm(text).replace(/[’`]/g, "'").replace(/[!.\s]+$/, '').replace(/\s+/g, ' ').trim();
  const m = ABSENCE_RE.exec(n);
  if (!m) return null;
  let subject = m[1].trim();
  const rest = (m[2] || '').trim();
  // « je suis en vacances », « mets-moi en vacances » : ce sont les vacances de l'utilisateur
  if (subject.split(/\s+/).some(w => SELF_SUBJECTS.has(w) || /^j'/.test(w) || /-moi$/.test(w))) return null;
  subject = subject.replace(/^(?:mets|met|ajoute|note|indique)\s+/, '');
  subject = subject.replace(/^(?:et\s+)?(?:(?:mon|ma|mes|le|la|les)\s+|l')/, '').trim();
  const supervisor = /\bmaitre(?:sse)?s? de stage\b/.test(subject);
  subject = subject.replace(/\bmaitre(?:sse)?s? de stage\b/, '').trim().replace(/^(?:mon|ma|le|la)\s+/, '').trim();
  if (!supervisor && (!subject || SELF_SUBJECTS.has(subject) || VACATION_WORDS.includes(subject))) return null;
  // Dates : on les lit comme pour « vacances <dates> »
  const probe = interpretOne(`vacances ${rest}`, { categories: [], recurringRules: [], events: [], dayNotes: [], settings: {} }, todayStr);
  const date = probe.intent && probe.intent.date;
  const asIntent = { action: 'add', kind: 'vacation' };
  const cats = state.categories || [];
  let cat = null;
  if (subject) {
    cat = findCategory(state, subject);
    if (!cat) {
      const re = new RegExp(`(^| )${subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`);
      const hits = cats.filter(c => c.kind !== 'vacation' && re.test(norm(c.name)));
      if (hits.length > 1) return { status: 'missing', intent: asIntent, message: `Lequel : ${hits.map(c => c.name).join(' ou ')} ?` };
      cat = hits[0] || null;
    }
    if (!cat) {
      const shown = (m[1].trim().replace(/^(?:(?:mon|ma|le|la)\s+|l')/, '').replace(/\bmaitre(?:sse)?s? de stage\s*/, '').trim()) || subject;
      const orig = text.match(new RegExp(shown.split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'i'));
      return { status: 'missing', intent: asIntent, message: `Je ne connais pas « ${orig ? orig[0] : shown} ». S'il s'agit de vos vacances, écrivez « vacances ${date ? describeDate(date) : 'du … au …'} ».` };
    }
  } else {
    // « mon maître de stage est en vacances » sans nom : le stage qui a lieu sur ces dates
    if (!date) return { status: 'missing', intent: asIntent, message: 'Quelles dates pour les vacances de votre maître de stage ?' };
    const stages = cats.filter(c => c.kind === 'work' && c.subkind === 'stage');
    const active = stages.filter(c => itemsOf(date).some(it => occurs(state, [c.id], startOf(it), endOf(it))));
    if (active.length === 0) return { status: 'missing', intent: asIntent, message: `Il n'y a pas de stage ${describeDate(date)}.` };
    if (active.length > 1) return { status: 'missing', intent: asIntent, message: `Quel stage : ${active.map(c => c.name).join(' ou ')} ?` };
    cat = active[0];
  }
  return interpretOne(`${cat.name} en vacances ${rest}`.trim(), state, todayStr);
}

// ------------------------------------------------------------
// CHANGER LE DÉCOMPTE D'UNE CATÉGORIE (G3, validé le 2026-12-21)
// « GRIF ne compte pas » → non compté ; « GRIF est un stage » → stage ;
// « GRIF compte comme travail » → travail. Jours, couleur et événements inchangés.
const COUNT_PATTERNS = [
  [/^(.+?)\s+(?:ne\s+compte(?:nt)?\s+(?:pas|plus)|n'est\s+ni\s+un\s+stage\s+ni\s+du\s+travail|ne\s+sont\s+ni\s+des\s+stages\s+ni\s+du\s+travail|n'est\s+pas\s+(?:un\s+stage|du\s+travail)|ne\s+sont\s+pas\s+(?:des\s+stages|du\s+travail))$/, 'neutral', null],
  [/^(.+?)\s+(?:(?:est|sont)\s+(?:un|des)\s+stages?|compte(?:nt)?\s+comme\s+(?:un\s+|des\s+)?stages?)$/, 'work', 'stage'],
  [/^(.+?)\s+(?:(?:est|sont)\s+du\s+travail|compte(?:nt)?\s+comme\s+(?:du\s+)?travail)$/, 'work', 'regular'],
];
function interpretCounting(text, state) {
  const n = norm(text).replace(/[’`]/g, "'").replace(/[!.\s]+$/, '').replace(/\s+/g, ' ').trim();
  for (const [re, kind, subkind] of COUNT_PATTERNS) {
    const m = re.exec(n);
    if (!m) continue;
    const subject = m[1].replace(/^(?:(?:le|la|les)\s+|l')/, '').trim();
    // même nombre de mots, pris dans la phrase tapée (majuscules et accents d'origine)
    const origWords = text.trim().replace(/^(?:(?:le|la|les)\s+|l['’])/i, '').split(/\s+/);
    const shown = origWords.slice(0, subject.split(' ').length).join(' ');
    const intent = { action: 'modify', change: { type: 'counting', kind, subkind }, label: subject };
    const cat = findCategory(state, subject);
    if (!cat) return { status: 'missing', intent, message: `Je ne connais pas « ${shown} ».` };
    if (cat.kind === 'vacation') return { status: 'missing', intent, message: `« ${cat.name} » est une catégorie de vacances : elle reste comptée en vacances.` };
    const what = kind === 'neutral' ? "n'est plus compté" : subkind === 'stage' ? 'compté en stage' : 'compté en travail';
    return { status: 'ok', intent, actions: [{ type: 'update_category', name: cat.name, kind, subkind }], summary: `${cat.name} : ${what}` };
  }
  return null;
}

