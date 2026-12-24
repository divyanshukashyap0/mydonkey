import React, { useEffect, useMemo, useState } from 'react';
import {
    Play,
    ThumbsUp,
    Plus,
    Check,
    Share2,
    Maximize,
    Armchair,
    ChevronDown,
    ChevronUp,
    SkipForward,
    Star,
    Sparkles,
    Tv,
    Film
} from 'lucide-react';
import { Content, Episode, Season } from '../types';
import { SeriesEpisodeProgress, isEpisodeWatched } from '../utils/episodeProgress';
import { normalizeGenre, isIndianContent } from '../services/recommendationService';
import { isTvDevice } from '../utils/tvMode';
import { idbGet } from '../utils/idbCache';

interface MobileWatchFeedProps {
    content: Content;
    allCatalogContent: Content[];
    isTV: boolean;
    isTrailer: boolean;
    dynamicSeasons: Season[];
    currentSeasonIdx: number;
    currentEpisodeIdx: number;
    currentSeason?: Season;
    currentEpisode?: Episode;
    isLoadingSeasons: boolean;
    seriesProgress: SeriesEpisodeProgress | null;
    nextEpisodeInfo: { season: Season; episode: Episode } | null;
    onSelectSeason: (idx: number) => void;
    onSelectEpisode: (seasonIdx: number, epIdx: number) => void;
    onPlayNextEpisode: () => void;
    onSelectContent: (item: Content) => void;
    onToggleFullscreen: () => void;
    isAddedToMyList: boolean;
    isLiked: boolean;
    onToggleMyList: () => void;
    onToggleLike: () => void;
    onOpenTheatre: () => void;
}

type SuggestionFilter = 'all' | 'similar' | 'trending' | 'movie' | 'tv';

const getCardThumb = (item: Content): string => {
    const raw = item.backdrop_path_mobile || item.backdrop_path || item.poster_path_mobile || item.poster_path || '';
    if (!raw) return '/logo.png';
    if (raw.includes('image.tmdb.org/t/p/')) {
        return raw.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w780/');
    }
    return raw;
};

const getCardAvatar = (item: Content): string => {
    const raw = item.poster_path_mobile || item.poster_path || item.backdrop_path || '';
    if (!raw) return '/logo.png';
    if (raw.includes('image.tmdb.org/t/p/')) {
        return raw.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w185/');
    }
    return raw;
};

export const MobileWatchFeed: React.FC<MobileWatchFeedProps> = ({
    content,
    allCatalogContent,
    isTV,
    isTrailer,
    dynamicSeasons,
    currentSeasonIdx,
    currentEpisodeIdx,
    currentSeason,
    currentEpisode,
    isLoadingSeasons,
    seriesProgress,
    nextEpisodeInfo,
    onSelectSeason,
    onSelectEpisode,
    onPlayNextEpisode,
    onSelectContent,
    onToggleFullscreen,
    isAddedToMyList,
    isLiked,
    onToggleMyList,
    onToggleLike,
    onOpenTheatre,
}) => {
    const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);
    const [suggestionFilter, setSuggestionFilter] = useState<SuggestionFilter>('all');
    const [shareCopied, setShareCopied] = useState(false);
    const [romSuggestionsPool, setRomSuggestionsPool] = useState<Content[]>([]);
    const isTvMode = isTvDevice();

    const isSeriesActive = isTV && !isTrailer;

    // Because StoreContext offloads catalog data to ROM while VideoPlayer is open,
    // read a compact suggestion pool directly from IndexedDB ROM only when MobileWatchFeed renders.
    useEffect(() => {
        if (allCatalogContent && allCatalogContent.length > 0) {
            setRomSuggestionsPool([]);
            return;
        }
        let cancelled = false;
        idbGet<Content[]>('cachedContent').then((cached) => {
            if (!cancelled && cached && cached.length > 0) {
                setRomSuggestionsPool(cached.slice(0, 60));
            }
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [allCatalogContent]);

    const effectiveCatalogPool = (allCatalogContent && allCatalogContent.length > 0)
        ? allCatalogContent
        : romSuggestionsPool;

    const handleShare = async () => {
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
        const shareUrl = window.location.href;
        const shareTitle = content.title || 'My Donkey';
        try {
            if (navigator.share) {
                await navigator.share({
                    title: `${shareTitle} | My Donkey`,
                    text: `Watch ${shareTitle} free in HD on My Donkey!`,
                    url: shareUrl,
                });
            } else if (navigator.clipboard) {
                await navigator.clipboard.writeText(shareUrl);
                setShareCopied(true);
                setTimeout(() => setShareCopied(false), 2000);
            }
        } catch {
            // User cancelled share dialog
        }
    };

    // Rank suggested content tailored to what's currently playing
    const suggestions = useMemo(() => {
        if (!effectiveCatalogPool || effectiveCatalogPool.length === 0) return [];

        const currentGenres = new Set((content.genres || []).map(normalizeGenre));
        const currentIsIndian = isIndianContent(content);
        const currentId = String(content.id || '');
        const currentTmdb = content.tmdbId ? String(content.tmdbId) : '';

        const pool = effectiveCatalogPool.filter((item) => {
            if (!item || !item.title) return false;
            if (item.isPublished === false || item.isExclusive || item.accessCode) return false;
            if (String(item.id) === currentId) return false;
            if (currentTmdb && item.tmdbId && String(item.tmdbId) === currentTmdb) return false;
            // Must have artwork to look clean in the YouTube-style feed
            if (!item.backdrop_path && !item.poster_path && !item.poster_path_mobile) return false;
            return true;
        });

        const scored = pool.map((item) => {
            let score = (item.vote_average || 6.5) * 4;
            const itemGenres = (item.genres || []).map(normalizeGenre);
            let sharedGenres = 0;

            itemGenres.forEach((g) => {
                if (currentGenres.has(g)) {
                    sharedGenres += 1;
                    score += 28;
                }
            });

            if (item.type === content.type) score += 12;
            if (currentIsIndian && isIndianContent(item)) score += 20;
            if (item.featured) score += 10;

            return { item, score, sharedGenres };
        });

        let filtered = scored;
        if (suggestionFilter === 'similar') {
            const sim = scored.filter((s) => s.sharedGenres > 0);
            filtered = sim.length > 0 ? sim : scored;
        } else if (suggestionFilter === 'trending') {
            filtered = [...scored].sort((a, b) => (b.item.views || b.item.vote_average || 0) - (a.item.views || a.item.vote_average || 0));
        } else if (suggestionFilter === 'movie') {
            filtered = scored.filter((s) => s.item.type !== 'tv');
        } else if (suggestionFilter === 'tv') {
            filtered = scored.filter((s) => s.item.type === 'tv');
        }

        if (suggestionFilter !== 'trending') {
            filtered.sort((a, b) => b.score - a.score);
        }

        return filtered.slice(0, 24).map((s) => s.item);
    }, [effectiveCatalogPool, content, suggestionFilter]);

    const releaseYear = (content as any).releaseYear || content.year || content.release_date?.split('-')[0];
    const ratingStr = content.vote_average && content.vote_average > 0 ? content.vote_average.toFixed(1) : null;
    const overviewText = isSeriesActive && currentEpisode?.overview ? currentEpisode.overview : content.overview;

    return (
        <div className="flex-1 overflow-y-auto overscroll-contain bg-[#0b0b0e] text-white pb-safe">
            {/* 1. YouTube-style Title, Meta & Synopsis Header */}
            <div className="px-3.5 pt-3 pb-3 border-b border-white/[0.08]">
                <button
                    type="button"
                    onClick={() => overviewText && setIsSynopsisExpanded((v) => !v)}
                    className="w-full text-left group cursor-pointer"
                >
                    <div className="flex items-start justify-between gap-2">
                        <h1 className="text-[17px] font-extrabold text-white leading-snug tracking-tight line-clamp-2">
                            {content.title}
                        </h1>
                        {overviewText && (
                            <span className="text-gray-400 pt-0.5 shrink-0">
                                {isSynopsisExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-gray-400 font-medium">
                        {isSeriesActive && currentEpisode && (
                            <span className="text-brand-red font-bold">
                                S{currentSeason?.seasonNumber || 1} · E{currentEpisode.episodeNumber || 1}
                                {currentEpisode.title && currentEpisode.title !== `Episode ${currentEpisode.episodeNumber}`
                                    ? ` · ${currentEpisode.title}`
                                    : ''}
                            </span>
                        )}
                        {ratingStr && (
                            <span className="inline-flex items-center gap-1 text-amber-400 font-bold">
                                <Star size={11} className="fill-amber-400" />
                                {ratingStr}
                            </span>
                        )}
                        {releaseYear && <span>{releaseYear}</span>}
                        {content.resolution && (
                            <span className="px-1.5 py-0.2 rounded bg-white/10 text-[10px] font-bold text-gray-200">
                                {content.resolution}
                            </span>
                        )}
                        {content.genres && content.genres.length > 0 && (
                            <span className="truncate max-w-[180px]">{content.genres.slice(0, 2).join(' · ')}</span>
                        )}
                        {overviewText && !isSynopsisExpanded && (
                            <span className="text-gray-200 font-semibold">...more</span>
                        )}
                    </div>
                </button>

                {isSynopsisExpanded && overviewText && (
                    <div className="mt-2.5 p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs text-gray-300 leading-relaxed space-y-1.5 animate-in fade-in duration-150">
                        <p>{overviewText}</p>
                        {content.cast && content.cast.length > 0 && (
                            <p className="text-[11px] text-gray-400 pt-1 border-t border-white/10">
                                <span className="text-gray-500 font-semibold">Cast: </span>
                                {content.cast.slice(0, 6).join(', ')}
                            </p>
                        )}
                    </div>
                )}

                {/* Horizontal Action Pills Bar */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-rail mt-3 pb-0.5">
                    {!isTvMode && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
                                    onToggleLike();
                                }}
                                className={`shrink-0 h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition active:scale-95 cursor-pointer ${
                                    isLiked
                                        ? 'bg-white text-black border-white shadow'
                                        : 'bg-white/[0.08] hover:bg-white/[0.14] text-white border-white/10'
                                }`}
                            >
                                <ThumbsUp size={14} className={isLiked ? 'fill-black text-black' : ''} />
                                <span>{isLiked ? 'Liked' : 'Like'}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
                                    onToggleMyList();
                                }}
                                className={`shrink-0 h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition active:scale-95 cursor-pointer ${
                                    isAddedToMyList
                                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                        : 'bg-white/[0.08] hover:bg-white/[0.14] text-white border-white/10'
                                }`}
                            >
                                {isAddedToMyList ? <Check size={14} strokeWidth={3} /> : <Plus size={14} />}
                                <span>{isAddedToMyList ? 'In My List' : 'My List'}</span>
                            </button>
                        </>
                    )}

                    {isSeriesActive && nextEpisodeInfo && (
                        <button
                            type="button"
                            onClick={() => {
                                if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
                                onPlayNextEpisode();
                            }}
                            className="shrink-0 h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 bg-brand-red text-white border border-brand-red/60 shadow active:scale-95 transition cursor-pointer"
                        >
                            <SkipForward size={14} />
                            <span>Next Ep</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={onToggleFullscreen}
                        className="shrink-0 h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 bg-white/[0.08] hover:bg-white/[0.14] text-white border border-white/10 active:scale-95 transition cursor-pointer"
                    >
                        <Maximize size={14} />
                        <span>Fullscreen</span>
                    </button>

                    {!isTvMode && (
                        <>
                            <button
                                type="button"
                                onClick={handleShare}
                                className="shrink-0 h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 bg-white/[0.08] hover:bg-white/[0.14] text-white border border-white/10 active:scale-95 transition cursor-pointer"
                            >
                                {shareCopied ? <Check size={14} className="text-emerald-400" /> : <Share2 size={14} />}
                                <span>{shareCopied ? 'Copied' : 'Share'}</span>
                            </button>

                            <button
                                type="button"
                                onClick={onOpenTheatre}
                                className="shrink-0 h-9 px-3.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 bg-amber-500/20 text-amber-300 border border-amber-500/35 active:scale-95 transition cursor-pointer"
                            >
                                <Armchair size={14} />
                                <span>3D Theatre</span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* 2. Web Series Section: Seasons & Episodes (Shown first below top video when watching a Series) */}
            {isSeriesActive && (
                <section className="px-3.5 py-4 border-b border-white/[0.08] bg-[#0f0f13]">
                    <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                            <Tv size={16} className="text-brand-red" />
                            <h2 className="text-sm font-extrabold tracking-tight text-white">
                                Seasons &amp; Episodes
                            </h2>
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/10 text-gray-300">
                            {dynamicSeasons.length} {dynamicSeasons.length === 1 ? 'Season' : 'Seasons'}
                        </span>
                    </div>

                    {/* Season Pills */}
                    {dynamicSeasons.length > 0 && (
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-rail pb-3">
                            {dynamicSeasons.map((s, idx) => {
                                const isSelected = currentSeasonIdx === idx;
                                return (
                                    <button
                                        key={s.id || `mob_season_${s.seasonNumber}`}
                                        type="button"
                                        onClick={() => {
                                            if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
                                            onSelectSeason(idx);
                                        }}
                                        className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition active:scale-95 cursor-pointer ${
                                            isSelected
                                                ? 'bg-white text-black shadow-md'
                                                : 'bg-white/[0.07] text-gray-300 hover:bg-white/[0.12] border border-white/10'
                                        }`}
                                    >
                                        <span>{s.title || `Season ${s.seasonNumber}`}</span>
                                        {s.episodes && s.episodes.length > 0 && (
                                            <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-black/15 text-black' : 'bg-white/10 text-gray-400'}`}>
                                                {s.episodes.length}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Episode Cards List */}
                    {isLoadingSeasons && (!currentSeason || currentSeason.episodes.length <= 1) ? (
                        <div className="space-y-2.5 pt-1">
                            {[1, 2, 3, 4].map((i) => (
                                <div key={i} className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.03] border border-white/5 animate-pulse">
                                    <div className="w-28 aspect-video rounded-xl bg-white/10 shrink-0" />
                                    <div className="flex-1 space-y-2">
                                        <div className="h-3.5 w-3/4 bg-white/10 rounded" />
                                        <div className="h-2.5 w-1/2 bg-white/5 rounded" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {(currentSeason?.episodes || []).map((ep, idx) => {
                                const isCurrent = currentEpisodeIdx === idx;
                                const watched = currentSeason ? isEpisodeWatched(seriesProgress, currentSeason.seasonNumber, ep.episodeNumber) : false;

                                return (
                                    <button
                                        key={ep.id || `mob_ep_${ep.episodeNumber}`}
                                        type="button"
                                        onClick={() => {
                                            if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
                                            onSelectEpisode(currentSeasonIdx, idx);
                                        }}
                                        className={`w-full text-left p-2.5 rounded-2xl flex items-center gap-3 transition active:scale-[0.98] cursor-pointer border ${
                                            isCurrent
                                                ? 'bg-brand-red/15 border-brand-red/50 ring-1 ring-brand-red/30 shadow-lg'
                                                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07]'
                                        }`}
                                    >
                                        {ep.stillUrl ? (
                                            <div className="w-28 aspect-video rounded-xl overflow-hidden bg-black relative shrink-0 border border-white/10">
                                                <img
                                                    src={ep.stillUrl}
                                                    alt={ep.title}
                                                    className="w-full h-full object-cover"
                                                    loading="lazy"
                                                    decoding="async"
                                                />
                                                <div className={`absolute inset-0 flex items-center justify-center ${isCurrent ? 'bg-black/45' : 'bg-black/25'}`}>
                                                    <div className={`w-7 h-7 rounded-full flex items-center justify-center ${isCurrent ? 'bg-brand-red text-white' : 'bg-black/70 text-white'}`}>
                                                        <Play size={12} className="fill-current ml-0.5" />
                                                    </div>
                                                </div>
                                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold text-white">
                                                    E{ep.episodeNumber}
                                                </span>
                                                {watched && !isCurrent && (
                                                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-500 text-black flex items-center justify-center">
                                                        <Check size={10} strokeWidth={3} />
                                                    </span>
                                                )}
                                            </div>
                                        ) : (
                                            <div className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center font-black shrink-0 relative ${
                                                isCurrent ? 'bg-brand-red text-white' : 'bg-white/10 text-gray-200'
                                            }`}>
                                                <span className="text-[9px] uppercase opacity-70">EP</span>
                                                <span className="text-sm leading-none">{ep.episodeNumber}</span>
                                                {watched && !isCurrent && (
                                                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-black flex items-center justify-center">
                                                        <Check size={10} strokeWidth={3} />
                                                    </span>
                                                )}
                                            </div>
                                        )}

                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className={`text-[11px] font-bold ${isCurrent ? 'text-brand-red' : 'text-gray-400'}`}>
                                                    Episode {ep.episodeNumber}
                                                </span>
                                                {ep.duration && (
                                                    <span className="text-[10px] text-gray-500">· {ep.duration}</span>
                                                )}
                                                {isCurrent ? (
                                                    <span className="px-1.5 py-0.2 rounded bg-brand-red text-white text-[9px] font-black uppercase tracking-wider animate-pulse">
                                                        Playing
                                                    </span>
                                                ) : watched ? (
                                                    <span className="text-[9px] font-semibold text-emerald-400">· Watched</span>
                                                ) : null}
                                            </div>
                                            <h3 className={`text-sm font-bold truncate mt-0.5 ${isCurrent ? 'text-white' : 'text-gray-100'}`}>
                                                {ep.title}
                                            </h3>
                                            {ep.overview && (
                                                <p className="text-[11px] text-gray-400 line-clamp-2 mt-0.5 leading-snug">
                                                    {ep.overview}
                                                </p>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </section>
            )}

            {/* 3. YouTube-Style Suggested Content Feed */}
            {suggestions.length > 0 && (
                <section className="pt-4 pb-8">
                    <div className="px-3.5 mb-3">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                            <h2 className="text-sm font-extrabold tracking-tight text-white flex items-center gap-1.5">
                                <Sparkles size={15} className="text-brand-red" />
                                <span>{isSeriesActive ? 'More Shows & Movies' : 'Up Next & Suggested'}</span>
                            </h2>
                            <span className="text-[11px] text-gray-500 font-medium">Tap to play</span>
                        </div>

                        {/* YouTube-style Filter Chips */}
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-rail pb-1">
                            {[
                                { id: 'all', label: 'All' },
                                { id: 'similar', label: 'More Like This' },
                                { id: 'trending', label: 'Trending' },
                                { id: 'movie', label: 'Movies' },
                                { id: 'tv', label: 'Web Series' },
                            ].map((chip) => {
                                const active = suggestionFilter === chip.id;
                                return (
                                    <button
                                        key={chip.id}
                                        type="button"
                                        onClick={() => setSuggestionFilter(chip.id as SuggestionFilter)}
                                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition active:scale-95 cursor-pointer ${
                                            active
                                                ? 'bg-white text-black'
                                                : 'bg-white/[0.08] text-gray-300 hover:bg-white/[0.14]'
                                        }`}
                                    >
                                        {chip.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Full-bleed 16:9 YouTube-style Feed Cards */}
                    <div className="space-y-5">
                        {suggestions.map((item) => {
                            const thumb = getCardThumb(item);
                            const avatar = getCardAvatar(item);
                            const itemYear = (item as any).releaseYear || item.year || item.release_date?.split('-')[0];
                            const itemRating = item.vote_average && item.vote_average > 0 ? item.vote_average.toFixed(1) : null;
                            const isItemSeries = item.type === 'tv';

                            return (
                                <div
                                    key={item.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => {
                                        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
                                        onSelectContent(item);
                                    }}
                                    className="w-full text-left cursor-pointer active:opacity-85 transition-opacity select-none"
                                >
                                    {/* 16:9 Landscape Thumbnail */}
                                    <div className="relative w-full aspect-video bg-zinc-900 overflow-hidden">
                                        <img
                                            src={thumb}
                                            alt={item.title}
                                            loading="lazy"
                                            decoding="async"
                                            className={`w-full h-full ${thumb.endsWith('/logo.png') ? 'object-contain p-8 bg-zinc-900' : 'object-cover'}`}
                                            onError={(e) => {
                                                const t = e.currentTarget;
                                                if (!t.src.endsWith('/logo.png')) {
                                                    t.src = '/logo.png';
                                                    t.className = 'w-full h-full object-contain p-8 bg-zinc-900';
                                                }
                                            }}
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />

                                        {/* Top-left Rating Badge */}
                                        {itemRating && (
                                            <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[11px] font-bold text-amber-400 flex items-center gap-1">
                                                <Star size={10} className="fill-amber-400" />
                                                <span>{itemRating}</span>
                                            </div>
                                        )}

                                        {/* Bottom-right Type / Duration Badge (like YouTube timestamp pill) */}
                                        <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/85 text-[11px] font-bold text-white flex items-center gap-1 border border-white/10">
                                            {isItemSeries ? <Tv size={10} className="text-brand-red" /> : <Film size={10} className="text-brand-red" />}
                                            <span>
                                                {isItemSeries ? 'SERIES' : (item.duration && item.duration !== '0m' ? item.duration : 'MOVIE')}
                                            </span>
                                        </div>
                                    </div>

                                    {/* YouTube-style Row Below Thumbnail */}
                                    <div className="flex items-start gap-3 px-3.5 pt-2.5">
                                        <img
                                            src={avatar}
                                            alt=""
                                            loading="lazy"
                                            className="w-9 h-9 rounded-full object-cover bg-zinc-800 border border-white/15 shrink-0 mt-0.5"
                                            onError={(e) => {
                                                const t = e.currentTarget;
                                                if (!t.src.endsWith('/logo.png')) t.src = '/logo.png';
                                            }}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">
                                                {item.title}
                                            </h3>
                                            <p className="text-xs text-gray-400 mt-0.5 truncate">
                                                {[
                                                    item.genres?.slice(0, 2).join(' · '),
                                                    itemYear,
                                                    item.resolution || 'HD'
                                                ].filter(Boolean).join(' • ')}
                                            </p>
                                        </div>
                                        <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white shrink-0 mt-0.5">
                                            <Play size={14} className="fill-white ml-0.5" />
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}
        </div>
    );
};

export default MobileWatchFeed;
