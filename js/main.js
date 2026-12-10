// anpfiff – Teams, Spielplan, Tabelle, Spieluhr · App-Steuerung
import { createStore } from './store.js';
import { createAudio } from './audio.js';
import { $, $$, el, openOverlay, closeOverlay, toast } from './ui.js';
import { makeTeams, teamStats, roundRobin, packSlots, standings, encodeShare, decodeShare } from './logic.js';

// ------------------------------------------------------------------
// Zustand & Speicher
// ------------------------------------------------------------------
const store = createStore('anpfiff');
// Trikotfarben: jedes Team bekommt eine klassische Leibchen-Farbe
const TEAM_COLORS = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#e5e7eb', '#a855f7', '#14b8a6', '#ec4899'];
const TEAM_NAMES = ['Team Rot', 'Team Blau', 'Team Gelb', 'Team Grün', 'Team Weiss', 'Team Lila', 'Team Türkis', 'Team Pink'];
// frühere Standardnamen (Version mit Hub-Farben) → werden beim Laden übersetzt
const OLD_NAMES = ['Team Minze', 'Team Violett', 'Team Gold', 'Team Eis', 'Team Koralle', 'Team Limette', 'Team Orange', 'Team Schnee'];
const DEMO = [
  ['Lena', 4, 'Zuspiel'], ['Marco', 3, ''], ['Aylin', 5, 'Angriff'], ['Jonas', 2, ''], ['Sara', 3, 'Libero'], ['Luca', 4, 'Angriff'],
  ['Mia', 2, ''], ['Noah', 3, 'Zuspiel'], ['Elif', 4, ''], ['Tim', 3, 'Libero'], ['Chiara', 5, ''], ['Gian', 2, ''],
];

const fresh = () => ({
  players: [], // {id, name, strength, tag, present}
  team: { mode: 'count', count: 2, size: 4, strength: true, tags: true, repeat: true },
  teams: null, // [{id, name, color, members:[playerId]}]
  pins: {}, // playerId → teamId
  plan: null, // {source:'teams'|'fixed', teams:[{id,name,color}], slots:[[{id,home,away,court,hs,as}]]}
  planOpts: { courts: 1, double: false, useFixed: false },
  fixedTeams: '',
  pts: { win: 3, draw: 1, loss: 0 },
  timer: { duration: 600, half: false, endsAt: null, remaining: 600000 },
  sort: 'name',
  tab: 'players',
  muted: false,
});
let S = Object.assign(fresh(), store.get('data', {}));
S.team = Object.assign(fresh().team, S.team);
S.planOpts = Object.assign(fresh().planOpts, S.planOpts);
S.pts = Object.assign(fresh().pts, S.pts);
S.timer = Object.assign(fresh().timer, S.timer);
const save = () => store.set('data', S);

/** Ältere Spielstände auf die Trikotfarben umstellen (eigene Teamnamen bleiben erhalten) */
function migrateColors(list) {
  (list || []).forEach((t, i) => {
    if (!TEAM_COLORS.includes(t.color)) t.color = TEAM_COLORS[i % TEAM_COLORS.length];
    const old = OLD_NAMES.indexOf(t.name);
    if (old >= 0) t.name = TEAM_NAMES[old];
  });
}
migrateColors(S.teams);
migrateColors(S.plan?.teams);

const uid = () => Math.random().toString(36).slice(2, 9);
const byId = () => new Map(S.players.map((p) => [p.id, p]));
const audio = createAudio({ muted: S.muted });

// ------------------------------------------------------------------
// Klänge
// ------------------------------------------------------------------
const sfx = {
  click: () => audio.tone({ freq: 880, type: 'sine', dur: 0.05, vol: 0.06 }),
  add: () => {
    audio.tone({ freq: 660, type: 'triangle', dur: 0.08, vol: 0.1 });
    audio.tone({ freq: 990, type: 'triangle', dur: 0.12, vol: 0.08, delay: 0.06 });
  },
  shuffle: () => {
    for (let i = 0; i < 6; i++) audio.noise({ dur: 0.04, vol: 0.08, type: 'bandpass', freq: 1200 + i * 300, q: 3, delay: i * 0.05 });
    audio.tone({ freq: 784, type: 'triangle', dur: 0.2, vol: 0.1, delay: 0.32 });
  },
  point: () => audio.tone({ freq: 1046, type: 'sine', dur: 0.08, vol: 0.07 }),
  // Schiedsrichterpfiff: schneller Triller um 3 kHz
  whistle: () => {
    for (let i = 0; i < 10; i++) audio.tone({ freq: i % 2 ? 2950 : 3150, type: 'sine', dur: 0.045, vol: 0.09, delay: i * 0.035, attack: 0.002 });
  },
  half: () => {
    audio.tone({ freq: 880, type: 'square', dur: 0.18, vol: 0.08, filter: 2000 });
    audio.tone({ freq: 880, type: 'square', dur: 0.18, vol: 0.08, filter: 2000, delay: 0.3 });
  },
  // Schlusshupe: drei lange Töne
  horn: () => {
    for (let i = 0; i < 3; i++) {
      audio.tone({ freq: 233, type: 'sawtooth', dur: 0.7, vol: 0.14, filter: 1400, delay: i * 0.95, attack: 0.02 });
      audio.tone({ freq: 294, type: 'sawtooth', dur: 0.7, vol: 0.1, filter: 1400, delay: i * 0.95, attack: 0.02 });
    }
  },
};

// ------------------------------------------------------------------
// Tabs
// ------------------------------------------------------------------
const TABS = ['players', 'teams', 'plan', 'table', 'timer'];
function showTab(id, { focus = false } = {}) {
  if (!TABS.includes(id)) id = 'players';
  S.tab = id;
  save();
  for (const t of TABS) {
    const btn = $(`#t-${t}`);
    btn.setAttribute('aria-selected', String(t === id));
    btn.tabIndex = t === id ? 0 : -1;
    $(`#p-${t}`).hidden = t !== id;
  }
  if (focus) $(`#t-${id}`).focus();
  render();
  window.scrollTo({ top: 0 });
}
$$('.tab').forEach((b) => b.addEventListener('click', () => {
  showTab(b.dataset.tab);
  sfx.click();
}));
// Pfeiltasten in der Tab-Leiste (ARIA-Muster)
$('.tabs').addEventListener('keydown', (e) => {
  const i = TABS.indexOf(S.tab);
  if (e.key === 'ArrowRight') showTab(TABS[(i + 1) % TABS.length], { focus: true });
  if (e.key === 'ArrowLeft') showTab(TABS[(i + TABS.length - 1) % TABS.length], { focus: true });
});

function render() {
  renderBadges();
  if (S.tab === 'players') renderPlayers();
  if (S.tab === 'teams') renderTeams();
  if (S.tab === 'plan') renderPlan();
  if (S.tab === 'table') renderTable();
  if (S.tab === 'timer') renderTimer();
}

function renderBadges() {
  const present = S.players.filter((p) => p.present).length;
  $('.js-badge-players').textContent = S.players.length ? String(present) : '';
}

// ------------------------------------------------------------------
// Sterne-Eingabe (1–5)
// ------------------------------------------------------------------
function starsInput(node, value, onPick, size = 5) {
  node.replaceChildren(...Array.from({ length: size }, (_, i) => {
    const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(i + 1 === value), 'aria-label': `Stärke ${i + 1}`, class: i < value ? 'on' : '' });
    b.innerHTML = '<svg aria-hidden="true"><use href="#i-star"/></svg>';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      onPick(i + 1);
    });
    return b;
  }));
}

// ------------------------------------------------------------------
// Spieler
// ------------------------------------------------------------------
let addStrength = 3;
starsInput($('#add-strength'), addStrength, function pick(v) {
  addStrength = v;
  starsInput($('#add-strength'), v, pick);
});

function sortedPlayers() {
  const list = S.players.slice();
  const byName = (a, b) => a.name.localeCompare(b.name, 'de');
  if (S.sort === 'strength') list.sort((a, b) => b.strength - a.strength || byName(a, b));
  else if (S.sort === 'present') list.sort((a, b) => Number(b.present) - Number(a.present) || byName(a, b));
  else list.sort(byName);
  return list;
}

function renderPlayers() {
  $('#welcome').hidden = S.players.length > 0;
  const present = S.players.filter((p) => p.present).length;
  $('.js-count').textContent = S.players.length ? `${S.players.length} Spieler · ${present} dabei` : '';
  $('.js-empty-players').hidden = S.players.length > 0;
  $('#sort-players').value = S.sort;
  const tags = [...new Set(S.players.map((p) => p.tag).filter(Boolean))];
  $('#tag-list').replaceChildren(...tags.map((t) => el('option', { value: t })));
  $('#plist').replaceChildren(...sortedPlayers().map((p) => {
    const stars = el('div', { class: 'stars-input', role: 'radiogroup', 'aria-label': `Stärke von ${p.name}` });
    starsInput(stars, p.strength, (v) => {
      p.strength = v;
      save();
      sfx.click();
      renderPlayers();
    });
    return el('li', { class: `prow${p.present ? '' : ' out'}` },
      el('button', {
        type: 'button',
        class: 'toggle',
        role: 'switch',
        'aria-checked': String(p.present),
        'aria-label': `${p.name} ist ${p.present ? 'dabei' : 'nicht dabei'}`,
        onclick: () => {
          p.present = !p.present;
          save();
          sfx.click();
          renderPlayers();
          renderBadges();
        },
      }),
      el('button', { type: 'button', class: 'pname', title: 'Bearbeiten', onclick: () => editPlayer(p.id) }, p.name),
      p.tag ? el('span', { class: 'tagchip' }, p.tag) : null,
      stars);
  }));
}

function addPlayer(name, strength = 3, tag = '') {
  const n = name.trim().slice(0, 24);
  if (!n) return null;
  const p = { id: uid(), name: n, strength: Math.min(5, Math.max(1, Math.round(strength) || 3)), tag: tag.trim().slice(0, 16), present: true };
  S.players.push(p);
  return p;
}

$('#add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#add-name').value;
  if (S.players.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) {
    toast(`„${name.trim()}“ gibt es schon – trotzdem hinzugefügt.`);
  }
  if (!addPlayer(name, addStrength, $('#add-tag').value)) return;
  save();
  sfx.add();
  $('#add-name').value = '';
  $('#add-tag').value = '';
  $('#add-name').focus();
  render();
});

$('.js-demo').addEventListener('click', () => {
  for (const [n, s, t] of DEMO) addPlayer(n, s, t);
  save();
  sfx.add();
  toast('12 Beispiel-Spieler geladen. Weiter bei „Teams“.');
  render();
});
$('.js-focus-add').addEventListener('click', () => $('#add-name').focus());
$('.js-all-in').addEventListener('click', () => {
  S.players.forEach((p) => (p.present = true));
  save();
  render();
});
$('.js-none-in').addEventListener('click', () => {
  S.players.forEach((p) => (p.present = false));
  save();
  render();
});
$('#sort-players').addEventListener('change', (e) => {
  S.sort = e.target.value;
  save();
  renderPlayers();
});

// Mehrere einfügen
$('.js-bulk').addEventListener('click', () => {
  $('#bulk-text').value = '';
  openOverlay($('#ov-bulk'));
});
$('#bulk-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let n = 0;
  for (const line of $('#bulk-text').value.split(/\r?\n/)) {
    const [name, st, tag] = line.split(/[,;\t]/).map((x) => (x || '').trim());
    if (name && addPlayer(name, Number(st) || 3, tag || '')) n++;
  }
  save();
  closeOverlay($('#ov-bulk'));
  if (n) {
    sfx.add();
    toast(`${n} ${n === 1 ? 'Person' : 'Personen'} hinzugefügt.`);
  }
  render();
});

// Bearbeiten / Löschen
let editId = null;
let editStrength = 3;
function editPlayer(id) {
  const p = S.players.find((x) => x.id === id);
  if (!p) return;
  editId = id;
  editStrength = p.strength;
  $('#edit-name').value = p.name;
  $('#edit-tag').value = p.tag || '';
  starsInput($('#edit-strength'), editStrength, function pick(v) {
    editStrength = v;
    starsInput($('#edit-strength'), v, pick);
  });
  openOverlay($('#ov-edit'));
}
$('#edit-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const p = S.players.find((x) => x.id === editId);
  if (!p) return;
  p.name = $('#edit-name').value.trim().slice(0, 24) || p.name;
  p.strength = editStrength;
  p.tag = $('#edit-tag').value.trim().slice(0, 16);
  save();
  closeOverlay($('#ov-edit'));
  render();
});
$('.js-edit-delete').addEventListener('click', () => {
  const idx = S.players.findIndex((x) => x.id === editId);
  if (idx < 0) return;
  const [removed] = S.players.splice(idx, 1);
  // aus Teams entfernen (Spielplan bleibt, er kennt nur Teams)
  const teamsBefore = S.teams ? JSON.parse(JSON.stringify(S.teams)) : null;
  if (S.teams) S.teams.forEach((t) => (t.members = t.members.filter((m) => m !== removed.id)));
  delete S.pins[removed.id];
  save();
  closeOverlay($('#ov-edit'));
  render();
  toast(`${removed.name} gelöscht.`, {
    action: 'Rückgängig',
    duration: 6000,
    onAction: () => {
      S.players.splice(idx, 0, removed);
      if (teamsBefore) S.teams = teamsBefore;
      save();
      render();
    },
  });
});

// ------------------------------------------------------------------
// Teams
// ------------------------------------------------------------------
let selected = null; // ausgewählte Person zum Verschieben/Tauschen

function presentPlayers() {
  return S.players.filter((p) => p.present);
}
function teamCount(n = presentPlayers().length) {
  return S.team.mode === 'count' ? S.team.count : Math.max(2, Math.round(n / S.team.size));
}

function renderTeams() {
  const pres = presentPlayers();
  const n = pres.length;
  $('.js-present').textContent = `${n} ${n === 1 ? 'Person' : 'Personen'} dabei`;
  $$('#p-teams .seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.team.mode)));
  $('.js-step-label').textContent = S.team.mode === 'count' ? 'Anzahl Teams' : 'Spieler pro Team';
  $('.js-step-val').textContent = String(S.team.mode === 'count' ? S.team.count : S.team.size);
  $('#opt-strength').checked = S.team.strength;
  $('#opt-tags').checked = S.team.tags;
  $('#opt-repeat').checked = S.team.repeat;
  const k = teamCount(n);
  const hint = $('.js-team-hint');
  const btn = $('.js-make-teams');
  if (n < 2) {
    hint.textContent = 'Mindestens 2 anwesende Personen nötig (Bereich „Spieler“).';
    btn.disabled = true;
  } else if (k > n) {
    hint.textContent = `Für ${k} Teams braucht es mindestens ${k} Personen.`;
    btn.disabled = true;
  } else {
    const sizes = Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
    const same = sizes.every((s) => s === sizes[0]);
    hint.textContent = `${n} Personen → ${k} Teams ${same ? `à ${sizes[0]}` : `(${sizes.join(', ')})`}`;
    btn.disabled = false;
  }
  btn.querySelector('span').textContent = S.teams?.length ? 'Neu mischen' : 'Teams einteilen';

  const wrap = $('#teams');
  const has = !!S.teams?.length;
  $('.js-team-actions').hidden = !has;
  $('.js-move-hint').hidden = !has;
  $('.js-balance').hidden = !has;
  if (!has) {
    wrap.replaceChildren();
    return;
  }
  const map = byId();
  const selTeam = selected ? S.teams.find((t) => t.members.includes(selected)) : null;
  wrap.replaceChildren(...S.teams.map((t) => {
    const st = teamStats(t.members, map);
    const card = el('article', { class: `team${selTeam && selTeam !== t ? ' drop' : ''}`, 'aria-label': t.name });
    card.style.setProperty('--tc', t.color);
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, input')) return;
      if (selected && selTeam && selTeam !== t) moveTo(selected, t.id);
    });
    const nameBtn = el('button', { type: 'button', class: 'team-name', title: 'Umbenennen', onclick: () => renameTeam(t.id, nameBtn) }, t.name);
    card.append(
      el('div', { class: 'team-head' }, nameBtn, el('span', { class: 'team-meta' }, `Σ ${st.sum} · Ø ${st.avg.toFixed(1).replace('.', ',')} · ${st.size}`)),
      el('ul', {}, ...t.members.map((id) => {
        const p = map.get(id);
        if (!p) return null;
        const pinned = S.pins[id] === t.id;
        return el('li', { class: `mem${selected === id ? ' sel' : ''}` },
          el('button', { type: 'button', class: 'mname', 'aria-pressed': String(selected === id), onclick: () => pickMember(id) }, p.name, p.tag ? ` · ${p.tag}` : ''),
          el('span', { class: 'mstars', 'aria-label': `Stärke ${p.strength}` }, '★'.repeat(p.strength)),
          el('button', {
            type: 'button',
            class: 'icon-btn pin',
            'aria-pressed': String(pinned),
            'aria-label': pinned ? `${p.name} lösen` : `${p.name} in diesem Team fixieren`,
            title: pinned ? 'Fixiert – bleibt beim Neu-Mischen' : 'Fixieren',
            html: `<svg aria-hidden="true"><use href="#${pinned ? 'i-pin-on' : 'i-pin'}"/></svg>`,
            onclick: () => togglePin(id, t.id),
          }));
      })),
      el('div', { class: 'drop-hint' }, 'hierher verschieben'),
    );
    return card;
  }));

  // Ausgeglichenheit
  const sums = S.teams.map((t) => teamStats(t.members, map).sum);
  const avgs = S.teams.map((t) => teamStats(t.members, map).avg);
  const diff = Math.max(...avgs) - Math.min(...avgs);
  const label = diff <= 0.25 ? 'sehr ausgeglichen' : diff <= 0.5 ? 'ausgeglichen' : diff <= 1 ? 'okay' : 'unausgeglichen';
  $('.js-balance-text').textContent = `${label} · Stärke ${sums.join(' / ')}`;
  $('.js-balance-fill').style.width = `${Math.max(6, (1 - Math.min(1, diff / 1.5)) * 100)}%`;
}

function doMakeTeams() {
  const pres = presentPlayers();
  const k = teamCount(pres.length);
  if (pres.length < 2 || k > pres.length) return;
  const old = S.teams || [];
  const pins = {};
  for (const [pid, tid] of Object.entries(S.pins)) {
    const ti = old.findIndex((t) => t.id === tid);
    if (ti >= 0 && ti < k && pres.some((p) => p.id === pid)) pins[pid] = ti;
  }
  const res = makeTeams(pres.map((p) => ({ id: p.id, strength: p.strength, tags: p.tag ? [p.tag.toLowerCase()] : [] })), k, {
    pins,
    strength: S.team.strength,
    tags: S.team.tags,
    prev: S.team.repeat && old.length ? old.map((t) => t.members) : null,
  });
  S.teams = res.map((members, i) => ({ id: old[i]?.id || uid(), name: old[i]?.name || TEAM_NAMES[i], color: TEAM_COLORS[i % TEAM_COLORS.length], members }));
  // Pins auf existierende Teams beschränken
  for (const pid of Object.keys(S.pins)) if (!S.teams.some((t) => t.id === S.pins[pid])) delete S.pins[pid];
  selected = null;
  save();
  sfx.shuffle();
  renderTeams();
}
$('.js-make-teams').addEventListener('click', doMakeTeams);

function pickMember(id) {
  if (!selected) selected = id;
  else if (selected === id) selected = null;
  else {
    const ta = S.teams.find((t) => t.members.includes(selected));
    const tb = S.teams.find((t) => t.members.includes(id));
    if (ta && tb && ta !== tb) {
      // tauschen
      ta.members[ta.members.indexOf(selected)] = id;
      tb.members[tb.members.indexOf(id)] = selected;
      if (S.pins[selected]) S.pins[selected] = tb.id;
      if (S.pins[id]) S.pins[id] = ta.id;
      const a = S.players.find((p) => p.id === selected)?.name;
      const b = S.players.find((p) => p.id === id)?.name;
      selected = null;
      save();
      sfx.click();
      toast(`${a} und ${b} getauscht.`);
    } else selected = id;
  }
  renderTeams();
}

function moveTo(pid, teamId) {
  const from = S.teams.find((t) => t.members.includes(pid));
  const to = S.teams.find((t) => t.id === teamId);
  if (!from || !to || from === to) return;
  from.members = from.members.filter((m) => m !== pid);
  to.members.push(pid);
  if (S.pins[pid]) S.pins[pid] = to.id;
  selected = null;
  save();
  sfx.click();
  renderTeams();
}

function togglePin(pid, teamId) {
  if (S.pins[pid] === teamId) delete S.pins[pid];
  else S.pins[pid] = teamId;
  save();
  sfx.click();
  renderTeams();
}

function renameTeam(id, btn) {
  const t = S.teams.find((x) => x.id === id);
  const inp = el('input', { class: 'team-name', value: t.name, maxlength: '22', 'aria-label': 'Teamname' });
  inp.style.cssText = 'background:transparent;border:0;border-bottom:1px solid var(--tc);outline:none;width:100%;font:inherit;font-weight:700;color:var(--ink)';
  const done = (ok) => {
    if (ok) {
      t.name = inp.value.trim() || t.name;
      // Name auch im Spielplan aktualisieren
      const pt = S.plan?.teams.find((x) => x.id === id);
      if (pt) pt.name = t.name;
      save();
    }
    renderTeams();
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') done(true);
    if (e.key === 'Escape') {
      e.stopPropagation();
      done(false);
    }
  });
  inp.addEventListener('blur', () => done(true));
  btn.replaceWith(inp);
  inp.focus();
  inp.select();
}

$$('#p-teams .seg-btn').forEach((b) => b.addEventListener('click', () => {
  S.team.mode = b.dataset.mode;
  save();
  renderTeams();
}));
function step(d) {
  if (S.team.mode === 'count') S.team.count = Math.min(8, Math.max(2, S.team.count + d));
  else S.team.size = Math.min(12, Math.max(2, S.team.size + d));
  save();
  sfx.click();
  renderTeams();
}
$('.js-step-minus').addEventListener('click', () => step(-1));
$('.js-step-plus').addEventListener('click', () => step(1));
for (const [id, key] of [['#opt-strength', 'strength'], ['#opt-tags', 'tags'], ['#opt-repeat', 'repeat']]) {
  $(id).addEventListener('change', (e) => {
    S.team[key] = e.target.checked;
    save();
  });
}

function teamsText() {
  const map = byId();
  const d = new Date().toLocaleDateString('de-CH');
  return [`anpfiff · Teams (${d})`, ...S.teams.map((t) => `${t.name} (Stärke ${teamStats(t.members, map).sum}): ${t.members.map((id) => map.get(id)?.name).filter(Boolean).join(', ')}`)].join('\n');
}
$('.js-copy-teams').addEventListener('click', () => copy(teamsText(), 'Teams kopiert – ab in den Chat damit.'));
$('.js-to-plan').addEventListener('click', () => {
  S.planOpts.useFixed = false;
  showTab('plan');
  makePlan(); // ein vorhandener Plan mit Resultaten lässt sich per Toast zurückholen
});

// ------------------------------------------------------------------
// Spielplan
// ------------------------------------------------------------------
function planTeams() {
  if (!S.planOpts.useFixed && S.teams?.length >= 2) return { source: 'teams', teams: S.teams.map((t) => ({ id: t.id, name: t.name, color: t.color })) };
  const names = S.fixedTeams.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 24);
  return { source: 'fixed', teams: names.map((name, i) => ({ id: `f${i}`, name, color: TEAM_COLORS[i % TEAM_COLORS.length] })) };
}

function makePlan() {
  const { source, teams } = planTeams();
  if (teams.length < 2) {
    toast('Für einen Spielplan braucht es mindestens 2 Teams.');
    return;
  }
  const old = S.plan;
  const games = roundRobin(teams.map((t) => t.id), S.planOpts.double);
  const slots = packSlots(games, S.planOpts.courts).map((slot) => slot.map((m) => ({ id: uid(), home: m.home, away: m.away, court: m.court, hs: null, as: null })));
  S.plan = { source, teams, slots, courts: S.planOpts.courts, double: S.planOpts.double };
  save();
  sfx.whistle();
  renderPlan();
  const hadResults = old?.slots.some((s) => s.some((m) => Number.isFinite(m.hs)));
  if (hadResults) {
    toast('Neuer Spielplan erstellt.', {
      action: 'Rückgängig',
      duration: 7000,
      onAction: () => {
        S.plan = old;
        save();
        render();
      },
    });
  }
}

function renderPlan() {
  const hasTeams = S.teams?.length >= 2;
  const useFixed = S.planOpts.useFixed || !hasTeams;
  $('.js-team-names').hidden = !useFixed;
  $('#team-names').value = S.fixedTeams;
  const src = $('.js-plan-source');
  src.replaceChildren();
  if (hasTeams) {
    src.append(
      useFixed ? 'Du verwendest feste Teams. ' : `Teams aus „Teams“: ${S.teams.map((t) => t.name).join(', ')}. `,
      el('button', {
        type: 'button',
        class: 'linkish',
        onclick: () => {
          S.planOpts.useFixed = !useFixed;
          save();
          renderPlan();
        },
      }, useFixed ? 'Eingeteilte Teams verwenden' : 'Andere Teams eingeben'),
    );
  } else src.textContent = 'Trag feste Teams ein (oder teile zuerst im Bereich „Teams“ ein).';
  $('.js-courts').textContent = String(S.planOpts.courts);
  $('#opt-double').checked = S.planOpts.double;
  $('.js-copy-plan').hidden = !S.plan;
  const btn = $('.js-make-plan span');
  btn.textContent = S.plan ? 'Neu erstellen' : 'Spielplan erstellen';

  const wrap = $('#slots');
  if (!S.plan) {
    $('.js-plan-info').textContent = '';
    wrap.replaceChildren();
    return;
  }
  const tmap = new Map(S.plan.teams.map((t) => [t.id, t]));
  const all = S.plan.slots.flat();
  const played = all.filter((m) => Number.isFinite(m.hs) && Number.isFinite(m.as)).length;
  $('.js-plan-info').textContent = `${played} / ${all.length} Spiele`;
  wrap.replaceChildren(...S.plan.slots.map((slot, si) => {
    const busy = new Set(slot.flatMap((m) => [m.home, m.away]));
    const resting = S.plan.teams.filter((t) => !busy.has(t.id));
    const done = slot.every((m) => Number.isFinite(m.hs) && Number.isFinite(m.as));
    return el('section', { class: `slot${done ? ' done' : ''}` },
      el('div', { class: 'slot-head' }, el('strong', {}, `Durchgang ${si + 1}`), el('span', { class: 'label' }, done ? 'fertig ✓' : `${slot.length} ${slot.length === 1 ? 'Spiel' : 'Spiele'}`)),
      ...slot.map((m) => matchRow(m, tmap)),
      resting.length ? el('p', { class: 'bye' }, `Pause: ${resting.map((t) => t.name).join(', ')}`) : null);
  }));
}

function matchRow(m, tmap) {
  const h = tmap.get(m.home);
  const a = tmap.get(m.away);
  const fin = Number.isFinite(m.hs) && Number.isFinite(m.as);
  const side = (t, cls, win) => {
    const s = el('div', { class: `side ${cls}${win ? ' win' : ''}` }, el('span', { class: 'tdot' }), el('span', { class: 'tn' }, t?.name || '?'));
    s.style.setProperty('--tc', t?.color || '#888');
    if (cls === 'away') s.append(s.firstChild); // Punkt rechts
    return s;
  };
  const row = el('div', { class: 'match' });
  const inp = (key, label) => {
    const i = el('input', { type: 'number', inputmode: 'numeric', min: '0', max: '999', 'aria-label': label, value: Number.isFinite(m[key]) ? String(m[key]) : '' });
    i.addEventListener('input', () => {
      const v = i.value === '' ? null : Math.max(0, Math.min(999, Math.floor(Number(i.value))));
      m[key] = Number.isFinite(v) ? v : null;
      save();
      if (Number.isFinite(m.hs) && Number.isFinite(m.as)) sfx.point();
      refreshMatch(row, m); // nur diese Zeile aktualisieren, damit der Fokus beim Tippen bleibt
    });
    return i;
  };
  row.append(
    el('span', { class: 'court' }, `Feld ${m.court}`),
    side(h, 'home', fin && m.hs > m.as),
    el('span', { class: 'score' }, inp('hs', `Resultat ${h?.name}`), ':', inp('as', `Resultat ${a?.name}`)),
    side(a, 'away', fin && m.as > m.hs));
  return row;
}

/** Sieger-Markierung, „fertig“-Status des Durchgangs und Zähler ohne Neuaufbau aktualisieren */
function refreshMatch(row, m) {
  const fin = Number.isFinite(m.hs) && Number.isFinite(m.as);
  row.querySelector('.side.home').classList.toggle('win', fin && m.hs > m.as);
  row.querySelector('.side.away').classList.toggle('win', fin && m.as > m.hs);
  const slotEl = row.closest('.slot');
  const si = [...slotEl.parentNode.children].indexOf(slotEl);
  const slot = S.plan.slots[si];
  const done = slot.every((x) => Number.isFinite(x.hs) && Number.isFinite(x.as));
  slotEl.classList.toggle('done', done);
  slotEl.querySelector('.slot-head .label').textContent = done ? 'fertig ✓' : `${slot.length} ${slot.length === 1 ? 'Spiel' : 'Spiele'}`;
  const all = S.plan.slots.flat();
  $('.js-plan-info').textContent = `${all.filter((x) => Number.isFinite(x.hs) && Number.isFinite(x.as)).length} / ${all.length} Spiele`;
}

$('.js-make-plan').addEventListener('click', makePlan);
$('#team-names').addEventListener('input', (e) => {
  S.fixedTeams = e.target.value;
  save();
});
function courts(d) {
  S.planOpts.courts = Math.min(8, Math.max(1, S.planOpts.courts + d));
  save();
  sfx.click();
  renderPlan();
}
$('.js-courts-minus').addEventListener('click', () => courts(-1));
$('.js-courts-plus').addEventListener('click', () => courts(1));
$('#opt-double').addEventListener('change', (e) => {
  S.planOpts.double = e.target.checked;
  save();
});

function planText() {
  const tmap = new Map(S.plan.teams.map((t) => [t.id, t.name]));
  const out = ['anpfiff · Spielplan'];
  S.plan.slots.forEach((slot, i) => {
    out.push(`\nDurchgang ${i + 1}`);
    for (const m of slot) {
      const res = Number.isFinite(m.hs) && Number.isFinite(m.as) ? `  ${m.hs}:${m.as}` : '';
      out.push(`Feld ${m.court}: ${tmap.get(m.home)} – ${tmap.get(m.away)}${res}`);
    }
  });
  return out.join('\n');
}
$('.js-copy-plan').addEventListener('click', () => copy(planText(), 'Spielplan kopiert.'));

// ------------------------------------------------------------------
// Tabelle
// ------------------------------------------------------------------
function computeTable() {
  if (!S.plan) return null;
  const tmap = new Map(S.plan.teams.map((t) => [t.id, t]));
  return { tmap, ...standings(S.plan.teams.map((t) => t.id), S.plan.slots.flat(), S.pts, (id) => tmap.get(id)?.name || id) };
}

function renderTable() {
  $('#pts-win').value = S.pts.win;
  $('#pts-draw').value = S.pts.draw;
  $('#pts-loss').value = S.pts.loss;
  const tb = $('#standings tbody');
  const t = computeTable();
  $('.js-empty-table').hidden = !!t;
  $('#standings').hidden = !t;
  $('.js-copy-table').hidden = !t;
  if (!t) {
    $('.js-table-info').textContent = '';
    tb.replaceChildren();
    return;
  }
  $('.js-table-info').textContent = `${t.played} von ${t.total} Spielen gespielt`;
  tb.replaceChildren(...t.rows.map((r) => {
    const team = t.tmap.get(r.id);
    const name = el('td', { class: 'l' }, el('span', { class: 'tdot' }), team.name);
    name.style.setProperty('--tc', team.color);
    return el('tr', { class: r.place === 1 && t.played ? 'lead' : '' },
      el('td', {}, `${r.place}.`), name, el('td', {}, r.played), el('td', {}, r.w), el('td', {}, r.d), el('td', {}, r.l),
      el('td', {}, `${r.gf}:${r.ga}`), el('td', {}, r.diff > 0 ? `+${r.diff}` : String(r.diff)), el('td', { class: 'pts' }, r.pts));
  }));
}
for (const [id, key] of [['#pts-win', 'win'], ['#pts-draw', 'draw'], ['#pts-loss', 'loss']]) {
  $(id).addEventListener('change', (e) => {
    const v = Math.max(0, Math.min(9, Math.floor(Number(e.target.value)) || 0));
    S.pts[key] = v;
    save();
    renderTable();
  });
}
function tableText() {
  const t = computeTable();
  return ['anpfiff · Tabelle', ...t.rows.map((r) => `${r.place}. ${t.tmap.get(r.id).name} – ${r.pts} Pkt. (${r.gf}:${r.ga}, ${r.played} Sp.)`)].join('\n');
}
$('.js-copy-table').addEventListener('click', () => copy(tableText(), 'Tabelle kopiert.'));

// ------------------------------------------------------------------
// Spieluhr
// ------------------------------------------------------------------
const PRESETS = [3, 5, 8, 10, 12, 15, 20, 25, 30];
let tickTimer = 0;
let wakeLock = null;
let halfFired = false;
let halfAt = 0;
let ended = false;
const CIRC = 2 * Math.PI * 90;

function remaining() {
  const t = S.timer;
  return t.endsAt ? Math.max(0, t.endsAt - Date.now()) : t.remaining;
}
const fmtClock = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function renderTimer() {
  const pre = $('#presets');
  if (!pre.children.length) {
    pre.append(...PRESETS.map((m) => el('button', { type: 'button', class: 'preset', dataset: { min: m }, onclick: () => setDuration(m * 60) }, `${m}′`)));
  }
  $$('.preset', pre).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.min) * 60 === S.timer.duration)));
  $('#opt-half').checked = S.timer.half;
  updateClock();
}

function updateClock() {
  const rem = remaining();
  const total = S.timer.duration * 1000;
  const running = !!S.timer.endsAt;
  // jede Ziffer in fester Breite, damit die schmale Anzeigeschrift beim Zählen nicht springt
  const txt = fmtClock(rem);
  const clockEl = $('.js-clock');
  clockEl.innerHTML = [...txt].map((ch) => `<span class="${ch === ':' ? 'c' : 'd'}">${ch}</span>`).join('');
  clockEl.setAttribute('aria-label', txt);
  $('.js-ring').style.strokeDashoffset = ended ? '0' : String(CIRC * (1 - rem / total));
  const clock = $('.clock');
  clock.classList.toggle('warn', running && rem <= 60000 && rem > 0);
  clock.classList.toggle('over', ended);
  $('.js-clock-state').textContent = ended ? 'Abpfiff!' : running ? (Date.now() - halfAt < 4000 ? 'Halbzeit!' : 'läuft') : rem < total ? 'Pause' : 'bereit';
  const go = $('.js-timer-go');
  go.querySelector('span').textContent = running ? 'Pause' : rem < total && !ended ? 'Weiter' : 'Start';
  go.querySelector('use').setAttribute('href', running ? '#i-pause' : '#i-play');
  const badge = $('.js-badge-timer');
  badge.textContent = running || ended ? fmtClock(rem) : '';
  badge.classList.toggle('live', running || ended);
}

function setDuration(sec) {
  if (S.timer.endsAt) return toast('Erst pausieren, dann die Dauer ändern.');
  S.timer.duration = Math.max(60, Math.min(99 * 60, sec));
  S.timer.remaining = S.timer.duration * 1000;
  ended = false;
  halfFired = false;
  save();
  sfx.click();
  renderTimer();
}

function startTimer() {
  if (ended || remaining() <= 0) resetTimer();
  S.timer.endsAt = Date.now() + S.timer.remaining;
  save();
  sfx.whistle();
  runTick();
  requestWake();
}
function pauseTimer() {
  if (!S.timer.endsAt) return;
  S.timer.remaining = remaining();
  S.timer.endsAt = null;
  save();
  clearInterval(tickTimer);
  releaseWake();
  updateClock();
}
function resetTimer() {
  clearInterval(tickTimer);
  S.timer.endsAt = null;
  S.timer.remaining = S.timer.duration * 1000;
  ended = false;
  halfFired = false;
  save();
  releaseWake();
  updateClock();
}
function runTick() {
  clearInterval(tickTimer);
  tickTimer = setInterval(onTick, 200);
  onTick();
}
function onTick() {
  const rem = remaining();
  const total = S.timer.duration * 1000;
  if (S.timer.half && !halfFired && rem <= total / 2 && rem > 0) {
    halfFired = true;
    halfAt = Date.now();
    sfx.half();
    navigator.vibrate?.([120, 80, 120]);
  }
  if (rem <= 0 && S.timer.endsAt) {
    S.timer.endsAt = null;
    S.timer.remaining = 0;
    ended = true;
    save();
    clearInterval(tickTimer);
    releaseWake();
    sfx.horn();
    navigator.vibrate?.([400, 200, 400, 200, 400]);
    toast('Abpfiff! Resultate im Spielplan eintragen.');
  }
  updateClock();
}

async function requestWake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    wakeLock = null; // nicht unterstützt oder nicht erlaubt – kein Problem
  }
}
function releaseWake() {
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.timer.endsAt) requestWake();
});

$('.js-timer-go').addEventListener('click', () => (S.timer.endsAt ? pauseTimer() : startTimer()));
$('.js-timer-reset').addEventListener('click', () => {
  resetTimer();
  sfx.click();
});
$('.js-min-minus').addEventListener('click', () => adjustMin(-1));
$('.js-min-plus').addEventListener('click', () => adjustMin(1));
function adjustMin(d) {
  if (S.timer.endsAt) {
    S.timer.endsAt = Math.max(Date.now() + 1000, S.timer.endsAt + d * 60000);
    S.timer.duration = Math.max(60, S.timer.duration + d * 60);
    save();
    updateClock();
  } else setDuration(S.timer.duration + d * 60);
}
$('#opt-half').addEventListener('change', (e) => {
  S.timer.half = e.target.checked;
  save();
});
$('.js-fullscreen').addEventListener('click', () => {
  const card = $('#timer-card');
  if (document.fullscreenElement) document.exitFullscreen?.();
  else card.requestFullscreen?.().catch(() => toast('Vollbild wird hier nicht unterstützt.'));
});
document.addEventListener('keydown', (e) => {
  if (S.tab !== 'timer' || e.target.closest('input, textarea, select, button') || document.querySelector('.overlay:not([hidden])')) return;
  if (e.key === ' ') {
    e.preventDefault();
    if (S.timer.endsAt) pauseTimer();
    else startTimer();
  } else if (e.key.toLowerCase() === 'r') resetTimer();
});

// ------------------------------------------------------------------
// Teilen per Link
// ------------------------------------------------------------------
function shareObject() {
  const idx = new Map(S.players.map((p, i) => [p.id, i]));
  const tIdx = new Map((S.plan?.teams || []).map((t, i) => [t.id, i]));
  return {
    v: 1,
    p: S.players.map((p) => [p.name, p.strength, p.tag || '', p.present ? 1 : 0]),
    t: (S.teams || []).map((t) => [t.name, TEAM_COLORS.indexOf(t.color), t.members.map((m) => idx.get(m)).filter((x) => x != null)]),
    s: S.plan ? { c: S.planOpts.courts, d: S.planOpts.double ? 1 : 0, f: S.plan.source === 'fixed' ? 1 : 0, t: S.plan.teams.map((t) => [t.name, TEAM_COLORS.indexOf(t.color)]), m: S.plan.slots.map((sl) => sl.map((m) => [tIdx.get(m.home), tIdx.get(m.away), m.court, m.hs, m.as])) } : null,
    x: [S.pts.win, S.pts.draw, S.pts.loss],
  };
}

function applyShare(o) {
  if (!o || o.v !== 1 || !Array.isArray(o.p)) throw new Error('Format');
  const next = fresh();
  next.muted = S.muted;
  next.timer = S.timer;
  next.players = o.p.map(([name, strength, tag, present]) => ({ id: uid(), name: String(name).slice(0, 24), strength: Math.min(5, Math.max(1, Number(strength) || 3)), tag: String(tag || '').slice(0, 16), present: !!present }));
  next.teams = o.t?.length ? o.t.map(([name, ci, members], i) => ({ id: uid(), name: String(name), color: TEAM_COLORS[ci] || TEAM_COLORS[i % 8], members: members.map((k) => next.players[k]?.id).filter(Boolean) })) : null;
  if (o.s) {
    // Spielplan-Teams: wenn sie aus „Teams“ stammen, dieselben IDs verwenden
    const fromTeams = !o.s.f && next.teams && next.teams.length === o.s.t.length;
    const pteams = o.s.t.map(([name, ci], i) => ({ id: fromTeams ? next.teams[i].id : `f${i}`, name: String(name), color: TEAM_COLORS[ci] || TEAM_COLORS[i % 8] }));
    next.plan = { source: fromTeams ? 'teams' : 'fixed', teams: pteams, slots: o.s.m.map((sl) => sl.map(([h, a, court, hs, as]) => ({ id: uid(), home: pteams[h].id, away: pteams[a].id, court, hs: Number.isFinite(hs) ? hs : null, as: Number.isFinite(as) ? as : null }))) };
    next.planOpts = { courts: o.s.c || 1, double: !!o.s.d, useFixed: !fromTeams };
    if (!fromTeams) next.fixedTeams = pteams.map((t) => t.name).join('\n');
  }
  if (Array.isArray(o.x)) next.pts = { win: o.x[0] ?? 3, draw: o.x[1] ?? 1, loss: o.x[2] ?? 0 };
  return next;
}

$('.js-share').addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}#d=${encodeShare(shareObject())}`;
  $('#share-url').value = url;
  $('.js-share-native').hidden = !navigator.share;
  openOverlay($('#ov-share'));
  setTimeout(() => $('#share-url').select(), 50);
});
$('.js-share-copy').addEventListener('click', () => copy($('#share-url').value, 'Link kopiert.'));
$('.js-share-native').addEventListener('click', () => {
  navigator.share?.({ title: 'anpfiff', text: 'Teams & Spielplan', url: $('#share-url').value }).catch(() => {});
});

let pendingImport = null;
function checkImport() {
  const m = location.hash.match(/^#d=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  try {
    pendingImport = applyShare(decodeShare(m[1]));
  } catch {
    toast('Der geteilte Link ist beschädigt.');
    history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  const p = pendingImport;
  const games = p.plan ? p.plan.slots.flat() : [];
  const played = games.filter((g) => Number.isFinite(g.hs) && Number.isFinite(g.as)).length;
  $('.js-import-info').textContent = `Im Link: ${p.players.length} Spieler${p.teams ? `, ${p.teams.length} Teams` : ''}${p.plan ? `, Spielplan mit ${games.length} Spielen (${played} gespielt)` : ''}. Deine aktuellen Daten auf diesem Gerät werden ersetzt.`;
  openOverlay($('#ov-import'));
}
$('.js-import-yes').addEventListener('click', () => {
  if (pendingImport) {
    S = pendingImport;
    save();
  }
  pendingImport = null;
  history.replaceState(null, '', location.pathname + location.search);
  closeOverlay($('#ov-import'));
  toast('Daten übernommen.');
  showTab(S.plan ? 'table' : S.teams ? 'teams' : 'players');
});
$('.js-import-no').addEventListener('click', () => {
  pendingImport = null;
  history.replaceState(null, '', location.pathname + location.search);
  closeOverlay($('#ov-import'));
});

// ------------------------------------------------------------------
// Diverses
// ------------------------------------------------------------------
async function copy(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    // Fallback: Textfeld markieren
    const ta = el('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(msg);
    } catch {
      toast('Kopieren nicht möglich.');
    }
    ta.remove();
  }
}

function syncMute() {
  $$('.js-mute').forEach((b) => {
    b.setAttribute('aria-label', S.muted ? 'Ton an' : 'Ton aus');
    b.setAttribute('aria-pressed', String(S.muted));
    b.querySelector('use').setAttribute('href', S.muted ? '#i-mute' : '#i-sound');
  });
}
$$('.js-mute').forEach((b) => b.addEventListener('click', () => {
  S.muted = !S.muted;
  audio.setMuted(S.muted);
  save();
  syncMute();
  if (!S.muted) sfx.click();
}));
$$('[data-open]').forEach((b) => b.addEventListener('click', () => openOverlay($(`#ov-${b.dataset.open}`))));
$$('.overlay [data-close]').forEach((b) => b.addEventListener('click', () => closeOverlay(b.closest('.overlay'))));
$$('.overlay').forEach((ov) => ov.addEventListener('click', (e) => {
  if (e.target === ov && ov.dataset.dismiss !== 'false') closeOverlay(ov);
}));

let resetArmed = 0;
$('.js-reset-all').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!resetArmed) {
    b.textContent = 'Wirklich alles löschen?';
    resetArmed = setTimeout(() => {
      resetArmed = 0;
      b.textContent = 'Alle Daten löschen';
    }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = 0;
  resetTimer();
  const muted = S.muted;
  S = fresh();
  S.muted = muted;
  save();
  b.textContent = 'Alle Daten löschen';
  closeOverlay($('#ov-help'));
  toast('Alle Daten gelöscht.');
  showTab('players');
});

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------
syncMute();
showTab(S.tab);
if (S.timer.endsAt) {
  // Seite neu geladen, während die Uhr lief → einfach weiterlaufen lassen
  if (S.timer.endsAt > Date.now()) runTick();
  else {
    S.timer.endsAt = null;
    S.timer.remaining = 0;
    ended = true;
    save();
  }
}
updateClock();
checkImport();

// Test-Hook für automatisierte Browser-Tests (nur mit ?debug)
if (new URLSearchParams(location.search).has('debug')) {
  window.__anpfiff = {
    get state() {
      return S;
    },
    showTab,
  };
}
