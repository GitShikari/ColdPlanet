import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { bffClient } from '../api/client';
import {
  ActionTarget,
  NormalizedCard,
  NormalizedTray,
  parseLandingPage,
  parsePaginatedItems,
} from '../api/bffParser';
import { useSession } from '../state/SessionContext';
import { SmartImage } from '../components/SmartImage';
import { ContentTray } from '../components/ContentTray';
import { theme } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TrayDetails'>;

export const TrayDetailsScreen: React.FC<Props> = ({ route, navigation }) => {
  const { pageSlug, pageUrl, title } = route.params;
  const { config, setSessionSnapshot } = useSession();

  const [cards, setCards] = useState<NormalizedCard[]>([]);
  const [trays, setTrays] = useState<NormalizedTray[]>([]);
  const [nextUrl, setNextUrl] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const target = pageSlug || pageUrl || '/v2/pages/home';
      const res = await bffClient.request(target, {
        method: 'GET',
        refererPath: pageSlug || '/in/home',
      });
      setSessionSnapshot(res.session);

      const parsed = parsePaginatedItems(res.data, config.domain);
      if (parsed.cards.length > 0) {
        setCards(parsed.cards);
        setTrays([]);
        setNextUrl(parsed.nextUrl);
      } else {
        const landing = parseLandingPage(res.data, config.domain);
        const list = landing.trays.length > 0 ? landing.trays : parsed.trays;
        if (list.length === 1) {
          setCards(list[0].items);
          setTrays([]);
          setNextUrl(list[0].nextTrayUrl || landing.nextSpaceUrl);
        } else {
          setTrays(list);
          setCards([]);
          setNextUrl(landing.nextSpaceUrl || parsed.nextUrl);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load items');
    } finally {
      setLoading(false);
    }
  }, [pageSlug, pageUrl, config.domain, setSessionSnapshot]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !nextUrl) return;
    try {
      setLoadingMore(true);
      const res = await bffClient.request(nextUrl, { method: 'GET' });
      setSessionSnapshot(res.session);
      const parsed = parsePaginatedItems(res.data, config.domain);
      if (parsed.cards.length > 0) {
        setCards((prev) => [...prev, ...parsed.cards]);
      }
      if (parsed.trays.length > 0) {
        setTrays((prev) => [...prev, ...parsed.trays]);
      }
      setNextUrl(parsed.nextUrl);
    } catch {
      setNextUrl(undefined);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleAction = (target: ActionTarget, itemTitle?: string) => {
    if (target.kind === 'watch') {
      navigation.navigate('Watch', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title: itemTitle,
      });
    } else if (target.kind === 'detail') {
      navigation.navigate('Details', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title: itemTitle,
      });
    } else if (target.kind === 'page' && (target.pageUrl || target.pageSlug)) {
      navigation.push('TrayDetails', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title: itemTitle,
      });
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle} numberOfLines={1}>
          {title || 'Browse'}
        </Text>
        <View style={{ width: 38 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={loadInitial}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : cards.length > 0 ? (
        <FlatList
          data={cards}
          numColumns={3}
          keyExtractor={(it, idx) => `${it.id}-${idx}`}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.gridRow}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.gridCard}
              activeOpacity={0.82}
              onPress={() => handleAction(item.action, item.title)}
            >
              {item.imageUrl ? (
                <SmartImage
                  uri={item.imageUrl}
                  fallbackUri={item.fallbackImageUrl}
                  style={styles.gridImg}
                  resizeMode="cover"
                />
              ) : (
                <View style={[styles.gridImg, styles.placeholder]}>
                  <Text style={styles.placeholderText} numberOfLines={2}>
                    {item.title}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          )}
          ListFooterComponent={
            loadingMore ? <ActivityIndicator color={theme.accent} style={{ marginVertical: 16 }} /> : undefined
          }
        />
      ) : (
        <FlatList
          data={trays}
          keyExtractor={(it, idx) => `${it.id}-${idx}`}
          renderItem={({ item }) => <ContentTray tray={item} onAction={handleAction} />}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingTop: 12, paddingBottom: 24 }}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { color: theme.text, fontSize: 16, fontWeight: '700', flex: 1, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errorText: { color: theme.live, fontSize: 14, textAlign: 'center' },
  retryBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryText: { color: '#fff', fontWeight: '700' },
  grid: { padding: 14, gap: 10 },
  gridRow: { gap: 10 },
  gridCard: { flex: 1 / 3, aspectRatio: 2 / 3, borderRadius: 8, overflow: 'hidden' },
  gridImg: { width: '100%', height: '100%', backgroundColor: theme.surfaceAlt },
  placeholder: { alignItems: 'center', justifyContent: 'center', padding: 6 },
  placeholderText: { color: theme.textMuted, fontSize: 11, textAlign: 'center' },
});
