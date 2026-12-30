const atlasTitles = {
    effectif: 'Effectif du jour',
    repartition: 'Répartition des équipes',
    'ouvriers-secteurs': 'Ouvriers des secteurs',
    'sans-transport': 'Sans transport',
    transport: 'Transport',
    'embauche-transfert': 'Embauche et transfert',
    recolte: 'Récolte',
    'equipes-africaines': 'Équipes subsahariennes',
    'demi-journee': 'Demi-journée',
    operations: 'Détail par opération',
    rendement: 'Rendement par serre',
    'rapport-journalier': 'Rapport journalier'
};

const atlasEmptyCards = {
    transport: (raw, stats) => atlasTransportRows(raw, stats).length === 0,
    'ouvriers-secteurs': raw => !atlasRoster(raw).some(person => person.group === 'secteur'),
    'sans-transport': (raw, stats) => !atlasRoster(raw).length && !stats.sansTransList?.length,
    'equipes-africaines': (raw, stats) => !stats.africanTeams?.length,
    'demi-journee': (raw, stats) => !stats.halfRows?.length,
    recolte: (raw, stats) => !stats.harvest?.maroc?.length && !stats.harvest?.africain?.length
};

function atlasEmptyStatus(key, raw, stats) {
    if (!Object.hasOwn(atlasEmptyCards, key) || !atlasEmptyCards[key](raw, stats)) return '';
    return raw.confirmedEmptyCards?.includes(key) ? 'R.A.S' : 'À renseigner';
}

const atlasCalendar = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 4h2m4 0h2m-8 3h2m4 0h2"/></svg>';
const atlasPeople = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m0 3a4 4 0 0 1 4 4v2"/></svg>';

function reportDomain(header = {}) {
    const value = String(header.domaine || '').trim();
    const code = value.match(/\b(?:QP?|Qualiprim)\s*(\d{1,3}[A-Z]?)\b/i)?.[1] || value.match(/^\d{1,3}$/)?.[0];
    return code ? 'Q' + code.toUpperCase().padStart(2, '0') : value;
}

function reportIdentity(raw, stats = {}) {
    const header = Object.create(null);
    for (const fields of [stats.header, raw.headerInfo]) {
        for (const [key, text] of Object.entries(fields || {})) {
            if (typeof text === 'string' && text.trim()) header[key] = text.trim();
        }
    }
    const origins = new Set([...(raw.teams || []), ...(raw.halfTeams || [])]
        .map(team => reportDomain({ domaine: team.importDomain })).filter(Boolean));
    const farm = reportDomain(header) || (origins.size === 1 ? [...origins][0] : '');
    const qDomain = /^Q(\d+[A-Z]?)$/i.exec(farm);
    const farmName = header.farmName?.trim() || (qDomain ? 'Qualiprim ' + qDomain[1] : '');
    const controllerCode = header.controllerCode?.trim() || (qDomain ? 'CF' + farm : '');
    const controller = [header.controllerName?.trim(), controllerCode].filter(Boolean).join(' · ');
    const legacy = String(raw.copyrightText || '').trim();
    const signature = [controller, legacy && ![controllerCode, header.controllerName?.trim(), controller].includes(legacy) ? legacy : '']
        .filter(Boolean).join(' · ');
    const company = [...new Set([farmName, header.societe, header.company].map(text => text?.trim())
        .filter(text => text && !(farmName.startsWith('Qualiprim ') && text === 'Qualiprim')))].join(' · ');
    return { farm, farmName, company, signature };
}

function atlasDate(value) {
    const match = String(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return value;
    const [, day, month, year] = match;
    return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString('fr-FR', {
        day: 'numeric', month: 'long', year: 'numeric'
    });
}

function atlasWorkforce(stats) {
    return [
        ['Main-d’œuvre', countPeople(stats.m_mo) + countPeople(stats.a_mo) + countPeople(stats.a_enc)],
        ['Postes fixes', countPeople(stats.m_pf)],
        ['Faux fixes', countPeople(stats.m_ff)],
        ['Gardiens', countPeople(stats.m_gard)],
        ...(stats.pending ? [['À classer', stats.pending]] : [])
    ];
}

function sourceFixedLabel(source) {
    return source?.fixed > 0 ? `Fixe · relevé : ${source.fixed}` : '';
}

function displayWorkforce(stats, source, guardsPending = false) {
    const rows = atlasWorkforce(stats);
    if (guardsPending) {
        rows[0][0] = 'Main-d’œuvre / à classer';
        rows[3][1] = '—';
    }
    if (source?.fixed > 0 && !countPeople(stats.m_pf)) {
        rows[0][0] = 'Main-d’œuvre / à classer';
        rows[1][1] = '—';
    }
    return rows;
}

function atlasTotal(rows, column = 1) {
    return rows.reduce((sum, row) => sum + countPeople(row[column]), 0);
}

function atlasHero(total) {
    return `<div class="hero"><strong>${total}</strong><span class="with-icon">${atlasPeople} prs</span></div>`;
}

function atlasRibbon(values, classes) {
    if (!values.some(Boolean)) return '';
    return `<div class="ribbon" aria-hidden="true">${values.map((value, index) =>
        value > 0 ? `<i class="${classes[index]}" style="flex:${value}"></i>` : '').join('')}</div>`;
}

function atlasPairs(rows, classes = 'pair-list') {
    return `<dl class="${classes}">${rows.map(([name, value, tone]) =>
        `<div${tone ? ` class="${tone}"` : ''}><dt>${escapeHTML(name)}</dt><dd>${escapeHTML(value)}</dd></div>`
    ).join('')}</dl>`;
}

function atlasTable(headers, rows, options = {}) {
    const { classes = 'atlas-data', total, empty = 'Aucune donnée', groups, emptyStatus } = options;
    const renderRows = items => items.map(row => `<tr>${row.map((cell, index) => {
        const value = Array.isArray(cell) ? `${escapeHTML(cell[0])}<small>${escapeHTML(cell[1])}</small>` : escapeHTML(cell || (cell === 0 ? 0 : '—'));
        return `<td${classes === 'transports' && index === 1 ? ' dir="ltr"' : ''}>${value}</td>`;
    }).join('')}</tr>`).join('');
    const head = `<thead><tr>${headers.map(text => `<th scope="col">${escapeHTML(text)}</th>`).join('')}</tr></thead>`;
    if (emptyStatus) {
        const value = `<td class="empty-status">${escapeHTML(emptyStatus)}</td>`;
        const section = total
            ? `<tfoot><tr><th scope="row" colspan="${headers.length - 1}">${escapeHTML(total[0])}</th>${value}</tr></tfoot>`
            : `<tbody><tr><td colspan="${headers.length - 1}"></td>${value}</tr></tbody>`;
        return `<table class="${classes}">${head}${section}</table>`;
    }
    const body = groups ? groups.map(group => `<tbody><tr class="group-label"><th colspan="${headers.length}" scope="rowgroup">${escapeHTML(group.title)}</th></tr>${renderRows(group.rows)}</tbody>`).join('')
        : `<tbody>${rows.length ? renderRows(rows) : `<tr><td colspan="${headers.length}" class="empty">${escapeHTML(empty)}</td></tr>`}</tbody>`;
    const foot = total ? `<tfoot><tr class="subtotal"><th scope="row">${escapeHTML(total[0])}</th>${total.slice(1).map(value => `<td>${escapeHTML(value)}</td>`).join('')}</tr></tfoot>` : '';
    return `<table class="${classes}">${head}${body}${foot}</table>`;
}

function atlasOrigin(person) {
    return person.origin ? `Venu de ${reportDomain({ domaine: person.origin })}` : '';
}

function atlasRoster(raw) {
    const people = Array.isArray(raw.localPeople) ? raw.localPeople.filter(person => person?.present) : [];
    return people.filter(person => Object.hasOwn(residenceLabels, person.group));
}

function atlasResidence(people, oldRows, emptyStatus) {
    const emptyRow = emptyStatus ? `<li class="empty-status">${escapeHTML(emptyStatus)}</li>` : '<li class="empty">—</li>';
    return `<div class="people-groups">${Object.entries(noVehicleLabels).map(([group, label]) => {
        const rows = people.filter(person => person.group === group).map(person =>
            `<li><strong>${escapeHTML(person.name)}</strong>${person.role ? `<small>${escapeHTML(person.role)}</small>` : ''}${person.origin ? `<small>${escapeHTML(atlasOrigin(person))}</small>` : ''}</li>`);
        const names = new Set(people.filter(person => person.group === group).map(person => nameKey(person.name)));
        for (const row of oldRows.filter(row => row.mode === group && !names.has(nameKey(row.name)))) {
            rows.push(`<li><strong>${escapeHTML(row.name)}</strong><small>${countPeople(row.count)} prs</small></li>`);
        }
        if (group === 'autonome' && !rows.length) return '';
        return `<section class="people-group"><h3>${label}</h3><ul>${rows.join('') || emptyRow}</ul></section>`;
    }).join('')}</div>`;
}

function atlasTransportRows(raw, stats) {
    if (Array.isArray(stats.transportList)) return stats.transportList;
    const previous = new Map();
    const counts = stats.transportCounts || {};
    for (const team of [...(raw.teams || []), ...(raw.includeHalfDayInRecap === false ? [] : raw.halfTeams || [])]) {
        if (!team || team.showInTransport === false || Object.hasOwn(noVehicleLabels, team.transportMode)) continue;
        const count = Object.hasOwn(counts, team.name) ? countPeople(counts[team.name]) : 0;
        if (!count || previous.has(team.name)) continue;
        previous.set(team.name, { ...team, ops: [{ count }] });
    }
    return collectTransports({ transports: [] }, [...previous.values()]).vehicles;
}

function atlasTransports(raw, stats, emptyStatus) {
    const rows = atlasTransportRows(raw, stats).map(row => [row.name, formatTransportMatricule(row.mat), row.dep, countPeople(row.count)]);
    return atlasTable(['Chauffeur', 'Matricule', 'Départ', 'Effectif'], rows,
        { classes: 'transports', empty: 'Aucun transport', total: ['Total', '', '', atlasTotal(rows, 3)], emptyStatus });
}

function atlasMovementAmount(count, unit = 'prs') {
    const number = countPeople(count);
    return number ? `${number} ${unit}` : '';
}

function atlasMovementRows(values, direction) {
    return (Array.isArray(values) ? values : []).map(value => {
        const group = teamMovement(value);
        if (group) {
            const location = direction + ' ' + group.location;
            return [group.team || location, group.team ? location : '', teamMovementAmount(group)];
        }
        if (typeof value !== 'string') return null;
        const label = value.trim().replace(/^(?:transf[ée]r[ée]s?|transferts?|[ée]trangers?)\s*:\s*/i, '');
        if (!label || /^(?:r\.?a\.?s\.?|[-—])$/i.test(label)) return null;
        const parsed = label.match(/^(\d+)\s+(.+?)(?:\s+(?:Du|De|Vers)\s+(.+?))?(?: · (.*))?$/i);
        if (!parsed) return [label, '', ''];
        const [, qty, type, place, team] = parsed;
        const number = countPeople(qty);
        const normalizedUnit = type.toLocaleLowerCase('fr').replace(/(?:\(s\)|\.)$/, '');
        let unit = normalizedUnit;
        if (/^(?:équipes?|éq|eq)$/.test(normalizedUnit)) unit = 'Éq';
        else if (/^(?:ouvriers?|personnes?|prs|pers)$/.test(normalizedUnit)) unit = 'prs';
        else if (/^(?:caporals?|caporaux)$/.test(normalizedUnit)) unit = number > 1 ? 'caporaux' : 'caporal';
        else if (number > 1 && !unit.endsWith('s')) unit += 's';
        const destination = place ? `${direction} ${place}` : '';
        return [team || destination, team ? destination : '', atlasMovementAmount(number, unit)];
    }).filter(Boolean);
}

function atlasMovementGroups(extra) {
    const summary = [['Anciennes équipes', extra.hires?.ancien], ['Nouvelles équipes', extra.hires?.nouveau],
        ['Équipes subsahariennes', extra.hires?.af]];
    const hires = summary.filter(([, value]) => countPeople(value)).map(([label, count]) => [label, '', atlasMovementAmount(count)]);
    for (const entry of Array.isArray(extra.hireEntries) ? extra.hireEntries : []) {
        const isTeam = entry.type === 'ÉQUIPE';
        hires.push([isTeam ? hireTeamLabel(entry) : 'Nouvelles recrues',
            isTeam ? entry.team : entry.team ? `Dans l’équipe ${entry.team}` : '',
            atlasMovementAmount(entry.count)]);
    }
    return [
        ['Embauche', 'hire', hires],
        ['Étrangers', '', atlasMovementRows(extra.strangers, 'De')],
        ['Transféré', 'out', atlasMovementRows(extra.transfers, 'Vers')]
    ];
}

function atlasMovements(extra, emptyAmount = '') {
    return `<div class="movements">${atlasMovementGroups(extra).map(([title, style, rows]) =>
        `<section class="movement ${style}"><h3>${title}</h3><ul>${rows.map(([name, note, value]) =>
            `<li>${name ? `<div><strong>${escapeHTML(name)}</strong>${note ? `<small>${escapeHTML(note)}</small>` : ''}</div>` : ''}<span class="amount">${escapeHTML(value || emptyAmount)}</span></li>`
        ).join('') || (emptyAmount ? `<li><span class="amount">${escapeHTML(emptyAmount)}</span></li>` : '<li class="empty">—</li>')}</ul></section>`).join('')}</div>`;
}

function atlasHalfDay(stats, archive = false, emptyStatus) {
    const half = stats.half || {};
    const details = stats.halfDetails || {};
    const totals = [['Équipes', countPeople(half.count)]];
    if (archive) {
        totals.push(['Main-d’œuvre', countPeople(half.mo)], ['Encadrement', countPeople(half.enc)],
            ['Total effectif', countPeople(half.mo) + countPeople(half.enc)]);
        return atlasPairs(totals);
    }
    totals.push(['Récolte', countPeople(details.rec)], ['Dégagement', countPeople(details.deg)], ['Encadrement', countPeople(details.enc)]);
    const rows = (stats.halfRows || []).map(team => [team.displayTime?.replace(':', ' h '), team.name, team.count]);
    return atlasTable(['Heure', 'Équipe', 'Effectif'], rows, {
        classes: 'atlas-data tri', empty: 'Aucune équipe', total: ['Total', '', atlasTotal(rows, 2)], emptyStatus
    }) + (emptyStatus ? '' : atlasPairs(totals, 'stats-pairs'));
}

function atlasHarvest(stats, emptyStatus) {
    const columns = ['Équipe', 'Encadr.', 'Récolte', 'Dégagem.'];
    const harvest = stats.harvest || {};
    const groups = [[stats.hasDomainTeams ? 'Équipes du domaine' : 'Équipes marocaines', harvest.maroc], ['Équipes subsahariennes', harvest.africain]].map(([title, teams]) => ({
        title, rows: (teams || []).map(team => [team.name, team.cap, team.rec, team.deg])
    })).filter(group => group.rows.length);
    const all = groups.flatMap(group => group.rows);
    for (const group of groups) group.rows.push(['Sous-total', ...[1, 2, 3].map(index => atlasTotal(group.rows, index))]);
    return atlasTable(columns, [], {
        groups: groups.length ? groups : null, empty: 'Aucune équipe de récolte',
        total: ['Total', ...[1, 2, 3].map(index => atlasTotal(all, index))], emptyStatus
    });
}

function atlasYield(raw, stats) {
    const number = value => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(value) || 0);
    const totalWorkers = countPeople(stats.globalRecolteWorkers);
    const production = Number(raw.globalProduction) || 0;
    const greenhouses = Object.entries(stats.rendement || {}).sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true }));
    const rows = greenhouses.map(([greenhouse, info]) => {
        const kilos = Number(raw.productionData?.[greenhouse]) || 0;
        return [greenhouse, info.people, number(kilos) + ' kg', number(info.people ? kilos / info.people : 0)];
    });
    return atlasTable(['Serre', 'Effectif', 'Production', 'kg/prs'], rows) + atlasPairs([
        ['Production totale', number(production) + ' kg'], ['Moyenne globale', number(totalWorkers ? production / totalWorkers : 0) + ' kg/prs'],
        ['Moyenne par serre', number(greenhouses.length ? production / greenhouses.length : 0) + ' kg/serre']
    ], 'stats-pairs yield-totals');
}

function atlasOperations(stats) {
    const rows = operationReportRows(stats);
    return atlasTable(['Opération', 'Effectif'], rows, { total: ['Total des opérations', atlasTotal(rows)] });
}

function buildAtlasCard(key, date, data) {
    const raw = data.raw || {};
    const stats = data.stats || {};
    const emptyStatus = atlasEmptyStatus(key, raw, stats);
    const full = stats.full || {};
    const extra = raw.extraInfo || {};
    const { farm, company, signature } = reportIdentity(raw, stats);
    const workforce = atlasWorkforce(full);
    const total = atlasTotal(workforce);
    const maroc = [
        ['Main-d’œuvre', countPeople(full.m_mo)], ['Postes fixes', countPeople(full.m_pf)],
        ['Faux fixes', countPeople(full.m_ff)], ['Gardiens', countPeople(full.m_gard)],
        ...(full.pending ? [['À classer', full.pending]] : [])
    ];
    const africain = [['Main-d’œuvre', countPeople(full.a_mo)], ['Encadrement', countPeople(full.a_enc)]];
    const people = atlasRoster(raw);
    const firstGroup = displayWorkforce({ ...full, a_mo: 0, a_enc: 0 }, raw.sourceWorkforce, stats.guardsPending);
    const fixedNote = sourceFixedLabel(raw.sourceWorkforce) ? `<p class="source-fixes">${sourceFixedLabel(raw.sourceWorkforce)}</p>` : '';
    const split = withTotals => `<div class="summary-columns">${[[firstGroup, stats.hasDomainTeams ? 'Équipes du domaine' : 'Équipes marocaines'], [africain, 'Équipes subsahariennes']]
        .map(([rows, label]) => `<section><h3>${label}</h3>${atlasPairs(withTotals ? [...rows, ['Total', atlasTotal(rows), 'subtotal']] : rows)}</section>`).join('')}</div>${fixedNote}`;
    const reportSection = (label, body) => `<section><h3>${label}</h3>${body}</section>`;
    const bodies = {
        effectif: () => {
            const tones = ['agri', 'fixed', 'temp', 'guard', 'pending'];
            return atlasHero(total) + atlasRibbon(workforce.map(row => row[1]), tones)
                + atlasPairs(displayWorkforce(full, raw.sourceWorkforce, stats.guardsPending).map(([label, count], index) =>
                    [label, count, tones[index]]), 'counts')
                + fixedNote;
        },
        repartition: () => atlasHero(total) + atlasRibbon([atlasTotal(maroc), atlasTotal(africain)], ['agri', 'africa']) + split(true),
        'ouvriers-secteurs': () => atlasTable(['Nom', 'Fonction'], people.filter(person => person.group === 'secteur')
            .map(person => [[person.name, atlasOrigin(person)], person.role]), { classes: 'roster', emptyStatus }),
        'sans-transport': () => atlasResidence(people, Array.isArray(stats.sansTransList) ? stats.sansTransList : [], emptyStatus),
        transport: () => atlasTransports(raw, stats, emptyStatus),
        'embauche-transfert': () => atlasMovements(extra, 'R.A.S'),
        recolte: () => atlasHarvest(stats, emptyStatus),
        'equipes-africaines': () => {
            const teams = stats.africanTeams || [];
            const rows = teams.map(team => [team.name, countPeople(team.count) + ' prs']);
            const total = teams.reduce((sum, team) => sum + countPeople(team.count), 0);
            return atlasTable(['Équipe', 'Effectif'], rows, { total: ['Total effectif', total + ' prs'], emptyStatus });
        },
        'demi-journee': () => atlasHalfDay(stats, false, emptyStatus),
        operations: () => atlasOperations(stats),
        rendement: () => atlasYield(raw, stats),
        'rapport-journalier': () => atlasHero(total) + reportSection('Récapitulatif', split(false))
            + reportSection('Embauche et transfert', atlasMovements(extra))
            + reportSection('Demi-journée', atlasHalfDay(stats, true))
            + reportSection('Détail par opération', atlasOperations(stats))
            + reportSection('Transport', atlasTransports(raw, stats))
            + reportSection('Sans transport', atlasResidence(people, Array.isArray(stats.sansTransList) ? stats.sansTransList : []))
    };
    return atlasFrame(key, atlasTitles[key], date, { farm, company, signature }, bodies[key]());
}

function atlasFrame(key, title, date, { farm, company, signature }, body) {
    return `<div class="atlas-export${key === 'bons' ? ' bon-sheet' : ''}" lang="fr" dir="ltr"><article class="fiche" data-fiche="${key}">
        <header class="mast${farm ? '' : ' no-domain'}"><div class="mast-copy">${company ? `<p class="company">${escapeHTML(company)}</p>` : ''}
            <h2>${escapeHTML(title)}</h2>${date ? `<time class="with-icon">${atlasCalendar} ${escapeHTML(atlasDate(date))}</time>` : ''}</div>
            ${farm ? `<div class="sector"><b>${escapeHTML(farm)}</b></div>` : ''}</header>
        <div class="body${key === 'rapport-journalier' ? ' archive' : ''}">${body}</div>
        ${signature ? `<footer class="foot">Établi par ${escapeHTML(signature)}</footer>` : ''}
    </article></div>`;
}
