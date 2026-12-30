import dns from 'dns/promises';
import net from 'net';

export interface ExtractedArticlePayload {
  success: boolean;
  url: string;
  title?: string;
  byline?: string;
  siteName?: string;
  publishedTime?: string;
  paragraphs: string[];
  wordCount: number;
  readTimeMinutes: number;
  isPartialOrPaywalled?: boolean;
  cached?: boolean;
  error?: string;
}

const CACHE_MAX_ENTRIES = 150;
const RESOLVED_GOOGLE_URL_CACHE_MAX = 300;
const GOOGLE_RESOLVE_TIMEOUT_MS = 2800;
const CACHE_TTL_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4500;
const MAX_BODY_BYTES = 1536 * 1024; // 1.5 MB cap
const MAX_REDIRECTS = 4;

const extractionCache = new Map<
  string,
  { fetchedAt: number; payload: ExtractedArticlePayload }
>();
const resolvedGoogleUrlCache = new Map<string, string>();

const RESOLVER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function setCachedResolvedGoogleUrl(token: string, resolvedUrl: string): void {
  if (resolvedGoogleUrlCache.has(token)) {
    resolvedGoogleUrlCache.delete(token);
  } else if (resolvedGoogleUrlCache.size >= RESOLVED_GOOGLE_URL_CACHE_MAX) {
    const oldestKey = resolvedGoogleUrlCache.keys().next().value;
    if (oldestKey) resolvedGoogleUrlCache.delete(oldestKey);
  }
  resolvedGoogleUrlCache.set(token, resolvedUrl);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (version === 6) {
    if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1' || ip === '0:0:0:0:0:0:0:0') {
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('::ffff:')) {
      const mappedV4 = ip.slice(7);
      if (net.isIP(mappedV4) === 4) {
        return isPrivateOrReservedIpv4(mappedV4);
      }
    }
    return false;
  }
  return true;
}

function isBlockedHostnameLiteral(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

function isGoogleWrapperHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'google.com' ||
    host === 'www.google.com' ||
    host === 'news.google.com' ||
    host.endsWith('.google.com')
  );
}

function isDisallowedDecodedGoogleHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    isGoogleWrapperHost(host) ||
    host === 'googleusercontent.com' ||
    host.endsWith('.googleusercontent.com') ||
    host === 'gstatic.com' ||
    host.endsWith('.gstatic.com')
  );
}

function extractGoogleNewsToken(parsedUrl: URL): string | null {
  if (parsedUrl.hostname.trim().toLowerCase() !== 'news.google.com') {
    return null;
  }
  const match = parsedUrl.pathname.match(/\/(?:rss\/)?articles\/([A-Za-z0-9_-]+)/i);
  return match?.[1] || null;
}

function tryDecodeGoogleNewsBase64Token(token: string): string | null {
  if (!token) return null;
  try {
    let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = b64.length % 4;
    if (padLen === 2) b64 += '==';
    else if (padLen === 3) b64 += '=';
    else if (padLen === 1) return null;

    const buf = Buffer.from(b64, 'base64');
    const urlRegex = /https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g;
    const candidates = [buf.toString('latin1'), buf.toString('utf8')];

    for (const raw of candidates) {
      let match: RegExpExecArray | null;
      urlRegex.lastIndex = 0;
      while ((match = urlRegex.exec(raw)) !== null) {
        const cleaned = match[0].replace(/[\x00-\x1f\x7f-\xff"<>\\^`{|}]+$/g, '');
        try {
          const parsed = new URL(cleaned);
          if (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            parsed.hostname &&
            !isDisallowedDecodedGoogleHost(parsed.hostname)
          ) {
            return parsed.toString();
          }
        } catch {
          // continue scanning remaining matches
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchGooglePageText(url: string): Promise<{ html: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GOOGLE_RESOLVE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': RESOLVER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return null;
    const html = (await response.text()).slice(0, 512 * 1024);
    return { html, finalUrl: response.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function resolveGoogleNewsUrlNetwork(articleId: string): Promise<string | null> {
  const encodedId = encodeURIComponent(articleId);
  const pageUrls = [
    `https://news.google.com/rss/articles/${encodedId}?oc=5`,
    `https://news.google.com/articles/${encodedId}`,
  ];

  let sg: string | null = null;
  let ts: string | null = null;

  for (const pageUrl of pageUrls) {
    const page = await fetchGooglePageText(pageUrl);
    if (!page) continue;

    // Check if the request already redirected directly to the publisher article
    try {
      const redirected = new URL(page.finalUrl);
      if (
        (redirected.protocol === 'http:' || redirected.protocol === 'https:') &&
        !isDisallowedDecodedGoogleHost(redirected.hostname)
      ) {
        return redirected.toString();
      }
    } catch {
      // ignore invalid redirect URL
    }

    // Check for direct non-Google canonical / og:url already present in HTML
    const directCanonical =
      extractMetaAttribute(page.html, 'property', 'og:url') ||
      page.html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1];
    if (directCanonical) {
      try {
        const parsedCanonical = new URL(decodeHtmlEntities(directCanonical.trim()));
        if (
          (parsedCanonical.protocol === 'http:' || parsedCanonical.protocol === 'https:') &&
          !isDisallowedDecodedGoogleHost(parsedCanonical.hostname)
        ) {
          return parsedCanonical.toString();
        }
      } catch {
        // ignore invalid canonical URL
      }
    }

    const sgMatch = page.html.match(/data-n-a-sg="([^"]+)"/);
    const tsMatch = page.html.match(/data-n-a-ts="([^"]+)"/);
    if (sgMatch?.[1] && tsMatch?.[1]) {
      sg = sgMatch[1];
      ts = tsMatch[1];
      break;
    }
  }

  if (!sg || !ts) return null;

  const numericTs = Number(ts);
  if (!Number.isFinite(numericTs)) return null;

  const innerReq = JSON.stringify([
    'garturlreq',
    [
      ['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1],
      'X',
      'X',
      1,
      null,
      1,
      1,
      null,
      0,
      0,
      null,
      0,
    ],
    articleId,
    numericTs,
    sg,
  ]);
  const fReq = JSON.stringify([[['Fbv4je', innerReq, null, 'generic']]]);
  const body = `f.req=${encodeURIComponent(fReq)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GOOGLE_RESOLVE_TIMEOUT_MS);
  try {
    const response = await fetch(
      'https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': RESOLVER_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body,
      }
    );
    if (!response.ok) return null;
    const text = await response.text();

    // Parse batchexecute garturlres (handles both JSON-escaped and raw forms)
    const directMatch = text.match(/\["garturlres","((?:\\.|[^"\\])+)"/);
    if (directMatch?.[1]) {
      const unescaped = JSON.parse(`"${directMatch[1]}"`) as string;
      if (unescaped.startsWith('http://') || unescaped.startsWith('https://')) {
        return unescaped;
      }
    }
    const escapedMatch = text.match(/\[\\"garturlres\\",\\"((?:\\\\.|[^"\\]|\\(?!"))+)\\"/);
    if (escapedMatch?.[1]) {
      const rawCandidate = escapedMatch[1]
        .replace(/\\\\\//g, '/')
        .replace(/\\\//g, '/')
        .replace(/\\u003d/gi, '=')
        .replace(/\\u0026/gi, '&');
      const unescaped = rawCandidate.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      if (unescaped.startsWith('http://') || unescaped.startsWith('https://')) {
        return unescaped;
      }
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
  return null;
}

type UrlValidationResult =
  | { valid: true; url: URL; isGoogleWrapper: boolean }
  | { valid: false; reason: string };

async function validatePublicHttpUrl(rawUrl: string): Promise<UrlValidationResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http and https URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded URL credentials are not permitted.' };
  }

  const host = parsed.hostname;
  if (isBlockedHostnameLiteral(host)) {
    return { valid: false, reason: 'Private or local network addresses are not permitted.' };
  }

  if (isGoogleWrapperHost(host)) {
    return { valid: true, url: parsed, isGoogleWrapper: true };
  }

  if (net.isIP(host) === 0) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) {
        return { valid: false, reason: 'Unable to resolve target publisher host.' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return { valid: false, reason: 'Resolved target IP belongs to a restricted network.' };
        }
      }
    } catch {
      return { valid: false, reason: 'DNS resolution failed for target publisher host.' };
    }
  }

  return { valid: true, url: parsed, isGoogleWrapper: false };
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&hellip;': '…',
    '&bull;': '•',
    '&middot;': '·',
    '&rupee;': '₹',
    '&euro;': '€',
    '&pound;': '£',
  };

  return input
    .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|ndash|mdash|lsquo|rsquo|ldquo|rdquo|hellip|bull|middot|rupee|euro|pound);/gi, (m) => {
      return named[m.toLowerCase()] ?? m;
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      if (code >= 32 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
      return '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      if (code >= 32 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
      return '';
    });
}

function stripTagsAndNormalize(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOILERPLATE_PATTERNS: RegExp[] = [
  /cookies?\s+(?:policy|settings|preferences|notice|are used|help us)/i,
  /\b(?:accept all cookies|manage cookie|privacy policy|terms of service|terms of use)\b/i,
  /\b(?:subscribe to|subscribe now|already a subscriber|sign in to continue|sign up for our newsletter|get unlimited access)\b/i,
  /\b(?:follow us on|join our whatsapp|join our telegram|download our app)\b/i,
  /^(?:also read|read also|related stories|recommended|trending now|must read|click here|advertisement|sponsored)\s*[:|-]?/i,
  /\ball rights reserved\b/i,
  /^copyright\s*(?:©|\(c\))?/i,
  /^(?:published|updated)\s*:\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i,
  /^(?:share this article|share via|print this page|comments are closed)\b/i,
];

function isBoilerplateLine(line: string, isHeading: boolean): boolean {
  const clean = line.trim();
  if (!clean) return true;
  if (isHeading) {
    if (clean.length < 12 || clean.length > 160) return true;
  } else {
    if (clean.length < 35) return true;
  }
  return BOILERPLATE_PATTERNS.some((rx) => rx.test(clean));
}

function extractMetaAttribute(html: string, attrName: string, attrValue: string): string | undefined {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(
    `<meta[^>]*${attrName}=["']${escaped}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    'i'
  );
  const pattern2 = new RegExp(
    `<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(pattern1) || html.match(pattern2);
  return match?.[1] ? stripTagsAndNormalize(match[1]) : undefined;
}

function extractJsonLdArticle(html: string): {
  articleBody?: string;
  title?: string;
  byline?: string;
  siteName?: string;
  publishedTime?: string;
} {
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  const inspectNode = (node: any): {
    articleBody?: string;
    title?: string;
    byline?: string;
    siteName?: string;
    publishedTime?: string;
  } | null => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const res = inspectNode(item);
        if (res?.articleBody) return res;
      }
      return null;
    }
    if (Array.isArray(node['@graph'])) {
      const res = inspectNode(node['@graph']);
      if (res?.articleBody) return res;
    }
    const rawType = node['@type'];
    const typeStr = Array.isArray(rawType) ? rawType.join(' ') : String(rawType || '');
    const isArticleType = /(?:NewsArticle|Article|ReportageNewsArticle|AnalysisNewsArticle|BlogPosting)/i.test(
      typeStr
    );
    if (isArticleType && typeof node.articleBody === 'string' && node.articleBody.trim().length >= 350) {
      let byline: string | undefined;
      if (typeof node.author === 'string') {
        byline = node.author;
      } else if (Array.isArray(node.author) && node.author[0]?.name) {
        byline = String(node.author[0].name);
      } else if (node.author && typeof node.author === 'object' && node.author.name) {
        byline = String(node.author.name);
      }
      return {
        articleBody: node.articleBody,
        title: typeof node.headline === 'string' ? node.headline : undefined,
        byline,
        siteName:
          typeof node.publisher?.name === 'string' ? node.publisher.name : undefined,
        publishedTime:
          typeof node.datePublished === 'string' ? node.datePublished : undefined,
      };
    }
    return null;
  };

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const found = inspectNode(parsed);
      if (found?.articleBody) {
        return found;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  return {};
}

function splitArticleBodyToParagraphs(rawBody: string): string[] {
  const normalized = decodeHtmlEntities(rawBody)
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ')
    .trim();

  const initialChunks = normalized
    .split(/\n{2,}|\n/)
    .map((c) => c.replace(/\s+/g, ' ').trim())
    .filter((c) => !isBoilerplateLine(c, false));

  if (initialChunks.length >= 2) {
    return Array.from(new Set(initialChunks));
  }

  // Fallback: chunk long single-block articleBody into clean 2-3 sentence paragraphs
  const sentences = normalized
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“'‘])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);

  const grouped: string[] = [];
  for (let i = 0; i < sentences.length; i += 3) {
    const chunk = sentences.slice(i, i + 3).join(' ');
    if (!isBoilerplateLine(chunk, false)) {
      grouped.push(chunk);
    }
  }
  return Array.from(new Set(grouped));
}

function extractHtmlParagraphs(html: string): string[] {
  // Isolate primary article or main container if substantial
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let region = html;
  if (articleMatch?.[1] && articleMatch[1].length >= 400) {
    region = articleMatch[1];
  } else if (mainMatch?.[1] && mainMatch[1].length >= 400) {
    region = mainMatch[1];
  } else if (bodyMatch?.[1]) {
    region = bodyMatch[1];
  }

  // Strip non-content / boilerplate structural blocks
  const cleaned = region
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|button|figure|figcaption)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  const blockRegex = /<(p|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const paragraphs: string[] = [];
  const seen = new Set<string>();

  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(cleaned)) !== null) {
    const tag = m[1].toLowerCase();
    const isHeading = tag === 'h2' || tag === 'h3';
    const text = stripTagsAndNormalize(m[2]);
    if (isBoilerplateLine(text, isHeading)) continue;

    const dedupeKey = text.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    paragraphs.push(text);
    if (paragraphs.length >= 60) break;
  }

  return paragraphs;
}

async function fetchHtmlWithLimits(initialUrl: URL): Promise<{
  html: string;
  finalUrl: string;
  isGoogleWrapper: boolean;
}> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('Redirect response missing Location header.');
        }
        const resolvedNext = new URL(location, currentUrl).toString();
        const check = await validatePublicHttpUrl(resolvedNext);
        if (check.valid === false) {
          throw new Error(check.reason);
        }
        if (check.isGoogleWrapper) {
          return { html: '', finalUrl: check.url.toString(), isGoogleWrapper: true };
        }
        currentUrl = check.url;
        continue;
      }

      if (!response.ok) {
        throw new Error(`Publisher returned HTTP ${response.status}`);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        throw new Error('Target URL is not an HTML article.');
      }

      if (!response.body) {
        const text = (await response.text()).slice(0, MAX_BODY_BYTES);
        return { html: text, finalUrl: currentUrl.toString(), isGoogleWrapper: false };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let receivedBytes = 0;
      let html = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          receivedBytes += value.byteLength;
          if (receivedBytes > MAX_BODY_BYTES) {
            const allowedSlice = value.subarray(
              0,
              Math.max(0, value.byteLength - (receivedBytes - MAX_BODY_BYTES))
            );
            html += decoder.decode(allowedSlice, { stream: false });
            try {
              await reader.cancel();
            } catch {
              // ignore cancel error
            }
            break;
          }
          html += decoder.decode(value, { stream: true });
        }
      }
      html += decoder.decode();
      return { html, finalUrl: currentUrl.toString(), isGoogleWrapper: false };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error('Too many redirects while fetching article.');
}

function setCachedExtraction(cacheKey: string, payload: ExtractedArticlePayload): void {
  if (extractionCache.has(cacheKey)) {
    extractionCache.delete(cacheKey);
  } else if (extractionCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = extractionCache.keys().next().value;
    if (oldestKey) extractionCache.delete(oldestKey);
  }
  extractionCache.set(cacheKey, { fetchedAt: Date.now(), payload });
}

export async function extractArticleFromUrl(rawUrl: string): Promise<{
  status: number;
  payload: ExtractedArticlePayload;
}> {
  if (!rawUrl || !rawUrl.trim()) {
    return {
      status: 400,
      payload: {
        success: false,
        url: '',
        paragraphs: [],
        wordCount: 0,
        readTimeMinutes: 1,
        error: 'Missing url query parameter.',
      },
    };
  }

  const validation = await validatePublicHttpUrl(rawUrl);
  if (validation.valid === false) {
    return {
      status: 400,
      payload: {
        success: false,
        url: rawUrl,
        paragraphs: [],
        wordCount: 0,
        readTimeMinutes: 1,
        error: validation.reason,
      },
    };
  }

  const normalizedUrl = validation.url.toString();

  const cachedEntry = extractionCache.get(normalizedUrl);
  if (cachedEntry && Date.now() - cachedEntry.fetchedAt < CACHE_TTL_MS) {
    extractionCache.delete(normalizedUrl);
    extractionCache.set(normalizedUrl, cachedEntry);
    return {
      status: 200,
      payload: { ...cachedEntry.payload, cached: true },
    };
  }

  let targetUrl = validation.url;
  let resolvedCacheKey: string | null = null;

  if (validation.isGoogleWrapper) {
    const token = extractGoogleNewsToken(validation.url);
    if (!token) {
      return {
        status: 200,
        payload: {
          success: true,
          url: normalizedUrl,
          paragraphs: [],
          wordCount: 0,
          readTimeMinutes: 1,
          isPartialOrPaywalled: true,
        },
      };
    }

    let resolvedCandidate =
      resolvedGoogleUrlCache.get(token) || tryDecodeGoogleNewsBase64Token(token);
    if (!resolvedCandidate) {
      resolvedCandidate = await resolveGoogleNewsUrlNetwork(token);
    }

    if (!resolvedCandidate) {
      return {
        status: 200,
        payload: {
          success: true,
          url: normalizedUrl,
          paragraphs: [],
          wordCount: 0,
          readTimeMinutes: 1,
          isPartialOrPaywalled: true,
        },
      };
    }

    const resolvedCheck = await validatePublicHttpUrl(resolvedCandidate);
    if (resolvedCheck.valid === false || resolvedCheck.isGoogleWrapper) {
      return {
        status: 200,
        payload: {
          success: true,
          url: normalizedUrl,
          paragraphs: [],
          wordCount: 0,
          readTimeMinutes: 1,
          isPartialOrPaywalled: true,
        },
      };
    }

    targetUrl = resolvedCheck.url;
    resolvedCacheKey = targetUrl.toString();
    setCachedResolvedGoogleUrl(token, resolvedCacheKey);
  }

  try {
    const fetched = await fetchHtmlWithLimits(targetUrl);
    if (fetched.isGoogleWrapper) {
      const payload: ExtractedArticlePayload = {
        success: true,
        url: fetched.finalUrl,
        paragraphs: [],
        wordCount: 0,
        readTimeMinutes: 1,
        isPartialOrPaywalled: true,
      };
      return { status: 200, payload };
    }

    const html = fetched.html;
    const jsonLd = extractJsonLdArticle(html);

    const ogTitle = extractMetaAttribute(html, 'property', 'og:title');
    const htmlTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title =
      (jsonLd.title ? stripTagsAndNormalize(jsonLd.title) : undefined) ||
      ogTitle ||
      (htmlTitleMatch?.[1] ? stripTagsAndNormalize(htmlTitleMatch[1]) : undefined);

    const siteName =
      (jsonLd.siteName ? stripTagsAndNormalize(jsonLd.siteName) : undefined) ||
      extractMetaAttribute(html, 'property', 'og:site_name') ||
      targetUrl.hostname.replace(/^www\./, '');

    const byline =
      (jsonLd.byline ? stripTagsAndNormalize(jsonLd.byline) : undefined) ||
      extractMetaAttribute(html, 'name', 'author') ||
      extractMetaAttribute(html, 'property', 'article:author');

    const publishedTime =
      jsonLd.publishedTime ||
      extractMetaAttribute(html, 'property', 'article:published_time');

    let paragraphs: string[] = [];
    if (jsonLd.articleBody) {
      paragraphs = splitArticleBodyToParagraphs(jsonLd.articleBody);
    }
    if (paragraphs.length < 2) {
      const htmlParagraphs = extractHtmlParagraphs(html);
      if (htmlParagraphs.length > paragraphs.length) {
        paragraphs = htmlParagraphs;
      }
    }

    const joined = paragraphs.join(' ');
    const wordCount = joined ? joined.split(/\s+/).filter(Boolean).length : 0;
    const readTimeMinutes = Math.max(1, Math.round(wordCount / 220));
    const isPartialOrPaywalled = paragraphs.length < 2 || joined.length < 280;

    const payload: ExtractedArticlePayload = {
      success: true,
      url: fetched.finalUrl,
      title,
      byline,
      siteName,
      publishedTime,
      paragraphs,
      wordCount,
      readTimeMinutes,
      isPartialOrPaywalled,
      cached: false,
    };

    setCachedExtraction(normalizedUrl, payload);
    if (resolvedCacheKey && resolvedCacheKey !== normalizedUrl) {
      setCachedExtraction(resolvedCacheKey, payload);
    }
    return { status: 200, payload };
  } catch (err: any) {
    return {
      status: 200,
      payload: {
        success: true,
        url: normalizedUrl,
        paragraphs: [],
        wordCount: 0,
        readTimeMinutes: 1,
        isPartialOrPaywalled: true,
        error: err?.message || 'Publisher blocked automated extraction.',
      },
    };
  }
}
