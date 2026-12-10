// anpfiff – reine Logik ohne DOM (in Node testbar):
// faire Teams, Spielplan „Jeder gegen jeden“ mit mehreren Feldern, Tabelle mit Tiebreaks.

// ------------------------------------------------------------------
// Teams fair einteilen
// ------------------------------------------------------------------

/** Teamgrössen: unterscheiden sich höchstens um 1 */
export function teamSizes(n, k) {
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Kosten einer Einteilung (kleiner = fairer).
 * - Stärke: Abweichung jeder Teamsumme vom Sollwert (Teamgrösse × Durchschnitt)
 * - Rollen: jede Rolle möglichst gleichmässig über die Teams verteilt
 * - Wiederholung: Paare, die schon letztes Mal zusammen waren, kosten ein wenig
 */
export function teamCost(teams, byId, opts = {}) {
  const { strength = true, tags = true, prevPairs = null } = opts;
  const all = teams.flat();
  const avg = all.reduce((a, id) => a + byId.get(id).strength, 0) / (all.length || 1);
  let cost = 0;
  if (strength) {
    for (const t of teams) {
      const sum = t.reduce((a, id) => a + byId.get(id).strength, 0);
      cost += (sum - t.length * avg) ** 2;
    }
  }
  if (tags) {
    const totals = new Map();
    for (const id of all) for (const tg of byId.get(id).tags || []) totals.set(tg, (totals.get(tg) || 0) + 1);
    for (const [tg, total] of totals) {
      const ideal = total / teams.length;
      for (const t of teams) {
        const c = t.reduce((a, id) => a + ((byId.get(id).tags || []).includes(tg) ? 1 : 0), 0);
        cost += 2 * (c - ideal) ** 2;
      }
    }
  }
  if (prevPairs && prevPairs.size) {
    for (const t of teams) {
      for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (prevPairs.has(pairKey(t[i], t[j]))) cost += 0.35;
    }
  }
  return cost;
}

export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Paare aus einer früheren Einteilung (für „nicht schon wieder dieselben Teams“) */
export function pairsOf(teams) {
  const s = new Set();
  for (const t of teams || []) for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) s.add(pairKey(t[i], t[j]));
  return s;
}

/**
 * Teilt Spieler in k Teams ein.
 * @param {{id:string,strength:number,tags?:string[]}[]} players  nur anwesende Spieler
 * @param {number} k  Anzahl Teams
 * @param {{pins?:Object<string,number>, strength?:boolean, tags?:boolean, prev?:string[][], rnd?:()=>number, restarts?:number}} opts
 *   pins: Spieler-ID → Teamindex (bleibt fix)
 * @returns {string[][]} Teams als Listen von Spieler-IDs
 */
export function makeTeams(players, k, opts = {}) {
  const rnd = opts.rnd || Math.random;
  const pins = opts.pins || {};
  const byId = new Map(players.map((p) => [p.id, p]));
  const sizes = teamSizes(players.length, k);
  const prevPairs = opts.prev ? pairsOf(opts.prev) : null;
  const costOpts = { strength: opts.strength !== false, tags: opts.tags !== false, prevPairs };
  const restarts = opts.restarts ?? 40;
  const solutions = [];

  // Gepinnte Spieler, die nicht mehr passen (Team zu klein/zu viele Pins), werden frei
  const pinnedIn = Array.from({ length: k }, () => []);
  for (const p of players) {
    const t = pins[p.id];
    if (Number.isInteger(t) && t >= 0 && t < k && pinnedIn[t].length < sizes[t]) pinnedIn[t].push(p.id);
  }
  const pinned = new Set(pinnedIn.flat());
  const free = players.filter((p) => !pinned.has(p.id));

  for (let r = 0; r < restarts; r++) {
    // Start: nach Stärke (mit etwas Zufall) sortiert, dann Schlangen-Draft in freie Plätze
    const order = free.slice().sort((a, b) => b.strength - a.strength + (rnd() - 0.5) * 1.6);
    const teams = pinnedIn.map((t) => t.slice());
    let dir = 1;
    let ti = Math.floor(rnd() * k);
    for (const p of order) {
      let guard = 0;
      while (teams[ti].length >= sizes[ti] && guard++ < k * 2) {
        ti += dir;
        if (ti >= k || ti < 0) {
          dir = -dir;
          ti = Math.max(0, Math.min(k - 1, ti));
        }
      }
      teams[ti].push(p.id);
      ti += dir;
      if (ti >= k || ti < 0) {
        dir = -dir;
        ti = Math.max(0, Math.min(k - 1, ti));
      }
    }
    // Lokale Suche: Tausch zweier freier Spieler aus verschiedenen Teams, solange es fairer wird
    let cost = teamCost(teams, byId, costOpts);
    let improved = true;
    let rounds = 0;
    while (improved && rounds++ < 60) {
      improved = false;
      for (let a = 0; a < k; a++) {
        for (let b = a + 1; b < k; b++) {
          for (let i = 0; i < teams[a].length; i++) {
            if (pinned.has(teams[a][i])) continue;
            for (let j = 0; j < teams[b].length; j++) {
              if (pinned.has(teams[b][j])) continue;
              const x = teams[a][i];
              const y = teams[b][j];
              teams[a][i] = y;
              teams[b][j] = x;
              const c = teamCost(teams, byId, costOpts);
              if (c < cost - 1e-9) {
                cost = c;
                improved = true;
              } else {
                teams[a][i] = x;
                teams[b][j] = y;
              }
            }
          }
        }
      }
    }
    solutions.push({ teams, cost });
  }
  // Unter den besten Lösungen zufällig wählen → „Neu mischen“ liefert Abwechslung
  const best = Math.min(...solutions.map((s) => s.cost));
  const good = solutions.filter((s) => s.cost <= best + 0.6);
  return good[Math.floor(rnd() * good.length)].teams;
}

/** Kennzahlen eines Teams */
export function teamStats(ids, byId) {
  const sum = ids.reduce((a, id) => a + (byId.get(id)?.strength || 0), 0);
  return { sum, avg: ids.length ? sum / ids.length : 0, size: ids.length };
}

// ------------------------------------------------------------------
// Spielplan: Jeder gegen jeden (Kreis-Methode) und Verteilung auf Felder
// ------------------------------------------------------------------

/**
 * Paarungen nach der Kreis-Methode. Bei ungerader Anzahl hat pro Runde ein Team Pause.
 * @param {string[]} ids  Team-IDs
 * @param {boolean} double  Hin- und Rückrunde
 * @returns {{round:number, home:string, away:string}[]}
 */
export function roundRobin(ids, double = false) {
  const list = ids.slice();
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null); // Freilos
  const n = list.length;
  const games = [];
  let arr = list.slice();
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a == null || b == null) continue;
      // Heim/Auswärts abwechseln, damit niemand immer „links“ steht
      const swap = (r + i) % 2 === 1;
      games.push({ round: r, home: swap ? b : a, away: swap ? a : b });
    }
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  // Heimspiele ausgleichen: wer schon öfter „Heim“ war, tauscht die Seite
  const home = new Map();
  for (const g of games) {
    const hh = home.get(g.home) || 0;
    const ha = home.get(g.away) || 0;
    if (hh > ha) [g.home, g.away] = [g.away, g.home];
    home.set(g.home, (home.get(g.home) || 0) + 1);
  }
  if (double) {
    const first = games.length;
    for (let g = 0; g < first; g++) games.push({ round: games[g].round + n - 1, home: games[g].away, away: games[g].home });
  }
  return games;
}

/**
 * Verteilt Spiele auf Durchgänge mit höchstens `courts` parallelen Spielen.
 * Ein Team spielt nie zweimal im selben Durchgang. Reihenfolge der Runden bleibt erhalten.
 * @returns {{home:string, away:string, court:number}[][]}  Durchgänge
 */
export function packSlots(games, courts = 1) {
  const slots = [];
  let minSlot = 0; // erster Durchgang, in dem noch ein Feld frei ist
  for (const g of games) {
    let s = minSlot;
    for (;;) {
      if (!slots[s]) slots[s] = [];
      const busy = slots[s].some((m) => m.home === g.home || m.away === g.home || m.home === g.away || m.away === g.away);
      if (!busy && slots[s].length < courts) break;
      s++;
    }
    slots[s].push({ home: g.home, away: g.away, court: slots[s].length + 1 });
    while (minSlot < slots.length && slots[minSlot] && slots[minSlot].length >= courts) minSlot++;
  }
  return slots.filter((s) => s && s.length);
}

// ------------------------------------------------------------------
// Tabelle
// ------------------------------------------------------------------

/**
 * @param {string[]} ids  Team-IDs
 * @param {{home:string,away:string,hs:number|null,as:number|null}[]} matches
 * @param {{win:number,draw:number,loss:number}} pts
 * @param {(id:string)=>string} nameOf  für die alphabetische Sortierung als letzter Tiebreak
 */
export function standings(ids, matches, pts = { win: 3, draw: 1, loss: 0 }, nameOf = (id) => id) {
  const row = new Map(ids.map((id) => [id, { id, played: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  const done = matches.filter((m) => Number.isFinite(m.hs) && Number.isFinite(m.as) && row.has(m.home) && row.has(m.away));
  for (const m of done) {
    const h = row.get(m.home);
    const a = row.get(m.away);
    h.played++;
    a.played++;
    h.gf += m.hs;
    h.ga += m.as;
    a.gf += m.as;
    a.ga += m.hs;
    if (m.hs > m.as) {
      h.w++;
      a.l++;
      h.pts += pts.win;
      a.pts += pts.loss;
    } else if (m.hs < m.as) {
      a.w++;
      h.l++;
      a.pts += pts.win;
      h.pts += pts.loss;
    } else {
      h.d++;
      a.d++;
      h.pts += pts.draw;
      a.pts += pts.draw;
    }
  }
  // Direkter Vergleich: Punkte nur aus Spielen der beiden betroffenen Teams
  const h2h = (x, y) => {
    let px = 0;
    let py = 0;
    for (const m of done) {
      if ((m.home === x && m.away === y) || (m.home === y && m.away === x)) {
        const xs = m.home === x ? m.hs : m.as;
        const ys = m.home === x ? m.as : m.hs;
        if (xs > ys) px += pts.win;
        else if (xs < ys) py += pts.win;
        else {
          px += pts.draw;
          py += pts.draw;
        }
      }
    }
    return py - px;
  };
  const rows = [...row.values()].map((r) => ({ ...r, diff: r.gf - r.ga }));
  rows.sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.gf - a.gf || h2h(a.id, b.id) || nameOf(a.id).localeCompare(nameOf(b.id), 'de'));
  // Plätze vergeben (punktgleich nach allen Kriterien = gleicher Platz)
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.place = prev && prev.pts === r.pts && prev.diff === r.diff && prev.gf === r.gf && h2h(prev.id, r.id) === 0 ? prev.place : i + 1;
  });
  return { rows, played: done.length, total: matches.length };
}

// ------------------------------------------------------------------
// Teilen per Link (Base64url, ohne Server)
// ------------------------------------------------------------------
export function encodeShare(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeShare(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
