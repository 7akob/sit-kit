// Discord status ("Playing 2004scape, World 3") through the Discord app's local IPC pipe (Rich Presence).
// Needs an Application ID from discord.com/developers (the app's name is what Discord shows after "Playing").
// Frames: int32 op, int32 length, JSON (little endian). op 0 = handshake, op 1 = command, op 2 = close.
const net = require('net');
const crypto = require('crypto');

const pipePath = (n) => process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${n}` : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp'}/discord-ipc-${n}`;

function frame(op, data) {
    const json = Buffer.from(JSON.stringify(data));
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(json.length, 4);
    return Buffer.concat([head, json]);
}

function connectTo(n) {
    return new Promise((resolve, reject) => {
        const s = net.createConnection(pipePath(n), () => resolve(s));
        s.once('error', reject);
    });
}

let sock = null, appId = null;

async function connect(id) {
    if (sock && appId === id) return sock;
    close();
    for (let n = 0; n < 10; n++) {
        try { sock = await connectTo(n); break; } catch { /* try the next pipe */ }
    }
    if (!sock) throw new Error('Discord is not running.');
    appId = id;
    sock.on('error', () => { sock = null; });
    sock.on('close', () => { sock = null; });
    sock.on('data', () => {}); // answers (READY, errors) are not needed
    sock.write(frame(0, { v: 1, client_id: id }));
    return sock;
}

// activity: { details, state, startedAt } or null to clear.
async function setActivity(id, activity) {
    if (!/^\d{15,21}$/.test(id || '')) throw new Error('Paste the Application ID (a long number) first.');
    const s = await connect(id);
    s.write(frame(1, {
        cmd: 'SET_ACTIVITY', nonce: crypto.randomUUID(),
        args: { pid: process.pid, activity: activity ? { details: activity.details, state: activity.state, timestamps: { start: activity.startedAt } } : null },
    }));
}

function close() {
    if (!sock) return;
    try { sock.write(frame(2, {})); sock.end(); } catch { /* already gone */ }
    sock = null;
}

module.exports = { setActivity, close, frame };
