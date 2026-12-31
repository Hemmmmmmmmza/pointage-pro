let customDesk = null;
const customEl = name => document.getElementById('custom-' + name);

function openCustomCards(archived = false) {
    if (!archived && !ensureWorkingDay()) return;
    const version = archived ? archivedView.versions[Number(document.getElementById('archive-version').value || 0)] : null;
    const raw = archived ? cloneData(version.raw) : appData;
    const date = archived ? archivedView.date : workingDate;
    const stats = version?.stats || summarizeDraft(raw);
    customDesk = { archived, raw, date, stats, data: customDailyData(raw, stats) };
    setCardMode('custom');
    customEl('new').hidden = archived;
    customEl('scope').textContent = (archived ? 'Archives · ' : '') + atlasDate(date);
    document.querySelector('[data-custom-tab="edit"]').hidden = archived;
    const modal = document.getElementById('customModal');
    modal.showModal();
    chooseCustomCard(Math.max(0, raw.customCards.length - 1));
}

function customChoices() {
    const { card, index, raw } = customDesk;
    const select = customEl('choice');
    const cards = index === raw.customCards.length ? [...raw.customCards, card] : raw.customCards;
    select.replaceChildren(...cards.map((item, i) => new Option(item.title.trim() || 'Fiche ' + (i + 1), i)));
    select.value = index;
    select.disabled = cards.length < 2;
    customEl('new').disabled = customEl('delete').disabled = customEl('clone').disabled = index === raw.customCards.length;
}

function chooseCustomCard(index) {
    const desk = customDesk;
    desk.index = index;
    desk.card = desk.raw.customCards[index] || newCustomCard();
    customChoices();
    customEl('status').classList.remove('save-error');
    customEl('status').textContent = '';
    customEl('settings').open = false;
    if (!desk.archived) {
        customEl('title').value = desk.card.title;
        customEl('format').value = desk.card.format;
        for (const field of ['date','farm','signature']) customEl(field).checked = desk.card[field];
        const sources = customEl('source');
        sources.replaceChildren(new Option('Ajouter des données du jour', ''));
        const addGroup = (text, keys) => {
            const group = document.createElement('optgroup');
            group.label = text;
            for (const key of keys) group.append(new Option(customSourceLabel(key), key));
            if (group.childElementCount) sources.append(group);
        };
        addGroup('Chiffres', ['total','mo','pf','ff','guards','subTotal','subSupervision','production']);
        addGroup('Listes et totaux', ['workforce','teams','subTeams','operations','transport','half','harvest','yield','residents','noTransport']);
        addGroup('Mouvements', ['hires','incoming','outgoing']);
        addGroup('Une opération', [...desk.data.keys()].filter(key => key.startsWith('operation:')));
        renderCustomRows();
    }
    customTab(desk.archived ? 'preview' : 'edit');
}

function saveCustomCard(removing = false) {
    const { raw, card, index, date, archived } = customDesk;
    const status = customEl('status');
    if (archived) return false;
    if (raw !== appData || workingDate !== date) {
        status.classList.add('save-error');
        status.textContent = 'Journée modifiée. Rouvrez la fiche pour reprendre la saisie.';
        return false;
    }
    if (customDesk.kind) raw.declarations[customDesk.kind] = card;
    else if (!removing) raw.customCards[index] = card;
    const ok = writeTransaction({ [STORAGE.draft]: JSON.stringify(raw), [STORAGE.closed]: null });
    status.classList.toggle('save-error', !ok);
    status.textContent = ok ? 'Enregistré sur cet appareil' : 'Non enregistré. Vérifiez le stockage avant de fermer.';
    if (ok) { unsavedChanges = false; savedStatus(); }
    if (!removing && !customDesk.kind) customChoices();
    return ok;
}

function createCustomCard(duplicate = false) {
    const desk = customDesk;
    if (desk.archived || desk.index === desk.raw.customCards.length) return;
    const copy = duplicate && cloneData(desk.card);
    chooseCustomCard(desk.raw.customCards.length);
    if (copy) {
        copy.title = ('Copie · ' + (copy.title.trim() || 'Fiche')).slice(0, 150);
        desk.card = copy;
        if (!saveCustomCard()) {
            desk.raw.customCards.pop();
            desk.card = newCustomCard();
            customChoices();
            return;
        }
        chooseCustomCard(desk.index);
    }
    customEl('title').focus();
    customEl('title').select();
}

function deleteCustomCard() {
    const {raw, index, archived, card} = customDesk;
    if (archived || !confirm('Supprimer « ' + (card.title.trim() || 'Fiche') + ' » et son modèle ? Les archives seront conservées.')) return;
    raw.customCards.splice(index, 1);
    if (!saveCustomCard(true)) {
        raw.customCards.splice(index, 0, card);
        return;
    }
    chooseCustomCard(Math.max(0, index - 1));
}

function renderCustomRows() {
    const {card, data} = customDesk;
    const button = (action, icon, title, disabled = false) =>
        '<button type="button" class="icon-button" data-action="' + action + '" aria-label="' + title + '" title="' + title + '"'
        + (disabled ? ' disabled' : '') + '><i class="ui-icon icon-' + icon + '" aria-hidden="true"></i></button>';
    customEl('rows').innerHTML = card.rows.map((row, i) => {
        const input = (key, placeholder) => '<input dir="auto" data-field="' + key + '" maxlength="' + (key === 'label' ? 150 : 2000)
            + '" aria-label="' + escapeHTML(placeholder) + '" placeholder="' + escapeHTML(placeholder) + '" value="' + escapeHTML(row[key]) + '">';
        let fields;
        if (row.kind === 'field') fields = input('label','Libellé') + input('value','Valeur');
        if (row.kind === 'heading') fields = input('label','Titre de section');
        if (row.kind === 'note') fields = '<textarea dir="auto" rows="2" data-field="value" maxlength="2000" aria-label="Note" placeholder="Votre note…">' + escapeHTML(row.value) + '</textarea>';
        if (row.kind === 'auto') {
            const source = customSourceLabel(row.source);
            const item = data.get(row.source);
            const detail = item?.value || (item?.rows ? 'Liste du jour' : 'Sans donnée • masqué');
            fields = '<div class="custom-live"><small>' + escapeHTML(source) + ' · ' + escapeHTML(detail) + '</small>' + input('label', source) + '</div>';
        }
        return '<div class="custom-row" data-index="' + i + '" data-kind="' + row.kind + '" data-hidden="' + row.hidden + '">'
            + '<div class="custom-line"><div class="custom-fields">' + fields + '</div>'
            + '<button type="button" data-action="tools" class="icon-button" aria-label="Options de la ligne ' + (i+1)
            + '" aria-expanded="false">' + (row.hidden ? '<i class="ui-icon icon-eye-off"></i>' : '•••') + '</button></div>'
            + '<div class="custom-tools" hidden>' + button('up','arrow-up','Monter', i === 0)
            + button('down','arrow-down','Descendre', i === card.rows.length-1)
            + button('toggle', row.hidden ? 'eye' : 'eye-off', row.hidden ? 'Afficher' : 'Masquer')
            + button('duplicate','copy','Dupliquer la ligne') + button('remove','trash-2','Supprimer la ligne') + '</div></div>';
    }).join('');
}

function addCustomRow(kind, source = '') {
    const {card, archived} = customDesk;
    if (archived) return;
    const first = card.rows[0];
    if (kind !== 'field' && card.rows.length === 1 && first.kind === 'field' && !first.label && !first.value) card.rows.pop();
    card.rows.push(customRow(kind, source));
    customEl('source').value = '';
    renderCustomRows();
    saveCustomCard();
    const last = customEl('rows').lastElementChild;
    last.scrollIntoView({block:'center'});
    if (kind !== 'auto') last.querySelector('[data-field]').focus();
}

function toggleCustomTools(element) {
    const tools = element.querySelector('.custom-tools');
    const open = tools.hidden;
    for (const other of customEl('rows').querySelectorAll('.custom-tools:not([hidden])')) {
        other.hidden = true;
        other.parentElement.querySelector('[data-action="tools"]').setAttribute('aria-expanded','false');
    }
    tools.hidden = !open;
    element.querySelector('[data-action="tools"]').setAttribute('aria-expanded', String(open));
}

customEl('rows').addEventListener('click', event => {
    const target = event.target.closest('button[data-action]');
    if (!target || !customDesk || customDesk.archived) return;
    const action = target.dataset.action;
    const element = target.closest('[data-index]');
    if (action === 'tools') return toggleCustomTools(element);
    const i = Number(element.dataset.index);
    const rows = customDesk.card.rows;
    let next = i;
    if (action === 'remove') rows.splice(i, 1);
    if (action === 'duplicate') rows.splice(next = i + 1, 0, {...rows[i]});
    if (action === 'toggle') rows[i].hidden = !rows[i].hidden;
    if (action === 'up' || action === 'down') {
        next = i + (action === 'up' ? -1 : 1);
        if (next < 0 || next >= rows.length) return;
        [rows[next], rows[i]] = [rows[i], rows[next]];
    }
    renderCustomRows();
    saveCustomCard();
    const moved = customEl('rows').children[next];
    if (moved && ['up','down'].includes(action)) {
        toggleCustomTools(moved);
        moved.scrollIntoView({block:'nearest'});
    }
});

customEl('editor').addEventListener('input', event => {
    if (!customDesk || customDesk.archived) return;
    const el = event.target;
    const {card} = customDesk;
    if (el.dataset.field) {
        card.rows[Number(el.closest('[data-index]').dataset.index)][el.dataset.field] = el.value;
    } else if (el.id === 'custom-title') card.title = el.value;
    else if (el.id === 'custom-format') card.format = el.value;
    else if (el.type === 'checkbox') card[el.id.slice(7)] = el.checked;
    else return;
    saveCustomCard();
});

function customTab(tab) {
    const desk = customDesk;
    if (!desk || (desk.archived && tab === 'edit')) return;
    desk.tab = tab;
    for (const button of document.querySelectorAll('[data-custom-tab]')) {
        button.setAttribute('aria-pressed', String(button.dataset.customTab === tab));
    }
    customEl('editor').hidden = tab !== 'edit' || Boolean(desk.kind);
    document.getElementById('declaration-editor').hidden = tab !== 'edit' || !desk.kind;
    customEl('output').hidden = tab === 'edit';
    if (tab !== 'edit') updateCustomPreview();
    document.getElementById('customModal').scrollTop = 0;
}

function customResult() {
    const { raw, card, data, date, stats } = customDesk;
    if (customDesk.kind) return declarationResult(customDesk);
    return customOutput(card, data, date, reportIdentity(raw, stats));
}

function resizeCustomPreview() {
    const host = customEl('preview');
    const page = host.firstElementChild;
    if (!customDesk || !page || !host.clientWidth) return;
    const {width, height} = layoutVoucher(page, customDesk.card.format);
    const ratio = host.clientWidth / width;
    page.style.transform = 'scale(' + ratio + ')';
    host.style.height = Math.ceil(height * ratio) + 'px';
}

function updateCustomPreview() {
    const result = customResult();
    const host = customEl('preview');
    host.hidden = !result || customDesk.tab !== 'preview';
    customEl('message').hidden = !result || customDesk.tab !== 'text';
    customEl('message').textContent = result?.text || '';
    customEl('empty').hidden = Boolean(result);
    for (const button of document.querySelectorAll('.custom-exports button')) button.disabled = !result;
    host.innerHTML = host.hidden ? '' : result.html;
    if (!host.hidden) {
        resizeCustomPreview();
        document.fonts.ready.then(resizeCustomPreview);
    }
}

window.addEventListener('resize', resizeCustomPreview);

async function exportCustomCard(action, button) {
    const desk = customDesk;
    if (!desk || !customResult()) return;
    const hint = customEl('status');
    button.disabled = true;
    try {
        const {card, raw, stats, archived} = desk;
        const date = desk.kind ? card.date || desk.date : desk.date;
        const identity = reportIdentity(raw, stats);
        if ((card.farm && !identity.farm) || (card.signature && !identity.signature)) {
            const report = await identifyExport({raw, stats}, date, !archived, desk.date);
            if (!report || customDesk !== desk) return;
            if (archived) raw.headerInfo = report.raw.headerInfo;
            updateCustomPreview();
        }
        const {text, html} = customResult();
        if (action === 'share') {
            if (window.PointageAndroid?.shareText) return window.PointageAndroid.shareText(text);
            if (navigator.share) return await navigator.share({text});
        }
        if (action !== 'png') {
            await copyVoucherText(text, document.getElementById('customModal'));
            hint.textContent = 'Message copié.';
            return;
        }
        const box = document.createElement('div');
        box.innerHTML = html;
        const page = box.firstElementChild;
        document.getElementById('temp-download-container').append(page);
        try {
            await document.fonts.ready;
            const {width, height, pixelWidth, pixelHeight} = layoutVoucher(page, card.format);
            const canvas = document.createElement('canvas');
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
            await html2canvas(page, {canvas, width, height, scale: pixelWidth / width, backgroundColor:null, windowWidth:Math.max(500, width)});
            const name = (card.title.trim() || declarationKinds[desk.kind]?.title || '').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 50).replace(/^-|-$/g, '');
            await saveCanvas(canvas, 'fiche-' + (name || desk.index + 1) + '-' + date.replaceAll('/', '-') + '-' + Date.now() + '.png');
        } finally { page.remove(); }
    } catch (error) {
        if (error.name !== 'AbortError') hint.textContent = 'Export impossible. ' + error.message;
    } finally { button.disabled = false; }
}
