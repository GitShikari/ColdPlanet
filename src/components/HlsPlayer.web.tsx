import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Hls, { MediaPlaylist } from 'hls.js';
import { theme } from '../theme';
import type { HlsPlayerProps } from './HlsPlayer';
import { PlaybackControls } from './PlaybackControls';

const audioId = (track: MediaPlaylist) => `${track.lang || ''}:${track.name}`;

function selectQuality(hls: Hls, height: number | null) {
  if (!height) {
    hls.nextLevel = -1;
    return;
  }
  const audio = hls.audioTracks[hls.audioTrack];
  const best = hls.levels.reduce((selected, level, index) => {
    if (level.height <= 0 || level.height > height) return selected;
    if (audio?.url && !level.audioGroups?.some((group) =>
      hls.allAudioTracks.some((track) => track.groupId === group && audioId(track) === audioId(audio))
    )) return selected;
    return selected < 0 || level.height > hls.levels[selected].height ? index : selected;
  }, -1);
  hls.nextLevel = best;
}

export const HlsPlayer: React.FC<HlsPlayerProps> = ({
  uri, maxHeight = null, selectedSubtitleId = null, selectedAudioId = null,
  onSubtitleTracks, onAudioTracks, onQualityHeights, onPlaybackError,
  resumeFrom = 0, onProgress, onComplete,
  title, fullscreen, onFullscreen, settings, upNext, skips, watchNext,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const initialPosition = useRef(resumeFrom).current;
  const preferences = useRef({ maxHeight, selectedAudioId, selectedSubtitleId });
  preferences.current = { maxHeight, selectedAudioId, selectedSubtitleId };
  const [position, setPosition] = useState(initialPosition);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !uri) return;

    let played = false;
    let ended = false;
    const start = () => {
      setDuration(video.duration);
      if (initialPosition > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(initialPosition, Math.max(0, video.duration - 1));
      }
      setBuffering(false);
      video.play().catch(() => {});
    };
    const record = (immediate = false) => {
      setPosition(video.currentTime);
      if (played && !ended && Number.isFinite(video.duration) && video.duration > 0) {
        onProgress?.(video.currentTime, video.duration, immediate);
      }
    };
    const timeUpdate = () => record();
    const flush = () => record(true);
    const started = () => {
      played = true;
      ended = false;
      setPlaying(true);
      setBuffering(false);
    };
    const paused = () => { setPlaying(false); flush(); };
    const waiting = () => setBuffering(true);
    const complete = () => {
      if (!Number.isFinite(video.duration)) return;
      ended = true;
      setPlaying(false);
      onComplete?.();
    };
    video.addEventListener('loadedmetadata', start);
    video.addEventListener('playing', started);
    video.addEventListener('waiting', waiting);
    video.addEventListener('timeupdate', timeUpdate);
    video.addEventListener('seeked', flush);
    video.addEventListener('pause', paused);
    video.addEventListener('ended', complete);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);

    const hls = Hls.isSupported() ? new Hls({ enableWorker: true, lowLatencyMode: true }) : null;
    if (hls) {
      hlsRef.current = hls;
      const publishAudio = () => {
        const active = hls.audioTracks[hls.audioTrack];
        onAudioTracks?.(
          [...new Map(hls.allAudioTracks.map((track) => [audioId(track), {
            id: audioId(track), label: track.name || track.lang || 'Default audio', language: track.lang,
          }])).values()],
          active ? audioId(active) : null
        );
      };
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        onQualityHeights?.(hls.levels.map((level) => level.height).filter((height) => height > 0));
        const audio = hls.allAudioTracks.find((track) => audioId(track) === preferences.current.selectedAudioId);
        if (audio) hls.setAudioOption(audio);
        selectQuality(hls, preferences.current.maxHeight);
        publishAudio();
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, publishAudio);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, publishAudio);
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        onSubtitleTracks?.(data.subtitleTracks.map((track, index) => ({
          id: String(index), label: track.name || track.lang || `Subtitle ${index + 1}`, language: track.lang,
        })));
        hls.subtitleTrack = preferences.current.selectedSubtitleId == null
          ? -1 : Number(preferences.current.selectedSubtitleId);
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setBuffering(false);
          onPlaybackError?.(data.details || 'HLS playback error');
        }
      });
      hls.loadSource(uri);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = uri;
    }

    return () => {
      if (played && !ended && Number.isFinite(video.duration)) onProgress?.(video.currentTime, video.duration, true);
      video.removeEventListener('loadedmetadata', start);
      video.removeEventListener('playing', started);
      video.removeEventListener('waiting', waiting);
      video.removeEventListener('timeupdate', timeUpdate);
      video.removeEventListener('seeked', flush);
      video.removeEventListener('pause', paused);
      video.removeEventListener('ended', complete);
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      hls?.destroy();
      hlsRef.current = null;
      video.removeAttribute('src');
    };
  }, [uri, initialPosition, onSubtitleTracks, onAudioTracks, onQualityHeights, onPlaybackError, onProgress, onComplete]);

  useEffect(() => {
    const hls = hlsRef.current;
    if (hls?.levels.length) selectQuality(hls, maxHeight);
  }, [maxHeight]);

  useEffect(() => {
    const hls = hlsRef.current;
    const track = hls?.allAudioTracks.find((item) => audioId(item) === selectedAudioId);
    if (hls && track) hls.setAudioOption(track);
  }, [selectedAudioId]);

  useEffect(() => {
    if (hlsRef.current) hlsRef.current.subtitleTrack = selectedSubtitleId == null ? -1 : Number(selectedSubtitleId);
  }, [selectedSubtitleId]);

  return (
    <View style={[styles.background, fullscreen ? styles.fullscreen : styles.inline]}>
      <video ref={videoRef} playsInline
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
      <PlaybackControls
        title={title} position={position} duration={duration} playing={playing} buffering={buffering}
        live={duration === Infinity} fullscreen={fullscreen} settings={settings} upNext={upNext}
        skips={skips} watchNext={watchNext}
        onFullscreen={onFullscreen}
        onToggle={() => {
          const video = videoRef.current;
          if (video?.paused) video.play().catch(() => {});
          else video?.pause();
        }}
        onSeek={(seconds) => {
          if (videoRef.current && Number.isFinite(duration) && duration > 0) {
            videoRef.current.currentTime = Math.max(0, Math.min(duration, seconds));
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  background: { width: '100%', backgroundColor: '#000' },
  inline: {
    aspectRatio: 16 / 9, maxHeight: 480,
    borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: theme.border,
  },
  fullscreen: { flex: 1, minHeight: 0 },
});
