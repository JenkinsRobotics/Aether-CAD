// The local runtime for the macOS app (desktop/mac): the same loopback server the Electron shell starts, run by
// Node. Prints its origin, and stops when the app that started it closes its stdin.
const { startServer } = require('./server.cjs');

const [root, service, port] = process.argv.slice(2);
startServer({ root, service, node: process.execPath, port: Number(port) || 0 }).then(runtime => {
  process.stdout.write(runtime.origin + '\n');
  process.stdin.on('end', () => { runtime.close(); process.exit(0); });
  process.stdin.resume();
}, error => { process.stderr.write(error.message + '\n'); process.exit(1); });
