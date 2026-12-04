const ALL_OPS = [ "Arcage", "Arrosage", "Bobinage", "Brumisation", "Cecidomyie", "Charge + Décharge", "Contrôle", "Couture", "Débobinage", "Découpage bloc coco", "Découpe de ficelle", "Dégagement (Myrtille)", "Désherbage", "Désinstallation isonet et adhésif", "Divers", "Eclaircissage (Taille)", "Emballage (Myrtille)", "Encadrement", "Entretien Filet", "Evacuation coco", "Finition de l'évacuation des résidus", "Finition général", "Fixation rampe sur pot", "Gardiennage", "Hygiène", "Installation - Ajustement briques", "Installation adhésif", "Installation cornières", "Installation ficelle (Myrtille)", "Installation gouttières", "Installation piquet", "Irrigation + Fertilisation", "Lavage + Chaulage", "Lessivage", "Nettoyage + Evacuation", "Nettoyage gouttières", "Nivellement substrat", "Ouverture des apexes", "Palissage (Myrtille)", "Pépinière", "Pincement", "Plantation", "Pointage ou Magasin", "Pose coco", "Pots (Myrtille)", "Ramassage des supports des tiges", "Récolte", "Remplissage pot avec substrat", "Séparation palissage", "Surveillance", "Surveillance cultures", "Taille", "Traitement", "Travaux du sol (MR)", "Triporteur (Myrtille)", "Tubing (Myrtille)", "z_Chômé",
    'Activité tractoriste',
    'Arcage des plantes',
    'Charge et décharge de produits (colis, barquettes…) – Récolte',
    'Charge et décharge des livraisons – Hors récolte',
    'Conditionnement ferme',
    'Contrôle et surveillance des cultures',
    'Contrôle fixe du domaine',
    'Éclaircissage des fruits',
    'Emballage',
    'Encadrement administratif',
    'Encadrement support',
    'Encadrement technique',
    'Entretien des serres (filets, plastique, fils de fer…)',
    'Entretien du réseau d’irrigation',
    'Fixation des rampes (tubing)',
    'Installation des adhésifs',
    'Installation des gouttières',
    'Installation de ficelle',
    'Installation du filet couvre-sol noir',
    'Installation des cultures (pots, substrat, tuteurs…)',
    'Nettoyage des gouttières',
    'Pose des pots et/ou gouttières',
    'Préparation des ficelles',
    'Préparation et pose de substrat',
    'Préparation du montage (arceaux…)',
    'Surveillance des cultures',
    'Travaux du sol',
    'Tubing'
 ];

const reportStorageKey = 'agri_history_v12';
// Keep the installed Android app's keys and origin so existing records remain readable.
const STORAGE = {
    draft: 'agri_draft_v12', history: reportStorageKey, active: 'agri_last_active_date',
    closed: 'agri_closed_date_v1', theme: 'agri_theme', journal: 'agri_transaction_v1'
};
const DATA_KEYS = [STORAGE.draft, STORAGE.history, STORAGE.active, STORAGE.closed, STORAGE.theme];
const backupSizeLimit = 8 * 1024 * 1024; // Also enforced by the Android document picker.

const DEFAULT_LOCATIONS = [
    ...Array.from({ length: 20 }, (_, index) => 'S' + String(index + 1).padStart(2, '0')),
    'Zone Emballage', 'Depot', 'Administration'
];

function newDraft() {
    return {
        headerInfo: {}, inputs: {}, teams: [], halfTeams: [], transports: [], localPeople: [], sourceWorkforce: null,
        extraInfo: { transfers: [], strangers: [], hireEntries: [], hires: { ancien: 0, nouveau: 0, af: 0 } },
        customOps: [], copyrightText: '', globalProduction: 0, productionData: {},
        customLocations: [], includeHalfDayInRecap: true
    };
}

let appData = newDraft();
let currentModalMode = '', currentModalTeamIdx = -1, selectedOp = '', movMode = '', teamMode = '';
let workingDate = '', storageBlocked = false, unsavedChanges = false, archivedView = null;
const cloneData = value => JSON.parse(JSON.stringify(value));
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function formatTransportMatricule(value) {
    const original = String(value ?? '').trim();
    const normalized = original.replace(/[٠-٩۰-۹]/g, digit =>
        String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10)
    );
    const parts = normalized.match(/^(\d{1,5})[\s|–—-]*(\p{L})[\s|–—-]*(\d{1,2})$/u);
    if (!parts) return original;
    const [, number, letter, zone] = parts;
    return `${number} | ${letter.toUpperCase()} | ${zone.padStart(2, '0')}`;
}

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
    numberMap(draft.inputs);
    numberMap(draft.productionData);
    numberMap({ globalProduction: draft.globalProduction });
    stringList(draft.customOps);
    stringList(draft.customLocations);
    if (typeof draft.copyrightText !== 'string' || typeof draft.includeHalfDayInRecap !== 'boolean') {
        throw new Error('Paramètres invalides.');
    }
    if (!isRecord(draft.extraInfo)) throw new Error('Mouvements invalides.');
    draft.extraInfo = { ...defaults.extraInfo, ...draft.extraInfo };
    draft.extraInfo.hires = { ...defaults.extraInfo.hires, ...draft.extraInfo.hires };
    stringList(draft.extraInfo.transfers);
    stringList(draft.extraInfo.strangers);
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
        !isRecord(entry) || !['OUVRIER', 'ÉQUIPE'].includes(entry.type) || typeof entry.team !== 'string' || !countPeople(entry.count))) {
        throw new Error('Liste d’embauches invalide.');
    }
    for (const teams of [draft.teams, draft.halfTeams]) {
        if (!Array.isArray(teams)) throw new Error('Liste d’équipes invalide.');
        for (const team of teams) {
            if (!isRecord(team) || typeof team.name !== 'string' || !['maroc', 'africain', 'domaine'].includes(team.type)) {
                throw new Error('Équipe invalide.');
            }
            team.ops ??= [];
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
    return hasDailyEntries(draft) || draft.teams.length > 0 || draft.halfTeams.length > 0
        || Object.values(draft.headerInfo).some(text => text.trim()) || draft.customOps.length > 0
        || draft.customLocations.length > 0 || draft.transports.length > 0 || draft.localPeople.length > 0
        || draft.copyrightText !== defaults.copyrightText
        || draft.includeHalfDayInRecap !== defaults.includeHalfDayInRecap
        || Object.keys(draft).some(key => !Object.hasOwn(defaults, key));
}

function currentReport(draft = appData) {
    const original = appData;
    try {
        appData = draft;
        return { stats: cloneData(calculateStats(false)), raw: cloneData(draft), savedAt: new Date().toISOString() };
    } finally { appData = original; }
}

function clearedDraft(draft) {
    const next = cloneData(draft);
    next.inputs = {};
    next.sourceWorkforce = null;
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
        if (workingDate && hasDailyEntries(appData)) history[workingDate] = combineReports(history[workingDate], currentReport());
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

function init() {
    try {
        recoverTransaction();
        const saved = localStorage.getItem(STORAGE.draft);
        if (saved !== null) appData = normaliseDraft(JSON.parse(saved));
        readHistory();
        workingDate = localStorage.getItem(STORAGE.active) || localDate();
        if (!validDate(workingDate)) throw new Error('Date de saisie invalide.');
        if (!localStorage.getItem(STORAGE.active)) writeTransaction({ [STORAGE.active]: workingDate });
        ensureWorkingDay(false);
    } catch (error) {
        storageBlocked = true;
        storageError(error);
    }

    const locations = document.getElementById('mov-loc');
    for (let number = 1; number <= 36; number++) locations.add(new Option('Q' + String(number).padStart(2, '0')));
    locations.add(new Option('Autre…', 'Autre'));
    for (const [selectId, inputId] of [['mov-loc', 'mov-loc-custom'], ['mov-type', 'mov-type-custom']]) {
        document.getElementById(selectId).addEventListener('change', event => {
            document.getElementById(inputId).hidden = event.target.value !== 'Autre';
        });
    }
    refreshDraftView();
    calculateStats();
    savedStatus();
}

function refreshDraftView() {
    const datalist = document.getElementById('location-list');
    const options = [...new Set([...DEFAULT_LOCATIONS, ...appData.customLocations])].sort();
    datalist.replaceChildren(...options.map(value => new Option(value)));

    document.getElementById('copyright-input').value = appData.copyrightText;
    document.getElementById('global-prod-input').value = appData.globalProduction || '';
    document.getElementById('sidebar-hd-toggle').checked = appData.includeHalfDayInRecap;
    document.querySelectorAll('.hd-recap-toggle').forEach(box => box.checked = appData.includeHalfDayInRecap);
    updateCopyrightDisplay();
    renderHeaderInfo();
    renderIndividualInputs();
    renderExtraInfoInputs();
    refreshCatalog();
    const needsFunctions = appData.teams.some(team => team.ops.some(op =>
        op.importedNames?.length && !op.guardMode && /gardien/i.test(op.name)));
    document.getElementById('catalog-refresh-note').hidden = !needsFunctions;
    renderTeams('full');
    renderTeams('half');
}

function updateCopyright(val) { appData.copyrightText = val; saveAndCalc(); updateCopyrightDisplay(); }
function updateCopyrightDisplay() { document.getElementById('copyright-footer').innerText = appData.copyrightText || ''; }
function updateGlobalProduction(val) { appData.globalProduction = parseFloat(val) || 0; saveAndCalc(); }
function toggleHalfDayRecap(isChecked) {
    appData.includeHalfDayInRecap = isChecked;
    document.getElementById('sidebar-hd-toggle').checked = isChecked;
    document.querySelectorAll('.hd-recap-toggle').forEach(cb => cb.checked = isChecked);
    saveAndCalc();
}

function renderHeaderInfo() {
    if(!appData.headerInfo) appData.headerInfo = { societe: "", company: "", domaine: "" };
    document.getElementById('head-societe').value = appData.headerInfo.societe || "";
    document.getElementById('head-company').value = appData.headerInfo.company || "";
    document.getElementById('head-domaine').value = appData.headerInfo.domaine || "";
    document.getElementById('disp-societe').innerText = appData.headerInfo.societe || "SOCIÉTÉ";
    document.getElementById('disp-company').innerText = appData.headerInfo.company || "Service / unité";
    document.getElementById('disp-domaine').innerText = appData.headerInfo.domaine || "Code de la ferme";
}
function toggleHeaderEdit() {
    const summary = document.getElementById('header-display');
    const form = document.getElementById('header-edit');
    form.hidden = !form.hidden;
    summary.hidden = !form.hidden;
    if (form.hidden) {
        renderHeaderInfo();
        summary.querySelector('button').focus();
    } else {
        form.querySelector('input').focus();
    }
}
function saveHeaderInfo() {
    appData.headerInfo.societe = document.getElementById('head-societe').value;
    appData.headerInfo.company = document.getElementById('head-company').value;
    appData.headerInfo.domaine = reportDomain({ domaine: document.getElementById('head-domaine').value.trim() });
    saveAndCalc(); renderHeaderInfo(); toggleHeaderEdit();
}

function renderIndividualInputs() {
    document.getElementById('input-pf').value = appData.inputs["POSTE FIXE"] || '';
    document.getElementById('input-controleur').value = appData.inputs["CONTRÔLEUR"] || '';
    document.getElementById('input-ff').value = appData.inputs["FAUX FIXE"] || '';
    document.getElementById('input-gardien').value = appData.inputs["GARDIENS"] || '';
}
function renderExtraInfoInputs() {
    document.getElementById('inp-emb-ancien').value = appData.extraInfo.hires.ancien || '';
    document.getElementById('inp-emb-nouveau').value = appData.extraInfo.hires.nouveau || '';
    document.getElementById('inp-emb-af').value = appData.extraInfo.hires.af || '';
    const container = document.getElementById('movements-input-list');
    const rows = (entries, type, label) => entries.map((text, index) =>
        `<div class="mov-item"><span>${label} : ${escapeHTML(text.replace(/^.*? : /, ''))}</span>
        <button type="button" class="icon-button mov-remove" aria-label="Supprimer le mouvement" onclick="removeMovement('${type}', ${index})">×</button></div>`
    ).join('');
    const hires = appData.extraInfo.hireEntries.map(entry =>
        `Embauche : ${entry.count} personne(s) · ${entry.type === 'ÉQUIPE' ? 'Équipe complète' : 'Renfort'}${entry.team ? ' · ' + entry.team : ''}`);
    container.innerHTML = rows(appData.extraInfo.transfers, 'transfert', 'Transfert')
        + rows(appData.extraInfo.strangers, 'etranger', 'Étrangers')
        + rows(hires, 'hire', 'Embauche');
}
function renderExtraInfoSummary() {
    for (const [id, entries, fallback] of [
        ['summary-transfers', appData.extraInfo.transfers, 'Aucun transfert sortant'],
        ['summary-strangers', appData.extraInfo.strangers, 'Aucune arrivée externe']
    ]) {
        document.getElementById(id).innerHTML = entries.length
            ? entries.map(text => `<div>${escapeHTML(text)}</div>`).join('')
            : `<div class="muted">${fallback}</div>`;
    }
    document.getElementById('sum-emb-ancien').innerText = appData.extraInfo.hires.ancien || 0;
    document.getElementById('sum-emb-nouveau').innerText = appData.extraInfo.hires.nouveau || 0;
    document.getElementById('sum-emb-af').innerText = appData.extraInfo.hires.af || 0;
    document.getElementById('summary-hires').innerHTML = appData.extraInfo.hireEntries.map(entry =>
        `<div>${escapeHTML(entry.team || (entry.type === 'ÉQUIPE' ? 'Équipe complète' : 'Nouvelles recrues'))} · ${entry.count} personne(s)</div>`).join('');
}

function renderTeams(mode) {
    const container = document.getElementById(mode === 'full' ? 'teams-container' : 'half-teams-container');
    const teams = mode === 'full' ? appData.teams : appData.halfTeams;
    if (!teams.length) {
        container.innerHTML = '<p class="empty-state">Aucune équipe. Ajoutez une équipe pour saisir ses opérations.</p>';
        return;
    }

    const groups = [['domaine', 'Équipes du domaine'], ['maroc', 'Équipes marocaines'], ['africain', 'Équipes africaines']];
    container.innerHTML = groups.map(([group, label]) => {
        const cards = teams.map((team, index) => team.type === group ? renderTeam(team, mode, index) : '').join('');
        return cards ? `<h3 class="team-group-separator">${label}</h3>${cards}` : '';
    }).join('');
}

function renderTeam(team, mode, index) {
    const name = escapeHTML(team.name);
    const total = team.ops.reduce((sum, op) => sum + (parseInt(op.count) || 0), 0);
    const duration = mode === 'half' ? calcDuration(team.startT, team.endT) : '';
    const transport = team.transportMode || 'transport';
    const transportLabels = teamOriginLabels;
    const linked = appData.transports.find(vehicle => vehicle.id === team.transportId);
    const formId = `team-edit-${mode}-${index}`;
    const call = `'${mode}', ${index}`;
    const matricule = formatTransportMatricule(team.matricule);
    const sources = new Set(team.ops.map(op => op.source).filter(Boolean));
    const originLabel = sources.size > 1 ? 'Origines multiples' : transportLabels[transport];
    const linkedDetails = [linked?.matricule || matricule, linked?.depart || team.depart].filter(Boolean).join(' · ');
    const transportInfo = team.nameKind === 'vehicle' ? '' : linkedDetails
        || (originLabel !== 'Transport' && originLabel !== team.name ? originLabel : '');
    const times = mode === 'half' ? `<div class="time-inputs">
        <label>Début<input type="time" name="startT" value="${escapeHTML(team.startT)}" onchange="updateTeamTime(${index}, 'startT', this.value)"></label>
        <label>Fin<input type="time" name="endT" value="${escapeHTML(team.endT)}" onchange="updateTeamTime(${index}, 'endT', this.value)"></label>
    </div>` : '';
    const operations = team.ops.map((op, opIndex) => {
        const origin = operationOrigin(op);
        const category = operationCategories[op.customCat || 'MO'];
        const categoryLabel = category !== operationCategories.MO ? category : '';
        const transportNote = operationTransportNote(op, team);
        const note = transportNote ? `<bdi class="op-transport-note">${escapeHTML(transportNote)}</bdi>` : escapeHTML(origin);
        const metadata = [note, escapeHTML(categoryLabel)].filter(Boolean).join(' · ');
        const noteOnly = transportNote && !origin && !categoryLabel;
        const inputName = [op.name, category, origin || transportNote].filter(Boolean).join(' · ');
        const mixedGuards = op.guardMode === 'mixed' && !['FF', 'PF'].includes(op.customCat);
        return `<div class="op-row">
            <div class="op-copy${noteOnly ? ' op-copy-with-note' : ''}"><span>${escapeHTML(op.name)}</span>${metadata ? `<small class="muted op-origin${noteOnly ? ' op-origin-under-name' : ''}">${metadata}</small>` : ''}</div>
            <div class="op-numbers">
                <div class="op-number-row"><input type="number" min="0" step="1" inputmode="numeric" class="op-input" aria-label="Effectif · ${escapeHTML(inputName)}" value="${escapeHTML(op.count || '')}" placeholder="0" onchange="updateOpCount(${call}, ${opIndex}, this.value)">
                    <button type="button" class="icon-button op-delete" aria-label="Supprimer l’opération" onclick="removeOp(${call}, ${opIndex})">×</button></div>
                ${mixedGuards ? `<label class="guard-subcount">Dont gardiens<input type="number" min="0" max="${countPeople(op.count)}" step="1" inputmode="numeric" class="guard-input" value="${escapeHTML(op.guardCount || '')}" placeholder="0" onchange="updateGuardCount(${call}, ${opIndex}, this)"></label>` : ''}
            </div>
        </div>`;
    }).join('');
    const roster = team.ops.filter(op => op.importedNames?.length).map(op =>
        `<p><strong>${escapeHTML(op.name)}</strong> · ${op.importedNames.map(escapeHTML).join(', ')}</p>`
    ).join('');

    return `<article class="team-card ${team.type}">
        <div class="team-header">
            <div class="team-title-row"><strong class="team-name-text">${name}</strong><span class="count-badge">${total} pers.</span>
                ${duration ? `<span class="duration-badge">${duration}</span>` : ''}</div>
            <div class="team-actions">
                <button type="button" class="icon-button edit-icon" aria-label="Modifier l’équipe" aria-controls="${formId}" aria-expanded="false" onclick="toggleTeamEdit(this)">✎</button>
                <button type="button" class="icon-button delete-icon" aria-label="Supprimer l’équipe" onclick="removeTeam(${call})">×</button>
            </div>
        </div>
        ${transportInfo ? `<p class="team-info-display">${escapeHTML(transportInfo)}</p>` : ''}
        <form id="${formId}" class="team-edit-form stack" hidden onsubmit="event.preventDefault(); saveTeamDetails(${call}, this)">
            <label>Nommer l’équipe par<select name="nameKind" onchange="this.form.querySelector('[data-name-label]').textContent = teamNameLabels[this.value]">
                ${Object.entries(teamNameLabels).map(([value, label]) => `<option value="${value}" ${team.nameKind === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}
            </select></label>
            <label><span data-name-label>${teamNameLabels[team.nameKind] || teamNameLabels.team}</span><input name="name" type="text" value="${name}" required></label>
            <label>Origine / transport<select name="transportMode" onchange="updateTeamTransportFields(this.form)">
                ${Object.entries(transportLabels).map(([value, label]) => `<option value="${value}" ${transport === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
            <label data-transport-select ${transport !== 'transport' ? 'hidden' : ''}>Transport par défaut<select name="transportId" onchange="updateTeamTransportFields(this.form)">${vehicleOptions(team.transportId)}</select></label>
            <div class="edit-row" ${transport !== 'transport' || linked ? 'hidden' : ''}>
                <label>Véhicule<input type="text" name="vehicleType" list="vehicle-list" value="${escapeHTML(team.vehicleType)}"></label>
                <label>Matricule<input type="text" name="matricule" dir="ltr" placeholder="XXXXX | X | XX" value="${escapeHTML(matricule)}" onblur="this.value = formatTransportMatricule(this.value)"></label>
                <label>Départ<input type="text" name="depart" value="${escapeHTML(team.depart)}"></label>
            </div>
            ${team.chiefs ? `<label>Chefs d’équipe<input name="chiefs" value="${escapeHTML(team.chiefs)}"></label>` : ''}
            <label>Caporal(s)<input type="text" name="caporals" value="${escapeHTML(team.caporals)}"></label>
            ${roster ? `<details class="team-roster"><summary>Personnel du relevé</summary>${roster}</details>` : ''}
            <label>Lieu / serre<input type="text" name="serre" list="location-list" value="${escapeHTML(team.serre)}"></label>
            <label class="check-row"><input type="checkbox" name="showInTransport" ${team.showInTransport !== false ? 'checked' : ''}> Afficher dans le récapitulatif des transports</label>
            <div class="inline-actions">
                <button type="button" class="btn btn-secondary" onclick="this.form.reset(); updateTeamTransportFields(this.form); this.form.querySelector('[data-name-label]').textContent = teamNameLabels[this.form.elements.nameKind.value]; toggleTeamEdit(this.closest('.team-card').querySelector('.edit-icon'))">Annuler</button>
                <button type="submit" class="btn btn-primary">Enregistrer</button>
            </div>
        </form>
        ${times}<div class="team-body">${operations}</div>
        <button type="button" class="btn btn-add" onclick="openOpModal(${call})">+ Opération</button>
    </article>`;
}

function operationOrigin(op) {
    const source = op.source || '';
    if (source === 'unknown') return teamOriginLabels.unknown;
    if (source.startsWith('residence:')) return residenceLabels[source.slice(10)] || '';
    if (source.startsWith('vehicle:')) {
        const vehicle = appData.transports.find(entry => entry.id === source.slice(8));
        return vehicle ? vehicleLabel(vehicle) : '';
    }
    if (source.startsWith('team:')) {
        return [...appData.teams, ...appData.halfTeams].find(team => team.id === source.slice(5))?.name || '';
    }
    return source;
}

function operationTransportNote(op, team) {
    const source = op.source || '';
    if (source === 'unknown' || source.startsWith('residence:')) return '';

    const explicitVehicle = source.startsWith('vehicle:');
    let owner = team;
    if (source && !explicitVehicle) {
        const teams = [...appData.teams, ...appData.halfTeams];
        owner = source.startsWith('team:') ? teams.find(entry => entry.id === source.slice(5))
            : teams.find(entry => entry.name === source);
    }
    if (!explicitVehicle && (!owner || (owner.transportMode && owner.transportMode !== 'transport'))) return '';

    const id = explicitVehicle ? source.slice(8) : owner.transportId;
    const vehicle = appData.transports.find(entry => entry.id === id);
    const details = vehicle || (explicitVehicle ? null : owner);
    if (!details) return '';

    const driver = vehicle ? vehicle.name : owner.nameKind === 'driver' ? owner.name : '';
    const departure = details.depart;
    const plate = formatTransportMatricule(details.matricule);
    return [driver || departure, (driver && departure) || plate].filter(Boolean).join(' • ');
}

function updateTeamTransportFields(form) {
    const transport = form.elements.transportMode.value === 'transport';
    form.querySelector('[data-transport-select]').hidden = !transport;
    form.querySelector('.edit-row').hidden = !transport || Boolean(form.elements.transportId.value);
}

function toggleTeamEdit(button) {
    const form = document.getElementById(button.getAttribute('aria-controls'));
    form.hidden = !form.hidden;
    button.setAttribute('aria-expanded', String(!form.hidden));
    if (form.hidden) button.focus();
    else form.elements.name.focus();
}

function saveTeamDetails(mode, index, form) {
    const team = (mode === 'full' ? appData.teams : appData.halfTeams)[index];
    const values = new FormData(form);
    const name = values.get('name').trim();
    if (!name) {
        form.elements.name.focus();
        return;
    }
    for (const key of ['transportMode', 'vehicleType', 'depart', 'serre']) team[key] = values.get(key);
    team.matricule = formatTransportMatricule(values.get('matricule'));
    const previousName = team.name;
    team.name = name;
    team.id ||= crypto.randomUUID();
    team.nameKind = values.get('nameKind');
    team.caporals = values.get('caporals')?.trim() || '';
    if (values.has('chiefs')) team.chiefs = values.get('chiefs').trim();
    if (team.transportMode === 'transport') {
        const chosen = values.get('transportId');
        team.transportId = chosen || (team.matricule || team.depart || team.vehicleType
            ? '' : getTeamDefaultTransport(team.nameKind, name, ''));
    } else team.transportId = '';
    if (name !== previousName && ![...appData.teams, ...appData.halfTeams].some(other => other !== team && other.name === previousName)) {
        for (const other of [...appData.teams, ...appData.halfTeams]) {
            for (const op of other.ops) if (op.source === previousName) op.source = 'team:' + team.id;
        }
    }
    refreshCatalog();
    team.showInTransport = values.has('showInTransport');
    if (team.serre && !DEFAULT_LOCATIONS.includes(team.serre) && !appData.customLocations.includes(team.serre)) {
        appData.customLocations.push(team.serre);
        document.getElementById('location-list').append(new Option(team.serre));
    }
    const formId = form.id;
    saveAndCalc();
    renderTeams(mode);
    document.querySelector(`[aria-controls="${formId}"]`).focus();
}

function isHarvestOperation(name) {
    const normalized = name.toLocaleLowerCase('fr');
    return normalized.includes('récolte') && !normalized.startsWith('charge et décharge');
}

function renderProductionInputs() {
    const container = document.getElementById('rendement-inputs-list');
    if(!container) return;
    container.innerHTML = '';
    const activeSerres = new Set();
    [...appData.teams, ...appData.halfTeams].forEach(t => {
        if(t.serre && t.ops && t.ops.some(op => isHarvestOperation(op.name))) {
            activeSerres.add(t.serre);
        }
    });

    if (!activeSerres.size) {
        container.innerHTML = '<p class="empty-state">Associez une serre à une équipe de récolte pour saisir sa production.</p>';
        return;
    }

    for (const serre of [...activeSerres].sort()) {
        const row = document.createElement('label');
        row.className = 'rendement-row';
        const name = document.createElement('span');
        name.textContent = serre;
        const input = document.createElement('input');
        input.type = 'number';
        input.inputMode = 'decimal';
        input.step = 'any';
        input.className = 'rendement-input';
        input.value = appData.productionData[serre] || '';
        input.placeholder = 'kg';
        input.addEventListener('change', () => updateProductionData(serre, input.value));
        row.append(name, input);
        container.append(row);
    }
}

function updateProductionData(serre, val) { appData.productionData[serre] = parseFloat(val) || 0; saveAndCalc(); }
function updateIndividualInput(label, val) { appData.inputs[label] = parseInt(val) || 0; saveAndCalc(); }
function updateEmbauche(type, val) { appData.extraInfo.hires[type] = parseInt(val) || 0; saveAndCalc(); }

function updateMovementFields() {
    const hiring = movMode === 'hire';
    const type = document.getElementById('mov-type').value;
    document.getElementById('mov-team-field').hidden = !hiring && type !== 'ÉQUIPE';
    document.getElementById('mov-team-label').textContent = hiring && type !== 'ÉQUIPE' ? 'Équipe existante' : 'Nom de l’équipe';
    document.getElementById('mov-qty-label').textContent = !hiring && type === 'ÉQUIPE' ? 'Nombre d’équipes' : 'Nombre de personnes';
    document.getElementById('mov-loc-field').hidden = hiring;
}

function openMovementModal(mode) {
    movMode = mode;
    const dialog = document.getElementById('movementModal');
    dialog.querySelector('form').reset();
    document.getElementById('mov-modal-title').textContent = { transfert: 'Transféré', etranger: 'Étrangers', hire: 'Embauche' }[mode];
    document.getElementById('mov-label-loc').textContent = mode === 'transfert' ? 'Destination' : 'Provenance';
    document.getElementById('mov-type-custom').hidden = true;
    document.getElementById('mov-loc-custom').hidden = true;
    const type = document.getElementById('mov-type');
    for (const option of type.options) option.hidden = mode === 'hire' && !['OUVRIER', 'ÉQUIPE'].includes(option.value);
    type.options[0].textContent = mode === 'hire' ? 'Personnes dans une équipe existante' : 'Personne(s)';
    type.options[1].textContent = mode === 'hire' ? 'Équipe complète' : 'Équipe(s)';
    updateMovementFields();
    dialog.showModal();
}

function closeMovModal() { document.getElementById('movementModal').close(); }

function confirmMovement() {
    const selectedType = document.getElementById('mov-type').value;
    const type = selectedType === 'Autre' ? document.getElementById('mov-type-custom').value.trim() : selectedType;
    const count = countPeople(document.getElementById('input-mov-qty').value);
    const team = document.getElementById('mov-team-name').value.trim();
    if (!type || !count) return;
    if (movMode === 'hire') {
        appData.extraInfo.hireEntries.push({ type, count, team });
    } else {
        const selectedLoc = document.getElementById('mov-loc').value;
        const loc = selectedLoc === 'Autre' ? document.getElementById('mov-loc-custom').value.trim() : selectedLoc;
        if (!loc) {
            document.getElementById('mov-loc-custom').focus();
            return;
        }
        const unit = count > 1 && !type.endsWith('S') ? type + 'S' : type;
        const note = selectedType === 'ÉQUIPE' && team ? ' · ' + team : '';
        if (movMode === 'transfert') appData.extraInfo.transfers.push(`Transféré : ${count} ${unit} Vers ${loc}${note}`);
        else appData.extraInfo.strangers.push(`Étrangers : ${count} ${unit} De ${loc}${note}`);
    }
    closeMovModal();
    renderExtraInfoInputs();
    saveAndCalc();
}

function removeMovement(type, index) {
    if (!confirm('Supprimer ce mouvement ?')) return;
    const key = { transfert: 'transfers', etranger: 'strangers', hire: 'hireEntries' }[type];
    appData.extraInfo[key].splice(index, 1);
    renderExtraInfoInputs();
    saveAndCalc();
}

function updateOpCount(mode, teamIdx, opIdx, value) {
    const team = (mode === 'full' ? appData.teams : appData.halfTeams)[teamIdx];
    const op = team.ops[opIdx];
    op.count = countPeople(value);
    const container = document.getElementById(mode === 'full' ? 'teams-container' : 'half-teams-container');
    const card = container.querySelector(`[aria-controls="team-edit-${mode}-${teamIdx}"]`).closest('.team-card');
    if (op.guardMode === 'mixed') {
        if (op.guardCount !== null || !op.count) op.guardCount = Math.min(countPeople(op.guardCount), op.count);
        const input = card.querySelectorAll('.op-row')[opIdx]?.querySelector('.guard-input');
        if (input) {
            input.max = String(op.count);
            input.value = op.guardCount || '';
        }
    }
    card.querySelector('.count-badge').textContent = team.ops.reduce((sum, entry) => sum + entry.count, 0) + ' pers.';
    saveAndCalc();
}

function updateGuardCount(mode, teamIdx, opIdx, input) {
    const op = (mode === 'full' ? appData.teams : appData.halfTeams)[teamIdx].ops[opIdx];
    op.guardCount = Math.min(countPeople(input.value), countPeople(op.count));
    input.value = op.guardCount || '';
    saveAndCalc();
}

function promptAddTeam(mode) {
    teamMode = mode;
    const dialog = document.getElementById('teamModal');
    dialog.querySelector('form').reset();
    document.getElementById('new-team-label').textContent = teamNameLabels.team;
    document.getElementById('new-team-transport').innerHTML = vehicleOptions('');
    dialog.showModal();
}

function confirmAddTeam() {
    const name = document.getElementById('new-team-name').value.trim();
    if (!name) return;
    const type = document.getElementById('new-team-type').value;
    const nameKind = document.getElementById('new-team-kind').value;
    const transportId = getTeamDefaultTransport(nameKind, name, document.getElementById('new-team-transport').value);
    const team = { id: crypto.randomUUID(), name, nameKind, transportId, type, ops: [], startT: '', endT: '',
        matricule: '', depart: '', vehicleType: '', transportMode: 'transport', serre: '', showInTransport: true };
    refreshCatalog();
    (teamMode === 'full' ? appData.teams : appData.halfTeams).push(team);
    document.getElementById('teamModal').close();
    renderTeams(teamMode);
    saveAndCalc();
}

function removeTeam(mode, index) { if (!confirm("Supprimer cette équipe ?")) return; if (mode === 'full') appData.teams.splice(index, 1); else appData.halfTeams.splice(index, 1); renderTeams(mode); saveAndCalc(); }
function removeOp(mode, teamIdx, opIdx) { const team = mode === 'full' ? appData.teams[teamIdx] : appData.halfTeams[teamIdx]; team.ops.splice(opIdx, 1); renderTeams(mode); saveAndCalc(); }
function updateTeamTime(index, field, value) {
    const team = appData.halfTeams[index];
    team[field] = value;
    const card = document.getElementById(`team-edit-half-${index}`).closest('.team-card');
    const badge = card.querySelector('.duration-badge') || document.createElement('span');
    badge.className = 'duration-badge';
    badge.textContent = calcDuration(team.startT, team.endT) || '';
    if (badge.textContent) card.querySelector('.team-title-row').append(badge);
    else badge.remove();
    saveAndCalc();
}

function openOpModal(mode, teamIdx) {
    currentModalMode = mode; currentModalTeamIdx = teamIdx; selectedOp = '';
    document.getElementById('search-box').value = ''; document.getElementById('search-results').innerHTML = '';
    document.getElementById('input-op-qty').value = '';
    document.getElementById('op-qty-container').hidden = true;
    document.getElementById('btn-custom-op').hidden = true;
    document.getElementById('op-cat-select').value = 'MO';

    const sourceSelect = document.getElementById('op-source-select');
    sourceSelect.innerHTML = '<option value="">Cette équipe (Par défaut)</option>';
    const allTeams = [...appData.teams, ...appData.halfTeams];
    const transportGroup = document.createElement('optgroup');
    transportGroup.label = 'Véhicules';
    for (const vehicle of appData.transports) {
        transportGroup.append(new Option(vehicleLabel(vehicle), 'vehicle:' + vehicle.id));
    }
    sourceSelect.append(transportGroup);
    const residenceGroup = document.createElement('optgroup');
    residenceGroup.label = 'Sans transport';
    for (const [code, label] of Object.entries(residenceLabels)) residenceGroup.append(new Option(label, 'residence:' + code));
    residenceGroup.append(new Option(teamOriginLabels.unknown, 'unknown'));
    sourceSelect.append(residenceGroup);
    const teamGroup = document.createElement('optgroup');
    teamGroup.label = 'Transport ou résidence d’une équipe';
    for (const team of allTeams) teamGroup.append(new Option(team.name, team.id ? 'team:' + team.id : team.name));
    sourceSelect.append(teamGroup);

    document.getElementById('opModal').showModal();
    document.getElementById('search-box').focus();
}

function closeOpModal() { document.getElementById('opModal').close(); }

function filterOps() {
    const search = document.getElementById('search-box');
    const query = search.value.trim();
    const results = document.getElementById('search-results');
    const custom = document.getElementById('btn-custom-op');
    const normalize = text => text.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');
    results.replaceChildren();
    custom.hidden = true;
    document.getElementById('op-qty-container').hidden = true;
    if (!query) return;

    const matches = [...new Set([...ALL_OPS, ...appData.customOps])]
        .filter(operation => normalize(operation).includes(normalize(query)));
    if (!matches.length) {
        custom.textContent = `Utiliser « ${query} »`;
        custom.hidden = false;
        return;
    }
    for (const operation of matches) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'search-item';
        button.textContent = operation;
        button.addEventListener('click', () => selectOp(operation));
        results.append(button);
    }
}

function selectOp(operation) {
    selectedOp = operation;
    document.getElementById('search-results').replaceChildren();
    document.getElementById('search-box').value = operation;
    document.getElementById('selected-op-name').textContent = operation;
    document.getElementById('op-qty-container').hidden = false;
    document.getElementById('btn-custom-op').hidden = true;
    document.getElementById('input-op-qty').focus();
}

function useCustomOp() {
    const value = document.getElementById('search-box').value.trim();
    if (value) selectOp(value);
}

function confirmAddOp() {
    const count = countPeople(document.getElementById('input-op-qty').value);
    if(isNaN(count) || count <= 0) { alert("Veuillez entrer un nombre valide."); return; }
    const customCat = document.getElementById('op-cat-select').value;
    const sourceVal = document.getElementById('op-source-select').value;
    const team = currentModalMode === 'full' ? appData.teams[currentModalTeamIdx] : appData.halfTeams[currentModalTeamIdx];
    if (!ALL_OPS.includes(selectedOp) && !appData.customOps.includes(selectedOp)) { appData.customOps.push(selectedOp); }
    const existingOp = team.ops.find(op => op.name === selectedOp && (op.source || '') === sourceVal && op.customCat === customCat);
    if (existingOp) existingOp.count += count;
    else { let newOp = { name: selectedOp, count: count, customCat: customCat }; if(sourceVal) newOp.source = sourceVal; team.ops.push(newOp); }
    closeOpModal(); renderTeams(currentModalMode); saveAndCalc();
}

function calculateStats(render = true) {
    let hdCardListHtml = "";

    if (render) renderProductionInputs();

    let s = { m_mo: 0, m_ff: 0, m_pf: 0, m_gard: 0, a_mo: 0, a_enc: 0 };
    let globalOps = Object.create(null);
    const manualInputs = { "Poste Fixe": appData.inputs["POSTE FIXE"] || 0, "Contrôleur": appData.inputs["CONTRÔLEUR"] || 0, "Faux Fixe": appData.inputs["FAUX FIXE"] || 0, "Gardiens": appData.inputs["GARDIENS"] || 0 };
    for (const [key, val] of Object.entries(manualInputs)) { if (val > 0) globalOps[key] = val; }

    s.m_pf += manualInputs["Poste Fixe"]; s.m_ff += (manualInputs["Contrôleur"] + manualInputs["Faux Fixe"]); s.m_gard += manualInputs["Gardiens"];

    let recStats = { mar: { rec: 0, deg: 0, enc: 0 }, afr: { rec: 0, deg: 0, enc: 0 } };
    let recTeamsMaroc = []; let recTeamsAfricain = [];
    let africainTeamsList = []; let africainSum = 0;
    let hasDomainTeams = false;
    let guardsPending = false;
    let rendementData = Object.create(null); let globalRecolteWorkers = 0; let activeSerresCount = 0;

    function processTeam(team, isHalfDay) {
        let teamTotal = 0;
        if(!team.ops) team.ops = [];
        team.ops.forEach(op => teamTotal += op.count);
        if (teamTotal === 0) return;

        const skipMainStats = isHalfDay && !appData.includeHalfDayInRecap;
        if (!skipMainStats && team.type === 'domaine') hasDomainTeams = true;

        let hasRecolteOp = false;
        let teamCap = 0, teamRec = 0, teamDeg = 0;

        team.ops.forEach(op => {
            const opName = (op.name || "").toLowerCase();

            if (!skipMainStats) {
                if(!globalOps[op.name]) globalOps[op.name] = 0;
                globalOps[op.name] += op.count;

                if (op.customCat === 'FF') s.m_ff += op.count;
                else if (op.customCat === 'PF') s.m_pf += op.count;
                else {
                    if (op.count && ((!op.guardMode && op.importedNames?.length && /gardien/i.test(opName))
                        || (op.guardMode === 'mixed' && op.guardCount === null))) guardsPending = true;
                    const guards = op.guardMode === 'all' ? op.count
                        : op.guardMode === 'mixed' ? Math.min(countPeople(op.guardCount), countPeople(op.count))
                        : op.guardMode === 'none' ? 0
                        : !op.importedNames?.length && /gardien/i.test(opName) ? op.count : 0;
                    const other = op.count - guards;
                    s.m_gard += guards;
                    if (team.type === 'africain') {
                        if (opName.includes('encadrement')) s.a_enc += other;
                        else s.a_mo += other;
                    } else if (!op.customCat && (opName.includes('encadrement') || opName.includes('contrôle'))) {
                        s.m_ff += other;
                    } else s.m_mo += other;
                }
            }

            if (isHarvestOperation(opName)) {
                hasRecolteOp = true;
                teamRec += op.count;
                if (!skipMainStats) {
                    globalRecolteWorkers += op.count;
                    if(team.serre) {
                        if(!rendementData[team.serre]) rendementData[team.serre] = { people: 0 };
                        rendementData[team.serre].people += op.count;
                    }
                }
            }
            else if (opName.includes("dégagement")) { teamDeg += op.count; }
            else if (opName.includes("encadrement") || opName.includes("caporal") || opName.includes("contrôle")) { teamCap += op.count; }
        });

        if (!skipMainStats) {
            if (team.type === 'africain' && teamTotal > 0) { africainTeamsList.push({name: team.name, count: teamTotal}); africainSum += teamTotal; }

            if (hasRecolteOp) {
                let data = { name: team.name, cap: teamCap, rec: teamRec, deg: teamDeg };
                if (team.type === 'africain') { recTeamsAfricain.push(data); recStats.afr.rec += teamRec; recStats.afr.deg += teamDeg; recStats.afr.enc += teamCap; }
                else { recTeamsMaroc.push(data); recStats.mar.rec += teamRec; recStats.mar.deg += teamDeg; recStats.mar.enc += teamCap; }
            }
        }
    }

    const transportTeams = appData.includeHalfDayInRecap ? [...appData.teams, ...appData.halfTeams] : appData.teams;
    const transport = collectTransports(appData, transportTeams);
    const transportList = transport.vehicles;
    const sansTransList = transport.residences;
    const transportCounts = transport.teamCounts;
    const transTotal = { count: transportList.length, ppl: transportList.reduce((sum, row) => sum + row.count, 0) };

    if(appData.teams) appData.teams.forEach(t => processTeam(t, false));
    if(appData.halfTeams) appData.halfTeams.forEach(t => processTeam(t, true));

    const safeText = (id, text) => { if (render) document.getElementById(id).textContent = text; };
    const safeHTML = (id, html) => { if (render) document.getElementById(id).innerHTML = html; };

    const regularTeamTitle = hasDomainTeams ? 'Équipes du domaine' : 'Équipes marocaines';
    safeText('main-team-group-label', regularTeamTitle);
    safeText('s-m-mo', s.m_mo); safeText('s-m-ff', s.m_ff); safeText('s-m-pf', s.m_pf); safeText('s-m-gard', s.m_gard); safeText('s-m-total', s.m_mo + s.m_ff + s.m_pf + s.m_gard);
    safeText('s-a-enc', s.a_enc); safeText('s-a-mo', s.a_mo); safeText('s-a-total', s.a_enc + s.a_mo);
    safeText('s-grand-total', s.m_mo + s.m_ff + s.m_pf + s.m_gard + s.a_enc + s.a_mo);

    if (render) document.querySelectorAll('#main-ops-list').forEach(mainOpsContainer => {
        mainOpsContainer.innerHTML = '';
        let totalGlobal = 0;
        if(Object.keys(globalOps).length === 0) mainOpsContainer.innerHTML = '<div style="text-align:center;color:#888">Aucune opération</div>';
        else {
            for(const [key, val] of Object.entries(globalOps)) { totalGlobal += val; let div = document.createElement('div'); div.innerHTML = `<span>${escapeHTML(key)}</span> <b>${val}</b>`; mainOpsContainer.appendChild(div); }
            mainOpsContainer.innerHTML += `<div style="border-top:2px dashed var(--text-light); margin-top:8px; padding-top:5px; text-align:right; font-weight:900; font-size:1.1em; color:var(--primary);">TOTAL GLOBAL : ${totalGlobal}</div>`;
        }
    });

    if (render) document.querySelectorAll('#africain-summary-list').forEach(afList => {
        afList.innerHTML = '';
        if(africainTeamsList.length === 0) afList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune équipe africaine</li>';
        else { africainTeamsList.forEach(t => { afList.innerHTML += `<li class="hd-sum-item"><span>${escapeHTML(t.name)}</span> <span class="hd-sum-data">${t.count}</span></li>`; }); }
    });
    safeText('africain-sum-total', africainSum);

    const presentPeople = appData.localPeople.filter(person => person.present);
    const residenceRows = presentPeople.map(person => ({ ...person, mode: person.group }));
    const residents = residenceRows.filter(person => person.mode === 'secteur');
    const personLine = person => `<li class="hd-sum-item"><span>${escapeHTML(person.name)}${person.origin ? `<small class="muted op-origin">Venu de ${escapeHTML(person.origin)}</small>` : ''}</span><span>${escapeHTML(person.role || person.count || '')}</span></li>`;
    safeHTML('residents-summary-list', residents.map(personLine).join('') || '<li class="muted">Aucune présence cochée</li>');
    safeHTML('sans-transport-list', Object.entries(residenceLabels).map(([mode, label]) => {
        const rows = [...residenceRows, ...sansTransList].filter(person => person.mode === mode);
        return `<h3 class="hd-sum-group-title">${label}</h3><ul class="hd-sum-list">${rows.map(personLine).join('') || '<li class="muted">—</li>'}</ul>`;
    }).join(''));
    safeHTML('day-workforce', displayWorkforce(s, appData.sourceWorkforce, guardsPending)
        .map(([label, count]) => `<dt>${label}</dt><dd>${count}</dd>`).join(''));
    safeText('day-source-fixes', [sourceFixedLabel(appData.sourceWorkforce),
        guardsPending ? 'Fonctions du relevé à préciser.' : ''].filter(Boolean).join(' · '));
    safeHTML('transport-summary-list', transportList.map(row => `<li class="hd-sum-item">
        <span>${escapeHTML(row.name || row.type || 'Transport')}<small class="muted op-origin">${[row.mat, row.dep].filter(Boolean).map(escapeHTML).join(' · ')}</small></span>
        <span class="hd-sum-data">${row.count}</span></li>`).join('') || '<li class="muted">Aucun transport</li>');
    safeText('trans-sum-count', transTotal.count); safeText('trans-sum-people', transTotal.ppl);
    safeText('transport-card-total', `${transTotal.count} transport(s) · ${transTotal.ppl} personne(s)`);

    if (render) document.querySelectorAll('#rec-summary-list').forEach(recList => {
        recList.innerHTML = '';
        if(recTeamsAfricain.length === 0 && recTeamsMaroc.length === 0) { recList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune équipe de récolte</li>'; }
        else {
            if(recTeamsAfricain.length > 0) { recList.innerHTML += `<div class="hd-sum-group-title">🌍 AFRICAINS</div>`; recTeamsAfricain.forEach(t => { recList.innerHTML += `<li class="hd-sum-item"><span>ÉQ : ${escapeHTML(t.name)}</span> <span class="hd-sum-data">CAP:${t.cap} | RÉC:${t.rec} | DÉG:${t.deg}</span></li>`; }); }
            if(recTeamsMaroc.length > 0) { recList.innerHTML += `<div class="hd-sum-group-title">${regularTeamTitle}</div>`; recTeamsMaroc.forEach(t => { recList.innerHTML += `<li class="hd-sum-item"><span>ÉQ : ${escapeHTML(t.name)}</span> <span class="hd-sum-data">CAP:${t.cap} | RÉC:${t.rec} | DÉG:${t.deg}</span></li>`; }); }
        }
    });
    safeHTML('rec-card-footer', `<div style="width:100%; border-bottom:1px dashed var(--text-muted); margin-bottom:5px; padding-bottom:5px; font-size:0.9em; font-weight:600;"><strong>${regularTeamTitle}</strong><br>Encadrement : ${recStats.mar.enc} | Récolte : ${recStats.mar.rec} | Dégagement : ${recStats.mar.deg}</div><div style="width:100%; font-size:0.9em; font-weight:600;"><strong>AFRICAINS</strong><br>Encadrement : ${recStats.afr.enc} | Récolte : ${recStats.afr.rec} | Dégagement : ${recStats.afr.deg}</div>`);
    safeHTML('rec-total-bar', `TOTAL GLOBAL :<br>Encadrement : ${recStats.mar.enc + recStats.afr.enc} | Récolte : ${recStats.mar.rec + recStats.afr.rec} | Dégagement : ${recStats.mar.deg + recStats.afr.deg}`);

    activeSerresCount = Object.keys(rendementData).length;
    if (render) document.querySelectorAll('#rendement-list').forEach(rendList => {
        rendList.innerHTML = '';
        const serres = Object.keys(rendementData).sort();
        activeSerresCount = serres.length;
        if(serres.length === 0) rendList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune donnée</li>';
        else { serres.forEach(s => { let ppl = rendementData[s].people; let kgs = appData.productionData[s] || 0; let avg = ppl > 0 ? (kgs / ppl).toFixed(2) : 0; rendList.innerHTML += `<li class="hd-sum-item"><span>${escapeHTML(s)} (Pers: ${ppl})</span> <span class="hd-sum-data">${kgs} Kg | <b>${avg}</b> Kg/p</span></li>`; }); }
    });
    let avgPerSerre = activeSerresCount > 0 ? (appData.globalProduction / activeSerresCount).toFixed(2) : 0;
    let globalAvg = globalRecolteWorkers > 0 ? (appData.globalProduction / globalRecolteWorkers).toFixed(2) : 0;
    safeText('rend-global-avg', globalAvg + ' kg / personne');
    safeText('rend-serre-avg', avgPerSerre + ' kg / serre');
    safeText('rend-global-total', 'Production totale · ' + appData.globalProduction + ' kg');

    let h_mo = 0, h_enc = 0, h_ops_totals = Object.create(null), hd_stats = {rec:0, deg:0, enc:0};

    let hdTeamsList = [];
    appData.halfTeams.forEach(team => {
        if(!team.ops) return;
        let teamCount = 0; team.ops.forEach(op => teamCount += op.count);
        if (teamCount === 0) return;
        team.ops.forEach(op => {
            const opName = (op.name || "").toLowerCase();
            if (opName.includes("encadrement")) h_enc += op.count; else h_mo += op.count;
            if (!h_ops_totals[op.name]) h_ops_totals[op.name] = 0; h_ops_totals[op.name] += op.count;
            if (isHarvestOperation(opName)) hd_stats.rec += op.count; if (opName.includes("dégagement")) hd_stats.deg += op.count; if (opName.includes("encadrement")) hd_stats.enc += op.count;
        });
        let timeForSort = team.startT ? team.startT : "99:99";
        let timeDisplay = team.startT ? team.startT : "--:--";
        hdTeamsList.push({ sortKey: timeForSort, displayTime: timeDisplay, name: team.name, count: teamCount });
    });

    hdTeamsList.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    hdTeamsList.forEach(t => {
        hdCardListHtml += `<li class="hd-sum-item"><span>${escapeHTML(t.displayTime)} | ${escapeHTML(t.name)}</span> <span class="hd-sum-data">${t.count} Prs</span></li>`;
    });

    let activeHdTeamsCount = appData.halfTeams.filter(t => t.ops && t.ops.reduce((a,b)=>a+b.count,0) > 0).length;

    // Update Main View Half-Day Card
    safeText('hd-sum-count-main', activeHdTeamsCount);
    safeText('hd-sum-rec-main', hd_stats.rec);
    safeText('hd-sum-deg-main', hd_stats.deg);
    safeText('hd-sum-enc-main', hd_stats.enc);
    safeHTML('hd-summary-list-main', hdCardListHtml || '<li style="text-align:center; color:var(--text-muted);">Aucune équipe</li>');

    // Update Half View Half-Day Card
    safeText('hd-sum-count-half', activeHdTeamsCount);
    safeText('hd-sum-rec-half', hd_stats.rec);
    safeText('hd-sum-deg-half', hd_stats.deg);
    safeText('hd-sum-enc-half', hd_stats.enc);
    safeHTML('hd-summary-list-half', hdCardListHtml || '<li style="text-align:center; color:var(--text-muted);">Aucune équipe</li>');

    safeText('hd-grand-total-main', "TOTAL EFFECTIF : " + (h_enc + h_mo));
    safeText('hd-grand-total-half', "TOTAL EFFECTIF : " + (h_enc + h_mo));

    if (render) renderExtraInfoSummary();
    if (render) renderDashboard({
        maroc: s.m_mo + s.m_ff + s.m_pf + s.m_gard,
        africain: s.a_enc + s.a_mo,
        harvest: globalRecolteWorkers,
        production: appData.globalProduction,
        yieldPerPerson: globalAvg,
        includeHalfDay: appData.includeHalfDayInRecap
    });
    return {
        full: s, half: { mo: h_mo, enc: h_enc, count: activeHdTeamsCount, ops: h_ops_totals },
        header: appData.headerInfo, extra: appData.extraInfo, globalOps, transportCounts,
        transportList, sansTransList, rendement: rendementData, globalRecolteWorkers,
        halfRows: hdTeamsList, halfDetails: hd_stats,
        harvest: { maroc: recTeamsMaroc, africain: recTeamsAfricain },
        africanTeams: africainTeamsList, hasDomainTeams, guardsPending
    };
}

function saveAndCalc() {
    if (storageBlocked) { storageError(new Error('Stockage en lecture seule.')); return false; }
    const saved = writeTransaction({
        [STORAGE.draft]: JSON.stringify(appData), [STORAGE.active]: workingDate, [STORAGE.closed]: null
    });
    if (saved) { unsavedChanges = false; savedStatus(); }
    calculateStats();
    return saved;
}

function saveTheme(theme) {
    if (!['light', 'dark'].includes(theme) || storageBlocked) return false;
    // A successful theme change must not dismiss an earlier unsaved draft warning.
    const saved = writeTransaction({ [STORAGE.theme]: theme });
    if (saved) savedStatus();
    return saved;
}

function calcDuration(start, end) { if(!start || !end) return null; const [h1,m1] = start.split(':').map(Number); const [h2,m2] = end.split(':').map(Number); let diff = (h2 + m2/60) - (h1 + m1/60); if(diff < 0) diff += 24; return diff.toFixed(1) + 'h'; }
function localDate() {
    return new Date().toLocaleDateString('fr-FR');
}

function hasDailyEntries(draft = appData) {
    return Object.values(draft.inputs).some(Number) || Number(draft.globalProduction) !== 0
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
    if (hasEntries) history[date] = combineReports(history[date], currentReport());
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

function generateReportHTML(date, data) {
    const raw = data.raw || {};
    const s = (data.stats && data.stats.full) ? data.stats.full : { m_mo:0, m_ff:0, m_pf:0, m_gard:0, a_mo:0, a_enc:0 };
    const h = (data.stats && data.stats.half) ? data.stats.half : { count:0, mo:0, enc:0 };
    const hi = raw.headerInfo || {};
    const mainGroup = data.stats?.hasDomainTeams ? 'DOMAINE' : 'MAROC';
    const ex = raw.extraInfo || { transfers:[], strangers:[], hires:{ancien:0,nouveau:0,af:0} };
    const gOps = (data.stats && data.stats.globalOps) ? data.stats.globalOps : {};
    const total = (s.m_mo||0)+(s.m_ff||0)+(s.m_pf||0)+(s.m_gard||0)+(s.a_mo||0)+(s.a_enc||0);

    let transList = ex.transfers && ex.transfers.length ? ex.transfers.map(t=>`<li>${escapeHTML(t)}</li>`).join('') : '<li>-</li>';
    let stranList = ex.strangers && ex.strangers.length ? ex.strangers.map(t=>`<li>${escapeHTML(t)}</li>`).join('') : '<li>-</li>';

    let opsGrid = ""; let opsTotal = 0; for (const [key, val] of Object.entries(gOps)) { opsTotal += val; opsGrid += `<div class="rep-ops-item"><span>${escapeHTML(key)}</span><span>${val}</span></div>`; }

    let transportGrid = atlasTransportRows(raw, data.stats || {}).map(row =>
        `<div class="rep-team-card"><div class="rep-team-name"><span>${escapeHTML(row.name || row.type)}</span><span>${countPeople(row.count)}</span></div>
        <div class="rep-team-detail">${escapeHTML(row.type)} · <bdi dir="ltr">${escapeHTML(formatTransportMatricule(row.mat))}</bdi> · ${escapeHTML(row.dep)}</div></div>`
    ).join('');
    if (transportGrid === "") transportGrid = '<div style="grid-column:1/-1;text-align:center;color:#ccc;">Aucune équipe</div>';

    const copyText = raw.copyrightText || "";

    return `<div class="report-wrapper"><div class="rep-header"><h2>${escapeHTML(hi.societe || 'SOCIÉTÉ')}</h2><p>${escapeHTML(hi.company)} - ${escapeHTML(hi.domaine)}</p><div class="rep-date">RAPPORT DU : ${escapeHTML(date)}</div></div><div class="rep-total-box">EFFECTIF TOTAL : ${total}</div><div class="rep-top-grid"><div class="rep-box"><div class="rep-box-title">RÉCAPITULATIF</div><div class="rep-box-content"><table class="rep-table"><tr><td>${mainGroup} (MO)</td><td class="rep-val">${s.m_mo||0}</td></tr><tr><td>${mainGroup} (FF)</td><td class="rep-val">${s.m_ff||0}</td></tr><tr><td>${mainGroup} (PF)</td><td class="rep-val">${s.m_pf||0}</td></tr><tr><td>${mainGroup} (Gardiens)</td><td class="rep-val">${s.m_gard||0}</td></tr><tr><td>AFRIQUE (MO)</td><td class="rep-val">${s.a_mo||0}</td></tr><tr><td>AFRIQUE (ENC)</td><td class="rep-val">${s.a_enc||0}</td></tr></table></div></div><div class="rep-box"><div class="rep-box-title">RH & MOUVEMENTS</div><div class="rep-box-content"><div class="rep-hr-group"><div class="rep-hr-label">EMBAUCHE</div><ul class="rep-hr-list"><li>Anc: ${ex.hires?.ancien||0}, Nouv: ${ex.hires?.nouveau||0}, AF: ${ex.hires?.af||0}</li></ul></div><div class="rep-hr-group"><div class="rep-hr-label">TRANSFERTS</div><ul class="rep-hr-list">${transList}</ul></div><div class="rep-hr-group"><div class="rep-hr-label">ETRANGERS</div><ul class="rep-hr-list">${stranList}</ul></div></div></div><div class="rep-box"><div class="rep-box-title">DEMI-JOURNÉE</div><div class="rep-box-content"><table class="rep-table"><tr><td>Nbr Équipes</td><td class="rep-val">${h.count||0}</td></tr><tr><td>Main d'Oeuvre</td><td class="rep-val">${h.mo||0}</td></tr><tr><td>Encadrement</td><td class="rep-val">${h.enc||0}</td></tr><tr><td>Total Pers.</td><td class="rep-val">${(h.enc||0)+(h.mo||0)}</td></tr></table></div></div></div><div class="rep-trans-title">DÉTAILS DES OPÉRATIONS (GLOBAL)</div><div class="rep-ops-grid">${opsGrid || '<div style="grid-column:1/-1;text-align:center;">Aucune opération</div>'}</div><div style="text-align:right; font-weight:bold; font-size:12px; margin-bottom:15px; padding-right:10px;">TOTAL OPÉRATIONS : ${opsTotal}</div><div class="rep-trans-title">DÉTAILS TRANSPORT & ÉQUIPES</div><div class="rep-trans-grid">${transportGrid}</div><div class="rep-footer">${copyText ? `Établi par ${escapeHTML(copyText)}` : ""}</div></div>`;
}

function showReport(date, data) {
    try {
        if (!validDate(date)) throw new Error('Date de rapport invalide.');
        const report = normaliseReport(data);
        archivedView = { date, versions: [reportWithoutVersions(report), ...(report.revisions || [])] };
        const select = document.getElementById('archive-version');
        const label = document.getElementById('archive-version-label');
        if (select) {
            select.replaceChildren();
            archivedView.versions.forEach((version, index) => {
                const title = (index === 0 ? 'Version actuelle' : 'Version conservée ' + index)
                    + (version.savedAt ? ' · ' + new Date(version.savedAt).toLocaleString('fr-FR') : '');
                select.append(new Option(title, String(index)));
            });
            select.hidden = archivedView.versions.length < 2;
            if (label) label.hidden = select.hidden;
        }
        const html = generateReportHTML(date, report);
        document.getElementById('modal-title').innerText = "Rapport : " + date;
        document.getElementById('modal-body-container').innerHTML = html;
        document.getElementById('archiveModal').showModal();
        closeNav();
    } catch(e) {
        alert("Erreur critique lors de l'affichage du rapport : " + e.message);
    }
}

function selectArchiveVersion(index) {
    const number = Number(index);
    if (!Number.isInteger(number) || !archivedView?.versions[number]) return;
    document.getElementById('modal-body-container').innerHTML = generateReportHTML(archivedView.date, archivedView.versions[number]);
}

async function downloadFile(blob, filename) {
    if (window.PointageAndroid) {
        const encoded = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        window.PointageAndroid.saveFile(filename, blob.type, encoded);
        return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveCanvas(canvas, filename) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('La conversion PNG a échoué.');
    await downloadFile(blob, filename);
}

async function downloadReport(format) {
    if (!archivedView) return;
    const index = Number(document.getElementById('archive-version')?.value || 0);
    const template = document.createElement('template');
    template.innerHTML = buildAtlasCard('rapport-journalier', archivedView.date, archivedView.versions[index]);
    const report = template.content.firstElementChild;
    const host = document.getElementById('export-container');
    const buttons = document.querySelectorAll('#archiveModal .modal-actions button');
    buttons.forEach(button => button.disabled = true);
    host.append(report);

    try {
        await document.fonts.ready;
        if (format === 'pdf') {
            const pdf = await html2pdf().set({
                margin: 0.2,
                filename: 'Rapport.pdf',
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, backgroundColor: null, windowWidth: 500 },
                jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' }
            }).from(report).outputPdf('blob');
            await downloadFile(pdf, 'Rapport.pdf');
        } else {
            await saveCanvas(await html2canvas(report, { scale: 2, backgroundColor: null, windowWidth: 500 }), 'Rapport.png');
        }
    } catch (error) {
        console.error('Export du rapport impossible.', error);
        alert('Impossible de télécharger le rapport. Réessayez dans un instant.');
    } finally {
        report.remove();
        buttons.forEach(button => button.disabled = false);
    }
}

function downloadArchiveImage() { return downloadReport('png'); }
function downloadArchivePDF() { return downloadReport('pdf'); }

function createBackup() {
    if (storageBlocked) throw new Error('Une copie de récupération est nécessaire.');
    return {
        format: 'pointage-pro-backup', version: 1, exportedAt: new Date().toISOString(),
        history: readHistory(), draft: cloneData(appData), activeDate: workingDate || localDate(),
        closedDate: localStorage.getItem(STORAGE.closed), theme: localStorage.getItem(STORAGE.theme) || 'dark'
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

function openDomainImport() {
    const layout = appData.teams.find(team => team.importDomain === reportDomain(appData.headerInfo) && team.importLayout)?.importLayout;
    if (layout) document.getElementById('domain-import-layout').value = layout;
    document.getElementById('domainImportModal').showModal();
}

function chooseDomainFile() {
    document.getElementById('domainImportModal').close();
    if (!document.getElementById('view-main').classList.contains('active')) switchView('main');
    if (window.PointageAndroid?.openCatalog) window.PointageAndroid.openCatalog();
    else document.getElementById('domain-file').click();
}

function importPointageFile(encoded, catalog) {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    if (catalog) importDomainFile(bytes);
    else restoreArchiveBackup(new TextDecoder().decode(bytes));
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
            || !['light', 'dark'].includes(data.theme)) throw new Error('Paramètres de sauvegarde invalides.');
        return { ...data, history: normaliseHistory(data.history), draft: normaliseDraft(data.draft) };
    }
    if (data?.format === 'pointage-pro-recovery') throw new Error('Cette copie de récupération doit être réparée avant restauration.');
    return { format: 'legacy', history: normaliseHistory(data) };
}

function validatedBackup(text) { return parseBackup(text); }

function restoreBackup(value) {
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
    let nextTheme = localStorage.getItem(STORAGE.theme) || 'dark';
    if (backup.draft && !hasDraftInformation(appData) && !unsavedChanges) {
        next = backup.draft;
        nextDate = backup.activeDate;
        nextClosed = backup.closedDate || null;
        nextTheme = backup.theme;
    } else if (backup.draft && hasDraftInformation(backup.draft) && stableData(backup.draft) !== stableData(appData)) {
        const report = currentReport(backup.draft);
        report.kind = 'imported-draft';
        history[backup.activeDate] = combineReports(history[backup.activeDate], report, true);
    }

    const updates = { [STORAGE.history]: JSON.stringify(history) };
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
        const detail = backup.draft
            ? hasDraftInformation(appData) || unsavedChanges
                ? 'La saisie actuelle sera conservée. Une saisie importée différente sera conservée dans les archives.'
                : 'La saisie en cours et les paramètres du fichier seront restaurés.'
            : 'Ce fichier contient uniquement des archives. La saisie en cours reste inchangée.';
        if (!confirm('Restaurer ' + Object.keys(backup.history).length + ' jour(s) d’archives ? Les variantes des rapports existants seront conservées. ' + detail)) return false;
        if (!restoreBackup(backup)) return false;
        document.getElementById('archive-feedback').textContent = 'Sauvegarde restaurée. Les versions des rapports sont consultables avec « Ouvrir ».';
        return true;
    } catch (error) {
        alert(error instanceof SyntaxError ? 'Ce fichier ne contient pas de sauvegarde JSON Pointage valide.' : error.message);
        return false;
    }
}

async function downloadCard(key, button) {
    const date = workingDate || localDate();
    const card = document.createElement('div');
    card.innerHTML = buildAtlasCard(key, date, { raw: appData, stats: calculateStats(false) });
    const report = card.firstElementChild;
    document.getElementById('temp-download-container').append(report);
    button.disabled = true;
    try {
        await document.fonts.ready;
        await saveCanvas(await html2canvas(report, { scale: 2, backgroundColor: null, windowWidth: 500 }),
            `${key}-${date.replaceAll('/', '-')}.png`);
    } catch (error) {
        console.error('Export de la carte impossible.', error);
        alert('Impossible de télécharger cette carte.');
    } finally {
        report.remove();
        button.disabled = false;
    }
}

// Keep the previous day's draft intact until rollover is durable. Do not rerender a form
// before its handler has read the pending input; refresh the new day's values afterwards.
for (const name of ['updateCopyright', 'updateGlobalProduction', 'toggleHalfDayRecap', 'saveHeaderInfo',
    'saveTeamDetails', 'updateProductionData', 'updateIndividualInput', 'updateEmbauche', 'confirmMovement',
    'removeMovement', 'updateOpCount', 'updateGuardCount', 'confirmAddTeam', 'removeTeam', 'removeOp', 'updateTeamTime',
    'confirmAddOp', 'resetDailyEntries', 'clearData', 'setVehicleCount', 'setPersonPresent',
    'saveCatalogEntry', 'removeCatalogEntry']) {
    const original = window[name];
    window[name] = function (...args) {
        const previousDate = workingDate;
        if (!ensureWorkingDay(false)) return false;
        try { return original.apply(this, args); }
        finally { if (previousDate !== workingDate) refreshDataViews(); }
    };
}

window.pointageHasUnsavedChanges = () => unsavedChanges;
window.addEventListener('beforeunload', event => {
    if (unsavedChanges) { event.preventDefault(); event.returnValue = ''; }
});
window.addEventListener('storage', event => {
    if (event.key === null || DATA_KEYS.includes(event.key) || event.key === STORAGE.journal) {
        storageBlocked = true;
        storageStatus('Données modifiées dans une autre fenêtre. Exportez la saisie de cette fenêtre avant de la recharger.', true);
    }
});
document.addEventListener('DOMContentLoaded', init);
