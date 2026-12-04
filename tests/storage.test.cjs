const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const sources = ['pointage-catalog.js', 'atlas-cards.js', 'pointage-model.js', 'pointage-storage.js', 'pointage-reports.js', 'pointage.js'].map(file =>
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
            classList: { add() {}, remove() {}, toggle() {} }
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
