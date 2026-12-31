const unknownOriginLabel = 'À préciser';
const movementTeamKinds = ['marocaine', 'subsaharienne'];

// A team hire records people. Transfers record teams, with a separate optional headcount.
function hireTeamLabel(entry) {
    return entry.teamKind ? 'Équipe ' + entry.teamKind : 'Équipe';
}

function hireLabels(entry) {
    if (entry.type === 'ÉQUIPE') return [hireTeamLabel(entry), entry.team];
    const label = entry.recruitKind ? 'Recrues ' + entry.recruitKind + 's' : 'Nouvelles recrues';
    const host = entry.hostKind ? ['Équipe ' + entry.hostKind, entry.team].filter(Boolean).join(' · ')
        : entry.team ? 'Dans l’équipe ' + entry.team : '';
    return [label, host];
}

function hireText(entry) {
    return [...hireLabels(entry), countPeople(entry.count) + ' prs'].filter(Boolean).join(' · ');
}

// Movement figures describe the whole group. They never add to attendance.
// Older versions saved the direction, location and optional team in one string.
function teamMovement(entry) {
    if (entry?.type === 'ÉQUIPE') return entry;
    if (typeof entry !== 'string') return null;
    const match = entry.trim().match(/^(?:(?:transf[ée]r[ée]s?|transferts?|[ée]trangers?)\s*:\s*)?(\d+)\s+(?:[ée]quipes?|[ée]q)\.?\s+(?:vers|du|de)\s+(.+?)(?: · (.*))?$/i);
    if (!match || !countPeople(match[1])) return null;
    return { type: 'ÉQUIPE', count: Number(match[1]), headcount: null, location: match[2], team: match[3] || '' };
}

function teamMovementAmount(entry) {
    const description = entry.teamKind ? ' ' + entry.teamKind + (entry.count > 1 ? 's' : '') : '';
    return entry.count + ' Éq' + description + (entry.headcount ? ' · ' + entry.headcount + ' prs' : '');
}

function movementText(entry, direction) {
    const group = teamMovement(entry);
    if (!group) return entry;
    const label = direction === 'Vers' ? 'Transféré' : 'Étrangers';
    return label + ' : ' + [group.team, direction + ' ' + group.location, teamMovementAmount(group)].filter(Boolean).join(' · ');
}

function operationGroups(operations) {
    const groups = new Map();
    operations.forEach((operation, index) => {
        const key = nameKey(operation.name);
        const group = groups.get(key) || { name: operation.name, entries: [], count: 0 };
        group.entries.push({ operation, index });
        group.count += countPeople(operation.count);
        groups.set(key, group);
    });
    return [...groups.values()];
}

function resolveAllocation(draft, team, source, activeTeams = [...draft.teams, ...draft.halfTeams]) {
    if (source === 'unknown') return { kind: 'unknown' };

    if (source?.startsWith('residence:')) {
        const mode = source.slice(10);
        return Object.hasOwn(noVehicleLabels, mode) ? { kind: 'residence', mode, owner: team } : { kind: 'unknown' };
    }

    if (source?.startsWith('vehicle:')) {
        const id = source.slice(8);
        const vehicle = draft.transports.find(entry => entry.id === id);
        return vehicle ? { kind: 'vehicle', vehicle, id } : { kind: 'unknown' };
    }

    const owner = source?.startsWith('team:') ? activeTeams.find(entry => entry.id === source.slice(5))
        : source ? activeTeams.find(entry => entry.name === source) : team;
    if (!owner) return { kind: 'unknown' };
    if (Object.hasOwn(noVehicleLabels, owner.transportMode)) return { kind: 'residence', mode: owner.transportMode, owner };
    if (owner.transportMode === 'unknown') return { kind: 'unknown', owner };

    const vehicle = draft.transports.find(entry => entry.id === owner.transportId);
    if (vehicle) return { kind: 'vehicle', vehicle, id: vehicle.id, owner, inherited: true };
    if (owner.matricule || owner.depart || owner.vehicleType || owner.nameKind === 'driver') {
        return { kind: 'vehicle', vehicle: owner, id: owner.id || owner.name, owner, legacy: true };
    }
    return { kind: 'unknown', owner };
}

function allocationLabel(allocation, detailed = false) {
    if (allocation.kind === 'residence') return noVehicleLabels[allocation.mode];
    if (allocation.kind !== 'vehicle') return unknownOriginLabel;

    const { vehicle, legacy } = allocation;
    const driver = !legacy || vehicle.nameKind === 'driver' ? vehicle.name : '';
    const departure = vehicle.depart;
    const plate = formatTransportMatricule(vehicle.matricule);
    const parts = detailed ? [driver, departure, plate] : [driver || departure, (driver && departure) || plate];
    return [...new Set(parts.filter(Boolean))].join(' • ') || vehicle.vehicleType || 'Véhicule';
}

function isGuardDuty(name) {
    return nameKey(name) === 'gardiennage';
}

function isSupervision(name) {
    const role = nameKey(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /^(?:encadrement|encadrants?|caporal|caporaux|chefs? d['’ ]equipes?)\b/.test(role);
}

function canSplitSupervision(team, op) {
    return team.type === 'africain' && !isSupervision(op.name) && !/gardien/i.test(op.name)
        && (!op.customCat || op.customCat === 'MO') && (!op.guardMode || op.guardMode === 'none');
}

// Reassign part of an existing count. Keep the same transport, and don't guess which names moved.
function splitSupervision(draft, team, op, amount) {
    if (!amount || !canSplitSupervision(team, op) || !Number.isInteger(amount) || amount < 0 || amount > op.count) return;
    const source = stableAllocationSource(draft, team, op.source);
    const target = team.ops.find(row => nameKey(row.name) === nameKey(SUPERVISION_OP)
        && stableAllocationSource(draft, team, row.source) === source);
    op.count -= amount;
    if (target) target.count += amount;
    else team.ops.push({ name: SUPERVISION_OP, source:op.source || '', customCat: 'MO', count: amount });
}

function tallyOperation(result, team, operation, label) {
    const stats = result.full;
    const count = operation.count;
    // Older entries can carry FF even though their operation is supervision.
    if (team.type === 'africain' && isSupervision(label)) { stats.a_enc += count; return; }
    if (operation.customCat === 'pending') { stats.pending = (stats.pending || 0) + count; return; }
    if (operation.customCat === 'FF') { stats.m_ff += count; return; }
    if (operation.customCat === 'PF') { stats.m_pf += count; return; }
    // Gardiennage records the duty performed that day, including assigned workers.
    if (isGuardDuty(operation.name)) { stats.m_gard += count; return; }

    if (count && ((!operation.guardMode && operation.importedNames?.length && /gardien/i.test(label))
        || (operation.guardMode === 'mixed' && operation.guardCount === null))) result.guardsPending = true;
    const guards = operation.guardMode === 'all' ? count
        : operation.guardMode === 'mixed' ? Math.min(countPeople(operation.guardCount), countPeople(count))
        : operation.guardMode === 'none' ? 0
        : !operation.importedNames?.length && /gardien/i.test(label) ? count : 0;
    stats.m_gard += guards;
    const other = count - guards;

    if (team.type === 'africain') stats.a_mo += other;
    else if (!operation.customCat && (label.includes('encadrement') || label.includes('contrôle'))) stats.m_ff += other;
    else stats.m_mo += other;
}

// Filters the displayed totals only. The zero-count allocations remain editable.
function operationReportRows(stats) {
    return Object.entries(stats?.globalOps || {}).map(([name, value]) => [name, countPeople(value)])
        .filter(([, count]) => count > 0);
}

function summarizeDraft(draft) {
    const full = { m_mo: 0, m_ff: 0, m_pf: 0, m_gard: 0, a_mo: 0, a_enc: 0 };
    const globalOps = Object.create(null);
    const manualEntries = [
        ['POSTE FIXE', 'Poste Fixe', 'm_pf'], ['CONTRÔLEUR', 'Contrôleur', 'm_ff'],
        ['FAUX FIXE', 'Faux Fixe', 'm_ff'], ['GARDIENS', 'Gardiens', 'm_gard']
    ];
    for (const [key, label, category] of manualEntries) {
        const count = draft.inputs[key] || 0;
        full[category] += count;
        if (count > 0) globalOps[label] = count;
    }

    const activeTeams = draft.includeHalfDayInRecap ? [...draft.teams, ...draft.halfTeams] : draft.teams;
    const transports = collectTransports(draft, activeTeams);
    const result = {
        full, half: { mo: 0, enc: 0, count: 0, ops: Object.create(null) },
        header: draft.headerInfo, extra: draft.extraInfo, globalOps,
        transportCounts: transports.teamCounts, transportList: transports.vehicles, sansTransList: transports.residences,
        rendement: Object.create(null), globalRecolteWorkers: 0,
        halfRows: [], halfDetails: { rec: 0, deg: 0, enc: 0 },
        harvest: { maroc: [], africain: [] }, africanTeams: [], hasDomainTeams: false, guardsPending: false
    };

    for (const [teams, isHalf] of [[draft.teams, false], [draft.halfTeams, true]]) {
        const inDaily = !isHalf || draft.includeHalfDayInRecap;
        for (const team of teams) {
            const operations = team.ops || [];
            const count = operations.reduce((sum, operation) => sum + operation.count, 0);
            if (!count) continue;

            if (isHalf) {
                if (count > 0) result.half.count++;
                result.halfRows.push({ sortKey: team.startT || '99:99', displayTime: team.startT || '--:--', name: team.name, count });
            }
            if (inDaily && team.type === 'domaine') result.hasDomainTeams = true;
            if (inDaily && team.type === 'africain' && count > 0) result.africanTeams.push({ name: team.name, count });

            let hasHarvest = false;
            const harvest = { name: team.name, cap: 0, rec: 0, deg: 0 };
            for (const operation of operations) {
                const amount = operation.count;
                const label = operation.name.toLowerCase();
                const supervisors = isSupervision(label);
                const isHarvest = !supervisors && isHarvestOperation(label);
                const clearing = !supervisors && label.includes('dégagement');

                if (isHalf) {
                    result.half[supervisors ? 'enc' : 'mo'] += amount;
                    result.half.ops[operation.name] = (result.half.ops[operation.name] || 0) + amount;
                    if (isHarvest) result.halfDetails.rec += amount;
                    if (clearing) result.halfDetails.deg += amount;
                    if (supervisors) result.halfDetails.enc += amount;
                }
                if (!inDaily) continue;

                globalOps[operation.name] = (globalOps[operation.name] || 0) + amount;
                tallyOperation(result, team, operation, label);
                if (isHarvest) {
                    hasHarvest = true;
                    harvest.rec += amount;
                    result.globalRecolteWorkers += amount;
                    if (team.serre) {
                        const greenhouse = result.rendement[team.serre] || { people: 0 };
                        greenhouse.people += amount;
                        result.rendement[team.serre] = greenhouse;
                    }
                } else if (clearing) harvest.deg += amount;
                else if (supervisors || label.includes('caporal') || label.includes('contrôle')) harvest.cap += amount;
            }
            if (hasHarvest) result.harvest[team.type === 'africain' ? 'africain' : 'maroc'].push(harvest);
        }
    }

    result.halfRows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    return result;
}

function stableAllocationSource(draft, team, source) {
    const allocation = resolveAllocation(draft, team, source);
    if (allocation.kind === 'vehicle' && !allocation.legacy) return 'vehicle:' + allocation.id;
    if (allocation.kind === 'residence') return 'residence:' + allocation.mode;
    if (allocation.kind === 'unknown') return 'unknown';
    return source || '';
}

function unassignedWorkforce(draft) {
    const teams = draft.includeHalfDayInRecap ? [...draft.teams, ...draft.halfTeams] : draft.teams;
    return teams.reduce((total, team) => total + (team.ops || []).reduce((count, operation) => {
        const allocation = resolveAllocation(draft, team, operation.source);
        return count + (allocation.kind === 'unknown' && allocation.owner?.showInTransport !== false
            ? countPeople(operation.count) : 0);
    }, 0), 0);
}
