import { ActionTarget } from '../api/bffParser';

export interface EpisodeRoute {
  pageUrl?: string;
  pageSlug?: string;
  title: string;
  contentId: string;
  season?: number;
  episode?: number;
}

export interface TrackPreference {
  id?: string;
  language?: string;
  label?: string;
}

export interface PlaybackPreferences {
  qualityHeight: number | null;
  audio?: TrackPreference & { requestLanguage?: string };
  subtitle: TrackPreference | null;
}

export type RootStackParamList = {
  MainTabs: undefined;
  Login: undefined;
  Details: {
    pageUrl?: string;
    pageSlug?: string;
    title?: string;
  };
  TrayDetails: {
    pageUrl?: string;
    pageSlug?: string;
    title?: string;
  };
  Watch: {
    pageUrl?: string;
    pageSlug?: string;
    title?: string;
    parentTitle?: string;
    contentId?: string;
    episodeQueue?: EpisodeRoute[];
    episodeQueuePage?: string;
    nextEpisode?: EpisodeRoute;
    series?: { pageUrl?: string; pageSlug?: string };
    playbackPreferences?: PlaybackPreferences;
    startFullscreen?: boolean;
  };
};

export type MainTabParamList = {
  Home: undefined;
  Explore: undefined;
  Shows: undefined;
  Movies: undefined;
  Sports: undefined;
  Settings: undefined;
};

export type NavigationActionHandler = (target: ActionTarget, title?: string) => void;
