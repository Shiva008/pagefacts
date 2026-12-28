// Opens public web pages, and nothing else.
//
// The address comes from a stranger when this runs on a server, so every step is checked:
// - only https, no ports, no passwords, no IP addresses, no private names
// - the IP address is checked at the moment of connecting, so a name can't change its answer in between
// - each redirect goes through the same checks
// - size and time are limited, after decompression
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

export const USER_AGENT = 'pagefacts/1.0 (+https://github.com/decydenhq/pagefacts)';
export const LIMITS = { bytes: 700_000, ms: 10_000, redirects: 4 };

const PRIVATE_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|test|example|invalid|onion|arpa|alt)$/i;
const PUBLIC_NAME = /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/i;

export class PageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PageError';
    this.code = code;
  }
}

/** Turns what someone typed into a safe public address, or throws a PageError that says what to change. */
export function publicUrl(input) {
  const typed = String(input ?? '').trim();
  const refuse = (message) => { throw new PageError('BAD_ADDRESS', message); };

  if (!typed) refuse('Give a web address, such as yourshop.com');
  if (typed.length > 2000) refuse('That address is too long');

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/:]+:\d+(?:\/|$)/.test(typed);
  let url;
  try { url = new URL(hasScheme ? typed : `https://${typed}`); } catch { refuse('That is not a web address'); }

  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:') refuse('Only https pages can be tested');
  if (url.username || url.password) refuse('Leave the name and password out of the address');
  if (url.port) refuse('Leave the port number out of the address');

  const host = url.hostname.replace(/\.$/, '');
  if (!PUBLIC_NAME.test(host) || PRIVATE_NAME.test(host)) refuse('Only public websites can be tested');

  url.hash = '';
  return url;
}

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(ip, bits, 'ipv4');

const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(ip, bits, 'ipv6');

/** True unless the address is one the whole internet can reach. */
export function isPrivateIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return blocked.check(ip, 'ipv4');
  if (family === 6) return !globalV6.check(ip, 'ipv6') || blocked.check(ip, 'ipv6');
  return true;
}

// Used by the socket itself. The address we check is the address it connects to.
function safeLookup(resolve) {
  return (host, options, done) => {
    resolve(host, { all: true, family: options.family || 0 }, (error, found) => {
      if (error) return done(error);
      if (!found.length || found.some((a) => isPrivateIp(a.address))) {
        return done(new PageError('BAD_ADDRESS', 'That address leads to a private network'));
      }
      return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
    });
  };
}

function unpack(response) {
  const kind = String(response.headers['content-encoding'] ?? '').trim().toLowerCase();
  if (!kind || kind === 'identity') return response;
  const make = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[kind];
  if (!make) throw new PageError('UNREADABLE', `The page uses a compression we can't open (${kind.replace(/[^\w-]/g, '').slice(0, 20)})`);
  const stream = make();
  response.on('error', (e) => stream.destroy(e));
  return response.pipe(stream);
}

/** Reads a response up to a limit, counted after decompression. A small file that unpacks to gigabytes stops here too. */
export function readBody(res, bytes) {
  return new Promise((ok, fail) => {
    const body = unpack(res);
    const charset = /charset\s*=\s*"?([\w-]+)/i.exec(res.headers['content-type'] ?? '')?.[1] ?? 'utf-8';
    let decoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }

    let text = '', size = 0, over = false;
    const finish = (cut) => {
      if (over) return;
      over = true;
      ok({ text: cut ? text : text + decoder.decode(), cut });
      res.destroy();
      body.destroy();
    };
    body.on('data', (chunk) => {
      if (over) return;
      text += decoder.decode(chunk.subarray(0, bytes - size), { stream: true });
      size += chunk.length;
      if (size >= bytes) finish(true);
    });
    body.on('end', () => finish(false));
    body.on('error', (e) => { if (!over) { over = true; fail(e); } });
  });
}

/** One request, no redirects. */
function request(url, { accept, bytes, signal, resolve }) {
  return new Promise((ok, fail) => {
    const headers = { 'User-Agent': USER_AGENT, Accept: `${accept},*/*;q=0.5`, 'Accept-Language': 'en', 'Accept-Encoding': 'gzip, br, identity' };
    const req = https.get(url, { headers, signal, lookup: safeLookup(resolve), agent: false }, (res) => {
      const answer = { status: res.statusCode, headers: res.headers };
      if (res.statusCode >= 300 && res.statusCode < 400) { res.destroy(); ok({ ...answer, text: '', cut: false }); return; }
      readBody(res, bytes).then((body) => ok({ ...answer, ...body }), (e) => { res.destroy(); fail(e); });
    });
    req.on('error', fail);
  });
}

/** Opens a page and follows a few redirects, checking each one. */
export async function open(input, { accept = 'text/html', bytes = LIMITS.bytes, ms = LIMITS.ms, resolve = dns.lookup, send = request } = {}) {
  let url = publicUrl(input);
  const redirects = [], signal = AbortSignal.timeout(ms);

  for (let i = 0; i <= LIMITS.redirects; i++) {
    let res;
    try {
      res = await send(url, { accept, bytes, signal, resolve });
    } catch (e) {
      if (e instanceof PageError) throw e;
      if (signal.aborted) throw new PageError('TOO_SLOW', 'The website took too long to answer');
      throw new PageError('UNREACHABLE', `We couldn't reach ${url.hostname}`);
    }
    const next = [301, 302, 303, 307, 308].includes(res.status) && res.headers.location;
    if (!next) return { ...res, url, redirects };

    redirects.push(res.status);
    let target;
    try { target = new URL(next, url).href; } catch { throw new PageError('BAD_ADDRESS', 'The page redirects to something that is not a web address'); }
    url = publicUrl(target);
  }
  throw new PageError('BAD_ADDRESS', 'The address keeps redirecting');
}
