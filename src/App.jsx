import React, { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronDown, Send, Trash2, List, Loader2, RotateCcw, X,
  Settings as SettingsIcon, Sun, Moon, Monitor,
} from 'lucide-react';
import { loadState, saveState, exportState, parseImport, loadJournal, saveJournal, EMPTY_JOURNAL } from './lib/storage.js';
import { pad, fmtDate, parseDate, addDays, mondayIdx } from './lib/dates.js';
import { applyActions } from './lib/actions.js';
import { getPeriodBounds, periodLabel, withYears, isCustomPeriod } from './lib/period.js';
import { interpret, colorName } from './lib/parser.js';
import { recordOpen, recordMonthChange, recordPhrase, getMeasures } from './lib/perf.js';

// ============================================================
// CONSTANTES
// ============================================================
// App réelle (pas une preview de test) : diagnostic de vitesse et journal des phrases IA
// n'y sont pas affichés (le journal continue d'être enregistré sur l'appareil)
const IS_PRODUCTION = typeof location !== 'undefined' && location.hostname === 'planning-v2-1.vercel.app';

const FR_MONTHS = ["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"];
const FR_DAYS_FULL = ["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi","Dimanche"];
const FR_DAYS_SHORT = ["L","M","M","J","V","S","D"];

// ============================================================
// THÈMES
// ============================================================
const THEMES = {
  light: {
    appBg: '#F2F2F7', cardBg: '#FFFFFF',
    cellNormal: '#FFFFFF', cellSaturday: 'rgb(246, 246, 246)', cellSunday: 'rgb(233, 233, 233)',
    cellHoliday: 'rgb(218, 218, 218)', cellOtherMonth: 'rgb(240, 240, 240)',
    headerBg: 'rgb(128, 128, 128)', headerText: '#FFFFFF',
    textPrimary: '#111111', textSecondary: 'rgba(60, 60, 67, 0.6)',
    textDay: 'rgb(80, 80, 80)', textOtherMonth: 'rgb(191, 191, 191)',
    grid: 'rgb(220, 220, 220)', gridLight: 'rgb(238, 238, 238)',
    accent: '#007AFF',
    success: '#E8F5E9', successText: '#1B5E20',
    error: '#FFEBEE', errorText: '#B71C1C',
  },
  dark: {
    appBg: '#000000', cardBg: '#1C1C1E',
    cellNormal: '#1C1C1E', cellSaturday: '#222224', cellSunday: '#28282A',
    cellHoliday: '#2E2E30', cellOtherMonth: '#0E0E10',
    headerBg: '#3A3A3C', headerText: '#FFFFFF',
    textPrimary: '#FFFFFF', textSecondary: 'rgba(235, 235, 245, 0.6)',
    textDay: '#E5E5E7', textOtherMonth: '#48484A',
    grid: '#38383A', gridLight: '#2C2C2E',
    accent: '#0A84FF',
    success: '#1B3D1F', successText: '#A0E0A0',
    error: '#3D1F1F', errorText: '#FFA0A0',
  },
};

// ============================================================
// JOURS FÉRIÉS FRANÇAIS (calcul Pâques)
// ============================================================
function easterDate(year) {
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
function holidaysForYear(year) {
  const e = easterDate(year);
  return {
    [fmtDate(new Date(year, 0, 1))]: "Jour de l'An",
    [fmtDate(addDays(e, 1))]: "Lundi de Pâques",
    [fmtDate(new Date(year, 4, 1))]: "Fête du Travail",
    [fmtDate(new Date(year, 4, 8))]: "Victoire 1945",
    [fmtDate(addDays(e, 39))]: "Ascension",
    [fmtDate(addDays(e, 50))]: "Lundi de Pentecôte",
    [fmtDate(new Date(year, 6, 14))]: "Fête Nationale",
    [fmtDate(new Date(year, 7, 15))]: "Assomption",
    [fmtDate(new Date(year, 10, 1))]: "Toussaint",
    [fmtDate(new Date(year, 10, 11))]: "Armistice",
    [fmtDate(new Date(year, 11, 25))]: "Noël",
  };
}
const HOLIDAY_CACHE = {};
function getHolidays(year) { if (!HOLIDAY_CACHE[year]) HOLIDAY_CACHE[year] = holidaysForYear(year); return HOLIDAY_CACHE[year]; }
function getHolidayName(d) { return getHolidays(d.getFullYear())[fmtDate(d)] || null; }
function isHoliday(d) { return getHolidayName(d) !== null; }

// ============================================================
// HELPERS DATE
// ============================================================

function getMonthWeeks(year, month) {
  const lastDay = new Date(year, month, 0).getDate();
  const first = new Date(year, month - 1, 1);
  const last  = new Date(year, month - 1, lastDay);
  const startOffset = mondayIdx(first);
  const endOffset   = 6 - mondayIdx(last);
  const totalDays = lastDay + startOffset + endOffset;
  const nWeeks = totalDays / 7;
  const weeks = [];
  const cur = new Date(year, month - 1, 1 - startOffset);
  for (let w = 0; w < nWeeks; w++) {
    const week = [];
    for (let i = 0; i < 7; i++) { week.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
    weeks.push(week);
  }
  return weeks;
}
function fmtFr(s) { if (!s) return ''; const [, m, d] = s.split('-'); return `${d}/${m}`; }
function fmtFrLong(s) {
  const d = parseDate(s);
  return `${FR_DAYS_FULL[mondayIdx(d)]} ${d.getDate()} ${FR_MONTHS[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
}

// ============================================================
// ÉTAT INITIAL
// ============================================================
const DEFAULT_STATE = {
  categories: [],
  recurringRules: [],
  events: [],
  dayNotes: [],
  backgrounds: [],          // fonds de case (« en fond vert les lundis ») : ni catégorie, ni pastille
  settings: {
    vacationPeriod: 'civil',  // 'civil' | 'university' | { startMonth, startDay, endMonth, endDay }
    theme: 'auto',
  },
};

// ============================================================
// HOOKS
// ============================================================
// Valeurs lues dès le premier rendu : sinon l'app dessine d'abord la version
// ordinateur (ou le thème clair), puis tout redessine une fraction de seconde après.
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 640);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return isMobile;
}

function useTheme(preferred) {
  const [systemDark, setSystemDark] = useState(() =>
    !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const upd = () => setSystemDark(mq.matches);
    mq.addEventListener('change', upd);
    return () => mq.removeEventListener('change', upd);
  }, []);
  const isDark = preferred === 'dark' || (preferred === 'auto' && systemDark);
  useEffect(() => { document.body.classList.toggle('dark', isDark); }, [isDark]);
  return isDark ? THEMES.dark : THEMES.light;
}

function useSwipe(onLeft, onRight) {
  const startX = useRef(null), startY = useRef(null);
  const onTouchStart = useCallback((e) => {
    startX.current = e.touches[0].clientX;
    startY.current = e.touches[0].clientY;
  }, []);
  const onTouchEnd = useCallback((e) => {
    if (startX.current === null) return;
    const dx = e.changedTouches[0].clientX - startX.current;
    const dy = e.changedTouches[0].clientY - startY.current;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) onLeft(); else onRight();
    }
    startX.current = null; startY.current = null;
  }, [onLeft, onRight]);
  return { onTouchStart, onTouchEnd };
}

// ============================================================
// LOGIQUE CALENDRIER (centrale)
// ============================================================
function buildCatMap(state) { return new Map(state.categories.map(c => [c.id, c])); }

function getDayContent(date, currentMonth, state, catById = buildCatMap(state)) {
  const dateStr = fmtDate(date);
  const inMonth = date.getMonth() + 1 === currentMonth;
  const wd = mondayIdx(date);
  const isSat = wd === 5, isSun = wd === 6;
  const holiday = getHolidayName(date);

  // Événements ponctuels actifs
  const matchingEvents = state.events.filter(e =>
    dateStr >= e.startDate && dateStr <= (e.endDate || e.startDate)
  );

  // Règles récurrentes actives
  const matchingRules = state.recurringRules.filter(r => {
    if (r.startDate && dateStr < r.startDate) return false;
    if (r.endDate && dateStr > r.endDate) return false;
    if (r.weekdays && !r.weekdays.includes(wd)) return false;
    if (r.exceptions && r.exceptions.includes(dateStr)) return false;
    const cat = catById.get(r.categoryId);
    // Si catégorie "work" et c'est un férié → masquer (sauf override ponctuel)
    // (sauf gardes / astreintes : il y a des gardes les jours fériés)
    if (cat && cat.kind === 'work' && cat.subkind !== 'garde' && holiday) {
      const hasOverride = matchingEvents.some(e => e.categoryId === r.categoryId);
      if (!hasOverride) return false;
    }
    return true;
  });

  // Catégories actives ce jour
  let activeCategories = [];
  const seen = new Set();
  for (const e of matchingEvents) {
    const cat = catById.get(e.categoryId);
    if (cat && !seen.has(cat.id)) {
      seen.add(cat.id);
      activeCategories.push({ category: cat, source: 'event', event: e });
    }
  }
  for (const r of matchingRules) {
    const cat = catById.get(r.categoryId);
    if (cat && !seen.has(cat.id)) {
      seen.add(cat.id);
      activeCategories.push({ category: cat, source: 'rule', rule: r });
    }
  }

  // RÈGLE V2.1 : si une catégorie "vacation" est active ce jour,
  // on masque les catégories "work" (stages + regular) — sauf gardes / astreintes,
  // que les vacances ne suppriment pas
  const hasVacation = activeCategories.some(ac => ac.category.kind === 'vacation');
  if (hasVacation) {
    activeCategories = activeCategories.filter(ac => ac.category.kind !== 'work' || ac.category.subkind === 'garde');
  }
  // Couleur effective : celle propre à l'événement ou à la règle, sinon celle du type
  for (const ac of activeCategories) {
    const own = ac.event || ac.rule || {};
    ac.pill = own.pillColor || ac.category.pillColor || null;
    ac.cell = own.cellColor || ac.category.cellColor || null;
  }

  // RÈGLE V2.1.1 : les jours hors du mois courant n'affichent aucune catégorie
  // (pour ne pas polluer les cases grisées des semaines débordantes)
  if (!inMonth) {
    activeCategories = [];
  }

  const note = state.dayNotes.find(n => n.date === dateStr) || null;
  // Fond de case demandé (« en fond vert les lundis »)
  const bg = inMonth ? (state.backgrounds || []).find(b =>
    (!b.weekdays || b.weekdays.includes(wd)) &&
    (!b.startDate || dateStr >= b.startDate) && (!b.endDate || dateStr <= b.endDate) &&
    !(b.exceptions || []).includes(dateStr)) : null;
  return { dateStr, inMonth, wd, isSat, isSun, holiday, activeCategories, note, background: bg ? bg.color : null };
}

function resolveCellBackground(c, theme) {
  if (!c.inMonth) return theme.cellOtherMonth;
  if (c.holiday) return theme.cellHoliday;
  // Vacances : seuls les jours décomptés sont colorés (pas les samedis / dimanches ; les fériés
  // gardent déjà leur couleur de férié) — décision du 2026-12-21
  const withCell = c.activeCategories.find(ac => ac.cell && !(ac.category.kind === 'vacation' && (c.isSat || c.isSun)));
  if (withCell) return withCell.cell;
  if (c.background) return c.background;
  if (c.isSun) return theme.cellSunday;
  if (c.isSat) return theme.cellSaturday;
  return theme.cellNormal;
}

// ============================================================
// CELLULES
// ============================================================
function DesktopDayCell({ date, c, theme, onTap }) {
  const bg = resolveCellBackground(c, theme);
  const pills = c.activeCategories.filter(ac => ac.pill);
  const vacationLabel = c.activeCategories.find(ac => ac.category.kind === 'vacation' && ac.source === 'event');
  return (
    <div onClick={onTap} style={{
      background: bg,
      borderRight: `1px solid ${theme.grid}`,
      borderBottom: `1px solid ${theme.grid}`,
      minHeight: 96, padding: '8px 10px',
      display: 'flex', flexDirection: 'column', gap: 4,
      cursor: 'pointer', position: 'relative',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{
          fontSize: c.inMonth ? 20 : 14,
          color: c.inMonth ? theme.textDay : theme.textOtherMonth,
          lineHeight: 1,
        }}>{date.getDate()}</span>
        {c.note && <span style={{ fontSize: 12 }}>📝</span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1 }}>
        {pills.map((ac, i) => {
          const label = ac.event ? ac.event.label : ac.category.name;
          return (
            <span key={i} style={{
              border: `1px solid ${ac.pill}`,
              color: ac.pill,
              borderRadius: 999, padding: '1px 7px',
              fontSize: 10, fontWeight: 700,
              alignSelf: 'flex-start', maxWidth: '100%',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              letterSpacing: 0.2,
            }}>{label}</span>
          );
        })}
      </div>
      {c.inMonth && c.holiday && (
        <div style={{ fontSize: 10, fontStyle: 'italic', color: theme.textSecondary, marginTop: 'auto' }}>{c.holiday}</div>
      )}
      {c.inMonth && vacationLabel && (
        <div style={{ fontSize: 10, fontStyle: 'italic', color: theme.textSecondary, marginTop: 'auto' }}>{vacationLabel.event.label}</div>
      )}
    </div>
  );
}

function MobileDayCell({ date, c, theme, isSelected, onTap }) {
  const bg = resolveCellBackground(c, theme);
  // Vacances sans pastille : rien les samedis, dimanches et fériés (jours non décomptés)
  const offDay = c.isSat || c.isSun || c.holiday;
  const dots = c.activeCategories.filter(ac => !(offDay && ac.category.kind === 'vacation' && !ac.pill))
    .map(ac => ac.pill || ac.cell).filter(Boolean).slice(0, 4);
  return (
    <button onClick={onTap} style={{
      background: bg, border: 'none',
      borderRight: `1px solid ${theme.gridLight}`, borderBottom: `1px solid ${theme.gridLight}`,
      aspectRatio: '1', padding: 0, cursor: 'pointer', position: 'relative',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start',
      paddingTop: 6,
    }}>
      <span style={{
        fontSize: c.inMonth ? 15 : 12, fontWeight: 400,
        width: 26, height: 26, display: 'grid', placeItems: 'center',
        borderRadius: '50%',
        background: isSelected ? theme.accent : 'transparent',
        color: isSelected ? 'white' : (c.inMonth ? theme.textDay : theme.textOtherMonth),
        transition: 'background 0.15s',
      }}>{date.getDate()}</span>
      {dots.length > 0 && (
        <div style={{ display: 'flex', gap: 2.5, marginTop: 3, justifyContent: 'center', flexWrap: 'wrap', maxWidth: '90%' }}>
          {dots.map((color, i) => <span key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: color }} />)}
        </div>
      )}
      {c.note && <span style={{ position: 'absolute', top: 2, right: 4, fontSize: 9 }}>📝</span>}
    </button>
  );
}

// ============================================================
// GRILLE — mémorisée : ne se redessine que si le mois, les données,
// le thème ou le jour sélectionné changent (pas à chaque lettre tapée).
// ============================================================
const MonthGrid = memo(function MonthGrid({ year, month, state, theme, isMobile, selected, setSelected, slideDir }) {
  const days = useMemo(() => {
    const catById = buildCatMap(state);
    return getMonthWeeks(year, month).flat().map(d => ({ d, ds: fmtDate(d), c: getDayContent(d, month, state, catById) }));
  }, [year, month, state]);
  const DaysHeader = isMobile ? FR_DAYS_SHORT : FR_DAYS_FULL;
  return (
    <div key={`${year}-${month}`} className={slideDir > 0 ? 'month-in-right' : slideDir < 0 ? 'month-in-left' : undefined} style={{
      background: theme.cardBg,
      border: isMobile ? 'none' : `1px solid ${theme.grid}`,
      borderRadius: isMobile ? 14 : 0,
      overflow: 'hidden',
      boxShadow: isMobile ? '0 1px 0 rgba(0,0,0,0.04)' : 'none',
    }}>
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)',
        background: isMobile ? 'transparent' : theme.headerBg,
        borderBottom: isMobile ? `1px solid ${theme.grid}` : 'none',
      }}>
        {DaysHeader.map((d, i) => (
          <div key={i} style={{
            color: isMobile ? theme.textSecondary : theme.headerText,
            fontSize: isMobile ? 11 : 12, fontWeight: isMobile ? 600 : 400,
            padding: '8px 0', textAlign: 'center',
            letterSpacing: isMobile ? 0.5 : 0.3,
            textTransform: isMobile ? 'uppercase' : 'none',
          }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
        {days.map(({ d, ds, c }, i) => isMobile ? (
          <MobileDayCell key={i} date={d} c={c} theme={theme}
            isSelected={selected === ds}
            onTap={() => setSelected(ds)} />
        ) : (
          <DesktopDayCell key={i} date={d} c={c} theme={theme}
            onTap={() => setSelected(ds)} />
        ))}
      </div>
    </div>
  );
});

// ============================================================
// DÉTAIL D'UN JOUR
// ============================================================
const DayDetail = memo(function DayDetail({ dateStr, state, theme, isMobile, onClose }) {
  if (!dateStr) return null;
  const date = parseDate(dateStr);
  const c = getDayContent(date, date.getMonth() + 1, state);
  return (
    <div style={{
      background: theme.cardBg, borderRadius: 14, padding: 16,
      boxShadow: '0 1px 0 rgba(0,0,0,0.04)', position: 'relative',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div style={{
          fontSize: 11, fontWeight: 600, letterSpacing: 0.5,
          color: theme.textSecondary, textTransform: 'uppercase',
        }}>{fmtFrLong(dateStr)}</div>
        {isMobile && onClose && (
          <button onClick={onClose} style={{
            background: 'transparent', border: 'none', color: theme.textSecondary, cursor: 'pointer', padding: 0,
          }}><X size={16} /></button>
        )}
      </div>
      {c.holiday && <DetailRow theme={theme} color={theme.textSecondary} label={c.holiday} sub="Jour férié" />}
      {c.activeCategories.map((ac, i) => {
        const subLabel = ac.category.kind === 'work'
          ? (ac.category.subkind === 'stage' ? 'Stage' : 'Travail')
          : ac.category.kind === 'vacation' ? 'Vacances'
          : ac.category.name;
        return (
          <DetailRow
            key={i}
            theme={theme}
            color={ac.pill || ac.cell || theme.accent}
            label={ac.event ? ac.event.label : ac.category.name}
            sub={subLabel}
          />
        );
      })}
      {c.note && <DetailRow theme={theme} color={theme.accent} label={c.note.text} sub="Note" emoji="📝" />}
      {!c.holiday && c.activeCategories.length === 0 && !c.note && (
        <div style={{ color: theme.textSecondary, fontSize: 14, padding: '8px 0' }}>Rien de prévu.</div>
      )}
    </div>
  );
});
function DetailRow({ theme, color, label, sub, emoji }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${theme.gridLight}` }}>
      {emoji ? <span style={{ fontSize: 14, width: 10 }}>{emoji}</span>
              : <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0 }} />}
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 15, color: theme.textPrimary, fontWeight: 500 }}>{label}</div>
        <div style={{ fontSize: 12, color: theme.textSecondary, marginTop: 1 }}>{sub}</div>
      </div>
    </div>
  );
}

// ============================================================
// LISTE COMPLÈTE
// ============================================================
function ListSheet({ state, setState, theme, onClose, isMobile }) {
  const delCategory = (id) => {
    if (!confirm('Supprimer cette catégorie et tout ce qui y est associé ?')) return;
    setState(s => ({ ...s,
      categories: s.categories.filter(c => c.id !== id),
      recurringRules: s.recurringRules.filter(r => r.categoryId !== id),
      events: s.events.filter(e => e.categoryId !== id),
    }));
  };
  const delEvent = (id) => setState(s => ({ ...s, events: s.events.filter(e => e.id !== id) }));
  const delRule = (id) => setState(s => ({ ...s, recurringRules: s.recurringRules.filter(r => r.id !== id) }));
  const delNote = (id) => setState(s => ({ ...s, dayNotes: s.dayNotes.filter(n => n.id !== id) }));
  const delBackground = (id) => setState(s => ({ ...s, backgrounds: (s.backgrounds || []).filter(b => b.id !== id) }));
  const backgrounds = state.backgrounds || [];
  return (
    <Panel theme={theme} isMobile={isMobile} title="Tout afficher" onClose={onClose} width={320}>
    <div style={{ fontSize: 13, color: theme.textPrimary }}>
      <Section title={`Catégories (${state.categories.length})`} theme={theme}>
        {state.categories.length === 0 && <Empty theme={theme} />}
        {state.categories.map(c => {
          const sub = c.kind === 'work' ? (c.subkind === 'stage' ? 'Stage' : 'Travail')
                    : c.kind === 'vacation' ? 'Vacances' : 'Neutre';
          return (
            <ListRow key={c.id} theme={theme}
              dot={c.pillColor || c.cellColor || theme.accent}
              ring={c.cellColor && !c.pillColor ? theme.textSecondary : null}
              label={c.name} sub={sub}
              onDelete={() => delCategory(c.id)} />
          );
        })}
      </Section>
      <Section title={`Règles récurrentes (${state.recurringRules.length})`} theme={theme}>
        {state.recurringRules.length === 0 && <Empty theme={theme} />}
        {state.recurringRules.map(r => {
          const cat = state.categories.find(c => c.id === r.categoryId);
          if (!cat) return null;
          const days = r.weekdays.map(w => FR_DAYS_FULL[w].toLowerCase()).join(', ');
          return (
            <ListRow key={r.id} theme={theme}
              dot={r.pillColor || r.cellColor || cat.pillColor || cat.cellColor || theme.accent}
              label={cat.name}
              sub={`${days}${r.endDate ? ` jusqu'au ${fmtFr(r.endDate)}` : ''}${r.exceptions && r.exceptions.length ? ` · ${r.exceptions.length} exception(s)` : ''}`}
              onDelete={() => delRule(r.id)} />
          );
        })}
      </Section>
      <Section title={`Événements (${state.events.length})`} theme={theme}>
        {state.events.length === 0 && <Empty theme={theme} />}
        {state.events.map(e => {
          const cat = state.categories.find(c => c.id === e.categoryId);
          return (
            <ListRow key={e.id} theme={theme}
              dot={e.pillColor || e.cellColor || (cat ? (cat.pillColor || cat.cellColor || theme.accent) : theme.accent)}
              ring={cat && cat.cellColor && !cat.pillColor ? theme.textSecondary : null}
              label={e.label}
              sub={`${fmtFr(e.startDate)}${e.endDate && e.endDate !== e.startDate ? ` → ${fmtFr(e.endDate)}` : ''}`}
              onDelete={() => delEvent(e.id)} />
          );
        })}
      </Section>
      <Section title={`Notes (${state.dayNotes.length})`} theme={theme}>
        {state.dayNotes.length === 0 && <Empty theme={theme} />}
        {state.dayNotes.map(n => (
          <ListRow key={n.id} theme={theme} dot={theme.accent}
            label={n.text} sub={fmtFr(n.date)}
            onDelete={() => delNote(n.id)} />
        ))}
      </Section>
      <Section title={`Fonds de case (${backgrounds.length})`} theme={theme}>
        {backgrounds.length === 0 && <Empty theme={theme} />}
        {backgrounds.map(b => (
          <ListRow key={b.id} theme={theme} dot={b.color} ring={theme.textSecondary}
            label={`Fond ${colorName(b.color)}`}
            sub={[
              b.weekdays ? 'chaque ' + b.weekdays.map(w => FR_DAYS_FULL[w].toLowerCase()).join(', ') : null,
              b.startDate ? (b.startDate === b.endDate ? `le ${fmtFr(b.startDate)}` : `du ${fmtFr(b.startDate)} au ${fmtFr(b.endDate)}`) : null,
            ].filter(Boolean).join(' · ')}
            onDelete={() => delBackground(b.id)} />
        ))}
      </Section>
    </div>
    </Panel>
  );
}

// ============================================================
// PANNEAU — feuille du bas sur mobile, colonne latérale sur ordinateur.
// L'en-tête (poignée, titre, fermer) est fixe : seul le contenu défile,
// en dessous, sans jamais passer sous le titre du mois.
// ============================================================
function Panel({ theme, isMobile, title, onClose, width, children }) {
  const header = (
    <div style={{ flexShrink: 0, padding: isMobile ? '0 20px 12px' : '20px 20px 12px', borderBottom: `1px solid ${theme.gridLight}` }}>
      {isMobile && (
        <div style={{ display: 'grid', placeItems: 'center', padding: '8px 0 10px' }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: theme.grid }} />
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: 17, fontWeight: 600, margin: 0, color: theme.textPrimary }}>{title}</h3>
        <button onClick={onClose} style={{ background: theme.gridLight, border: 'none', cursor: 'pointer', width: 30, height: 30, borderRadius: 15, display: 'grid', placeItems: 'center', color: theme.textSecondary }}><X size={16} /></button>
      </div>
    </div>
  );
  const body = (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '16px 20px', paddingBottom: isMobile ? 'calc(20px + env(safe-area-inset-bottom, 0px))' : 20 }}>
      {children}
    </div>
  );
  if (isMobile) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'flex-end', background: 'rgba(0,0,0,0.35)' }} onClick={onClose}>
        <div onClick={e => e.stopPropagation()} style={{
          background: theme.cardBg, width: '100%', maxHeight: '85vh',
          display: 'flex', flexDirection: 'column',
          borderTopLeftRadius: 16, borderTopRightRadius: 16,
          overflow: 'hidden', transform: 'translateZ(0)',  // force le découpage aux coins arrondis (Safari iOS)
        }}>
          {header}{body}
        </div>
      </div>
    );
  }
  return (
    <div style={{ width, background: theme.cardBg, borderLeft: `1px solid ${theme.grid}`, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {header}{body}
    </div>
  );
}

function Section({ title, children, theme }) {
  return (
    <section style={{ marginBottom: 22 }}>
      <h4 style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6, color: theme.textSecondary, marginBottom: 8, fontWeight: 600 }}>{title}</h4>
      {children}
    </section>
  );
}
function Empty({ theme }) { return <p style={{ color: theme.textSecondary, fontSize: 13, margin: '6px 0', opacity: 0.6 }}>Aucun</p>; }
function ListRow({ theme, dot, ring, label, sub, onDelete }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${theme.gridLight}` }}>
      <span style={{ width: 10, height: 10, borderRadius: '50%', background: dot, border: ring ? `1px solid ${ring}` : 'none', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, color: theme.textPrimary, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
        <div style={{ fontSize: 12, color: theme.textSecondary, marginTop: 1 }}>{sub}</div>
      </div>
      <button onClick={onDelete} style={{ background: theme.gridLight, border: 'none', cursor: 'pointer', width: 30, height: 30, borderRadius: 15, display: 'grid', placeItems: 'center', color: theme.textSecondary }}><Trash2 size={14} /></button>
    </div>
  );
}

// ============================================================
// RÉGLAGES (avec période vacances customisable)
// ============================================================
function SettingsSheet({ state, setState, theme, onClose, isMobile, counts, journal, setJournal }) {
  const setS = (patch) => setState(s => ({ ...s, settings: { ...s.settings, ...patch } }));
  const isCustom = isCustomPeriod(state.settings.vacationPeriod);
  // Période personnalisée toujours affichée avec ses années (un ancien réglage sans année
  // reçoit celles de la période en cours ; elles ne sont enregistrées qu'à la 1re modification)
  const period = isCustom ? withYears(state.settings.vacationPeriod, new Date()) : state.settings.vacationPeriod;
  const periodInvalid = isCustom && new Date(period.endYear, period.endMonth - 1, period.endDay) < new Date(period.startYear, period.startMonth - 1, period.startDay);

  const setCustomPeriod = (partial) => {
    const cur = isCustom ? period : withYears('civil', new Date());
    setS({ vacationPeriod: { ...cur, ...partial } });
  };

  return (
    <Panel theme={theme} isMobile={isMobile} title="Réglages" onClose={onClose} width={360}>
    <div style={{ fontSize: 14, color: theme.textPrimary }}>

      <Section title="Thème" theme={theme}>
        <SegmentedControl theme={theme} value={state.settings.theme} onChange={v => setS({ theme: v })}
          options={[
            { value: 'auto', label: 'Auto', icon: Monitor },
            { value: 'light', label: 'Clair', icon: Sun },
            { value: 'dark', label: 'Sombre', icon: Moon },
          ]} />
      </Section>

      <Section title="Période de décompte (vacances, stages, travail)" theme={theme}>
        <SegmentedControl theme={theme}
          value={isCustom ? 'custom' : period}
          onChange={v => {
            if (v === 'custom') setCustomPeriod({});
            else setS({ vacationPeriod: v });
          }}
          options={[
            { value: 'civil', label: 'Année civile (1er jan – 31 déc)' },
            { value: 'university', label: 'Année universitaire (nov – oct)' },
            { value: 'custom', label: 'Personnalisée…' },
          ]} />
        {isCustom && (
          <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13 }}>Du</span>
            <DayMonthYearInput theme={theme} day={period.startDay} month={period.startMonth} year={period.startYear}
              onChange={(d,m,y) => setCustomPeriod({ startDay: d, startMonth: m, startYear: y })} />
            <span style={{ fontSize: 13 }}>au</span>
            <DayMonthYearInput theme={theme} day={period.endDay} month={period.endMonth} year={period.endYear}
              onChange={(d,m,y) => setCustomPeriod({ endDay: d, endMonth: m, endYear: y })} />
          </div>
        )}
        {periodInvalid && (
          <div style={{ marginTop: 8, fontSize: 13, color: theme.errorText || '#C00' }}>La fin est avant le début : rien n'est compté.</div>
        )}
        <CountSummary theme={theme} title="Vacances" value={`${counts.vacationTotal} jours`} />
      </Section>

      <Section title={`Décompte des stages (${counts.periodLabel})`} theme={theme}>
        {Object.entries(counts.stages).length === 0
          ? <Empty theme={theme} />
          : (
            <>
              {Object.entries(counts.stages).map(([name, n]) => (
                <CountRow key={name} theme={theme}
                  color={counts.colors[name] || theme.accent}
                  label={name} value={`${n} jours`} />
              ))}
              <CountSummary theme={theme} title="Total" value={`${counts.stagesTotal} jours`} />
            </>
          )}
      </Section>

      <Section title={`Décompte du travail (${counts.periodLabel})`} theme={theme}>
        {Object.entries(counts.work).length === 0
          ? <Empty theme={theme} />
          : (
            <>
              {Object.entries(counts.work).map(([name, n]) => (
                <CountRow key={name} theme={theme}
                  color={counts.colors[name] || theme.accent}
                  label={name} value={`${n} jours`} />
              ))}
              <CountSummary theme={theme} title="Total" value={`${counts.workTotal} jours`} />
            </>
          )}
      </Section>

      {!IS_PRODUCTION && <DiagnosticSection theme={theme} journal={journal} />}

      {!IS_PRODUCTION && <JournalSection theme={theme} journal={journal} setJournal={setJournal} />}

      <Section title="Données" theme={theme}>
        <DataTransfer theme={theme} state={state} setState={setState} />
        <button onClick={() => {
          if (confirm('Effacer TOUTES tes données ?')) { setState(DEFAULT_STATE); onClose(); }
        }} style={{
          background: theme.error, color: theme.errorText, border: 'none', borderRadius: 8,
          padding: '10px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 500,
        }}>Tout effacer</button>
      </Section>
    </div>
    </Panel>
  );
}

function DataTransfer({ theme, state, setState }) {
  const fileRef = useRef(null);
  const [msg, setMsg] = useState(null);
  const btn = { background: theme.gridLight, color: theme.accent, border: 'none', borderRadius: 8, padding: '10px 14px', cursor: 'pointer', fontSize: 14, fontWeight: 500, textAlign: 'left' };

  const doExport = async () => {
    const name = `planning-sauvegarde-${fmtDate(new Date())}.json`;
    const blob = new Blob([exportState(state)], { type: 'application/json' });
    // Sur iPhone : feuille de partage (« Enregistrer dans Fichiers »). Sinon : téléchargement.
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Sauvegarde Planning' });
        setMsg({ ok: true, text: 'Export prêt.' });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;   // partage annulé par l'utilisateur
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg({ ok: true, text: `Fichier « ${name} » téléchargé.` });
  };

  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const { state: next, error } = parseImport(await file.text(), DEFAULT_STATE);
    if (error) { setMsg({ ok: false, text: error }); return; }
    const summary = `${next.categories.length} catégorie(s), ${next.recurringRules.length} règle(s), ${next.events.length} événement(s), ${next.dayNotes.length} note(s)`;
    if (!confirm(`Remplacer toutes les données actuelles par celles du fichier ?\n\n${summary}`)) return;
    setState(next);
    setMsg({ ok: true, text: `Importé : ${summary}.` });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
      <button onClick={doExport} style={btn}>Exporter mes données (fichier JSON)</button>
      <button onClick={() => fileRef.current && fileRef.current.click()} style={btn}>Importer un fichier…</button>
      <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} style={{ display: 'none' }} />
      {msg && (
        <div style={{ fontSize: 13, padding: '8px 12px', borderRadius: 8, background: msg.ok ? theme.success : theme.error, color: msg.ok ? theme.successText : theme.errorText }}>{msg.text}</div>
      )}
    </div>
  );
}

function DiagnosticSection({ theme, journal }) {
  const m = getMeasures();
  const row = (label, value) => <CountRow key={label} theme={theme} color={theme.textSecondary} label={label} value={value} />;
  const st = journal.stats;
  const total = st.parser + st.missing + st.ai;
  const sansIA = st.parser + st.missing;
  return (
    <Section title="Diagnostic de vitesse" theme={theme}>
      {row('Comprises sans IA', total ? `${Math.round(100 * sansIA / total)} % (${sansIA} sur ${total})` : '—')}
      {row('Ouverture de l\'app', m.open === null ? '—' : `${m.open} ms`)}
      {row('Changements de mois', m.month.length ? m.month.map(v => `${v}`).join(' · ') + ' ms' : '—')}
      {m.phrase.length === 0 && row('Phrases envoyées', '—')}
      {m.phrase.map((p, i) => {
        const t = p.timing;
        const parts = p.error ? [p.code === 'overloaded' ? 'échec : service surchargé' : 'échec'] : [
          t && t.model && t.model.replace('gemini-', ''),
          t && t.geminiMs != null && `Gemini ${t.geminiMs} ms`,
          t && t.fallbackStatus && `bascule après ${t.primaryFailMs} ms (erreur ${t.fallbackStatus})`,
          t && t.serverMs != null && `serveur ${t.serverMs} ms`,
          t && t.thoughtsTokens > 0 && `${t.thoughtsTokens} jetons de réflexion`,
          t && t.cold && 'démarrage à froid',
          `affichage ${p.appMs} ms`,
        ].filter(Boolean);
        return (
          <div key={i} style={{ padding: '6px 0', borderBottom: `1px solid ${theme.gridLight}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
              <span>Phrase {i + 1}</span>
              <span style={{ color: theme.textSecondary, fontWeight: 500 }}>{p.networkMs} ms au total</span>
            </div>
            <div style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>{parts.join(' · ')}</div>
          </div>
        );
      })}
      <p style={{ fontSize: 12, color: theme.textSecondary, margin: '8px 0 0' }}>
        Mesures de cette session uniquement, gardées sur l'appareil. Les plus récentes en premier.
      </p>
    </Section>
  );
}

// Liste des phrases passées par l'IA, à copier pour enrichir le parser
function journalText(entries) {
  return entries.map(e => {
    const d = new Date(e.at);
    const when = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const parts = [when, e.text, e.result + (e.model ? ` (${e.model.replace('gemini-', '')})` : '')];
    if (e.why) parts.push(`raison : ${e.why}`);
    if (e.feedback) parts.push(`IA : ${e.feedback}`);
    if (e.actions && e.actions.length) parts.push(`actions : ${JSON.stringify(e.actions)}`);
    return parts.join(' | ');
  }).join('\n');
}

function JournalSection({ theme, journal, setJournal }) {
  const [msg, setMsg] = useState(null);
  const entries = journal.entries;
  const btn = { background: theme.gridLight, color: theme.accent, border: 'none', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 500 };
  const copy = async () => {
    const txt = journalText(entries);
    try { await navigator.clipboard.writeText(txt); setMsg('Liste copiée.'); }
    catch (e) {
      // Repli : sélection d'un champ texte caché
      const ta = document.createElement('textarea');
      ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); setMsg('Liste copiée.'); } catch (e2) { setMsg('Copie impossible.'); }
      ta.remove();
    }
  };
  return (
    <Section title={`Phrases passées par l'IA (${entries.length})`} theme={theme}>
      {entries.length === 0 && <Empty theme={theme} />}
      {entries.slice(0, 30).map((e, i) => (
        <div key={i} style={{ padding: '6px 0', borderBottom: `1px solid ${theme.gridLight}` }}>
          <div style={{ fontSize: 14 }}>{e.text}</div>
          <div style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>
            {e.result}{e.feedback ? ` · ${e.feedback}` : ''}
          </div>
        </div>
      ))}
      {entries.length > 30 && <p style={{ fontSize: 12, color: theme.textSecondary }}>… et {entries.length - 30} de plus (toutes incluses dans la copie).</p>}
      {entries.length > 0 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button onClick={copy} style={btn}>Copier la liste</button>
          <button onClick={() => { if (confirm('Vider le journal ?')) setJournal({ ...EMPTY_JOURNAL, stats: journal.stats }); }} style={{ ...btn, color: theme.errorText }}>Vider</button>
        </div>
      )}
      {msg && <div style={{ fontSize: 13, marginTop: 8, color: theme.successText }}>{msg}</div>}
    </Section>
  );
}

function DayMonthYearInput({ theme, day, month, year, onChange }) {
  const now = new Date().getFullYear();
  const years = [];
  for (let y = Math.min(now - 5, year); y <= Math.max(now + 5, year); y++) years.push(y);
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      <select aria-label="Jour" value={day} onChange={e => onChange(parseInt(e.target.value), month, year)} style={selectStyle(theme)}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{d}</option>)}
      </select>
      <select aria-label="Mois" value={month} onChange={e => onChange(day, parseInt(e.target.value), year)} style={selectStyle(theme)}>
        {FR_MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
      </select>
      <select aria-label="Année" value={year} onChange={e => onChange(day, month, parseInt(e.target.value))} style={selectStyle(theme)}>
        {years.map(y => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );
}
const selectStyle = (theme) => ({
  padding: '6px 8px', fontSize: 13, border: `1px solid ${theme.grid}`,
  borderRadius: 6, background: theme.cardBg, color: theme.textPrimary,
});

function CountRow({ theme, color, label, value }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid ${theme.gridLight}` }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
      <span style={{ flex: 1, fontSize: 14 }}>{label}</span>
      <span style={{ fontSize: 13, color: theme.textSecondary, fontWeight: 500 }}>{value}</span>
    </div>
  );
}
function CountSummary({ theme, title, value }) {
  return (
    <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${theme.gridLight}`, display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 600 }}>
      <span>{title}</span>
      <span style={{ color: theme.accent }}>{value}</span>
    </div>
  );
}

function SegmentedControl({ theme, value, onChange, options }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {options.map(opt => {
        const active = value === opt.value;
        const Icon = opt.icon;
        return (
          <button key={opt.value} onClick={() => onChange(opt.value)} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: active ? theme.accent : theme.gridLight,
            color: active ? 'white' : theme.textPrimary,
            border: 'none', borderRadius: 8, padding: '10px 14px',
            cursor: 'pointer', fontSize: 14, textAlign: 'left',
          }}>
            {Icon && <Icon size={16} />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ============================================================
// COMPTEURS
// ============================================================
function computeCounts(state, refDate) {
  const { start, end } = getPeriodBounds(state.settings.vacationPeriod, refDate);

  // Vacances par mois
  const vacationCats = state.categories.filter(c => c.kind === 'vacation');
  const vacIds = new Set(vacationCats.map(c => c.id));
  const vacByMonth = {};
  let vacationTotal = 0;
  // Samedis, dimanches et jours fériés non comptés (décision du 2026-12-21) ; un jour couvert par deux
  // périodes de vacances n'est compté qu'une fois.
  const vacDays = new Set();
  for (const e of state.events) {
    if (!vacIds.has(e.categoryId)) continue;
    const eStart = parseDate(e.startDate);
    const eEnd = parseDate(e.endDate || e.startDate);
    const it = new Date(Math.max(eStart, start));
    const itEnd = new Date(Math.min(eEnd, end));
    while (it <= itEnd) {
      const ds = fmtDate(it);
      if (mondayIdx(it) < 5 && !isHoliday(it) && !vacDays.has(ds)) {
        vacDays.add(ds);
        const m = it.getMonth();
        vacByMonth[m] = (vacByMonth[m] || 0) + 1;
        vacationTotal++;
      }
      it.setDate(it.getDate() + 1);
    }
  }

  // Travail / stages : même période de décompte que les vacances (réglage unique)
  const wkStart = start;
  const wkEnd = end;
  const stages = {}, work = {}, colors = {};
  const workCats = [];
  for (const c of state.categories) {
    if (c.kind !== 'work') continue;
    if (c.subkind === 'stage') stages[c.name] = 0; else work[c.name] = 0;
    colors[c.name] = c.pillColor || c.cellColor;
    // Pré-tri une seule fois (au lieu de re-filtrer toutes les listes pour chacun des 365 jours)
    workCats.push({
      cat: c,
      rules: state.recurringRules.filter(r => r.categoryId === c.id)
        .map(r => ({ ...r, exceptions: new Set(r.exceptions || []) })),
      events: state.events.filter(e => e.categoryId === c.id),
    });
  }
  const vacEvents = state.events.filter(e => vacIds.has(e.categoryId));
  const it = new Date(wkStart);
  while (it <= wkEnd) {
    const wd = mondayIdx(it);
    const ds = fmtDate(it);
    const hol = isHoliday(it);

    // Si l'utilisateur est en vacances ce jour, on ne compte pas (sauf gardes / astreintes)
    const inVac = vacEvents.some(e => ds >= e.startDate && ds <= (e.endDate || e.startDate));

    {
      for (const { cat, rules, events } of workCats) {
        // Vacances et jours fériés : pas comptés, sauf pour les gardes / astreintes
        if ((hol || inVac) && cat.subkind !== 'garde') continue;
        // 1. Vérifier les règles récurrentes
        let active = false;
        for (const r of rules) {
          if (r.startDate && ds < r.startDate) continue;
          if (r.endDate && ds > r.endDate) continue;
          if (r.weekdays && !r.weekdays.includes(wd)) continue;
          if (r.exceptions.has(ds)) continue;
          active = true; break;
        }
        // 2. Vérifier aussi les événements ponctuels (jours ajoutés un par un)
        if (!active) {
          active = events.some(e => ds >= e.startDate && ds <= (e.endDate || e.startDate));
        }
        if (active) {
          if (cat.subkind === 'stage') stages[cat.name]++;
          else work[cat.name]++;
        }
      }
    }
    it.setDate(it.getDate() + 1);
  }
  const stagesTotal = Object.values(stages).reduce((a,b)=>a+b, 0);
  const workTotal = Object.values(work).reduce((a,b)=>a+b, 0);
  return { vacByMonth, vacationTotal, stages, stagesTotal, work, workTotal, colors, periodStart: start, periodEnd: end,
    periodLabel: periodLabel(state.settings.vacationPeriod, start, end) };
}

// ============================================================
// APPEL API
// ============================================================
async function callAI(instruction, categories) {
  const r = await fetch('/api/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instruction, categories, today: fmtDate(new Date()) }),
  });
  if (!r.ok) {
    let body = null;
    try { body = await r.json(); } catch (e) {}
    const err = new Error((body && body.code) || `http_${r.status}`);
    err.code = (body && body.code) || (r.status === 503 || r.status === 429 ? 'overloaded' : 'ai_error');
    err.detail = body;
    throw err;
  }
  return r.json();
}

// Message simple pour l'utilisateur ; jamais d'erreur technique à l'écran.
function friendlyError(e) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return "Pas de connexion : réessaie quand le réseau revient.";
  if (e && e.code === 'overloaded') return 'Le service est surchargé, réessaie dans un instant.';
  if (e instanceof TypeError) return "Pas de connexion : réessaie quand le réseau revient.";   // échec réseau de fetch
  return "L'IA n'a pas pu répondre. Réessaie dans un instant.";
}

// ============================================================
// APP
// ============================================================
export default function App() {
  const isMobile = useIsMobile();
  const [state, setState] = useState(() => loadState(DEFAULT_STATE));
  const theme = useTheme(state.settings.theme);
  const [history, setHistory] = useState([]);
  // Journal des phrases passées par l'IA + compteurs (compris sans IA / avec IA)
  const [journal, setJournal] = useState(loadJournal);
  useEffect(() => { saveJournal(journal); }, [journal]);
  const logPhrase = (kind, entry) => setJournal(j => ({
    stats: { ...j.stats, [kind]: (j.stats[kind] || 0) + 1 },
    entries: entry ? [{ at: new Date().toISOString(), ...entry }, ...j.entries].slice(0, 200) : j.entries,
  }));
  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [selected, setSelected] = useState(fmtDate(today));
  const [slideDir, setSlideDir] = useState(0);

  const [input, setInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [showSheet, setShowSheet] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { saveState(state); }, [state]);
  useEffect(() => {
    recordOpen();
    // La transition de couleur du fond n'est activée qu'après le premier affichage
    requestAnimationFrame(() => document.body.classList.add('ready'));
  }, []);

  const lastSubmitRef = useRef(0);

  const handleSubmit = async () => {
    const text = input.trim();
    if (!text || processing) return;
    // Protection double-clic : ignore si une soumission a eu lieu il y a moins de 500ms
    const now = Date.now();
    if (now - lastSubmitRef.current < 500) return;
    lastSubmitRef.current = now;

    setFeedback(null);

    // 1. Le code comprend d'abord (sans réseau, instantané)
    const parsed = interpret(text, state, fmtDate(new Date()));
    // « annule », « oups annule » : comme le bouton Annuler
    if (parsed.status === 'undo') {
      setInput('');
      logPhrase('parser');
      if (history.length === 0) { setFeedback({ type: 'err', text: 'Rien à annuler.' }); return; }
      undo();
      return;
    }
    if (parsed.status === 'ok') {
      const { newState, changed } = applyActions(state, parsed.actions);
      if (changed) {
        setHistory(h => [{ prevState: state, instruction: text, feedback: parsed.summary }, ...h].slice(0, 20));
        setState(newState);
        setFeedback({ type: 'ok', text: parsed.summary });
        setInput('');
        logPhrase('parser');
      } else {
        setFeedback({ type: 'err', text: 'Rien trouvé.' });
      }
      return;
    }
    if (parsed.status === 'missing') {
      // Tout est compris mais il manque une pièce : on le dit, la phrase reste dans le champ
      setFeedback({ type: 'err', text: parsed.message });
      logPhrase('missing');
      return;
    }
    // 2. Dernier recours : l'IA (impossible hors ligne)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFeedback({ type: 'err', text: "Hors ligne, je ne comprends pas cette phrase : reformule-la plus simplement, ou réessaie avec du réseau." });
      logPhrase('ai', { text, why: parsed.reason, result: 'hors ligne, non envoyée' });
      return;
    }

    setProcessing(true);
    const t0 = performance.now();
    try {
      const result = await callAI(text, state.categories);
      const tNet = performance.now();
      const { newState, changed } = applyActions(state, result.actions);
      setHistory(h => [{ prevState: state, instruction: text, feedback: result.feedback }, ...h].slice(0, 20));
      setState(newState);
      const ecoSuffix = result.usedFallback ? ' · ⚡ secours' : '';
      if (!changed && (!result.actions || result.actions.length === 0)) {
        setFeedback({ type: 'err', text: (result.feedback || 'Rien trouvé.') + ecoSuffix });
      } else {
        setFeedback({ type: 'ok', text: (result.feedback || 'Mis à jour.') + ecoSuffix });
      }
      setInput('');
      recordPhrase({ networkMs: Math.round(tNet - t0), timing: result.timing || null }, tNet);
      logPhrase('ai', {
        text, why: parsed.reason, model: result.timing && result.timing.model,
        result: changed ? 'appliqué' : 'rien trouvé', feedback: result.feedback, actions: result.actions,
      });
    } catch (e) {
      // La phrase reste dans le champ : il suffit de renvoyer.
      recordPhrase({ networkMs: Math.round(performance.now() - t0), error: true, code: e && e.code });
      setFeedback({ type: 'err', text: friendlyError(e) });
      logPhrase('ai', { text, why: parsed.reason, result: `échec : ${e && e.code === 'overloaded' ? 'service surchargé' : 'IA indisponible'}` });
    } finally {
      setProcessing(false);
    }
  };

  const undo = () => {
    if (history.length === 0) return;
    const [last, ...rest] = history;
    setState(last.prevState);
    setHistory(rest);
    setFeedback({ type: 'ok', text: 'Annulé.' });
  };

  // Changement de mois immédiat (l'ancienne version attendait 120 ms avant de
  // changer, puis rejouait 3 rendus complets). L'animation est jouée par le CSS.
  const animateMonthChange = (delta) => {
    const t0 = performance.now();
    let m = month + delta, y = year;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setSlideDir(delta);
    setMonth(m); setYear(y);
    if (isMobile) setSelected(`${y}-${pad(m)}-01`);
    recordMonthChange(t0);
  };

  const goToMonth = (y, m) => {
    if (y === year && m === month) return;
    const t0 = performance.now();
    setSlideDir(y * 12 + m > year * 12 + month ? 1 : -1);
    setYear(y); setMonth(m);
    if (isMobile) setSelected(`${y}-${pad(m)}-01`);
    recordMonthChange(t0);
  };

  // « Aujourd'hui : JJ/MM » → mois en cours, jour d'aujourd'hui sélectionné
  const goToToday = () => {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth() + 1;
    if (y !== year || m !== month) {
      const t0 = performance.now();
      setSlideDir(y * 12 + m > year * 12 + month ? 1 : -1);
      setYear(y); setMonth(m);
      recordMonthChange(t0);
    }
    setSelected(fmtDate(now));
  };

  const swipeHandlers = useSwipe(
    () => animateMonthChange(1),
    () => animateMonthChange(-1),
  );

  const counts = useMemo(() => computeCounts(state, today), [state, today]);
  const closeDetail = useCallback(() => setSelected(null), []);

  // Liste de mois à proposer dans le select (24 mois autour de l'année courante)
  const monthOptions = useMemo(() => {
    const opts = [];
    const baseY = today.getFullYear();
    for (let y = baseY - 1; y <= baseY + 2; y++) {
      for (let m = 1; m <= 12; m++) opts.push({ y, m });
    }
    return opts;
  }, [today]);

  return (
    <div style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif',
      color: theme.textPrimary, minHeight: '100vh', background: theme.appBg,
      display: 'flex', flexDirection: 'column',
      paddingTop: isMobile ? 'env(safe-area-inset-top, 0)' : 0,
      transition: 'background 0.3s, color 0.3s',
    }}>
      {/* HEADER */}
      <header style={{
        padding: isMobile ? '12px 16px 10px' : '16px 24px',
        background: theme.appBg,
        borderBottom: isMobile ? 'none' : `1px solid ${theme.grid}`,
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isMobile ? 8 : 0 }}>
          <div>
            {/* Sélecteur de mois en dropdown : fond teinté + flèche ▾ pour montrer qu'il est cliquable */}
            <span style={{
              position: 'relative', display: 'inline-flex', alignItems: 'center',
              background: theme.gridLight, borderRadius: 10,
              padding: isMobile ? '2px 6px 2px 10px' : '2px 6px 2px 8px',
              marginLeft: isMobile ? -10 : -8,
            }}>
            <select aria-label="Choisir le mois" value={`${year}-${month}`} onChange={(e) => {
              const [y, m] = e.target.value.split('-').map(Number);
              goToMonth(y, m);
            }} style={{
              border: 'none', background: 'transparent',
              fontSize: isMobile ? 22 : 18,
              fontWeight: isMobile ? 700 : 500,
              color: theme.textPrimary,
              letterSpacing: isMobile ? -0.4 : 0.3,
              cursor: 'pointer', padding: 0, paddingRight: isMobile ? 24 : 20,
              appearance: 'none', WebkitAppearance: 'none',
              fontFamily: 'inherit',
            }}>
              {monthOptions.map(({ y, m }) => (
                <option key={`${y}-${m}`} value={`${y}-${m}`}>{FR_MONTHS[m - 1]} {y}</option>
              ))}
            </select>
            <ChevronDown size={isMobile ? 20 : 16} color={theme.accent} aria-hidden="true"
              style={{ position: 'absolute', right: 6, pointerEvents: 'none' }} />
            </span>
            {isMobile && (
              <button onClick={goToToday} title="Revenir à aujourd'hui" style={{
                margin: 0, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
                fontSize: 14, color: theme.accent, fontWeight: 400, fontFamily: 'inherit',
              }}>
                Aujourd'hui : {fmtFr(fmtDate(new Date()))}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 4 : 8 }}>
            <IconButton onClick={undo} disabled={history.length === 0} title="Annuler" iconColor={theme.accent} mobile={isMobile}>
              <RotateCcw size={isMobile ? 18 : 15} />
            </IconButton>
            <IconButton onClick={() => setShowSheet(true)} title="Tout afficher" iconColor={theme.accent} mobile={isMobile}>
              <List size={isMobile ? 19 : 16} />
            </IconButton>
            <IconButton onClick={() => setShowSettings(true)} title="Réglages" iconColor={theme.accent} mobile={isMobile}>
              <SettingsIcon size={isMobile ? 18 : 15} />
            </IconButton>
          </div>
        </div>
        {isMobile && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <button onClick={() => animateMonthChange(-1)} style={navBtn(theme)}>
              <ChevronLeft size={20} /> {FR_MONTHS[(month - 2 + 12) % 12]}
            </button>
            <button onClick={() => animateMonthChange(1)} style={navBtn(theme)}>
              {FR_MONTHS[month % 12]} <ChevronRight size={20} />
            </button>
          </div>
        )}
      </header>

      <main {...(isMobile ? swipeHandlers : {})} style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflow: 'auto', padding: isMobile ? '12px 12px 16px' : 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!isMobile && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button onClick={() => animateMonthChange(-1)} style={btnDesktop(theme)}><ChevronLeft size={16} /></button>
              <h2 style={{ margin: 0, fontSize: 22, color: theme.textPrimary, fontWeight: 400 }}>{FR_MONTHS[month - 1]} {year}</h2>
              <button onClick={() => animateMonthChange(1)} style={btnDesktop(theme)}><ChevronRight size={16} /></button>
            </div>
          )}

          <MonthGrid year={year} month={month} state={state} theme={theme}
            isMobile={isMobile} selected={selected} setSelected={setSelected} slideDir={slideDir} />

          {selected && (
            <DayDetail dateStr={selected} state={state} theme={theme}
              isMobile={isMobile} onClose={isMobile ? closeDetail : null} />
          )}

          {/* Compteur stages */}
          {Object.keys(counts.stages).length > 0 && (
            <CountBlock theme={theme} isMobile={isMobile}
              title={`Stages ${counts.periodLabel}`}
              items={Object.entries(counts.stages).filter(([, n]) => n > 0).map(([name, n]) => ({
                name, value: n, color: counts.colors[name] || theme.accent,
              }))}
              total={counts.stagesTotal} />
          )}

          {/* Compteur travail régulier */}
          {Object.keys(counts.work).length > 0 && (
            <CountBlock theme={theme} isMobile={isMobile}
              title={`Travail ${counts.periodLabel}`}
              items={Object.entries(counts.work).filter(([, n]) => n > 0).map(([name, n]) => ({
                name, value: n, color: counts.colors[name] || theme.accent,
              }))}
              total={counts.workTotal} />
          )}

          {/* Compteur vacances */}
          {counts.vacationTotal > 0 && (
            <CountBlock theme={theme} isMobile={isMobile}
              title={`Vacances ${counts.periodLabel}`}
              items={Object.entries(counts.vacByMonth).sort(([a],[b])=>parseInt(a)-parseInt(b)).map(([m,n]) => ({
                name: FR_MONTHS[parseInt(m)].slice(0, 3), value: `${n}j`, color: '#FFB5B5',
              }))}
              total={`${counts.vacationTotal} jours`} />
          )}

          {state.categories.length === 0 && (
            <div style={{
              padding: '20px 18px', background: theme.cardBg, borderRadius: 14,
              fontSize: 14, color: theme.textPrimary, border: `1px dashed ${theme.grid}`, lineHeight: 1.5,
            }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>👋 Bienvenue dans Planning</div>
              <div style={{ color: theme.textSecondary, marginBottom: 10 }}>
                Crée tes catégories en écrivant naturellement dans la zone de chat en bas. Exemples :
              </div>
              <ul style={{ margin: 0, paddingLeft: 20, color: theme.textSecondary, fontSize: 13 }}>
                <li><em>HAD en mauve les lundis</em></li>
                <li><em>sport en rouge tous les vendredis sauf le 03/07</em></li>
                <li><em>vacances été du 1 au 15 août</em></li>
                <li><em>Topo le 26/05</em></li>
                <li><em>note pour le 10 juin : appeler le secrétariat</em></li>
              </ul>
            </div>
          )}
        </div>
        {!isMobile && showSheet && <ListSheet state={state} setState={setState} theme={theme} onClose={() => setShowSheet(false)} isMobile={false} />}
        {!isMobile && showSettings && <SettingsSheet state={state} setState={setState} theme={theme} onClose={() => setShowSettings(false)} isMobile={false} counts={counts} journal={journal} setJournal={setJournal} />}
      </main>
      {isMobile && showSheet && <ListSheet state={state} setState={setState} theme={theme} onClose={() => setShowSheet(false)} isMobile={true} />}
      {isMobile && showSettings && <SettingsSheet state={state} setState={setState} theme={theme} onClose={() => setShowSettings(false)} isMobile={true} counts={counts} journal={journal} setJournal={setJournal} />}

      <footer style={{
        background: theme.cardBg, borderTop: `1px solid ${theme.grid}`,
        padding: isMobile ? '10px 12px' : 16,
        paddingBottom: isMobile ? 'calc(10px + env(safe-area-inset-bottom, 0px))' : 16,
        position: 'sticky', bottom: 0, zIndex: 5,
      }}>
        {feedback && (
          <div style={{
            marginBottom: 10, padding: '8px 12px', borderRadius: 10, fontSize: 13,
            background: feedback.type === 'ok' ? theme.success : theme.error,
            color: feedback.type === 'ok' ? theme.successText : theme.errorText,
          }}>{feedback.text}</div>
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (!isMobile && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            disabled={processing}
            placeholder={isMobile ? "HAD en mauve les lundis…" : 'Décris ce que tu veux ajouter ou modifier…'}
            rows={1}
            style={{
              flex: 1, resize: 'none',
              border: `1px solid ${theme.grid}`, borderRadius: 18,
              padding: isMobile ? '10px 16px' : '12px 14px',
              fontSize: 16, fontFamily: 'inherit', outline: 'none',
              color: theme.textPrimary, maxHeight: 120, background: theme.appBg,
            }}
          />
          <button onClick={handleSubmit} disabled={!input.trim() || processing} style={{
            height: 40, width: 40, borderRadius: 20,
            background: !input.trim() || processing ? theme.grid : theme.accent,
            color: 'white', border: 'none',
            cursor: !input.trim() || processing ? 'not-allowed' : 'pointer',
            display: 'grid', placeItems: 'center', flexShrink: 0,
          }}>{processing ? <Loader2 size={18} className="animate-spin" /> : <Send size={17} />}</button>
        </div>
      </footer>
    </div>
  );
}

// ============================================================
// Composants utilitaires
// ============================================================
function CountBlock({ theme, isMobile, title, items, total }) {
  return (
    <div style={{
      padding: isMobile ? '12px 16px' : '12px 14px',
      background: theme.cardBg, borderRadius: 14,
      fontSize: 13, color: theme.textPrimary,
      boxShadow: '0 1px 0 rgba(0,0,0,0.04)',
    }}>
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.5, color: theme.textSecondary, textTransform: 'uppercase', marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        {items.length === 0 && (
          <span style={{ color: theme.textSecondary }}>Aucun événement sur la période</span>
        )}
        {items.map(({ name, value, color }) => (
          <span key={name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
            <strong>{name}</strong> : {value}
          </span>
        ))}
        <span style={{ marginLeft: 'auto', color: theme.textSecondary, fontWeight: 500 }}>Total : {total}</span>
      </div>
    </div>
  );
}

function IconButton({ children, onClick, disabled, title, iconColor, mobile }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} style={{
      background: 'transparent', border: 'none', borderRadius: mobile ? 8 : 6,
      width: mobile ? 38 : 32, height: mobile ? 38 : 32,
      cursor: disabled ? 'not-allowed' : 'pointer',
      display: 'grid', placeItems: 'center',
      color: disabled ? '#ccc' : iconColor,
    }}>{children}</button>
  );
}
const btnDesktop = (theme) => ({
  background: theme.cardBg, border: `1px solid ${theme.grid}`, borderRadius: 6,
  width: 32, height: 32, cursor: 'pointer', display: 'grid', placeItems: 'center', color: theme.textSecondary,
});
const navBtn = (theme) => ({
  background: 'transparent', border: 'none', color: theme.accent, padding: '6px 4px',
  display: 'flex', alignItems: 'center', gap: 2, fontSize: 15, cursor: 'pointer', fontWeight: 500,
});
