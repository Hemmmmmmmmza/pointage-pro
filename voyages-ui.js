const bonElement = id => document.getElementById(id);
let voucherDesk;
let tripEdit;

function openVouchers(archived = false) {
    if (!archived && !ensureWorkingDay()) return;
    const version = archived ? archivedView.versions[Number(bonElement('archive-version').value || 0)] : null;
    const raw = archived ? cloneData(version.raw) : appData;
    const index = Math.max(0, raw.vouchers.length - 1);
    voucherDesk = { archived, date: archived ? archivedView.date : workingDate, raw, stats: version?.stats, index, no: 0 };
    bonElement('voucher-settings').open = false;
    if (!bonElement('voucherModal').open) bonElement('voucherModal').showModal();
    bonElement('voucherModal').scrollTop = 0;
    showVoucherText(false);
    selectVoucher(index);
}

function activeVoucher() { return voucherDesk.raw.vouchers[voucherDesk.index]; }

function showVoucherDate(label, editable) {
    const button = bonElement('voucher-date-button');
    button.disabled = !editable;
    button.setAttribute('aria-label', (editable ? 'Modifier la date du bon · ' : '') + label);
    bonElement('voucher-date').textContent = label;
}

function showTripDate() {
    const farm = voucherDesk.recent?.farm;
    bonElement('trip-date').textContent = 'Bon du ' + [atlasDate(tripEdit.deliveryDate), farm].filter(Boolean).join(' · ');
    bonElement('trip-form').elements.title.oninput();
}

function openVoucherDate(inTrip = false) {
    const series = inTrip ? tripEdit.series : activeVoucher();
    const value = inTrip ? tripEdit.deliveryDate : voucherDate(series, voucherDesk.date);
    const modal = bonElement('voucherDateModal');
    modal.dataset.inTrip = String(inTrip);
    const count = (series?.trips.length || 0) + (inTrip && !tripEdit.trip ? 1 : 0);
    bonElement('voucher-date-scope').textContent = count > 1
        ? 'Cette date s’applique aux ' + count + ' voyages de ce bon et au récapitulatif.'
        : 'Cette date s’applique à ce bon et à son récapitulatif.';
    const input = bonElement('voucher-date-input');
    input.value = value.split('/').reverse().join('-');
    const buttons = [bonElement('voucher-yesterday'), bonElement('voucher-now')];
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
    const dates = [yesterday, today];
    input.oninput = input.onchange = () => {
        bonElement('voucher-date-error').hidden = true;
        buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(input.value === isoLocalDate(dates[i]))));
        const formatted = input.value.split('-').reverse().join('/');
        bonElement('voucher-date-apply').textContent = validDate(formatted)
            ? 'Appliquer · ' + atlasDate(formatted) : 'Appliquer';
    };
    buttons.forEach((button, i) => {
        const day = document.createElement('small');
        day.textContent = dates[i].toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
        button.replaceChildren(i ? 'Aujourd’hui' : 'Hier', day);
        button.onclick = () => { input.value = isoLocalDate(dates[i]); input.oninput(); };
    });
    input.oninput();
    modal.showModal();
}

function applyVoucherDate() {
    const modal = bonElement('voucherDateModal');
    const date = bonElement('voucher-date-input').value.split('-').reverse().join('/');
    const error = bonElement('voucher-date-error');
    if (!validDate(date)) {
        error.textContent = 'Vérifiez la date du bon.';
        error.hidden = false;
        return;
    }
    if (modal.dataset.inTrip === 'true') {
        // Cancelling the trip form must also discard this provisional date.
        tripEdit.deliveryDate = date;
        showTripDate();
        modal.close();
        return;
    }
    const series = activeVoucher();
    if (date === voucherDate(series, voucherDesk.date)) return modal.close();
    if (voucherTitleTaken(voucherDesk.raw.vouchers, series, series.title, date, voucherDesk.date)) {
        error.textContent = 'Un bon du même titre existe déjà à cette date. Modifiez le titre pour les distinguer.';
        error.hidden = false;
        return;
    }
    replaceVoucher(series, { ...series, deliveryDate: date }, voucherDesk.no, 'voucherDateModal');
}

function openRecapTitle() {
    const series = activeVoucher();
    const temporary = voucherDesk.archived && !voucherDesk.recent;
    const input = bonElement('recap-title-input');
    input.placeholder = voucherKinds[series.kind].recapTitle;
    input.value = voucherRecapTitle(series);
    bonElement('recap-title-note').textContent = temporary
        ? 'Pour cet export uniquement. La version archivée reste inchangée.'
        : 'Ce titre apparaît sur la carte et dans le message WhatsApp. Les voyages gardent leur titre.';
    bonElement('recap-title-save').textContent = temporary ? 'Appliquer' : 'Enregistrer';
    bonElement('recap-title-error').hidden = true;
    bonElement('recapTitleModal').showModal();
    input.focus();
    input.select();
}

function resetRecapTitle() {
    const input = bonElement('recap-title-input');
    input.value = input.placeholder;
    input.focus();
    input.select();
}

function saveRecapTitle() {
    const series = activeVoucher();
    const title = bonElement('recap-title-input').value.trim();
    const updated = { ...series };
    if (title && title !== voucherKinds[series.kind].recapTitle) updated.recapTitle = title;
    else delete updated.recapTitle;
    const modal = bonElement('recapTitleModal');
    if (series.recapTitle === updated.recapTitle) return modal.close();
    if (voucherDesk.archived && !voucherDesk.recent) {
        // The archive viewer holds a private copy of the selected revision.
        voucherDesk.raw.vouchers[voucherDesk.index] = updated;
        modal.close();
        updateVoucherPreview();
        return;
    }
    replaceVoucher(series, updated, 0, 'recapTitleModal');
}

function selectVoucher(index) {
    voucherDesk.index = index;
    const trips = activeVoucher()?.trips;
    voucherDesk.moveNo = null;
    voucherDesk.no = trips?.length === 1 ? trips[0].no : 0;
    renderVoucher();
}

function startVoucher() {
    showVoucherDate(atlasDate(voucherDesk.date), false);
    bonElement('voucher-kinds').hidden = false;
    bonElement('voucher-cancel').hidden = !activeVoucher();
    bonElement('voucher-content').hidden = bonElement('voucher-bar').hidden = true;
    const targets = findRecentBons();
    bonElement('recent-vouchers').hidden = bonElement('new-voucher-label').hidden = !targets.length;
    listRecentBons(bonElement('recent-list'), targets);
    bonElement('voucherModal').scrollTop = 0;
}

function findRecentBons(series) {
    try {
        const history = readHistory();
        if (!series) voucherDesk.templates = voucherTemplates(history, workingDate, appData, activeVoucher());
        return recentVouchers(history, workingDate, series, reportIdentity(appData).farm);
    } catch (error) {
        storageError(error);
        return [];
    }
}

function recentDate(target) {
    return [atlasDate(voucherDate(target.series, target.date)), target.farm].filter(Boolean).join(' · ');
}

function openRecentBon(target, no = 0) {
    voucherDesk = { archived: true, recent: target, date: target.date, index: target.index,
        raw: cloneData(target.raw), stats: target.stats, no };
    bonElement('voucher-settings').open = false;
    showVoucherText(true);
    renderVoucher();
    bonElement('voucherModal').scrollTop = 0;
}

function listRecentBons(host, targets, move = null) {
    host.replaceChildren();
    const limit = move ? 1 : 2;
    for (const target of targets) {
        const { series } = target;
        const row = document.createElement('div');
        row.className = 'recent-row';
        row.hidden = host.childElementCount >= limit;
        const info = document.createElement('button');
        info.type = 'button';
        info.className = 'recent-info';
        const title = document.createElement('strong');
        const detail = document.createElement('small');
        info.append(title, detail);
        const quantity = voucherTotal(series);
        const count = series.trips.length;
        const trips = count === 1 ? 'Voyage ' + tripNumber(series.trips[0].no) : count + ' voyages';
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'btn btn-add';
        if (move) {
            const plan = planVoucherMove(target, move.trip);
            const total = voucherTotal(plan.updated);
            title.textContent = recentDate(target);
            detail.textContent = [trips, quantity].filter(Boolean).join(' · ') + (total ? ' → ' + total : '');
            action.textContent = 'Rattacher';
            info.onclick = action.onclick = () => confirmVoucherMove(target, move, plan);
        } else {
            title.textContent = series.title;
            detail.textContent = recentDate(target);
            const stats = document.createElement('small');
            stats.textContent = [trips, quantity].filter(Boolean).join(' · ');
            info.append(stats);
            info.onclick = () => openRecentBon(target);
            const next = nextTripNumber(series);
            action.hidden = !next;
            action.textContent = '+ Voyage ' + tripNumber(next);
            action.onclick = () => { openRecentBon(target); editTrip(); };
        }
        action.setAttribute('aria-label', action.textContent + ' · ' + series.title + ' · ' + recentDate(target));
        row.append(info, action);
        host.append(row);
    }
    if (targets.length > limit) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'recent-more';
        more.textContent = 'Autres bons (' + (targets.length - limit) + ')';
        more.onclick = () => {
            for (const row of host.children) row.hidden = false;
            more.remove();
        };
        host.append(more);
    }
}

function renderRecapChoices(series) {
    const panel = bonElement('recap-recent');
    const source = bonElement('recap-source');
    const list = bonElement('recap-targets');
    panel.hidden = true;
    source.onchange = null;
    list.replaceChildren();
    if (voucherDesk.archived || voucherDesk.no) return;
    const targets = findRecentBons(series);
    if (!targets.length) return;
    panel.hidden = false;
    const trips = series.trips;
    source.hidden = trips.length === 1;
    bonElement('recap-link-heading').textContent = source.hidden
        ? 'Rattacher ce voyage à un bon récent' : 'Rattacher un voyage à un bon récent';
    source.replaceChildren(...trips.map(trip => new Option(['Voyage ' + tripNumber(trip.no),
        trip.amountMilli !== null && voucherAmount(trip.amountMilli, series.unit), trip.plate].filter(Boolean).join(' · '), trip.no)));
    source.value = String(trips.find(t => t.no === voucherDesk.moveNo)?.no ?? trips.at(-1).no);
    source.onchange = () => {
        const trip = trips.find(t => t.no === Number(source.value));
        listRecentBons(list, targets, { series, trip, date: voucherDesk.date });
    };
    source.onchange();
}

function confirmVoucherMove(target, move, plan) {
    const total = voucherTotal(plan.updated);
    const duplicate = target.series.trips.some(t => stableData({ ...t, no: move.trip.no }) === stableData(move.trip));
    const question = [
        'Déplacer « ' + target.series.title + ' » du ' + voucherDate(move.series, move.date) + ' vers le ' + recentDate(target) + ' ?',
        'Voyage ' + tripNumber(move.trip.no) + (move.trip.amountMilli === null ? '' : ' · ' +
            voucherAmount(move.trip.amountMilli, move.series.unit)) + ' → Voyage ' + tripNumber(plan.no),
        total && 'Nouveau total : ' + total,
        duplicate && 'Attention, un voyage avec les mêmes données existe déjà dans ce bon.',
        'Ce voyage sera retiré de la saisie du jour.'
    ].filter(Boolean).join('\n');
    if (!confirm(question)) return;
    try {
        const saved = saveRecentVoucher(target, null, move);
        openRecentBon(saved);
        renderArchiveList();
    } catch (error) { alert(error.message); }
}

function renderVoucher() {
    const { date, archived, raw, index, no, recent } = voucherDesk;
    const series = activeVoucher();
    if (!series) return startVoucher();
    const label = atlasDate(voucherDate(series, date)) + (archived ? ' · Archives' : '');
    showVoucherDate(recent ? recentDate(recent) : label, !archived || recent);
    bonElement('voucher-kinds').hidden = true;
    bonElement('voucher-content').hidden = bonElement('voucher-bar').hidden = false;
    bonElement('recent-list').replaceChildren();
    bonElement('voucher-new').hidden = archived;
    const readOnly = archived && !recent;
    bonElement('voucher-actions').hidden = readOnly && Boolean(no);
    bonElement('voucher-series').hidden = Boolean(recent);
    bonElement('recent-title').hidden = bonElement('voucher-today').hidden = !recent;
    bonElement('recent-title').textContent = series.title;
    bonElement('trip-add').hidden = readOnly || !nextTripNumber(series);
    bonElement('recap-title-edit').hidden = Boolean(no);
    bonElement('voucher-series').replaceChildren(...raw.vouchers.map((item, i) => {
        const day = voucherDate(item, date);
        const needsDate = raw.vouchers.some(other => item !== other && nameKey(other.title) === nameKey(item.title));
        return new Option((needsDate ? day + ' · ' : '') + item.title, String(i));
    }));
    bonElement('voucher-series').value = String(index);
    const buttons = [[0, 'Récap.'], ...series.trips.map(trip => [trip.no, 'Voyage ' + tripNumber(trip.no)])];
    bonElement('voucher-trips').replaceChildren(...buttons.map(([value, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(value === no));
        button.onclick = () => {
            if (voucherDesk.no) voucherDesk.moveNo = voucherDesk.no;
            voucherDesk.no = value;
            renderVoucher();
            bonElement('voucher-trips').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        };
        return button;
    }));
    const tabs = bonElement('voucher-trips');
    const active = tabs.querySelector('[aria-pressed="true"]');
    if (!no) tabs.scrollLeft = 0;
    else if (active) tabs.scrollLeft += active.getBoundingClientRect().left - tabs.getBoundingClientRect().left
        - (tabs.clientWidth + tabs.firstElementChild.offsetWidth - active.offsetWidth) / 2;
    bonElement('trip-edit').hidden = !no;
    renderRecapChoices(series);
    bonElement('voucher-scope').textContent = no ? 'Champs des voyages individuels' : 'Champs du récapitulatif';
    const fields = Object.entries(voucherFields).filter(([key]) => {
        if (['count', 'total'].includes(key)) return !no && (key === 'count' || series.trips.some(t => t.amountMilli !== null));
        if (key === 'number') return true;
        if (key === 'extra') return series.trips.some(t => t.extra.length);
        const prop = ['amount', 'reject'].includes(key) ? key + 'Milli' : key;
        return series.trips.some(trip => trip[prop] !== null && trip[prop] !== '');
    });
    const hidden = series.hidden[no ? 'one' : 'all'];
    bonElement('voucher-fields').innerHTML = fields.map(([key, label]) =>
        '<label class="check-row"><input type="checkbox" value="' + key + '"' + (hidden.includes(key) ? '' : ' checked') + '>' +
        (key === 'amount' ? voucherKinds[series.kind].amount : label) + '</label>').join('');
    updateVoucherPreview();
}

function setVoucherField(input) {
    const series = activeVoucher();
    const key = voucherDesk.no ? 'one' : 'all';
    const previous = series.hidden[key];
    series.hidden[key] = input.checked ? previous.filter(field => field !== input.value) : [...previous, input.value];
    if (!voucherDesk.archived && !saveVouchers()) {
        series.hidden[key] = previous;
        input.checked = !input.checked;
    }
    updateVoucherPreview();
}

function showVoucherText(text) {
    bonElement('voucher-show-card').setAttribute('aria-pressed', String(!text));
    bonElement('voucher-show-message').setAttribute('aria-pressed', String(text));
    bonElement('voucher-preview').hidden = text;
    bonElement('voucher-message').hidden = !text;
    if (!text) sizeVoucherPreview(bonElement('voucher-preview'));
}

// Use one measured layout for the settings example, in-app card and PNG.
// Widen the working canvas for long recaps instead of cutting off the last rows.
function layoutVoucher(card, format) {
    card.dataset.format = format;
    const sheet = card.firstElementChild;
    sheet.style.minHeight = '';
    card.style.width = '320px';
    let width = 320;
    let height;
    if (format === 'auto') {
        height = sheet.offsetHeight + 1;
    } else {
        const ratio = format === 'portrait' ? 1.25 : 1;
        // Multiples of four produce exact integer dimensions for either ratio.
        let low = format === 'portrait' ? 68 : 78;
        let high = Math.max(low, Math.ceil((sheet.offsetHeight + 2) / ratio / 4), 80);
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            card.style.width = mid * 4 + 'px';
            if (sheet.offsetHeight + 1 <= mid * 4 * ratio) high = mid;
            else low = mid + 1;
        }
        width = low * 4;
        card.style.width = width + 'px';
        // A new grid column can wrap long custom fields onto extra lines.
        while (sheet.offsetHeight > width * ratio) {
            width = Math.ceil((sheet.offsetHeight + 1) / ratio / 4) * 4;
            card.style.width = width + 'px';
        }
        height = width * ratio;
    }
    sheet.style.minHeight = height + 'px';
    // Keep very long auto-sized receipts within mobile canvas limits.
    const pixelWidth = Math.min(1080, Math.floor(16384 * width / height));
    const pixelHeight = Math.round(pixelWidth * height / width);
    return { width, height, pixelWidth, pixelHeight };
}

function sizeVoucherPreview(host) {
    const card = host.firstElementChild;
    if (!card || !host.clientWidth) return;
    const format = voucherFormat();
    const { width, height, pixelWidth, pixelHeight } = layoutVoucher(card, format);
    const scale = parseFloat(getComputedStyle(host).width) / width;
    card.style.transform = 'scale(' + scale + ')';
    host.style.height = Math.ceil(height * scale) + 'px';
    if (host.id === 'format-preview') {
        bonElement('format-dimensions').textContent = format === 'auto'
            ? 'Hauteur variable' : pixelWidth + ' × ' + pixelHeight + ' px';
    }
}

function previewVoucher(host, html) {
    host.innerHTML = html;
    sizeVoucherPreview(host);
    document.fonts.ready.then(() => sizeVoucherPreview(host));
}

function renderVoucherFormat() {
    const format = voucherFormat();
    for (const button of document.querySelectorAll('#voucher-formats button')) {
        button.setAttribute('aria-pressed', String(button.dataset.format === format));
    }
    // This example never enters the user's draft or archives.
    const example = {
        title: 'Myrtilles', kind: 'shipment', unit: 'kg', hidden: voucherDefaults('shipment'),
        trips: [{ no: 2, variety: 'E.S', plate: '12345-A-34', departure: '16:02',
            amountMilli: 369000, rejectMilli: 80000, extra: [] }]
    };
    const identity = reportIdentity(appData);
    const farm = identity.farm ? identity : reportIdentity({ headerInfo: { domaine: 'Q15' } });
    previewVoucher(bonElement('format-preview'), voucherCard(voucherContent(example, 2), workingDate || localDate(), farm));
}

function chooseVoucherFormat(button) {
    bonElement('format-error').hidden = saveVoucherFormat(button.dataset.format);
    renderVoucherFormat();
    bonElement('voucher-format-panel').scrollIntoView({ block: 'nearest' });
}

function updateVoucherPreview() {
    const { no, raw, stats } = voucherDesk;
    const date = voucherDate(activeVoucher(), voucherDesk.date);
    const identity = reportIdentity(raw, stats);
    const content = voucherContent(activeVoucher(), no);
    const host = bonElement('voucher-preview');
    previewVoucher(host, voucherCard(content, date, identity));
    bonElement('voucher-message').textContent = voucherMessage(content, date, identity.farm);
    bonElement('voucher-hint').textContent = content.emptyItem ? 'Un voyage ne contient aucun champ visible.'
        : content.missingTotal ? 'Total masqué. Il manque une quantité.'
        : !identity.farm ? 'Indiquez la ferme au premier export.' : '';
    for (const button of bonElement('voucher-exports').querySelectorAll('button')) button.disabled = content.emptyItem;
}

document.addEventListener('DOMContentLoaded', () => {
    const sizes = new WeakMap();
    const observer = new ResizeObserver(entries => {
        for (const { target, contentRect } of entries) {
            if (sizes.get(target) === contentRect.width) continue;
            sizes.set(target, contentRect.width);
            if (contentRect.width) sizeVoucherPreview(target);
        }
    });
    for (const id of ['voucher-preview', 'format-preview']) observer.observe(bonElement(id));
});

function saveVouchers() {
    if (voucherDesk.archived || appData !== voucherDesk.raw || voucherDesk.date !== workingDate || workingDate !== localDate()) {
        alert('La journée a changé. Fermez les bons puis rouvrez-les avant de saisir un voyage.');
        return false;
    }
    if (!saveAndCalc()) {
        alert('Enregistrement impossible. Vérifiez le stockage avant de réessayer.');
        return false;
    }
    return true;
}

function editTrip(newKind = null, edit = false) {
    const { archived, recent } = voucherDesk;
    if (archived && (!recent || newKind)) return;
    const series = newKind ? null : activeVoucher();
    const kind = newKind || series.kind;
    const trip = edit ? series.trips.find(row => row.no === voucherDesk.no) : null;
    const template = series ?? voucherDesk.templates?.get(kind);
    const details = trip ?? lastVoucherTrip(template);
    tripEdit = { series, kind, trip, deliveryDate: voucherDate(series, voucherDesk.date) };
    const form = bonElement('trip-form');
    form.reset();
    const fields = form.elements;
    bonElement('trip-heading').textContent = edit ? 'Modifier le voyage' : !series ? 'Nouveau bon' : 'Ajouter un voyage';
    fields.title.value = template?.title ?? voucherKinds[kind].title;
    fields.title.oninput = () => {
        bonElement('trip-title-hint').hidden = !newKind || !voucherTitleTaken(
            voucherDesk.raw.vouchers, series, fields.title.value, tripEdit.deliveryDate, voucherDesk.date);
    };
    showTripDate();
    fields.unit.value = template?.unit ?? voucherKinds[kind].unit;
    fields.unit.readOnly = kind === 'shipment' || Boolean(series?.trips.some(item => item !== trip && item.amountMilli !== null));
    fields.unit.required = kind !== 'custom';
    fields.no.value = trip?.no ?? (series ? nextTripNumber(series) : 1);
    fields.plate.value = details?.plate ?? '';
    fields.departure.value = details?.departure ?? '';
    fields.variety.value = details?.variety ?? '';
    fields.variety.placeholder = 'Facultatif';
    bonElement('trip-variety').hidden = bonElement('trip-reject').hidden = kind !== 'shipment';
    bonElement('trip-amount-label').textContent = kind === 'shipment' ? 'Export (kg)' : 'Qté';
    fields.amount.inputMode = /^pots?$/i.test(fields.unit.value) ? 'numeric' : 'decimal';
    fields.amount.value = trip?.amountMilli == null ? '' : voucherAmount(trip.amountMilli);
    fields.reject.value = trip?.rejectMilli == null ? '' : voucherAmount(trip.rejectMilli);
    bonElement('trip-extra').replaceChildren();
    if (details?.extra.length) details.extra.forEach(addTripField);
    else if (kind === 'custom') addTripField();
    bonElement('trip-delete').hidden = !edit;
    bonElement('trip-error').hidden = true;
    bonElement('tripModal').showModal();
}

function addTripField(row = {}) {
    const line = document.createElement('div');
    line.className = 'trip-line';
    line.innerHTML = '<input maxlength="40" aria-label="Libellé" placeholder="Libellé"><input maxlength="150" aria-label="Valeur" placeholder="Valeur">' +
        '<button type="button" class="icon-button" aria-label="Retirer le champ">×</button>';
    line.children[0].value = row.label || '';
    line.children[1].value = row.value || '';
    line.children[2].onclick = () => line.remove();
    bonElement('trip-extra').append(line);
    if (bonElement('tripModal').open) line.children[0].focus();
}

function saveTrip(form) {
    const { series, kind, trip, deliveryDate } = tripEdit;
    const fields = form.elements;
    const number = Number(fields.no.value);
    const title = fields.title.value.trim();
    const unit = fields.unit.value.trim();
    const error = bonElement('trip-error');
    try {
        if (!title) throw new Error('Indiquez un titre.');
        if (voucherTitleTaken(voucherDesk.raw.vouchers, series, title, deliveryDate, voucherDesk.date)) {
            throw new Error('Ce bon existe déjà. Ajoutez un voyage au bon existant ou précisez le titre.');
        }
        if (series?.trips.some(item => item !== trip && item.no === number)) throw new Error('Ce numéro existe déjà dans ce bon.');
        if (!unit && kind !== 'custom') throw new Error('Indiquez l’unité.');
        const extra = [];
        for (const line of bonElement('trip-extra').children) {
            const label = line.children[0].value.trim();
            const value = line.children[1].value.trim();
            if (!value) continue;
            if (!label) throw new Error('Donnez un libellé au champ libre.');
            extra.push({ label, value });
        }
        const entry = { no: number, extra, plate: voucherPlate(fields.plate.value), departure: fields.departure.value,
            variety: kind === 'shipment' ? fields.variety.value.trim() : '',
            amountMilli: parseVoucherAmount(fields.amount.value, /^pots?$/i.test(unit)),
            rejectMilli: kind === 'shipment' ? parseVoucherAmount(fields.reject.value) : null };
        if (entry.amountMilli !== null && !unit) throw new Error('Indiquez l’unité de la quantité.');
        if (!entry.plate && !entry.departure && !entry.variety && !extra.length && entry.amountMilli === null && entry.rejectMilli === null) {
            throw new Error('Ajoutez au moins une information au voyage.');
        }
        const trips = [...(series?.trips || []).filter(item => item !== trip), entry].sort((a, b) => a.no - b.no);
        const updated = { kind, title, unit, deliveryDate, trips, hidden: series?.hidden || voucherDefaults(kind) };
        // Keep the recap when editing a trip, or reusing this same voucher on another day.
        const source = series ?? voucherDesk.templates?.get(kind);
        if (source?.recapTitle && (series || nameKey(source.title) === nameKey(title))) {
            updated.recapTitle = source.recapTitle;
        }
        validateVouchers([updated]);
        if (series && title !== series.title && trips.length > 1
            && !confirm('Renommer « ' + series.title + ' » en « ' + title + ' » pour les ' + trips.length + ' voyages de ce bon ?')) return;
        replaceVoucher(series, updated, number);
    } catch (exception) {
        error.textContent = exception.message;
        error.hidden = false;
        error.scrollIntoView({ block: 'nearest' });
    }
}

function deleteTrip() {
    const { series, trip } = tripEdit;
    if (!trip || !confirm('Supprimer le voyage ' + tripNumber(trip.no) + ' de « ' + series.title + ' » ?')) return;
    const trips = series.trips.filter(item => item !== trip);
    replaceVoucher(series, trips.length ? { ...series, trips } : null, 0);
}

function replaceVoucher(series, updated, no, editor = 'tripModal') {
    const dialog = bonElement(editor);
    if (voucherDesk.recent) {
        let saved;
        try { saved = saveRecentVoucher(voucherDesk.recent, updated); }
        catch (error) {
            const warning = dialog.querySelector('[role="alert"]');
            warning.textContent = error.message;
            warning.hidden = false;
            return;
        }
        dialog.close();
        if (editor !== 'tripModal') {
            voucherDesk.recent = saved;
            voucherDesk.raw.vouchers[voucherDesk.index] = updated;
            renderVoucher();
        } else if (saved) openRecentBon(saved, no);
        else openVouchers();
        renderArchiveList();
        return;
    }
    const previous = voucherDesk.raw.vouchers;
    const next = previous.slice();
    const index = series ? previous.indexOf(series) : next.length;
    next.splice(index, series ? 1 : 0, ...(updated ? [updated] : []));
    voucherDesk.raw.vouchers = next;
    if (!saveVouchers()) {
        voucherDesk.raw.vouchers = previous;
        return;
    }
    dialog.close();
    voucherDesk.index = Math.max(0, Math.min(index, next.length - 1));
    voucherDesk.no = no;
    renderVoucher();
    bonElement('voucherModal').scrollTop = 0;
}

async function copyVoucherText(text, host = bonElement('voucherModal')) {
    if (window.PointageAndroid?.copyText) {
        window.PointageAndroid.copyText(text);
        return;
    }
    try { await navigator.clipboard.writeText(text); }
    catch {
        const field = document.createElement('textarea');
        field.value = text;
        host.append(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('Copiez le texte dans l’onglet Message WhatsApp.');
    }
    if (host.id === 'voucherModal') bonElement('voucher-hint').textContent = 'Message copié.';
}

async function exportVoucher(action, button) {
    const desk = voucherDesk;
    const { no, raw, stats, archived } = desk;
    const date = voucherDate(activeVoucher(), desk.date);
    const content = voucherContent(activeVoucher(), no);
    if (content.emptyItem) return;
    button.disabled = true;
    try {
        const data = await identifyExport({ raw, stats }, date, !archived, desk.date);
        if (!data || desk !== voucherDesk) return;
        const identity = reportIdentity(data.raw, stats);
        const text = voucherMessage(content, date, identity.farm);
        if (archived) desk.raw.headerInfo = data.raw.headerInfo;
        if (no === desk.no) updateVoucherPreview();
        if (action === 'copy') return await copyVoucherText(text);
        if (action === 'share') {
            if (window.PointageAndroid?.shareText) return window.PointageAndroid.shareText(text);
            if (navigator.share) return await navigator.share({ text });
            await copyVoucherText(text);
            bonElement('voucher-hint').textContent = 'Message copié. Collez-le dans WhatsApp.';
            return;
        }
        button.disabled = true;
        const box = document.createElement('div');
        box.innerHTML = voucherCard(content, date, identity);
        const card = box.firstElementChild;
        bonElement('temp-download-container').append(card);
        try {
            await document.fonts.ready;
            const { width, height, pixelWidth, pixelHeight } = layoutVoucher(card, voucherFormat());
            const canvas = document.createElement('canvas');
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
            await html2canvas(card, { canvas, width, height, scale: pixelWidth / width,
                backgroundColor: null, windowWidth: Math.max(500, width) });
            const filename = ['bon', desk.index + 1, no ? 'voyage-' + tripNumber(no) : 'recap', date.replaceAll('/', '-'), Date.now()].join('-');
            await saveCanvas(canvas, filename + '.png');
        } finally { card.remove(); }
    } catch (error) {
        if (error.name !== 'AbortError') bonElement('voucher-hint').textContent = 'Export impossible. ' + error.message;
    } finally { button.disabled = false; }
}
