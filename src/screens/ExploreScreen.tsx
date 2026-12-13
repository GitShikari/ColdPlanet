import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ActionTarget,
  NormalizedCard,
  NormalizedExploreGrid,
  NormalizedExplorePage,
  parseExplorePage,
} from '../api/bffParser';
import { bffClient } from '../api/client';
import { useSession } from '../state/SessionContext';
import { NavigationActionHandler, RootStackParamList } from '../navigation/types';
import { SessionBanner } from '../components/SessionBanner';
import { ContentTray } from '../components/ContentTray';
import { SmartImage } from '../components/SmartImage';
import { theme } from '../theme';

function createSessionUuid(): string {
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  const seg = (n: number) => Array.from({ length: n }, hex).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-a${seg(3)}-${seg(12)}`;
}

export const ExploreScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { width } = useWindowDimensions();
  const { config, setSessionSnapshot } = useSession();

  const searchSessionIdRef = useRef<string>(createSessionUuid());
  const searchCounterRef = useRef<number>(0);
  const reqSeqRef = useRef<number>(0);

  const [query, setQuery] = useState('');
  const [exploreData, setExploreData] = useState<NormalizedExplorePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExplore = useCallback(
    async (searchTerm?: string) => {
      const seq = ++reqSeqRef.current;
      try {
        setLoading(true);
        setError(null);

        const clean = (searchTerm || '').trim();
        let url = '';
        if (clean) {
          searchCounterRef.current += 1;
          const sid = searchSessionIdRef.current;
          const refProps = encodeURIComponent(
            JSON.stringify({
              search_session_id: sid,
              search_id: `${sid}-${searchCounterRef.current}`,
            })
          );
          const qEncoded = encodeURIComponent(clean).replace(/%20/g, '+');
          url = `/v2/pages/search?slug=in&slug=explore&search_query=${qEncoded}&referrer_props=${refProps}`;
        } else {
          const refProps = encodeURIComponent(
            JSON.stringify({ search_session_id: searchSessionIdRef.current })
          );
          url = `/v2/slugs/in/explore?referrer_props=${refProps}`;
        }

        const res = await bffClient.request(url, {
          method: 'GET',
          refererPath: '/in/explore',
          preferredTemplate: clean ? 'SearchPage' : 'ExplorePage',
        });
        if (seq !== reqSeqRef.current) return;

        setSessionSnapshot(res.session);
        setExploreData(parseExplorePage(res.data, config.domain));
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        setError(err?.message || 'Unable to load search');
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [config.domain, setSessionSnapshot]
  );

  // Initial load & debounced search as user types
  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      loadExplore('');
      return;
    }
    if (clean.length < 2) {
      return;
    }
    const timer = setTimeout(() => {
      loadExplore(clean);
    }, 400);
    return () => clearTimeout(timer);
  }, [query, loadExplore]);

  const handleAction: NavigationActionHandler = (target: ActionTarget, title?: string) => {
    if (!target || target.kind === 'none') return;
    if (target.kind === 'watch') {
      navigation.navigate('Watch', { pageUrl: target.pageUrl, pageSlug: target.pageSlug, title });
    } else if (target.kind === 'detail') {
      navigation.navigate('Details', { pageUrl: target.pageUrl, pageSlug: target.pageSlug, title });
    } else if (target.kind === 'page' && (target.pageUrl || target.pageSlug)) {
      navigation.navigate('TrayDetails', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
      });
    }
  };

  const renderGridSection = (grid: NormalizedExploreGrid) => {
    const horizontalPadding = 32;
    const gap = 10;
    const isLandscape = grid.cardAspect === 'landscape';
    const numCols = isLandscape ? (width >= 760 ? 3 : 2) : width >= 760 ? 5 : 3;
    const cardWidth = Math.floor((width - horizontalPadding - gap * (numCols - 1)) / numCols);
    const cardHeight = isLandscape ? Math.round(cardWidth * 0.56) : Math.round(cardWidth * 1.46);

    return (
      <View key={grid.id} style={styles.sectionBlock}>
        <Text style={styles.sectionHeading}>{grid.title}</Text>
        <View style={[styles.gridWrap, { gap }]}>
          {grid.items.map((item: NormalizedCard, idx: number) => (
            <TouchableOpacity
              key={`${grid.id}-${item.id}-${idx}`}
              style={{ width: cardWidth }}
              activeOpacity={0.82}
              onPress={() => handleAction(item.action, item.title)}
            >
              <View style={[styles.gridThumbWrap, { width: cardWidth, height: cardHeight }]}>
                {item.imageUrl ? (
                  <SmartImage
                    uri={item.imageUrl}
                    fallbackUri={item.fallbackImageUrl}
                    style={styles.fullImg}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.fullImg, styles.placeholder]}>
                    <Text style={styles.placeholderText} numberOfLines={2}>
                      {item.title}
                    </Text>
                  </View>
                )}

                {item.playable ? (
                  <View style={styles.playOverlayBadge}>
                    <Ionicons name="play" size={12} color="#fff" />
                  </View>
                ) : null}

                {item.duration ? (
                  <View style={styles.durationChip}>
                    <Text style={styles.durationText}>{item.duration}</Text>
                  </View>
                ) : null}

                {item.calloutBadge ? (
                  <View style={styles.calloutChip}>
                    <Text style={styles.calloutText}>{item.calloutBadge}</Text>
                  </View>
                ) : null}
              </View>

              {isLandscape ? (
                <View style={styles.gridCaption}>
                  <Text style={styles.gridTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.gridSub} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  const hasContent =
    Boolean(exploreData?.heroResult) ||
    (exploreData?.trays?.length || 0) > 0 ||
    (exploreData?.grids?.length || 0) > 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <SessionBanner
        title="Search"
        onPressCookiePill={() => (navigation as any).navigate('Settings')}
        onPressLogin={() => navigation.navigate('Login')}
      />

      <View style={styles.searchBarWrap}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={theme.textDim} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => loadExplore(query)}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={exploreData?.placeholder || 'Movies, shows and more'}
            placeholderTextColor={theme.textDim}
          />
          {query ? (
            <TouchableOpacity
              onPress={() => {
                setQuery('');
                loadExplore('');
              }}
            >
              <Ionicons name="close-circle" size={18} color={theme.textDim} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity style={styles.searchBtn} onPress={() => loadExplore(query)}>
          <Text style={styles.searchBtnText}>Go</Text>
        </TouchableOpacity>
      </View>

      {loading && !hasContent ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      ) : error && !hasContent ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => loadExplore(query)}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : !hasContent ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>No results found.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {loading ? <ActivityIndicator size="small" color={theme.accent} /> : null}

          {exploreData?.suggestedQueries && exploreData.suggestedQueries.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {exploreData.suggestedQueries.map((sq) => (
                <TouchableOpacity
                  key={sq.query}
                  style={styles.suggestionChip}
                  onPress={() => {
                    setQuery(sq.query);
                    loadExplore(sq.query);
                  }}
                >
                  <Ionicons name="search-outline" size={13} color={theme.accent} />
                  <Text style={styles.suggestionText}>{sq.displayName}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          {exploreData?.heroResult ? (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionHeading}>{exploreData.heroResult.sectionTitle}</Text>
              <TouchableOpacity
                style={styles.heroCard}
                activeOpacity={0.88}
                onPress={() =>
                  handleAction(exploreData.heroResult!.detailAction, exploreData.heroResult!.title)
                }
              >
                <View style={styles.heroImageWrap}>
                  {exploreData.heroResult.imageUrl ? (
                    <SmartImage
                      uri={exploreData.heroResult.imageUrl}
                      fallbackUri={exploreData.heroResult.fallbackImageUrl}
                      style={styles.fullImg}
                      resizeMode="cover"
                    />
                  ) : null}
                  {exploreData.heroResult.callout ? (
                    <View style={styles.heroCalloutBadge}>
                      <Text style={styles.heroCalloutText}>{exploreData.heroResult.callout}</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.heroBody}>
                  <Text style={styles.heroTitle}>{exploreData.heroResult.title}</Text>
                  {exploreData.heroResult.metaTags.length > 0 ? (
                    <Text style={styles.heroMeta}>
                      {exploreData.heroResult.metaTags.join('  •  ')}
                    </Text>
                  ) : null}

                  {exploreData.heroResult.primaryCtaLabel &&
                  exploreData.heroResult.primaryCtaAction ? (
                    <TouchableOpacity
                      style={styles.heroCtaBtn}
                      onPress={() =>
                        handleAction(
                          exploreData.heroResult!.primaryCtaAction!,
                          exploreData.heroResult!.title
                        )
                      }
                    >
                      <Ionicons name="play" size={15} color="#fff" />
                      <Text style={styles.heroCtaText}>
                        {exploreData.heroResult.primaryCtaLabel}
                        {exploreData.heroResult.primaryCtaSubLabel
                          ? `  ·  ${exploreData.heroResult.primaryCtaSubLabel}`
                          : ''}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </TouchableOpacity>
            </View>
          ) : null}

          {exploreData?.trays?.map((tray) => (
            <ContentTray key={tray.id} tray={tray} onAction={handleAction} />
          ))}

          {exploreData?.grids?.map(renderGridSection)}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  searchBarWrap: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, color: theme.text, fontSize: 14 },
  searchBtn: {
    backgroundColor: theme.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  searchBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  scrollContent: { paddingTop: 12, paddingBottom: 32, gap: 18 },
  chipRow: { paddingHorizontal: 16, gap: 8 },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
  },
  suggestionText: { color: theme.text, fontSize: 12, fontWeight: '600' },
  sectionBlock: { paddingHorizontal: 16, gap: 10 },
  sectionHeading: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  heroCard: {
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  heroImageWrap: {
    width: '100%',
    height: 196,
    backgroundColor: theme.surfaceAlt,
    position: 'relative',
  },
  heroCalloutBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(11,14,20,0.88)',
    borderWidth: 1,
    borderColor: theme.gold,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  heroCalloutText: { color: theme.gold, fontSize: 11, fontWeight: '800' },
  heroBody: { padding: 14, gap: 6 },
  heroTitle: { color: theme.text, fontSize: 18, fontWeight: '800' },
  heroMeta: { color: theme.textMuted, fontSize: 12 },
  heroCtaBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  heroCtaText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  gridThumbWrap: {
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: theme.surfaceAlt,
    position: 'relative',
  },
  fullImg: { width: '100%', height: '100%' },
  placeholder: { alignItems: 'center', justifyContent: 'center', padding: 6 },
  placeholderText: { color: theme.textMuted, fontSize: 11, textAlign: 'center' },
  playOverlayBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationChip: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(11,14,20,0.85)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  durationText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  calloutChip: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(11,14,20,0.85)',
    borderWidth: 1,
    borderColor: theme.gold,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  calloutText: { color: theme.gold, fontSize: 9, fontWeight: '800' },
  gridCaption: { marginTop: 6, gap: 2 },
  gridTitle: { color: theme.text, fontSize: 12, fontWeight: '700' },
  gridSub: { color: theme.textMuted, fontSize: 11 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errorText: { color: theme.live, fontSize: 14, textAlign: 'center' },
  emptyText: { color: theme.textMuted, fontSize: 14 },
  retryBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryText: { color: '#fff', fontWeight: '700' },
});
