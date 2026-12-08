// Pure helpers (no Electron), so they can be tested with `npm test`.

// Hiscores API categories (https://2004.lostcity.rs/api/hiscores/player/<name>), in display order.
const SKILLS = [
    [0, 'Overall'], [1, 'Attack'], [2, 'Defence'], [3, 'Strength'], [4, 'Hitpoints'], [5, 'Ranged'], [6, 'Prayer'],
    [7, 'Magic'], [8, 'Cooking'], [9, 'Woodcutting'], [10, 'Fletching'], [11, 'Fishing'], [12, 'Firemaking'],
    [13, 'Crafting'], [14, 'Smithing'], [15, 'Mining'], [16, 'Herblore'], [17, 'Agility'], [18, 'Thieving'], [21, 'Runecraft'],
];

// XP needed for each level: LEVEL_XP[l - 1] = xp for level l (1..99).
const LEVEL_XP = [0];
for (let lvl = 1, points = 0; lvl < 99; lvl++) {
    points += Math.floor(lvl + 300 * Math.pow(2, lvl / 7));
    LEVEL_XP.push(Math.floor(points / 4));
}
const xpForLevel = (level) => LEVEL_XP[Math.min(99, Math.max(1, level)) - 1];
const levelForXp = (xp) => { let l = 1; while (l < 99 && xp >= LEVEL_XP[l]) l++; return l; };

// The API returns xp in tenths ("value"). Unlisted skills are missing from the array.
function parseHiscores(rows) {
    if (!Array.isArray(rows)) throw new Error('Unexpected hiscores answer');
    const byType = new Map(rows.map(r => [r.type, r]));
    return SKILLS.map(([type, name]) => {
        const r = byType.get(type);
        return r ? { name, level: r.level, xp: Math.floor(r.value / 10), rank: r.rank } : { name, level: null, xp: null, rank: null };
    });
}

// Parses the official /serverlist page into [{ id, region, players, members }].
// Region rows look like: <tr><td colspan=2><img ...> Finland</td></tr>, world rows hold <a href="/client?world=3...">.
function parseWorlds(html) {
    const membersAt = html.indexOf('Members Worlds');
    const worlds = [];
    let region = '';
    for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
        const regionMatch = /<td colspan=["']?2["']?[^>]*>(?:&nbsp;|\s)*<img[^>]*>\s*([^<]+)</i.exec(tr);
        if (regionMatch) region = regionMatch[1].trim();
        const world = /href=["']?\/client\?world=(\d+)/i.exec(tr);
        if (!world) continue;
        const id = Number(world[1]);
        const players = (/<td align=["']?right["']?[^>]*>([^<]*)</i.exec(tr) || [])[1]?.trim() || '';
        const members = membersAt !== -1 && html.indexOf(`world=${id}&`) > membersAt;
        if (!worlds.some(w => w.id === id)) worlds.push({ id, region, players, members });
    }
    return worlds;
}

// ---------- markets.lostcity.rs (player listings) ----------
// A listing's price is an "offer": coins (or other items) "For each item:" or, otherwise, for the whole quantity.
// Returns coins per item, or null when the offer is not paid in coins.
function offerPrice(listing) {
    for (const offer of listing.offers || []) {
        const coins = (offer.items || []).filter(i => i.item?.slug === 'coins');
        if (!coins.length || coins.length !== offer.items.length) continue;
        const total = coins.reduce((a, i) => a + i.quantity, 0);
        return /each/i.test(offer.title || '') ? total : total / Math.max(1, listing.quantity);
    }
    return null;
}
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// props = the item page's Inertia props. Usernames and notes are left out on purpose.
function summarizeMarket(props) {
    const priced = (list) => (list || []).map(l => ({ type: l.type, quantity: l.quantity, price: offerPrice(l), at: l.soldAt || l.updatedAt }));
    const sales = priced(props.soldListings?.data).filter(s => s.price != null);
    const open = priced(props.listings?.data).filter(s => s.price != null);
    const sells = open.filter(o => o.type === 'sell').map(o => o.price);
    const buys = open.filter(o => o.type === 'buy').map(o => o.price);
    return {
        name: props.item.name, slug: props.item.slug, shopValue: props.item.cost,
        typical: median(sales.map(s => s.price)),
        lowestSell: sells.length ? Math.min(...sells) : null,
        highestBuy: buys.length ? Math.max(...buys) : null,
        sales, openCount: (props.listings?.data || []).length, salesTotal: props.soldListings?.meta?.total ?? sales.length,
    };
}

// Open listings from the markets home page (?tab=sell / default buy) -> per item: cheapest seller, best buyer.
// Returns { slug: { name, lowestSell, sellQty, highestBuy, buyQty } }. Usernames are left out.
// Placeholder prices ("1 gp", or a "40 gp" next to a real 485 gp offer) are dropped: a sell offer below 30 % of that
// item's middle sell price, or a buy offer above 3x the middle buy price, does not count.
function bestOffers(listings) {
    const byItem = {};
    for (const l of listings) {
        const price = offerPrice(l), slug = l.item?.slug;
        if (price == null || !slug || !/^(buy|sell)$/.test(l.type)) continue;
        ((byItem[slug] ||= { name: l.item.name, buy: [], sell: [] })[l.type]).push({ price, qty: l.quantity });
    }
    const out = {};
    for (const [slug, { name, buy, sell }] of Object.entries(byItem)) {
        const midSell = median(sell.map(s => s.price)), midBuy = median(buy.map(b => b.price));
        const s = sell.filter(x => x.price >= 0.3 * midSell).sort((a, b) => a.price - b.price)[0];
        const b = buy.filter(x => x.price <= 3 * midBuy).sort((a, b) => b.price - a.price)[0];
        out[slug] = { name, lowestSell: s?.price ?? null, sellQty: s?.qty ?? 0, highestBuy: b?.price ?? null, buyQty: b?.qty ?? 0 };
    }
    return out;
}

// ---------- XP history: one hiscores snapshot per day, [{ day: 'YYYY-MM-DD', xp: [per SKILLS index] }] oldest first ----------
const dayString = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function addSnapshot(history, rows, day = dayString()) {
    const entry = { day, xp: rows.map(r => r.xp) };
    const out = history.filter(h => h.day !== day).concat(entry).sort((a, b) => a.day.localeCompare(b.day));
    return out.slice(-400);
}
// Gains per skill over the last `days` days: latest snapshot minus the newest one at least that old (else the oldest).
function periodGains(history, days, today = dayString()) {
    if (history.length < 2) return null;
    const cut = new Date(today + 'T12:00:00'); cut.setDate(cut.getDate() - days);
    const from = [...history].reverse().find(h => h.day <= dayString(cut)) || history[0];
    const to = history[history.length - 1];
    if (from === to) return null;
    return { from: from.day, to: to.day, gains: SKILLS.map(([, name], i) => ({ name, gained: (to.xp[i] ?? 0) - (from.xp[i] ?? 0) })) };
}
// Overall XP gained between each snapshot and the one before it: [{ day, gained }].
const dailyGains = (history) => history.slice(1).map((h, i) => ({ day: h.day, gained: (h.xp[0] ?? 0) - (history[i].xp[0] ?? 0) }));

// ---------- combat level (2004 formula) ----------
// levels: { Attack, Strength, Defence, Hitpoints, Prayer, Ranged, Magic }. Returns the level and, for each way up,
// how many levels it takes to reach the next combat level.
function combatLevel(lv) {
    const calc = (l) => {
        const base = 0.25 * (l.Defence + l.Hitpoints + Math.floor(l.Prayer / 2));
        return Math.floor(base + Math.max(0.325 * (l.Attack + l.Strength), 0.325 * Math.floor(l.Ranged * 1.5), 0.325 * Math.floor(l.Magic * 1.5)));
    };
    const now = calc(lv);
    const need = (skills) => {
        const l = { ...lv };
        for (let n = 1; n <= 200; n++) {
            const s = skills.find(k => l[k] < 99) || null;
            if (!s) return null;
            l[s]++;
            if (calc(l) > now) return n;
        }
        return null;
    };
    return { level: now, next: now >= 126 ? null : {
        'Attack or Strength': need(['Attack', 'Strength']), 'Defence or Hitpoints': need(['Defence', 'Hitpoints']),
        Prayer: need(['Prayer']), Ranged: need(['Ranged']), Magic: need(['Magic']),
    } };
}

// ---------- XP tracker (hiscores snapshots) ----------
// start/now = parseHiscores rows. Returns gains for skills that went up, plus xp/hour.
function xpGains(start, now, hours) {
    const rows = [];
    for (const cur of now) {
        const was = start.find(r => r.name === cur.name);
        if (cur.name === 'Overall' || cur.xp == null || was?.xp == null || cur.xp <= was.xp) continue;
        const gained = cur.xp - was.xp, perHour = hours > 0 ? gained / hours : 0;
        const toNext = cur.level >= 99 ? 0 : xpForLevel(levelForXp(cur.xp) + 1) - cur.xp;
        rows.push({ name: cur.name, gained, perHour, level: levelForXp(cur.xp), toNext, hoursToNext: perHour > 0 && toNext > 0 ? toNext / perHour : null });
    }
    return rows.sort((a, b) => b.gained - a.gained);
}

// ---------- inventory gains: what came into the inventory ----------
// prev/next = [[objId, count]] (a slot list; the same item may fill several slots). Returns { objId: amount gained }.
function invGains(prev, next) {
    const sum = (list) => list.reduce((m, [id, n]) => (m[id] = (m[id] || 0) + n, m), {});
    const a = sum(prev), b = sum(next), out = {};
    for (const [id, n] of Object.entries(b)) if (n > (a[id] || 0)) out[id] = n - (a[id] || 0);
    return out;
}

// ---------- world player counts over time ----------
// records = [{ t, p: { worldId: players } }]. Returns the average total players per hour of the day (0-23, null = no data)
// and, for the given hour, each world's average players, quietest first.
function worldBusy(records, hour) {
    const total = Array.from({ length: 24 }, () => []), perWorld = {};
    for (const r of records) {
        const h = new Date(r.t).getHours();
        total[h].push(Object.values(r.p).reduce((a, n) => a + n, 0));
        if (h === hour) for (const [id, n] of Object.entries(r.p)) (perWorld[id] ||= []).push(n);
    }
    const avg = (xs) => xs.length ? Math.round(xs.reduce((a, n) => a + n, 0) / xs.length) : null;
    return { byHour: total.map(avg), quiet: Object.entries(perWorld).map(([id, xs]) => ({ id: Number(id), players: avg(xs) })).sort((a, b) => a.players - b.players) };
}

const gameUrl =(world, lowDetail) => `https://w${world}-2004.lostcity.rs/rs2.cgi?plugin=0&world=${world}&lowmem=${lowDetail ? 1 : 0}`;

// Only these hosts may load inside the game view.
const isGameHost = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)lostcity\.rs$/.test(u.hostname); } catch { return false; } };

module.exports = { SKILLS, LEVEL_XP, xpForLevel, levelForXp, parseHiscores, parseWorlds, gameUrl, isGameHost, offerPrice, summarizeMarket, xpGains, bestOffers, combatLevel, dayString, addSnapshot, periodGains, dailyGains, invGains, worldBusy };
