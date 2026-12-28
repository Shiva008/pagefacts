import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { isPrivateIp, open, publicUrl, readBody } from '../src/fetch.js';

const refuses = (fn, code) => assert.rejects(fn, (e) => e.code === code);

test('ordinary addresses are accepted and moved to https', () => {
  assert.equal(publicUrl('yourshop.com').href, 'https://yourshop.com/');
  assert.equal(publicUrl('http://yourshop.com/a?b=1#c').href, 'https://yourshop.com/a?b=1');
});

test('anything that could reach a private machine is refused', () => {
  for (const bad of ['', 'http://127.0.0.1', 'localhost', 'https://[::1]/', '2130706433', '0x7f.1', '0177.0.0.1', 'a.internal', 'a.com:8080',
    'file:///etc/passwd', 'user:pw@a.com', '169.254.169.254', 'metadata.google.internal', 'javascript:alert(1)', 'ftp://a.com', 'http://①②⑦.⓪.⓪.①', 'localhost.', 'x'.repeat(3000)]) {
    assert.throws(() => publicUrl(bad), { code: 'BAD_ADDRESS' }, bad);
  }
});

test('private, reserved and unknown IP addresses count as private', () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '255.255.255.255',
    '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:a00:1::', '2001:db8::1', 'not an ip']) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ['104.21.5.5', '8.8.8.8', '2606:4700::1']) assert.ok(!isPrivateIp(ip), ip);
});

test('a public name that points at a private machine is stopped while connecting', async () => {
  const resolve = (host, options, done) => done(null, [{ address: '169.254.169.254', family: 4 }]);
  await refuses(open('rebind.decyden.com', { resolve }), 'BAD_ADDRESS');
});

test('one private answer among public ones is enough to stop', async () => {
  const resolve = (host, options, done) => done(null, [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }]);
  await refuses(open('mixed.decyden.com', { resolve }), 'BAD_ADDRESS');
});

test('redirects are checked, counted and limited', async () => {
  const to = (location) => { const seen = []; return { seen, send: async (url) => { seen.push(url.href); return { status: 302, headers: { location }, text: '' }; } }; };
  const inside = to('http://169.254.169.254/latest'), loop = to('https://a.com/again');
  await refuses(open('a.com', inside), 'BAD_ADDRESS');
  assert.equal(inside.seen.length, 1);
  await refuses(open('a.com', loop), 'BAD_ADDRESS');
  assert.equal(loop.seen.length, 5);
});

const response = (body, headers = {}) => Object.assign(new PassThrough().end(body), { headers });

test('compressed pages are read, and a compression bomb stops at the limit', async () => {
  assert.equal((await readBody(response(gzipSync('hello'), { 'content-encoding': 'gzip' }), 1000)).text, 'hello');
  const bomb = await readBody(response(gzipSync(Buffer.alloc(20_000_000, 97)), { 'content-encoding': 'gzip' }), 1000);
  assert.equal(bomb.text.length, 1000);
  assert.equal(bomb.cut, true);
});

test('broken compression is an error, not a crash', async () => {
  await assert.rejects(readBody(response('not gzip', { 'content-encoding': 'gzip' }), 1000));
  await assert.rejects(readBody(response('x', { 'content-encoding': 'zstd' }), 1000), { code: 'UNREADABLE' });
});

test('older text encodings are read correctly', async () => {
  const res = response(Buffer.from([0xa3, 0x35]), { 'content-type': 'text/html; charset=iso-8859-1' });
  assert.equal((await readBody(res, 100)).text, '£5');
});
