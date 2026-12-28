// Turns results into text. Words from a tested page always go through quote() first.
import { quote } from './html.js';

const count = (items, state) => items.filter((f) => f.state === state).length;
const reasons = (fact) => [
  ...fact.missing.map((m) => ({ phrase: m.phrase, text: `missing: ${m.why}` })),
  ...fact.outdated.map((o) => ({ phrase: o.phrase, text: `should be gone, but it's in ${o.where}` })),
];

export function summary(results) {
  const facts = results.flatMap((r) => r.facts ?? []), findings = results.flatMap((r) => r.findings ?? []), failed = results.filter((r) => r.error).length;
  const parts = [];
  if (facts.length) parts.push(`${facts.filter((f) => f.ok).length} of ${facts.length} facts right`);
  if (findings.length) parts.push(`${count(findings, 'fix')} to fix, ${count(findings, 'look')} worth a look, ${count(findings, 'ok')} fine`);
  if (failed) parts.push(`${failed} ${failed === 1 ? 'page' : 'pages'} couldn't be tested`);
  return parts.join('. ');
}

export function terminal(results, { color = false, all = false } = {}) {
  const paint = (code) => (text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const bold = paint(1), dim = paint(2), red = paint(31), green = paint(32), yellow = paint(33);
  const mark = { fix: red('FIX '), look: yellow('LOOK'), ok: green('OK  ') };
  const out = [];
  for (const r of results) {
    out.push('', bold(r.url));
    if (r.error) { out.push(`  ${red('STOP')}  ${r.error.message}`); continue; }
    if (r.title) out.push(dim(`  ${quote(r.title, 140)}`));
    if (r.facts.length) out.push('', bold('  Your facts'));
    for (const fact of r.facts) {
      out.push(`  ${fact.ok ? green('PASS') : red('FAIL')}  ${quote(fact.question, 200)}`);
      for (const { phrase, text } of reasons(fact)) out.push(`        "${quote(phrase, 200)}" ${text}`);
      if (fact.ok && fact.seen[0]) out.push(dim(`        ${quote(fact.seen[0], 200)}`));
    }
    const shown = r.findings.filter((f) => all || f.state !== 'ok');
    if (shown.length) out.push('', bold('  What a simple reader gets'));
    for (const f of shown) {
      out.push(`  ${mark[f.state]}  ${f.title}`, dim(`        Seen: ${f.seen}`));
      if (f.fix && f.state !== 'ok') out.push(`        ${f.fix}`);
    }
  }
  out.push('', bold(summary(results)), '');
  return out.join('\n');
}

// GitHub turns @names and links in Markdown into real ones, so page text always sits in a code span.
const code = (text) => `\`${quote(text, 200).replace(/\|/g, '/') || ' '}\``;

export function markdown(results) {
  const out = ['## pagefacts', '', `**${summary(results)}**`];
  for (const r of results) {
    out.push('', `### ${code(r.url)}`);
    if (r.error) { out.push('', `Not tested. ${r.error.message}.`); continue; }
    if (r.facts.length) {
      out.push('', '| | Question | What we found |', '|---|---|---|');
      for (const f of r.facts) out.push(`| ${f.ok ? 'Pass' : '**Fail**'} | ${code(f.question)} | ${f.ok ? (f.seen[0] ? code(f.seen[0]) : 'Nothing that should be gone') : reasons(f).map((x) => `${code(x.phrase)} ${x.text}`).join('<br>')} |`);
    }
    const open = r.findings.filter((f) => f.state !== 'ok');
    if (open.length) {
      out.push('', '| | Finding | Seen | What to do |', '|---|---|---|---|');
      for (const f of open) out.push(`| ${f.state === 'fix' ? '**Fix**' : 'Look'} | ${f.title} | ${code(f.seen)} | ${f.fix ?? ''} |`);
    }
  }
  out.push('', 'Tested with [pagefacts](https://github.com/decydenhq/pagefacts).');
  return `${out.join('\n')}\n`;
}
