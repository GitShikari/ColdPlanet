import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { EpisodeRoute, PlaybackPreferences, RootStackParamList } from '../navigation/types';
import { bffClient, HlsVariant } from '../api/client';
import {
  ActionTarget,
  NormalizedAudioLang,
  NormalizedEpisode,
  NormalizedWatchPage,
  parsePaginatedItems,
  parseWatchPage,
} from '../api/bffParser';
import { useSession } from '../state/SessionContext';
import { useWatchHistory } from '../state/WatchHistoryContext';
import { HlsPlayer, PlayerSubtitleOption } from '../components/HlsPlayer';
import type { PlayerOption, PlayerSettings, PlayerTrack } from '../components/PlaybackControls';
import { SmartImage } from '../components/SmartImage';
import { theme } from '../theme';
import { canPageForward, episodeRoutes, findNextEpisode, seriesHistoryKey, seriesTarget, serverNextEpisode } from '../utils/episodes';
import { preferredTrack, trackMatchesLanguage } from '../utils/playbackPreferences';

type Props = NativeStackScreenProps<RootStackParamList, 'Watch'>;
const defaultPreferences: PlaybackPreferences = { qualityHeight: null, subtitle: null };

function audioPreference(track: PlayerTrack, languages: NormalizedAudioLang[]): PlaybackPreferences['audio'] {
  const language = languages.find((item) => trackMatchesLanguage(track, item));
  return {
    id: track.id, label: track.label, language: track.language || language?.iso2code || language?.iso3code,
    requestLanguage: language?.iso3code,
  };
}

export const WatchScreen: React.FC<Props> = ({ route, navigation }) => {
  const {
    pageSlug, pageUrl, title: initialTitle, contentId: routeContentId, episodeQueue, episodeQueuePage, parentTitle, series,
    playbackPreferences,
  } = route.params;
  const { config, session, setSessionSnapshot } = useSession();
  const { entries, ready: historyReady, saveProgress, savePreferences, finish } = useWatchHistory();
  const isFocused = useIsFocused();

  const [watchData, setWatchData] = useState<NormalizedWatchPage | null>(null);
  const [activeUri, setActiveUri] = useState<string>('');
  const [activeContentType, setActiveContentType] = useState<'hls' | 'dash' | 'auto'>('hls');
  const [fallbackUri, setFallbackUri] = useState<string>('');
  const [streamHeaders, setStreamHeaders] = useState<Record<string, string>>({});
  type DrmInfo = { licenseServer: string; headers: Record<string, string> } | null;
  const [activeDrm, setActiveDrm] = useState<DrmInfo>(null);
  const [fallbackDrm, setFallbackDrm] = useState<DrmInfo>(null);
  const [fallbackFormat, setFallbackFormat] = useState<'hls' | 'dash'>('hls');
  const [resolvedVia, setResolvedVia] = useState('');
  const [variants, setVariants] = useState<HlsVariant[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerSubtitleOption[]>([]);
  const [audioTracks, setAudioTracks] = useState<PlayerTrack[]>([]);
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [videoHeights, setVideoHeights] = useState<number[]>([]);
  const [watchMoreEpisodes, setWatchMoreEpisodes] = useState<NormalizedEpisode[]>([]);
  const [followingPage, setFollowingPage] = useState<{ episodes: EpisodeRoute[]; nextUrl?: string }>();

  const [selectedLang, setSelectedLang] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(playbackPreferences ?? defaultPreferences);
  const preferenceRef = useRef(preferences);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const audioLanguages = useRef<NormalizedAudioLang[]>([]);
  const effectiveAudio = useRef<PlaybackPreferences['audio']>(undefined);
  const serverAudio = useRef<PlaybackPreferences['audio']>(undefined);
  const [fullscreen, setFullscreen] = useState(Boolean(route.params.startFullscreen));
  const [nextSeconds, setNextSeconds] = useState<number | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const relatedQueue = useMemo(() => episodeRoutes(watchMoreEpisodes), [watchMoreEpisodes]);
  const isEpisode = Boolean(episodeQueue?.length || watchData?.parentContentId ||
    watchData?.contentType === 'EPISODE' || /\/in\/(?:shows|tv-shows)\/.*\/watch(?:\?|$)/i.test(pageSlug || ''));
  const showTarget = useMemo(() => isEpisode
    ? seriesTarget({ pageSlug, pageUrl, series }, watchData?.parentContentId)
    : undefined, [isEpisode, pageSlug, pageUrl, series, watchData?.parentContentId]);
  const timeline = watchData?.milestones;
  const indicatedNext = useMemo(() => isEpisode ? serverNextEpisode(timeline?.next, {
    pageSlug, pageUrl, contentId: watchData?.contentId || routeContentId,
  }, [...(episodeQueue ?? []), ...relatedQueue]) : undefined,
  [isEpisode, timeline, pageSlug, pageUrl, watchData?.contentId, routeContentId, episodeQueue, relatedQueue]);
  const positionRef = useRef<{ id: string; position: number; savedAt: number } | null>(null);
  const preferenceSnapshot = useCallback(() => {
    const saved = preferenceRef.current;
    return saved.audio ? saved : { ...saved, audio: effectiveAudio.current ?? serverAudio.current };
  }, []);
  const historyItem = useMemo(() => {
    if (!watchData || watchData.isLive || (!pageSlug && !pageUrl)) return null;

    const contentId = watchData.contentId || routeContentId;
    return {
      id: contentId ? `content:${contentId}` : `route:${pageSlug || pageUrl}`,
      title: watchData.title === 'Now Playing' ? initialTitle || watchData.title : watchData.title,
      subtitle: watchData.subtitle,
      posterUrl: watchData.posterUrl,
      fallbackPosterUrl: watchData.fallbackPosterUrl,
      isEpisode,
      seriesKey: isEpisode ? seriesHistoryKey({ pageSlug, pageUrl, series: showTarget }, watchData.parentContentId) : undefined,
      target: {
        pageUrl, pageSlug, contentId, title: initialTitle || watchData.title, parentTitle, episodeQueuePage, series: showTarget,
        episodeQueue: episodeQueue || (isEpisode && relatedQueue.length ? relatedQueue : undefined),
        nextEpisode: indicatedNext,
      },
    };
  }, [watchData, pageUrl, pageSlug, routeContentId, initialTitle, episodeQueue, episodeQueuePage, parentTitle, isEpisode, relatedQueue, showTarget, indicatedNext]);

  const savedEntry = entries.find((entry) => entry.id === historyItem?.id);
  const savedPosition = savedEntry?.completed ? 0 : savedEntry?.position ?? 0;
  const resumeFrom = positionRef.current && positionRef.current.id === historyItem?.id
    ? positionRef.current.position
    : savedPosition;

  const handleProgress = useCallback((position: number, duration: number, immediate = false) => {
    if (!historyItem || !Number.isFinite(position) || position < 0) return;
    const now = Date.now();
    const previous = positionRef.current;
    const savedAt = previous?.id === historyItem.id ? previous.savedAt : 0;
    const seconds = Math.floor(position);
    const shouldSave = (seconds > 0 || savedAt > 0) && (immediate || now - savedAt >= 5000);
    positionRef.current = { id: historyItem.id, position, savedAt: shouldSave ? now : savedAt };
    if (shouldSave) saveProgress({ ...historyItem, preferences: preferenceSnapshot() }, seconds, duration);
  }, [historyItem, saveProgress, preferenceSnapshot]);

  const markFinished = useCallback(() => {
    if (!historyItem) return;
    positionRef.current = { id: historyItem.id, position: 0, savedAt: 0 };
    finish({ ...historyItem, preferences: preferenceSnapshot() }, (watchData?.durationMs ?? 0) / 1000);
  }, [historyItem, finish, watchData?.durationMs, preferenceSnapshot]);

  const handleComplete = useCallback(() => {
    markFinished();
    if (isEpisode) setNextSeconds(Math.ceil(timeline?.autoplaySeconds || 5));
  }, [isEpisode, markFinished, timeline?.autoplaySeconds]);

  const updatePreferences = (change: Partial<PlaybackPreferences>) => {
    const next = { ...preferenceSnapshot(), ...change };
    preferenceRef.current = next;
    setPreferences(next);
    if (historyItem) savePreferences(historyItem.id, next);
  };

  const loadWatchPage = useCallback(
    async (langOverride: string | null) => {
      try {
        setLoading(true);
        setError(null);
        setPlaybackError(null);
        setNextSeconds(null);
        setAudioTracks([]);
        setActiveAudioId(null);
        effectiveAudio.current = undefined;
        serverAudio.current = undefined;
        setSubtitleTracks([]);
        setVideoHeights([]);
        if (!pageSlug && !pageUrl) {
          setError('No Watch URL provided');
          return;
        }

        const res = await bffClient.resolveWatch({ pageSlug, pageUrl, lang: langOverride });
        setResolvedVia(res.via);
        const parsed = parseWatchPage(res.data, config.domain);
        setWatchData(parsed);
        audioLanguages.current = parsed.audioLanguages;

        const defaultAudio = parsed.audioLanguages.find((item) => item.iso3code === langOverride) ??
          parsed.audioLanguages.find((item) => item.isSelected) ?? parsed.audioLanguages[0];
        serverAudio.current = defaultAudio && {
          language: defaultAudio.iso2code || defaultAudio.iso3code,
          label: defaultAudio.name,
          requestLanguage: defaultAudio.iso3code,
        };
        setSelectedLang(langOverride || defaultAudio?.iso3code || null);

        if (parsed.playerError && !parsed.streamUrl && !parsed.fallbackUrl) {
          setSessionSnapshot(res.session);
          return;
        }

        const prepared = await bffClient.preparePlayableStream(
          parsed.streamUrl,
          parsed.fallbackUrl
        );
        setActiveUri(prepared.uri);
        setActiveContentType(parsed.streamUrl ? parsed.streamFormat : parsed.fallbackFormat);
        setFallbackFormat(parsed.fallbackFormat);
        setFallbackUri(prepared.fallbackUri);
        const primaryDrm = bffClient.buildDrmLicense(parsed.licenseUrl);
        const secondaryDrm = bffClient.buildDrmLicense(parsed.fallbackLicenseUrl);
        // If there was no primary URL, prepared.uri is already the fallback stream.
        setActiveDrm(parsed.streamUrl ? primaryDrm : secondaryDrm || primaryDrm);
        setFallbackDrm(secondaryDrm || primaryDrm);
        setStreamHeaders(prepared.headers);
        setVariants(prepared.variants);
        setSessionSnapshot(prepared.session);

        const inline = parsePaginatedItems({
          success: { space: res.data?.success?.page?.spaces?.player },
        }, config.domain);
        if (inline.episodes.length > 0) setWatchMoreEpisodes(inline.episodes);

        // Fetch WatchPage AdaptiveTabContainer episodes/related list if present
        if (parsed.watchMoreSpaceUrl) {
          try {
            const tabRes = await bffClient.request(parsed.watchMoreSpaceUrl, {
              method: 'GET',
              refererPath: pageSlug || '/in/home',
            });
            setSessionSnapshot(tabRes.session);
            const tabParsed = parsePaginatedItems(tabRes.data, config.domain);
            if (tabParsed.episodes.length > 0) {
              setWatchMoreEpisodes(tabParsed.episodes);
            }
          } catch {
            // non-fatal
          }
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to load stream');
      } finally {
        setLoading(false);
      }
    },
    [pageSlug, pageUrl, config.domain, setSessionSnapshot]
  );

  useEffect(() => {
    if (!historyReady) return;
    const contentId = routeContentId || pageUrl?.match(/[?&]content_id=(\d+)/)?.[1];
    const key = seriesHistoryKey({ pageSlug, pageUrl, series });
    const saved = entriesRef.current.find((entry) =>
      (contentId && entry.target.contentId === contentId) ||
      (pageSlug && entry.target.pageSlug === pageSlug) ||
      (pageUrl && entry.target.pageUrl === pageUrl)
    ) ?? (key && entriesRef.current.find((entry) =>
      (entry.seriesKey ?? seriesHistoryKey(entry.target)) === key
    ));
    const initial = playbackPreferences || (saved && saved.preferences) || defaultPreferences;
    preferenceRef.current = initial;
    setPreferences(initial);
    loadWatchPage(initial.audio?.requestLanguage || null);
  }, [loadWatchPage, historyReady, pageSlug, pageUrl, routeContentId, series, playbackPreferences]);

  const handleAudioTracks = useCallback((tracks: PlayerTrack[], currentId: string | null) => {
    setAudioTracks(tracks);
    setActiveAudioId(currentId);
    const current = tracks.find((track) => track.id === currentId) ?? (tracks.length === 1 ? tracks[0] : undefined);
    effectiveAudio.current = current && audioPreference(current, audioLanguages.current);
  }, []);

  const qualityOptions: PlayerOption[] = [{ id: 'auto', label: 'Auto' }];
  const actualHeights = [...new Set([...variants.map((variant) => variant.height), ...videoHeights])]
    .filter((height) => height > 0);
  const qualityByHeight = new Map<number, PlayerOption>();
  for (const quality of watchData?.qualityOptions ?? []) {
    const height = Number(quality.height);
    if (height > 0 && quality.code !== 'AUTO') qualityByHeight.set(height, {
      id: String(height), label: quality.title || `${height}p`,
      detail: quality.subtitle || (quality.title ? `${height}p` : undefined),
      disabled: quality.requiresSubscription,
    });
  }
  for (const height of actualHeights) {
    if (!qualityByHeight.has(height)) qualityByHeight.set(height, { id: String(height), label: `${height}p` });
  }
  qualityOptions.push(...[...qualityByHeight].sort(([a], [b]) => b - a).map(([, option]) => option));

  const audioOptions: PlayerOption[] = audioTracks.map((track) => ({
    id: 'track:' + track.id, label: track.label,
  }));
  for (const language of watchData?.audioLanguages ?? []) {
    if (!language.iso3code || !language.name) continue;
    const hasTrack = audioTracks.some((track) => trackMatchesLanguage(track, language));
    if (!hasTrack && !audioOptions.some((option) => option.id === 'language:' + language.iso3code)) {
      audioOptions.push({ id: 'language:' + language.iso3code, label: language.name, detail: language.description });
    }
  }
  const maxHeight = preferences.qualityHeight;
  const selectedAudioId = preferredTrack(audioTracks, preferences.audio)?.id ?? null;
  const selectedSubtitleId = preferredTrack(subtitleTracks, preferences.subtitle)?.id ?? null;
  const activeAudioOption = selectedAudioId ? 'track:' + selectedAudioId
    : activeAudioId ? 'track:' + activeAudioId
    : audioTracks.length === 1 ? 'track:' + audioTracks[0].id
    : selectedLang ? 'language:' + selectedLang : null;
  const settings: PlayerSettings = {
    quality: {
      selected: maxHeight ? String(maxHeight) : 'auto',
      options: qualityOptions,
      onSelect: (id) => updatePreferences({ qualityHeight: id === 'auto' ? null : Number(id) }),
    },
    audio: {
      selected: activeAudioOption,
      options: audioOptions,
      onSelect: (id) => {
        if (id.startsWith('track:')) {
          const track = audioTracks.find((item) => item.id === id.slice('track:'.length));
          if (track) updatePreferences({ audio: audioPreference(track, audioLanguages.current) });
        } else {
          const code = id.slice('language:'.length);
          const language = audioLanguages.current.find((item) => item.iso3code === code);
          if (!language) return;
          updatePreferences({ audio: { label: language.name, language: language.iso2code || code, requestLanguage: code } });
          loadWatchPage(code);
        }
      },
    },
    subtitles: {
      selected: selectedSubtitleId ?? 'off',
      options: [{ id: 'off', label: 'Off' }, ...subtitleTracks],
      onSelect: (id) => {
        const track = subtitleTracks.find((item) => item.id === id);
        updatePreferences({ subtitle: track ? { id: track.id, label: track.label, language: track.language } : null });
      },
    },
  };

  const handlePlaybackError = useCallback(
    (msg: string) => {
      if (fallbackUri && activeUri !== fallbackUri) {
        setVariants([]);
        setVideoHeights([]);
        setAudioTracks([]);
        setActiveAudioId(null);
        setSubtitleTracks([]);
        setActiveUri(fallbackUri);
        setActiveDrm(fallbackDrm);
        setActiveContentType(fallbackFormat);
        setPlaybackError(`Primary stream failed (${msg}). Switched to fallback stream.`);
      } else {
        setPlaybackError(msg);
      }
    },
    [fallbackUri, fallbackDrm, fallbackFormat, activeUri]
  );

  const currentEpisode = useMemo(() => ({
    contentId: watchData?.contentId || routeContentId, pageSlug, pageUrl,
  }), [watchData?.contentId, routeContentId, pageSlug, pageUrl]);
  const fullQueue = useMemo(() => [
    ...(episodeQueue ?? []), ...(followingPage?.episodes ?? []),
  ], [episodeQueue, followingPage]);
  const queuedNext = isEpisode ? findNextEpisode(fullQueue, currentEpisode) : undefined;
  const nextEpisode = indicatedNext || queuedNext || (isEpisode ? findNextEpisode(relatedQueue, currentEpisode) : undefined);

  const needsEpisodePage = !nextEpisode && Boolean(
    episodeQueuePage && !followingPage && episodeQueue && canPageForward(episodeQueue, currentEpisode)
  );
  useEffect(() => {
    if (!needsEpisodePage || !isFocused || !episodeQueuePage) return;
    let active = true;
    bffClient.request(episodeQueuePage, { method: 'GET', refererPath: pageSlug || '/in/home' })
      .then((response) => {
        if (!active) return;
        setSessionSnapshot(response.session);
        const parsed = parsePaginatedItems(response.data, config.domain);
        setFollowingPage({ episodes: episodeRoutes(parsed.episodes), nextUrl: parsed.nextUrl });
      })
      .catch(() => {
        if (active) setFollowingPage({ episodes: [] });
      });
    return () => { active = false; };
  }, [needsEpisodePage, isFocused, episodeQueuePage, pageSlug, config.domain, setSessionSnapshot]);

  const playNext = useCallback(() => {
    if (!nextEpisode) return;
    setNextSeconds(null);
    navigation.replace('Watch', {
      ...nextEpisode,
      episodeQueue: indicatedNext ? (fullQueue.length ? fullQueue : relatedQueue) : queuedNext ? fullQueue : relatedQueue,
      episodeQueuePage: (indicatedNext || queuedNext) ? (followingPage ? followingPage.nextUrl : episodeQueuePage) : undefined,
      parentTitle,
      series: showTarget,
      playbackPreferences: preferenceSnapshot(),
      startFullscreen: fullscreen,
    });
  }, [nextEpisode, indicatedNext, queuedNext, fullQueue, followingPage, episodeQueuePage, relatedQueue, parentTitle, fullscreen, navigation, showTarget, preferenceSnapshot]);

  useEffect(() => {
    if (!isFocused) {
      setNextSeconds(null);
      return;
    }
    if (nextSeconds === null || !nextEpisode) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      clearInterval(timer);
      if (nextSeconds <= 1) playNext();
      else setNextSeconds(nextSeconds - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isFocused, nextEpisode, nextSeconds, playNext]);

  useEffect(() => {
    navigation.setOptions({
      orientation: fullscreen ? 'landscape' : 'portrait',
      statusBarHidden: fullscreen,
      navigationBarHidden: fullscreen,
    });
    if (!fullscreen || !isFocused) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setFullscreen(false);
      return true;
    });
    return () => back.remove();
  }, [navigation, fullscreen, isFocused]);

  const handleAction = (target: ActionTarget, title?: string, episodeId?: string) => {
    if (target.kind === 'watch') {
      navigation.replace('Watch', {
        pageUrl: target.pageUrl,
        pageSlug: target.pageSlug,
        title,
        contentId: episodeId,
        episodeQueue: episodeId ? relatedQueue : undefined,
        parentTitle,
        series: showTarget,
        playbackPreferences: episodeId ? preferenceSnapshot() : undefined,
        startFullscreen: fullscreen,
      });
    } else if (target.kind === 'paywall') {
      navigation.navigate('Login');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, fullscreen && styles.fullscreen]} edges={fullscreen ? ['top', 'left', 'right', 'bottom'] : ['top']}>
      {!fullscreen || loading || error || !activeUri ? <View style={styles.topBar}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => fullscreen ? setFullscreen(false) : navigation.goBack()}>
          <Ionicons name={fullscreen ? 'contract-outline' : 'arrow-back'} size={20} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle} numberOfLines={1}>
          {watchData?.title || initialTitle || 'Player'}
        </Text>
        <View style={styles.cookiePill}>
          <Text style={styles.cookiePillText}>{session?.cookieCount ?? 0}🍪</Text>
        </View>
      </View> : null}

      <View style={fullscreen ? styles.fullscreenBody : styles.inlinePlayer}>
        {loading || !historyReady ? (
          <View style={[styles.playerPlaceholder, fullscreen && styles.fullscreenPlaceholder]}>
            <ActivityIndicator size="large" color={theme.accent} />
            <Text style={styles.loadingText}>Fetching live stream with cookies...</Text>
          </View>
        ) : error ? (
          <View style={[styles.playerPlaceholder, fullscreen && styles.fullscreenPlaceholder]}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => loadWatchPage(preferenceRef.current.audio?.requestLanguage || selectedLang)}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : watchData?.playerError && !activeUri ? (
          <View style={[styles.playerPlaceholder, fullscreen && styles.fullscreenPlaceholder]}>
            <Ionicons name="alert-circle-outline" size={28} color={theme.gold} />
            <Text style={styles.errorText}>{watchData.playerError.title}</Text>
            <Text style={styles.loadingText}>{watchData.playerError.message}</Text>
            {watchData.playerError.ctaLabel && watchData.playerError.ctaAction ? (
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() =>
                  handleAction(watchData.playerError!.ctaAction!, watchData.playerError!.title)
                }
              >
                <Text style={styles.retryBtnText}>{watchData.playerError.ctaLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : isFocused ? (
          <HlsPlayer
            key={activeUri}
            uri={activeUri}
            contentType={activeContentType}
            headers={streamHeaders}
            drm={activeDrm}
            maxHeight={maxHeight}
            selectedSubtitleId={selectedSubtitleId}
            onSubtitleTracks={setSubtitleTracks}
            onPlaybackError={handlePlaybackError}
            resumeFrom={resumeFrom}
            onProgress={handleProgress}
            onComplete={handleComplete}
            title={watchData?.title || initialTitle}
            fullscreen={fullscreen}
            onFullscreen={() => setFullscreen((value) => !value)}
            settings={settings}
            selectedAudioId={selectedAudioId}
            onAudioTracks={handleAudioTracks}
            onQualityHeights={setVideoHeights}
            skips={timeline?.skips}
            watchNext={nextEpisode && timeline?.nextStart !== undefined ? {
              start: timeline.nextStart,
              label: timeline.nextLabel || 'Watch Next',
              onPlay: () => { markFinished(); playNext(); },
            } : undefined}
            upNext={nextSeconds === null ? undefined : nextEpisode ? {
              title: nextEpisode.title, seconds: nextSeconds, onPlay: playNext, onCancel: () => setNextSeconds(null),
            } : needsEpisodePage ? undefined : { onCancel: () => setNextSeconds(null) }}
          />
        ) : null}
      </View>

      {!fullscreen ? <ScrollView style={styles.detailsScroll} contentContainerStyle={styles.scroll}>
        {playbackError ? (
          <View style={[styles.noticeBanner, { borderColor: theme.live }]}>
            <Ionicons name="warning" size={16} color={theme.live} />
            <Text style={[styles.noticeText, { color: theme.live }]}>{playbackError}</Text>
          </View>
        ) : null}

        {watchData ? (
          <View style={styles.metaBox}>
            <View style={styles.titleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{watchData.title}</Text>
                {watchData.subtitle ? (
                  <Text style={styles.subtitle}>{watchData.subtitle}</Text>
                ) : null}
              </View>
              {watchData.isLive ? (
                <View style={styles.liveTag}>
                  <Text style={styles.liveTagText}>LIVE</Text>
                </View>
              ) : null}
            </View>

            {watchData.ratingTitle ? (
              <Text style={styles.rating}>
                {watchData.ratingTitle} · {watchData.ratingSubtitle}
              </Text>
            ) : null}

            {watchData.isDrmOnly ? (
              <View style={[styles.noticeBanner, { borderColor: theme.gold }]}>
                <Ionicons name="lock-closed" size={16} color={theme.gold} />
                <Text style={[styles.noticeText, { color: theme.gold }]}>
                  DRM-protected stream ({watchData.playbackTags}).{' '}
                  {activeDrm
                    ? 'Playing with the Widevine licence returned by the server.'
                    : 'No licence URL was returned, so playback may fail.'}
                </Text>
              </View>
            ) : null}

            {watchMoreEpisodes.length > 0 ? (
              <View style={styles.optionGroup}>
                <Text style={styles.optionTitle}>Episodes / Up Next</Text>
                {watchMoreEpisodes.map((ep) => (
                  <TouchableOpacity
                    key={ep.id}
                    style={styles.epCard}
                    onPress={() => handleAction(ep.action, ep.title, ep.id)}
                  >
                    <SmartImage
                      uri={ep.imageUrl}
                      fallbackUri={ep.fallbackImageUrl}
                      style={styles.epThumb}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.epTitle} numberOfLines={2}>
                        {ep.title}
                      </Text>
                      <Text style={styles.epTags} numberOfLines={1}>
                        {ep.tags.join(' · ')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.debugToggle}
              onPress={() => setShowDebug((v) => !v)}
            >
              <Text style={styles.debugToggleText}>
                {showDebug ? 'Hide Stream & Cookie Details' : 'Show Stream & Cookie Details'}
              </Text>
              <Ionicons
                name={showDebug ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={theme.textMuted}
              />
            </TouchableOpacity>

            {showDebug ? (
              <View style={styles.debugBox}>
                <Text style={styles.debugLabel}>Active Stream URL</Text>
                <Text style={styles.debugVal} selectable>
                  {activeUri || '(none)'}
                </Text>

                <Text style={styles.debugLabel}>Resolved Via</Text>
                <Text style={styles.debugVal}>
                  {resolvedVia || '(n/a)'} · {activeContentType}
                </Text>

                <Text style={styles.debugLabel}>Licence URL</Text>
                <Text style={styles.debugVal} selectable>
                  {activeDrm?.licenseServer || '(none)'}
                </Text>

                <Text style={styles.debugLabel}>Parsed HLS Variants ({variants.length})</Text>
                <Text style={styles.debugVal}>
                  {variants.map((v) => v.label).join(', ') || 'None'}
                </Text>

                <Text style={styles.debugLabel}>Playback Tags</Text>
                <Text style={styles.debugVal}>{watchData.playbackTags || '(none)'}</Text>

                <Text style={styles.debugLabel}>Cookies Sent With Stream</Text>
                <Text style={styles.debugVal}>
                  {session?.cookies.map((c) => c.name).join(', ') || 'None'}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView> : playbackError && !fallbackUri ? (
        <Text style={styles.fullscreenError}>{playbackError}</Text>
      ) : null}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  fullscreen: { backgroundColor: '#000' },
  fullscreenBody: { flex: 1, minHeight: 0 },
  inlinePlayer: { paddingHorizontal: 16, paddingTop: 16 },
  fullscreenPlaceholder: { flex: 1, aspectRatio: undefined, borderRadius: 0, borderWidth: 0 },
  fullscreenError: { color: theme.live, textAlign: 'center', padding: 8 },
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
  topTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 8,
  },
  cookiePill: {
    backgroundColor: theme.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  cookiePillText: { color: theme.accent, fontSize: 11, fontWeight: '700' },
  detailsScroll: { flex: 1 },
  scroll: { padding: 16, gap: 16 },
  playerPlaceholder: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 16,
  },
  loadingText: { color: theme.textMuted, fontSize: 13, textAlign: 'center' },
  errorText: { color: theme.live, fontSize: 14, textAlign: 'center', fontWeight: '700' },
  retryBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: { color: '#fff', fontWeight: '700' },
  metaBox: { gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { color: theme.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: theme.textMuted, fontSize: 14, marginTop: 2 },
  liveTag: {
    backgroundColor: theme.live,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  liveTagText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  rating: { color: theme.textDim, fontSize: 12 },
  noticeBanner: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: 10,
    padding: 12,
  },
  noticeText: { flex: 1, color: theme.textMuted, fontSize: 12, lineHeight: 17 },
  optionGroup: { gap: 8 },
  optionTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
  epCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: theme.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 10,
    alignItems: 'center',
  },
  epThumb: { width: 120, height: 68, borderRadius: 6, backgroundColor: theme.surfaceAlt },
  epTitle: { color: theme.text, fontSize: 13, fontWeight: '700' },
  epTags: { color: theme.accent, fontSize: 11 },
  debugToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
    borderRadius: 10,
  },
  debugToggleText: { color: theme.textMuted, fontSize: 13, fontWeight: '600' },
  debugBox: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  debugLabel: { color: theme.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  debugVal: { color: theme.textMuted, fontSize: 11, fontFamily: 'monospace' },
});
