import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFact, find, readFacts } from '../src/facts.js';
import { readHtml } from '../src/html.js';

const check = (html, must_say = [], must_not_say = []) => checkFact({ question: 'q', must_say, must_not_say }, readHtml(html), html);

test('numbers must match whole', () => {
  for (const text of ['It costs $180', 'It costs $18.50', 'Only $18,000', 'US118']) assert.equal(find(text, '$18'), null, text);
  for (const text of ['It costs $18.', 'It costs $18, plus tax', '($18)', '$18/month']) assert.ok(find(text, '$18'), text);
  assert.equal(find('Refunds within 130 days', '30 days'), null);
  assert.equal(find('1,200 seats', '200 seats'), null);
});

test('a later whole match is found after a partial one', () => assert.ok(find('$180 a year or $18 a month', '$18')));

test('case, curly quotes, dashes and spacing don’t matter', () => {
  assert.ok(find('We’re OPEN 9–5', "we're open 9-5"));
  assert.ok(find('30\u00a0days', '30 days'));
});

test('words split by tags still read as one sentence', () => {
  assert.ok(check('<p>Free <b>returns</b> for <a href="/r">30 days</a></p>', ['free returns for 30 days']).ok);
  assert.ok(!check('<li>30</li><li>days</li>', ['30days']).ok);
});

test('a fact that only exists in a script fails, and says why', () => {
  const result = check('<div id="app"></div><script>window.data = {"returns":"Free returns for 30 days"}</script>', ['30 days']);
  assert.equal(result.ok, false);
  assert.match(result.missing[0].why, /in the code/);
  assert.match(check('<p>Hello</p>', ['30 days']).missing[0].why, /not on the page/);
});

test('an old fact is caught in the text, title, description and structured data', () => {
  for (const [html, where] of [
    ['<p>Now $49</p>', 'the page text'], ['<title>From $49</title>', 'the page title'], ['<meta name="description" content="From $49">', 'the page description'],
    ['<script type="application/ld+json">{"offers":{"price":"$49"}}</script>', 'the structured data'],
  ]) assert.equal(check(html, [], ['$49']).outdated[0].where, where);
  assert.ok(check('<p>Now $59</p>', [], ['$49']).ok);
});

test('mistakes in a facts file are explained', () => {
  const file = (fact) => ({ pages: [{ url: 'a.com', facts: [fact] }] });
  assert.throws(() => readFacts({}), /"pages" list/);
  assert.throws(() => readFacts({ pages: [{ facts: [] }] }), /needs a "url"/);
  assert.throws(() => readFacts(file({ question: 'x' })), /must_say/);
  assert.throws(() => readFacts(file({ mustSay: 'x' })), /isn't a setting/);
  assert.throws(() => readFacts(file({ must_say: ' ' })), /empty phrase/);
  assert.deepEqual(readFacts(file({ must_say: '30 days' }))[0].facts[0], { question: '30 days', must_say: ['30 days'], must_not_say: [] });
});

test('every example file is valid', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const folder = new URL('../examples/', import.meta.url), files = readdirSync(folder).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 5);
  for (const file of files) assert.ok(readFacts(JSON.parse(readFileSync(new URL(file, folder), 'utf8'))).length, file);
});
