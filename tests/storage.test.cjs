const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'Index.html'), 'utf8');
const source = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1].replace(/\n    init\(\);\s*$/, '\n');

function harness(initial = {}) {
  const values = new Map(Object.entries(initial));
  const elements = new Map();
  let now = '2026-12-01T12:00:00Z';
  let failKey = null;
  function element() { return { style: {}, value: '', textContent: '', innerText: '', innerHTML: '', checked: false, hidden: false, append() {}, appendChild() {}, removeChild() {}, replaceChildren() {}, remove() {}, click() {}, focus() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, querySelectorAll() { return []; }, addEventListener() {}, classList: { add() {}, remove() {} } }; }
  const document = { addEventListener() {}, getElementById(id) { if(!elements.has(id)) elements.set(id, element()); return elements.get(id); }, querySelectorAll() { return []; }, createElement: element, documentElement: element(), body: element() };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return new Date(now).valueOf(); } }
  const context = { document, Date: Clock, console, confirm: () => true, alert() {}, prompt: () => '', setTimeout() {}, Blob, URL,
    localStorage: { getItem(key) { return values.get(key) ?? null; }, setItem(key,value) { if(key === failKey) { failKey=null; throw new Error('QuotaExceededError'); } values.set(key,String(value)); }, removeItem(key) { values.delete(key); } }, addEventListener() {} };
  context.window=context;
  vm.createContext(context); vm.runInContext(source,context);
  const run = code => vm.runInContext(code,context);
  run("workingDate=todayString(); localStorage.setItem(STORAGE.active,workingDate)");
  return { run, values, elements, setNow(value) { now=value; }, failOn(key) { failKey=key; }, json(code) { return JSON.parse(JSON.stringify(run(code))); } };
}

function seed(env,count=25) { env.run(`appData=freshData(); appData.inputs['POSTE FIXE']=${count}; saveAndCalc()`); }

test('closing, closing twice, and next-day rollover preserve a closed report', () => {
  const env=harness(); seed(env); env.run('saveDay()');
  assert.equal(env.json("readHistory()['01/12/2026'].stats.full.m_pf"),25);
  env.run('saveDay()');
  assert.equal(env.json("readHistory()['01/12/2026'].stats.full.m_pf"),25);
  env.setNow('2026-12-02T12:00:00Z'); env.run('ensureWorkingDay()');
  assert.equal(env.json("readHistory()['01/12/2026'].stats.full.m_pf"),25);
  assert.equal(env.run('workingDate'),'02/12/2026');
});

test('first edit on an overnight open page archives yesterday and records today separately', () => {
  const env=harness(); seed(env,12); env.setNow('2026-12-02T12:00:00Z');
  env.run("updateIndividualInput('POSTE FIXE','7')");
  assert.equal(env.json("readHistory()['01/12/2026'].stats.full.m_pf"),12);
  assert.equal(env.run("appData.inputs['POSTE FIXE']"),7);
  assert.equal(env.elements.get('input-pf').value,7);
  assert.equal(env.run('workingDate'),'02/12/2026');
});

test('a new same-day report keeps the prior report as a consultable version', () => {
  const env=harness(); seed(env,25); env.run('saveDay()');
  env.run("updateIndividualInput('POSTE FIXE','8'); saveDay()");
  const report=env.json("readHistory()['01/12/2026']");
  assert.equal(report.stats.full.m_pf,8); assert.equal(report.revisions[0].stats.full.m_pf,25);
});

test('failed close rolls back the archive and retains the in-memory draft', () => {
  const env=harness(); seed(env); env.failOn('agri_draft_v12'); env.run('saveDay()');
  assert.equal(env.run("appData.inputs['POSTE FIXE']"),25);
  assert.deepEqual(env.json('readHistory()'),{});
  assert.equal(env.run('unsavedChanges'),true);
  assert.match(env.elements.get('storage-status').textContent,/Enregistrement impossible/);
});

test('failed rollover blocks the new edit and retains its original day and values', () => {
  const env=harness(); seed(env,25); env.setNow('2026-12-02T12:00:00Z'); env.failOn('agri_history_v12');
  env.run("updateIndividualInput('POSTE FIXE','8')");
  assert.equal(env.run('workingDate'),'01/12/2026');
  assert.equal(env.run("appData.inputs['POSTE FIXE']"),25);
});

test('backup includes the current draft and theme and round trips on an empty device', () => {
  const original=harness(); seed(original,14); original.run("localStorage.setItem(STORAGE.theme,'dark')");
  const backup=original.json('createBackup()'); const fresh=harness();
  fresh.run(`restoreBackup(parseBackup(${JSON.stringify(JSON.stringify(backup))}))`);
  assert.equal(fresh.run("appData.inputs['POSTE FIXE']"),14);
  assert.equal(fresh.values.get('agri_theme'),'dark');
});

test('restore merges archive conflicts and protects the receiving device current draft', () => {
  const a=harness(); seed(a,25); a.run('saveDay()'); a.run("updateIndividualInput('POSTE FIXE','4')");
  const b=harness(); seed(b,7); b.run('saveDay()'); b.run("updateIndividualInput('POSTE FIXE','3')");
  const backup=b.json('createBackup()'); a.run(`restoreBackup(parseBackup(${JSON.stringify(JSON.stringify(backup))}))`);
  assert.equal(a.run("appData.inputs['POSTE FIXE']"),4);
  const report=a.json("readHistory()['01/12/2026']");
  assert.equal(report.stats.full.m_pf,25);
  assert.deepEqual(report.revisions.map(r=>r.stats.full.m_pf).sort((a,b)=>a-b),[3,7]);
});

test('legacy archive-only backups are accepted without resetting a draft', () => {
  const env=harness(); seed(env,9); const record=env.json('currentReport()');
  env.run(`restoreBackup(parseBackup(${JSON.stringify(JSON.stringify({'30/11/2026':record}))}))`);
  assert.equal(env.run("appData.inputs['POSTE FIXE']"),9);
  assert.equal(env.json("readHistory()['30/11/2026'].stats.full.m_pf"),9);
});

test('malformed, oversized, unsafe-key and invalid-number backups are rejected', () => {
  const env=harness();
  assert.throws(()=>env.run("parseBackup('{')"));
  assert.throws(()=>env.run(`parseBackup(${JSON.stringify('{"__proto__":{"polluted":true}}')})`));
  const backup=env.json('createBackup()'); backup.draft.inputs.bad=-1;
  assert.throws(()=>env.run(`parseBackup(${JSON.stringify(JSON.stringify(backup))})`));
  assert.throws(()=>env.run("parseBackup(' '.repeat(10*1024*1024+1))"));
});

test('imported names and report strings are escaped only at rendering boundaries', () => {
  const env=harness(); seed(env);
  env.run(`appData.headerInfo.societe=${JSON.stringify('<img src=x onerror=alert(1)>')}; appData.extraInfo.transfers=[${JSON.stringify("A & B's <script>alert(1)</script>")}];`);
  const backup=env.json('parseBackup(JSON.stringify(createBackup()))');
  assert.equal(backup.draft.headerInfo.societe,'<img src=x onerror=alert(1)>');
  const report=env.run("generateReportHTML('01/12/2026',currentReport())");
  assert.ok(!report.includes('<img src=x')); assert.ok(report.includes('&lt;img'));
  assert.ok(report.includes('A &amp; B&#39;s &lt;script&gt;'));
});

test('daily movement data is cleared only after durable archival', () => {
  const env=harness(); seed(env); env.run("appData.extraInfo.hires.ancien=3; appData.extraInfo.transfers=['Transfert : 2 ouvriers']; saveDay()");
  assert.equal(env.json("readHistory()['01/12/2026'].raw.extraInfo.hires.ancien"),3);
  assert.equal(env.run('appData.extraInfo.hires.ancien'),0);
  assert.deepEqual(env.json('appData.extraInfo.transfers'),[]);
});

test('unfinished multi-key writes are recovered before data loading', () => {
  const env=harness(); seed(env,12); const previous=env.values.get('agri_draft_v12');
  env.values.set('agri_transaction_v1',JSON.stringify({'agri_draft_v12':previous,'agri_history_v12':null}));
  env.values.set('agri_draft_v12','{}'); env.values.set('agri_history_v12','{}');
  env.run('recoverTransaction()');
  assert.equal(env.values.get('agri_draft_v12'),previous);
  assert.equal(env.values.has('agri_history_v12'),false);
  assert.equal(env.values.has('agri_transaction_v1'),false);
});


test('configuration-only incoming draft is retained when a local draft exists', () => {
  const local=harness(); seed(local,12);
  const incoming=harness(); incoming.run("appData.headerInfo.societe='Configuration importée'; appData.customLocations=['Serre spéciale']");
  const backup=incoming.json('createBackup()');
  local.run(`restoreBackup(parseBackup(${JSON.stringify(JSON.stringify(backup))}))`);
  assert.equal(local.run("appData.inputs['POSTE FIXE']"),12);
  const retained=local.json("readHistory()['01/12/2026'].raw");
  assert.equal(retained.headerInfo.societe,'Configuration importée');
  assert.deepEqual(retained.customLocations,['Serre spéciale']);
});

test('an incoming default empty draft does not create an empty archive on a used device', () => {
  const local=harness(); seed(local,12); const incoming=harness();
  const backup=incoming.json('createBackup()');
  local.run(`restoreBackup(parseBackup(${JSON.stringify(JSON.stringify(backup))}))`);
  assert.deepEqual(local.json('readHistory()'),{});
  assert.equal(local.run("appData.inputs['POSTE FIXE']"),12);
});


test('blocked startup exports a raw recovery copy of a corrupt draft with valid archives', () => {
  const corruptDraft='{this is the original damaged draft';
  const env=harness({'agri_draft_v12':corruptDraft,'agri_history_v12':'{}'});
  env.run('init(); var capturedExport; downloadJSON=(data,filename)=>{capturedExport={data,filename};}; exportData()');
  const exported=env.json('capturedExport');
  assert.equal(exported.data.format,'pointage-pro-recovery');
  assert.equal(exported.data.rawStorage.agri_draft_v12,corruptDraft);
  assert.equal(exported.data.rawStorage.agri_history_v12,'{}');
  assert.equal(env.values.get('agri_draft_v12'),corruptDraft);
  assert.equal(exported.filename,'PointagePro_recuperation.json');
});
