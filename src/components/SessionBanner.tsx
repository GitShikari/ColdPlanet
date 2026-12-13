import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSession } from '../state/SessionContext';
import { theme } from '../theme';

interface SessionBannerProps {
  title: string;
  onPressCookiePill: () => void;
  onPressLogin?: () => void;
}

export const SessionBanner: React.FC<SessionBannerProps> = ({
  title,
  onPressCookiePill,
  onPressLogin,
}) => {
  const { domainConfigured, session, bgSyncing } = useSession();
  const isAuth = session?.userProfile?.type === 'phone' || session?.userProfile?.type === 'email';
  const userName = session?.userProfile?.name || 'Guest';
  const cookieCount = session?.cookieCount ?? 0;

  return (
    <View style={styles.container}>
      <View style={styles.leftRow}>
        <View style={styles.brandBadge}>
          <Ionicons name="play" size={14} color="#fff" />
        </View>
        <Text style={styles.title}>{title}</Text>
      </View>

      <View style={styles.rightRow}>
        {!isAuth && onPressLogin ? (
          <TouchableOpacity style={styles.loginBtn} onPress={onPressLogin} activeOpacity={0.8}>
            <Text style={styles.loginBtnText}>Login</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={styles.pill} onPress={onPressCookiePill} activeOpacity={0.8}>
          <View
            style={[
              styles.modeDot,
              { backgroundColor: domainConfigured ? theme.success : theme.live },
            ]}
          />
          <Text style={styles.pillText}>
            {domainConfigured ? (bgSyncing ? 'LIVE · SYNC' : 'LIVE') : 'SETUP'} · {userName} ·{' '}
            {cookieCount}🍪
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: theme.bg,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: theme.text,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loginBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.primary,
  },
  loginBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
  },
  modeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pillText: {
    color: theme.text,
    fontSize: 11,
    fontWeight: '600',
  },
});
