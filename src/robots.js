// robots.txt, read the way RFC 9309 describes: the group that names the crawler wins over "*",
// then the longest matching rule wins, and "allow" wins a tie.

export const SEARCH_CRAWLERS = [
  ['Googlebot', 'Google'],
  ['Bingbot', 'Bing and Copilot'],
  ['OAI-SearchBot', 'ChatGPT search'],
  ['PerplexityBot', 'Perplexity'],
  ['Claude-SearchBot', 'Claude search'],
];

export function isAllowed(robotsTxt, crawler, path) {
  const groups = [];
  let group = null, readingNames = false;

  for (const line of robotsTxt.slice(0, 500_000).split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (key === 'user-agent') {
      if (!readingNames) groups.push(group = { names: [], rules: [] });
      group.names.push(value.toLowerCase());
      readingNames = true;
    } else if (key === 'allow' || key === 'disallow') {
      readingNames = false;
      if (group && value) group.rules.push({ allow: key === 'allow', value });
    } else if (key !== 'sitemap') {
      readingNames = false;
    }
  }

  const named = groups.filter((g) => g.names.includes(crawler.toLowerCase()));
  const used = named.length ? named : groups.filter((g) => g.names.includes('*'));
  let allow = true, longest = -1;
  for (const rule of used.flatMap((g) => g.rules).slice(0, 2000)) {
    if (!matches(rule.value, path)) continue;
    if (rule.value.length > longest || (rule.value.length === longest && rule.allow)) {
      allow = rule.allow;
      longest = rule.value.length;
    }
  }
  return allow;
}

// Handles * and $ by hand. A rule written by a stranger never becomes a regular expression.
function matches(rule, path) {
  const toEnd = rule.endsWith('$');
  const parts = (toEnd ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !toEnd || at === path.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts.at(-1);
  return toEnd ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}
