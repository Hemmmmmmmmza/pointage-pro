let archivedView = null;

function generateReportHTML(date, data) {
    const raw = data.raw || {};
    const s = (data.stats && data.stats.full) ? data.stats.full : { m_mo:0, m_ff:0, m_pf:0, m_gard:0, a_mo:0, a_enc:0 };
    const h = (data.stats && data.stats.half) ? data.stats.half : { count:0, mo:0, enc:0 };
    const identity = reportIdentity(raw, data.stats);
    const mainGroup = data.stats?.hasDomainTeams ? 'DOMAINE' : 'MAROC';
    const ex = raw.extraInfo || { transfers:[], strangers:[], hires:{ancien:0,nouveau:0,af:0} };
    const operations = operationReportRows(data.stats);
    const total = (s.m_mo||0)+(s.m_ff||0)+(s.m_pf||0)+(s.m_gard||0)+(s.a_mo||0)+(s.a_enc||0)+(s.pending||0);

    const movementList = (entries, direction) => entries?.length
        ? entries.map(entry => `<li>${escapeHTML(movementText(entry, direction))}</li>`).join('') : '<li>-</li>';
    const transList = movementList(ex.transfers, 'Vers');
    const stranList = movementList(ex.strangers, 'De');
    const hireList = (ex.hireEntries || []).map(entry => `<li>${escapeHTML(hireText(entry))}</li>`).join('');

    let opsGrid = ""; let opsTotal = 0; for (const [key, val] of operations) { opsTotal += val; opsGrid += `<div class="rep-ops-item"><span>${escapeHTML(key)}</span><span>${val}</span></div>`; }

    let transportGrid = atlasTransportRows(raw, data.stats || {}).map(row =>
        `<div class="rep-team-card"><div class="rep-team-name"><span>${escapeHTML(row.name || row.type)}</span><span>${countPeople(row.count)}</span></div>
        <div class="rep-team-detail">${escapeHTML(row.type)} · <bdi dir="ltr">${escapeHTML(formatTransportMatricule(row.mat))}</bdi> · ${escapeHTML(row.dep)}</div></div>`
    ).join('');
    if (transportGrid === "") transportGrid = '<div style="grid-column:1/-1;text-align:center;color:#ccc;">Aucune équipe</div>';

    const copyText = identity.signature;

    return `<div class="report-wrapper"><div class="rep-header"><h2>${escapeHTML(identity.company || 'Ferme')}</h2><p>${escapeHTML(identity.farm)}</p><div class="rep-date">RAPPORT DU : ${escapeHTML(date)}</div></div><div class="rep-total-box">EFFECTIF TOTAL : ${total}</div><div class="rep-top-grid"><div class="rep-box"><div class="rep-box-title">RÉCAPITULATIF</div><div class="rep-box-content"><table class="rep-table"><tr><td>${mainGroup} (MO)</td><td class="rep-val">${s.m_mo||0}</td></tr><tr><td>${mainGroup} (FF)</td><td class="rep-val">${s.m_ff||0}</td></tr><tr><td>${mainGroup} (PF)</td><td class="rep-val">${s.m_pf||0}</td></tr><tr><td>${mainGroup} (Gardiens)</td><td class="rep-val">${s.m_gard||0}</td></tr>${s.pending ? `<tr><td>À classer</td><td class="rep-val">${countPeople(s.pending)}</td></tr>` : ''}<tr><td>Subsahariennes (MO)</td><td class="rep-val">${s.a_mo||0}</td></tr><tr><td>Subsahariennes (ENC)</td><td class="rep-val">${s.a_enc||0}</td></tr></table></div></div><div class="rep-box"><div class="rep-box-title">RH & MOUVEMENTS</div><div class="rep-box-content"><div class="rep-hr-group"><div class="rep-hr-label">EMBAUCHE</div><ul class="rep-hr-list">${hireList}<li>Anc: ${ex.hires?.ancien||0}, Nouv: ${ex.hires?.nouveau||0}, Subsahariennes : ${ex.hires?.af||0}</li></ul></div><div class="rep-hr-group"><div class="rep-hr-label">TRANSFERTS</div><ul class="rep-hr-list">${transList}</ul></div><div class="rep-hr-group"><div class="rep-hr-label">ETRANGERS</div><ul class="rep-hr-list">${stranList}</ul></div></div></div><div class="rep-box"><div class="rep-box-title">DEMI-JOURNÉE</div><div class="rep-box-content"><table class="rep-table"><tr><td>Nbr Équipes</td><td class="rep-val">${h.count||0}</td></tr><tr><td>Main d'Oeuvre</td><td class="rep-val">${h.mo||0}</td></tr><tr><td>Encadrement</td><td class="rep-val">${h.enc||0}</td></tr><tr><td>Total Pers.</td><td class="rep-val">${(h.enc||0)+(h.mo||0)}</td></tr></table></div></div></div><div class="rep-trans-title">DÉTAILS DES OPÉRATIONS (GLOBAL)</div><div class="rep-ops-grid">${opsGrid || '<div style="grid-column:1/-1;text-align:center;">Aucune opération</div>'}</div><div style="text-align:right; font-weight:bold; font-size:12px; margin-bottom:15px; padding-right:10px;">TOTAL OPÉRATIONS : ${opsTotal}</div><div class="rep-trans-title">DÉTAILS TRANSPORT & ÉQUIPES</div><div class="rep-trans-grid">${transportGrid}</div><div class="rep-footer">${copyText ? `Établi par ${escapeHTML(copyText)}` : ""}</div></div>`;
}

function showReport(date, data) {
    try {
        if (!validDate(date)) throw new Error('Date de rapport invalide.');
        const report = normaliseReport(data);
        archivedView = { date, versions: [reportWithoutVersions(report), ...(report.revisions || [])] };
        const select = document.getElementById('archive-version');
        const label = document.getElementById('archive-version-label');
        if (select) {
            select.replaceChildren();
            archivedView.versions.forEach((version, index) => {
                const label = version.kind === 'imported-draft' ? 'Saisie importée' : version.kind === 'before-restore' ? 'Avant restauration'
                    : index === 0 ? 'Version actuelle' : 'Version conservée ' + index;
                const title = label + ' · ' + atlasTotal(atlasWorkforce(version.stats.full)) + ' prs'
                    + (version.savedAt ? ' · ' + new Date(version.savedAt).toLocaleString('fr-FR') : '');
                select.append(new Option(title, String(index)));
            });
            select.hidden = archivedView.versions.length < 2;
            if (label) label.hidden = select.hidden;
        }
        selectArchiveVersion(0);
        document.getElementById('modal-title').innerText = "Rapport : " + date;
        document.getElementById('archiveModal').showModal();
        closeNav();
    } catch(e) {
        alert("Erreur critique lors de l'affichage du rapport : " + e.message);
    }
}

function selectArchiveVersion(index) {
    const number = Number(index);
    if (!Number.isInteger(number) || !archivedView?.versions[number]) return;
    archivedView.selected = number;
    document.getElementById('archive-resume').hidden = !hasDraftInformation(archivedView.versions[number].raw);
    document.getElementById('archive-bons').hidden = !archivedView.versions[number].raw.vouchers.length;
    document.getElementById('archive-custom').hidden = !archivedView.versions[number].raw.customCards.length;
    document.getElementById('archive-declarations').hidden = !hasDeclarations(archivedView.versions[number].raw);
    document.getElementById('modal-body-container').innerHTML = generateReportHTML(archivedView.date, archivedView.versions[number]);
}

function resumeArchiveVersion() {
    const raw = archivedView?.versions[archivedView.selected]?.raw;
    if (!raw || !hasDraftInformation(raw)) return;
    showRestoreChoice({
        format: 'pointage-pro-backup', version: 1, draft: cloneData(raw), history: {},
        activeDate: archivedView.date, closedDate: null, theme: document.documentElement.dataset.theme || 'light'
    }, true);
}

async function downloadFile(blob, filename) {
    if (window.PointageAndroid) {
        const encoded = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        window.PointageAndroid.saveFile(filename, blob.type, encoded);
        return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveCanvas(canvas, filename) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('La conversion PNG a échoué.');
    await downloadFile(blob, filename);
}

async function identifyExport(data, date, current = false, entryDate = date) {
    const identity = reportIdentity(data.raw, data.stats);
    if (identity.farm && identity.signature) return data;
    const dialog = document.getElementById('identityModal');
    const form = dialog.querySelector('form');
    const header = data.raw.headerInfo || {};
    form.elements.farm.value = identity.farm || (current ? 'Q15' : '');
    for (const field of ['farmName', 'controllerName', 'controllerCode']) form.elements[field].value = header[field] || '';
    document.getElementById('identity-date').textContent = atlasDate(date);
    form.oninput = () => {
        const code = reportDomain({ domaine: form.elements.farm.value });
        const auto = /^Q\d+[A-Z]?$/.test(code);
        form.elements.controllerCode.placeholder = auto ? 'CF' + code : 'Code du contrôleur';
        form.elements.farmName.placeholder = auto ? 'Qualiprim ' + code.slice(1) : 'Nom de la ferme';
        form.elements.farm.setCustomValidity(form.elements.farm.value.trim() ? '' : 'Indiquez le code de la ferme.');
        form.elements.controllerCode.required = !auto && !form.elements.controllerName.value.trim() && !identity.signature;
    };
    form.oninput();
    dialog.returnValue = '';
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    dialog.showModal();
    await closed;
    if (dialog.returnValue !== 'save') return null;
    const fields = Object.fromEntries(new FormData(form));
    const next = { ...header, domaine: reportDomain({ domaine: fields.farm }),
        farmName: fields.farmName.trim(), controllerName: fields.controllerName.trim(), controllerCode: fields.controllerCode.trim() };
    if (current) {
        if (!ensureWorkingDay() || entryDate !== workingDate) return null;
        appData.headerInfo = next;
        renderHeaderInfo();
        if (!saveAndCalc()) return null;
    }
    return { ...data, raw: { ...data.raw, headerInfo: next } };
}

async function downloadReport(format) {
    if (!archivedView) return;
    const index = Number(document.getElementById('archive-version')?.value || 0);
    const data = await identifyExport(archivedView.versions[index], archivedView.date);
    if (!data) return;
    const template = document.createElement('template');
    template.innerHTML = buildAtlasCard('rapport-journalier', archivedView.date, data);
    const report = template.content.firstElementChild;
    const host = document.getElementById('export-container');
    const buttons = document.querySelectorAll('#archiveModal .modal-actions button');
    buttons.forEach(button => button.disabled = true);
    host.append(report);

    try {
        await document.fonts.ready;
        if (format === 'pdf') {
            const pdf = await html2pdf().set({
                margin: 0.2,
                filename: 'Rapport.pdf',
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, backgroundColor: null, windowWidth: 500 },
                jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' }
            }).from(report).outputPdf('blob');
            await downloadFile(pdf, 'Rapport.pdf');
        } else {
            await saveCanvas(await html2canvas(report, { scale: 2, backgroundColor: null, windowWidth: 500 }), 'Rapport.png');
        }
    } catch (error) {
        console.error('Export du rapport impossible.', error);
        alert('Impossible de télécharger le rapport. Réessayez dans un instant.');
    } finally {
        report.remove();
        buttons.forEach(button => button.disabled = false);
    }
}

function downloadArchiveImage() { return downloadReport('png'); }
function downloadArchivePDF() { return downloadReport('pdf'); }

function renderCardAbsences(stats) {
    for (const card of document.querySelectorAll('[data-empty-card]')) {
        const key = card.dataset.emptyCard;
        const status = atlasEmptyStatus(key, appData, stats);
        let row = card.querySelector('.card-absence');
        if (!row) {
            row = document.getElementById('card-absence-template').content.firstElementChild.cloneNode(true);
            const field = row.querySelector('input');
            field.setAttribute('aria-label', 'Absence confirmée · ' + atlasTitles[key]);
            field.addEventListener('change', () => setCardAbsence(key, field.checked));
            card.append(row);
        }
        card.querySelector('[data-card-content]').hidden = Boolean(status);
        row.hidden = !status;
        row.querySelector('input').checked = appData.confirmedEmptyCards.includes(key);
        row.querySelector('strong').textContent = status;
    }
}

function setCardAbsence(key, checked) {
    const date = workingDate;
    if (!ensureWorkingDay() || date !== workingDate) {
        renderCardAbsences(summarizeDraft(appData));
        return;
    }
    const stats = summarizeDraft(appData);
    if (!atlasEmptyStatus(key, appData, stats)) {
        renderCardAbsences(stats);
        return;
    }
    const previous = appData.confirmedEmptyCards;
    appData.confirmedEmptyCards = checked ? [...new Set([...previous, key])] : previous.filter(card => card !== key);
    if (!saveAndCalc()) {
        appData.confirmedEmptyCards = previous;
        renderCardAbsences(stats);
    }
}

async function downloadCard(key, button) {
    const date = workingDate || localDate();
    const data = await identifyExport({ raw: appData, stats: calculateStats(false) }, date, true);
    if (!data) return;
    const card = document.createElement('div');
    card.innerHTML = buildAtlasCard(key, date, data);
    const report = card.firstElementChild;
    document.getElementById('temp-download-container').append(report);
    button.disabled = true;
    try {
        await document.fonts.ready;
        const filename = key === 'equipes-africaines' ? 'equipes-subsahariennes' : key;
        const exportTime = key === 'embauche-transfert' || Object.hasOwn(atlasEmptyCards, key)
            ? '-' + new Date().toLocaleTimeString('fr-FR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replaceAll(':', '-')
            : '';
        await saveCanvas(await html2canvas(report, { scale: 2, backgroundColor: null, windowWidth: 500 }),
            `${filename}-${date.replaceAll('/', '-')}${exportTime}.png`);
    } catch (error) {
        console.error('Export de la carte impossible.', error);
        alert('Impossible de télécharger cette carte.');
    } finally {
        report.remove();
        button.disabled = false;
    }
}

// Keep the previous day's draft intact until rollover is durable. Do not rerender a form
// before its handler has read the pending input; refresh the new day's values afterwards.
