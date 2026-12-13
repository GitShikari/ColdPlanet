import type { TrackPreference } from '../navigation/types';

const name = (value?: string) => value?.trim().toLowerCase();
function canonicalLanguage(value?: string) {
  const tag = name(value)?.replace(/_/g, '-');
  if (!tag || tag === 'und') return undefined;
  try {
    return Intl.getCanonicalLocales(tag)[0]?.toLowerCase() ?? tag;
  } catch {
    return tag;
  }
}

const languageCode = (value?: string) => canonicalLanguage(value)?.split('-')[0];

export function trackMatchesLanguage(track: TrackPreference, language: { iso2code?: string; iso3code: string; name: string }) {
  const code = languageCode(track.language);
  return Boolean((code && (code === languageCode(language.iso2code) || code === languageCode(language.iso3code))) ||
    (name(track.label) && name(track.label) === name(language.name)));
}

export function preferredTrack<T extends TrackPreference>(tracks: T[], preference?: TrackPreference | null): T | undefined {
  if (!preference) return undefined;
  const label = name(preference.label);
  const code = languageCode(preference.language);
  const tag = canonicalLanguage(preference.language);
  const sameLanguage = (track: T) => Boolean(code && languageCode(track.language) === code);
  return tracks.find((track) => label && name(track.label) === label && (!code || sameLanguage(track)))
    ?? tracks.find((track) => tag && canonicalLanguage(track.language) === tag)
    ?? tracks.find(sameLanguage)
    ?? tracks.find((track) => label && name(track.label) === label && (!code || !languageCode(track.language)))
    ?? (!label && !code ? tracks.find((track) => track.id === preference.id) : undefined);
}
