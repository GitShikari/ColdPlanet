import { bffClient } from './client';
import { parseDetailsPage, parsePaginatedItems, parseWatchPage } from './bffParser';
import type { SessionSnapshot } from './cookieJar';
import type { EpisodeRoute, RootStackParamList } from '../navigation/types';
import { canPageForward, episodeRoutes, findNextEpisode, matchesEpisode, seriesTarget, serverNextEpisode } from '../utils/episodes';

type WatchTarget = RootStackParamList['Watch'];

export async function resolveNextEpisode(
  target: WatchTarget,
  domain: string,
  completedIds: ReadonlySet<string>,
  onSession: (session: SessionSnapshot) => void,
): Promise<WatchTarget | null> {
  let queue = target.episodeQueue ?? [];
  let current = target;
  let series = seriesTarget(target);
  let nextPage = target.episodeQueuePage;
  let lastCompleted = current;

  const toWatch = (next: EpisodeRoute) => ({
    ...next, episodeQueue: queue, episodeQueuePage: nextPage, parentTitle: target.parentTitle, series,
  });

  function addEpisodes(fresh: EpisodeRoute[], append = false) {
    const existing = new Map(queue.map((episode) => [episode.contentId, episode]));
    const updated = fresh.map((episode) => {
      const saved = existing.get(episode.contentId);
      return { ...episode, season: episode.season ?? saved?.season, episode: episode.episode ?? saved?.episode };
    });
    if (append) {
      for (const episode of updated) existing.set(episode.contentId, episode);
      queue = [...existing.values()];
    } else {
      const ids = new Set(updated.map((episode) => episode.contentId));
      queue = [...updated, ...queue.filter((episode) => !ids.has(episode.contentId))];
    }
  }

  function remainingEpisode() {
    lastCompleted = current;
    const visited = new Set<string>();
    let next = findNextEpisode(queue, lastCompleted);
    while (next && completedIds.has(next.contentId)) {
      if (visited.has(next.contentId)) return undefined;
      visited.add(next.contentId);
      lastCompleted = next;
      next = findNextEpisode(queue, lastCompleted);
    }
    return next && toWatch(next);
  }

  const capturedNext = target.nextEpisode;
  if (capturedNext && !matchesEpisode(capturedNext, current) && !completedIds.has(capturedNext.contentId)) {
    return toWatch(capturedNext);
  }
  const known = remainingEpisode();
  if (known) return known;

  const refererPath = target.pageSlug || '/in/home';
  async function loadEpisodePage(url: string, append = false) {
    const response = await bffClient.request(url, { method: 'GET', refererPath });
    onSession(response.session);
    const parsed = parsePaginatedItems(response.data, domain);
    nextPage = parsed.nextUrl;
    addEpisodes(episodeRoutes(parsed.episodes), append);
  }

  const show = series?.pageSlug || series?.pageUrl;
  if (show) {
    try {
      const response = await bffClient.request(show, { method: 'GET', refererPath, preferredTemplate: 'DesktopDetailsPage' });
      onSession(response.session);
      const details = parseDetailsPage(response.data, domain);
      const firstPage = episodeRoutes(details.episodes);
      nextPage = details.nextEpisodesUrl;
      addEpisodes(firstPage);

      let next = remainingEpisode();
      if (next) return next;

      const season = queue.find((episode) => matchesEpisode(episode, current))?.season;
      const seasonPicker = season === undefined ? undefined
        : details.seasons.find((item) => Number(item.title.match(/\d+/)?.[0]) === season);
      if (seasonPicker?.trayWidgetUrl && !seasonPicker.isSelected) {
        await loadEpisodePage(seasonPicker.trayWidgetUrl);
        next = remainingEpisode();
        if (next) return next;
      }
      if (nextPage && canPageForward(queue, lastCompleted)) {
        await loadEpisodePage(nextPage, true);
        next = remainingEpisode();
        if (next) return next;
      }
      if (firstPage.some((episode) => matchesEpisode(episode, current)) || (firstPage.length && seasonPicker)) return null;
    } catch {
      // Some entries only have a working episode URL. Try its current episode tray.
    }
  }

  const watch = await bffClient.resolveWatch({ pageSlug: target.pageSlug, pageUrl: target.pageUrl });
  onSession(watch.session);
  const parsedWatch = parseWatchPage(watch.data, domain);
  if (parsedWatch.contentId) current = { ...current, contentId: parsedWatch.contentId };
  series = series ?? seriesTarget(current, parsedWatch.parentContentId);
  const inline = parsePaginatedItems({ success: { space: watch.data?.success?.page?.spaces?.player } }, domain);
  addEpisodes(episodeRoutes(inline.episodes));
  const serverNext = serverNextEpisode(parsedWatch.milestones.next, current, queue);
  if (serverNext && !completedIds.has(serverNext.contentId)) return toWatch(serverNext);
  const next = remainingEpisode();
  if (next) return next;
  if (parsedWatch.watchMoreSpaceUrl) {
    await loadEpisodePage(parsedWatch.watchMoreSpaceUrl);
    return remainingEpisode() ?? null;
  }
  if (parsedWatch.playerError) throw new Error(parsedWatch.playerError.message);
  return null;
}
