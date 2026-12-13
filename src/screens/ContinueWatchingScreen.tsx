import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SmartImage } from '../components/SmartImage';
import type { RootStackParamList } from '../navigation/types';
import { useWatchHistory, type WatchHistoryEntry } from '../state/WatchHistoryContext';
import { useSession } from '../state/SessionContext';
import { resolveNextEpisode } from '../api/nextEpisode';
import { theme } from '../theme';

function formatTime(seconds: number) {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

export function ContinueWatchingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { entries, ready, error, remove } = useWatchHistory();
  const { config, setSessionSnapshot } = useSession();
  const [lookup, setLookup] = useState<{ id: string; status: 'checking' | 'empty' | 'error' } | null>(null);
  const request = useRef(0);

  useEffect(() => () => { request.current += 1; }, []);

  const openEntry = async (item: WatchHistoryEntry) => {
    const id = ++request.current;
    if (!item.completed) {
      setLookup(null);
      navigation.navigate('Watch', { ...item.target, playbackPreferences: item.preferences });
      return;
    }
    setLookup({ id: item.id, status: 'checking' });
    const completed = new Set(entries.flatMap((entry) =>
      entry.completed && entry.target.contentId ? [entry.target.contentId] : []
    ));
    try {
      const next = await resolveNextEpisode(item.target, config.domain, completed, (session) => {
        if (id === request.current && navigation.isFocused()) setSessionSnapshot(session);
      });
      if (id !== request.current) return;
      if (next && navigation.isFocused()) {
        setLookup(null);
        navigation.navigate('Watch', { ...next, playbackPreferences: item.preferences });
      } else {
        setLookup(next ? null : { id: item.id, status: 'empty' });
      }
    } catch {
      if (id === request.current) setLookup({ id: item.id, status: 'error' });
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>Continue Watching</Text>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          </View>
        }
        ListEmptyComponent={ready
          ? (!error ? <Text style={styles.muted}>Titles you start watching on this device will appear here.</Text> : undefined)
          : <ActivityIndicator color={theme.accent} />}
        renderItem={({ item }) => {
          const progress = item.duration > 0 ? Math.min(100, 100 * item.position / item.duration) : 0;
          const status = lookup?.id === item.id ? lookup.status : null;
          return (
            <View style={styles.row}>
              <View style={styles.entryActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.completed ? `Find next episode after ${item.title}` : `Resume ${item.title} at ${formatTime(item.position)}`}
                  disabled={status === 'checking'}
                  onPress={() => openEntry(item)}
                  style={styles.openEntry}
                >
                  <View style={styles.thumbnail}>
                    {item.posterUrl || item.fallbackPosterUrl ? (
                      <SmartImage
                        uri={item.posterUrl || item.fallbackPosterUrl || null}
                        fallbackUri={item.fallbackPosterUrl}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    ) : <Ionicons name="film-outline" size={24} color={theme.textDim} />}
                  </View>
                  <View style={styles.itemInfo}>
                    <Text numberOfLines={2} style={styles.itemTitle}>{item.title}</Text>
                    {item.subtitle ? <Text numberOfLines={1} style={styles.muted}>{item.subtitle}</Text> : null}
                    <Text style={styles.muted}>
                      {item.completed ? 'Completed · Find next episode' : (
                        formatTime(item.position) + (item.duration > 0 ? ` / ${formatTime(item.duration)}` : '')
                      )}
                    </Text>
                    {!item.completed && item.duration > 0 ? (
                      <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${progress}%` }]} />
                      </View>
                    ) : null}
                  </View>
                  {status === 'checking'
                    ? <ActivityIndicator size="small" color={theme.accent} />
                    : <Ionicons name={item.completed ? 'play-skip-forward-outline' : 'play-circle-outline'} size={24} color={theme.accent} />}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.title} from Continue Watching`}
                  style={styles.remove}
                  onPress={() => {
                    if (lookup?.id === item.id) {
                      request.current += 1;
                      setLookup(null);
                    }
                    remove(item.id);
                  }}
                >
                  <Ionicons name="trash-outline" size={19} color={theme.textMuted} />
                </Pressable>
              </View>
              {status === 'empty' || status === 'error' ? (
                <View style={styles.result}>
                  <Text accessibilityLiveRegion="polite" style={styles.resultText}>
                    {status === 'empty' ? 'No next episode available yet.' : 'Could not check for the next episode. Tap the episode to retry.'}
                  </Text>
                  <Pressable accessibilityRole="button"
                    onPress={() => {
                      setLookup(null);
                      navigation.navigate('Watch', { ...item.target, playbackPreferences: item.preferences });
                    }}
                    style={styles.replay}>
                    <Text style={styles.replayText}>Replay</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  list: { padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
  header: { gap: 8, paddingVertical: 6 },
  title: { color: theme.text, fontSize: 26, fontWeight: '800' },
  muted: { color: theme.textMuted, fontSize: 13 },
  error: { color: theme.live, fontSize: 13 },
  row: {
    padding: 10, gap: 8,
    backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 10,
  },
  entryActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  openEntry: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  remove: { minHeight: 44, minWidth: 40, alignItems: 'center', justifyContent: 'center' },
  result: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
  resultText: { flex: 1, color: theme.textMuted, fontSize: 13 },
  replay: { paddingHorizontal: 10, paddingVertical: 7 },
  replayText: { color: theme.accent, fontWeight: '700', fontSize: 13 },
  thumbnail: {
    width: 106, aspectRatio: 16 / 9, borderRadius: 6, overflow: 'hidden',
    backgroundColor: theme.surfaceAlt, alignItems: 'center', justifyContent: 'center',
  },
  itemInfo: { flex: 1, gap: 4 },
  itemTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  progressTrack: { height: 3, borderRadius: 2, backgroundColor: theme.border, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: theme.accent },
});
