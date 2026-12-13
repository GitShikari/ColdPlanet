import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { theme } from '../theme';
import type { WatchSkip } from '../api/bffParser';

export interface PlayerOption {
  id: string;
  label: string;
  detail?: string;
  disabled?: boolean;
}

export interface PlayerTrack extends PlayerOption {
  language?: string;
}

export interface PlayerSettings {
  quality: { selected: string; options: PlayerOption[]; onSelect: (id: string) => void };
  audio: { selected: string | null; options: PlayerOption[]; onSelect: (id: string) => void };
  subtitles: { selected: string; options: PlayerOption[]; onSelect: (id: string) => void };
}

export type UpNext =
  | { title: string; seconds: number; onPlay: () => void; onCancel: () => void }
  | { title?: undefined; onCancel: () => void };

export interface WatchNextCue {
  start: number;
  label: string;
  onPlay: () => void;
}

interface Props {
  title?: string;
  position: number;
  duration: number;
  playing: boolean;
  buffering: boolean;
  fullscreen: boolean;
  live: boolean;
  settings: PlayerSettings;
  upNext?: UpNext;
  skips?: WatchSkip[];
  watchNext?: WatchNextCue;
  onToggle: () => void;
  onSeek: (seconds: number) => void;
  onFullscreen: () => void;
}

const sections = [
  ['quality', 'Quality'],
  ['audio', 'Audio'],
  ['subtitles', 'Subtitles'],
] as const;

type Section = (typeof sections)[number][0];

function timeLabel(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const remainder = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

function IconButton({ icon, label, onPress, main = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  main?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.iconButton, main && styles.mainButton, pressed && styles.pressed]}>
      <Ionicons name={icon} color={theme.text} size={main ? 29 : 22} />
    </Pressable>
  );
}

export function PlaybackControls({
  title, position, duration, playing, buffering, fullscreen, live, settings, upNext, skips, watchNext,
  onToggle, onSeek, onFullscreen,
}: Props) {
  const [visible, setVisible] = useState(true);
  const [section, setSection] = useState<Section | null>(null);
  const railWidth = useRef(0);
  const shown = visible || !playing || buffering;
  const canSeek = !live && Number.isFinite(duration) && duration > 0;
  const ratio = canSeek ? Math.max(0, Math.min(1, position / duration)) : 0;
  const skip = canSeek && skips?.find((marker) =>
    position >= marker.start && position < marker.end && marker.end <= duration);
  const nextCue = !live && watchNext && position >= watchNext.start;

  useEffect(() => {
    if (!visible || !playing || buffering || section || upNext) return;
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [visible, playing, buffering, section, upNext]);

  useEffect(() => {
    if (upNext) setSection(null);
  }, [upNext]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={shown ? 'Hide playback controls' : 'Show playback controls'}
        onPress={() => setVisible(!shown)}
      />

      {shown && !section && !upNext ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <LinearGradient colors={['#020610c9', '#02061000']} style={styles.topShade} pointerEvents="none" />
          <View style={styles.topBar} pointerEvents="box-none">
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <IconButton icon="options-outline" label="Playback settings" onPress={() => setSection('quality')} />
          </View>
          <View style={styles.transport} pointerEvents="box-none">
            {canSeek && <IconButton icon="play-back" label="Back 10 seconds" onPress={() => onSeek(position - 10)} />}
            {buffering
              ? <View style={styles.mainButton}><ActivityIndicator color={theme.text} /></View>
              : <IconButton main icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} onPress={onToggle} />}
            {canSeek && <IconButton icon="play-forward" label="Forward 10 seconds" onPress={() => onSeek(position + 10)} />}
          </View>
          <LinearGradient colors={['#02061000', '#020610e8']} style={styles.bottomShade} pointerEvents="none" />
          <View style={styles.bottomBar}>
            {canSeek ? (
              <Pressable
                style={styles.railTouch}
                onLayout={(event) => { railWidth.current = event.nativeEvent.layout.width; }}
                onPress={(event) => {
                  if (railWidth.current > 0) onSeek(duration * event.nativeEvent.locationX / railWidth.current);
                }}
                accessibilityRole="adjustable"
                accessibilityLabel="Playback position"
                accessibilityValue={{ min: 0, max: Math.ceil(duration), now: Math.round(position) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) => onSeek(position + (nativeEvent.actionName === 'increment' ? 10 : -10))}
              >
                <View style={styles.rail} pointerEvents="none">
                  <View style={[styles.fill, { width: `${100 * ratio}%` }]} />
                  <View style={[styles.thumb, { left: `${100 * ratio}%` }]} />
                </View>
              </Pressable>
            ) : null}
            <View style={styles.bottomRow}>
              <Text style={styles.time}>{live ? 'LIVE' : canSeek ? `${timeLabel(position)} / ${timeLabel(duration)}` : ''}</Text>
              <IconButton icon={fullscreen ? 'contract-outline' : 'expand-outline'}
                label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onPress={onFullscreen} />
            </View>
          </View>
        </View>
      ) : null}

      {!section && !upNext && !buffering && (skip || nextCue) ? (
        <View style={[styles.cues, shown && styles.cuesAboveControls]} pointerEvents="box-none">
          {skip ? (
            <Pressable accessibilityRole="button" onPress={() => onSeek(skip.end)} style={styles.cue}>
              <Text style={styles.cueLabel}>{skip.title}</Text>
            </Pressable>
          ) : null}
          {nextCue ? (
            <Pressable accessibilityRole="button" onPress={watchNext.onPlay} style={styles.cue}>
              <Ionicons name="play-skip-forward" size={15} color={theme.text} />
              <Text style={styles.cueLabel}>{watchNext.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {section && !upNext ? (
        <View style={styles.panel}>
          <View style={styles.panelTop}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionTabs}>
              {sections.map(([id, label]) => (
                <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: section === id }}
                  style={[styles.tab, section === id && styles.activeTab]} onPress={() => setSection(id)}>
                  <Text style={[styles.tabLabel, section === id && styles.activeLabel]}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <IconButton icon="close" label="Close settings" onPress={() => setSection(null)} />
          </View>
          <ScrollView style={styles.options} nestedScrollEnabled>
            {settings[section].options.length === 0 ? <Text style={styles.empty}>No tracks available</Text> : null}
            {settings[section].options.map((option) => {
              const selected = settings[section].selected === option.id;
              return (
                <Pressable key={option.id} accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: option.disabled }}
                  disabled={option.disabled} style={styles.option}
                  onPress={() => { settings[section].onSelect(option.id); setSection(null); }}>
                  <View style={styles.optionText}>
                    <Text style={[styles.optionLabel, selected && styles.activeLabel, option.disabled && styles.disabled]}>{option.label}</Text>
                    {option.detail ? <Text style={styles.optionDetail}>{option.detail}</Text> : null}
                  </View>
                  {option.disabled ? <Ionicons name="lock-closed-outline" size={16} color={theme.textMuted} /> : null}
                  {selected ? <Ionicons name="checkmark-circle" size={21} color={theme.accent} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {upNext ? (
        <View style={styles.nextOverlay}>
          <View style={styles.nextCard}>
            {upNext.title !== undefined ? (
              <>
                <Text style={styles.nextCountdown} accessibilityLiveRegion="polite">Next episode in {upNext.seconds}s</Text>
                <Text style={styles.nextTitle} numberOfLines={2}>{upNext.title}</Text>
              </>
            ) : <Text style={styles.nextTitle} accessibilityLiveRegion="polite">No next episode available yet.</Text>}
            <View style={styles.nextActions}>
              <Pressable accessibilityRole="button" onPress={upNext.onCancel} style={styles.nextCancel}>
                <Text style={styles.nextCancelText}>{upNext.title !== undefined ? 'Cancel' : 'Close'}</Text>
              </Pressable>
              {upNext.title !== undefined ? (
                <Pressable accessibilityRole="button" onPress={upNext.onPlay} style={styles.nextPlay}>
                  <Text style={styles.nextPlayText}>Play now</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 68 },
  topBar: { position: 'absolute', top: 0, left: 14, right: 5, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: theme.text, fontWeight: '800', fontSize: 15 },
  transport: { position: 'absolute', top: '50%', marginTop: -26, left: 0, right: 0, flexDirection: 'row', gap: 16, justifyContent: 'center', alignItems: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  mainButton: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#172641dc', borderWidth: 1, borderColor: '#cde8ff66' },
  pressed: { opacity: 0.62 },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 78 },
  bottomBar: { position: 'absolute', left: 14, right: 8, bottom: 1 },
  railTouch: { height: 26, paddingHorizontal: 4, justifyContent: 'center' },
  rail: { height: 3, backgroundColor: '#f3f7ff55', borderRadius: 2 },
  fill: { height: 3, backgroundColor: theme.accent, borderRadius: 2 },
  thumb: { width: 11, height: 11, marginLeft: -5, top: -4, backgroundColor: theme.text, borderRadius: 6, position: 'absolute' },
  bottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  time: { fontSize: 12, fontWeight: '700', color: theme.text, fontVariant: ['tabular-nums'] },
  cues: { position: 'absolute', right: 12, bottom: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cuesAboveControls: { bottom: 76 },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38, paddingHorizontal: 12,
    borderRadius: 8, backgroundColor: '#172641ed', borderColor: '#cde8ff66', borderWidth: 1 },
  cueLabel: { color: theme.text, fontSize: 13, fontWeight: '700' },
  panel: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#0d1523f5', paddingHorizontal: 12 },
  panelTop: { flexDirection: 'row', alignItems: 'center', borderBottomColor: theme.border, borderBottomWidth: 1 },
  sectionTabs: { gap: 6, alignItems: 'center' },
  tab: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 6 },
  activeTab: { backgroundColor: theme.surfaceAlt },
  tabLabel: { fontWeight: '700', fontSize: 12, color: theme.textMuted },
  activeLabel: { color: theme.accent },
  options: { flex: 1 },
  option: { paddingHorizontal: 10, minHeight: 40, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: 14, fontWeight: '600', color: theme.text },
  optionDetail: { fontSize: 11, color: theme.textMuted },
  disabled: { color: theme.textMuted },
  empty: { padding: 12, color: theme.textMuted },
  nextOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#060912ae', alignItems: 'center', justifyContent: 'center', padding: 14 },
  nextCard: { width: '100%', maxWidth: 350, gap: 7, backgroundColor: theme.surface, borderRadius: 12, borderColor: theme.border, borderWidth: 1, padding: 14 },
  nextCountdown: { color: theme.accent, fontWeight: '700', fontSize: 13 },
  nextTitle: { color: theme.text, fontWeight: '800', fontSize: 17 },
  nextActions: { marginTop: 4, flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  nextCancel: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 7, backgroundColor: theme.surfaceAlt },
  nextCancelText: { color: theme.text, fontWeight: '600' },
  nextPlay: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 7, backgroundColor: theme.accent },
  nextPlayText: { color: theme.bg, fontWeight: '800' },
});
