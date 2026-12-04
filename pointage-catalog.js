const residenceLabels = { secteur: 'Secteur', douar: 'Douar' };
const teamNameLabels = { team: 'Nom de l’équipe', driver: 'Nom du chauffeur', caporal: 'Nom du caporal' };
const catalogKey = 'pointage-catalog-v1';

function countPeople(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

function nameKey(value) {
    return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

function vehicleLabel(vehicle) {
    return [vehicle.name, vehicle.matricule].filter(Boolean).join(' · ') || vehicle.vehicleType || 'Transport';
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
            <div><strong>${escapeHTML(vehicleLabel(vehicle))}</strong><small>${[vehicle.vehicleType, vehicle.depart].filter(Boolean).map(escapeHTML).join(' · ')}</small></div>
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
    const byId = new Map(draft.transports.map(vehicle => [vehicle.id, vehicle]));
    function addVehicle(vehicle, count, key) {
        const mat = formatTransportMatricule(vehicle.matricule);
        const groupKey = mat || key;
        const row = vehicles.get(groupKey) || { name: vehicle.name, mat, dep: vehicle.depart, type: vehicle.vehicleType, count: 0 };
        row.count += count;
        vehicles.set(groupKey, row);
        return row;
    }

    // Catalogue entries supply the vehicle metadata when an older team also specifies its plate.
    for (const vehicle of draft.transports) addVehicle(vehicle, 0, vehicle.id);

    for (const team of teams) {
        for (const op of team.ops || []) {
            const count = countPeople(op.count);
            if (!count) continue;
            const source = op.source || '';
            if (source.startsWith('vehicle:')) {
                const vehicle = byId.get(source.slice(8));
                if (vehicle) addVehicle(vehicle, count, vehicle.id);
                continue;
            }
            const owner = source.startsWith('team:') ? teams.find(entry => entry.id === source.slice(5))
                : source ? teams.find(entry => entry.name === source) : team;
            if (!owner || owner.showInTransport === false) continue;
            teamCounts[owner.name] = (teamCounts[owner.name] || 0) + count;
            if (Object.hasOwn(residenceLabels, owner.transportMode)) {
                const row = residences.get(owner) || { name: owner.name, mode: owner.transportMode, count: 0 };
                row.count += count;
                residences.set(owner, row);
                continue;
            }
            const linked = byId.get(owner.transportId);
            if (linked) addVehicle(linked, count, linked.id);
            else if (!owner.nameKind || owner.nameKind === 'driver' || owner.matricule || owner.depart || owner.vehicleType) {
                addVehicle(owner, count, owner.id || owner.name);
            }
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
        group: string(entry?.group), origin: string(entry?.origin), present: false
    }));
    if (transports.some(vehicle => !vehicle.name && !vehicle.matricule)
        || localPeople.some(person => !person.name || !Object.hasOwn(residenceLabels, person.group))) {
        throw new Error('Une fiche de transport ou de personne est incomplète.');
    }
    return {
        societe: string(data.societe), domaine: string(data.domaine),
        transports, localPeople,
        operations: Array.isArray(data.operations) ? data.operations.map(string).filter(Boolean) : []
    };
}

function readDomainSnapshot(html) {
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
    const localPeople = [];
    for (const cell of sourceRows) {
        const row = cell.parentElement;
        const roleCell = row.cells[3];
        const marker = label(roleCell?.querySelector('span')).toLocaleLowerCase('fr');
        if (!Object.hasOwn(residenceLabels, marker)) continue;
        const affiliation = label(row.cells[5]);
        localPeople.push({
            name: clean([...cell.childNodes].map(node => node.textContent).join(' ')),
            role: clean([...roleCell.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent).join(' ')).replace(/Stationaire/i, 'Stationnaire').replace(/\(FF\)/i, '· Faux fixe'),
            group: marker, origin: /^Q\d/i.test(affiliation) && affiliation !== domaine ? affiliation : ''
        });
    }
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
    const operations = [...content.querySelectorAll('#tabtache tr')].slice(1)
        .filter(row => row.cells.length > 1)
        .map(row => label(row.cells[0])).filter(name => name && !name.startsWith('Total'))
        .map(name => corrections[name] || name);
    const societe = content.textContent.includes('Présents Qualiprim') ? 'Qualiprim' : '';
    return { format: catalogKey, societe, domaine, transports, localPeople, operations };
}

function parseDomainFile(bytes) {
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
        return readDomainSnapshot(new TextDecoder().decode(entries[0]));
    }
    const text = new TextDecoder().decode(bytes).trimStart();
    return text.startsWith('<') ? readDomainSnapshot(text) : JSON.parse(text);
}

function importDomainFile(bytes) {
    const output = document.getElementById('catalog-feedback');
    try {
        if (!ensureWorkingDay(false)) throw new Error('La saisie locale est indisponible.');
        const catalog = validatedCatalog(parseDomainFile(bytes));
        const registeredPlates = new Set(appData.transports.map(vehicle => formatTransportMatricule(vehicle.matricule) || nameKey(vehicle.name)));
        const registeredPeople = new Set(appData.localPeople.map(person => nameKey(person.name)));
        const unique = (rows, keys, keyOf) => rows.filter(row => {
            const key = keyOf(row);
            if (keys.has(key)) return false;
            keys.add(key);
            return true;
        });
        const transports = unique(catalog.transports, registeredPlates, vehicle => vehicle.matricule || nameKey(vehicle.name));
        const people = unique(catalog.localPeople, registeredPeople, person => nameKey(person.name));
        const operations = unique(catalog.operations, new Set([...ALL_OPS, ...appData.customOps].map(nameKey)), nameKey);
        const header = appData.headerInfo;
        const previousDomain = reportDomain(header);
        const conflictingDomain = previousDomain && catalog.domaine && previousDomain !== catalog.domaine;
        const next = {
            ...appData,
            headerInfo: { ...header, societe: header.societe || catalog.societe, domaine: header.domaine || catalog.domaine },
            transports: [...appData.transports, ...transports],
            localPeople: [...appData.localPeople, ...people],
            customOps: [...appData.customOps, ...operations]
        };
        if (!writeTransaction({ [STORAGE.draft]: JSON.stringify(next) })) throw new Error('L’import n’a pas pu être enregistré.');
        appData = next;
        unsavedChanges = false;
        savedStatus();
        refreshDraftView();
        calculateStats();
        output.textContent = `${transports.length} transport(s), ${people.length} personne(s) et ${operations.length} opération(s) ajoutés.`
            + (conflictingDomain ? ` Vérifiez le code de la ferme dans Entreprise (actuellement ${previousDomain}).` : '');
    } catch (error) {
        output.textContent = error instanceof SyntaxError ? 'Fichier de domaine illisible.' : error.message;
    }
}
