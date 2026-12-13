import { resolveFallbackImageUrl, resolveImageUrl } from '../utils/image';

export interface ActionTarget {
  kind: 'watch' | 'detail' | 'page' | 'paywall' | 'widget' | 'none';
  pageUrl?: string;
  pageSlug?: string;
  pageType?: string;
  widgetUrl?: string;
}

export interface MenuNavItem {
  title: string;
  isActive: boolean;
  action: ActionTarget;
}

export interface NormalizedCard {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  duration?: string;
  calloutBadge?: string;
  playable?: boolean;
  imageUrl: string | null;
  fallbackImageUrl?: string | null;
  aspect: 'portrait' | 'landscape';
  isLive?: boolean;
  progressRatio?: number;
  overlayImageUrl?: string | null;
  rankIndex?: number;
  tags?: string[];
  action: ActionTarget;
}

export interface NormalizedSuggestedQuery {
  displayName: string;
  query: string;
}

export interface NormalizedSearchHero {
  id: string;
  sectionTitle: string;
  title: string;
  imageUrl: string | null;
  fallbackImageUrl?: string | null;
  metaTags: string[];
  callout?: string;
  detailAction: ActionTarget;
  primaryCtaLabel?: string;
  primaryCtaSubLabel?: string;
  primaryCtaAction?: ActionTarget;
}

export interface NormalizedExploreGrid {
  id: string;
  title: string;
  cardAspect: 'portrait' | 'landscape';
  items: NormalizedCard[];
  nextGridUrl?: string;
}

export interface NormalizedExplorePage {
  pageId: string;
  isSearchResults: boolean;
  placeholder: string;
  suggestedQueries: NormalizedSuggestedQuery[];
  heroResult: NormalizedSearchHero | null;
  trays: NormalizedTray[];
  grids: NormalizedExploreGrid[];
}

export interface NormalizedMastheadItem {
  id: string;
  title: string;
  description: string;
  heroImageUrl: string | null;
  fallbackHeroImageUrl?: string | null;
  thumbnailUrl: string | null;
  titleCutoutUrl: string | null;
  fallbackTitleCutoutUrl?: string | null;
  tags: string[];
  callout?: string;
  isLive: boolean;
  ctaLabel: string;
  watchAction: ActionTarget;
  detailAction: ActionTarget;
}

export interface NormalizedTray {
  id: string;
  title: string;
  layout: 'cw' | 'portrait' | 'top10' | 'landscape' | 'poster_landscape';
  items: NormalizedCard[];
  nextTrayUrl?: string;
  viewAllAction?: ActionTarget;
}

export interface NormalizedLandingPage {
  pageId: string;
  menuItems: MenuNavItem[];
  mastheadItems: NormalizedMastheadItem[];
  trays: NormalizedTray[];
  nextSpaceUrl?: string;
}

export interface NormalizedSeason {
  title: string;
  subTitle?: string;
  isSelected: boolean;
  trayWidgetUrl?: string;
}

export interface NormalizedEpisode {
  id: string;
  title: string;
  tags: string[];
  description: string;
  imageUrl: string | null;
  fallbackImageUrl?: string | null;
  action: ActionTarget;
}

export interface NormalizedInfoRow {
  label: string;
  value: string;
}

export interface NormalizedDetailsPage {
  title: string;
  description: string;
  calloutText?: string;
  heroImageUrl: string | null;
  fallbackHeroImageUrl?: string | null;
  titleCutoutUrl: string | null;
  fallbackTitleCutoutUrl?: string | null;
  tags: string[];
  genres: string[];
  ctaLabel: string;
  ctaSubLabel?: string;
  watchAction: ActionTarget;
  isPaywallCta: boolean;
  seasons: NormalizedSeason[];
  episodes: NormalizedEpisode[];
  nextEpisodesUrl?: string;
  infoRows: NormalizedInfoRow[];
  relatedTrays: NormalizedTray[];
}

export interface NormalizedAudioLang {
  iso2code?: string;
  iso3code: string;
  name: string;
  description?: string;
  isSelected?: boolean;
}

export interface NormalizedQualityOption {
  title: string;
  subtitle?: string;
  code: string;
  width?: number;
  height?: number;
  isSelected?: boolean;
  requiresSubscription?: boolean;
}

export interface NormalizedPlayerError {
  title: string;
  message: string;
  ctaLabel?: string;
  ctaAction?: ActionTarget;
}

export type StreamFormat = 'hls' | 'dash';

/** Decide HLS vs DASH from the server's playback tags, falling back to the URL. */
export function detectStreamFormat(url: string, playbackTags = ''): StreamFormat {
  if (/(^|;)package:dash/i.test(playbackTags)) return 'dash';
  if (/(^|;)package:hls/i.test(playbackTags)) return 'hls';
  return /\.mpd(\?|$)/i.test(url) ? 'dash' : 'hls';
}

export interface NormalizedWatchPage {
  contentId: string;
  contentType?: string;
  parentContentId?: string;
  title: string;
  subtitle: string;
  streamUrl: string;
  fallbackUrl: string;
  licenseUrl: string;
  fallbackLicenseUrl: string;
  streamFormat: StreamFormat;
  fallbackFormat: StreamFormat;
  playbackTags: string;
  isDrmOnly: boolean;
  isLive: boolean;
  durationMs: number;
  posterUrl: string | null;
  fallbackPosterUrl?: string | null;
  ratingTitle?: string;
  ratingSubtitle?: string;
  audioLanguages: NormalizedAudioLang[];
  subtitleLanguages: NormalizedAudioLang[];
  qualityOptions: NormalizedQualityOption[];
  playerError?: NormalizedPlayerError;
  watchMoreSpaceUrl?: string;
  milestones: WatchMilestones;
}

export interface WatchSkip {
  kind: 'intro' | 'recap';
  title: string;
  start: number;
  end: number;
}

export interface WatchMilestones {
  skips: WatchSkip[];
  nextStart?: number;
  nextLabel?: string;
  autoplaySeconds?: number;
  next?: { title: string; action: ActionTarget };
}

function secondsFromMs(raw: unknown): number | undefined {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value / 1000 : undefined;
}

function parseWatchMilestones(config: any, finishActions: unknown): WatchMilestones {
  const markers = Array.isArray(config?.milestone_element) ? config.milestone_element : [];
  const skips: WatchSkip[] = [];
  for (const marker of markers) {
    const type = typeof marker?.element_type === 'string' ? marker.element_type.toUpperCase() : '';
    const kind = type === 'INTRO' || type === 'SKIP_INTRO' ? 'intro'
      : type === 'RECAP' || type === 'SKIP_RECAP' ? 'recap' : undefined;
    if (!kind) continue;
    const start = secondsFromMs(marker.start_time_ms ?? 0);
    const end = secondsFromMs(marker.end_time_ms);
    if (start === undefined || end === undefined || end <= start) continue;
    const title = typeof marker.title === 'string' && marker.title.trim()
      ? marker.title.trim() : kind === 'intro' ? 'Skip Intro' : 'Skip Recap';
    skips.push({ kind, title, start, end });
  }

  const upNext = markers.find((marker: any) =>
    marker?.element_type === 'UPNEXT' && secondsFromMs(marker.start_time_ms) !== undefined);
  const credits = markers.find((marker: any) =>
    marker?.element_type === 'CREDITS' && secondsFromMs(marker.start_time_ms) !== undefined);
  const nextElement = config?.next_element;
  const result: WatchMilestones = {
    skips: skips.sort((a, b) => a.start - b.start || a.end - b.end),
    nextStart: secondsFromMs(upNext?.start_time_ms) ??
      secondsFromMs(nextElement?.watch_next_element?.start_time_ms) ??
      secondsFromMs(credits?.start_time_ms),
    nextLabel: typeof upNext?.title === 'string' && upNext.title.trim() ? upNext.title.trim() : undefined,
    autoplaySeconds: secondsFromMs(config?.autoplay_timer_ms),
  };

  for (const item of [
    nextElement?.next_episode_element,
    config?.next_content_element,
    nextElement?.watch_next_element,
    { action: { on_click: finishActions } },
  ]) {
    const action = extractActionTarget(item?.action);
    if (action.kind !== 'watch' || (!action.pageSlug && !action.pageUrl)) continue;
    result.next = {
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Next Episode',
      action,
    };
    break;
  }
  return result;
}

export function extractJsonObjectsFromText(rawText: string): any[] {
  const results: any[] = [];
  if (!rawText) return results;

  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('{"success"') || trimmed.startsWith('{ "success"')) {
      try {
        results.push(JSON.parse(trimmed));
      } catch {
        // ignore partial line
      }
    }
  }
  if (results.length > 0) return results;

  const match = rawText.match(/\{\s*"success"\s*:/);
  if (match && match.index !== undefined) {
    try {
      results.push(JSON.parse(rawText.slice(match.index).trim()));
    } catch {
      // ignore
    }
  }
  return results;
}

export function parseBffTextPayload(rawText: string, preferredTemplate?: string): any {
  const objs = extractJsonObjectsFromText(rawText);
  if (objs.length === 0) {
    return JSON.parse(rawText);
  }
  if (preferredTemplate) {
    const found = objs.find(
      (o) =>
        o?.success?.page?.template === preferredTemplate ||
        o?.success?.page?.id === preferredTemplate
    );
    if (found) return found;
  }
  return objs[objs.length - 1];
}

export function extractActionTarget(actions?: any): ActionTarget {
  const clicks = actions?.on_click;
  if (!Array.isArray(clicks)) return { kind: 'none' };

  for (const act of clicks) {
    if (act?.page_navigation) {
      const nav = act.page_navigation;
      const pageType = nav.page_type || '';
      const pageUrl = nav.page_url || '';
      const pageSlug = nav.page_slug || '';
      if (pageType === 'WatchPage' || pageUrl.includes('/watch')) {
        return { kind: 'watch', pageUrl, pageSlug, pageType };
      }
      if (pageType.includes('Paywall') || pageUrl.includes('paywall')) {
        return { kind: 'paywall', pageUrl, pageSlug, pageType };
      }
      if (pageType.includes('Details') || pageUrl.includes('/detail')) {
        return { kind: 'detail', pageUrl, pageSlug, pageType };
      }
      return { kind: 'page', pageUrl, pageSlug, pageType };
    }
    if (act?.open_page_overlay) {
      const ov = act.open_page_overlay;
      return {
        kind: ov.page_type?.includes('Details') || ov.page_url?.includes('/detail') ? 'detail' : 'page',
        pageUrl: ov.page_url,
        pageSlug: ov.page_slug,
        pageType: ov.page_type,
      };
    }
    if (act?.fetch_widget?.url) {
      return { kind: 'widget', widgetUrl: act.fetch_widget.url };
    }
  }

  return { kind: 'none' };
}

export function parseMenu(json: any): MenuNavItem[] {
  const rawItems = json?.success?.menu?.widget?.data?.items || [];
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((it: any) => ({
    title: it.title || '',
    isActive: Boolean(it.is_active),
    action: extractActionTarget(it.actions),
  }));
}

export function parseLoginStart(json: any, domain = '') {
  const page = json?.success?.page;
  const contentWidgets = page?.spaces?.content?.widget_wrappers || [];
  const loginContainer = contentWidgets.find((w: any) => w.template === 'LoginContainerWidget')?.widget?.data;
  const widgets = loginContainer?.widgets || [];

  const heroWrapper = widgets.find((w: any) => w.hero_widget)?.hero_widget;
  const heroData = heroWrapper?.data;
  const heroCommons = heroWrapper?.widget_commons;
  const phoneData = widgets.find((w: any) => w.login_with_phone)?.login_with_phone?.data;

  const sendOtpUrl =
    extractActionTarget(phoneData?.send_otp_button?.actions).widgetUrl ||
    '/v2/pages/1/spaces/1/widgets/8?action=sendOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true';

  const qrSrc = heroData?.illustration?.image?.src
    ? resolveImageUrl(heroData.illustration.image.src, domain)
    : null;

  const centralStore = heroCommons?.data_bind_mechanism?.centralStore;
  const userLoggedInAction = page?.data?.page_event_actions?.USER_LOGGED_IN?.fetch_start;

  return {
    title: loginContainer?.title || 'Login or sign up to continue',
    subTitle: loginContainer?.sub_title || 'Scan QR code or enter phone number to login',
    phoneTitle: phoneData?.title || 'Login to watch for free',
    countryPrefix: phoneData?.country_prefix || '+91',
    placeholder: phoneData?.placeholder || 'Enter mobile number',
    phoneRegex: phoneData?.phone_regex || '^[6-9]\\d{9}$',
    regexErrorMessage: phoneData?.regex_error_message || 'Please enter a valid mobile number',
    sendOtpButtonText: phoneData?.send_otp_button?.text || 'Get OTP',
    sendOtpUrl,
    qrImageUrl: qrSrc,
    qrTitle: heroData?.title || 'Use Camera App to Scan QR',
    qrSubTitle: heroData?.sub_title || '',
    qrPollUrl: centralStore?.http_request_commons?.url as string | undefined,
    qrPollIntervalMs: Number(centralStore?.polling_frequency_millisec || 10000),
    qrMaxRetries: Number(centralStore?.max_retry_count || 10),
    userLoggedInUrl:
      userLoggedInAction?.url || '/v2/start?action=USER_LOGGED_IN&journey=login',
    userLoggedInContext: userLoggedInAction?.context || {
      url: 'type.googleapis.com/context.StateContext',
      value: 'CgQaAggC',
    },
  };
}

export function parseSendOtp(json: any) {
  const data = json?.success?.widget_wrapper?.widget?.data || {};
  const verifyOtpUrl =
    extractActionTarget(data.verify_otp_button?.actions).widgetUrl ||
    '/v2/pages/1/spaces/1/widgets/9?action=verifyOtp&pageRef=myspace&page_enum=onboarding_login&qrCode=true';
  const resendOtpSmsUrl =
    extractActionTarget(data.resend_otp?.actions).widgetUrl ||
    '/v2/pages/1/spaces/1/widgets/8?action=resendOtp&page_enum=onboarding_login&qrCode=true';
  const resendOtpCallUrl =
    extractActionTarget(data.resend_otp_ivr?.actions).widgetUrl || resendOtpSmsUrl;

  return {
    title: data.title || 'Enter OTP',
    otpLength: Number(data.otp_length || 4),
    phoneNumber: data.phone_number || '',
    resendDisableSec: Number(data.resend_disable_duration_sec || 30),
    verifyOtpButtonText: data.verify_otp_button?.text || 'Continue',
    verifyOtpUrl,
    resendOtpSmsUrl,
    resendOtpCallUrl,
  };
}

export function parseVerifyOtp(json: any) {
  const data = json?.success?.widget_wrapper?.widget?.data || {};
  return {
    text: data.text || 'Logged in successfully',
    userIdentity: data.user_identity || '',
    mobileNumber: data.mobile_number || '',
  };
}

function normalizeCardItem(it: any, idx: number, domain: string, layoutHint?: string): NormalizedCard | null {
  if (it.cw_card) return null;
  if (it.vertical_content_poster) {
    const v = it.vertical_content_poster.data;
    if (!v) return null;
    return {
      id: String(v.content_id || idx),
      title: v.image?.alt || v.expanded_content_poster?.content_info?.title || 'Title',
      description: v.expanded_content_poster?.content_info?.description,
      calloutBadge: v.bottom_center?.callout_tag?.txt?.text,
      imageUrl: resolveImageUrl(v.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(v.image?.src),
      aspect: 'portrait',
      action: extractActionTarget(v.actions),
    };
  }
  if (it.search_horizontal_content_card) {
    const shc = it.search_horizontal_content_card.data;
    if (!shc) return null;
    const action = extractActionTarget(shc.actions);
    const idFromUrl = action.pageUrl?.match(/content_id=(\d+)/)?.[1];
    return {
      id: String(shc.content_id || idFromUrl || idx),
      title: shc.title || shc.image?.alt || 'Result',
      subtitle: shc.sub_title,
      duration: shc.duration,
      playable: Boolean(shc.playable || shc.play),
      description: shc.expanded_content_poster?.content_info?.description,
      calloutBadge: shc.bottom_center?.callout_tag?.txt?.text,
      imageUrl: resolveImageUrl(shc.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(shc.image?.src),
      aspect: 'landscape',
      action,
    };
  }
  if (it.image_overlay_vertical_content_poster) {
    const ov = it.image_overlay_vertical_content_poster.data;
    const v = ov?.vertical_content_poster?.data;
    if (!v) return null;
    return {
      id: String(v.content_id || idx),
      title: v.image?.alt || ov.alt?.label || 'Top Title',
      description: v.expanded_content_poster?.content_info?.description,
      imageUrl: resolveImageUrl(v.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(v.image?.src),
      overlayImageUrl: resolveImageUrl(ov.overlay_image?.src, domain),
      rankIndex: idx + 1,
      aspect: 'portrait',
      action: extractActionTarget(v.actions),
    };
  }
  if (it.horizontal_content_card) {
    const h = it.horizontal_content_card.data;
    if (!h) return null;
    return {
      id: String(h.content_id || idx),
      title: h.footer?.title || h.image?.alt || 'Event',
      subtitle: h.footer?.sub_title,
      duration: h.duration,
      playable: Boolean(h.play),
      description: h.expanded_content_poster?.content_info?.description,
      imageUrl: resolveImageUrl(h.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(h.image?.src),
      aspect: 'landscape',
      isLive: Boolean(h.live_badge),
      action: extractActionTarget(h.actions),
    };
  }
  if (it.horizontal_content_poster) {
    const hp = it.horizontal_content_poster.data;
    if (!hp) return null;
    return {
      id: String(hp.content_id || idx),
      title: hp.image?.alt || hp.alt?.label || 'Channel',
      imageUrl: resolveImageUrl(hp.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(hp.image?.src),
      aspect: layoutHint === 'portrait' ? 'portrait' : 'landscape',
      action: extractActionTarget(hp.actions),
    };
  }
  if (it.countdown_content) {
    const cd = it.countdown_content.data;
    if (!cd) return null;
    return {
      id: String(cd.cw_info?.content_id || idx),
      title: cd.footer?.title || cd.image?.alt || 'Upcoming',
      subtitle: cd.footer?.sub_title,
      imageUrl: resolveImageUrl(cd.image?.src, domain),
      fallbackImageUrl: resolveFallbackImageUrl(cd.image?.src),
      aspect: 'landscape',
      action: extractActionTarget(cd.actions),
    };
  }
  return null;
}

function normalizeTrayWidget(ww: any, domain: string): NormalizedTray | null {
  const tpl = ww.template;
  if (tpl === 'CWTrayWidget') return null;
  const d = ww.widget?.data;
  if (!d) return null;

  const regHeader = d.header?.regular_tray_header;
  const title =
    regHeader?.title ||
    d.header?.title ||
    d.tray_header?.title ||
    d.title ||
    'Featured';

  const viewAllAction =
    extractActionTarget(regHeader?.cta?.actions).kind !== 'none'
      ? extractActionTarget(regHeader?.cta?.actions)
      : extractActionTarget(regHeader?.actions);

  if (tpl === 'ScrollableTrayWidget' || tpl === 'GridTrayWidget' || tpl === 'GridWidget') {
    const rawItems = Array.isArray(d.items) ? d.items : [];
    if (rawItems.length === 0) return null;

    let layout: NormalizedTray['layout'] = 'portrait';
    const first = rawItems[0];
    if (first.image_overlay_vertical_content_poster) layout = 'top10';
    else if (
      first.search_horizontal_content_card ||
      first.horizontal_content_card ||
      first.countdown_content
    ) {
      layout = 'landscape';
    } else if (first.horizontal_content_poster) {
      layout = 'poster_landscape';
    }

    const items = rawItems
      .map((it: any, idx: number) => normalizeCardItem(it, idx, domain, layout))
      .filter(Boolean) as NormalizedCard[];

    if (items.length === 0) return null;
    return {
      id: String(ww.id || title),
      title,
      layout,
      items,
      nextTrayUrl: d.next_tray_url || d.next_grid_items_url || d.more_grid_items_url,
      viewAllAction: viewAllAction.kind !== 'none' ? viewAllAction : undefined,
    };
  }

  return null;
}

export function parseLandingPage(json: any, domain = ''): NormalizedLandingPage {
  const page = json?.success?.page || {};
  const traySpace = page?.spaces?.tray || {};
  const wrappers = Array.isArray(traySpace.widget_wrappers) ? traySpace.widget_wrappers : [];

  const mastheadItems: NormalizedMastheadItem[] = [];
  const trays: NormalizedTray[] = [];

  for (const ww of wrappers) {
    if (ww.template === 'MastheadWidget') {
      const rawItems = ww.widget?.data?.items || [];
      for (let i = 0; i < rawItems.length; i++) {
        const gm = rawItems[i].gec_masthead?.data;
        if (!gm) continue;
        const info = gm.content_info || {};
        const cta = info.primary_cta || {};
        const tags = Array.isArray(info.tags)
          ? info.tags.map((t: any) => t.value).filter(Boolean)
          : [];
        const callout =
          info.callout_meta_tags?.[0]?.callout_tag?.txt?.text ||
          info.callout_meta_tags?.[0]?.callout_tag?.img_txt_horizontal?.text;

        const heroSrc = gm.hero_img?.src || gm.thumbnail?.src;
        const cutoutSrc = info.title_cutout?.src;

        mastheadItems.push({
          id: String(gm.content_id || i),
          title: info.title || gm.hero_img?.alt || 'Featured',
          description: info.description || '',
          heroImageUrl: resolveImageUrl(heroSrc, domain),
          fallbackHeroImageUrl: resolveFallbackImageUrl(heroSrc),
          thumbnailUrl: resolveImageUrl(gm.thumbnail?.src, domain),
          titleCutoutUrl: resolveImageUrl(cutoutSrc, domain),
          fallbackTitleCutoutUrl: resolveFallbackImageUrl(cutoutSrc),
          tags,
          callout,
          isLive: Boolean(gm.live_info?.live_display_text === 'LIVE'),
          ctaLabel: cta.label || 'Watch Now',
          watchAction: extractActionTarget(cta.actions),
          detailAction: extractActionTarget(gm.actions),
        });
      }
      continue;
    }

    const tray = normalizeTrayWidget(ww, domain);
    if (tray) trays.push(tray);
  }

  return {
    pageId: page.id || 'home',
    menuItems: parseMenu(json),
    mastheadItems,
    trays,
    nextSpaceUrl: traySpace.data?.next_space_url,
  };
}

export function parseExplorePage(json: any, domain = ''): NormalizedExplorePage {
  const page = json?.success?.page || {};
  const pageData = page.data || {};
  const spaces = page.spaces || {};
  const pageId = page.id || (page.template === 'SearchPage' ? 'search' : 'explore');
  const isSearchResults = page.template === 'SearchPage' || pageId === 'search';

  const placeholder = pageData.placeholder || 'Movies, shows and more';
  const suggestedQueries: NormalizedSuggestedQuery[] = Array.isArray(pageData.suggested_queries)
    ? pageData.suggested_queries
        .map((sq: any) => ({
          displayName: String(sq.display_name || sq.suggested_query || ''),
          query: String(sq.suggested_query || sq.display_name || ''),
        }))
        .filter((sq: NormalizedSuggestedQuery) => Boolean(sq.query))
    : [];

  let heroResult: NormalizedSearchHero | null = null;
  const trays: NormalizedTray[] = [];
  const grids: NormalizedExploreGrid[] = [];

  const headerSectionTitle = spaces?.header_tray?.data?.tabs?.[0]?.title || 'TOP RESULT';

  const ignoredSpaces = new Set(['header', 'footer', 'seo', 'logo', 'sub_menu', 'non_scrollable_tray']);
  for (const [spaceKey, spaceVal] of Object.entries<any>(spaces)) {
    if (ignoredSpaces.has(spaceKey)) continue;
    const wrappers = Array.isArray(spaceVal?.widget_wrappers) ? spaceVal.widget_wrappers : [];

    for (let idx = 0; idx < wrappers.length; idx++) {
      const ww = wrappers[idx];
      const tpl = ww.template;

      if (tpl === 'SearchHeroWidget' && !heroResult) {
        const d = ww.widget?.data || {};
        const metaTags = Array.isArray(d.content_info)
          ? d.content_info
              .map((tag: any) => (typeof tag === 'string' ? tag : tag?.value || ''))
              .filter(Boolean)
          : [];
        const cta = d.primary_cta || {};
        const detailAction = extractActionTarget(d.actions);
        const idFromUrl = detailAction.pageUrl?.match(/content_id=(\d+)/)?.[1];

        heroResult = {
          id: String(ww.id || idFromUrl || 'search-hero'),
          sectionTitle: headerSectionTitle,
          title: d.title || d.image?.alt || 'Top Result',
          imageUrl: resolveImageUrl(d.image?.src, domain),
          fallbackImageUrl: resolveFallbackImageUrl(d.image?.src),
          metaTags,
          callout: d.callout_tag?.txt?.text,
          detailAction,
          primaryCtaLabel: cta.label || undefined,
          primaryCtaSubLabel: cta.secondary_label || undefined,
          primaryCtaAction: extractActionTarget(cta.actions),
        };
        continue;
      }

      if (tpl === 'GridWidget' || tpl === 'GridTrayWidget') {
        const d = ww.widget?.data || {};
        const rawItems = Array.isArray(d.items) ? d.items : [];
        const first = rawItems[0] || {};
        const cardAspect: 'portrait' | 'landscape' =
          first.search_horizontal_content_card || first.horizontal_content_card
            ? 'landscape'
            : 'portrait';

        const items = rawItems
          .map((it: any, cardIdx: number) => normalizeCardItem(it, cardIdx, domain, cardAspect))
          .filter(Boolean) as NormalizedCard[];

        if (items.length > 0) {
          grids.push({
            id: String(ww.id || `${spaceKey}-${idx}`),
            title:
              d.title ||
              d.header?.regular_tray_header?.title ||
              (isSearchResults ? 'MORE RESULTS' : 'Popular Searches'),
            cardAspect,
            items,
            nextGridUrl: d.next_tray_url || d.next_grid_items_url || d.more_grid_items_url,
          });
        }
        continue;
      }

      const tray = normalizeTrayWidget(ww, domain);
      if (tray) trays.push(tray);
    }
  }

  return {
    pageId,
    isSearchResults,
    placeholder,
    suggestedQueries,
    heroResult,
    trays,
    grids,
  };
}

export function parseTraySpaceAppend(json: any, domain = ''): {
  trays: NormalizedTray[];
  nextSpaceUrl?: string;
} {
  const space = json?.success?.space || json?.success?.page?.spaces?.tray || {};
  const wrappers = Array.isArray(space.widget_wrappers) ? space.widget_wrappers : [];
  const trays = wrappers
    .map((ww: any) => normalizeTrayWidget(ww, domain))
    .filter(Boolean) as NormalizedTray[];
  return {
    trays,
    nextSpaceUrl: space.data?.next_space_url,
  };
}

function mapPlayableEpisode(pc: any, idx: number, domain: string): NormalizedEpisode {
  return {
    id: String(pc.content_id || idx),
    title: pc.title || `Episode ${idx + 1}`,
    tags: Array.isArray(pc.tags) ? pc.tags.map((x: any) => x.value).filter(Boolean) : [],
    description: pc.description || '',
    imageUrl: resolveImageUrl(pc.poster?.src || pc.image?.src, domain),
    fallbackImageUrl: resolveFallbackImageUrl(pc.poster?.src || pc.image?.src),
    action: extractActionTarget(pc.actions),
  };
}

/**
 * Unified parser for paginated widget/tray/space responses (season switch,
 * Load More Episodes `next_tray_url`, horizontal tray `next_tray_url`, WatchPage `space_url`).
 */
export function parsePaginatedItems(json: any, domain = ''): {
  episodes: NormalizedEpisode[];
  cards: NormalizedCard[];
  trays: NormalizedTray[];
  nextUrl?: string;
} {
  const episodes: NormalizedEpisode[] = [];
  const cards: NormalizedCard[] = [];
  const trays: NormalizedTray[] = [];
  let nextUrl: string | undefined;

  const wwData = json?.success?.widget_wrapper?.widget?.data;
  if (wwData) {
    const container = wwData.tray_items?.data || wwData;
    const rawItems = Array.isArray(container.items) ? container.items : [];
    nextUrl = container.next_tray_url || wwData.next_tray_url;

    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      if (it.playable_content?.data) {
        episodes.push(mapPlayableEpisode(it.playable_content.data, i, domain));
      } else {
        const card = normalizeCardItem(it, i, domain);
        if (card) cards.push(card);
      }
    }
  }

  const spaceWrappers =
    json?.success?.space?.widget_wrappers ||
    json?.success?.page?.spaces?.tray?.widget_wrappers ||
    [];
  if (Array.isArray(spaceWrappers)) {
    for (const ww of spaceWrappers) {
      const tray = normalizeTrayWidget(ww, domain);
      if (tray) trays.push(tray);
      const items = ww.widget?.data?.items || ww.widget?.data?.tray_items?.data?.items || [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].playable_content?.data) {
          episodes.push(mapPlayableEpisode(items[i].playable_content.data, i, domain));
        }
      }
      if (!nextUrl) {
        nextUrl = ww.widget?.data?.next_tray_url || ww.widget?.data?.tray_items?.data?.next_tray_url;
      }
    }
    if (!nextUrl) {
      nextUrl =
        json?.success?.space?.data?.next_space_url ||
        json?.success?.page?.spaces?.tray?.data?.next_space_url;
    }
  }

  return { episodes, cards, trays, nextUrl };
}

export function parseDetailsPage(json: any, domain = ''): NormalizedDetailsPage {
  const page = json?.success?.page || {};
  const heroWrapper = page?.spaces?.hero?.widget_wrappers?.[0]?.widget?.data || {};
  const info = heroWrapper.content_info || {};
  const primaryCta = heroWrapper.primary_cta || heroWrapper.primary_button?.cta_button || {};
  const watchAction = extractActionTarget(primaryCta.actions);

  const tags = Array.isArray(info.core_meta_tags)
    ? info.core_meta_tags.map((t: any) => t.value).filter(Boolean)
    : [];
  const genres = Array.isArray(info.enriched_meta_tags)
    ? info.enriched_meta_tags.map((t: any) => t.value).filter(Boolean)
    : [];

  const trayWrappers = page?.spaces?.tray?.widget_wrappers || [];
  const seasons: NormalizedSeason[] = [];
  const episodes: NormalizedEpisode[] = [];
  let nextEpisodesUrl: string | undefined;
  const infoRows: NormalizedInfoRow[] = [];
  const relatedTrays: NormalizedTray[] = [];

  for (const ww of trayWrappers) {
    if (ww.template === 'CategoryTrayWidget') {
      const d = ww.widget?.data || {};
      const tabs = d.category_picker?.data?.tabs || [];
      for (const t of tabs) {
        const td = t.tab?.data;
        if (!td) continue;
        seasons.push({
          title: td.title || 'Season',
          subTitle: td.sub_title,
          isSelected: Boolean(td.is_selected),
          trayWidgetUrl: td.tray_widget_url,
        });
      }
      const epItems = d.tray_items?.data?.items || [];
      for (let i = 0; i < epItems.length; i++) {
        const pc = epItems[i].playable_content?.data;
        if (pc) episodes.push(mapPlayableEpisode(pc, i, domain));
      }
      nextEpisodesUrl = d.tray_items?.data?.next_tray_url;
      continue;
    }

    if (ww.template === 'ContentInfoWidget') {
      const stacks = ww.widget?.content_info_stacks || [];
      for (const stack of stacks) {
        for (const item of stack.content_info_list || []) {
          const label = item.label?.segments?.map((s: any) => s.text).join('') || '';
          const value = item.value?.segments?.map((s: any) => s.text).join('') || '';
          if (label && value) infoRows.push({ label, value });
        }
      }
      continue;
    }

    const tray = normalizeTrayWidget(ww, domain);
    if (tray) relatedTrays.push(tray);
  }

  return {
    title: info.title || heroWrapper.hero_img?.alt || 'Details',
    description: info.description || '',
    calloutText: info.callout_text,
    heroImageUrl: resolveImageUrl(heroWrapper.hero_img?.src, domain),
    fallbackHeroImageUrl: resolveFallbackImageUrl(heroWrapper.hero_img?.src),
    titleCutoutUrl: resolveImageUrl(info.title_cutout?.src, domain),
    fallbackTitleCutoutUrl: resolveFallbackImageUrl(info.title_cutout?.src),
    tags,
    genres,
    ctaLabel: primaryCta.label || 'Watch Now',
    ctaSubLabel: primaryCta.sublabel,
    watchAction,
    isPaywallCta: watchAction.kind === 'paywall',
    seasons,
    episodes,
    nextEpisodesUrl,
    infoRows,
    relatedTrays,
  };
}

export function parseWatchPage(json: any, domain = ''): NormalizedWatchPage {
  const page = json?.success?.page || {};
  const playerWrappers = page?.spaces?.player?.widget_wrappers || [];
  const playerData =
    playerWrappers.find((w: any) => w.template === 'PlayerWidget')?.widget?.data || {};
  const errorWidget =
    playerWrappers.find((w: any) => w.template === 'PlayerErrorWidget')?.widget?.data;

  const cfg = playerData.player_config || {};
  const meta = cfg.content_metadata || {};
  const assetV2 = cfg.media_asset_v2 || {};
  const assetV1 = cfg.media_asset || {};

  const primary = assetV2.primary || assetV1.primary || {};
  const fallback = assetV2.fallback || assetV1.fallback || {};

  const streamUrl =
    assetV2.primary_stream?.url_params?.content_url ||
    primary.content_url ||
    assetV1.content_urls?.[0] ||
    '';
  const fallbackUrl = fallback.content_url || '';
  const licenseUrl =
    assetV2.primary_stream?.url_params?.license_url ||
    primary.license_url ||
    assetV1.licence_urls?.[0] ||
    '';
  const fallbackLicenseUrl = fallback.license_url || '';
  const playbackTags =
    assetV2.primary_stream?.url_params?.playback_tags || primary.playback_tags || '';
  const isDrmOnly =
    Boolean(licenseUrl) ||
    Boolean(assetV1.licence_urls?.some((u: string) => Boolean(u))) ||
    (playbackTags.includes('encryption:') && !playbackTags.includes('encryption:plain'));

  const contentName = playerData.player_control?.data?.content_name || {};
  const rating = playerData.player_onboarding?.data?.rating || {};

  const overlayData =
    page?.spaces?.watch_overlay?.widget_wrappers?.[0]?.widget?.data?.settings_v2?.data?.option_list_map ||
    {};
  const rawQuality = overlayData.video?.video_quality_list?.video_quality_option || [];
  const qualityOptions: NormalizedQualityOption[] = rawQuality.map((q: any) => ({
    title: q.title || q.code || 'Auto',
    subtitle: q.subtitle,
    code: q.code || 'AUTO',
    width: q.width,
    height: q.height,
    isSelected: Boolean(q.is_selected),
    requiresSubscription: Boolean(q.accessory?.tag?.text === 'SUBSCRIBE'),
  }));

  const tabWidget = page?.spaces?.adaptive_tab_container?.widget_wrappers?.[0]?.widget?.data;
  const tabs = [
    ...(Array.isArray(tabWidget?.landscape_tabs) ? tabWidget.landscape_tabs : []),
    ...(Array.isArray(tabWidget?.portrait_peek_tabs) ? tabWidget.portrait_peek_tabs : []),
  ];
  const watchMoreSpaceUrl = tabs.find((t: any) => t?.data?.url?.space_url)?.data?.url?.space_url;

  let playerError: NormalizedPlayerError | undefined;
  if (errorWidget) {
    const ctaObj = errorWidget.primary_cta || errorWidget.cta || {};
    playerError = {
      title: errorWidget.title || errorWidget.error_info?.title || 'Playback Unavailable',
      message:
        errorWidget.message ||
        errorWidget.description ||
        errorWidget.error_info?.message ||
        'The server returned a player error.',
      ctaLabel: ctaObj.label || ctaObj.text,
      ctaAction: extractActionTarget(ctaObj.actions),
    };
  }

  return {
    contentId: String(meta.content_id || meta.cw_info?.content_id || ''),
    contentType: meta.content_type,
    parentContentId: meta.cw_info?.parent_content_id
      ? String(meta.cw_info.parent_content_id)
      : undefined,
    title: contentName.title || cfg.cast_image?.alt || 'Now Playing',
    subtitle: contentName.subtitle || '',
    streamUrl,
    fallbackUrl,
    licenseUrl,
    fallbackLicenseUrl,
    streamFormat: detectStreamFormat(streamUrl, playbackTags),
    fallbackFormat: detectStreamFormat(fallbackUrl, fallback.playback_tags || ''),
    playbackTags,
    isDrmOnly,
    isLive: meta.stream_type === 'STREAM_LIVE',
    durationMs: Number(meta.cw_info?.duration || 0),
    posterUrl: resolveImageUrl(cfg.cast_image?.src, domain),
    fallbackPosterUrl: resolveFallbackImageUrl(cfg.cast_image?.src),
    ratingTitle: rating.title,
    ratingSubtitle: rating.subtitle,
    audioLanguages: Array.isArray(meta.audio_languages) ? meta.audio_languages : [],
    subtitleLanguages: Array.isArray(meta.subtitle_languages) ? meta.subtitle_languages : [],
    qualityOptions,
    playerError,
    watchMoreSpaceUrl,
    milestones: parseWatchMilestones(playerData.milestone_config, playerData.play_finish_actions),
  };
}
