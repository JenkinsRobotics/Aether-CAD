/** The window stays on this app (2026-12-01): its local runtime, or an Aether Studio server it was connected to
 *  from Settings › Aether Studio server. Connecting opens this app on the server (an https address, or http on this
 *  computer, at /cad/); that server's own pages, sign-in included, may then load. Anything else is refused. */
function navigationGuard(localOrigin) {
  const servers = new Set();
  const allowed = (url) => {
    if (url === 'about:blank') return true;
    let target; try { target = new URL(url); } catch { return false; }
    if (target.origin === localOrigin() || servers.has(target.origin)) return true;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if ((target.protocol === 'https:' || (target.protocol === 'http:' && loopback)) && target.pathname.startsWith('/cad/')) { servers.add(target.origin); return true; }
    return false;
  };
  allowed.servers = servers;
  return allowed;
}
module.exports = { navigationGuard };
