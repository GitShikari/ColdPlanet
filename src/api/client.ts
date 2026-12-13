import { NativeModules, Platform } from 'react-native';
import {
  clientCookieJar,
  isDomainConfigured,
  mergeProxyState,
  normalizeDomainInput,
  SessionSnapshot,
} from './cookieJar';
import { parseBffTextPayload, parseWatchPage } from './bffParser';

export interface AppConfig {
  domain: string;
}

export interface HlsVariant {
  label: string;
  width: number;
  height: number;
  bandwidth: number;
  uri: string;
}

export class DomainNotConfiguredError extends Error {
  constructor() {
    super('Live API domain is not configured. Enter your website domain in Settings.');
    this.name = 'DomainNotConfiguredError';
  }
}

export const CLIENT_CAPABILITIES_JSON = JSON.stringify({
  ads: ['non_ssai'],
  audio_channel: ['stereo'],
  container: ['fmp4', 'fmp4br', 'ts'],
  dvr: ['short'],
  dynamic_range: ['sdr'],
  encryption: ['widevine', 'plain'],
  ladder: ['web', 'tv', 'phone'],
  package: ['dash', 'hls'],
  resolution: ['sd', 'hd', 'fhd'],
  video_codec: ['h265', 'h264'],
  video_codec_non_secure: ['h265', 'h264'],
});

export const WATCH_CAPABILITIES_JSON = JSON.stringify({
  ads: ['non_ssai'],
  audio_channel: ['stereo'],
  container: ['fmp4', 'fmp4br', 'ts'],
  dvr: ['short'],
  dynamic_range: ['sdr'],
  encryption: ['widevine', 'plain'],
  ladder: ['web', 'tv', 'phone'],
  package: ['', 'hls'],
  resolution: ['sd', 'hd', 'fhd'],
  video_codec: ['h265', 'h264'],
  video_codec_non_secure: ['h265', 'h264'],
});

export const DRM_PARAMETERS_JSON = JSON.stringify({
  hdcp_version: ['HDCP_V2_2'],
  widevine_security_level: ['SW_SECURE_DECODE'],
  playready_security_level: [],
});

export function getInitialConfig(): AppConfig {
  const envDomain = (process.env.EXPO_PUBLIC_API_DOMAIN || '').trim();
  return {
    domain: envDomain,
  };
}

/**
 * Normalize relative BFF page/widget paths or slug paths into a clean `/v2/...` path
 * without duplicating `/v2/v2` or corrupting existing query parameters.
 */
export function normalizeBffSubPath(
  inputPathOrSlug: string,
  extraQuery?: Record<string, string>
): string {
  let clean = inputPathOrSlug.trim();
  if (/^https?:\/\//i.test(clean)) {
    const u = new URL(clean);
    clean = `${u.pathname}${u.search}`;
  }

  clean = clean.replace(/^\/api\/internal\/bff/, '');
  if (!clean.startsWith('/')) clean = '/' + clean;

  if (!clean.startsWith('/v2/')) {
    clean = `/v2/slugs${clean}`;
  }

  if (extraQuery && Object.keys(extraQuery).length > 0) {
    const urlObj = new URL('https://placeholder.local' + clean);
    for (const [k, v] of Object.entries(extraQuery)) {
      if (v !== undefined && v !== null && !urlObj.searchParams.has(k)) {
        urlObj.searchParams.set(k, v);
      }
    }
    return `${urlObj.pathname}${urlObj.search}`;
  }

  return clean;
}

/**
 * Parse `#EXT-X-STREAM-INF` entries from a live HLS master playlist
 * so Quality selection can switch directly to a variant playlist.
 */
export function parseHlsMasterVariants(manifestText: string, masterUrl: string): HlsVariant[] {
  if (!manifestText || !manifestText.includes('#EXTM3U')) return [];
  const lines = manifestText.split(/\r?\n/);
  const variants: HlsVariant[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
    const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;
    const width = resMatch ? Number(resMatch[1]) : 0;
    const height = resMatch ? Number(resMatch[2]) : 0;

    // Find next non-empty, non-comment URI line
    let uriLine = '';
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith('#')) continue;
      uriLine = next;
      i = j;
      break;
    }

    if (!uriLine) continue;

    try {
      const absUri = new URL(uriLine, masterUrl).toString();
      const label = height ? `${height}p` : `${Math.round(bandwidth / 1000)} kbps`;
      variants.push({ label, width, height, bandwidth, uri: absUri });
    } catch {
      // ignore invalid URL
    }
  }

  variants.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  return variants;
}

export class BffApiClient {
  config: AppConfig = getInitialConfig();

  async request(
    pathOrSlug: string,
    options: {
      method?: 'GET' | 'POST';
      body?: any;
      refererPath?: string;
      extraQuery?: Record<string, string>;
      preferredTemplate?: string;
    } = {}
  ): Promise<{ data: any; session: SessionSnapshot }> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);

    if (!isDomainConfigured(this.config.domain)) {
      throw new DomainNotConfiguredError();
    }

    const domInfo = normalizeDomainInput(this.config.domain);
    const method = options.method || 'GET';
    const bodyString =
      options.body !== undefined && options.body !== null
        ? typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body)
        : undefined;

    let fullUrl = '';
    let targetHost = domInfo.webHost;
    let targetPath = '/';

    if (/^https?:\/\//i.test(pathOrSlug.trim())) {
      const rawUrl = pathOrSlug.trim().replace(/ENV_API\.com/gi, domInfo.rootDomain);
      const parsed = new URL(rawUrl);
      fullUrl = parsed.toString();
      targetHost = parsed.host;
      targetPath = parsed.pathname;
    } else {
      const subPath = normalizeBffSubPath(pathOrSlug, options.extraQuery);
      fullUrl = `${domInfo.webOrigin}/api/internal/bff${subPath}`;
      targetPath = `/api/internal/bff${subPath.split('?')[0]}`;
    }

    const headers = clientCookieJar.buildRequestHeaders({
      refererPath: options.refererPath || '/in/home',
      hasBody: Boolean(bodyString),
      targetHost,
      targetPath,
    });

    const res = await fetch(fullUrl, {
      method,
      headers,
      body: bodyString,
      credentials: 'omit',
    });

    const effectiveUrl = res.url || fullUrl;
    const rawText = await res.text();
    let data: any;
    try {
      data = parseBffTextPayload(rawText, options.preferredTemplate);
    } catch {
      data = { raw: rawText };
    }

    await clientCookieJar.ingestResponse(res.headers, effectiveUrl, data);

    if (!res.ok) {
      const apiMsg =
        data?.errors?.[0]?.message ||
        data?.error?.message ||
        data?.message ||
        `API returned HTTP ${res.status}`;
      throw new Error(apiMsg);
    }

    return { data, session: clientCookieJar.getSummary() };
  }

  /**
   * Resolve a playable Watch page for any content type (movies, shows, sports, clips).
   * Tries each request shape the web player uses, in order, and returns the first
   * response that carries a stream URL:
   *   1. GET  <watch slug>   HLS-preferred capabilities (plain streams)
   *   2. POST /v2/start      watch deeplink, DASH + Widevine capabilities
   *   3. GET  <watch slug>   DASH + Widevine capabilities
   * Every attempt goes through `request()`, so it sends the jar's cookies /
   * usertoken / proxystate and ingests whatever the response refreshes.
   * If nothing is playable, the first response (with its player error) is returned.
   */
  async resolveWatch(target: {
    pageSlug?: string;
    pageUrl?: string;
    lang?: string | null;
  }): Promise<{ data: any; session: SessionSnapshot; via: string }> {
    const { pageSlug, pageUrl, lang } = target;
    const baseTarget = pageSlug || pageUrl;
    if (!baseTarget) throw new Error('No Watch URL provided');
    const refererPath = (pageSlug || '/in/home').split('?')[0];

    const getWatch = (capabilities: string) => {
      const extraQuery: Record<string, string> = {
        client_capabilities: capabilities,
        drm_parameters: DRM_PARAMETERS_JSON,
        request_features: 'consent_supported',
      };
      if (lang) extraQuery.lang = lang;
      return this.request(baseTarget, {
        method: 'GET',
        refererPath,
        preferredTemplate: 'WatchPage',
        extraQuery,
      });
    };

    const postStart = async () => {
      let slug = (pageSlug || '').trim();
      if (/^https?:\/\//i.test(slug)) {
        const u = new URL(slug);
        slug = `${u.pathname}${u.search}`;
      }
      slug = slug.replace(/^\/api\/internal\/bff/, '').replace(/^\/v2\/slugs/, '');
      if (!slug.startsWith('/')) slug = '/' + slug;
      const params = [
        `client_capabilities=${encodeURIComponent(CLIENT_CAPABILITIES_JSON)}`,
        `drm_parameters=${encodeURIComponent(DRM_PARAMETERS_JSON)}`,
        'request_features=consent_supported',
      ];
      if (lang) params.push(`lang=${encodeURIComponent(lang)}`);
      await clientCookieJar.load();
      return this.request('/v2/start', {
        method: 'POST',
        body: {
          deeplink_url: `${slug}${slug.includes('?') ? '&' : '?'}${params.join('&')}`,
          app_launch_count: clientCookieJar.appLaunchCount,
        },
        refererPath,
        preferredTemplate: 'WatchPage',
      });
    };

    const attempts: { via: string; run: () => Promise<{ data: any; session: SessionSnapshot }> }[] = [
      { via: 'GET watch (HLS)', run: () => getWatch(WATCH_CAPABILITIES_JSON) },
      ...(pageSlug ? [{ via: 'POST start (DASH/Widevine)', run: postStart }] : []),
      { via: 'GET watch (DASH/Widevine)', run: () => getWatch(CLIENT_CAPABILITIES_JSON) },
    ];

    const hasStream = (data: any) => {
      const p = parseWatchPage(data);
      return Boolean(p.streamUrl || p.fallbackUrl);
    };

    let first: { data: any; session: SessionSnapshot; via: string } | null = null;
    let firstError: unknown = null;
    for (const attempt of attempts) {
      try {
        const res = await attempt.run();
        const result = { ...res, via: attempt.via };
        if (hasStream(res.data)) return result;
        if (!first) first = result;
      } catch (err) {
        if (!firstError) firstError = err;
      }
    }
    if (first) return { ...first, session: clientCookieJar.getSummary() };
    throw firstError || new Error('Failed to load stream');
  }

  /** Resolve a Widevine licence URL and the headers the licence request should carry. */
  buildDrmLicense(rawLicenseUrl?: string): { licenseServer: string; headers: Record<string, string> } | null {
    if (!rawLicenseUrl) return null;
    const domInfo = normalizeDomainInput(this.config.domain);
    const licenseServer = domInfo.rootDomain
      ? rawLicenseUrl.replace(/ENV_API\.com/gi, domInfo.rootDomain)
      : rawLicenseUrl;
    // Mirrors the web player's licence call (license_fetch_first/second.txt): a plain
    // cross-origin POST of the raw Widevine challenge with no cookies or usertoken.
    // The token in the URL is the only credential.
    const origin = domInfo.webOrigin || 'https://localhost';
    const ua = clientCookieJar.buildStreamHeaders()['User-Agent'];
    return {
      licenseServer,
      headers: {
        Accept: '*/*',
        Origin: origin,
        Referer: `${origin}/`,
        ...(ua ? { 'User-Agent': ua } : {}),
      },
    };
  }

  async getSession(): Promise<SessionSnapshot> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);
    return clientCookieJar.getSummary();
  }

  async updateConfig(next: AppConfig): Promise<SessionSnapshot> {
    this.config = next;
    await clientCookieJar.load();
    clientCookieJar.setDomain(next.domain.trim());
    await clientCookieJar.save();
    return clientCookieJar.getSummary();
  }

  async bootstrapSession(): Promise<SessionSnapshot> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);

    if (!isDomainConfigured(this.config.domain)) {
      throw new DomainNotConfiguredError();
    }

    const domInfo = normalizeDomainInput(this.config.domain);
    const launchCount = clientCookieJar.incrementLaunchCount();

    // 1. Hit landing page directly to capture initial/refreshed Set-Cookie headers
    const landingUrl = `${domInfo.webOrigin}/in`;
    try {
      const landingRes = await fetch(landingUrl, {
        method: 'GET',
        headers: clientCookieJar.buildDocumentNavigationHeaders(domInfo.webHost, '/in'),
        credentials: 'omit',
      });
      await clientCookieJar.ingestResponse(
        landingRes.headers,
        landingRes.url || landingUrl,
        null
      );
    } catch {
      // Proceed to BFF start even if HTML landing page fails or resets
    }

    // 2. Hit /api/internal/bff/v2/start to capture refreshed tokens & cookies
    const startUrl = `${domInfo.webOrigin}/api/internal/bff/v2/start`;
    const deeplink = `/in/home?client_capabilities=${encodeURIComponent(
      CLIENT_CAPABILITIES_JSON
    )}&drm_parameters=${encodeURIComponent(DRM_PARAMETERS_JSON)}`;
    const startBody = JSON.stringify({
      deeplink_url: deeplink,
      app_launch_count: launchCount,
    });
    const startRes = await fetch(startUrl, {
      method: 'POST',
      headers: clientCookieJar.buildRequestHeaders({
        refererPath: '/in/home',
        hasBody: true,
        targetHost: domInfo.webHost,
        targetPath: '/api/internal/bff/v2/start',
      }),
      body: startBody,
      credentials: 'omit',
    });
    const startText = await startRes.text();
    let startJson: any = null;
    try {
      startJson = parseBffTextPayload(startText, 'LandingPage');
    } catch {
      startJson = null;
    }
    await clientCookieJar.ingestResponse(
      startRes.headers,
      startRes.url || startUrl,
      startJson
    );

    return clientCookieJar.getSummary();
  }

  async getWebViewBootstrapPayload(): Promise<{
    startUrl: string;
    rootDomain: string;
    cookieHeader: string;
    cookies: { name: string; value: string }[];
  }> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);
    const domInfo = normalizeDomainInput(this.config.domain);
    const matching = clientCookieJar.getAllCookies(domInfo.webHost, '/in');
    return {
      startUrl: domInfo.webOrigin ? `${domInfo.webOrigin}/in` : '',
      rootDomain: domInfo.rootDomain,
      cookieHeader: clientCookieJar.serializeCookieHeader(domInfo.webHost, '/in'),
      cookies: matching.map((c) => ({ name: c.name, value: c.value })),
    };
  }

  async ingestBackgroundWebCapture(payload: {
    cookieString?: string;
    userToken?: string;
    proxyState?: string;
    clientCacheState?: string;
    sourceUrl?: string;
  }): Promise<SessionSnapshot> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);
    const domInfo = normalizeDomainInput(this.config.domain);
    const cookieDomain = domInfo.rootDomain || '__default__';
    const src = payload.sourceUrl || 'bg-webview:sync';

    if (payload.cookieString) {
      await clientCookieJar.ingestRawCookieString(payload.cookieString, cookieDomain, src);
    }
    if (payload.userToken) {
      clientCookieJar.setUnifiedUserToken(payload.userToken, `${src}:usertoken`, false);
    }
    if (payload.proxyState) {
      clientCookieJar.proxyState = mergeProxyState(
        clientCookieJar.proxyState,
        payload.proxyState
      );
    }
    if (payload.clientCacheState) {
      clientCookieJar.clientCacheState = payload.clientCacheState;
    }

    clientCookieJar.syncProtocolStateFromCookiesAndBody();
    await clientCookieJar.save();
    return clientCookieJar.getSummary();
  }

  async seedSession(payload: {
    rawCookieString?: string;
    setCookieLines?: string[];
    userToken?: string;
    proxyState?: string;
  }): Promise<SessionSnapshot> {
    await clientCookieJar.load();
    const domInfo = normalizeDomainInput(this.config.domain);
    const cookieDomain = domInfo.rootDomain || 'localhost';

    if (payload.rawCookieString) {
      await clientCookieJar.ingestRawCookieString(payload.rawCookieString, cookieDomain);
    }
    if (payload.setCookieLines?.length) {
      await clientCookieJar.ingestSetCookieHeaders(
        payload.setCookieLines,
        domInfo.webOrigin ? `${domInfo.webOrigin}/` : cookieDomain
      );
    }
    if (payload.userToken) {
      clientCookieJar.userToken = payload.userToken;
      clientCookieJar.setCookieRecord(
        {
          name: 'userUP',
          value: payload.userToken,
          domain: cookieDomain,
          hostOnly: false,
          path: '/',
          expiresAt: null,
          deleted: false,
          updatedAt: new Date().toISOString(),
        },
        'manual-token-seed'
      );
    }
    if (payload.proxyState) {
      clientCookieJar.proxyState = payload.proxyState;
    }
    clientCookieJar.syncProtocolStateFromCookiesAndBody();
    await clientCookieJar.save();
    return clientCookieJar.getSummary();
  }

  async clearSession(): Promise<SessionSnapshot> {
    await clientCookieJar.clear();
    if (Platform.OS !== 'web') {
      try {
        (NativeModules as any)?.Networking?.clearCookies?.(() => {});
      } catch {
        // ignore if unavailable
      }
    }
    return clientCookieJar.getSummary();
  }

  /**
   * Pre-flight live `.m3u8` URL to capture CDN `Set-Cookie` (e.g. Akamai `hdntl`)
   * across redirects and parse quality variants from the master playlist.
   */
  async preparePlayableStream(
    rawStreamUrl: string,
    fallbackStreamUrl?: string
  ): Promise<{
    uri: string;
    fallbackUri: string;
    headers: Record<string, string>;
    variants: HlsVariant[];
    session: SessionSnapshot;
  }> {
    await clientCookieJar.load();
    clientCookieJar.setDomain(this.config.domain);
    const domInfo = normalizeDomainInput(this.config.domain);

    const normalizeUrl = (u?: string) => {
      if (!u) return '';
      return domInfo.rootDomain ? u.replace(/ENV_API\.com/gi, domInfo.rootDomain) : u;
    };

    const primaryUri = normalizeUrl(rawStreamUrl);
    const fallbackUri = normalizeUrl(fallbackStreamUrl);
    const targetUrl = primaryUri || fallbackUri;

    if (!targetUrl) {
      throw new Error('No stream URL was returned by the Watch API.');
    }

    let finalUrl = targetUrl;
    let finalHost = '';
    let finalPath = '/';
    let variants: HlsVariant[] = [];

    try {
      const parsedInitial = new URL(targetUrl);
      finalHost = parsedInitial.host;
      finalPath = parsedInitial.pathname;

      const preflight = await fetch(targetUrl, {
        method: 'GET',
        headers: clientCookieJar.buildStreamHeaders(parsedInitial.host, parsedInitial.pathname),
        credentials: 'omit',
      });

      finalUrl = preflight.url || targetUrl;
      const parsedFinal = new URL(finalUrl);
      finalHost = parsedFinal.host;
      finalPath = parsedFinal.pathname;

      await clientCookieJar.ingestResponse(preflight.headers, finalUrl, null);

      if (preflight.ok) {
        const text = await preflight.text();
        if (text.includes('#EXTM3U')) {
          variants = parseHlsMasterVariants(text, finalUrl);
        }
      }
    } catch {
      // Allow native player to still attempt stream playback
    }

    return {
      uri: finalUrl,
      fallbackUri,
      headers: clientCookieJar.buildStreamHeaders(finalHost || undefined, finalPath),
      variants,
      session: clientCookieJar.getSummary(),
    };
  }
}

export const bffClient = new BffApiClient();
