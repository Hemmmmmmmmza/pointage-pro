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
    bonElement('voucherModal').showModal();
    showVoucherText(false);
    selectVoucher(index);
}

function activeVoucher() { return voucherDesk.raw.vouchers[voucherDesk.index]; }

function selectVoucher(index) {
    voucherDesk.index = index;
    const trips = activeVoucher()?.trips;
    voucherDesk.no = trips?.length === 1 ? trips[0].no : 0;
    renderVoucher();
}

function startVoucher() {
    bonElement('voucher-kinds').hidden = false;
    bonElement('voucher-cancel').hidden = !activeVoucher();
    bonElement('voucher-content').hidden = bonElement('voucher-bar').hidden = true;
}

function renderVoucher() {
    const { date, archived, raw, index, no } = voucherDesk;
    bonElement('voucher-date').textContent = atlasDate(date) + (archived ? ' · Archives' : '');
    const series = activeVoucher();
    if (!series) return startVoucher();
    bonElement('voucher-kinds').hidden = true;
    bonElement('voucher-content').hidden = bonElement('voucher-bar').hidden = false;
    bonElement('voucher-new').hidden = bonElement('voucher-actions').hidden = archived;
    bonElement('voucher-series').replaceChildren(...raw.vouchers.map((item, i) => new Option(item.title, String(i))));
    bonElement('voucher-series').value = String(index);
    const buttons = [[0, 'Récap.'], ...series.trips.map(trip => [trip.no, 'Voyage ' + tripNumber(trip.no)])];
    bonElement('voucher-trips').replaceChildren(...buttons.map(([value, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(value === no));
        button.onclick = () => {
            voucherDesk.no = value;
            renderVoucher();
            bonElement('voucher-trips').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        };
        return button;
    }));
    const tabs = bonElement('voucher-trips');
    const active = tabs.querySelector('[aria-pressed="true"]');
    if (active) tabs.scrollLeft += active.getBoundingClientRect().left - tabs.getBoundingClientRect().left
        - (tabs.clientWidth - active.offsetWidth) / 2;
    bonElement('trip-edit').hidden = !no;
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
    if (!text) sizeVoucherPreview();
}

function sizeVoucherPreview() {
    const host = bonElement('voucher-preview');
    const card = host.firstElementChild;
    if (!card || !host.clientWidth) return;
    const scale = host.clientWidth / card.offsetWidth;
    card.style.transform = 'scale(' + scale + ')';
    host.style.height = Math.ceil(card.offsetHeight * scale) + 'px';
}

function updateVoucherPreview() {
    const { no, raw, stats, date } = voucherDesk;
    const identity = reportIdentity(raw, stats);
    const content = voucherContent(activeVoucher(), no);
    const host = bonElement('voucher-preview');
    host.innerHTML = voucherCard(content, date, identity);
    bonElement('voucher-message').textContent = voucherMessage(content, date, identity.farm);
    bonElement('voucher-hint').textContent = content.emptyItem ? 'Un voyage ne contient aucun champ visible.'
        : content.missingTotal ? 'Total masqué. Il manque une quantité.'
        : !identity.farm ? 'Indiquez la ferme au premier export.' : '';
    for (const button of bonElement('voucher-exports').querySelectorAll('button')) button.disabled = content.emptyItem;
    sizeVoucherPreview();
    document.fonts.ready.then(sizeVoucherPreview);
}

document.addEventListener('DOMContentLoaded', () => {
    new ResizeObserver(sizeVoucherPreview).observe(bonElement('voucher-preview'));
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
    if (voucherDesk.archived) return;
    const series = newKind ? null : activeVoucher();
    const kind = newKind || series.kind;
    const trip = edit ? series.trips.find(row => row.no === voucherDesk.no) : null;
    const last = series?.trips.at(-1);
    tripEdit = { series, kind, trip };
    const form = bonElement('trip-form');
    form.reset();
    const fields = form.elements;
    bonElement('trip-heading').textContent = edit ? 'Modifier le voyage' : !series ? 'Nouveau bon' : 'Ajouter un voyage';
    fields.title.value = series?.title ?? voucherKinds[kind].title;
    fields.unit.value = series?.unit ?? voucherKinds[kind].unit;
    fields.unit.readOnly = kind === 'shipment' || Boolean(series?.trips.some(item => item !== trip && item.amountMilli !== null));
    fields.title.readOnly = Boolean(series && !edit);
    fields.unit.required = kind !== 'custom';
    fields.no.value = trip?.no ?? (last?.no || 0) + 1;
    fields.plate.value = trip?.plate || '';
    fields.departure.value = trip?.departure || '';
    fields.variety.value = trip?.variety ?? '';
    fields.variety.placeholder = 'Facultatif';
    bonElement('trip-variety').hidden = bonElement('trip-reject').hidden = kind !== 'shipment';
    bonElement('trip-amount-label').textContent = kind === 'shipment' ? 'Export (kg)' : 'Qté';
    fields.amount.inputMode = /^pots?$/i.test(fields.unit.value) ? 'numeric' : 'decimal';
    fields.amount.value = trip?.amountMilli == null ? '' : voucherAmount(trip.amountMilli);
    fields.reject.value = trip?.rejectMilli == null ? '' : voucherAmount(trip.rejectMilli);
    bonElement('trip-extra').replaceChildren();
    if (trip) trip.extra.forEach(addTripField);
    else if (last?.extra.length) last.extra.forEach(row => addTripField({ label: row.label }));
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
    const { series, kind, trip } = tripEdit;
    const fields = form.elements;
    const number = Number(fields.no.value);
    const title = fields.title.value.trim();
    const unit = fields.unit.value.trim();
    const error = bonElement('trip-error');
    try {
        if (!title) throw new Error('Indiquez un titre.');
        if (voucherDesk.raw.vouchers.some(v => v !== series && nameKey(v.title) === nameKey(title))) {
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
        const updated = { kind, title, unit, trips, hidden: series?.hidden || voucherDefaults(kind) };
        validateVouchers([updated]);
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

function replaceVoucher(series, updated, no) {
    const previous = voucherDesk.raw.vouchers;
    const next = previous.slice();
    const index = series ? previous.indexOf(series) : next.length;
    next.splice(index, series ? 1 : 0, ...(updated ? [updated] : []));
    voucherDesk.raw.vouchers = next;
    if (!saveVouchers()) {
        voucherDesk.raw.vouchers = previous;
        return;
    }
    bonElement('tripModal').close();
    voucherDesk.index = Math.max(0, Math.min(index, next.length - 1));
    voucherDesk.no = no;
    renderVoucher();
    bonElement('voucherModal').scrollTop = 0;
}

async function copyVoucherText(text) {
    if (window.PointageAndroid?.copyText) {
        window.PointageAndroid.copyText(text);
        return;
    }
    try { await navigator.clipboard.writeText(text); }
    catch {
        const field = document.createElement('textarea');
        field.value = text;
        bonElement('voucherModal').append(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('Copiez le texte dans l’onglet Message WhatsApp.');
    }
    bonElement('voucher-hint').textContent = 'Message copié.';
}

async function exportVoucher(action, button) {
    const desk = voucherDesk;
    const { no, date, raw, stats, archived } = desk;
    const content = voucherContent(activeVoucher(), no);
    if (content.emptyItem) return;
    button.disabled = true;
    try {
        const data = await identifyExport({ raw, stats }, date, !archived);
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
            const canvas = await html2canvas(card, { scale: 2, backgroundColor: null, windowWidth: 500 });
            const filename = ['bon', desk.index + 1, no ? 'voyage-' + tripNumber(no) : 'recap', date.replaceAll('/', '-'), Date.now()].join('-');
            await saveCanvas(canvas, filename + '.png');
        } finally { card.remove(); }
    } catch (error) {
        if (error.name !== 'AbortError') bonElement('voucher-hint').textContent = 'Export impossible. ' + error.message;
    } finally { button.disabled = false; }
}
