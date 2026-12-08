// XP history (daily hiscores snapshots kept by the app), friends tracker and combat level.
// Uses $, el, fmtNum, fmtShort, errText, kit and settings from sidebar.js.
let histDays = 7;

function svgEl(tag, attrs, ...kids) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
}
// One series of daily bars: thin, 2px gap, 4px rounded top on the baseline; hover shows the day's value.
// days = [{ day, gained, label?, unit? }]; opts.current = index of a bar to mark (e.g. this hour).
function barChart(days, opts = {}) {
    const W = 250, H = 90, top = 14, base = H - 16, unit = days[0]?.unit || 'XP';
    const max = Math.max(1, ...days.map(d => d.gained));
    const step = W / Math.max(days.length, 1), bw = Math.max(2, Math.min(18, step - 2));
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': opts.label || 'Overall XP gained per day' });
    svg.append(svgEl('line', { x1: 0, x2: W, y1: base, y2: base, class: 'axis' }));
    svg.append(svgEl('text', { x: 0, y: 10, class: 'tick' }, `${fmtShort(max)} ${unit}`));
    days.forEach((d, i) => {
        const h = Math.max(d.gained > 0 ? 2 : 0, (d.gained / max) * (base - top)), x = i * step + (step - bw) / 2, r = Math.min(4, bw / 2, h);
        const g = svgEl('g', { class: 'bar' + (i === opts.current ? ' now' : '') }, svgEl('title', {}, `${d.day}: ${fmtNum(d.gained)} ${unit}`));
        g.append(svgEl('rect', { x: i * step, y: 0, width: step, height: base, fill: 'transparent' })); // big hover target
        if (h > 0) g.append(svgEl('path', { d: `M${x},${base} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z` }));
        svg.append(g);
    });
    if (days.length) {
        const label = (d) => d.label ?? d.day.slice(5);
        svg.append(svgEl('text', { x: 0, y: H - 3, class: 'tick' }, label(days[0])));
        svg.append(svgEl('text', { x: W, y: H - 3, class: 'tick', 'text-anchor': 'end' }, label(days[days.length - 1])));
    }
    return svg;
}

// One price over time: 2px line, dots you can hover for the exact value. points = [[time, price]] (price may be null).
function lineChart(points, label) {
    const W = 250, H = 90, top = 14, base = H - 16, pts = points.filter(([, p]) => p != null);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label });
    if (pts.length < 2) return svg;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0], lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
    const X = (t) => (t - t0) / Math.max(1, t1 - t0) * (W - 8) + 4, Y = (p) => base - (hi === lo ? 0.5 : (p - lo) / (hi - lo)) * (base - top);
    const date = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    svg.append(svgEl('line', { x1: 0, x2: W, y1: base, y2: base, class: 'axis' }),
        svgEl('text', { x: 0, y: 10, class: 'tick' }, `${fmtShort(lo)}–${fmtShort(hi)} gp`),
        svgEl('path', { class: 'line', d: pts.map(([t, p], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(p).toFixed(1)}`).join('') }),
        ...pts.map(([t, p]) => svgEl('g', { class: 'dot' }, svgEl('title', {}, `${date(t)}: ${fmtNum(p)} gp`), svgEl('circle', { cx: X(t), cy: Y(p), r: 4 }))),
        svgEl('text', { x: 0, y: H - 3, class: 'tick' }, date(t0)), svgEl('text', { x: W, y: H - 3, class: 'tick', 'text-anchor': 'end' }, date(t1)));
    return svg;
}

function histNames() {
    return [...new Set([settings.myName, ...settings.friends].filter(Boolean).map(n => n.toLowerCase()))];
}
async function renderHistory() {
    const names = histNames(), sel = $('hist-name'), keep = sel.value;
    sel.replaceChildren(...names.map(n => el('option', { value: n, textContent: n })));
    if (names.includes(keep)) sel.value = keep;
    if (!sel.value) { $('hist-info').textContent = 'Start the XP tracker once with your name, or follow a friend below, to begin a history.'; $('hist-chart').replaceChildren(); $('hist').replaceChildren(); return; }
    const p = await kit.xpProgress(sel.value, histDays);
    if (!p.period) {
        $('hist-info').textContent = `${p.snapshots} snapshot${p.snapshots === 1 ? '' : 's'} so far. Gains show from the second day on.`;
        $('hist-chart').replaceChildren(); $('hist').replaceChildren();
        return;
    }
    const total = p.period.gains[0].gained, rows = p.period.gains.slice(1).filter(g => g.gained > 0).sort((a, b) => b.gained - a.gained);
    $('hist-info').textContent = `${fmtNum(total)} XP from ${p.period.from} to ${p.period.to}.`;
    $('hist-chart').replaceChildren(barChart(p.daily));
    $('hist').replaceChildren(...rows.map(g => el('tr', {}, el('td', { textContent: g.name }), el('td', { className: 'num', textContent: fmtNum(g.gained) }))));
}
$('hist-name').onchange = renderHistory;
document.querySelectorAll('#hist-days button').forEach(b => b.onclick = () => {
    histDays = Number(b.dataset.days);
    document.querySelectorAll('#hist-days button').forEach(x => x.classList.toggle('active', x === b));
    renderHistory();
});
$('hist-refresh').onclick = async () => {
    $('hist-refresh').textContent = 'Updating…';
    try { settings.xpHistory = await kit.recordHistory(histNames()); } finally { $('hist-refresh').textContent = 'Update now'; }
    renderHistory(); renderFriends();
};

// ---------- friends: this week's gains, most first ----------
async function renderFriends() {
    const rows = await Promise.all(settings.friends.map(async n => {
        const [day, week] = await Promise.all([kit.xpProgress(n, 1), kit.xpProgress(n, 7)]);
        return { n, day: day.period?.gains[0].gained ?? null, week: week.period?.gains[0].gained ?? null };
    }));
    rows.sort((a, b) => (b.week ?? -1) - (a.week ?? -1));
    $('friends').replaceChildren(el('tr', {}, ...['Name', 'Today', '7 days', ''].map((t, i) => el('th', { textContent: t, className: i ? 'num' : '' }))),
        ...rows.map(r => el('tr', {}, el('td', { textContent: r.n }), el('td', { className: 'num', textContent: r.day == null ? '–' : fmtShort(r.day) }),
            el('td', { className: 'num', textContent: r.week == null ? '–' : fmtShort(r.week) }),
            el('td', { className: 'num' }, el('button', { textContent: '×', title: 'Stop following', onclick: () => {
                settings.friends = settings.friends.filter(f => f !== r.n); kit.set('friends', settings.friends); renderFriends(); renderHistory();
            } })))));
}
$('friend-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('friend-name').value.trim().toLowerCase();
    if (!name || settings.friends.includes(name)) return;
    $('friend-error').textContent = '';
    try { await kit.hiscores(name); } catch (err) { $('friend-error').textContent = errText(err); return; }
    settings.friends = [...settings.friends, name];
    kit.set('friends', settings.friends);
    $('friend-name').value = '';
    settings.xpHistory = await kit.recordHistory([name]);
    renderFriends(); renderHistory();
};

// ---------- combat level (shown under a hiscores lookup) ----------
async function renderCombat(rows) {
    const lv = Object.fromEntries(['Attack', 'Strength', 'Defence', 'Hitpoints', 'Prayer', 'Ranged', 'Magic']
        .map(s => [s, rows.find(r => r.name === s)?.level ?? (s === 'Hitpoints' ? 10 : 1)]));
    const c = await kit.combatLevel(lv);
    $('combat').replaceChildren(el('h2', { textContent: `Combat level ${c.level}` }),
        c.next ? el('table', {}, ...Object.entries(c.next).filter(([, n]) => n).map(([k, n]) =>
            el('tr', {}, el('td', { textContent: k }), el('td', { className: 'num', textContent: `+${n} level${n === 1 ? '' : 's'}` })))) : el('p', { className: 'hint', textContent: 'Maxed.' }),
        c.next ? el('p', { className: 'hint', textContent: 'Any one of these gets you to the next combat level.' }) : '');
}
