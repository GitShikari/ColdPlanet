import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  CookieJarCore,
  isDomainConfigured,
  normalizeDomainInput,
  splitSetCookieString,
  mergeProxyState,
} from '../src/api/cookieJarCore.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    async getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    async setItem(k, v) {
      map.set(k, v);
    },
  };
}

function extractJsonObjects(raw) {
  const afterFetch = raw.indexOf(');');
  const text = afterFetch >= 0 ? raw.slice(afterFetch + 2) : raw;
  const parsed = [];
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf('{', i);
    if (start === -1) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = start; j < text.length; j++) {
      const ch = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else {
        if (ch === '"') inString = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
    }
    if (end === -1) break;
    const candidate = text.slice(start, end + 1);
    try {
      parsed.push(JSON.parse(candidate));
    } catch {
      // ignore invalid fragment
    }
    i = end + 1;
  }
  return parsed;
}

function loadDumpJson(filename, preferredTemplate) {
  const raw = fs.readFileSync(path.resolve(filename), 'utf8');
  const parsed = extractJsonObjects(raw);
  assert.ok(parsed.length > 0, `Expected JSON response in ${filename}`);
  if (preferredTemplate) {
    const match = parsed.find((p) => {
      const pageTpl = p?.success?.page?.template;
      if (pageTpl === preferredTemplate) return true;
      const spaces = p?.success?.page?.spaces || {};
      return Object.values(spaces).some((sp) =>
        (sp?.widget_wrappers || []).some((w) => w?.template === preferredTemplate)
      );
    });
    if (match) return match;
  }
  return parsed[parsed.length - 1];
}

async function testDomainAndRfc6265CookieJar() {
  console.log('1. Testing domain normalization, RFC-6265 CookieJarCore & proxyState merge...');

  assert.equal(isDomainConfigured(''), false);
  assert.equal(isDomainConfigured('ENV_API.com'), false);
  assert.equal(isDomainConfigured('https://ENV_API.com'), false);
  assert.equal(isDomainConfigured('example.com'), true);

  const d1 = normalizeDomainInput('example.com');
  const d2 = normalizeDomainInput('www.example.com');
  const d3 = normalizeDomainInput('https://www.example.com/in');
  for (const d of [d1, d2, d3]) {
    assert.equal(d.rootDomain, 'example.com');
    assert.equal(d.webHost, 'www.example.com');
    assert.equal(d.webOrigin, 'https://www.example.com');
    assert.equal(d.imageHost, 'img.example.com');
  }

  const dApi = normalizeDomainInput('api.example.com');
  assert.equal(dApi.rootDomain, 'example.com');

  const dLocal = normalizeDomainInput('127.0.0.1:4000');
  assert.ok(dLocal.webHost.includes('127.0.0.1:4000'));
  assert.ok(dLocal.webOrigin.startsWith('http://'));

  const rawJoined =
    'sessionA=alpha1; Path=/; Expires=Wed, 09 Dec 2030 20:22:52 GMT; HttpOnly, ' +
    'deviceId=abc-123-def-456; Domain=.example.com; Path=/; Secure, ' +
    'tempFlag=bye; Path=/; Max-Age=0, ' +
    'rootCookie=root_val; Path=/, ' +
    'bffCookie=bff_val; Path=/api/internal/bff, ' +
    'scoped=root_dup; Path=/, ' +
    'scoped=bff_dup; Path=/api/internal/bff, ' +
    'otherPath=nope; Path=/other';

  const split = splitSetCookieString(rawJoined);
  assert.equal(split.length, 8, 'Should split into 8 Set-Cookie entries despite Expires comma');

  const storage = createMemoryStorage();
  const jar = new CookieJarCore(storage);
  jar.domain = 'example.com';
  await jar.ingestSetCookieHeaders(split, 'https://www.example.com/api/internal/bff/v2/start');

  assert.equal(jar.getCookieValue('sessionA'), 'alpha1');
  assert.equal(jar.getCookieValue('deviceId'), 'abc-123-def-456');
  assert.equal(jar.getCookieValue('tempFlag'), undefined, 'Max-Age=0 cookie should be deleted');

  // Longest-path-first sorting, most-specific path precedence & exclusion of non-matching paths
  const bffHeaders = jar.buildRequestHeaders({
    targetHost: 'www.example.com',
    targetPath: '/api/internal/bff/v2/start',
  });
  const bffIdx = bffHeaders.Cookie.indexOf('bffCookie=bff_val');
  const rootIdx = bffHeaders.Cookie.indexOf('rootCookie=root_val');
  assert.ok(bffIdx !== -1 && rootIdx !== -1 && bffIdx < rootIdx, 'Longer Path cookie must precede shorter Path');
  assert.ok(bffHeaders.Cookie.includes('scoped=bff_dup'), 'Most specific path cookie should win');
  assert.ok(!bffHeaders.Cookie.includes('otherPath=nope'), 'Non-matching Path cookie must be omitted');

  const rootHeaders = jar.buildRequestHeaders({
    targetHost: 'www.example.com',
    targetPath: '/in/home',
  });
  assert.ok(!rootHeaders.Cookie.includes('bffCookie=bff_val'), 'BFF-scoped cookie must not leak to /in/home');
  assert.ok(rootHeaders.Cookie.includes('scoped=root_dup'));

  // Comma- and semicolon-separated x-hs-setproxystate-ud keys
  await jar.ingestRawCookieString(
    'x-hs-setproxystate-ud=loc; loc=EOPF5dgG%2Btest%3D%3D; userUP=tok123',
    'example.com'
  );
  const headers = jar.buildRequestHeaders({ targetHost: 'www.example.com', targetPath: '/' });
  assert.equal(headers['x-hs-device-id'], 'abc-123-def-456');
  assert.equal(headers['x-hs-usertoken'], 'tok123');
  assert.equal(headers['x-hs-proxystate-ud'], 'loc=EOPF5dgG+test==');

  // mergeProxyState preserves untouched keys while updating changed keys
  const merged = mergeProxyState('SEGMENT=abc,AB=def,LOCATION=old', 'LOCATION=new,COHORT=xyz');
  assert.ok(merged.includes('SEGMENT=abc'));
  assert.ok(merged.includes('AB=def'));
  assert.ok(merged.includes('LOCATION=new'));
  assert.ok(!merged.includes('LOCATION=old'));
  assert.ok(merged.includes('COHORT=xyz'));

  // Host-only vs Domain=.example.com isolation
  const streamHeaders = jar.buildStreamHeaders('cdn.example.com');
  assert.ok(streamHeaders.Cookie.includes('deviceId=abc-123-def-456'));
  assert.ok(!streamHeaders.Cookie.includes('sessionA=alpha1'), 'Host-only www cookie must not leak to cdn subdomain');
  assert.equal(streamHeaders.Referer, 'https://www.example.com/');

  // Persistence round-trip
  const jarReloaded = new CookieJarCore(storage);
  await jarReloaded.load();
  assert.equal(jarReloaded.getCookieValue('sessionA'), 'alpha1');
  const hdrs = jarReloaded.buildRequestHeaders({ targetHost: 'www.example.com', targetPath: '/v2/start' });
  assert.equal(hdrs.priority, 'u=1, i');
  assert.ok(hdrs['sec-ch-ua']?.includes('Microsoft Edge'));
  assert.equal(hdrs['sec-fetch-mode'], 'cors');

  const navHdrs = jarReloaded.buildDocumentNavigationHeaders('www.example.com', '/in');
  assert.equal(navHdrs['sec-fetch-dest'], 'document');
  assert.equal(navHdrs['sec-fetch-mode'], 'navigate');
  assert.ok(navHdrs.Cookie.includes('sessionA=alpha1'));

  console.log('   PASS: Domain normalization, RFC-6265 CookieJarCore & persistence verified');
}

const testDeviceId = '000000-000000-000000-000001';
const testHouseholdId = 'test-household';
const testProfileId = 'test-profile';

function testToken(type, expiry, signature) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({
    sub: JSON.stringify({ type, name: type === 'phone' ? 'Test Viewer' : 'Guest', hId: testHouseholdId, pId: testProfileId }),
    exp: Math.floor(Date.now() / 1000) + expiry,
  })}.${signature}`;
}

async function testSessionAndTokenSync() {
  console.log('2. Testing guest startup, session import and token refresh protection...');
  const storage = createMemoryStorage();
  const jar = new CookieJarCore(storage);
  await jar.load();
  jar.setDomain('example.com');
  assert.equal(jar.getSummary().hasUserToken, false);
  assert.equal(jar.getSummary().cookieCount, 0);

  const auth = testToken('phone', 3600, 'test-initial');
  const guest = testToken('guest', 3600, 'test-guest');
  const refreshed = testToken('phone', 7200, 'test-refreshed');
  await jar.ingestRawCookieString('x-hs-setproxystate-ud=loc; loc=test-location', 'example.com');
  jar.proxyState = 'SEGMENT=test-segment';
  jar.clientCacheState = 'FT=test-state';
  assert.equal(jar.setUnifiedUserToken(auth, 'test:import', true), true);

  const headers = jar.buildRequestHeaders({ targetHost: 'www.example.com', targetPath: '/api/internal/bff/v2/slugs/in/explore' });
  assert.equal(headers['x-hs-usertoken'], auth);
  assert.ok(headers['x-hs-proxystate']?.includes('SEGMENT='));
  assert.ok(headers['x-hs-proxystate-ud']?.includes('loc='));
  assert.equal(headers['x-hs-client-cache-state'], 'FT=test-state');
  assert.equal(jar.getSummary().userProfile?.name, 'Test Viewer');
  assert.equal(jar.setUnifiedUserToken(guest, 'bg-webview:/in', false), false);
  assert.equal(jar.getCookieValue('userUP'), auth);
  assert.equal(jar.setUnifiedUserToken(refreshed, 'response-header:x-hs-updated-usertoken', false), true);
  assert.equal(jar.getCookieValue('userUP'), refreshed);

  await jar.clear();
  const reloaded = new CookieJarCore(storage);
  await reloaded.load();
  assert.equal(reloaded.getSummary().hasUserToken, false);
  assert.equal(reloaded.getSummary().cookieCount, 0);
  console.log('   PASS: Guest startup, session import, refresh and logout verified');
}

async function testDirectHttpSetCookieFlow() {
  console.log('3. Testing direct client-to-upstream Set-Cookie flow across all 12 .txt dumps...');

  const startLoginJson = loadDumpJson('start_login.txt', 'OnboardingPage');
  const sendOtpJson = loadDumpJson('send_otp.txt');
  const verifyOtpJson = loadDumpJson('verify_otp.txt');
  const homeJson = loadDumpJson('home.txt', 'LandingPage');
  const moviesJson = loadDumpJson('movies.txt', 'LandingPage');
  const showsJson = loadDumpJson('shows.txt', 'LandingPage');
  const sportsJson = loadDumpJson('sports.txt', 'LandingPage');
  const exploreJson = loadDumpJson('explore.txt', 'ExplorePage');
  const searchQueryJson = loadDumpJson('search_query.txt', 'SearchPage');
  const movieDetailsJson = loadDumpJson('movie_details.txt', 'DesktopDetailsPage');
  const seriesDetailsJson = loadDumpJson('web_series_details.txt', 'DesktopDetailsPage');
  const watchJson = loadDumpJson('m3u8_link.txt', 'PlayerWidget');

  const refreshedServerToken = testToken('phone', 7200, 'test-background-refresh');
  verifyOtpJson.success.widget_wrapper.widget.data.user_identity = testToken('phone', 3600, 'test-otp');

  const receivedCookies = {};
  const receivedUserTokens = {};
  const receivedPaths = [];
  let serverPort = 0;

  const upstream = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${serverPort}`);
    const fullPath = u.pathname + u.search;
    receivedPaths.push(fullPath);
    receivedCookies[fullPath] = req.headers.cookie || '';
    receivedUserTokens[fullPath] = req.headers['x-hs-usertoken'] || '';

    const exp1Day = new Date(Date.now() + 86400 * 1000).toUTCString();

    if (u.pathname === '/in') {
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Set-Cookie': [`AK_SERVER_TIME=1796929999; Path=/; Expires=${exp1Day}`, `bm_sz=refreshed_bm_sz_cookie; Path=/`],
      });
      res.end('<html><body>Site OK</body></html>');
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/start' && req.headers['x-test-bg-sync'] === '1') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'x-hs-updated-usertoken': refreshedServerToken,
        'Set-Cookie': [`userUP=${refreshedServerToken}; Path=/; HttpOnly`, `bg_sync_cookie=fresh_123; Path=/`],
      });
      res.end(JSON.stringify(homeJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/start' && u.searchParams.get('journey') === 'login') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': [
          `deviceId=${testDeviceId}; Path=/; Expires=${exp1Day}`,
          `userUP=guest_jwt_token_value; Path=/; HttpOnly`,
          `x-hs-setproxystate-ud=loc; Path=/`,
          `loc=EOPF5dgG%2Ftest%3D%3D; Path=/`,
        ],
      });
      res.end(JSON.stringify(startLoginJson));
      return;
    }

    if (u.searchParams.get('action') === 'qrCodeLogin') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: { widget_wrapper: { widget: { data: { status: 'PENDING' } } } } }));
      return;
    }

    if (u.searchParams.get('action') === 'sendOtp') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': ['otp_flow_state=pending_otp; Path=/; Max-Age=300'],
      });
      res.end(JSON.stringify(sendOtpJson));
      return;
    }

    if (u.searchParams.get('action') === 'verifyOtp') {
      const verifyIdentity = verifyOtpJson.success.widget_wrapper.widget.data.user_identity;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': [
          `userUP=${verifyIdentity}; Path=/; HttpOnly`,
          `userHID=${testHouseholdId}; Path=/`,
          `userPID=${testProfileId}; Path=/`,
          'otp_flow_state=deleted; Path=/; Max-Age=0',
        ],
      });
      res.end(JSON.stringify(verifyOtpJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/start') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(homeJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/movies') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(moviesJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/shows') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(showsJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/sports') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(sportsJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/explore') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(exploreJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/pages/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(searchQueryJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/pages/movies_next_tray') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: { space: { widget_wrappers: [] } } }));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/movies/3-idiots/1271726988') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(movieDetailsJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/slugs/in/shows/bigg-boss/1971002586') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(seriesDetailsJson));
      return;
    }

    if (u.pathname === '/api/internal/bff/v2/pages/detail' && u.searchParams.get('season_id')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: { space: { widget_wrappers: [] } } }));
      return;
    }

    if (u.pathname.endsWith('/watch')) {
      assert.equal(u.searchParams.has('lang'), false, 'Watch endpoint must not force lang query param');
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': ['AK_SERVER_TIME=1796826624; Path=/'],
      });
      res.end(JSON.stringify(watchJson));
      return;
    }

    if (u.pathname === '/vod/redirect.m3u8') {
      res.writeHead(302, {
        Location: `http://127.0.0.1:${serverPort}/cdn/master.m3u8`,
      });
      res.end();
      return;
    }

    if (u.pathname === '/cdn/master.m3u8') {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Set-Cookie': 'hdntl=exp=1796827302~hmac=direct_hls_token; Path=/; HttpOnly',
      });
      res.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720\n720p.m3u8\n');
      return;
    }

    if (u.pathname === '/cdn/seg_001.ts') {
      res.writeHead(200, { 'Content-Type': 'video/mp2t' });
      res.end(Buffer.from([0x47, 0x40, 0x00, 0x10]));
      return;
    }

    res.writeHead(404);
    res.end('{}');
  });

  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  serverPort = upstream.address().port;
  const origin = `http://127.0.0.1:${serverPort}`;

  const jar = new CookieJarCore(createMemoryStorage());
  jar.domain = `127.0.0.1:${serverPort}`;

  async function directCall(pathAndQuery, method = 'GET', bodyObj = undefined) {
    const fullUrl = `${origin}${pathAndQuery}`;
    const u = new URL(fullUrl);
    const headers = jar.buildRequestHeaders({
      hasBody: Boolean(bodyObj),
      targetHost: u.host,
      targetPath: u.pathname,
    });
    const res = await fetch(fullUrl, {
      method,
      headers,
      body: bodyObj ? JSON.stringify(bodyObj) : undefined,
      credentials: 'omit',
    });
    const json = await res.json();
    await jar.ingestResponse(res.headers, res.url || fullUrl, json);
    return json;
  }

  try {
    // 0. Guest startup captures refreshed cookies and a token from the mock server.
    const bgJar = new CookieJarCore(createMemoryStorage());
    await bgJar.load();
    bgJar.setDomain(`127.0.0.1:${serverPort}`);
    assert.equal(bgJar.getSummary().hasUserToken, false);

    const landingRes = await fetch(`${origin}/in`, {
      method: 'GET',
      headers: bgJar.buildDocumentNavigationHeaders(`127.0.0.1:${serverPort}`, '/in'),
      credentials: 'omit',
    });
    await bgJar.ingestResponse(landingRes.headers, landingRes.url || `${origin}/in`, null);
    assert.equal(bgJar.getCookieValue('AK_SERVER_TIME'), '1796929999');
    assert.equal(bgJar.getCookieValue('bm_sz'), 'refreshed_bm_sz_cookie');

    const startSyncRes = await fetch(`${origin}/api/internal/bff/v2/start`, {
      method: 'POST',
      headers: bgJar.buildRequestHeaders({
        hasBody: true,
        targetHost: `127.0.0.1:${serverPort}`,
        targetPath: '/api/internal/bff/v2/start',
        extraHeaders: { 'x-test-bg-sync': '1' },
      }),
      body: JSON.stringify({ deeplink_url: '/in/home', app_launch_count: bgJar.incrementLaunchCount() }),
      credentials: 'omit',
    });
    const startSyncJson = await startSyncRes.json();
    await bgJar.ingestResponse(startSyncRes.headers, `${origin}/api/internal/bff/v2/start`, startSyncJson);
    assert.equal(bgJar.getCookieValue('bg_sync_cookie'), 'fresh_123');
    assert.equal(bgJar.userToken, refreshedServerToken);
    assert.equal(bgJar.getCookieValue('userUP'), refreshedServerToken);

    // Explore and Search use the session established by the mock server.
    const exploreUrl = `${origin}/api/internal/bff/v2/slugs/in/explore?referrer_props=%7B%22search_session_id%22%3A%22s1%22%7D`;
    const exploreRes = await fetch(exploreUrl, {
      method: 'GET',
      headers: bgJar.buildRequestHeaders({
        refererPath: '/in/explore',
        targetHost: `127.0.0.1:${serverPort}`,
        targetPath: '/api/internal/bff/v2/slugs/in/explore',
      }),
      credentials: 'omit',
    });
    const exploreBody = await exploreRes.json();
    assert.equal(exploreBody.success.page.template, 'ExplorePage');
    assert.equal(exploreBody.success.page.data.placeholder, 'Movies, shows and more');
    assert.equal(
      exploreBody.success.page.spaces.search_suggestions.widget_wrappers[0].widget.data.items.length,
      20
    );

    const searchUrl = `${origin}/api/internal/bff/v2/pages/search?slug=in&slug=explore&search_query=bigg+boss&referrer_props=%7B%22search_session_id%22%3A%22s1%22%2C%22search_id%22%3A%22s1-1%22%7D`;
    const searchRes = await fetch(searchUrl, {
      method: 'GET',
      headers: bgJar.buildRequestHeaders({
        refererPath: '/in/explore',
        targetHost: `127.0.0.1:${serverPort}`,
        targetPath: '/api/internal/bff/v2/pages/search',
      }),
      credentials: 'omit',
    });
    const searchBody = await searchRes.json();
    assert.equal(searchBody.success.page.template, 'SearchPage');
    assert.equal(searchBody.success.page.spaces.header_tray.widget_wrappers[0].template, 'SearchHeroWidget');
    assert.equal(searchBody.success.page.spaces.header_tray.widget_wrappers[1].template, 'ScrollableTrayWidget');
    assert.equal(searchBody.success.page.spaces.results.widget_wrappers[0].widget.data.items.length, 38);
    assert.equal(searchBody.success.page.data.suggested_queries.length, 4);

    // App launch counter increments cleanly across calls
    assert.equal(jar.appLaunchCount, 1);
    const c1 = jar.incrementLaunchCount();
    const c2 = jar.incrementLaunchCount();
    assert.equal(c1, 2);
    assert.equal(c2, 3);

    // 1. start_login -> guest userUP & deviceId Set-Cookie
    const startLogin = await directCall('/api/internal/bff/v2/start?journey=login', 'POST', {
      app_launch_count: c2,
    });
    assert.equal(startLogin.success.page.template, 'OnboardingPage');
    assert.equal(jar.getCookieValue('deviceId'), `${testDeviceId}`);

    // 2. qrCodeLogin polling -> forwards guest cookies
    await directCall(
      '/api/internal/bff/v2/pages/1/spaces/1/widgets/44650?action=qrCodeLogin&page_enum=onboarding_login&qr_code=test',
      'POST',
      {}
    );
    assert.ok(
      receivedCookies['/api/internal/bff/v2/pages/1/spaces/1/widgets/44650?action=qrCodeLogin&page_enum=onboarding_login&qr_code=test'].includes(
        `deviceId=${testDeviceId}`
      )
    );

    // 3. sendOtp -> captures otp_flow_state Set-Cookie
    const sendOtp = await directCall(
      '/api/internal/bff/v2/pages/1/spaces/1/widgets/8?action=sendOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true',
      'POST',
      { body: { phone_number: '0000000000' } }
    );
    assert.equal(sendOtp.success.widget_wrapper.widget.data.otp_length, 4);
    assert.equal(jar.getCookieValue('otp_flow_state'), 'pending_otp');

    // 4. verifyOtp -> upgrades userUP & deletes otp_flow_state via Max-Age=0
    const verifyOtp = await directCall(
      '/api/internal/bff/v2/pages/1/spaces/1/widgets/9?action=verifyOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true',
      'POST',
      { body: { verification_code: '0000', phone_number: '0000000000' } }
    );
    assert.ok(verifyOtp.success.widget_wrapper.widget.data.user_identity);
    assert.equal(jar.getSummary().userProfile.name, 'Test Viewer');
    assert.equal(jar.getCookieValue('otp_flow_state'), undefined);

    // 5. Home, Movies, Shows, Sports & pagination -> sends authenticated cookies + x-hs-usertoken
    const home = await directCall('/api/internal/bff/v2/start', 'POST', { app_launch_count: 3 });
    assert.equal(home.success.page.id, 'home');
    assert.equal(
      receivedUserTokens['/api/internal/bff/v2/start'],
      verifyOtp.success.widget_wrapper.widget.data.user_identity
    );
    assert.ok(receivedCookies['/api/internal/bff/v2/start'].includes(`userHID=${testHouseholdId}`));

    const movies = await directCall('/api/internal/bff/v2/slugs/in/movies');
    assert.equal(movies.success.page.template, 'LandingPage');
    const shows = await directCall('/api/internal/bff/v2/slugs/in/shows');
    assert.equal(shows.success.page.template, 'LandingPage');
    const sports = await directCall('/api/internal/bff/v2/slugs/in/sports');
    assert.equal(sports.success.page.template, 'LandingPage');
    await directCall('/api/internal/bff/v2/pages/movies_next_tray');

    // 6. Movie & Series details + season switch
    const movieDet = await directCall('/api/internal/bff/v2/slugs/in/movies/3-idiots/1271726988');
    assert.equal(
      movieDet.success.page.spaces.hero.widget_wrappers[0].widget.data.content_info.title,
      '3 Idiots'
    );

    const seriesDet = await directCall('/api/internal/bff/v2/slugs/in/shows/bigg-boss/1971002586');
    assert.equal(seriesDet.success.page.template, 'DesktopDetailsPage');
    await directCall('/api/internal/bff/v2/pages/detail?content_id=1971002586&season_id=2');
    assert.ok(
      receivedCookies['/api/internal/bff/v2/pages/detail?content_id=1971002586&season_id=2'].includes(
        `userPID=${testProfileId}`
      )
    );

    // 7. Watch (no forced lang) -> AK_SERVER_TIME -> redirected master.m3u8 -> captures hdntl -> forwards to seg_001.ts
    const watch = await directCall('/api/internal/bff/v2/slugs/in/shows/bigg-boss/1971002586/ep/1271702393/watch');
    const player = watch.success.page.spaces.player.widget_wrappers.find(
      (w) => w.template === 'PlayerWidget'
    );
    assert.ok(player.widget.data.player_config.media_asset_v2.primary.content_url.includes('.m3u8'));
    assert.equal(jar.getCookieValue('AK_SERVER_TIME'), '1796826624');

    const redirectUrl = `${origin}/vod/redirect.m3u8`;
    const m3u8Res = await fetch(redirectUrl, {
      method: 'GET',
      headers: jar.buildStreamHeaders(`127.0.0.1:${serverPort}`, '/vod/redirect.m3u8'),
      credentials: 'omit',
    });
    const finalM3u8Url = m3u8Res.url || redirectUrl;
    assert.ok(finalM3u8Url.endsWith('/cdn/master.m3u8'));
    await jar.ingestResponse(m3u8Res.headers, finalM3u8Url, null);
    assert.equal(jar.getCookieValue('hdntl'), 'exp=1796827302~hmac=direct_hls_token');

    const segHeaders = jar.buildStreamHeaders(`127.0.0.1:${serverPort}`, '/cdn/seg_001.ts');
    const segRes = await fetch(`${origin}/cdn/seg_001.ts`, {
      method: 'GET',
      headers: segHeaders,
      credentials: 'omit',
    });
    assert.equal(segRes.status, 200);
    assert.ok(
      receivedCookies['/cdn/seg_001.ts'].includes('hdntl=exp=1796827302~hmac=direct_hls_token'),
      'Segment request must carry hdntl Set-Cookie captured after redirect'
    );

    console.log('   PASS: All live HTTP Set-Cookie, domain, pagination, and HLS redirect flows verified');
  } finally {
    await new Promise((resolve) => upstream.close(resolve));
  }
}

(async () => {
  await testDomainAndRfc6265CookieJar();
  await testSessionAndTokenSync();
  if (process.argv.includes('--captures')) {
    await testDirectHttpSetCookieFlow();
  }
  console.log('\nVerification passed.');
})();
