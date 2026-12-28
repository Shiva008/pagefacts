#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { testPage } from './page.js';
import { readFacts } from './facts.js';
import { PageError } from './fetch.js';
import { markdown, terminal } from './report.js';

const DEFAULT_FILE = 'pagefacts.json';
const HELP = `
pagefacts: unit tests for the facts on your website

  pagefacts yourshop.com/returns                        what a simple reader gets
  pagefacts yourshop.com/returns --say "30 days"        fail if the page doesn't say it
  pagefacts yourshop.com/pricing --never '$49'          fail if an old fact is still there
  pagefacts                                             test everything in ${DEFAULT_FILE}

Options
  --say <words>       words the page must contain. Repeat it for more
  --never <words>     words the page must not contain. Repeat it for more
  --config <file>     a facts file with another name
  --strict            also fail when a page has something to fix
  --all               show the checks that passed too
  --json              print the result as JSON
  --markdown          print the result as Markdown
  --summary <file>    also add the Markdown result to this file
  --version, --help

Put prices in single quotes, or double quotes in the Windows Command Prompt.
Exit codes: 0 all good, 1 a test failed, 2 a page couldn't be tested
`;

async function main() {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      say: { type: 'string', multiple: true, default: [] }, never: { type: 'string', multiple: true, default: [] },
      config: { type: 'string' }, summary: { type: 'string' },
      strict: { type: 'boolean' }, all: { type: 'boolean' }, json: { type: 'boolean' }, markdown: { type: 'boolean' },
      version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (opt.version) return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);

  const words = opt.say.length || opt.never.length;
  const file = opt.config ?? (!positionals.length && existsSync(DEFAULT_FILE) ? DEFAULT_FILE : undefined);
  if (opt.help || (!file && !positionals.length)) {
    console.log(HELP);
    if (!opt.help) process.exitCode = 2;
    return;
  }
  if (file && (positionals.length || words)) throw new TypeError('Use a facts file, or a page address with --say and --never. Not both');

  let pages;
  if (file) {
    let json;
    try { json = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new TypeError(`Couldn't read ${file}: ${e.message}`); }
    pages = readFacts(json);
  } else {
    const facts = [...opt.say.map((w) => ({ question: `Says "${w}"`, must_say: w })), ...opt.never.map((w) => ({ question: `Never says "${w}"`, must_not_say: w }))];
    pages = positionals.map((url) => (words ? readFacts({ pages: [{ url, facts }] })[0] : { url, facts: [] }));
  }

  const results = [];
  for (const { url, facts } of pages) { // one at a time, to be gentle with the website
    try { results.push(await testPage(url, { facts })); } catch (e) {
      if (!(e instanceof PageError)) throw e;
      results.push({ url, error: { code: e.code, message: e.message } });
    }
  }

  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  if (opt.json) console.log(JSON.stringify(results, null, 2));
  else if (opt.markdown) console.log(markdown(results));
  else console.log(terminal(results, { color, all: opt.all }));
  if (opt.summary) appendFileSync(opt.summary, markdown(results));

  const wrong = results.some((r) => r.facts?.some((f) => !f.ok) || (opt.strict && r.findings?.some((f) => f.state === 'fix')));
  process.exitCode = wrong ? 1 : results.some((r) => r.error) ? 2 : 0;
}

main().catch((e) => {
  const expected = e instanceof TypeError || e.code?.startsWith?.('ERR_PARSE_ARGS');
  console.error(expected ? `pagefacts: ${e.message}` : e);
  process.exitCode = 2;
});
