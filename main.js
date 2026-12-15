// Sit Kit: the official game in a window, tools in a RuneLite-style sidebar.
// Careful mode (default): nothing is injected into the game. Everything here works from outside the page:
// window input events, page screenshots, zoom, and web requests to the official site.

const { app, BrowserWindow, WebContentsView, ipcMain, net, Notification, shell, dialog, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('./lib.js');
const discord = require('./discord.js');

const SELFTEST = process.argv.includes('--selftest');
// The installer shows only the panels marked tested in release.json; `--flavor=dev` shows them all.
const FLAVOR = (!app.isPackaged && process.argv.find(a => a.startsWith('--flavor='))?.slice(9)) || require('./package.json').flavor || 'dev'; // --flavor=public tries the public build from the repo
// What the window calls itself, so a repo run is never mistaken for the installed app.
const APP_NAME = FLAVOR === 'dev' ? 'Sit Kit (dev)' : 'Sit Kit';
const TESTED = Object.entries(require('./release.json')).filter(([, v]) => v.tested).map(([k]) => k);
const SIDEBAR = { open: 300, closed: 40 };
const AFK_LIMIT_MS = 90_000;
const SCREENSHOT_DIR = () => path.join(app.getPath('pictures'), '04scape');

// ---------- settings ----------
const DEFAULTS = {
    world: 1, lowDetail: false, zoom: 1, alwaysOnTop: false, sidebarOpen: true,
    afkTimer: true, afkWarnAt: 15, notes: '', timers: [], hiscoreName: '', bounds: null, panel: 'worlds',
    xpSession: null, // { name, startedAt, start: hiscore rows } while the XP tracker runs
    questsDone: [], // quest names ticked in the Quests panel
    priceAlerts: [], // [{ slug, name, max }]: notify when someone sells below max gp each
    myName: '', // your player name (set by the XP tracker); its hiscores history is kept
    friends: [], // player names followed in the XP panel
    playTime: {}, // 'YYYY-MM-DD' -> seconds you were active in the game
    favoriteWorlds: [], // world ids starred in the Worlds panel
    discord: false, discordAppId: '', // Discord status (needs your own Discord Application ID)
    xpHistory: {}, // name -> [{ day, xp: [...] }], one hiscores snapshot per day (lib.addSnapshot)
    hiddenPanels: [], // sidebar buttons turned off in Settings
    recordPrices: true, recordWorlds: true, // background recorders (prices.json, worlds.json in userData)
    rival: null, // { name, skill }: the player one rank above you, followed like a friend
    diary: {}, // 'YYYY-MM-DD' -> your note for that day
};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
// First start of an installed app: take over the settings and saved prices/worlds of the repo app (old name 04scape-kit).
function copyOldData() {
    const old = path.join(app.getPath('appData'), '04scape-kit');
    if (SELFTEST || old === app.getPath('userData') || fs.existsSync(settingsFile())) return;
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    for (const f of ['settings.json', 'prices.json', 'worlds.json'])
        try { fs.copyFileSync(path.join(old, f), path.join(app.getPath('userData'), f)); } catch { /* not there */ }
}
function loadSettings() {
    copyOldData();
    try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* first run */ }
    if (SELFTEST) settings = { ...DEFAULTS };
}
function saveSettings() {
    if (SELFTEST) return;
    const tmp = settingsFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, settingsFile()); // never leave a half-written settings file
}

// ---------- windows ----------
let win, game;

function layout() {
    const [w, h] = win.getContentSize();
    const side = settings.sidebarOpen ? SIDEBAR.open : SIDEBAR.closed;
    game.setBounds({ x: 0, y: 0, width: Math.max(0, w - side), height: h });
}

function loadGame() {
    game.webContents.loadURL(lib.gameUrl(settings.world, settings.lowDetail));
    updateTitle();
}

function openExternal(url) {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

function createWindow() {
    win = new BrowserWindow({
        width: 1100, height: 720, minWidth: 800, minHeight: 560, ...(settings.bounds || {}),
        backgroundColor: '#1e1e1e', title: APP_NAME, icon: app.isPackaged ? undefined : path.join(__dirname, 'build', 'icon.png'), // installed: the exe's own icon
        autoHideMenuBar: true,
        alwaysOnTop: settings.alwaysOnTop,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
    });
    win.loadFile(path.join(__dirname, 'sidebar', 'index.html'));

    game = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
    win.contentView.addChildView(game);
    layout();
    win.on('resize', layout);
    win.on('close', () => { settings.bounds = win.getNormalBounds(); saveSettings(); });

    // The game view may only show lostcity.rs; anything else opens in the normal browser.
    game.webContents.on('will-navigate', (e, url) => { if (!lib.isGameHost(url)) { e.preventDefault(); openExternal(url); } });
    game.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });

    game.webContents.on('dom-ready', () => game.webContents.setZoomFactor(settings.zoom));
    game.webContents.on('zoom-changed', (_e, dir) => setZoom(settings.zoom + (dir === 'in' ? 0.1 : -0.1)));
    game.webContents.on('input-event', (_e, input) => { if (!/wheel|gesture/i.test(input.type)) markInput(); });
    for (const wc of [game.webContents, win.webContents]) wc.on('before-input-event', (e, input) => hotkeys(e, input));

    loadGame();
}

function setZoom(z) {
    settings.zoom = Math.round(Math.min(3, Math.max(0.5, z)) * 10) / 10;
    game.webContents.setZoomFactor(settings.zoom);
    win.webContents.send('settings', settings);
    saveSettings();
}

function hotkeys(e, input) {
    if (input.type !== 'keyDown' || !input.control) return;
    const k = input.key.toLowerCase();
    if (input.shift && k === 's') { e.preventDefault(); screenshot(); }
    else if (k === '=' || k === '+') { e.preventDefault(); setZoom(settings.zoom + 0.1); }
    else if (k === '-') { e.preventDefault(); setZoom(settings.zoom - 0.1); }
    else if (k === '0') { e.preventDefault(); setZoom(1); }
}

// ---------- AFK timer (watches window input only, like LostKit; never sends input) ----------
let lastInput = Date.now();
let afkWarned = false;
function markInput() { lastInput = Date.now(); afkWarned = false; }
function afkSecondsLeft() { return Math.max(0, Math.ceil((AFK_LIMIT_MS - (Date.now() - lastInput)) / 1000)); }
function updateTitle() {
    const afk = settings.afkTimer ? ` · AFK ${afkSecondsLeft()}s` : '';
    win?.setTitle(`${APP_NAME} · World ${settings.world}${afk}`);
}
setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const left = afkSecondsLeft();
    updateTitle();
    win.webContents.send('afk', settings.afkTimer ? left : null);
    if (settings.afkTimer && !afkWarned && settings.afkWarnAt > 0 && left <= settings.afkWarnAt) {
        afkWarned = true;
        notify('About to log out', `Idle logout in ${left} seconds unless you move the mouse or press a key.`);
    }
}, 500);

// ---------- play time: a minute counts when you touched the game in the last 2 minutes ----------
setInterval(() => {
    if (SELFTEST || Date.now() - lastInput > 2 * 60_000) return;
    const day = lib.dayString();
    settings.playTime[day] = (settings.playTime[day] || 0) + 60;
    saveSettings();
}, 60_000);
function playTimeSummary() {
    const sum = (days) => Object.entries(settings.playTime).filter(([d]) => d >= days).reduce((a, [, s]) => a + s, 0);
    const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return lib.dayString(d); };
    return { today: sum(lib.dayString()), week: sum(ago(6)), total: sum('') };
}

// ---------- Discord status ----------
const startedAt = Date.now();
let discordError = '';
async function updateDiscord() {
    if (SELFTEST) return;
    if (!settings.discord) { discord.close(); discordError = ''; return; }
    try { await discord.setActivity(settings.discordAppId, { details: `World ${settings.world}`, state: 'Playing 2004scape', startedAt }); discordError = ''; }
    catch (e) { discordError = e.message; }
}

function notify(title, body) {
    if (Notification.isSupported()) new Notification({ title, body }).show();
    win.webContents.send('beep');
    if (!win.isFocused()) win.flashFrame(true);
}

// ---------- screenshots ----------
async function screenshot() {
    const image = await game.webContents.capturePage();
    fs.mkdirSync(SCREENSHOT_DIR(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = path.join(SCREENSHOT_DIR(), `04scape-${stamp}.png`);
    fs.writeFileSync(file, image.toPNG());
    win.webContents.send('screenshot', file);
    return file;
}

// ---------- background recorders (each can be turned off in Settings) ----------
const SELFTEST_OUT = () => app.isPackaged ? path.join(app.getPath('userData'), 'selftest') : path.join(__dirname, 'out'); // an installed app cannot write next to itself
const dataFile = (name) => path.join(SELFTEST ? SELFTEST_OUT() : app.getPath('userData'), name);
const readJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { return fallback; } };
const writeJson = (name, value) => { fs.writeFileSync(dataFile(name) + '.tmp', JSON.stringify(value)); fs.renameSync(dataFile(name) + '.tmp', dataFile(name)); };
const DAY = 24 * 3_600_000;
// Prices: once an hour, cheapest seller and best buyer of every item with open offers. prices.json = { slug: [[t, sell, buy]] }, 30 days.
async function recordPrices() {
    if (!settings.recordPrices) return;
    try {
        const { offers } = await marketOffers(), hist = readJson('prices.json', {}), now = Date.now();
        for (const [slug, o] of Object.entries(offers)) (hist[slug] ||= []).push([now, o.lowestSell, o.highestBuy]);
        for (const slug of Object.keys(hist)) { hist[slug] = hist[slug].filter(([t]) => now - t < 30 * DAY); if (!hist[slug].length) delete hist[slug]; }
        writeJson('prices.json', hist);
    } catch { /* markets down: next hour */ }
}
// World player counts every 15 minutes: worlds.json = [{ t, p: { id: players } }], 14 days.
async function recordWorlds() {
    if (!settings.recordWorlds) return;
    try {
        const worlds = lib.parseWorlds(await fetchText('https://2004.lostcity.rs/serverlist?method=0&hires.x=10&hires.y=10')), now = Date.now();
        const recs = readJson('worlds.json', []).filter(r => now - r.t < 14 * DAY);
        recs.push({ t: now, p: Object.fromEntries(worlds.map(w => [w.id, parseInt(w.players, 10) || 0])) }); // "29 players" -> 29
        writeJson('worlds.json', recs);
    } catch { /* site down: next round */ }
}

// Rival: the player one rank above you in a skill (ranks come 20 per page around ?rank=N).
async function rival(name, skill) {
    const rows = await hiscores(name), me = rows.find(r => r.name === skill);
    const id = lib.SKILLS.find(([, n]) => n === skill)?.[0];
    if (!me?.rank || id == null) throw new Error(`${name} is not ranked in ${skill}.`);
    if (me.rank === 1) return { me, rival: null };
    const r = await net.fetch(`https://2004.lostcity.rs/api/hiscores/category/${id}?rank=${me.rank - 1}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Hiscores answered ${r.status}.`);
    const above = (await r.json()).find(x => x.rank === me.rank - 1);
    if (!above) throw new Error('Could not find the player above you.');
    settings.rival = { name: above.username, skill };
    saveSettings();
    return { me, rival: { name: above.username, rank: above.rank, xp: Math.floor(above.value / 10), level: above.level } };
}

// Diary: one row per day from what the app already keeps (play time, your XP history, screenshots, your note).
function diary() {
    const days = new Set([...Object.keys(settings.playTime), ...Object.keys(settings.diary)]);
    const hist = settings.xpHistory[settings.myName.toLowerCase()] || [];
    const xpByDay = Object.fromEntries(lib.dailyGains(hist).map(d => [d.day, d.gained]));
    hist.forEach(h => days.add(h.day));
    const shots = {};
    const dir = SCREENSHOT_DIR();
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter(f => /\.png$/i.test(f))) {
        const day = lib.dayString(new Date(fs.statSync(path.join(dir, f)).mtimeMs));
        (shots[day] ||= []).push(f);
        days.add(day);
    }
    days.add(lib.dayString());
    return [...days].sort().reverse().slice(0, 60).map(day => ({ day, play: settings.playTime[day] || 0, xp: xpByDay[day] ?? null, shots: (shots[day] || []).slice(0, 12), note: settings.diary[day] || '' }));
}

// ---------- web data ----------
async function fetchText(url) {
    const r = await net.fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).hostname}`);
    return r.text();
}
async function ping(id) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
        const t = performance.now();
        try { await net.fetch(`https://w${id}-2004.lostcity.rs/favicon.ico?p=${Math.random()}`, { method: 'HEAD', cache: 'no-store' }); } catch { continue; }
        best = Math.min(best, performance.now() - t);
    }
    return isFinite(best) ? Math.round(best) : null;
}

// markets.lostcity.rs is an Inertia app: a page URL answers with its data as JSON when asked with the
// X-Inertia headers and the site's current asset version (read from the home page; 409 = version changed).
const MARKET = 'https://markets.lostcity.rs';
let marketVersion = null;
async function marketPage(pathname, retry = true) {
    marketVersion ||= /&quot;version&quot;:&quot;([0-9a-f]+)/.exec(await fetchText(MARKET + '/'))?.[1] || '';
    const r = await net.fetch(MARKET + pathname, { cache: 'no-store', headers: { 'X-Inertia': 'true', 'X-Inertia-Version': marketVersion, 'X-Requested-With': 'XMLHttpRequest' } });
    if (r.status === 409 && retry) { marketVersion = null; return marketPage(pathname, false); }
    if (!r.ok) throw new Error(`Markets answered ${r.status}.`);
    return (await r.json()).props;
}
// Every open offer: the home page lists buy offers (default tab) and sell offers (?tab=sell), 20 per page.
let offersCache = { at: 0, data: null };
async function marketOffers() {
    if (offersCache.data && Date.now() - offersCache.at < 5 * 60_000) return offersCache.data;
    const all = [];
    for (const tab of ['buy', 'sell']) {
        for (let page = 1, last = 1; page <= last && page <= 40; page++) {
            const p = await marketPage(`/?tab=${tab}&page=${page}`);
            all.push(...p.listings.data);
            last = p.listings.meta.last_page;
        }
    }
    offersCache = { at: Date.now(), data: { at: Date.now(), offers: lib.bestOffers(all) } };
    return offersCache.data;
}
// Price alerts: settings.priceAlerts = [{ slug, name, max }]; notify once per cheaper price seen.
const alerted = new Map(); // slug -> last price we told you about
async function checkPriceAlerts() {
    if (!settings.priceAlerts.length) return;
    try {
        const { offers } = await marketOffers();
        for (const a of settings.priceAlerts) {
            const price = offers[a.slug]?.lowestSell;
            if (price == null || price > a.max || alerted.get(a.slug) === price) continue;
            alerted.set(a.slug, price);
            notify('Price alert', `${a.name} for sale at ${price} gp each (your limit ${a.max} gp).`);
        }
    } catch { /* markets down: try again next round */ }
}

// XP history: a hiscores snapshot per day for you (myName) and your friends, kept in settings.xpHistory[name].
async function recordHistory(names = [settings.myName, ...settings.friends, settings.rival?.name]) {
    for (const name of [...new Set(names.filter(Boolean).map(n => n.toLowerCase()))]) {
        try { settings.xpHistory[name] = lib.addSnapshot(settings.xpHistory[name] || [], await hiscores(name)); }
        catch { /* not on the hiscores or site down: skip this one */ }
    }
    saveSettings();
    return settings.xpHistory;
}

async function hiscores(name) {
    const clean = String(name).trim().slice(0, 12);
    if (!/^[a-z0-9 _-]+$/i.test(clean)) throw new Error('Names use letters, numbers, spaces, - and _ only.');
    const r = await net.fetch(`https://2004.lostcity.rs/api/hiscores/player/${encodeURIComponent(clean.replace(/ /g, '_').toLowerCase())}`, { cache: 'no-store' });
    if (r.status === 404) throw new Error(`No hiscores for "${clean}".`);
    if (!r.ok) throw new Error(`Hiscores answered ${r.status}.`);
    return lib.parseHiscores(await r.json());
}
function xpStatus(now) {
    const s = settings.xpSession;
    const hours = (Date.now() - s.startedAt) / 3_600_000;
    const rows = lib.xpGains(s.start, now, hours);
    return { name: s.name, startedAt: s.startedAt, checkedAt: Date.now(), hours, rows, total: rows.reduce((a, r) => a + r.gained, 0) };
}

// ---------- IPC (sidebar -> main) ----------
const SIDE_EFFECTS = {
    alwaysOnTop: (v) => win.setAlwaysOnTop(v),
    sidebarOpen: () => layout(),
    zoom: (v) => setZoom(v),
    afkTimer: () => { markInput(); updateTitle(); },
    discord: () => updateDiscord(),
    discordAppId: () => updateDiscord(),
};
function handle() {
    ipcMain.handle('get-settings', () => settings);
    ipcMain.handle('build', () => ({ flavor: FLAVOR, version: app.getVersion(), tested: TESTED }));
    ipcMain.handle('level-table', () => lib.LEVEL_XP);
    ipcMain.handle('set-setting', (_e, key, value) => {
        if (!(key in DEFAULTS) || key === 'bounds') throw new Error('unknown setting ' + key);
        settings[key] = value;
        SIDE_EFFECTS[key]?.(value);
        saveSettings();
        return settings;
    });
    ipcMain.handle('reload-game', () => { loadGame(); updateTitle(); });
    ipcMain.handle('worlds', async () => {
        const worlds = lib.parseWorlds(await fetchText('https://2004.lostcity.rs/serverlist?method=0&hires.x=10&hires.y=10'));
        return Promise.all(worlds.map(async w => ({ ...w, ping: await ping(w.id), current: w.id === settings.world })));
    });
    ipcMain.handle('switch-world', (_e, id) => {
        id = Number(id);
        if (!Number.isInteger(id) || id < 1 || id > 99) throw new Error('bad world');
        settings.world = id;
        saveSettings();
        loadGame();
        updateDiscord();
        return settings;
    });
    ipcMain.handle('hiscores', (_e, name) => hiscores(name));
    // XP tracker: a session is a hiscores snapshot; gains = latest hiscores minus that snapshot.
    ipcMain.handle('xp-start', async (_e, name) => {
        settings.xpSession = { name: String(name).trim(), startedAt: Date.now(), start: await hiscores(name) };
        saveSettings();
        return xpStatus(settings.xpSession.start);
    });
    ipcMain.handle('xp-stop', () => { settings.xpSession = null; saveSettings(); });
    ipcMain.handle('xp-check', async () => settings.xpSession && xpStatus(await hiscores(settings.xpSession.name)));
    ipcMain.handle('market-search', async (_e, q) => {
        const query = String(q).trim().slice(0, 40);
        if (query.length < 2) return [];
        const items = JSON.parse(await fetchText(`${MARKET}/api/items?q=${encodeURIComponent(query)}`));
        return items.slice(0, 15).map(i => ({ name: i.name, slug: i.slug, shopValue: i.cost }));
    });
    ipcMain.handle('market-item', async (_e, slug) => {
        if (!/^[a-z0-9_]+$/i.test(slug)) throw new Error('bad item');
        return lib.summarizeMarket(await marketPage(`/items/${slug}`));
    });
    ipcMain.handle('market-offers', () => marketOffers());
    ipcMain.handle('history-record', (_e, names) => recordHistory(names));
    ipcMain.handle('xp-progress', (_e, name, days) => {
        const h = settings.xpHistory[String(name).toLowerCase()] || [];
        const d = Math.max(1, Number(days) || 7);
        return { snapshots: h.length, period: lib.periodGains(h, d), daily: lib.dailyGains(h).slice(-d) };
    });
    ipcMain.handle('combat-level', (_e, levels) => lib.combatLevel(levels));
    ipcMain.handle('play-time', () => playTimeSummary());
    ipcMain.handle('discord-status', async () => { await updateDiscord(); return discordError; });
    // Screenshot gallery: newest first, small previews as data URLs (the sidebar may only show its own files).
    ipcMain.handle('screenshots', () => {
        const dir = SCREENSHOT_DIR();
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir).filter(f => /.png$/i.test(f)).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
            .sort((a, b) => b.t - a.t).slice(0, 30)
            .map(({ f, t }) => ({ name: f, at: t, thumb: nativeImage.createFromPath(path.join(dir, f)).resize({ width: 240 }).toDataURL() }));
    });
    ipcMain.handle('open-screenshot', (_e, name) => {
        if (path.basename(String(name)) !== name || !/.png$/i.test(name)) throw new Error('bad file');
        return shell.openPath(path.join(SCREENSHOT_DIR(), name));
    });
    ipcMain.handle('price-history', (_e, slug) => readJson('prices.json', {})[slug] || []);
    ipcMain.handle('world-busy', () => lib.worldBusy(readJson('worlds.json', []), new Date().getHours()));
    ipcMain.handle('rival', (_e, name, skill) => rival(String(name), String(skill)));
    ipcMain.handle('diary', () => diary());
    ipcMain.handle('screenshot', () => screenshot());
    ipcMain.handle('open-screenshots', () => { fs.mkdirSync(SCREENSHOT_DIR(), { recursive: true }); return shell.openPath(SCREENSHOT_DIR()); });
    ipcMain.handle('notify', (_e, title, body) => notify(String(title), String(body)));
    ipcMain.handle('confirm', (_e, message) => dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Yes', 'No'], defaultId: 0, cancelId: 1, message: String(message) }) === 0);
    ipcMain.handle('open-spawn-map', () => {
        const w = new BrowserWindow({ width: 1200, height: 800, autoHideMenuBar: true, backgroundColor: '#1b1812', title: 'Spawn map', webPreferences: { sandbox: true, contextIsolation: true } });
        w.webContents.setWindowOpenHandler(({ url: u }) => { openExternal(u); return { action: 'deny' }; }); // LostHQ map links
        w.loadFile(path.join(__dirname, 'spawn-map', 'index.html'));
    });
    ipcMain.handle('open-link', (_e, url) => {
        if (!/^https:\/\//.test(url)) throw new Error('only https links');
        const w = new BrowserWindow({ width: 1000, height: 760, autoHideMenuBar: true, backgroundColor: '#1e1e1e', webPreferences: { sandbox: true, contextIsolation: true } });
        w.webContents.setWindowOpenHandler(({ url: u }) => { openExternal(u); return { action: 'deny' }; });
        w.loadURL(url);
    });
}

// ---------- self test: `npm run selftest` saves screenshots and prints checks, then quits ----------
async function selftest() {
    const out = SELFTEST_OUT();
    fs.mkdirSync(out, { recursive: true });
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    await wait(25000);
    let sawInput = false;
    game.webContents.once('input-event', () => { sawInput = true; });
    game.webContents.sendInputEvent({ type: 'mouseMove', x: 50, y: 50 });
    await wait(500);
    const checks = {
        gameUrl: game.webContents.mainFrame.url,
        inputEventFires: sawInput,
        sidebarTitle: await win.webContents.executeJavaScript('document.title'),
        worlds: (await (async () => { try { return (lib.parseWorlds(await fetchText('https://2004.lostcity.rs/serverlist?method=0&hires.x=10&hires.y=10'))).length; } catch (e) { return e.message; } })()),
    };
    // A covered window only repaints when captured, so capture once to repaint, then keep the second one.
    // A failed capture (e.g. screen locked) is noted and the test goes on.
    const shot = async (name, view = win) => {
        try { await view.webContents.capturePage(); await wait(600); fs.writeFileSync(path.join(out, name), (await view.webContents.capturePage()).toPNG()); }
        catch (e) { (checks.shotErrors ||= []).push(`${name}: ${e.message}`); }
    };
    await shot('game.png', game);
    await shot('window.png');
    // Click through the sidebar panels; the hiscores lookup uses the current #1 overall player.
    const side = (js) => win.webContents.executeJavaScript(js);
    checks.build = await side(`({ ...build, buttons: [...document.querySelectorAll('#strip [data-open]')].filter(b => !b.hidden).map(b => b.dataset.open).join(' '), version: $('version').textContent })`);
    if (FLAVOR === 'public') { await shot('public.png'); console.log('SELFTEST ' + JSON.stringify(checks)); return app.quit(); } // the panel checks below need every panel
    const top = /\/hiscores\/player\/([\w-]+)/.exec(await fetchText('https://2004.lostcity.rs/hiscores'))?.[1] || 'unknown';
    await side(`openPanel('hiscores'); $('hs-name').value = ${JSON.stringify(top)}; $('hs-form').requestSubmit();`);
    await wait(3000);
    await side(`document.querySelector('#hs tr.click')?.click();`);
    await wait(300);
    checks.hiscoreRows = await side(`document.querySelectorAll('#hs tr').length - 1`);
    checks.goal = await side(`$('goal-out').textContent`);
    await shot('hiscores.png');
    // Skill calculator: a pretend level-45 woodcutter going to 50 (the #1 player is 99 everywhere).
    await side(`hsRows = hsRows.map(r => r.name === 'Woodcutting' ? { ...r, level: 45, xp: 61512 } : r); hsSelected = 'Woodcutting'; $('goal-level').value = 50; renderHiscores(); renderGoal(); $('goal').scrollIntoView();`);
    checks.calculator = await side(`$('goal-out').textContent + ' | ' + [...document.querySelectorAll('#goal-actions tr')].slice(1, 4).map(tr => tr.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
    await shot('calculator.png');
    await side(`openPanel('quests'); document.querySelectorAll('#quests input')[1].click(); document.querySelectorAll('#quests input')[5].click();`);
    checks.quests = await side(`$('q-count').textContent + ' ' + [...document.querySelectorAll('label.quest.done')].map(l => l.textContent).join(', ')`);
    await shot('quests.png');
    checks.quickShot = await side(`typeof $('quick-shot').onclick`);
    // Spawn map: opens in its own window with data, AFK fishing list filled.
    const before = new Set(BrowserWindow.getAllWindows());
    await side(`openPanel('spawns'); $('spawns-open').click();`);
    await wait(3000);
    const mapWin = BrowserWindow.getAllWindows().find(w => !before.has(w));
    checks.spawnMap = mapWin ? await mapWin.webContents.executeJavaScript(`SPAWNS.spawns.length + ' spawns, ' + SPAWNS.fish.length + ' fish, afk: ' + document.querySelector('#afk li')?.innerText.replace(/\\s+/g, ' ')`) : 'no window';
    if (mapWin) { await shot('spawn-map.png', mapWin); mapWin.close(); }
    // Lookup: an item (with shops, drops, live prices), a monster, an anagram clue, a spell.
    const lookup = async (tab, q, pick, name) => {
        await side(`openPanel('lookup'); lookupTab('${tab}'); $('lk-q').value = ${JSON.stringify(q)}; lookupSearch(); [...document.querySelectorAll('#lk-results li')].find(li => li.textContent.startsWith(${JSON.stringify(pick)}))?.click();`);
        await wait(tab === 'items' || tab === 'spells' ? 5000 : 300);
        checks['lookup_' + tab] = await side(`$('lk-detail').innerText.replace(/\\s+/g, ' ').slice(0, 260)`);
        if (name) await shot(name);
    };
    await lookup('items', 'nature rune', 'Nature rune', 'lookup-item.png');
    await lookup('monsters', 'barbarian', 'Barbarian (level 7)', 'lookup-monster.png');
    await lookup('clues', 'OK CO', 'This anagram', null);
    await lookup('spells', 'high level', 'High level alchemy', null);
    await side(`openPanel('money'); $('alch-load').click();`);
    await wait(20000);
    checks.alch = await side(`$('alch-info').textContent + ' | ' + [...document.querySelectorAll('#alch tr')].slice(1, 3).map(tr => tr.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
    await shot('money-alch.png');
    await side(`document.querySelector('#money-tabs [data-tab=profit]').click(); $('profit-skill').value = 'Smithing'; $('profit-load').click();`);
    await wait(15000);
    checks.profit = await side(`[...document.querySelectorAll('#profit tr')].slice(1, 4).map(tr => tr.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
    await shot('money-profit.png');
    // Hiscores tools: combat level of the looked-up player, history + friends with two fake days of snapshots.
    checks.combat = await side(`openPanel('hiscores'); $('combat').innerText.replace(/\\s+/g, ' ')`);
    const fakeDay = (rows, add) => rows.map((r, i) => ({ ...r, xp: r.xp == null ? null : r.xp + (i === 0 ? add * 3 : i === 9 ? add * 2 : i === 15 ? add : 0) }));
    const topRows = await hiscores(top);
    settings.xpHistory[top.toLowerCase()] = [['2026-12-01', 0], ['2026-12-03', 20000], ['2026-12-04', 35000], ['2026-12-06', 60000], [lib.dayString(), 90000]]
        .map(([day, add]) => ({ day, xp: fakeDay(topRows, add).map(r => r.xp) }));
    await side(`settings.friends = [${JSON.stringify(top.toLowerCase())}]; openPanel('xp'); renderHistory(); renderFriends();`);
    await wait(1500);
    checks.history = await side(`$('hist-info').textContent + ' | ' + $('hist').innerText.replace(/\\s+/g, ' ') + ' | bars ' + document.querySelectorAll('#hist-chart .bar path').length`);
    checks.friends = await side(`$('friends').innerText.replace(/\\s+/g, ' ')`);
    await side(`$('hist-chart').scrollIntoView()`);
    await shot('xp-history.png');
    checks.playTime = await side(`openPanel('timers'); renderPlayTime().then(() => $('playtime').innerText.replace(/\\s+/g, ' '))`);
    checks.gallery = await side(`openPanel('gallery'); renderGallery().then(() => document.querySelectorAll('#gallery img').length)`);
    await shot('gallery.png');
    checks.worldsBest = await side(`openPanel('worlds'); loadWorlds().then(() => document.querySelectorAll('#worlds td.star').length + ' stars, best button ' + typeof $('worlds-best').onclick)`);
    await shot('worlds.png');
    // Recorders write to app/out in the self test: two rounds each, so charts have points.
    for (const f of ['worlds.json', 'prices.json']) fs.rmSync(path.join(out, f), { force: true });
    await recordWorlds(); await recordWorlds(); await recordPrices(); await recordPrices();
    checks.busy = await side(`renderBusy().then(() => document.querySelectorAll('#busy-chart .bar').length + ' bars, ' + $('busy-info').textContent)`);
    await side(`$('busy-chart').scrollIntoView()`);
    await shot('worlds-busy.png');
    await side(`openPanel('lookup'); lookupTab('items'); openItem('naturerune');`);
    await wait(4000);
    checks.priceChart = await side(`document.querySelectorAll('#lk-detail .chart .dot').length + ' points'`);
    // Sidebar buttons: Settings lists them; turning Notes off hides its button.
    await side(`openPanel('settings'); [...document.querySelectorAll('#panel-toggles input')][2].click();`);
    await wait(500);
    checks.toggles = await side(`document.querySelectorAll('#panel-toggles input').length + ' toggles, notes hidden: ' + document.querySelector('#strip [data-open=notes]').hidden`);
    await side(`$('panel-toggles').scrollIntoView()`);
    await shot('settings-toggles.png');
    await side(`[...document.querySelectorAll('#panel-toggles input')][2].click();`);
    // Planner with pretend levels: 40 in everything (Smithing 40 = 37,224 XP).
    await side(`planName = 'test'; planRows = hsRows.map(r => ({ ...r, level: 40, xp: 37224 })); settings.myName = ''; settings.hiscoreName = 'test';
        openPanel('planner'); $('goal2-skill').value = 'Smithing'; $('goal2-level').value = 50; renderGoal2();`);
    await wait(15000);
    checks.planGoal = await side(`$('goal2-out').innerText.replace(/\\s+/g, ' ').slice(0, 300)`);
    await side(`document.querySelector('#goal2-out tr.click')?.click()`);
    checks.planShopping = await side(`$('goal2-out').innerText.replace(/\\s+/g, ' ').slice(-160)`);
    await shot('planner-goal.png');
    await side(`document.querySelector('#plan-tabs [data-tab=get]').click(); $('get-q').value = 'rune platebody'; $('get-q').oninput(); [...document.querySelectorAll('#get-results li')].find(li => li.textContent === 'Rune platebody')?.click();`);
    await wait(2000);
    checks.planGet = await side(`$('get-out').innerText.replace(/\\s+/g, ' ').slice(0, 400)`);
    await shot('planner-get.png');
    await side(`document.querySelector('#plan-tabs [data-tab=gear]').click(); $('gear-style').value = 'Strength'; renderGear();`);
    await wait(1000);
    checks.planGear = await side(`$('gear-out').innerText.replace(/\\s+/g, ' ').slice(0, 400)`);
    await shot('planner-gear.png');
    // Money: loot per kill, shop runs, flips.
    for (const tab of ['kills', 'shops', 'flips']) {
        await side(`openPanel('money'); document.querySelector('#money-tabs [data-tab=${tab}]').click(); $('${tab}-load').click();`);
        await wait(tab === 'flips' ? 15000 : 2000);
        checks['money_' + tab] = await side(`[...document.querySelectorAll('#${tab} tr')].slice(0, 4).map(tr => tr.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
        await shot(`money-${tab}.png`);
    }
    // Diary + rival (the #2 overall player chases #1).
    const second = JSON.parse(await fetchText('https://2004.lostcity.rs/api/hiscores/category/0'))[1]?.username || top;
    await side(`openPanel('diary'); renderDiary()`);
    await wait(1000);
    checks.diary = await side(`$('diary').innerText.replace(/\\s+/g, ' ').slice(0, 160) + ' | day: ' + $('diary-day').textContent`);
    await shot('diary.png');
    await side(`settings.myName = ${JSON.stringify(second)}; $('rival-skill').value = 'Overall'; document.querySelector('#diary-tabs [data-tab=rival]').click(); showRival();`);
    await wait(6000);
    checks.rival = await side(`$('rival-error').textContent || $('rival-out').innerText.replace(/\\s+/g, ' ')`);
    await shot('rival.png');
    await side(`openPanel('timers'); $('t-name').value = 'Test timer'; $('t-min').value = '2'; $('t-add').click(); $('sw-start').click();`);
    await wait(1500);
    checks.timers = await side(`[...document.querySelectorAll('#timers li')].map(li => li.innerText.replace(/\\s+/g, ' '))`);
    checks.afkText = await side(`$('afk').textContent`);
    await shot('timers.png');
    await side(`openPanel('xp'); $('xp-name').value = ${JSON.stringify(top)}; $('xp-form').requestSubmit();`);
    await wait(3000);
    checks.xpStart = await side(`$('xp-error').textContent || $('xp-info').textContent`);
    await side(`checkXp()`);
    await wait(3000);
    checks.xpCheck = await side(`$('xp-error').textContent || $('xp').innerText.replace(/\\s+/g, ' ')`);
    await shot('xp.png');
    await side(`$('xp-form').requestSubmit()`); // stop the session again
    await side(`openPanel('prices'); $('pr-q').value = 'nature rune'; $('pr-q').dispatchEvent(new Event('input'));`);
    await wait(3000);
    checks.priceResults = await side(`[...document.querySelectorAll('#pr-results li')].map(li => li.textContent)`);
    await side(`[...document.querySelectorAll('#pr-results li')].find(li => li.textContent === 'Nature rune')?.click()`);
    await wait(4000);
    checks.priceItem = await side(`$('pr-error').textContent || $('pr-item').innerText.replace(/\\s+/g, ' ').slice(0, 200)`);
    await shot('prices.png');
    await side(`openPanel('settings')`);
    await shot('settings.png');
    console.log('SELFTEST ' + JSON.stringify(checks));
    app.quit();
}

app.whenReady().then(() => {
    loadSettings();
    handle();
    createWindow();
    if (SELFTEST) selftest();
    else {
        setInterval(checkPriceAlerts, 5 * 60_000);
        updateDiscord();
        setTimeout(recordHistory, 15_000); // one snapshot per day is enough; hourly keeps today's fresh
        setInterval(recordHistory, 60 * 60_000);
        setTimeout(recordPrices, 60_000);
        setInterval(recordPrices, 60 * 60_000);
        recordWorlds();
        setInterval(recordWorlds, 15 * 60_000);
        if (app.isPackaged) checkUpdates();
    }
});
// Installed builds update themselves: download in the background, a pop-up says so, it installs when the app closes.
function checkUpdates() {
    const { autoUpdater } = require('electron-updater');
    const check = () => autoUpdater.checkForUpdatesAndNotify().catch(e => console.error('update check failed', e.message));
    check();
    setInterval(check, 6 * 60 * 60_000);
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => discord.close()); // clear the Discord status
