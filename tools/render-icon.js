// Renders a logo SVG from build/logo/ to a 512 px PNG in build/ (default: b4-big-skull.svg, decided 2026-12-08 by Jakob, -> icon.png).
// electron-builder makes the Windows .ico from it. Run: `npx electron tools/render-icon.js [logo name] [png name]`.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SIZE = 512;
const [name = 'b4-big-skull', outName = 'icon'] = process.argv.slice(2).filter(a => !a.startsWith('-') && !a.endsWith('.js') && a !== '.');
const svg = fs.readFileSync(path.join(__dirname, '..', 'build', 'logo', name + '.svg'), 'utf8');
app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
    const html = `<body style="margin:0;background:transparent"><img width="${SIZE}" height="${SIZE}" style="display:block;image-rendering:pixelated" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;
    await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    await new Promise(r => setTimeout(r, 500));
    const img = (await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE })).resize({ width: SIZE, height: SIZE });
    fs.writeFileSync(path.join(__dirname, '..', 'build', outName + '.png'), img.toPNG());
    console.log(`wrote build/${outName}.png`, img.getSize());
    app.quit();
});
