// Values are daily. Titles, section headings, labels and live data links are the reusable template.
const customSources = {
    subSupervision: 'Encadrement subsaharien',
    total: 'Effectif total', mo: 'Main-d’œuvre', pf: 'Postes fixes', ff: 'Faux fixes', guards: 'Gardiens',
    subTotal: 'Effectif des équipes subsahariennes', production: 'Production totale',
    workforce: 'Effectif du jour', teams: 'Toutes les équipes', subTeams: 'Équipes subsahariennes',
    operations: 'Détail par opération', transport: 'Transport', half: 'Demi-journée',
    hires: 'Embauche', incoming: 'Étrangers', outgoing: 'Transféré', harvest: 'Récolte',
    residents: 'Ouvriers des secteurs', noTransport: 'Sans transport', yield: 'Rendement par serre'
};

function customRow(kind, source = '') {
    return { kind, source, label: '', value: '', hidden: false };
}

function newCustomCard() {
    return { title: '', format: 'auto', farm: true, date: true, signature: true, rows: [customRow('field')] };
}

function customCardHasValues(card) {
    return card.rows.some(row => (row.kind === 'field' || row.kind === 'note') && row.value.trim());
}

function customTemplate(card) {
    return { ...card, rows: card.rows.map(row => ({ ...row, value: '' })) };
}

function validateCustomCards(cards) {
    const bad = () => { throw new Error('Fiche personnalisée invalide.'); };
    if (!Array.isArray(cards)) bad();
    for (const card of cards) {
        if (!isRecord(card) || typeof card.title !== 'string' || card.title.length > 150 || !Array.isArray(card.rows)
            || !['auto', 'square', 'portrait'].includes(card.format)
            || ['farm', 'date', 'signature'].some(key => typeof card[key] !== 'boolean')) bad();
        for (const row of card.rows) {
            if (!isRecord(row) || !['heading', 'note', 'field', 'auto'].includes(row.kind)
                || typeof row.label !== 'string' || row.label.length > 150 || typeof row.value !== 'string'
                || row.value.length > 2000 || typeof row.hidden !== 'boolean' || typeof row.source !== 'string') bad();
            if (row.kind === 'auto' && !Object.hasOwn(customSources, row.source)
                && !/^operation:.+$/u.test(row.source)) bad();
        }
    }
}

function customSourceLabel(key) {
    return Object.hasOwn(customSources, key) ? customSources[key] : key.slice('operation:'.length);
}

// Both the WhatsApp text and the PNG use the same ordered, visible rows.
function customDailyData(raw, stats) {
    const data = new Map();
    const line = (label, value, total = false) => ({ label, value, total });
    const prs = n => countPeople(n) + ' prs';
    const amount = (label, n) => line(label, prs(n));
    function list(key, rows, total) {
        if (!rows.length) return;
        if (total !== undefined) rows.push(line('Total', prs(total), true));
        data.set(key, { rows });
    }
    const scalar = (key, value) => data.set(key, { value });
    const workforce = displayWorkforce(stats.full || {}, raw.sourceWorkforce, stats.guardsPending);
    const count = atlasTotal(atlasWorkforce(stats.full || {}));
    const amounts = workforce.map(([label, n]) => line(label, n === '—' ? n : prs(n)));
    list('workforce', amounts, count);
    scalar('total', prs(count));
    ['mo','pf','ff','guards'].forEach((key, i) => {
        if (amounts[i].value !== '—' && amounts[i].label === customSources[key]) scalar(key, amounts[i].value);
    });
    const sub = stats.africanTeams || [];
    const subTotal = sub.reduce((n, team) => n + countPeople(team.count), 0);
    list('subTeams', sub.map(team => amount(team.name, team.count)), subTotal);
    scalar('subTotal', prs(subTotal));
    scalar('subSupervision', prs(countPeople(stats.full?.a_enc)));
    const teams = [...raw.teams, ...(raw.includeHalfDayInRecap ? raw.halfTeams : [])]
        .map(team => [team.name, team.ops.reduce((n, op) => n + countPeople(op.count), 0)]).filter(([, n]) => n);
    list('teams', teams.map(([name, n]) => amount(name, n)), atlasTotal(teams));
    const ops = operationReportRows(stats);
    list('operations', ops.map(([name, n]) => amount(name, n)), atlasTotal(ops));
    for (const [name, n] of ops) scalar('operation:' + name, prs(n));
    const transport = atlasTransportRows(raw, stats);
    list('transport', transport.map(row => amount([row.name || row.type, formatTransportMatricule(row.mat), row.dep].filter(Boolean).join(' · '), row.count)),
        transport.reduce((n, row) => n + countPeople(row.count), 0));
    const half = stats.halfRows || [];
    list('half', half.map(t => amount(t.displayTime + ' · ' + t.name, t.count)), half.reduce((n, t) => n + countPeople(t.count), 0));
    atlasMovementGroups(raw.extraInfo).forEach(([, , entries], i) => {
        list(['hires', 'incoming', 'outgoing'][i], entries.map(([name, place, value]) => line([name, place].filter(Boolean).join(' · '), value)));
    });
    const harvest = [...(stats.harvest?.maroc || []), ...(stats.harvest?.africain || [])];
    const detail = team => [team.cap + ' enc.', team.rec + ' réc.', team.deg + ' dég.'].join(' · ');
    const sums = harvest.reduce((s, t) => ({cap:s.cap+t.cap, rec:s.rec+t.rec, deg:s.deg+t.deg}), {cap:0,rec:0,deg:0});
    if (harvest.length) list('harvest', [...harvest.map(t => line(t.name, detail(t))), line('Total', detail(sums), true)]);
    const residents = atlasRoster(raw);
    list('residents', residents.filter(p => p.group === 'secteur').map(p => line(p.name, [p.role, atlasOrigin(p)].filter(Boolean).join(' · '))));
    const people = residents.map(p => line(p.name, [p.role, noVehicleLabels[p.group]].filter(Boolean).join(' · ')));
    for (const row of stats.sansTransList || []) {
        if (!residents.some(person => person.group === row.mode && nameKey(person.name) === nameKey(row.name))) {
            people.push(line(row.name, [noVehicleLabels[row.mode], prs(row.count)].filter(Boolean).join(' · ')));
        }
    }
    list('noTransport', people);
    const fmt = n => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 3 });
    if (raw.globalProduction) scalar('production', fmt(raw.globalProduction) + ' kg');
    list('yield', Object.entries(stats.rendement || {}).map(([name, info]) => {
        const weight = raw.productionData[name] || 0;
        return line(name, [prs(info.people), fmt(weight) + ' kg', fmt(info.people ? weight / info.people : 0) + ' kg/prs'].join(' · '));
    }));
    return data;
}

function customContent(card, data) {
    const blocks = [];
    let heading = '';
    for (const row of card.rows) {
        if (row.hidden) continue;
        const label = row.label.trim();
        if (row.kind === 'heading') { heading = label; continue; }
        const item = row.kind === 'auto' ? data.get(row.source) : { value: row.value.trim() };
        if (!item || (!item.value && !item.rows)) continue;
        if (heading) blocks.push({kind:'heading', label:heading});
        heading = '';
        if (row.kind === 'note') blocks.push({kind:'note', value:item.value});
        else blocks.push({ kind: item.rows ? 'list' : 'field', label: label || (row.kind === 'auto' ? customSourceLabel(row.source) : ''), ...item });
    }
    return { title: card.title.trim() || 'Fiche', blocks };
}

function customOutput(card, data, date, identity) {
    return renderCardBlocks(card, customContent(card, data), date, identity);
}

function renderCardBlocks(card, { title, blocks }, date, identity) {
    if (!blocks.length) return null;
    const farm = card.farm ? identity.farm : '';
    const signature = card.signature ? identity.signature : '';
    const heading = label => '<h3 dir="auto">' + escapeHTML(label) + '</h3>';
    const pair = row => '<div class="personal-pair' + (row.total ? ' personal-total' : '') + '">'
        + '<span dir="auto">' + escapeHTML(row.label) + '</span><b dir="auto">' + escapeHTML(row.value) + '</b></div>';
    const valueLine = row => [row.label, row.value].filter(Boolean).join(' : ');
    const message = [[card.date ? 'Le ' + atlasDate(date) : '', farm].filter(Boolean).join(' • '), '*' + title + '*'].filter(Boolean);
    const body = blocks.map(block => {
        if (block.kind === 'note') {
            message.push(block.value);
            return '<p dir="auto">' + escapeHTML(block.value) + '</p>';
        }
        if (block.kind === 'field') {
            message.push(block.total ? '*' + valueLine(block) + '*' : valueLine(block));
            return pair(block);
        }
        message.push('\n*' + block.label + '*');
        if (block.kind === 'heading') return heading(block.label);
        for (const row of block.rows) message.push(row.total ? '*' + valueLine(row) + '*' : valueLine(row));
        return heading(block.label) + block.rows.map(pair).join('');
    }).join('');
    if (signature) message.push('\nÉtabli par ' + signature);
    const html = atlasFrame('personal', title, card.date ? date : '', { farm, signature, company: card.farm ? identity.company : '' }, body);
    return { html, text: message.join('\n') };
}
