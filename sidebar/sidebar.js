// Sidebar UI. Talks to the app only through window.kit (preload.js).
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const fmtNum = (n) => n == null ? '–' : n.toLocaleString('en-US');
let settings;
let build = { flavor: 'public', tested: [] }; // from kit.build()
let levelXp = [];

// ---------- panels ----------
function openPanel(name, fromClick = true) {
    document.querySelectorAll('#panels section').forEach(s => s.classList.toggle('active', s.dataset.panel === name));
    document.querySelectorAll('#strip [data-open]').forEach(b => b.classList.toggle('active', b.dataset.open === name));
    if (settings.panel !== name) kit.set('panel', name);
    settings.panel = name;
    $('panels').scrollTop = 0;
    if (fromClick && document.body.classList.contains('collapsed')) setCollapsed(false);
    if (name === 'worlds' && !$('worlds').dataset.loaded) loadWorlds();
    if (name === 'worlds') renderBusy();
    if (name === 'gallery') renderGallery();
    if (name === 'timers') renderPlayTime();
    if (name === 'planner') renderPlanner();
    if (name === 'diary') renderDiary();
}
// Sidebar buttons can be turned off in Settings; the installer shows only tested panels.
const unreleased = (name) => name !== 'settings' && build.flavor === 'public' && !build.tested.includes(name);
const panelOff = (name) => unreleased(name) || settings.hiddenPanels.includes(name);
function applyPanelToggles() {
    document.querySelectorAll('#strip [data-open]').forEach(b => b.hidden = b.dataset.open !== 'settings' && panelOff(b.dataset.open));
    $('panel-toggles').replaceChildren(...[...document.querySelectorAll('#strip [data-open]')].filter(b => b.dataset.open !== 'settings' && !unreleased(b.dataset.open)).map(b => {
        const box = el('input', { type: 'checkbox', checked: !settings.hiddenPanels.includes(b.dataset.open) });
        box.onchange = async () => {
            settings = await kit.set('hiddenPanels', box.checked ? settings.hiddenPanels.filter(p => p !== b.dataset.open) : [...settings.hiddenPanels, b.dataset.open]);
            applyPanelToggles();
        };
        return el('label', {}, box, b.title.split(/[:(]/)[0].trim());
    }));
}
function setCollapsed(c) {
    document.body.classList.toggle('collapsed', c);
    kit.set('sidebarOpen', !c);
}
document.querySelectorAll('#strip [data-open]').forEach(b => b.onclick = () => openPanel(b.dataset.open));
$('collapse').onclick = () => setCollapsed(!document.body.classList.contains('collapsed'));

// ---------- beep (for warnings) ----------
let audio;
function beep() {
    audio ||= new AudioContext();
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = 880; gain.gain.value = 0.15;
    osc.connect(gain).connect(audio.destination);
    osc.start(); osc.stop(audio.currentTime + 0.25);
}
kit.onBeep(beep);

// ---------- worlds ----------
let lastWorlds = [];
async function switchTo(w) {
    if (w.current || !(await kit.confirm(`Switch to World ${w.id}?\n\nLog out first: if you are still logged in, you stay in the game on this world for up to a minute.`))) return;
    settings = await kit.switchWorld(w.id);
    loadWorlds();
}
async function loadWorlds() {
    const table = $('worlds');
    table.dataset.loaded = '1';
    table.replaceChildren(el('tr', {}, el('td', { textContent: 'Loading…' })));
    try {
        const worlds = lastWorlds = await kit.worlds();
        const head = el('tr', {}, ...['', 'World', 'Where', 'Players', 'Ping'].map((t, i) => el('th', { textContent: t, className: i > 2 ? 'num' : '' })));
        table.replaceChildren(head, ...worlds.map(w => {
            const fav = settings.favoriteWorlds.includes(w.id);
            const star = el('td', { className: 'star' + (fav ? ' on' : ''), textContent: fav ? '★' : '☆', title: fav ? 'Unstar' : 'Star this world' });
            star.onclick = (e) => {
                e.stopPropagation();
                settings.favoriteWorlds = fav ? settings.favoriteWorlds.filter(x => x !== w.id) : [...settings.favoriteWorlds, w.id];
                kit.set('favoriteWorlds', settings.favoriteWorlds);
                loadWorlds();
            };
            const row = el('tr', { className: 'click' + (w.current ? ' current' : '') }, star,
                el('td', { textContent: w.id }), el('td', { textContent: w.region + (w.members ? '' : ' · Free') }),
                el('td', { className: 'num', textContent: w.players.replace(/ players?/, '') }), el('td', { className: 'num', textContent: w.ping == null ? '–' : w.ping + ' ms' }));
            row.onclick = () => switchTo(w);
            return row;
        }));
    } catch (e) {
        table.replaceChildren(el('tr', {}, el('td', { className: 'error', textContent: 'Could not load worlds: ' + e.message })));
    }
}
$('worlds-refresh').onclick = loadWorlds;
$('worlds-best').onclick = () => {
    const pool = lastWorlds.filter(w => w.ping != null && (!settings.favoriteWorlds.length || settings.favoriteWorlds.includes(w.id)));
    const best = pool.sort((a, b) => a.ping - b.ping)[0];
    if (best) switchTo(best);
};

// ---------- play time ----------
const fmtDuration = (s) => s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
async function renderPlayTime() {
    const p = await kit.playTime();
    $('playtime').replaceChildren(...[['Today', p.today], ['Last 7 days', p.week], ['All time', p.total]]
        .map(([k, v]) => el('tr', {}, el('td', { textContent: k }), el('td', { className: 'num', textContent: fmtDuration(v) }))));
}

// ---------- screenshot gallery ----------
async function renderGallery() {
    const shots = await kit.screenshots();
    $('gallery').replaceChildren(...shots.map(s => el('img', { src: s.thumb, title: s.name, alt: s.name, onclick: () => kit.openScreenshot(s.name) })));
    if (!shots.length) $('gallery').append(el('p', { className: 'hint', textContent: 'No screenshots yet.' }));
}
$('gallery-shot').onclick = () => kit.screenshot();
$('gallery-folder').onclick = () => kit.openScreenshots();

// ---------- Discord status ----------
async function updateDiscordUi() { $('discord-error').textContent = settings.discord ? await kit.discordStatus() : ''; }
$('discord-on').onchange = async (e) => { settings = await kit.set('discord', e.target.checked); updateDiscordUi(); };
$('discord-id').onchange = async (e) => { settings = await kit.set('discordAppId', e.target.value.trim()); updateDiscordUi(); };
$('low-detail').onchange = async (e) => {
    if (!(await kit.confirm('Reload the game with the new detail level? Log out first.'))) { e.target.checked = settings.lowDetail; return; }
    settings = await kit.set('lowDetail', e.target.checked);
    kit.reloadGame();
};

// ---------- AFK timer ----------
kit.onAfk((left) => {
    $('afk').textContent = left == null ? 'off' : `${left}s`;
    $('afk').classList.toggle('warn', left != null && left <= Math.max(10, settings.afkWarnAt));
});
$('afk-on').onchange = (e) => kit.set('afkTimer', e.target.checked).then(s => settings = s);
$('afk-warn').onchange = (e) => kit.set('afkWarnAt', Math.min(89, Math.max(0, Number(e.target.value) || 0))).then(s => settings = s);

// ---------- stopwatch ----------
let swStart = null, swElapsed = 0;
const swNow = () => swElapsed + (swStart ? performance.now() - swStart : 0);
const fmtSw = (ms) => { const s = ms / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
$('sw-start').onclick = () => {
    if (swStart) { swElapsed = swNow(); swStart = null; $('sw-start').textContent = 'Start'; }
    else { swStart = performance.now(); $('sw-start').textContent = 'Pause'; }
};
$('sw-lap').onclick = () => { if (swNow() > 0) $('sw-laps').append(el('li', { textContent: fmtSw(swNow()) })); };
$('sw-reset').onclick = () => { swStart = null; swElapsed = 0; $('sw-start').textContent = 'Start'; $('sw-laps').replaceChildren(); };

// ---------- countdown timers (saved in settings.timers) ----------
const fmtLeft = (ms) => {
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
function saveTimers() { kit.set('timers', settings.timers); }
function renderTimers() {
    $('timers').replaceChildren(...settings.timers.map(t => {
        const left = t.endsAt - Date.now();
        const remove = el('button', { textContent: '×', title: 'Remove' });
        remove.onclick = () => { settings.timers = settings.timers.filter(x => x.id !== t.id); saveTimers(); renderTimers(); };
        const again = el('button', { textContent: '↻', title: 'Start again' });
        again.onclick = () => { t.endsAt = Date.now() + t.minutes * 60_000; t.notified = false; saveTimers(); renderTimers(); };
        return el('li', { className: left <= 0 ? 'done' : '' }, el('span', { className: 'name', textContent: t.name }),
            el('span', { className: 'left', textContent: left <= 0 ? 'Done' : fmtLeft(left) }), again, remove);
    }));
}
// Only the time text changes every tick; rebuilding the list would eat clicks on its buttons.
function tickTimers() {
    [...$('timers').children].forEach((li, i) => {
        const t = settings.timers[i];
        if (!t) return;
        const left = t.endsAt - Date.now();
        li.classList.toggle('done', left <= 0);
        li.querySelector('.left').textContent = left <= 0 ? 'Done' : fmtLeft(left);
    });
}
$('t-add').onclick = () => {
    const minutes = Number($('t-min').value);
    if (!(minutes > 0)) return;
    const name = $('t-name').value.trim() || `${minutes} min timer`;
    settings.timers.push({ id: Date.now(), name, minutes, endsAt: Date.now() + minutes * 60_000, notified: false });
    $('t-name').value = '';
    saveTimers(); renderTimers();
};
function checkTimers() {
    let changed = false;
    for (const t of settings.timers) {
        if (!t.notified && t.endsAt <= Date.now()) { t.notified = true; changed = true; kit.notify('Timer done', t.name); }
    }
    if (changed) saveTimers();
}

// ---------- notes ----------
let notesTimer;
$('notes').oninput = () => { clearTimeout(notesTimer); notesTimer = setTimeout(() => kit.set('notes', $('notes').value), 400); };

// ---------- hiscores + goal calculator ----------
let hsRows = [], hsSelected = null;
$('hs-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('hs-name').value.trim();
    if (!name) return;
    $('hs-error').textContent = '';
    $('hs').replaceChildren(el('tr', {}, el('td', { textContent: 'Loading…' })));
    try {
        hsRows = await kit.hiscores(name);
        kit.set('hiscoreName', name);
        renderHiscores();
        renderCombat(hsRows);
        settings.hiscoreName = name;
    } catch (err) {
        $('hs').replaceChildren();
        $('hs-error').textContent = String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    }
};
function renderHiscores() {
    const head = el('tr', {}, el('th', { textContent: 'Skill' }), el('th', { className: 'num', textContent: 'Level' }), el('th', { className: 'num', textContent: 'XP' }), el('th', { className: 'num', textContent: 'Rank' }));
    $('hs').replaceChildren(head, ...hsRows.map(r => {
        const row = el('tr', { className: (r.name !== 'Overall' && r.xp != null ? 'click' : '') + (hsSelected === r.name ? ' selected' : '') },
            el('td', { textContent: r.name }), el('td', { className: 'num', textContent: r.level ?? '–' }),
            el('td', { className: 'num', textContent: fmtNum(r.xp) }), el('td', { className: 'num', textContent: fmtNum(r.rank) }));
        if (r.name !== 'Overall' && r.xp != null) row.onclick = () => { hsSelected = r.name; renderHiscores(); renderGoal(); };
        return row;
    }));
}
function renderGoal() {
    const r = hsRows.find(x => x.name === hsSelected);
    $('goal').hidden = !r;
    if (!r) return;
    $('goal-title').textContent = `${r.name} goal`;
    const input = $('goal-level');
    if (!input.value || Number(input.value) <= r.level) input.value = Math.min(99, r.level + 1);
    const target = Math.min(99, Math.max(2, Number(input.value)));
    const need = Math.max(0, levelXp[target - 1] - r.xp);
    $('goal-out').textContent = need === 0 ? `Already level ${target}.` : `${fmtNum(need)} XP to level ${target} (you have ${fmtNum(r.xp)}).`;
    renderActions(r, need);
}
// Combat XP is per damage, not per action (Hitpoints gets a third of that, Magic adds the spell's base XP).
const COMBAT_NOTE = { Attack: 4, Strength: 4, Defence: 4, Ranged: 4, Hitpoints: 4 / 3 };
function renderActions(r, need) {
    const list = ACTIONS[r.name];
    if (!need || (!list && !COMBAT_NOTE[r.name])) { $('goal-actions').replaceChildren(); return; }
    if (!list) {
        $('goal-actions').replaceChildren(el('tr', {}, el('td', { textContent: `${Math.round(COMBAT_NOTE[r.name] * 100) / 100} XP per damage: about ${fmtNum(Math.ceil(need / COMBAT_NOTE[r.name]))} damage.` })));
        return;
    }
    const head = el('tr', {}, el('th', { textContent: 'Action' }), el('th', { className: 'num', textContent: 'Lvl' }), el('th', { className: 'num', textContent: 'XP' }), el('th', { className: 'num', textContent: 'Needed' }));
    $('goal-actions').replaceChildren(head, ...list.map(a => el('tr', { className: a.level > r.level ? 'locked' : '', title: a.level > r.level ? `Needs level ${a.level}` : '' },
        el('td', { textContent: a.name }), el('td', { className: 'num', textContent: a.level }),
        el('td', { className: 'num', textContent: a.xp }), el('td', { className: 'num', textContent: fmtNum(Math.ceil(need / a.xp)) }))));
}
$('goal-level').oninput = renderGoal;

// ---------- XP tracker (hiscores snapshots, kept in the main process) ----------
const errText = (err) => String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const fmtHours = (h) => h == null ? '–' : h >= 100 ? '99+ h' : h >= 1 ? `${Math.floor(h)}h ${Math.round(h % 1 * 60)}m` : `${Math.max(1, Math.round(h * 60))}m`;
const fmtShort = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : fmtNum(Math.round(n));
let xpTimer = null;
function renderXp(s) {
    $('xp-toggle').textContent = s ? 'Stop' : 'Start';
    $('xp-name').disabled = !!s;
    if (!s) { $('xp-info').textContent = 'Press Start when you begin playing. Gains count from that moment.'; $('xp').replaceChildren(); return; }
    $('xp-info').textContent = `${s.name}: ${fmtNum(s.total)} XP in ${fmtHours(s.hours)}. Checked ${new Date(s.checkedAt).toLocaleTimeString()}.`;
    if (!s.rows.length) { $('xp').replaceChildren(el('tr', {}, el('td', { textContent: 'No XP gained yet, or the hiscores have not updated.' }))); return; }
    const head = el('tr', {}, ...['Skill', 'Gained', 'XP/h', 'Level in'].map((t, i) => el('th', { textContent: t, className: i ? 'num' : '' })));
    $('xp').replaceChildren(head, ...s.rows.map(r => el('tr', { title: `Level ${r.level}, ${fmtNum(r.toNext)} XP to next` },
        el('td', { textContent: r.name }), el('td', { className: 'num', textContent: fmtShort(r.gained) }),
        el('td', { className: 'num', textContent: fmtShort(r.perHour) }), el('td', { className: 'num', textContent: r.toNext ? fmtHours(r.hoursToNext) : 'max' }))));
}
async function checkXp() {
    try { $('xp-error').textContent = ''; renderXp(await kit.xpCheck()); } catch (err) { $('xp-error').textContent = errText(err); }
}
function pollXp(on) { clearInterval(xpTimer); xpTimer = on ? setInterval(checkXp, 120_000) : null; }
$('xp-form').onsubmit = async (e) => {
    e.preventDefault();
    $('xp-error').textContent = '';
    if (settings.xpSession) { await kit.xpStop(); settings.xpSession = null; pollXp(false); renderXp(null); return; }
    const name = $('xp-name').value.trim();
    if (!name) return;
    try { renderXp(await kit.xpStart(name)); settings.xpSession = { name }; kit.set('hiscoreName', name); pollXp(true);
        if (settings.myName !== name.toLowerCase()) { settings.myName = name.toLowerCase(); kit.set('myName', settings.myName); kit.recordHistory([name]).then(h => { settings.xpHistory = h; renderHistory(); }); } }
    catch (err) { $('xp-error').textContent = errText(err); }
};

// ---------- prices (markets.lostcity.rs) ----------
let prTimer, prSeq = 0;
const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 60 ? `${m}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
const gp = (n) => n == null ? '–' : fmtNum(Math.round(n * 10) / 10) + ' gp';
$('pr-q').oninput = () => {
    clearTimeout(prTimer);
    prTimer = setTimeout(async () => {
        const seq = ++prSeq;
        try {
            $('pr-error').textContent = '';
            const items = await kit.marketSearch($('pr-q').value);
            if (seq !== prSeq) return; // a newer search is on its way
            $('pr-results').replaceChildren(...items.map(i => {
                const li = el('li', { className: 'click', textContent: i.name });
                li.onclick = () => showItem(i.slug);
                return li;
            }));
        } catch (err) { $('pr-error').textContent = errText(err); }
    }, 300);
};
async function showItem(slug) {
    $('pr-results').replaceChildren();
    $('pr-error').textContent = '';
    $('pr-item').replaceChildren(el('p', { textContent: 'Loading…' }));
    try {
        const m = await kit.marketItem(slug);
        const line = (k, v) => el('tr', {}, el('td', { textContent: k }), el('td', { className: 'num', textContent: v }));
        const link = el('a', { textContent: 'Open on markets', href: '#' });
        link.onclick = (e) => { e.preventDefault(); kit.openLink(`https://markets.lostcity.rs/items/${m.slug}`); };
        $('pr-item').replaceChildren(el('h2', { textContent: m.name }),
            el('table', {}, line('Typical', gp(m.typical)), line('Cheapest seller', gp(m.lowestSell)), line('Best buyer', gp(m.highestBuy)),
                line('Shop value', gp(m.shopValue)), line('Open offers', fmtNum(m.openCount)), line('Sales ever', fmtNum(m.salesTotal))),
            el('h2', { textContent: 'Recent sales' }),
            m.sales.length ? el('table', {}, ...m.sales.slice(0, 10).map(s => el('tr', {}, el('td', { textContent: s.type === 'buy' ? 'bought' : 'sold' }),
                el('td', { className: 'num', textContent: '×' + fmtNum(s.quantity) }), el('td', { className: 'num', textContent: gp(s.price) }),
                el('td', { className: 'num', textContent: s.at ? ago(s.at) : '' })))) : el('p', { className: 'hint', textContent: 'No sales for coins yet.' }),
            el('p', {}, link));
    } catch (err) { $('pr-item').replaceChildren(); $('pr-error').textContent = errText(err); }
}

// ---------- quests (ticked by hand, saved in settings.questsDone) ----------
function renderQuests() {
    const done = new Set(settings.questsDone), hide = $('q-hide').checked;
    const total = QUESTS.Free.length + QUESTS.Members.length;
    $('q-count').textContent = `${[...done].filter(q => QUESTS.Free.includes(q) || QUESTS.Members.includes(q)).length} / ${total}`;
    $('quests').replaceChildren(...Object.entries(QUESTS).flatMap(([group, names]) => [
        el('h2', { textContent: group }),
        ...names.filter(q => !hide || !done.has(q)).map(q => {
            const box = el('input', { type: 'checkbox', checked: done.has(q) });
            box.onchange = () => {
                settings.questsDone = box.checked ? [...done, q] : [...done].filter(x => x !== q);
                kit.set('questsDone', settings.questsDone);
                renderQuests();
            };
            return el('label', { className: 'quest' + (done.has(q) ? ' done' : '') }, box, q);
        }),
    ]));
}
$('q-hide').onchange = renderQuests;
$('spawns-open').onclick = () => kit.openSpawnMap();
$('q-guides').onclick = () => kit.openLink('https://2004.losthq.rs/?p=questguides');

// ---------- links ----------
document.querySelectorAll('.links a').forEach(a => a.onclick = () => kit.openLink(a.dataset.url));

// ---------- settings ----------
$('on-top').onchange = (e) => kit.set('alwaysOnTop', e.target.checked);
$('zoom').oninput = (e) => { $('zoom-val').textContent = Math.round(e.target.value * 100) + '%'; kit.set('zoom', Number(e.target.value)); };
kit.onSettings((s) => { settings = s; $('zoom').value = s.zoom; $('zoom-val').textContent = Math.round(s.zoom * 100) + '%'; });
$('shot').onclick = () => kit.screenshot();
$('shot-folder').onclick = () => kit.openScreenshots();
$('quick-shot').onclick = () => kit.screenshot();
kit.onScreenshot(() => {
    if (settings.panel === 'gallery') renderGallery();
    $('shot').textContent = 'Saved'; $('quick-shot').classList.add('saved');
    setTimeout(() => { $('shot').textContent = 'Take screenshot'; $('quick-shot').classList.remove('saved'); }, 1500);
});
$('rec-prices').onchange = async (e) => { settings = await kit.set('recordPrices', e.target.checked); };
$('rec-worlds').onchange = async (e) => { settings = await kit.set('recordWorlds', e.target.checked); };

// ---------- busy times (Worlds panel): average players per hour from the saved world counts ----------
async function renderBusy() {
    const b = await kit.worldBusy(), hour = new Date().getHours();
    if (!b.byHour.some(n => n != null)) { $('busy-chart').replaceChildren(); $('busy-info').textContent = settings.recordWorlds ? 'The app saves player counts every 15 minutes; busy times show after a few hours.' : 'Turn on "Save world player counts" in Settings to see busy times.'; return; }
    $('busy-chart').replaceChildren(barChart(b.byHour.map((n, h) => ({ day: `${String(h).padStart(2, '0')}:00`, label: `${h}`, gained: n ?? 0, unit: 'players' })), { label: 'Players online by hour of the day', current: hour }));
    $('busy-info').textContent = b.quiet.length ? `Quietest at this hour: ${b.quiet.slice(0, 3).map(w => `World ${w.id} (${w.players})`).join(', ')}.` : '';
}

// ---------- start ----------
(async () => {
    settings = await kit.getSettings();
    build = await kit.build();
    $('version').textContent = `Version ${build.version}${build.flavor === 'dev' ? ' (from the repo).' : '. Updates install by themselves when you close the app.'}`;
    levelXp = await kit.levelTable();
    $('low-detail').checked = settings.lowDetail;
    $('afk-on').checked = settings.afkTimer;
    $('afk-warn').value = settings.afkWarnAt;
    $('notes').value = settings.notes;
    $('hs-name').value = settings.hiscoreName;
    $('on-top').checked = settings.alwaysOnTop;
    $('zoom').value = settings.zoom;
    $('zoom-val').textContent = Math.round(settings.zoom * 100) + '%';
    $('rec-prices').checked = settings.recordPrices;
    $('rec-worlds').checked = settings.recordWorlds;
    applyPanelToggles();
    document.body.classList.toggle('collapsed', !settings.sidebarOpen);
    openPanel(panelOff(settings.panel) ? 'worlds' : settings.panel || 'worlds', false);
    renderTimers();
    renderQuests();
    renderAlerts();
    renderHistory();
    renderFriends();
    $('discord-on').checked = settings.discord;
    $('discord-id').value = settings.discordAppId;
    updateDiscordUi();
    setInterval(renderPlayTime, 60_000);
    $('xp-name').value = settings.xpSession?.name || settings.hiscoreName;
    renderXp(null);
    if (settings.xpSession) { renderXp({ ...settings.xpSession, total: 0, hours: 0, rows: [], checkedAt: Date.now() }); pollXp(true); checkXp(); }
    setInterval(() => {
        $('sw').textContent = fmtSw(swNow());
        tickTimers();
        checkTimers();
    }, 100);
})();
