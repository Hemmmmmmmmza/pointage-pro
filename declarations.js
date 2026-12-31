// These reports describe field activity. They never contribute to attendance.
const declarationRas = ['engines', 'hours', 'works', 'absence'];
const declarationKinds = {
    engines: { title: 'Prestataire & engins', icon: 'tractor', add: 'Intervention',
        fields: [
            ['provider', 'Prestataire'], ['machine', 'Machine'], ['plate', 'Matricule', 'text', '12345 | A | 12', true],
            ['operation', 'Opération', 'text', '', true], ['quantity', 'Quantité', 'decimal'],
            ['unit', 'Unité', ['voyage', 'h', 'ha', 'm', 'm²', 'm³', 't', 'kg', 'L', 'unité']]
        ] },
    hours: { title: 'Heures supplémentaires', icon: 'timer', add: 'Personne',
        fields: [['name', 'Nom et prénom'], ['hours', 'Heures', 'decimal', '1,5 ou 1:30'], ['task', 'Opération', 'text', 'Facultatif', true]] },
    works: { title: 'Montage & 3TACHA', icon: 'hard-hat', add: 'Travail',
        fields: [['operation', 'Opération', 'text', '', true], ['people', 'Effectif (prs)', 'numeric'],
            ['site', 'Serre / lieu'], ['progress', 'Avancement', 'text', 'Ex. 150 m, 60 %', true]] },
    fuel: { title: 'Gasoil & essence', icon: 'fuel', add: 'Site',
        fields: [['site', 'Site / annexe', 'text', 'Facultatif', true],
            ['dieselIn', 'Entrée', 'decimal'], ['petrolIn', 'Entrée', 'decimal'],
            ['dieselUsed', 'Consommation', 'decimal'], ['petrolUsed', 'Consommation', 'decimal'],
            ['dieselStock', 'Stock final', 'decimal'], ['petrolStock', 'Stock final', 'decimal']] },
    products: { title: 'Engrais & phytos', icon: 'sprout', add: 'Produit',
        fields: [['family', 'Famille', ['Engrais', 'Phytos']], ['product', 'Produit'],
            ['quantity', 'Quantité', 'decimal'], ['unit', 'Unité', ['kg', 'g', 'L', 'mL', 't', 'sac', 'unité']]] },
    absence: { title: 'Absences et sorties · PF & FF', icon: 'user-minus', add: 'Personne',
        fields: [['name', 'Nom et prénom', 'text', '', true], ['category', 'Catégorie', ['', 'PF', 'FF']], ['role', 'Fonction'],
            ['event', 'Déclaration', ['', 'Absence', 'Sortie anticipée']], ['time', 'Heure de sortie', 'time'],
            ['reason', 'Motif', 'text', 'Facultatif', true]] },
    residents: { title: 'Sans transport & douar', icon: 'footprints', add: 'Personne',
        fields: [['name', 'Nom et prénom', 'text', '', true], ['group', 'Groupe', ['Douar', 'Secteur', 'Sans transport']], ['role', 'Fonction']] }
};

function declarationRow(kind) {
    return Object.fromEntries(declarationKinds[kind].fields.map(([key, , type]) => [key, Array.isArray(type) ? type[0] : '']));
}

function newDeclaration(kind) {
    return { title: declarationKinds[kind].title, date: '', farm: true, signature: true, format: 'auto',
        mix: 0, note: '', roles: false, roster: true, rows: [declarationRow(kind)] };
}

// Keep the original input as text. This also lets incomplete drafts survive an interrupted edit.
function validateDeclarations(data) {
    const fail = () => { throw new Error('Déclaration invalide.'); };
    if (!isRecord(data)) fail();
    for (const [kind, card] of Object.entries(data)) {
        if (!Object.hasOwn(declarationKinds, kind) || !isRecord(card) || !Array.isArray(card.rows)
            || typeof card.title !== 'string' || card.title.length > 150
            || typeof card.note !== 'string' || card.note.length > 2000
            || (card.date !== '' && !validDate(card.date))
            || !['auto','square','portrait'].includes(card.format)
            || ['farm','signature','roles','roster'].some(key => typeof card[key] !== 'boolean')) fail();
        for (const row of card.rows) {
            if (!isRecord(row)) fail();
            for (const [key, , type] of declarationKinds[kind].fields) {
                if (typeof row[key] !== 'string' || row[key].length > 250
                    || (Array.isArray(type) && !type.includes(row[key]))) fail();
            }
        }
        if (![0,1,2,3].includes(card.mix)) fail();
    }
}

function declarationRowFilled(kind, row) {
    return declarationKinds[kind].fields.some(([key, , type]) =>
        row[key].trim() && (!Array.isArray(type) || !type[0]));
}

function declarationHasInput(kind, card) {
    return Boolean(card.note.trim() || card.rows.some(row => declarationRowFilled(kind, row)));
}

function declarationsEntered(raw) {
    return Object.entries(raw.declarations || {}).some(([kind, card]) => declarationHasInput(kind, card));
}

function declarationRoster(raw, card) {
    return card.roster ? atlasRoster(raw).map(p => ({
        name:p.name, role:[p.role, atlasOrigin(p)].filter(Boolean).join(' · '), group:residenceLabels[p.group]
    })) : [];
}

function hasDeclarations(raw) {
    return declarationsEntered(raw) || (raw.declarations?.residents?.roster !== false && atlasRoster(raw).length > 0);
}

function extraMinutes(input) {
    const value = input.trim().toLowerCase().replace(/^\+/, '').replace(/\s/g, '')
        .replace(/[٠-٩۰-۹]/g, d => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(d) % 10));
    if (!value) return null;
    const clock = /^(\d{1,2})[h:](\d{1,2})(?:min)?$/.exec(value);
    const decimal = /^(\d{1,2}(?:[.,٫]\d{1,3})?)h?$/.exec(value);
    let minutes;
    if (clock && Number(clock[2]) < 60) minutes = Number(clock[1]) * 60 + Number(clock[2]);
    if (decimal) minutes = parseVoucherAmount(decimal[1]) * 60 / 1000;
    if (!Number.isInteger(minutes) || minutes > 1440) throw new Error('Durée incorrecte. Ex. 1,5 ou 1:30.');
    return minutes;
}

function declarationHours(minutes) {
    const rest = minutes % 60;
    return Math.floor(minutes / 60) + ' h' + (rest ? ' ' + String(rest).padStart(2, '0') : '');
}

function declarationQuantity(input, unit, whole = false) {
    const value = parseVoucherAmount(input, whole);
    if (value === null) return '';
    const plural = value >= 2000 && ['voyage','sac','unité'].includes(unit);
    return voucherAmount(value, plural ? unit + 's' : unit);
}

// One ordered representation for both PNG and WhatsApp. Skip missing data without losing a typed zero.
function declarationContent(kind, card, raw) {
    const blocks = [];
    const heading = label => blocks.push({kind:'heading', label});
    const note = value => blocks.push({kind:'note', value});
    const field = (label, value, total = false) => {
        if (value) blocks.push({ kind:'field', label, value, total });
    };
    const rows = card.rows.filter(row => declarationRowFilled(kind, row)).map(row =>
        Object.fromEntries(declarationKinds[kind].fields.map(([key]) => [key, row[key].trim()])));
    const join = parts => parts.filter(Boolean).join(' · ');
    if (declarationRas.includes(kind) && !declarationHasInput(kind, card)) {
        field('', 'R.A.S', true);
    } else if (kind === 'hours') {
        let minutes = 0;
        let complete = true;
        for (const row of rows) {
            const duration = extraMinutes(row.hours);
            const label = join([row.name, row.task]);
            if (duration === null) { complete = false; note(label); }
            else { minutes += duration; field(label, '+' + declarationHours(duration)); }
        }
        if (rows.length && complete) field('Total des heures', declarationHours(minutes), true);
    } else if (kind === 'products') {
        for (const family of ['Engrais','Phytos']) {
            const list = rows.filter(r => r.family === family);
            if (!list.length) continue;
            heading(family);
            for (const row of list) {
                if (!row.product) throw new Error('Indiquez le produit correspondant à la quantité.');
                if (row.quantity) field(row.product, declarationQuantity(row.quantity, row.unit));
                else note(row.product);
            }
        }
    } else if (kind === 'residents') {
        const names = new Set();
        const people = [...declarationRoster(raw, card), ...rows];
        for (const group of ['Douar','Secteur','Sans transport']) {
            const list = people.filter(p => p.group === group && p.name && !names.has(nameKey(p.name)));
            if (!list.length) continue;
            heading(group);
            for (const p of list) {
                const key = nameKey(p.name);
                if (names.has(key)) continue;
                names.add(key);
                field('', card.roles ? join([p.name, p.role]) : p.name);
            }
        }
        if (rows.some(row => !row.name)) throw new Error('Il manque un nom dans la liste.');
    } else if (kind === 'absence') {
        for (const row of rows) {
            const name = join([row.name, row.category, row.role]);
            const status = join([row.event, row.event === 'Sortie anticipée' && row.time.replace(':','h')]);
            if (status) field(name, status);
            else if (name) note(name);
            if (row.reason) field('Motif', row.reason);
        }
    } else if (kind === 'fuel') {
        for (const [index, row] of rows.entries()) {
            const start = blocks.length;
            for (const [suffix, title] of [['In','Entrée'], ['Used','Consommation'], ['Stock','Stock final']]) {
                if (!row['diesel'+suffix] && !row['petrol'+suffix]) continue;
                const site = row.site || (rows.length > 1 ? 'Site ' + (index + 1) : '');
                heading(join([site, title]));
                field('Gasoil', declarationQuantity(row['diesel'+suffix], 'L'));
                field('Essence', declarationQuantity(row['petrol'+suffix], 'L'));
            }
            if (blocks.length === start) throw new Error('Indiquez au moins un volume pour le site.');
        }
    } else {
        const engine = kind === 'engines';
        for (const [index, row] of rows.entries()) {
            if (rows.length > 1) heading((engine ? 'Intervention ' : 'Travail ') + (index + 1));
            if (engine) {
                field('Prestataire', row.provider);
                field('Machine', row.machine);
                field('Matricule', formatTransportMatricule(row.plate.replaceAll('_', '-')));
                field('Opération', row.operation);
                field('Quantité', declarationQuantity(row.quantity, row.unit, row.unit === 'voyage'));
            } else {
                field('Effectif', declarationQuantity(row.people, 'prs', true));
                field('Opération', row.operation);
                field('Serre / lieu', row.site);
                field('Avancement', row.progress);
            }
        }
    }
    if (card.note.trim()) note(card.note.trim());
    return { title:card.title.trim() || declarationKinds[kind].title, blocks };
}

// Reuse display preferences, never yesterday's information or a previous R.A.S.
function declarationTemplates(previous) {
    return Object.fromEntries(Object.entries(previous).map(([kind, card]) => {
        const {title, format, signature, roles} = card;
        return [kind, { ...newDeclaration(kind), title, format, signature, roles }];
    }));
}

function dayBefore(date) {
    const [day, month, year] = date.split('/').map(Number);
    const previous = new Date(year, month - 1, day - 1, 12);
    return [previous.getDate(), previous.getMonth() + 1, previous.getFullYear()]
        .map(n => String(n).padStart(2, '0')).join('/');
}

function mixLabel(slot) {
    return slot === 1 ? '1 mélange' : slot + ' mélanges';
}

function mixFor(raw, slot) {
    const farm = reportIdentity(raw).farm;
    return raw.mixPresets.find(item => item.farm === farm && item.slot === slot);
}

function mixRecipe(raw, card) {
    const farm = reportIdentity(raw).farm;
    if (!farm) throw new Error('Renseignez la ferme dans les réglages pour mémoriser ce modèle.');
    if (![1,2,3].includes(card.mix)) throw new Error('Choisissez le nombre de mélanges.');
    const rows = card.rows.filter(r => declarationRowFilled('products', r)).map(r => ({
        family: r.family, product:r.product.trim(), quantity:r.quantity.trim(), unit:r.unit
    }));
    if (!rows.length || rows.some(r => !r.product || !r.quantity)) {
        throw new Error('Pour mémoriser, indiquez le nom et la quantité de chaque produit.');
    }
    for (const row of rows) parseVoucherAmount(row.quantity);
    return { farm, slot:card.mix, rows };
}

function validateMixPresets(items) {
    if (!Array.isArray(items)) throw new Error('Liste de mélanges invalide.');
    const seen = new Set();
    for (const item of items) {
        if (!isRecord(item) || typeof item.farm !== 'string' || !item.farm.trim()
            || ![1,2,3].includes(item.slot) || seen.has(item.farm + ':' + item.slot)) throw new Error('Mélange invalide.');
        seen.add(item.farm + ':' + item.slot);
        const products = { ...newDeclaration('products'), mix:item.slot, rows:item.rows };
        validateDeclarations({ products });
        mixRecipe({headerInfo:{domaine:item.farm}}, products);
    }
}

// Rebuild suggestions from local snapshots, never from a different farm or a live reference.
const declarationMemoryFields = {
    hours: ['name'], residents: ['name','group','role'], absence: ['name','category','role'],
    engines: ['provider','machine','plate','operation','unit'], works: ['operation','site'],
    fuel: ['site'], products: ['product','family','unit']
};

function declarationMemory(history, raw, kind) {
    const farm = reportIdentity(raw).farm;
    const fields = declarationMemoryFields[kind];
    const people = fields[0] === 'name';
    const choices = new Map(), snapshots = [];
    const sorted = Object.keys(history).sort((a,b) =>
        b.split('/').reverse().join('').localeCompare(a.split('/').reverse().join('')));
    for (const date of sorted) {
        const report = history[date];
        for (const entry of [report, ...[...(report.revisions || [])].reverse()]) {
            const old = entry.raw;
            if (reportIdentity(old, entry.stats).farm !== farm) continue;
            const card = old.declarations?.[kind] || (kind === 'residents' && newDeclaration(kind));
            if (!card) continue;
            const rows = card.rows.filter(r => declarationRowFilled(kind,r)).map(row => ({...row}));
            if (kind === 'residents') {
                for (const p of declarationRoster(old, card)) {
                    if (p.name && !rows.some(row => nameKey(row.name) === nameKey(p.name))) {
                        rows.push({ ...p, name:p.name.slice(0,250), role:p.role.slice(0,250) });
                    }
                }
            }
            if (!rows.length && !card.note.trim()) continue;
            snapshots.push({date:card.date || date, rows, note:card.note, mix:card.mix, roles:card.roles});
            for (const row of rows) {
                const keys = people ? ['name'] : fields;
                if (!keys.some(key => !['unit','family'].includes(key) && nameKey(row[key]))) continue;
                const id = JSON.stringify(keys.map(key => nameKey(row[key])));
                const suggestion = choices.get(id) || declarationRow(kind);
                for (const key of fields) {
                    if (!choices.has(id) || !suggestion[key]) suggestion[key] = row[key].trim();
                }
                choices.set(id, suggestion);
            }
        }
    }
    return { people, snapshots, choices:[...choices.values()] };
}

// Old amounts, absence status, departure time and reasons require an explicit full copy.
function addDeclarationChoices(raw, kind, card, choices) {
    const fields = declarationMemoryFields[kind];
    const identity = row => JSON.stringify((fields[0] === 'name' ? ['name'] : fields).map(k => nameKey(row[k])));
    const filled = card.rows.filter(row => declarationRowFilled(kind,row));
    const known = new Set([...filled, ...(kind === 'residents' ? declarationRoster(raw,card) : [])].map(identity));
    for (const row of choices) {
        const id = identity(row);
        if (known.has(id)) continue;
        known.add(id);
        filled.push({...row});
    }
    card.rows = filled.length ? filled : [declarationRow(kind)];
}

function reuseDeclaration(kind, card, snapshot) {
    card.rows = snapshot.rows.length ? snapshot.rows.map(row => ({...row})) : [declarationRow(kind)];
    card.note = snapshot.note;
    if (kind === 'products') card.mix = snapshot.mix;
    if (kind === 'residents') {
        card.roster = false;
        card.roles = snapshot.roles;
    }
}
