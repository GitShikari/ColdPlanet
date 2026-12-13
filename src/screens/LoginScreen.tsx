import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { bffClient } from '../api/client';
import { clientCookieJar } from '../api/cookieJar';
import { parseLoginStart, parseSendOtp, parseVerifyOtp } from '../api/bffParser';
import { useSession } from '../state/SessionContext';
import { theme } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { config, session, setSessionSnapshot } = useSession();
  const [authMode, setAuthMode] = useState<'phone' | 'qr'>('phone');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [loginMeta, setLoginMeta] = useState<ReturnType<typeof parseLoginStart> | null>(null);
  const [otpMeta, setOtpMeta] = useState<ReturnType<typeof parseSendOtp> | null>(null);

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [qrPollCount, setQrPollCount] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const completeLoginSuccess = async (metaOverride?: ReturnType<typeof parseLoginStart> | null) => {
    const meta = metaOverride ?? loginMeta;
    if (meta?.userLoggedInUrl) {
      try {
        await clientCookieJar.load();
        const postLogin = await bffClient.request(meta.userLoggedInUrl, {
          method: 'POST',
          refererPath: '/in/home',
          body: {
            deeplink_url: '',
            context: meta.userLoggedInContext,
            app_launch_count: clientCookieJar.appLaunchCount,
          },
        });
        setSessionSnapshot(postLogin.session);
      } catch {
        // non-fatal if refresh fails
      }
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        await clientCookieJar.load();
        const launchCount = clientCookieJar.incrementLaunchCount();
        const res = await bffClient.request('/v2/start?journey=login', {
          method: 'POST',
          refererPath: '/in/mypage',
          body: {
            deeplink_url: '',
            context: {
              url: 'type.googleapis.com/context.StateContext',
              value: 'CgQaAggC',
            },
            app_launch_count: launchCount,
          },
        });
        if (!active) return;
        setSessionSnapshot(res.session);
        setLoginMeta(parseLoginStart(res.data, config.domain));
        setStatusMsg(
          `Initialized login journey (${res.session.cookieCount} cookies in jar).`
        );
      } catch (err: any) {
        if (active) setErrorMsg(err?.message || 'Failed to start login');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [config.domain, setSessionSnapshot]);

  // Resend OTP countdown timer
  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setInterval(() => {
      setResendTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [resendTimer]);

  // QR Login polling when QR tab is active
  useEffect(() => {
    if (authMode !== 'qr' || !loginMeta?.qrPollUrl) return;
    if (qrPollCount >= (loginMeta.qrMaxRetries || 10)) return;

    let cancelled = false;
    const intervalMs = Math.max(3000, loginMeta.qrPollIntervalMs || 10000);
    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        setQrPollCount((c) => c + 1);
        const res = await bffClient.request(loginMeta.qrPollUrl!, {
          method: 'POST',
          refererPath: '/in/mypage',
          body: {},
        });
        if (cancelled) return;
        setSessionSnapshot(res.session);
        const verified = parseVerifyOtp(res.data);
        if (verified.userIdentity || res.data?.success?.widget_wrapper?.template === 'LoginSuccessWidget') {
          await completeLoginSuccess(loginMeta);
          if (Platform.OS === 'web') {
            navigation.goBack();
          } else {
            Alert.alert('QR Login Successful', `Signed in as ${res.session.userProfile?.name || 'User'}.`, [
              { text: 'Continue', onPress: () => navigation.goBack() },
            ]);
          }
        }
      } catch {
        // continue polling until maxRetries
      }
    }, intervalMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [authMode, loginMeta, qrPollCount, navigation, setSessionSnapshot]);

  const handleSendOtp = async () => {
    setErrorMsg('');
    const cleanPhone = phone.replace(/\D/g, '');
    const regex = new RegExp(loginMeta?.phoneRegex || '^[6-9]\\d{9}$');
    if (!regex.test(cleanPhone)) {
      setErrorMsg(loginMeta?.regexErrorMessage || 'Enter a valid 10-digit mobile number.');
      return;
    }

    try {
      setSubmitting(true);
      const sendUrl =
        loginMeta?.sendOtpUrl ||
        '/v2/pages/1/spaces/1/widgets/8?action=sendOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true';

      const res = await bffClient.request(sendUrl, {
        method: 'POST',
        refererPath: '/in/mypage',
        body: {
          body: {
            '@type': 'type.googleapis.com/feature.login.InitiatePhoneLoginRequest',
            initiate_by: 0,
            recaptcha_token: '',
            phone_number: cleanPhone,
          },
        },
      });
      setSessionSnapshot(res.session);
      const parsed = parseSendOtp(res.data);
      setOtpMeta(parsed);
      setResendTimer(parsed.resendDisableSec || 30);
      setStep('otp');
      setStatusMsg(`OTP requested (${res.session.cookieCount} cookies maintained).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async (mode: 'sms' | 'call') => {
    if (resendTimer > 0 || submitting) return;
    setErrorMsg('');
    const cleanPhone = phone.replace(/\D/g, '');
    const url = mode === 'call' ? otpMeta?.resendOtpCallUrl : otpMeta?.resendOtpSmsUrl;
    if (!url) return;

    try {
      setSubmitting(true);
      const res = await bffClient.request(url, {
        method: 'POST',
        refererPath: '/in/mypage',
        body: {
          body: {
            '@type': 'type.googleapis.com/feature.login.InitiatePhoneLoginRequest',
            initiate_by: mode === 'call' ? 1 : 0,
            recaptcha_token: '',
            phone_number: cleanPhone,
          },
        },
      });
      setSessionSnapshot(res.session);
      setResendTimer(otpMeta?.resendDisableSec || 30);
      setStatusMsg(`OTP resent via ${mode.toUpperCase()}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to resend OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg('');
    const cleanOtp = otp.trim();
    const expectedLen = otpMeta?.otpLength || 4;
    if (cleanOtp.length < expectedLen) {
      setErrorMsg(`Please enter the ${expectedLen}-digit OTP.`);
      return;
    }

    try {
      setSubmitting(true);
      const verifyUrl =
        otpMeta?.verifyOtpUrl ||
        '/v2/pages/1/spaces/1/widgets/9?action=verifyOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true';

      const deviceName =
        Platform.OS === 'ios'
          ? 'iOS App'
          : Platform.OS === 'android'
          ? 'Android App'
          : 'Web Browser';

      const res = await bffClient.request(verifyUrl, {
        method: 'POST',
        refererPath: '/in/mypage',
        body: {
          body: {
            '@type': 'type.googleapis.com/feature.login.VerifyPhoneLoginRequest',
            verification_code: cleanOtp,
            login_device_meta: {
              device_name: deviceName,
            },
            phone_number: phone.replace(/\D/g, ''),
          },
        },
      });
      setSessionSnapshot(res.session);
      const verified = parseVerifyOtp(res.data);

      await completeLoginSuccess();

      if (Platform.OS === 'web') {
        navigation.goBack();
      } else {
        Alert.alert(
          verified.text || 'Logged in',
          `Signed in as ${res.session.userProfile?.name || verified.mobileNumber}.`,
          [{ text: 'Continue', onPress: () => navigation.goBack() }]
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'OTP verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.topRow}>
            <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
              <Ionicons name="arrow-back" size={22} color={theme.text} />
            </TouchableOpacity>
            <View style={styles.cookieBadge}>
              <Text style={styles.cookieBadgeText}>
                LIVE · {session?.cookieCount ?? 0} cookies
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>{loginMeta?.title || 'Login to continue'}</Text>
            <Text style={styles.sub}>
              {authMode === 'qr'
                ? loginMeta?.qrTitle || 'Scan QR code to login'
                : step === 'phone'
                ? loginMeta?.phoneTitle || 'Enter your mobile number to receive an OTP'
                : otpMeta?.title || `Enter OTP sent to ${loginMeta?.countryPrefix || '+91'} ${phone}`}
            </Text>

            {loginMeta?.qrImageUrl ? (
              <View style={styles.tabRow}>
                <TouchableOpacity
                  style={[styles.tabBtn, authMode === 'phone' ? styles.tabActive : null]}
                  onPress={() => setAuthMode('phone')}
                >
                  <Text style={[styles.tabText, authMode === 'phone' ? styles.tabTextActive : null]}>
                    Phone OTP
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tabBtn, authMode === 'qr' ? styles.tabActive : null]}
                  onPress={() => {
                    setQrPollCount(0);
                    setAuthMode('qr');
                  }}
                >
                  <Text style={[styles.tabText, authMode === 'qr' ? styles.tabTextActive : null]}>
                    Scan QR
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {loading ? (
              <ActivityIndicator size="large" color={theme.accent} style={{ marginVertical: 30 }} />
            ) : authMode === 'qr' && loginMeta?.qrImageUrl ? (
              <View style={styles.qrBox}>
                <Image
                  source={{ uri: loginMeta.qrImageUrl }}
                  style={styles.qrImg}
                  resizeMode="contain"
                />
                <Text style={styles.hint}>
                  {loginMeta.qrSubTitle || 'Scan using the mobile app. Waiting for confirmation...'}
                </Text>
                <Text style={styles.pollMeta}>
                  Polling status ({qrPollCount}/{loginMeta.qrMaxRetries || 10})
                </Text>
              </View>
            ) : step === 'phone' ? (
              <View style={styles.form}>
                <View style={styles.phoneInputRow}>
                  <View style={styles.prefixBox}>
                    <Text style={styles.prefixText}>{loginMeta?.countryPrefix || '+91'}</Text>
                  </View>
                  <TextInput
                    style={styles.input}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    maxLength={10}
                    placeholder={loginMeta?.placeholder || 'Enter mobile number'}
                    placeholderTextColor={theme.textDim}
                  />
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleSendOtp}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {loginMeta?.sendOtpButtonText || 'Get OTP'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.form}>
                <TextInput
                  style={[styles.input, styles.otpInput]}
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  maxLength={otpMeta?.otpLength || 4}
                  placeholder={`Enter ${otpMeta?.otpLength || 4}-digit OTP`}
                  placeholderTextColor={theme.textDim}
                />

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleVerifyOtp}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {otpMeta?.verifyOtpButtonText || 'Continue'}
                    </Text>
                  )}
                </TouchableOpacity>

                <View style={styles.resendRow}>
                  <TouchableOpacity
                    style={[styles.resendBtn, resendTimer > 0 ? styles.resendDisabled : null]}
                    disabled={resendTimer > 0 || submitting}
                    onPress={() => handleResendOtp('sms')}
                  >
                    <Text style={styles.resendText}>
                      {resendTimer > 0 ? `Resend SMS (${resendTimer}s)` : 'Resend SMS'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.resendBtn, resendTimer > 0 ? styles.resendDisabled : null]}
                    disabled={resendTimer > 0 || submitting}
                    onPress={() => handleResendOtp('call')}
                  >
                    <Text style={styles.resendText}>
                      {resendTimer > 0 ? `Call (${resendTimer}s)` : 'Resend via Call'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => setStep('phone')}
                  disabled={submitting}
                >
                  <Text style={styles.secondaryBtnText}>Edit Mobile Number</Text>
                </TouchableOpacity>
              </View>
            )}

            {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  scroll: {
    flexGrow: 1,
    padding: 20,
    justifyContent: 'center',
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.border,
  },
  cookieBadge: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  cookieBadgeText: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 22,
    gap: 12,
  },
  title: {
    color: theme.text,
    fontSize: 22,
    fontWeight: '800',
  },
  sub: {
    color: theme.textMuted,
    fontSize: 14,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  tabBtn: {
    flex: 1,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  tabText: { color: theme.textMuted, fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#fff' },
  qrBox: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
  },
  qrImg: {
    width: 210,
    height: 210,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  pollMeta: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '600',
  },
  form: {
    gap: 14,
    marginTop: 8,
  },
  phoneInputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  prefixBox: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  prefixText: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
  },
  input: {
    flex: 1,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: theme.text,
    fontSize: 16,
  },
  otpInput: {
    textAlign: 'center',
    letterSpacing: 10,
    fontSize: 22,
    fontWeight: '800',
  },
  primaryBtn: {
    backgroundColor: theme.primary,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  resendRow: {
    flexDirection: 'row',
    gap: 10,
  },
  resendBtn: {
    flex: 1,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  resendDisabled: {
    opacity: 0.5,
  },
  resendText: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: theme.accent,
    fontSize: 14,
    fontWeight: '600',
  },
  hint: {
    color: theme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  statusText: {
    color: theme.success,
    fontSize: 12,
    marginTop: 6,
  },
  errorText: {
    color: theme.live,
    fontSize: 13,
    marginTop: 4,
  },
});
