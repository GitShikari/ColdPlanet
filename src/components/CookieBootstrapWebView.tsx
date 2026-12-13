import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { DEFAULT_USER_AGENT, normalizeDomainInput } from '../api/cookieJar';
import { theme } from '../theme';

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
};

const NativeWebView = WebView as unknown as React.ComponentType<any>;

interface CookieBootstrapWebViewProps {
  visible: boolean;
  domain: string;
  onCaptureCookies: (rawCookieString: string) => Promise<void>;
  onClose: () => void;
}

const EXTRACT_COOKIES_JS = `
  (function() {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'COOKIES',
        cookie: document.cookie || '',
        url: window.location.href
      }));
    } catch (e) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ERR', error: String(e) }));
    }
  })();
  true;
`;

export const CookieBootstrapWebView: React.FC<CookieBootstrapWebViewProps> = ({
  visible,
  domain,
  onCaptureCookies,
  onClose,
}) => {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('Loading site to solve JS/Akamai challenge...');
  const domInfo = normalizeDomainInput(domain);
  const startUrl = `${domInfo.webOrigin}/in`;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
            <Ionicons name="close" size={22} color={theme.text} />
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>
            In-App Browser Cookie Capture
          </Text>
          <TouchableOpacity
            style={styles.captureBtn}
            onPress={() => webViewRef.current?.injectJavaScript(EXTRACT_COOKIES_JS)}
          >
            <Text style={styles.captureBtnText}>Capture</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.statusBar}>
          {loading ? <ActivityIndicator size="small" color={theme.accent} /> : null}
          <Text style={styles.statusText} numberOfLines={1}>
            {status}
          </Text>
        </View>

        {visible && domInfo.webOrigin ? (
          <NativeWebView
            ref={webViewRef}
            source={{ uri: startUrl }}
            userAgent={DEFAULT_USER_AGENT}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            javaScriptEnabled
            domStorageEnabled
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => {
              setLoading(false);
              setStatus('Loaded. Tap Capture once page finishes initializing.');
              webViewRef.current?.injectJavaScript(EXTRACT_COOKIES_JS);
            }}
            onMessage={async (event: { nativeEvent: { data: string } }) => {
              try {
                const msg = JSON.parse(event.nativeEvent.data);
                if (msg.type === 'COOKIES' && typeof msg.cookie === 'string') {
                  if (msg.cookie.trim()) {
                    await onCaptureCookies(msg.cookie);
                    setStatus('Captured cookies from browser session!');
                  } else {
                    setStatus('document.cookie empty so far; wait a moment and tap Capture.');
                  }
                }
              } catch {
                // ignore
              }
            }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    gap: 10,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, color: theme.text, fontSize: 15, fontWeight: '700' },
  captureBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  captureBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: theme.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  statusText: { color: theme.accent, fontSize: 12, flex: 1 },
});
