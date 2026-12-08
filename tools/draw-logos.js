// Draws the Sit Kit logo ideas as SVG files in app/build/logo/: `node tools/draw-logos.js`.
// Own pixel letters in the style of the yellow overhead chat text (yellow, 1-pixel black shadow). No game art is used.
const fs = require('node:fs');
const path = require('node:path');

const GLYPHS = {
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    ' ': ['..', '..', '..', '..', '..', '..', '..'],
};
const SKULL = ['.#####.', '#######', '#..#..#', '#..#..#', '###.###', '.#####.', '.#.#.#.'];

// Pixel rows -> one path of p-sized squares at (x, y).
const pixels = (rows, x, y, p) => rows.flatMap((r, j) => [...r].map((c, i) => c === '#' ? `M${x + i * p} ${y + j * p}h${p}v${p}h-${p}z` : '')).join('');
const textWidth = (s, p) => [...s].reduce((w, ch) => w + (GLYPHS[ch][0].length + 1) * p, -p);
function pixelText(s, cx, y, p, color = '#ffff00') {
    let x = cx - textWidth(s, p) / 2, d = '';
    for (const ch of s) { d += pixels(GLYPHS[ch], x, y, p); x += (GLYPHS[ch][0].length + 1) * p; }
    const shadow = Math.max(1, Math.round(p / 3)); // the overhead text's black drop shadow
    return `<path d="${d}" fill="#000" transform="translate(${shadow} ${shadow})"/><path d="${d}" fill="${color}"/>`;
}
const BG = (fill) => `<rect width="256" height="256" rx="40" fill="${fill}"/>`;
// Red ground from height y down, with a lighter red edge (the wilderness ditch look). y must be under 216.
const redGround = (y, fill = '#4a1f19', edge = '#7a2c20') => `<path d="M0 ${y}H256V216a40 40 0 0 1-40 40H40a40 40 0 0 1-40-40z" fill="${fill}"/><rect y="${y}" width="256" height="6" fill="${edge}"/>`;
const skull = (p, y) => { const d = pixels(SKULL, 128 - 3.5 * p, y, p), sh = Math.round(p / 3); return `<path d="${d}" fill="#000" transform="translate(${sh} ${sh})"/><path d="${d}" fill="#f2f2f2"/>`; };
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">${body}</svg>
`;
const GREY = '#4a463f';

const LOGOS = {
    // Skull + text on plain wilderness grey.
    'b1-plain': svg(BG(GREY) + skull(14, 34) + pixelText('SIT KIT', 128, 172, 6)),
    // Grey sky, red ground under the text.
    'b2-red-ground': svg(BG(GREY) + redGround(158) + skull(14, 30) + pixelText('SIT KIT', 128, 186, 6)),
    // All dark red.
    'b3-all-red': svg(BG('#4a1f19') + skull(14, 34) + pixelText('SIT KIT', 128, 172, 6)),
    // Bigger skull, text on a thin red strip at the bottom.
    'b4-big-skull': svg(BG(GREY) + redGround(184) + skull(18, 22) + pixelText('SIT KIT', 128, 202, 5)),
};

const out = path.join(__dirname, '..', 'build', 'logo');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const [name, s] of Object.entries(LOGOS)) fs.writeFileSync(path.join(out, `${name}.svg`), s);
console.log('wrote', Object.keys(LOGOS).map(n => `build/logo/${n}.svg`).join(', '));
