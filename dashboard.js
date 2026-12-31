const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' });
const longDayFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
const workforceKeys = ['m_mo', 'm_ff', 'm_pf', 'm_gard', 'a_mo', 'a_enc', 'pending'];
let chartPeriod = 7;
let chartData = [];
let chartMax = 4;
let currentWorkforce = 0;

function openNav() {
    document.body.classList.add('nav-open');
    document.querySelector('.hamburger').setAttribute('aria-expanded', 'true');
    document.getElementById('workspace').inert = true;
    document.querySelector('.mobile-nav').inert = true;
    document.querySelector('.sidebar-close').focus();
}

function closeNav(restoreFocus = false) {
    document.body.classList.remove('nav-open');
    const toggle = document.querySelector('.hamburger');
    toggle.setAttribute('aria-expanded', 'false');
    document.getElementById('workspace').inert = false;
    document.querySelector('.mobile-nav').inert = false;
    if (restoreFocus) toggle.focus();
}

function dismissAppOverlay() {
    const dialog = document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]');
    if (dialog) {
        dialog.close();
        return true;
    }
    if (document.body.classList.contains('nav-open')) {
        closeNav(true);
        return true;
    }
    return false;
}

function switchView(name, { updateHistory = true, focus = true } = {}) {
    const view = document.getElementById('view-' + name);
    const nav = document.querySelector('.sidebar [data-view="' + name + '"]');
    if (!view || !nav) return;
    if (updateHistory && !view.classList.contains('active')) history.pushState(null, '', '#' + name);
    document.querySelector('.view-container.active').classList.remove('active');
    document.querySelectorAll('[data-view][aria-current]').forEach(button => button.removeAttribute('aria-current'));
    view.classList.add('active');
    document.querySelectorAll('[data-view="' + name + '"]').forEach(button => button.setAttribute('aria-current', 'page'));
    document.getElementById('topbar-label').textContent = nav.lastChild.textContent.trim();
    closeNav();
    window.scrollTo(0, 0);
    if (focus) view.querySelector('h1').focus({ preventScroll: true });

    if (name === 'overview') renderTrend();
    if (name === 'settings') renderVoucherFormat();
    if (name === 'archives') {
        document.getElementById('archive-feedback').textContent = '';
        renderArchiveList();
    }
}

function openDashboardDetail(id) {
    switchView('fiches', { focus: false });
    const panel = document.getElementById(id);
    panel.focus({ preventScroll: true });
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    panel.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

let reviewOrigins = false;

function selectWorkPanel(name) {
    for (const panel of document.querySelectorAll('[data-field-pane]')) panel.hidden = panel.dataset.fieldPane !== name;
    for (const tab of document.querySelectorAll('[data-work-panel]')) {
        tab.setAttribute('aria-pressed', String(tab.dataset.workPanel === name));
    }
}

function openOriginReview() {
    const hasFull = appData.teams.some(team => team.ops.some(op => countPeople(op.count)
        && resolveAllocation(appData, team, op.source).kind === 'unknown'));
    if (!hasFull && appData.halfTeams.length) {
        switchView('half');
        return;
    }
    switchView('main');
    selectWorkPanel('teams');
    document.getElementById('team-search').value = '';
    reviewOrigins = true;
    filterWorkTeams();
}

function clearOriginReview() {
    reviewOrigins = false;
    filterWorkTeams();
}

function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.getElementById('theme-choice').value = theme;
    document.querySelector('meta[name="theme-color"]').content = appThemes[theme];
    window.PointageAndroid?.setAmoled?.(theme === 'amoled');
    drawTrend();
}

function chooseTheme(select) {
    if (saveTheme(select.value)) setTheme(select.value);
    else select.value = document.documentElement.dataset.theme;
}

function archiveHistory() {
    try {
        const history = JSON.parse(localStorage.getItem(reportStorageKey) || '{}');
        return history && typeof history === 'object' ? history : {};
    } catch {
        return {};
    }
}

function archiveDate(value) {
    const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value);
    if (!match) return null;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3].length === 2 ? '20' + match[3] : match[3]);
    const date = new Date(year, month - 1, day, 12);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function reportHeadcount(report) {
    if (!report?.stats?.full) return null;
    return workforceKeys.reduce((sum, key) => sum + (Number(report.stats.full[key]) || 0), 0);
}

function describeRestoreDraft(id, title, date, draft) {
    const row = document.getElementById(id);
    const { farm } = reportIdentity(draft);
    const stats = summarizeDraft(draft);
    const count = atlasTotal(atlasWorkforce(stats.full));
    const teams = draft.teams.length + draft.halfTeams.length;
    row.querySelector('strong').textContent = [title, farm, date].filter(Boolean).join(' · ');
    row.querySelector('span').textContent = `${teams} équipe${teams > 1 ? 's' : ''} · ${count} prs`;
    const detail = [];
    if (draft.halfTeams.length) {
        detail.push(`Demi-journée ${draft.includeHalfDayInRecap ? 'incluse' : 'à part'} · ${stats.half.mo + stats.half.enc} prs`);
    }
    if (draft.transports.length) detail.push(`${draft.transports.length} transport${draft.transports.length > 1 ? 's' : ''}`);
    if (draft.vouchers.length) detail.push(`${draft.vouchers.length} bon${draft.vouchers.length > 1 ? 's' : ''}`);
    const small = row.querySelector('small');
    small.textContent = detail.join(' · ');
    small.hidden = !detail.length;
}

function showRestoreChoice(backup, fromArchive = false) {
    const dialog = document.getElementById('restoreModal');
    if (dialog.open) return false;
    const today = localDate();
    const source = backup.draft;
    const differentDate = today !== backup.activeDate;
    const hasLocal = hasDraftInformation(appData) || unsavedChanges;
    const canUse = hasDraftInformation(source) || !hasLocal;
    const days = Object.keys(backup.history).length;
    const use = document.getElementById('restore-use');
    const keep = document.getElementById('restore-keep');
    const warning = document.getElementById('restore-warning');
    const error = document.getElementById('restore-error');
    document.getElementById('restore-title').textContent = fromArchive ? 'Reprendre ce rapport' : 'Restaurer un JSON';
    describeRestoreDraft('restore-source', fromArchive ? 'Archive' : 'Fichier', backup.activeDate, source);
    describeRestoreDraft('restore-local', 'Sur ce téléphone', workingDate, appData);
    document.getElementById('restore-local').hidden = !hasLocal;
    const info = [];
    if (days) info.push(`${days} jour${days > 1 ? 's' : ''} d’archives à importer.`);
    if (hasLocal && canUse) info.push('Toute saisie remplacée reste disponible dans Archives.');
    if (!fromArchive && canUse && hasLocal) info.push('« Garder ma saisie » archive les données différentes du fichier.');
    if (fromArchive && !hasLocal) info.push('La version originale reste dans Archives.');
    document.getElementById('restore-info').textContent = info.join(' ');
    const warnings = [];
    if (!hasDailyEntries(source)) {
        warnings.push('Aucun chiffre du jour dans cette saisie.' + (backup.history[backup.activeDate]
            ? ' Vérifiez le rapport du ' + backup.activeDate + ' dans Archives après l’import.' : ''));
    }
    if (differentDate && canUse) warnings.push('Date différente. La copie reprend les chiffres pour aujourd’hui. Les bons et déclarations gardent leurs dates enregistrées.');
    warning.textContent = warnings.join(' ');
    warning.hidden = !warnings.length;
    use.hidden = !canUse;
    use.textContent = differentDate ? 'Copier au ' + today : 'Reprendre dans Saisie';
    keep.hidden = fromArchive || (!hasLocal && !differentDate);
    keep.textContent = canUse && hasLocal ? 'Garder ma saisie' : 'Importer les archives';
    error.hidden = true;
    function commit(mode) {
        if (!dialog.open) return;
        try {
            if (localDate() !== today) throw new Error('La date a changé. Annulez et recommencez la restauration.');
            if (!restoreBackup(backup, mode)) throw new Error('Enregistrement impossible. Gardez votre fichier JSON et vérifiez l’espace disponible.');
        } catch (failure) {
            error.hidden = false;
            error.textContent = failure.message;
            error.scrollIntoView({ block: 'nearest' });
            return;
        }
        dialog.close();
        if (fromArchive) document.getElementById('archiveModal').close();
        if (mode === 'keep') {
            document.getElementById('archive-feedback').textContent = 'Saisie conservée. Archives importées.'
                + (archiveHistory()[backup.activeDate] ? ' Ouvrez le ' + backup.activeDate + ' pour voir les versions.' : '');
            return;
        }
        document.getElementById('team-search').value = '';
        clearOriginReview();
        selectWorkPanel('teams');
        switchView(!appData.teams.length && appData.halfTeams.length ? 'half' : 'main');
    }
    use.onclick = () => commit(fromArchive ? 'resume' : 'use');
    keep.onclick = () => commit('keep');
    dialog.onclose = () => {
        if (!dialog.open) use.onclick = keep.onclick = null;
    };
    dialog.showModal();
    return true;
}

function renderArchiveList() {
    const container = document.getElementById('archive-list');
    const entries = Object.entries(archiveHistory())
        .map(([key, report]) => ({ key, report, date: archiveDate(key) }))
        .filter(entry => entry.date && entry.report)
        .sort((a, b) => b.date - a.date);
    container.replaceChildren();
    if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = 'Aucun rapport enregistré. Clôturez une journée pour créer son rapport.';
        container.append(empty);
        return;
    }

    for (const { key, report, date } of entries) {
        const row = document.createElement('div');
        row.className = 'archive-row';
        const label = document.createElement('time');
        label.dateTime = isoLocalDate(date);
        label.textContent = longDayFormat.format(date);
        const versions = [report, ...(Array.isArray(report.revisions) ? report.revisions : [])];
        const details = [];
        if (versions.some(entry => entry?.kind === 'imported-draft')) details.push('Saisie importée');
        else if (report.kind === 'before-restore') details.push('Avant restauration');
        if (versions.length > 1) details.push(versions.length + ' versions');
        if (details.length) {
            const note = document.createElement('small');
            note.textContent = details.join(' · ');
            label.append(note);
        }
        const people = document.createElement('span');
        const count = reportHeadcount(report);
        people.textContent = count === null ? '—' : numberFormat.format(count) + ' pers.';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary';
        button.textContent = 'Ouvrir';
        button.setAttribute('aria-label', 'Ouvrir le rapport du ' + longDayFormat.format(date));
        button.addEventListener('click', () => showReport(key, report));
        row.append(label, people, button);
        container.append(row);
    }
}

function searchArchive() {
    const date = archiveDate(document.getElementById('search-date').value.trim());
    const feedback = document.getElementById('archive-feedback');
    if (!date) {
        feedback.textContent = 'Saisissez une date valide au format JJ/MM/AAAA.';
        return;
    }
    const key = date.toLocaleDateString('fr-FR');
    const report = archiveHistory()[key];
    feedback.textContent = report ? '' : 'Aucun rapport pour le ' + key + '.';
    if (report) showReport(key, report);
}

function isoLocalDate(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map(value => String(value).padStart(2, '0')).join('-');
}

function updateTopbarDate() {
    const date = new Date();
    const label = document.getElementById('today-date');
    label.dateTime = isoLocalDate(date);
    label.textContent = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
    const fieldDate = document.getElementById('field-date');
    fieldDate.dateTime = label.dateTime;
    fieldDate.textContent = label.textContent;
}

function renderDashboard({ maroc, africain, harvest, production, yieldPerPerson, includeHalfDay }) {
    currentWorkforce = maroc + africain;
    const donut = document.getElementById('staff-donut');
    const split = currentWorkforce ? Math.max(0, Math.min(100, maroc / currentWorkforce * 100)) : 0;
    donut.style.setProperty('--split', split + '%');
    donut.classList.toggle('has-data', currentWorkforce > 0);
    document.getElementById('donut-total').textContent = numberFormat.format(currentWorkforce);
    document.getElementById('metric-harvest').textContent = numberFormat.format(harvest);
    document.getElementById('metric-production').textContent = numberFormat.format(production);
    document.getElementById('metric-yield').textContent = numberFormat.format(yieldPerPerson) + ' kg/prs';
    document.getElementById('overview-half-status').textContent = includeHalfDay ? 'Demi-journée incluse' : 'Journée complète';
    updateTopbarDate();
    if (document.getElementById('view-overview').classList.contains('active')) renderTrend();
    if (document.getElementById('view-archives').classList.contains('active')) renderArchiveList();
}

function renderTrend() {
    const history = archiveHistory();
    const today = new Date();
    chartData = Array.from({ length: chartPeriod }, (_, index) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - chartPeriod + index + 1, 12);
        const archive = reportHeadcount(history[date.toLocaleDateString('fr-FR')]);
        const isToday = index === chartPeriod - 1;
        return { date, total: isToday && currentWorkforce !== 0 ? currentWorkforce : archive };
    });

    const totals = chartData.filter(entry => Number.isFinite(entry.total)).map(entry => entry.total);
    const max = Math.max(4, ...totals);
    const min = Math.min(0, ...totals);
    const step = Math.ceil((max - min) / 4);
    chartMax = min + step * 4;
    const axis = document.getElementById('chart-axis');
    const dates = document.getElementById('chart-dates');
    const points = document.getElementById('chart-points');
    const selection = document.getElementById('chart-selection');
    axis.replaceChildren();
    dates.replaceChildren();
    points.replaceChildren();
    selection.textContent = '';
    document.getElementById('chart-empty').hidden = totals.length > 0;
    for (let index = 0; index <= 4; index++) {
        const tick = document.createElement('span');
        tick.textContent = numberFormat.format(chartMax - index * step);
        axis.append(tick);
    }

    chartData = chartData.map((entry, index) => ({ ...entry,
        x: 1 + index / (chartPeriod - 1) * 98,
        y: 4 + (chartMax - entry.total) / (chartMax - min) * 92
    }));
    for (const index of [0, Math.round((chartPeriod - 1) / 3), Math.round((chartPeriod - 1) * 2 / 3), chartPeriod - 1]) {
        const label = document.createElement('span');
        label.style.left = chartData[index].x + '%';
        label.textContent = dayFormat.format(chartData[index].date);
        dates.append(label);
    }

    for (const entry of chartData) {
        if (!Number.isFinite(entry.total)) continue;
        const point = document.createElement('button');
        point.type = 'button';
        point.className = 'chart-point';
        point.style.left = entry.x + '%';
        point.style.top = entry.y + '%';
        const label = longDayFormat.format(entry.date) + ' · ' + numberFormat.format(entry.total) + ' pers.';
        point.setAttribute('aria-label', label);
        const reveal = () => { selection.textContent = label; };
        point.addEventListener('focus', reveal);
        point.addEventListener('pointerenter', reveal);
        point.addEventListener('click', reveal);
        points.append(point);
    }
    drawTrend();
}

function drawTrend() {
    const canvas = document.getElementById('attendance-chart');
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    context.scale(ratio, ratio);
    const styles = getComputedStyle(canvas);
    const accent = styles.getPropertyValue('--accent').trim();
    context.strokeStyle = styles.getPropertyValue('--border').trim();
    context.setLineDash([3, 4]);
    context.beginPath();
    for (let index = 0; index <= 4; index++) {
        const y = (4 + index * 23) * height / 100;
        context.moveTo(0, y);
        context.lineTo(width, y);
    }
    context.stroke();
    context.setLineDash([]);

    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, accent + '50');
    gradient.addColorStop(1, accent + '06');
    const segments = [];
    let active = [];
    for (const entry of chartData) {
        if (Number.isFinite(entry.total)) {
            active.push([entry.x * width / 100, entry.y * height / 100]);
        } else if (active.length) {
            segments.push(active);
            active = [];
        }
    }
    if (active.length) segments.push(active);

    for (const segment of segments) {
        if (segment.length < 2) continue;
        const trace = () => {
            context.beginPath();
            context.moveTo(...segment[0]);
            segment.slice(1).forEach(point => context.lineTo(...point));
        };
        trace();
        context.lineTo(segment.at(-1)[0], height * .96);
        context.lineTo(segment[0][0], height * .96);
        context.closePath();
        context.fillStyle = gradient;
        context.fill();
        trace();
        context.lineWidth = 2;
        context.strokeStyle = accent;
        context.stroke();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    let theme;
    try { theme = localStorage.getItem('agri_theme'); } catch {}
    setTheme(Object.hasOwn(appThemes, theme) ? theme : 'light');
    if (location.hash) switchView(location.hash.slice(1), { updateHistory: false, focus: false });
    window.addEventListener('hashchange', () => {
        switchView(location.hash.slice(1) || 'overview', { updateHistory: false });
    });
    const buttons = document.querySelectorAll('[data-period]');
    const applyPeriod = button => {
        chartPeriod = Number(button.dataset.period);
        buttons.forEach(option => option.setAttribute('aria-pressed', String(option === button)));
        renderTrend();
    };
    buttons.forEach(button => button.addEventListener('click', () => applyPeriod(button)));

    const plot = document.getElementById('chart-plot');
    let swipeStart;
    plot.addEventListener('touchstart', event => {
        swipeStart = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    plot.addEventListener('touchend', event => {
        if (!swipeStart) return;
        const end = event.changedTouches[0];
        const horizontal = end.clientX - swipeStart.clientX;
        const vertical = end.clientY - swipeStart.clientY;
        swipeStart = null;
        if (Math.abs(horizontal) < 45 || Math.abs(horizontal) < 1.6 * Math.abs(vertical)) return;
        const index = Array.from(buttons).findIndex(button => Number(button.dataset.period) === chartPeriod);
        const next = buttons[index + (horizontal < 0 ? 1 : -1)];
        if (next) applyPeriod(next);
    }, { passive: true });
    plot.addEventListener('touchcancel', () => { swipeStart = null; }, { passive: true });
    new ResizeObserver(drawTrend).observe(document.getElementById('chart-plot'));
    matchMedia('(max-width: 900px)').addEventListener?.('change', event => {
        if (!event.matches) closeNav();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && document.body.classList.contains('nav-open')) closeNav(true);
    });
});
