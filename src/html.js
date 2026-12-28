// Reads HTML the way a simple crawler does: once, from start to end, without running scripts.
// It never goes back over the text, so broken or hostile markup can't make it slow.

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', pound: '£', euro: '€', yen: '¥', cent: '¢',
  ndash: '–', mdash: '\u2014', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…',
  copy: '©', reg: '®', trade: '™', middot: '·', bull: '•',
};

function decode(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (all, decimal, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    const valid = code > 31 && code < 0x110000 && !(code > 0xd7ff && code < 0xe000);
    return valid ? String.fromCodePoint(code) : ' ';
  });
}

/** Plain text: no tags, no control or invisible characters, single spaces. */
export function clean(text) {
  return decode(text.replace(/<[^>]*>/g, ' ')).replace(/[\p{Cc}\p{Cf}]/gu, (c) => (/\s/.test(c) ? ' ' : '')).replace(/\s+/g, ' ').trim();
}

/** Text from a stranger's page, made safe to print: short, on one line, with nothing a terminal would act on. */
export function quote(text, max = 110) {
  const safe = clean(String(text ?? '')).replace(/[<>`]/g, '');
  return safe.length > max ? `${safe.slice(0, max - 1)}…` : safe;
}

function attributes(source) {
  const found = {};
  for (const m of source.matchAll(/([a-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gi)) {
    found[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return found;
}

// What's inside these is not page text.
const RAW = new Set(['script', 'style', 'noscript', 'template', 'svg', 'title', 'textarea', 'iframe']);
const WITH_ATTRIBUTES = new Set(['meta', 'link', 'input', 'select', 'textarea', 'label', 'a', 'button', 'h1', 'img', 'svg', 'script', 'form']);
// These separate words. "<li>One</li><li>Two</li>" is two words, "<b>O</b>ne" is one.
const BLOCK = new Set('p div li h1 h2 h3 h4 h5 h6 td th tr br hr section article header footer main nav aside ul ol dl dt dd table option label button a summary details'.split(' '));
const TAG_NAME = /[a-z0-9-]{0,30}/iy;
const NOT_TYPED = /^(?:hidden|submit|button|image|reset)$/i;

export function readHtml(html) {
  const page = { title: '', text: '', metas: [], canonicals: [], h1: [], links: [], buttons: [], fields: [], labelFor: new Set(), jsonLd: [], scripts: 0, forms: 0 };
  const text = [], open = { a: null, button: null, h1: null, label: null };
  const put = (words) => {
    text.push(words);
    for (const name in open) if (open[name]) open[name].parts.push(words);
  };

  let i = 0, inHead = false;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { put(html.slice(i)); break; }
    if (lt > i && !inHead) put(html.slice(i, lt));

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }

    let at = lt + 1;
    const closing = html[at] === '/';
    if (closing) at++;
    TAG_NAME.lastIndex = at;
    const name = TAG_NAME.exec(html)[0].toLowerCase();
    at += name.length;
    if (!name && html[at] !== '!' && html[at] !== '?') { // a "<" in ordinary text
      if (!inHead) put('&lt;');
      i = lt + 1;
      continue;
    }

    // Find the ">" that ends the tag, ignoring any inside quotes.
    let end = at, inQuote = 0;
    const stop = Math.min(html.length, at + 6000);
    for (; end < stop; end++) {
      const c = html.charCodeAt(end);
      if (inQuote) { if (c === inQuote) inQuote = 0; } else if (c === 34 || c === 39) inQuote = c; else if (c === 62) break;
    }
    i = end + 1;

    if (name === 'head') { inHead = !closing; continue; }
    if (name === 'body') inHead = false;
    if (BLOCK.has(name)) put(' ');

    if (closing) {
      const item = Object.hasOwn(open, name) && open[name];
      if (item) {
        open[name] = null;
        const words = clean(item.parts.join(''));
        if (name === 'a' && page.links.length < 3000) page.links.push({ text: words, attrs: item.attrs });
        if (name === 'button' && page.buttons.length < 3000) page.buttons.push({ text: words, attrs: item.attrs });
        if (name === 'h1' && words) page.h1.push(words);
      }
      continue;
    }

    const attrs = WITH_ATTRIBUTES.has(name) ? attributes(html.slice(at, end)) : {};
    if (name === 'meta') page.metas.push(attrs);
    else if (name === 'link' && /(?:^|\s)canonical(?:\s|$)/i.test(attrs.rel ?? '')) page.canonicals.push(attrs.href ?? '');
    else if (name === 'form') page.forms++;
    else if (name === 'img' && attrs.alt) put(` ${attrs.alt} `);
    else if (name === 'label' && attrs.for) page.labelFor.add(attrs.for);

    if (name === 'select' || name === 'textarea' || (name === 'input' && !NOT_TYPED.test(attrs.type ?? ''))) {
      page.fields.push({ attrs, insideLabel: Boolean(open.label) });
    }
    if (Object.hasOwn(open, name)) open[name] = { attrs, parts: [] };

    if (RAW.has(name) && html[end - 1] !== '/') {
      const closer = new RegExp(`</${name}`, 'gi');
      closer.lastIndex = i;
      const found = closer.exec(html), to = found ? found.index : html.length, raw = html.slice(i, to);
      i = to;
      if (name === 'script') {
        page.scripts++;
        if (/ld\+json/i.test(attrs.type ?? '')) page.jsonLd.push(raw);
      }
      if (name === 'title' && !page.title) page.title = clean(raw.slice(0, 1000));
      if (name === 'svg') { // an icon can carry the only name a link or button has
        const label = attrs['aria-label'] || raw.slice(0, 1500).match(/<title[^>]{0,200}>([^<]{1,200})</i)?.[1];
        if (label && open.button) open.button.parts.push(` ${label} `);
        if (label && open.a) open.a.parts.push(` ${label} `);
      }
    }
  }

  page.text = clean(text.join(''));
  return page;
}
