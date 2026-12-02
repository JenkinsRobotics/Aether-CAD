// This computer's CAD runtime for the desktop apps (the Mac Swift app, the Windows Tauri app): the loopback server
// (server.cjs), run by Node. Prints its origin, and stops when the app that started it closes its stdin.
// Given the app's data folder (Windows), it also keeps the port there and prints, on a second line, the address the
// window opens: the Studio server's CAD when that server answers, else this computer's (2026-12-01: the desktop app
// and the web page are the same application). Run with --use-system-ca so the server's certificate is checked
// against the computer's trust store.
const fs = require('node:fs');
const path = require('node:path');
const { startServer } = require('./server.cjs');

const DEFAULT_SERVER = 'https://aetherstudio.local:8780';
const [root, service, port, data] = process.argv.slice(2);
const read = name => { try { return JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')); } catch { return {}; } };

/** The server it was last connected to (else the office server), unless the person chose Work locally there. */
async function startAddress(local) {
  const saved = read('studio-server.json');
  const server = typeof saved.origin === 'string' ? saved.origin : DEFAULT_SERVER;
  if (saved.connected === false) return local;
  try {
    const reply = await fetch(server + '/api/status', { signal: AbortSignal.timeout(3000) });
    if (reply.ok) return `${server}/cad/?local=${encodeURIComponent(local)}`;
  } catch { /* not on this network now */ }
  return local;
}

startServer({ root, service, node: process.execPath, port: Number(port) || (data ? read('runtime-port.json').port : 0) || 0 }).then(async runtime => {
  process.stdout.write(runtime.origin + '\n');
  process.stdin.on('end', () => { runtime.close(); process.exit(0); });
  process.stdin.resume();
  if (!data) return;
  // A stable origin keeps local file grants and crash recovery between launches.
  try { fs.writeFileSync(path.join(data, 'runtime-port.json'), JSON.stringify({ port: Number(new URL(runtime.origin).port) })); } catch {}
  process.stdout.write(await startAddress(runtime.origin + '/cad/') + '\n');
}, error => { process.stderr.write(error.message + '\n'); process.exit(1); });
