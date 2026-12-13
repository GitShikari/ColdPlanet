import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ActionTarget,
  NormalizedLandingPage,
  NormalizedTray,
  parseLandingPage,
  parseTraySpaceAppend,
} from '../api/bffParser';
import { bffClient } from '../api/client';
import { useSession } from '../state/SessionContext';
import { NavigationActionHandler, RootStackParamList } from '../navigation/types';
import { SessionBanner } from '../components/SessionBanner';
import { MastheadCarousel } from '../components/MastheadCarousel';
import { ContentTray } from '../components/ContentTray';
import { theme } from '../theme';

interface BrowseScreenProps {
  tabTitle: string;
  endpointType: 'shows' | 'movies' | 'sports';
}

export const BrowseScreen: React.FC<BrowseScreenProps> = ({ tabTitle, endpointType }) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { config, setSessionSnapshot } = useSession();

  const [pageData, setPageData] = useState<NormalizedLandingPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchInitial = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setError(null);

        const res = await bffClient.request(`/in/${endpointType}`, {
          method: 'GET',
          refererPath: `/in/${endpointType}`,
          preferredTemplate: 'LandingPage',
        });

        setSessionSnapshot(res.session);
        setPageData(parseLandingPage(res.data, config.domain));
      } catch (err: any) {
        setError(err?.message || 'Unable to load content');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [endpointType, config.domain, setSessionSnapshot]
  );

  useEffect(() => {
    fetchInitial(false);
  }, [fetchInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !pageData?.nextSpaceUrl) return;
    try {
      setLoadingMore(true);
      const res = await bffClient.request(pageData.nextSpaceUrl, {
        method: 'GET',
        refererPath: `/in/${endpointType}`,
      });
      setSessionSnapshot(res.session);
      const appended = parseTraySpaceAppend(res.data, config.domain);
      setPageData((prev) =>
        prev
          ? {
              ...prev,
              trays: [...prev.trays, ...appended.trays],
              nextSpaceUrl: appended.nextSpaceUrl,
            }
          : prev
      );
    } catch {
      // ignore pagination tail errors
    } finally {
      setLoadingMore(false);
    }
  };

  const handleAction: NavigationActionHandler = (target: ActionTarget, title?: string) => {
    if (target.kind === 'watch') {
      navigation.navigate('Watch', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
      });
      return;
    }

    if (target.kind === 'detail') {
      navigation.navigate('Details', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
      });
      return;
    }

    if (target.kind === 'paywall') {
      if (Platform.OS === 'web') {
        window.alert(`"${title || 'This title'}" requires an active subscription on your account.`);
      } else {
        Alert.alert(
          'Subscription Required',
          `"${title || 'This title'}" returned a subscription paywall action. Sign in with an entitled account or choose a free title.`,
          [{ text: 'OK' }]
        );
      }
      return;
    }

    if (target.kind === 'page' && (target.pageSlug || target.pageUrl)) {
      navigation.navigate('TrayDetails', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
      });
    }
  };

  const renderTray = ({ item }: { item: NormalizedTray }) => (
    <ContentTray tray={item} onAction={handleAction} />
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <SessionBanner
        title={tabTitle}
        onPressCookiePill={() => (navigation as any).navigate('Settings')}
        onPressLogin={() => navigation.navigate('Login')}
      />

      {loading && !pageData ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
          <Text style={styles.loadingText}>Loading {tabTitle}...</Text>
        </View>
      ) : error && !pageData ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => fetchInitial(false)}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={pageData?.trays || []}
          keyExtractor={(it, idx) => `${it.id}-${idx}`}
          renderItem={renderTray}
          ListHeaderComponent={
            <MastheadCarousel
              items={pageData?.mastheadItems || []}
              onAction={handleAction}
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator color={theme.accent} style={{ marginVertical: 16 }} />
            ) : (
              <View style={{ height: 24 }} />
            )
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchInitial(true)}
              tintColor={theme.accent}
            />
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  loadingText: {
    color: theme.textMuted,
    fontSize: 14,
  },
  errorText: {
    color: theme.live,
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
});
