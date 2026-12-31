'use strict';

// Real Chromium DOM/canvas/PDF regressions with synthetic data. Native scenarios
// emulate only Android's bundled asset loader and document bridge; they do not
// claim to test an Android WebView, file chooser, or a signed in-place upgrade.
// Run `npm run build:web` first. SCREENSHOTS=1 saves synthetic mobile captures.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright');
const { createServer, types } = require('../scripts/serve.cjs');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'dist', 'web');
const NATIVE_ORIGIN = 'https://appassets.androidplatform.net';
const NATIVE_PREFIX = '/assets/';
const NATIVE_URL = NATIVE_ORIGIN + NATIVE_PREFIX + 'index.html';
const OFFLINE_PROBE_URL = 'https://pointage-network-probe.invalid/offline-check';
const NOW = '2026-12-01T09:00:00.000Z';
const TOMORROW = '2026-12-02T09:00:00.000Z';
const TODAY_KEY = '01/12/2026';
const TOMORROW_KEY = '02/12/2026';
const YESTERDAY_KEY = '30/11/2026';
const KEYS = { draft: 'agri_draft_v12', history: 'agri_history_v12', active: 'agri_last_active_date', theme: 'agri_theme' };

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
  const raw = draft(count);
  return {
    raw,
    stats: {
      full: { m_mo: count, m_ff: 1, m_pf: 2, m_gard: 1, a_mo: 0, a_enc: 0 },
      half: { mo: 4, enc: 0, count: 1, ops: { 'Récolte': 4 } },
      header: raw.headerInfo, extra: raw.extraInfo,
      globalOps: { 'Récolte': count, 'Poste Fixe': 2, 'Contrôleur': 1, 'Gardiens': 1 },
      transportCounts: { 'Équipe Démonstration': count }, rendement: []
    }
  };
}

function seed(current = draft(), history = {}) {
  return { [KEYS.draft]: JSON.stringify(current), [KEYS.history]: JSON.stringify(history),
    [KEYS.active]: TODAY_KEY, [KEYS.theme]: 'dark' };
}

let browser;
let server;
let webUrl;
let completed = 0;

async function session(values, { native = true } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    locale: 'fr-FR', timezoneId: 'Africa/Casablanca', acceptDownloads: true,
    reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const unexpectedRequests = [];
  const requests = [];
  let networkProbeActive = false;
  let networkProbeRequests = 0;
  if (native) {
    // Mirrors PointageActivity.shouldInterceptRequest: these bytes live inside
    // the APK and are available even when there is no network connection.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (networkProbeActive && url.href === OFFLINE_PROBE_URL) {
        networkProbeRequests += 1;
        // Let the browser attempt this one controlled request. Fulfilling or
        // aborting it here would test the route mock instead of offline mode.
        await route.continue();
        return;
      }
      requests.push(url.href);
      if (url.origin !== NATIVE_ORIGIN || !url.pathname.startsWith(NATIVE_PREFIX)) {
        unexpectedRequests.push(url.href);
        await route.abort('internetdisconnected');
        return;
      }
      const filename = path.resolve(WEB, decodeURIComponent(url.pathname.slice(NATIVE_PREFIX.length)));
      if (!filename.startsWith(WEB + path.sep)) {
        unexpectedRequests.push(url.href);
        await route.abort('accessdenied');
        return;
      }
      try {
        const body = await fs.readFile(filename);
        await route.fulfill({ status: 200, contentType: types[path.extname(filename)] || 'application/octet-stream', body });
      } catch {
        unexpectedRequests.push('Missing bundled asset: ' + url.href);
        await route.fulfill({ status: 404, body: '' });
      }
    });
    await context.setOffline(true);
  } else {
    const origin = new URL(webUrl).origin;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      requests.push(url.href);
      if (url.origin !== origin) {
        unexpectedRequests.push(url.href);
        await route.abort('internetdisconnected');
      } else await route.continue();
    });
  }
  await context.addInitScript(({ values, native }) => {
    // Reloads must read persisted edits, not reapply the initial fixture.
    if (!sessionStorage.getItem('pointage-test-seeded')) {
      for (const [key, value] of Object.entries(values || {})) localStorage.setItem(key, value);
      sessionStorage.setItem('pointage-test-seeded', '1');
    }
    if (native) {
      window.__nativeFiles = [];
      window.__openBackupCalls = 0;
      window.PointageAndroid = {
        saveFile(filename, mime, base64) { window.__nativeFiles.push({ filename, mime, base64 }); },
        openBackup() { window.__openBackupCalls += 1; }
      };
    }
  }, { values, native });
  const page = await context.newPage();
  // Reapply after the target exists; Chromium versions differ in how a new
  // target inherits the context's initial network emulation state.
  if (native) await context.setOffline(true);
  const errors = [];
  const dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(native ? NATIVE_URL : webUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof createBackup === 'function' && document.getElementById('s-grand-total'));
  await page.evaluate(() => document.fonts.ready);
  return {
    context, page, requests, dialogs,
    async assertNetworkOffline() {
      assert.ok(native, 'Network probe is only used for the native asset simulation');
      const probe = await context.newPage();
      try {
        await context.setOffline(true);
        networkProbeActive = true;
        const before = networkProbeRequests;
        // A separate top-level navigation avoids the app's connect-src CSP.
        // Require the actual offline error, not a DNS failure from .invalid.
        await assert.rejects(
          probe.goto(OFFLINE_PROBE_URL, { waitUntil: 'domcontentloaded', timeout: 10000 }),
          /net::ERR_INTERNET_DISCONNECTED/,
          'An unmocked external request must fail because the browser is offline'
        );
        assert.equal(networkProbeRequests, before + 1, 'The controlled network probe reached the browser network stack');
      } finally {
        networkProbeActive = false;
        await probe.close();
      }
    },
    async close() {
      await context.close();
      assert.deepEqual(errors, [], 'No uncaught browser errors');
      assert.deepEqual(unexpectedRequests, [], 'Every resource must come from the bundled app assets');
    }
  };
}

async function stored(page) {
  return page.evaluate(keys => ({
    draft: JSON.parse(localStorage.getItem(keys.draft) || 'null'),
    history: JSON.parse(localStorage.getItem(keys.history) || '{}'),
    active: localStorage.getItem(keys.active), theme: localStorage.getItem(keys.theme)
  }), KEYS);
}

async function storageSnapshot(page) {
  return page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));
}

async function view(page, name) {
  if (name === 'half') {
    await page.locator('.mobile-nav [data-view="main"]').click();
    await page.locator("#view-main [onclick=\"switchView('half')\"]").click();
  } else await page.locator(`.mobile-nav [data-view="${name}"]`).click();
  assert.ok(await page.locator(`#view-${name}`).isVisible());
}

async function editCount(page, selector, value) {
  if (selector === '#input-pf' && !await page.locator(selector).isVisible()) {
    await page.locator('[data-work-panel="people"]').click();
  }
  await page.locator(selector).fill(String(value));
  await page.locator(selector).press('Tab');
}

async function nativeFile(page, click) {
  const before = await page.evaluate(() => window.__nativeFiles.length);
  await click();
  await page.waitForFunction(count => window.__nativeFiles.length > count, before, { timeout: 60000 });
  const file = await page.evaluate(index => window.__nativeFiles[index], before);
  assert.match(file.filename, /^[a-zA-Z0-9_.-]{1,100}$/, 'Native bridge accepts this filename');
  assert.ok(file.base64.length < 32 * 1024 * 1024, 'Export fits the native bridge limit');
  return { ...file, bytes: Buffer.from(file.base64, 'base64') };
}

async function restoreThroughNativePicker(page, text, choice = 'use') {
  await view(page, 'archives');
  const before = await page.evaluate(() => window.__openBackupCalls);
  await page.locator('button[onclick="chooseArchiveBackup()"]').click();
  assert.equal(await page.evaluate(() => window.__openBackupCalls), before + 1);
  const opened = await page.evaluate(encoded => importPointageFile(encoded, false), Buffer.from(text).toString('base64'));
  if (opened && choice && await page.locator('#restoreModal').isVisible()) {
    await page.locator('#restore-' + choice).click();
    assert.equal(await page.locator('#restoreModal').isVisible(), false);
  }
  return opened;
}

async function downloadBytes(download) {
  assert.equal(await download.failure(), null);
  const stream = await download.createReadStream();
  assert.ok(stream);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function scenario(name, action) {
  await action();
  completed += 1;
  console.log(`PASS ${name}`);
}

async function run() {
  await fs.access(path.join(WEB, 'vendor', 'html2pdf.bundle.min.js'));
  if (process.env.BASE_URL) webUrl = new URL('index.html', process.env.BASE_URL.endsWith('/') ? process.env.BASE_URL : process.env.BASE_URL + '/').href;
  else {
    server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    webUrl = `http://127.0.0.1:${server.address().port}/index.html`;
  }
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });

  await scenario('a configured receiver can preview, cancel and resume the incoming work without closing today', async () => {
    const s = await session(seed({headerInfo:{domaine:'Q15'}}));
    try {
      const p = s.page;
      const backup = await p.evaluate(() => createBackup());
      backup.draft = draft(7);
      backup.draft.headerInfo = {domaine:'Q15'};
      const before = await storageSnapshot(p);
      await restoreThroughNativePicker(p, JSON.stringify(backup), null);
      assert.match(await p.locator('#restore-source').textContent(), /Q15.*2 équipes · 11 prs.*à part · 4 prs/);
      assert.match(await p.locator('#restore-local').textContent(), /0 équipe · 0 prs/);
      await p.locator('#restoreModal').getByText('Annuler', {exact:true}).click();
      assert.deepEqual(await storageSnapshot(p), before);
      await restoreThroughNativePicker(p, JSON.stringify(backup));
      assert.ok(await p.locator('#view-main').isVisible());
      assert.ok(await p.locator('#teams-container .team-card').first().isVisible());
      await p.reload();
      const saved = await stored(p);
      assert.equal(saved.draft.teams[0].ops[0].count,7);
      assert.equal(saved.draft.halfTeams[0].ops[0].count,4);
      assert.equal(saved.draft.globalProduction,500);
      assert.equal(saved.history[TODAY_KEY].kind,'before-restore');
    } finally { await s.close(); }
  });

  await scenario('previously imported work can be resumed from the selected archive version and undone', async () => {
    const s = await session(seed(draft(18),{[TODAY_KEY]:report(32)}));
    try {
      const p = s.page;
      const backup = await p.evaluate(() => createBackup());
      backup.draft = draft(7);
      await restoreThroughNativePicker(p,JSON.stringify(backup),'keep');
      assert.equal((await stored(p)).draft.teams[0].ops[0].count,18);
      await p.reload();
      await view(p,'archives');
      await p.locator('#archive-list button').first().click();
      assert.match(await p.locator('#archive-version option').nth(1).textContent(),/Saisie importée/);
      await p.locator('#archive-version').selectOption('1');
      await p.locator('#archive-resume').click();
      assert.match(await p.locator('#restore-source').textContent(), /11 prs/);
      assert.equal(await p.locator('#restore-keep').isVisible(),false);
      await p.locator('#restore-use').click();
      assert.ok(await p.locator('#view-main').isVisible());
      assert.equal((await stored(p)).draft.teams[0].ops[0].count,7);
      await p.reload();
      await view(p,'archives');
      await p.locator('#archive-list button').first().click();
      assert.match(await p.locator('#archive-version option').nth(2).textContent(),/Avant restauration/);
      await p.locator('#archive-version').selectOption('2');
      await p.locator('#archive-resume').click();
      await p.locator('#restore-use').click();
      const saved = await stored(p);
      assert.equal(saved.draft.teams[0].ops[0].count,18);
      assert.equal(saved.history[TODAY_KEY].raw.teams[0].ops[0].count,32);
      assert.equal(saved.history[TODAY_KEY].revisions.length,2);
    } finally { await s.close(); }
  });

  await scenario('field memory collects all names, keeps quantities voluntary and remembers provider vehicles', async () => {
    const data = draft();
    data.headerInfo = {domaine:'Q15'};
    const s = await session(seed(data));
    try {
      const p = s.page;
      await p.evaluate(() => {
        const snapshot = names => {
          const raw = newDraft();
          raw.headerInfo = {domaine:'Q15'};
          raw.declarations.hours = {...newDeclaration('hours'),rows:names.map(name => ({name,hours:'2',task:''}))};
          raw.declarations.engines = {...newDeclaration('engines'),rows:['Atlas','Sud'].map((provider,i) =>
            ({provider, machine:i?'Tracteur':'Camion citerne',plate:i?'12345 | A | 14':'34567 | B | 33',operation:'Arrosage',unit:'voyage',quantity:'6'}))};
          return {raw,stats:summarizeDraft(raw)};
        };
        localStorage.setItem(STORAGE.history, JSON.stringify({'27/11/2026':snapshot(['A','B']),
          '28/11/2026':snapshot(['A','B','C']), '29/11/2026':snapshot(['D'])}));
      });
      await view(p,'fiches');
      await p.click('#open-declarations');
      await p.click('.declaration-link[data-kind=hours]');
      await p.click('#declaration-memory summary');
      assert.equal(await p.locator('.memory-choices label').count(),4);
      await p.click('[data-command=select-memory]');
      await p.click('[data-command=add-memory]');
      assert.equal(await p.locator('#declaration-rows [data-key=name]').count(),4);
      assert.equal(await p.locator('[data-key=hours]').first().inputValue(),'');
      await p.click('#declaration-memory summary');
      await p.selectOption('#declaration-copy-date','1');
      await p.click('[data-command=copy-memory]');
      assert.equal(await p.locator('[data-key=hours]').count(),3);
      assert.equal(await p.inputValue('#declaration-date'),'2026-12-01');
      await p.locator('[data-key=hours]').first().fill('3');
      assert.equal(await p.evaluate(() => readHistory()['28/11/2026'].raw.declarations.hours.rows[0].hours),'2');
      await p.click('#declaration-back');
      await p.click('.declaration-link[data-kind=engines]');
      await p.selectOption('[data-recent=provider]','Sud');
      assert.equal(await p.locator('[data-recent=machine] option').count(),2);
      await p.selectOption('[data-recent=machine]',{index:1});
      assert.equal(await p.inputValue('[data-key=machine]'),'Tracteur');
      assert.equal(await p.inputValue('[data-key=plate]'),'12345 | A | 14');
      assert.equal(await p.inputValue('[data-key=quantity]'),'');
      await p.fill('[data-key=provider]','Nouveau');
      assert.equal(await p.inputValue('[data-key=provider]'),'Nouveau');
    } finally { await s.close(); }
  });

  await scenario('supervisors move within a count, detailed recruits and host teams can be different', async () => {
    const data = draft(28);
    data.teams[0].type = 'africain';
    data.headerInfo = {domaine:'Q15'};
    const s = await session(seed(data));
    try {
      const p = s.page;
      const total = await p.textContent('#s-grand-total');
      await view(p,'main');
      await p.click('#teams-container .operation-count');
      await p.fill('.supervision-value','2');
      await p.click('#countModal [type=submit]');
      assert.equal(await p.textContent('#s-a-mo'),'26');
      assert.equal(await p.textContent('#s-a-enc'),'2');
      assert.equal(await p.textContent('#s-m-ff'),'1');
      assert.deepEqual(await p.locator('#day-workforce dt').allTextContents(),
        ['Main-d’œuvre','Postes fixes','Faux fixes','Gardiens']);
      assert.deepEqual(await p.locator('#day-workforce dd').allTextContents(),['26','2','3','1']);
      assert.equal(await p.textContent('#s-grand-total'),'32');
      await p.click('[data-work-panel=movements]');
      await p.getByRole('button',{name:'+ Embauche détaillée'}).click();
      await p.selectOption('#mov-type','OUVRIER');
      await p.fill('#input-mov-qty','3');
      await p.selectOption('#mov-recruit-kind','subsaharienne');
      await p.selectOption('#mov-host-kind','marocaine');
      await p.fill('#mov-team-name','Atlas');
      await p.click('#movementModal [type=submit]');
      assert.match(await p.textContent('#summary-hires'),/Recrues subsahariennes · Équipe marocaine · Atlas · 3 prs/);
      await p.click('#movements-input-list .mov-edit');
      assert.equal(await p.inputValue('#mov-host-kind'),'marocaine');
      await p.selectOption('#mov-host-kind','subsaharienne');
      await p.click('#movementModal [type=submit]');
      assert.equal(await p.textContent('#s-grand-total'),total);
      assert.equal(await p.evaluate(()=>appData.extraInfo.hireEntries.length),1);
      assert.match(await p.textContent('#summary-hires'),/Équipe subsaharienne/);
    } finally { await s.close(); }
  });
  await scenario('three saved mixes, J-1 export, archive and fresh reuse on a different day', async () => {
    const s = await session(seed({headerInfo:{domaine:'Q15'}}));
    try {
      const p = s.page;
      p.setDefaultTimeout(11000);
      await p.setViewportSize({width:320,height:655});
      const open = async () => {
        await view(p,'fiches');
        await p.click('#open-declarations');
        await p.click('.declaration-link[data-kind=products]');
      };
      const mix = i => p.click('[data-mix="' + i + '"]');
      const quantity = '[data-key=quantity]';
      await open();
      assert.equal(await p.inputValue('#declaration-date'),'2026-11-30');
      await mix(1);
      await p.fill('[data-key=product]','Produit libre');
      for (const [slot, value] of [[1,'0,08'],[2,'1.35'],[3,'9,7']]) {
        if (slot !== 1) {
          await mix(slot);
          assert.equal(await p.inputValue(quantity), '');
          assert.equal(await p.inputValue('[data-key=product]'), 'Produit libre');
        }
        await p.fill(quantity,value);
        await p.click('[data-command=remember]');
        assert.match(await p.textContent('#declaration-mix-status'),/mémorisé pour Q15/);
      }
      await mix(2);
      assert.equal(await p.inputValue(quantity),'1.35');
      await p.fill(quantity,'0,12');
      await p.click('[data-custom-tab=preview]');
      const preview = await p.textContent('#custom-preview');
      assert.match(preview,/30 novembre 2026[\s\S]*Produit libre0,12 kg[\s\S]*CFQ15/);
      assert.ok(await p.locator('#customModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      const png = await nativeFile(p,()=>p.click('.custom-exports button:first-child'));
      assert.match(png.filename,/30-11-2026-/);
      const height = await p.locator('#custom-preview .fiche').evaluate(el => Math.round(el.offsetHeight*1080/el.offsetWidth));
      assert.equal(png.bytes.readUInt32BE(20),height);
      await p.click('[data-custom-tab=text]');
      const text = await p.innerText('#custom-message');
      assert.match(text,/30 novembre 2026 • Q15[\s\S]*Produit libre : 0,12 kg/);
      await p.evaluate(() => {window.PointageAndroid.copyText = text => window.__copied = text;});
      await p.click('.custom-exports button:nth-child(2)');
      assert.equal(await p.evaluate(()=>window.__copied),text);
      await p.reload();
      await open();
      assert.equal(await p.inputValue(quantity),'0,12');
      assert.equal(await p.evaluate(()=>mixFor(appData,2).rows[0].quantity),'1.35');
      await p.click('#customModal .modal-heading button:last-child');
      await p.click('button[onclick="saveDay()"]');
      const closed = await stored(p);
      assert.equal(closed.draft.mixPresets.length,3);
      assert.equal(closed.draft.declarations.products.rows[0].quantity,'');
      assert.equal(closed.history[TODAY_KEY].raw.declarations.products.date,YESTERDAY_KEY);
      assert.equal(closed.history[TODAY_KEY].raw.mixPresets.length,0);
      await view(p,'archives');
      await p.click('#archive-list button');
      await p.click('#archive-declarations');
      await p.click('.declaration-link[data-kind=products]');
      assert.equal(await p.isVisible('[data-custom-tab=edit]'),false);
      assert.equal(await p.textContent('#custom-preview'),preview);
      await p.click('[data-custom-tab=text]');
      assert.equal(await p.innerText('#custom-message'),text);
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await open();
      assert.equal(await p.inputValue('#declaration-date'),'2026-12-01');
      for (const [slot, expected] of [[3,'9,7'],[1,'0,08'],[2,'1.35']]) {
        await mix(slot);
        assert.equal(await p.inputValue(quantity),expected);
      }
      await p.click('.declaration-dates button:nth-child(2)');
      await p.click('[data-custom-tab=text]');
      assert.match(await p.innerText('#custom-message'),/2 décembre 2026 • Q15[\s\S]*1,35 kg/);
      assert.equal(await p.textContent('#s-grand-total'),'0');
    } finally { await s.close(); }
  });

  await scenario('field reports support blank cases, durations, early exits, fuel and residents at phone width', async () => {
    const data = draft(10);
    data.headerInfo = {domaine:'Q15'};
    data.localPeople = [{name:'A',group:'douar',role:'Ouvrier',present:true,id:'a',origin:''},
      {name:'B',group:'secteur',role:'Gardien',present:true,id:'b',origin:'Q07'},
      {name:'Z',group:'douar',role:'Ouvrier',present:false,id:'z',origin:''}];
    const s = await session(seed(data));
    try {
      const p = s.page;
      p.setDefaultTimeout(11000);
      await p.setViewportSize({width:320,height:670});
      const before = await p.textContent('#s-grand-total');
      await view(p,'fiches');
      await p.click('#open-declarations');
      assert.equal(await p.locator('.declaration-link').count(),7);
      const tab = key => p.click('[data-custom-tab='+key+']');
      const field = (key,value) => p.locator('#declaration-rows [data-key='+key+']').last().fill(value);
      const choose = (key,value) => p.selectOption('#declaration-rows [data-key='+key+']',value);
      for (const [kind, result] of Object.entries({
        engines:/Engin A[\s\S]*1234 \| A \| 01[\s\S]*2 voyages/,
        hours:/Total des heures : 3 h 30/,
        works:/4 prs[\s\S]*Installation[\s\S]*150 m/,
        fuel:/Consommation[\s\S]*Gasoil : 0 L[\s\S]*Stock final[\s\S]*Essence : 7,5 L/,
        absence:/B · FF · Gardien : Sortie anticipée · 14h05/,
        residents:/Douar[\s\S]*A[\s\S]*Secteur[\s\S]*B · Gardien · Venu de Q07/
      })) {
        await p.click('.declaration-link[data-kind='+kind+']');
        if (['engines','hours','works','absence'].includes(kind)) {
          await tab('text');
          assert.match(await p.innerText('#custom-message'),/R\.A\.S/);
          await tab('edit');
        }
        if (kind === 'engines') {
          await field('machine','Engin A');
          await field('plate','1234_a_1');
          await field('quantity','2');
        } else if (kind === 'hours') {
          await field('name','A');
          await field('hours','1,5');
          await p.click('[data-command=add]');
          await field('name','B');
          await field('hours','2');
        } else if (kind === 'works') {
          await field('people','4');
          await field('operation','Installation');
          await field('progress','150 m');
        } else if (kind === 'fuel') {
          await field('dieselUsed','0');
          await field('petrolStock','7,5');
        } else if (kind === 'absence') {
          await field('name','B');
          await field('role','Gardien');
          await choose('category','FF');
          await choose('event','Sortie anticipée');
          await field('time','14:05');
        } else await p.check('[data-option=roles]');
        assert.ok(await p.locator('#customModal').evaluate(el => el.scrollWidth <= el.clientWidth));
        await tab('preview');
        if (kind === 'engines') {
          const png = await nativeFile(p,()=>p.click('.custom-exports button:first-child'));
          const height = await p.locator('#custom-preview .fiche').evaluate(el=>Math.round(el.offsetHeight*1080/el.offsetWidth));
          assert.equal(png.bytes.readUInt32BE(20),height);
        }
        await tab('text');
        const message = await p.innerText('#custom-message');
        assert.match(message,result);
        assert.doesNotMatch(message,/R\.A\.S|\nZ\n/);
        await p.click('#declaration-back');
      }
      await p.click('#customModal .modal-heading button:last-child');
      assert.equal(await p.textContent('#s-grand-total'),before);
      await p.click('#open-custom');
      assert.ok(await p.isVisible('#custom-title'));
      assert.equal(await p.isVisible('#declaration-list'),false);
    } finally { await s.close(); }
  });

  await scenario('custom cards combine daily teams and free fields, save templates and reopen original exports offline', async () => {
    const data = draft(18);
    data.headerInfo = { domaine: 'Q15' };
    data.copyrightText = '';
    data.teams[0].type = 'africain';
    data.teams[0].name = 'Nord';
    data.teams.push({ ...data.teams[0], name: 'Sud', ops: [{name:'Récolte', count:12, customCat:'MO'}] });
    const s = await session(seed(data));
    try {
      const p = s.page;
      p.setDefaultTimeout(7500);
      await p.setViewportSize({width: 320, height: 660});
      await view(p, 'fiches');
      await p.click('#open-custom');
      await p.click('[data-custom-tab=preview]');
      assert.equal(await p.isDisabled('.custom-exports button:first-child'), true);
      await p.click('[data-custom-tab=edit]');
      await p.fill('#custom-title', 'Suivi');
      await p.fill('#custom-rows [data-field=label]', 'Lot');
      await p.fill('#custom-rows [data-field=value]', 'B-13');
      await p.selectOption('#custom-source', 'subTeams');
      await p.click('.custom-insert button:last-child');
      await p.fill('#custom-rows textarea', 'Note interne');
      await p.click('.custom-row:last-child [data-action=tools]');
      await p.click('.custom-row:last-child [data-action=toggle]');
      await p.click('.custom-row:first-child [data-action=tools]');
      await p.click('.custom-row:first-child [data-action=down]');
      await p.click('#custom-settings summary');
      await p.selectOption('#custom-format', 'square');
      await p.uncheck('#custom-signature');
      await p.reload();
      await view(p, 'fiches');
      await p.click('#open-custom');
      await p.click('#custom-settings summary');
      await p.click('#custom-clone');
      assert.equal(await p.locator('#custom-choice option').count(), 2);
      await p.click('#custom-settings summary');
      await p.click('#custom-delete');
      assert.equal(await p.inputValue('#custom-title'), 'Suivi');
      await p.click('[data-custom-tab=preview]');
      const preview = await p.textContent('#custom-preview');
      assert.match(preview, /Équipes subsahariennesNord18 prsSud12 prsTotal30 prsLotB-13/);
      assert.doesNotMatch(preview, /Note interne|CFQ15|africain/i);
      assert.ok(await p.locator('#customModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      const file = await nativeFile(p, () => p.click('.custom-exports button:first-child'));
      assert.match(file.filename, /^fiche-Suivi-01-12-2026-/);
      assert.deepEqual([file.bytes.readUInt32BE(16), file.bytes.readUInt32BE(20)], [1080,1080]);
      await p.click('[data-custom-tab=text]');
      const text = await p.textContent('#custom-message');
      assert.match(text, /1 décembre 2026 • Q15[\s\S]*Total : 30 prs[\s\S]*Lot : B-13/);
      assert.doesNotMatch(text, /Note interne|CFQ15/);
      await p.evaluate(() => {
        window.PointageAndroid.copyText = text => window.__copied = text;
        window.PointageAndroid.shareText = text => window.__shared = text;
      });
      await p.click('.custom-exports button:nth-child(2)');
      await p.click('.custom-exports button:last-child');
      assert.equal(await p.evaluate(() => window.__copied), text);
      assert.equal(await p.evaluate(() => window.__shared), text);
      await p.click('#customModal .modal-heading button:last-child');
      await p.click('button[onclick="saveDay()"]');
      assert.equal((await stored(p)).draft.customCards[0].rows[1].value, '');
      await view(p, 'archives');
      await p.click('#archive-list button');
      await p.click('#archive-custom');
      assert.equal(await p.isVisible('[data-custom-tab=edit]'), false);
      assert.equal(await p.textContent('#custom-preview'), preview);
      await p.click('[data-custom-tab=text]');
      assert.equal(await p.textContent('#custom-message'), text);
    } finally { await s.close(); }
  });

  await scenario('optional descriptions survive edits of legacy hires, transfers, exports and archives', async () => {
    const data = draft();
    data.headerInfo = { domaine: 'Q15' };
    data.extraInfo.hireEntries = [{type: 'ÉQUIPE', count: 11, team: ''}];
    data.extraInfo.transfers = [{type: 'ÉQUIPE', count: 3, headcount: 44, location: 'Q14', team: ''}];
    const s = await session(seed(data));
    try {
      const p = s.page;
      await p.setViewportSize({width: 320, height: 660});
      const attendance = await p.textContent('#s-grand-total');
      const edit = i => p.locator('#movements-input-list .mov-edit').nth(i).click();
      const save = () => p.click('#movementModal [type=submit]');
      const kind = label => p.selectOption('#mov-type', { label });
      const summary = () => p.textContent('#summary-hires');
      assert.equal(await summary(), 'Équipe · 11 prs');
      await view(p, 'main');
      await p.click('[data-work-panel="movements"]');
      await edit(1);
      await kind('Équipe subsaharienne');
      assert.equal(await p.inputValue('#input-mov-qty'), '11');
      assert.equal(await p.isVisible('#input-mov-effectif'), false);
      assert.equal(await p.isVisible('#mov-loc'), false);
      await save();
      assert.equal(await summary(), 'Équipe subsaharienne · 11 prs');
      await edit(0);
      await kind('Équipe marocaine');
      assert.equal(await p.inputValue('#input-mov-effectif'), '44');
      await save();
      assert.match(await p.textContent('#summary-transfers'), /Vers Q14 · 3 Éq marocaines · 44 prs/);
      await p.reload();
      await view(p, 'main');
      await p.click('[data-work-panel="movements"]');
      await edit(0);
      assert.equal(await p.inputValue('#mov-type'), 'marocaine');
      await kind('Équipe');
      await save();
      assert.equal(await p.textContent('#summary-transfers'), 'Transféré : Vers Q14 · 3 Éq · 44 prs');
      assert.deepEqual((await stored(p)).draft.extraInfo.transfers, data.extraInfo.transfers);
      await edit(0);
      await kind('Équipe marocaine');
      await save();
      await p.getByRole('button', { name: '+ Embauche détaillée' }).click();
      await kind('Équipe');
      await p.fill('#input-mov-qty', '9');
      await save();
      assert.equal(await p.textContent('#s-grand-total'), attendance);
      assert.deepEqual(await p.locator('#summary-hires div').allTextContents(), ['Équipe subsaharienne · 11 prs', 'Équipe · 9 prs']);
      assert.deepEqual(await p.evaluate(() => {
        const t = document.createElement('template');
        t.innerHTML = buildAtlasCard('embauche-transfert', workingDate, currentReport());
        return [...t.content.querySelectorAll('.movement li')].map(li => [li.querySelector('strong')?.textContent || '', li.querySelector('.amount').textContent]);
      }), [['Équipe subsaharienne', '11 prs'], ['Équipe', '9 prs'], ['', 'R.A.S'], ['Vers Q14', '3 Éq marocaines · 44 prs']]);
      await view(p, 'fiches');
      const image = await nativeFile(p, () => p.getByRole('button', { name: 'Exporter les mouvements en PNG' }).click());
      assert.equal(image.mime, 'image/png');
      await p.click('button[onclick="saveDay()"]');
      await view(p, 'archives');
      await p.click('#archive-list button');
      const archived = await p.textContent('#modal-body-container');
      assert.match(archived, /Équipe subsaharienne · 11 prs/);
      assert.match(archived, /3 Éq marocaines · 44 prs/);
      assert.doesNotMatch(archived, /Équipe complète/);
    } finally { await s.close(); }
  });

  await scenario('Sub-Saharan teams card follows the group of each team, never counting movements twice', async () => {
    const data = draft(11);
    data.headerInfo = { domaine: 'Q15' };
    data.extraInfo.hireEntries = [{type:'ÉQUIPE', teamKind:'subsaharienne', team:'Équipe Démonstration', count:11}];
    data.teams.push({type: 'africain', name: 'Groupe B', ops: [{name:'Encadrement', count:1}, {name:'Couture', count:8}]},
      {type: 'africain', name: 'Absents', ops: [{name:'Récolte', count:0}]});
    const s = await session(seed(data));
    try {
      const p = s.page;
      const total = await p.textContent('#s-grand-total');
      assert.equal(await p.textContent('#africain-sum-total'), '9 prs');
      await view(p, 'main');
      await p.click('[aria-controls="team-edit-full-0"]');
      await p.selectOption('#team-edit-full-0 [name=teamType]', 'africain');
      await p.click('#team-edit-full-0 [type=submit]');
      await p.reload();
      await view(p, 'fiches');
      assert.equal(await p.textContent('#s-grand-total'), total);
      assert.equal(await p.textContent('#africain-sum-total'), '20 prs');
      assert.deepEqual(await p.locator('#africain-summary-list .hd-sum-data').allTextContents(), ['11 prs','9 prs']);
      assert.deepEqual(await p.evaluate(() => {
        const t = document.createElement('template');
        t.innerHTML = buildAtlasCard('equipes-africaines', workingDate, currentReport());
        return [...t.content.querySelectorAll('tbody tr, tfoot tr')].map(row => [...row.cells].map(c => c.textContent));
      }), [['Équipe Démonstration','11 prs'], ['Groupe B','9 prs'], ['Total effectif','20 prs']]);
      const image = await nativeFile(p, () => p.getByRole('button', { name: 'Exporter les équipes subsahariennes en PNG' }).click());
      assert.match(image.filename, /^equipes-subsahariennes-/);
      assert.ok(image.bytes.length > 1000);
    } finally { await s.close(); }
  });

  await scenario('team movements can include an optional total without changing daily attendance', async () => {
    const data = draft();
    data.extraInfo.strangers = ['Étrangers : 1 ÉQUIPE De Q07 · Équipe Démo'];
    const s = await session(seed(data));
    try {
      const p = s.page;
      p.setDefaultTimeout(8000);
      await p.setViewportSize({width: 320, height: 660});
      const attendance = () => p.textContent('#s-grand-total');
      const movements = () => p.click('[data-work-panel="movements"]');
      const headcount = p.locator('#input-mov-effectif');
      const save = () => p.click('#movementModal [type=submit]');
      const edit = i => p.locator('#movements-input-list .mov-edit').nth(i).click();
      const amounts = () => p.evaluate(() => {
        const template = document.createElement('template');
        template.innerHTML = buildAtlasCard('embauche-transfert', workingDate, currentReport());
        return [...template.content.querySelectorAll('.movement .amount')].map(n => n.textContent);
      });
      const before = await attendance();
      await view(p, 'main');
      await movements();
      await p.click('#field-movements [onclick*=transfert]');
      assert.equal(await headcount.isVisible(), false);
      await p.selectOption('#mov-type', 'ÉQUIPE');
      await p.fill('#input-mov-qty', '2');
      for (const value of ['-1', '0', '1.5']) {
        await headcount.fill(value);
        assert.equal(await headcount.evaluate(el => el.checkValidity()), false);
      }
      await headcount.fill('37');
      await p.selectOption('#mov-loc', 'Q18');
      assert.ok(await p.locator('#movementModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      await save();
      await p.click('#field-movements [onclick*=etranger]');
      await p.selectOption('#mov-type', 'ÉQUIPE');
      assert.equal(await headcount.inputValue(), '');
      await p.fill('#input-mov-qty', '3');
      await p.selectOption('#mov-loc', 'Autre');
      await p.fill('#mov-loc-custom', 'Nord');
      await save();
      assert.deepEqual(await amounts(), ['R.A.S', '1 Éq', '3 Éq', '2 Éq · 37 prs']);
      assert.equal((await stored(p)).draft.extraInfo.strangers[1].headcount, null);
      await p.reload();
      await view(p, 'main');
      await movements();
      await edit(2);
      assert.equal(await p.inputValue('#mov-loc-custom'), 'Nord');
      await headcount.fill('46');
      await save();
      await edit(1);
      assert.equal(await p.inputValue('#mov-team-name'), 'Équipe Démo');
      assert.equal(await p.inputValue('#mov-loc'), 'Q07');
      await headcount.fill('12');
      await save();
      assert.deepEqual(await amounts(), ['R.A.S', '1 Éq · 12 prs', '3 Éq · 46 prs', '2 Éq · 37 prs']);
      await edit(1);
      await headcount.fill('');
      await save();
      await p.getByRole('button', { name: '+ Embauche détaillée' }).click();
      await p.selectOption('#mov-type', 'ÉQUIPE');
      assert.equal(await headcount.isDisabled(), true);
      await p.click('#movementModal .modal-heading button');
      assert.equal(await attendance(), before);
      assert.match(await p.textContent('#summary-transfers'), /Vers Q18 · 2 Éq · 37 prs/);
      assert.match(await p.textContent('#summary-strangers'), /De Nord · 3 Éq · 46 prs/);
      assert.deepEqual(await amounts(), ['R.A.S', '1 Éq', '3 Éq · 46 prs', '2 Éq · 37 prs']);
      await view(p, 'fiches');
      const file = await nativeFile(p, () => p.getByRole('button', { name: 'Exporter les mouvements en PNG' }).click());
      assert.match(file.filename, /^embauche-transfert-/);
      assert.ok(file.bytes.length > 1000);
      await p.click('button[onclick="saveDay()"]');
      await view(p, 'archives');
      await p.click('#archive-list button');
      const reportText = await p.textContent('#modal-body-container');
      assert.match(reportText, /2 Éq · 37 prs/);
      assert.match(reportText, /3 Éq · 46 prs/);
    } finally { await s.close(); }
  });

  await scenario('recap titles are independent in the card, WhatsApp, reopened drafts and recent vouchers', async () => {
    const trip = { no: 1, variety: 'E.S', plate: '12345-A-34', departure: '12:10', amountMilli: 339000, rejectMilli: 0, extra: [] };
    const bon = { kind: 'shipment', title: 'Bon de livraison', unit: 'kg', deliveryDate: YESTERDAY_KEY, trips: [trip],
      hidden: { one: [], all: ['plate', 'departure', 'count'] } };
    const s = await session(seed({ headerInfo: { domaine: 'Q15' }, vouchers: [bon] }));
    try {
      const p = s.page;
      p.setDefaultTimeout(7000);
      await p.setViewportSize({ width: 320, height: 660 });
      const heading = () => p.textContent('#voucher-preview .mast h2');
      const summary = () => p.click('#voucher-trips button:first-child');
      const rename = async title => {
        await p.click('#recap-title-edit');
        await p.fill('#recap-title-input', title);
        await p.click('#recap-title-save');
      };
      await view(p, 'fiches');
      await p.click('#open-bons');
      assert.equal(await heading(), bon.title);
      assert.ok(!await p.isVisible('#recap-title-edit'));
      await summary();
      assert.equal(await heading(), 'Récapitulatif des livraisons');
      await p.click('#recap-title-edit');
      assert.ok(await p.locator('#recapTitleModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      await p.fill('#recap-title-input', 'Essai');
      await p.click('#recapTitleModal .icon-button');
      assert.deepEqual((await stored(p)).draft.vouchers, [bon]);
      const title = 'Récolte du jour – Myrtilles';
      await rename(title);
      assert.equal(await heading(), title);
      assert.deepEqual((await stored(p)).draft.vouchers, [{ ...bon, recapTitle: title }]);
      await p.click('#trip-add');
      assert.equal(await p.inputValue('#trip-form [name=title]'), bon.title);
      await p.fill('#trip-form [name=amount]', '369');
      await p.click('#trip-form [type=submit]');
      assert.equal(await heading(), bon.title);
      await p.click('#trip-edit');
      await p.fill('#trip-form [name=title]', 'Bon corrigé');
      await p.click('#trip-form [type=submit]');
      await p.reload();
      await p.click('#open-bons');
      assert.equal(await heading(), title);
      const message = await p.textContent('#voucher-message');
      assert.equal(message.split(title).length, 2);
      assert.match(message, /30 nov. 2026[\s\S]*\*Voyage 01\*[\s\S]*\*Voyage 02\*[\s\S]*Total : 708 kg/);
      assert.doesNotMatch(message, /Bon corrigé|Bon de livraison/);
      await p.evaluate(() => { window.PointageAndroid.shareText = text => window.__shared = text; });
      await p.click('#voucher-exports button:last-child');
      assert.equal(await p.evaluate(() => window.__shared), message);
      const file = await nativeFile(p, () => p.click('#voucher-exports button:first-child'));
      assert.match(file.filename, /recap-30-11-2026-/);
      await p.click('#voucher-trips button:last-child');
      assert.match(await p.textContent('#voucher-message'), /Bon corrigé – Voyage 02/);
      assert.equal(await heading(), 'Bon corrigé');
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await p.click('#open-bons');
      await p.click('#recent-list .recent-info');
      assert.equal(await heading(), title);
      await rename('Bilan de récolte');
      const report = (await stored(p)).history[TODAY_KEY];
      assert.equal(report.raw.vouchers[0].recapTitle, 'Bilan de récolte');
      assert.equal(report.raw.vouchers[0].title, 'Bon corrigé');
      assert.equal(report.revisions[0].raw.vouchers[0].recapTitle, title);
      await p.click('#voucher-today');
      await p.click('#voucher-kinds [onclick*=shipment]');
      await p.fill('#trip-form [name=amount]', '77');
      await p.click('#trip-form [type=submit]');
      await summary();
      assert.equal(await heading(), 'Bilan de récolte');
      await p.click('#recap-title-edit');
      await p.click('#recap-title-reset');
      await p.click('#recap-title-save');
      assert.equal(await heading(), 'Récapitulatif des livraisons');
      await p.click('#voucherModal .modal-heading .icon-button');
      await view(p, 'archives');
      await p.click('#archive-list button');
      await p.click('#archive-bons');
      assert.equal(await heading(), 'Bilan de récolte');
      await rename('Pour cet export');
      assert.equal(await heading(), 'Pour cet export');
      assert.deepEqual((await stored(p)).history[TODAY_KEY], report);
    } finally { await s.close(); }
  });

  await scenario('correct a legacy two-trip voucher once for its recap, individual trips, share and PNG', async () => {
    const first = { no: 1, variety: 'E.S', plate: '12345-A-34', departure: '12:10', amountMilli: 339000, rejectMilli: 0, extra: [] };
    const trips = [first, { ...first, no: 2, departure: '16:20', amountMilli: 936000, rejectMilli: 80000 }];
    const bon = { kind: 'shipment', title: 'Myrtilles', unit: 'kg', trips, hidden: { one: [], all: ['plate', 'departure', 'count'] } };
    const s = await session(seed({ headerInfo: { domaine: 'Q15' }, vouchers: [bon], inputs: { GARDIENS: 3 } }));
    try {
      const p = s.page;
      p.setDefaultTimeout(7000);
      await p.setViewportSize({ width: 320, height: 650 });
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click('#voucher-trips button:last-child');
      await p.click('#voucher-trips button:first-child');
      const before = await stored(p);
      const initialDraft = await p.evaluate(() => cloneData(appData));
      await p.click('#voucher-date-button');
      await p.click('#voucher-yesterday');
      assert.match(await p.innerText('#voucher-date-scope'), /2 voyages/);
      assert.equal(await p.inputValue('#voucher-date-input'), '2026-11-30');
      assert.ok(await p.locator('#voucherDateModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      await p.click('#voucherDateModal .icon-button');
      assert.deepEqual(await stored(p), before);
      await p.click('#voucher-date-button');
      await p.click('#voucher-yesterday');
      await p.click('#voucher-date-apply');
      assert.equal(await p.innerText('#voucher-date'), '30 novembre 2026');
      assert.match(await p.textContent('#voucher-preview'), /30 novembre 2026[\s\S]*1 275 kg/);
      const recap = await p.textContent('#voucher-message');
      assert.match(recap, /30 nov. 2026.*Q15[\s\S]*Voyage 01[\s\S]*Voyage 02[\s\S]*Total : 1 275 kg/);
      await p.evaluate(() => {
        window.PointageAndroid.copyText = text => window.__copied = text;
        window.PointageAndroid.shareText = text => window.__shared = text;
      });
      await p.click('#voucher-exports button:nth-child(2)');
      await p.click('#voucher-exports button:last-child');
      assert.deepEqual(await p.evaluate(() => [window.__copied, window.__shared]), [recap, recap]);
      const png = await nativeFile(p, () => p.click('#voucher-exports button:first-child'));
      assert.match(png.filename, /recap-30-11-2026-/);
      const after = await stored(p);
      assert.deepEqual(after, { ...before, draft: { ...initialDraft, vouchers: [{ ...bon, deliveryDate: YESTERDAY_KEY }] } });
      await p.reload();
      await p.click('#open-bons');
      assert.equal(await p.textContent('#voucher-message'), recap);
      for (const child of [2, 3]) {
        await p.click('#voucher-trips button:nth-child(' + child + ')');
        assert.match(await p.textContent('#voucher-message'), /30 nov. 2026/);
      }
      await p.click('#trip-add');
      assert.match(await p.innerText('#trip-date'), /30 novembre 2026/);
      await p.click('#trip-date-button');
      await p.click('#voucher-now');
      await p.click('#voucher-date-apply');
      await p.click('#tripModal .icon-button');
      assert.deepEqual(await stored(p), after);
      await p.click('#voucher-new');
      await p.click('#voucher-kinds [onclick*=shipment]');
      assert.match(await p.innerText('#trip-date'), /1 décembre 2026/);
      await p.fill('#trip-form [name=amount]', '50');
      await p.click('#trip-form [type=submit]');
      assert.match(await p.textContent('#voucher-message'), /1 déc. 2026[\s\S]*50 kg/);
      await p.click('#voucher-date-button');
      await p.click('#voucher-yesterday');
      await p.click('#voucher-date-apply');
      assert.ok(await p.isVisible('#voucher-date-error'));
      await p.click('#voucherDateModal .icon-button');
      await p.selectOption('#voucher-series', '0');
      assert.equal(await p.textContent('#voucher-message'), recap);
      assert.equal((await stored(p)).draft.vouchers.length, 2);
    } finally { await s.close(); }
  });

  await scenario('a chosen delivery date survives identity entry, rollover, late trips and archive corrections', async () => {
    const s = await session(seed({}));
    try {
      const p = s.page;
      p.setDefaultTimeout(7000);
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click('#voucher-kinds [onclick*=shipment]');
      await p.click('#trip-date-button');
      await p.fill('#voucher-date-input', '2026-11-28');
      await p.click('#voucher-date-apply');
      await p.fill('#trip-form [name=amount]', '123');
      await p.click('#trip-form [type=submit]');
      const png = await nativeFile(p, async () => {
        await p.click('#voucher-exports button:first-child');
        assert.equal(await p.innerText('#identity-date'), '28 novembre 2026');
        await p.fill('#identityModal [name=farm]', 'Q07');
        await p.click('#identityModal [value=save]');
      });
      assert.match(png.filename, /voyage-01-28-11-2026-/);
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await p.click('#open-bons');
      assert.match(await p.innerText('#recent-list'), /28 novembre 2026 · Q07/);
      await p.click('#recent-list .btn-add');
      assert.match(await p.innerText('#trip-date'), /28 novembre 2026/);
      await p.fill('#trip-form [name=amount]', '44');
      await p.click('#trip-form [type=submit]');
      await p.click('#voucher-trips button:first-child');
      assert.match(await p.textContent('#voucher-message'), /28 nov. 2026[\s\S]*167 kg/);
      await p.click('#voucher-date-button');
      await p.fill('#voucher-date-input', '2026-11-29');
      await p.click('#voucher-date-apply');
      assert.match(await p.textContent('#voucher-message'), /29 nov. 2026[\s\S]*167 kg/);
      const result = await stored(p);
      assert.equal(result.active, TOMORROW_KEY);
      assert.equal(result.draft.vouchers.length, 0);
      assert.deepEqual(Object.keys(result.history), [TODAY_KEY]);
      assert.equal(result.history[TODAY_KEY].raw.vouchers[0].deliveryDate, '29/11/2026');
      assert.equal(result.history[TODAY_KEY].revisions[0].raw.vouchers[0].deliveryDate, '28/11/2026');
      await p.reload();
      await view(p, 'archives');
      await p.click('#archive-list button');
      await p.click('#archive-bons');
      assert.match(await p.innerText('#voucher-date'), /29 novembre 2026 · Archives/);
      assert.match(await p.textContent('#voucher-message'), /29 nov. 2026[\s\S]*167 kg/);
    } finally { await s.close(); }
  });

  await scenario('late delivery reopens the original day, shares the new trip then the full export total', async () => {
    const s = await session(seed({ headerInfo: { domaine: 'Q15' } }));
    try {
      const p = s.page;
      p.setDefaultTimeout(6500);
      await p.setViewportSize({ width: 320, height: 660 });
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click('#voucher-kinds [onclick*=shipment]');
      const field = (key, value) => p.fill('#trip-form [name=' + key + ']', value);
      const submit = () => p.click('#trip-form [type=submit]');
      await field('plate', '12345-A-34');
      await field('departure', '12:10');
      await field('variety', 'E.S');
      await field('amount', '339');
      await field('reject', '0');
      await submit();
      await p.click('#voucherModal .modal-heading button');
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await p.evaluate(() => { window.PointageAndroid.shareText = text => window.__shared = text; });
      await p.click('#open-bons');
      assert.match(await p.innerText('#recent-list'), /Myrtilles[\s\S]*1 décembre 2026 · Q15[\s\S]*339 kg[\s\S]*Voyage 02/);
      assert.ok(await p.locator('#voucherModal').evaluate(el => el.scrollWidth <= el.clientWidth));
      const before = await stored(p);
      await p.click('#recent-list .btn-add');
      assert.match(await p.innerText('#trip-date'), /1 décembre 2026 · Q15/);
      assert.equal(await p.inputValue('#trip-form [name=plate]'), '12345-A-34');
      assert.equal(await p.inputValue('#trip-form [name=departure]'), '12:10');
      assert.equal(await p.inputValue('#trip-form [name=title]'), 'Myrtilles');
      assert.equal(await p.inputValue('#trip-form [name=variety]'), 'E.S');
      assert.ok(await p.isEditable('#trip-form [name=title]'));
      assert.equal(await p.inputValue('#trip-form [name=reject]'), '');
      assert.equal(await p.inputValue('#trip-form [name=no]'), '2');
      assert.equal(await p.inputValue('#trip-form [name=amount]'), '');
      await field('amount', '369');
      await field('reject', '80');
      await field('plate', '72798-A-34');
      await field('departure', '16:02');
      await submit();
      const share = async () => {
        await p.click('#voucher-exports button:last-child');
        return p.evaluate(() => window.__shared);
      };
      const individual = await share();
      assert.match(individual, /Le 1 déc. 2026.*Q15[\s\S]*Voyage 02[\s\S]*72798-A-34[\s\S]*16h02[\s\S]*369 kg/);
      assert.doesNotMatch(individual, /Voyage 01|Total/);
      await p.click('#voucher-trips button:first-child');
      assert.ok(await p.isVisible('#voucher-message'));
      const recap = await share();
      assert.match(recap, /Le 1 déc. 2026.*Q15[\s\S]*Voyage 01[\s\S]*339 kg[\s\S]*Voyage 02[\s\S]*369 kg[\s\S]*Écart : 80 kg[\s\S]*Total : 708 kg/);
      assert.doesNotMatch(recap, /Immat|Départ/);
      const png = await nativeFile(p, () => p.click('#voucher-exports button:first-child'));
      assert.match(png.filename, /recap-01-12-2026-/);
      const after = await stored(p);
      assert.deepEqual(after.draft, before.draft);
      assert.equal(after.active, TOMORROW_KEY);
      assert.deepEqual(after.history[TODAY_KEY].stats, before.history[TODAY_KEY].stats);
      assert.deepEqual(after.history[TODAY_KEY].raw.vouchers[0].trips[0], before.history[TODAY_KEY].raw.vouchers[0].trips[0]);
      assert.equal(after.history[TODAY_KEY].revisions[0].raw.vouchers[0].trips.length, 1);
      await p.click('#voucher-today');
      assert.ok(await p.isVisible('#recent-list'));
      await p.reload();
      await p.click('#open-bons');
      assert.equal(await p.locator('#recent-list .recent-row').count(), 1);
      await p.click('#recent-list .recent-info');
      assert.equal(await p.textContent('#voucher-message'), recap);
    } finally { await s.close(); }
  });

  await scenario('editable trip details follow the last saved trip across forms, reload and a new day', async () => {
    const s = await session(seed({ headerInfo: { domaine: 'Q15' } }));
    try {
      const p = s.page;
      p.setDefaultTimeout(6000);
      const field = (key, value) => p.fill('#trip-form [name=' + key + ']', value);
      const submit = () => p.click('#trip-form [type=submit]');
      const check = async values => {
        for (const [key, expected] of Object.entries(values)) {
          assert.equal(await p.inputValue('#trip-form [name=' + key + ']'), expected, key);
        }
      };
      const closeForm = () => p.click('#tripModal .modal-heading button');
      const shipment = '#voucher-kinds [onclick*=shipment]';
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click(shipment);
      const original = { title: 'Myrtilles fraîches', plate: '72798-A-34', variety: 'E.S', departure: '16:02' };
      for (const [key, value] of Object.entries(original)) await field(key, value);
      await field('amount', '339');
      await field('reject', '80');
      await p.click('#trip-form .btn-add');
      await p.fill('#trip-extra [aria-label=Libellé]', 'Dépôt');
      await p.fill('#trip-extra [aria-label=Valeur]', 'Nord');
      await submit();
      const before = await stored(p);
      await p.click('#trip-add');
      await check({ ...original, no: '2', amount: '', reject: '' });
      assert.equal(await p.inputValue('#trip-extra [aria-label=Valeur]'), 'Nord');
      await field('departure', '00:01');
      await field('title', 'Sans suite');
      await closeForm();
      assert.deepEqual(await stored(p), before);
      await p.click('#trip-add');
      await check(original);
      const next = { title: 'Myrtilles E.S', plate: '99999-B-12', departure: '17:08' };
      for (const [key, value] of Object.entries(next)) await field(key, value);
      await field('amount', '100');
      await submit();
      assert.match(s.dialogs.at(-1), /Renommer.*Myrtilles E.S.*2 voyages/);
      await p.reload();
      await p.click('#open-bons');
      assert.match(await p.textContent('#voucher-message'), /Total : 439 kg/);
      await p.click('#voucher-trips button:nth-child(2)');
      await p.click('#trip-edit');
      await check({ ...original, title: next.title, no: '1', amount: '339', reject: '80' });
      await closeForm();
      await p.click('#trip-add');
      await check({ ...next, no: '3', amount: '', reject: '' });
      await closeForm();
      await p.click('#voucher-new');
      await p.click(shipment);
      await check({ ...next, no: '1', amount: '', reject: '' });
      assert.ok(await p.isVisible('#trip-title-hint'));
      await field('title', 'Autre bon');
      assert.ok(!await p.isVisible('#trip-title-hint'));
      await closeForm();
      await p.click('#voucher-kinds [onclick*=transfer]');
      await check({ plate: '', departure: '', unit: 'pots' });
      await closeForm();
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await p.click('#open-bons');
      await p.click(shipment);
      await check({ ...next, no: '1', amount: '', reject: '', variety: 'E.S' });
      assert.equal(await p.inputValue('#trip-extra [aria-label=Valeur]'), 'Nord');
      assert.equal((await stored(p)).draft.vouchers.length, 0);
      await field('amount', '12');
      await submit();
      await p.click('#voucher-trips button:first-child');
      assert.match(await p.textContent('#voucher-message'), /2 déc. 2026[\s\S]*Total : 12 kg/);
      assert.equal((await stored(p)).history[TODAY_KEY].raw.vouchers[0].trips.length, 2);
    } finally { await s.close(); }
  });

  await scenario('recap can reassign a selected trip recorded today after yesterday was closed', async () => {
    const s = await session(seed({ headerInfo: { domaine: 'Q15' } }));
    try {
      const p = s.page;
      p.setDefaultTimeout(6500);
      const add = async (amount, button = '#voucher-kinds [onclick*=shipment]') => {
        await p.click(button);
        await p.fill('#trip-form [name=amount]', amount);
        await p.click('#trip-form [type=submit]');
      };
      await view(p, 'fiches');
      await p.click('#open-bons');
      await add('339');
      await p.click('#voucherModal .modal-heading button');
      await p.click('button[onclick="saveDay()"]');
      await p.clock.setFixedTime(new Date(TOMORROW));
      await p.reload();
      await p.click('#open-bons');
      await add('369');
      await add('50', '#trip-add');
      await p.click('#voucher-trips button:nth-child(2)');
      await p.click('#voucher-trips button:first-child');
      assert.equal(await p.inputValue('#recap-source'), '1');
      assert.match(await p.innerText('#recap-targets'), /339 kg.*708 kg/);
      await p.selectOption('#recap-source', '2');
      assert.match(await p.innerText('#recap-targets'), /389 kg/);
      await p.selectOption('#recap-source', '1');
      await p.click('#recap-targets .btn-add');
      assert.match(s.dialogs.at(-1), /Voyage 01 · 369 kg → Voyage 02[\s\S]*708 kg/);
      assert.match(await p.innerText('#voucher-message'), /1 déc. 2026[\s\S]*Total : 708 kg/);
      assert.equal(await p.isVisible('#recap-recent'), false);
      await p.click('#voucher-trips button:last-child');
      assert.match(await p.innerText('#voucher-message'), /Voyage 02[\s\S]*369 kg/);
      await p.click('#voucher-today');
      assert.match(await p.textContent('#voucher-message'), /2 déc. 2026[\s\S]*50 kg/);
      const data = await stored(p);
      assert.deepEqual(data.draft.vouchers[0].trips.map(t => t.amountMilli), [50000]);
      assert.deepEqual(data.history[TODAY_KEY].raw.vouchers[0].trips.map(t => t.amountMilli), [339000, 369000]);
    } finally { await s.close(); }
  });

  await scenario('voucher format preview and saved PNG match across phone widths, reloads and long recaps', async () => {
    const sample = draft();
    sample.headerInfo = { domaine: 'Q07', controllerName: 'Nom exemple' };
    sample.vouchers = [{
      kind: 'transfer', title: 'Transfert de pots vides', unit: 'pots', hidden: { one: [], all: ['number'] },
      trips: Array.from({ length: 8 }, (_, i) => ({
        no: i + 1, plate: '12345-A-34', variety: '', departure: '16:02', amountMilli: 5300000,
        rejectMilli: null, extra: i === 3 ? [{ label: 'Emplacement', value: 'Long texte de contrôle '.repeat(5) }] : []
      }))
    }];
    const s = await session(seed(sample));
    const p = s.page;
    try {
      p.setDefaultTimeout(8000);
      await p.setViewportSize({ width: 320, height: 670 });
      await p.locator('.hamburger').click();
      await p.locator('.sidebar [data-view=settings]').click();
      assert.equal(await p.getAttribute('#voucher-formats [aria-pressed=true]', 'data-format'), 'portrait');
      const check = async (host, format) => {
        await p.evaluate(() => document.fonts.ready);
        const metrics = await p.locator(host).evaluate(node => {
          const rect = selector => node.querySelector(selector).getBoundingClientRect();
          const sheet = rect('.fiche');
          const label = node.querySelector('.bon-plate dt');
          const bounds = document.createRange();
          bounds.selectNodeContents(label);
          return {
            ratio: sheet.height / sheet.width,
            gap: rect('.bon-plate dd').left - bounds.getBoundingClientRect().right,
            footerFits: rect('.foot').bottom <= node.getBoundingClientRect().bottom + 1,
            viewportFits: sheet.left >= -1 && sheet.right <= innerWidth + 1,
            format: node.firstElementChild.dataset.format
          };
        });
        assert.equal(metrics.format, format);
        if (format !== 'auto') assert.ok(Math.abs(metrics.ratio - (format === 'portrait' ? 1.25 : 1)) < .002);
        assert.ok(metrics.gap > 0 && metrics.gap <= 50, 'Matricule sits next to Immat.');
        assert.ok(metrics.footerFits && metrics.viewportFits, 'The signature and the full card fit the preview');
        return metrics.ratio;
      };
      let originalText;
      for (const format of ['portrait', 'square', 'auto']) {
        await p.locator('#voucher-formats [data-format=' + format + ']').click();
        await check('#format-preview', format);
        await p.reload();
        assert.equal(await p.getAttribute('#voucher-formats [aria-pressed=true]', 'data-format'), format);
        await view(p, 'fiches');
        await p.click('#open-bons');
        await p.click('#voucher-trips button:nth-child(2)');
        await check('#voucher-preview', format);
        await p.click('#voucher-trips button:first-child');
        const ratio = await check('#voucher-preview', format);
        const text = await p.textContent('#voucher-message');
        originalText ??= text;
        assert.equal(text, originalText);
        assert.equal(await p.locator('#voucher-preview .bon-trip').count(), 8);
        assert.match(await p.textContent('#voucher-preview'), /42 400 pots/);
        const file = await nativeFile(p, () => p.click('#voucher-exports button:first-child'));
        assert.equal(file.bytes.readUInt32BE(16), 1080);
        assert.equal(file.bytes.readUInt32BE(20), Math.round(1080 * ratio));
        await p.click('#voucherModal .modal-heading button');
        await p.setViewportSize({ width: 390, height: 844 });
        await p.locator('.hamburger').click();
        await p.locator('.sidebar [data-view=settings]').click();
      }
      assert.equal(await p.evaluate(() => buildAtlasCard('effectif', workingDate, currentReport()).includes('bon-sheet')), false);
      assert.deepEqual((await stored(p)).draft.vouchers, sample.vouchers);
    } finally { await s.close(); }
  });

  await scenario('only nonzero operation totals are shown on Fiches and the actual export', async () => {
    const sample = draft();
    sample.headerInfo = { domaine: 'Q07' };
    sample.teams[0].ops.push({ name: 'Couture', count: 0 }, { name: 'Arrosage', count: 0 });
    sample.teams.push({ name: 'B', type: 'domaine', ops: [{ name: 'Arrosage', count: 5 }, { name: 'Couture', count: 0 }] });
    const s = await session(seed(sample));
    try {
      const p = s.page;
      await view(p, 'main');
      assert.equal(await p.locator('#teams-container .operation-group').filter({ hasText: 'Couture' }).count(), 2);
      await view(p, 'fiches');
      assert.doesNotMatch(await p.textContent('#main-ops-list'), /Couture/);
      assert.match(await p.textContent('#main-ops-list'), /Arrosage\s*5/);
      await p.evaluate(() => {
        const render = window.html2canvas;
        window.html2canvas = (card, options) => {
          window.__printRows = Array.from(card.querySelectorAll('tbody tr'), r => r.innerText);
          return render(card, options);
        };
      });
      const file = await nativeFile(p, () => p.getByRole('button', { name: 'Exporter les opérations en PNG' }).click());
      assert.equal(file.mime, 'image/png');
      const rows = await p.evaluate(() => window.__printRows);
      assert.ok(rows.every(row => !row.includes('Couture')));
      assert.equal(rows.filter(row => /Arrosage\s*5/.test(row)).length, 1);
    } finally { await s.close(); }
  });

  await scenario('offline voyages share selected fields, preserve real zero, omit rejects from total and export archived PNG', async () => {
    const s = await session(seed({ headerInfo: { domaine: 'Q07' } }));
    try {
      const p = s.page;
      p.setDefaultTimeout(7000);
      await p.evaluate(() => {
        window.PointageAndroid.copyText = text => window.__copied = text;
        window.PointageAndroid.shareText = text => window.__shared = text;
      });
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click('#voucher-kinds [onclick*=shipment]');
      const field = (key, value) => p.fill('#trip-form [name=' + key + ']', value);
      const submit = () => p.click('#trip-form [type=submit]');
      const text = () => p.textContent('#voucher-message');
      await field('variety', 'Test');
      await field('amount', '339');
      await field('reject', '0');
      await submit();
      assert.match(await text(), /Écart : 00 kg/);
      await p.click('#trip-add');
      await field('plate', '12345 | a | 3');
      await field('departure', '16:02');
      await field('amount', '369');
      await field('reject', '80');
      await submit();
      assert.match(await text(), /Voyage 02[\s\S]*Immat. : 12345-A-03\nDépart : 16h02\nExport : 369 kg\nÉcart : 80 kg/);
      await p.click('#voucher-exports button:nth-child(2)');
      assert.equal(await p.evaluate(() => window.__copied), await text());
      await p.click('#voucher-trips button:first-child');
      assert.match(await text(), /Total : 708 kg/);
      assert.doesNotMatch(await text(), /Immat|Départ/);
      assert.match(await p.textContent('#voucher-preview'), /Total export708 kg/);
      await p.click('#voucher-settings summary');
      await p.check('#voucher-fields input[value=plate]');
      await p.uncheck('#voucher-fields input[value=reject]');
      await p.click('#voucher-exports button:last-child');
      assert.equal(await p.evaluate(() => window.__shared), await text());
      assert.match(await text(), /12345-A-03/);
      assert.doesNotMatch(await text(), /Écart/);
      assert.equal(await p.textContent('#s-grand-total'), '0');
      await p.reload();
      await p.click('#open-bons');
      assert.match(await text(), /12345-A-03/);
      assert.doesNotMatch(await text(), /Écart/);
      await p.click('#voucher-trips button:last-child');
      assert.match(await text(), /Écart : 80 kg/);
      await p.click('#trip-edit');
      await field('no', '1');
      await submit();
      assert.match(await p.textContent('#trip-error'), /existe déjà/);
      await field('no', '2');
      await field('amount', '370');
      await submit();
      await p.click('#voucherModal .modal-heading button');
      await p.click('button[onclick="saveDay()"]');
      await view(p, 'archives');
      await p.click('#archive-list button');
      await p.click('#archive-bons');
      assert.equal(await p.isVisible('#trip-add'), false);
      assert.match(await text(), /Total : 709 kg/);
      const file = await nativeFile(p, () => p.click('#voucher-exports button:first-child'));
      assert.match(file.filename, /^bon-1-recap-01-12-2026-/);
      assert.equal(file.bytes.readUInt32BE(16), 1080);
      assert.equal(file.bytes.readUInt32BE(20), 1350);
      assert.equal((await stored(p)).draft.vouchers.length, 0);
    } finally { await s.close(); }
  });

  await scenario('transfers, missing info, custom fields and deletion work in a narrow phone view', async () => {
    const s = await session(seed({}));
    try {
      const p = s.page;
      p.setDefaultTimeout(7000);
      await p.setViewportSize({ width: 320, height: 650 });
      await view(p, 'fiches');
      await p.click('#open-bons');
      await p.click('#voucher-kinds [onclick*=transfer]');
      const field = (key, value) => p.fill('#trip-form [name=' + key + ']', value);
      const submit = () => p.click('#trip-form [type=submit]');
      await field('plate', '11111-B-01');
      await field('amount', '5 3020');
      await submit();
      assert.ok(await p.isVisible('#trip-error'));
      await field('amount', '5 320');
      await submit();
      await p.click('#trip-add');
      await field('plate', '22222-B-01');
      await field('amount', '5300');
      await submit();
      await p.click('#voucher-trips button:first-child');
      const text = await p.textContent('#voucher-message');
      assert.match(text, /Nbre de voyages : 02/);
      assert.match(text, /Qté totale : 10 620 pots/);
      assert.ok(await p.locator('#voucherModal').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      const exported = await nativeFile(p, async () => {
        await p.click('#voucher-exports button:first-child');
        await p.fill('#identityModal [name=farm]', 'Q07');
        await p.click('#identityModal [value=save]');
      });
      assert.ok(exported.bytes.length > 1000);
      assert.match(await p.textContent('#voucher-preview'), /CFQ07/);
      await p.click('#voucher-new');
      await p.click('#voucher-kinds [onclick*=custom]');
      await field('title', 'Livraison');
      await p.fill('#trip-extra [aria-label=Libellé]', 'Lieu');
      await p.fill('#trip-extra [aria-label=Valeur]', 'Dépôt sud');
      await submit();
      assert.match(await p.textContent('#voucher-message'), /Lieu : Dépôt sud/);
      assert.doesNotMatch(await p.textContent('#voucher-message'), /Qté|Immat|Voyage/);
      await p.click('#trip-edit');
      await p.click('#trip-delete');
      assert.equal((await stored(p)).draft.vouchers.length, 1);
      assert.match(await p.textContent('#voucher-message'), /10 620 pots/);
      await p.click('#voucher-trips button:last-child');
      await p.click('#trip-edit');
      await p.click('#trip-delete');
      assert.match(await p.textContent('#voucher-message'), /Qté totale : 5 320 pots/);
    } finally { await s.close(); }
  });


  await scenario('field workspace loads bundled fonts and icons without a network', async () => {
    const s = await session(seed(draft(), { [YESTERDAY_KEY]: report() }));
    try {
      await s.assertNetworkOffline();
      assert.equal(await s.page.locator('#overview-title').textContent(), 'Aujourd’hui');
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '29');
      assert.equal(await s.page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(19, 38, 32)');
      assert.equal(await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()), '#a0d5b4');
      assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile dashboard has no horizontal overflow');
      assert.ok(s.requests.some(url => url.endsWith('/vendor/manrope.woff2')), 'Bundled font requested');
      if (process.env.SCREENSHOTS === '1') {
        const directory = path.join(ROOT, 'test-results');
        await fs.mkdir(directory, { recursive: true });
        await s.page.screenshot({ path: path.join(directory, 'mobile.png'), fullPage: true, animations: 'disabled' });
        await view(s.page, 'archives');
        await s.page.screenshot({ path: path.join(directory, 'backup.png'), fullPage: true, animations: 'disabled' });
      }
    } finally { await s.close(); }
  });

  await scenario('legacy stored draft retains teams and real input edits survive reload', async () => {
    const legacy = draft();
    delete legacy.customLocations;
    delete legacy.productionData;
    const s = await session(seed(legacy));
    try {
      await view(s.page, 'main');
      assert.match(await s.page.locator('#teams-container').textContent(), /Équipe Démonstration/);
      await editCount(s.page, '#input-pf', 5);
      assert.equal((await stored(s.page)).draft.inputs['POSTE FIXE'], 5);
      await s.page.reload({ waitUntil: 'load' });
      await view(s.page, 'main');
      assert.equal(await s.page.locator('#input-pf').inputValue(), '5');
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '32');
      assert.equal((await stored(s.page)).draft.teams[0].ops[0].count, 25);
      await view(s.page, 'half');
      await s.page.locator('#view-half .hd-recap-toggle').check();
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '36');
    } finally { await s.close(); }
  });

  await scenario('one operation keeps each vehicle, Douar and unassigned counts distinct', async () => {
    const sample = draft(0);
    sample.inputs = {};
    sample.halfTeams = [];
    sample.teams[0].ops = [];
    sample.transports = [
      { id: 'a', name: 'Ali', depart: 'Aït Amira', matricule: '22953 | A | 13', vehicleType: 'Minibus' },
      { id: 'b', name: 'Saïd', depart: 'Belfaa', matricule: '235 | B | 26', vehicleType: 'Pick-up' }
    ];
    const s = await session(seed(sample));
    try {
      await view(s.page, 'main');
      await s.page.locator('#teams-container .btn-add').first().click();
      // Typo in the operation name tests the bundled fuzzy search offline.
      await s.page.locator('#search-box').fill('Nettoayge');
      await s.page.getByRole('button', { name: 'Nettoyage + Evacuation', exact: true }).click();
      const amount = s.page.locator('#input-op-qty');
      const origin = s.page.locator('#op-source-select');
      const confirm = s.page.locator('#op-qty-container [type="submit"]');
      await origin.selectOption('vehicle:a');
      await amount.fill('5');
      await confirm.click();

      const group = s.page.locator('#teams-container .operation-group').filter({ hasText: 'Nettoyage + Evacuation' });
      const editor = s.page.locator('#countModal');
      assert.equal(await group.locator('input').count(), 0);
      await group.locator('.operation-count').click();
      await editor.locator('.count-value').fill('23');
      await editor.getByRole('button', { name: 'Annuler' }).click();
      assert.equal(await group.locator('.operation-count').textContent(), '5');
      for (const [source, count] of [['vehicle:b', '5'], ['residence:douar', '1'], ['unknown', '1']]) {
        await group.locator('.add-allocation').click();
        await origin.selectOption(source);
        await amount.fill(count);
        await confirm.click();
      }
      await group.locator('.operation-count').click();
      assert.equal(await editor.locator('.count-value').count(), 4);
      await editor.locator('.count-value').first().fill('7');
      await editor.getByRole('button', { name: 'Enregistrer' }).click();
      assert.equal(await group.locator('.operation-count').textContent(), '14');
      assert.deepEqual((await s.page.evaluate(() => calculateStats(false))).transportList.map(row => row.count), [7, 5]);
      await group.locator('.operation-count').click();
      await editor.locator('.count-value').first().fill('5');
      await editor.getByRole('button', { name: 'Enregistrer' }).click();
      assert.equal(await group.count(), 1);
      assert.equal(await group.locator('.operation-count').textContent(), '12');
      assert.deepEqual(await group.locator('.allocation-count').evaluateAll(fields => fields.map(field => Number(field.textContent))), [5, 5, 1, 1]);
      assert.match(await group.innerText(), /Ali • Aït Amira/);
      assert.match(await group.innerText(), /Saïd • Belfaa/);
      assert.match(await group.innerText(), /Douar/);
      assert.match(await group.innerText(), /À préciser/);
      let stats = await s.page.evaluate(() => calculateStats(false));
      assert.deepEqual(stats.transportList.map(row => row.count), [5, 5]);
      assert.ok(stats.sansTransList.some(row => row.mode === 'douar' && row.count === 1));

      await view(s.page, 'overview');
      assert.equal(await s.page.locator('#origin-review-count').textContent(), '1');
      await s.page.locator('#origin-review').click();
      await group.locator('.source-edit').last().click();
      await origin.selectOption('residence:autonome');
      await confirm.click();
      await s.page.getByRole('button', { name: 'Voir toutes les équipes' }).click();
      assert.match(await group.innerText(), /Sans transport/);
      assert.equal(await group.locator('.operation-count').textContent(), '12');
      stats = await s.page.evaluate(() => calculateStats(false));
      assert.deepEqual(stats.transportList.map(row => row.count), [5, 5]);
      assert.ok(stats.sansTransList.some(row => row.mode === 'autonome' && row.count === 1));
      assert.equal(await s.page.locator('#origin-review-count').textContent(), '0');

      await s.page.locator('#teams-container .btn-add').first().click();
      await s.page.locator('#search-box').fill('Couture');
      await s.page.getByRole('button', { name: 'Couture', exact: true }).click();
      await amount.fill('2');
      await confirm.click();
      await group.locator('.operation-count').click();
      await editor.getByRole('button', { name: 'Supprimer l’opération', exact: true }).click();
      assert.equal(await group.count(), 0);
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '2');
      assert.match(s.dialogs.at(-1), /Nettoyage \+ Evacuation.*toutes ses répartitions/);
      await s.page.reload();
      await view(s.page, 'main');
      assert.equal(await group.count(), 0);
      assert.deepEqual((await stored(s.page)).draft.teams[0].ops.map(op => op.name), ['Couture']);
    } finally { await s.close(); }
  });

  await scenario('Encadrement is an editable operation counted in the team', async () => {
    const sample = draft();
    sample.inputs = {};
    sample.teams[0].ops = [{ name: 'Couture', count: 5, customCat: 'MO' }];
    const s = await session(seed(sample));
    try {
      await view(s.page, 'main');
      const card = s.page.locator('#teams-container .team-card');
      const supervision = card.locator('.operation-group').filter({ hasText: 'Encadrement' });
      const count = supervision.locator('.operation-count');
      const dialog = s.page.locator('#opModal');
      assert.equal(await supervision.count(), 0);
      assert.equal(await card.getByRole('button', { name: '+ Encadrement', exact: true }).count(), 0);
      const addSupervision = async () => {
        await card.getByRole('button', { name: '+ Opération', exact: true }).click();
        await dialog.locator('#search-box').fill('Encadrement');
        await dialog.getByRole('button', { name: 'Encadrement', exact: true }).click();
      };
      await addSupervision();
      assert.equal(await dialog.locator('#selected-op-name').textContent(), 'Encadrement');
      await dialog.getByRole('button', { name: 'Annuler' }).click();
      assert.equal(await card.locator('.count-badge').textContent(), '5 pers.');
      assert.equal((await stored(s.page)).draft.teams[0].ops.length, 1);
      await addSupervision();
      await dialog.locator('#input-op-qty').fill('1');
      await dialog.getByRole('button', { name: 'Confirmer' }).click();
      assert.equal(await card.locator('.count-badge').textContent(), '6 pers.');
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '6');
      assert.equal(await supervision.count(), 1);
      assert.equal(await s.page.evaluate(() => summarizeDraft(appData).globalOps.Encadrement), 1);
      await s.page.reload();
      await view(s.page, 'main');
      assert.equal(await count.textContent(), '1');
      await supervision.locator('.source-edit').click();
      await dialog.getByRole('button', { name: 'Supprimer cette répartition' }).click();
      assert.equal(await supervision.count(), 0);
      assert.equal(await card.locator('.count-badge').textContent(), '5 pers.');
      await s.page.reload();
      await view(s.page, 'main');
      assert.equal(await supervision.count(), 0);
    } finally { await s.close(); }
  });

  await scenario('manual import keeps pending workers in the total and merges the note by vehicle', async () => {
    const s = await session({});
    try {
      await view(s.page, 'main');
      await s.page.evaluate(() => {
        const row = { name: 'Récolte', origin: '', guardMode: 'none', guardCount: 0 };
        const file = { format: 'pointage-catalog-v1', domaine: 'Q12', layout: 'chef', date: '01/12/2026', localPeople: [],
          transports: [{ name: 'Chauffeur test', matricule: '12345 | A | 08', depart: 'Départ test' }],
          teams: [{ key: 'chef:essai', name: 'Essai', nameKind: 'chef', transportMode: 'transport', plate: '12345 | A | 08',
            unassignedNames: ['Sans opération'], ops: [
              { ...row, category: 'MO', count: 1, names: ['A'] }, { ...row, category: 'FF', count: 2, names: ['B', 'C'] }
            ] }]
        };
        importDomainFile(new TextEncoder().encode(JSON.stringify(file)));
      });
      const group = s.page.locator('#teams-container .operation-group').filter({ hasText: 'Récolte' });
      assert.equal(await group.locator('.operation-count').textContent(), '3');
      assert.equal(await group.locator('.source-edit').count(), 1);
      assert.equal(await group.locator('.allocation-count').count(), 0);
      await group.locator('.operation-count').click();
      await s.page.locator('#count-fields .count-detail').filter({ hasText: 'À classer' }).click();
      await s.page.locator('#op-cat-select').selectOption('PF');
      await s.page.locator('#op-qty-container [type=submit]').click();
      await s.page.reload();
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '3');
      assert.equal((await stored(s.page)).draft.teams[0].ops[1].customCat, 'PF');
    } finally { await s.close(); }
  });

  await scenario('dated attendance replaces stale controllers without writing an archive', async () => {
    const current = draft();
    current.headerInfo = { domaine: 'Q12' };
    current.teams[0].ops = [{ name: 'Contrôle fixe du domaine', count: 1, customCat: 'MO' }];
    const s = await session(seed(current, { [YESTERDAY_KEY]: report() }));
    try {
      await view(s.page, 'main');
      const snapshot = `<input name="datepoint" value="01/12/2026">
        <table><tr><th>Destination</th><th>Type</th><th>Résidence / transport</th></tr>
          <tr><td>Départ test</td><td>Minibus</td><td>12345-A-8</td></tr></table>
        <table><tr><td></td><td>111</td><td><b>111</b></td><td>Ouvrier<span>N.A.</span></td><td id="np">Contrôleur du relevé</td>
          <td>CTRL</td><td>Q12</td><td>Normal</td><td id="tch">- Contrôle fixe du domaine</td></tr>
          <tr><td></td><td>111</td><td><b>112</b></td><td>Caporal<span>12345-A-8</span></td><td id="np">Caporal du relevé</td>
          <td>CTRL</td><td>Q12</td><td>Normal</td><td id="tch">- Couture</td></tr>
          <tr><td></td><td>111</td><td><b>113</b></td><td>Ouvrier<span>Secteur</span></td><td id="np">Ouvrier du relevé</td>
          <td>CTRL</td><td>Q12</td><td>Normal</td><td id="tch">- Couture</td></tr></table>
        <table id="tabtache"><tr><th>Opérations</th><th>CTRL</th></tr>
          <tr><td>Contrôle fixe du domaine</td><td>1 : (8.00h)</td></tr>
          <tr><td>Couture</td><td>2 : (8.00h)</td></tr>
          <tr><td>Total des ouvriers présents</td><td>3</td></tr></table>`;
      const previous = await storageSnapshot(s.page);
      const load = html => s.page.evaluate(text => importDomainFile(new TextEncoder().encode(text)), html);
      await load(snapshot.replace('1 : (8.00h)', '2 : (8.00h)'));
      assert.match(await s.page.locator('#catalog-feedback').textContent(), /récapitulatif.*diffèrent/);
      assert.deepEqual(await storageSnapshot(s.page), previous);
      await load(snapshot);
      assert.match(s.dialogs.at(-1), /Q12.*01\/12\/2026.*3 présents.*Contrôleur du relevé/);
      const state = await storageSnapshot(s.page);
      assert.equal(state[KEYS.history], previous[KEYS.history]);
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '3');
      const cards = s.page.locator('#teams-container .team-card');
      assert.equal(await cards.count(), 1);
      assert.match(await cards.first().textContent(), /Contrôleur du relevé/);
      const supervision = cards.locator('.operation-group').filter({ hasText: 'Encadrement' });
      assert.equal(await supervision.locator('.operation-count').textContent(), '1');
      assert.deepEqual(await s.page.evaluate(() => ({ ...summarizeDraft(appData).globalOps })), {
        'Contrôle fixe du domaine': 1, Encadrement: 1, Couture: 1
      });
      const operations = JSON.parse(state[KEYS.draft]).teams[0].ops;
      assert.deepEqual(operations.find(op => op.name === 'Encadrement').importedNames, ['Caporal du relevé']);
      assert.match(await s.page.evaluate(() => buildAtlasCard('operations', workingDate, currentReport())), /<td>Encadrement<\/td><td>1<\/td>/);
      await load(snapshot);
      assert.equal(await cards.count(), 1);
      await s.page.evaluate(() => { document.getElementById('domain-import-layout').value = 'vehicle'; });
      await load(snapshot);
      const names = await cards.locator('.team-name-text').allTextContents();
      assert.deepEqual(names.sort(), ['Départ test · 12345 | A | 08', 'Sans transport', 'Secteur']);
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '3');
      assert.equal(await s.page.evaluate(() => unassignedWorkforce(appData)), 0);
      assert.match(await s.page.evaluate(() => buildAtlasCard('sans-transport', workingDate, currentReport())), /<h3>Sans transport<\/h3>/);
      assert.equal((await storageSnapshot(s.page))[KEYS.history], previous[KEYS.history]);
    } finally { await s.close(); }
  });

  await scenario('AMOLED persists and daily exports can save a missing farm identity', async () => {
    const sample = draft(82);
    sample.headerInfo = {};
    sample.copyrightText = '';
    sample.inputs = { 'POSTE FIXE': 6, 'FAUX FIXE': 9, 'GARDIENS': 2 };
    const s = await session(seed(sample), { native: true });
    try {
      await s.page.locator('.hamburger').click();
      await s.page.locator('#theme-choice').selectOption('amoled');
      await s.page.reload({ waitUntil: 'load' });
      assert.equal(await s.page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
      assert.equal((await stored(s.page)).theme, 'amoled');
      await view(s.page, 'fiches');
      const file = await nativeFile(s.page, async () => {
        await s.page.locator('button[onclick*="downloadCard(\'effectif"]').click();
        const identity = s.page.locator('#identityModal');
        await identity.locator('[name=controllerName]').fill('Nom exemple');
        await identity.getByRole('button', { name: 'Exporter' }).click();
      });
      assert.equal(file.mime, 'image/png');
      const widths = await s.page.evaluate(async base64 => {
        const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const colors = [0x325a4b, 0xddaf53, 0xa85e3b, 0x708d7c];
        let widest = [];
        let widestTotal = 0;
        for (let y = 0; y < canvas.height; y++) {
          const runs = [];
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            const color = colors.indexOf((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
            if (color < 0 || data[i + 3] !== 255) continue;
            if (runs.at(-1)?.color !== color) runs.push({ color, width: 0 });
            runs.at(-1).width++;
          }
          if (runs.length === colors.length && runs.every((run, index) => run.color === index)) {
            const total = runs.reduce((sum, run) => sum + run.width, 0);
            if (total > widestTotal) {
              widest = runs.map(run => run.width);
              widestTotal = total;
            }
          }
        }
        return widest;
      }, file.bytes.toString('base64'));
      assert.equal(widths.length, 4, 'The exported PNG contains all four ribbon colors on the same row.');
      const ribbonWidth = widths.reduce((sum, width) => sum + width, 0);
      [82, 6, 9, 2].forEach((count, index) => {
        assert.ok(Math.abs(widths[index] / ribbonWidth - count / 99) < 0.005,
          `Ribbon widths ${widths.join(', ')} should follow the daily headcount 82, 6, 9, 2.`);
      });
      const state = await stored(s.page);
      assert.equal(state.draft.headerInfo.domaine, 'Q15');
      assert.equal(state.draft.headerInfo.controllerName, 'Nom exemple');
      const cards = await s.page.evaluate(() => Object.keys(atlasTitles).map(key => buildAtlasCard(key, workingDate, currentReport())));
      for (const html of cards) {
        assert.match(html, /Qualiprim 15/);
        assert.match(html, />Q15</);
        assert.match(html, /Nom exemple · CFQ15/);
      }
    } finally { await s.close(); }
  });

  await scenario('card exports abbreviate headcounts and align R.A.S in the movement card', async () => {
    const sample = draft();
    sample.headerInfo = { domaine: 'Q15', controllerName: 'Nom exemple' };
    sample.extraInfo.hires.ancien = 1;
    sample.extraInfo.hireEntries = [{ type: 'OUVRIER', count: 5, team: '' }];
    const s = await session(seed(sample));
    try {
      const result = await s.page.evaluate(() => {
        const template = document.createElement('template');
        const report = currentReport();
        template.innerHTML = buildAtlasCard('embauche-transfert', workingDate, report);
        const card = template.content.firstElementChild;
        document.getElementById('temp-download-container').append(card);
        const sections = [...card.querySelectorAll('.movement')].map(section => ({
          name: section.querySelector('h3').textContent,
          amounts: [...section.querySelectorAll('.amount')].map(amount => ({
            value: amount.textContent,
            inset: amount.closest('li').getBoundingClientRect().right - amount.getBoundingClientRect().right
          }))
        }));
        card.remove();
        const examples = { ...report.raw.extraInfo,
          strangers: ['Étrangers : 02 Éq Du Q29', 'Étrangers : 1 PERSONNE De Q07'],
          transfers: ['Transféré : 1 personne(s) Vers Q18', 'Transféré : Renfort Vers Q18'] };
        template.innerHTML = buildAtlasCard('embauche-transfert', workingDate, { ...report, raw: { ...report.raw, extraInfo: examples } });
        return {
          sections,
          movements: [...template.content.querySelectorAll('.amount')].map(amount => amount.textContent),
          otherCards: Object.keys(atlasTitles).filter(key => key !== 'embauche-transfert')
            .map(key => buildAtlasCard(key, workingDate, report)).join('')
        };
      });
      assert.deepEqual(result.sections.map(section => [section.name, section.amounts.map(amount => amount.value)]), [
        ['Embauche', ['1 prs', '5 prs']], ['Étrangers', ['R.A.S']], ['Transféré', ['R.A.S']]
      ]);
      assert.ok(result.sections.every(section => section.amounts.every(amount => Math.abs(amount.inset) < 1)));
      assert.deepEqual(result.movements, ['1 prs', '5 prs', '2 Éq', '1 prs', '1 prs', 'R.A.S']);
      assert.doesNotMatch(result.otherCards, /R\.A\.S|\bpersonnes?\b|kg\/pers\./i);
      assert.match(result.otherCards, /kg\/prs/);

      await view(s.page, 'fiches');
      const file = await nativeFile(s.page, () => s.page.getByRole('button', { name: 'Exporter les mouvements en PNG' }).click());
      assert.equal(file.mime, 'image/png');
      assert.ok(file.bytes.length > 1000);
      assert.match(file.filename, /^embauche-transfert-01-12-2026-\d{2}-\d{2}-\d{2}\.png$/);
    } finally { await s.close(); }
  });

  await scenario('the six cards distinguish missing data from confirmed absence', async () => {
    const sample = draft(0);
    sample.inputs = {};
    sample.halfTeams = [];
    sample.headerInfo = { domaine: 'Q15' };
    sample.transports = [{ id: 'test-transport', name: 'Transport test', depart: '', matricule: '', vehicleType: '' }];
    const s = await session(seed(sample));
    try {
      await view(s.page, 'fiches');
      const keys = ['transport', 'ouvriers-secteurs', 'sans-transport', 'equipes-africaines', 'demi-journee', 'recolte'];
      const card = key => s.page.locator(`[data-empty-card="${key}"]`);
      const mentions = () => s.page.evaluate(keys => keys.map(key => {
        const card = document.createElement('div');
        card.innerHTML = buildAtlasCard(key, workingDate, currentReport());
        document.getElementById('temp-download-container').append(card);
        const values = [...card.querySelectorAll('.empty-status')].map(node => [node.textContent, getComputedStyle(node).textAlign]);
        card.remove();
        return values;
      }), keys);
      assert.deepEqual((await mentions()).flat(), Array.from({ length: 7 }, () => ['À renseigner', 'right']));
      for (const key of keys) {
        assert.equal(await card(key).getByRole('status').textContent(), 'À renseigner');
        await card(key).getByRole('checkbox').check();
        assert.equal(await card(key).getByRole('status').textContent(), 'R.A.S');
      }
      await s.page.reload();
      await view(s.page, 'fiches');
      assert.deepEqual((await mentions()).flat(), Array.from({ length: 7 }, () => ['R.A.S', 'right']));
      for (const key of keys) assert.equal(await card(key).getByRole('checkbox').isChecked(), true);
      const otherCards = await s.page.evaluate(() => ['effectif', 'rendement', 'rapport-journalier']
        .map(key => buildAtlasCard(key, workingDate, currentReport())).join(''));
      assert.doesNotMatch(otherCards, /R\.A\.S|À renseigner/);
      assert.match(otherCards, /<div class="hero"><strong>0<\/strong>/);
      const file = await nativeFile(s.page, () => card('transport').getByRole('button', { name: 'Exporter les transports en PNG' }).click());
      assert.equal(file.mime, 'image/png');
      assert.match(file.filename, /^transport-01-12-2026-\d{2}-\d{2}-\d{2}\.png$/);

      await view(s.page, 'main');
      await s.page.locator('[data-work-panel="transport"]').click();
      await editCount(s.page, '#registered-transports input[type="number"]', 4);
      await view(s.page, 'fiches');
      assert.equal(await card('transport').getByRole('checkbox').count(), 0);
      assert.match(await card('transport').locator('#transport-card-total').textContent(), /4 prs/);
      assert.ok(!(await stored(s.page)).draft.confirmedEmptyCards.includes('transport'));
      await view(s.page, 'main');
      await editCount(s.page, '#registered-transports input[type="number"]', 0);
      await view(s.page, 'fiches');
      assert.equal(await card('transport').getByRole('status').textContent(), 'À renseigner');
      assert.equal(await card('transport').getByRole('checkbox').isChecked(), false);
      await s.page.clock.setFixedTime(new Date(TOMORROW));
      await s.page.reload();
      await view(s.page, 'fiches');
      assert.deepEqual((await stored(s.page)).draft.confirmedEmptyCards, []);
      assert.equal(await card('recolte').getByRole('status').textContent(), 'À renseigner');
    } finally { await s.close(); }
  });

  await scenario('repeated closure and same-day corrections preserve each distinct report', async () => {
    const s = await session(seed());
    try {
      await s.page.locator('button[onclick="saveDay()"]').click();
      const first = await stored(s.page);
      assert.equal(first.history[TODAY_KEY].raw.teams[0].ops[0].count, 25);
      assert.equal(first.draft.teams[0].ops[0].count, 0);
      await s.page.locator('button[onclick="saveDay()"]').click();
      assert.deepEqual((await stored(s.page)).history[TODAY_KEY], first.history[TODAY_KEY]);
      await view(s.page, 'main');
      await editCount(s.page, '#input-pf', 7);
      await s.page.locator('button[onclick="saveDay()"]').click();
      const updated = (await stored(s.page)).history[TODAY_KEY];
      assert.equal(updated.raw.inputs['POSTE FIXE'], 7);
      assert.ok(updated.revisions.some(version => version.raw.teams[0].ops[0].count === 25));
      await s.page.clock.setFixedTime(new Date(TOMORROW));
      await s.page.reload({ waitUntil: 'load' });
      assert.deepEqual((await stored(s.page)).history[TODAY_KEY], updated);
      assert.equal((await stored(s.page)).active, TOMORROW_KEY);
    } finally { await s.close(); }
  });

  await scenario('first field edit after midnight archives yesterday and stays visible today', async () => {
    const s = await session(seed());
    try {
      await view(s.page, 'main');
      await s.page.clock.setFixedTime(new Date(TOMORROW));
      await editCount(s.page, '#input-pf', 6);
      const saved = await stored(s.page);
      assert.equal(saved.active, TOMORROW_KEY);
      assert.equal(saved.history[TODAY_KEY].raw.inputs['POSTE FIXE'], 2);
      assert.equal(saved.history[TODAY_KEY].raw.teams[0].ops[0].count, 25);
      assert.equal(saved.draft.inputs['POSTE FIXE'], 6);
      assert.equal(saved.draft.teams[0].ops[0].count, 0);
      assert.equal(await s.page.locator('#input-pf').inputValue(), '6');
      assert.equal(await s.page.locator('#s-grand-total').textContent(), '6');
    } finally { await s.close(); }
  });

  await scenario('an open team form keeps captured edits across midnight rollover', async () => {
    const s = await session(seed());
    try {
      await view(s.page, 'main');
      await s.page.locator('#teams-container .edit-icon').first().click();
      const form = s.page.locator('#team-edit-full-0');
      await form.locator('[name="name"]').fill('Équipe Matin de test');
      await form.locator('[name="serre"]').fill('S02');
      await s.page.clock.setFixedTime(new Date(TOMORROW));
      await form.locator('button[type="submit"]').click();
      const saved = await stored(s.page);
      assert.equal(saved.history[TODAY_KEY].raw.teams[0].name, 'Équipe Démonstration');
      assert.equal(saved.draft.teams[0].name, 'Équipe Matin de test');
      assert.equal(saved.draft.teams[0].serre, 'S02');
      assert.match(await s.page.locator('#teams-container').textContent(), /Équipe Matin de test/);
    } finally { await s.close(); }
  });

  let fullBackup;
  await scenario('complete JSON crosses the Android bridge and restores a fresh device', async () => {
    const s = await session(seed(draft(), { [YESTERDAY_KEY]: report() }));
    try {
      await view(s.page, 'archives');
      const file = await nativeFile(s.page, () => s.page.locator('button[onclick="exportData()"]').click());
      assert.equal(file.mime, 'application/json');
      assert.match(file.filename, /\.json$/);
      fullBackup = file.bytes.toString('utf8');
      const parsed = JSON.parse(fullBackup);
      assert.equal(parsed.format, 'pointage-pro-backup');
      assert.equal(parsed.version, 1);
      assert.equal(parsed.draft.teams[0].ops[0].count, 25);
      assert.equal(parsed.history[YESTERDAY_KEY].raw.teams[0].ops[0].count, 7);
    } finally { await s.close(); }
    const fresh = await session();
    try {
      assert.equal(await restoreThroughNativePicker(fresh.page, fullBackup), true);
      const saved = await stored(fresh.page);
      assert.equal(saved.draft.teams[0].ops[0].count, 25);
      assert.equal(saved.draft.headerInfo.domaine, 'Parcelle de test');
      assert.equal(saved.history[YESTERDAY_KEY].raw.teams[0].ops[0].count, 7);
      assert.equal(saved.theme, 'dark');
      await fresh.page.reload({ waitUntil: 'load' });
      assert.equal((await stored(fresh.page)).draft.teams[0].ops[0].count, 25);
    } finally { await fresh.close(); }
  });

  await scenario('legacy archive collision preserves both versions and offers the selector', async () => {
    const s = await session(seed(draft(), { [YESTERDAY_KEY]: report(7) }));
    try {
      assert.equal(await restoreThroughNativePicker(s.page, JSON.stringify({ [YESTERDAY_KEY]: report(13) })), true);
      const saved = await stored(s.page);
      assert.equal(saved.history[YESTERDAY_KEY].raw.teams[0].ops[0].count, 7);
      assert.ok(saved.history[YESTERDAY_KEY].revisions.some(version => version.raw.teams[0].ops[0].count === 13));
      assert.equal(saved.draft.teams[0].ops[0].count, 25);
      await s.page.locator('#archive-list button').first().click();
      assert.ok(await s.page.locator('#archiveModal').isVisible());
      assert.equal(await s.page.locator('#archive-version option').count(), 2);
      await s.page.locator('#archive-version').selectOption('1');
      assert.match(await s.page.locator('#modal-body-container').textContent(), /13/);
    } finally { await s.close(); }
  });

  await scenario('malformed or dangerous backups never mutate existing device storage', async () => {
    const s = await session(seed(draft(), { [YESTERDAY_KEY]: report() }));
    try {
      const before = await storageSnapshot(s.page);
      const invalidCount = JSON.parse(fullBackup);
      invalidCount.draft.teams[0].ops[0].count = 'not a number';
      const invalidVersion = JSON.parse(fullBackup);
      invalidVersion.version = 999;
      for (const text of ['{not JSON', '[]', JSON.stringify(invalidCount), JSON.stringify(invalidVersion), '{"__proto__":{"polluted":true}}']) {
        assert.equal(await restoreThroughNativePicker(s.page, text), false);
        assert.deepEqual(await storageSnapshot(s.page), before);
      }
      assert.equal(await s.page.evaluate(() => ({}).polluted), undefined);
    } finally { await s.close(); }
  });

  await scenario('imported text stays inert in team cards and printable reports', async () => {
    const hostile = JSON.parse(fullBackup);
    const name = '<img src=x onerror="window.__injected=1"> Équipe';
    hostile.draft.teams[0].name = name;
    hostile.history[YESTERDAY_KEY].raw.teams[0].name = name;
    hostile.history[YESTERDAY_KEY].raw.headerInfo.societe = name;
    hostile.history[YESTERDAY_KEY].stats.header.societe = name;
    const s = await session();
    try {
      assert.equal(await restoreThroughNativePicker(s.page, JSON.stringify(hostile)), true);
      await view(s.page, 'main');
      assert.ok((await s.page.locator('#teams-container').textContent()).includes(name));
      assert.equal(await s.page.locator('#teams-container img').count(), 0);
      await view(s.page, 'archives');
      await s.page.locator('#archive-list button').first().click();
      assert.ok((await s.page.locator('#modal-body-container').textContent()).includes(name));
      assert.equal(await s.page.locator('#modal-body-container img').count(), 0);
      assert.equal(await s.page.evaluate(() => window.__injected), undefined);
      assert.equal((await stored(s.page)).draft.teams[0].name, name);
    } finally { await s.close(); }
  });

  await scenario('real PNG and PDF exports work offline with bundled libraries through the bridge', async () => {
    const s = await session(seed(draft(), { [YESTERDAY_KEY]: report() }));
    try {
      await s.page.reload({ waitUntil: 'load' });
      await s.assertNetworkOffline();
      assert.equal(await s.page.evaluate(() => typeof html2canvas), 'function');
      assert.equal(await s.page.evaluate(() => typeof html2pdf), 'function');
      await view(s.page, 'archives');
      await s.page.locator('#archive-list button').first().click();
      const png = await nativeFile(s.page, () => s.page.locator('button[onclick="downloadArchiveImage()"]').click());
      assert.equal(png.mime, 'image/png');
      assert.ok(png.bytes.length > 1000);
      assert.deepEqual(png.bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const pdf = await nativeFile(s.page, () => s.page.locator('button[onclick="downloadArchivePDF()"]').click());
      assert.equal(pdf.mime, 'application/pdf');
      assert.ok(pdf.bytes.length > 1000);
      assert.equal(pdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
      assert.ok(s.requests.some(url => url.endsWith('/vendor/html2canvas.min.js')));
      assert.ok(s.requests.some(url => url.endsWith('/vendor/html2pdf.bundle.min.js')));
      assert.equal((await stored(s.page)).draft.teams[0].ops[0].count, 25);
      if (process.env.SCREENSHOTS === '1') {
        const directory = path.join(ROOT, 'test-results');
        await fs.mkdir(directory, { recursive: true });
        await Promise.all([
          fs.writeFile(path.join(directory, 'report-export.png'), png.bytes),
          fs.writeFile(path.join(directory, 'report-export.pdf'), pdf.bytes)
        ]);
      }
    } finally { await s.close(); }
  });

  await scenario('browser fallback downloads complete JSON and restores via a real file input', async () => {
    const s = await session(seed(), { native: false });
    let bytes;
    try {
      await view(s.page, 'archives');
      const pending = s.page.waitForEvent('download');
      await s.page.locator('button[onclick="exportData()"]').click();
      bytes = await downloadBytes(await pending);
      assert.equal(JSON.parse(bytes.toString('utf8')).draft.teams[0].ops[0].count, 25);
    } finally { await s.close(); }
    const fresh = await session(undefined, { native: false });
    try {
      await view(fresh.page, 'archives');
      await fresh.page.locator('#archive-backup').setInputFiles({ name: 'synthetic-backup.json', mimeType: 'application/json', buffer: bytes });
      await fresh.page.locator('#restore-use').click();
      await fresh.page.waitForFunction(() => JSON.parse(localStorage.getItem('agri_draft_v12') || '{}').teams?.[0]?.ops?.[0]?.count === 25);
      assert.equal((await stored(fresh.page)).draft.headerInfo.societe, 'FERME DE DÉMONSTRATION');
    } finally { await fresh.close(); }
  });

  console.log(`\n${completed} browser scenarios passed. Native asset/bridge simulation; Android device acceptance is separate.`);
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
