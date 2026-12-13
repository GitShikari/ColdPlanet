import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { bffClient } from '../api/client';
import {
  ActionTarget,
  NormalizedDetailsPage,
  NormalizedEpisode,
  parseDetailsPage,
  parsePaginatedItems,
} from '../api/bffParser';
import { useSession } from '../state/SessionContext';
import { ContentTray } from '../components/ContentTray';
import { SmartImage } from '../components/SmartImage';
import { theme } from '../theme';
import { episodeRoutes, matchesEpisode } from '../utils/episodes';

type Props = NativeStackScreenProps<RootStackParamList, 'Details'>;

export const DetailsScreen: React.FC<Props> = ({ route, navigation }) => {
  const { pageSlug, pageUrl, title: initialTitle } = route.params;
  const { config, setSessionSnapshot } = useSession();

  const [details, setDetails] = useState<NormalizedDetailsPage | null>(null);
  const [episodes, setEpisodes] = useState<NormalizedEpisode[]>([]);
  const [nextEpisodesUrl, setNextEpisodesUrl] = useState<string | undefined>(undefined);
  const [selectedSeasonTitle, setSelectedSeasonTitle] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [loadingMoreEpisodes, setLoadingMoreEpisodes] = useState(false);
  const [seasonError, setSeasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const target = pageSlug || pageUrl;
      if (!target) {
        setError('Missing content URL');
        return;
      }
      const res = await bffClient.request(target, {
        method: 'GET',
        refererPath: pageSlug || '/in/home',
        preferredTemplate: 'DesktopDetailsPage',
      });
      setSessionSnapshot(res.session);
      const parsed = parseDetailsPage(res.data, config.domain);
      setDetails(parsed);
      setEpisodes(parsed.episodes);
      setNextEpisodesUrl(parsed.nextEpisodesUrl);
      const activeSeason = parsed.seasons.find((s) => s.isSelected) || parsed.seasons[0];
      if (activeSeason) setSelectedSeasonTitle(activeSeason.title);
    } catch (err: any) {
      setError(err?.message || 'Failed to load details');
    } finally {
      setLoading(false);
    }
  }, [pageSlug, pageUrl, config.domain, setSessionSnapshot]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const handleSelectSeason = async (seasonTitle: string, trayWidgetUrl?: string) => {
    setSelectedSeasonTitle(seasonTitle);
    setSeasonError(null);
    if (!trayWidgetUrl) return;
    try {
      setLoadingSeason(true);
      const res = await bffClient.request(trayWidgetUrl, {
        method: 'GET',
        refererPath: pageSlug || '/in/home',
      });
      setSessionSnapshot(res.session);
      const parsed = parsePaginatedItems(res.data, config.domain);
      if (parsed.episodes.length > 0) {
        setEpisodes(parsed.episodes);
      }
      setNextEpisodesUrl(parsed.nextUrl);
    } catch (err: any) {
      setSeasonError(err?.message || 'Failed to load season episodes');
    } finally {
      setLoadingSeason(false);
    }
  };

  const handleLoadMoreEpisodes = async () => {
    if (loadingMoreEpisodes || !nextEpisodesUrl) return;
    try {
      setLoadingMoreEpisodes(true);
      setSeasonError(null);
      const res = await bffClient.request(nextEpisodesUrl, {
        method: 'GET',
        refererPath: pageSlug || '/in/home',
      });
      setSessionSnapshot(res.session);
      const parsed = parsePaginatedItems(res.data, config.domain);
      if (parsed.episodes.length > 0) {
        setEpisodes((prev) => [...prev, ...parsed.episodes]);
      }
      setNextEpisodesUrl(parsed.nextUrl);
    } catch (err: any) {
      setSeasonError(err?.message || 'Failed to load more episodes');
    } finally {
      setLoadingMoreEpisodes(false);
    }
  };

  const handleAction = (target: ActionTarget, title?: string, episodeId?: string) => {
    if (target.kind === 'watch') {
      const queue = episodeRoutes(episodes);
      const episode = queue.find((item) => matchesEpisode(item, { ...target, contentId: episodeId }));
      navigation.navigate('Watch', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title: title || details?.title,
        parentTitle: details?.title,
        contentId: episode?.contentId || episodeId,
        episodeQueue: episode ? queue : undefined,
        episodeQueuePage: episode ? nextEpisodesUrl : undefined,
        series: episode ? { pageSlug, pageUrl } : undefined,
      });
    } else if (target.kind === 'paywall') {
      if (Platform.OS === 'web') {
        window.alert(`"${title || details?.title}" requires a subscription.`);
      } else {
        Alert.alert(
          'Subscription Required',
          `"${title || details?.title}" requires an active subscription on your account.`
        );
      }
    } else if (target.kind === 'detail') {
      navigation.push('Details', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
      });
    } else if (target.kind === 'page' && (target.pageUrl || target.pageSlug)) {
      navigation.navigate('TrayDetails', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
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
          {details?.title || initialTitle || 'Details'}
        </Text>
        <View style={{ width: 38 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      ) : error || !details ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error || 'Not available'}</Text>
          <TouchableOpacity style={styles.watchBtn} onPress={loadDetails}>
            <Text style={styles.watchBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.heroWrap}>
            {details.heroImageUrl ? (
              <SmartImage
                uri={details.heroImageUrl}
                fallbackUri={details.fallbackHeroImageUrl}
                style={styles.heroImg}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.heroImg, { backgroundColor: theme.surfaceAlt }]} />
            )}
            <LinearGradient
              colors={['rgba(11,14,20,0.1)', 'rgba(11,14,20,0.8)', '#0B0E14']}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.heroOverlay}>
              {details.titleCutoutUrl ? (
                <SmartImage
                  uri={details.titleCutoutUrl}
                  fallbackUri={details.fallbackTitleCutoutUrl}
                  style={styles.cutout}
                  resizeMode="contain"
                />
              ) : (
                <Text style={styles.heroTitle}>{details.title}</Text>
              )}

              {details.calloutText ? (
                <Text style={styles.callout}>{details.calloutText}</Text>
              ) : null}

              {details.tags.length > 0 ? (
                <Text style={styles.metaText}>{details.tags.join('  •  ')}</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.body}>
            <TouchableOpacity
              style={styles.watchBtn}
              activeOpacity={0.85}
              onPress={() => handleAction(details.watchAction, details.title)}
            >
              <Ionicons name="play" size={18} color="#fff" />
              <Text style={styles.watchBtnText}>
                {details.ctaLabel}
                {details.ctaSubLabel ? ` · ${details.ctaSubLabel}` : ''}
              </Text>
            </TouchableOpacity>

            {details.description ? (
              <Text style={styles.description}>{details.description}</Text>
            ) : null}

            {details.genres.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.genreScroll}>
                <View style={styles.genreRow}>
                  {details.genres.slice(0, 10).map((g, idx) => (
                    <View key={g + idx} style={styles.genreChip}>
                      <Text style={styles.genreText}>{g}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : null}

            {details.seasons.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Episodes</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.seasonRow}>
                    {details.seasons.map((s) => {
                      const active = s.title === selectedSeasonTitle;
                      return (
                        <TouchableOpacity
                          key={s.title}
                          style={[styles.seasonPill, active ? styles.seasonPillActive : null]}
                          onPress={() => handleSelectSeason(s.title, s.trayWidgetUrl)}
                        >
                          <Text style={[styles.seasonText, active ? styles.seasonTextActive : null]}>
                            {s.title}
                            {s.subTitle ? ` (${s.subTitle})` : ''}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>

                {loadingSeason ? (
                  <ActivityIndicator color={theme.accent} style={{ marginVertical: 14 }} />
                ) : null}

                {seasonError ? <Text style={styles.errorText}>{seasonError}</Text> : null}

                <View style={styles.episodeList}>
                  {episodes.map((ep) => (
                    <TouchableOpacity
                      key={ep.id}
                      style={styles.episodeCard}
                      activeOpacity={0.8}
                      onPress={() => handleAction(ep.action, ep.title, ep.id)}
                    >
                      <View style={styles.epThumbWrap}>
                        {ep.imageUrl ? (
                          <SmartImage
                            uri={ep.imageUrl}
                            fallbackUri={ep.fallbackImageUrl}
                            style={styles.epThumb}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={[styles.epThumb, { backgroundColor: theme.surfaceAlt }]} />
                        )}
                        <View style={styles.epPlayBadge}>
                          <Ionicons name="play" size={14} color="#fff" />
                        </View>
                      </View>
                      <View style={styles.epInfo}>
                        <Text style={styles.epTitle} numberOfLines={2}>
                          {ep.title}
                        </Text>
                        <Text style={styles.epTags} numberOfLines={1}>
                          {ep.tags.join(' · ')}
                        </Text>
                        <Text style={styles.epDesc} numberOfLines={2}>
                          {ep.description}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>

                {nextEpisodesUrl ? (
                  <TouchableOpacity
                    style={styles.loadMoreBtn}
                    disabled={loadingMoreEpisodes}
                    onPress={handleLoadMoreEpisodes}
                  >
                    {loadingMoreEpisodes ? (
                      <ActivityIndicator color={theme.accent} />
                    ) : (
                      <Text style={styles.loadMoreText}>Load More Episodes</Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {details.infoRows.length > 0 ? (
              <View style={styles.infoBox}>
                {details.infoRows.map((row, idx) => (
                  <View key={row.label + idx} style={styles.infoRow}>
                    <Text style={styles.infoLabel}>{row.label}</Text>
                    <Text style={styles.infoValue}>{row.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {details.relatedTrays.map((tray, idx) => (
            <ContentTray key={tray.id + idx} tray={tray} onAction={handleAction} />
          ))}
        </ScrollView>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  errorText: { color: theme.live, fontSize: 14 },
  scroll: { paddingBottom: 30 },
  heroWrap: { height: 280, position: 'relative', justifyContent: 'flex-end' },
  heroImg: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  heroOverlay: { padding: 16, gap: 6 },
  cutout: { width: 200, height: 60, alignSelf: 'flex-start' },
  heroTitle: { color: theme.text, fontSize: 26, fontWeight: '800' },
  callout: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  metaText: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
  body: { padding: 16, gap: 14 },
  watchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.primary,
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 10,
  },
  watchBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  description: { color: theme.textMuted, fontSize: 14, lineHeight: 20 },
  genreScroll: { marginVertical: 2 },
  genreRow: { flexDirection: 'row', gap: 8 },
  genreChip: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  genreText: { color: theme.textMuted, fontSize: 12 },
  section: { gap: 12, marginTop: 6 },
  sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '700' },
  seasonRow: { flexDirection: 'row', gap: 8 },
  seasonPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  seasonPillActive: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  seasonText: { color: theme.textMuted, fontSize: 13, fontWeight: '600' },
  seasonTextActive: { color: '#fff' },
  episodeList: { gap: 12 },
  episodeCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: theme.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 10,
  },
  epThumbWrap: {
    width: 136,
    height: 78,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  epThumb: { width: '100%', height: '100%' },
  epPlayBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(11,14,20,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  epInfo: { flex: 1, gap: 4 },
  epTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
  epTags: { color: theme.accent, fontSize: 11, fontWeight: '600' },
  epDesc: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
  loadMoreBtn: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  loadMoreText: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  infoBox: {
    backgroundColor: theme.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 10,
  },
  infoRow: { gap: 2 },
  infoLabel: { color: theme.textDim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  infoValue: { color: theme.text, fontSize: 13 },
});
