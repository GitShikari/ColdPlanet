import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { theme } from '../theme';

interface CookieBootstrapWebViewProps {
  visible: boolean;
  domain: string;
  onCaptureCookies: (rawCookieString: string) => Promise<void>;
  onClose: () => void;
}

export const CookieBootstrapWebView: React.FC<CookieBootstrapWebViewProps> = ({
  visible,
  onClose,
}) => {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>In-App Browser Capture (iOS / Android Only)</Text>
          <Text style={styles.desc}>
            Web browsers block reading cross-origin `Set-Cookie` headers and `document.cookie` on external domains. Run this app on Android/iOS via Expo Go for automatic WebView cookie capture, or paste your `Cookie:` header in Settings.
          </Text>
          <TouchableOpacity style={styles.btn} onPress={onClose}>
            <Text style={styles.btnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
    maxWidth: 420,
    gap: 12,
  },
  title: { color: theme.text, fontSize: 16, fontWeight: '800' },
  desc: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
  btn: {
    backgroundColor: theme.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '700' },
});
