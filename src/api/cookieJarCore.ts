export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  expiresAt: number | null;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  deleted?: boolean;
  updatedAt: string;
}

export interface SetCookieEvent {
  timestamp: string;
  sourceUrl: string;
  cookieName: string;
  action: 'set' | 'delete';
  preview: string;
}

export interface UserProfile {
  type: string;
  name: string;
  phone?: string;
  hId?: string;
  pId?: string;
  deviceId?: string;
  countryCode?: string;
  exp?: number;
}

export interface SessionSnapshot {
  domain: string;
  webHost: string;
  rootDomain: string;
  deviceId: string;
  appLaunchCount: number;
  hasUserToken: boolean;
  hasProxyState: boolean;
  userTokenPreview: string;
  userProfile: UserProfile | null;
  cookieCount: number;
  cookies: StoredCookie[];
  recentSetCookieEvents: SetCookieEvent[];
}

export interface NormalizedDomainInfo {
  raw: string;
  rootDomain: string;
  webHost: string;
  webOrigin: string;
  imageHost: string;
}

const STORAGE_KEY = '@streamapp/session_v3';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0';

export const DEFAULT_HS_CLIENT =
  'platform:web;app_version:26.12.03.0;browser:Edge;schema_version:0.0.1900;os:Windows;os_version:10;browser_version:158;network_data:4g';

export function isDomainConfigured(domain?: string | null): boolean {
  if (!domain) return false;
  const clean = normalizeDomainInput(domain).rootDomain.toLowerCase();
  return Boolean(clean && clean !== 'env_api.com' && !clean.includes('env_api'));
}

export function normalizeDomainInput(raw: string): NormalizedDomainInfo {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      raw: '',
      rootDomain: '',
      webHost: '',
      webOrigin: '',
      imageHost: '',
    };
  }

  let explicitProto: 'http' | 'https' | null = null;
  if (/^http:\/\//i.test(trimmed)) explicitProto = 'http';
  else if (/^https:\/\//i.test(trimmed)) explicitProto = 'https';

  let hostPart = trimmed
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split('?')[0]
    .trim()
    .toLowerCase();

  const isLocalOrIp = /^(localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?$/i.test(hostPart);
  if (!isLocalOrIp) {
    hostPart = hostPart.replace(/:\d+$/, '');
  }

  let rootDomain = hostPart;
  let webHost = hostPart;

  if (isLocalOrIp) {
    rootDomain = hostPart.split(':')[0];
    webHost = hostPart;
  } else if (hostPart.startsWith('www.')) {
    rootDomain = hostPart.slice(4);
    webHost = hostPart;
  } else {
    const labels = hostPart.split('.').filter(Boolean);
    if (labels.length >= 3) {
      // Preserve explicit subdomain (e.g., api.example.com)
      webHost = hostPart;
      rootDomain = labels.slice(1).join('.');
    } else {
      // Bare domain (e.g., example.com)
      rootDomain = hostPart;
      webHost = `www.${hostPart}`;
    }
  }

  const proto = explicitProto || (isLocalOrIp ? 'http' : 'https');
  return {
    raw: hostPart,
    rootDomain,
    webHost,
    webOrigin: `${proto}://${webHost}`,
    imageHost: isLocalOrIp ? webHost : `img.${rootDomain}`,
  };
}

/**
 * Split a comma-joined Set-Cookie header per RFC 6265 while preserving
 * commas inside `Expires=Wed, 09 Dec 2026 20:22:52 GMT`.
 */
export function splitSetCookieString(rawHeader: string): string[] {
  if (!rawHeader || typeof rawHeader !== 'string') return [];
  const cookies: string[] = [];
  let start = 0;
  let pos = 0;

  while (pos < rawHeader.length) {
    if (rawHeader[pos] === ',') {
      const before = rawHeader.slice(start, pos);
      const inExpiresDay = /expires\s*=\s*[a-z]{3}$/i.test(before);
      if (!inExpiresDay) {
        let next = pos + 1;
        while (next < rawHeader.length && (rawHeader[next] === ' ' || rawHeader[next] === '\t')) {
          next++;
        }
        const rest = rawHeader.slice(next);
        if (/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+\s*=/.test(rest)) {
          const piece = rawHeader.slice(start, pos).trim();
          if (piece) cookies.push(piece);
          start = next;
          pos = next;
          continue;
        }
      }
    }
    pos++;
  }

  const tail = rawHeader.slice(start).trim();
  if (tail) cookies.push(tail);
  return cookies;
}

function defaultCookiePathFromPathname(pathname: string): string {
  if (!pathname || !pathname.startsWith('/')) return '/';
  if (pathname === '/') return '/';
  const lastSlash = pathname.lastIndexOf('/');
  if (lastSlash <= 0) return '/';
  return pathname.slice(0, lastSlash);
}

export function parseSetCookie(
  setCookieLine: string,
  sourceUrlOrDomain = ''
): StoredCookie | null {
  if (!setCookieLine || typeof setCookieLine !== 'string') return null;
  const parts = setCookieLine
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const first = parts[0];
  const eqIdx = first.indexOf('=');
  if (eqIdx <= 0) return null;

  const name = first.slice(0, eqIdx).trim();
  const value = first.slice(eqIdx + 1).trim();
  if (!name) return null;

  let requestHost = '';
  let defaultPath = '/';

  if (sourceUrlOrDomain) {
    if (/^https?:\/\//i.test(sourceUrlOrDomain)) {
      try {
        const u = new URL(sourceUrlOrDomain);
        requestHost = u.hostname.toLowerCase();
        defaultPath = defaultCookiePathFromPathname(u.pathname);
      } catch {
        requestHost = sourceUrlOrDomain.toLowerCase();
      }
    } else {
      requestHost = sourceUrlOrDomain
        .replace(/^https?:\/\//i, '')
        .split('/')[0]
        .split(':')[0]
        .toLowerCase();
    }
  }

  const now = Date.now();
  let domain = requestHost;
  let hostOnly = true;
  let cookiePath = defaultPath;
  let expiresAt: number | null = null;
  let httpOnly = false;
  let secure = false;
  let sameSite: string | undefined;
  let deleted = false;

  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i];
    const attrEq = attr.indexOf('=');
    const attrKey = (attrEq === -1 ? attr : attr.slice(0, attrEq)).trim().toLowerCase();
    const attrVal = attrEq === -1 ? '' : attr.slice(attrEq + 1).trim();

    if (attrKey === 'domain' && attrVal) {
      domain = attrVal.replace(/^\.+/, '').toLowerCase();
      hostOnly = false;
    } else if (attrKey === 'path' && attrVal) {
      cookiePath = attrVal.startsWith('/') ? attrVal : defaultPath;
    } else if (attrKey === 'max-age') {
      const secs = Number(attrVal);
      if (!Number.isNaN(secs)) {
        if (secs <= 0) {
          deleted = true;
          expiresAt = 0;
        } else {
          expiresAt = now + secs * 1000;
        }
      }
    } else if (attrKey === 'expires' && attrVal && expiresAt === null) {
      const ts = Date.parse(attrVal);
      if (!Number.isNaN(ts)) {
        expiresAt = ts;
        if (ts <= now) deleted = true;
      }
    } else if (attrKey === 'httponly') {
      httpOnly = true;
    } else if (attrKey === 'secure') {
      secure = true;
    } else if (attrKey === 'samesite' && attrVal) {
      sameSite = attrVal;
    }
  }

  return {
    name,
    value,
    domain,
    hostOnly,
    path: cookiePath,
    expiresAt,
    httpOnly,
    secure,
    sameSite,
    deleted,
    updatedAt: new Date(now).toISOString(),
  };
}

export function extractSetCookiesFromHeaders(headers?: Headers | null): string[] {
  if (!headers) return [];
  const anyHeaders = headers as unknown as { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === 'function') {
    const arr = anyHeaders.getSetCookie();
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.flatMap((h) => splitSetCookieString(h));
    }
  }
  const combined = headers.get('set-cookie');
  if (combined) {
    return splitSetCookieString(combined);
  }
  return [];
}

/**
 * Merge partial `x-hs-setproxystate` key-value segments (e.g. `SEGMENT=...,AB=...`)
 * into existing proxyState instead of discarding keys not present in the update.
 */
export function mergeProxyState(existing: string, incoming: string): string {
  if (!incoming || !incoming.trim()) return existing || '';
  const map = new Map<string, string>();

  const parseEntries = (str: string) => {
    if (!str) return;
    // Split on comma only when followed by KEY=
    const parts = str.split(/,(?=[A-Za-z0-9_-]+=)/);
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = part.slice(0, eq).trim();
      const val = part.slice(eq + 1).trim();
      if (key) map.set(key, val);
    }
  };

  parseEntries(existing);
  parseEntries(incoming);

  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
}

function base64UrlDecode(str: string): string {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const full = b64 + pad;
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(full);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder().decode(bytes);
    }
    return bin;
  }
  const maybeBuffer = (globalThis as any).Buffer;
  if (typeof maybeBuffer?.from === 'function') {
    return maybeBuffer.from(full, 'base64').toString('utf8');
  }
  return '';
}

export function decodeUserToken(token?: string | null): UserProfile | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(base64UrlDecode(parts[1]));
    let subParsed: Record<string, any> | null = null;
    if (typeof payload.sub === 'string' && payload.sub.startsWith('{')) {
      subParsed = JSON.parse(payload.sub);
    }
    return {
      type: subParsed?.type || 'guest',
      name: subParsed?.name || 'You',
      phone: subParsed?.phone || undefined,
      hId: subParsed?.hId || undefined,
      pId: subParsed?.pId || undefined,
      deviceId: subParsed?.deviceId || undefined,
      countryCode: subParsed?.countryCode || 'in',
      exp: payload.exp || undefined,
    };
  } catch {
    return null;
  }
}

export function generateHexId(): string {
  const seg = (len: number) =>
    Array.from({ length: len }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${seg(6)}-${seg(6)}-${seg(6)}-${seg(6)}`;
}

function pathMatchesRfc6265(requestPath: string, cookiePath: string): boolean {
  const reqPath = requestPath || '/';
  const cPath = cookiePath || '/';
  if (reqPath === cPath) return true;
  if (reqPath.startsWith(cPath)) {
    if (cPath.endsWith('/')) return true;
    if (reqPath[cPath.length] === '/') return true;
  }
  return false;
}

function domainMatchesRfc6265(requestHost: string, cookie: StoredCookie): boolean {
  const reqHost = requestHost.split(':')[0].toLowerCase();
  const cDom = (cookie.domain || '').split(':')[0].toLowerCase();
  if (!cDom || cDom === '__default__') return true;
  if (cookie.hostOnly) {
    return reqHost === cDom;
  }
  return reqHost === cDom || reqHost.endsWith('.' + cDom);
}

function shouldAcceptIncomingUserToken(
  currentToken: string,
  incomingToken: string,
  force = false
): boolean {
  if (!incomingToken) return false;
  if (force || !currentToken) return true;
  if (incomingToken === currentToken) return true;

  const cur = decodeUserToken(currentToken);
  const inc = decodeUserToken(incomingToken);
  const curIsAuth = Boolean(cur?.type && cur.type !== 'guest');
  const curNotExpired = !cur?.exp || cur.exp * 1000 > Date.now();
  const incIsGuest = !inc?.type || inc.type === 'guest';

  // Never downgrade an active authenticated session to a passive guest token during background loads
  if (curIsAuth && curNotExpired && incIsGuest) {
    return false;
  }
  return true;
}

export class CookieJarCore {
  storage: StorageAdapter | null;
  domain = '';
  deviceId = generateHexId();
  appLaunchCount = 1;
  userToken = '';
  proxyState = '';
  clientCacheState = '';
  cookies: Record<string, StoredCookie> = {};
  recentSetCookieEvents: SetCookieEvent[] = [];
  loaded = false;

  constructor(storage: StorageAdapter | null = null) {
    this.storage = storage;
  }

  getDomainInfo(): NormalizedDomainInfo {
    return normalizeDomainInput(this.domain);
  }

  setDomain(newDomain: string): void {
    this.domain = (newDomain || '').trim();
    const domInfo = this.getDomainInfo();
    const targetDom = domInfo.rootDomain;
    if (!targetDom) return;

    const isLocal = targetDom === 'localhost' || targetDom === '127.0.0.1';
    const nextCookies: Record<string, StoredCookie> = {};
    let changed = false;
    for (const [k, rec] of Object.entries(this.cookies)) {
      if (rec.domain === '__default__' || (!isLocal && rec.domain === 'localhost')) {
        const updated: StoredCookie = {
          ...rec,
          domain: targetDom,
          hostOnly: false,
        };
        nextCookies[this.cookieKey(updated.name, updated.domain, updated.path, false)] = updated;
        changed = true;
      } else {
        nextCookies[k] = rec;
      }
    }
    if (changed) {
      this.cookies = nextCookies;
    }
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.storage) return;
    try {
      const raw = await this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (typeof data.domain === 'string') this.domain = data.domain;
      if (data.deviceId) this.deviceId = data.deviceId;
      if (typeof data.appLaunchCount === 'number' && data.appLaunchCount >= 1) {
        this.appLaunchCount = data.appLaunchCount;
      }
      if (typeof data.userToken === 'string') this.userToken = data.userToken;
      if (typeof data.proxyState === 'string') this.proxyState = data.proxyState;
      if (typeof data.clientCacheState === 'string') this.clientCacheState = data.clientCacheState;
      if (data.cookies && typeof data.cookies === 'object') this.cookies = data.cookies;
      if (Array.isArray(data.recentSetCookieEvents)) {
        this.recentSetCookieEvents = data.recentSetCookieEvents;
      }
      this.purgeExpired();
    } catch {
      // ignore corrupt storage
    }
  }

  async save(): Promise<void> {
    if (!this.storage) return;
    try {
      await this.storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          domain: this.domain,
          deviceId: this.deviceId,
          appLaunchCount: this.appLaunchCount,
          userToken: this.userToken,
          proxyState: this.proxyState,
          clientCacheState: this.clientCacheState,
          cookies: this.cookies,
          recentSetCookieEvents: this.recentSetCookieEvents,
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  cookieKey(name: string, domain: string, path: string, hostOnly: boolean): string {
    return `${name}::${domain.toLowerCase()}::${path || '/'}::${hostOnly ? '1' : '0'}`;
  }

  purgeExpired(): void {
    const now = Date.now();
    for (const [k, c] of Object.entries(this.cookies)) {
      if (c.expiresAt !== null && c.expiresAt !== undefined && c.expiresAt <= now) {
        delete this.cookies[k];
      }
    }
  }

  recordEvent(
    sourceUrl: string,
    cookieName: string,
    action: 'set' | 'delete',
    preview: string
  ): void {
    this.recentSetCookieEvents.unshift({
      timestamp: new Date().toISOString(),
      sourceUrl,
      cookieName,
      action,
      preview: String(preview || '').slice(0, 80),
    });
    if (this.recentSetCookieEvents.length > 50) {
      this.recentSetCookieEvents.length = 50;
    }
  }

  setCookieRecord(record: StoredCookie, sourceUrl = 'manual'): void {
    if (!record?.name) return;
    const domInfo = this.getDomainInfo();
    const fallbackDom = domInfo.rootDomain || 'localhost';
    const domain = (record.domain || fallbackDom).toLowerCase();
    const path = record.path || '/';
    const hostOnly = Boolean(record.hostOnly);
    const key = this.cookieKey(record.name, domain, path, hostOnly);

    if (record.deleted) {
      delete this.cookies[key];
      // Also remove opposite hostOnly variant for same name/domain/path on deletion
      delete this.cookies[this.cookieKey(record.name, domain, path, !hostOnly)];
      this.recordEvent(sourceUrl, record.name, 'delete', '(expired/deleted)');
    } else {
      this.cookies[key] = { ...record, domain, path, hostOnly };
      this.recordEvent(sourceUrl, record.name, 'set', record.value);
    }
  }

  async ingestSetCookieHeaders(
    rawHeaders: string | string[] | null,
    sourceUrl = ''
  ): Promise<number> {
    if (!rawHeaders) return 0;
    const list = Array.isArray(rawHeaders)
      ? rawHeaders.flatMap((h) => splitSetCookieString(h))
      : splitSetCookieString(rawHeaders);

    const domInfo = this.getDomainInfo();
    const fallbackSource = sourceUrl || domInfo.webOrigin || domInfo.rootDomain;

    let count = 0;
    for (const line of list) {
      const parsed = parseSetCookie(line, fallbackSource);
      if (parsed) {
        this.setCookieRecord(parsed, sourceUrl || 'Set-Cookie');
        count++;
      }
    }
    if (count > 0) {
      this.syncProtocolStateFromCookiesAndBody();
      await this.save();
    }
    return count;
  }

  async ingestResponse(
    resHeaders: Headers | null | undefined,
    sourceUrl: string,
    responseJson?: any
  ): Promise<number> {
    const setCookies = extractSetCookiesFromHeaders(resHeaders);
    let count = 0;
    if (setCookies.length > 0) {
      count = await this.ingestSetCookieHeaders(setCookies, sourceUrl);
    }
    this.syncProtocolStateFromCookiesAndBody(resHeaders, responseJson);
    await this.save();
    return count;
  }

  async ingestRawCookieString(
    cookieHeader: string,
    domainOverride?: string,
    sourceUrl = 'manual-seed'
  ): Promise<number> {
    if (!cookieHeader) return 0;
    const domInfo = this.getDomainInfo();
    const targetDomain = (domainOverride || domInfo.rootDomain || 'localhost')
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .split(':')[0]
      .toLowerCase();
    const pairs = cookieHeader
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    let count = 0;
    for (const pair of pairs) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      this.setCookieRecord(
        {
          name,
          value,
          domain: targetDomain,
          hostOnly: false,
          path: '/',
          expiresAt: null,
          deleted: false,
          updatedAt: new Date().toISOString(),
        },
        sourceUrl
      );
      count++;
    }
    if (count > 0) {
      this.syncProtocolStateFromCookiesAndBody();
      await this.save();
    }
    return count;
  }

  getCookieValue(name: string): string | undefined {
    this.purgeExpired();
    let best: StoredCookie | null = null;
    for (const c of Object.values(this.cookies)) {
      if (c.name === name && (!best || c.updatedAt > best.updatedAt)) {
        best = c;
      }
    }
    return best?.value;
  }

  getAllCookies(targetHost?: string, targetPath = '/'): StoredCookie[] {
    this.purgeExpired();
    const host = targetHost ? targetHost.toLowerCase() : null;
    const matched: StoredCookie[] = [];

    for (const c of Object.values(this.cookies)) {
      if (host && !domainMatchesRfc6265(host, c)) continue;
      if (targetHost && !pathMatchesRfc6265(targetPath, c.path)) continue;
      matched.push(c);
    }

    // RFC 6265 §5.4 step 2: longer path first, then earlier creation/update
    matched.sort((a, b) => {
      const pathDiff = (b.path || '/').length - (a.path || '/').length;
      if (pathDiff !== 0) return pathDiff;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });

    if (!targetHost) {
      // For inspector listing without host filter, deduplicate by name keeping latest
      const byName = new Map<string, StoredCookie>();
      for (const c of matched) {
        if (!byName.has(c.name)) byName.set(c.name, c);
      }
      return Array.from(byName.values());
    }

    // When targetHost is provided, deduplicate by name (most specific path wins due to sort)
    const byName = new Map<string, StoredCookie>();
    for (const c of matched) {
      if (!byName.has(c.name)) byName.set(c.name, c);
    }
    return Array.from(byName.values());
  }

  serializeCookieHeader(targetHost?: string, targetPath = '/'): string {
    return this.getAllCookies(targetHost, targetPath)
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
  }

  setUnifiedUserToken(token: string, sourceUrl = 'token-sync', force = false): boolean {
    if (!token) return false;
    const domInfo = this.getDomainInfo();
    const cookieDom = domInfo.rootDomain || '__default__';

    if (!shouldAcceptIncomingUserToken(this.userToken, token, force)) {
      // Restore protected userUP cookie if a lower-privilege cookie just replaced it
      if (this.userToken) {
        this.setCookieRecord(
          {
            name: 'userUP',
            value: this.userToken,
            domain: cookieDom,
            hostOnly: false,
            path: '/',
            expiresAt: null,
            deleted: false,
            updatedAt: new Date().toISOString(),
          },
          'token-guard:restore'
        );
      }
      return false;
    }

    this.userToken = token;
    for (const k of Object.keys(this.cookies)) {
      if (this.cookies[k]?.name === 'userUP') {
        delete this.cookies[k];
      }
    }
    this.setCookieRecord(
      {
        name: 'userUP',
        value: token,
        domain: cookieDom,
        hostOnly: false,
        path: '/',
        expiresAt: null,
        deleted: false,
        updatedAt: new Date().toISOString(),
      },
      sourceUrl
    );
    return true;
  }

  syncProtocolStateFromCookiesAndBody(resHeaders?: Headers | null, responseJson?: any): void {
    const domInfo = this.getDomainInfo();
    const cookieDom = domInfo.rootDomain || '__default__';

    if (resHeaders) {
      const updatedTok =
        resHeaders.get('x-hs-updated-usertoken') ||
        resHeaders.get('x-hs-usertoken') ||
        resHeaders.get('x-hs-user-token');
      if (updatedTok) {
        this.setUnifiedUserToken(updatedTok, 'response-header:x-hs-usertoken');
      }
      const setProxy =
        resHeaders.get('x-hs-setproxystate') || resHeaders.get('x-hs-proxystate');
      if (setProxy) {
        this.proxyState = mergeProxyState(this.proxyState, setProxy);
      }
      const cacheState = resHeaders.get('x-hs-client-cache-state');
      if (cacheState) {
        this.clientCacheState = cacheState;
      }
    }

    const cookieUserUp = this.getCookieValue('userUP');
    if (cookieUserUp && cookieUserUp !== this.userToken) {
      this.setUnifiedUserToken(cookieUserUp, 'cookie:userUP');
    }

    const cookieDeviceId = this.getCookieValue('deviceId');
    if (cookieDeviceId) {
      this.deviceId = cookieDeviceId;
    }

    const cookieLaunchCounter = this.getCookieValue('appLaunchCounter');
    if (cookieLaunchCounter && !Number.isNaN(Number(cookieLaunchCounter))) {
      this.appLaunchCount = Math.max(this.appLaunchCount, Number(cookieLaunchCounter));
    }

    const userIdentity =
      responseJson?.success?.widget_wrapper?.widget?.data?.user_identity ||
      responseJson?.widget_wrapper?.widget?.data?.user_identity;

    if (userIdentity && typeof userIdentity === 'string') {
      this.setUnifiedUserToken(userIdentity, 'verifyOtp:user_identity', true);
      const nowIso = new Date().toISOString();
      const decoded = decodeUserToken(userIdentity);
      if (decoded?.hId && !this.getCookieValue('userHID')) {
        this.setCookieRecord(
          {
            name: 'userHID',
            value: decoded.hId,
            domain: cookieDom,
            hostOnly: false,
            path: '/',
            expiresAt: null,
            deleted: false,
            updatedAt: nowIso,
          },
          'verifyOtp:user_identity'
        );
      }
      if (decoded?.pId && !this.getCookieValue('userPID')) {
        this.setCookieRecord(
          {
            name: 'userPID',
            value: decoded.pId,
            domain: cookieDom,
            hostOnly: false,
            path: '/',
            expiresAt: null,
            deleted: false,
            updatedAt: nowIso,
          },
          'verifyOtp:user_identity'
        );
      }
    }
  }

  incrementLaunchCount(): number {
    this.appLaunchCount += 1;
    const domInfo = this.getDomainInfo();
    this.setCookieRecord(
      {
        name: 'appLaunchCounter',
        value: String(this.appLaunchCount),
        domain: domInfo.rootDomain || 'localhost',
        hostOnly: false,
        path: '/',
        expiresAt: null,
        deleted: false,
        updatedAt: new Date().toISOString(),
      },
      'client:launch'
    );
    return this.appLaunchCount;
  }

  buildRequestHeaders(options: {
    refererPath?: string;
    hasBody?: boolean;
    targetHost?: string;
    targetPath?: string;
    extraHeaders?: Record<string, string>;
  } = {}): Record<string, string> {
    const {
      refererPath = '/in/home',
      hasBody = false,
      targetHost,
      targetPath = '/',
      extraHeaders = {},
    } = options;
    const reqId = generateHexId();
    const domInfo = this.getDomainInfo();
    const baseOrigin = domInfo.webOrigin || 'https://localhost';

    const decoded = decodeUserToken(this.userToken);
    const countryCode = this.getCookieValue('userCountryCode') || decoded?.countryCode || 'in';
    const acceptLang = this.getCookieValue('SELECTED__LANGUAGE') || 'eng';

    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*',
      'accept-language': acceptLang,
      'cache-control': 'no-cache',
      pragma: 'no-cache',
      priority: 'u=1, i',
      'sec-ch-ua': '"Chromium";v="158", "Not.A/Brand";v="24", "Microsoft Edge";v="158"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-country-code': countryCode,
      'x-hs-accept-language': acceptLang,
      'x-hs-app': '261203000',
      'x-hs-client': DEFAULT_HS_CLIENT,
      'x-hs-client-targeting': `ad_id:${this.deviceId};user_lat:false;`,
      'x-hs-device-id': this.deviceId,
      'x-hs-is-retry': 'false',
      'x-hs-platform': 'web',
      'x-hs-request-id': reqId,
      'x-hs-retry-count': '0',
      'x-request-id': reqId,
      'User-Agent': DEFAULT_USER_AGENT,
      Referer: refererPath.startsWith('http') ? refererPath : `${baseOrigin}${refererPath}`,
    };

    if (hasBody) {
      headers['content-type'] = 'application/json';
    }
    if (this.clientCacheState) {
      headers['x-hs-client-cache-state'] = this.clientCacheState;
    }
    if (this.userToken) headers['x-hs-usertoken'] = this.userToken;
    if (this.proxyState) headers['x-hs-proxystate'] = this.proxyState;

    // Support comma/semicolon-separated cookie names in x-hs-setproxystate-ud (e.g. "loc")
    const udHeaderRaw = this.getCookieValue('x-hs-setproxystate-ud') || 'loc';
    const udKeys = udHeaderRaw
      .split(/[,;]/)
      .map((k) => k.trim())
      .filter(Boolean);
    const udParts: string[] = [];
    for (const k of udKeys) {
      const val = this.getCookieValue(k);
      if (val) {
        let decodedVal = val;
        try {
          decodedVal = decodeURIComponent(val);
        } catch {
          decodedVal = val;
        }
        udParts.push(`${k}=${decodedVal}`);
      }
    }
    if (udParts.length > 0) {
      headers['x-hs-proxystate-ud'] = udParts.join('; ');
    }

    const cookieStr = this.serializeCookieHeader(targetHost, targetPath);
    if (cookieStr) {
      headers.Cookie = cookieStr;
    }

    return { ...headers, ...extraHeaders };
  }

  buildDocumentNavigationHeaders(targetHost?: string, targetPath = '/in'): Record<string, string> {
    const cookieStr = this.serializeCookieHeader(targetHost, targetPath);
    return {
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
      'sec-ch-ua': '"Chromium";v="158", "Not.A/Brand";v="24", "Microsoft Edge";v="158"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'none',
      'User-Agent': DEFAULT_USER_AGENT,
      ...(cookieStr ? { Cookie: cookieStr } : {}),
    };
  }

  buildStreamHeaders(targetHost?: string, targetPath = '/'): Record<string, string> {
    const domInfo = this.getDomainInfo();
    const origin = domInfo.webOrigin || 'https://localhost';
    const cookieStr = this.serializeCookieHeader(targetHost, targetPath);
    return {
      ...(cookieStr ? { Cookie: cookieStr } : {}),
      Referer: `${origin}/`,
      Origin: origin,
      'User-Agent': DEFAULT_USER_AGENT,
    };
  }

  getSummary(): SessionSnapshot {
    const active = this.getAllCookies();
    const domInfo = this.getDomainInfo();
    return {
      domain: this.domain,
      webHost: domInfo.webHost,
      rootDomain: domInfo.rootDomain,
      deviceId: this.deviceId,
      appLaunchCount: this.appLaunchCount,
      hasUserToken: Boolean(this.userToken),
      hasProxyState: Boolean(this.proxyState),
      userTokenPreview: this.userToken ? `${this.userToken.slice(0, 28)}...` : '',
      userProfile: decodeUserToken(this.userToken),
      cookieCount: active.length,
      cookies: active,
      recentSetCookieEvents: this.recentSetCookieEvents,
    };
  }

  async clear(): Promise<void> {
    this.cookies = {};
    this.userToken = '';
    this.proxyState = '';
    this.clientCacheState = '';
    this.appLaunchCount = 1;
    this.deviceId = generateHexId();
    this.recentSetCookieEvents = [];
    await this.save();
  }
}
