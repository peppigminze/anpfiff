// Browser-Test für anpfiff: Spieler, Teams (fair, tauschen, fixieren), Spielplan, Tabelle, Uhr, Teilen, Mobile.
// Voraussetzung (einmalig): npm i --no-save playwright && npx playwright install chromium
// Aufruf: python3 -m http.server 8080 &  node tools/smoke.mjs http://localhost:8080/
// Optional: CHROME_PATH=/pfad/zu/chrome, falls ein installiertes Chrome statt des Playwright-Chromiums laufen soll.
import fs from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8080/').replace(/\/?$/, '/') + 'index.html';
fs.mkdirSync('tools/shots', { recursive: true });
const OUT = 'tools/shots/ap';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const errors = [];
const log = (...a) => console.log('[test]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${mobile ? 'm' : 'd'}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${mobile ? 'm' : 'd'}] PAGEERROR ${e.message}`));
  return { ctx, page };
}
const st = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__anpfiff.state)));

let shareUrl = '';
{
  const { ctx, page } = await newPage({ width: 1280, height: 860 }, false);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await sleep(500);
  await page.screenshot({ path: `${OUT}-d-welcome.png` });
  await page.click('.js-demo');
  await sleep(300);
  // eigener Spieler
  await page.fill('#add-name', 'Rafael');
  await page.click('#add-strength button:nth-child(5)');
  await page.fill('#add-tag', 'Libero');
  await page.press('#add-name', 'Enter');
  await sleep(200);
  let s = await st(page);
  log('Spieler:', s.players.length, '| Rafael:', JSON.stringify(s.players.find((p) => p.name === 'Rafael')));
  // Anwesenheit umschalten (Gian fehlt)
  await page.click('.prow:has-text("Gian") .toggle');
  // Stärke per Sterne ändern (Mia → 3)
  await page.click('.prow:has-text("Mia") .stars-input button:nth-child(3)');
  // Bearbeiten + Löschen + Rückgängig
  await page.click('.prow:has-text("Jonas") .pname');
  await page.click('.js-edit-delete');
  await sleep(200);
  log('nach Löschen:', (await st(page)).players.length);
  await page.click('#toasts .toast button');
  await sleep(200);
  s = await st(page);
  log('nach Rückgängig:', s.players.length, '| dabei:', s.players.filter((p) => p.present).length, '| Mia:', s.players.find((p) => p.name === 'Mia').strength);
  await page.screenshot({ path: `${OUT}-d-players.png`, fullPage: true });

  // Teams
  await page.click('#t-teams');
  await page.click('.js-step-plus'); // 3 Teams
  await page.click('.js-make-teams');
  await sleep(600);
  s = await st(page);
  const byId = new Map(s.players.map((p) => [p.id, p]));
  const sums = s.teams.map((t) => t.members.reduce((a, id) => a + byId.get(id).strength, 0));
  const roles = s.teams.map((t) => t.members.filter((id) => byId.get(id).tag).map((id) => byId.get(id).tag).join('/'));
  log('Teams:', s.teams.map((t) => t.members.length).join(','), '| Stärke:', sums.join(','), '| Rollen:', roles.join(' · '));
  await page.screenshot({ path: `${OUT}-d-teams.png`, fullPage: true });
  // Tauschen: erste Person Team 1 ↔ erste Person Team 2
  const a = s.teams[0].members[0], b = s.teams[1].members[0];
  await page.click('.team:nth-child(1) .mem:nth-child(1) .mname');
  await sleep(100);
  await page.screenshot({ path: `${OUT}-d-teams-select.png` });
  await page.click('.team:nth-child(2) .mem:nth-child(1) .mname');
  await sleep(200);
  s = await st(page);
  log('Getauscht:', s.teams[0].members.includes(b) && s.teams[1].members.includes(a));
  // Fixieren und neu mischen
  const pinnedId = s.teams[2].members[0];
  await page.click('.team:nth-child(3) .mem:nth-child(1) .pin');
  for (let i = 0; i < 3; i++) { await page.click('.js-make-teams'); await sleep(150); }
  s = await st(page);
  log('Fixiert bleibt in Team 3:', s.teams[2].members.includes(pinnedId));
  // Team umbenennen
  await page.click('.team:nth-child(1) .team-name');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Die Blitze');
  await page.keyboard.press('Enter');
  await sleep(100);
  log('Teamname:', (await st(page)).teams[0].name);

  // Spielplan
  await page.click('.js-to-plan');
  await sleep(300);
  await page.click('.js-courts-plus');
  await page.click('.js-make-plan');
  await sleep(300);
  s = await st(page);
  log('Spielplan Durchgänge:', s.plan.slots.length, '| Spiele:', s.plan.slots.flat().length, '| Felder:', s.plan.slots.map((x) => x.length).join(','));
  // Resultate eintragen (Tab-Navigation testet, dass der Fokus bleibt)
  const inputs = page.locator('.score input');
  await inputs.nth(0).click();
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1');
  const focusedIsSecond = await page.evaluate(() => document.activeElement === document.querySelectorAll('.score input')[1]);
  await page.keyboard.press('Tab');
  await page.keyboard.type('2');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2');
  log('Fokus bleibt beim Tippen:', focusedIsSecond);
  await sleep(200);
  await page.screenshot({ path: `${OUT}-d-plan.png`, fullPage: true });

  // Tabelle
  await page.click('#t-table');
  await sleep(300);
  const rows = await page.$$eval('#standings tbody tr', (trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ')));
  log('Tabelle:', rows.join(' | '));
  await page.screenshot({ path: `${OUT}-d-table.png` });

  // Uhr
  await page.click('#t-timer');
  await sleep(200);
  await page.click('.preset:has-text("3′")');
  await page.click('.js-timer-go');
  await sleep(1300);
  const running = await page.textContent('.js-clock');
  await page.click('.js-timer-go');
  log('Uhr nach ~1,3 s:', running, '| Zustand:', await page.textContent('.js-clock-state'));
  await page.screenshot({ path: `${OUT}-d-timer.png` });
  // Ende simulieren
  await page.evaluate(() => { const t = window.__anpfiff.state.timer; t.remaining = 1200; });
  await page.click('.js-timer-go');
  await sleep(1800);
  log('Uhr am Ende:', await page.textContent('.js-clock'), await page.textContent('.js-clock-state'));
  await page.screenshot({ path: `${OUT}-d-timer-end.png` });

  // Teilen
  await page.click('.js-share');
  await sleep(200);
  shareUrl = await page.inputValue('#share-url');
  log('Teilen-Link Länge:', shareUrl.length);
  await page.screenshot({ path: `${OUT}-d-share.png` });
  await page.keyboard.press('Escape');
  await page.click('[data-open="help"]');
  await sleep(200);
  await page.screenshot({ path: `${OUT}-d-help.png` });
  await ctx.close();
}

// Import in einem frischen Browser
{
  const { ctx, page } = await newPage({ width: 1280, height: 860 }, false);
  await page.goto(shareUrl.replace('index.html#', 'index.html?debug#'), { waitUntil: 'load' });
  await sleep(400);
  log('Import-Dialog:', await page.isVisible('#ov-import'), '|', (await page.textContent('.js-import-info')).slice(0, 90));
  await page.click('.js-import-yes');
  await sleep(300);
  const s = await st(page);
  log('Importiert:', s.players.length, 'Spieler,', s.teams?.length, 'Teams,', s.plan?.slots.flat().length, 'Spiele, Resultate:', s.plan?.slots.flat().filter((m) => m.hs != null).length, '| Hash weg:', !(await page.evaluate(() => location.hash)));
  await ctx.close();
}

// Mobile
{
  const { ctx, page } = await newPage({ width: 390, height: 844 }, true);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await sleep(400);
  await page.screenshot({ path: `${OUT}-m-welcome.png` });
  await page.tap('.js-demo');
  await sleep(200);
  await page.screenshot({ path: `${OUT}-m-players.png` });
  await page.tap('#t-teams');
  await page.tap('.js-make-teams');
  await sleep(500);
  await page.screenshot({ path: `${OUT}-m-teams.png` });
  await page.tap('.js-to-plan');
  await sleep(400);
  await page.screenshot({ path: `${OUT}-m-plan.png` });
  await page.tap('#t-timer');
  await sleep(300);
  await page.screenshot({ path: `${OUT}-m-timer.png` });
  await ctx.close();
}

await browser.close();
console.log('Fehler in der Konsole:', errors.length ? errors : 'keine');
process.exit(errors.length ? 1 : 0);
