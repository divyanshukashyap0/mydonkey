import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Plus, X, ThumbsUp, Check, Share2, Search, Music2, Trash2, ArrowLeft, Maximize, Minimize, Armchair } from 'lucide-react';
import { Content, Season, Episode } from '../types';
import { useStore } from '../context/StoreContext';
import ContentRail from './ContentRail';
import SongsSection from './SongsSection';

import { buildEmbedUrl, hasDriveSource, isExternalEmbedUrl } from '../utils/embedUrl';
import { saveContentTitle, setWebpageTitle } from '../utils/titleManager';
import { isTvDevice } from '../utils/tvMode';
import { fetchTMDBDetails, tmdbPosterUrl, tmdbBackdropUrl, mapTMDBGenres, extractTMDBTrailer } from '../services/tmdbService';

interface ContentDetailsProps {
    content: Content;
    onClose: () => void;
    onPlay: (item: Content, mode?: 'trailer' | 'movie') => void;
    onDetails?: (item: Content) => void;
}

const ContentDetails: React.FC<ContentDetailsProps> = ({ content: initialContent, onClose, onPlay, onDetails }) => {
    const navigate = useNavigate();
    const { currentProfile, toggleWatchlist, likedContent, toggleLike, currentUser, content: allContent, deleteContent, settings, fetchContentById } = useStore();
    const isTv = isTvDevice();
    const [content, setContent] = useState<Content>(initialContent);
    const fetchedDocIdsRef = useRef<Set<string>>(new Set());

    // Synchronize content state cleanly without resetting loaded cast/seasons/metadata
    useEffect(() => {
        const contentId = initialContent?.id;
        if (!contentId) return;

        setContent(prev => {
            // Different title/item opened
            if (!prev || prev.id !== contentId) {
                return initialContent;
            }
            // Same item: merge to preserve already hydrated cast, director, creators, seasons, etc.
            return {
                ...initialContent,
                ...prev,
                cast: (prev.cast && prev.cast.length > 0) ? prev.cast : initialContent.cast,
                director: prev.director || initialContent.director,
                creators: (prev.creators && prev.creators.length > 0) ? prev.creators : initialContent.creators,
                seasons: (prev.seasons && prev.seasons.length > 0) ? prev.seasons : initialContent.seasons,
                overview: prev.overview || initialContent.overview,
                videoUrl: prev.videoUrl || initialContent.videoUrl,
            };
        });

        // Hydrate full doc if missing seasons (for TV) or missing cast
        if (!contentId.startsWith('tmdb_') && !contentId.startsWith('imdb_') && fetchContentById) {
            const needsFullDoc = (initialContent.type === 'tv' && (!initialContent.seasons || initialContent.seasons.length === 0)) ||
                (!initialContent.cast || initialContent.cast.length === 0);

            if (needsFullDoc && !fetchedDocIdsRef.current.has(contentId)) {
                fetchedDocIdsRef.current.add(contentId);
                fetchContentById(contentId).then(full => {
                    if (full && full.id === contentId) {
                        setContent(prev => {
                            if (!prev || prev.id !== contentId) return prev;
                            return {
                                ...prev,
                                ...full,
                                cast: (full.cast && full.cast.length > 0) ? full.cast : prev.cast,
                                director: full.director || prev.director,
                                creators: (full.creators && full.creators.length > 0) ? full.creators : prev.creators,
                                seasons: (full.seasons && full.seasons.length > 0) ? full.seasons : prev.seasons,
                                overview: full.overview || prev.overview,
                            };
                        });
                    }
                }).catch(() => { });
            }
        }

        // Auto-heal TMDB item if title or images are missing
        const isTmdbId = contentId.startsWith('tmdb_') || /^\d+$/.test(contentId);
        const isMissingTmdbData = isTmdbId && (!initialContent.title || initialContent.title === 'undefined' || initialContent.title === 'null' || !initialContent.poster_path);
        if (isMissingTmdbData && !fetchedDocIdsRef.current.has(`tmdb_heal_${contentId}`)) {
            fetchedDocIdsRef.current.add(`tmdb_heal_${contentId}`);
            const numericId = parseInt(contentId.replace('tmdb_', ''), 10);
            if (!isNaN(numericId)) {
                (async () => {
                    let detail: any = null;
                    const reqType = initialContent.type === 'tv' ? 'tv' : 'movie';
                    try { detail = await fetchTMDBDetails(numericId, reqType); } catch (_) { }
                    if (!detail || !detail.id || (!detail.title && !detail.name)) {
                        try { detail = await fetchTMDBDetails(numericId, reqType === 'tv' ? 'movie' : 'tv'); } catch (_) { }
                    }
                    if (detail && detail.id && (detail.title || detail.name)) {
                        const trailerUrl = extractTMDBTrailer(detail);
                        const imdbId = detail.external_ids?.imdb_id || (detail as any).imdb_id || '';
                        const effType = (detail.name || detail.media_type === 'tv') ? 'tv' : 'movie';
                        const resolvedTitle = detail.title || detail.name || 'Untitled';
                        setContent(prev => {
                            if (!prev || prev.id !== contentId) return prev;
                            return {
                                ...prev,
                                title: resolvedTitle,
                                type: effType,
                                imdbId: imdbId || prev.imdbId,
                                genres: (detail.genres && detail.genres.length > 0) ? mapTMDBGenres(detail.genres.map((g: any) => g.id)) : prev.genres,
                                poster_path: detail.poster_path ? tmdbPosterUrl(detail.poster_path) : prev.poster_path,
                                backdrop_path: detail.backdrop_path ? tmdbBackdropUrl(detail.backdrop_path) : prev.backdrop_path,
                                overview: detail.overview || prev.overview,
                                release_date: detail.release_date || detail.first_air_date || prev.release_date,
                                year: (detail.release_date || detail.first_air_date) ? parseInt((detail.release_date || detail.first_air_date).split('-')[0]) : prev.year,
                                vote_average: detail.vote_average || prev.vote_average,
                                rating: detail.vote_average || prev.rating,
                                youtubeId: trailerUrl || prev.youtubeId,
                                tmdbId: detail.id,
                                cast: detail.credits?.cast ? detail.credits.cast.slice(0, 12).map((c: any) => c.name) : prev.cast,
                                director: detail.credits?.crew?.find((c: any) => c.job === 'Director')?.name || prev.director,
                            };
                        });
                        if (resolvedTitle && resolvedTitle !== 'undefined') {
                            setWebpageTitle(resolvedTitle);
                            saveContentTitle(contentId, resolvedTitle);
                        }
                    }
                })();
            }
        }
    }, [initialContent.id, fetchContentById]);

    const isAdmin = currentUser?.role === 'admin';
    const isAdded = currentProfile?.myList?.includes(content.id) ?? false;
    const isLiked = likedContent?.includes(content.id) ?? false;
    const [isOverviewExpanded, setIsOverviewExpanded] = useState(false);

    const mobileScrollRef = useRef<HTMLDivElement>(null);
    const desktopScrollRef = useRef<HTMLDivElement>(null);

    // Mobile swipe-down-to-close when scrolled to top
    const [mobileDragY, setMobileDragY] = useState(0);
    const swipeStartRef = useRef<{ x: number; y: number; canPull: boolean } | null>(null);

    // Fullscreen state management
    const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);

    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsBrowserFullscreen(!!document.fullscreenElement);
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    const toggleFullscreen = async () => {
        try {
            if (!document.fullscreenElement) {
                if (document.documentElement.requestFullscreen) {
                    await document.documentElement.requestFullscreen();
                } else if ((document.documentElement as any).webkitRequestFullscreen) {
                    await (document.documentElement as any).webkitRequestFullscreen();
                }
            } else {
                if (document.exitFullscreen) {
                    await document.exitFullscreen();
                } else if ((document as any).webkitExitFullscreen) {
                    await (document as any).webkitExitFullscreen();
                }
            }
        } catch (err) {
            console.warn('Fullscreen toggle failed', err);
        }
    };

    const handleClose = () => {
        if (document.fullscreenElement) {
            try {
                if (document.exitFullscreen) {
                    document.exitFullscreen();
                }
            } catch { }
        }
        onClose();
    };

    // Dynamically update document title to content name when viewing content page
    useEffect(() => {
        if (content?.title && content.title !== 'undefined' && content.title !== 'null') {
            setWebpageTitle(content.title);
            if (content.id) saveContentTitle(content.id, content.title);
        }
        return () => {
            if (!window.location.pathname.startsWith('/browse/') && !window.location.pathname.startsWith('/watch/')) {
                document.title = 'My Donkey | Watch Free Movies, TV Shows & Anime in HD';
            }
        };
    }, [content?.title, content?.id]);

    // Prevent background scrolling while full-screen content page is open
    useEffect(() => {
        const prevOverflow = document.body.style.overflow;
        const prevDocOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
            document.documentElement.style.overflow = prevDocOverflow;
        };
    }, []);

    // Ensure movie card details always start from top smoothly
    useEffect(() => {
        setIsOverviewExpanded(false);
        if (mobileScrollRef.current) {
            mobileScrollRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        }
        if (desktopScrollRef.current) {
            desktopScrollRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        }
    }, [content.id]);

    // Close on Escape or Backspace (outside inputs)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                handleClose();
                return;
            }
            if (e.key === 'Backspace') {
                const target = e.target as HTMLElement | null;
                const isEditable = target && (
                    target.tagName === 'INPUT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.tagName === 'SELECT' ||
                    target.isContentEditable
                );
                if (!isEditable) {
                    e.preventDefault();
                    handleClose();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    // Filter Related Content
    const relatedContent = useMemo(() => {
        if (!allContent) return [];
        return allContent
            .filter(c => c.id !== content.id && c.genres?.some(g => content.genres?.includes(g)))
            .slice(0, 10);
    }, [content, allContent]);

    // Helper to determine if content is playable
    // Any type except 'tv' is considered a single video play mode (movie, sparks, sports, short)
    const isSingleVideoType = content.type !== 'tv';

    // Content from TMDB or IMDb is always playable
    const isTmdbOrImdb = !!content.tmdbId || (typeof content.id === 'string' && (content.id.startsWith('tmdb_') || content.id.startsWith('imdb_'))) || !!content.imdbId;

    // Check for ANY valid video source
    const hasVideoSource = !!(content.movieDriveId || content.movieYoutubeId || content.videoUrl || content.youtubeId || isTmdbOrImdb);

    // Check if TV show has any seasons with episodes
    const hasEpisodes = content.type === 'tv' && !!content.seasons && content.seasons.length > 0 && content.seasons.some(s => s.episodes.length > 0);

    const isPlayable = hasVideoSource || hasEpisodes;

    // Ensure videoUrl is ready for playback if from TMDB/IMDb and missing
    const hasDrive = hasDriveSource(content);
    if (hasDrive) {
        if (content.videoUrl && isExternalEmbedUrl(content.videoUrl, settings?.embedProxyBaseUrl)) {
            content.videoUrl = '';
        }
    } else if (isTmdbOrImdb && !content.videoUrl && !content.isManual) {
        const streamId = content.imdbId || (content.tmdbId ? String(content.tmdbId) : (typeof content.id === 'string' ? content.id.replace(/^(tmdb_|imdb_)/, '') : ''));
        if (streamId) {
            content.videoUrl = buildEmbedUrl(streamId, content.type || 'movie', settings);
        }
    }


    const handleShareContent = async () => {
        const titleParam = (content.title && content.title !== 'undefined' && content.title !== 'null') ? `?title=${encodeURIComponent(content.title)}` : '';
        const shareUrl = `${window.location.origin}/browse/${content.id}${titleParam}`;
        const titleText = content.title || 'Movie';
        const year = content.release_date?.split('-')[0] || '';
        const descText = content.overview ? `${content.overview.slice(0, 110)}...` : 'Watch in HD for free on My Donkey';
        // Message without URL for Web Share API (which appends the url parameter automatically)
        const shareMessage = `🎬 Watch "${titleText}${year ? ` (${year})` : ''}" on My Donkey!\n${descText}\n\n🍿 Stream Free:`;
        // Full text including URL for direct clipboard copying
        const fullShareText = `${shareMessage} ${shareUrl}`;

        // Attempt rich file share with image if device supports Web Share API with files
        const thumbnailToShare = content.backdrop_path || content.poster_path;
        let shareFiles: File[] | undefined;

        if (thumbnailToShare && typeof navigator !== 'undefined' && (navigator as any).canShare) {
            try {
                const res = await fetch(thumbnailToShare, { mode: 'cors' });
                if (res.ok) {
                    const blob = await res.blob();
                    const cleanName = titleText.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
                    const ext = blob.type.includes('png') ? 'png' : 'jpg';
                    const file = new File([blob], `${cleanName}_thumbnail.${ext}`, { type: blob.type || 'image/jpeg' });
                    if ((navigator as any).canShare({ files: [file] })) {
                        shareFiles = [file];
                    }
                }
            } catch {
                // Fallback to text & URL share
            }
        }

        const sharePayload: ShareData = {
            title: `${titleText} | My Donkey`,
            text: shareMessage,
            url: shareUrl,
            ...(shareFiles ? { files: shareFiles } : {})
        };

        try {
            if (navigator.share) {
                await navigator.share(sharePayload);
            } else {
                await navigator.clipboard.writeText(fullShareText);
                alert('🎬 Link copied to clipboard! Paste it into your chat to share.');
            }
        } catch (err: any) {
            if (err.name !== 'AbortError') {
                try {
                    if (navigator.share) {
                        await navigator.share({
                            title: `${titleText} | My Donkey`,
                            text: shareMessage,
                            url: shareUrl
                        });
                        return;
                    }
                } catch { }
                try {
                    await navigator.clipboard.writeText(fullShareText);
                    alert('🎬 Link copied to clipboard! Paste it into your chat to share.');
                } catch { }
            }
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[200] w-full h-full bg-[#121212] flex flex-col overflow-hidden animate-in fade-in duration-200 transition-transform"
            style={mobileDragY > 0 ? { transform: `translate3d(0, ${mobileDragY}px, 0)`, transition: 'none' } : undefined}
        >

            {/* Top Navigation Bar: Back, Fullscreen Toggle, & Close */}
            <div className="absolute top-4 left-4 right-4 md:top-6 md:left-8 md:right-8 z-[70] pt-safe flex items-center justify-between pointer-events-none">
                <button
                    onClick={handleClose}
                    className="pointer-events-auto flex items-center gap-2 bg-black/65 hover:bg-black/85 backdrop-blur-md px-4 py-2.5 rounded-full text-white font-semibold text-sm transition-all border border-white/15 hover:border-white/35 shadow-2xl active:scale-90 group cursor-pointer"
                    title="Go Back"
                >
                    <ArrowLeft size={18} className="group-hover:-translate-x-0.5 transition-transform" />
                    <span>Back</span>
                </button>

                <div className="pointer-events-auto flex items-center gap-2.5">
                    <button
                        onClick={toggleFullscreen}
                        className="hidden md:inline-flex bg-black/60 hover:bg-black/85 backdrop-blur-md p-2.5 rounded-full text-white border border-white/15 hover:border-white/35 shadow-2xl transition active:scale-95 cursor-pointer"
                        title={isBrowserFullscreen ? "Exit Fullscreen (F11)" : "Fullscreen (F11)"}
                    >
                        {isBrowserFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
                    </button>
                    <button
                        onClick={handleClose}
                        className="bg-black/65 hover:bg-black/85 backdrop-blur-md p-2.5 rounded-full text-white border border-white/15 hover:border-white/35 shadow-2xl transition active:scale-90 cursor-pointer"
                        title="Close"
                    >
                        <X size={18} />
                    </button>
                </div>
            </div>

            {/* Full Screen Page Content Container */}
            <div className="relative w-full h-full bg-[#121212] overflow-hidden flex flex-col">

                {/* Full Screen Ambient / Backdrop Image across entire page */}
                <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden select-none">
                    <picture className="w-full h-full block">
                        {(content.backdrop_path || content.poster_path) && (
                            <source media="(min-width: 768px)" srcSet={content.backdrop_path || content.poster_path} />
                        )}
                        <img
                            src={content.poster_path_mobile || content.poster_path || content.backdrop_path || '/logo.png'}
                            className={`w-full h-full ${(content.poster_path_mobile || content.poster_path || content.backdrop_path) ? 'object-cover object-top' : 'object-contain p-12 bg-black/80'}`}
                            alt={content.title}
                            decoding="async"
                            loading="eager"
                            width={1280}
                            height={720}
                            style={{ aspectRatio: '16/9' }}
                            onError={(e) => {
                                const t = e.currentTarget;
                                if (!t.src.endsWith('/logo.png')) {
                                    t.src = '/logo.png';
                                    t.className = "w-full h-full object-contain p-12 bg-black/80";
                                }
                            }}
                        />
                    </picture>

                    {/* ONLY bottom part of the image is blackish: smooth gradient transitioning to solid #121212 */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#121212] from-5% via-[#121212]/90 via-35% to-transparent" />
                </div>

                {/* --- Mobile: Full Screen Layout (Single Frame) --- */}
                <div
                    ref={mobileScrollRef}
                    onTouchStart={(e) => {
                        const scrollTop = mobileScrollRef.current?.scrollTop ?? 0;
                        const t = e.touches[0];
                        swipeStartRef.current = { x: t.clientX, y: t.clientY, canPull: scrollTop <= 2 };
                    }}
                    onTouchMove={(e) => {
                        if (!swipeStartRef.current || !swipeStartRef.current.canPull) return;
                        const t = e.touches[0];
                        const dy = t.clientY - swipeStartRef.current.y;
                        const dx = t.clientX - swipeStartRef.current.x;
                        if (dy > 14 && dy > Math.abs(dx) * 1.25 && (mobileScrollRef.current?.scrollTop ?? 0) <= 2) {
                            setMobileDragY(Math.min(180, dy * 0.55));
                        }
                    }}
                    onTouchEnd={() => {
                        if (mobileDragY > 85) {
                            setMobileDragY(0);
                            swipeStartRef.current = null;
                            handleClose();
                            return;
                        }
                        setMobileDragY(0);
                        swipeStartRef.current = null;
                    }}
                    onTouchCancel={() => {
                        setMobileDragY(0);
                        swipeStartRef.current = null;
                    }}
                    className="md:hidden relative z-10 h-full w-full flex flex-col overflow-y-auto overscroll-contain no-scrollbar bg-transparent pb-safe"
                >
                    {/* Content Overlay - Anchored to Bottom */}
                    <div className="relative z-10 mt-[32vh] p-5 pb-20 flex flex-col gap-4 bg-transparent">
                        {/* Title & Metadata */}
                        <div>
                            <h1 className="text-3xl font-black mb-2 text-white leading-tight drop-shadow-xl">{content.title}</h1>
                            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-gray-300">
                                {content.vote_average ? (
                                    <span className="text-amber-400 font-bold flex items-center gap-1">★ {content.vote_average.toFixed(1)}</span>
                                ) : null}
                                <span>•</span>
                                <span>{content.release_date?.split('-')[0] || '2026'}</span>
                                <span>•</span>
                                {content.rating && <span className="border border-white/30 px-1 rounded text-[10px]">{content.rating}</span>}
                                <span>•</span>
                                <span>{content.genres?.[0]}</span>
                            </div>

                        </div>

                        {/* Description - Line Clamp to prevent scrolling, user can expand if absolutely needed but goal is compact */}
                        <div>
                            <p className={`text-sm text-gray-300 leading-relaxed drop-shadow-md ${!isOverviewExpanded ? 'line-clamp-3' : ''}`}>
                                {content.overview}
                            </p>
                            {content.overview && content.overview.length > 150 && (
                                <button
                                    onClick={() => setIsOverviewExpanded(!isOverviewExpanded)}
                                    className="text-brand-red text-xs font-bold mt-1 hover:underline"
                                >
                                    {isOverviewExpanded ? 'Show Less' : 'Read More'}
                                </button>
                            )}
                        </div>

                        {/* Server & Stream Availability Badge */}
                        <div className="flex items-center gap-2 mt-2 mb-1">
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-1.5 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                9 High-Speed Servers (4K • 1080p • Multi-Sub)
                            </span>
                        </div>

                        {/* Action Buttons Row */}
                        <div className="grid grid-cols-2 gap-3 mt-1">
                            {isPlayable ? (
                                <button
                                    data-tv-autofocus="true"
                                    onClick={() => { onPlay(content, 'movie'); }}
                                    className="bg-white text-black py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-gray-200 transition active:scale-95 shadow-lg"
                                >
                                    <Play size={18} fill="black" /> Play {content.type === 'tv' ? 'Series' : 'Now'}
                                </button>
                            ) : (
                                <button
                                    className="bg-white/20 text-white/50 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed"
                                >
                                    {content.comingSoon ? 'Coming Soon' : 'Not Available'}
                                </button>
                            )}

                            {content.youtubeId && (
                                <button
                                    data-tv-autofocus={!isPlayable ? 'true' : undefined}
                                    onClick={() => { onPlay(content, 'trailer'); }}
                                    className={`py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition active:scale-95 ${!(isPlayable && isSingleVideoType) ? 'bg-white text-black hover:bg-gray-200' : 'bg-gray-800/80 hover:bg-gray-800 text-white'}`}
                                >
                                    <Play size={18} fill={(isPlayable && isSingleVideoType) ? "white" : "black"} /> {(isPlayable && isSingleVideoType) ? 'Trailer' : 'Play Trailer'}
                                </button>
                            )}

                            {!isTv && (
                                <button
                                    onClick={() => {
                                        const cid = content.tmdbId || (typeof content.id === 'string' ? content.id.replace(/^(tmdb_|imdb_)/, '') : content.id);
                                        const posterUrl = content.poster_path || content.poster_path_mobile || '';
                                        const theatreTitle = (content.title && content.title !== 'undefined' && content.title !== 'null') ? `&title=${encodeURIComponent(content.title)}` : '';
                                        navigate(`/theatre?id=${cid}&type=${content.type === 'tv' ? 'tv' : 'movie'}${theatreTitle}&poster=${encodeURIComponent(posterUrl)}`, { state: { content } });
                                    }}
                                    className="col-span-2 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 text-black py-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition active:scale-95 shadow-lg border border-yellow-200/50"
                                >
                                    <Armchair size={19} className="text-black" />
                                    <span>Watch in 3D Theatre</span>
                                </button>
                            )}
                        </div>

                        {/* Secondary Actions (List, Like, Share, Admin Delete) */}
                        {(!isTv || isAdmin) && (
                        <div className="flex items-center justify-around py-2 border-y border-white/10 mt-1">
                            {!isTv && (
                                <>
                                    <button
                                        onClick={() => toggleWatchlist(content.id)}
                                        className="flex flex-col items-center gap-1 text-gray-400 hover:text-white transition"
                                    >
                                        {isAdded ? <Check size={20} className="text-green-400" /> : <Plus size={20} />}
                                        <span className="text-[10px]">My List</span>
                                    </button>

                                    <button
                                        onClick={() => toggleLike(content.id)}
                                        className="flex flex-col items-center gap-1 text-gray-400 hover:text-white transition"
                                    >
                                        <ThumbsUp size={20} className={isLiked ? "fill-white text-white" : ""} />
                                        <span className="text-[10px]">{isLiked ? 'Liked' : 'Rate'}</span>
                                    </button>

                                    <button
                                        onClick={handleShareContent}
                                        className="flex flex-col items-center gap-1 text-gray-400 hover:text-white transition"
                                    >
                                        <Share2 size={20} />
                                        <span className="text-[10px]">Share</span>
                                    </button>
                                </>
                            )}

                            {isAdmin && (
                                <button
                                    onClick={async () => {
                                        if (window.confirm(`Admin: Remove "${content.title}" from platform?\n\nThis will immediately remove this content and its images from Recently Added by Users and the catalog.`)) {
                                            try {
                                                await deleteContent(content.id);
                                                handleClose();
                                            } catch (err: any) {
                                                alert(`Delete failed: ${err.message || err}`);
                                            }
                                        }
                                    }}
                                    className="flex flex-col items-center gap-1 text-red-500 hover:text-red-400 transition"
                                >
                                    <Trash2 size={20} />
                                    <span className="text-[10px]">Delete</span>
                                </button>
                            )}
                        </div>
                        )}

                        {/* Cast & Genres Information */}
                        {(content.cast || content.director || content.creators || content.genres) && (
                            <div className="text-xs text-gray-400 space-y-1.5 mt-2">
                                {content.cast && content.cast.length > 0 && (
                                    <p><span className="text-gray-500">Cast: </span>{content.cast.join(', ')}</p>
                                )}
                                {content.director && (
                                    <p><span className="text-gray-500">Director: </span>{content.director}</p>
                                )}
                                {content.creators && content.creators.length > 0 && (
                                    <p><span className="text-gray-500">Creators: </span>{content.creators.join(', ')}</p>
                                )}
                                {content.genres && content.genres.length > 0 && (
                                    <p><span className="text-gray-500">Genres: </span>{content.genres.join(', ')}</p>
                                )}
                            </div>
                        )}

                        {/* Songs Tab (Mobile) */}
                        <div className="mt-4 pt-4 border-t border-white/10">
                            <SongsSection movieName={content.title} contentType={content.type} />
                        </div>

                        {/* Related Content (Mobile) */}
                        {relatedContent.length > 0 && (
                            <div className="mt-4 pt-4 border-t border-white/10 -mx-5">
                                <ContentRail
                                    title="More Like This"
                                    items={relatedContent}
                                    onDetails={(item) => {
                                        if (onDetails) onDetails(item);
                                        mobileScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                                        desktopScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                                    }}
                                />
                            </div>
                        )}
                    </div>
                </div>

                {/* --- Desktop: Full Screen Cinematic Layout --- */}
                <div ref={desktopScrollRef} className="hidden md:flex flex-col h-full w-full bg-transparent overflow-y-auto no-scrollbar scroll-smooth relative z-10">
                    {/* Hero Section: Title & Actions positioned over background thumbnail */}
                    <div className="relative pt-[32vh] md:pt-[36vh] pb-6 px-8 md:px-14 w-full flex-shrink-0">
                        <div className="max-w-7xl mx-auto w-full">
                            <h2 id="content-details-title" className="text-4xl md:text-6xl font-black mb-4 drop-shadow-2xl text-white">{content.title}</h2>

                            {/* Desktop Server & Stream Availability Badge */}
                            <div className="flex items-center gap-2 mb-6">
                                <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-2 shadow-md">
                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                    High-Speed Streaming Server Nxsha
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-4">
                                {isPlayable ? (
                                    <button
                                        data-tv-autofocus="true"
                                        onClick={() => { onPlay(content, 'movie'); }}
                                        className="bg-white text-black px-8 py-3.5 rounded-xl font-bold text-lg flex items-center gap-2 hover:bg-gray-200 transition-all hover:scale-105 active:scale-95 shadow-2xl"
                                    >
                                        <Play size={24} fill="black" /> Play {content.type === 'tv' ? 'Series' : 'Now'}
                                    </button>
                                ) : (
                                    // Only show Coming Soon if truly coming soon, otherwise Not Available
                                    <button
                                        className="bg-white/20 text-white/50 px-8 py-3.5 rounded-xl font-bold text-lg flex items-center gap-2 cursor-not-allowed"
                                    >
                                        {content.comingSoon ? 'Coming Soon' : 'Not Available'}
                                    </button>
                                )}

                                {content.youtubeId && (
                                    <button
                                        data-tv-autofocus={!isPlayable ? 'true' : undefined}
                                        onClick={() => { onPlay(content, 'trailer'); }}
                                        className={`px-8 py-3.5 rounded-xl font-bold text-lg flex items-center gap-2 transition-all hover:scale-105 active:scale-95 shadow-xl ${!(isPlayable && isSingleVideoType) ? 'bg-white text-black hover:bg-gray-200' : 'bg-gray-600/60 hover:bg-gray-600 text-white backdrop-blur-md'}`}
                                    >
                                        <Play size={24} fill={(isPlayable && isSingleVideoType) ? "white" : "black"} /> {(isPlayable && isSingleVideoType) ? 'Trailer' : 'Play Trailer'}
                                    </button>
                                )}

                                {!isTv && (
                                    <>
                                        <button
                                            onClick={() => {
                                                const cid = content.tmdbId || (typeof content.id === 'string' ? content.id.replace(/^(tmdb_|imdb_)/, '') : content.id);
                                                const posterUrl = content.poster_path || content.poster_path_mobile || '';
                                                const theatreTitle = (content.title && content.title !== 'undefined' && content.title !== 'null') ? `&title=${encodeURIComponent(content.title)}` : '';
                                                navigate(`/theatre?id=${cid}&type=${content.type === 'tv' ? 'tv' : 'movie'}${theatreTitle}&poster=${encodeURIComponent(posterUrl)}`, { state: { content } });
                                            }}
                                            className="bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 text-black px-7 py-3.5 rounded-xl font-extrabold text-lg flex items-center gap-2 hover:opacity-95 transition-all hover:scale-105 active:scale-95 shadow-2xl border border-yellow-200/50 cursor-pointer"
                                            title="Watch on Big Screen in 3D Virtual Cinema"
                                        >
                                            <Armchair size={22} className="text-black" />
                                            <span>3D Theatre</span>
                                        </button>

                                        <button
                                            onClick={() => toggleWatchlist(content.id)}
                                            className="bg-gray-600/40 backdrop-blur-md p-3.5 rounded-full border border-white/20 hover:border-white transition hover:scale-105 active:scale-95 group"
                                            title="My List"
                                        >
                                            {isAdded ? <Check size={24} className="text-green-400" /> : <Plus size={24} />}
                                        </button>
                                        <button
                                            onClick={() => toggleLike(content.id)}
                                            className={`p-3.5 rounded-full border transition hover:scale-105 active:scale-95 ${isLiked ? 'bg-white/20 border-white text-white' : 'bg-gray-600/40 backdrop-blur-md border-white/20 hover:border-white text-white'}`}
                                            title={isLiked ? "Liked" : "Rate"}
                                        >
                                            <ThumbsUp size={24} className={isLiked ? "fill-white text-white" : "text-white"} />
                                        </button>
                                        <button
                                            onClick={handleShareContent}
                                            className="bg-gray-600/40 backdrop-blur-md p-3.5 rounded-full border border-white/20 hover:border-white transition hover:scale-105 active:scale-95"
                                            title="Share"
                                        >
                                            <Share2 size={24} />
                                        </button>
                                    </>
                                )}

                                {isAdmin && (
                                    <button
                                        onClick={async () => {
                                            if (window.confirm(`Admin: Remove "${content.title}" from platform?\n\nThis will immediately remove this content and its images from Recently Added by Users and the catalog.`)) {
                                                try {
                                                    await deleteContent(content.id);
                                                    handleClose();
                                                } catch (err: any) {
                                                    alert(`Delete failed: ${err.message || err}`);
                                                }
                                            }
                                        }}
                                        className="bg-red-600/20 hover:bg-red-600 border border-red-500/40 hover:border-red-500 text-red-400 hover:text-white px-5 py-3 rounded-full font-bold text-sm flex items-center gap-2 transition ml-auto active:scale-95 shadow-lg"
                                        title="Admin: Remove content from platform"
                                    >
                                        <Trash2 size={20} /> Remove (Admin)
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Content Section: Overview, Metadata, Songs, Recommendations */}
                    <div className="px-8 md:px-14 pb-16 flex-1 w-full max-w-7xl mx-auto">
                        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-14">
                            <div className="space-y-6">
                                <div className="flex flex-wrap items-center gap-3 text-lg font-medium">
                                    {content.vote_average ? (
                                        <span className="text-amber-400 font-bold flex items-center gap-1">★ {content.vote_average.toFixed(1)}</span>
                                    ) : null}
                                    <span className="text-gray-400">{content.release_date?.split('-')[0]}</span>
                                    {content.rating && <span className="border border-gray-600 px-2 py-0.5 rounded text-xs">{content.rating}</span>}
                                    {(content.type?.toLowerCase() === 'tv' || (content.seasons && content.seasons.length > 0)) ? (
                                        <span className="text-gray-400">{content.seasons?.length || 1} Season{(content.seasons?.length || 1) !== 1 ? 's' : ''}</span>
                                    ) : (
                                        content.duration && content.duration !== '0m' && <span className="text-gray-400">{content.duration}</span>
                                    )}
                                    <span className="border border-white/30 px-1.5 rounded text-xs font-black tracking-tighter">{content.resolution || 'HD'}</span>
                                </div>
                                <div className="space-y-2">
                                    <p className={`text-xl leading-relaxed text-gray-200 ${!isOverviewExpanded ? 'line-clamp-3' : ''}`}>
                                        {content.overview}
                                    </p>
                                    {content.overview && content.overview.length > 250 && (
                                        <button
                                            onClick={() => setIsOverviewExpanded(!isOverviewExpanded)}
                                            className="text-brand-red font-bold hover:underline"
                                        >
                                            {isOverviewExpanded ? 'Show Less' : 'Read More'}
                                        </button>
                                    )}
                                </div>

                                {/* Songs Tab (Desktop) */}
                                <div className="mt-8 pt-8 border-t border-white/10">
                                    <SongsSection movieName={content.title} contentType={content.type} />
                                </div>



                            </div>
                            <div className="space-y-4 text-sm">
                                {content.director && (
                                    <div><span className="text-gray-500">Director: </span><span className="text-white">{content.director}</span></div>
                                )}
                                {content.creators && content.creators.length > 0 && (
                                    <div><span className="text-gray-500">Creators: </span><span className="text-white">{content.creators.join(', ')}</span></div>
                                )}
                                {content.cast && content.cast.length > 0 && (
                                    <div><span className="text-gray-500">Cast: </span><span className="text-gray-300">{content.cast.join(', ')}</span></div>
                                )}
                                <div><span className="text-gray-500">Genres: </span><span className="text-gray-300">{content.genres?.join(', ')}</span></div>
                            </div>
                        </div>

                        {/* Related Content */}
                        {relatedContent.length > 0 && (
                            <div className="mt-12 pt-8 border-t border-white/10">
                                <ContentRail
                                    title="More Like This"
                                    items={relatedContent}
                                    onDetails={(item) => {
                                        if (onDetails) onDetails(item);
                                        mobileScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                                        desktopScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                                    }}
                                />
                            </div>
                        )}
                    </div>
                </div>

            </div>
        </div>
    );
};

export default ContentDetails;