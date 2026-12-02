const test = require('node:test');
const assert = require('node:assert');
const { navigationGuard } = require('./navigation.cjs');

test('the window stays on the local runtime or a Studio server it connected to', () => {
  const allowed = navigationGuard(() => 'http://127.0.0.1:5555');
  assert.ok(allowed('http://127.0.0.1:5555/cad/'));
  assert.ok(!allowed('https://evil.example/'));                       // not a connection
  assert.ok(!allowed('http://evil.example/cad/'));                    // plain http only on this computer
  assert.ok(!allowed('javascript:alert(1)'));
  assert.ok(allowed('https://aetherstudio.local:8780/cad/?local=x')); // connecting opens CAD on the server
  assert.ok(allowed('https://aetherstudio.local:8780/'));             // then its own pages (sign-in)
  assert.ok(allowed('http://localhost:8780/cad/'));
});

test('the Mac resolver output gives the server address', () => {
  const { parseAddress } = require('./studio-server.cjs');
  assert.equal(parseAddress('name: aetherstudio.local\nip_address: 10.25.0.243\n'), '10.25.0.243');
  assert.equal(parseAddress(''), '');
});
