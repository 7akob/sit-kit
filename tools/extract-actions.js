// Builds sidebar/actions.js (XP per action for the skill calculator) from the game's own content files.
// Usage: git clone --depth 1 https://github.com/LostCityRS/Content <dir>
//        node tools/extract-actions.js <dir>
// Content is MIT (Lost City). XP in the files is in tenths, like the hiscores API.
const fs = require('fs');
const path = require('path');
const { blocks, get, all, param, data, obj, objName, inFile } = require('./content').load(process.argv[2]);
const xp = (tenths) => Number(tenths) / 10;

const out = {}; // skill -> [{ name, level, xp }]
const add = (skill, name, level, tenths) => {
    if (!name || !(Number(tenths) > 0)) return;
    (out[skill] ||= []).push({ name, level: Number(level) || 1, xp: xp(tenths) });
};

// Objects with productexp (logs for Firemaking) or bone_exp (Prayer) or herb params (Herblore).
for (const [id, b] of inFile(/\.obj$/)) {
    if (/firemaking|woodcutting/.test(b.file) || get(b, 'category') === 'category_22') {
        const e = param(b, 'productexp');
        if (e && param(b, 'levelrequire') != null) add('Firemaking', objName(id), param(b, 'levelrequire'), e);
    }
    if (param(b, 'bone_exp') && !/burnt/.test(id)) add('Prayer', 'Bury ' + objName(id).toLowerCase(), 1, param(b, 'bone_exp'));
    if (param(b, 'identified_herb_exp')) add('Herblore', 'Clean ' + objName(id).toLowerCase(), param(b, 'identified_herb_level') ?? 3, param(b, 'identified_herb_exp'));
}
for (const [id, b] of inFile(/skill_herblore\/.*brew_potion\.struct$/)) {
    const e = param(b, 'brew_potion_exp');
    const finished = obj(id) ? id : null; // struct id = the potion it makes
    if (e) add('Herblore', objName(finished || param(b, 'brew_potion_mixture')), param(b, 'brew_potion_level') ?? 3, e);
}
for (const [, b] of inFile(/woodcutting\/configs\/trees\.dbrow$/)) add('Woodcutting', objName(data(b, 'product')?.[0]), data(b, 'levelrequired')?.[0], data(b, 'productexp')?.[0]);
for (const [, b] of inFile(/mining\/configs\/mine\.dbrow$/)) add('Mining', objName(data(b, 'rock_output')?.[0]), data(b, 'rock_level')?.[0], data(b, 'rock_exp')?.[0]);
// shortcut: fishing levels live in the spot scripts (stat(fishing) < N), not in configs, so they are listed here.
const FISH_LEVEL = { shrimps: 1, sardine: 5, herring: 10, anchovies: 15, mackerel: 16, trout: 20, cod: 23, pike: 25, mort_slimey_eel: 28, salmon: 30, tuna: 35, lobster: 40, bass: 46, swordfish: 50, lava_eel: 53, shark: 76, seaturtle: 79, mantaray: 81 };
for (const [id, b] of inFile(/fishing\/configs\/fishing\.struct$/)) {
    const fish = id.replace('fishing_struct_', '');
    add('Fishing', objName(obj('raw_' + fish) ? 'raw_' + fish : fish), FISH_LEVEL[fish] ?? 1, param(b, 'productexp'));
}
for (const [, b] of inFile(/cooking_generic\.dbrow$/)) add('Cooking', objName(data(b, 'cooked')?.[0]), data(b, 'levelrequired')?.[0], data(b, 'experience')?.[0]);
for (const [id, b] of inFile(/skill_cooking\/.*\.struct$/)) add('Cooking', objName(param(b, 'product') || id), param(b, 'levelrequired') ?? param(b, 'levelrequire'), param(b, 'productexp'));
for (const [, b] of inFile(/gem\.dbrow$/)) add('Crafting', 'Cut ' + objName(data(b, 'cut_gem')?.[0]).toLowerCase(), data(b, 'level')?.[0], data(b, 'experience')?.[0]);
for (const [, b] of inFile(/leather\.dbrow$/)) add('Crafting', objName(data(b, 'product')?.[0]), data(b, 'levelrequired')?.[0], data(b, 'productexp')?.[0]);
for (const [id, b] of inFile(/skill_crafting\/.*\.struct$/)) add('Crafting', objName(param(b, 'product') || id), param(b, 'levelrequired') ?? param(b, 'levelrequire') ?? 1, param(b, 'productexp'));
for (const [, b] of inFile(/skill_fletching\/.*\.dbrow$/)) {
    const product = data(b, 'product')?.[0];
    if (product) { add('Fletching', objName(product), data(b, 'level')?.[0], data(b, 'experience')?.[0]); continue; }
    for (const choice of data(b, 'objchoices') || []) { const c = data(b, choice); if (c) add('Fletching', objName(c[0]), c[1], c[2]); }
}
for (const [, b] of inFile(/smelting\.struct$/)) add('Smithing', 'Smelt ' + objName(param(b, 'product')).toLowerCase(), param(b, 'levelrequired'), param(b, 'productexp'));
for (const [, b] of inFile(/smithing\.struct$/)) if (param(b, 'xpperbar')) add('Smithing', `Smith ${param(b, 'name')} (per bar)`, param(b, 'levelrequired'), param(b, 'xpperbar'));
for (const [, b] of inFile(/runecraft\.dbrow$/)) add('Runecraft', (data(b, 'name')?.[0] || '') + ' rune', data(b, 'level')?.[0], data(b, 'experience')?.[0]);
for (const [, b] of inFile(/magic_spells\.dbrow$|magic_combat_spells\.dbrow$/)) add('Magic', data(b, 'name')?.[0] || (data(b, 'spell')?.[0] || '').replace(/^\^/, '').replace(/_/g, ' ').replace(/^lowlvl/, 'Low level').replace(/^highlvl/, 'High level').replace(/lvl(\d)/, 'level $1'), data(b, 'levelrequired')?.[0], data(b, 'experience')?.[0]);
for (const [id, b] of inFile(/skill_thieving\/.*\.dbrow$/)) {
    if (/locked_door/.test(b.file)) continue; // doors have no readable names
    const what = /pickpocket/.test(b.file) ? 'Pickpocket ' + objName(data(b, 'npc')?.[0]).toLowerCase()
        : id.replace(/^stealing_/, 'Steal from ').replace(/^trapped_chest_chest_/, 'Chest: ').replace(/_/g, ' ');
    add('Thieving', what, data(b, 'level')?.[0], data(b, 'experience')?.[0]);
}

// Quest-only items and odd entries are left out; one entry per name (the lowest level, then lowest XP).
const SKIP = /^(Rock|Thpunishrock|Charcoal|Bark|Serum|Swamp paste|Half baked)\b|perfect|troll thistle/i;
for (const skill of Object.keys(out)) {
    const seen = new Set();
    out[skill] = out[skill].map(a => ({ ...a, name: a.name[0].toUpperCase() + a.name.slice(1) }))
        .sort((a, b) => a.level - b.level || a.xp - b.xp)
        .filter(a => { if (SKIP.test(a.name) || seen.has(a.name)) return false; seen.add(a.name); return true; });
}
const file = path.join(__dirname, '..', 'sidebar', 'actions.js');
fs.writeFileSync(file, `// Made by tools/extract-actions.js from github.com/LostCityRS/Content (MIT). Do not edit by hand.\nconst ACTIONS = ${JSON.stringify(out, null, 0).replace(/\],"/g, '],\n"')};\n`);
console.log(Object.entries(out).map(([s, a]) => `${s}: ${a.length}`).join(', '));
