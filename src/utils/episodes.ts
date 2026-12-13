import type { NormalizedEpisode, WatchMilestones } from '../api/bffParser';
import type { EpisodeRoute, RootStackParamList } from '../navigation/types';

export function seriesTarget(target: RootStackParamList['Watch'], parentId?: string) {
  if (target.series?.pageSlug || target.series?.pageUrl) return target.series;
  const slug = target.pageSlug?.match(/^(?:https?:\/\/[^/]+)?(\/in\/(?:shows|tv-shows)\/[^/?#]+\/\d+)\//i)?.[1];
  if (slug) return { pageSlug: slug };
  const id = parentId || (target.pageUrl || target.pageSlug || '').match(/[?&]ulp_id=(\d+)/)?.[1];
  return id && /^\d+$/.test(id) ? { pageUrl: '/v2/pages/detail?content_id=' + id } : undefined;
}

export function seriesHistoryKey(target: RootStackParamList['Watch'], parentId?: string) {
  const show = seriesTarget(target, parentId);
  if (!show) return undefined;
  const slug = show.pageSlug?.split(/[?#]/)[0].replace(/\/+$/, '');
  const id = slug?.match(/\/(\d+)$/)?.[1] ||
    show.pageUrl?.match(/[?&]content_id=(\d+)/)?.[1] ||
    (parentId && /^\d+$/.test(parentId) ? parentId : undefined);
  return id ? 'series:' + id : slug ? 'series:' + slug.replace(/^https?:\/\/[^/]+/i, '') : undefined;
}

export function episodeRoutes(episodes: NormalizedEpisode[]): EpisodeRoute[] {
  return episodes.flatMap(({ id, title, tags, action }) => {
    if (action.kind !== 'watch' || (!action.pageSlug && !action.pageUrl)) return [];
    const numberedTag = tags.map((tag) => tag.match(/\bS(?:eason\s*)?(\d+)\s*E(?:p(?:isode)?\.?\s*)?(\d+)\b/i))
      .find((match) => match !== null);
    const episodeOnly = numberedTag ? null : title.match(/^Episode\s+(\d+)\b/i);
    return [{
      contentId: id,
      title,
      pageUrl: action.pageUrl,
      pageSlug: action.pageSlug,
      season: numberedTag ? Number(numberedTag[1]) : undefined,
      episode: numberedTag ? Number(numberedTag[2]) : episodeOnly ? Number(episodeOnly[1]) : undefined,
    }];
  });
}

export function matchesEpisode(episode: EpisodeRoute, current: RootStackParamList['Watch']) {
  return Boolean(
    (current.contentId && current.contentId === episode.contentId) ||
    (current.pageSlug && current.pageSlug === episode.pageSlug) ||
    (current.pageUrl && current.pageUrl === episode.pageUrl)
  );
}

export function serverNextEpisode(
  next: WatchMilestones['next'],
  current: RootStackParamList['Watch'],
  queue: EpisodeRoute[] = [],
): EpisodeRoute | undefined {
  if (!next) return undefined;
  const { pageSlug, pageUrl } = next.action;
  const path = pageSlug?.split('?')[0].replace(/\/$/, '');
  const contentId = pageUrl?.match(/[?&]content_id=(\d+)/)?.[1] ||
    path?.match(/\/(\d+)\/watch$/)?.[1] || '';
  if ((contentId && current.contentId === contentId) ||
      (path && current.pageSlug?.split('?')[0].replace(/\/$/, '') === path) ||
      (!path && current.pageUrl === pageUrl)) return undefined;
  const listed = queue.find((episode) => matchesEpisode(episode, { contentId, pageSlug, pageUrl }));
  return { ...listed, contentId: contentId || listed?.contentId || '', title: listed?.title || next.title, pageSlug, pageUrl };
}

export function findNextEpisode(queue: EpisodeRoute[], current: RootStackParamList['Watch']) {
  const index = queue.findIndex((episode) => matchesEpisode(episode, current));
  if (index < 0) return undefined;
  const active = queue[index];
  if (active.episode !== undefined) {
    const number = active.episode;
    const sameSeason = queue.filter((episode) => episode.season === active.season);
    const next = sameSeason.find((episode) => episode.episode === number + 1);
    const season = active.season;
    if (next || season === undefined || sameSeason.some((episode) => (episode.episode ?? 0) > number)) return next;
    return queue.find((episode) => episode.season === season + 1 && episode.episode === 1);
  }
  return queue.slice(index + 1).find((episode) => !matchesEpisode(episode, current));
}

export function canPageForward(queue: EpisodeRoute[], current: RootStackParamList['Watch']) {
  const last = queue.at(-1);
  if (!last || !matchesEpisode(last, current)) return false;
  const numbered = queue.filter((item) => item.episode !== undefined);
  return numbered.length < 2 ||
    numbered[0].season !== numbered[1].season ||
    numbered[0].episode! < numbered[1].episode!;
}
