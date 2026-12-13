import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PlaybackPreferences, RootStackParamList } from '../navigation/types';
import { seriesHistoryKey } from '../utils/episodes';

const STORAGE_KEY = '@streamapp/watch_history_v1';

export interface WatchHistoryItem {
  id: string;
  target: RootStackParamList['Watch'];
  title: string;
  subtitle?: string;
  posterUrl: string | null;
  fallbackPosterUrl?: string | null;
  isEpisode?: boolean;
  seriesKey?: string;
  preferences?: PlaybackPreferences;
}

export interface WatchHistoryEntry extends WatchHistoryItem {
  position: number;
  duration: number;
  completed?: boolean;
}

interface WatchHistoryValue {
  entries: WatchHistoryEntry[];
  ready: boolean;
  error: string | null;
  saveProgress: (item: WatchHistoryItem, position: number, duration: number) => void;
  savePreferences: (id: string, preferences: PlaybackPreferences) => void;
  finish: (item: WatchHistoryItem, duration: number) => void;
  remove: (id: string) => void;
}

const WatchHistoryContext = createContext<WatchHistoryValue | null>(null);

const historyKey = (item: WatchHistoryItem) => item.seriesKey ?? seriesHistoryKey(item.target) ?? item.id;

export function WatchHistoryProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<WatchHistoryEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<WatchHistoryEntry[]>([]);
  const canWrite = useRef(false);
  const writes = useRef(Promise.resolve());

  const commit = useCallback((next: WatchHistoryEntry[]) => {
    if (!canWrite.current) return;
    current.current = next;
    setEntries(next);
    const snapshot = JSON.stringify(next);
    writes.current = writes.current.then(async () => {
      try {
        await AsyncStorage.setItem(STORAGE_KEY, snapshot);
        setError(null);
      } catch {
        setError('Could not save Continue Watching on this device.');
      }
    });
  }, []);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!active) return;
        const parsed = stored ? JSON.parse(stored) : [];
        const loaded = Array.isArray(parsed)
          ? parsed.filter((entry: WatchHistoryEntry | null): entry is WatchHistoryEntry =>
              Boolean(entry && typeof entry.id === 'string' && typeof entry.title === 'string' &&
                Number.isFinite(entry.position) && entry.position >= 0 &&
                Number.isFinite(entry.duration) && entry.duration >= 0 &&
                (typeof entry.target?.pageSlug === 'string' || typeof entry.target?.pageUrl === 'string')))
          : [];
        canWrite.current = true;
        const seen = new Set<string>();
        const latest = loaded.filter((entry) => {
          const key = historyKey(entry);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (latest.length !== loaded.length) {
          commit(latest);
        } else {
          current.current = latest;
          setEntries(latest);
        }
      })
      .catch(() => {
        if (active) setError('Could not read Continue Watching from this device.');
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => { active = false; };
  }, [commit]);

  const saveProgress = useCallback((item: WatchHistoryItem, position: number, duration: number) => {
    if (!Number.isFinite(position) || position < 0) return;
    const previous = current.current.find((entry) => entry.id === item.id);
    if (previous?.completed) return;
    if (!previous && position < 1) return;
    const nextDuration = Number.isFinite(duration) && duration > 0 ? duration : previous?.duration ?? 0;
    if (previous?.position === position && previous.duration === nextDuration) return;
    const key = historyKey(item);
    commit([
      { ...item, preferences: item.preferences ?? previous?.preferences, position, duration: nextDuration },
      ...current.current.filter((entry) => entry.id !== item.id && historyKey(entry) !== key),
    ]);
  }, [commit]);

  const savePreferences = useCallback((id: string, preferences: PlaybackPreferences) => {
    if (!current.current.some((entry) => entry.id === id)) return;
    commit(current.current.map((entry) => entry.id === id ? { ...entry, preferences } : entry));
  }, [commit]);

  const remove = useCallback((id: string) => {
    const remaining = current.current.filter((entry) => entry.id !== id);
    if (remaining.length !== current.current.length) commit(remaining);
  }, [commit]);

  const finish = useCallback((item: WatchHistoryItem, duration: number) => {
    if (!item.isEpisode) {
      remove(item.id);
      return;
    }
    const previous = current.current.find((entry) => entry.id === item.id);
    const end = previous?.duration || (Number.isFinite(duration) && duration > 0 ? duration : 0);
    const key = historyKey(item);
    commit([
      { ...item, preferences: item.preferences ?? previous?.preferences, position: end || previous?.position || 0, duration: end, completed: true },
      ...current.current.filter((entry) => entry.id !== item.id && historyKey(entry) !== key),
    ]);
  }, [commit, remove]);

  return (
    <WatchHistoryContext.Provider value={{ entries, ready, error, saveProgress, savePreferences, finish, remove }}>
      {children}
    </WatchHistoryContext.Provider>
  );
}

export function useWatchHistory() {
  const history = useContext(WatchHistoryContext);
  if (!history) throw new Error('useWatchHistory must be used inside WatchHistoryProvider');
  return history;
}
