import { Content } from '../types';

/**
 * Normalize a title for duplicate comparison across catalog sources.
 */
export function normalizeDedupTitle(title?: string | null): string {
    if (!title) return '';
    const stripped = title
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return stripped || title.toLowerCase().trim();
}

/**
 * Extract a real 4-digit release year from Content when present.
 */
export function getContentYear(item: Content): number | null {
    if (typeof item.year === 'number' && Number.isInteger(item.year) && item.year >= 1900 && item.year <= 2100) {
        return item.year;
    }
    if (typeof item.release_date === 'string' && item.release_date.trim()) {
        const match = item.release_date.trim().match(/^(\d{4})/);
        if (match) {
            const parsed = parseInt(match[1], 10);
            if (parsed >= 1900 && parsed <= 2100) return parsed;
        }
    }
    const airDate = (item as any).first_air_date;
    if (typeof airDate === 'string' && airDate.trim()) {
        const match = airDate.trim().match(/^(\d{4})/);
        if (match) {
            const parsed = parseInt(match[1], 10);
            if (parsed >= 1900 && parsed <= 2100) return parsed;
        }
    }
    return null;
}

export function getNormalizedMediaType(item: Content): string {
    const raw = (item.type || (item as any).media_type || 'movie').toString().toLowerCase().trim();
    if (raw === 'series') return 'tv';
    return raw || 'movie';
}

/**
 * Canonical deduplication key: normalized title + year + media type.
 */
export function getContentDedupKey(item: Content): string {
    const normTitle = normalizeDedupTitle(item.title);
    const year = getContentYear(item);
    const mediaType = getNormalizedMediaType(item);
    return `${normTitle}|${year ?? ''}|${mediaType}`;
}

/**
 * Collect all canonical identifiers (id, tmdbId+type, imdbId+type, title+year+type, title+type)
 * so duplicates across Firestore, fallback catalog, and TMDB discover are caught reliably.
 */
export function getContentIdentityKeys(item: Content): string[] {
    const keys: string[] = [];
    const mediaType = getNormalizedMediaType(item);

    if (item.id) {
        keys.push(`id:${String(item.id).toLowerCase().trim()}`);
    }

    const rawTmdbId =
        item.tmdbId ||
        (typeof item.id === 'string' && item.id.startsWith('tmdb_') ? item.id.replace('tmdb_', '') : null);
    if (rawTmdbId) {
        keys.push(`tmdb:${String(rawTmdbId).trim()}:${mediaType}`);
    }

    const rawImdbId =
        item.imdbId ||
        (typeof item.id === 'string' && item.id.startsWith('imdb_') ? item.id.replace('imdb_', '') : null);
    if (rawImdbId) {
        keys.push(`imdb:${String(rawImdbId).toLowerCase().trim()}:${mediaType}`);
    }

    const normTitle = normalizeDedupTitle(item.title);
    if (normTitle) {
        const year = getContentYear(item);
        if (year !== null) {
            keys.push(`tyt:${normTitle}|${year}|${mediaType}`);
        } else {
            // When year is missing on one entry, also match normalized title + media type
            keys.push(`tt:${normTitle}|${mediaType}`);
        }
    }

    return keys;
}

/**
 * Deduplicate a list of Content items while preserving original order.
 * Optionally exclude items already tracked in an external seenKeys Set.
 */
export function deduplicateContentList<T extends Content>(
    items: T[],
    externalSeenKeys?: Set<string>
): T[] {
    const localSeen = new Set<string>();
    const result: T[] = [];

    for (const item of items || []) {
        if (!item) continue;
        const keys = getContentIdentityKeys(item);
        if (keys.length === 0) continue;

        const normTitle = normalizeDedupTitle(item.title);
        const mediaType = getNormalizedMediaType(item);
        const looseTitleTypeKey = normTitle ? `tt:${normTitle}|${mediaType}` : '';

        const isDuplicate =
            keys.some((k) => localSeen.has(k) || externalSeenKeys?.has(k)) ||
            (looseTitleTypeKey !== '' && (localSeen.has(looseTitleTypeKey) || externalSeenKeys?.has(looseTitleTypeKey)));

        if (isDuplicate) continue;

        keys.forEach((k) => localSeen.add(k));
        if (looseTitleTypeKey) localSeen.add(looseTitleTypeKey);
        result.push(item);
    }

    return result;
}

/**
 * Record an item's identity keys into a Set for cross-rail deduplication.
 */
export function markContentSeen(item: Content, seenKeys: Set<string>): void {
    const keys = getContentIdentityKeys(item);
    keys.forEach((k) => seenKeys.add(k));
    const normTitle = normalizeDedupTitle(item.title);
    if (normTitle) {
        seenKeys.add(`tt:${normTitle}|${getNormalizedMediaType(item)}`);
    }
}

export function isContentSeen(item: Content, seenKeys: Set<string>): boolean {
    const keys = getContentIdentityKeys(item);
    if (keys.some((k) => seenKeys.has(k))) return true;
    const normTitle = normalizeDedupTitle(item.title);
    if (normTitle) {
        const mediaType = getNormalizedMediaType(item);
        if (seenKeys.has(`tt:${normTitle}|${mediaType}`)) return true;
    }
    return false;
}
