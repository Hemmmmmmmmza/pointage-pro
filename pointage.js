const ALL_OPS = [ "Arcage", "Arrosage", "Bobinage", "Brumisation", "Cecidomyie", "Charge + Décharge", "Contrôle", "Couture", "Débobinage", "Découpage bloc coco", "Découpe de ficelle", "Dégagement (Myrtille)", "Désherbage", "Désinstallation isonet et adhésif", "Divers", "Eclaircissage (Taille)", "Emballage (Myrtille)", SUPERVISION_OP, "Entretien Filet", "Evacuation coco", "Finition de l'évacuation des résidus", "Finition général", "Fixation rampe sur pot", "Gardiennage", "Hygiène", "Installation - Ajustement briques", "Installation adhésif", "Installation cornières", "Installation ficelle (Myrtille)", "Installation gouttières", "Installation piquet", "Irrigation + Fertilisation", "Lavage + Chaulage", "Lessivage", "Nettoyage + Evacuation", "Nettoyage gouttières", "Nivellement substrat", "Ouverture des apexes", "Palissage (Myrtille)", "Pépinière", "Pincement", "Plantation", "Pointage ou Magasin", "Pose coco", "Pots (Myrtille)", "Ramassage des supports des tiges", "Récolte", "Remplissage pot avec substrat", "Séparation palissage", "Surveillance", "Surveillance cultures", "Taille", "Traitement", "Travaux du sol (MR)", "Triporteur (Myrtille)", "Tubing (Myrtille)", "z_Chômé",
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

const DEFAULT_LOCATIONS = [
    ...Array.from({ length: 20 }, (_, index) => 'S' + String(index + 1).padStart(2, '0')),
    'Zone Emballage', 'Depot', 'Administration'
];

let currentModalMode = '', currentModalTeamIdx = -1, currentAllocationIndex = -1, selectedOp = '', movMode = '', teamMode = '';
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

    for (const [value, label] of Object.entries(teamGroupLabels)) {
        document.getElementById('new-team-type').add(new Option(label, value));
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
        op.importedNames?.length && !op.guardMode && /gardien/i.test(op.name) && !isGuardDuty(op.name)));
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
    for (const field of ['farmName', 'controllerName', 'controllerCode']) {
        document.getElementById('head-' + field).value = appData.headerInfo[field] || '';
    }
    const identity = reportIdentity(appData);
    document.getElementById('head-controllerCode').placeholder = /^Q\d/.test(identity.farm) ? 'CF' + identity.farm : 'Ex. CFQ15';
    document.getElementById('disp-societe').innerText = appData.headerInfo.societe || "SOCIÉTÉ";
    document.getElementById('disp-company').innerText = appData.headerInfo.company || "Service / unité";
    document.getElementById('disp-domaine').innerText = [identity.farm, identity.signature].filter(Boolean).join(' · ') || "Code de la ferme";
    const farm = document.getElementById('topbar-farm');
    farm.textContent = identity.farm;
    farm.hidden = !farm.textContent;
    if (document.getElementById('view-settings').classList.contains('active')) renderVoucherFormat();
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
    for (const field of ['farmName', 'controllerName', 'controllerCode']) {
        appData.headerInfo[field] = document.getElementById('head-' + field).value.trim();
    }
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
    const rows = (entries, type, label) => entries.map((entry, index) => {
        const hiring = type === 'hire';
        const group = teamMovement(entry);
        const direction = type === 'transfert' ? 'Vers' : 'De';
        const text = hiring ? escapeHTML(hireText(entry)) : group
            ? escapeHTML([group.team, direction + ' ' + group.location].filter(Boolean).join(' · '))
                + '<small>' + escapeHTML(teamMovementAmount(group)) + '</small>'
            : escapeHTML(entry.replace(/^.*? : /, ''));
        const edit = group || hiring ? `<button type="button" class="icon-button mov-edit" aria-label="Modifier le mouvement"
            onclick="openMovementModal('${type}', ${index})"><i class="ui-icon icon-pencil" aria-hidden="true"></i></button>` : '';
        return `<div class="mov-item"><span>${label} : ${text}</span>${edit}
            <button type="button" class="icon-button mov-remove" aria-label="Supprimer le mouvement" onclick="removeMovement('${type}', ${index})">×</button></div>`;
    }).join('');
    container.innerHTML = rows(appData.extraInfo.transfers, 'transfert', 'Transfert')
        + rows(appData.extraInfo.strangers, 'etranger', 'Étrangers')
        + rows(appData.extraInfo.hireEntries, 'hire', 'Embauche');
}
function renderExtraInfoSummary() {
    for (const [id, entries, fallback, direction] of [
        ['summary-transfers', appData.extraInfo.transfers, 'Aucun transfert sortant', 'Vers'],
        ['summary-strangers', appData.extraInfo.strangers, 'Aucune arrivée externe', 'De']
    ]) {
        document.getElementById(id).innerHTML = entries.length
            ? entries.map(entry => `<div>${escapeHTML(movementText(entry, direction))}</div>`).join('')
            : `<div class="muted">${fallback}</div>`;
    }
    document.getElementById('sum-emb-ancien').innerText = appData.extraInfo.hires.ancien || 0;
    document.getElementById('sum-emb-nouveau').innerText = appData.extraInfo.hires.nouveau || 0;
    document.getElementById('sum-emb-af').innerText = appData.extraInfo.hires.af || 0;
    document.getElementById('summary-hires').innerHTML = appData.extraInfo.hireEntries.map(entry =>
        `<div>${escapeHTML(hireText(entry))}</div>`).join('');
}

function teamsFor(mode) {
    return mode === 'full' ? appData.teams : appData.halfTeams;
}

function renderTeams(mode) {
    const container = document.getElementById(mode === 'full' ? 'teams-container' : 'half-teams-container');
    const teams = teamsFor(mode);
    const groups = [['domaine', 'Domaine'], ['maroc', 'Équipes marocaines'], ['africain', 'Équipes subsahariennes']];
    container.innerHTML = groups.map(([group, label]) => {
        const cards = teams.map((team, index) => team.type === group ? renderTeam(team, mode, index) : '').join('');
        return cards ? `<section class="crew-section"><h3 class="team-group-separator">${label}</h3>${cards}</section>` : '';
    }).join('') || '<p class="empty-state">Aucune équipe saisie.</p>';
    if (mode === 'full') filterWorkTeams();
}

function filterWorkTeams() {
    const query = nameKey(document.getElementById('team-search')?.value);
    const sections = [...document.querySelectorAll('#teams-container .crew-section')];
    for (const section of sections) {
        const cards = [...section.querySelectorAll('.team-card')];
        for (const card of cards) {
            card.hidden = (Boolean(query) && !nameKey(card.dataset.teamSearch).includes(query))
                || (typeof reviewOrigins !== 'undefined' && reviewOrigins && card.dataset.pendingOrigin !== 'true');
        }
        section.hidden = cards.every(card => card.hidden);
    }
    const reviewing = typeof reviewOrigins !== 'undefined' && reviewOrigins;
    document.getElementById('origin-review-active').hidden = !reviewing;
    document.getElementById('team-search-empty').hidden = (!query && !reviewing) || sections.some(section => !section.hidden);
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
    const teams = [...appData.teams, ...appData.halfTeams];
    const groups = operationGroups(team.ops);
    const operations = groups.map((group, groupIndex) => {
        const args = `${call}, ${groupIndex}`;
        const origins = new Map();
        for (const {operation, index: opIndex} of group.entries) {
            const allocation = resolveAllocation(appData, team, operation.source, teams);
            const key = [allocation.kind, allocation.id || allocation.mode || ''].join(':');
            const share = origins.get(key) || { label: allocationLabel(allocation), count: 0, indices: [] };
            share.count += countPeople(operation.count);
            share.indices.push(opIndex);
            origins.set(key, share);
        }
        const totalId = `count-${mode}-${index}-${groupIndex}`;
        const notes = [...origins.values()].map(share => {
            const edit = share.indices.length === 1
                ? `openOpModal(${call}, -1, ${share.indices[0]})`
                : `openCountEditor(${args}, -1, document.getElementById('${totalId}'))`;
            const part = origins.size > 1 ? `<b class="allocation-count">${share.count}</b> ` : '';
            return `<button type="button" class="source-edit" onclick="${edit}" aria-label="Répartition · ${escapeHTML(share.label)} · ${share.count}">${part}<bdi>${escapeHTML(share.label)}</bdi></button>`;
        }).join('');
        return `<section class="operation-group"><div class="operation-line">
            <div class="operation-text"><h4>${escapeHTML(group.name)}</h4>${notes ? `<div class="split-note">${notes}</div>` : ''}</div>
            <button type="button" id="${totalId}" class="count-trigger operation-count" aria-haspopup="dialog"
                aria-label="Modifier l’effectif · ${escapeHTML(group.name)} · ${group.count}" onclick="openCountEditor(${args}, -1, this)">${group.count}</button>
            <button type="button" class="add-allocation" onclick="openOpModal(${args})" title="Ajouter une origine"
                aria-label="Ajouter une origine · ${escapeHTML(group.name)}"><i class="ui-icon icon-plus" aria-hidden="true"></i></button>
        </div></section>`;
    }).join('');
    const pending = team.ops.some(op => countPeople(op.count) && resolveAllocation(appData, team, op.source, teams).kind === 'unknown');
    const search = [team.name, team.caporals, team.chiefs, ...team.ops.map(op =>
        allocationLabel(resolveAllocation(appData, team, op.source, teams), true))].filter(Boolean).join(' ');
    const roster = team.ops.filter(op => op.importedNames?.length).map(op =>
        `<p><strong>${escapeHTML(op.name)}</strong> · ${op.importedNames.map(escapeHTML).join(', ')}</p>`
    ).join('');

    return `<article class="team-card ${team.type}" data-team-search="${escapeHTML(search)}" data-pending-origin="${pending}">
        <div class="team-header">
            <div class="team-title-row"><strong class="team-name-text">${name}</strong><span class="count-badge">${total} pers.</span>
                ${duration ? `<span class="duration-badge">${duration}</span>` : ''}</div>
            <div class="team-actions">
                <button type="button" class="icon-button edit-icon" aria-label="Modifier l’équipe" aria-controls="${formId}" aria-expanded="false" onclick="toggleTeamEdit(this)">✎</button>
                <button type="button" class="icon-button delete-icon" aria-label="Supprimer l’équipe" onclick="removeTeam(${call})">×</button>
            </div>
        </div>
        ${transportInfo ? `<p class="team-info-display">${escapeHTML(transportInfo)}</p>` : ''}
        ${team.unassignedNames?.length ? `<small class="team-source">Sans opération dans le relevé · ${team.unassignedNames.map(escapeHTML).join(', ')}</small>` : ''}
        <form id="${formId}" class="team-edit-form stack" hidden onsubmit="event.preventDefault(); saveTeamDetails(${call}, this)">
            <label>Nommer l’équipe par<select name="nameKind" onchange="this.form.querySelector('[data-name-label]').textContent = teamNameLabels[this.value]">
                ${Object.entries(teamNameLabels).map(([value, label]) => `<option value="${value}" ${team.nameKind === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}
            </select></label>
            <label><span data-name-label>${teamNameLabels[team.nameKind] || teamNameLabels.team}</span><input name="name" type="text" value="${name}" required></label>
            <label>Groupe<select name="teamType">
                ${Object.entries(teamGroupLabels).map(([value, label]) => `<option value="${value}" ${team.type === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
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
    const teamType = values.get('teamType');
    if (Object.hasOwn(teamGroupLabels, teamType)) team.type = teamType;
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

let movementEdit = null;
const movementKeys = { transfert: 'transfers', etranger: 'strangers', hire: 'hireEntries' };

function selectedMovementType() {
    const value = document.getElementById('mov-type').value;
    return movementTeamKinds.includes(value) ? { type: 'ÉQUIPE', teamKind: value } : { type: value };
}

function updateMovementFields() {
    const hiring = movMode === 'hire';
    const { type } = selectedMovementType();
    const group = !hiring && type === 'ÉQUIPE';
    document.getElementById('mov-quantities').classList.toggle('inputs-grid', group);
    document.getElementById('mov-effectif-field').hidden = !group;
    document.getElementById('input-mov-effectif').disabled = !group;
    document.getElementById('mov-team-field').hidden = !hiring && type !== 'ÉQUIPE';
    document.getElementById('mov-hire-kinds').hidden = !hiring || type !== 'OUVRIER';
    const multiple = group && countPeople(document.getElementById('input-mov-qty').value) > 1;
    document.getElementById('mov-team-label').textContent = hiring && type !== 'ÉQUIPE' ? 'Nom de l’équipe d’accueil'
        : multiple ? 'Noms des équipes' : 'Nom de l’équipe';
    document.getElementById('mov-qty-label').textContent = group ? 'Nb d’équipes'
        : type === 'ÉQUIPE' ? 'Effectif de l’équipe' : 'Nombre de personnes';
    document.getElementById('mov-loc-field').hidden = hiring;
}

function openMovementModal(mode, index = null) {
    if (!ensureWorkingDay()) return;
    const entries = appData.extraInfo[movementKeys[mode]];
    const existing = index === null ? null : mode === 'hire' ? entries[index] : teamMovement(entries[index]);
    if (index !== null && !existing) return;
    movementEdit = existing ? { index, entries, original: entries[index] } : null;
    movMode = mode;
    const dialog = document.getElementById('movementModal');
    dialog.querySelector('form').reset();
    document.getElementById('mov-modal-title').textContent = { transfert: 'Transféré', etranger: 'Étrangers', hire: 'Embauche' }[mode];
    document.getElementById('mov-label-loc').textContent = mode === 'transfert' ? 'Destination' : 'Provenance';
    document.getElementById('mov-type-custom').hidden = true;
    document.getElementById('mov-loc-custom').hidden = true;
    const type = document.getElementById('mov-type');
    for (const option of type.options) {
        const hidden = mode === 'etranger' ? movementTeamKinds.includes(option.value)
            : mode === 'hire' && !['OUVRIER', 'ÉQUIPE', ...movementTeamKinds].includes(option.value);
        option.hidden = option.disabled = hidden;
    }
    type.options[0].textContent = mode === 'hire' ? 'Ajouts à une équipe' : 'Personne(s)';
    type.options[1].textContent = mode === 'etranger' ? 'Équipe(s)' : 'Équipe';
    const names = new Set([...appData.teams, ...appData.halfTeams].map(item => item.name).filter(Boolean));
    document.getElementById('mov-existing-teams').replaceChildren(...[...names].map(name => new Option(name, name)));
    if (existing) {
        type.value = existing.teamKind || existing.type;
        document.getElementById('mov-recruit-kind').value = existing.recruitKind || '';
        document.getElementById('mov-host-kind').value = existing.hostKind || '';
        document.getElementById('input-mov-qty').value = existing.count;
        document.getElementById('input-mov-effectif').value = existing.headcount ?? '';
        document.getElementById('mov-team-name').value = existing.team;
    }
    if (existing && mode !== 'hire') {
        const locations = document.getElementById('mov-loc');
        locations.value = existing.location;
        if (!locations.value || locations.value === 'Autre') {
            locations.value = 'Autre';
            const custom = document.getElementById('mov-loc-custom');
            custom.hidden = false;
            custom.value = existing.location;
        }
    }
    updateMovementFields();
    dialog.showModal();
    if (existing && mode !== 'hire') document.getElementById('input-mov-effectif').focus();
}

function closeMovModal() { document.getElementById('movementModal').close(); }

function confirmMovement() {
    const selection = selectedMovementType();
    const selectedType = selection.type;
    const type = selectedType === 'Autre' ? document.getElementById('mov-type-custom').value.trim() : selectedType;
    const count = countPeople(document.getElementById('input-mov-qty').value);
    const team = document.getElementById('mov-team-name').value.trim();
    if (!type || !count) return;
    const entries = appData.extraInfo[movementKeys[movMode]];
    if (movementEdit && (movementEdit.entries !== entries || entries[movementEdit.index] !== movementEdit.original)) {
        closeMovModal();
        alert('La journée ou le mouvement a changé. Rouvrez la saisie.');
        return;
    }
    let entry;
    if (movMode === 'hire') {
        entry = { ...selection, count, team };
        if (selectedType === 'OUVRIER') {
            const recruit = document.getElementById('mov-recruit-kind').value;
            const host = document.getElementById('mov-host-kind').value;
            if (recruit) entry.recruitKind = recruit;
            if (host) entry.hostKind = host;
        }
    } else {
        const selectedLoc = document.getElementById('mov-loc').value;
        const loc = selectedLoc === 'Autre' ? document.getElementById('mov-loc-custom').value.trim() : selectedLoc;
        if (!loc) {
            document.getElementById('mov-loc-custom').focus();
            return;
        }
        if (selectedType === 'ÉQUIPE') {
            const field = document.getElementById('input-mov-effectif');
            const headcount = field.value === '' ? null : countPeople(field.value);
            if (headcount === 0) {
                alert('Indiquez un effectif entier positif ou laissez la case vide.');
                field.focus();
                return;
            }
            entry = { ...selection, count, headcount, location: loc, team };
        } else {
            const unit = count > 1 && !type.endsWith('S') ? type + 'S' : type;
            entry = movMode === 'transfert' ? `Transféré : ${count} ${unit} Vers ${loc}` : `Étrangers : ${count} ${unit} De ${loc}`;
        }
    }
    if (movementEdit) entries[movementEdit.index] = entry;
    else entries.push(entry);
    if (!saveAndCalc()) {
        if (movementEdit) entries[movementEdit.index] = movementEdit.original;
        else entries.pop();
        renderExtraInfoSummary();
        alert('Mouvement non enregistré. Vérifiez le stockage avant de réessayer.');
        return;
    }
    closeMovModal();
    renderExtraInfoInputs();
}

function removeMovement(type, index) {
    if (!confirm('Supprimer ce mouvement ?')) return;
    const key = movementKeys[type];
    appData.extraInfo[key].splice(index, 1);
    renderExtraInfoInputs();
    saveAndCalc();
}

let countEdit;

function openCountEditor(mode, teamIndex, groupIndex, opIndex, trigger) {
    if (!ensureWorkingDay()) return;
    const team = teamsFor(mode)[teamIndex];
    const group = operationGroups(team.ops)[groupIndex];
    if (!group) return;
    const entries = opIndex < 0 ? group.entries : group.entries.filter(entry => entry.index === opIndex);
    if (!entries.length) return;
    const dialog = document.getElementById('countModal');
    countEdit = { mode, team, teamIndex, group, entries, date: workingDate, triggerId: trigger.id };
    document.getElementById('count-delete-feedback').hidden = true;
    document.getElementById('count-title').textContent = group.name;
    document.getElementById('count-fields').innerHTML = entries.map(({ operation: op, index }) => {
        const origin = allocationLabel(resolveAllocation(appData, team, op.source));
        const category = team.type === 'africain' && isSupervision(op.name) ? 'Encadrement subsaharien'
            : op.customCat && op.customCat !== 'MO' ? operationCategories[op.customCat] : '';
        const label = [origin, category].filter(Boolean).join(' · ');
        const mixed = op.guardMode === 'mixed' && !isGuardDuty(op.name) && !['FF', 'PF'].includes(op.customCat);
        return `<div class="count-field" data-index="${index}">
            <button type="button" class="count-detail" onclick="editCountAllocation(${index})">${escapeHTML(label)} <span aria-hidden="true">›</span></button>
            <label class="count-number"><span>Effectif</span><input aria-label="Effectif · ${escapeHTML(label)}" type="number" class="count-value" min="0" step="1" inputmode="numeric" placeholder="0" value="${countPeople(op.count)}"></label>
            ${mixed ? `<label class="guard-field">Dont gardiens<input type="number" class="guard-value" min="0" step="1" inputmode="numeric" max="${countPeople(op.count)}" value="${op.guardCount == null ? '' : countPeople(op.guardCount)}"></label>` : ''}
            ${canSplitSupervision(team, op) ? `<label class="guard-field"><span>Dont encadrement<small>À déplacer vers la ligne Encadrement</small></span><input type="number" class="supervision-value" min="0" step="1" inputmode="numeric" max="${countPeople(op.count)}" placeholder="0"></label>` : ''}
        </div>`;
    }).join('');
    dialog.showModal();
    const first = dialog.querySelector('.count-value');
    first.focus();
    first.select();
}

function editCountAllocation(index) {
    const dialog = document.getElementById('countModal');
    if ([...dialog.querySelectorAll('input')].some(input => input.value !== input.defaultValue)
        && !confirm('Abandonner les quantités en cours de modification ?')) return;
    dialog.close();
    openOpModal(countEdit.mode, countEdit.teamIndex, -1, index);
}

function adjustGuardLimit(input) {
    if (!input.classList.contains('count-value')) return;
    const guard = input.closest('.count-field').querySelector('.guard-value, .supervision-value');
    if (!guard) return;
    guard.max = String(countPeople(input.value));
    if (Number(guard.value) > Number(guard.max)) guard.value = guard.max;
}

function saveCountEditor() {
    const dialog = document.getElementById('countModal');
    if (!ensureWorkingDay()) return;
    const { mode, team, entries, date, triggerId } = countEdit;
    if (date !== workingDate || !teamsFor(mode).includes(team)) {
        dialog.close();
        return;
    }
    const fields = dialog.querySelectorAll('.count-field');
    const original = team.ops.map(op => ({ ...op }));
    entries.forEach(({ operation }, pos) => {
        operation.count = countPeople(fields[pos].querySelector('.count-value').value);
        const guard = fields[pos].querySelector('.guard-value');
        if (guard) operation.guardCount = guard.value === '' && operation.count ? null : Math.min(countPeople(guard.value), operation.count);
        const split = fields[pos].querySelector('.supervision-value');
        if (split) splitSupervision(appData, team, operation, countPeople(split.value));
    });
    if (!saveAndCalc()) {
        team.ops.length = original.length;
        original.forEach((op, i) => Object.assign(team.ops[i], op));
        calculateStats();
        return;
    }
    dialog.close();
    renderTeams(mode);
    document.getElementById(triggerId)?.focus({ preventScroll: true });
}

function deleteCountOperation() {
    const dialog = document.getElementById('countModal');
    const { mode, team, teamIndex, group, date } = countEdit;
    if (!confirm(`Supprimer « ${group.name} » et toutes ses répartitions de l’équipe « ${team.name} » ?`)) return;
    if (!ensureWorkingDay()) return;
    if (date !== workingDate || teamsFor(mode)[teamIndex] !== team) {
        dialog.close();
        return;
    }
    const previous = team.ops;
    const allocations = new Set(group.entries.map(entry => entry.operation));
    team.ops = previous.filter(operation => !allocations.has(operation));
    if (!saveAndCalc()) {
        team.ops = previous;
        calculateStats();
        const feedback = document.getElementById('count-delete-feedback');
        feedback.textContent = 'Échec de la suppression. Réessayez.';
        feedback.hidden = false;
        return;
    }
    dialog.close();
    renderTeams(mode);
    document.getElementById(`team-edit-${mode}-${teamIndex}`)?.closest('.team-card').querySelector('.btn-add')?.focus({ preventScroll: true });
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

function openOpModal(mode, teamIdx, groupIndex = -1, editIndex = -1) {
    currentModalMode = mode;
    currentModalTeamIdx = teamIdx;
    currentAllocationIndex = editIndex;
    document.getElementById('remove-allocation').hidden = editIndex < 0;
    selectedOp = '';
    const team = teamsFor(mode)[teamIdx];
    const original = team.ops[editIndex];
    const group = operationGroups(team.ops)[groupIndex];
    const operation = original?.name || group?.name;
    const search = document.getElementById('search-box');
    const results = document.getElementById('search-results');
    const count = document.getElementById('input-op-qty');
    const type = document.getElementById('op-cat-select');
    const sourceSelect = document.getElementById('op-source-select');
    document.getElementById('op-modal-title').textContent = original ? 'Modifier la répartition' : 'Ajouter une opération';
    document.getElementById('op-search-label').hidden = Boolean(operation);
    search.value = '';
    results.replaceChildren();
    count.value = original?.count || '';
    document.getElementById('op-qty-container').hidden = true;
    document.getElementById('btn-custom-op').hidden = true;
    type.value = original?.customCat || 'MO';

    const defaultAllocation = resolveAllocation(appData, team, '');
    const defaultLabel = defaultAllocation.kind === 'unknown' ? unknownOriginLabel : 'Équipe · ' + allocationLabel(defaultAllocation, true);
    sourceSelect.replaceChildren(new Option(defaultLabel, ''));
    if (defaultAllocation.kind !== 'unknown') sourceSelect.append(new Option(unknownOriginLabel, 'unknown'));

    const vehicles = document.createElement('optgroup');
    vehicles.label = 'Transports';
    for (const vehicle of appData.transports) {
        vehicles.append(new Option(allocationLabel({ kind: 'vehicle', vehicle }, true), 'vehicle:' + vehicle.id));
    }
    if (vehicles.children.length) sourceSelect.append(vehicles);

    const residences = document.createElement('optgroup');
    residences.label = 'Arrivée sur place';
    for (const [code, label] of Object.entries(noVehicleLabels)) {
        residences.append(new Option(code === 'autonome' ? 'Par ses propres moyens' : label, 'residence:' + code));
    }
    sourceSelect.append(residences);

    const teamGroup = document.createElement('optgroup');
    teamGroup.label = 'Origine d’une autre équipe';
    for (const other of [...appData.teams, ...appData.halfTeams]) {
        if (other !== team) teamGroup.append(new Option(other.name, other.id ? 'team:' + other.id : other.name));
    }
    if (teamGroup.children.length) sourceSelect.append(teamGroup);

    if (original?.source && ![...sourceSelect.options].some(option => option.value === original.source)) {
        sourceSelect.append(new Option(allocationLabel(resolveAllocation(appData, team, original.source), true), original.source));
    }
    sourceSelect.value = original?.source || '';
    document.getElementById('opModal').showModal();
    if (operation) {
        selectOp(operation, false);
        sourceSelect.focus();
    } else search.focus();
}

function closeOpModal() { document.getElementById('opModal').close(); }

function filterOps() {
    const query = document.getElementById('search-box').value.trim();
    const results = document.getElementById('search-results');
    const custom = document.getElementById('btn-custom-op');
    const fold = text => nameKey(text).normalize('NFD').replace(/\p{M}/gu, '');
    results.replaceChildren();
    custom.hidden = true;
    document.getElementById('op-qty-container').hidden = true;
    if (!query) return;

    const operations = [...new Set([...ALL_OPS, ...appData.customOps])];
    const target = fold(query);
    const direct = operations.filter(operation => target.split(' ').every(word => fold(operation).includes(word)));
    const fuzzy = query.length > 2 && typeof Fuse === 'function'
        ? new Fuse(operations, { threshold: .36, ignoreLocation: true, ignoreDiacritics: true })
            .search(query, { limit: 8 }).map(item => item.item)
        : [];
    for (const operation of [...new Set([...direct, ...fuzzy])].slice(0, 10)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'search-item';
        button.textContent = operation;
        button.addEventListener('click', () => selectOp(operation));
        results.append(button);
    }
    if (!operations.some(operation => fold(operation) === target)) {
        custom.textContent = `Utiliser « ${query} »`;
        custom.hidden = false;
    }
}

function selectOp(operation, focus = true) {
    selectedOp = operation;
    document.getElementById('search-results').replaceChildren();
    document.getElementById('search-box').value = operation;
    document.getElementById('selected-op-name').textContent = operation;
    const supervision = teamsFor(currentModalMode)[currentModalTeamIdx].type === 'africain' && isSupervision(operation);
    document.getElementById('op-cat-select').parentElement.hidden = supervision;
    document.getElementById('op-supervision').hidden = !supervision;
    document.getElementById('op-qty-container').hidden = false;
    document.getElementById('btn-custom-op').hidden = true;
    if (focus) document.getElementById('op-source-select').focus();
}

function useCustomOp() {
    const value = document.getElementById('search-box').value.trim();
    if (value) selectOp(value);
}

function confirmAddOp() {
    if (!selectedOp) return;
    const team = teamsFor(currentModalMode)[currentModalTeamIdx];
    const count = countPeople(document.getElementById('input-op-qty').value);
    const supervision = team.type === 'africain' && isSupervision(selectedOp);
    const customCat = supervision ? 'MO' : document.getElementById('op-cat-select').value;
    const selectedSource = document.getElementById('op-source-select').value;
    const source = stableAllocationSource(appData, team, selectedSource);
    if (!ALL_OPS.includes(selectedOp) && !appData.customOps.includes(selectedOp)) appData.customOps.push(selectedOp);

    const edited = team.ops[currentAllocationIndex];
    if (edited) {
        Object.assign(edited, { count, source, customCat });
        if (edited.guardMode === 'mixed' && edited.guardCount !== null) {
            edited.guardCount = Math.min(edited.guardCount, count);
        }
    } else {
        const existing = team.ops.find(op => op.name === selectedOp && (supervision || op.customCat === customCat)
            && stableAllocationSource(appData, team, op.source) === source);
        if (existing) {
            existing.count += count;
            existing.source = source;
        }
        else team.ops.push({ name: selectedOp, count, source, customCat });
    }
    closeOpModal();
    renderTeams(currentModalMode);
    saveAndCalc();
}

function calculateStats(render = true) {
    const stats = summarizeDraft(appData);
    if (!render) return stats;
    renderProductionInputs();
    const { full: s, africanTeams: africainTeamsList, transportList, sansTransList,
        rendement: rendementData, globalRecolteWorkers, hasDomainTeams, guardsPending } = stats;
    const recTeamsMaroc = stats.harvest.maroc;
    const recTeamsAfricain = stats.harvest.africain;
    const harvestTotals = teams => teams.reduce((totals, team) => ({
        rec: totals.rec + team.rec, deg: totals.deg + team.deg, enc: totals.enc + team.cap
    }), { rec: 0, deg: 0, enc: 0 });
    const recStats = { mar: harvestTotals(recTeamsMaroc), afr: harvestTotals(recTeamsAfricain) };
    const africainSum = africainTeamsList.reduce((sum, team) => sum + team.count, 0);
    const transTotal = { count: transportList.length, ppl: transportList.reduce((sum, row) => sum + row.count, 0) };

    const safeText = (id, text) => { document.getElementById(id).textContent = text; };
    const safeHTML = (id, html) => { document.getElementById(id).innerHTML = html; };

    const regularTeamTitle = hasDomainTeams ? 'Équipes du domaine' : 'Équipes marocaines';
    safeText('main-team-group-label', regularTeamTitle);
    safeText('s-m-mo', s.m_mo); safeText('s-m-ff', s.m_ff); safeText('s-m-pf', s.m_pf); safeText('s-m-gard', s.m_gard); safeText('s-m-total', s.m_mo + s.m_ff + s.m_pf + s.m_gard + (s.pending || 0));
    safeText('s-pending', s.pending || 0);
    document.getElementById('s-pending').hidden = document.getElementById('s-pending-label').hidden = !s.pending;
    safeText('s-a-enc', s.a_enc); safeText('s-a-mo', s.a_mo); safeText('s-a-total', s.a_enc + s.a_mo);
    safeText('s-grand-total', s.m_mo + s.m_ff + s.m_pf + s.m_gard + (s.pending || 0) + s.a_enc + s.a_mo);

    document.querySelectorAll('#main-ops-list').forEach(mainOpsContainer => {
        mainOpsContainer.innerHTML = '';
        let totalGlobal = 0;
        const rows = operationReportRows(stats);
        if(!rows.length) mainOpsContainer.innerHTML = '<div style="text-align:center;color:#888">Aucune opération</div>';
        else {
            for(const [key, val] of rows) { totalGlobal += val; let div = document.createElement('div'); div.innerHTML = `<span>${escapeHTML(key)}</span> <b>${val}</b>`; mainOpsContainer.appendChild(div); }
            mainOpsContainer.innerHTML += `<div style="border-top:2px dashed var(--text-light); margin-top:8px; padding-top:5px; text-align:right; font-weight:900; font-size:1.1em; color:var(--primary);">TOTAL GLOBAL : ${totalGlobal}</div>`;
        }
    });

    document.querySelectorAll('#africain-summary-list').forEach(afList => {
        afList.innerHTML = '';
        if(africainTeamsList.length === 0) afList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune équipe subsaharienne</li>';
        else afList.innerHTML = africainTeamsList.map(t => `<li class="hd-sum-item"><span>${escapeHTML(t.name)}</span><span class="hd-sum-data">${t.count} prs</span></li>`).join('');
    });
    safeText('africain-sum-total', africainSum + ' prs');

    const presentPeople = appData.localPeople.filter(person => person.present);
    const residenceRows = presentPeople.map(person => ({ ...person, mode: person.group }));
    const residents = residenceRows.filter(person => person.mode === 'secteur');
    const personLine = person => `<li class="hd-sum-item"><span>${escapeHTML(person.name)}${person.origin ? `<small class="muted op-origin">Venu de ${escapeHTML(person.origin)}</small>` : ''}</span><span>${escapeHTML(person.role || person.count || '')}</span></li>`;
    safeHTML('residents-summary-list', residents.map(personLine).join('') || '<li class="muted">Aucune présence cochée</li>');
    safeHTML('sans-transport-list', Object.entries(noVehicleLabels).map(([mode, label]) => {
        const rows = [...residenceRows, ...sansTransList].filter(person => person.mode === mode);
        if (mode === 'autonome' && !rows.length) return '';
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
    const unresolved = unassignedWorkforce(appData);
    safeText('origin-review-count', unresolved);
    safeText('origin-review-label', unresolved === 1 ? 'personne avec origine à préciser' : 'personnes avec origine à préciser');
    document.getElementById('origin-review').hidden = !unresolved;
    safeText('transport-card-total', `${transTotal.count} transport${transTotal.count === 1 ? '' : 's'} · ${transTotal.ppl} prs`);

    document.querySelectorAll('#rec-summary-list').forEach(recList => {
        recList.innerHTML = '';
        if(recTeamsAfricain.length === 0 && recTeamsMaroc.length === 0) { recList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune équipe de récolte</li>'; }
        else {
            if(recTeamsAfricain.length > 0) { recList.innerHTML += `<div class="hd-sum-group-title">Équipes subsahariennes</div>`; recTeamsAfricain.forEach(t => { recList.innerHTML += `<li class="hd-sum-item"><span>ÉQ : ${escapeHTML(t.name)}</span> <span class="hd-sum-data">CAP:${t.cap} | RÉC:${t.rec} | DÉG:${t.deg}</span></li>`; }); }
            if(recTeamsMaroc.length > 0) { recList.innerHTML += `<div class="hd-sum-group-title">${regularTeamTitle}</div>`; recTeamsMaroc.forEach(t => { recList.innerHTML += `<li class="hd-sum-item"><span>ÉQ : ${escapeHTML(t.name)}</span> <span class="hd-sum-data">CAP:${t.cap} | RÉC:${t.rec} | DÉG:${t.deg}</span></li>`; }); }
        }
    });
    safeHTML('rec-card-footer', `<div style="width:100%; border-bottom:1px dashed var(--text-muted); margin-bottom:5px; padding-bottom:5px; font-size:0.9em; font-weight:600;"><strong>${regularTeamTitle}</strong><br>Encadrement : ${recStats.mar.enc} | Récolte : ${recStats.mar.rec} | Dégagement : ${recStats.mar.deg}</div><div style="width:100%; font-size:0.9em; font-weight:600;"><strong>Équipes subsahariennes</strong><br>Encadrement : ${recStats.afr.enc} | Récolte : ${recStats.afr.rec} | Dégagement : ${recStats.afr.deg}</div>`);
    safeHTML('rec-total-bar', `TOTAL GLOBAL :<br>Encadrement : ${recStats.mar.enc + recStats.afr.enc} | Récolte : ${recStats.mar.rec + recStats.afr.rec} | Dégagement : ${recStats.mar.deg + recStats.afr.deg}`);

    const activeSerresCount = Object.keys(rendementData).length;
    document.querySelectorAll('#rendement-list').forEach(rendList => {
        rendList.innerHTML = '';
        const serres = Object.keys(rendementData).sort();
        if(serres.length === 0) rendList.innerHTML = '<li style="text-align:center; color:var(--text-muted);">Aucune donnée</li>';
        else { serres.forEach(s => { let ppl = rendementData[s].people; let kgs = appData.productionData[s] || 0; let avg = ppl > 0 ? (kgs / ppl).toFixed(2) : 0; rendList.innerHTML += `<li class="hd-sum-item"><span>${escapeHTML(s)} (${ppl} prs)</span> <span class="hd-sum-data">${kgs} kg | <b>${avg}</b> kg/prs</span></li>`; }); }
    });
    let avgPerSerre = activeSerresCount > 0 ? (appData.globalProduction / activeSerresCount).toFixed(2) : 0;
    let globalAvg = globalRecolteWorkers > 0 ? (appData.globalProduction / globalRecolteWorkers).toFixed(2) : 0;
    safeText('rend-global-avg', globalAvg + ' kg/prs');
    safeText('rend-serre-avg', avgPerSerre + ' kg / serre');
    safeText('rend-global-total', 'Production totale · ' + appData.globalProduction + ' kg');

    const { mo: h_mo, enc: h_enc, count: activeHdTeamsCount } = stats.half;
    const hd_stats = stats.halfDetails;
    const hdCardListHtml = stats.halfRows.map(team =>
        `<li class="hd-sum-item"><span>${escapeHTML(team.displayTime)} | ${escapeHTML(team.name)}</span><span class="hd-sum-data">${team.count} Prs</span></li>`
    ).join('');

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

    renderExtraInfoSummary();
    renderCardAbsences(stats);
    renderDashboard({
        maroc: s.m_mo + s.m_ff + s.m_pf + s.m_gard + (s.pending || 0),
        africain: s.a_enc + s.a_mo,
        harvest: globalRecolteWorkers,
        production: appData.globalProduction,
        yieldPerPerson: globalAvg,
        includeHalfDay: appData.includeHalfDayInRecap
    });
    return stats;
}

function calcDuration(start, end) { if(!start || !end) return null; const [h1,m1] = start.split(':').map(Number); const [h2,m2] = end.split(':').map(Number); let diff = (h2 + m2/60) - (h1 + m1/60); if(diff < 0) diff += 24; return diff.toFixed(1) + 'h'; }
function openDomainImport() {
    document.getElementById('replace-import-label').hidden = !appData.teams.some(team => team.importDomain);
    document.getElementById('replace-import').checked = false;
    document.getElementById('domainImportModal').showModal();
}

function chooseDomainFile() {
    document.getElementById('domainImportModal').close();
    if (!document.getElementById('view-main').classList.contains('active')) switchView('main');
    selectWorkPanel('teams');
    clearOriginReview();
    if (window.PointageAndroid?.openCatalog) window.PointageAndroid.openCatalog();
    else document.getElementById('domain-file').click();
}

for (const name of ['updateCopyright', 'updateGlobalProduction', 'toggleHalfDayRecap', 'saveHeaderInfo',
    'saveTeamDetails', 'updateProductionData', 'updateIndividualInput', 'updateEmbauche', 'confirmMovement',
    'removeMovement', 'confirmAddTeam', 'removeTeam', 'removeOp', 'updateTeamTime',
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
