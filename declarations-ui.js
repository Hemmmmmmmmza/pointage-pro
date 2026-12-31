const declarationEl = key => document.getElementById('declaration-' + key);
const declarationIcon = name => `<i class="ui-icon icon-${name}" aria-hidden="true"></i>`;

function setCardMode(mode) {
    const modal = document.getElementById('customModal');
    modal.dataset.mode = mode;
    modal.querySelector('.custom-switch').hidden = mode !== 'custom';
    modal.querySelector('.custom-tabs').hidden = mode === 'list';
    modal.querySelector('.modal-heading button:last-child').setAttribute('aria-label', mode === 'custom' ? 'Fermer mes fiches' : 'Fermer les déclarations');
    declarationEl('back').hidden = mode !== 'declaration';
    declarationEl('list').hidden = mode !== 'list';
    declarationEl('editor').hidden = customEl('editor').hidden = customEl('output').hidden = true;
    customEl('status').textContent = '';
    customEl('status').classList.remove('save-error');
    customEl('heading').textContent = mode === 'custom' ? 'Mes fiches' : 'Déclarations';
    customEl('empty').textContent = 'Ajoutez une valeur, une note ou des données du jour pour voir la fiche.';
    document.querySelector('[data-custom-tab="edit"]').hidden = customDesk.archived;
    modal.scrollTop = 0;
}

function openDeclarations(archived = false) {
    if (!archived && !ensureWorkingDay()) return;
    const version = archived ? archivedView.versions[Number(document.getElementById('archive-version').value || 0)] : null;
    const raw = archived ? cloneData(version.raw) : appData;
    customDesk = { archived, raw, date:archived ? archivedView.date : workingDate, stats:version?.stats || summarizeDraft(raw) };
    showDeclarationList();
    document.getElementById('customModal').showModal();
}

function showDeclarationList() {
    const {raw, archived, date} = customDesk;
    customDesk.kind = null;
    setCardMode('list');
    customEl('scope').textContent = (archived ? 'Archives · ' : '') + atlasDate(date);
    declarationEl('list').innerHTML = Object.entries(declarationKinds).map(([kind, spec]) => {
        const card = raw.declarations[kind] || newDeclaration(kind);
        const visible = declarationHasInput(kind, card) || (kind === 'residents' && declarationRoster(raw, card).length);
        if (!visible && archived) return '';
        const status = visible ? (card.date || date) : declarationRas.includes(kind) ? 'R.A.S' : 'À saisir';
        return `<button type="button" data-kind="${kind}" class="declaration-link">
            ${declarationIcon(spec.icon)}<span>${spec.title}</span><small class="${visible ? 'is-written' : ''}">${status}</small>
            ${declarationIcon('chevron-right')}</button>`;
    }).join('');
}

declarationEl('list').addEventListener('click', event => {
    const item = event.target.closest('button[data-kind]');
    if (!item) return;
    const {raw, date, archived} = customDesk;
    const kind = item.dataset.kind;
    const card = raw.declarations[kind] || newDeclaration(kind);
    if (!card.date) card.date = kind === 'products' ? dayBefore(date) : date;
    customDesk.kind = kind;
    customDesk.card = card;
    customDesk.memory = null;
    if (!archived) {
        try { customDesk.memory = declarationMemory(readHistory(), raw, kind); }
        catch (error) { console.warn('Historique des déclarations indisponible', error); }
    }
    setCardMode('declaration');
    customEl('heading').textContent = declarationKinds[kind].title;
    customEl('scope').textContent = atlasDate(card.date);
    if (!archived) renderDeclaration();
    customTab(archived ? 'preview' : 'edit');
});

function declarationResult({raw, kind, card, stats, date}) {
    try {
        const content = declarationContent(kind, card, raw);
        customEl('empty').textContent = 'Renseignez la fiche pour afficher l’aperçu.';
        return renderCardBlocks(card, content, card.date || date, reportIdentity(raw,stats));
    } catch (error) {
        customEl('empty').textContent = error.message;
        return null;
    }
}

function declarationDateControls({date, card}) {
    return `<div class="declaration-dates">
        ${[['Hier',dayBefore(date)], ['Aujourd’hui',date]].map(([label, value]) =>
            `<button type="button" data-date="${value}" aria-pressed="${card.date === value}">${label}</button>`).join('')}
        <label class="decl-calendar">${declarationIcon('calendar-days')}<span id="declaration-day">${card.date}</span>
        <input type="date" id="declaration-date" aria-label="Date de la déclaration" value="${card.date.split('/').reverse().join('-')}"></label>
    </div>`;
}

function mixControls({raw, card}) {
    const options = [1,2,3].map(slot => {
        const preset = mixFor(raw, slot);
        return `<button type="button" data-mix="${slot}" aria-pressed="${card.mix === slot}">${mixLabel(slot)}
            <small>${preset ? preset.rows.length + (preset.rows.length === 1 ? ' produit' : ' produits') : 'À créer'}</small></button>`;
    });
    return `<div class="mix-options">${options.join('')}</div>
        <div class="mix-memory">${card.mix
            ? `<button type="button" class="btn btn-secondary" data-command="remember">${mixFor(raw, card.mix) ? 'Mettre à jour' : 'Mémoriser'} · ${mixLabel(card.mix)}</button>`
            : '<small>Choisissez un modèle ou saisissez les produits du jour.</small>'}</div>
        <div role="status" id="declaration-mix-status"></div>`;
}

function declarationRosterControls({card,raw}) {
    const people = atlasRoster(raw);
    return `<div class="declaration-roster">
        <label><input type="checkbox" data-option="roster" ${card.roster ? 'checked' : ''}>Présents de Personnel (${people.length})</label>
        <label><input type="checkbox" data-option="roles" ${card.roles ? 'checked' : ''}>Afficher les fonctions et la provenance</label>
        ${card.roster && people.length ? `<details><summary>Voir les noms repris</summary><ul>${people.map(p =>
            `<li>${escapeHTML(p.name)} · ${residenceLabels[p.group]}</li>`).join('')}</ul></details>` : ''}
        <small>Les noms ajoutés ici concernent uniquement cette déclaration.</small></div>`;
}

function declarationField(field, row, opts = {}) {
    const [key, label, type = 'text', placeholder = '', wide] = field;
    const attr = `data-key="${key}" aria-label="${opts.label || label}"`;
    const fieldType = type === 'time' ? 'time' : 'text';
    const suggestions = { name:'names', product:'products', operation:'operations', task:'operations' }[key];
    const control = Array.isArray(type)
        ? `<select ${attr}>${type.map(opt => `<option value="${opt}"${row[key] === opt ? ' selected' : ''}>${opt || 'Choisir…'}</option>`).join('')}</select>`
        : `<input type="${fieldType}" ${attr} maxlength="250" dir="auto" value="${escapeHTML(row[key])}"
           ${suggestions ? `list="declaration-${suggestions}"` : ''}
           ${type === 'numeric' || type === 'decimal' ? `inputmode="${type}"` : ''} placeholder="${placeholder}">`;
    return opts.bare ? control : `<label class="${wide ? 'decl-wide' : ''}"${key === 'time' && row.event !== 'Sortie anticipée' ? ' hidden' : ''}>${label}${control}</label>`;
}

function declarationFuelFields(fields, row) {
    let html = declarationField(fields[0], row) + '<div class="declaration-litres"><span>Litres</span><b>Gasoil</b><b>Essence</b>';
    for (let i = 1; i < fields.length; i += 2) {
        const label = fields[i][1];
        html += `<span>${label}</span>` + declarationField(fields[i], row, {bare:true, label:label+' gasoil'})
            + declarationField(fields[i+1], row, {bare:true, label:label+' essence'});
    }
    return html + '</div>';
}

function declarationRows({kind,card}) {
    const spec = declarationKinds[kind];
    return card.rows.map((row, i) => {
        const remove = `<button type="button" class="icon-button" data-command="remove" aria-label="Supprimer la ligne ${i+1}">${declarationIcon('trash-2')}</button>`;
        const heading = `<div class="decl-row-heading"><strong>${spec.add} ${i+1}</strong>${remove}</div>`;
        let fields;
        if (kind === 'hours') {
            const [name, hours, task] = spec.fields;
            fields = `<div class="decl-duration">
                ${declarationField(name,row,{bare:true})}${declarationField(hours,row,{bare:true})}${remove}</div>
                <details ${row.task ? 'open' : ''}><summary>Opération</summary>${declarationField(task,row,{bare:true})}</details>`;
        } else if (kind === 'products') {
            const [family,product,quantity,unit] = spec.fields;
            fields = `<div class="decl-product">
                ${declarationField([product[0],product[1],'text','Produit'],row,{bare:true})}
                ${remove}</div>
                <div class="decl-family">${declarationField(family,row,{bare:true})}
                ${declarationField([quantity[0],quantity[1],'decimal','Qté'],row,{bare:true})}
                ${declarationField(unit,row,{bare:true})}</div>`;
        } else {
            fields = heading + (kind === 'engines' ? engineHistory(row,customDesk.memory) : '') + `<div class="decl-fields">${kind === 'fuel' ? declarationFuelFields(spec.fields, row)
                : spec.fields.map(field => declarationField(field,row)).join('')}</div>`;
        }
        return `<div class="decl-row" data-row="${i}">${fields}</div>`;
    }).join('');
}

function declarationSuggestions({raw,memory}) {
    const names = new Set(raw.localPeople.map(p => p.name));
    const operations = new Set([...raw.teams, ...raw.halfTeams].flatMap(t => t.ops.map(op => op.name)));
    const farm = reportIdentity(raw).farm;
    const products = new Set(raw.mixPresets.filter(item => item.farm === farm).flatMap(item => item.rows.map(r => r.product)));
    for (const row of memory?.choices || []) {
        if (row.name) names.add(row.name);
        if (row.product) products.add(row.product);
        if (row.operation) operations.add(row.operation);
    }
    for (const key of ['hours','absence','residents']) {
        for (const row of raw.declarations[key]?.rows || []) if (row.name) names.add(row.name);
    }
    return Object.entries({names,products,operations}).map(([key, entries]) =>
        `<datalist id="declaration-${key}">${[...entries].map(value => `<option value="${escapeHTML(value)}"></option>`).join('')}</datalist>`).join('');
}

function renderDeclaration() {
    const {kind,card} = customDesk;
    const spec = declarationKinds[kind];
    declarationEl('editor').dataset.kind = kind;
    declarationEl('editor').innerHTML = declarationDateControls(customDesk)
        + declarationMemoryControls(customDesk)
        + (kind === 'products' ? mixControls(customDesk) : '')
        + (kind === 'residents' ? declarationRosterControls(customDesk) : '')
        + (declarationRas.includes(kind) ? '<small class="decl-ras" id="declaration-ras">Sans saisie, la fiche indique R.A.S.</small>' : '')
        + (kind === 'hours' ? '<div class="decl-columns"><span>Nom et prénom</span><span>Heures</span></div>' : '')
        + `<div id="declaration-rows">${declarationRows(customDesk)}</div>
           <button class="btn btn-add" type="button" data-command="add">${declarationIcon('plus')}${spec.add}</button>
           <div id="declaration-indicator" role="status"></div>
           <label>Observation (facultatif)<input data-option="note" dir="auto" value="${escapeHTML(card.note)}" maxlength="2000"></label>
           <details id="declaration-settings"><summary>Présentation</summary>
               <label>Titre de la fiche<input data-option="title" maxlength="150" value="${escapeHTML(card.title)}" placeholder="${spec.title}" dir="auto"></label>
               <label>Format de l’image<select data-option="format">${[['auto','Adapté au contenu'],['portrait','Portrait · 4:5'],['square','Carré · 1:1']].map(([v,label]) =>
                    `<option value="${v}" ${card.format===v?'selected':''}>${label}</option>`).join('')}</select></label>
               <label><input type="checkbox" data-option="signature" ${card.signature ? 'checked' : ''}>Signature</label>
           </details>
           <button type="button" class="decl-clear" data-command="clear">Vider la saisie du jour</button>`
        + declarationSuggestions(customDesk);
    refreshDeclarationState();
}

function refreshDeclarationState() {
    const {kind, card, raw} = customDesk;
    const indicator = declarationEl('indicator');
    if (declarationEl('ras')) declarationEl('ras').hidden = declarationHasInput(kind,card);
    indicator.textContent = '';
    try {
        const {blocks} = declarationContent(kind,card,raw);
        const total = blocks.find(row => row.total && row.label);
        if (total) indicator.textContent = total.label + ' · ' + total.value;
        indicator.classList.remove('is-error');
    } catch (error) {
        indicator.textContent = error.message;
        indicator.classList.add('is-error');
    }
}

function setDeclarationDate(date) {
    if (!validDate(date)) return;
    customDesk.card.date = date;
    customEl('scope').textContent = atlasDate(date);
    declarationEl('day').textContent = date;
    declarationEl('date').value = date.split('/').reverse().join('-');
    for (const btn of declarationEl('editor').querySelectorAll('[data-date]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.date === date));
    }
    saveCustomCard();
}

declarationEl('editor').addEventListener('input', event => {
    if (!customDesk?.kind || customDesk.archived) return;
    const el = event.target;
    if (el === declarationEl('date')) return;
    if (el === declarationEl('filter') || el.hasAttribute('data-choice')) return updateMemoryChoices();
    const {card} = customDesk;
    if (el.dataset.key) {
        const wrapper = el.closest('[data-row]');
        const row = card.rows[Number(wrapper.dataset.row)];
        row[el.dataset.key] = el.value;
        if (el.dataset.key === 'provider' && wrapper.querySelector('.engine-memory')) {
            wrapper.querySelector('.engine-memory').outerHTML = engineHistory(row,customDesk.memory);
        }
        if (el.dataset.key === 'event') {
            const time = wrapper.querySelector('[data-key="time"]');
            time.parentElement.hidden = el.value !== 'Sortie anticipée';
            if (time.parentElement.hidden) time.value = row.time = '';
        }
        if (declarationEl('mix-status')) declarationEl('mix-status').textContent = '';
    } else if (el.dataset.option) {
        card[el.dataset.option] = el.type === 'checkbox' ? el.checked : el.value;
        if (el.dataset.option === 'roster') renderDeclaration();
    } else return;
    saveCustomCard();
    refreshDeclarationState();
});

declarationEl('editor').addEventListener('change', event => {
    if (!customDesk?.kind || customDesk.archived) return;
    const el = event.target;
    if (el === declarationEl('date')) {
        const value = el.value.split('-').reverse().join('/');
        setDeclarationDate(validDate(value) ? value : customDesk.card.date);
    }
    if (el.dataset.key === 'plate') {
        el.value = formatTransportMatricule(el.value.replaceAll('_','-'));
        el.dispatchEvent(new Event('input',{bubbles:true}));
    }
    if (el.dataset.recent && el.value) chooseEngine(el);
});

function switchMix(slot) {
    const {raw,card} = customDesk;
    const preset = mixFor(raw,slot);
    const rows = card.rows.filter(row => declarationRowFilled('products',row));
    const current = mixFor(raw,card.mix);
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    if (preset && rows.length && !same(rows,preset.rows) && !same(rows,current?.rows)
        && !confirm('Remplacer les quantités en cours par celles de « ' + mixLabel(slot) + ' » ? Les modèles mémorisés restent inchangés.')) return;
    // An unused slot may borrow product names, never the amounts of a saved recipe.
    if (preset) card.rows = cloneData(preset.rows);
    else if (current && same(rows, current.rows)) {
        card.rows = rows.map(row => ({ ...row, quantity:'' }));
    }
    card.mix = slot;
    renderDeclaration();
    saveCustomCard();
    declarationEl('mix-status').textContent = preset ? 'Valeurs reprises. Les modifications restent limitées à cette fiche.'
        : rows.length ? 'Indiquez les quantités, puis mémorisez ce nouveau modèle.' : 'Saisissez les produits, puis mémorisez ce modèle.';
}

async function rememberMix() {
    const desk = customDesk;
    const {raw,card,date,stats} = desk;
    const hint = declarationEl('mix-status');
    try {
        if (!card.mix) return;
        if (!reportIdentity(raw).farm) {
            const report = await identifyExport({raw,stats},card.date,true,date);
            if (!report || desk !== customDesk) return;
        }
        const next = mixRecipe(raw,card);
        const previous = mixFor(raw,card.mix);
        if (previous && !confirm('Mettre à jour « ' + mixLabel(card.mix) + ' » pour ' + next.farm + ' ?')) return;
        const saved = raw.mixPresets;
        raw.mixPresets = [...saved.filter(item => item !== previous), next];
        if (!saveCustomCard()) {
            raw.mixPresets = saved;
            return;
        }
        renderDeclaration();
        declarationEl('mix-status').textContent = mixLabel(card.mix) + ' · Modèle mémorisé pour ' + next.farm + '.';
    } catch (error) { hint.textContent = error.message; }
}

function appendDeclarationRow() {
    const {kind, card} = customDesk;
    const row = declarationRow(kind);
    const last = card.rows.at(-1);
    if (last && kind === 'products') row.family = last.family;
    if (last && kind === 'residents') row.group = last.group;
    card.rows.push(row);
    declarationEl('rows').innerHTML = declarationRows(customDesk);
    saveCustomCard();
    const target = declarationEl('rows').lastElementChild;
    target.scrollIntoView({block:'center'});
    target.querySelector('input').focus();
}

declarationEl('editor').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !customDesk?.kind || customDesk.archived) return;
    const {card,kind} = customDesk;
    if (button.dataset.date) return setDeclarationDate(button.dataset.date);
    if (button.dataset.mix) return switchMix(Number(button.dataset.mix));
    switch (button.dataset.command) {
        case 'select-memory': {
            const boxes = [...declarationEl('memory').querySelectorAll('input[data-choice]')].filter(box => !box.parentElement.hidden);
            const select = boxes.some(box => !box.checked);
            for (const box of boxes) box.checked = select;
            return updateMemoryChoices();
        }
        case 'add-memory': {
            const selected = [...declarationEl('memory').querySelectorAll('input[data-choice]:checked')];
            addDeclarationChoices(customDesk.raw, kind, card, selected.map(box => customDesk.memory.choices[Number(box.dataset.choice)]));
            break;
        }
        case 'copy-memory': {
            const snapshot = customDesk.memory.snapshots[Number(declarationEl('copy-date').value)];
            if ((declarationHasInput(kind,card) || (kind === 'residents' && declarationRoster(customDesk.raw,card).length))
                && !confirm('Remplacer les lignes et l’observation par une copie du ' + snapshot.date + ' ?')) return;
            reuseDeclaration(kind,card,snapshot);
            break;
        }
        case 'remember': return rememberMix();
        case 'add': return appendDeclarationRow();
        case 'remove': {
            const index = Number(button.closest('[data-row]').dataset.row);
            if (declarationRowFilled(kind,card.rows[index]) && !confirm('Supprimer cette ligne ?')) return;
            card.rows.splice(index,1);
            if (!card.rows.length) card.rows.push(declarationRow(kind));
            break;
        }
        case 'clear':
            if (!confirm('Vider cette déclaration ? Les modèles mémorisés et les archives seront conservés.')) return;
            card.rows = [declarationRow(kind)];
            card.note = '';
            card.mix = 0;
            if (kind === 'residents') card.roster = false;
            break;
        default: return;
    }
    renderDeclaration();
    saveCustomCard();
});

declarationEl('editor').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !customDesk?.kind || customDesk.archived) return;
    const el = event.target;
    const row = el.closest('[data-row]');
    if (!row || !el.matches('input')) return;
    event.preventDefault();
    const inputs = [...row.querySelectorAll('input')].filter(input => input.offsetHeight);
    const next = inputs[inputs.indexOf(el)+1];
    if (next) next.focus();
    else if (row.nextElementSibling) row.nextElementSibling.querySelector('input').focus();
    else appendDeclarationRow();
});

function declarationMemoryControls({memory, kind}) {
    if (!memory) return '<small>Historique local indisponible. La saisie reste possible.</small>';
    const {people, choices, snapshots} = memory;
    if (!snapshots.length) return '';
    const label = people ? 'noms' : 'suggestions';
    const max = Math.max(...snapshots.map(s => s.rows.length));
    const best = snapshots.findIndex(s => s.rows.length === max);
    const options = snapshots.map((s,i) => `<option value="${i}">${escapeHTML(s.date)} · ${s.rows.length} ligne${s.rows.length > 1 ? 's' : ''}${i === best && snapshots.length > 1 ? ' · La plus complète' : ''}</option>`).join('');
    const keys = declarationMemoryFields[kind];
    const items = choices.map((row,i) => {
        const title = keys.map(k => row[k]).filter(Boolean).join(' · ');
        return `<label><input type="checkbox" data-choice="${i}"><span dir="auto">${escapeHTML(title)}</span></label>`;
    }).join('');
    return `<details class="decl-memory" id="declaration-memory"><summary>Historique${choices.length ? ' · ' + choices.length + ' ' + (choices.length === 1 ? label.slice(0,-1) : label) : ''}</summary>
        ${items ? `<div class="memory-tools">
          ${choices.length > 5 ? '<input type="search" id="declaration-filter" aria-label="Filtrer les suggestions" placeholder="Rechercher…">' : ''}
          <div class="memory-choices">${items}</div>
          <div class="memory-actions"><button type="button" data-command="select-memory">Tout cocher</button>
            <button type="button" data-command="add-memory" disabled>Ajouter</button></div></div>` : ''}
        <div class="memory-reuse">
          <label>Copier une fiche avec ses valeurs<select id="declaration-copy-date">${options}</select></label>
          <button type="button" data-command="copy-memory">Reprendre</button>
        </div>
        <small>La copie garde la date choisie. Les archives restent intactes.</small>
    </details>`;
}

function updateMemoryChoices() {
    const list = declarationEl('memory');
    const boxes = [...list.querySelectorAll('input[data-choice]')];
    const search = nameKey(declarationEl('filter')?.value);
    for (const box of boxes) box.parentElement.hidden = !nameKey(box.parentElement.textContent).includes(search);
    const count = boxes.filter(input => input.checked).length;
    const add = list.querySelector('[data-command=add-memory]');
    add.textContent = count ? `Ajouter (${count})` : 'Ajouter';
    add.disabled = !count;
    const visible = boxes.filter(box => !box.parentElement.hidden);
    const select = list.querySelector('[data-command=select-memory]');
    select.disabled = !visible.length;
    select.textContent = visible.every(box => box.checked) ? 'Tout décocher' : 'Tout cocher';
}

// Native Android WebView doesn't consistently expose datalist. Keep explicit choices next to the row.
function engineHistory(row, memory) {
    if (!memory?.choices.length) return '';
    const providers = [...new Set(memory.choices.map(r => r.provider).filter(Boolean))];
    const machines = memory.choices.map((r,i) => ({r,i})).filter(({r}) =>
        (!row.provider.trim() || nameKey(r.provider) === nameKey(row.provider)) && (r.machine || r.plate));
    const providerSelect = providers.length ? `<select aria-label="Prestataires précédents" data-recent="provider"><option value="">Prestataires</option>${providers.map(name =>
        `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('')}</select>` : '';
    return `<div class="engine-memory">${providerSelect}<select data-recent="machine" aria-label="Engins précédents" ${machines.length ? '' : 'disabled'}>
        <option value="">Engins (${machines.length})</option>${machines.map(({r,i}) =>
            `<option value="${i}">${escapeHTML([r.machine,r.plate,r.provider,r.operation].filter(Boolean).join(' · '))}</option>`).join('')}</select></div>`;
}

function chooseEngine(el) {
    const {memory,card} = customDesk;
    const wrapper = el.closest('[data-row]');
    const row = card.rows[Number(wrapper.dataset.row)];
    if (el.dataset.recent === 'provider') {
        if (nameKey(row.provider) !== nameKey(el.value) && (row.machine || row.plate) &&
            !confirm('Changer de prestataire et effacer la machine et le matricule de cette ligne ?')) {
            el.value = '';
            return;
        }
        if (nameKey(row.provider) !== nameKey(el.value)) row.plate = row.machine = '';
        row.provider = el.value;
    } else {
        const item = memory.choices[Number(el.value)];
        Object.assign(row, { provider:item.provider, machine:item.machine, plate:item.plate });
        if (!row.operation && !row.quantity) Object.assign(row, { operation:item.operation, unit:item.unit });
    }
    for (const input of wrapper.querySelectorAll('[data-key]')) input.value = row[input.dataset.key];
    wrapper.querySelector('.engine-memory').outerHTML = engineHistory(row,memory);
    saveCustomCard();
    refreshDeclarationState();
}
