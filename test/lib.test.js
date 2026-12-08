const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib.js');

const fixture = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

test('level table matches known values', () => {
    assert.strictEqual(lib.xpForLevel(2), 83);
    assert.strictEqual(lib.xpForLevel(99), 13034431);
    assert.strictEqual(lib.levelForXp(0), 1);
    assert.strictEqual(lib.levelForXp(82), 1);
    assert.strictEqual(lib.levelForXp(83), 2);
    assert.strictEqual(lib.levelForXp(13034431), 99);
    assert.strictEqual(lib.levelForXp(200_000_000), 99);
});

test('parses the real world list (saved 2026-12-08)', () => {
    const worlds = lib.parseWorlds(fixture('serverlist.html'));
    assert.deepStrictEqual(worlds.map(w => w.id), [1, 2, 3, 5, 7]);
    const w3 = worlds.find(w => w.id === 3);
    assert.strictEqual(w3.region, 'Finland');
    assert.strictEqual(w3.members, true);
    assert.match(w3.players, /\d+ players?/);
    assert.strictEqual(worlds.find(w => w.id === 1).members, false);
});

test('parses real hiscores (xp is stored in tenths)', () => {
    const rows = lib.parseHiscores(JSON.parse(fixture('hiscores.json')));
    assert.strictEqual(rows[0].name, 'Overall');
    const attack = rows.find(r => r.name === 'Attack');
    assert.strictEqual(attack.level, 99);
    assert.strictEqual(lib.levelForXp(attack.xp), 99);
    assert.strictEqual(rows.length, lib.SKILLS.length);
});

test('missing skills come back empty, bad answers throw', () => {
    const rows = lib.parseHiscores([{ type: 0, level: 3, value: 100, rank: 5 }]);
    assert.strictEqual(rows[0].xp, 10);
    assert.strictEqual(rows[1].level, null);
    assert.throws(() => lib.parseHiscores({ error: 'not found' }));
});

test('game view only allows lostcity.rs over https', () => {
    assert.ok(lib.isGameHost(lib.gameUrl(3, false)));
    assert.ok(!lib.isGameHost('https://lostcity.rs.evil.com/'));
    assert.ok(!lib.isGameHost('http://w1-2004.lostcity.rs/'));
    assert.ok(!lib.isGameHost('not a url'));
});

test('market: coin offers give a price per item, item swaps give none', () => {
    const coins = (q, title = 'For each item:') => ({ quantity: 10, offers: [{ title, items: [{ quantity: q, item: { slug: 'coins' } }] }] });
    assert.strictEqual(lib.offerPrice(coins(440)), 440);
    assert.strictEqual(lib.offerPrice(coins(5000, 'For all items:')), 500);
    assert.strictEqual(lib.offerPrice({ quantity: 1, offers: [{ title: 'For each item:', items: [{ quantity: 3, item: { slug: 'yew_logs' } }] }] }), null);
    assert.strictEqual(lib.offerPrice({ quantity: 1, offers: [] }), null);
});

test('market: summarizes a real item page (saved 2026-12-08, names removed)', () => {
    const m = lib.summarizeMarket(JSON.parse(fixture('market-item.json')));
    assert.strictEqual(m.name, 'Nature rune');
    assert.strictEqual(m.shopValue, 20);
    assert.ok(m.sales.length > 0 && m.sales.every(s => s.price > 0));
    assert.ok(m.typical > 100 && m.typical < 2000, 'typical nature rune price ' + m.typical);
    assert.ok(!JSON.stringify(m).includes('player'), 'no usernames in the summary');
});

test('xp tracker: gains, xp/hour and time to next level', () => {
    const start = [{ name: 'Overall', xp: 1000, level: 30 }, { name: 'Attack', xp: 0, level: 1 }, { name: 'Mining', xp: 100, level: 2 }];
    const now = [{ name: 'Overall', xp: 1500, level: 31 }, { name: 'Attack', xp: 400, level: 5 }, { name: 'Mining', xp: 100, level: 2 }];
    const rows = lib.xpGains(start, now, 0.5);
    assert.deepStrictEqual(rows.map(r => r.name), ['Attack']);
    assert.strictEqual(rows[0].gained, 400);
    assert.strictEqual(rows[0].perHour, 800);
    assert.strictEqual(rows[0].level, lib.levelForXp(400));
    assert.strictEqual(rows[0].toNext, lib.xpForLevel(rows[0].level + 1) - 400);
});

test('market: best open offers per item from real listing pages (names removed)', () => {
    const { buy, sell } = JSON.parse(fixture('market-home.json'));
    const best = lib.bestOffers([...buy, ...sell]);
    const any = Object.values(best);
    assert.ok(any.some(o => o.lowestSell > 0) && any.some(o => o.highestBuy > 0));
    for (const o of any) assert.ok(o.lowestSell == null || o.lowestSell > 0);
    assert.ok(!JSON.stringify(best).includes('player'));
});

test('combat level: known 2004 values', () => {
    const lv = (a, s, d, h, p, r, m) => ({ Attack: a, Strength: s, Defence: d, Hitpoints: h, Prayer: p, Ranged: r, Magic: m });
    assert.strictEqual(lib.combatLevel(lv(1, 1, 1, 10, 1, 1, 1)).level, 3);
    assert.strictEqual(lib.combatLevel(lv(99, 99, 99, 99, 99, 99, 99)).level, 126);
    assert.strictEqual(lib.combatLevel(lv(99, 99, 99, 99, 99, 99, 99)).next, null);
    const fresh = lib.combatLevel(lv(1, 1, 1, 10, 1, 1, 1));
    assert.strictEqual(fresh.next['Attack or Strength'], 2); // base 0.25*11 = 2.75, +0.325*4 = 4.05
    assert.strictEqual(fresh.next.Prayer, 5); // prayer 6: 0.25*14 + 0.65 = 4.15
});

test('xp history: one snapshot per day, gains over a period', () => {
    const rows = (overall, attack) => lib.SKILLS.map(([, name], i) => ({ name, xp: i === 0 ? overall : i === 1 ? attack : 0 }));
    let h = [];
    h = lib.addSnapshot(h, rows(100, 50), '2026-12-01');
    h = lib.addSnapshot(h, rows(300, 150), '2026-12-05');
    h = lib.addSnapshot(h, rows(350, 160), '2026-12-08');
    h = lib.addSnapshot(h, rows(400, 170), '2026-12-08'); // same day replaces
    assert.strictEqual(h.length, 3);
    const week = lib.periodGains(h, 7, '2026-12-08');
    assert.strictEqual(week.from, '2026-12-01');
    assert.strictEqual(week.gains[0].gained, 300);
    assert.strictEqual(week.gains[1].gained, 120);
    const three = lib.periodGains(h, 3, '2026-12-08');
    assert.strictEqual(three.from, '2026-12-05');
    assert.deepStrictEqual(lib.dailyGains(h).map(d => d.gained), [200, 100]);
    assert.strictEqual(lib.periodGains(h.slice(0, 1), 7), null);
});

test('market: placeholder prices do not count as the cheapest seller', () => {
    const sell = (price, qty = 1) => ({ type: 'sell', quantity: qty, item: { slug: 'naturerune', name: 'Nature rune' }, offers: [{ title: 'For each item:', items: [{ quantity: price, item: { slug: 'coins' } }] }] });
    const best = lib.bestOffers([sell(500), sell(485, 1000), sell(510), sell(40), sell(1)]);
    assert.strictEqual(best.naturerune.lowestSell, 485);
    assert.strictEqual(best.naturerune.sellQty, 1000);
    assert.strictEqual(best.naturerune.highestBuy, null);
});

test('discord: IPC frames are op, length, JSON (little endian)', () => {
    const { frame } = require('../discord.js');
    const f = frame(1, { cmd: 'X' });
    assert.strictEqual(f.readInt32LE(0), 1);
    assert.strictEqual(f.readInt32LE(4), f.length - 8);
    assert.deepStrictEqual(JSON.parse(f.subarray(8).toString()), { cmd: 'X' });
});

test('inventory gains count increases only, summed over slots', () => {
    assert.deepStrictEqual(lib.invGains([[995, 100], [526, 1]], [[995, 150], [526, 1], [526, 1], [1, 1]]), { 995: 50, 526: 1, 1: 1 });
    assert.deepStrictEqual(lib.invGains([[995, 100]], [[995, 40]]), {});
});

test('worlds: busy hours and quietest worlds for an hour', () => {
    const at = (h) => new Date(2026, 11, 8, h, 10).getTime();
    const b = lib.worldBusy([{ t: at(18), p: { 1: 100, 2: 20 } }, { t: at(18), p: { 1: 80, 2: 40 } }, { t: at(3), p: { 1: 10, 2: 5 } }], 18);
    assert.strictEqual(b.byHour[18], 120);
    assert.strictEqual(b.byHour[3], 15);
    assert.strictEqual(b.byHour[4], null);
    assert.deepStrictEqual(b.quiet, [{ id: 2, players: 30 }, { id: 1, players: 90 }]);
});
