'use strict';

// Real browser regressions. All names and records below are synthetic.
// BASE_URL is the deployed app directory, e.g. https://example.test/pointage-pro/.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright');
const { createServer } = require('../scripts/serve.cjs');

const NOW = '2026-12-01T09:00:00.000Z';
const NEXT_DAY = '2026-12-02T09:00:00.000Z';
const TODAY = '01/12/2026';
const YESTERDAY = '30/11/2026';
const KEYS = {
  draft: 'agri_draft_v12', history: 'agri_history_v12',
  active: 'agri_last_active_date', theme: 'agri_theme'
};

function draft(count = 25) {
  return {
    headerInfo: { societe: 'FERME DE DÉMONSTRATION', company: 'Exemple', domaine: 'Parcelle de test' },
    inputs: { 'POSTE FIXE': 2, 'CONTRÔLEUR': 1, 'FAUX FIXE': 0, 'GARDIENS': 1 },
    teams: [{ name: 'Équipe Démonstration', type: 'maroc', ops: [{ name: 'Récolte', count, customCat: 'MO' }],
      startT: '', endT: '', matricule: 'EXEMPLE', depart: 'Dépôt de test', vehicleType: 'Minibus',
      transportMode: 'transport', serre: 'S01', showInTransport: true }],
    halfTeams: [{ name: 'Équipe Après-midi', type: 'maroc', ops: [{ name: 'Récolte', count: 4, customCat: 'MO' }],
      startT: '13:00', endT: '17:00', matricule: '', depart: '', vehicleType: '',
      transportMode: 'secteur', serre: 'S01', showInTransport: true }],
    extraInfo: { transfers: [], strangers: [], hires: { ancien: 0, nouveau: 0, af: 0 } },
    customOps: [], copyrightText: '@exemple', globalProduction: 500,
    productionData: { S01: 500 }, customLocations: ['S01'], includeHalfDayInRecap: false
  };
}

function report(count = 7) {
  return {
    raw: draft(count),
    stats: {
      full: { m_mo: count, m_ff: 1, m_pf: 2, m_gard: 1, a_mo: 0, a_enc: 0 },
      half: { mo: 4, enc: 0, count: 1, ops: { 'Récolte': 4 } },
      globalOps: { 'Récolte': count, 'Poste Fixe': 2, 'Contrôleur': 1, 'Gardiens': 1 },
      transportCounts: { 'Équipe Démonstration': count }
    }
  };
}

function seed(current = draft(), history = {}) {
  return {
    [KEYS.draft]: JSON.stringify(current), [KEYS.history]: JSON.stringify(history),
    [KEYS.active]: TODAY, [KEYS.theme]: 'light'
  };
}

async function downloadBytes(download) {
  assert.equal(await download.failure(), null, 'The browser download must complete');
  const stream = await download.createReadStream();
  assert.ok(stream, 'The completed download must be readable');
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

let server;
let browser;
let appBase;
let indexUrl;
let completed = 0;

async function session(values) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, locale: 'fr-FR', timezoneId: 'Africa/Casablanca',
    acceptDownloads: true, serviceWorkers: 'allow'
  });
  if (values) await context.addInitScript(({ values }) => {
    // Seed once per tab so a reload actually verifies persistence.
    if (!sessionStorage.getItem('pointage-browser-test-seeded')) {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
      sessionStorage.setItem('pointage-browser-test-seeded', '1');
    }
  }, { values });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(NOW));
  const errors = [];
  const dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });
  await page.goto(indexUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof createBackup === 'function' && document.getElementById('storage-status'));
  return {
    context, page, errors, dialogs,
    async close() {
      await context.close();
      assert.deepEqual(errors, [], 'No uncaught browser errors');
    }
  };
}

async function saved(page) {
  return page.evaluate(keys => ({
    draft: JSON.parse(localStorage.getItem(keys.draft) || 'null'),
    history: JSON.parse(localStorage.getItem(keys.history) || '{}'),
    active: localStorage.getItem(keys.active), theme: localStorage.getItem(keys.theme)
  }), KEYS);
}

async function editCount(page, selector, value) {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).press('Tab');
}

async function importFile(page, buffer, name = 'synthetic-backup.json') {
  const result = page.waitForEvent('dialog', {
    predicate: dialog => /Restauration terminée|Restauration annulée/.test(dialog.message()),
    timeout: 15000
  });
  await page.locator('#backup-file').setInputFiles({ name, mimeType: 'application/json', buffer });
  const dialog = await result;
  // Wait for the alert's accept handler to let the import function finish.
  await page.evaluate(() => true);
  return dialog.message();
}

async function scenario(name, action) {
  await action();
  completed += 1;
  console.log(`PASS ${name}`);
}

async function run() {
  if (process.env.BASE_URL) {
    const input = process.env.BASE_URL.endsWith('/') ? process.env.BASE_URL : `${process.env.BASE_URL}/`;
    appBase = new URL(input).href;
  } else {
    server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    appBase = `http://127.0.0.1:${server.address().port}/pointage-pro/`;
  }
  indexUrl = new URL('Index.html', appBase).href;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {})
  });

  await scenario('mobile counts survive reload and half-day totals are explicit', async () => {
    const s = await session(seed());
    try {
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '29');
      await editCount(s.page, '#input-pf', 5);
      assert.equal((await saved(s.page)).draft.inputs['POSTE FIXE'], 5);
      await s.page.reload({ waitUntil: 'load' });
      assert.equal(await s.page.locator('#input-pf').inputValue(), '5');
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '32');
      await s.page.evaluate(() => openNav());
      await s.page.locator('#sidebar-hd-toggle').check();
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '36');
      assert.equal((await saved(s.page)).draft.includeHalfDayInRecap, true);
    } finally { await s.close(); }
  });

  await scenario('repeated closure and next-day reopen preserve the closed report', async () => {
    const s = await session(seed());
    try {
      await s.page.evaluate(() => openNav());
      await s.page.locator('button[onclick="saveDay()"]').click();
      const first = await saved(s.page);
      assert.equal(first.history[TODAY].raw.teams[0].ops[0].count, 25);
      assert.equal(first.draft.teams[0].ops[0].count, 0);
      await s.page.locator('button[onclick="saveDay()"]').click();
      assert.deepEqual((await saved(s.page)).history[TODAY], first.history[TODAY]);
      await s.page.clock.setFixedTime(new Date(NEXT_DAY));
      await s.page.reload({ waitUntil: 'load' });
      const tomorrow = await saved(s.page);
      assert.equal(tomorrow.active, '02/12/2026');
      assert.deepEqual(tomorrow.history[TODAY], first.history[TODAY]);
      assert.equal(tomorrow.draft.teams[0].ops[0].count, 0);
    } finally { await s.close(); }
  });

  await scenario('a page left open overnight archives before the first new input', async () => {
    const s = await session(seed());
    try {
      await s.page.clock.setFixedTime(new Date(NEXT_DAY));
      await editCount(s.page, '#input-pf', 6);
      const state = await saved(s.page);
      assert.equal(state.active, '02/12/2026');
      assert.equal(state.history[TODAY].raw.inputs['POSTE FIXE'], 2);
      assert.equal(state.history[TODAY].raw.teams[0].ops[0].count, 25);
      assert.equal(state.draft.inputs['POSTE FIXE'], 6);
      assert.equal(await s.page.locator('#input-pf').inputValue(), '6', 'The first new-day input must also stay visible');
      assert.equal(state.draft.teams[0].ops[0].count, 0);
    } finally { await s.close(); }
  });

  await scenario('a complete downloaded backup restores draft, archives and settings on a new device', async () => {
    const initial = seed(draft(), { [YESTERDAY]: report(7) });
    initial[KEYS.theme] = 'dark';
    const original = await session(initial);
    let bytes;
    try {
      await original.page.evaluate(() => openNav());
      const downloading = original.page.waitForEvent('download');
      await original.page.locator('button[onclick="exportData()"]').click();
      bytes = await downloadBytes(await downloading);
      const backup = JSON.parse(bytes.toString('utf8'));
      assert.equal(backup.format, 'pointage-pro-backup');
      assert.equal(backup.version, 1);
      assert.equal(backup.draft.teams[0].ops[0].count, 25);
      assert.equal(backup.history[YESTERDAY].raw.teams[0].ops[0].count, 7);
      assert.equal(backup.activeDate, TODAY);
      assert.equal(backup.theme, 'dark');
    } finally { await original.close(); }
    const fresh = await session();
    try {
      assert.match(await importFile(fresh.page, bytes), /Restauration terminée/);
      const restored = await saved(fresh.page);
      assert.equal(restored.draft.teams[0].ops[0].count, 25);
      assert.equal(restored.history[YESTERDAY].raw.teams[0].ops[0].count, 7);
      assert.equal(restored.theme, 'dark');
      assert.equal(await fresh.page.locator('html').getAttribute('data-theme'), 'dark');
    } finally { await fresh.close(); }
  });

  await scenario('legacy archive imports retain existing reports and expose conflicting versions', async () => {
    const s = await session(seed(draft(), { [YESTERDAY]: report(7) }));
    try {
      const legacy = Buffer.from(JSON.stringify({ [YESTERDAY]: report(9) }));
      assert.match(await importFile(s.page, legacy), /Restauration terminée/);
      const state = await saved(s.page);
      assert.equal(state.draft.teams[0].ops[0].count, 25);
      assert.equal(state.history[YESTERDAY].raw.teams[0].ops[0].count, 7);
      assert.equal(state.history[YESTERDAY].revisions[0].raw.teams[0].ops[0].count, 9);
      await s.page.evaluate(date => showReport(date, readHistory()[date]), YESTERDAY);
      assert.equal(await s.page.locator('#archive-version option').count(), 2);
      await s.page.locator('#archive-version').selectOption('1');
      assert.match(await s.page.locator('#modal-body-container').innerText(), /EFFECTIF TOTAL : 13/);
    } finally { await s.close(); }
  });

  await scenario('invalid imports leave all persisted attendance records unchanged', async () => {
    const s = await session(seed(draft(), { [YESTERDAY]: report(7) }));
    try {
      const before = await s.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)]))));
      const invalid = [
        '{not json',
        JSON.stringify({ format: 'pointage-pro-backup', version: 999 }),
        JSON.stringify({ [YESTERDAY]: { stats: {}, raw: { teams: 'invalid' } } }),
        '{"__proto__":{"polluted":true}}'
      ];
      for (const content of invalid) {
        assert.match(await importFile(s.page, Buffer.from(content)), /Restauration annulée/);
        const after = await s.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)]))));
        assert.equal(after, before);
      }
    } finally { await s.close(); }
  });

  await scenario('imported names remain text in team cards and report exports', async () => {
    const s = await session();
    try {
      const incoming = draft(3);
      const name = '<img src=x onerror="window.__pointageInjected=1">';
      incoming.teams[0].name = name;
      incoming.headerInfo.societe = '<svg onload="window.__pointageInjected=2">';
      const payload = { format: 'pointage-pro-backup', version: 1, history: {}, draft: incoming,
        activeDate: TODAY, closedDate: null, theme: 'light' };
      assert.match(await importFile(s.page, Buffer.from(JSON.stringify(payload))), /Restauration terminée/);
      assert.equal(await s.page.locator('#teams-container img, #teams-container svg, #teams-container script').count(), 0);
      // textContent checks the actual literal text; CSS uppercases the visible
      // team title, so innerText would incorrectly reject a safely escaped name.
      assert.ok((await s.page.locator('#teams-container').textContent()).includes(name));
      await s.page.evaluate(() => showReport(todayString(), currentReport()));
      assert.equal(await s.page.locator('#modal-body-container img, #modal-body-container svg, #modal-body-container script').count(), 0);
      assert.equal(await s.page.evaluate(() => window.__pointageInjected), undefined);
      assert.equal((await saved(s.page)).draft.teams[0].name, name, 'Backup data keeps the original unescaped name');
    } finally { await s.close(); }
  });

  await scenario('offline reopening at the file and directory URLs preserves data and exports real PNG/PDF files', async () => {
    const s = await session(seed(draft(), { [YESTERDAY]: report(7) }));
    try {
      await s.page.locator('#offline-status[data-ready="true"]').waitFor({ timeout: 30000 });
      await s.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      if (process.env.SCREENSHOTS === '1') {
        const directory = path.join(__dirname, '..', 'docs', 'screenshots');
        await fs.mkdir(directory, { recursive: true });
        await s.page.screenshot({ path: path.join(directory, 'mobile.png'), animations: 'disabled' });
        await s.page.evaluate(() => openNav());
        await s.page.locator('#side-menu').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await s.page.screenshot({ path: path.join(directory, 'backup.png'), animations: 'disabled' });
        await s.page.evaluate(() => closeNav());
      }
      await s.context.setOffline(true);
      await s.page.reload({ waitUntil: 'load' });
      await s.page.locator('#offline-status[data-ready="true"]').waitFor();
      assert.equal((await saved(s.page)).draft.teams[0].ops[0].count, 25);
      assert.deepEqual(await s.page.evaluate(() => [typeof html2canvas, typeof html2pdf]), ['function', 'function']);
      await s.page.goto(appBase, { waitUntil: 'load' });
      await s.page.locator('#offline-status[data-ready="true"]').waitFor();
      assert.equal((await saved(s.page)).draft.teams[0].ops[0].count, 25);
      await s.page.evaluate(date => showReport(date, readHistory()[date]), YESTERDAY);

      const pngReady = s.page.waitForEvent('download', { timeout: 30000 });
      await s.page.evaluate(() => downloadArchiveImage());
      const png = await downloadBytes(await pngReady);
      assert.ok(png.length > 1000, 'PNG export is not empty');
      assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

      const pdfReady = s.page.waitForEvent('download', { timeout: 30000 });
      await s.page.evaluate(() => downloadArchivePDF());
      const pdf = await downloadBytes(await pdfReady);
      assert.ok(pdf.length > 1000, 'PDF export is not empty');
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    } finally { await s.close(); }
  });

  console.log(`Browser regressions passed: ${completed}/8`);
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
