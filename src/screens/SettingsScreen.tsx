import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useSession } from '../state/SessionContext';
import { isDomainConfigured } from '../api/cookieJar';
import { SessionBanner } from '../components/SessionBanner';
import { CookieBootstrapWebView } from '../components/CookieBootstrapWebView';
import { theme } from '../theme';

export const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    config,
    domainConfigured,
    session,
    bgSyncing,
    updateConfig,
    refreshSession,
    bootstrapSession,
    triggerBackgroundSync,
    seedSession,
    clearSession,
  } = useSession();

  const [domainInput, setDomainInput] = useState(config.domain);
  const [rawCookieInput, setRawCookieInput] = useState('');
  const [userTokenInput, setUserTokenInput] = useState('');
  const [webViewOpen, setWebViewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setDomainInput(config.domain);
  }, [config.domain]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    try {
      setBusy(true);
      setFeedback('');
      await fn();
      setFeedback(`${label} completed.`);
    } catch (err: any) {
      setFeedback(`Error: ${err?.message || label}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndBootstrap = async () => {
    const clean = domainInput.trim();
    if (!isDomainConfigured(clean)) {
      setFeedback('Please enter your live website domain (e.g. example.com).');
      return;
    }
    await runAction('Connect & Bootstrap Cookies', async () => {
      await updateConfig({ domain: clean });
      await bootstrapSession();
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <SessionBanner
        title={domainConfigured ? 'My Space & Cookies' : 'Connect Live API'}
        onPressCookiePill={refreshSession}
        onPressLogin={domainConfigured ? () => navigation.navigate('Login') : undefined}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {!domainConfigured ? (
          <View style={[styles.card, { borderColor: theme.accent }]}>
            <Text style={styles.cardTitle}>Connect Your Live Streaming Domain</Text>
            <Text style={styles.line}>
              Enter your website domain (from your API endpoints) to load live feeds, login via OTP/QR, and maintain `Set-Cookie` headers across every request and `.m3u8` stream.
            </Text>
          </View>
        ) : null}

        {/* Live Upstream Domain & Cookie Bootstrap */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Live Website Domain</Text>

          <Text style={styles.label}>Domain (e.g. example.com or www.example.com)</Text>
          <TextInput
            style={styles.input}
            value={domainInput}
            onChangeText={setDomainInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="yourdomain.com"
            placeholderTextColor={theme.textDim}
          />
          {session?.webHost ? (
            <Text style={styles.line}>
              Target Host: <Text style={styles.bold}>{session.webHost}</Text>
            </Text>
          ) : null}

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={styles.primaryBtn}
              disabled={busy}
              onPress={handleSaveAndBootstrap}
            >
              <Text style={styles.primaryBtnText}>Save & Bootstrap</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              disabled={busy || !isDomainConfigured(domainInput.trim() || config.domain)}
              onPress={async () => {
                const clean = domainInput.trim();
                if (clean && clean !== config.domain) {
                  await updateConfig({ domain: clean });
                }
                setWebViewOpen(true);
              }}
            >
              <Text style={styles.secondaryBtnText}>Browser Capture (WebView)</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* User Identity Summary */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Active On-Device Session</Text>
          <Text style={styles.line}>
            User: <Text style={styles.bold}>{session?.userProfile?.name || 'Guest'}</Text> (
            {session?.userProfile?.type || 'unauthenticated'})
          </Text>
          {session?.userProfile?.phone ? (
            <Text style={styles.line}>Phone: {session.userProfile.phone}</Text>
          ) : null}
          <Text style={styles.line}>Device ID: {session?.deviceId || '—'}</Text>
          <Text style={styles.line}>Launch Counter: {session?.appLaunchCount ?? 1}</Text>
          <Text style={styles.line}>
            x-hs-usertoken: {session?.hasUserToken ? session.userTokenPreview : 'Not set'}
          </Text>
          <Text style={styles.line}>
            x-hs-proxystate: {session?.hasProxyState ? 'Synced' : 'Not set'}
          </Text>

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, !domainConfigured ? styles.disabledBtn : null]}
              disabled={!domainConfigured || busy}
              onPress={() => runAction('Background Site Sync', triggerBackgroundSync)}
            >
              <Text style={styles.primaryBtnText}>
                {bgSyncing ? 'Syncing Site...' : 'Sync Site Now'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, !domainConfigured ? styles.disabledBtn : null]}
              disabled={!domainConfigured}
              onPress={() => navigation.navigate('Login')}
            >
              <Text style={styles.primaryBtnText}>Phone / QR Login</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dangerBtn}
              disabled={busy}
              onPress={() => runAction('Clear Cookie Jar', clearSession)}
            >
              <Text style={styles.dangerBtnText}>Clear Jar / Logout</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Manual Seeding */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Import Cookie Header / User Token</Text>
          <TextInput
            style={[styles.input, styles.multiline]}
            value={rawCookieInput}
            onChangeText={setRawCookieInput}
            multiline
            placeholder="Paste raw Cookie: header from browser DevTools (deviceId=...; userUP=...; loc=...; _abck=...)"
            placeholderTextColor={theme.textDim}
          />
          <TextInput
            style={styles.input}
            value={userTokenInput}
            onChangeText={setUserTokenInput}
            autoCapitalize="none"
            placeholder="Optional x-hs-usertoken JWT"
            placeholderTextColor={theme.textDim}
          />

          <TouchableOpacity
            style={styles.primaryBtn}
            disabled={busy}
            onPress={() =>
              runAction('Apply Cookies', async () => {
                await seedSession({
                  rawCookieString: rawCookieInput.trim() || undefined,
                  userToken: userTokenInput.trim() || undefined,
                });
                setRawCookieInput('');
                setUserTokenInput('');
              })
            }
          >
            <Text style={styles.primaryBtnText}>Apply Seeded Cookies</Text>
          </TouchableOpacity>
        </View>

        {busy ? <ActivityIndicator color={theme.accent} /> : null}
        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}

        {/* Active Cookie Jar */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>
              Active Cookie Jar ({session?.cookieCount ?? 0})
            </Text>
            <TouchableOpacity onPress={refreshSession}>
              <Text style={styles.linkText}>Refresh</Text>
            </TouchableOpacity>
          </View>

          {session?.cookies && session.cookies.length > 0 ? (
            session.cookies.map((c) => (
              <View key={`${c.name}-${c.domain}-${c.path}-${c.hostOnly}`} style={styles.cookieRow}>
                <View style={styles.cookieTop}>
                  <Text style={styles.cookieName}>{c.name}</Text>
                  <Text style={styles.cookieMeta}>
                    {c.hostOnly ? 'host:' : '.'}
                    {c.domain} {c.path}
                    {c.httpOnly ? ' · HttpOnly' : ''}
                  </Text>
                </View>
                <Text style={styles.cookieVal} numberOfLines={2}>
                  {c.value}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.muted}>No cookies in jar yet. Tap Save & Bootstrap or Browser Capture.</Text>
          )}
        </View>

        {/* Set-Cookie Capture Log */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            Recent Set-Cookie Captures ({session?.recentSetCookieEvents?.length ?? 0})
          </Text>
          {session?.recentSetCookieEvents && session.recentSetCookieEvents.length > 0 ? (
            session.recentSetCookieEvents.slice(0, 20).map((ev, idx) => (
              <View key={ev.timestamp + ev.cookieName + idx} style={styles.eventRow}>
                <Text style={styles.eventTitle}>
                  [{ev.action.toUpperCase()}] {ev.cookieName}
                </Text>
                <Text style={styles.eventSub} numberOfLines={1}>
                  {ev.sourceUrl}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.muted}>No Set-Cookie headers captured yet.</Text>
          )}
        </View>
      </ScrollView>

      <CookieBootstrapWebView
        visible={webViewOpen}
        domain={domainInput.trim() || config.domain}
        onClose={() => setWebViewOpen(false)}
        onCaptureCookies={async (rawCookies) => {
          await seedSession({ rawCookieString: rawCookies });
          setFeedback('Captured cookies from in-app browser session.');
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    gap: 10,
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: theme.text, fontSize: 16, fontWeight: '700' },
  line: { color: theme.textMuted, fontSize: 13, lineHeight: 18 },
  bold: { color: theme.text, fontWeight: '700' },
  label: { color: theme.textMuted, fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.text,
    fontSize: 13,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primaryBtn: {
    flex: 1,
    backgroundColor: theme.primary,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.45 },
  primaryBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    flex: 1,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryBtnText: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  dangerBtn: {
    flex: 1,
    backgroundColor: 'rgba(239,68,68,0.14)',
    borderWidth: 1,
    borderColor: theme.live,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
  },
  dangerBtnText: { color: theme.live, fontSize: 13, fontWeight: '700' },
  feedback: { color: theme.accent, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  linkText: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  cookieRow: {
    backgroundColor: theme.surfaceAlt,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  cookieTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cookieName: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  cookieMeta: { color: theme.textDim, fontSize: 11 },
  cookieVal: { color: theme.textMuted, fontSize: 11 },
  eventRow: {
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    paddingBottom: 6,
    gap: 2,
  },
  eventTitle: { color: theme.text, fontSize: 12, fontWeight: '700' },
  eventSub: { color: theme.textDim, fontSize: 11 },
  muted: { color: theme.textDim, fontSize: 12 },
});
