const reportStorageKey = 'agri_history_v12';
// Keep the installed Android app's keys and origin so existing records remain readable.
const STORAGE = {
    draft: 'agri_draft_v12', history: reportStorageKey, active: 'agri_last_active_date',
    closed: 'agri_closed_date_v1', theme: 'agri_theme', journal: 'agri_transaction_v1',
    voucherFormat: 'agri_voucher_format_v1'
};
const appThemes = { light: '#f4f2eb', dark: '#132620', amoled: '#000000' };
const DATA_KEYS = [STORAGE.draft, STORAGE.history, STORAGE.active, STORAGE.closed, STORAGE.theme, STORAGE.voucherFormat];
const backupSizeLimit = 8 * 1024 * 1024; // Also enforced by the Android document picker.

function newDraft() {
    return {
        headerInfo: {}, inputs: {}, teams: [], halfTeams: [], transports: [], localPeople: [], sourceWorkforce: null,
        confirmedEmptyCards: [], vouchers: [], customCards: [], declarations: {}, mixPresets: [],
        extraInfo: { transfers: [], strangers: [], hireEntries: [], hires: { ancien: 0, nouveau: 0, af: 0 } },
        customOps: [], copyrightText: '', globalProduction: 0, productionData: {},
        customLocations: [], includeHalfDayInRecap: true
    };
}

let appData = newDraft();

let workingDate = '', storageBlocked = false, unsavedChanges = false;

const cloneData = value => JSON.parse(JSON.stringify(value));
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function storageStatus(message, error = false) {
    const status = document.getElementById('local-save-status');
    if (status) {
        status.textContent = error ? 'Non enregistré' : 'Enregistré';
        status.classList.toggle('save-error', error);
        status.title = message;
    }
    const detail = document.getElementById('storage-message');
    if (detail) {
        detail.textContent = message;
        detail.hidden = !error;
        detail.setAttribute('role', error ? 'alert' : 'status');
        detail.classList.toggle('save-error', error);
    }
}

function storageError(error) {
    unsavedChanges = true;
    storageStatus('Enregistrement impossible. Gardez l’application ouverte et exportez une sauvegarde JSON. '
        + (error?.message || ''), true);
}

function savedStatus(message) {
    if (!storageBlocked && !unsavedChanges) {
        storageStatus(message || `Saisie du ${workingDate} enregistrée sur cet appareil.`);
    }
}

function validDate(value) {
    if (typeof value !== 'string' || !/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return false;
    const [day, month, year] = value.split('/').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function validateTree(value, depth = 0) {
    if (depth > 20) throw new Error('Fichier trop complexe.');
    if (typeof value === 'string' && value.length > 100000) throw new Error('Texte trop long.');
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nombre invalide.');
    if (value && typeof value === 'object') {
        if (Object.keys(value).length > 50000) throw new Error('Trop de données dans une section.');
        for (const key of Object.keys(value)) {
            if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Clé de données non autorisée.');
            validateTree(value[key], depth + 1);
        }
    }
}

function numberMap(value) {
    // Older app versions allowed signed numbers; keep their values without silently rewriting them.
    if (!isRecord(value) || Object.values(value).some(number => typeof number !== 'number' || !Number.isFinite(number))) {
        throw new Error('Liste de nombres invalide.');
    }
    return value;
}

function stringList(value) {
    if (!Array.isArray(value) || value.some(text => typeof text !== 'string')) throw new Error('Liste de textes invalide.');
    return value;
}

function normaliseDraft(value) {
    if (!isRecord(value)) throw new Error('Saisie invalide.');
    validateTree(value);
    const defaults = newDraft();
    const draft = { ...defaults, ...cloneData(value) };
    if (!isRecord(draft.headerInfo) || Object.values(draft.headerInfo).some(text => typeof text !== 'string')) {
        throw new Error('En-tête invalide.');
    }
    if (draft.sourceWorkforce !== null && (!isRecord(draft.sourceWorkforce)
        || !Number.isSafeInteger(draft.sourceWorkforce.fixed) || draft.sourceWorkforce.fixed < 0
        || typeof draft.sourceWorkforce.date !== 'string')) throw new Error('Statut du relevé invalide.');
    validateVouchers(draft.vouchers);
    validateCustomCards(draft.customCards);
    validateDeclarations(draft.declarations);
    validateMixPresets(draft.mixPresets);
    numberMap(draft.inputs);
    numberMap(draft.productionData);
    numberMap({ globalProduction: draft.globalProduction });
    stringList(draft.customOps);
    stringList(draft.customLocations);
    draft.confirmedEmptyCards = [...new Set(stringList(draft.confirmedEmptyCards))]
        .filter(key => Object.hasOwn(atlasEmptyCards, key));
    if (typeof draft.copyrightText !== 'string' || typeof draft.includeHalfDayInRecap !== 'boolean') {
        throw new Error('Paramètres invalides.');
    }
    if (!isRecord(draft.extraInfo)) throw new Error('Mouvements invalides.');
    draft.extraInfo = { ...defaults.extraInfo, ...draft.extraInfo };
    draft.extraInfo.hires = { ...defaults.extraInfo.hires, ...draft.extraInfo.hires };
    const invalidTeamKind = entry => entry.teamKind !== undefined
        && (entry.type !== 'ÉQUIPE' || !movementTeamKinds.includes(entry.teamKind));
    for (const entries of [draft.extraInfo.transfers, draft.extraInfo.strangers]) {
        if (!Array.isArray(entries) || entries.some(entry => typeof entry !== 'string' && (
            !isRecord(entry) || entry.type !== 'ÉQUIPE' || !Number.isSafeInteger(entry.count) || entry.count < 1
            || (entry.headcount != null && (!Number.isSafeInteger(entry.headcount) || entry.headcount < 1))
            || typeof entry.location !== 'string' || !entry.location.trim() || typeof entry.team !== 'string' || invalidTeamKind(entry)
        ))) throw new Error('Mouvement d’équipes invalide.');
    }
    numberMap(draft.extraInfo.hires);
    if (!Array.isArray(draft.transports) || draft.transports.some(vehicle => !isRecord(vehicle)
        || typeof vehicle.id !== 'string' || typeof vehicle.name !== 'string' || typeof vehicle.matricule !== 'string'
        || typeof vehicle.vehicleType !== 'string' || typeof vehicle.depart !== 'string'
        || (vehicle.count != null && (!Number.isSafeInteger(vehicle.count) || vehicle.count < 0)))) {
        throw new Error('Liste de transports invalide.');
    }
    if (!Array.isArray(draft.localPeople) || draft.localPeople.some(person => !isRecord(person)
        || typeof person.id !== 'string' || typeof person.name !== 'string' || typeof person.role !== 'string'
        || !Object.hasOwn(residenceLabels, person.group) || typeof person.origin !== 'string'
        || (person.present != null && typeof person.present !== 'boolean'))) {
        throw new Error('Liste de personnel invalide.');
    }
    if (!Array.isArray(draft.extraInfo.hireEntries) || draft.extraInfo.hireEntries.some(entry =>
        !isRecord(entry) || !['OUVRIER', 'ÉQUIPE'].includes(entry.type) || typeof entry.team !== 'string'
        || !countPeople(entry.count) || invalidTeamKind(entry)
        || ['recruitKind', 'hostKind'].some(key => entry[key] !== undefined
            && (entry.type !== 'OUVRIER' || !movementTeamKinds.includes(entry[key]))))) {
        throw new Error('Liste d’embauches invalide.');
    }
    for (const teams of [draft.teams, draft.halfTeams]) {
        if (!Array.isArray(teams)) throw new Error('Liste d’équipes invalide.');
        for (const team of teams) {
            if (!isRecord(team) || typeof team.name !== 'string' || !['maroc', 'africain', 'domaine'].includes(team.type)) {
                throw new Error('Équipe invalide.');
            }
            team.ops ??= [];
            if (team.unassignedNames !== undefined) stringList(team.unassignedNames);
            if (!Array.isArray(team.ops)) throw new Error('Opérations invalides.');
            for (const key of ['startT', 'endT', 'matricule', 'depart', 'vehicleType', 'transportMode', 'serre', 'id', 'nameKind', 'transportId', 'caporals', 'chiefs', 'importDomain', 'importLayout', 'importKey', 'importDate']) {
                if (team[key] !== undefined && typeof team[key] !== 'string') throw new Error('Information d’équipe invalide.');
            }
            if (team.showInTransport !== undefined && typeof team.showInTransport !== 'boolean') throw new Error('Transport invalide.');
            for (const operation of team.ops) {
                if (!isRecord(operation) || typeof operation.name !== 'string'
                    || (operation.source !== undefined && typeof operation.source !== 'string')
                    || (operation.customCat !== undefined && typeof operation.customCat !== 'string')) {
                    throw new Error('Opération invalide.');
                }
                numberMap({ count: operation.count });
                if (operation.importedNames !== undefined) stringList(operation.importedNames);
                const pendingGuards = operation.guardMode === 'mixed' && operation.guardCount === null;
                if (operation.guardMode !== undefined && (!['all', 'none', 'mixed'].includes(operation.guardMode)
                    || (!pendingGuards && (!Number.isSafeInteger(operation.guardCount) || operation.guardCount < 0)))) {
                    throw new Error('Fonction de l’opération invalide.');
                }
            }
        }
    }
    return draft;
}

function normaliseReport(value) {
    if (!isRecord(value) || !isRecord(value.stats) || !isRecord(value.raw)) throw new Error('Rapport invalide.');
    validateTree(value);
    const report = cloneData(value);
    report.raw = normaliseDraft(report.raw);
    numberMap(report.stats.full);
    if (report.stats.half !== undefined) {
        if (!isRecord(report.stats.half)) throw new Error('Récapitulatif invalide.');
        const { ops, ...counts } = report.stats.half;
        numberMap(counts);
        if (ops !== undefined) numberMap(ops);
    }
    for (const key of ['globalOps', 'transportCounts']) {
        if (report.stats[key] !== undefined) numberMap(report.stats[key]);
    }
    if (report.revisions !== undefined) {
        if (!Array.isArray(report.revisions) || report.revisions.some(version => version?.revisions !== undefined)) {
            throw new Error('Versions de rapport invalides.');
        }
        report.revisions = report.revisions.map(normaliseReport);
    }
    return report;
}

function normaliseHistory(value) {
    if (!isRecord(value)) throw new Error('Archives invalides.');
    validateTree(value);
    const history = {};
    for (const [date, report] of Object.entries(value)) {
        if (!validDate(date)) throw new Error('Date d’archive invalide.');
        history[date] = normaliseReport(report);
    }
    return history;
}

function readHistory() {
    return normaliseHistory(JSON.parse(localStorage.getItem(STORAGE.history) || '{}'));
}

// Change one voucher without reopening a closed workday or recalculating its workforce.
// For a trip already saved today, both sides of the move share one rollback journal.
function saveRecentVoucher(target, updated, move = null) {
    const { date, index, series } = target;
    const history = readHistory();
    const report = history[date];
    if (!report || stableData(report.raw.vouchers[index]) !== stableData(series)
        || reportIdentity(report.raw, report.stats).farm !== target.farm) {
        throw new Error('Le bon a changé. Rouvrez les bons récents.');
    }
    const updates = {};
    let remaining;
    if (move) {
        const source = move.series;
        if (workingDate !== localDate() || move.date !== workingDate || !appData.vouchers.includes(source)
            || !source.trips.includes(move.trip) || !compatibleVoucher(target, source, reportIdentity(appData).farm)) {
            throw new Error('Vérifiez la date, la ferme et le bon à rattacher.');
        }
        updated = planVoucherMove(target, move.trip).updated;
        const trips = source.trips.filter(item => item !== move.trip);
        remaining = appData.vouchers.flatMap(item => item !== source ? [item] : trips.length ? [{ ...source, trips }] : []);
        validateVouchers(remaining);
        updates[STORAGE.draft] = JSON.stringify({ ...appData, vouchers: remaining });
    }
    const next = reportWithoutVersions(report);
    next.raw.vouchers.splice(index, 1, ...(updated ? [{ ...updated, hidden: series.hidden }] : []));
    validateVouchers(next.raw.vouchers);
    next.savedAt = new Date().toISOString();
    history[date] = combineReports(report, next);
    updates[STORAGE.history] = JSON.stringify(history);
    if (!writeTransaction(updates)) throw new Error('Enregistrement impossible. Vérifiez le stockage puis réessayez.');
    if (move) {
        appData.vouchers = remaining;
        unsavedChanges = false;
    }
    savedStatus('Bon du ' + voucherDate(updated || series, date) + ' enregistré.');
    return updated ? voucherTarget(next, date, index) : null;
}

function recoverTransaction() {
    const journal = localStorage.getItem(STORAGE.journal);
    if (journal === null) return;
    const previous = JSON.parse(journal);
    if (!isRecord(previous) || Object.keys(previous).some(key => !DATA_KEYS.includes(key))
        || Object.values(previous).some(value => value !== null && typeof value !== 'string')) {
        throw new Error('Journal de sauvegarde invalide. Exportez une copie de récupération.');
    }
    for (const [key, value] of Object.entries(previous)) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    }
    localStorage.removeItem(STORAGE.journal);
}

function writeTransaction(updates) {
    if (storageBlocked) return false;
    let started = false;
    try {
        if (localStorage.getItem(STORAGE.journal) !== null) throw new Error('Récupération en attente. Rechargez après avoir exporté vos données.');
        const previous = {};
        const changes = {};
        for (const [key, value] of Object.entries(updates)) {
            if (!DATA_KEYS.includes(key) || (value !== null && typeof value !== 'string')) throw new Error('Écriture invalide.');
            const old = localStorage.getItem(key);
            if (old !== value) { previous[key] = old; changes[key] = value; }
        }
        if (!Object.keys(changes).length) return true;
        // A completed operation removes this journal last. An interrupted one restores its previous values.
        localStorage.setItem(STORAGE.journal, JSON.stringify(previous));
        started = true;
        for (const [key, value] of Object.entries(changes)) {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        }
        localStorage.removeItem(STORAGE.journal);
        return true;
    } catch (error) {
        if (started) {
            try { recoverTransaction(); }
            catch { storageBlocked = true; }
        }
        storageError(error);
        return false;
    }
}

function stableData(value) {
    if (Array.isArray(value)) return '[' + value.map(stableData).join(',') + ']';
    if (isRecord(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableData(value[key])).join(',') + '}';
    return JSON.stringify(value);
}

function reportWithoutVersions(report) {
    const copy = cloneData(report);
    delete copy.revisions;
    return copy;
}

function combineReports(current, incoming, keepCurrent = false) {
    if (!current) return cloneData(incoming);
    const primary = reportWithoutVersions(keepCurrent ? current : incoming);
    const versions = [...(current.revisions || []), keepCurrent ? incoming : current, ...(incoming.revisions || [])];
    const identity = report => stableData({ raw: report.raw, stats: report.stats });
    const seen = new Set([identity(primary)]);
    primary.revisions = versions.map(reportWithoutVersions).filter(report => {
        const key = identity(report);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    if (!primary.revisions.length) delete primary.revisions;
    return primary;
}

function hasDraftInformation(draft) {
    const defaults = newDraft();
    return hasDailyEntries(draft) || draft.teams.length > 0 || draft.halfTeams.length > 0 || draft.customCards.length > 0
        || Object.keys(draft.declarations).length > 0 || draft.mixPresets.length > 0
        || Object.values(draft.headerInfo).some(text => text.trim()) || draft.customOps.length > 0
        || draft.customLocations.length > 0 || draft.transports.length > 0 || draft.localPeople.length > 0
        || draft.confirmedEmptyCards.length > 0
        || draft.copyrightText !== defaults.copyrightText
        || draft.includeHalfDayInRecap !== defaults.includeHalfDayInRecap
        || Object.keys(draft).some(key => !Object.hasOwn(defaults, key));
}

function currentReport(draft = appData) {
    return { stats: cloneData(summarizeDraft(draft)), raw: cloneData(draft), savedAt: new Date().toISOString() };
}

function dailySnapshot() {
    const report = currentReport();
    // Reports already hold the actual quantities used that day.
    report.raw.mixPresets = [];
    return report;
}

function clearedDraft(draft) {
    const next = cloneData(draft);
    next.inputs = {};
    next.sourceWorkforce = null;
    next.confirmedEmptyCards = [];
    next.vouchers = [];
    next.customCards = next.customCards.map(customTemplate);
    next.declarations = declarationTemplates(next.declarations);
    for (const vehicle of next.transports) vehicle.count = null;
    for (const person of next.localPeople) person.present = false;
    for (const team of [...next.teams, ...next.halfTeams]) for (const operation of team.ops) {
        operation.count = 0;
        if (operation.guardMode) operation.guardCount = 0;
    }
    for (const team of next.halfTeams) { team.startT = ''; team.endT = ''; }
    next.extraInfo = newDraft().extraInfo;
    next.productionData = {};
    next.globalProduction = 0;
    return next;
}

function refreshDataViews() {
    refreshDraftView();
    calculateStats();
}

function ensureWorkingDay(render = true) {
    if (storageBlocked) {
        storageStatus('Saisie suspendue pour protéger vos données. Exportez une copie JSON avant de recharger l’application.', true);
        return false;
    }
    const today = localDate();
    if (workingDate === today) return true;
    try {
        const history = readHistory();
        if (workingDate && hasDailyEntries(appData)) history[workingDate] = combineReports(history[workingDate], dailySnapshot());
        const next = workingDate ? clearedDraft(appData) : appData;
        if (!writeTransaction({
            [STORAGE.history]: JSON.stringify(history), [STORAGE.draft]: JSON.stringify(next),
            [STORAGE.active]: today, [STORAGE.closed]: null
        })) return false;
        appData = next;
        workingDate = today;
        unsavedChanges = false;
        if (render) refreshDataViews();
        savedStatus(`Nouvelle journée : ${today}. Les saisies précédentes sont conservées dans les archives.`);
        return true;
    } catch (error) { storageError(error); return false; }
}

function clearObsoleteCardAbsences(draft) {
    if (!draft.confirmedEmptyCards.length) return;
    const stats = summarizeDraft(draft);
    draft.confirmedEmptyCards = draft.confirmedEmptyCards.filter(key => atlasEmptyStatus(key, draft, stats));
}

function saveAndCalc() {
    if (storageBlocked) { storageError(new Error('Stockage en lecture seule.')); return false; }
    clearObsoleteCardAbsences(appData);
    const saved = writeTransaction({
        [STORAGE.draft]: JSON.stringify(appData), [STORAGE.active]: workingDate, [STORAGE.closed]: null
    });
    if (saved) { unsavedChanges = false; savedStatus(); }
    calculateStats();
    return saved;
}

// One device preference for both live and archived vouchers, independent of daily records.
const voucherFormats = ['portrait', 'square', 'auto'];

function voucherFormat() {
    try {
        const format = localStorage.getItem(STORAGE.voucherFormat);
        if (voucherFormats.includes(format)) return format;
    } catch { /* The standard layout remains usable during storage recovery. */ }
    return 'portrait';
}

function saveVoucherFormat(format) {
    if (!voucherFormats.includes(format) || storageBlocked) return false;
    const saved = writeTransaction({ [STORAGE.voucherFormat]: format });
    if (saved) savedStatus();
    return saved;
}

function saveTheme(theme) {
    if (!Object.hasOwn(appThemes, theme) || storageBlocked) return false;
    // A successful theme change must not dismiss an earlier unsaved draft warning.
    const saved = writeTransaction({ [STORAGE.theme]: theme });
    if (saved) savedStatus();
    return saved;
}

function localDate() {
    return new Date().toLocaleDateString('fr-FR');
}

function hasDailyEntries(draft = appData) {
    return draft.vouchers.length > 0 || draft.customCards.some(customCardHasValues) || declarationsEntered(draft)
        || Object.values(draft.inputs).some(Number) || Number(draft.globalProduction) !== 0
        || Object.values(draft.productionData).some(Number)
        || [...draft.teams, ...draft.halfTeams].some(team => team.ops.some(operation => Number(operation.count)))
        || draft.halfTeams.some(team => team.startT || team.endT)
        || draft.extraInfo.transfers.length > 0 || draft.extraInfo.strangers.length > 0
        || draft.extraInfo.hireEntries.length > 0 || Object.values(draft.extraInfo.hires).some(Number)
        || draft.transports.some(vehicle => countPeople(vehicle.count)) || draft.localPeople.some(person => person.present);
}

function archiveDay(date, rollingOver = false) {
    if (!validDate(date) || date !== workingDate) throw new Error('La date du rapport ne correspond pas à la saisie.');
    const history = readHistory();
    const hasEntries = hasDailyEntries();
    if (!hasEntries && !rollingOver) return false;
    if (hasEntries) history[date] = combineReports(history[date], dailySnapshot());
    const next = clearedDraft(appData);
    const nextDate = rollingOver ? localDate() : workingDate;
    if (!writeTransaction({
        [STORAGE.history]: JSON.stringify(history), [STORAGE.draft]: JSON.stringify(next),
        [STORAGE.active]: nextDate, [STORAGE.closed]: rollingOver ? null : date
    })) throw new Error('La clôture n’a pas été enregistrée. La saisie est conservée.');
    appData = next;
    workingDate = nextDate;
    unsavedChanges = false;
    refreshDataViews();
    savedStatus(`Journée du ${date} clôturée. Les versions précédentes sont conservées.`);
    return hasEntries;
}

function saveDay() {
    if (!ensureWorkingDay()) return false;
    try {
        if (!hasDailyEntries()) {
            alert('Aucune nouvelle donnée à clôturer pour le ' + workingDate + '. Les rapports existants sont conservés.');
            return false;
        }
        const history = readHistory();
        const message = history[workingDate]
            ? 'Enregistrer une nouvelle version du rapport du ' + workingDate + ' ? La version précédente sera conservée.'
            : 'Clôturer la journée du ' + workingDate + ' ?';
        if (!confirm(message)) return false;
        const date = workingDate;
        archiveDay(date);
        alert('✅ Sauvegardé : ' + date);
        return true;
    } catch (error) {
        storageError(error);
        alert(error.message);
        return false;
    }
}

function resetDailyEntries() {
    const draft = clearedDraft(appData);
    if (!writeTransaction({ [STORAGE.draft]: JSON.stringify(draft) })) return false;
    appData = draft;
    unsavedChanges = false;
    refreshDataViews();
    savedStatus();
    return true;
}
function clearData() {
    if (!confirm('Réinitialiser la saisie en cours, les équipes et les réglages de pointage ? Les archives seront conservées. Exportez une sauvegarde JSON avant de continuer.')) return false;
    const draft = newDraft();
    if (!writeTransaction({ [STORAGE.draft]: JSON.stringify(draft), [STORAGE.closed]: null })) return false;
    appData = draft;
    unsavedChanges = false;
    refreshDataViews();
    savedStatus('Saisie réinitialisée. Archives conservées.');
    return true;
}

function createBackup() {
    if (storageBlocked) throw new Error('Une copie de récupération est nécessaire.');
    return {
        format: 'pointage-pro-backup', version: 1, exportedAt: new Date().toISOString(),
        history: readHistory(), draft: cloneData(appData), activeDate: workingDate || localDate(),
        closedDate: localStorage.getItem(STORAGE.closed), theme: localStorage.getItem(STORAGE.theme) || 'light',
        voucherFormat: voucherFormat()
    };
}

async function exportData() {
    try {
        let backup;
        let recovery = false;
        try { backup = createBackup(); }
        catch {
            // Preserve damaged originals verbatim; a reset/default draft is not a replacement for them.
            recovery = true;
            const rawStorage = {};
            const unreadableKeys = [];
            for (const key of [...DATA_KEYS, STORAGE.journal]) {
                try { rawStorage[key] = localStorage.getItem(key); }
                catch { unreadableKeys.push(key); }
            }
            backup = { format: 'pointage-pro-recovery', exportedAt: new Date().toISOString(),
                rawStorage, unreadableKeys, inMemoryDraft: cloneData(appData), activeDate: workingDate };
        }
        const filename = recovery ? 'PointagePro_recuperation.json'
            : 'PointagePro_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
        await downloadFile(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), filename);
        if (recovery) alert('Choisissez où conserver cette copie de récupération. Les données locales sont inchangées. Ce fichier nécessite une réparation avant restauration.');
        return true;
    } catch (error) {
        alert('Impossible d’exporter la sauvegarde. Gardez l’application ouverte et réessayez.');
        console.error(error);
        return false;
    }
}

function chooseArchiveBackup() {
    if (window.PointageAndroid) window.PointageAndroid.openBackup();
    else document.getElementById('archive-backup').click();
}

function importPointageFile(encoded, catalog) {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    if (catalog) importDomainFile(bytes);
    else return restoreArchiveBackup(new TextDecoder().decode(bytes));
}

async function readPointageInput(input, catalog) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > backupSizeLimit) {
        alert('Le fichier dépasse 8 Mo.');
        return;
    }
    try {
        if (catalog) importDomainFile(new Uint8Array(await file.arrayBuffer()));
        else restoreArchiveBackup(await file.text());
    } catch {
        alert('Impossible de lire ce fichier.');
    }
}

function parseBackup(text) {
    if (typeof text !== 'string' || text.length > backupSizeLimit || new Blob([text]).size > backupSizeLimit) {
        throw new Error('La sauvegarde dépasse 8 Mo.');
    }
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    validateTree(data);
    if (data?.format === 'pointage-pro-backup') {
        if (data.version !== 1) throw new Error('Version de sauvegarde non prise en charge.');
        if (!validDate(data.activeDate) || (data.closedDate != null && !validDate(data.closedDate))
            || (data.voucherFormat !== undefined && !voucherFormats.includes(data.voucherFormat))
            || !Object.hasOwn(appThemes, data.theme)) throw new Error('Paramètres de sauvegarde invalides.');
        return { ...data, history: normaliseHistory(data.history), draft: normaliseDraft(data.draft) };
    }
    if (data?.format === 'pointage-pro-recovery') throw new Error('Cette copie de récupération doit être réparée avant restauration.');
    return { format: 'legacy', history: normaliseHistory(data) };
}

function validatedBackup(text) { return parseBackup(text); }

function withMissingPresets(draft, other) {
    const slots = new Set(draft.mixPresets.map(item => item.farm + ':' + item.slot));
    const missing = other.mixPresets.filter(item => !slots.has(item.farm + ':' + item.slot));
    return missing.length ? { ...draft, mixPresets: [...draft.mixPresets, ...missing] } : draft;
}

function preserveDraft(history, date, draft, kind) {
    const report = currentReport(draft);
    report.kind = kind;
    history[date] = combineReports(history[date], report, true);
}

function restoreBackup(value, mode) {
    if (storageBlocked) throw new Error('Exportez vos données locales avant de résoudre le problème de stockage.');
    let backup;
    if (value?.format === 'pointage-pro-backup') backup = parseBackup(JSON.stringify(value));
    else if (value?.format === 'legacy') backup = { format: 'legacy', history: normaliseHistory(value.history) };
    else throw new Error('Format de sauvegarde invalide.');

    const history = readHistory();
    for (const [date, report] of Object.entries(backup.history)) history[date] = combineReports(history[date], report, true);
    let next = appData;
    let nextDate = workingDate;
    let nextClosed = localStorage.getItem(STORAGE.closed);
    let nextTheme = localStorage.getItem(STORAGE.theme) || 'light';
    if (backup.draft) {
        const different = workingDate !== backup.activeDate || stableData(backup.draft) !== stableData(appData);
        if (mode === 'use' || mode === 'resume') {
            // Keep the displaced work and the new active day in one recoverable transaction.
            if (different && (hasDraftInformation(appData) || unsavedChanges)) {
                preserveDraft(history, workingDate, appData, 'before-restore');
            }
            nextDate = localDate();
            if (mode === 'use' && backup.activeDate !== nextDate && hasDraftInformation(backup.draft)) {
                preserveDraft(history, backup.activeDate, backup.draft, 'imported-draft');
            }
            next = withMissingPresets(backup.draft, appData);
            if (nextDate !== backup.activeDate) {
                // Older vouchers inherited their date from the containing report.
                for (const series of next.vouchers) series.deliveryDate = voucherDate(series, backup.activeDate);
            }
            nextClosed = null;
            if (!localStorage.getItem(STORAGE.theme)) nextTheme = backup.theme;
        } else if (mode === 'keep') {
            if (different && hasDraftInformation(backup.draft)) {
                preserveDraft(history, backup.activeDate, backup.draft, 'imported-draft');
            }
            next = withMissingPresets(appData, backup.draft);
        } else throw new Error('Choisissez la saisie à conserver.');
    }

    const updates = { [STORAGE.history]: JSON.stringify(history) };
    if (mode === 'use' && backup.voucherFormat && !localStorage.getItem(STORAGE.voucherFormat)) {
        updates[STORAGE.voucherFormat] = backup.voucherFormat;
    }
    if (backup.draft) Object.assign(updates, {
        [STORAGE.draft]: JSON.stringify(next), [STORAGE.active]: nextDate,
        [STORAGE.closed]: nextClosed, [STORAGE.theme]: nextTheme
    });
    if (!writeTransaction(updates)) return false;
    if (backup.draft) {
        appData = next;
        workingDate = nextDate;
        unsavedChanges = false;
        setTheme(nextTheme);
        refreshDataViews();
    }
    renderArchiveList();
    savedStatus('Sauvegarde restaurée. Saisie du ' + workingDate + '. Les rapports et leurs versions sont conservés.');
    return true;
}

function restoreArchiveBackup(text) {
    try {
        const backup = parseBackup(text);
        if (backup.draft) return showRestoreChoice(backup);
        if (!confirm('Importer ' + Object.keys(backup.history).length + ' jour(s) d’archives ? Ce fichier contient uniquement des archives. La saisie en cours reste inchangée.')) return false;
        if (!restoreBackup(backup)) return false;
        document.getElementById('archive-feedback').textContent = 'Archives importées. Pour reprendre un rapport, choisissez « Ouvrir » puis « Reprendre dans Saisie ».';
        return true;
    } catch (error) {
        alert(error instanceof SyntaxError ? 'Ce fichier ne contient pas de sauvegarde JSON Pointage valide.' : error.message);
        return false;
    }
}
