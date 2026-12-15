// Reads a LostCityRS/Content checkout (github.com/LostCityRS/Content, MIT).
// Config files are blocks of "[id]" followed by "key=value" lines; param= and data= repeat.
const fs = require('fs');
const path = require('path');

function load(dir) {
    const root = path.join(dir || '', 'scripts');
    if (!fs.existsSync(root)) { console.error('Give the path of a LostCityRS/Content checkout.'); process.exit(1); }
    const blocks = new Map(); // 'ext:id' -> { id, ext, file, kv: [[key, value]], comments } (a struct and an obj may share an id)
    const scripts = [];       // { file, text } for every .rs2
    function walk(d) {
        for (const f of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, f.name);
            const rel = path.relative(root, p).replace(/\\/g, '/');
            if (f.isDirectory()) { if (!/^_(unpack|test)$/.test(rel)) walk(p); continue; }
            const ext = f.name.split('.').pop();
            if (ext === 'rs2') { scripts.push({ file: rel, text: fs.readFileSync(p, 'utf8') }); continue; }
            if (!/^(obj|dbrow|struct|loc|npc|inv|enum|flo)$/.test(ext)) continue;
            let cur = null;
            for (const raw of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
                const comment = /\/\/(.*)$/.exec(raw)?.[1]?.trim();
                const line = raw.replace(/\/\/.*$/, '').trim();
                const head = /^\[([^\]]+)\]$/.exec(line);
                if (head) { cur = { id: head[1], ext, file: rel, kv: [], comments: [] }; blocks.set(ext + ':' + head[1], cur); continue; }
                if (cur && comment) cur.comments.push(comment);
                const eq = line.indexOf('=');
                if (cur && eq > 0) cur.kv.push([line.slice(0, eq), line.slice(eq + 1)]);
            }
        }
    }
    // _unpack/<rev> holds config dumps per game revision; some items and NPCs exist only there (not every dump has
    // every file type). Read them oldest first, then the hand-written configs, so the newest definition wins.
    const unpack = path.join(root, '_unpack');
    if (fs.existsSync(unpack)) fs.readdirSync(unpack).filter(n => /^\d+$/.test(n)).sort((a, b) => a - b).forEach(n => walk(path.join(unpack, n)));
    walk(root);

    const get = (b, key) => b?.kv.find(([k]) => k === key)?.[1];
    const all = (b, key) => (b?.kv || []).filter(([k]) => k === key).map(([, v]) => v);
    const param = (b, name) => all(b, 'param').map(v => v.split(',')).find(([k]) => k === name)?.slice(1).join(',');
    const data = (b, name) => all(b, 'data').map(v => v.split(',')).find(([k]) => k === name)?.slice(1);
    const obj = (id) => blocks.get('obj:' + id);
    const objName = (id) => id ? get(obj(id), 'name') || id.replace(/_/g, ' ') : '';
    const ofExt = (ext) => [...blocks.values()].filter(b => b.ext === ext);
    const inFile = (re) => [...blocks.values()].filter(b => re.test(b.file)).map(b => [b.id, b]);
    return { blocks, scripts, get, all, param, data, obj, objName, ofExt, inFile };
}

module.exports = { load };
