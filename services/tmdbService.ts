// TMDB API Service
// Requires VITE_TMDB_API_KEY in your .env file
// Get a free key at: https://www.themoviedb.org/settings/api

import { Content, SiteSettings } from '../types';
import { buildEmbedUrl } from '../utils/embedUrl';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const API_KEY = import.meta.env.VITE_TMDB_API_KEY || '5d44293e1177a6fb42010456a8c6b4ff';

export const tmdbPosterUrl = (path: string | null, size: 'w342' | 'w500' | 'w780' | 'original' = 'w500') =>
    path ? `${TMDB_IMAGE_BASE}/${size}${path}` : '';

export const tmdbBackdropUrl = (path: string | null, size: 'w780' | 'w1280' | 'original' = 'w1280') =>
    path ? `${TMDB_IMAGE_BASE}/${size}${path}` : '';

export const tmdbStillUrl = (path: string | null, size: 'w300' | 'original' = 'w300') =>
    path ? `${TMDB_IMAGE_BASE}/${size}${path}` : '';

export interface TMDBSearchResult {
    id: number;
    title: string; // movie
    name: string;  // tv
    poster_path: string | null;
    backdrop_path: string | null;
    release_date?: string;      // movie
    first_air_date?: string;    // tv
    vote_average: number;
    popularity?: number;
    overview: string;
    media_type?: string;
    genre_ids: number[];
}

export interface TMDBDetail {
    id: number;
    imdb_id?: string;
    title?: string;          // movie
    name?: string;           // tv
    overview: string;
    poster_path: string | null;
    backdrop_path: string | null;
    release_date?: string;
    first_air_date?: string;
    vote_average: number;
    runtime?: number;         // movie (minutes)
    episode_run_time?: number[]; // tv
    number_of_seasons?: number;
    seasons?: {
        air_date: string;
        episode_count: number;
        id: number;
        name: string;
        overview: string;
        poster_path: string;
        season_number: number;
        vote_average: number;
    }[];
    videos?: {
        results: {
            id: string;
            iso_639_1: string;
            iso_3166_1: string;
            key: string;
            name: string;
            site: string;
            size: number;
            type: string;
        }[];
    };
    images?: {
        backdrops: { file_path: string }[];
        posters: { file_path: string }[];
    };
    genres: { id: number; name: string }[];
    credits?: {
        cast: { name: string; order: number }[];
    };
    adult?: boolean;
    certification?: string;
    content_ratings?: {
        results: { iso_3166_1: string; rating: string }[];
    };
    release_dates?: {
        results: { iso_3166_1: string; release_dates: { certification: string }[] }[];
    };
    external_ids?: {
        imdb_id?: string;
    };
}

export interface TMDBEpisodeDetail {
    id: number;
    episode_number: number;
    name: string;
    overview: string;
    still_path: string | null;
    air_date: string;
    runtime: number; // minutes
}

export interface TMDBSeasonDetail {
    _id: string;
    id: number;
    air_date: string;
    name: string;
    overview: string;
    poster_path: string | null;
    season_number: number;
    episodes: TMDBEpisodeDetail[];
    videos?: {
        results: {
            key: string;
            site: string;
            type: string;
        }[];
    };
}

const TMDB_BYPASS_BASE = 'https://api.tmdb.org/3';

/** Helper to call TMDB via server-side proxy or dual direct fallback endpoints (api.themoviedb.org & api.tmdb.org) */
async function callTMDB(path: string, params: Record<string, any> = {}) {
    const searchParams = new URLSearchParams(params);
    const proxyUrl = `/api/tmdb?path=${encodeURIComponent(path)}&${searchParams.toString()}`;

    // 1. Try server-side proxy
    try {
        const res = await fetch(proxyUrl);
        if (res.ok) {
            const data = await res.json();
            if (data && !data.fallback && !data.error) {
                return data;
            }
        }
    } catch {
        // Proxy unreachable, fallback to direct endpoints below
    }

    // 2. Try primary direct endpoint (api.themoviedb.org)
    if (API_KEY) {
        try {
            const directUrl = `${TMDB_BASE}${path}?api_key=${API_KEY}&${searchParams.toString()}`;
            const directRes = await fetch(directUrl);
            if (directRes.ok) return await directRes.json();
        } catch {
            // Primary direct endpoint blocked or timed out
        }

        // 3. Try alternate bypass endpoint (api.tmdb.org) from My Donkey engine
        try {
            const bypassUrl = `${TMDB_BYPASS_BASE}${path}?api_key=${API_KEY}&${searchParams.toString()}`;
            const bypassRes = await fetch(bypassUrl);
            if (bypassRes.ok) return await bypassRes.json();
        } catch {
            // Bypass endpoint also unreachable
        }
    }

    return { results: [] };
}

export async function fetchTMDBEpisode(
    tmdbId: number,
    seasonNumber: number,
    episodeNumber: number
): Promise<TMDBEpisodeDetail & { videos?: { results: any[] } }> {
    return callTMDB(`/tv/${tmdbId}/season/${seasonNumber}/episode/${episodeNumber}`, {
        language: 'en-US',
        append_to_response: 'videos'
    });
}

/** Search for movies or TV shows on TMDB */
export async function searchTMDB(
    query: string,
    type: 'movie' | 'tv'
): Promise<TMDBSearchResult[]> {
    if (!query.trim()) return [];
    const data = await callTMDB(`/search/${type}`, {
        query: query,
        language: 'en-US',
        page: 1
    });
    return (data.results || []).slice(0, 6) as TMDBSearchResult[];
}

/** Multi-search for movies and TV shows on TMDB */
export async function searchTMDBMulti(query: string): Promise<TMDBSearchResult[]> {
    if (!query.trim()) return [];

    try {
        const data = await callTMDB('/search/multi', {
            query: query,
            language: 'en-US',
            page: 1
        });
        
        // Filter out person results, keep only movie/tv
        const results = (data.results || [])
            .filter((r: any) => r.media_type === 'movie' || r.media_type === 'tv')
            .map((r: any) => ({
                ...r,
                type: r.media_type // Ensure internal type field is set
            }));
        return results.slice(0, 24) as TMDBSearchResult[];
    } catch (error) {
        console.error("TMDB Multi-Search Proxy Error:", error);
        return [];
    }
}

/** Fetch full details (cast, genres, runtime) for a TMDB title */
export async function fetchTMDBDetails(
    tmdbId: number,
    type: 'movie' | 'tv'
): Promise<TMDBDetail> {
    const params: any = {
        language: 'en-US',
        append_to_response: 'credits,videos,images,external_ids' + (type === 'movie' ? ',release_dates' : ',content_ratings'),
        include_image_language: 'en,null',
        include_video_language: 'en,null'
    };

    return callTMDB(`/${type}/${tmdbId}`, params);
}

/** Fetch full details for a TV season, which includes its episodes */
export async function fetchTMDBSeason(
    tmdbId: number,
    seasonNumber: number
): Promise<TMDBSeasonDetail> {
    return callTMDB(`/tv/${tmdbId}/season/${seasonNumber}`, {
        language: 'en-US',
        append_to_response: 'videos'
    });
}

/** Extract the first official YouTube trailer from TMDB detail */
export function extractTMDBTrailer(detail: TMDBDetail | TMDBSeasonDetail): string | undefined {
    if (!detail.videos || !detail.videos.results) return undefined;
    const items = detail.videos.results;
    
    // Priority: Trailer -> Teaser -> Clip -> Opening -> Any YouTube
    const trailer = items.find(v => v.type === 'Trailer' && v.site === 'YouTube');
    if (trailer) return trailer.key;
    
    const teaser = items.find(v => v.type === 'Teaser' && v.site === 'YouTube');
    if (teaser) return teaser.key;
    
    const clip = items.find(v => (v.type === 'Clip' || v.type === 'Featurette') && v.site === 'YouTube');
    if (clip) return clip.key;

    const opening = items.find(v => v.type === 'Opening Credits' && v.site === 'YouTube');
    if (opening) return opening.key;

    return items.find(v => v.site === 'YouTube')?.key;
}

/** Extract the best available video for an episode */
export function extractTMDBEpisodeVideo(detail: { videos?: { results: any[] } }): string | undefined {
    if (!detail.videos || !detail.videos.results) return undefined;
    const items = detail.videos.results;
    
    // For episodes, Clips are most common
    const clip = items.find(v => (v.type === 'Clip' || v.type === 'Teaser' || v.type === 'Trailer' || v.type === 'Opening Credits' || v.type === 'Featurette') && v.site === 'YouTube');
    return clip?.key || items.find(v => v.site === 'YouTube')?.key;
}

/** Fetch the official YouTube trailer key for a TMDB item */
export async function fetchTMDBTrailer(tmdbId: number, type: 'movie' | 'tv'): Promise<string | undefined> {
    try {
        const data = await callTMDB(`/${type}/${tmdbId}/videos`, { language: 'en-US' });
        if (data && data.results && Array.isArray(data.results)) {
            const trailer = data.results.find((v: any) => v.type === 'Trailer' && v.site === 'YouTube');
            if (trailer) return trailer.key;
            const teaser = data.results.find((v: any) => v.type === 'Teaser' && v.site === 'YouTube');
            if (teaser) return teaser.key;
            return data.results.find((v: any) => v.site === 'YouTube')?.key;
        }
    } catch {
        // Fallback silently
    }
    return undefined;
}

// TMDB genre IDs → app genre names (shared subset)
const GENRE_MAP: Record<number, string> = {
    28: 'Action',
    12: 'Adventure',
    16: 'Animation',
    35: 'Comedy',
    80: 'Drama',
    99: 'Documentary',
    18: 'Drama',
    10751: 'Kids',
    9648: 'Mystery',
    10749: 'Romance',
    878: 'Sci-Fi',
    53: 'Thriller',
    27: 'Horror',
    10752: 'Action',
    10759: 'Action',
    10765: 'Sci-Fi',
    10768: 'Documentary',
};

export function mapTMDBGenres(genreIds: number[], genreObjects?: { id: number; name: string }[]): string[] {
    const source = genreObjects
        ? genreObjects.map(g => GENRE_MAP[g.id] || g.name)
        : genreIds.map(id => GENRE_MAP[id]).filter(Boolean) as string[];
    return [...new Set(source)]; // dedupe
}

/**
 * Derive a censor rating string from TMDB release_dates or content_ratings.
 * Falls back to 'U/A 13+' if not found.
 */
export function mapTMDBRating(detail: TMDBDetail, type: 'movie' | 'tv'): string {
    if (type === 'movie' && detail.release_dates) {
        const india = detail.release_dates.results.find(r => r.iso_3166_1 === 'IN');
        const us = detail.release_dates.results.find(r => r.iso_3166_1 === 'US');
        const cert = (india || us)?.release_dates.find(d => d.certification)?.certification;
        if (cert) {
            if (cert === 'U' || cert === 'G') return 'U';
            if (cert === 'U/A' || cert === 'PG') return 'U/A 13+';
            if (cert === 'A' || cert === 'R' || cert === 'NC-17') return 'A (18+)';
            if (cert === 'PG-13') return 'U/A 13+';
        }
    }
    if (type === 'tv' && detail.content_ratings) {
        const india = detail.content_ratings.results.find(r => r.iso_3166_1 === 'IN');
        const us = detail.content_ratings.results.find(r => r.iso_3166_1 === 'US');
        const cert = (india || us)?.rating;
        if (cert) {
            if (cert === 'U' || cert === 'TV-G' || cert === 'TV-Y') return 'U';
            if (cert === 'TV-14' || cert === 'PG-13') return 'U/A 13+';
            if (cert === 'TV-MA' || cert === 'R') return 'A (18+)';
            if (cert === 'TV-PG' || cert === 'PG' || cert === 'U/A') return 'U/A 13+';
        }
    }
    return 'U/A 13+';
}

/** Format movie runtime (minutes) to readable string e.g. "2h 18m" */
export function formatRuntime(minutes?: number): string {
    if (!minutes) return '';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Find TMDB details by IMDb ID */
export async function findByIMDbId(imdbId: string): Promise<TMDBDetail | null> {
    // Extract the exact ttXXXXXXX ID from a full URL if necessary
    const match = imdbId.match(/(tt\d+)/);
    if (!match) throw new Error('Invalid IMDb ID');
    const id = match[1];

    const data = await callTMDB(`/find/${id}`, {
        external_source: 'imdb_id'
    });

    // Check movie results first, then tv results
    if (data.movie_results && data.movie_results.length > 0) {
        return fetchTMDBDetails(data.movie_results[0].id, 'movie');
    }
    if (data.tv_results && data.tv_results.length > 0) {
        return fetchTMDBDetails(data.tv_results[0].id, 'tv');
    }
    
    return null;
}

export const TMDB_CATEGORY_MAPPING: Record<string, { movieGenreId?: number; tvGenreId?: number; keywordId?: number }> = {
    'Action': { movieGenreId: 28, tvGenreId: 10759 },
    'Adventure': { movieGenreId: 12, tvGenreId: 10759 },
    'Animation': { movieGenreId: 16, tvGenreId: 16 },
    'Biography': { keywordId: 5565, movieGenreId: 36 },
    'Comedy': { movieGenreId: 35, tvGenreId: 35 },
    'Crime': { movieGenreId: 80, tvGenreId: 80 },
    'Documentary': { movieGenreId: 99, tvGenreId: 99 },
    'Drama': { movieGenreId: 18, tvGenreId: 18 },
    'Family': { movieGenreId: 10751, tvGenreId: 10751 },
    'Fantasy': { movieGenreId: 14, tvGenreId: 10765 },
    'History': { movieGenreId: 36, tvGenreId: 10768 },
    'Horror': { movieGenreId: 27, tvGenreId: 9648 },
    'Mystery': { movieGenreId: 9648, tvGenreId: 9648 },
    'Romance': { movieGenreId: 10749, tvGenreId: 10749 },
    'Sci-Fi': { movieGenreId: 878, tvGenreId: 10765 },
    'Sport': { keywordId: 6075 },
    'Thriller': { movieGenreId: 53, tvGenreId: 9648 },
    'War': { movieGenreId: 10752, tvGenreId: 10768 },
};

export const INDIAN_LANGUAGES = ['hi', 'ta', 'te', 'ml', 'kn', 'pa', 'bn', 'mr', 'gu'];

// ── Curated Hero Carousel ─────────────────────────────────────────────────────
// Company IDs: Marvel=420,7505
const MARVEL_COMPANY_IDS = '420,7505';
const MIN_HERO_RATING = 6.2;
const MIN_VOTE_COUNT = 50;

async function fetchUniverseMovies(withCompanies: string, page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/discover/movie', {
            sort_by: 'popularity.desc',
            'vote_average.gte': MIN_HERO_RATING,
            'vote_count.gte': MIN_VOTE_COUNT,
            with_companies: withCompanies,
            language: 'en-US',
            page,
        });
        return ((data.results || []) as any[]).map(r => ({ ...r, media_type: 'movie' }));
    } catch (e) {
        console.error('fetchUniverseMovies error', e);
        return [];
    }
}

async function fetchIndianMovies(language: string, page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/discover/movie', {
            sort_by: 'popularity.desc',
            'vote_average.gte': MIN_HERO_RATING,
            'vote_count.gte': MIN_VOTE_COUNT,
            with_origin_country: 'IN',
            with_original_language: language,
            language: 'en-US',
            page,
        });
        return ((data.results || []) as any[]).map(r => ({ ...r, media_type: 'movie' }));
    } catch (e) {
        console.error('fetchIndianMovies error', e);
        return [];
    }
}

async function fetchIndianTVShows(language: string, page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/discover/tv', {
            sort_by: 'popularity.desc',
            'vote_average.gte': MIN_HERO_RATING,
            'vote_count.gte': 15,
            with_origin_country: 'IN',
            with_original_language: language,
            language: 'en-US',
            page,
        });
        return ((data.results || []) as any[]).map(r => ({ ...r, media_type: 'tv' }));
    } catch (e) {
        console.error('fetchIndianTVShows error', e);
        return [];
    }
}

async function fetchPopularMoviesPool(page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/movie/popular', {
            language: 'en-US',
            region: 'IN',
            page,
        });
        return ((data.results || []) as any[]).map(r => ({ ...r, media_type: 'movie' }));
    } catch (e) {
        console.error('fetchPopularMoviesPool error', e);
        return [];
    }
}

async function fetchPopularTVPool(page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/tv/popular', {
            language: 'en-US',
            page,
        });
        return ((data.results || []) as any[]).map(r => ({ ...r, media_type: 'tv' }));
    } catch (e) {
        console.error('fetchPopularTVPool error', e);
        return [];
    }
}

async function fetchTrendingAllPool(page = 1): Promise<TMDBSearchResult[]> {
    try {
        const data = await callTMDB('/trending/all/week', {
            language: 'en-US',
            page,
        });
        return ((data.results || []) as any[]).filter(r => r.media_type === 'movie' || r.media_type === 'tv');
    } catch (e) {
        console.error('fetchTrendingAllPool error', e);
        return [];
    }
}

let popularSearchPoolCache: { items: TMDBSearchResult[]; fetchedAt: number } | null = null;
let popularSearchPoolPromise: Promise<TMDBSearchResult[]> | null = null;

/**
 * Fetches and caches a pool of ~70 popular & trending TMDB movies/TV shows
 * for typo-tolerant fuzzy matching and popular fallback recommendations.
 */
export async function fetchPopularSearchFallbackPool(): Promise<TMDBSearchResult[]> {
    const now = Date.now();
    if (popularSearchPoolCache && now - popularSearchPoolCache.fetchedAt < 5 * 60 * 1000) {
        return popularSearchPoolCache.items;
    }
    if (popularSearchPoolPromise) return popularSearchPoolPromise;

    popularSearchPoolPromise = (async () => {
        try {
            const [trending, popMovies1, popMovies2, popTv] = await Promise.all([
                fetchTrendingAllPool(1),
                fetchPopularMoviesPool(1),
                fetchPopularMoviesPool(2),
                fetchPopularTVPool(1),
            ]);
            const seen = new Set<number>();
            const merged: TMDBSearchResult[] = [];
            for (const item of [...trending, ...popMovies1, ...popTv, ...popMovies2]) {
                if (!item || seen.has(item.id)) continue;
                if (!(item.poster_path || item.backdrop_path)) continue;
                seen.add(item.id);
                merged.push(item);
            }
            merged.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
            popularSearchPoolCache = { items: merged, fetchedAt: Date.now() };
            return merged;
        } finally {
            popularSearchPoolPromise = null;
        }
    })();

    return popularSearchPoolPromise;
}

/**
 * Fetches a 100% randomized pool of popular & trending hero banner items:
 * - Weekly trending movies & TV shows
 * - Popular movies & series (India + global)
 * - Popular Indian cinema & web series
 * - Popular Marvel / blockbuster releases
 */
export async function fetchCuratedHeroContent(preferredLanguage?: string): Promise<TMDBSearchResult[]> {
    const preferredLang = preferredLanguage || 'hi';

    // Pick random pages across calls so every load surfaces different popular titles
    const rndPage = (max = 3) => Math.floor(Math.random() * max) + 1;

    const [
        trendingWeek,
        popularMovies,
        popularTv,
        marvelItems,
        indianMovies,
        indianHindi,
        indianTvShows,
        indianTvHindi,
    ] = await Promise.all([
        fetchTrendingAllPool(rndPage(2)),
        fetchPopularMoviesPool(rndPage(3)),
        fetchPopularTVPool(rndPage(3)),
        fetchUniverseMovies(MARVEL_COMPANY_IDS, rndPage(3)),
        fetchIndianMovies(preferredLang, rndPage(3)),
        preferredLang !== 'hi' ? fetchIndianMovies('hi', rndPage(3)) : Promise.resolve([] as TMDBSearchResult[]),
        fetchIndianTVShows(preferredLang, rndPage(2)),
        preferredLang !== 'hi' ? fetchIndianTVShows('hi', rndPage(2)) : Promise.resolve([] as TMDBSearchResult[]),
    ]);

    // Full Fisher-Yates shuffle
    const shuffle = <T>(arr: T[]): T[] => {
        const a = [...arr];
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    };

    // Deduplicate across all popular pools
    const seen = new Set<number>();
    const combined = [
        ...trendingWeek,
        ...popularMovies,
        ...popularTv,
        ...indianMovies,
        ...indianTvShows,
        ...indianHindi,
        ...indianTvHindi,
        ...marvelItems,
    ].filter(item => {
        if (!item || seen.has(item.id)) return false;
        if (!(item.backdrop_path || item.poster_path)) return false;
        if ((item.vote_average || 0) < 6.0 && (item.popularity || 0) < 20) return false;
        seen.add(item.id);
        return true;
    });

    return shuffle(combined).slice(0, 24);
}

export async function fetchTMDBDiscoverByCategory(options: {
    category: string;
    type?: 'all' | 'movie' | 'tv';
    sortBy?: 'popular' | 'rating' | 'newest' | 'title';
    page?: number;
    region?: 'all' | 'indian' | 'global';
    subRegion?: string;
}): Promise<{ results: TMDBSearchResult[]; totalPages: number }> {
    const { 
        category, 
        type = 'all', 
        sortBy = 'popular', 
        page = 1,
        region = 'all',
        subRegion = 'all'
    } = options;
    const mapping = TMDB_CATEGORY_MAPPING[category];

    const getSortString = (mediaType: 'movie' | 'tv') => {
        if (sortBy === 'rating') return 'vote_average.desc';
        if (sortBy === 'newest') return mediaType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc';
        if (sortBy === 'title') return mediaType === 'movie' ? 'title.asc' : 'name.asc';
        return 'popularity.desc';
    };

    const fetchEndpoint = async (mediaType: 'movie' | 'tv', p: number) => {
        const params: Record<string, any> = {
            language: 'en-US',
            sort_by: getSortString(mediaType),
            page: p,
            include_adult: false,
        };

        if (sortBy === 'rating') {
            params['vote_count.gte'] = 25;
        }

        // Apply Regional / Language constraints
        if (region === 'indian') {
            if (subRegion && subRegion !== 'all') {
                params.with_original_language = subRegion;
            } else {
                params.with_origin_country = 'IN';
            }
        } else if (region === 'global') {
            if (subRegion && subRegion !== 'all') {
                params.with_original_language = subRegion;
            } else {
                params.without_original_language = INDIAN_LANGUAGES.join('|');
            }
        } else if (subRegion && subRegion !== 'all') {
            params.with_original_language = subRegion;
        }

        // Apply Genre mappings if category is defined and not 'all'
        if (mapping && category.toLowerCase() !== 'all') {
            const genreId = mediaType === 'movie' ? mapping.movieGenreId : mapping.tvGenreId;
            if (genreId) {
                params.with_genres = genreId;
            }
            if (mapping.keywordId) {
                params.with_keywords = mapping.keywordId;
            }
        }

        try {
            const data = await callTMDB(`/discover/${mediaType}`, params);
            return {
                results: (data.results || []).map((r: any) => ({
                    ...r,
                    media_type: mediaType
                })) as TMDBSearchResult[],
                totalPages: data.total_pages || 1
            };
        } catch (e) {
            console.error(`TMDB discover failed for ${mediaType}:`, e);
            return { results: [], totalPages: 1 };
        }
    };

    if (type === 'movie') {
        return fetchEndpoint('movie', page);
    } else if (type === 'tv') {
        return fetchEndpoint('tv', page);
    } else {
        // type === 'all': fetch both movie and tv in parallel
        const [movieRes, tvRes] = await Promise.all([
            fetchEndpoint('movie', page),
            fetchEndpoint('tv', page)
        ]);

        const combined: TMDBSearchResult[] = [];
        const maxLen = Math.max(movieRes.results.length, tvRes.results.length);
        for (let i = 0; i < maxLen; i++) {
            if (movieRes.results[i]) combined.push(movieRes.results[i]);
            if (tvRes.results[i]) combined.push(tvRes.results[i]);
        }

        return {
            results: combined,
            totalPages: Math.min(Math.max(movieRes.totalPages, tvRes.totalPages), 500)
        };
    }
}

/**
 * Maps a TMDB result to our standard Content model with embed stream support
 */
export function mapTMDBResultToContent(r: TMDBSearchResult, settings?: Partial<SiteSettings>): Content {
    const itemType = (r.media_type === 'tv' ? 'tv' : 'movie') as 'movie' | 'tv';
    const date = r.release_date || r.first_air_date || '';
    const year = date ? parseInt(date.split('-')[0]) : new Date().getFullYear();
    const streamId = String(r.id);
    return {
        id: `tmdb_${r.id}`,
        tmdbId: r.id,
        title: r.title || r.name || 'Untitled',
        type: itemType,
        poster_path: r.poster_path ? tmdbPosterUrl(r.poster_path) : '',
        backdrop_path: r.backdrop_path ? tmdbBackdropUrl(r.backdrop_path) : '',
        release_date: date,
        year,
        vote_average: r.vote_average || 0,
        overview: r.overview || '',
        youtubeId: '',
        genres: mapTMDBGenres(r.genre_ids || []),
        videoUrl: buildEmbedUrl(streamId, itemType, settings),
        allowPlayback: true,
        isPublished: true,
        createdAt: new Date().toISOString()
    };
}

/**
 * Fetches an endless discover page for infinite scrolling
 */
export async function fetchEndlessDiscoverPage(options: {
    type: 'movie' | 'tv' | 'all';
    page: number;
    region?: 'all' | 'indian' | 'global';
    sortBy?: 'popular' | 'rating' | 'newest';
    settings?: Partial<SiteSettings>;
}): Promise<Content[]> {
    const { type, page, region = 'all', sortBy = 'popular', settings } = options;

    if (region === 'all' && type !== 'all') {
        // Interleave Indian titles and Global blockbusters across pages
        const isIndianPage = (page % 2 === 1);
        const effectivePage = Math.ceil(page / 2);
        const { results } = await fetchTMDBDiscoverByCategory({
            category: 'all',
            type,
            sortBy: sortBy as any,
            page: effectivePage,
            region: isIndianPage ? 'indian' : 'all'
        });
        return results
            .filter(r => r.poster_path)
            .map(r => mapTMDBResultToContent({ ...r, media_type: r.media_type || type }, settings));
    }

    const { results } = await fetchTMDBDiscoverByCategory({
        category: 'all',
        type,
        sortBy: sortBy as any,
        page,
        region
    });

    return results
        .filter(r => r.poster_path)
        .map(r => mapTMDBResultToContent({ ...r, media_type: r.media_type || (type === 'all' ? (r.name ? 'tv' : 'movie') : type) }, settings));
}

export interface HomeCuratedRail {
    id: string;
    title: string;
    badge?: string;
    subtitle?: string;
    items: Content[];
}

/**
 * Fetches curated dynamic rails for endless exploration on the Home tab
 */
export async function fetchHomeCuratedRails(settings?: Partial<SiteSettings>): Promise<HomeCuratedRail[]> {
    try {
        const [
            indianBlockbusters,
            marvelCinematic,
            actionHits,
            topRatedSeries,
            criticallyAcclaimed,
            comedySpecials
        ] = await Promise.allSettled([
            fetchTMDBDiscoverByCategory({ category: 'all', type: 'movie', sortBy: 'popular', region: 'indian', page: 1 }),
            fetchUniverseMovies(MARVEL_COMPANY_IDS, 1),
            fetchTMDBDiscoverByCategory({ category: 'Action', type: 'movie', sortBy: 'popular', page: 1 }),
            fetchTMDBDiscoverByCategory({ category: 'all', type: 'tv', sortBy: 'rating', page: 1 }),
            fetchTMDBDiscoverByCategory({ category: 'all', type: 'movie', sortBy: 'rating', page: 1 }),
            fetchTMDBDiscoverByCategory({ category: 'Comedy', type: 'movie', sortBy: 'popular', page: 1 })
        ]);

        const rails: HomeCuratedRail[] = [];

        if (indianBlockbusters.status === 'fulfilled' && indianBlockbusters.value.results.length > 0) {
            rails.push({
                id: 'rail_indian_blockbusters',
                title: 'Indian Blockbusters & Superstars',
                badge: '🇮🇳 Pan-India Hits',
                subtitle: 'Bollywood, Tollywood, Kollywood & Mollywood chart-toppers',
                items: indianBlockbusters.value.results.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'movie' }, settings))
            });
        }

        if (marvelCinematic.status === 'fulfilled' && marvelCinematic.value.length > 0) {
            rails.push({
                id: 'rail_marvel_cinematic',
                title: 'Marvel Cinematic Universe',
                badge: '⚡ Marvel Studios',
                subtitle: 'Avengers, superheroes and MCU blockbusters',
                items: marvelCinematic.value.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'movie' }, settings))
            });
        }

        if (actionHits.status === 'fulfilled' && actionHits.value.results.length > 0) {
            rails.push({
                id: 'rail_action_hits',
                title: 'High-Octane Action & Thrills',
                badge: '💥 Explosive Action',
                subtitle: 'Adrenaline rushes, epic combat & unforgettable stunts',
                items: actionHits.value.results.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'movie' }, settings))
            });
        }

        if (topRatedSeries.status === 'fulfilled' && topRatedSeries.value.results.length > 0) {
            rails.push({
                id: 'rail_top_rated_series',
                title: 'Binge-Worthy TV Series & Web Shows',
                badge: '📺 Top Series',
                subtitle: 'Gripping stories that keep you hooked season after season',
                items: topRatedSeries.value.results.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'tv' }, settings))
            });
        }

        if (criticallyAcclaimed.status === 'fulfilled' && criticallyAcclaimed.value.results.length > 0) {
            rails.push({
                id: 'rail_critically_acclaimed',
                title: 'Critically Acclaimed Masterpieces',
                badge: '🏆 8.0+ Rated',
                subtitle: 'Highest rated cinema praised by viewers worldwide',
                items: criticallyAcclaimed.value.results.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'movie' }, settings))
            });
        }

        if (comedySpecials.status === 'fulfilled' && comedySpecials.value.results.length > 0) {
            rails.push({
                id: 'rail_comedy_specials',
                title: 'Laugh-Out-Loud Comedy & Feel-Good Hits',
                badge: '😂 Pure Entertainment',
                subtitle: 'Heartfelt humor, comedies & crowd pleasers',
                items: comedySpecials.value.results.filter(r => r.poster_path).map(r => mapTMDBResultToContent({ ...r, media_type: 'movie' }, settings))
            });
        }

        return rails;
    } catch (e) {
        console.error('fetchHomeCuratedRails error:', e);
        return [];
    }
}
