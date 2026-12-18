import { Content, ContinueWatchingItem, Profile } from '../types';
import {
    getContentDedupKey,
    getContentYear,
    getNormalizedMediaType,
    normalizeDedupTitle,
} from '../utils/contentDedup';
import {
    analyzeWatchHistory,
    getStoredFavoriteGenres,
    isHindiContent,
    isIndianContent,
    isMarvelContent,
    normalizeGenre,
} from './recommendationService';

export { normalizeDedupTitle, getContentYear, getNormalizedMediaType };

export type PickMood =
    | 'Comedy'
    | 'Thriller'
    | 'Romance'
    | 'Action'
    | 'Horror'
    | 'Family'
    | 'Anime';

export type PickTimeOption = 'under_90' | 'under_120' | 'no_limit';

export type PickPreferenceOption = 'hindi' | 'english' | 'subtitles' | 'no_preference';

export interface PickSelections {
    mood: PickMood;
    time: PickTimeOption;
    preference: PickPreferenceOption;
}

export interface PickMetadata {
    posterUrl: string | null;
    year: number | null;
    ratingScore: string | null;
    censorRating: string | null;
    runtimeLabel: string | null;
    runtimeMinutes: number | null;
    languageLabel: string | null;
    subtitleLabel: string | null;
    qualityLabel: string | null;
}

export interface PickRecommendation {
    item: Content;
    dedupKey: string;
    score: number;
    explanation: string;
    metadata: PickMetadata;
}

export interface PickResult {
    picks: PickRecommendation[];
    allEligible: PickRecommendation[];
    totalMatchingCount: number;
}

export interface DismissedPickEntry {
    id: string;
    dedupKey: string;
    title: string;
    dismissedAt: string;
}

export interface MoodOptionMeta {
    id: PickMood;
    label: string;
    emoji: string;
    tagline: string;
}

export const PICK_MOOD_OPTIONS: MoodOptionMeta[] = [
    { id: 'Comedy', label: 'Comedy', emoji: '😂', tagline: 'Light, witty & feel-good' },
    { id: 'Thriller', label: 'Thriller', emoji: '⚡', tagline: 'Suspense, twists & edge' },
    { id: 'Romance', label: 'Romance', emoji: '❤️', tagline: 'Heartfelt & sweeping' },
    { id: 'Action', label: 'Action', emoji: '💥', tagline: 'High-stakes & adrenaline' },
    { id: 'Horror', label: 'Horror', emoji: '👻', tagline: 'Chills, tension & scares' },
    { id: 'Family', label: 'Family', emoji: '👨‍👩‍👧', tagline: 'All-ages crowd pleasers' },
    { id: 'Anime', label: 'Anime', emoji: '🌸', tagline: 'Stylized worlds & sagas' },
];

export interface TimeOptionMeta {
    id: PickTimeOption;
    label: string;
    description: string;
}

export const PICK_TIME_OPTIONS: TimeOptionMeta[] = [
    { id: 'under_90', label: 'Under 90 minutes', description: 'Crisp watch before bed' },
    { id: 'under_120', label: 'Under 2 hours', description: 'Standard feature length' },
    { id: 'no_limit', label: 'No limit', description: 'Epics, sagas & marathons' },
];

export interface PreferenceOptionMeta {
    id: PickPreferenceOption;
    label: string;
    description: string;
}

export const PICK_PREFERENCE_OPTIONS: PreferenceOptionMeta[] = [
    { id: 'hindi', label: 'Hindi audio', description: 'Bollywood & Hindi-dubbed picks' },
    { id: 'english', label: 'English audio', description: 'English releases & Hollywood' },
    { id: 'subtitles', label: 'Subtitles', description: 'Subtitled & international originals' },
    { id: 'no_preference', label: 'No preference', description: 'Best matches across all languages' },
];

const LANGUAGE_LABELS: Record<string, string> = {
    hi: 'Hindi',
    hindi: 'Hindi',
    en: 'English',
    'en-us': 'English',
    'en-gb': 'English',
    english: 'English',
    te: 'Telugu',
    telugu: 'Telugu',
    ta: 'Tamil',
    tamil: 'Tamil',
    kn: 'Kannada',
    kannada: 'Kannada',
    ml: 'Malayalam',
    malayalam: 'Malayalam',
    bn: 'Bengali',
    bengali: 'Bengali',
    pa: 'Punjabi',
    punjabi: 'Punjabi',
    mr: 'Marathi',
    marathi: 'Marathi',
    gu: 'Gujarati',
    gujarati: 'Gujarati',
    ur: 'Urdu',
    urdu: 'Urdu',
    ja: 'Japanese',
    japanese: 'Japanese',
    ko: 'Korean',
    korean: 'Korean',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    zh: 'Chinese',
};

const DISMISSED_STORAGE_PREFIX = 'my_donkey_pick_tonight_dismissed';

export function getDismissedStorageKey(profileId?: string | null): string {
    const scope = profileId && profileId.trim() ? profileId.trim() : 'default';
    return `${DISMISSED_STORAGE_PREFIX}:${scope}`;
}

export function readDismissedPicks(profileId?: string | null): DismissedPickEntry[] {
    try {
        const key = getDismissedStorageKey(profileId);
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry): entry is DismissedPickEntry =>
                Boolean(entry && typeof entry.id === 'string' && typeof entry.dedupKey === 'string')
        );
    } catch {
        return [];
    }
}

export function writeDismissedPicks(entries: DismissedPickEntry[], profileId?: string | null): void {
    try {
        const key = getDismissedStorageKey(profileId);
        localStorage.setItem(key, JSON.stringify(entries.slice(-200)));
    } catch {
        // Ignore storage quota errors safely
    }
}

export function addDismissedPick(
    item: PickRecommendation,
    current: DismissedPickEntry[],
    profileId?: string | null
): DismissedPickEntry[] {
    const exists = current.some(
        (entry) => entry.id === item.item.id || entry.dedupKey === item.dedupKey
    );
    if (exists) return current;

    const updated: DismissedPickEntry[] = [
        ...current,
        {
            id: item.item.id,
            dedupKey: item.dedupKey,
            title: item.item.title || '',
            dismissedAt: new Date().toISOString(),
        },
    ];
    writeDismissedPicks(updated, profileId);
    return updated;
}

export function clearDismissedPicks(profileId?: string | null): DismissedPickEntry[] {
    try {
        localStorage.removeItem(getDismissedStorageKey(profileId));
    } catch {
        // Ignore storage errors safely
    }
    return [];
}

export function getDedupKey(item: Content): string {
    return getContentDedupKey(item);
}

/**
 * Parse runtime string or number into total minutes, returning null if unknown.
 */
export function parseDurationMinutes(rawDuration: unknown): number | null {
    if (typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration < 2000) {
        return Math.round(rawDuration);
    }
    if (typeof rawDuration !== 'string') return null;

    const clean = rawDuration.trim().toLowerCase();
    if (!clean) return null;

    // Match formats like "2h 8m", "1h 46m", "2h", "95m", "90 min", "90 mins"
    const hoursMatch = clean.match(/(\d+)\s*h(?:ours?|rs?)?/);
    const minsMatch = clean.match(/(\d+)\s*m(?:in(?:ute)?s?)?/);
    if (hoursMatch || minsMatch) {
        const hours = hoursMatch ? parseInt(hoursMatch[1], 10) : 0;
        const mins = minsMatch ? parseInt(minsMatch[1], 10) : 0;
        const total = hours * 60 + mins;
        return total > 0 ? total : null;
    }

    // Match HH:MM:SS or H:MM
    const colonParts = clean.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (colonParts) {
        const p1 = parseInt(colonParts[1], 10);
        const p2 = parseInt(colonParts[2], 10);
        if (colonParts[3] !== undefined) {
            return p1 * 60 + p2;
        }
        return p1 * 60 + p2;
    }

    // Plain numeric minutes string e.g. "95"
    if (/^\d+$/.test(clean)) {
        const numeric = parseInt(clean, 10);
        return numeric > 0 && numeric < 2000 ? numeric : null;
    }

    return null;
}

export function formatMinutesAsRuntime(minutes: number): string {
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatLanguageToken(raw: string): string | null {
    const clean = raw.trim().toLowerCase();
    if (!clean) return null;
    if (LANGUAGE_LABELS[clean]) return LANGUAGE_LABELS[clean];
    const base = clean.split('-')[0];
    if (LANGUAGE_LABELS[base]) return LANGUAGE_LABELS[base];
    if (clean.length > 2 && clean.length <= 24) {
        return raw.trim().charAt(0).toUpperCase() + raw.trim().slice(1);
    }
    return null;
}

function extractLanguageAndSubtitleInfo(item: Content): {
    languageLabel: string | null;
    subtitleLabel: string | null;
    languageCodes: string[];
    hasExplicitSubtitles: boolean;
} {
    const anyItem = item as any;
    const rawLanguageValues: string[] = [];

    const pushLang = (val: unknown) => {
        if (!val) return;
        if (Array.isArray(val)) {
            val.forEach((v) => {
                if (typeof v === 'string' && v.trim()) rawLanguageValues.push(v.trim());
            });
        } else if (typeof val === 'string' && val.trim()) {
            val.split(/[,/|]+/).forEach((part) => {
                if (part.trim()) rawLanguageValues.push(part.trim());
            });
        }
    };

    pushLang(item.language);
    pushLang(item.original_language);
    pushLang(anyItem.lang);
    pushLang(anyItem.audioLanguages);
    pushLang(anyItem.audio);
    pushLang(anyItem.languages);

    const languageCodes = Array.from(new Set(rawLanguageValues.map((v) => v.toLowerCase())));
    const formattedLanguages = Array.from(
        new Set(rawLanguageValues.map(formatLanguageToken).filter((v): v is string => Boolean(v)))
    );
    const languageLabel = formattedLanguages.length > 0 ? formattedLanguages.slice(0, 2).join(' / ') : null;

    // Extract subtitle info ONLY when subtitle fields/tags actually exist
    const rawSubValues: string[] = [];
    const pushSub = (val: unknown) => {
        if (!val) return;
        if (typeof val === 'boolean') {
            if (val) rawSubValues.push('Subtitles');
            return;
        }
        if (Array.isArray(val)) {
            val.forEach((v) => {
                if (typeof v === 'string' && v.trim()) rawSubValues.push(v.trim());
            });
        } else if (typeof val === 'string' && val.trim()) {
            val.split(/[,/|]+/).forEach((part) => {
                if (part.trim()) rawSubValues.push(part.trim());
            });
        }
    };

    pushSub(anyItem.subtitles);
    pushSub(anyItem.subtitle);
    pushSub(anyItem.subtitleLanguages);
    pushSub(anyItem.subs);

    const explicitSubTags = (item.tags || []).filter((tag) =>
        /\b(subtitles?|subbed|esub|eng\s*sub)\b/i.test(String(tag))
    );
    explicitSubTags.forEach((t) => rawSubValues.push(String(t).trim()));

    const formattedSubs = Array.from(
        new Set(
            rawSubValues
                .map((s) => {
                    if (/^subtitles?$/i.test(s) || /^subbed$/i.test(s)) return 'Subtitles';
                    return formatLanguageToken(s) || s;
                })
                .filter(Boolean)
        )
    );

    const hasExplicitSubtitles = formattedSubs.length > 0;
    let subtitleLabel: string | null = null;
    if (formattedSubs.length > 0) {
        if (formattedSubs.length === 1 && formattedSubs[0] === 'Subtitles') {
            subtitleLabel = 'Subtitles';
        } else {
            const langsOnly = formattedSubs.filter((s) => s !== 'Subtitles');
            subtitleLabel = langsOnly.length > 0 ? `${langsOnly.slice(0, 2).join(', ')} Subtitles` : 'Subtitles';
        }
    }

    return {
        languageLabel,
        subtitleLabel,
        languageCodes,
        hasExplicitSubtitles,
    };
}

/**
 * Extract only real, verified metadata from a catalog Content item.
 * Never fabricates missing fields.
 */
export function extractPickMetadata(item: Content): PickMetadata {
    const anyItem = item as any;
    const rawPoster =
        item.poster_path_mobile ||
        item.poster_path ||
        anyItem.posterUrl ||
        anyItem.thumbnailUrl ||
        item.backdrop_path ||
        '';
    const posterUrl = typeof rawPoster === 'string' && rawPoster.trim() ? rawPoster.trim() : null;

    const year = getContentYear(item);

    const ratingScore =
        typeof item.vote_average === 'number' && !Number.isNaN(item.vote_average) && item.vote_average > 0
            ? item.vote_average.toFixed(1)
            : null;

    const rawCensor = typeof item.rating === 'string' ? item.rating.trim() : '';
    const censorRating =
        rawCensor && !/^\d+(\.\d+)?$/.test(rawCensor) && rawCensor !== '0'
            ? rawCensor
            : null;

    // Runtime: inspect item.duration or item.runtime (never invent a runtime)
    let runtimeMinutes = parseDurationMinutes(item.duration ?? anyItem.runtime);
    let runtimeLabel: string | null = null;

    if (runtimeMinutes !== null) {
        runtimeLabel =
            typeof item.duration === 'string' && item.duration.trim()
                ? item.duration.trim()
                : formatMinutesAsRuntime(runtimeMinutes);
    } else if (item.type === 'tv' && Array.isArray(item.seasons)) {
        for (const season of item.seasons) {
            const epDur = season?.episodes?.find((ep) => ep?.duration)?.duration;
            const parsedEp = parseDurationMinutes(epDur);
            if (parsedEp !== null) {
                runtimeMinutes = parsedEp;
                runtimeLabel = `${formatMinutesAsRuntime(parsedEp)}/ep`;
                break;
            }
        }
    }

    const { languageLabel, subtitleLabel } = extractLanguageAndSubtitleInfo(item);

    const rawQuality =
        (typeof item.resolution === 'string' && item.resolution.trim()) ||
        (typeof anyItem.quality === 'string' && anyItem.quality.trim()) ||
        '';
    const qualityLabel = rawQuality ? rawQuality : null;

    return {
        posterUrl,
        year,
        ratingScore,
        censorRating,
        runtimeLabel,
        runtimeMinutes,
        languageLabel,
        subtitleLabel,
        qualityLabel,
    };
}

function matchesMood(item: Content, mood: PickMood): { matched: boolean; exact: boolean } {
    const genres = (item.genres || []).map((g) => normalizeGenre(String(g)));
    const rawGenresLower = (item.genres || []).map((g) => String(g).toLowerCase().trim());
    const tagsLower = (item.tags || []).map((t) => String(t).toLowerCase().trim());
    const langLower = ((item.original_language || item.language || '') + '').toLowerCase().trim();

    if (mood === 'Anime') {
        const isAnime =
            genres.includes('Anime') ||
            rawGenresLower.includes('anime') ||
            tagsLower.some((t) => t.includes('anime')) ||
            (langLower === 'ja' && genres.includes('Animation'));
        return { matched: isAnime, exact: isAnime };
    }

    if (mood === 'Family') {
        const exactFamily =
            genres.includes('Family') ||
            tagsLower.some((t) => t.includes('family') || t.includes('kids'));
        if (exactFamily) return { matched: true, exact: true };
        const kidFriendlyAnim =
            genres.includes('Animation') &&
            (item.rating === 'U' || item.rating === 'G' || tagsLower.includes('studio ghibli'));
        return { matched: kidFriendlyAnim, exact: false };
    }

    const exact =
        genres.includes(mood) ||
        rawGenresLower.includes(mood.toLowerCase()) ||
        tagsLower.some((t) => t === mood.toLowerCase() || t.includes(mood.toLowerCase()));

    return { matched: exact, exact };
}

function evaluateTimeFit(
    item: Content,
    metadata: PickMetadata,
    time: PickTimeOption
): { eligible: boolean; tier: 1 | 2 | 3; exactTimeMatch: boolean } {
    if (time === 'no_limit') {
        return { eligible: true, tier: 1, exactTimeMatch: true };
    }

    const limitMinutes = time === 'under_90' ? 90 : 120;

    if (metadata.runtimeMinutes !== null) {
        if (metadata.runtimeMinutes <= limitMinutes) {
            return { eligible: true, tier: 1, exactTimeMatch: true };
        }
        // Known runtime exceeds user's selected limit — strictly exclude
        return { eligible: false, tier: 3, exactTimeMatch: false };
    }

    // Runtime is unknown on this catalog record
    const mediaType = getNormalizedMediaType(item);
    if (mediaType === 'short' || mediaType === 'sparks') {
        return { eligible: true, tier: 1, exactTimeMatch: false };
    }
    if (mediaType === 'tv') {
        // Episodic series (no feature runtime recorded) can fit shorter sessions
        return { eligible: true, tier: 2, exactTimeMatch: false };
    }
    // Movie with unlisted runtime: only keep as low-priority fallback when strict matches are scarce
    return { eligible: true, tier: 3, exactTimeMatch: false };
}

function isEnglishContent(item: Content, metadata: PickMetadata): { matched: boolean; explicit: boolean } {
    const anyItem = item as any;
    const rawLangs = [
        item.language,
        item.original_language,
        anyItem.lang,
        ...(Array.isArray(anyItem.audioLanguages) ? anyItem.audioLanguages : []),
        ...(Array.isArray(anyItem.audio) ? anyItem.audio : []),
        ...(Array.isArray(anyItem.languages) ? anyItem.languages : []),
    ]
        .filter(Boolean)
        .map((v) => String(v).toLowerCase().trim());

    if (rawLangs.some((l) => l === 'en' || l.startsWith('en-') || l.includes('english'))) {
        return { matched: true, explicit: true };
    }

    if (metadata.languageLabel === 'English') {
        return { matched: true, explicit: true };
    }

    const tagsLower = (item.tags || []).map((t) => String(t).toLowerCase().trim());
    if (tagsLower.some((t) => t === 'english' || t === 'english audio' || t === 'hollywood')) {
        return { matched: true, explicit: true };
    }

    // Western / Marvel titles without a non-English original_language
    const hasExplicitOtherLang = rawLangs.length > 0 && !rawLangs.some((l) => l.startsWith('en'));
    if (!hasExplicitOtherLang) {
        const origins = Array.isArray(item.origin_country)
            ? item.origin_country.map((c) => String(c).toUpperCase())
            : typeof item.origin_country === 'string'
                ? [item.origin_country.toUpperCase()]
                : [];
        const isWesternCountry = origins.some((c) => ['US', 'GB', 'UK', 'CA', 'AU'].includes(c));
        if (isWesternCountry || (isMarvelContent(item) && !isIndianContent(item))) {
            return { matched: true, explicit: false };
        }
    }

    return { matched: false, explicit: false };
}

function evaluatePreferenceFit(
    item: Content,
    metadata: PickMetadata,
    preference: PickPreferenceOption
): { eligible: boolean; tier: 1 | 2; explicitMatch: boolean } {
    if (preference === 'no_preference') {
        return { eligible: true, tier: 1, explicitMatch: true };
    }

    if (preference === 'hindi') {
        const anyItem = item as any;
        const audioList = [
            ...(Array.isArray(anyItem.audioLanguages) ? anyItem.audioLanguages : []),
            ...(Array.isArray(anyItem.audio) ? anyItem.audio : []),
            ...(Array.isArray(anyItem.languages) ? anyItem.languages : []),
        ].map((v) => String(v).toLowerCase().trim());

        const matched =
            isHindiContent(item) ||
            audioList.some((a) => a === 'hi' || a.includes('hindi'));
        return { eligible: matched, tier: 1, explicitMatch: matched };
    }

    if (preference === 'english') {
        const eng = isEnglishContent(item, metadata);
        return { eligible: eng.matched, tier: eng.explicit ? 1 : 2, explicitMatch: eng.explicit };
    }

    // preference === 'subtitles'
    const { hasExplicitSubtitles, languageCodes } = extractLanguageAndSubtitleInfo(item);
    if (hasExplicitSubtitles) {
        return { eligible: true, tier: 1, explicitMatch: true };
    }

    // International / regional / anime originals are commonly watched with subtitles
    const hasNonEnglishOriginal = languageCodes.some((code) => !code.startsWith('en') && code !== 'english');
    const isAnimeOrRegional =
        hasNonEnglishOriginal ||
        (item.genres || []).some((g) => normalizeGenre(g) === 'Anime') ||
        isIndianContent(item);

    return {
        eligible: isAnimeOrRegional,
        tier: 2,
        explicitMatch: false,
    };
}

function buildPickExplanation(params: {
    item: Content;
    selections: PickSelections;
    metadata: PickMetadata;
    timeFit: { tier: 1 | 2 | 3; exactTimeMatch: boolean };
    prefFit: { tier: 1 | 2; explicitMatch: boolean };
    personalTasteMatch: boolean;
}): string {
    const { item, selections, metadata, timeFit, prefFit, personalTasteMatch } = params;
    const parts: string[] = [];

    // 1. Time fragment (truthful to actual runtime or media format)
    if (selections.time === 'under_90' && timeFit.exactTimeMatch) {
        parts.push('Under 90 mins');
    } else if (selections.time === 'under_120' && timeFit.exactTimeMatch) {
        parts.push('Under 2 hours');
    } else if (selections.time === 'no_limit' && metadata.runtimeLabel && !metadata.runtimeLabel.endsWith('/ep')) {
        parts.push(metadata.runtimeLabel);
    } else if (getNormalizedMediaType(item) === 'tv') {
        parts.push(metadata.runtimeLabel ? `${metadata.runtimeLabel} episodes` : 'Series format');
    }

    // 2. Audio / subtitle fragment (only when truthful)
    if (selections.preference === 'hindi') {
        parts.push('Hindi audio');
    } else if (selections.preference === 'english') {
        parts.push(prefFit.explicitMatch ? 'English audio' : 'English release');
    } else if (selections.preference === 'subtitles') {
        if (metadata.subtitleLabel) {
            parts.push(metadata.subtitleLabel);
        } else if (metadata.languageLabel) {
            parts.push(`${metadata.languageLabel} original`);
        }
    } else if (metadata.languageLabel) {
        const isSpoken = metadata.languageLabel === 'Hindi' || metadata.languageLabel === 'English';
        parts.push(isSpoken ? `${metadata.languageLabel} audio` : metadata.languageLabel);
    }

    // 3. Mood / rating / personalization fragment
    const moodWord = selections.mood === 'Anime' ? 'anime' : selections.mood.toLowerCase();
    const voteAvg = typeof item.vote_average === 'number' ? item.vote_average : 0;

    if (voteAvg >= 8.0) {
        parts.push(`highly rated ${moodWord}`);
    } else if (personalTasteMatch) {
        parts.push(`matches your ${moodWord} taste`);
    } else if (voteAvg >= 7.2) {
        parts.push(`top-rated ${moodWord}`);
    } else {
        parts.push(`${moodWord} pick`);
    }

    const joined = parts.slice(0, 3).join(' • ');
    return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
}

function seededUnitFloat(id: string, seed: number): number {
    let hash = 2166136261 ^ seed;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) % 10000) / 10000;
}

export function getPickForTonightRecommendations(params: {
    allContent: Content[];
    selections: PickSelections;
    watchHistory?: (ContinueWatchingItem | { movieId: string; progress?: number; lastWatchedAt?: string })[];
    favoriteGenres?: string[];
    currentProfile?: Profile | null;
    dismissedEntries?: DismissedPickEntry[];
    shuffleSeed?: number;
    excludeIds?: Set<string>;
    excludeDedupKeys?: Set<string>;
    limit?: number;
}): PickResult {
    const {
        allContent,
        selections,
        watchHistory,
        favoriteGenres,
        currentProfile,
        dismissedEntries = [],
        shuffleSeed = 0,
        excludeIds,
        excludeDedupKeys,
        limit = 5,
    } = params;

    const dismissedIds = new Set(dismissedEntries.map((d) => d.id));
    const dismissedDedupKeys = new Set(dismissedEntries.map((d) => d.dedupKey));

    // Resolve user's explicit favorite genres & watch history signals
    const explicitFavs = new Set<string>();
    const rawFavs =
        favoriteGenres && favoriteGenres.length > 0
            ? favoriteGenres
            : currentProfile?.favoriteGenres && currentProfile.favoriteGenres.length > 0
                ? currentProfile.favoriteGenres
                : getStoredFavoriteGenres();

    rawFavs.forEach((g) => {
        const norm = normalizeGenre(g);
        if (norm) explicitFavs.add(norm);
    });

    const historyAnalysis = analyzeWatchHistory(watchHistory, allContent);

    // Deduplicate catalog by (normalizedTitle, year, mediaType), keeping the highest-scoring variant
    const bestByDedupKey = new Map<string, PickRecommendation & { tierKey: number }>();

    for (const item of allContent || []) {
        if (!item || !item.id) continue;
        if (item.isPublished === false) continue;
        if (item.isExclusive || item.accessCode) continue;

        const mediaType = getNormalizedMediaType(item);
        if (mediaType === 'trailer') continue;

        const title = (item.title || '').trim();
        if (!title || title === 'undefined' || title === 'null') continue;

        const dedupKey = getDedupKey(item);
        if (!dedupKey || dedupKey.startsWith('|')) continue;

        if (dismissedIds.has(item.id) || dismissedDedupKeys.has(dedupKey)) continue;
        if (excludeIds?.has(item.id) || excludeDedupKeys?.has(dedupKey)) continue;

        const moodFit = matchesMood(item, selections.mood);
        if (!moodFit.matched) continue;

        const metadata = extractPickMetadata(item);
        const timeFit = evaluateTimeFit(item, metadata, selections.time);
        if (!timeFit.eligible) continue;

        const prefFit = evaluatePreferenceFit(item, metadata, selections.preference);
        if (!prefFit.eligible) continue;

        // Tier priority: strict mood + strict runtime + explicit audio/sub matches first
        const tierPenalty =
            (moodFit.exact ? 0 : 40) +
            (timeFit.tier === 1 ? 0 : timeFit.tier === 2 ? 75 : 140) +
            (prefFit.tier === 1 ? 0 : 45);

        let score = 200 - tierPenalty;

        // Quality & catalog richness signals
        const voteAvg = typeof item.vote_average === 'number' && !Number.isNaN(item.vote_average) ? item.vote_average : 0;
        score += voteAvg * 6;
        if (item.featured) score += 10;
        if (metadata.posterUrl) score += 12;
        if (metadata.runtimeLabel) score += 6;
        if (metadata.year && metadata.year >= 2020) score += 5;

        // Personalization boost using existing Taste / Watch History signals
        let personalTasteMatch = false;
        const itemGenres = (item.genres || []).map(normalizeGenre);
        for (const g of itemGenres) {
            if (explicitFavs.has(g)) {
                score += 18;
                personalTasteMatch = true;
            }
            const hw = historyAnalysis.genreWeights.get(g) || 0;
            if (hw > 0) {
                score += Math.min(18, hw * 6);
                personalTasteMatch = true;
            }
        }

        if (Array.isArray(item.cast) && item.cast.some((c) => c && historyAnalysis.watchedCast.has(c.toLowerCase().trim()))) {
            score += 12;
            personalTasteMatch = true;
        }

        if (selections.preference === 'no_preference') {
            if (historyAnalysis.isHindiAffinity && isHindiContent(item)) score += 20;
            else if (historyAnalysis.isIndianAffinity && isIndianContent(item)) score += 12;
        }

        // Freshness: gently deprioritize items already completed or actively watched
        if (historyAnalysis.completedIds.has(item.id)) {
            score -= 35;
        } else if (historyAnalysis.watchedIds.has(item.id)) {
            score -= 15;
        } else {
            score += 8;
        }

        // Deterministic shuffle jitter when user taps "Shuffle picks"
        if (shuffleSeed > 0) {
            score += seededUnitFloat(item.id, shuffleSeed) * 28;
        }

        const explanation = buildPickExplanation({
            item,
            selections,
            metadata,
            timeFit,
            prefFit,
            personalTasteMatch,
        });

        const candidate: PickRecommendation & { tierKey: number } = {
            item,
            dedupKey,
            score,
            explanation,
            metadata,
            tierKey: tierPenalty,
        };

        const existing = bestByDedupKey.get(dedupKey);
        if (!existing || candidate.score > existing.score) {
            bestByDedupKey.set(dedupKey, candidate);
        }
    }

    const sorted = Array.from(bestByDedupKey.values())
        .sort((a, b) => {
            if (a.tierKey !== b.tierKey) return a.tierKey - b.tierKey;
            return b.score - a.score;
        })
        .map(({ tierKey: _tier, ...rec }) => rec);

    return {
        picks: sorted.slice(0, limit),
        allEligible: sorted,
        totalMatchingCount: sorted.length,
    };
}
