import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import {
  DEFAULT_USER_AGENT,
  isDomainConfigured,
  SessionSnapshot,
} from '../api/cookieJar';
import { bffClient } from '../api/client';

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
};

const NativeWebView = WebView as unknown as React.ComponentType<any>;

interface BackgroundSessionWebViewProps {
  syncNonce: number;
  domain: string;
  onCaptured: (snap: SessionSnapshot) => void;
  onSyncStateChange?: (syncing: boolean) => void;
}

interface BootstrapState {
  startUrl: string;
  rootDomain: string;
  cookieHeader: string;
  cookies: { name: string; value: string }[];
}

function buildInjectedSyncScript(rootDomain: string, cookies: { name: string; value: string }[]): string {
  const cookiesJson = JSON.stringify(cookies);
  const domJson = JSON.stringify(rootDomain || '');
  return `
    (function() {
      if (window.__bgSyncInstalled) return;
      window.__bgSyncInstalled = true;

      var latestToken = '';
      var latestProxy = '';
      var latestCache = '';

      try {
        var list = ${cookiesJson};
        var rDom = ${domJson};
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || !item.name) continue;
          if (rDom && rDom !== 'localhost' && rDom !== '127.0.0.1') {
            document.cookie = item.name + '=' + item.value + '; domain=.' + rDom + '; path=/; Secure; SameSite=Lax';
          }
          document.cookie = item.name + '=' + item.value + '; path=/';
        }
      } catch (e) {}

      // Prevent background audio/video autoplay
      try {
        var origPlay = HTMLMediaElement && HTMLMediaElement.prototype && HTMLMediaElement.prototype.play;
        if (origPlay) {
          HTMLMediaElement.prototype.play = function() {
            try {
              this.muted = true;
              this.pause();
            } catch (e) {}
            return Promise.resolve();
          };
        }
      } catch (e) {}

      function postSnap(reason, isFinal) {
        try {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'BG_WEB_CAPTURE',
            reason: reason,
            final: Boolean(isFinal),
            cookie: document.cookie || '',
            userToken: latestToken,
            proxyState: latestProxy,
            clientCacheState: latestCache,
            url: window.location.href
          }));
        } catch (e) {}
      }

      // Hook fetch responses to capture BFF response headers & user_identity
      try {
        if (window.fetch) {
          var origFetch = window.fetch;
          window.fetch = function() {
            var p = origFetch.apply(this, arguments);
            p.then(function(res) {
              try {
                if (res && res.headers) {
                  var tok = res.headers.get('x-hs-updated-usertoken') || res.headers.get('x-hs-usertoken') || res.headers.get('x-hs-user-token');
                  if (tok) latestToken = tok;
                  var prx = res.headers.get('x-hs-setproxystate') || res.headers.get('x-hs-proxystate');
                  if (prx) latestProxy = prx;
                  var cs = res.headers.get('x-hs-client-cache-state');
                  if (cs) latestCache = cs;
                }
                var urlStr = (res && res.url) || '';
                if (res && (urlStr.indexOf('/bff/') !== -1 || urlStr.indexOf('/api/') !== -1)) {
                  res.clone().text().then(function(txt) {
                    try {
                      if (txt && txt.indexOf('user_identity') !== -1) {
                        var j = JSON.parse(txt);
                        var idTok = j && j.success && j.success.widget_wrapper && j.success.widget_wrapper.widget && j.success.widget_wrapper.widget.data && j.success.widget_wrapper.widget.data.user_identity;
                        if (idTok) latestToken = idTok;
                      }
                    } catch (e) {}
                    postSnap('fetch:' + urlStr, false);
                  }).catch(function() {
                    postSnap('fetch-hdr', false);
                  });
                }
              } catch (e) {}
            }).catch(function() {});
            return p;
          };
        }
      } catch (e) {}

      // Hook XMLHttpRequest for sites using XHR
      try {
        var OrigOpen = XMLHttpRequest.prototype.open;
        var OrigSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function(method, url) {
          this.__bgUrl = url;
          return OrigOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function() {
          this.addEventListener('loadend', function() {
            try {
              var tok = this.getResponseHeader('x-hs-updated-usertoken') || this.getResponseHeader('x-hs-usertoken');
              if (tok) latestToken = tok;
              var prx = this.getResponseHeader('x-hs-setproxystate') || this.getResponseHeader('x-hs-proxystate');
              if (prx) latestProxy = prx;
              var cs = this.getResponseHeader('x-hs-client-cache-state');
              if (cs) latestCache = cs;
              if (this.__bgUrl && String(this.__bgUrl).indexOf('/bff/') !== -1) {
                postSnap('xhr:' + this.__bgUrl, false);
              }
            } catch (e) {}
          });
          return OrigSend.apply(this, arguments);
        };
      } catch (e) {}

      document.addEventListener('DOMContentLoaded', function() { postSnap('dom', false); });
      window.addEventListener('load', function() { postSnap('load', false); });
      setTimeout(function() { postSnap('t2s', false); }, 2000);
      setTimeout(function() { postSnap('t5s', false); }, 5000);
      setTimeout(function() { postSnap('t9s', true); }, 9000);
    })();
    true;
  `;
}

/**
 * Offscreen background WebView that loads the configured website root on app startup
 * using seeded cookies so server Set-Cookie & updated usertokens are captured automatically.
 */
export const BackgroundSessionWebView: React.FC<BackgroundSessionWebViewProps> = ({
  syncNonce,
  domain,
  onCaptured,
  onSyncStateChange,
}) => {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapState | null>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    if (syncNonce <= 0 || !isDomainConfigured(domain)) {
      setActive(false);
      onSyncStateChange?.(false);
      return;
    }

    (async () => {
      try {
        onSyncStateChange?.(true);
        const payload = await bffClient.getWebViewBootstrapPayload();
        if (cancelled || !payload.startUrl) {
          onSyncStateChange?.(false);
          return;
        }
        setBootstrap(payload);
        setActive(true);
        safetyTimer = setTimeout(() => {
          if (!cancelled) {
            setActive(false);
            onSyncStateChange?.(false);
          }
        }, 25000);
      } catch {
        if (!cancelled) {
          setActive(false);
          onSyncStateChange?.(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (safetyTimer) clearTimeout(safetyTimer);
    };
  }, [syncNonce, domain, onSyncStateChange]);

  const injectedBefore = useMemo(() => {
    if (!bootstrap) return '';
    return buildInjectedSyncScript(bootstrap.rootDomain, bootstrap.cookies);
  }, [bootstrap]);

  if (!active || !bootstrap?.startUrl) {
    return null;
  }

  return (
    <View pointerEvents="none" style={styles.hiddenContainer}>
      <NativeWebView
        key={`bg-sync-${syncNonce}-${bootstrap.startUrl}`}
        ref={webViewRef}
        source={{
          uri: bootstrap.startUrl,
          headers: bootstrap.cookieHeader ? { Cookie: bootstrap.cookieHeader } : undefined,
        }}
        userAgent={DEFAULT_USER_AGENT}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction
        injectedJavaScriptBeforeContentLoaded={injectedBefore}
        onLoadEnd={() => {
          webViewRef.current?.injectJavaScript(`
            try {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'BG_WEB_CAPTURE',
                reason: 'onLoadEnd',
                final: false,
                cookie: document.cookie || '',
                url: window.location.href
              }));
            } catch (e) {}
            true;
          `);
        }}
        onError={() => {
          setActive(false);
          onSyncStateChange?.(false);
        }}
        onMessage={async (event: { nativeEvent: { data: string } }) => {
          try {
            const msg = JSON.parse(event.nativeEvent.data);
            if (msg?.type === 'BG_WEB_CAPTURE') {
              const snap = await bffClient.ingestBackgroundWebCapture({
                cookieString: typeof msg.cookie === 'string' ? msg.cookie : undefined,
                userToken: typeof msg.userToken === 'string' ? msg.userToken : undefined,
                proxyState: typeof msg.proxyState === 'string' ? msg.proxyState : undefined,
                clientCacheState:
                  typeof msg.clientCacheState === 'string' ? msg.clientCacheState : undefined,
                sourceUrl: msg.url ? `bg-webview:${msg.url}` : 'bg-webview',
              });
              onCaptured(snap);
              if (msg.final) {
                setActive(false);
                onSyncStateChange?.(false);
              }
            }
          } catch {
            // ignore malformed message
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  hiddenContainer: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
});
