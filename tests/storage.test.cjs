const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const sources = ['pointage-catalog.js', 'atlas-cards.js', 'pointage-model.js', 'voyages.js', 'custom-cards.js', 'declarations.js', 'pointage-storage.js', 'pointage-reports.js', 'pointage.js'].map(file =>
    fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));

function harness(initial = {}, time = '2026-12-01T12:00:00Z') {
    const values = new Map(Object.entries(initial));
    const elements = new Map();
    const alerts = [];
    const downloads = [];
    let now = time;
    let failure = () => false;
    let confirmation = true;
    function element() {
        return {
            style: {}, dataset: {}, value: '', textContent: '', innerText: '', innerHTML: '',
            checked: false, hidden: false, children: [], elements: { name: { focus() {} } },
            append(...children) { this.children.push(...children); },
            appendChild(child) { this.children.push(child); },
            replaceChildren(...children) { this.children = children; },
            add(child) { this.children.push(child); }, remove() {}, click() {}, focus() {},
            showModal() {}, close() {}, setAttribute() {}, getAttribute() { return ''; },
            removeAttribute() {}, querySelectorAll() { return []; },
            querySelector() { return element(); }, closest() { return element(); }, addEventListener() {},
            classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
        };
    }
    const document = {
        addEventListener() {}, querySelectorAll() { return []; }, querySelector: element,
        getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
        createElement: element, documentElement: element(), body: element()
    };
    class Clock extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return new Date(now).valueOf(); }
    }
    const context = {
        document, Date: Clock, console, Blob, URL, crypto: webcrypto,
        Option: function (text, value = text) { this.textContent = text; this.value = value; },
        FormData: class {
            constructor(form) { this.values = form.values; }
            get(key) { return this.values[key] ?? null; }
            has(key) { return Object.hasOwn(this.values, key); }
        },
        confirm: () => confirmation, alert: message => alerts.push(message), setTimeout() {},
        addEventListener() {}, renderDashboard() {}, renderArchiveList() {}, closeNav() {},
        showRestoreChoice(backup) {
            // Simulate keeping occupied drafts. Browser tests exercise the actual chooser.
            return run("restoreBackup(" + JSON.stringify(backup) + ", hasDraftInformation(appData) ? 'keep' : 'use')");
        },
        setTheme(theme) { document.documentElement.dataset.theme = theme; },
        localStorage: {
            getItem(key) { if (failure(key, 'get')) throw new Error('Storage unavailable'); return values.get(key) ?? null; },
            setItem(key, value) { if (failure(key, 'set')) throw new Error('QuotaExceededError'); values.set(key, String(value)); },
            removeItem(key) { if (failure(key, 'remove')) throw new Error('Storage unavailable'); values.delete(key); }
        }
    };
    context.window = context;
    vm.createContext(context);
    const run = code => vm.runInContext(code, context);
    for (const source of sources) run(source);
    context.downloadFile = async (blob, filename) => downloads.push({ blob, filename });
    run('init()');
    return {
        run, values, elements, alerts, downloads,
        json(code) { return JSON.parse(JSON.stringify(run(code))); },
        setNow(value) { now = value; },
        confirm(value) { confirmation = value; },
        failOnce(key, action = 'set') {
            failure = (candidate, operation) => {
                if (candidate !== key || operation !== action) return false;
                failure = () => false;
                return true;
            };
        }
    };
}

function seed(env, count = 25) { env.run(`updateIndividualInput('POSTE FIXE', '${count}')`); }
function restore(env, backup) { return env.run(`restoreArchiveBackup(${JSON.stringify(JSON.stringify(backup))})`); }

test('legacy keys and stored draft migrate without discarding settings or signed legacy values', () => {
    const original = harness();
    seed(original, 12);
    original.run("appData.inputs.adjustment = -1; appData.copyrightText = 'Signature'; saveAndCalc()");
    const env = harness(Object.fromEntries(original.values));
    assert.equal(env.run("appData.inputs['POSTE FIXE']"), 12);
    assert.equal(env.run('appData.inputs.adjustment'), -1);
    assert.equal(env.run('appData.copyrightText'), 'Signature');
    assert.equal(env.values.get('agri_last_active_date'), '01/12/2026');
    assert.equal(env.elements.get('storage-message').hidden, true);
});

test('repeated closure and next-day startup preserve the original closed report', () => {
    const env = harness();
    seed(env);
    assert.equal(env.run('saveDay()'), true);
    assert.equal(env.run('saveDay()'), false);
    const next = harness(Object.fromEntries(env.values), '2026-12-02T12:00:00Z');
    assert.equal(next.run("readHistory()['01/12/2026'].stats.full.m_pf"), 25);
    assert.equal(next.run('hasDailyEntries()'), false);
    assert.equal(next.run('workingDate'), '02/12/2026');
});

test('first midnight edit keeps yesterday separate and displays the newly saved value', () => {
    const env = harness();
    seed(env, 12);
    env.setNow('2026-12-02T00:05:00Z');
    env.run("updateIndividualInput('POSTE FIXE', '7')");
    assert.equal(env.run("readHistory()['01/12/2026'].stats.full.m_pf"), 12);
    assert.equal(env.run("appData.inputs['POSTE FIXE']"), 7);
    assert.equal(env.elements.get('input-pf').value, 7);
    assert.equal(JSON.parse(env.values.get('agri_draft_v12')).inputs['POSTE FIXE'], 7);
});

test('midnight archive does not erase pending settings form input before its handler reads it', () => {
    const env = harness();
    seed(env, 3);
    env.run("appData.headerInfo.company = 'Ancienne société'; saveAndCalc(); refreshDraftView()");
    env.elements.get('head-company').value = 'Nouvelle société';
    env.setNow('2026-12-02T00:05:00Z');
    env.run('saveHeaderInfo()');
    assert.equal(env.run("readHistory()['01/12/2026'].raw.headerInfo.company"), 'Ancienne société');
    assert.equal(env.run('appData.headerInfo.company'), 'Nouvelle société');
    assert.equal(env.elements.get('head-company').value, 'Nouvelle société');
});

test('same-day reports retain earlier versions and the selector can display them', () => {
    const env = harness();
    seed(env, 25);
    env.run('saveDay()');
    seed(env, 8);
    env.run('saveDay()');
    const report = env.json("readHistory()['01/12/2026']");
    assert.equal(report.stats.full.m_pf, 8);
    assert.equal(report.revisions[0].stats.full.m_pf, 25);
    env.run("showReport('01/12/2026', readHistory()['01/12/2026']); selectArchiveVersion('1')");
    assert.equal(env.elements.get('archive-version').children.length, 2);
    assert.match(env.elements.get('modal-body-container').innerHTML, /EFFECTIF TOTAL : 25/);
});

test('failed close rolls back every stored key and retains draft, movements and times', () => {
    const env = harness();
    seed(env, 9);
    env.run("appData.extraInfo.hires.ancien = 2; appData.extraInfo.transfers.push('Transfert : 1 PERSONNE Vers Q1'); appData.halfTeams.push({ name:'Matin', type:'maroc', ops:[], startT:'07:00', endT:'11:00' }); saveAndCalc()");
    const before = Object.fromEntries(env.values);
    env.failOnce('agri_draft_v12');
    assert.equal(env.run('saveDay()'), false);
    assert.deepEqual(Object.fromEntries(env.values), before);
    assert.equal(env.run('appData.extraInfo.hires.ancien'), 2);
    assert.equal(env.run('appData.halfTeams[0].startT'), '07:00');
    assert.equal(env.run('unsavedChanges'), true);
    assert.match(env.elements.get('storage-message').textContent, /Enregistrement impossible/);
    assert.equal(env.elements.get('storage-message').hidden, false);
    env.run('saveDay()');
    assert.equal(env.run('appData.extraInfo.transfers.length'), 0);
    assert.equal(env.run('appData.halfTeams[0].startT'), '');
});

test('failed rollover blocks new-day mutation without changing the old draft or date', () => {
    const env = harness();
    seed(env, 12);
    const before = Object.fromEntries(env.values);
    env.setNow('2026-12-02T00:05:00Z');
    env.failOnce('agri_history_v12');
    assert.equal(env.run("updateIndividualInput('POSTE FIXE', '7')"), false);
    assert.equal(env.run("appData.inputs['POSTE FIXE']"), 12);
    assert.equal(env.run('workingDate'), '01/12/2026');
    assert.deepEqual(Object.fromEntries(env.values), before);
});

test('interrupted multi-key write restores its journal before loading the draft', () => {
    const original = harness();
    seed(original, 23);
    const before = Object.fromEntries(original.values);
    const partial = { ...before, agri_draft_v12: '{}', agri_history_v12: '{}',
        agri_transaction_v1: JSON.stringify({ agri_draft_v12: before.agri_draft_v12, agri_history_v12: null }) };
    const recovered = harness(partial);
    assert.equal(recovered.run("appData.inputs['POSTE FIXE']"), 23);
    assert.equal(recovered.values.has('agri_transaction_v1'), false);
    assert.equal(recovered.values.has('agri_history_v12'), false);
});

test('complete backup round trips unfinished draft, date, team settings, theme and archives', () => {
    const source = harness();
    seed(source, 11);
    source.run("saveDay(); updateIndividualInput('POSTE FIXE', '4'); updateCopyright('Équipe A'); saveTheme('light')");
    const backup = source.json('createBackup()');
    assert.equal(backup.format, 'pointage-pro-backup');
    const target = harness();
    assert.equal(restore(target, backup), true);
    assert.equal(target.run("appData.inputs['POSTE FIXE']"), 4);
    assert.equal(target.run('appData.copyrightText'), 'Équipe A');
    assert.equal(target.run('workingDate'), backup.activeDate);
    assert.equal(target.values.get('agri_theme'), 'light');
    assert.equal(target.run("readHistory()['01/12/2026'].stats.full.m_pf"), 11);
});

test('import collisions retain the receiving draft and all distinct reports without duplicate versions', () => {
    const target = harness(); seed(target, 25); target.run('saveDay()'); seed(target, 4);
    const source = harness(); seed(source, 7); source.run('saveDay()'); seed(source, 3);
    const backup = source.json('createBackup()');
    restore(target, backup);
    restore(target, backup);
    assert.equal(target.run("appData.inputs['POSTE FIXE']"), 4);
    const report = target.json("readHistory()['01/12/2026']");
    assert.equal(report.stats.full.m_pf, 25);
    assert.deepEqual(report.revisions.map(version => version.stats.full.m_pf).sort((a, b) => a - b), [3, 7]);
});

test('zero-count imported configuration is retained, while a default empty draft creates no archive', () => {
    const target = harness(); seed(target, 4);
    const source = harness();
    restore(target, source.json('createBackup()'));
    assert.deepEqual(target.json('readHistory()'), {});
    source.run("appData.teams.push({ name: 'Nouvelle équipe', type: 'maroc', ops: [] }); saveAndCalc()");
    restore(target, source.json('createBackup()'));
    assert.equal(target.run("readHistory()['01/12/2026'].raw.teams[0].name"), 'Nouvelle équipe');
    assert.equal(target.run("appData.inputs['POSTE FIXE']"), 4);
});

test('legacy archive-only import keeps current draft and cancellation makes no changes', () => {
    const source = harness(); seed(source, 5);
    const legacy = { '30/11/2026': source.json('currentReport()') };
    const target = harness(); seed(target, 2);
    target.confirm(false);
    const before = Object.fromEntries(target.values);
    assert.equal(restore(target, legacy), false);
    assert.deepEqual(Object.fromEntries(target.values), before);
    target.confirm(true);
    assert.equal(restore(target, legacy), true);
    assert.equal(target.run("appData.inputs['POSTE FIXE']"), 2);
    assert.equal(target.run("readHistory()['30/11/2026'].stats.full.m_pf"), 5);
});

test('malformed, unsafe, oversized and partly valid imports make no storage changes', () => {
    const env = harness(); seed(env, 6);
    const before = Object.fromEntries(env.values);
    const malformed = env.json('createBackup()');
    malformed.draft.teams = [{ name: 'invalid', type: 'maroc', ops: [{ name: 'Récolte', count: '<img>' }] }];
    assert.equal(restore(env, malformed), false);
    assert.equal(env.run("restoreArchiveBackup('{')"), false);
    assert.equal(env.run(`restoreArchiveBackup(${JSON.stringify('{"__proto__":{"polluted":true}}')})`), false);
    const partlyValid = { '30/11/2026': env.json('currentReport()'), '29/11/2026': { stats: {}, raw: {} } };
    assert.equal(restore(env, partlyValid), false);
    assert.throws(() => env.run("parseBackup(' '.repeat(8 * 1024 * 1024 + 1))"));
    assert.deepEqual(Object.fromEntries(env.values), before);
});

test('failed restoration rolls back history and leaves local settings and draft intact', () => {
    const source = harness(); seed(source, 9); source.run("saveTheme('light')");
    const target = harness();
    const before = Object.fromEntries(target.values);
    target.failOnce('agri_theme');
    assert.equal(restore(target, source.json('createBackup()')), false);
    assert.deepEqual(Object.fromEntries(target.values), before);
    assert.equal(target.run('hasDailyEntries()'), false);
});

test('imported markup remains inert in reports and unchanged in exported text', () => {
    const source = harness();
    const name = '<img src=x onerror="globalThis.pwned=1">';
    source.run(`appData.headerInfo.company = ${JSON.stringify(name)}; appData.teams.push({ name: ${JSON.stringify(name)}, type: 'maroc', ops: [{ name: ${JSON.stringify(name)}, count: 3 }] }); saveAndCalc()`);
    const target = harness(); restore(target, source.json('createBackup()'));
    const html = target.run("generateReportHTML('01/12/2026', currentReport())");
    assert.equal(html.includes('<img src=x'), false);
    assert.ok(html.includes('&lt;img'));
    assert.equal(target.json('createBackup()').draft.teams[0].name, name);
});

test('corrupt draft with valid history exports its exact original and never overwrites it', async () => {
    const original = harness(); seed(original, 17); original.run('saveDay()');
    const damaged = '{"inputs":{"POSTE FIXE":17';
    const initial = { ...Object.fromEntries(original.values), agri_draft_v12: damaged };
    const env = harness(initial);
    assert.equal(env.run('storageBlocked'), true);
    env.run("updateIndividualInput('POSTE FIXE', '9')");
    assert.equal(await env.run('exportData()'), true);
    const recovery = JSON.parse(await env.downloads[0].blob.text());
    assert.equal(recovery.format, 'pointage-pro-recovery');
    assert.equal(recovery.rawStorage.agri_draft_v12, damaged);
    assert.equal(recovery.rawStorage.agri_history_v12, initial.agri_history_v12);
    assert.deepEqual(Object.fromEntries(env.values), initial);
});

test('explicit FF and PF operations count once in their categories, even when the work matches another category', () => {
    const env = harness();
    env.run(`
        appData.teams.push({
            name: 'Équipe du domaine', type: 'domaine',
            ops: [
                { name: 'Couture', count: 3, customCat: 'MO' },
                { name: 'Couture', count: 2, customCat: 'FF' },
                { name: 'Gardiennage', count: 1, customCat: 'PF' },
                { name: 'Gardiennage', count: 2, customCat: 'MO' }
            ]
        });
        saveAndCalc();
    `);
    assert.deepEqual(env.json('calculateStats(false).full'), {
        m_mo: 3, m_ff: 2, m_pf: 1, m_gard: 2, a_mo: 0, a_enc: 0
    });
    assert.equal(env.json('normaliseDraft(createBackup().draft).teams[0].ops').length, 4);
});

test('guards in a mixed operation are a subset and the source fixed status stays separate', () => {
    const env = harness();
    env.run(`
        appData.sourceWorkforce = { date: '01/12/2026', fixed: 6 };
        appData.teams.push({
            name: 'Équipe du domaine', type: 'domaine',
            ops: [{ name: 'Divers', count: 8, customCat: 'MO', guardMode: 'mixed', guardCount: 5 }]
        });
        saveAndCalc();
    `);
    const stats = env.json('calculateStats(false)');
    assert.equal(stats.globalOps.Divers, 8);
    assert.equal(stats.full.m_gard, 5);
    assert.equal(stats.full.m_mo, 3);
    assert.equal(stats.full.m_pf, 0);
    assert.equal(env.json('displayWorkforce(calculateStats(false).full, appData.sourceWorkforce)')[1][1], '—');
    assert.equal(env.json('normaliseDraft(createBackup().draft).sourceWorkforce.fixed'), 6);
    assert.equal(env.json('clearedDraft(appData).sourceWorkforce'), null);
});

test('Gardiennage counts all assigned workers on an existing import', () => {
    const env = harness();
    env.run(`
        appData.teams.push({ name: 'Équipe du domaine', type: 'domaine', ops: [
            { name: 'Gardiennage', count: 6, customCat: 'MO', guardMode: 'mixed', guardCount: 5 },
            { name: 'Gardiennage', count: 2, customCat: 'MO', guardMode: 'none', guardCount: 0 },
            { name: 'Hygiène', count: 1, customCat: 'pending' }
        ] });
        saveAndCalc();
    `);
    const stats = env.json('calculateStats(false)');
    assert.equal(stats.globalOps.Gardiennage, 8);
    assert.equal(stats.full.m_gard, 8);
    assert.equal(stats.full.m_mo, 0);
    assert.equal(stats.full.pending, 1);
    assert.equal(stats.guardsPending, false);
});

test('archived cards use their own farm and controller, including legacy imported teams', () => {
    const env = harness();
    env.run("appData.headerInfo = { domaine: 'Q28', controllerName: 'Autre personne' }");
    const archive = { raw: { teams: [{importDomain: 'QP15'}], headerInfo: {controllerName: 'Nom exemple'} }, stats: {} };
    const html = env.run(`buildAtlasCard('rapport-journalier', '01/12/2026', ${JSON.stringify(archive)})`);
    assert.match(html, /Qualiprim 15/);
    assert.match(html, /Nom exemple · CFQ15/);
    assert.doesNotMatch(html, /Q28|Autre personne/);
    assert.equal(env.run("reportIdentity({ teams:[{importDomain:'Q15'}, {importDomain:'Q28'}] }).farm"), '');
    assert.equal(env.run("reportIdentity({headerInfo:{domaine:'Q07',controllerCode:'CFQ15'}}).signature"), 'CFQ15');
});

test('zero effectif hides the entire operation in cards and archives, preserving entry rows and combined totals', () => {
    const env = harness();
    env.run(`appData.teams = [
        {name:'Un', type:'domaine', ops:[{name:'Couture', count:0}, {name:'Arrosage', count:0}, {name:'Taille', count:3}]},
        {name:'Deux', type:'domaine', ops:[{name:'Couture', count:0}, {name:'Arrosage', count:5}]}
    ]; saveAndCalc()`);
    const report = env.json('currentReport()');
    assert.equal(report.raw.teams[0].ops.length, 3);
    assert.equal(report.raw.teams[0].ops[0].count, 0);
    assert.deepEqual(env.json('operationReportRows(currentReport().stats)'), [['Arrosage', 5], ['Taille', 3]]);
    for (const html of ['buildAtlasCard("operations", workingDate, currentReport())',
        'buildAtlasCard("rapport-journalier", workingDate, currentReport())', 'generateReportHTML(workingDate, currentReport())']) {
        const text = env.run(html);
        assert.doesNotMatch(text, /Couture/);
        assert.equal(text.match(/Arrosage/g).length, 1);
        assert.match(text, /Arrosage<\/\w+><\w+>5</);
    }
    assert.deepEqual(env.json('operationReportRows({globalOps:{Couture:0}})'), []);
});

test('voyage amounts distinguish missing quantities from zero and reject malformed thousands', () => {
    const env = harness();
    assert.equal(env.run("parseVoucherAmount('')"), null);
    assert.equal(env.run("parseVoucherAmount('00')"), 0);
    assert.equal(env.run("parseVoucherAmount('٥ ٣٢٠',true)"), 5320000);
    assert.equal(env.run("parseVoucherAmount('1 123,005')"), 1123005);
    assert.equal(env.run("voucherAmount(parseVoucherAmount('0.1') + parseVoucherAmount('0,2'),'kg')"), '0,3 kg');
    for (const input of ['5 3020', '5.4.0', '-2', '8,1234', '5e2', '<p>']) {
        assert.throws(() => env.run('parseVoucherAmount(' + JSON.stringify(input) + ')'));
    }
    assert.throws(() => env.run("parseVoucherAmount('5,5',true)"), /entier/);
});

test('a trip-only day can be backed up, closed and re-opened without carrying weights or stale totals forward', () => {
    const env = harness();
    env.run(`const entry = {no:1, variety:'', departure:'', plate:'', amountMilli:5320000, rejectMilli:null, extra:[]};
        appData.vouchers = [{kind:'transfer', title:'Transfert', unit:'pots', hidden:voucherDefaults('transfer'),
            trips:[entry,{...entry, no:2, amountMilli:null}]}]; saveAndCalc()`);
    assert.equal(env.run('hasDailyEntries()'), true);
    assert.equal(env.run('voucherContent(appData.vouchers[0]).missingTotal'), true);
    assert.equal(env.run('voucherContent(appData.vouchers[0]).total'), '');
    env.run('appData.vouchers[0].trips[1].amountMilli = 5300000; saveAndCalc()');
    assert.equal(env.run('voucherContent(appData.vouchers[0]).total'), '10 620 pots');
    const backup = env.json('createBackup()');
    const other = harness();
    assert.equal(restore(other, backup), true);
    assert.deepEqual(other.json('appData.vouchers'), backup.draft.vouchers);
    env.setNow('2026-12-02T12:00:00Z');
    assert.equal(env.run('ensureWorkingDay()'), true);
    assert.equal(env.run('appData.vouchers.length'), 0);
    assert.deepEqual(env.json("readHistory()['01/12/2026'].raw.vouchers"), backup.draft.vouchers);
    assert.equal(env.run('hasDailyEntries()'), false);
    backup.draft.vouchers[0].trips[1].no = 1;
    assert.equal(restore(env, backup), false);
    assert.equal(env.run('appData.vouchers.length'), 0);
});

test('a customizable voucher escapes user markup, uses the farm signature and respects field selection', () => {
    const env = harness();
    env.run(`const custom = {kind:'custom', title:'<img onerror=alert(1)>', unit:'', hidden:voucherDefaults('custom'),
        trips:[{no:1,variety:'',plate:'TEST',departure:'',amountMilli:null,rejectMilli:null,
                extra:[{label:'Emplacement',value:'<b>Bloc</b>'}]}]}; custom.hidden.one.push('plate');
        validateVouchers([custom]); const content = voucherContent(custom, 1);`);
    const card = env.run("voucherCard(content,workingDate,reportIdentity({headerInfo:{domaine:'Q07'}}))");
    assert.match(card, /CFQ07/);
    assert.match(card, /&lt;b&gt;Bloc/);
    assert.doesNotMatch(card, /<img|<b>Bloc|TEST/);
    const msg = env.run("voucherMessage(content, workingDate, 'Q07')");
    assert.match(msg, /Emplacement : <b>Bloc/);
    assert.doesNotMatch(msg, /TEST|Voyage|Qté/);
});

test('PNG format is a persistent device setting, independent of drafts, previous archives and daily rollover', () => {
    const env = harness();
    const key = env.run('STORAGE.voucherFormat');
    assert.equal(env.run('voucherFormat()'), 'portrait');
    assert.equal(env.run("saveVoucherFormat('square')"), true);
    assert.equal(env.run('hasDraftInformation(appData)'), false);
    const backup = env.json('createBackup()');
    assert.equal(backup.voucherFormat, 'square');
    const next = harness(Object.fromEntries(env.values), '2026-12-02T12:00:00Z');
    assert.equal(next.run('voucherFormat()'), 'square');
    assert.deepEqual(next.json('readHistory()'), {});
    assert.equal(next.run("saveVoucherFormat('auto')"), true);
    assert.equal(restore(next, backup), true);
    assert.equal(next.run('voucherFormat()'), 'auto');
    assert.equal(next.run("saveVoucherFormat('unknown')"), false);
    const fresh = harness();
    assert.equal(restore(fresh, backup), true);
    assert.equal(fresh.run('voucherFormat()'), 'square');
    const legacy = harness();
    delete backup.voucherFormat;
    assert.equal(restore(legacy, backup), true);
    assert.equal(legacy.run('voucherFormat()'), 'portrait');
    env.failOnce(key);
    assert.equal(env.run("saveVoucherFormat('auto')"), false);
    assert.equal(env.run('voucherFormat()'), 'square');
    assert.equal(env.run('unsavedChanges'), true);
    assert.equal(harness({ [key]: 'old-value' }).run('voucherFormat()'), 'portrait');
});

function lateTripFixture() {
    const env = harness();
    env.run(`
        const previousTrip = { no:1, variety:'E.S', departure:'12:10', plate:'', amountMilli:339000, rejectMilli:0, extra:[] };
        const shipment = { kind:'shipment', title:'Myrtilles', unit:'kg', hidden:voucherDefaults('shipment'), trips:[previousTrip] };
        appData.headerInfo.domaine = 'Q15';
        appData.vouchers = [shipment];
        saveAndCalc();
    `);
    env.setNow('2026-12-02T09:00:00Z');
    env.run(`
        ensureWorkingDay();
        const lateTrip = { ...previousTrip, amountMilli:369000, rejectMilli:80000, departure:'16:02' };
        const sourceBon = { ...shipment, trips:[lateTrip] };
        appData.vouchers = [sourceBon];
        appData.inputs['POSTE FIXE'] = 3;
        saveAndCalc();
        const target = recentVouchers(readHistory(), workingDate, sourceBon, 'Q15')[0];
        const move = { date:workingDate, series:sourceBon, trip:lateTrip };
    `);
    return env;
}

test('recent vouchers exclude future days, revisions and conflicting products, farms or units', () => {
    const env = lateTripFixture();
    env.run(`
        const day = readHistory()['01/12/2026'];
        const records = { '31/12/2025':day, '30/11/2026':day, '03/12/2026':day,
            '01/12/2026': { ...day, revisions:[day] } };
        const matches = (source = sourceBon, farm = 'Q15') =>
            recentVouchers(records, workingDate, source, farm).map(item => item.date);
    `);
    assert.deepEqual(env.json('matches()'), ['01/12/2026', '30/11/2026', '31/12/2025']);
    assert.deepEqual(env.json("matches({...sourceBon,title:' myrtilles '})"), env.json('matches()'));
    for (const variant of ["{...sourceBon,kind:'custom'}", "{...sourceBon,unit:'pots'}",
        "{...sourceBon,title:'Fraises'}", "sourceBon,'Q16'", "sourceBon,''"]) {
        assert.deepEqual(env.json('matches(' + variant + ')'), []);
    }
    assert.equal(env.run('planVoucherMove(target, {...lateTrip, no:3}).no'), 3);
    assert.equal(env.run('planVoucherMove(target, lateTrip).no'), 2);
    assert.equal(env.run("nextTripNumber({trips:[{no:1},{no:999}]})"), 2);
});

test('late trip move rolls back both days on storage failure, never double counts on retry', () => {
    const env = lateTripFixture();
    const before = env.json('appData');
    const history = env.json('readHistory()');
    env.failOnce('agri_history_v12');
    assert.throws(() => env.run('saveRecentVoucher(target, null, move)'), /Enregistrement impossible/);
    assert.deepEqual(env.json('readHistory()'), history);
    assert.deepEqual(env.json('appData'), before);
    assert.deepEqual(JSON.parse(env.values.get('agri_draft_v12')), before);
    assert.equal(env.values.has('agri_transaction_v1'), false);
    env.run('const revised = saveRecentVoucher(target, null, move)');
    assert.equal(env.run('voucherContent(revised.series).total'), '708 kg');
    assert.deepEqual(env.json('appData'), { ...before, vouchers: [] });
    assert.deepEqual(env.json('readHistory()["01/12/2026"].stats'), history['01/12/2026'].stats);
    assert.throws(() => env.run('saveRecentVoucher(target, null, move)'), /a changé/);
    assert.throws(() => env.run('saveRecentVoucher(revised, null, move)'), /Vérifiez/);
    const restored = harness(Object.fromEntries(env.values), '2026-12-02T10:00:00Z');
    assert.equal(restored.run('appData.vouchers.length'), 0);
    assert.equal(restored.run('voucherTotal(recentVouchers(readHistory(), workingDate)[0].series)'), '708 kg');
});

test('adding, editing and removing a third trip leaves earlier trips, unrelated work and backups intact', () => {
    const env = lateTripFixture();
    env.run(`
        const pair = saveRecentVoucher(target, null, move);
        const earlier = cloneData(pair.series);
        const today = cloneData(appData);
        const third = saveRecentVoucher(pair, planVoucherMove(pair, { ...lateTrip, no:3, amountMilli:10500 }).updated);
    `);
    assert.equal(env.run('voucherTotal(third.series)'), '718,5 kg');
    env.run(`
        const corrected = saveRecentVoucher(third, { ...third.series, trips:third.series.trips.map(
            t => t.no === 3 ? { ...t, amountMilli:null } : t) });
    `);
    assert.equal(env.run('voucherContent(corrected.series).missingTotal'), true);
    env.run('saveRecentVoucher(corrected, earlier)');
    assert.deepEqual(env.json('appData'), env.json('today'));
    assert.deepEqual(env.json('recentVouchers(readHistory(),workingDate)[0].series'), env.json('earlier'));
    const backup = env.json('createBackup()');
    const other = harness({}, '2026-12-02T10:00:00Z');
    assert.equal(restore(other, backup), true);
    assert.equal(other.run('voucherTotal(recentVouchers(readHistory(),workingDate)[0].series)'), '708 kg');
});

test('voucher templates stay with the farm and kind, ignoring snapshots and future days', () => {
    const env = lateTripFixture();
    env.run(`
        const closed = readHistory()['01/12/2026'];
        const reportWith = (title, domaine = 'Q15') => {
            const copy = cloneData(closed);
            copy.raw.vouchers[0].title = title;
            copy.raw.headerInfo.domaine = domaine;
            return copy;
        };
        const older = reportWith('Ancien bon');
        const newest = reportWith('Bon retenu');
        newest.revisions = [reportWith('Version remplacée')];
        const otherFarm = reportWith('Autre ferme', 'Q16');
        otherFarm.raw.vouchers = Array.from({length:10}, (_, i) => ({...otherFarm.raw.vouchers[0], title:'Autre ' + i}));
        const historyForForms = {'28/11/2026':older, '01/12/2026':otherFarm, '30/11/2026':newest, '05/12/2026':reportWith('Futur')};
        const emptyDay = clearedDraft(appData);
        const suggested = voucherTemplates(historyForForms, workingDate, emptyDay);
    `);
    assert.equal(env.run("suggested.get('shipment').title"), 'Bon retenu');
    assert.equal(env.run("suggested.has('transfer') || suggested.has('custom')"), false);
    assert.equal(env.run("voucherTemplates(historyForForms, workingDate, appData).get('shipment').title"), 'Myrtilles');
    assert.equal(env.run("voucherTemplates(historyForForms, workingDate, {...emptyDay,headerInfo:{domaine:'Q17'}}).size"), 0);
    assert.equal(env.run("lastVoucherTrip({trips:[{no:2, departure:'00:00'},{no:1, departure:'13:04'}]}).departure"), '00:00');
});

test('delivery date is independent from the archive key and survives backups and corrections', () => {
    const env = lateTripFixture();
    assert.equal(env.run('voucherDate(target.series, target.date)'), '01/12/2026');
    env.run(`
        const backdated = saveRecentVoucher(target, { ...target.series, deliveryDate:'30/11/2026' });
        const combined = saveRecentVoucher(backdated, null, move);
    `);
    assert.equal(env.run('combined.date'), '01/12/2026');
    assert.equal(env.run('voucherDate(combined.series, combined.date)'), '30/11/2026');
    assert.equal(env.run('workingDate'), '02/12/2026');
    assert.equal(env.run('voucherTotal(combined.series)'), '708 kg');
    const backup = env.json('createBackup()');
    const restored = harness({}, '2026-12-02T10:00:00Z');
    assert.equal(restore(restored, backup), true);
    const current = restored.json("readHistory()['01/12/2026']");
    assert.equal(current.raw.vouchers[0].deliveryDate, '30/11/2026');
    assert.equal(current.revisions[0].raw.vouchers[0].deliveryDate, undefined);
    backup.history['01/12/2026'].raw.vouchers[0].deliveryDate = '31/11/2026';
    assert.equal(restore(restored, backup), false);
    assert.deepEqual(restored.json("readHistory()['01/12/2026']"), current);
});

test('each recap has one independent, escaped heading across voucher kinds', () => {
    const env = harness();
    env.run(`
        const one = {no:1, plate:'12345-A-34', variety:'', departure:'12:10', amountMilli:1000, rejectMilli:null, extra:[]};
        const example = kind => ({kind, title:'Titre individuel', unit:kind === 'shipment' ? 'kg' : 'pots',
            hidden:voucherDefaults(kind), trips:[one,{...one,no:2}]});
    `);
    for (const [kind, label] of [['shipment', 'livraisons'], ['transfer', 'transferts'], ['custom', 'voyages']]) {
        const base = env.json("example('" + kind + "')");
        const custom = {...base, recapTitle:'Bilan <nord> & sud'};
        assert.equal(env.run('voucherContent(' + JSON.stringify(base) + ').title'), 'Récapitulatif des ' + label);
        env.run('appData.vouchers = [' + JSON.stringify(custom) + ']; validateVouchers(appData.vouchers)');
        assert.equal(env.run('voucherContent(appData.vouchers[0], 1).title'), base.title);
        const recap = env.run("voucherMessage(voucherContent(appData.vouchers[0]), workingDate, 'Q07')");
        assert.equal(recap.split(custom.recapTitle).length, 2);
        assert.doesNotMatch(recap, /Titre individuel/);
        const card = env.run('voucherCard(voucherContent(appData.vouchers[0]), workingDate, reportIdentity(appData))');
        assert.match(card, /<h2>Bilan &lt;nord&gt; &amp; sud<\/h2>/);
        assert.doesNotMatch(card, /Titre individuel|<nord>/);
    }
    env.run('saveAndCalc()');
    const backup = env.json('createBackup()');
    const other = harness();
    assert.equal(restore(other, backup), true);
    assert.equal(other.run('voucherContent(appData.vouchers[0]).title'), 'Bilan <nord> & sud');
    for (const value of ['a'.repeat(81), 'Invalid\ntitle', 42]) {
        backup.draft.vouchers[0].recapTitle = value;
        assert.equal(restore(other, backup), false);
        assert.equal(other.run('voucherContent(appData.vouchers[0]).title'), 'Bilan <nord> & sud');
    }
});

test('movement headcounts survive backup and rollover, with older movements still readable', () => {
    const env = harness();
    env.run(`appData.extraInfo.transfers = [
        {type:'ÉQUIPE', count:2, headcount:37, location:'Q18', team:'A <B>'},
        'Transféré : 1 OUVRIER Vers Q03'
    ];
    appData.extraInfo.strangers = [
        'Étrangers : 02 Éq Du Q29',
        {type:'ÉQUIPE', count:3, headcount:46, location:'Q11', team:''}
    ]; saveAndCalc()`);
    const backup = env.json('createBackup()');
    const target = harness();
    assert.equal(restore(target, backup), true);
    assert.deepEqual(target.json('appData.extraInfo'), backup.draft.extraInfo);
    assert.deepEqual(target.json("teamMovement('Transféré : 2 ÉQUIPES Vers Q18 · Groupe A')"),
        {type:'ÉQUIPE', count:2, headcount:null, location:'Q18', team:'Groupe A'});
    target.setNow('2026-12-02T12:00:00Z');
    assert.equal(target.run('ensureWorkingDay()'), true);
    assert.deepEqual(target.json('appData.extraInfo.transfers'), []);
    const date = "'01/12/2026'";
    const args = date + ', readHistory()[' + date + ']';
    for (const html of ['buildAtlasCard("embauche-transfert", ' + args + ')',
        'buildAtlasCard("rapport-journalier", ' + args + ')', 'generateReportHTML(' + args + ')']) {
        const text = target.run(html);
        assert.match(text, /A &lt;B&gt;/);
        assert.match(text, /2 Éq · 37 prs/);
        assert.match(text, /3 Éq · 46 prs/);
        assert.match(text, /De Q29/);
        assert.doesNotMatch(text, /\[object Object\]|· 0 prs/);
    }
    for (const bad of [-1, 1.5, 0, '37']) {
        backup.draft.extraInfo.transfers[0].headcount = bad;
        const recipient = harness();
        seed(recipient, 4);
        const before = recipient.json('appData');
        assert.equal(restore(recipient, backup), false);
        assert.deepEqual(recipient.json('appData'), before);
    }
});

test('retrying a team transfer after a failed save does not duplicate the movement', () => {
    const env = harness();
    env.run(`movMode='transfert';
        document.getElementById('mov-type').value='ÉQUIPE';
        document.getElementById('input-mov-qty').value='2';
        document.getElementById('input-mov-effectif').value='37';
        document.getElementById('mov-loc').value='Q18'`);
    env.failOnce('agri_draft_v12');
    env.run('confirmMovement()');
    assert.deepEqual(env.json('appData.extraInfo.transfers'), []);
    env.run('confirmMovement()');
    assert.deepEqual(env.json('appData.extraInfo.transfers'), [
        {type:'ÉQUIPE', count:2, headcount:37, location:'Q18', team:''}
    ]);
});

test('movement categories remain optional and independent of attendance in backups and generated cards', () => {
    const env = harness();
    env.run(`appData.extraInfo.hireEntries=[
        {type:'ÉQUIPE', team:'', count:11},
        {type:'ÉQUIPE', team:'Groupe <A>', count:7, teamKind:'marocaine'},
        {type:'OUVRIER', team:'Renfort', count:1}
    ];
    appData.extraInfo.transfers=[
        {type:'ÉQUIPE', team:'', count:1, teamKind:'subsaharienne', location:'Q14', headcount:null},
        {type:'ÉQUIPE', team:'', count:2, teamKind:'subsaharienne', location:'Q15', headcount:31}
    ]; saveAndCalc()`);
    const backup = env.json('createBackup()');
    const restored = harness();
    assert.equal(restore(restored, backup), true);
    assert.deepEqual(restored.json('appData.extraInfo'), backup.draft.extraInfo);
    assert.deepEqual(restored.json('currentReport().stats.africanTeams'), []);
    assert.equal(restored.run('hireText(appData.extraInfo.hireEntries[0])'), 'Équipe · 11 prs');
    const report = restored.run('buildAtlasCard("rapport-journalier", workingDate, currentReport())');
    assert.match(report, /Équipe marocaine/);
    assert.match(report, /Groupe &lt;A&gt;/);
    assert.match(report, /1 Éq subsaharienne<\/span>/);
    assert.match(report, /2 Éq subsahariennes · 31 prs/);
    assert.doesNotMatch(report, /Équipe complète|0 prs/);
    for (const [key, index, value] of [['transfers',0,'other'], ['hireEntries',1,{}], ['hireEntries',2,'marocaine']]) {
        const invalid = env.json('createBackup()');
        invalid.draft.extraInfo[key][index].teamKind = value;
        assert.equal(restore(restored, invalid), false);
        assert.deepEqual(restored.json('appData.extraInfo'), backup.draft.extraInfo);
    }
});

test('custom fields alone archive a day, with only the reusable layout carried into tomorrow', () => {
    const env = harness();
    env.run(`
        const card = newCustomCard();
        card.title = 'Départs';
        card.format = 'portrait';
        card.date = false;
        card.rows = [
            { ...customRow('heading'), label: 'Lots' },
            { ...customRow('field'), label: 'Lot', value: 'B-13' },
            { ...customRow('note'), value: 'Retard' },
            { ...customRow('auto', 'total'), label: 'Présents', hidden: true }
        ];
        appData.customCards.push(card);
        saveAndCalc();
    `);
    const backup = env.json('createBackup()');
    const target = harness();
    assert.equal(restore(target, backup), true);
    assert.equal(target.run('hasDailyEntries()'), true);
    target.setNow('2026-12-02T12:00:00Z');
    assert.equal(target.run('ensureWorkingDay()'), true);
    const archived = target.json("readHistory()['01/12/2026'].raw.customCards[0]");
    assert.deepEqual(archived, backup.draft.customCards[0]);
    assert.deepEqual(target.json('appData.customCards[0]'), {
        ...archived, rows: archived.rows.map(row => ({ ...row, value: '' }))
    });
    assert.equal(target.run('hasDailyEntries()'), false);
    assert.equal(target.run('customOutput(appData.customCards[0], new Map(), workingDate, {})'), null);
    const invalid = structuredClone(backup);
    invalid.draft.customCards[0].rows[3].source = '__proto__';
    assert.equal(restore(target, invalid), false);
    assert.deepEqual(target.json("readHistory()['01/12/2026'].raw.customCards[0]"), archived);
    delete backup.draft.customCards;
    const legacy = harness();
    assert.equal(restore(legacy, backup), true);
    assert.deepEqual(legacy.json('appData.customCards'), []);
});

test('custom text and PNG share the selected headcounts, omit hidden or empty fields and escape user text', () => {
    const env = harness();
    env.run(`
        appData.headerInfo = { domaine: 'Q15' };
        appData.teams = [{name:'Groupe', type:'africain', ops:[
            {name:'Récolte', count:5}, {name:'Récolte', count:7}, {name:'Nettoyage', count:0}
        ]}];
        const card = { ...newCustomCard(), title:'<titre>', farm:false, signature:false, date:false,
            rows:[
                { ...customRow('heading'), label:'Bilan' },
                { ...customRow('field'), label:'Écart', value:'0' },
                { ...customRow('note'), value:'<img src=x>' },
                { ...customRow('field'), label:'Secret', value:'XXX', hidden:true },
                { ...customRow('field'), label:'Vide' },
                customRow('auto','subTotal'),
                { ...customRow('auto','operation:Récolte'), label:'Cueilleurs' },
                { ...customRow('heading'), label:'Sans contenu' },
                customRow('auto','operation:Nettoyage')
            ] };
        const render = () => customOutput(card, customDailyData(appData, summarizeDraft(appData)), workingDate, reportIdentity(appData));
    `);
    const out = env.json('render()');
    assert.match(out.text, /Écart : 0/);
    assert.match(out.text, /Effectif des équipes subsahariennes : 12 prs/);
    assert.match(out.text, /Cueilleurs : 12 prs/);
    assert.match(out.html, /&lt;titre&gt;/);
    assert.match(out.html, /&lt;img src=x&gt;/);
    assert.doesNotMatch(out.html + out.text, /XXX|Secret|Q15|<time|décembre|Vide|Sans contenu|Nettoyage/);
    assert.doesNotMatch(out.html, /<img/);
    env.run('appData.teams[0].ops[1].count = 8');
    assert.match(env.run('render().text'), /Cueilleurs : 13 prs/);
});

test('field dates cross month, year and leap day. Only four blank reports show R.A.S', () => {
    const env = harness();
    assert.equal(env.run("dayBefore('01/01/2027')"),'31/12/2026');
    assert.equal(env.run("dayBefore('01/03/2028')"),'29/02/2028');
    assert.equal(env.run("dayBefore('01/03/2027')"),'28/02/2027');
    assert.equal(env.run('declarationsEntered(appData)'),false);
    const reset = env.json(`Object.fromEntries(Object.keys(declarationKinds).map(kind =>
        [kind, declarationContent(kind,newDeclaration(kind),appData).blocks.map(b=>b.value)]))`);
    assert.deepEqual(reset,{engines:['R.A.S'],hours:['R.A.S'],works:['R.A.S'],fuel:[],products:[],absence:['R.A.S'],residents:[]});
    env.run(`const hours = newDeclaration('hours');
        hours.rows[0].name = 'Personne';
        appData.declarations.hours = hours;`);
    assert.equal(env.run('declarationsEntered(appData)'),true);
    assert.deepEqual(env.json(`declarationContent('hours',hours,appData).blocks`), [{kind:'note',value:'Personne'}]);
    assert.equal(env.run('summarizeDraft(appData).full.m_mo'),0);
});

test('hours total minutes exactly, including decimal and clock input, without counting workers twice', () => {
    const env = harness();
    const cases = [['1.5h',90],['1,5',90],['+2h',120],['1h30',90],['01:30',90],['٠٫٢٥',15],['0',0],['',null]];
    for (const [value, minutes] of cases) assert.equal(env.run(`extraMinutes('${value}')`),minutes);
    for (const input of ['1h65','3:99','-1','24:15','1,555','abc']) assert.throws(()=>env.run(`extraMinutes('${input}')`));
    env.run(`const card = newDeclaration('hours');
        card.rows = ['0.25','1,5','1:30'].map((hours,i) => ({name:'Personne '+i, hours, task:''}));
        appData.declarations.hours = card;`);
    assert.equal(env.run("declarationContent('hours',card,appData).blocks.at(-1).value"),'3 h 15');
    env.run("card.rows[2].hours = ''");
    assert.equal(env.run("declarationContent('hours',card,appData).blocks.some(b=>b.total)"),false);
});

test('independent per-farm recipes persist through restoration without changing local values or archived quantities', () => {
    const source = harness();
    source.run(`appData.headerInfo = {domaine:'Q15'};
        const card = newDeclaration('products');
        card.date = dayBefore(workingDate);
        card.rows = [{family:'Engrais',product:'A',quantity:'0,08',unit:'kg'},
            {family:'Phytos',product:'B',quantity:'25',unit:'mL'}];
        for (const [index,quantity] of ['0,08','0,25','0,61'].entries()) {
            card.mix = index + 1;
            card.rows[0].quantity = quantity;
            appData.mixPresets.push(mixRecipe(appData,card));
        }
        card.rows[0].quantity = '0,65';
        appData.declarations.products = card;
        saveAndCalc()`);
    const backup = source.json('createBackup()');
    const env = harness();
    assert.equal(restore(env,backup),true);
    assert.equal(env.run('mixFor(appData,3).rows[0].quantity'),'0,61');
    env.setNow('2026-12-02T12:00:00Z');
    assert.equal(env.run('ensureWorkingDay()'),true);
    assert.equal(env.run('hasDailyEntries()'),false);
    assert.equal(env.run("readHistory()['01/12/2026'].raw.declarations.products.rows[0].quantity"),'0,65');
    assert.equal(env.run("readHistory()['01/12/2026'].raw.declarations.products.date"),'30/11/2026');
    assert.equal(env.run('appData.declarations.products.rows[0].quantity'),'');
    assert.equal(env.run('mixFor(appData,3).rows[0].quantity'),'0,61');
    assert.equal(env.run("appData.headerInfo.domaine='Q12'; mixFor(appData,3)"),undefined);
    env.run("appData.headerInfo.domaine='Q15'; appData.mixPresets.pop(); mixFor(appData,1).rows[0].quantity='14'");
    assert.equal(restore(env,backup),true);
    assert.deepEqual(env.json('appData.mixPresets.map(i=>i.rows[0].quantity)'),['14','0,25','0,61']);
    const before = env.json('appData');
    for (const mutate of [
        draft => { draft.mixPresets.push(draft.mixPresets[0]); },
        draft => { draft.mixPresets[0].rows[0].quantity='-4'; },
        draft => { draft.mixPresets[0].rows[0].unit='unknown'; },
        draft => { draft.declarations.products.date='31/11/2026'; },
        draft => { draft.declarations.products.rows=[null]; }
    ]) {
        const bad = structuredClone(backup);
        mutate(bad.draft);
        assert.equal(restore(env,bad),false);
        assert.deepEqual(env.json('appData'),before);
    }
    delete backup.draft.mixPresets;
    delete backup.draft.declarations;
    const old = harness();
    assert.equal(restore(old,backup),true);
    assert.deepEqual(old.json('appData.mixPresets'),[]);
    assert.deepEqual(old.json('appData.declarations'),{});
});

test('new reports preserve precision, escape names and avoid fuel estimates and repeated roster entries', () => {
    const env = harness();
    env.run(`const fuel = newDeclaration('fuel');
        Object.assign(fuel.rows[0],{dieselUsed:'0',petrolStock:'0.08'});
        fuel.date = workingDate;
        const renderFuel = () => renderCardBlocks(fuel,declarationContent('fuel',fuel,appData),workingDate,{});`);
    assert.match(env.run('renderFuel().text'),/Gasoil : 0 L[\s\S]*Essence : 0,08 L/);
    assert.doesNotMatch(env.run('renderFuel().text'),/Entrée|R\.A\.S/);
    env.run(`appData.localPeople = [{name:'<Nom>',group:'douar',present:true,role:'Ouvrier'}];
        const roster = newDeclaration('residents');
        roster.rows[0].name = '<nom>';
        const report = renderCardBlocks(roster,declarationContent('residents',roster,appData),workingDate,{});`);
    assert.equal(env.run("report.text.match(/<nom>/gi).length"),1);
    assert.match(env.run('report.html'),/&lt;Nom&gt;/);
    assert.equal(env.run("declarationQuantity('2','voyage',true)"),'2 voyages');
    assert.throws(()=>env.run("declarationQuantity('1.5','prs',true)"));
});

test('subsaharan supervision wins over FF and stays out of both labour and the domestic group', () => {
    const env = harness();
    env.run(`appData.inputs = {'POSTE FIXE':5,'FAUX FIXE':16,'GARDIENS':8};
        appData.teams = [
           {name:'A',type:'maroc',ops:[{name:'Récolte',count:111}]},
           {name:'B',type:'africain',ops:[{name:'Récolte',count:26},{name:'Encadrement',count:1,customCat:'FF'}]}];
        appData.halfTeams = [{name:'C',type:'africain',ops:[{name:'Chef d’équipe',count:1,customCat:'FF'}]}];
        const splitStats = summarizeDraft(appData);`);
    assert.deepEqual(env.json('splitStats.full'), {m_mo:111,m_ff:16,m_pf:5,m_gard:8,a_mo:26,a_enc:2});
    assert.equal(env.run('atlasTotal(atlasWorkforce(splitStats.full))'), 168);
    assert.equal(env.run('splitStats.half.enc'),1);
    assert.deepEqual(env.json('atlasWorkforce(splitStats.full)'),[
        ['Main-d’œuvre',137],['Postes fixes',5],['Faux fixes',18],['Gardiens',8]
    ]);
    assert.equal(env.run('customDailyData(appData,splitStats).get("subSupervision").value'),'2 prs');
    assert.equal(env.run('customDailyData(appData,splitStats).get("ff").value'),'18 prs');
    const card = key => env.run(`buildAtlasCard('${key}', workingDate, {raw:appData,stats:splitStats})`);
    const ordinary = card('effectif');
    assert.doesNotMatch(ordinary, /Encadrement/);
    assert.ok(ordinary.includes('<dt>Faux fixes</dt><dd>18</dd>'));
    assert.ok(ordinary.includes('class="temp" style="flex:18"'));
    for (const key of ['repartition','rapport-journalier']) {
        const split = card(key);
        assert.ok(split.includes('<dt>Faux fixes</dt><dd>16</dd>'));
        assert.ok(split.includes('<dt>Encadrement</dt><dd>2</dd>'));
        assert.ok(split.includes('<strong>168</strong>'));
    }
    assert.ok(card('repartition').includes('<dt>Total</dt><dd>140</dd>'));
    assert.ok(card('repartition').includes('<dt>Total</dt><dd>28</dd>'));
    assert.equal(env.run('splitStats.full.m_ff'),16);
    assert.equal(env.run(`appData.includeHalfDayInRecap=false; summarizeDraft(appData).full.a_enc`),1);
    assert.equal(env.run('atlasWorkforce(summarizeDraft(appData).full)[2][1]'),17);
});

test('moving to supervision keeps every allocation and can reuse a line without adding attendance', () => {
    const env = harness();
    env.run(`appData.transports = ['a','b'].map(id=>({id,name:id,vehicleType:'Bus',matricule:'',depart:'Lieu'}));
        const group = {name:'A',type:'africain',ops:[
            {name:'Récolte',source:'vehicle:a',count:12},{name:'Récolte',source:'vehicle:b',count:15},
            {name:'Encadrement',source:'vehicle:b',count:1,customCat:'FF'}]};
        appData.teams=[group];
        splitSupervision(appData,group,group.ops[0],13);
        splitSupervision(appData,group,group.ops[0],1);
        splitSupervision(appData,group,group.ops[1],1);
        const daily = summarizeDraft(normaliseDraft(appData));`);
    assert.equal(env.run('group.ops.length'),4);
    assert.equal(env.run('daily.globalOps.Encadrement'),3);
    assert.equal(env.run('daily.globalRecolteWorkers'),25);
    assert.equal(env.run('daily.harvest.africain[0].cap'),3);
    assert.deepEqual(env.json('daily.transportList.map(row=>row.count)'),[12,16]);
    assert.equal(env.run('daily.full.m_ff'),0);
    assert.equal(env.run('daily.full.a_enc+daily.full.a_mo'),28);
});

test('archive memory includes revisions, isolates farms, merges names, and keeps old absences out of suggestions', () => {
    const env = harness();
    env.run(`function archive(farm, rows){
        const raw=newDraft();
        raw.headerInfo={domaine:farm};
        raw.declarations.absence={...newDeclaration('absence'),rows:rows.map(item=>({...declarationRow('absence'),...item}))};
        return {raw,stats:summarizeDraft(raw)};
    }
    appData.headerInfo={domaine:'Q15'};
    const archiveDays={
        '30/11/2026':{...archive('Q15',[{name:'A',event:'Absence',reason:'Congé'}]),revisions:[
            archive('Q15',[{name:'B'},{name:' a ',category:'PF',role:'Chef'}])
        ]},
        '29/11/2026':archive('Q15',[{name:'C'},{name:'D'}]),
        '28/11/2026':archive('Q07',[{name:'Z'}])
    };
    const memory=declarationMemory(normaliseHistory(archiveDays),appData,'absence');
    const draftCard=newDeclaration('absence');
    addDeclarationChoices(appData,'absence',draftCard,memory.choices);
    addDeclarationChoices(appData,'absence',draftCard,memory.choices);`);
    assert.deepEqual(env.json('draftCard.rows.map(row=>row.name)'),['A','B','C','D']);
    assert.deepEqual(env.json('draftCard.rows[0]'),{name:'A',role:'Chef',category:'PF',event:'',reason:'',time:''});
    assert.equal(env.run('memory.snapshots.length'),3);
    env.run(`reuseDeclaration('absence',draftCard,memory.snapshots[0]);draftCard.rows[0].reason='Corrigé'`);
    assert.equal(env.run('memory.snapshots[0].rows[0].reason'),'Congé');
});

test('recruit and host labels are independent, optional, validated and preserved by backup', () => {
    const env=harness();
    env.run(`appData.extraInfo.hireEntries=[
        {type:'OUVRIER',count:3,team:'A',recruitKind:'subsaharienne',hostKind:'marocaine'},
        {type:'OUVRIER',count:4,team:'B',recruitKind:'marocaine',hostKind:'marocaine'},
        {type:'OUVRIER',count:1,team:''}];saveAndCalc();`);
    const restored=harness(Object.fromEntries(env.values));
    assert.deepEqual(restored.json('atlasMovementGroups(appData.extraInfo)[0][2]'),[
        ['Recrues subsahariennes','Équipe marocaine · A','3 prs'],
        ['Recrues marocaines','Équipe marocaine · B','4 prs'],
        ['Nouvelles recrues','','1 prs']]);
    assert.equal(restored.run('atlasTotal(atlasWorkforce(summarizeDraft(appData).full))'),0);
    assert.throws(()=>restored.run(`appData.extraInfo.hireEntries[0].hostKind='X';normaliseDraft(appData)`),/embauches/);
});

test('replacing active work is atomic, preserves variants and survives edits and a restart', () => {
    const source = harness(); seed(source, 27);
    source.run(`appData.teams.push({name:'A',type:'maroc',ops:[{name:'Couture',count:7}]});
        appData.headerInfo.domaine='Q15'; saveAndCalc()`);
    const backup = source.json('createBackup()');
    const target = harness(); seed(target, 15); target.run('saveDay()'); seed(target, 3);
    const before = Object.fromEntries(target.values);
    const apply = () => target.run(`restoreBackup(${JSON.stringify(backup)}, 'use')`);
    target.failOnce('agri_draft_v12');
    assert.equal(apply(),false);
    assert.deepEqual(Object.fromEntries(target.values),before);
    assert.equal(target.run("appData.inputs['POSTE FIXE']"),3);
    assert.equal(apply(),true);
    assert.equal(apply(),true);
    const day = target.json("readHistory()[workingDate]");
    assert.equal(day.stats.full.m_pf,15);
    assert.deepEqual(day.revisions.map(row => [row.kind,row.stats.full.m_pf]),[['before-restore',3]]);
    assert.equal(target.json('appData').teams[0].ops[0].count,7);
    seed(target, 28);
    const after = harness(Object.fromEntries(target.values));
    assert.equal(after.run("appData.inputs['POSTE FIXE']"),28);
    assert.equal(after.run('appData.teams[0].ops[0].count'),7);
    assert.equal(after.run('localStorage.getItem(STORAGE.closed)'),null);
});

test('explicitly copying an earlier draft retains the source date and opens the counts today', () => {
    const source = harness(); seed(source, 9);
    source.run(`appData.vouchers = [{kind:'transfer', title:'Transfert', unit:'pots', hidden:voucherDefaults('transfer'),
        trips:[{no:1, variety:'', departure:'', plate:'', amountMilli:1000, rejectMilli:null, extra:[]}]}]`);
    const backup = source.json('createBackup()');
    const target = harness({},'2026-12-02T09:00:00Z');
    seed(target, 4); target.run('saveDay()');
    assert.equal(target.run(`restoreBackup(${JSON.stringify(backup)}, 'use')`),true);
    const loaded = harness(Object.fromEntries(target.values),'2026-12-02T09:00:00Z');
    assert.equal(loaded.run('workingDate'),'02/12/2026');
    assert.equal(loaded.run("appData.inputs['POSTE FIXE']"),9);
    assert.equal(loaded.run("readHistory()['01/12/2026'].stats.full.m_pf"),9);
    assert.equal(loaded.run("readHistory()['02/12/2026'].stats.full.m_pf"),4);
    assert.equal(loaded.run('appData.vouchers[0].deliveryDate'),'01/12/2026');
    assert.equal(loaded.run("readHistory()['01/12/2026'].raw.vouchers[0].deliveryDate"),undefined);
    assert.equal(loaded.run('localStorage.getItem(STORAGE.closed)'),null);
});
