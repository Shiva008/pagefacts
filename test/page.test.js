import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, testPage } from '../src/page.js';
import { isAllowed } from '../src/robots.js';
import { markdown, terminal } from '../src/report.js';

const url = new URL('https://a.com/');
const state = (html, id, more = {}) => inspect({ html, url, ...more }).findings.find((f) => f.id === id)?.state;

const GOOD = `<html><head><title>Dog grooming in Leeds</title><meta name="description" content="Prices and times"><link rel="canonical" href="https://a.com/">
<script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><h1>Dog grooming</h1><nav><a href="/services">Services</a> <a href="/contact">Contact</a></nav>
<p>A full groom is £45. ${'We wash, dry and trim. '.repeat(30)}</p><form><label for="e">Email</label><input id="e" type="email"><button>Send</button></form></body></html>`;

test('a clear page has nothing to fix', () => {
  const { findings } = inspect({ html: GOOD, url, sitemap: '/sitemap.xml' });
  assert.deepEqual(findings.filter((f) => f.state !== 'ok'), []);
});

test('common problems are found', () => {
  assert.equal(state('<meta name="robots" content="noindex">', 'noindex'), 'fix');
  assert.equal(state('<p>x</p>', 'noindex', { headers: { 'x-robots-tag': 'noindex' } }), 'fix');
  assert.equal(state('<div id="root"></div><script src="app.js"></script>', 'text'), 'fix');
  assert.equal(state('<input name="email" placeholder="Email">', 'labels'), 'fix');
  assert.equal(state('<label>Email <input name="email"></label>', 'labels'), 'ok');
  assert.equal(state('<button><svg></svg></button>', 'buttons'), 'fix');
  assert.equal(state('<button><svg aria-label="Menu"></svg></button>', 'buttons'), undefined);
  assert.equal(state('<script type="application/ld+json">{oops</script>', 'structured-data'), 'fix');
  assert.equal(state('<h1>One</h1><h1>Two</h1>', 'heading'), 'look');
});

test('robots.txt rules follow the standard', () => {
  assert.equal(isAllowed('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /', 'Googlebot', '/a'), true);
  assert.equal(isAllowed('User-agent: *\nDisallow: /a/\nAllow: /a/b', 'x', '/a/b'), true);
  assert.equal(isAllowed('User-agent: *\nDisallow: /*.pdf$', 'x', '/a.pdf'), false);
  assert.equal(isAllowed('User-agent: *\nDisallow: /*.pdf$', 'x', '/a.pdf?b'), true);
  assert.equal(isAllowed('User-agent: *\nDisallow:', 'x', '/a'), true);
});

test('hostile pages can’t slow it down', () => {
  for (const piece of ['<a ', '<', '1,', '<label for=a>', '<h1>x', '<button>', '<!--', '&#1;', '<svg><title>', '$1']) {
    const start = performance.now();
    inspect({ html: piece.repeat(700_000 / piece.length), url });
    assert.ok(performance.now() - start < 3000, piece);
  }
});

test('page text can’t change a report', () => {
  const evil = '\x1b[31mred [link](https://evil.test) @someone `code` | cell \n::error::hi';
  const result = { url: 'https://a.com/', title: evil, facts: [], ...inspect({ html: `<title>${evil}</title><h1>${evil}</h1><h1>b</h1>`, url }) };
  assert.ok(!terminal([result], { all: true }).includes('\x1b'));
  assert.ok(terminal([result], { all: true }).split('\n').every((line) => !line.trimStart().startsWith('::')));
  const row = markdown([result]).split('\n').find((line) => line.includes('main headings'));
  assert.equal(row.split('|').length, 6);
  assert.match(row, /`[^`]*@someone[^`]*`/);
});

const site = (page) => async (address) => {
  const path = new URL(address).pathname;
  if (path === '/robots.txt') return { status: 200, headers: { 'content-type': 'text/plain' }, text: 'Sitemap: https://a.com/s.xml' };
  if (path === '/sitemap.xml') return { status: 404, headers: {}, text: '' };
  return { status: 200, headers: { 'content-type': 'text/html' }, text: GOOD, ...page };
};

test('a whole page test gives facts and findings', async () => {
  const facts = [{ question: 'What does a groom cost?', must_say: ['£45'], must_not_say: ['£40'] }];
  const result = await testPage('a.com', { send: site(), facts });
  assert.equal(result.facts[0].ok, true);
  assert.equal(result.findings.find((f) => f.id === 'sitemap').seen, 'Named in robots.txt');
});

test('pages that can’t be tested say so instead of failing the facts', async () => {
  for (const [page, code] of [[{ status: 403 }, 'REFUSED'], [{ text: '<title>Just a moment...</title>' }, 'REFUSED'], [{ status: 404 }, 'NO_PAGE'], [{ headers: { 'content-type': 'application/pdf' } }, 'NO_PAGE']]) {
    await assert.rejects(testPage('a.com', { send: site(page) }), { code });
  }
});
