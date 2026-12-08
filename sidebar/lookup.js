// Lookup panel (items, monsters, clues, spells from GAMEDATA) and Money panel (alch list, skilling profit, price alerts).
// Uses $, el, fmtNum, errText, kit and settings from sidebar.js (loaded first).
const G = GAMEDATA;
const itemName = (id) => G.items[id]?.name || id.replace(/^~/, '').replace(/_/g, ' ');
const highAlch = (id) => Math.floor((G.items[id]?.cost || 0) * 0.6);
const lowAlch = (id) => Math.floor((G.items[id]?.cost || 0) * 0.4);
const rate = (r) => r == null ? 'sometimes' : r >= 1 ? 'always' : `1/${Math.round(1 / r * 10) / 10}`;
const gpText = (n) => n == null ? '–' : fmtNum(Math.round(n)) + ' gp';
const search = (list, q, text) => {
    q = q.trim().toLowerCase();
    if (q.length < 2) return [];
    return list.filter(x => text(x).toLowerCase().includes(q))
        .sort((a, b) => text(b).toLowerCase().startsWith(q) - text(a).toLowerCase().startsWith(q) || text(a).length - text(b).length).slice(0, 40);
};
const table = (rows, head) => el('table', {}, ...(head ? [el('tr', {}, ...head.map((h, i) => el('th', { textContent: h, className: i ? 'num' : '' })))] : []),
    ...rows.map(r => el('tr', { className: r.onclick ? 'click' : '', onclick: r.onclick || null }, ...r.cells.map((c, i) => el('td', { textContent: c, className: i ? 'num' : '' })))));

// ---------- prices: typical sale price (item page) and current open offers (all listings), both cached ----------
const priceCache = new Map(); // id -> Promise<number|null>
function typicalPrice(id) {
    if (!priceCache.has(id)) priceCache.set(id, kit.marketItem(id).then(m => m.typical ?? m.lowestSell ?? m.highestBuy ?? null).catch(() => null));
    return priceCache.get(id);
}
async function pricesFor(ids) { // 3 at a time, to be gentle with the markets site
    const out = {}, queue = [...new Set(ids)];
    await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const id = queue.shift(); out[id] = await typicalPrice(id); } }));
    return out;
}
let offersPromise = null;
const offers = (fresh) => { if (fresh || !offersPromise) offersPromise = kit.marketOffers().catch(e => { offersPromise = null; throw e; }); return offersPromise; };

// ---------- Lookup ----------
let lkTab = 'items';
const LK = {
    items: { list: () => Object.entries(G.items).map(([id, i]) => ({ id, ...i })), text: (i) => i.name, show: showLookupItem },
    monsters: { list: () => G.monsters, text: (m) => `${m.name} (level ${m.level})`, show: showMonster },
    clues: { list: () => G.clues, text: (c) => c.text + (c.answer ? ' ' + c.answer : ''), show: showClue },
    spells: { list: () => G.spells, text: (s) => s.name, show: showSpell },
};
function lookupTab(tab) {
    lkTab = tab;
    document.querySelectorAll('#lk-tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $('lk-q').placeholder = { items: 'Item name', monsters: 'Monster name', clues: 'A few words of the clue', spells: 'Spell name (or "all")' }[tab];
    $('lk-detail').replaceChildren();
    lookupSearch();
}
function lookupSearch() {
    const t = LK[lkTab], q = $('lk-q').value;
    const found = lkTab === 'spells' && /^(all)?$/i.test(q.trim()) ? G.spells : search(t.list(), q, t.text);
    $('lk-results').replaceChildren(...found.map(x => el('li', { className: 'click', textContent: t.text(x), onclick: () => { $('lk-results').replaceChildren(); t.show(x); } })));
}
document.querySelectorAll('#lk-tabs button').forEach(b => b.onclick = () => lookupTab(b.dataset.tab));
$('lk-q').oninput = lookupSearch;
const openItem = (id) => { lookupTab('items'); showLookupItem({ id, ...G.items[id] }); };
const openMonster = (m) => { lookupTab('monsters'); showMonster(m); };

function showLookupItem(item) {
    const id = item.id;
    const market = el('tr', {}, el('td', { textContent: 'Typical player price' }), el('td', { className: 'num', textContent: item.tradeable ? '…' : 'not tradeable' }));
    const cheapest = el('tr', {}, el('td', { textContent: 'Cheapest seller now' }), el('td', { className: 'num', textContent: item.tradeable ? '…' : '–' }));
    const shops = G.shops.filter(s => s.stock.some(([i]) => i === id));
    const droppers = G.monsters.filter(m => m.drops?.some(d => d.item === id));
    $('lk-detail').replaceChildren(
        el('h2', { textContent: item.name }), el('p', { className: 'hint', textContent: item.desc + (item.members ? ' (members)' : '') }),
        el('table', {}, ...[['Shop value', gpText(item.cost)], ['High alch', gpText(highAlch(id))], ['Low alch', gpText(lowAlch(id))]]
            .map(([k, v]) => el('tr', {}, el('td', { textContent: k }), el('td', { className: 'num', textContent: v }))), market, cheapest),
        el('h2', { textContent: `Sold in shops (${shops.length})` }),
        shops.length ? table(shops.map(s => ({ cells: [`${s.name}${s.area ? ' – ' + s.area : ''}`, '~' + gpText(item.cost * s.sell)] }))) : el('p', { className: 'hint', textContent: 'No shop sells it.' }),
        el('h2', { textContent: `Dropped by (${droppers.length})` }),
        droppers.length ? table(droppers.map(m => ({ cells: [`${m.name} (${m.level})`, rate(m.drops.find(d => d.item === id).rate)], onclick: () => openMonster(m) })))
            : el('p', { className: 'hint', textContent: 'No monster drop found (shared tables like herbs and gems are listed on the monster).' }),
        item.tradeable ? alertForm(id) : '');
    if (item.tradeable) kit.priceHistory(id).then(h => {
        if (h.length < 2) return;
        $('lk-detail').querySelector('h2:nth-of-type(2)').before(el('h2', { textContent: 'Cheapest seller over time' }), lineChart(h.map(([t, s]) => [t, s]), `${item.name}: cheapest seller over time`));
    });
    if (item.tradeable) {
        typicalPrice(id).then(p => market.lastChild.textContent = gpText(p));
        offers().then(o => cheapest.lastChild.textContent = gpText(o.offers[id]?.lowestSell)).catch(() => cheapest.lastChild.textContent = '–');
    }
}
function showMonster(m) {
    const stat = (k, v) => el('tr', {}, el('td', { textContent: k }), el('td', { className: 'num', textContent: v }));
    $('lk-detail').replaceChildren(
        el('h2', { textContent: `${m.name} (level ${m.level})` }), el('p', { className: 'hint', textContent: m.desc }),
        el('table', {}, stat('Hitpoints', m.hp), stat('Attack / Strength / Defence', `${m.attack} / ${m.strength} / ${m.defence}`), stat('Attack style', m.style || '–'), stat('Always drops', itemName(m.bones))),
        el('h2', { textContent: 'Drops' }),
        m.drops?.length ? table(m.drops.map(d => ({
            cells: [d.item.startsWith('~') ? d.item.slice(1).replace(/^random/, '').replace(/_getitem$/, '') + (/clue/.test(d.item) ? '' : ' table') : itemName(d.item), d.qty === '' ? '' : `×${d.qty}`, rate(d.rate)],
            onclick: G.items[d.item] ? () => openItem(d.item) : null,
        })), ['Item', 'Amount', 'Chance']) : el('p', { className: 'hint', textContent: 'No drop table in the game files (only the bones above).' }),
        el('p', { className: 'hint', textContent: 'Chances come from the game\'s own scripts. "sometimes" = the script decides another way.' }));
}
// Anagram clues: the NPC whose name has the same letters.
const letters = (s) => s.toLowerCase().replace(/[^a-z]/g, '').split('').sort().join('');
function showClue(c) {
    const anagram = /anagram[^:]*:\s*(.+)$/i.exec(c.text)?.[1];
    const solved = anagram && G.npcNames.filter(n => letters(n) === letters(anagram));
    const todo = c.answer ? `Answer: ${c.answer}` : solved?.length ? `Talk to ${solved.join(' or ')}.`
        : { dig: 'Dig at the marked spot (bring a spade).', search: 'Search the object at the marked spot.', talk: 'Talk to the person named.' }[c.type] || 'Read the clue: it says where to go.';
    $('lk-detail').replaceChildren(el('h2', { textContent: `${c.tier[0].toUpperCase() + c.tier.slice(1)} clue` }), el('p', { textContent: c.text }), el('p', { className: 'answer', textContent: todo }),
        c.coord ? el('button', { textContent: 'Show on map', onclick: () => kit.openLink(`https://tools.losthq.rs/map/?markers=${c.coord}&zoom=4`) }) : '');
}
function showSpell(s) {
    const casts = el('input', { type: 'number', min: 1, value: 100 });
    const out = el('div');
    const draw = async () => {
        const n = Math.max(1, Number(casts.value) || 1);
        const prices = await pricesFor(s.runes.map(([id]) => id));
        const cost = s.runes.reduce((a, [id, q]) => a + (prices[id] ?? NaN) * q * n, 0);
        out.replaceChildren(table(s.runes.map(([id, q]) => ({ cells: [itemName(id), fmtNum(q * n), gpText(prices[id] != null ? prices[id] * q * n : null)], onclick: () => openItem(id) })), ['Rune', 'Needed', 'Cost']),
            el('p', { textContent: `${fmtNum(s.xp * n)} XP, ${Number.isNaN(cost) ? 'some rune prices unknown' : gpText(cost) + ` (${gpText(cost / (s.xp * n))} per XP)`}.` }));
    };
    casts.oninput = draw;
    $('lk-detail').replaceChildren(el('h2', { textContent: s.name }), el('p', { className: 'hint', textContent: `Level ${s.level}, ${s.xp} XP per cast${s.members ? ', members' : ''}.` }),
        el('label', {}, 'Casts ', casts), out);
    draw();
}

// ---------- Money: high alch list ----------
$('alch-load').onclick = async () => {
    $('alch').replaceChildren(el('tr', {}, el('td', { textContent: 'Reading every open offer… (about 10 s)' })));
    try {
        const o = await offers(true), nature = o.offers.naturerune?.lowestSell ?? await typicalPrice('naturerune') ?? 0;
        const rows = Object.entries(o.offers).filter(([id, x]) => G.items[id] && x.lowestSell != null)
            .map(([id, x]) => ({ id, buy: x.lowestSell, qty: x.sellQty, profit: highAlch(id) - x.lowestSell - nature })).sort((a, b) => b.profit - a.profit);
        $('alch-info').textContent = `Nature rune: ${gpText(nature)}. Buy price = cheapest open sell offer. ${rows.filter(r => r.profit > 0).length} items alch at a profit right now.`;
        $('alch').replaceChildren(...table(rows.slice(0, 40).map(r => ({ cells: [itemName(r.id), fmtNum(r.buy), fmtNum(highAlch(r.id)), fmtNum(r.profit)], onclick: () => { openPanel('lookup'); openItem(r.id); } })), ['Item', 'Buy', 'Alch', 'Profit']).childNodes);
        [...$('alch').querySelectorAll('tr')].slice(1).forEach((tr, i) => tr.classList.toggle(rows[i].profit > 0 ? 'good' : 'bad', true));
    } catch (e) { $('alch').replaceChildren(el('tr', {}, el('td', { className: 'error', textContent: errText(e) }))); }
};

// ---------- Money: skilling profit ----------
$('profit-skill').append(...[...new Set(G.recipes.map(r => r.skill))].sort().map(s => el('option', { value: s, textContent: s })));
$('profit-load').onclick = async () => {
    const list = G.recipes.filter(r => r.skill === $('profit-skill').value);
    $('profit').replaceChildren(el('tr', {}, el('td', { textContent: `Checking ${list.length} recipes on markets…` })));
    const prices = await pricesFor(list.flatMap(r => [r.output, ...r.inputs.map(([id]) => id)]));
    const rows = list.map(r => {
        const cost = r.inputs.reduce((a, [id, q]) => a + (prices[id] ?? NaN) * q, 0), sells = prices[r.output] ?? NaN;
        return { r, cost, sells, profit: sells - cost };
    }).sort((a, b) => (Number.isNaN(b.profit) ? -1e9 : b.profit) - (Number.isNaN(a.profit) ? -1e9 : a.profit));
    const t = table(rows.map(({ r, cost, sells, profit }) => ({
        cells: [`${itemName(r.output)} (${r.level})`, Number.isNaN(cost) ? '?' : fmtNum(Math.round(cost)), Number.isNaN(sells) ? '?' : fmtNum(Math.round(sells)), Number.isNaN(profit) ? '?' : fmtNum(Math.round(profit))],
        onclick: () => { openPanel('lookup'); openItem(r.output); },
    })), ['Make (level)', 'Cost', 'Sells', 'Profit']);
    $('profit').replaceChildren(...t.childNodes);
    [...$('profit').querySelectorAll('tr')].slice(1).forEach((tr, i) => { if (rows[i].profit > 0) tr.classList.add('good'); else if (rows[i].profit < 0) tr.classList.add('bad'); });
};

// Fills a money table: rows = [{ cells, id, good }], newest results replace the old ones.
function moneyTable(target, rows, head) {
    const t = table(rows.map(r => ({ cells: r.cells, onclick: r.id ? () => { openPanel('lookup'); r.monster ? openMonster(r.monster) : openItem(r.id); } : null })), head);
    $(target).replaceChildren(...t.childNodes);
    [...$(target).querySelectorAll('tr')].slice(1).forEach((tr, i) => { if (rows[i].good != null) tr.classList.add(rows[i].good ? 'good' : 'bad'); });
}
const loading = (target, text) => $(target).replaceChildren(el('tr', {}, el('td', { textContent: text })));
const failed = (target, e) => $(target).replaceChildren(el('tr', {}, el('td', { className: 'error', textContent: errText(e) })));

// ---------- Money: average loot per kill ----------
const qtyOf = (q) => typeof q === 'number' ? q : (String(q).match(/\d+/g) || [1]).map(Number).reduce((a, b, _, xs) => a + b / xs.length, 0);
$('kills-load').onclick = async () => {
    loading('kills', 'Reading every open offer… (about 10 s)');
    try {
        const o = await offers(), value = (id) => o.offers[id]?.lowestSell ?? o.offers[id]?.highestBuy ?? highAlch(id), max = Number($('kills-max').value) || 999;
        const rows = G.monsters.filter(m => m.drops && m.level <= max).map(m => {
            const loot = m.drops.filter(d => !d.item.startsWith('~') && d.rate != null).reduce((a, d) => a + d.rate * qtyOf(d.qty) * value(d.item), 0) + (G.items[m.bones] ? value(m.bones) : 0);
            return { m, loot };
        }).sort((a, b) => b.loot - a.loot).slice(0, 40);
        moneyTable('kills', rows.map(({ m, loot }) => ({ cells: [`${m.name} (${m.level})`, fmtNum(m.hp), fmtNum(Math.round(loot)), (loot / m.hp).toFixed(1)], id: 1, monster: m })), ['Monster (level)', 'HP', 'gp/kill', 'gp/HP']);
    } catch (e) { failed('kills', e); }
};

// ---------- Money: shop runs (buy from an NPC, sell to the best player buy offer) ----------
$('shops-load').onclick = async () => {
    loading('shops', 'Reading every open offer… (about 10 s)');
    try {
        const o = await offers();
        const rows = G.shops.flatMap(s => s.stock.map(([id, qty]) => {
            const buy = Math.ceil(G.items[id].cost * s.sell), sell = o.offers[id]?.highestBuy;
            return sell == null ? null : { s, id, qty, buy, sell, run: (sell - buy) * Math.min(qty, o.offers[id].buyQty || qty) };
        })).filter(r => r && r.sell > r.buy).sort((a, b) => b.run - a.run).slice(0, 40);
        if (!rows.length) { loading('shops', 'No shop item sells to a player for more than the shop asks right now.'); return; }
        moneyTable('shops', rows.map(r => ({ cells: [`${itemName(r.id)} – ${r.s.name}`, fmtNum(r.buy), fmtNum(r.sell), fmtNum(r.run)], id: r.id, good: true })), ['Item – shop', 'Shop', 'Player', 'Per run']);
    } catch (e) { failed('shops', e); }
};

// ---------- Money: flips (a buyer pays more than a seller asks, right now) ----------
$('flips-load').onclick = async () => {
    loading('flips', 'Reading every open offer… (about 10 s)');
    try {
        const o = await offers(true);
        const rows = Object.entries(o.offers).filter(([, x]) => x.lowestSell != null && x.highestBuy > x.lowestSell)
            .map(([id, x]) => ({ id, x, margin: x.highestBuy - x.lowestSell, qty: Math.min(x.sellQty, x.buyQty) || 1 })).sort((a, b) => b.margin * b.qty - a.margin * a.qty).slice(0, 40);
        if (!rows.length) { loading('flips', 'No item has a buyer paying more than a seller asks right now.'); return; }
        moneyTable('flips', rows.map(r => ({ cells: [r.x.name, fmtNum(r.x.lowestSell), fmtNum(r.x.highestBuy), fmtNum(r.margin * r.qty)], id: G.items[r.id] ? r.id : null, good: true })), ['Item', 'Buy at', 'Sell at', 'Profit']);
    } catch (e) { failed('flips', e); }
};

// ---------- Money: price alerts (checked by the app every 5 minutes) ----------
function alertForm(id) {
    const max = el('input', { type: 'number', min: 1, placeholder: 'gp' });
    return el('div', { className: 'row' }, 'Alert me when sold below', max, el('button', { textContent: 'Add', onclick: () => {
        if (!(Number(max.value) > 0)) return;
        settings.priceAlerts = [...settings.priceAlerts.filter(a => a.slug !== id), { slug: id, name: itemName(id), max: Number(max.value) }];
        kit.set('priceAlerts', settings.priceAlerts); renderAlerts(); max.value = ''; max.placeholder = 'added';
    } }));
}
function renderAlerts() {
    $('alerts').replaceChildren(...settings.priceAlerts.map(a => el('li', {}, el('span', { className: 'name', textContent: `${a.name} ≤ ${fmtNum(a.max)} gp` }),
        el('span', { className: 'left', textContent: '' }),
        el('button', { textContent: '×', title: 'Remove', onclick: () => { settings.priceAlerts = settings.priceAlerts.filter(x => x !== a); kit.set('priceAlerts', settings.priceAlerts); renderAlerts(); } }))));
}
$('alerts-check').onclick = async () => {
    const o = await offers(true).catch(() => null);
    [...$('alerts').children].forEach((li, i) => { const p = o?.offers[settings.priceAlerts[i]?.slug]?.lowestSell; li.querySelector('.left').textContent = p == null ? 'none for sale' : `now ${fmtNum(p)}`; });
};
document.querySelectorAll('#money-tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#money-tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('#money .sub').forEach(s => s.hidden = s.dataset.sub !== b.dataset.tab);
});
