// Logik-Tests ohne Browser: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamSizes, makeTeams, teamStats, roundRobin, packSlots, standings, encodeShare, decodeShare, pairKey } from '../js/logic.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const players = (n, seed = 1) => {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, strength: 1 + Math.floor(r() * 5), tags: r() < 0.25 ? ['zuspiel'] : [] }));
};

test('Teamgrössen unterscheiden sich höchstens um 1', () => {
  assert.deepEqual(teamSizes(10, 3), [4, 3, 3]);
  assert.deepEqual(teamSizes(12, 4), [3, 3, 3, 3]);
  assert.deepEqual(teamSizes(5, 2), [3, 2]);
});

test('jede Person landet genau einmal in einem Team', () => {
  for (const [n, k] of [[6, 2], [11, 3], [16, 4], [9, 4], [24, 8]]) {
    const ps = players(n, n * k);
    const teams = makeTeams(ps, k, { rnd: rng(7) });
    const all = teams.flat();
    assert.equal(all.length, n);
    assert.equal(new Set(all).size, n);
    const sizes = teams.map((t) => t.length).sort((a, b) => b - a);
    assert.deepEqual(sizes, teamSizes(n, k).sort((a, b) => b - a));
  }
});

test('Teams sind fair: Stärke-Summen liegen nah beieinander', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const ps = players(12, seed);
    const byId = new Map(ps.map((p) => [p.id, p]));
    const teams = makeTeams(ps, 3, { rnd: rng(seed) });
    const sums = teams.map((t) => teamStats(t, byId).sum);
    const spread = Math.max(...sums) - Math.min(...sums);
    assert.ok(spread <= 2, `Seed ${seed}: Summen ${sums.join('/')}`);
  }
});

test('Rollen werden verteilt', () => {
  const ps = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, strength: 3, tags: i < 3 ? ['zuspiel'] : [] }));
  const teams = makeTeams(ps, 3, { rnd: rng(3) });
  for (const t of teams) assert.equal(t.filter((id) => Number(id.slice(1)) < 3).length, 1);
});

test('fixierte Personen bleiben in ihrem Team', () => {
  const ps = players(10, 4);
  for (let s = 1; s <= 10; s++) {
    const teams = makeTeams(ps, 2, { pins: { p0: 1, p5: 0 }, rnd: rng(s) });
    assert.ok(teams[1].includes('p0'));
    assert.ok(teams[0].includes('p5'));
  }
});

test('Abwechslung: Wiederholungs-Paare werden vermieden, wenn es gleich fair geht', () => {
  const ps = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, strength: 3, tags: [] }));
  const prev = [['p0', 'p1', 'p2', 'p3'], ['p4', 'p5', 'p6', 'p7']];
  const teams = makeTeams(ps, 2, { prev, rnd: rng(11) });
  const same = teams.some((t) => prev.some((p) => p.every((id) => t.includes(id))));
  assert.equal(same, false);
});

test('Jeder gegen jeden: alle Paarungen genau einmal, Heimspiele ausgeglichen', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const ids = Array.from({ length: n }, (_, i) => `t${i}`);
    const games = roundRobin(ids);
    assert.equal(games.length, (n * (n - 1)) / 2);
    const seen = new Set(games.map((g) => pairKey(g.home, g.away)));
    assert.equal(seen.size, games.length);
    const home = new Map();
    games.forEach((g) => home.set(g.home, (home.get(g.home) || 0) + 1));
    const counts = ids.map((id) => home.get(id) || 0);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `n=${n}: ${counts}`);
  }
  assert.equal(roundRobin(['a', 'b', 'c', 'd'], true).length, 12);
});

test('Felder: nie mehr Spiele als Felder, kein Team doppelt im selben Durchgang', () => {
  for (const n of [4, 5, 6, 8, 9]) {
    for (const courts of [1, 2, 3]) {
      const ids = Array.from({ length: n }, (_, i) => `t${i}`);
      const games = roundRobin(ids);
      const slots = packSlots(games, courts);
      assert.equal(slots.flat().length, games.length);
      for (const s of slots) {
        assert.ok(s.length <= courts);
        const teams = s.flatMap((m) => [m.home, m.away]);
        assert.equal(new Set(teams).size, teams.length);
        s.forEach((m, i) => assert.equal(m.court, i + 1));
      }
    }
  }
});

test('Tabelle: Punkte, Differenz, direkter Vergleich', () => {
  const ids = ['a', 'b', 'c'];
  const m = [
    { home: 'a', away: 'b', hs: 2, as: 1 },
    { home: 'b', away: 'c', hs: 3, as: 0 },
    { home: 'c', away: 'a', hs: 1, as: 0 },
  ];
  const t = standings(ids, m);
  // alle 3 Punkte; Differenz: a 0, b +2, c −2 → b, a, c
  assert.deepEqual(t.rows.map((r) => r.id), ['b', 'a', 'c']);
  assert.equal(t.played, 3);
  // offene Spiele zählen nicht
  const t2 = standings(ids, [{ home: 'a', away: 'b', hs: null, as: null }]);
  assert.equal(t2.played, 0);
  assert.ok(t2.rows.every((r) => r.place === 1));
  // direkter Vergleich: x und z haben je 4 Punkte, Differenz 0 und 3 Tore –
  // z hat aber das direkte Duell gewonnen (1:0 und 2:2) und steht deshalb vorne
  const t3 = standings(['x', 'y', 'z'], [
    { home: 'x', away: 'y', hs: 1, as: 0 },
    { home: 'y', away: 'z', hs: 1, as: 0 },
    { home: 'z', away: 'x', hs: 1, as: 0 },
    { home: 'x', away: 'z', hs: 2, as: 2 },
  ]);
  assert.deepEqual(t3.rows.map((r) => r.id), ['z', 'x', 'y']);
  assert.deepEqual(t3.rows.map((r) => r.place), [1, 2, 3]);
});

test('Teilen-Link: Hin- und Rückweg, auch mit Umlauten', () => {
  const o = { p: [['Zoë Müller', 4, 'Läufer', 1]], n: [1, 2, 3] };
  assert.deepEqual(decodeShare(encodeShare(o)), o);
  assert.match(encodeShare(o), /^[A-Za-z0-9_-]+$/);
});
