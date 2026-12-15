// The only bridge from the sidebar page to the app. The game view gets no preload at all.
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
const on = (name) => (fn) => ipcRenderer.on(name, (_e, value) => fn(value));

contextBridge.exposeInMainWorld('kit', {
    getSettings: call('get-settings'),
    build: call('build'),
    set: call('set-setting'),
    levelTable: call('level-table'),
    reloadGame: call('reload-game'),
    worlds: call('worlds'),
    switchWorld: call('switch-world'),
    hiscores: call('hiscores'),
    xpStart: call('xp-start'),
    xpStop: call('xp-stop'),
    xpCheck: call('xp-check'),
    marketSearch: call('market-search'),
    marketItem: call('market-item'),
    marketOffers: call('market-offers'),
    recordHistory: call('history-record'),
    xpProgress: call('xp-progress'),
    combatLevel: call('combat-level'),
    playTime: call('play-time'),
    discordStatus: call('discord-status'),
    screenshots: call('screenshots'),
    openScreenshot: call('open-screenshot'),
    priceHistory: call('price-history'),
    worldBusy: call('world-busy'),
    rival: call('rival'),
    diary: call('diary'),
    screenshot: call('screenshot'),
    openScreenshots: call('open-screenshots'),
    notify: call('notify'),
    confirm: call('confirm'),
    openLink: call('open-link'),
    openSpawnMap: call('open-spawn-map'),
    onAfk: on('afk'),
    onBeep: on('beep'),
    onScreenshot: on('screenshot'),
    onSettings: on('settings'),
});
