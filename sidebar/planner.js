// Planner panel: goal planner (cost, shopping list, days at your pace), "get an item" (shops, drops, recipe tree with
// the cheapest way at each step), best gear for your levels with melee max hit.
// Uses G, itemName, highAlch, gpText, table, search, offers, openItem from lookup.js and $, el, fmtNum, kit, settings, levelXp.
const marketPrice = (o, id) => o?.offers[id]?.lowestSell ?? o?.offers[id]?.highestBuy ?? null;
let planRows = null, planName = '';
const lv = (skill) => planRows?.find(r => r.name === skill)?.level ?? (skill === 'Hitpoints' ? 10 : 1);

async function renderPlanner() {
    const name = settings.myName || settings.hiscoreName;
    if (name && name !== planName) {
        planName = name;
        try { planRows = await kit.hiscores(name); } catch { planRows = null; }
    }
    $('plan-levels').textContent = planRows ? `Levels of ${planName} (hiscores).` : 'No levels yet: start the XP tracker or look yourself up in Hiscores once. Using level 1.';
    renderGoal2(); renderGear();
}
document.querySelectorAll('#plan-tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#plan-tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('#planner .sub').forEach(s => s.hidden = s.dataset.sub !== b.dataset.tab);
});

// ---------- goal: every way to train the skill, with total cost and a shopping list ----------
$('goal2-skill').append(...Object.keys(ACTIONS).sort().map(s => el('option', { value: s, textContent: s })));
let goalSeq = 0;
async function renderGoal2() {
    const seq = ++goalSeq; // a slower earlier run must not overwrite a newer one
    const skill = $('goal2-skill').value, target = Math.min(99, Math.max(2, Number($('goal2-level').value) || 99));
    const xpNow = planRows?.find(r => r.name === skill)?.xp ?? 0, level = lv(skill), need = Math.max(0, levelXp[target - 1] - xpNow);
    const out = $('goal2-out');
    if (!need) { out.replaceChildren(el('p', { textContent: `Already level ${target}.` })); return; }
    // Methods: the recipes (they have a cost) or, for gathering skills, the plain actions.
    const recipes = G.recipes.filter(r => r.skill === skill && r.xp > 0);
    const methods = (recipes.length ? recipes.map(r => ({ name: itemName(r.output), level: r.level, xp: r.xp, r })) : ACTIONS[skill].map(a => ({ ...a })))
        .filter(m => m.level <= level).sort((a, b) => b.xp - a.xp).slice(0, 15);
    let pace = '';
    if (settings.myName) {
        const p = await kit.xpProgress(settings.myName, 7);
        const gained = p.period?.gains.find(g => g.name === skill)?.gained, days = p.period ? (new Date(p.period.to) - new Date(p.period.from)) / 864e5 : 0;
        if (gained > 0 && days > 0) pace = ` At your pace (${fmtNum(Math.round(gained / days))} XP a day) that is about ${Math.ceil(need / (gained / days))} days.`;
    }
    if (seq !== goalSeq) return;
    out.replaceChildren(el('p', { textContent: `${fmtNum(need)} XP to level ${target}.${pace}` }), el('p', { className: 'hint', textContent: recipes.length ? 'Checking prices…' : '' }));
    if (!methods.length) { out.append(el('p', { className: 'hint', textContent: 'No method at your level in the game files.' })); return; }
    const o = recipes.length ? await offers().catch(() => null) : null;
    if (seq !== goalSeq) return;
    const rows = methods.map(m => {
        const n = Math.ceil(need / m.xp);
        let each = null;
        if (m.r) { const ins = m.r.inputs.map(([id, q]) => marketPrice(o, id) * q), sell = marketPrice(o, m.r.output); if (!ins.some(Number.isNaN) && m.r.inputs.every(([id]) => marketPrice(o, id) != null)) each = ins.reduce((a, b) => a + b, 0) - (sell ?? 0) * m.r.qty; }
        return { m, n, each };
    });
    const list = el('div');
    out.lastChild.replaceWith(table(rows.map(({ m, n, each }) => ({
        cells: [`${m.name} (${m.level})`, fmtNum(n), each == null ? (m.r ? '?' : '–') : fmtNum(Math.round(each * n)), each == null ? '' : (each / m.xp).toFixed(1)],
        onclick: m.r ? () => list.replaceChildren(el('h2', { textContent: `Shopping list: ${fmtNum(n)} × ${m.name}` }),
            table(m.r.inputs.map(([id, q]) => ({ cells: [itemName(id), fmtNum(q * n), gpText(marketPrice(o, id) != null ? marketPrice(o, id) * q * n : null)], onclick: () => { openPanel('lookup'); openItem(id); } }))),
            el('p', { className: 'hint', textContent: `Selling the ${fmtNum(n * m.r.qty)} you make: ${gpText(marketPrice(o, m.r.output) != null ? marketPrice(o, m.r.output) * n * m.r.qty : null)}.` })) : null,
    })), ['Method (level)', 'Actions', 'Cost', 'gp/XP']), list);
    if (recipes.length) out.append(el('p', { className: 'hint', textContent: 'Cost = buy the inputs, sell what you make, at the cheapest open offers (negative = profit). Click a method for its shopping list.' }));
}
$('goal2-skill').onchange = renderGoal2;
$('goal2-level').oninput = renderGoal2;

// ---------- get an item: buy it, shop it, kill for it or make it (recipe tree, cheapest marked) ----------
function cheapest(id, o, depth = 0) { // { gp, how } or null
    const ways = [];
    const m = marketPrice(o, id);
    if (m != null) ways.push({ gp: m, how: 'market' });
    for (const s of G.shops.filter(s => s.stock.some(([i]) => i === id))) ways.push({ gp: Math.ceil(G.items[id].cost * s.sell), how: s.name });
    const r = depth < 4 && G.recipes.find(r => r.output === id);
    if (r) {
        const parts = r.inputs.map(([i, q]) => ({ c: cheapest(i, o, depth + 1), q }));
        if (parts.every(p => p.c)) ways.push({ gp: parts.reduce((a, p) => a + p.c.gp * p.q, 0) / r.qty, how: `make (${r.skill} ${r.level})` });
    }
    return ways.sort((a, b) => a.gp - b.gp)[0] || null;
}
function howTo(id, o, depth = 0) {
    const item = G.items[id], best = cheapest(id, o, depth);
    const li = el('li', {}, el('b', { textContent: itemName(id) }), ' ', el('span', { className: 'best', textContent: best ? `cheapest ${gpText(best.gp)} (${best.how})` : '' }));
    const ways = el('ul', { className: 'tree' });
    const m = marketPrice(o, id);
    ways.append(el('li', { className: 'src', textContent: m != null ? `Market: ${gpText(m)}` : item?.tradeable === false ? 'Not tradeable' : 'Market: nobody selling now' }));
    for (const s of G.shops.filter(s => s.stock.some(([i]) => i === id))) ways.append(el('li', { className: 'src', textContent: `Shop: ${s.name}${s.area ? ' – ' + s.area : ''}, ~${gpText(item.cost * s.sell)}` }));
    const droppers = G.monsters.filter(mo => mo.drops?.some(d => d.item === id)).map(mo => ({ mo, r: mo.drops.find(d => d.item === id).rate ?? 0 })).sort((a, b) => b.r - a.r);
    if (droppers.length) ways.append(el('li', { className: 'src', textContent: `Dropped by: ${droppers.slice(0, 4).map(({ mo, r }) => `${mo.name} (${mo.level}) ${rate(r || null)}`).join(', ')}${droppers.length > 4 ? ` and ${droppers.length - 4} more` : ''}` }));
    const r = G.recipes.find(r => r.output === id);
    if (r && depth < 4) {
        ways.append(el('li', { className: 'src', textContent: `Make it: ${r.skill} level ${r.level}${r.qty > 1 ? `, makes ${r.qty}` : ''} from` }));
        const sub = el('ul', { className: 'tree' }, ...r.inputs.map(([i, q]) => { const node = howTo(i, o, depth + 1); node.firstChild.textContent = `${q} × ${itemName(i)}`; return node; }));
        ways.append(sub);
    }
    li.append(ways);
    return li;
}
$('get-q').oninput = () => {
    const found = search(Object.entries(G.items).map(([id, i]) => ({ id, ...i })), $('get-q').value, i => i.name);
    $('get-results').replaceChildren(...found.map(i => el('li', { className: 'click', textContent: i.name, onclick: async () => {
        $('get-results').replaceChildren();
        $('get-out').replaceChildren(el('p', { className: 'hint', textContent: 'Checking prices…' }));
        const o = await offers().catch(() => null);
        $('get-out').replaceChildren(el('ul', { className: 'tree' }, howTo(i.id, o)), el('p', { className: 'hint', textContent: 'Prices: cheapest open offer on markets, shop value × the shop markup. The cheapest way counts making it from the cheapest parts.' }));
    } })));
};

// ---------- best gear for your levels ----------
const SLOTS = [['hat', 'Head'], ['back', 'Cape'], ['front', 'Neck'], ['quiver', 'Ammo'], ['righthand', 'Weapon'], ['torso', 'Body'], ['lefthand', 'Shield'], ['legs', 'Legs'], ['hands', 'Hands'], ['feet', 'Feet'], ['ring', 'Ring']];
const SCORE = {
    Attack: (b) => Math.max(b[0], b[1], b[2]), Strength: (b) => b[10], Defence: (b) => b[5] + b[6] + b[7],
    Ranged: (b) => b[4], Magic: (b) => b[3], Prayer: (b) => b[11],
};
// Melee max hit (2004): effective strength = level + 3 on aggressive; no prayer or potion.
const maxHit = (str, bonus) => Math.floor(1.3 + (str + 3) / 10 + bonus / 80 + (str + 3) * bonus / 640);
function bestGear(style, f2p) {
    const score = SCORE[style], total = (b) => b.reduce((a, x) => a + x, 0);
    const ok = (i) => (!f2p || !i.members) && Object.entries(i.gear.req || {}).every(([k, n]) => lv(k) >= n);
    const pick = (slot, filter = () => true) => Object.entries(G.items).filter(([, i]) => i.gear?.slot === slot && ok(i) && filter(i) && score(i.gear.bonus) > 0)
        .sort(([, a], [, b]) => score(b.gear.bonus) - score(a.gear.bonus) || total(b.gear.bonus) - total(a.gear.bonus))[0] || null;
    const set = Object.fromEntries(SLOTS.map(([s]) => [s, pick(s)]));
    // A two-handed weapon blocks the shield: keep it only if it beats the best one-handed weapon + shield.
    if (set.righthand?.[1].gear.twoHanded) {
        const one = pick('righthand', i => !i.gear.twoHanded), sc = (x) => x ? score(x[1].gear.bonus) : 0;
        if (sc(one) + sc(set.lefthand) > sc(set.righthand)) set.righthand = one; else set.lefthand = null;
    }
    return set;
}
const sign = (n) => (n >= 0 ? '+' : '') + n;
async function renderGear() {
    const style = $('gear-style').value, set = bestGear(style, $('gear-f2p').checked);
    const o = await offers().catch(() => null);
    const sum = Array(12).fill(0);
    Object.values(set).forEach(x => x?.[1].gear.bonus.forEach((v, i) => sum[i] += v));
    const cost = Object.values(set).reduce((a, x) => a + (x ? marketPrice(o, x[0]) ?? 0 : 0), 0);
    $('gear-out').replaceChildren(
        el('table', {}, ...SLOTS.map(([s, label]) => { const x = set[s]; return el('tr', { className: x ? 'click' : '', onclick: x ? () => { openPanel('lookup'); openItem(x[0]); } : null },
            el('td', { className: 'slot', textContent: label }), el('td', { textContent: x ? x[1].name + (x[1].gear.quest ? ` (${x[1].gear.quest})` : '') : '–' }), el('td', { className: 'num', textContent: x ? sign(SCORE[style](x[1].gear.bonus)) : '' })); })),
        el('p', { textContent: `Attack ${sign(Math.max(sum[0], sum[1], sum[2]))} (stab ${sum[0]}, slash ${sum[1]}, crush ${sum[2]}), Strength ${sign(sum[10])}, Defence ${sign(sum[5] + sum[6] + sum[7])}, Ranged ${sign(sum[4])}, Magic ${sign(sum[3])}, Prayer ${sign(sum[11])}.` }),
        el('p', { className: 'sub-total', textContent: `Melee max hit: ${maxHit(lv('Strength'), sum[10])} (Strength ${lv('Strength')}, aggressive style).` }),
        el('p', { className: 'hint', textContent: `About ${gpText(cost)} at the cheapest open offers (items nobody sells now are not counted). Only items you can wear with your levels; quest items show their quest.` }));
}
$('gear-style').onchange = renderGear;
$('gear-f2p').onchange = renderGear;
