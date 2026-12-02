/** The Aether Studio server the desktop app works with (Jonathan, 2026-12-01): the desktop app and the web page are
 *  the same application, so when it is connected the window shows the server's copy of CAD — the same sidebar,
 *  Drive files and sign-in as a browser — and otherwise this computer's copy. It reopens where it was last. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DEFAULT_SERVER = 'https://aetherstudio.local:8780';

function savedPath(userData) { return path.join(userData, 'studio-server.json'); }
/** { origin, connected }: the server last connected to, and whether the window was on it when it closed. */
function readSaved(userData) {
  try { const value = JSON.parse(fs.readFileSync(savedPath(userData), 'utf8')); return typeof value.origin === 'string' ? value : null; } catch { return null; }
}
function writeSaved(userData, value) {
  try { fs.writeFileSync(savedPath(userData), JSON.stringify(value)); } catch { /* kept for this run only */ }
}

/** The address in `dscacheutil` output, or ''. */
function parseAddress(output) { return (String(output).match(/ip_address: (\d+\.\d+\.\d+\.\d+)/) || [])[1] || ''; }

/** Chromium inside the app does not resolve Bonjour (.local) names on macOS; the system resolver does. The rule maps
 *  each server name to its address so the page and the window reach it, with its certificate checked as usual. */
function localNameRules(origins) {
  if (process.platform !== 'darwin') return '';
  const rules = [];
  for (const origin of new Set(origins)) {
    let host; try { host = new URL(origin).hostname; } catch { continue; }
    if (!host.endsWith('.local')) continue;
    try { const ip = parseAddress(execFileSync('/usr/bin/dscacheutil', ['-q', 'host', '-a', 'name', host], { timeout: 2000 })); if (ip) rules.push(`MAP ${host} ${ip}`); }
    catch { /* not on this network now */ }
  }
  return rules.join(',');
}

module.exports = { DEFAULT_SERVER, readSaved, writeSaved, parseAddress, localNameRules };
