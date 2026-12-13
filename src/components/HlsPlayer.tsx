import React, { useEffect, useMemo, useRef } from 'react';
import { AppState, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useEvent } from 'expo';
import { AudioTrack, ContentType, VideoView, useVideoPlayer } from 'expo-video';
import { theme } from '../theme';
import { PlaybackControls, PlayerSettings, PlayerTrack, UpNext, WatchNextCue } from './PlaybackControls';
import type { WatchSkip } from '../api/bffParser';

export type PlayerSubtitleOption = PlayerTrack;

export interface HlsPlayerProps {
  uri: string;
  contentType?: ContentType;
  headers?: Record<string, string>;
  /** Widevine licence server for DRM-protected DASH streams. */
  drm?: { licenseServer: string; headers?: Record<string, string> } | null;
  maxHeight?: number | null;
  selectedSubtitleId?: string | null;
  onSubtitleTracks?: (tracks: PlayerSubtitleOption[]) => void;
  onPlaybackError?: (message: string) => void;
  resumeFrom?: number;
  onProgress?: (position: number, duration: number, immediate?: boolean) => void;
  onComplete?: () => void;
  title?: string;
  fullscreen: boolean;
  onFullscreen: () => void;
  settings: PlayerSettings;
  upNext?: UpNext;
  skips?: WatchSkip[];
  watchNext?: WatchNextCue;
  selectedAudioId?: string | null;
  onAudioTracks?: (tracks: PlayerTrack[], currentId: string | null) => void;
  onQualityHeights?: (heights: number[]) => void;
}

const audioId = (track: AudioTrack) => track.id || (track.language + ':' + track.label);

export const HlsPlayer: React.FC<HlsPlayerProps> = ({
  uri,
  contentType = 'hls',
  headers,
  drm = null,
  maxHeight = null,
  selectedSubtitleId = null,
  onSubtitleTracks,
  onPlaybackError,
  resumeFrom = 0,
  onProgress,
  onComplete,
  title,
  fullscreen,
  onFullscreen,
  settings,
  upNext,
  skips,
  watchNext,
  selectedAudioId,
  onAudioTracks,
  onQualityHeights,
}) => {
  const initialPosition = useRef(resumeFrom).current;
  const { width, height } = useWindowDimensions();
  // On Android use a texture for clear streams and retain the secure-capable
  // SurfaceView for Widevine. Reattach only the surface after a window rotation.
  const surfaceType = Platform.OS === 'android' && !drm ? 'textureView' : 'surfaceView';
  const surfaceKey = Platform.OS === 'android' && drm
    ? (width > height ? 'landscape' : 'portrait')
    : 'video';

  const source = useMemo(
    () =>
      uri
        ? {
            uri,
            contentType,
            headers: headers && Object.keys(headers).length ? headers : undefined,
            drm: drm?.licenseServer
              ? {
                  type: 'widevine' as const,
                  licenseServer: drm.licenseServer,
                  headers: drm.headers,
                  // Audio/video and each quality tier can use different keys.
                  multiKey: true,
                }
              : undefined,
          }
        : null,
    [uri, contentType, headers, drm]
  );

  const player = useVideoPlayer(
    source,
    (p) => {
      p.loop = false;
      p.timeUpdateEventInterval = 0.5;
    }
  );
  const currentTime = useEvent(player, 'timeUpdate')?.currentTime ?? initialPosition;
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { availableAudioTracks } = useEvent(player, 'availableAudioTracksChange', {
    availableAudioTracks: player.availableAudioTracks,
  });
  const { audioTrack } = useEvent(player, 'audioTrackChange', { audioTrack: player.audioTrack });
  const { availableSubtitleTracks: nativeTracks } = useEvent(player, 'availableSubtitleTracksChange', {
    availableSubtitleTracks: player.availableSubtitleTracks,
  });
  const initialVideoTracks = useMemo(() => player.availableVideoTracks, [player]);
  const availableVideoTracks = useEvent(player, 'sourceLoad')?.availableVideoTracks ?? initialVideoTracks;

  useEffect(() => {
    onAudioTracks?.(availableAudioTracks.map((track) => ({
      id: audioId(track),
      label: track.label || track.name || track.language || 'Default audio',
      language: track.language,
    })), audioTrack ? audioId(audioTrack) : null);
  }, [availableAudioTracks, audioTrack, onAudioTracks]);

  useEffect(() => {
    const track = availableAudioTracks.find((value) => audioId(value) === selectedAudioId);
    if (track) player.audioTrack = track;
  }, [availableAudioTracks, player, selectedAudioId]);

  useEffect(() => {
    onQualityHeights?.(availableVideoTracks.map((track) => track.size.height).filter((height) => height > 0));
  }, [availableVideoTracks, onQualityHeights]);

  useEffect(() => {
    let started = false;
    let hasPlayed = false;
    let ended = false;
    let latest: { position: number; duration: number } | null = null;

    const start = () => {
      if (started || player.status !== 'readyToPlay') return;
      started = true;
      if (initialPosition > 0 && !player.isLive) {
        const duration = player.duration;
        player.currentTime = duration > 0
          ? Math.min(initialPosition, Math.max(0, duration - 1))
          : initialPosition;
      }
      player.play();
    };

    const record = (position: number, immediate = false) => {
      if (!hasPlayed || ended || player.isLive || !Number.isFinite(position) || position < 0) return;
      const duration = player.duration;
      latest = { position, duration };
      onProgress?.(position, duration, immediate);
    };

    const ready = player.addListener('statusChange', start);
    const time = player.addListener('timeUpdate', ({ currentTime }) => record(currentTime));
    const playing = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        hasPlayed = true;
        ended = false;
      } else {
        record(player.currentTime, true);
      }
    });
    const completion = player.addListener('playToEnd', () => {
      if (player.isLive) return;
      ended = true;
      onComplete?.();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') record(player.currentTime, true);
    });
    start();

    return () => {
      ready.remove();
      time.remove();
      playing.remove();
      completion.remove();
      appState.remove();
      if (latest && !ended) {
        if (player.status === 'error') onProgress?.(latest.position, latest.duration, true);
        else record(player.currentTime, true);
      }
    };
  }, [player, initialPosition, onProgress, onComplete]);

  useEffect(() => {
    if (maxHeight && maxHeight > 0) {
      player.maxResolution = {
        width: 16384,
        height: maxHeight,
      };
    } else {
      player.maxResolution = null;
    }
  }, [maxHeight, player]);

  useEffect(() => {
    onSubtitleTracks?.(nativeTracks.map((track, index) => ({
      id: track.id || String(index),
      label: track.label || track.language || `Track ${index + 1}`,
      language: track.language,
    })));
  }, [nativeTracks, onSubtitleTracks]);

  useEffect(() => {
    const subscription = player.addListener('statusChange', (ev) => {
      if (ev.status === 'error') {
        onPlaybackError?.(ev.error?.message || 'Unknown playback error');
      }
    });
    return () => subscription.remove();
  }, [player, onPlaybackError]);

  useEffect(() => {
    if (!selectedSubtitleId) {
      player.subtitleTrack = null;
      return;
    }
    const found = nativeTracks.find(
      (t, idx) => (t.id || String(idx)) === selectedSubtitleId
    );
    player.subtitleTrack = found || null;
  }, [selectedSubtitleId, nativeTracks, player]);

  return (
    <View style={[styles.background, fullscreen ? styles.fullscreen : styles.inline]}>
      <VideoView
        key={surfaceKey}
        player={player}
        style={StyleSheet.absoluteFill}
        surfaceType={surfaceType}
        nativeControls={false}
        allowsPictureInPicture
        contentFit="contain"
      />
      <PlaybackControls
        title={title}
        position={currentTime}
        duration={player.duration}
        playing={isPlaying}
        buffering={status === 'loading' || status === 'idle'}
        live={player.isLive}
        fullscreen={fullscreen}
        settings={settings}
        upNext={upNext}
        skips={skips}
        watchNext={watchNext}
        onFullscreen={onFullscreen}
        onToggle={() => {
          if (isPlaying) player.pause();
          else if (player.duration > 0 && player.currentTime >= player.duration - 0.05) player.replay();
          else player.play();
        }}
        onSeek={(seconds) => {
          if (player.duration > 0 && !player.isLive) player.currentTime = Math.max(0, Math.min(player.duration, seconds));
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  background: { width: '100%', backgroundColor: '#000' },
  inline: {
    aspectRatio: 16 / 9,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.border,
  },
  fullscreen: { flex: 1, minHeight: 0 },
});
