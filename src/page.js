// Checks one page with plain rules. No AI and no score: every finding says what was seen.
import { open, PageError } from './fetch.js';
import { readHtml, quote } from './html.js';
import { isAllowed, SEARCH_CRAWLERS } from './robots.js';
import { checkFact } from './facts.js';

const CURRENCY = 'USD|EUR|GBP|INR|AUD|CAD';
const MONEY = new RegExp(`(?:(?:US|A|CA|NZ|S|HK)?\\$|£|€|₹|¥|\\b(?:${CURRENCY}|Rs\\.?)\\s?)\\s?\\d[\\d,.]{0,14}|(?<![\\d,.])\\d[\\d,.]{0,14}\\s?(?:${CURRENCY}|dollars|euros|pounds|rupees)\\b`, 'i');
const VAGUE_PRICE = /\b(?:affordable|competitive|reasonable|great)\s+(?:prices?|pricing|rates?|fees?)\b|\bprice on request\b|\bcall for (?:a )?(?:price|quote)\b/i;
const PRICE_LINK = /\b(?:pricing|prices?|plans|fees|rates|cost)\b/i;
const OFFER_LINK = /\b(?:services?|products?|shop|store|menu|treatments?|solutions|what we do|features|courses|rooms)\b/i;
const CONTACT_LINK = /\b(?:contact|get in touch|book|enquir\w*|inquir\w*|quote|call us|email us)\b/i;
const HELP_LINK = /\b(?:help|support|customer (?:care|service)|chat with us)\b/i;
const BLOCK_PAGE = /<title[^>]{0,200}>\s*(?:just a moment|attention required|access denied|are you a robot)/i;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Runs every check on HTML you already have. */
export function inspect({ html, url, headers = {}, robots = { status: 404, text: '' }, sitemap = '', redirects = [], cut = false }) {
  const page = readHtml(html), findings = [];
  const add = (id, topic, state, title, seen, fix = '') => findings.push({ id, topic, state, title, seen, ...(fix && { fix }) });
  const meta = (name) => page.metas.find((m) => (m.name ?? m.property ?? '').toLowerCase() === name)?.content ?? '';

  gettingIn({ page, url, headers, robots, redirects, meta, add });
  understanding({ page, meta, cut, add });
  deciding({ page, add });
  acting({ page, add });
  machineFacts({ page, sitemap, add });

  const order = { fix: 0, look: 1, ok: 2 };
  findings.sort((a, b) => order[a.state] - order[b.state]);
  return { page, findings };
}

function gettingIn({ page, url, headers, robots, redirects, meta, add }) {
  const topic = 'Getting in';
  const hidden = /\b(?:noindex|none)\b/i.test(`${meta('robots')} ${headers['x-robots-tag'] ?? ''}`);
  if (hidden) add('noindex', topic, 'fix', 'The page asks search engines to leave it out', 'A noindex instruction', 'Remove noindex if you want this page in search results.');
  else add('noindex', topic, 'ok', 'The page doesn’t ask to be left out of search', 'No noindex instruction');

  if (robots.status === 200) {
    const path = url.pathname + url.search;
    const shut = SEARCH_CRAWLERS.filter(([bot]) => !isAllowed(robots.text, bot, path)).map(([, name]) => name);
    if (shut.length) add('robots', topic, 'fix', 'robots.txt blocks search tools from this page', `Blocked: ${shut.join(', ')}`, 'If you didn’t mean to block them, change the rule in robots.txt.');
    else add('robots', topic, 'ok', 'robots.txt lets the main search tools in', `Checked for ${SEARCH_CRAWLERS.map(([, name]) => name).join(', ')}`);
  } else if (!robots.status || robots.status >= 500) {
    add('robots', topic, 'look', 'robots.txt didn’t load', robots.status ? `It answered with error ${robots.status}` : 'No answer', 'Make it load, or return “404 not found”. Google may hold back while this file gives a server error.');
  } else {
    add('robots', topic, 'ok', 'No robots.txt file, so nothing is blocked there', `It answered with ${robots.status}`);
  }

  const mains = page.canonicals.map((href) => { try { return new URL(href, url); } catch { return null; } });
  const key = (u) => u && u.host.replace(/^www\./, '') + u.pathname.replace(/\/$/, '');
  if (!mains.length) add('canonical', topic, 'look', 'The page doesn’t name its main address', 'No canonical tag', 'Add one if the same page opens at more than one address.');
  else if (mains.length > 1) add('canonical', topic, 'look', 'The page names more than one main address', plural(mains.length, 'canonical tag'), 'Keep one.');
  else if (key(mains[0]) !== key(url)) add('canonical', topic, 'look', 'The page names a different main address', quote(mains[0]?.href ?? 'An address we can’t read'), 'Check this is on purpose. Search engines may list the other address instead.');
  else add('canonical', topic, 'ok', 'The page names itself as the main address', quote(mains[0].href));

  if (redirects.length > 1) add('redirects', topic, 'look', `The address redirects ${redirects.length} times`, redirects.join(', then '), 'Link straight to the final address.');
}

function understanding({ page, meta, cut, add }) {
  const topic = 'Being understood';
  if (page.title) add('title', topic, 'ok', 'The page has a title', quote(page.title, 140));
  else add('title', topic, 'fix', 'The page has no title', 'No title tag', 'Say what the page offers and who it’s from.');

  if (!meta('description').trim()) add('description', topic, 'look', 'There’s no page description', 'No meta description', 'Add one or two sentences that say what the page offers.');

  const advice = 'Use one main heading that says what you do in plain words.';
  if (page.h1.length === 1) add('heading', topic, 'ok', 'There’s one main heading', quote(page.h1[0], 140));
  else if (page.h1.length) add('heading', topic, 'look', `There are ${page.h1.length} main headings`, quote(page.h1[0], 140), advice);
  else add('heading', topic, 'look', 'There’s no main heading in the text', 'No h1 with words in it', advice);

  const words = page.text ? page.text.split(' ').length : 0;
  const seen = `About ${words} words in the first HTML${cut ? ' (we read the first 700 KB)' : ''}`;
  if (words < 120) add('text', topic, 'fix', 'Very little text arrives with the page', `${seen}, with ${plural(page.scripts, 'script')}`, 'If a visitor sees much more, scripts add the words and some AI tools won’t get them. Send the main text in the HTML.');
  else add('text', topic, 'ok', 'The page’s words arrive without scripts', seen);
}

function deciding({ page, add }) {
  const topic = 'Deciding';
  const label = (link) => `${link.text} ${link.attrs['aria-label'] ?? ''}`.trim();
  const path = (link) => (link.attrs.href ?? '').replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0];
  // A link's words come first. Its address only counts when no link says it in words.
  const linkTo = (pattern) => {
    const byWords = page.links.find((l) => label(l).length < 90 && pattern.test(label(l)));
    if (byWords) return quote(label(byWords), 60);
    const byPath = page.links.find((l) => pattern.test(path(l).replace(/[-_/]/g, ' ')));
    return byPath ? quote(path(byPath), 60) : '';
  };

  const money = page.text.match(MONEY)?.[0].replace(/[.,]+$/, ''), prices = linkTo(PRICE_LINK), vague = page.text.match(VAGUE_PRICE)?.[0];
  if (money) add('price', topic, 'ok', 'There’s an amount of money on the page', quote(money), 'Check it says what the price covers.');
  else if (prices) add('price', topic, 'look', 'No price here, but there’s a link to prices', prices, 'Check that page states a number and what it covers.');
  else add('price', topic, 'look', 'We found no price and no link to prices', vague ? quote(vague) : 'No amounts or price links in the text', 'If you have a fixed or starting price, say it and what it covers. Otherwise say how you quote.');

  const offer = linkTo(OFFER_LINK);
  if (offer) add('offer', topic, 'ok', 'There’s a link to what you offer', offer);
  else add('offer', topic, 'look', 'We found no link to your services or products', 'Checked every link’s words and address', 'Add a link with a plain name, such as Services or Menu.');

  const direct = page.links.find((l) => /^(?:mailto|tel):/i.test(l.attrs.href ?? '')), contact = linkTo(CONTACT_LINK), help = linkTo(HELP_LINK);
  if (direct) add('contact', topic, 'ok', 'There’s a way to get in touch', /^tel/i.test(direct.attrs.href) ? 'A phone link' : 'An email link');
  else if (contact) add('contact', topic, 'ok', 'There’s a way to get in touch', contact);
  else if (page.forms) add('contact', topic, 'ok', 'There’s a form on the page', plural(page.forms, 'form'));
  else if (help) add('contact', topic, 'look', 'There’s a help link, and no clear contact link', help, 'Check that a new customer can reach a person from there.');
  else add('contact', topic, 'fix', 'We found no way to get in touch', 'No contact link, email, phone or form', 'Add a contact link in the menu and the footer.');
}

function acting({ page, add }) {
  const topic = 'Taking action';
  const named = (attrs) => attrs['aria-label'] || attrs['aria-labelledby'] || attrs.title;
  const lost = page.fields.filter((f) => !named(f.attrs) && !f.insideLabel && !page.labelFor.has(f.attrs.id));
  if (lost.length) {
    const names = lost.slice(0, 3).map((f) => f.attrs.placeholder || f.attrs.name || f.attrs.type || 'unnamed field').join(', ');
    add('labels', topic, 'fix', `${lost.length} of ${plural(page.fields.length, 'form field')} ${lost.length === 1 ? 'has' : 'have'} no label`, quote(names), 'Give each field a visible label. A placeholder disappears when someone types.');
  } else if (page.fields.length) {
    add('labels', topic, 'ok', 'Every form field has a label', `${plural(page.fields.length, 'field')} checked`);
  }
  const silent = page.buttons.filter((b) => !b.text && !named(b.attrs)).length;
  if (silent) add('buttons', topic, 'fix', `${plural(silent, 'button')} with no name`, 'An icon, with no words for a screen reader or an AI agent', 'Give each one a name, such as “Open menu”.');
}

function machineFacts({ page, sitemap, add }) {
  const topic = 'Facts for machines', types = new Set();
  let broken = 0;
  const walk = (value, depth = 0) => {
    if (depth > 8 || !value || typeof value !== 'object') return;
    for (const type of [value['@type']].flat()) if (typeof type === 'string') types.add(type);
    for (const child of Object.values(value)) walk(child, depth + 1);
  };
  for (const block of page.jsonLd.slice(0, 20)) try { walk(JSON.parse(block)); } catch { broken++; }

  if (broken) add('structured-data', topic, 'fix', 'Some structured data can’t be read', `${plural(broken, 'block')} with a mistake in the code`, 'Fix the JSON, then try it in Google’s Rich Results Test.');
  else if (page.jsonLd.length) add('structured-data', topic, 'ok', 'The page has structured data', quote([...types].slice(0, 6).join(', ') || 'No types named'));
  else add('structured-data', topic, 'look', 'The page has no structured data', 'No JSON-LD found', 'Optional. It helps search engines confirm facts that are already on the page.');

  if (sitemap) add('sitemap', topic, 'ok', 'There’s a sitemap', sitemap);
  else add('sitemap', topic, 'look', 'We didn’t find a sitemap', 'Not in robots.txt or at /sitemap.xml', 'Most website platforms can make one for you.');
}

/** Opens a public page and tests it. Pass `facts` to check what it must say. */
export async function testPage(address, { facts = [], ...options } = {}) {
  const res = await open(address, options);
  const type = String(res.headers['content-type'] ?? '');
  if ([401, 403, 429, 503].includes(res.status) || (res.text.length < 60_000 && BLOCK_PAGE.test(res.text))) {
    throw new PageError('REFUSED', `The website didn't let this test in (${res.status}). That can be a security setting, and it doesn't prove search tools are blocked`);
  }
  if (res.status !== 200) throw new PageError('NO_PAGE', `The page answered with ${res.status}, so there was nothing to test`);
  if (!/html/i.test(type)) throw new PageError('NO_PAGE', 'That address opens a file, not a web page');

  const beside = (path) => open(new URL(path, res.url).href, { ...options, accept: 'text/plain', bytes: 500_000 }).catch(() => null);
  const [robotsFile, sitemapFile] = await Promise.all([beside('/robots.txt'), beside('/sitemap.xml')]);
  // Some sites answer every address with their home page. That isn't a robots.txt file.
  const isPage = /html/i.test(String(robotsFile?.headers['content-type'] ?? ''));
  const robots = { status: robotsFile ? (robotsFile.status === 200 && isPage ? 404 : robotsFile.status) : 0, text: isPage ? '' : robotsFile?.text ?? '' };
  const listed = robots.status === 200 && /^\s*sitemap\s*:\s*\S/im.test(robots.text);
  const found = sitemapFile?.status === 200 && /<(?:urlset|sitemapindex)\b/i.test(sitemapFile.text);

  const { page, findings } = inspect({ html: res.text, url: res.url, headers: res.headers, robots, sitemap: listed ? 'Named in robots.txt' : found ? '/sitemap.xml' : '', redirects: res.redirects, cut: res.cut });
  return {
    url: res.url.href,
    title: quote(page.title, 140),
    tested: new Date().toISOString(),
    facts: facts.map((fact) => checkFact(fact, page, res.text)),
    findings,
  };
}
