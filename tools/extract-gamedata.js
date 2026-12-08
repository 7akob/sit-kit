// Builds sidebar/gamedata.js (items, monsters + drops, shops, clues, spells) for the Lookup panel.
// Usage: git clone --depth 1 https://github.com/LostCityRS/Content <dir>
//        node tools/extract-gamedata.js <dir>
const fs = require('fs');
const path = require('path');
const C = require('./content').load(process.argv[2]);
const { get, param, data, obj, objName, ofExt } = C;
const yes = (v) => v === 'yes' || v === 'true';
const title = (id) => id.replace(/^\^/, '').replace(/_/g, ' ').replace(/^lowlvl/, 'low level').replace(/^highlvl/, 'high level').replace(/lvl(\d)/, 'level $1').replace(/^./, c => c.toUpperCase());

// ---------- items ----------
const items = {}; // id -> { name, desc, cost, members, tradeable, stackable }
for (const b of ofExt('obj')) {
    const name = get(b, 'name');
    if (!name || name === 'null' || get(b, 'certtemplate') || /^(trail_|cert_)/.test(b.id)) continue;
    items[b.id] = {
        name, desc: get(b, 'desc') || '', cost: Number(get(b, 'cost') || 1),
        members: yes(get(b, 'members')), tradeable: get(b, 'tradeable') !== 'no' && get(b, 'tradeable') !== 'false',
        stackable: yes(get(b, 'stackable')),
    };
}

// ---------- gear: wear slot + bonuses (obj params), wield levels (levelrequire scripts) ----------
// Bonus order: stab, slash, crush, magic, ranged attack; stab, slash, crush, magic, ranged defence; strength, prayer.
const BONUSES = ['stabattack', 'slashattack', 'crushattack', 'magicattack', 'rangeattack', 'stabdefence', 'slashdefence', 'crushdefence', 'magicdefence', 'rangedefence', 'strengthbonus', 'prayerbonus'];
for (const b of ofExt('obj')) {
    const slot = get(b, 'wearpos');
    if (!slot || !items[b.id] || BONUSES.some(k => Math.abs(Number(param(b, k) || 0)) >= 200)) continue; // debug items (255 everywhere)
    items[b.id].gear = { slot, bonus: BONUSES.map(k => Number(param(b, k) || 0)), speed: Number(param(b, 'attackrate') || 0) || undefined, twoHanded: get(b, 'wearpos2') === 'lefthand' || undefined };
}
// "[opheld2,rune_scimitar] @levelrequire_attack(40, last_slot);" or "_magic_and_defence(40, 20, ...)": the skills in the
// label name get the numbers in order (one number = all of them). Quest labels name the quest.
for (const s of C.scripts.filter(s => s.file.startsWith('levelrequire/'))) {
    let item = null;
    for (const line of s.text.split('\n')) {
        item = /^\[opheld2,(\w+)\]/.exec(line)?.[1] || item;
        const m = /@levelrequire_(\w+)\(([^)]*)\)/.exec(line);
        if (!m || !items[item]?.gear) continue;
        const skills = (m[1].match(/attack|strength|defence|ranged|magic/g) || []).map(k => k[0].toUpperCase() + k.slice(1));
        const nums = m[2].split(',').map(x => x.trim()).filter(x => /^\d+$/.test(x)).map(Number);
        const req = {};
        skills.forEach((k, i) => req[k] = nums.length === 1 ? nums[0] : nums[i]);
        if (m[1] === 'iban_staff') req.Magic = 50;
        items[item].gear.req = req;
        const quest = /^(dragon_slayer|heroes|legends|zanaris|regicide|viking)_quest/.exec(m[1])?.[1];
        if (quest) items[item].gear.quest = { dragon_slayer: 'Dragon Slayer', heroes: "Heroes' Quest", legends: "Legends' Quest", zanaris: 'Lost City', regicide: 'Regicide', viking: 'The Fremennik Trials' }[quest];
    }
}

// ---------- drop tables (scripts in "drop tables/scripts") ----------
// Each [ai_queue3,label] block: "$x = random(N)" then "if ($x < K) { obj_add(npc_coord, item, qty, ...) }" chains.
// Chance of a branch = (K - previous K) / N. Lines with no indent run on every kill.
// shortcut: nested ifs, switch_int and loops are read as plain chains, so a few rates are approximate.
const dropsByLabel = {}, labelDrops = {}, jumps = {};
for (const s of C.scripts.filter(s => s.file.startsWith('drop tables/'))) {
    for (const part of s.text.split(/^(?=\[)/m)) {
        const head = /^\[(ai_queue3|label),([^\]]+)\]/.exec(part);
        if (!head) continue;
        const label = head[2];
        const jump = /^\[[^\]]+\]\s*@(\w+)/.exec(part)?.[1]; // "[ai_queue3,goblin] @goblin_drop_table;"
        if (jump) { jumps[label] = jump; continue; }
        const den = {}, prev = {}, drops = [];
        let chance = null;
        for (const raw of part.split('\n')) {
            const line = raw.replace(/\/\/.*$/, '');
            const rnd = /(\$\w+)\s*=\s*random\((\d+)\)/.exec(line);
            if (rnd) { den[rnd[1]] = Number(rnd[2]); prev[rnd[1]] = 0; }
            const cond = /if\s*\((\$\w+)\s*<\s*(\d+)\)/.exec(line);
            if (cond && den[cond[1]]) { const k = Number(cond[2]); chance = (k - prev[cond[1]]) / den[cond[1]]; prev[cond[1]] = k; }
            else if (/^\s*}\s*else\s*{/.test(line)) chance = null; // plain else: unknown share, shown without a rate
            const always = !/^\s/.test(raw);
            const add = /obj_add\(npc_coord,\s*([^,()]+(?:\([^)]*\))?),\s*([^,]+)/.exec(line);
            if (add) {
                let item = add[1].trim(), qty = add[2].trim();
                if (/death_drop/.test(item)) continue; // listed separately
                if (item.startsWith('~')) qty = ''; // a shared table (herbs, gems, ...)
                drops.push({ item, qty: /^\d+$/.test(qty) ? Number(qty) : qty, rate: always ? 1 : chance });
            }
            const clue = /~trail_(easy|medium|hard)cluedrop\((\d+)/.exec(line);
            if (clue) drops.push({ item: `~${clue[1]} clue scroll`, qty: 1, rate: 1 / Number(clue[2]) });
        }
        (head[1] === 'label' ? labelDrops : dropsByLabel)[label] = drops;
    }
}
for (const [from, to] of Object.entries(jumps)) if (labelDrops[to]) dropsByLabel[from] = labelDrops[to];

// ---------- monsters ----------
const monsters = [];
const seen = new Set();
for (const b of ofExt('npc')) {
    const name = get(b, 'name'), level = Number(get(b, 'vislevel') || 0);
    const hp = Number(get(b, 'hitpoints') || 0);
    if (!name || name === 'null' || !hp) continue; // not attackable
    const drops = dropsByLabel[b.id] || dropsByLabel['_' + get(b, 'category')] || null;
    const key = `${name}|${level}|${JSON.stringify(drops)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    monsters.push({
        name, level, hp, desc: get(b, 'desc') || '',
        attack: Number(get(b, 'attack') || 1), strength: Number(get(b, 'strength') || 1), defence: Number(get(b, 'defence') || 1),
        style: (param(b, 'damagetype') || '').replace(/^\^|_style$/g, ''),
        bones: param(b, 'death_drop') ?? 'bones', drops,
    });
}
monsters.sort((a, b) => a.name.localeCompare(b.name) || a.level - b.level);

// ---------- shops: shopkeeper NPCs carry owned_shop (an .inv with stockN lines), shop_title and price multipliers ----------
const shops = [], shopSeen = new Set();
for (const npc of ofExt('npc')) {
    const id = param(npc, 'owned_shop'), inv = id && C.blocks.get('inv:' + id);
    if (!inv || shopSeen.has(id)) continue;
    shopSeen.add(id);
    const stock = inv.kv.filter(([k]) => /^stock\d+$/.test(k)).map(([, v]) => v.split(',')).filter(([item]) => items[item]);
    shops.push({
        name: (param(npc, 'shop_title') || title(id)).replace(/\.$/, ''), keeper: get(npc, 'name'),
        area: /area_([a-z_]+)/.exec(npc.file)?.[1]?.replace(/_/g, ' ') || '',
        sell: Number(param(npc, 'shop_sell_multiplier') || 1000) / 1000, // price you pay = cost x this
        stock: stock.map(([item, qty]) => [item, Number(qty)]),
    });
}

// ---------- clue scrolls ----------
const clues = [];
for (const b of ofExt('obj').filter(b => /^trail_clue_(easy|medium|hard)/.test(b.id))) {
    const text = param(b, 'trail_desc');
    if (!text) continue;
    const coord = param(b, 'trail_coord') || null; // level_mx_mz_lx_lz, the format the LostHQ map takes as ?markers=
    const tier = /^trail_clue_(easy|medium|hard)/.exec(b.id)[1];
    const type = param(b, 'trail_sextant') ? 'dig' : param(b, 'trail_loc') ? 'search' : /anagram|speak|talk/i.test(text) ? 'talk' : coord ? 'dig' : 'other';
    clues.push({ tier, text: text.replace(/\|/g, ' ').replace(/- /g, '-').replace(/\s+/g, ' ').trim(), coord, type, answer: param(b, 'trail_challenge_answer') || null });
}
// Map clues are pictures (no text): one entry each, so a search for "map" lists them.
for (const b of ofExt('obj').filter(b => /^trail_clue_\w+_map\d+/.test(b.id) && !param(b, 'trail_desc'))) {
    const coord = param(b, 'trail_coord');
    if (coord) clues.push({ tier: /^trail_clue_(easy|medium|hard)/.exec(b.id)[1], text: `Map clue (${b.id.replace(/^trail_clue_\w+_/, '')})`, coord, type: param(b, 'trail_loc') ? 'search' : 'dig', answer: null });
}

// ---------- spells ----------
const spells = [];
for (const b of ofExt('dbrow').filter(b => /magic_(combat_)?spells\.dbrow$/.test(b.file))) {
    const runes = (data(b, 'runesrequired') || []);
    const list = [];
    for (let i = 0; i + 1 < runes.length; i += 2) if (runes[i] !== 'null') list.push([runes[i], Number(runes[i + 1])]);
    spells.push({ name: data(b, 'name')?.[0] || title(data(b, 'spell')?.[0] || b.id), level: Number(data(b, 'levelrequired')?.[0] || 1),
        xp: Number(data(b, 'experience')?.[0] || 0) / 10, members: yes(data(b, 'members')?.[0]), runes: list });
}
spells.splice(0, spells.length, ...spells.filter(s => s.xp > 0).sort((a, b) => a.level - b.level)); // xp 0 = monster-only spells

// Only keep the items something refers to or that a player can have (all named, non-noted items).
// ---------- recipes (inputs -> output), for the skilling profit calculator ----------
const recipes = [];
const recipe = (skill, level, xp, inputs, output, qty = 1) => {
    if (!items[output] || inputs.some(([id]) => !items[id])) return;
    recipes.push({ skill, level: Number(level) || 1, xp: Number(xp) / 10, inputs: inputs.map(([id, n]) => [id, Number(n) || 1]), output, qty });
};
for (const b of ofExt('dbrow')) {
    if (/cooking_generic/.test(b.file)) recipe('Cooking', data(b, 'levelrequired')?.[0], data(b, 'experience')?.[0], [[data(b, 'uncooked')?.[0]]], data(b, 'cooked')?.[0]);
    if (/gem\.dbrow$/.test(b.file)) recipe('Crafting', data(b, 'level')?.[0], data(b, 'experience')?.[0], [[data(b, 'uncut_gem')?.[0]]], data(b, 'cut_gem')?.[0]);
    if (/leather\.dbrow$/.test(b.file)) { const l = data(b, 'leather') || []; recipe('Crafting', data(b, 'levelrequired')?.[0], data(b, 'productexp')?.[0], [[l[0], l[1]], ['thread', 1]], data(b, 'product')?.[0]); }
    if (/cut_logs\.dbrow$/.test(b.file)) for (const c of data(b, 'objchoices') || []) { const d = data(b, c); if (d) recipe('Fletching', d[1], d[2], [[data(b, 'log')?.[0]]], d[0]); }
    // Forging: XP per bar is fixed by metal (in a script), so a small table here.
    if (/smithing\/smithing\.dbrow$/.test(b.file)) {
        const bar = data(b, 'bar')?.[0], n = Number(data(b, 'bar_amount')?.[0] || 1);
        const perBar = { bronze_bar: 125, iron_bar: 250, steel_bar: 375, mithril_bar: 500, adamantite_bar: 625, runite_bar: 750 }[bar];
        if (perBar) recipe('Smithing', data(b, 'levelrequired')?.[0], perBar * n, [[bar, n]], data(b, 'product')?.[0], Number(data(b, 'product_amount')?.[0] || 1));
    }
    if (/stringing\/bows\.dbrow$/.test(b.file)) recipe('Fletching', data(b, 'level')?.[0], data(b, 'experience')?.[0], [[data(b, 'item')?.[0]], ['bow_string', 1]], data(b, 'product')?.[0]);
}
for (const b of ofExt('struct')) {
    if (/smelting\.struct$/.test(b.file)) {
        const ins = [[param(b, 'ingredient'), 1]];
        if (param(b, 'ingredient_secondary')) ins.push([param(b, 'ingredient_secondary'), param(b, 'ingredient_secondary_count') || 1]);
        recipe('Smithing', param(b, 'levelrequired'), param(b, 'productexp'), ins, param(b, 'product'));
    }
    if (/brew_potion\.struct$/.test(b.file)) recipe('Herblore', param(b, 'brew_potion_level') ?? 3, param(b, 'brew_potion_exp') || 0, [[param(b, 'brew_potion_ingredient')], [param(b, 'brew_potion_solvent')]], param(b, 'brew_potion_mixture') || b.id);
}
// Cleaning: unidentified_guam -> guam_leaf (matched by name, the link is in a script).
for (const id of Object.keys(items).filter(id => id.startsWith('unidentified_'))) {
    const herb = Object.keys(items).find(h => !h.startsWith('unidentified_') && h.startsWith(id.slice(13)) && param(obj(h), 'identified_herb_exp'));
    if (herb) recipe('Herblore', param(obj(herb), 'identified_herb_level') ?? 3, param(obj(herb), 'identified_herb_exp'), [[id]], herb);
}
if (!items.bow_string) console.warn('warning: no bow_string item, stringing recipes are missing');

// Every NPC name, for solving anagram clues.
const npcNames = [...new Set(ofExt('npc').map(b => get(b, 'name')).filter(n => n && n !== 'null'))].sort();
// Numeric item ids: objIds[id] = debug name ("cert_" = noted).
const objIds = [];
for (const line of fs.readFileSync(path.join(process.argv[2], 'pack', 'obj.pack'), 'utf8').split(/\r?\n/)) {
    const m = /^(\d+)=(\w+)$/.exec(line);
    if (m) objIds[Number(m[1])] = m[2];
}
const out = { items, monsters, shops, clues, spells, npcNames, recipes, objIds };
const file = path.join(__dirname, '..', 'sidebar', 'gamedata.js');
fs.writeFileSync(file, `// Made by tools/extract-gamedata.js from github.com/LostCityRS/Content (MIT). Do not edit by hand.\nconst GAMEDATA = ${JSON.stringify(out)};\n`);
console.log(`items ${Object.keys(items).length}, monsters ${monsters.length} (${monsters.filter(m => m.drops).length} with drops), shops ${shops.length}, clues ${clues.length}, spells ${spells.length}, recipes ${recipes.length}, ${Math.round(fs.statSync(file).size / 1024)} KB`);
