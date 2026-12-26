// A voucher has one delivery date for all trips, independent of the data-entry day.
// Quantities are stored as integer thousandths. Empty and explicit zero differ.
const voucherKinds = {
    shipment: { title: 'Myrtilles', unit: 'kg', amount: 'Export', recapTitle: 'Récapitulatif des livraisons' },
    transfer: { title: 'Transfert de pots vides', unit: 'pots', amount: 'Qté', recapTitle: 'Récapitulatif des transferts' },
    custom: { title: '', unit: '', amount: 'Qté', recapTitle: 'Récapitulatif des voyages' }
};

function voucherRecapTitle(series) {
    return series.recapTitle?.trim() || voucherKinds[series.kind].recapTitle;
}

const voucherFields = { number: 'N° de voyage', variety: 'Variété', plate: 'Immat.', departure: 'Départ',
    amount: 'Qté', reject: 'Écart', extra: 'Autres champs', count: 'Nbre de voyages', total: 'Total' };

function voucherDefaults(kind) {
    return {
        one: kind === 'custom' ? ['number'] : [],
        all: kind === 'shipment' ? ['plate', 'departure', 'count'] : kind === 'transfer' ? ['number'] : []
    };
}

function parseVoucherAmount(text, whole = false) {
    const value = text.trim().replace(/[\u00a0\u202f]/g, ' ').replace(/[٠-٩۰-۹]/g, digit =>
        String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
    if (!value) return null;
    if (!/^(?:\d{1,9}|\d{1,3}(?: \d{3}){1,2})(?:[.,٫]\d{1,3})?$/.test(value)) {
        throw new Error('Vérifiez le nombre et les espaces. Ex. 5320 ou 5 320.');
    }
    const [units, fraction = ''] = value.replaceAll(' ', '').split(/[.,٫]/);
    if (whole && Number(fraction)) throw new Error('Indiquez un nombre entier de pots.');
    return Number(units) * 1000 + Number(fraction.padEnd(3, '0'));
}

function voucherAmount(milli, unit, padZero = false) {
    const digits = Math.floor(milli / 1000).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fraction = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
    const amount = padZero && milli === 0 ? '00' : digits + (fraction ? ',' + fraction : '');
    return [amount, unit].filter(Boolean).join(' ');
}

function validateVouchers(vouchers) {
    const text = (value, size) => typeof value === 'string' && value.length <= size && !/[\r\n]/.test(value);
    const amount = n => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= 999999999999);
    if (!Array.isArray(vouchers)) throw new Error('Liste de bons invalide.');
    for (const series of vouchers) {
        if (!isRecord(series) || !Object.hasOwn(voucherKinds, series.kind) || !text(series.title, 80) || !series.title.trim()
            || (series.recapTitle !== undefined && !text(series.recapTitle, 80))
            || (series.deliveryDate !== undefined && !validDate(series.deliveryDate))
            || !text(series.unit, 16) || (series.kind === 'shipment' && series.unit !== 'kg')
            || (series.kind === 'transfer' && !series.unit.trim()) || !Array.isArray(series.trips) || !series.trips.length
            || !isRecord(series.hidden) || ['one', 'all'].some(mode => !Array.isArray(series.hidden[mode])
                || series.hidden[mode].some(key => typeof key !== 'string' || !Object.hasOwn(voucherFields, key)))) {
            throw new Error('Bon de voyage invalide.');
        }
        const numbers = new Set();
        for (const trip of series.trips) {
            if (!isRecord(trip) || !Number.isInteger(trip.no) || trip.no < 1 || trip.no > 999 || numbers.has(trip.no)
                || !text(trip.variety, 60) || !text(trip.plate, 32) || !text(trip.departure, 5)
                || (trip.departure && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trip.departure))
                || !amount(trip.amountMilli) || !amount(trip.rejectMilli)
                || (series.kind !== 'shipment' && trip.rejectMilli !== null)
                || (!series.unit.trim() && (trip.amountMilli !== null || trip.rejectMilli !== null))
                || (/^pots?$/i.test(series.unit) && trip.amountMilli % 1000)
                || !Array.isArray(trip.extra) || trip.extra.some(row =>
                    !isRecord(row) || !text(row.label, 40) || !text(row.value, 150) || !row.label.trim() || !row.value.trim())) {
                throw new Error('Détail du voyage invalide.');
            }
            numbers.add(trip.no);
        }
    }
}

// Legacy vouchers inherit the date of their draft or archive, never the export time.
function voucherDate(series, entryDate) {
    return series?.deliveryDate ?? entryDate;
}

function voucherTitleTaken(vouchers, current, title, deliveryDate, entryDate) {
    return vouchers.some(item => item !== current && nameKey(item.title) === nameKey(title)
        && voucherDate(item, entryDate) === deliveryDate);
}

function tripNumber(no) { return String(no).padStart(2, '0'); }

function nextTripNumber(series) {
    const numbers = new Set(series.trips.map(trip => trip.no));
    const next = Math.max(...numbers) + 1;
    if (next <= 999) return next;
    for (let i = 1; i <= 999; i++) if (!numbers.has(i)) return i;
    return null;
}

function voucherTotal(series) {
    if (series.trips.some(trip => trip.amountMilli === null)) return '';
    return voucherAmount(series.trips.reduce((sum, trip) => sum + trip.amountMilli, 0), series.unit);
}

function compatibleVoucher(target, source, farm) {
    return nameKey(target.farm) === nameKey(farm) && target.series.kind === source.kind
        && nameKey(target.series.title) === nameKey(source.title)
        && nameKey(target.series.unit) === nameKey(source.unit);
}

function voucherTarget(report, date, index) {
    const { raw, stats } = report;
    return { date, index, raw, stats, series: raw.vouchers[index], farm: reportIdentity(raw, stats).farm };
}

// Earlier versions are snapshots, never additional trips or templates.
function* closedVouchers(history, today) {
    const key = date => date.split('/').reverse().join('');
    const dates = Object.keys(history).filter(date => key(date) <= key(today))
        .sort((a, b) => key(b).localeCompare(key(a)));
    for (const date of dates) {
        const report = history[date];
        for (let i = report.raw.vouchers.length - 1; i >= 0; i--) {
            yield voucherTarget(report, date, i);
        }
    }
}

function recentVouchers(history, today, source = null, farm = '') {
    const results = [];
    for (const target of closedVouchers(history, today)) {
        if (source && (!compatibleVoucher(target, source, farm) || !nextTripNumber(target.series))) continue;
        results.push(target);
        if (results.length === 8) break;
    }
    return results;
}

// Pre-fill a new form from the same farm and kind, even after a day rollover.
// Keep the draft and archives unchanged until the user saves the new trip.
function voucherTemplates(history, today, draft, selected) {
    const templates = new Map();
    const kindCount = Object.keys(voucherKinds).length;
    const farm = nameKey(reportIdentity(draft).farm);
    for (const series of draft.vouchers) templates.set(series.kind, series);
    if (selected) templates.set(selected.kind, selected);
    for (const target of closedVouchers(history, today)) {
        if (templates.size === kindCount) break;
        if (!templates.has(target.series.kind) && nameKey(target.farm) === farm) {
            templates.set(target.series.kind, target.series);
        }
    }
    return templates;
}

function lastVoucherTrip(series) {
    return series?.trips.reduce((previous, trip) => trip.no > previous.no ? trip : previous);
}

function planVoucherMove(target, trip) {
    const { series } = target;
    const collision = series.trips.some(item => item.no === trip.no);
    const no = collision ? nextTripNumber(series) : trip.no;
    if (!no) throw new Error('Ce bon est complet.');
    const trips = [...series.trips, { ...trip, no }].sort((a, b) => a.no - b.no);
    return { updated: { ...series, trips }, no };
}

function voucherPlate(value) {
    return formatTransportMatricule(value).replace(/\s*\|\s*/g, '-');
}

// Both outputs use the same visible rows, so hidden or missing fields stay out of both.
function voucherContent(series, selectedNo = 0) {
    const summary = !selectedNo;
    const trips = series.trips.filter(trip => summary || trip.no === selectedNo).sort((a, b) => a.no - b.no);
    if (!trips.length) throw new Error('Voyage introuvable.');
    const hidden = series.hidden[summary ? 'all' : 'one'];
    const show = key => !hidden.includes(key);
    const shipment = series.kind === 'shipment';
    const items = trips.map(trip => {
        const rows = [];
        const add = (field, value) => {
            if (show(field) && value) rows.push([field === 'amount' ? voucherKinds[series.kind].amount : voucherFields[field], value, field]);
        };
        add('variety', trip.variety);
        add('plate', trip.plate);
        add('departure', trip.departure.replace(':', 'h'));
        if (trip.amountMilli !== null) add('amount', voucherAmount(trip.amountMilli, series.unit));
        if (trip.rejectMilli !== null) add('reject', voucherAmount(trip.rejectMilli, series.unit, true));
        if (show('extra')) for (const row of trip.extra) rows.push([row.label, row.value, 'extra']);
        return { heading: show('number') ? 'Voyage ' + tripNumber(trip.no) : '', rows };
    });
    const wantsTotal = summary && show('total') && show('amount');
    const total = wantsTotal ? voucherTotal(series) : '';
    return {
        title: summary ? voucherRecapTitle(series) : series.title, summary, shipment, items, total,
        totalLabel: shipment ? 'Total export' : 'Qté totale',
        count: summary && show('count') ? tripNumber(trips.length) : '',
        missingTotal: wantsTotal && !total && trips.some(trip => trip.amountMilli !== null),
        emptyItem: items.some(item => !item.rows.length)
    };
}

function voucherMessage(content, date, farm) {
    const [day, month, year] = date.split('/').map(Number);
    const shortDate = new Date(year, month - 1, day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
    const lines = ['```Le ' + shortDate + '```' + (farm ? ' • `' + farm + '`' : '')];
    const tripTitle = !content.summary && content.shipment && content.items[0].heading;
    if (!tripTitle) lines.push('*' + content.title + '*');
    if (content.count) lines.push('*Nbre de voyages : ' + content.count + '*');
    for (const item of content.items) {
        const rows = item.rows.map(([label, value, field]) =>
            label + ' : ' + (!content.shipment && ['plate', 'amount'].includes(field) ? '`' + value + '`' : value));
        if (item.heading) rows.unshift('*' + (tripTitle ? content.title + ' – ' : '') + item.heading + '*');
        else if (content.items.length > 1 && rows.length) rows[0] = '• ' + rows[0];
        lines.push(rows.join('\n'));
    }
    if (content.total) lines.push('*' + (content.shipment ? 'Total' : content.totalLabel) + ' : ' + content.total + '*');
    return lines.filter(Boolean).join('\n\n');
}

function voucherCard(content, date, identity) {
    const body = [];
    if (content.count) body.push('<div class="bon-count">Nbre de voyages <b>' + content.count + '</b></div>');
    for (const { heading, rows } of content.items) {
        const headingHtml = heading ? '<h3>' + escapeHTML(heading) + '</h3>' : '';
        body.push('<section class="bon-trip">' + headingHtml + '<dl>' + rows.map(([label, value, key]) =>
            '<div class="bon-' + key + '"><dt>' + escapeHTML(label) + '</dt><dd dir="auto">' + escapeHTML(value) + '</dd></div>'
        ).join('') + '</dl></section>');
    }
    if (content.total) body.push('<div class="bon-total">' + content.totalLabel + '<strong>' + escapeHTML(content.total) + '</strong></div>');
    return atlasFrame('bons', content.title, date, identity, body.join(''));
}
