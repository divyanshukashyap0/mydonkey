import { Content } from '../types';
import {
    TMDBSearchResult,
    searchTMDBMulti,
    fetchPopularSearchFallbackPool,
    tmdbPosterUrl,
    tmdbBackdropUrl,
    mapTMDBGenres,
} from '../services/tmdbService';

export type MatchKind = 'exact' | 'prefix' | 'substring' | 'fuzzy' | 'none';

export interface TitleMatchScore {
    score: number;
    kind: MatchKind;
}

export interface SmartSearchResponse {
    results: (Partial<Content> & { popularity?: number })[];
    correctedTerm: string | null;
    suggestedTerms: string[];
    isPopularFallback: boolean;
}

const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'and', 'to', 'for']);

export function normalizeSearchText(input: string): string {
    return (input || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[&+]/g, ' and ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function compactSearchText(input: string): string {
    return normalizeSearchText(input).replace(/\s+/g, '');
}

/**
 * Collapses repeated characters and internal vowels so common phonetic spelling
 * mistakes (e.g. "panchyat", "mirzpur", "baahubali", "puspa", "kntara") align closely.
 */
function consonantSkeleton(word: string): string {
    const clean = compactSearchText(word).replace(/(.)\1+/g, '$1');
    if (clean.length <= 2) return clean;
    return clean[0] + clean.slice(1).replace(/[aeiouyh]/g, '');
}

/** Optimal string alignment / Damerau-Levenshtein distance (handles transpositions like "avengres"). */
export function damerauLevenshtein(a: string, b: string): number {
    const la = a.length;
    const lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;

    const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;

    for (let i = 1; i <= la; i++) {
        for (let j = 1; j <= lb; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let val = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                val = Math.min(val, dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = val;
        }
    }
    return dp[la][lb];
}

function bigramDice(a: string, b: string): number {
    if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
    const bigramsA = new Map<string, number>();
    for (let i = 0; i < a.length - 1; i++) {
        const bg = a.slice(i, i + 2);
        bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < b.length - 1; i++) {
        const bg = b.slice(i, i + 2);
        const count = bigramsA.get(bg) || 0;
        if (count > 0) {
            overlap++;
            bigramsA.set(bg, count - 1);
        }
    }
    return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function getPopularityScore(item: Partial<Content> & { popularity?: number }): number {
    const vote = Number(item.vote_average || item.rating || 0);
    const pop = Number((item as any).popularity || 0);
    const views = Number(item.views || 0);
    const popBonus = pop > 0 ? Math.min(55, Math.log10(pop + 1) * 22) : Math.min(40, Math.log10(views + 1) * 10);
    return Math.min(130, vote * 7.5 + popBonus);
}

/**
 * Scores how well `title` matches `query`, handling exact matches, prefixes,
 * word subsets, missing spaces, phonetic spelling variations, and typos.
 */
export function scoreTitleMatch(
    query: string,
    title: string,
    popularityBonus = 0
): TitleMatchScore {
    const qNorm = normalizeSearchText(query);
    const tNorm = normalizeSearchText(title);
    if (!qNorm || !tNorm) return { score: 0, kind: 'none' };

    if (tNorm === qNorm) {
        return { score: 1200 + popularityBonus, kind: 'exact' };
    }

    const qCompact = qNorm.replace(/\s+/g, '');
    const tCompact = tNorm.replace(/\s+/g, '');
    if (tCompact === qCompact) {
        return { score: 1150 + popularityBonus, kind: 'exact' };
    }

    if (tNorm.startsWith(qNorm) || tCompact.startsWith(qCompact)) {
        return { score: 920 + popularityBonus, kind: 'prefix' };
    }

    if (tNorm.includes(qNorm) || (qCompact.length >= 3 && tCompact.includes(qCompact))) {
        return { score: 760 + popularityBonus, kind: 'substring' };
    }

    const qWords = qNorm.split(' ').filter((w) => w.length > 0 && (!STOP_WORDS.has(w) || qNorm.split(' ').length === 1));
    const tWords = tNorm.split(' ').filter(Boolean);

    // Every query word appears as substring/prefix in title words
    if (qWords.length > 1 && qWords.every((qw) => tWords.some((tw) => tw.startsWith(qw) || tw.includes(qw)))) {
        return { score: 700 + popularityBonus, kind: 'substring' };
    }

    // Fuzzy token matching
    let matchedWords = 0;
    let wordScoreSum = 0;
    const qSkel = consonantSkeleton(qCompact);
    const tSkel = consonantSkeleton(tCompact);

    for (const qw of qWords) {
        if (qw.length < 2) continue;
        let bestWordSim = 0;
        const qwSkel = consonantSkeleton(qw);

        for (const tw of tWords) {
            if (tw.startsWith(qw) && qw.length >= 2) {
                bestWordSim = Math.max(bestWordSim, 0.92);
                continue;
            }
            const maxLen = Math.max(qw.length, tw.length);
            const dist = damerauLevenshtein(qw, tw);
            const maxAllowed = qw.length <= 4 ? 1 : qw.length <= 8 ? 2 : 3;
            let sim = 0;

            if (dist <= maxAllowed) {
                sim = 1 - dist / maxLen;
            } else {
                // Check prefix similarity for partial/extra-letter typos (e.g. "interstelar" vs "interstellar")
                const sliceLen = Math.min(tw.length, qw.length + 1);
                const prefixDist = damerauLevenshtein(qw, tw.slice(0, sliceLen));
                if (prefixDist <= maxAllowed) {
                    sim = Math.max(sim, 0.78 - prefixDist * 0.14);
                }
            }

            if (qwSkel.length >= 3) {
                const twSkel = consonantSkeleton(tw);
                const skelDist = damerauLevenshtein(qwSkel, twSkel);
                if (skelDist <= 1 && Math.abs(qw.length - tw.length) <= 3) {
                    sim = Math.max(sim, skelDist === 0 ? 0.88 : 0.74);
                }
            }

            sim = Math.max(sim, bigramDice(qw, tw) * 0.88);
            bestWordSim = Math.max(bestWordSim, sim);
        }

        if (bestWordSim >= 0.56) {
            matchedWords++;
            wordScoreSum += bestWordSim;
        }
    }

    // Whole-string compact similarity & skeleton check
    const wholeDice = bigramDice(qCompact, tCompact);
    const wholeDist = damerauLevenshtein(qCompact, tCompact);
    const wholeMaxAllowed = qCompact.length <= 4 ? 1 : qCompact.length <= 8 ? 2 : 4;
    let wholeSim = wholeDist <= wholeMaxAllowed
        ? 1 - wholeDist / Math.max(qCompact.length, tCompact.length)
        : 0;

    if (qSkel.length >= 3 && tSkel.length >= 3) {
        if (tSkel === qSkel || tSkel.startsWith(qSkel)) {
            wholeSim = Math.max(wholeSim, 0.84);
        } else if (damerauLevenshtein(qSkel, tSkel) <= 1 && Math.abs(qCompact.length - tCompact.length) <= 4) {
            wholeSim = Math.max(wholeSim, 0.72);
        }
    }

    const tokenCoverage = qWords.length > 0 ? matchedWords / qWords.length : 0;
    const avgWordSim = matchedWords > 0 ? wordScoreSum / qWords.length : 0;

    const combinedFuzzy = Math.max(wholeSim, wholeDice * 0.9, avgWordSim * (0.45 + 0.55 * tokenCoverage));
    if (combinedFuzzy >= 0.48 || (tokenCoverage >= 0.7 && avgWordSim >= 0.52)) {
        return {
            score: Math.round(combinedFuzzy * 520) + popularityBonus,
            kind: 'fuzzy',
        };
    }

    return { score: 0, kind: 'none' };
}

export function mapTMDBItemToSearchContent(r: TMDBSearchResult): Partial<Content> & { popularity?: number } {
    const releaseDate = r.release_date || r.first_air_date || '';
    const year = releaseDate ? parseInt(releaseDate.split('-')[0], 10) || 0 : 0;
    const effectiveType: 'movie' | 'tv' = r.media_type === 'tv' ? 'tv' : 'movie';
    return {
        id: `tmdb_${r.id}`,
        tmdbId: r.id,
        title: r.title || r.name || 'Untitled',
        type: effectiveType,
        poster_path: r.poster_path ? tmdbPosterUrl(r.poster_path, 'w342') : '',
        backdrop_path: r.backdrop_path ? tmdbBackdropUrl(r.backdrop_path, 'w780') : '',
        release_date: releaseDate,
        year,
        vote_average: r.vote_average || 0,
        rating: r.vote_average ? String(r.vote_average) : '0',
        overview: r.overview || '',
        genres: mapTMDBGenres(r.genre_ids || []),
        allowPlayback: true,
        isPublished: true,
        popularity: r.popularity || 0,
    };
}

function mergeItemIntoMap(
    map: Map<string, Partial<Content>>,
    item: Partial<Content>,
    preferIncoming: boolean
) {
    if (!item.title) return;
    const key = item.tmdbId
        ? `tmdb_${item.tmdbId}`
        : `title_${normalizeSearchText(item.title)}_${item.type || 'movie'}`;
    const existing = map.get(key);
    if (!existing) {
        map.set(key, item);
        return;
    }
    map.set(key, preferIncoming ? { ...existing, ...item } : { ...item, ...existing });
}

function buildSpellingRepairQueries(
    rawQuery: string,
    fuzzyCandidates: { title: string; score: number }[]
): string[] {
    const candidates: string[] = [];
    const qNorm = normalizeSearchText(rawQuery);

    for (const fc of fuzzyCandidates) {
        if (fc.title && normalizeSearchText(fc.title) !== qNorm) {
            candidates.push(fc.title);
        }
        if (candidates.length >= 2) break;
    }

    // Collapse double letters ("baahubali" -> "bahubali", "pushpaa" -> "pushpa")
    const collapsed = qNorm.replace(/(.)\1+/g, '$1');
    if (collapsed && collapsed !== qNorm) {
        candidates.push(collapsed);
    }

    // First-word stem fallback ("avengres" -> "aven", "panchyat" -> "panch", "interstelar" -> "inter")
    const longestWord = qNorm
        .split(' ')
        .filter((w) => w.length >= 5)
        .sort((a, b) => b.length - a.length)[0];
    if (longestWord) {
        const stem = longestWord.slice(0, Math.min(5, longestWord.length - 1));
        if (stem.length >= 4 && stem !== qNorm) {
            candidates.push(stem);
        }
    }

    return Array.from(new Set(candidates)).slice(0, 2);
}

/**
 * YouTube-style unified search across local catalog + TMDB + popular fallback pool:
 * - Ranks exact, prefix, and substring matches first, weighted by popularity.
 * - Automatically recovers from typos via local/popular fuzzy matching + TMDB retry.
 * - Surfaces similar popular content when an unrecognized/misspelled word has no direct matches.
 */
export async function executeSmartSearch(
    rawQuery: string,
    localCatalog: Content[],
    options: { maxResults?: number } = {}
): Promise<SmartSearchResponse> {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
        return { results: [], correctedTerm: null, suggestedTerms: [], isPopularFallback: false };
    }

    const maxResults = options.maxResults || 48;
    const mergedMap = new Map<string, Partial<Content>>();

    // 1. Score local catalog immediately (handles exact AND misspelled local titles)
    const scoredLocal: { item: Partial<Content>; evalResult: TitleMatchScore }[] = [];
    for (const item of localCatalog || []) {
        if (!item?.title) continue;
        const popBonus = getPopularityScore(item);
        const evalResult = scoreTitleMatch(trimmed, item.title, popBonus);
        if (evalResult.kind !== 'none') {
            scoredLocal.push({ item, evalResult });
        }
    }
    scoredLocal.sort((a, b) => b.evalResult.score - a.evalResult.score);
    for (const entry of scoredLocal.slice(0, 30)) {
        mergeItemIntoMap(mergedMap, entry.item, true);
    }

    // 2. Fetch TMDB multi-search (plus cached popular pool in parallel if needed)
    const strongLocalCount = scoredLocal.filter((x) => x.evalResult.kind !== 'fuzzy').length;
    const [tmdbPrimary, popularPool] = await Promise.all([
        searchTMDBMulti(trimmed).catch(() => [] as TMDBSearchResult[]),
        strongLocalCount < 3 ? fetchPopularSearchFallbackPool().catch(() => [] as TMDBSearchResult[]) : Promise.resolve([] as TMDBSearchResult[]),
    ]);

    for (const r of tmdbPrimary) {
        mergeItemIntoMap(mergedMap, mapTMDBItemToSearchContent(r), false);
    }

    // 3. Score popular pool against typo query too (catches trending shows not yet in local catalog)
    const fuzzyHints: { title: string; score: number }[] = scoredLocal
        .filter((x) => x.item.title)
        .map((x) => ({ title: x.item.title!, score: x.evalResult.score }));

    for (const popItem of popularPool) {
        const mapped = mapTMDBItemToSearchContent(popItem);
        if (!mapped.title) continue;
        const evalRes = scoreTitleMatch(trimmed, mapped.title, getPopularityScore(mapped));
        if (evalRes.kind !== 'none') {
            mergeItemIntoMap(mergedMap, mapped, false);
            fuzzyHints.push({ title: mapped.title, score: evalRes.score });
        }
    }

    // Check how many direct (non-fuzzy) matches exist so far
    let ranked = Array.from(mergedMap.values())
        .map((item) => ({
            item,
            evalResult: scoreTitleMatch(trimmed, item.title || '', getPopularityScore(item)),
        }))
        .sort((a, b) => b.evalResult.score - a.evalResult.score);

    const directCount = ranked.filter((r) => r.evalResult.kind === 'exact' || r.evalResult.kind === 'prefix' || r.evalResult.kind === 'substring').length;

    // 4. Typo recovery: if query returned weak/zero direct results, retry TMDB with repaired queries
    if (directCount < 2 && trimmed.length >= 3) {
        fuzzyHints.sort((a, b) => b.score - a.score);
        const repairQueries = buildSpellingRepairQueries(trimmed, fuzzyHints);
        if (repairQueries.length > 0) {
            const repairedBatches = await Promise.all(
                repairQueries.map((rq) => searchTMDBMulti(rq).catch(() => [] as TMDBSearchResult[]))
            );
            for (const batch of repairedBatches) {
                for (const r of batch) {
                    const mapped = mapTMDBItemToSearchContent(r);
                    mergeItemIntoMap(mergedMap, mapped, false);
                }
            }
        }
    }

    // 5. Final unified scoring & ranking
    ranked = Array.from(mergedMap.values())
        .map((item) => {
            const pop = getPopularityScore(item);
            const ev = scoreTitleMatch(trimmed, item.title || '', pop);
            // Keep items returned by TMDB or repaired searches even if scoreTitleMatch returned 'none', ranked below fuzzy matches
            const fallbackScore = ev.kind === 'none' ? 120 + pop : ev.score;
            return { item, evalResult: ev, finalScore: fallbackScore };
        })
        .sort((a, b) => b.finalScore - a.finalScore);

    // 6. Ultimate fallback: if STILL empty, surface top popular movies & series (never a dead end)
    let isPopularFallback = false;
    if (ranked.length === 0) {
        isPopularFallback = true;
        const pool = popularPool.length > 0 ? popularPool : await fetchPopularSearchFallbackPool().catch(() => []);
        const fallbackItems = pool.length > 0
            ? pool.map(mapTMDBItemToSearchContent)
            : [...(localCatalog || [])]
                .sort((a, b) => getPopularityScore(b) - getPopularityScore(a))
                .slice(0, 24);
        return {
            results: fallbackItems.slice(0, maxResults),
            correctedTerm: null,
            suggestedTerms: fallbackItems.map((i) => i.title || '').filter(Boolean).slice(0, 5),
            isPopularFallback: true,
        };
    }

    const topEntry = ranked[0];
    const hasExactOrPrefix = ranked.some((r) => r.evalResult.kind === 'exact' || r.evalResult.kind === 'prefix');
    const qNorm = normalizeSearchText(trimmed);
    const topTitle = topEntry.item.title || '';
    const correctedTerm =
        !hasExactOrPrefix &&
        topEntry.evalResult.kind === 'fuzzy' &&
        topTitle &&
        normalizeSearchText(topTitle) !== qNorm
            ? topTitle
            : null;

    const suggestedTerms = Array.from(
        new Set(
            ranked
                .slice(0, 8)
                .map((r) => r.item.title || '')
                .filter((t) => Boolean(t) && normalizeSearchText(t) !== qNorm)
        )
    ).slice(0, 5);

    return {
        results: ranked.slice(0, maxResults).map((r) => r.item),
        correctedTerm,
        suggestedTerms,
        isPopularFallback,
    };
}
