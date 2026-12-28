// The main idea: say what a page must tell people, then check that the words are really there.

const plain = (text) => String(text)
  .normalize('NFKC').toLowerCase()
  .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―−]/g, '-')
  .replace(/\s+/g, ' ').trim();

const WORD = /[\p{L}\p{N}]/u, DIGIT = /\p{N}/u;

// "$18" must not match "$180", "$18.50" or "$1,18". "30 days" must not match "130 days".
function wholeWords(text, start, end) {
  const before = text[start - 1] ?? '', after = text[end] ?? '';
  if (WORD.test(text[start]) && WORD.test(before)) return false;
  if (WORD.test(text[end - 1]) && WORD.test(after)) return false;
  if (DIGIT.test(text[start]) && /[.,]/.test(before) && DIGIT.test(text[start - 2] ?? '')) return false;
  if (DIGIT.test(text[end - 1]) && /[.,]/.test(after) && DIGIT.test(text[end + 1] ?? '')) return false;
  return true;
}

/** Finds a phrase in some text. Returns the words around it, or null. Case, curly quotes and dash styles don't matter. */
export function find(text, phrase) {
  const haystack = plain(text), needle = plain(phrase);
  if (!needle) return null;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    if (!wholeWords(haystack, at, at + needle.length)) continue;
    const from = Math.max(0, at - 40), to = at + needle.length + 40;
    return `${from ? '…' : ''}${haystack.slice(from, to).trim()}${to < haystack.length ? '…' : ''}`;
  }
  return null;
}

/** Checks one fact against a page read by readHtml(). */
export function checkFact(fact, page, html = '') {
  const missing = [], outdated = [], seen = [];
  const description = page.metas.filter((m) => /^(?:og:)?description$/i.test(m.name ?? m.property ?? '')).map((m) => m.content ?? '');

  for (const phrase of fact.must_say) {
    const found = find(page.text, phrase);
    if (found) { seen.push(found); continue; }
    // Say why, when we can. This is the usual reason a person sees a fact and an AI tool doesn't.
    const inCode = [...page.jsonLd, ...description, html].some((part) => find(part, phrase));
    missing.push({ phrase, why: inCode ? 'in the code, but not in the text a simple reader gets' : 'not on the page' });
  }
  for (const phrase of fact.must_not_say) {
    const places = { 'the page text': [page.text], 'the page title': [page.title], 'the page description': description, 'the structured data': page.jsonLd };
    const where = Object.keys(places).find((name) => places[name].some((part) => find(part, phrase)));
    if (where) outdated.push({ phrase, where });
  }
  return { question: fact.question, ok: !missing.length && !outdated.length, missing, outdated, seen };
}

const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

/** Reads a facts file and explains any mistake in it. */
export function readFacts(json) {
  const fail = (message) => { throw new TypeError(`Facts file: ${message}`); };
  if (!json || typeof json !== 'object' || !Array.isArray(json.pages) || !json.pages.length) fail('it needs a "pages" list');
  if (json.pages.length > 100) fail('use 100 pages or fewer');

  return json.pages.map((page, i) => {
    const where = `page ${i + 1}`;
    if (typeof page?.url !== 'string') fail(`${where} needs a "url"`);
    if (!Array.isArray(page.facts) || !page.facts.length) fail(`${where} needs a "facts" list`);
    return {
      url: page.url,
      facts: page.facts.map((fact, j) => {
        const name = `${where}, fact ${j + 1}`;
        const unknown = Object.keys(fact ?? {}).find((key) => !['question', 'must_say', 'must_not_say'].includes(key));
        if (unknown) fail(`${name} has "${unknown}", which isn't a setting. Use question, must_say or must_not_say`);
        const says = list(fact?.must_say), not = list(fact?.must_not_say);
        if (!says.length && !not.length) fail(`${name} needs "must_say" or "must_not_say"`);
        if ([...says, ...not].some((p) => typeof p !== 'string' || !p.trim())) fail(`${name} has an empty phrase`);
        return { question: String(fact.question ?? says[0] ?? `Never says ${not[0]}`), must_say: says, must_not_say: not };
      }),
    };
  });
}
