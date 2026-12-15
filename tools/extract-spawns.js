// Monster spawns, fishing spots, trees, mining rocks and a terrain picture, for the spawn map page (app/spawn-map/index.html).
// Usage: git clone --depth 1 https://github.com/LostCityRS/Content <dir>; node tools/extract-spawns.js <dir> [maxLevel]
// Map files maps/mX_Z.jm2: "==== MAP ====" lines "plane x z: h30 o22 u48" (oN/uN = flo id N-1),
// "==== NPC ====" lines "plane x z: npcId" (npc id -> debug name in pack/npc.pack). World x = X*64+x, z = Z*64+z.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { load } = require('./content');

const dir = process.argv[2], maxLevel = Number(process.argv[3] || 20);
const C = load(dir);
const pack = (f) => Object.fromEntries(fs.readFileSync(path.join(dir, 'pack', f), 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split('=')).map(([i, n]) => [i, n]));
const npcIds = pack('npc.pack'), floIds = pack('flo.pack'), locIds = pack('loc.pack');

// Trees and rocks: the woodcutting/mining dbrows list their loc names with level and ore. Rows with the same name merge.
const resTypes = [], resOf = {}; // resTypes[i] = [skill, name, level]; resOf[locName] = i
for (const b of C.ofExt('dbrow')) {
    const table = C.get(b, 'table'), mining = table === 'mining_table';
    if (!mining && table !== 'woodcutting_trees') continue;
    if (/rune_essence|desertrescue/.test(b.id)) continue; // essence mine is its own place; quest rock
    const locs = C.all(b, 'data').filter(v => /^(tree|rock),/.test(v)).map(v => v.split(',')[1]).filter(l => !/^macro_/.test(l)); // macro_ = random-event rocks
    const name = mining ? C.data(b, 'ore_name')[0].replace(/^./, c => c.toUpperCase()) : C.get(C.blocks.get('loc:' + locs[0]), 'name');
    if (['Tree', 'Dead tree', 'Jungle Tree'].includes(name)) continue; // plain-log trees are everywhere (12k+): no use on a map
    const level = Number(C.data(b, mining ? 'rock_level' : 'levelrequired')?.[0] || 1) || 1;
    let i = resTypes.findIndex(t => t[1] === name);
    if (i < 0) i = resTypes.push([mining ? 'Mining' : 'Woodcutting', name, level]) - 1;
    for (const l of locs) resOf[l] = i;
}

// Floor colours; textured floors have none, so pick one by texture.
const TEX = { water: 0x3a5f8f, gungywater: 0x4a6a3a, lava: 0xc04010, planks: 0x7a5a30, marble: 0xd0d0d0, pebblefloor: 0x808070, fountain: 0x3a5f8f };
const floColour = {};
for (const [id, name] of Object.entries(floIds)) {
    const b = C.blocks.get('flo:' + name);
    const tex = b && C.get(b, 'texture'), col = b && C.get(b, 'colour');
    floColour[id] = tex ? (TEX[tex] ?? 0x6a6a6a) : col ? parseInt(col, 16) : null;
}
if (!Object.values(floColour).some(v => v != null)) throw new Error('no floor colours read: is .flo in content.js?');

const blocked = [], unblock = [], walls = []; // walk grid input: blocked tiles, bridge tiles, [x, z, edgeBits]
// Objects: scenery (shape 10/11) blocks its tiles unless blockwalk=no; walls (shape 0, 2) block tile edges, a diagonal
// wall (9) the whole tile. Doors and gates (op1 Open/Close) count as open. Edge bits: N=2 E=4 S=8 W=16.
const WALL_EDGES = { 0: [16, 2, 4, 8], 2: [16 | 2, 2 | 4, 4 | 8, 8 | 16] }; // [shape][rotation]
function block(x, z, id, shape, rot) {
    const b = C.blocks.get('loc:' + locIds[id]);
    if (!b || C.get(b, 'blockwalk') === 'no' || /^(Open|Close)$/.test(C.get(b, 'op1') || '')) return;
    if (shape === 10 || shape === 11) {
        let w = Number(C.get(b, 'width') || 1), l = Number(C.get(b, 'length') || 1);
        if (rot & 1) [w, l] = [l, w];
        for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < l; dz++) blocked.push([x + dx, z + dz]);
    } else if (shape === 9) blocked.push([x, z]);
    else if (WALL_EDGES[shape]) walls.push([x, z, WALL_EDGES[shape][rot & 3]]);
}
// AFK facts per monster type, checked against Engine-TS (Npc.ts targetWithinMaxRange, NpcType defaults) on 2026-12-15:
// a monster drops you once you stand more than maxrange+1 tiles from its spawn; maxrange defaults to wanderrange (5) + 2.
// givechase=no: it stops as soon as it has to move. An ai_timer that runs npc_setmode(null) ends the fight by itself (imps).
// param retreat=N: it runs away at N hitpoints or less (chickens, ducks). Table rows: [reach, hitpoints, flags].
const timers = new Map(); // 'id' or '_category' -> timer script text
for (const { text } of C.scripts) for (const m of text.matchAll(/^\[ai_timer,(\w+)\]([\s\S]*?)(?=^\[|(?![\s\S]))/gm)) timers.set(m[1], m[2]);
const afkRows = [], afkKey = new Map();
function afkOf(b) {
    const g = k => C.get(b, k), num = (k, d) => g(k) != null ? Number(g(k)) : d;
    const wander = num('wanderrange', 5); let max = num('maxrange', wander + 2); if (max < wander) max = wander;
    const params = b.kv.filter(([k]) => k === 'param').map(([, v]) => v.split(','));
    const retreat = Number(params.find(p => p[0] === 'retreat')?.[1] || 0);
    const timer = (timers.get(b.id) || '') + (g('category') ? timers.get('_' + g('category')) || '' : '');
    const flags = [];
    if (/^(no|false)$/.test(g('givechase') || '')) flags.push('nochase');
    if (/npc_setmode\(null\)/.test(timer)) flags.push('drops');
    if (g('moverestrict') === 'nomove') flags.push('still');
    if (g('moverestrict') === 'blocked') flags.push('swim'); // moves on water (ducks): it reaches you along the shore, not by the walk grid
    if (retreat > 0) flags.push('flee' + retreat);
    if (g('huntmode') && g('huntmode') !== 'none') flags.push('aggro');
    const row = [flags.includes('still') ? 1 : max + 1, num('hitpoints', 1), flags.join(' ')], key = row.join('|');
    if (!afkKey.has(key)) { afkKey.set(key, afkRows.length); afkRows.push(row); }
    return afkKey.get(key);
}
const spawns = [], fish = [], res = [], tiles = []; // tiles: [worldX, worldZ, rgb, isOverlay]
for (const f of fs.readdirSync(path.join(dir, 'maps')).filter(n => /^m\d+_\d+\.jm2$/.test(n))) {
    const [, mx, mz] = /m(\d+)_(\d+)/.exec(f).map(Number);
    let section = '';
    for (const line of fs.readFileSync(path.join(dir, 'maps', f), 'utf8').split(/\r?\n/)) {
        const head = /^==== (\w+) ====/.exec(line);
        if (head) { section = head[1]; continue; }
        const m = /^(\d+) (\d+) (\d+): (.*)$/.exec(line);
        if (!m) continue;
        const [plane, x, z] = [+m[1], mx * 64 + +m[2], mz * 64 + +m[3]];
        // Walk grid. Tile flag f1 = can't walk (water, cliffs); f2 on plane 1 = bridge, walk on it instead.
        const flag = section === 'MAP' ? Number(/\bf(\d+)/.exec(m[4])?.[1] || 0) : 0;
        if (section === 'MAP' && plane === 0 && flag & 1) blocked.push([x, z]);
        if (section === 'MAP' && plane === 1 && flag & 2) unblock.push([x, z]);
        if (section === 'LOC' && plane === 0) block(x, z, ...m[4].split(' ').map(Number));
        if (section === 'MAP' && plane === 0) {
            const o = /\bo(\d+)/.exec(m[4]), u = /\bu(\d+)/.exec(m[4]);
            const oc = o && floColour[o[1] - 1], uc = u && floColour[u[1] - 1];
            const [rgb, over] = oc != null ? [oc, 1] : [uc, 0];
            if (rgb != null && rgb !== 0xff00ff) tiles.push([x, z, rgb, over]); // magenta = the game's "draw nothing" floor
        }
        if (section === 'LOC') { const i = resOf[locIds[m[4].split(' ')[0]]]; if (i !== undefined) res.push([i, x, z]); }
        if (section === 'NPC') {
            const b = C.blocks.get('npc:' + npcIds[m[4].trim()]);
            if (b && C.get(b, 'name') === 'Fishing spot') { // op1..op5 like "Net/Bait"; "Fish" = quest-only spots
                const ops = [1, 2, 3, 4, 5].map(i => C.get(b, 'op' + i)).filter(o => o && o !== 'hidden');
                if (ops[0] !== 'Fish') fish.push([ops.join('/'), x, z]);
                continue;
            }
            const level = Number(b && C.get(b, 'vislevel') || 0);
            if (!b || !/^attack$/i.test(C.get(b, 'op2') || '') || !(level >= 1) || level > maxLevel) continue;
            spawns.push([C.get(b, 'name'), level, x, z, plane, afkOf(b)]);
        }
    }
}

// Two pictures: mainland surface (z 2752-4159; the odd test squares further north are left out) and underground (z >= 6400, shifted up), same x range.
function png(w, h, px, ch = 3) {
    const raw = Buffer.alloc((w * ch + 1) * h);
    for (let y = 0; y < h; y++) { // filter 2 ("Up": each byte minus the one above) keeps smooth ground small
        const o = y * (w * ch + 1); raw[o] = 2;
        for (let i = 0; i < w * ch; i++) raw[o + 1 + i] = px[y * w * ch + i] - (y ? px[(y - 1) * w * ch + i] : 0);
    }
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ch === 3 ? 2 : 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const layers = {};
for (const [name, test, shift] of [['surface', z => z >= 2752 && z < 4160, 0], ['under', z => z >= 6400, 6400]]) {
    const t = tiles.filter(([, z]) => test(z));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; // no spread: a million tiles overflow the stack
    for (const [x, z] of t) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const w = x1 - x0 + 1, h = z1 - z0 + 1, px = Buffer.alloc(w * h * 3); // unknown tiles stay black
    const grid = new Int32Array(w * h).fill(-1), over = new Uint8Array(w * h);
    for (const [x, z, rgb, o] of t) { const i = (z1 - z) * w + (x - x0); grid[i] = rgb; over[i] = o; } // north up
    // Ground (underlay) colours are averaged over 5x5 tiles, like the game client does; roads, water and floors stay sharp.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (grid[i] < 0) continue;
        let r = 0, g = 0, b = 0, n = 0;
        if (over[i]) { r = grid[i] >> 16; g = grid[i] >> 8 & 255; b = grid[i] & 255; n = 1; }
        else for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const yy = y + dy, xx = x + dx, j = yy * w + xx;
            if (yy < 0 || xx < 0 || yy >= h || xx >= w || grid[j] < 0 || over[j]) continue;
            r += grid[j] >> 16; g += grid[j] >> 8 & 255; b += grid[j] & 255; n++;
        }
        const q = (v) => Math.round(v / n / 4) * 4; // rounded to 4 steps: invisible, but compresses far better
        px[i * 3] = q(r); px[i * 3 + 1] = q(g); px[i * 3 + 2] = q(b);
    }
    // Walk grid, same size: one grey byte per tile, bit 1 = blocked, 2/4/8/16 = wall on the N/E/S/W edge. No floor = blocked.
    const walk = Buffer.alloc(w * h), at = (x, z) => x >= x0 && x <= x1 && z <= z1 && z > z1 - h ? (z1 - z) * w + (x - x0) : -1;
    for (let i = 0; i < w * h; i++) if (grid[i] < 0) walk[i] = 1;
    for (const [x, z] of blocked) { const i = at(x, z); if (i >= 0) walk[i] |= 1; }
    for (const [x, z] of unblock) { const i = at(x, z); if (i >= 0) walk[i] &= ~1; }
    const OPP = { 2: [0, 1, 8], 4: [1, 0, 16], 8: [0, -1, 2], 16: [-1, 0, 4] }; // edge -> neighbour dx, dz and its matching edge
    for (const [x, z, bits] of walls) for (const e of [2, 4, 8, 16]) if (bits & e) {
        const i = at(x, z), [dx, dz, o] = OPP[e], j = at(x + dx, z + dz);
        if (i >= 0) walk[i] |= e; if (j >= 0) walk[j] |= o;
    }
    // walk is zlib bytes: the page unpacks them with DecompressionStream, exact (a PNG could get colour-corrected).
    layers[name] = { x0, z1, w, h, shift, walk: zlib.deflateSync(walk, { level: 9 }).toString('base64'), img: 'data:image/png;base64,' + png(w, h, px).toString('base64') };
}
const labels = fs.readFileSync(path.join(dir, 'maps', 'labels.txt'), 'utf8').split(/\r?\n/)
    .map(l => /^=([^,]+),(\d+),(\d+),(\d)/.exec(l)).filter(Boolean).filter(m => m[4] === '1').map(m => [m[1], +m[2], +m[3]]);

console.assert(spawns.some(s => s[0] === 'Rat' && s[1] === 1), 'expected level 1 rats');
const afkFor = n => afkRows[spawns.find(s => s[0] === n)[5]];
console.assert(/nochase/.test(afkFor('Imp')[2]) && /drops/.test(afkFor('Imp')[2]), 'imps should be marked no-chase + drops fight', afkFor('Imp'));
console.assert(afkFor('Rat')[0] === 18 && afkFor('Duck')[0] === 41 && /flee1/.test(afkFor('Duck')[2]), 'rat reach 18, duck 41 + flees', afkFor('Rat'), afkFor('Duck'));
console.assert(fish.some(f => f[0] === 'Lure/Bait'), 'expected fly fishing spots');
console.assert(['Willow', 'Copper', 'Coal'].every(n => res.some(r => resTypes[r[0]][1] === n)), 'expected willows, copper and coal');
const out = process.argv[4] || path.join(__dirname, '..', 'spawn-map', 'data.js');
fs.writeFileSync(out, `// Made by app/tools/extract-spawns.js from github.com/LostCityRS/Content (MIT). Do not edit by hand.\nconst SPAWNS=${JSON.stringify({ layers, labels, spawns, afk: afkRows, fish, resTypes, res })};\n`);
console.log(spawns.length, 'spawns,', new Set(spawns.map(s => s[0] + s[1])).size, 'kinds ->', out);
