const residenceLabels = { secteur: 'Secteur', douar: 'Douar' };
const teamGroupLabels = { maroc: 'Équipe marocaine', africain: 'Équipe subsaharienne', domaine: 'Équipe du domaine' };
const noVehicleLabels = { ...residenceLabels, autonome: 'Sans transport' };
const teamNameLabels = {
    team: 'Nom de l’équipe', chef: 'Nom du chef d’équipe', driver: 'Nom du chauffeur',
    vehicle: 'Nom du transport', caporal: 'Nom du caporal'
};
const operationCategories = { MO: 'Main-d’œuvre', FF: 'Faux fixe (FF)', PF: 'Poste fixe (PF)', pending: 'À classer' };
const teamOriginLabels = { transport: 'Transport', ...noVehicleLabels, unknown: 'Transport à préciser' };
const catalogKey = 'pointage-catalog-v1';
const SUPERVISION_OP = 'Encadrement';

function countPeople(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

function nameKey(value) {
    return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

function vehicleLabel(vehicle) {
    return [vehicle.name || vehicle.depart, vehicle.matricule].filter(Boolean).join(' · ') || vehicle.vehicleType || 'Transport';
}

function vehicleOptions(value) {
    return '<option value="">À renseigner</option>' + appData.transports.map(vehicle =>
        `<option value="${escapeHTML(vehicle.id)}" ${value === vehicle.id ? 'selected' : ''}>${escapeHTML(vehicleLabel(vehicle))}</option>`
    ).join('');
}

function getTeamDefaultTransport(kind, name, selected) {
    if (selected || kind !== 'driver') return selected;
    const existing = appData.transports.find(vehicle => nameKey(vehicle.name) === nameKey(name));
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    appData.transports.push({ id, name, matricule: '', vehicleType: '', depart: '' });
    return id;
}

function refreshCatalog() {
    const transports = document.getElementById('registered-transports');
    transports.innerHTML = appData.transports.map((vehicle, index) => `
        <div class="catalog-row">
            <strong>${escapeHTML(vehicleLabel(vehicle))}</strong>
            <input type="number" inputmode="numeric" min="0" step="1" placeholder="Auto" aria-label="Effectif · ${escapeHTML(vehicleLabel(vehicle))}" value="${escapeHTML(vehicle.count ?? '')}" onchange="setVehicleCount(${index}, this)">
            <button type="button" class="icon-button" aria-label="Modifier le transport" onclick="openCatalogEditor('transport', ${index})">✎</button>
        </div>`).join('') || '<p class="muted">Aucun transport enregistré.</p>';

    const people = document.getElementById('local-people-list');
    people.innerHTML = appData.localPeople.map((person, index) => `
        <div class="catalog-row person-row">
            <label><input type="checkbox" ${person.present ? 'checked' : ''} onchange="setPersonPresent(${index}, this.checked)">
                <span><strong>${escapeHTML(person.name)}</strong><small>${[residenceLabels[person.group], person.role, person.origin && 'Venu de ' + person.origin].filter(Boolean).map(escapeHTML).join(' · ')}</small></span>
            </label>
            <button type="button" class="icon-button" aria-label="Modifier la personne" onclick="openCatalogEditor('person', ${index})">✎</button>
        </div>`).join('') || '<p class="muted">Aucune personne enregistrée.</p>';
}

function setVehicleCount(index, field) {
    if (!field.reportValidity()) return;
    appData.transports[index].count = field.value === '' ? null : countPeople(field.value);
    saveAndCalc();
}

function setPersonPresent(index, present) {
    appData.localPeople[index].present = present;
    saveAndCalc();
}

function openCatalogEditor(type, index = -1) {
    const dialog = document.getElementById(type === 'transport' ? 'transportEditor' : 'personEditor');
    const form = dialog.querySelector('form');
    const entries = type === 'transport' ? appData.transports : appData.localPeople;
    form.reset();
    form.dataset.index = index;
    form.querySelector('[data-remove]').hidden = index < 0;
    const entry = entries[index] || {};
    for (const field of form.querySelectorAll('[name]')) {
        if (Object.hasOwn(entry, field.name)) field.value = entry[field.name];
    }
    dialog.showModal();
}

function saveCatalogEntry(type, form) {
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    const index = Number(form.dataset.index);
    const entries = type === 'transport' ? appData.transports : appData.localPeople;
    const previous = entries[index];
    if (type === 'transport') {
        values.matricule = formatTransportMatricule(values.matricule);
        if (!values.name && !values.matricule && !values.vehicleType && !values.depart) return;
        if (values.matricule && entries.some((entry, i) => i !== index &&
            formatTransportMatricule(entry.matricule) === values.matricule)) {
            alert('Ce matricule est déjà enregistré.');
            return;
        }
    } else {
        if (!values.name) return;
        if (entries.some((entry, i) => i !== index && nameKey(entry.name) === nameKey(values.name))) {
            alert('Cette personne est déjà enregistrée.');
            return;
        }
    }
    const entry = { id: crypto.randomUUID(), ...previous, ...values };
    if (index < 0) entries.push(entry);
    else entries[index] = entry;
    form.closest('dialog').close();
    refreshCatalog();
    renderTeams('full');
    renderTeams('half');
    saveAndCalc();
}

function removeCatalogEntry(type, form) {
    const index = Number(form.dataset.index);
    const entries = type === 'transport' ? appData.transports : appData.localPeople;
    const entry = entries[index];
    if (!entry) return;
    if (type === 'transport' && [...appData.teams, ...appData.halfTeams].some(team =>
        team.transportId === entry.id || team.ops.some(op => op.source === 'vehicle:' + entry.id))) {
        alert('Ce transport est lié à une équipe ou à une opération.');
        return;
    }
    if (!confirm('Supprimer cette fiche de la liste ?')) return;
    entries.splice(index, 1);
    form.closest('dialog').close();
    refreshCatalog();
    saveAndCalc();
}

function collectTransports(draft, teams) {
    const vehicles = new Map();
    const residences = new Map();
    const teamCounts = Object.create(null);
    function addVehicle(vehicle, count, key) {
        const mat = formatTransportMatricule(vehicle.matricule);
        const groupKey = mat || key;
        const row = vehicles.get(groupKey) || { name: vehicle.name, mat, dep: vehicle.depart, type: vehicle.vehicleType, count: 0 };
        row.count += count;
        vehicles.set(groupKey, row);
        return row;
    }

    function addResidence(team, mode, count) {
        const key = JSON.stringify([team.id || team.name, mode]);
        const row = residences.get(key) || { name: team.name, mode, count: 0 };
        row.count += count;
        residences.set(key, row);
    }

    const knownTeams = draft.teams ? [...draft.teams, ...draft.halfTeams] : teams;

    // Catalogue entries supply the vehicle metadata when an older team also specifies its plate.
    for (const vehicle of draft.transports) addVehicle(vehicle, 0, vehicle.id);

    for (const team of teams) {
        for (const op of team.ops || []) {
            const count = countPeople(op.count);
            if (!count) continue;
            const source = op.source || '';
            const allocation = resolveAllocation(draft, team, source, knownTeams);
            const owner = allocation.owner;
            const explicit = source.startsWith('residence:') || source.startsWith('vehicle:');
            if (!explicit && owner?.showInTransport === false) continue;
            if (owner && !source.startsWith('residence:')) {
                teamCounts[owner.name] = (teamCounts[owner.name] || 0) + count;
            }
            if (allocation.kind === 'residence') addResidence(owner, allocation.mode, count);
            else if (allocation.kind === 'vehicle') addVehicle(allocation.vehicle, count, allocation.id);
        }
    }
    for (const vehicle of draft.transports) {
        if (vehicle.count != null) addVehicle(vehicle, 0, vehicle.id).count = countPeople(vehicle.count);
    }
    return {
        vehicles: [...vehicles.values()].filter(row => row.count > 0),
        residences: [...residences.values()],
        teamCounts
    };
}

function validatedCatalog(data) {
    const string = value => typeof value === 'string' ? value.trim().slice(0, 160) : '';
    if (!data || data.format !== catalogKey || !Array.isArray(data.transports) || !Array.isArray(data.localPeople)) {
        throw new Error('Format du fichier de domaine invalide.');
    }
    const transports = data.transports.map(entry => ({
        id: crypto.randomUUID(), name: string(entry?.name),
        matricule: formatTransportMatricule(string(entry?.matricule)),
        vehicleType: string(entry?.vehicleType), depart: string(entry?.depart)
    }));
    const localPeople = data.localPeople.map(entry => ({
        id: crypto.randomUUID(), name: string(entry?.name), role: string(entry?.role),
        group: string(entry?.group), origin: string(entry?.origin), present: entry?.present === true
    }));
    if (transports.some(vehicle => !vehicle.name && !vehicle.matricule)
        || localPeople.some(person => !person.name || !Object.hasOwn(residenceLabels, person.group))) {
        throw new Error('Une fiche de transport ou de personne est incomplète.');
    }
    const teams = Array.isArray(data.teams) ? data.teams.map(team => ({
        key: string(team?.key), name: string(team?.name), nameKind: string(team?.nameKind),
        transportMode: string(team?.transportMode), plate: formatTransportMatricule(string(team?.plate)),
        caporals: string(team?.caporals), chiefs: string(team?.chiefs),
        unassignedNames: Array.isArray(team?.unassignedNames) ? team.unassignedNames.map(string).filter(Boolean) : [],
        ops: Array.isArray(team?.ops) ? team.ops.map(op => ({
            name: string(op?.name), category: string(op?.category), origin: string(op?.origin),
            names: Array.isArray(op?.names) ? [...new Set(op.names.map(string).filter(Boolean))] : [],
            count: countPeople(op?.count), guardCount: countPeople(op?.guardCount),
            guardMode: ['all', 'none', 'mixed'].includes(op?.guardMode) ? op.guardMode : ''
        })) : []
    })) : [];
    if (teams.some(team => !team.name || !team.key
        || !Object.hasOwn(teamNameLabels, team.nameKind) || !Object.hasOwn(teamOriginLabels, team.transportMode)
        || team.ops.some(op => !op.name || !Object.hasOwn(operationCategories, op.category)))) {
        throw new Error('Une équipe ou une opération du relevé est incomplète.');
    }
    const sourceFixed = Number.isSafeInteger(data.sourceFixed) && data.sourceFixed >= 0 ? data.sourceFixed : null;
    return {
        societe: string(data.societe), domaine: string(data.domaine), sourceFixed,
        date: validDate(data.date) ? data.date : '',
        layout: data.layout === 'vehicle' ? 'vehicle' : 'chef',
        attendance: data.attendance,
        transports, localPeople, teams, missingOperation: countPeople(data.missingOperation),
        operations: Array.isArray(data.operations) ? data.operations.map(string).filter(Boolean) : []
    };
}

function readDomainSnapshot(html, layout) {
    // A template parses saved markup without running its forms, scripts or resources.
    const template = document.createElement('template');
    template.innerHTML = html;
    const content = template.content;
    const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
    const label = element => clean(element?.textContent);
    const sourceRows = [...content.querySelectorAll('td[id="np"]')];
    const domains = new Set(sourceRows.map(cell => label(cell.parentElement.cells[6])).filter(Boolean));
    const transportTable = [...content.querySelectorAll('table')].find(table =>
        label(table.rows[0]?.cells[0]) === 'Destination' && label(table.rows[0]?.cells[2]) === 'Résidence / transport');
    if (!transportTable || !sourceRows.length || domains.size !== 1 || !/^Q\d{1,3}[A-Z]?$/i.test([...domains][0])) {
        throw new Error('Ce fichier ne contient pas le relevé de pointage attendu.');
    }
    const domaine = [...domains][0];
    const transports = [...transportTable.rows].slice(1).filter(row => label(row.cells[1]) && label(row.cells[2]))
        .map(row => {
            const vehicleType = label(row.cells[1]).replace(/Camionette/i, 'Camionnette').replace(/Mini bus/i, 'Minibus');
            const depart = label(row.cells[0]);
            return { name: '', vehicleType, matricule: label(row.cells[2]), depart };
        });
    const availablePlates = new Map(transports.map(vehicle => [formatTransportMatricule(vehicle.matricule), vehicle]));
    const people = sourceRows.map(cell => {
        const row = cell.parentElement;
        const roleCell = row.cells[3];
        const marker = label(roleCell?.querySelector('span'));
        const markerKey = nameKey(marker);
        const residence = ['n.a.', 'n/a', 'sans transport'].includes(markerKey) ? 'autonome' : markerKey;
        const plate = formatTransportMatricule(marker);
        const affiliation = label(row.cells[5]);
        const role = clean([...roleCell.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent).join(' '));
        const category = role.match(/\(\s*(FF|PF)\s*\)/i)?.[1].toUpperCase() || 'MO';
        const tasks = [...(row.querySelector('td[id="tch"]')?.childNodes || [])]
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => clean(node.textContent)).filter(text => /^[-–—]\s*/.test(text))
            .map(text => text.replace(/^[-–—]\s*/, '')).filter(Boolean);
        return {
            key: label(row.cells[2]?.querySelector('b')), chef: label(row.cells[1]), affiliation,
            name: clean([...cell.childNodes].map(node => node.textContent).join(' ')),
            role: role.replace(/Stationaire/i, 'Stationnaire').replace(/\(\s*(FF|PF)\s*\)/i,
                (_, code) => '· ' + operationCategories[code.toUpperCase()].split(' (')[0]),
            category, tasks, isGuard: /^gardien(?:ne)?\b/i.test(role), isCaporal: /^caporale?\b/i.test(role),
            residence: Object.hasOwn(noVehicleLabels, residence) ? residence : '',
            plate: availablePlates.has(plate) ? plate : '',
            origin: /^Q\d/i.test(affiliation) && affiliation !== domaine ? affiliation : ''
        };
    });
    if (people.some(person => !person.key || !person.name) || new Set(people.map(person => person.key)).size !== people.length) {
        throw new Error('Le relevé contient une personne sans identité ou un matricule répété. Vérifiez le fichier.');
    }
    const localPeople = people.filter(person => Object.hasOwn(residenceLabels, person.residence)).map(person => ({
        name: person.name, role: person.role, group: person.residence, origin: person.origin,
        present: person.tasks.length > 0
    }));
    const corrections = {
        'Activité Tractoriste': 'Activité tractoriste',
        'Charge & décharge produits colis, barquettes... (récolte)': 'Charge et décharge de produits (colis, barquettes…) – Récolte',
        'Charge et décharge livraisons (hors récolte)': 'Charge et décharge des livraisons – Hors récolte',
        'Désehrbage': 'Désherbage',
        'Eclaircissage des fruits': 'Éclaircissage des fruits',
        'Entretien des serres (filets, plastique, fils de fer ...)': 'Entretien des serres (filets, plastique, fils de fer…)',
        'Entretien reseau d irrigation': 'Entretien du réseau d’irrigation',
        'Hygienne': 'Hygiène',
        'Installation ficelle': 'Installation de ficelle',
        'Installation filet couvre-sol noir': 'Installation du filet couvre-sol noir',
        'Installtion des cultures (pots, substrat, têteurs...)': 'Installation des cultures (pots, substrat, tuteurs…)',
        'Irrigation & Fertilisation': 'Irrigation + Fertilisation',
        'Lavage & Chaulage': 'Lavage + Chaulage',
        'Pose des Pots et/ou Gouttières': 'Pose des pots et/ou gouttières',
        'Preparation montage (Arceaux...)': 'Préparation du montage (arceaux…)'
    };
    const summaryRows = [...content.querySelectorAll('#tabtache tr')];
    const populationRow = summaryRows.find(row => nameKey(label(row.cells[0])) === 'total des ouvriers présents');
    const populationTotals = Array.from(populationRow?.cells || []).slice(1).map(cell => label(cell));
    const present = people.filter(person => person.tasks.length);
    if (!populationTotals.length || populationTotals.some(value => !/^\d+$/.test(value))
        || populationTotals.reduce((sum, value) => sum + Number(value), 0) !== present.length) {
        throw new Error('Le nombre de présents indiqué dans le relevé ne correspond pas aux lignes nominatives.');
    }
    const affiliates = Array.from(summaryRows[0].cells).slice(1).map(cell => label(cell));
    const tasksByAffiliation = new Map();
    for (const person of present) for (const task of new Set(person.tasks)) {
        const key = JSON.stringify([task, person.affiliation]);
        tasksByAffiliation.set(key, (tasksByAffiliation.get(key) || 0) + 1);
    }
    for (const row of summaryRows.slice(1)) {
        const task = label(row.cells[0]);
        if (row.cells.length !== affiliates.length + 1 || !task || task.startsWith('Total')) continue;
        for (const [index, affiliate] of affiliates.entries()) {
            const value = label(row.cells[index + 1]);
            const count = value.match(/^(\d+)(?:\s*:|$)/)?.[1];
            if ((!count && value) || Number(count || 0) !== (tasksByAffiliation.get(JSON.stringify([task, affiliate])) || 0)) {
                throw new Error('Le récapitulatif et les lignes nominatives diffèrent pour « ' + task + ' ».');
            }
        }
    }
    const operations = summaryRows.slice(1)
        .filter(row => row.cells.length > 1)
        .map(row => label(row.cells[0])).filter(name => name && !name.startsWith('Total'))
        .map(name => corrections[name] || name);
    const societe = content.textContent.includes('Présents Qualiprim') ? 'Qualiprim' : '';
    const date = content.querySelector('input[name="datepoint"]')?.getAttribute('value') || '';
    if (!validDate(date)) throw new Error('La date du relevé est absente ou invalide.');
    const leaders = new Map(people.map(person => [person.key, person]));
    const groups = new Map();
    const missingOperation = new Set();
    const byTransport = layout === 'vehicle';
    for (const person of people) {
        if (!person.tasks.length) missingOperation.add(person.key);
        const chef = leaders.get(person.chef);
        const kind = !byTransport ? 'chef' : person.plate ? 'vehicle' : person.residence ? 'residence' : 'unknown';
        const id = !byTransport ? person.chef || 'non-renseigné' : person.plate || person.residence || 'transport';
        const groupId = kind + ':' + id;
        let group = groups.get(groupId);
        if (!group) {
            group = { kind, id, chef, people: [] };
            groups.set(groupId, group);
        }
        group.people.push(person);
    }
    const teams = [...groups.values()].map((group, index) => {
        const leader = group.chef;
        const origins = new Set(group.people.map(person => person.plate
            ? 'plate:' + person.plate : person.residence ? 'residence:' + person.residence : 'unknown'));
        const origin = origins.size === 1 ? [...origins][0] : '';
        const plate = origin.startsWith('plate:') ? origin.slice(6) : '';
        const vehicle = availablePlates.get(plate);
        const transportMode = origin.startsWith('residence:') ? origin.slice(10)
            : origin === 'unknown' ? 'unknown' : 'transport';
        const name = group.kind === 'vehicle' ? [vehicle?.depart, plate].filter(Boolean).join(' · ')
            : group.kind === 'residence' ? noVehicleLabels[group.id]
            : group.kind === 'unknown' ? teamOriginLabels.unknown : (leader?.name || 'Équipe du relevé ' + (index + 1));
        const nameKind = group.kind === 'vehicle' ? 'vehicle' : group.kind !== 'chef' ? 'team'
            : leader?.isCaporal ? 'caporal' : 'chef';
        const caporals = [...new Set(group.people.filter(person => person.isCaporal).map(person => person.name))].join(' / ');
        const chiefs = group.kind === 'chef' ? '' : [...new Set(group.people
            .map(person => leaders.get(person.chef)?.name).filter(Boolean))].join(' / ');
        const rows = new Map();
        for (const person of group.people) {
            const personOrigin = person.plate ? 'plate:' + person.plate
                : person.residence ? 'residence:' + person.residence : 'unknown';
            const operationOrigin = origins.size === 1 ? '' : personOrigin;
            // The source tasks above are checked verbatim. In the app an attending
            // caporal belongs to Encadrement once, with their original origin.
            const tasks = person.isCaporal && person.tasks.length ? [SUPERVISION_OP] : person.tasks;
            for (const task of tasks) {
                const name = corrections[task] || task;
                const key = JSON.stringify([name, person.category, operationOrigin]);
                if (!rows.has(key)) rows.set(key, { name, category: person.category, origin: operationOrigin, people: new Map() });
                rows.get(key).people.set(person.key, person);
            }
        }
        const ops = [...rows.values()].map(({ people: assigned, ...op }) => {
            const members = [...assigned.values()];
            const guardCount = isGuardDuty(op.name) ? members.length : members.filter(person => person.isGuard).length;
            const guardMode = !guardCount ? 'none' : guardCount === members.length ? 'all' : 'mixed';
            return { ...op, names: members.map(person => person.name), count: members.length, guardCount, guardMode };
        });
        return { key: group.kind + ':' + nameKey(name), name, nameKind, caporals, chiefs, transportMode, plate, ops,
            unassignedNames: group.people.filter(person => !person.tasks.length).map(person => person.name) };
    });
    const statusTable = [...content.querySelectorAll('table')].find(table =>
        label(table.rows[0]?.cells[0]) === 'Type de pointage' && label(table.rows[0]?.cells[1]) === 'Statut'
        && label(table.rows[0]?.cells[2]) === 'Effectif');
    const fixedRows = [...(statusTable?.rows || [])].filter(row => /^fixe$/i.test(label(row.cells[1])));
    const sourceFixed = fixedRows.length ? fixedRows.reduce((sum, row) => sum + countPeople(label(row.cells[2])), 0) : null;
    const controllers = present.filter(person => person.tasks.some(task => nameKey(task) === 'contrôle fixe du domaine'))
        .map(person => person.name);
    return { format: catalogKey, societe, domaine, date, layout, transports, localPeople, operations, teams, sourceFixed,
        attendance: { total: present.length, controllers, caporals: present.filter(person => person.isCaporal).length },
        missingOperation: missingOperation.size };
}

function parseDomainFile(bytes, layout) {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        let htmlFiles = 0;
        const files = fflate.unzipSync(bytes, { filter(file) {
            if (!/\.html?$/i.test(file.name)) return false;
            if (++htmlFiles > 1 || file.originalSize > 1024 * 1024) {
                throw new Error('Le ZIP doit contenir une seule fiche HTML de moins de 1 Mo.');
            }
            return true;
        } });
        const entries = Object.values(files);
        if (entries.length !== 1) throw new Error('Le ZIP doit contenir une seule fiche HTML de pointage.');
        return readDomainSnapshot(new TextDecoder().decode(entries[0]), layout);
    }
    const text = new TextDecoder().decode(bytes).trimStart();
    if (text.startsWith('<')) return readDomainSnapshot(text, layout);
    const data = JSON.parse(text);
    if (data && typeof data === 'object') delete data.attendance;
    return data;
}

function matchesImportedAttendance(draft, catalog) {
    if (draft.teams.length !== catalog.teams.length) return false;
    if (catalog.attendance.total && !draft.teams.some(team => team.ops.some(op => op.count))) return false;
    const roster = (team, field) => team.ops.flatMap(op => (op[field] || []).map(name => JSON.stringify([op.name, name]))).sort().join('\n');
    const teams = new Map(catalog.teams.map(team => [team.key, team]));
    return draft.teams.every(team => {
        const source = teams.get(team.importKey);
        return source && team.importDomain === catalog.domaine && team.importDate === catalog.date
            && team.importLayout === catalog.layout && roster(source, 'names') === roster(team, 'importedNames');
    });
}

function importDomainFile(bytes) {
    const output = document.getElementById('catalog-feedback');
    try {
        if (storageBlocked) throw new Error('La saisie locale est indisponible.');
        const layout = document.getElementById('domain-import-layout').value;
        const includeCounts = document.getElementById('domain-import-counts').checked;
        const useCategories = document.getElementById('domain-import-categories').checked;
        const catalog = validatedCatalog(parseDomainFile(bytes, layout));
        const matchingTeams = appData.teams.filter(team => team.importDomain && team.importDomain === catalog.domaine);
        const replaceRequested = document.getElementById('replace-import').checked;
        const nextDate = localDate();
        const rebuild = includeCounts && catalog.attendance
            && (replaceRequested || workingDate !== nextDate || !matchesImportedAttendance(appData, catalog));
        const replace = !rebuild && catalog.teams.length > 0 && matchingTeams.length > 0 && replaceRequested;
        const needsReplacement = matchingTeams.some(team => (team.importLayout && team.importLayout !== catalog.layout)
            || (catalog.attendance && catalog.layout === 'vehicle' && team.importKey?.startsWith('chef:')));
        if (!rebuild && !replace && catalog.teams.length && needsReplacement) {
            throw new Error('Pour réorganiser les équipes déjà importées, cochez « Remplacer les équipes » puis choisissez le relevé.');
        }
        const verification = catalog.attendance ? `${catalog.domaine} · ${catalog.date} · ${catalog.attendance.total} présents dans le fichier.`
            + (catalog.attendance.controllers.length ? ` Contrôle fixe du domaine : ${catalog.attendance.controllers.join(', ')}.` : '')
            + (catalog.attendance.caporals ? ` Encadrement · ${catalog.attendance.caporals}.` : '') : '';
        if (rebuild && (hasDailyEntries() || appData.teams.length)
            && !confirm(verification + '\n\nCharger ce relevé et remplacer les équipes et les effectifs de la saisie en cours ? Aucune archive ne sera créée.')) {
            output.textContent = verification + ' Import annulé.';
            return;
        }
        if (replace && !confirm('Remplacer les équipes importées de ' + catalog.domaine + ' par celles du relevé ? Aucune archive ne sera créée.')) return;
        const previousDocuments = appData.vouchers.length || appData.customCards.some(customCardHasValues) || declarationsEntered(appData);
        if ((!rebuild && !replace || previousDocuments && workingDate !== nextDate) && !ensureWorkingDay(false)) throw new Error('La saisie locale est indisponible.');
        const draft = workingDate === nextDate ? appData : clearedDraft(appData);
        const retainedTeams = rebuild ? [] : replace ? draft.teams.filter(team => team.importDomain !== catalog.domaine) : draft.teams;
        const removedTeams = rebuild ? appData.teams : replace ? matchingTeams : [];
        // Resolve references to removed teams against the old draft while it is still intact.
        const preserveOrigins = team => {
            if (!removedTeams.length) return team;
            return { ...team, ops: team.ops.map(op => {
                if (!op.source || !removedTeams.some(old => op.source === 'team:' + old.id || op.source === old.name)) return op;
                const source = stableAllocationSource(appData, team, op.source);
                if (rebuild && source === op.source) return { ...op, source: 'unknown' };
                if (source === op.source) throw new Error('Précisez le transport de ' + team.name + ' avant de remplacer les équipes.');
                return { ...op, source };
            }) };
        };
        const registeredPlates = new Set(draft.transports.map(vehicle => formatTransportMatricule(vehicle.matricule) || nameKey(vehicle.name)));
        const registeredPeople = new Set(draft.localPeople.map(person => nameKey(person.name)));
        const unique = (rows, keys, keyOf) => rows.filter(row => {
            const key = keyOf(row);
            if (keys.has(key)) return false;
            keys.add(key);
            return true;
        });
        const transports = unique(catalog.transports, registeredPlates, vehicle => vehicle.matricule || nameKey(vehicle.name));
        const people = unique(catalog.localPeople, registeredPeople, person => nameKey(person.name))
            .map(person => ({ ...person, present: includeCounts && person.present }));
        const markedPresent = new Set(catalog.localPeople.filter(person => person.present).map(person => nameKey(person.name)));
        const listedPeople = new Set(catalog.localPeople.map(person => nameKey(person.name)));
        const existingPeople = rebuild
            ? draft.localPeople.map(person => ({ ...person, present: markedPresent.has(nameKey(person.name)) }))
            : replace
            ? draft.localPeople.map(person => listedPeople.has(nameKey(person.name))
                ? { ...person, present: includeCounts && markedPresent.has(nameKey(person.name)) } : person)
            : includeCounts && !hasDailyEntries(draft)
            ? draft.localPeople.map(person => markedPresent.has(nameKey(person.name)) ? { ...person, present: true } : person)
            : draft.localPeople;
        const allTransports = [...draft.transports, ...transports].map(vehicle => rebuild ? { ...vehicle, count: null } : vehicle);
        const vehicleByPlate = new Map(allTransports.filter(vehicle => vehicle.matricule)
            .map(vehicle => [formatTransportMatricule(vehicle.matricule), vehicle.id]));
        const existingNames = new Set(retainedTeams.map(team => nameKey(team.name)));
        const existingImportKeys = new Set(retainedTeams.filter(team => team.importDomain === catalog.domaine)
            .map(team => team.importKey).filter(Boolean));
        const newTeams = catalog.teams.filter(team => !existingImportKeys.has(team.key));
        for (const team of newTeams) {
            if (existingNames.has(nameKey(team.name))) throw new Error('Une équipe porte déjà ce nom : ' + team.name + '. Renommez-la avant l’import.');
            existingNames.add(nameKey(team.name));
        }
        const sourceId = source => {
            if (!source.startsWith('plate:')) return source;
            const id = vehicleByPlate.get(source.slice(6));
            return id ? 'vehicle:' + id : 'unknown';
        };
        const templates = new Map(catalog.teams.map(team => [team.key, team]));
        let updated = 0;
        const keptTeams = retainedTeams.map(preserveOrigins).map(team => {
            const template = team.importDomain === catalog.domaine && team.importDate === catalog.date
                && templates.get(team.importKey);
            if (!template) return team;
            const ops = team.ops.map(op => {
                if (op.guardMode || !op.importedNames?.length) return op;
                const match = template.ops.find(candidate => candidate.name === op.name
                    && candidate.category === op.customCat && sourceId(candidate.origin) === (op.source || '')
                    && candidate.names.length === op.importedNames.length
                    && candidate.names.every(name => op.importedNames.includes(name)));
                if (!match?.guardMode) return op;
                updated++;
                const guardCount = match.guardMode !== 'mixed' ? 0
                    : op.count === match.count ? match.guardCount : op.count === 0 ? 0 : null;
                return { ...op, guardMode: match.guardMode, guardCount };
            });
            return { ...team, ops };
        });
        const teams = newTeams.map(team => ({
            id: crypto.randomUUID(), name: team.name, nameKind: team.nameKind, type: 'domaine',
            caporals: team.caporals, chiefs: team.chiefs, unassignedNames: team.unassignedNames, startT: '', endT: '', serre: '', showInTransport: true,
            transportMode: team.transportMode, transportId: vehicleByPlate.get(team.plate) || '',
            importDomain: catalog.domaine, importLayout: catalog.layout, importKey: team.key, importDate: catalog.date,
            ops: team.ops.map(op => ({
                name: op.name, count: includeCounts ? op.count : 0, customCat: !useCategories && ['FF', 'PF'].includes(op.category) ? 'pending' : op.category,
                source: sourceId(op.origin), importedNames: op.names,
                ...(op.guardMode ? { guardMode: op.guardMode, guardCount: includeCounts ? op.guardCount : 0 } : {})
            }))
        }));
        const operations = unique(catalog.operations, new Set([...ALL_OPS, ...appData.customOps].map(nameKey)), nameKey);
        const header = appData.headerInfo;
        const previousDomain = reportDomain(header);
        const conflictingDomain = previousDomain && catalog.domaine && previousDomain !== catalog.domaine;
        const hasSourceCounts = includeCounts && teams.some(team => team.ops.some(op => op.count))
            || updated > 0 && keptTeams.some(team =>
                team.importDomain === catalog.domaine && team.importDate === catalog.date && team.ops.some(op => op.count));
        const next = {
            ...draft,
            confirmedEmptyCards: rebuild ? [] : draft.confirmedEmptyCards,
            sourceWorkforce: useCategories && catalog.sourceFixed !== null && hasSourceCounts
                ? { date: catalog.date, fixed: catalog.sourceFixed } : rebuild || replace ? null : draft.sourceWorkforce,
            headerInfo: { ...header, societe: header.societe || catalog.societe, domaine: rebuild ? catalog.domaine : header.domaine || catalog.domaine },
            teams: [...keptTeams, ...teams],
            halfTeams: (rebuild ? clearedDraft(draft).halfTeams : draft.halfTeams).map(preserveOrigins),
            inputs: rebuild ? {} : draft.inputs,
            transports: allTransports,
            localPeople: [...existingPeople, ...people],
            customOps: [...appData.customOps, ...operations]
        };
        clearObsoleteCardAbsences(next);
        const changes = { [STORAGE.draft]: JSON.stringify(next), [STORAGE.active]: nextDate, [STORAGE.closed]: null };
        if (!writeTransaction(changes)) {
            throw new Error('L’import n’a pas pu être enregistré.');
        }
        appData = next;
        workingDate = nextDate;
        unsavedChanges = false;
        savedStatus();
        refreshDraftView();
        calculateStats();
        const operationRows = teams.flatMap(team => team.ops);
        const effectif = operationRows.reduce((sum, op) => sum + op.count, 0);
        output.textContent = (verification ? verification + ' ' : '') + (teams.length ? `${teams.length} équipes prêtes${effectif && !verification ? ' · ' + effectif + ' personnes' : ''}.`
            : updated ? 'Fonctions actualisées.' : 'Équipes déjà présentes.')
            + (catalog.missingOperation ? ' Sans opération dans le relevé : ' + catalog.missingOperation + '.' : '')
            + (conflictingDomain && !rebuild ? ` Ferme affichée : ${previousDomain}.` : '');

    } catch (error) {
        output.textContent = error instanceof SyntaxError ? 'Fichier de domaine illisible.' : error.message;
    }
}
