import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useStore } from './context/StoreContext';
import { logUserActivity } from './utils/activityLogger';
import TopNav from './components/TopNav';
import AnimeIntro from './components/AnimeIntro';
import HeroBanner from './components/HeroBanner';
import HeroSkeleton from './components/HeroSkeleton';
import ContentRail from './components/ContentRail';
import ContentDetails from './components/ContentDetails';
import VideoPlayer from './components/VideoPlayer';
import ErrorBoundary from './components/ErrorBoundary';
import LoginPage from './components/LoginPage';
import MobileNav from './components/MobileNav';
import Footer from './components/Footer';
import InfoPage from './components/InfoPage';
import MobileScannerPage from './components/MobileScannerPage';
import AppAuthHandoffPage from './components/AppAuthHandoffPage';
import AdblockerGuidePage from './components/AdblockerGuidePage';
import SoundEnhancementsPage from './components/SoundEnhancementsPage';
import SupportHubPage from './components/SupportHubPage';
import DevicesGuidePage from './components/DevicesGuidePage';
import ContactDeskPage from './components/ContactDeskPage';
import CommunityHelpChatPage from './components/CommunityHelpChatPage';
import TheatreHelpPage from './components/TheatreHelpPage';

import AccountSettings from './components/AccountSettings';
import AdminLayout from './components/admin/AdminLayout';
import { TheatreView, TheatreFAB } from './components/theatre';
import UnlockContentModal from './components/UnlockContentModal';
import SearchPage from './components/SearchPage';
import ExclusiveContentPage from './components/ExclusiveContentPage';
import CategoriesPage from './components/CategoriesPage';
import ScrollToTop from './components/ScrollToTop';

import FontLoader from './components/FontLoader';
import Loader from './components/Loader';
import { buildEmbedUrl, buildServerEmbedUrl, parseEmbedContentType, extractDriveId, hasDriveSource, isExternalEmbedUrl, isDirectVideoUrl, isVegaPlayUrl, getBaseContentServer, StreamServerKey } from './utils/embedUrl';
import { getSeriesEpisodeProgress } from './utils/episodeProgress';
import Pagination from './components/Pagination';
import GenrePreferenceModal from './components/GenrePreferenceModal';
import PickForTonightSection from './components/pickForTonight/PickForTonightSection';
import { deduplicateContentList, isContentSeen, markContentSeen } from './utils/contentDedup';
import { PaginatedMediaGrid } from './components/PaginatedMediaGrid';
import {
    getPersonalizedRecommendations,
    getBecauseYouWatchedSection,
    getTopPicksForGenre,
    normalizeGenre,
    isIndianOrMarvelContent,
    isIndianContent,
    isHindiContent
} from './services/recommendationService';
import {
    fetchTMDBDetails,
    findByIMDbId,
    tmdbPosterUrl,
    tmdbBackdropUrl,
    mapTMDBGenres,
    extractTMDBTrailer,
    fetchCuratedHeroContent,
    fetchTMDBTrailer,
    INDIAN_LANGUAGES,
    searchTMDBMulti
} from './services/tmdbService';
import { FALLBACK_CATALOG } from './services/fallbackCatalog';
import { saveContentTitle, setWebpageTitle, setTheatreTitle, resolveContentTitleInstant } from './utils/titleManager';
import { isTvDevice } from './utils/tvMode';
import { initTvSpatialNavigation } from './utils/tvSpatialNav';
import { SlidersHorizontal, Loader2 } from 'lucide-react';
import { Content, ContinueWatchingItem, Section } from './types';
import { StoreProvider, PERMANENT_ADMINS } from './context/StoreContext';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, Link } from 'react-router-dom';

const MainLayout = () => {
    const { content, rawContent, currentUser, currentProfile, isLoading, isAuthenticated, sections, pages, settings, incrementViews, addToWatchHistory, removeFromContinueWatching, fetchContentById, hibernateCatalogToRom, restoreCatalogFromRom, isQuotaExceeded } = useStore();
    const location = useLocation();
    const navigate = useNavigate();
    const isTv = isTvDevice();

    useEffect(() => {
        return initTvSpatialNavigation();
    }, [isTv, location.search]);

    // Preserve previous tab and URL when entering modal routes (/browse/ or /watch/)
    const lastActiveTabRef = useRef<string>('home');
    const lastNonModalUrlRef = useRef<string>('/');

    // Derived activeTab from URL (root '/' is the main website link for 'home')
    const path = location.pathname.substring(1);
    const isModalRoute = path.startsWith('browse/') || path.startsWith('watch/');

    let currentTab = (path && path !== 'home') ? decodeURIComponent(path.split('/')[0]) : 'home';
    if (currentTab === 'category') currentTab = 'categories';
    if (currentTab === 'theater') currentTab = 'theatre';

    if (!isModalRoute) {
        lastActiveTabRef.current = currentTab;
        lastNonModalUrlRef.current = location.pathname + location.search;
    }

    const stateFromTab = (location.state as any)?.fromTab;
    const stateFrom = (location.state as any)?.from;

    let extractedFromTab: string | undefined;
    if (stateFrom) {
        const cleanFrom = stateFrom.replace(/^\//, '').split('?')[0].split('/')[0];
        extractedFromTab = (cleanFrom && cleanFrom !== 'home') ? decodeURIComponent(cleanFrom) : 'home';
        if (extractedFromTab === 'category') extractedFromTab = 'categories';
    }

    // Active tab stays on the underlying screen when viewing content or playing video
    const activeTab = isModalRoute
        ? (stateFromTab || extractedFromTab || lastActiveTabRef.current || 'home')
        : currentTab;

    const [viewingContent, setViewingContent] = useState<Content | null>(null);
    const [playingContent, setPlayingContent] = useState<Content | null>(null);
    const viewingContentRef = useRef<Content | null>(null);
    viewingContentRef.current = viewingContent;
    const playingContentRef = useRef<Content | null>(null);
    playingContentRef.current = playingContent;
    const [isResolvingModalContent, setIsResolvingModalContent] = useState<boolean>(false);
    const [showUnlockModal, setShowUnlockModal] = useState(false);
    const [showGenreModal, setShowGenreModal] = useState(false);

    // Stable refs to prevent unmounting or aborting deep link fetches on auth state updates
    const rawContentRef = useRef(rawContent);
    rawContentRef.current = rawContent;
    const contentRef = useRef(content);
    contentRef.current = content;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const currentProfileRef = useRef(currentProfile);
    currentProfileRef.current = currentProfile;
    const isAuthenticatedRef = useRef(isAuthenticated);
    isAuthenticatedRef.current = isAuthenticated;
    const fetchContentByIdRef = useRef(fetchContentById);
    fetchContentByIdRef.current = fetchContentById;

    const activeContentIdRef = useRef<string | null>(null);

    // --- Anime Intro State ---
    const [showAnimeIntro, setShowAnimeIntro] = useState(false);
    const [animeIntroMode, setAnimeIntroMode] = useState<'enter' | 'exit'>('enter');
    const prevTabRef = useRef(activeTab);

    useEffect(() => {
        const prev = prevTabRef.current;

        if (activeTab === 'anime') {
            // Entering Anime
            setAnimeIntroMode('enter');
            setShowAnimeIntro(true);
        } else if (prev === 'anime' && activeTab !== 'anime') {
            // Exiting Anime
            setAnimeIntroMode('exit');
            setShowAnimeIntro(true);
        } else {
            setShowAnimeIntro(false);
        }

        prevTabRef.current = activeTab;
    }, [activeTab]);
    const [animeCategory, setAnimeCategory] = useState('All'); // State for Anime Filter

    useEffect(() => {
        if (currentUser) {
            logUserActivity(currentUser.uid, currentUser.email, 'page_view', { path: location.pathname }, currentUser.isGuest);
        }
    }, [location.pathname, currentUser]);

    // Lock document scroll when watching video to eliminate browser sidebar scrollbar
    useEffect(() => {
        const isWatchRoute = location.pathname.startsWith('/watch/');
        if (playingContent && isWatchRoute) {
            document.body.classList.add('video-player-active');
            document.documentElement.classList.add('video-player-active');
            document.body.style.overflow = 'hidden';
            document.documentElement.style.overflow = 'hidden';
        } else {
            document.body.classList.remove('video-player-active');
            document.documentElement.classList.remove('video-player-active');
            document.body.style.overflow = '';
            document.documentElement.style.overflow = '';
        }

        return () => {
            if (!playingContent || !location.pathname.startsWith('/watch/')) {
                document.body.classList.remove('video-player-active');
                document.documentElement.classList.remove('video-player-active');
                document.body.style.overflow = '';
                document.documentElement.style.overflow = '';
            }
        };
    }, [!!playingContent, location.pathname]);

    // Keep document title synced automatically and instantly with active content or current page
    useEffect(() => {
        const isBrowseRoute = location.pathname.startsWith('/browse/');
        const isWatchRoute = location.pathname.startsWith('/watch/');
        const isTheatreRoute = location.pathname.startsWith('/theatre') || location.pathname.startsWith('/theater') || activeTab === 'theatre' || activeTab === 'theater';

        if (isTheatreRoute) {
            const theatreContentTitle =
                (location.state as any)?.content?.title ||
                (location.state as any)?.item?.title ||
                resolveContentTitleInstant(location.pathname, location.search, location.state, rawContent || content) ||
                viewingContent?.title ||
                playingContent?.title;

            setTheatreTitle(theatreContentTitle);
            return;
        }

        if (isBrowseRoute || isWatchRoute) {
            // 1. Direct active state in memory
            const activeTitle = (isBrowseRoute ? viewingContent?.title : playingContent?.title);
            if (activeTitle) {
                setWebpageTitle(activeTitle);
                return;
            }

            // 2. Immediately resolve from URL search (?title=), location state, memory cache, or fallback catalog
            const instantTitle = resolveContentTitleInstant(location.pathname, location.search, location.state, rawContent || content);
            if (instantTitle) {
                setWebpageTitle(instantTitle);
                return;
            }
        } else {
            const tabTitles: Record<string, string> = {
                home: 'My Donkey | Watch Free Movies, TV Shows & Anime in HD',
                movies: 'Movies — Stream HD & 4K Movies | My Donkey',
                tv: 'TV Shows & Web Series | My Donkey',
                anime: 'Anime — Watch Trending & Classic Anime | My Donkey',
                exclusive: 'Exclusive Content | My Donkey',
                categories: 'Browse All Movies & TV Series Categories | My Donkey',
                mylist: 'My List | My Donkey',
                search: 'Search Movies & Shows | My Donkey',
                theatre: '3D - Virtual Cinema  | MyDonkey',
                theater: '3D - Virtual Cinema  | MyDonkey',
            };
            document.title = tabTitles[activeTab] || 'My Donkey | Watch Free Movies, TV Shows & Anime in HD';
        }
    }, [viewingContent?.title, playingContent?.title, location.pathname, location.search, location.state, activeTab, rawContent, content]);

    // Deep Link Handler (e.g. /browse/content_123 or /watch/content_123)
    useEffect(() => {
        let isCancelled = false;
        const currentPath = location.pathname;

        if (currentPath.startsWith('/browse/')) {
            const rawId = currentPath.split('/')[2];
            const contentId = rawId ? decodeURIComponent(rawId).trim() : '';
            activeContentIdRef.current = contentId;
            const rawStateItem = (location.state as any)?.item;
            const stateItem = (rawStateItem?.title && rawStateItem.title !== 'undefined' && rawStateItem.title.trim() !== '') ? rawStateItem : null;

            // Instant title resolution for deep link before any network calls
            const earlyTitle = stateItem?.title || resolveContentTitleInstant(location.pathname, location.search, location.state, rawContentRef.current || contentRef.current);
            if (earlyTitle && earlyTitle !== 'undefined' && earlyTitle !== 'null') {
                setWebpageTitle(earlyTitle);
            }

            if (contentId) {
                // If already viewing this item and it has a valid title, don't restart
                if (viewingContentRef.current?.id === contentId || (viewingContentRef.current?.tmdbId && `tmdb_${viewingContentRef.current.tmdbId}` === contentId)) {
                    if (viewingContentRef.current.title && viewingContentRef.current.title !== 'undefined') {
                        setIsResolvingModalContent(false);
                        return;
                    }
                }

                // 1. Instant Synchronous Search in memory catalogs (strictly requiring valid title)
                const findInMemory = (idToFind: string): Content | undefined => {
                    const pool = [...(rawContentRef.current || []), ...(contentRef.current || []), ...FALLBACK_CATALOG];
                    const cleanTarget = idToFind.toLowerCase();
                    return pool.find(c => {
                        if (!c) return false;
                        // Phantom or corrupt items missing title must NOT be returned
                        if (!c.title || c.title === 'undefined' || c.title === 'null' || c.title.trim() === '') return false;
                        if (c.id && c.id.toLowerCase() === cleanTarget) return true;
                        if (c.tmdbId && (`tmdb_${c.tmdbId}`.toLowerCase() === cleanTarget || String(c.tmdbId) === cleanTarget)) return true;
                        if (c.imdbId && c.imdbId.toLowerCase() === cleanTarget) return true;
                        return false;
                    });
                };

                let item = stateItem || findInMemory(contentId);

                if (item) {
                    setIsResolvingModalContent(false);
                    const hasUnlocked = currentProfileRef.current?.unlockedContent?.includes('global_unlock') || currentProfileRef.current?.unlockedContent?.includes(item.id);
                    if (item.isExclusive && !hasUnlocked) {
                        navigate('/exclusive', { replace: true });
                        return;
                    }
                    if (isCancelled || !window.location.pathname.startsWith('/browse/')) return;
                    setViewingContent(item);
                    if (item.title && item.title !== 'undefined') {
                        setWebpageTitle(item.title);
                        saveContentTitle(item.id, item.title);
                    }
                    return;
                }

                // 2. Asynchronous Resolution
                setIsResolvingModalContent(true);

                const resolveAsync = async () => {
                    let resolved: Content | null = null;
                    const isTmdb = contentId.startsWith('tmdb_') || /^\d+$/.test(contentId);
                    const isImdb = contentId.startsWith('imdb_') || /^tt\d+$/i.test(contentId);

                    // A. TMDB direct numeric lookup
                    if (isTmdb) {
                        const numericId = parseInt(contentId.replace('tmdb_', ''), 10);
                        if (!isNaN(numericId)) {
                            const hintType = (stateItem?.type as 'movie' | 'tv') || (location.search.includes('type=tv') ? 'tv' : undefined);
                            let detail: any = null;
                            let resolvedType: 'movie' | 'tv' = hintType || 'movie';
                            if (hintType === 'tv') {
                                try { detail = await fetchTMDBDetails(numericId, 'tv'); } catch (_) { }
                                if (!detail || !detail.id || (!detail.title && !detail.name)) {
                                    try { detail = await fetchTMDBDetails(numericId, 'movie'); resolvedType = 'movie'; } catch (_) { }
                                }
                            } else {
                                try { detail = await fetchTMDBDetails(numericId, 'movie'); } catch (_) { }
                                if (!detail || !detail.id || (!detail.title && !detail.name)) {
                                    try { detail = await fetchTMDBDetails(numericId, 'tv'); resolvedType = 'tv'; } catch (_) { }
                                }
                            }
                            if (detail && detail.id && (detail.title || detail.name)) {
                                const trailerUrl = extractTMDBTrailer(detail);
                                const imdbId = detail.external_ids?.imdb_id || (detail as any).imdb_id || '';
                                const effectiveType: 'movie' | 'tv' = (detail.name || detail.media_type === 'tv' || resolvedType === 'tv') ? 'tv' : 'movie';
                                const streamId = imdbId || String(detail.id);

                                resolved = {
                                    id: `tmdb_${detail.id}`,
                                    title: detail.title || detail.name || 'Untitled',
                                    type: effectiveType,
                                    imdbId: imdbId || undefined,
                                    genres: mapTMDBGenres(detail.genres?.map((g: any) => g.id) || []),
                                    poster_path: detail.poster_path ? tmdbPosterUrl(detail.poster_path) : '',
                                    backdrop_path: detail.backdrop_path ? tmdbBackdropUrl(detail.backdrop_path) : '',
                                    overview: detail.overview || '',
                                    release_date: detail.release_date || detail.first_air_date || '',
                                    year: (detail.release_date || detail.first_air_date) ? parseInt((detail.release_date || detail.first_air_date)!.split('-')[0]) : new Date().getFullYear(),
                                    rating: detail.vote_average || 0,
                                    vote_average: detail.vote_average || 0,
                                    youtubeId: trailerUrl || '',
                                    videoUrl: buildEmbedUrl(streamId, effectiveType, settingsRef.current),
                                    tmdbId: detail.id,
                                    allowPlayback: true,
                                    isPublished: true,
                                    cast: detail.credits?.cast ? detail.credits.cast.slice(0, 12).map((c: any) => c.name) : undefined,
                                    director: detail.credits?.crew?.find((c: any) => c.job === 'Director')?.name || undefined,
                                    creators: detail.created_by?.map((c: any) => c.name) || undefined,
                                    createdAt: new Date().toISOString()
                                };
                            }
                        }
                    }

                    // B. IMDb ID lookup via TMDB Find API
                    if (!resolved && isImdb) {
                        const cleanImdb = contentId.replace('imdb_', '');
                        try {
                            const detail = await findByIMDbId(cleanImdb);
                            if (detail) {
                                const resolvedType: 'movie' | 'tv' = detail.name ? 'tv' : 'movie';
                                const trailerUrl = extractTMDBTrailer(detail);
                                resolved = {
                                    id: `tmdb_${detail.id}`,
                                    title: detail.title || detail.name || 'Untitled',
                                    type: resolvedType,
                                    imdbId: cleanImdb,
                                    genres: mapTMDBGenres(detail.genres?.map((g: any) => g.id) || []),
                                    poster_path: detail.poster_path ? tmdbPosterUrl(detail.poster_path) : '',
                                    backdrop_path: detail.backdrop_path ? tmdbBackdropUrl(detail.backdrop_path) : '',
                                    overview: detail.overview || '',
                                    release_date: detail.release_date || detail.first_air_date || '',
                                    year: (detail.release_date || detail.first_air_date) ? parseInt((detail.release_date || detail.first_air_date)!.split('-')[0]) : new Date().getFullYear(),
                                    rating: String(detail.vote_average || 0),
                                    vote_average: detail.vote_average || 0,
                                    youtubeId: trailerUrl || '',
                                    videoUrl: buildEmbedUrl(cleanImdb, resolvedType, settingsRef.current),
                                    tmdbId: detail.id,
                                    allowPlayback: true,
                                    isPublished: true,
                                    createdAt: new Date().toISOString()
                                };
                            }
                        } catch (_) { }
                    }

                    // C. Firestore lookup via fetchContentById
                    if (!resolved && fetchContentByIdRef.current) {
                        try {
                            resolved = await fetchContentByIdRef.current(contentId);
                        } catch (_) { }
                    }

                    // D. Fallback search by title if available in URL or cache
                    if (!resolved && earlyTitle) {
                        const titleMatch = findInMemory(earlyTitle) ||
                            (contentRef.current || []).find(c => c.title?.toLowerCase() === earlyTitle.toLowerCase());
                        if (titleMatch) {
                            resolved = titleMatch;
                        } else {
                            try {
                                const searchRes = await searchTMDBMulti(earlyTitle);
                                if (searchRes && searchRes.length > 0) {
                                    const top = searchRes[0];
                                    const full = await fetchTMDBDetails(top.id, top.media_type === 'tv' ? 'tv' : 'movie').catch(() => null);
                                    if (full) {
                                        const trailer = extractTMDBTrailer(full);
                                        const imdb = full.external_ids?.imdb_id || (full as any).imdb_id || '';
                                        const effType: 'movie' | 'tv' = (full.name || full.media_type === 'tv') ? 'tv' : 'movie';
                                        resolved = {
                                            id: `tmdb_${full.id}`,
                                            title: full.title || full.name || earlyTitle,
                                            type: effType,
                                            imdbId: imdb || undefined,
                                            genres: mapTMDBGenres(full.genres?.map((g: any) => g.id) || []),
                                            poster_path: full.poster_path ? tmdbPosterUrl(full.poster_path) : '',
                                            backdrop_path: full.backdrop_path ? tmdbBackdropUrl(full.backdrop_path) : '',
                                            overview: full.overview || '',
                                            release_date: full.release_date || full.first_air_date || '',
                                            rating: String(full.vote_average || 0),
                                            vote_average: full.vote_average || 0,
                                            youtubeId: trailer || '',
                                            videoUrl: buildEmbedUrl(imdb || String(full.id), effType, settingsRef.current),
                                            tmdbId: full.id,
                                            allowPlayback: true,
                                            isPublished: true,
                                            createdAt: new Date().toISOString()
                                        };
                                    }
                                }
                            } catch (_) { }
                        }
                    }

                    if (isCancelled || activeContentIdRef.current !== contentId || !window.location.pathname.startsWith('/browse/')) {
                        return;
                    }

                    if (resolved) {
                        const hasUnlocked = currentProfileRef.current?.unlockedContent?.includes('global_unlock') || currentProfileRef.current?.unlockedContent?.includes(resolved.id);
                        if (resolved.isExclusive && !hasUnlocked) {
                            navigate('/exclusive', { replace: true });
                            return;
                        }
                        setViewingContent(resolved);
                        if (resolved.title) {
                            setWebpageTitle(resolved.title);
                            saveContentTitle(resolved.id, resolved.title);
                            // Clean up browser URL if it contains title=undefined
                            if (window.location.search.includes('title=undefined') || window.location.search.includes('title=null')) {
                                const cleanParams = new URLSearchParams(window.location.search);
                                cleanParams.set('title', resolved.title);
                                navigate(`/browse/${resolved.id}?${cleanParams.toString()}`, { replace: true, state: { item: resolved } });
                            }
                        }
                    } else {
                        console.warn(`Deep link content not found across catalog, TMDB & Firestore: ${contentId}`);
                        const from = (location.state as any)?.from || lastNonModalUrlRef.current;
                        navigate(from || '/', { replace: true });
                    }
                };

                resolveAsync().finally(() => {
                    if (!isCancelled && activeContentIdRef.current === contentId) {
                        setIsResolvingModalContent(false);
                    }
                });
            }
        } else {
            // URL is not browse, clear modal if open
            if (viewingContentRef.current) {
                setViewingContent(null);
            }
            if (!currentPath.startsWith('/watch/')) {
                setIsResolvingModalContent(false);
            }
        }

        if (currentPath.startsWith('/watch/')) {
            const rawWatchId = currentPath.split('/')[2];
            const contentId = rawWatchId ? decodeURIComponent(rawWatchId).trim() : '';
            activeContentIdRef.current = contentId;
            const searchParams = new URLSearchParams(location.search);
            const mode = (searchParams.get('mode') as 'trailer' | 'movie') || 'movie';
            const serverParamRaw = searchParams.get('server');
            const serverParam: StreamServerKey | undefined = (serverParamRaw === 'nxsha' || serverParamRaw === 'vegaplay') ? serverParamRaw : undefined;
            const stateItem = (location.state as any)?.item;

            // Parse season/episode from path: /watch/:id/season/:season/episode/:episode
            const epMatch = currentPath.match(/\/season\/(\d+)\/episode\/(\d+)/i);
            const routeSeason = epMatch ? parseInt(epMatch[1], 10) : undefined;
            const routeEpisode = epMatch ? parseInt(epMatch[2], 10) : undefined;

            // Instant title resolution for watch deep link before any network calls
            const earlyTitle = stateItem?.title || resolveContentTitleInstant(location.pathname, location.search, location.state, rawContentRef.current || contentRef.current);
            if (earlyTitle) {
                setWebpageTitle(earlyTitle);
            }

            if (contentId) {
                // If already playing this ID, mode, same server, and same season/episode, avoid resetting
                const cur = playingContentRef.current;
                const isSameEpisode = !routeSeason || ((cur as any)?.lastSeason === routeSeason && (cur as any)?.lastEpisode === routeEpisode);
                const isSameServer = !serverParam || cur?.selectedServer === serverParam;
                if (cur && (cur.id === contentId || `tmdb_${cur.tmdbId}` === contentId || String(cur.tmdbId) === contentId) && cur.playMode === mode && isSameEpisode && isSameServer) {
                    setIsResolvingModalContent(false);
                    return;
                }

                // 1. Instant check in memory
                const findInMemory = (idToFind: string): Content | undefined => {
                    const pool = [...(rawContentRef.current || []), ...(contentRef.current || []), ...FALLBACK_CATALOG];
                    const cleanTarget = idToFind.toLowerCase();
                    for (const c of pool) {
                        if (!c) continue;
                        if (c.id && c.id.toLowerCase() === cleanTarget) return c;
                        if (c.tmdbId && (`tmdb_${c.tmdbId}`.toLowerCase() === cleanTarget || String(c.tmdbId) === cleanTarget)) return c;
                        if (c.imdbId && c.imdbId.toLowerCase() === cleanTarget) return c;
                        // Check episodes in TV shows
                        if (c.type === 'tv' && c.seasons) {
                            for (const season of c.seasons) {
                                const ep = season.episodes?.find(e => e.id === idToFind);
                                if (ep) {
                                    return {
                                        ...c,
                                        id: ep.id,
                                        title: `${c.title} - ${season.title} | ${ep.title}`,
                                        movieDriveId: ep.driveId,
                                        movieYoutubeId: ep.youtubeId,
                                        videoUrl: ep.videoUrl,
                                        duration: ep.duration
                                    };
                                }
                            }
                        }
                    }
                    return undefined;
                };

                const applyPlayable = (itemToPlay: Content) => {
                    const embedBaseHost = (settingsRef.current?.embedProxyBaseUrl || 'https://proxy.garageband.rocks').replace(/^https?:\/\//, '').replace(/\/+$/, '');
                    const imdbId = itemToPlay.imdbId ||
                        (typeof itemToPlay.id === 'string' && itemToPlay.id.startsWith('imdb_') ? itemToPlay.id.replace('imdb_', '') : null) ||
                        (itemToPlay.videoUrl ? itemToPlay.videoUrl.match(/(tt\d+)/i)?.[1] : null) ||
                        (typeof itemToPlay.id === 'string' && /^tt\d+$/i.test(itemToPlay.id.trim()) ? itemToPlay.id.trim() : null);
                    const tmdbNumId = itemToPlay.tmdbId || (typeof itemToPlay.id === 'string' && itemToPlay.id.startsWith('tmdb_') ? itemToPlay.id.replace('tmdb_', '') : null);
                    const itemDriveId = extractDriveId(itemToPlay.movieDriveId || itemToPlay.videoUrl || (itemToPlay as any).driveId || '');
                    const itemHasDrive = Boolean(itemDriveId);
                    const hasDirectVideo = isDirectVideoUrl(itemToPlay.videoUrl) || (!!itemToPlay.videoUrl && !isExternalEmbedUrl(itemToPlay.videoUrl, embedBaseHost) && !isVegaPlayUrl(itemToPlay.videoUrl));
                    const isEmbed = !itemHasDrive && !hasDirectVideo && ((itemToPlay.videoUrl && (itemToPlay.videoUrl.includes('proxy.garageband.rocks') || (embedBaseHost && itemToPlay.videoUrl.includes(embedBaseHost)) || itemToPlay.videoUrl.includes('/embed/') || isVegaPlayUrl(itemToPlay.videoUrl))) || !!imdbId || !!tmdbNumId);
                    const effectiveStreamId = tmdbNumId || imdbId;
                    const chosenServer: StreamServerKey = serverParam ||
                        (itemToPlay.selectedServer === 'nxsha' || itemToPlay.selectedServer === 'vegaplay' ? itemToPlay.selectedServer : undefined) ||
                        (itemToPlay.videoUrl && isVegaPlayUrl(itemToPlay.videoUrl) ? 'vegaplay' : undefined) ||
                        getBaseContentServer(settingsRef.current);

                    let playableItem = { ...itemToPlay, selectedServer: chosenServer };
                    if (routeSeason !== undefined && routeEpisode !== undefined) {
                        (playableItem as any).lastSeason = routeSeason;
                        (playableItem as any).lastEpisode = routeEpisode;
                    }
                    if (itemHasDrive) {
                        playableItem.movieDriveId = itemDriveId;
                        if (isExternalEmbedUrl(playableItem.videoUrl, embedBaseHost)) {
                            playableItem.videoUrl = '';
                        }
                    } else if (hasDirectVideo) {
                        playableItem.videoUrl = itemToPlay.videoUrl;
                    } else if (isEmbed && (effectiveStreamId || itemToPlay.videoUrl)) {
                        if (itemToPlay.isManual) {
                            // Suppress automated external embed for 100% manual content
                            if (itemToPlay.videoUrl && !isExternalEmbedUrl(itemToPlay.videoUrl, embedBaseHost)) {
                                playableItem.videoUrl = itemToPlay.videoUrl;
                            }
                        } else if (itemToPlay.videoUrl && isVegaPlayUrl(itemToPlay.videoUrl) && chosenServer === 'vegaplay') {
                            playableItem.videoUrl = itemToPlay.videoUrl;
                        } else {
                            const existingType = itemToPlay.videoUrl ? parseEmbedContentType(itemToPlay.videoUrl) : null;
                            const resolvedType = (existingType === 'tv' || itemToPlay.type === 'tv' || routeSeason !== undefined) ? 'tv' : 'movie';
                            const serverId = chosenServer === 'vegaplay' ? (imdbId || '') : (effectiveStreamId || '');
                            const streamUrl = serverId
                                ? buildServerEmbedUrl(serverId, resolvedType, chosenServer, {
                                    season: routeSeason,
                                    episode: routeEpisode,
                                    imdbId: imdbId || undefined,
                                    settings: settingsRef.current
                                })
                                : itemToPlay.videoUrl;
                            if (streamUrl) {
                                playableItem.videoUrl = streamUrl;
                            }
                        }
                    }

                    if (mode === 'movie' && !isAuthenticatedRef.current && settingsRef.current?.guestAccessEnabled === false) {
                        navigate('/login');
                        return;
                    }

                    const hasUnlockedMovie = currentProfileRef.current?.unlockedContent?.includes('global_unlock') || currentProfileRef.current?.unlockedContent?.includes(playableItem.id);
                    if (mode === 'movie' && playableItem.isExclusive && !hasUnlockedMovie) {
                        navigate('/exclusive', { replace: true });
                        return;
                    }

                    if (isCancelled || !window.location.pathname.startsWith('/watch/')) return;
                    setPlayingContent({ ...playableItem, playMode: mode });
                    if (playableItem.title) {
                        setWebpageTitle(playableItem.title);
                        saveContentTitle(playableItem.id, playableItem.title);
                    }
                    if (mode === 'movie') {
                        incrementViews(playableItem.id).catch(() => { });
                    }
                };

                let item = stateItem || findInMemory(contentId);
                if (item) {
                    setIsResolvingModalContent(false);
                    applyPlayable(item);
                    return;
                }

                // 2. Asynchronous Watch Resolution
                setIsResolvingModalContent(true);

                const resolveWatchAsync = async () => {
                    let resolved: Content | null = null;
                    const isImdb = /^tt\d+$/i.test(contentId) || contentId.startsWith('imdb_');
                    const isTmdb = contentId.startsWith('tmdb_') || /^\d+$/.test(contentId);

                    if (isImdb) {
                        const cleanImdb = contentId.replace('imdb_', '');
                        try {
                            const detail = await findByIMDbId(cleanImdb);
                            if (detail) {
                                const resolvedType: 'movie' | 'tv' = detail.name ? 'tv' : 'movie';
                                const trailerUrl = extractTMDBTrailer(detail);
                                resolved = {
                                    id: `tmdb_${detail.id}`,
                                    title: detail.title || detail.name || 'Untitled',
                                    type: resolvedType,
                                    imdbId: cleanImdb,
                                    genres: mapTMDBGenres(detail.genres?.map((g: any) => g.id) || []),
                                    poster_path: detail.poster_path ? tmdbPosterUrl(detail.poster_path) : '',
                                    backdrop_path: detail.backdrop_path ? tmdbBackdropUrl(detail.backdrop_path) : '',
                                    overview: detail.overview || '',
                                    release_date: detail.release_date || detail.first_air_date || '',
                                    year: (detail.release_date || detail.first_air_date) ? parseInt((detail.release_date || detail.first_air_date)!.split('-')[0]) : new Date().getFullYear(),
                                    rating: String(detail.vote_average || 0),
                                    vote_average: detail.vote_average || 0,
                                    youtubeId: trailerUrl || '',
                                    videoUrl: buildEmbedUrl(cleanImdb, resolvedType, settingsRef.current),
                                    tmdbId: detail.id,
                                    allowPlayback: true,
                                    isPublished: true,
                                    createdAt: new Date().toISOString()
                                };
                            }
                        } catch (_) { }
                    } else if (isTmdb) {
                        const rawTmdbId = parseInt(contentId.replace('tmdb_', ''), 10);
                        if (!isNaN(rawTmdbId)) {
                            let detail: any = null;
                            const preferTv = routeSeason !== undefined || location.search.includes('type=tv') || stateItem?.type === 'tv';
                            let resolvedType: 'movie' | 'tv' = preferTv ? 'tv' : 'movie';
                            try {
                                detail = await fetchTMDBDetails(rawTmdbId, resolvedType);
                            } catch (_) { }
                            if (!detail || !detail.id || (!detail.title && !detail.name)) {
                                const fallbackType: 'movie' | 'tv' = resolvedType === 'tv' ? 'movie' : 'tv';
                                try {
                                    detail = await fetchTMDBDetails(rawTmdbId, fallbackType);
                                    if (detail && detail.id) resolvedType = fallbackType;
                                } catch (_) { }
                            }
                            if (detail) {
                                const imdbId = detail.external_ids?.imdb_id || (detail as any).imdb_id || '';
                                resolvedType = (detail.name || detail.media_type === 'tv' || resolvedType === 'tv') ? 'tv' : 'movie';
                                const trailerUrl = extractTMDBTrailer(detail);
                                const streamId = imdbId || String(rawTmdbId);
                                resolved = {
                                    id: `tmdb_${detail.id}`,
                                    title: detail.title || detail.name || 'Untitled',
                                    type: resolvedType,
                                    imdbId: imdbId || undefined,
                                    genres: mapTMDBGenres(detail.genres?.map((g: any) => g.id) || []),
                                    poster_path: detail.poster_path ? tmdbPosterUrl(detail.poster_path) : '',
                                    backdrop_path: detail.backdrop_path ? tmdbBackdropUrl(detail.backdrop_path) : '',
                                    overview: detail.overview || '',
                                    release_date: detail.release_date || detail.first_air_date || '',
                                    year: (detail.release_date || detail.first_air_date) ? parseInt((detail.release_date || detail.first_air_date)!.split('-')[0]) : new Date().getFullYear(),
                                    rating: detail.vote_average || 0,
                                    vote_average: detail.vote_average || 0,
                                    youtubeId: trailerUrl || '',
                                    videoUrl: buildEmbedUrl(streamId, resolvedType, settingsRef.current),
                                    tmdbId: detail.id,
                                    allowPlayback: true,
                                    isPublished: true,
                                    createdAt: new Date().toISOString()
                                };
                            }
                        }
                    }

                    if (!resolved && fetchContentByIdRef.current) {
                        try {
                            resolved = await fetchContentByIdRef.current(contentId);
                        } catch (_) { }
                    }

                    if (isCancelled || activeContentIdRef.current !== contentId || !window.location.pathname.startsWith('/watch/')) {
                        return;
                    }

                    if (resolved) {
                        applyPlayable(resolved);
                    } else {
                        console.warn(`Watch deep link content not found: ${contentId}`);
                        if (playingContentRef.current?.id === contentId || !!playingContentRef.current || stateItem) return;
                        const from = (location.state as any)?.from || lastNonModalUrlRef.current;
                        navigate(from || '/', { replace: true });
                    }
                };

                resolveWatchAsync().finally(() => {
                    if (!isCancelled && activeContentIdRef.current === contentId) {
                        setIsResolvingModalContent(false);
                    }
                });
            }
        } else {
            if (playingContentRef.current) {
                setPlayingContent(null);
            }
            if (!currentPath.startsWith('/browse/')) {
                setIsResolvingModalContent(false);
            }
        }

        return () => {
            isCancelled = true;
        };
    }, [location.pathname, location.search]);

    // Synchronously clean up player and modals when navigating away from their routes or on browser back/forward
    useEffect(() => {
        const handleRouteExit = () => {
            if (!location.pathname.startsWith('/watch/')) {
                setPlayingContent(null);
                if (document.fullscreenElement && document.exitFullscreen) {
                    document.exitFullscreen().catch(() => { });
                }
                document.body.classList.remove('video-player-active');
                document.documentElement.classList.remove('video-player-active');
                document.body.style.overflow = '';
                document.documentElement.style.overflow = '';
            }
            if (!location.pathname.startsWith('/browse/')) {
                setViewingContent(null);
            }
        };

        window.addEventListener('popstate', handleRouteExit);
        handleRouteExit();

        return () => {
            window.removeEventListener('popstate', handleRouteExit);
        };
    }, [location.pathname]);

    // Ensure URL is explicitly /watch/:id whenever content is playing (never stays on localhost:3000)
    useEffect(() => {
        if (playingContent && location.pathname.startsWith('/watch/')) {
            const targetWatchPath = `/watch/${playingContent.id}`;
            if (!location.pathname.startsWith(targetWatchPath)) {
                const existingParams = new URLSearchParams(location.search);
                existingParams.set('mode', playingContent.playMode || 'movie');
                if (playingContent.title && playingContent.title !== 'undefined' && playingContent.title !== 'null') {
                    existingParams.set('title', playingContent.title.trim());
                }
                if (playingContent.selectedServer && playingContent.playMode !== 'trailer') {
                    existingParams.set('server', playingContent.selectedServer);
                }
                navigate(`${targetWatchPath}?${existingParams.toString()}`, {
                    replace: true,
                    state: {
                        item: playingContent,
                        from: lastNonModalUrlRef.current,
                        fromTab: lastActiveTabRef.current
                    }
                });
            }
        }
    }, [playingContent?.id, playingContent?.playMode, location.pathname, location.search, navigate]);

    // Redirect legacy /home and /features to main website link /
    useEffect(() => {
        if (location.pathname === '/home' || location.pathname === '/features') {
            navigate('/', { replace: true });
        }
    }, [location.pathname, navigate]);

    // Synchronize dynamic canonical URL tag on client-side route navigation
    useEffect(() => {
        try {
            const cleanPath = location.pathname.replace(/\/+$/, '') || '/';
            const canonicalUrl = `https://www.mydonkey.in${cleanPath === '/' ? '/' : cleanPath}`;
            let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
            if (!link) {
                link = document.createElement('link');
                link.rel = 'canonical';
                document.head.appendChild(link);
            }
            link.href = canonicalUrl;
        } catch (e) {
            // Ignore error in non-browser context
        }
    }, [location.pathname]);

    // Load YouTube API
    useEffect(() => {
        if (!document.getElementById('youtube-iframe-api')) {
            const tag = document.createElement('script');
            tag.id = 'youtube-iframe-api';
            tag.src = "https://www.youtube.com/iframe_api";
            const firstScriptTag = document.getElementsByTagName('script')[0];
            firstScriptTag.parentNode?.insertBefore(tag, firstScriptTag);
        }
    }, []);

    // Derived Content Lists
    const { originals, trending, movies, tvShows, userAddedContent } = useMemo(() => {
        if (!content) return { originals: [], trending: [], movies: [], tvShows: [], userAddedContent: [] };

        // Trending logic
        const trendingContent = content.filter(c => c.featured || (c.vote_average && c.vote_average > 7.5));

        // Content added by users (has addedBy field)
        const addedByUsers = content.filter(c => c.addedBy !== undefined);

        return {
            originals: content.filter(c => c.isOriginal),
            trending: trendingContent,
            movies: content.filter(c => c.type === 'movie'),
            tvShows: content.filter(c => c.type === 'tv'),
            userAddedContent: addedByUsers.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 15)
        };
    }, [content]);

    // Reactive browser cache watcher for watch history updates
    const [watchHistoryVer, setWatchHistoryVer] = useState(0);
    useEffect(() => {
        const handleWatchUpdated = () => {
            setWatchHistoryVer(v => v + 1);
        };
        window.addEventListener('mydonkey_watch_updated', handleWatchUpdated);
        window.addEventListener('storage', handleWatchUpdated);
        return () => {
            window.removeEventListener('mydonkey_watch_updated', handleWatchUpdated);
            window.removeEventListener('storage', handleWatchUpdated);
        };
    }, []);

    // Continue Watching Items (Strictly Browser Cache - sorted so last watched show is always in first place)
    const continueWatchingItems = useMemo(() => {
        const rawHistory: any[] = [];

        // 1. Ingest from browser cache (localStorage)
        try {
            const raw = localStorage.getItem('my_donkey_watch_history');
            if (raw) {
                const localList = JSON.parse(raw);
                if (Array.isArray(localList)) {
                    rawHistory.push(...localList);
                }
            }
        } catch (e) { }

        // 2. Supplement and merge with in-memory currentUser state
        if (currentUser?.continueWatching && Array.isArray(currentUser.continueWatching)) {
            rawHistory.push(...currentUser.continueWatching);
        }

        // 3. Deduplicate entries by canonical entity (title, tmdbId, imdbId, movieId)
        const historyMap = new Map<string, { 
            movieId: string; 
            progress: number; 
            lastWatchedAt: number; 
            stoppedAt?: number; 
            duration?: number;
            cachedContent?: any;
        }>();

        for (const item of rawHistory) {
            if (!item) continue;
            const movieId = item.movieId || item.id;
            if (!movieId) continue;

            const c = item.content || content.find(x => 
                x.id === movieId || 
                (x.imdbId && x.imdbId === movieId) ||
                (x.tmdbId && `tmdb_${x.tmdbId}` === movieId) ||
                (x.tmdbId && String(x.tmdbId) === movieId)
            );
            const cleanTitle = (c?.title || item.title || '').trim().toLowerCase();
            const tmdbId = c?.tmdbId || item.tmdbId ? String(c?.tmdbId || item.tmdbId) : '';
            const imdbId = (c?.imdbId || item.imdbId || '').trim().toLowerCase();

            // Canonical key groups any variation of ID or title into the exact same entry
            const canonicalKey = cleanTitle 
                ? `title_${cleanTitle}` 
                : (tmdbId ? `tmdb_${tmdbId}` : (imdbId ? `imdb_${imdbId}` : `id_${String(movieId).toLowerCase().replace(/^tmdb_/, '')}`));

            const timestamp = item.lastWatchedAt ? new Date(item.lastWatchedAt).getTime() : 0;
            const existing = historyMap.get(canonicalKey);

            if (!existing || timestamp >= existing.lastWatchedAt) {
                historyMap.set(canonicalKey, {
                    movieId: movieId,
                    progress: item.progress || 15,
                    lastWatchedAt: Math.max(timestamp, existing?.lastWatchedAt || 0),
                    stoppedAt: item.stoppedAt ?? existing?.stoppedAt,
                    duration: item.duration ?? existing?.duration,
                    cachedContent: c || existing?.cachedContent || null
                });
            }
        }

        // 4. Sort entries strictly by lastWatchedAt DESCENDING, capped to max 10
        const sortedHistory = Array.from(historyMap.values())
            .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt)
            .slice(0, 10);

        // 5. Map to Content objects with strict deduplication & title-consistency healing
        const items: (Content & { progress?: number })[] = [];
        const seenTitles = new Set<string>();
        const seenIds = new Set<string>();
        const normTitle = (t?: string) => (t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const catalogLookupPool = [...content, ...FALLBACK_CATALOG];

        for (const h of sortedHistory) {
            const cachedTitleNorm = normTitle(h.cachedContent?.title);
            const idMatch = catalogLookupPool.find(x =>
                x.id === h.movieId ||
                (x.imdbId && x.imdbId === h.movieId) ||
                (x.tmdbId && `tmdb_${x.tmdbId}` === h.movieId) ||
                (x.tmdbId && String(x.tmdbId) === h.movieId)
            );
            const titleMatch = cachedTitleNorm
                ? catalogLookupPool.find(x => normTitle(x.title) === cachedTitleNorm)
                : undefined;

            // Prefer authoritative catalog match whose title aligns with cached history (heals old mismatched ID/poster caches)
            let c: Content | undefined;
            if (titleMatch) {
                c = {
                    ...(h.cachedContent || {}),
                    ...titleMatch,
                    poster_path: titleMatch.poster_path || h.cachedContent?.poster_path || '',
                    backdrop_path: titleMatch.backdrop_path || h.cachedContent?.backdrop_path || '',
                };
            } else if (idMatch && (!cachedTitleNorm || normTitle(idMatch.title) === cachedTitleNorm)) {
                c = idMatch;
            } else if (h.cachedContent) {
                c = h.cachedContent;
            }
            if (!c) continue;

            // Filter out items without valid artwork or with unresolved raw ID titles (fixes Issue 6)
            const hasValidArtwork = Boolean(c.poster_path || c.backdrop_path || (c as any).posterUrl || (c as any).thumbnailUrl || (c as any).bannerUrl);
            const isPlaceholderTitle = !c.title || c.title === h.movieId || /^tmdb_\d+$/i.test(c.title) || /^imdb_/i.test(c.title);
            if (!hasValidArtwork || isPlaceholderTitle) {
                continue;
            }

            const titleKey = (c.title || '').trim().toLowerCase();
            const idKey = (c.id || '').toLowerCase();
            const tmdbKey = c.tmdbId ? `tmdb_${c.tmdbId}` : '';
            const imdbKey = c.imdbId ? `imdb_${c.imdbId.toLowerCase()}` : '';

            if (titleKey && seenTitles.has(titleKey)) continue;
            if (idKey && seenIds.has(idKey)) continue;
            if (tmdbKey && seenIds.has(tmdbKey)) continue;
            if (imdbKey && seenIds.has(imdbKey)) continue;

            if (titleKey) seenTitles.add(titleKey);
            if (idKey) seenIds.add(idKey);
            if (tmdbKey) seenIds.add(tmdbKey);
            if (imdbKey) seenIds.add(imdbKey);

            const epProg = (c.type === 'tv' || (c as any).media_type === 'tv' || (c.seasons && c.seasons.length > 0))
                ? getSeriesEpisodeProgress(c)
                : null;

            items.push({
                ...c,
                progress: h.progress || 15,
                ...(epProg ? { lastSeason: epProg.lastSeason, lastEpisode: epProg.lastEpisode } : {}),
            } as any);
        }

        return items.slice(0, 10);
    }, [currentUser?.continueWatching, content, watchHistoryVer]);

    const handleRemoveContinueWatching = useCallback((item: Content) => {
        removeFromContinueWatching(item.id);
        setWatchHistoryVer(v => v + 1);
    }, [removeFromContinueWatching]);

    // Combined Watch History (Strictly Browser Cache + in-memory, sorted newest first, capped to 10 items)
    const combinedWatchHistory = useMemo(() => {
        const rawHistory: any[] = [];
        try {
            const raw = localStorage.getItem('my_donkey_watch_history');
            if (raw) {
                const localList = JSON.parse(raw);
                if (Array.isArray(localList)) rawHistory.push(...localList);
            }
        } catch (e) { }

        if (currentUser?.continueWatching && Array.isArray(currentUser.continueWatching)) {
            rawHistory.push(...currentUser.continueWatching);
        }

        const historyMap = new Map<string, ContinueWatchingItem | { movieId: string; progress?: number; lastWatchedAt?: string; content?: any }>();
        for (const item of rawHistory) {
            if (!item?.movieId) continue;
            const c = item.content;
            const cleanTitle = (c?.title || item.title || '').trim().toLowerCase();
            const tmdbId = c?.tmdbId || item.tmdbId ? String(c?.tmdbId || item.tmdbId) : '';
            const key = cleanTitle ? `title_${cleanTitle}` : (tmdbId ? `tmdb_${tmdbId}` : String(item.movieId).toLowerCase());

            const existing = historyMap.get(key);
            const localTime = existing?.lastWatchedAt ? new Date(existing.lastWatchedAt).getTime() : 0;
            const itemTime = item.lastWatchedAt ? new Date(item.lastWatchedAt).getTime() : 0;
            if (!existing || itemTime >= localTime) {
                historyMap.set(key, item);
            }
        }

        return Array.from(historyMap.values()).sort((a, b) => {
            const timeA = a.lastWatchedAt ? new Date(a.lastWatchedAt).getTime() : 0;
            const timeB = b.lastWatchedAt ? new Date(b.lastWatchedAt).getTime() : 0;
            return timeB - timeA;
        }).slice(0, 10);
    }, [currentUser?.continueWatching, watchHistoryVer]);

    // Resolved User Favorite Genres (Profile -> Account -> LocalStorage)
    const userFavoriteGenres = useMemo(() => {
        if (currentProfile?.favoriteGenres && currentProfile.favoriteGenres.length > 0) {
            return currentProfile.favoriteGenres.map(normalizeGenre);
        }
        if (currentUser?.favoriteGenres && currentUser.favoriteGenres.length > 0) {
            return currentUser.favoriteGenres.map(normalizeGenre);
        }
        try {
            const raw = localStorage.getItem('my_donkey_favorite_genres');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed.map(normalizeGenre);
            }
        } catch (e) { }
        return [];
    }, [currentProfile?.favoriteGenres, currentUser?.favoriteGenres]);

    // Home Page Suggestions Scope: ONLY Indian movies, Indian TV shows, and Marvel movies (deduplicated)
    const homeFilteredContent = useMemo(() => {
        if (!content) return [];
        return deduplicateContentList(content.filter(isIndianOrMarvelContent));
    }, [content]);

    // Personalized Recommendations for Home Tab (Exclusively Indian & Marvel)
    const homePersonalized = useMemo(() => {
        return getPersonalizedRecommendations({
            allContent: homeFilteredContent,
            watchHistory: combinedWatchHistory,
            favoriteGenres: userFavoriteGenres,
            currentProfile,
            limit: 20
        });
    }, [homeFilteredContent, combinedWatchHistory, userFavoriteGenres, currentProfile]);

    // Personalized Recommendations for Movies Tab
    const moviePersonalized = useMemo(() => {
        return getPersonalizedRecommendations({
            allContent: content,
            watchHistory: combinedWatchHistory,
            favoriteGenres: userFavoriteGenres,
            currentProfile,
            limit: 20,
            filterType: 'movie'
        });
    }, [content, combinedWatchHistory, userFavoriteGenres, currentProfile]);

    // Personalized Recommendations for TV Tab
    const tvPersonalized = useMemo(() => {
        return getPersonalizedRecommendations({
            allContent: content,
            watchHistory: combinedWatchHistory,
            favoriteGenres: userFavoriteGenres,
            currentProfile,
            limit: 20,
            filterType: 'tv'
        });
    }, [content, combinedWatchHistory, userFavoriteGenres, currentProfile]);

    // "Because You Watched [Title]" Section (Exclusively Indian & Marvel on Home Tab)
    const becauseYouWatched = useMemo(() => {
        return getBecauseYouWatchedSection({
            watchHistory: combinedWatchHistory,
            allContent: homeFilteredContent,
            limit: 15
        });
    }, [combinedWatchHistory, homeFilteredContent]);

    // Curated Rails for User's Explicit Favorite Genres (Exclusively Indian & Marvel on Home Tab)
    const favoriteGenreRails = useMemo(() => {
        if (!userFavoriteGenres || userFavoriteGenres.length === 0) return [];
        const watchedIds = new Set(combinedWatchHistory.map(w => w.movieId));
        return userFavoriteGenres.slice(0, 2).map(genre => {
            const items = getTopPicksForGenre({
                genre,
                allContent: homeFilteredContent,
                watchedIds,
                limit: 15
            });
            return { genre, items };
        }).filter(r => r.items.length > 0);
    }, [userFavoriteGenres, combinedWatchHistory, homeFilteredContent]);

    // Seed for 100% randomized popular hero banners (refreshes on page load and tab switches)
    const [heroShuffleSeed, setHeroShuffleSeed] = useState<number>(() => Math.random());

    useEffect(() => {
        if (activeTab === 'home' || activeTab === 'movies' || activeTab === 'tv') {
            setHeroShuffleSeed(Math.random());
        }
    }, [activeTab]);

    const shuffleWithSeed = useCallback(<T,>(list: T[], seedOffset = 0): T[] => {
        const arr = [...list];
        let s = Math.floor(((heroShuffleSeed + seedOffset) % 1) * 2147483646) + 1;
        const nextRand = () => {
            s = (s * 16807) % 2147483647;
            return (s - 1) / 2147483646;
        };
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(nextRand() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }, [heroShuffleSeed]);

    const getHeroPopularityScore = useCallback((c: Content): number => {
        const views = Number(c.views || 0);
        const likes = Number(c.likes || 0);
        const rating = Number(c.vote_average || 0);
        const year = Number(c.year || 0);
        const recencyBoost = year >= 2024 ? 90 : year >= 2020 ? 45 : 0;
        return views * 2 + likes * 5 + rating * 25 + (c.featured ? 120 : 0) + recencyBoost;
    }, []);

    // ── Popular Random Hero Carousel Pool (TMDB Trending & Popular with Valid YouTube Trailers) ──────────
    const [heroItems, setHeroItems] = useState<Content[]>([]);
    useEffect(() => {
        if (location.pathname.startsWith('/watch/') || content.length === 0) return;
        // Derive preferred language from combined watch history
        const langCount: Record<string, number> = {};
        const watchIds = combinedWatchHistory.map(h => h.movieId);
        content.filter(c => watchIds.includes(c.id) || watchIds.includes(c.imdbId || '')).forEach(c => {
            const lang = (c as any).original_language || (INDIAN_LANGUAGES.includes((c as any).lang) ? (c as any).lang : null);
            if (lang) langCount[lang] = (langCount[lang] || 0) + 1;
        });
        const preferredLang = Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 'hi';

        fetchCuratedHeroContent(preferredLang).then(async results => {
            // Build trailer lookup from existing catalog
            const catalogTrailerMap = new Map<number | string, string>();
            content.forEach(c => {
                if (c.tmdbId && c.youtubeId) catalogTrailerMap.set(c.tmdbId, c.youtubeId);
                if (c.title && c.youtubeId) catalogTrailerMap.set(c.title.toLowerCase().trim(), c.youtubeId);
            });

            // Popular items with backdrops/posters and good rating
            const popularPool = results.filter(r => ((r.vote_average || 0) >= 6.0 || (r.popularity || 0) >= 20) && (r.backdrop_path || r.poster_path));

            const resolved: Content[] = [];
            for (const r of popularPool) {
                const title = r.title || r.name || 'Untitled';
                let ytId = catalogTrailerMap.get(r.id) || catalogTrailerMap.get(title.toLowerCase().trim()) || '';

                if (!ytId) {
                    try {
                        const tr = await fetchTMDBTrailer(r.id, (r.media_type === 'tv' ? 'tv' : 'movie'));
                        if (tr) ytId = tr;
                    } catch { }
                }

                if (ytId) {
                    resolved.push({
                        id: `tmdb_${r.id}`,
                        title,
                        type: (r.media_type === 'tv' ? 'tv' : 'movie') as 'movie' | 'tv',
                        poster_path: r.poster_path ? tmdbPosterUrl(r.poster_path) : '',
                        backdrop_path: r.backdrop_path ? tmdbBackdropUrl(r.backdrop_path) : '',
                        overview: r.overview || '',
                        vote_average: r.vote_average,
                        release_date: r.release_date || r.first_air_date || '',
                        year: parseInt((r.release_date || r.first_air_date || '0').split('-')[0]) || new Date().getFullYear(),
                        genres: mapTMDBGenres(r.genre_ids || []),
                        tmdbId: r.id,
                        youtubeId: ytId,
                        createdAt: new Date().toISOString(),
                        allowPlayback: true,
                        isPublished: true,
                        resolution: '4K',
                    });
                }
            }

            if (resolved.length > 0) {
                setHeroItems(resolved);
            }
        }).catch(err => {
            console.error('fetchCuratedHeroContent error:', err);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [content.length]);

    const randomizedHomeHeroes = useMemo<Content[]>(() => {
        const seenHeroKeys = new Set<string>();
        const pool: Content[] = [];

        const pushUnique = (item?: Content | null) => {
            if (!item) return;
            if (!(item.backdrop_path || item.poster_path)) return;
            if (isContentSeen(item, seenHeroKeys)) return;
            markContentSeen(item, seenHeroKeys);
            pool.push(item);
        };

        // Popular catalog content with trailers sorted by popularity score, taking a broad pool
        const popularCatalog = content
            .filter(c => Boolean(c.youtubeId && c.youtubeId.trim() !== ''))
            .filter(c => Boolean(c.backdrop_path || c.poster_path))
            .filter(c => (c.vote_average || 0) >= 6.0 || Boolean(c.featured) || (c.views || 0) > 0)
            .sort((a, b) => getHeroPopularityScore(b) - getHeroPopularityScore(a))
            .slice(0, 35);

        // Merge dynamic trending/popular TMDB hero items + popular catalog + any admin-configured hero picks
        const configuredIds = (settings.heroContentIds && settings.heroContentIds.length > 0)
            ? settings.heroContentIds
            : (settings.heroContentId ? [settings.heroContentId] : []);
        configuredIds.forEach(hid => {
            const match = content.find(c => c.id === hid || String(c.tmdbId) === String(hid))
                || rawContent?.find(c => c.id === hid || String(c.tmdbId) === String(hid))
                || FALLBACK_CATALOG.find(c => c.id === hid || String(c.tmdbId) === String(hid));
            pushUnique(match);
        });

        heroItems.forEach(pushUnique);
        popularCatalog.forEach(pushUnique);

        // Fallback to any catalog item with trailers or backdrops if pool is still small
        if (pool.length < 5) {
            content
                .filter(c => Boolean(c.backdrop_path || c.poster_path))
                .sort((a, b) => getHeroPopularityScore(b) - getHeroPopularityScore(a))
                .slice(0, 20)
                .forEach(pushUnique);
        }

        // 100% random order across the popular pool
        return shuffleWithSeed(pool, 0.11).slice(0, 10);
    }, [content, rawContent, heroItems, settings.heroContentIds, settings.heroContentId, getHeroPopularityScore, shuffleWithSeed]);

    const randomizedMovieHeroes = useMemo<Content[]>(() => {
        const seen = new Set<string>();
        const tmdbPopularMovies = heroItems.filter(h => h.type === 'movie');
        const popularCatalogMovies = [...movies]
            .filter(m => Boolean(m.youtubeId && m.youtubeId.trim() !== '') && Boolean(m.backdrop_path || m.poster_path))
            .filter(m => (m.vote_average || 0) >= 6.0 || Boolean(m.featured) || (m.views || 0) > 0)
            .sort((a, b) => getHeroPopularityScore(b) - getHeroPopularityScore(a))
            .slice(0, 30);

        const pool: Content[] = [];
        for (const m of [...tmdbPopularMovies, ...popularCatalogMovies]) {
            if (!seen.has(m.id)) {
                seen.add(m.id);
                pool.push(m);
            }
        }
        if (pool.length === 0) {
            movies.filter(m => Boolean(m.backdrop_path || m.poster_path)).slice(0, 15).forEach(m => pool.push(m));
        }
        return shuffleWithSeed(pool, 0.37).slice(0, 8);
    }, [movies, heroItems, getHeroPopularityScore, shuffleWithSeed]);

    const randomizedTvHeroes = useMemo<Content[]>(() => {
        const seen = new Set<string>();
        const tmdbPopularTv = heroItems.filter(h => h.type === 'tv');
        const popularCatalogTv = [...tvShows]
            .filter(t => Boolean(t.youtubeId && t.youtubeId.trim() !== '') && Boolean(t.backdrop_path || t.poster_path))
            .filter(t => (t.vote_average || 0) >= 6.0 || Boolean(t.featured) || (t.views || 0) > 0)
            .sort((a, b) => getHeroPopularityScore(b) - getHeroPopularityScore(a))
            .slice(0, 30);

        const pool: Content[] = [];
        for (const t of [...tmdbPopularTv, ...popularCatalogTv]) {
            if (!seen.has(t.id)) {
                seen.add(t.id);
                pool.push(t);
            }
        }
        if (pool.length === 0) {
            tvShows.filter(t => Boolean(t.backdrop_path || t.poster_path)).slice(0, 15).forEach(t => pool.push(t));
        }
        return shuffleWithSeed(pool, 0.61).slice(0, 8);
    }, [tvShows, heroItems, getHeroPopularityScore, shuffleWithSeed]);

    // Handlers
    const handlePlay = (item: Content, mode: 'movie' | 'trailer' = 'movie', server?: StreamServerKey) => {
        const fromUrl = (location.state as any)?.from || (isModalRoute ? lastNonModalUrlRef.current : (location.pathname + location.search));
        const fromTab = (location.state as any)?.fromTab || activeTab;

        if (mode === 'trailer') {
            const targetId = item.id || (item.tmdbId ? `tmdb_${item.tmdbId}` : (item.imdbId ? `imdb_${item.imdbId}` : 'trailer'));
            const fullItem = { ...item, id: targetId, playMode: 'trailer' as const };
            const isFromBrowse = location.pathname.startsWith('/browse/');
            setViewingContent(null);
            setPlayingContent(fullItem);
            navigate(`/watch/${targetId}?mode=trailer`, {
                replace: isFromBrowse,
                state: {
                    item: fullItem,
                    from: fromUrl,
                    fromTab: fromTab
                }
            });
            return;
        }

        const embedBaseHost = (settings?.embedProxyBaseUrl || 'https://proxy.garageband.rocks').replace(/^https?:\/\//, '').replace(/\/+$/, '');

        // Check if item has RapidStream / IMDb content ID or TMDB ID (open in stream player)
        const imdbId = item.imdbId ||
            (typeof item.id === 'string' && item.id.startsWith('imdb_') ? item.id.replace('imdb_', '') : null) ||
            (item.videoUrl ? item.videoUrl.match(/(tt\d+)/i)?.[1] : null) ||
            (typeof item.id === 'string' && /^tt\d+$/i.test(item.id.trim()) ? item.id.trim() : null);

        const tmdbNumId = item.tmdbId || (typeof item.id === 'string' && item.id.startsWith('tmdb_') ? item.id.replace('tmdb_', '') : null);

        const itemDriveId = extractDriveId(item.movieDriveId || item.videoUrl || (item as any).driveId || '');
        const itemHasDrive = Boolean(itemDriveId);

        const hasDirectVideo = isDirectVideoUrl(item.videoUrl) || (!!item.videoUrl && !isExternalEmbedUrl(item.videoUrl, embedBaseHost) && !isVegaPlayUrl(item.videoUrl));
        const isEmbed = !itemHasDrive && !hasDirectVideo && ((item.videoUrl && (item.videoUrl.includes('proxy.garageband.rocks') || (embedBaseHost && item.videoUrl.includes(embedBaseHost)) || item.videoUrl.includes('/embed/') || isVegaPlayUrl(item.videoUrl))) || !!imdbId || !!tmdbNumId);

        const effectiveStreamId = tmdbNumId || imdbId;
        const chosenServer: StreamServerKey =
            (server === 'nxsha' || server === 'vegaplay')
                ? server
                : ((item.selectedServer === 'nxsha' || item.selectedServer === 'vegaplay')
                    ? item.selectedServer
                    : (item.videoUrl && isVegaPlayUrl(item.videoUrl)
                        ? 'vegaplay'
                        : getBaseContentServer(settings)));

        let playableItem: Content = { ...item, selectedServer: chosenServer };
        if (itemHasDrive) {
            playableItem.movieDriveId = itemDriveId;
            if (isExternalEmbedUrl(playableItem.videoUrl, embedBaseHost)) {
                playableItem.videoUrl = '';
            }
        } else if (hasDirectVideo) {
            playableItem.videoUrl = item.videoUrl;
        } else if (isEmbed && (effectiveStreamId || item.videoUrl)) {
            if (item.isManual) {
                // Suppress automated external embed for 100% manual content
                if (item.videoUrl && !isExternalEmbedUrl(item.videoUrl, embedBaseHost)) {
                    playableItem.videoUrl = item.videoUrl;
                }
            } else if (item.videoUrl && isVegaPlayUrl(item.videoUrl) && chosenServer === 'vegaplay') {
                playableItem.videoUrl = item.videoUrl;
            } else {
                const existingType = item.videoUrl ? parseEmbedContentType(item.videoUrl) : null;
                const resolvedType = (existingType === 'tv' || item.type === 'tv') ? 'tv' : 'movie';
                const serverId = chosenServer === 'vegaplay' ? (imdbId || '') : (effectiveStreamId || '');
                const resumeSeason = Number((item as any).lastSeason) || undefined;
                const resumeEpisode = Number((item as any).lastEpisode) || undefined;
                const streamUrl = serverId
                    ? buildServerEmbedUrl(serverId, resolvedType, chosenServer, {
                        season: resolvedType === 'tv' ? resumeSeason : undefined,
                        episode: resolvedType === 'tv' ? resumeEpisode : undefined,
                        imdbId: imdbId || undefined,
                        settings
                    })
                    : item.videoUrl;
                if (streamUrl) {
                    playableItem.videoUrl = streamUrl;
                }
            }
        }

        // ── Guard: block internal player if no playable source exists ──────────
        const hasAnyPlayableSource = !!(
            playableItem.videoUrl ||
            playableItem.movieDriveId ||
            playableItem.movieYoutubeId ||
            imdbId ||
            tmdbNumId
        );

        if (!hasAnyPlayableSource) {
            // Show a friendly "not available" toast instead of opening an empty player
            const toast = document.createElement('div');
            toast.innerHTML = `
                <div style="display:flex;align-items:center;gap:12px;">
                    <svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    <span><b>Content not available</b><br/><span style="font-size:13px;opacity:0.8">No stream link found for "<em>${item.title}</em>"</span></span>
                </div>`;
            Object.assign(toast.style, {
                position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
                background: '#1a1a1a', color: '#fff', border: '1px solid rgba(255,255,255,0.12)',
                borderLeft: '4px solid #e50914', padding: '14px 20px', borderRadius: '10px',
                zIndex: '99999', boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                fontFamily: 'inherit', maxWidth: '90vw', animation: 'fadeInUp 0.3s ease',
                lineHeight: '1.5',
            });
            document.body.appendChild(toast);
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transition = 'opacity 0.4s ease';
                setTimeout(() => document.body.removeChild(toast), 400);
            }, 3500);
            return;
        }
        // ── End guard ──────────────────────────────────────────────────────────

        if (isAuthenticated && currentUser) {
            const targetId = playableItem.id || (playableItem.tmdbId ? `tmdb_${playableItem.tmdbId}` : (playableItem.imdbId ? `imdb_${playableItem.imdbId}` : 'player'));
            const fullItem = { ...playableItem, id: targetId, playMode: 'movie' as const };
            addToWatchHistory(fullItem).catch(() => {});
            const isFromBrowse = location.pathname.startsWith('/browse/');
            if (fullItem.title && fullItem.title !== 'undefined' && fullItem.title !== 'null') {
                setWebpageTitle(fullItem.title);
                saveContentTitle(targetId, fullItem.title);
            }
            const titleParam = (fullItem.title && fullItem.title !== 'undefined' && fullItem.title !== 'null')
                ? `&title=${encodeURIComponent(fullItem.title.trim())}`
                : '';
            const serverParam = `&server=${encodeURIComponent(chosenServer)}`;
            const resumeSeason = Number((playableItem as any).lastSeason);
            const resumeEpisode = Number((playableItem as any).lastEpisode);
            const hasResumeEpisode = Number.isInteger(resumeSeason) && resumeSeason > 0 && Number.isInteger(resumeEpisode) && resumeEpisode > 0;
            const watchBasePath = hasResumeEpisode
                ? `/watch/${targetId}/season/${resumeSeason}/episode/${resumeEpisode}`
                : `/watch/${targetId}`;
            setViewingContent(null);
            setPlayingContent(fullItem);
            navigate(`${watchBasePath}?mode=movie${titleParam}${serverParam}`, {
                replace: isFromBrowse,
                state: {
                    item: fullItem,
                    from: fromUrl,
                    fromTab: fromTab
                }
            });
        } else {
            navigate('/login');
        }
    };

    const handleDetails = (item: Content) => {
        setViewingContent(item);
        if (item.title && item.title !== 'undefined' && item.title !== 'null') {
            setWebpageTitle(item.title);
            saveContentTitle(item.id, item.title);
        }
        const fromUrl = (location.state as any)?.from || (isModalRoute ? lastNonModalUrlRef.current : (location.pathname + location.search));
        const fromTab = (location.state as any)?.fromTab || activeTab;
        const searchParams = new URLSearchParams((!isModalRoute && location.search) ? location.search : '');
        if (item.title && item.title !== 'undefined' && item.title !== 'null' && item.title.trim() !== '') {
            searchParams.set('title', item.title.trim());
        } else {
            searchParams.delete('title');
        }
        const queryString = searchParams.toString();
        navigate(`/browse/${item.id}${queryString ? `?${queryString}` : ''}`, {
            state: {
                item,
                from: fromUrl,
                fromTab: fromTab
            }
        });
    };

    const handleCloseDetails = () => {
        setViewingContent(null);
        let destination = (location.state as any)?.from || lastNonModalUrlRef.current;
        if (!destination || destination.startsWith('/browse') || destination.startsWith('/watch')) {
            destination = lastNonModalUrlRef.current;
        }
        if (!destination || destination.startsWith('/browse') || destination.startsWith('/watch')) {
            const tab = lastActiveTabRef.current || activeTab;
            destination = (!tab || tab === 'home') ? '/' : `/${tab}`;
        }
        if (window.history.state && window.history.state.idx > 0) {
            navigate(-1);
        } else {
            navigate(destination, { replace: true });
        }
    };

    const handleClosePlayer = () => {
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => { });
        }
        document.body.classList.remove('video-player-active');
        document.documentElement.classList.remove('video-player-active');
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        setPlayingContent(null);
        setViewingContent(null);
        document.title = 'My Donkey | Watch Free Movies, TV Shows & Anime in HD';
        navigate('/');
    };

    const handleTabChange = (tabId: string) => {
        if (tabId === 'my-list' && !isAuthenticated) {
            navigate('/login');
            return;
        }
        // Navigate to the target URL (Home uses main website link '/')
        const targetPath = tabId === 'home' ? '/' : `/${tabId}`;
        if (location.pathname === targetPath) {
            window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        } else {
            navigate(targetPath);
        }
    };

    const handleNavigate = (page: string) => {
        if (page === 'Account') {
            if (!isAuthenticated) {
                navigate('/login');
            } else {
                navigate('/account');
            }
            return;
        }

        if (page === 'adblocker' || page === 'adblockers' || page === 'Adblocker' || page === 'Adblockers') {
            navigate('/adblocker');
            return;
        }

        if (page === 'sound-enhancements' || page === 'sound-enhancement' || page === 'sound' || page === 'sound-booster') {
            navigate('/sound-enhancements');
            return;
        }

        if (page === 'support' || page === 'help' || page === 'help-center' || page === 'Support') {
            navigate('/support');
            return;
        }

        if (page === 'devices' || page === 'supported-devices' || page === 'Devices' || page === 'Supported Devices') {
            navigate('/devices');
            return;
        }

        if (page === 'contact' || page === 'contact-us' || page === 'Contact' || page === 'Contact Us') {
            navigate('/contact');
            return;
        }

        if (page === 'community-chat' || page === 'help-chat' || page === 'community-help' || page === 'chat-help' || page === 'Community Help Chat') {
            navigate('/community-chat');
            return;
        }

        if (page === 'theatre-help' || page === 'theater-help' || page === '3D Theatre Help & Guide' || page === 'cinema-help') {
            navigate('/theatre-help');
            return;
        }

        // Check for dynamic page
        const existingPage = pages.find(p => p.id === page);
        if (existingPage) {
            navigate(`/${page}`);
            return;
        }

        // Navigate to the page (standard tabs)
        if (['Home', 'Movies', 'TV Shows', 'My List', 'Categories', 'Category'].includes(page)) {
            // Map standard pages to IDs if needed, else use page name
            let target = page;
            if (page === 'Home') target = 'home';
            if (page === 'Movies') target = 'movies';
            if (page === 'TV Shows') target = 'tv';
            if (page === 'My List') target = 'my-list';
            if (page === 'Categories' || page === 'Category') target = 'categories';

            navigate(`/${target}`);
            return;
        }

        // Fallback
        handleTabChange(page.toLowerCase());
    };

    // Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 20;

    const prevActiveTabRef = useRef(activeTab);
    useEffect(() => {
        if (prevActiveTabRef.current !== activeTab) {
            prevActiveTabRef.current = activeTab;
            setCurrentPage(1); // Reset on actual tab change
        }
    }, [activeTab, animeCategory, isModalRoute]);

    const handleIntroComplete = useCallback(() => {
        setShowAnimeIntro(false);
    }, []);

    // Helper to resolve deduplicated section rails for a given scope
    const resolveSectionRails = useCallback((scope: 'home' | 'tv' | 'movie', topRailSeenKeys?: Set<string>) => {
        const scopeContent = scope === 'home' ? homeFilteredContent : (scope === 'movie' ? movies : (scope === 'tv' ? tvShows : content));

        let seenMarvelSection = false;
        const scopeSections = sections
            .filter(s => s.enabled && s.scopes?.includes(scope))
            .filter(s => {
                const titleLower = (s.title || '').toLowerCase();
                if (titleLower.includes('marvel') && (titleLower.includes('saga') || titleLower.includes('series'))) {
                    return false;
                }
                if (scope === 'home') {
                    const isMarvel = titleLower.includes('marvel') || s.tagFilter?.toLowerCase() === 'marvel';
                    const isBollywood = titleLower.includes('bollywood') || titleLower.includes('indian blockbusters') || titleLower.includes('hindi') || s.tagFilter?.toLowerCase() === 'indian' || s.tagFilter?.toLowerCase().includes('bollywood');
                    const isWebSeries = titleLower.includes('web series') || titleLower.includes('indian web') || s.tagFilter?.toLowerCase() === 'web series';
                    const isTrending = titleLower.includes('trending') || s.id === 'sec_dyn_trending';
                    return isTrending || isBollywood || isMarvel || isWebSeries;
                }
                return true;
            })
            .filter(s => {
                const isMarvel = (s.title || '').toLowerCase().includes('marvel') || s.tagFilter?.toLowerCase() === 'marvel';
                if (isMarvel) {
                    if (seenMarvelSection) return false;
                    seenMarvelSection = true;
                }
                return true;
            })
            .sort((a, b) => {
                if (scope === 'home') {
                    const getHomeOrder = (sec: Section) => {
                        const t = (sec.title || '').toLowerCase();
                        if (t.includes('trending') || sec.id === 'sec_dyn_trending') return 1;
                        if (t.includes('bollywood') || t.includes('hindi') || t.includes('indian blockbusters')) return 2;
                        if (t.includes('marvel') || sec.tagFilter?.toLowerCase() === 'marvel') return 3;
                        if (t.includes('web series') || t.includes('indian web') || sec.tagFilter?.toLowerCase() === 'web series') return 4;
                        return 99;
                    };
                    return getHomeOrder(a) - getHomeOrder(b);
                }
                return a.order - b.order;
            });

        const resolvedRails: {
            id: string;
            title: string;
            items: Content[];
            showRanking?: boolean;
            layout?: 'portrait' | 'landscape';
        }[] = [];

        if (scopeSections.length > 0) {
            const seenAcrossSections = new Set<string>();

            for (const section of scopeSections) {
                let autoItems: Content[] = [];
                const titleLower = (section.title || '').toLowerCase();
                const isTrendingSec = section.type === 'trending' || section.id === 'sec_dyn_trending' || titleLower.includes('trending');
                const isBollywoodSec = titleLower.includes('bollywood') || titleLower.includes('hindi') || section.tagFilter?.toLowerCase().includes('bollywood');
                const isWebSeriesSec = section.id === 'sec_indian_webseries' || titleLower.includes('web series') || titleLower.includes('indian web') || section.tagFilter?.toLowerCase() === 'web series';

                if (section.type === 'recommended') {
                    autoItems = scope === 'movie'
                        ? moviePersonalized.recommendations
                        : (scope === 'tv' ? tvPersonalized.recommendations : homePersonalized.recommendations);
                } else if (isTrendingSec) {
                    autoItems = scopeContent.filter(isIndianContent);
                    if (autoItems.length < 15) {
                        autoItems = deduplicateContentList([...autoItems, ...FALLBACK_CATALOG.filter(isIndianContent)]);
                    }
                    autoItems = autoItems.slice(0, 25);
                } else if (isBollywoodSec) {
                    autoItems = scopeContent.filter(c => isHindiContent(c) && (c.type === 'movie' || !c.type));
                    if (autoItems.length < 15) {
                        autoItems = deduplicateContentList([...autoItems, ...FALLBACK_CATALOG.filter(c => isHindiContent(c) && (c.type === 'movie' || !c.type))]);
                    }
                    autoItems = autoItems.slice(0, 25);
                } else if (isWebSeriesSec) {
                    autoItems = scopeContent.filter(c => isIndianContent(c) && c.type === 'tv');
                    if (autoItems.length < 15) {
                        autoItems = deduplicateContentList([...autoItems, ...FALLBACK_CATALOG.filter(c => isIndianContent(c) && c.type === 'tv')]);
                    }
                    autoItems = autoItems.slice(0, 25);
                } else if (section.type === 'genre' && section.genreFilter) {
                    autoItems = scopeContent.filter(c => c.genres?.includes(section.genreFilter!)).slice(0, 20);
                } else if (section.type === 'originals') {
                    autoItems = scopeContent.filter(c => c.isOriginal).slice(0, 20);
                } else if (section.type === 'new_movies') {
                    autoItems = scopeContent.filter(c => c.type === 'movie').slice(0, 20);
                } else if (section.type === 'new_tv') {
                    autoItems = scopeContent.filter(c => c.type === 'tv').slice(0, 20);
                } else if (section.type === 'tag' && section.tagFilter) {
                    const tf = section.tagFilter.toLowerCase();
                    if (tf === 'indian') {
                        autoItems = scopeContent.filter(isIndianContent);
                    } else if (tf.includes('bollywood') || tf.includes('hindi')) {
                        autoItems = scopeContent.filter(isHindiContent);
                    } else if (tf === 'web series') {
                        autoItems = scopeContent.filter(c => isIndianContent(c) && c.type === 'tv');
                    } else {
                        autoItems = scopeContent.filter(c => c.tags?.some(t => t.toLowerCase() === tf || t.toLowerCase().includes(tf)) || c.genres?.some(g => g.toLowerCase() === tf || g.toLowerCase().includes(tf)));
                    }
                    if (autoItems.length < 15 && (tf === 'indian' || tf.includes('bollywood') || tf.includes('hindi') || tf === 'web series')) {
                        const fbPool = tf === 'web series'
                            ? FALLBACK_CATALOG.filter(c => isIndianContent(c) && c.type === 'tv')
                            : (tf === 'indian' ? FALLBACK_CATALOG.filter(isIndianContent) : FALLBACK_CATALOG.filter(isHindiContent));
                        autoItems = deduplicateContentList([...autoItems, ...fbPool]);
                    }
                    autoItems = autoItems.slice(0, 25);
                } else if (section.type === 'my_list') {
                    if (currentProfile?.myList) {
                        autoItems = scopeContent.filter(c => currentProfile.myList.includes(c.id));
                    }
                }

                const isSeriesSection = section.type === 'new_tv' ||
                    (section.scopes?.includes('tv') && !section.scopes?.includes('movie')) ||
                    /\b(series|shows?|web series|tv)\b/i.test(titleLower);

                const isMovieSection = section.type === 'new_movies' ||
                    (section.scopes?.includes('movie') && !section.scopes?.includes('tv')) ||
                    /\b(movies?|cinema|blockbusters?)\b/i.test(titleLower);

                if (scope === 'movie' || isMovieSection) {
                    autoItems = autoItems.filter(c => c.type === 'movie' || !c.type);
                } else if (scope === 'tv' || isSeriesSection) {
                    autoItems = autoItems.filter(c => c.type === 'tv');
                }

                let manualItems = (section.contentIds || []).map(id => content.find(c => c.id === id)).filter(Boolean) as Content[];
                if (scope === 'home') {
                    manualItems = manualItems.filter(isIndianOrMarvelContent);
                }
                if (scope === 'movie' || isMovieSection) {
                    manualItems = manualItems.filter(c => c.type === 'movie' || !c.type);
                } else if (scope === 'tv' || isSeriesSection) {
                    manualItems = manualItems.filter(c => c.type === 'tv');
                }

                let merged = deduplicateContentList([...manualItems, ...autoItems]);

                if (isWebSeriesSec && merged.length < 10) {
                    merged = deduplicateContentList([...merged, ...FALLBACK_CATALOG.filter(c => isIndianContent(c) && c.type === 'tv')]).slice(0, 15);
                } else if (isBollywoodSec && merged.length < 10) {
                    merged = deduplicateContentList([...merged, ...FALLBACK_CATALOG.filter(c => isHindiContent(c) && (c.type === 'movie' || !c.type))]).slice(0, 15);
                } else if (isTrendingSec && merged.length < 10) {
                    merged = deduplicateContentList([...merged, ...FALLBACK_CATALOG.filter(isIndianContent)]).slice(0, 15);
                }

                if (!section.title || !section.title.trim()) continue;

                const freshAcrossSections = merged.filter(item => !isContentSeen(item, seenAcrossSections));
                const freshAcrossAll = topRailSeenKeys
                    ? freshAcrossSections.filter(item => !isContentSeen(item, topRailSeenKeys))
                    : freshAcrossSections;

                // Prefer items unseen across the entire page; if a tiny offline catalog runs short, fall back to freshAcrossSections
                const chosenPool = freshAcrossAll.length >= 4 ? freshAcrossAll : freshAcrossSections;
                const items = chosenPool.length >= 4 ? chosenPool.slice(0, 25) : [];

                if (items.length === 0) continue;

                items.forEach(item => markContentSeen(item, seenAcrossSections));
                resolvedRails.push({
                    id: section.id,
                    title: section.title,
                    items,
                    showRanking: section.showRanking,
                    layout: section.layout || 'portrait',
                });
            }

            return resolvedRails;
        }

        // --- Automatic Fallback Sections (deduplicated across rails) ---
        const filteredContent = scope === 'home' ? homeFilteredContent : (scope === 'movie' ? movies : (scope === 'tv' ? tvShows : content));
        if (filteredContent.length === 0) return resolvedRails;

        const seenFallback = new Set<string>(topRailSeenKeys ? Array.from(topRailSeenKeys) : []);

        const trendingItems = deduplicateContentList(
            filteredContent.filter(c => c.featured || (c.vote_average && c.vote_average > 7.5)),
            seenFallback
        ).slice(0, 15);
        trendingItems.forEach(item => markContentSeen(item, seenFallback));
        if (trendingItems.length > 0) {
            resolvedRails.push({
                id: `auto_trending_${scope}`,
                title: `Trending ${scope === 'movie' ? 'Movies' : 'Shows'}`,
                items: trendingItems,
            });
        }

        const recentlyAdded = deduplicateContentList(
            [...filteredContent].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
            seenFallback
        ).slice(0, 15);
        recentlyAdded.forEach(item => markContentSeen(item, seenFallback));
        if (recentlyAdded.length > 0) {
            resolvedRails.push({
                id: `auto_recent_${scope}`,
                title: 'Recently Added',
                items: recentlyAdded,
            });
        }

        const genreCounts: Record<string, number> = {};
        filteredContent.forEach(c => {
            c.genres?.forEach(g => {
                genreCounts[g] = (genreCounts[g] || 0) + 1;
            });
        });
        const topGenres = Object.entries(genreCounts)
            .filter(([genre]) => !['Anime', 'Animation', 'Short'].includes(genre))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([genre]) => genre);

        topGenres.forEach(genre => {
            const genreItems = deduplicateContentList(
                filteredContent.filter(c => c.genres?.includes(genre)),
                seenFallback
            ).slice(0, 15);
            genreItems.forEach(item => markContentSeen(item, seenFallback));
            if (genreItems.length > 0) {
                resolvedRails.push({
                    id: `auto_genre_${scope}_${genre}`,
                    title: `${genre} ${scope === 'movie' ? 'Movies' : 'Shows'}`,
                    items: genreItems,
                });
            }
        });

        return resolvedRails;
    }, [homeFilteredContent, movies, tvShows, content, sections, moviePersonalized.recommendations, tvPersonalized.recommendations, homePersonalized.recommendations, currentProfile?.myList]);

    // Helper to render sections for a given scope
    const renderSections = (scope: 'home' | 'tv' | 'movie', precomputedRails?: ReturnType<typeof resolveSectionRails>) => {
        const rails = precomputedRails ?? resolveSectionRails(scope);
        if (rails.length === 0) return null;

        return (
            <>
                {rails.map(rail => (
                    <ContentRail
                        key={rail.id}
                        title={rail.title}
                        items={rail.items}
                        onDetails={handleDetails}
                        isTop10={rail.showRanking}
                        showRanking={rail.showRanking}
                        layout={rail.layout || 'portrait'}
                    />
                ))}
            </>
        );
    };

    // Render Content based on Tab
    const renderContent = () => {
        // Info Pages - Dynamic
        const pageData = pages.find(p => p.id === activeTab);
        if (pageData) {
            return (
                <InfoPage
                    data={pageData}
                    onBack={() => navigate('/')}
                />
            );
        }

        if (activeTab === 'theatre' || activeTab === 'theater') {
            return <TheatreView onExit={() => handleTabChange('home')} />;
        }

        if (activeTab === 'home') {
            const effectiveHeroItems = randomizedHomeHeroes;
            const fallbackHero = effectiveHeroItems[0] || null;

            const homeContinueWatching = continueWatchingItems;

            // Cross-rail homepage deduplication: Continue Watching -> Recommended -> Because You Watched -> Curated Rails -> More To Explore
            const seenHomepageKeys = new Set<string>();
            homeContinueWatching.forEach(item => markContentSeen(item, seenHomepageKeys));

            const homeDisplayedPersonalized = deduplicateContentList(
                homePersonalized.recommendations,
                seenHomepageKeys
            );
            homeDisplayedPersonalized.forEach(item => markContentSeen(item, seenHomepageKeys));

            const homeDisplayedBecause = becauseYouWatched
                ? deduplicateContentList(becauseYouWatched.recommendations, seenHomepageKeys)
                : [];
            homeDisplayedBecause.forEach(item => markContentSeen(item, seenHomepageKeys));

            const homeSectionRails = resolveSectionRails('home', seenHomepageKeys);
            homeSectionRails.forEach(rail => {
                rail.items.forEach(item => markContentSeen(item, seenHomepageKeys));
            });

            const unseenHomeCatalog = homeFilteredContent.filter(item => !isContentSeen(item, seenHomepageKeys));
            const moreToExploreCatalog = unseenHomeCatalog.length > 0 ? unseenHomeCatalog : homeFilteredContent;

            return (
                <>
                    {effectiveHeroItems.length > 0 ? (
                        <HeroBanner
                            items={effectiveHeroItems}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    ) : fallbackHero ? (
                        <HeroBanner
                            item={fallbackHero}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    ) : (
                        <HeroSkeleton />
                    )}
                    <div className="pb-24 bg-[#141414] relative z-10 space-y-3 md:space-y-5">

                        {/* Pick for Tonight — 3-step interactive recommendation concierge */}
                        <PickForTonightSection
                            allContent={content}
                            watchHistory={combinedWatchHistory}
                            favoriteGenres={userFavoriteGenres}
                            currentProfile={currentProfile}
                            onPlay={handlePlay}
                            onDetails={handleDetails}
                        />

                        {/* Continue Watching Rail (Watch History) */}
                        {homeContinueWatching.length > 0 && (
                            <ContentRail
                                title="Continue Watching"
                                items={homeContinueWatching}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                onRemoveItem={handleRemoveContinueWatching}
                            />
                        )}

                        {/* Personalized Recommendations Rail ("Recommended For You") */}
                        {homeDisplayedPersonalized.length > 0 && (
                            <ContentRail
                                title="Recommended For You"
                                items={homeDisplayedPersonalized}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                badge="✨ Top Picks For You"
                                subtitle={
                                    userFavoriteGenres.length > 0
                                        ? `Curated from your watch history & ${userFavoriteGenres.length} favourite ${userFavoriteGenres.length === 1 ? 'genre' : 'genres'}`
                                        : (homeContinueWatching.length > 0
                                            ? 'Curated from your recent watch history'
                                            : 'Tailored suggestions based on trending and top-rated titles')
                                }
                                actionButton={
                                    <button
                                        onClick={() => setShowGenreModal(true)}
                                        className="btn-secondary px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-zinc-800/90 hover:bg-brand-red border border-white/20 hover:border-brand-red flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-md hover:shadow-brand-red/30 group"
                                    >
                                        <SlidersHorizontal size={14} className="text-brand-red group-hover:text-white transition-colors" />
                                        <span>Tune Taste</span>
                                    </button>
                                }
                            />
                        )}

                        {/* "Because You Watched [Title]" Rail */}
                        {becauseYouWatched && homeDisplayedBecause.length > 0 && (
                            <ContentRail
                                title={`Because You Watched ${becauseYouWatched.sourceItem.title}`}
                                items={homeDisplayedBecause}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                badge="🎯 Watch Next"
                                subtitle={`Similar to ${becauseYouWatched.sourceItem.title}`}
                            />
                        )}

                        {/* Curated Sections: Marvel Cinematic Universe, Bollywood & Indian Blockbusters, Top Indian Web Series */}
                        {renderSections('home', homeSectionRails)}

                        {/* Endless Stream Discovery Grid */}
                        <div className="px-4 md:px-12">
                            <PaginatedMediaGrid
                                title="More To Explore"
                                subtitle="Continuous feed of trending movies, blockbuster series & fan favorites handpicked for you"
                                type="all"
                                catalogItems={moreToExploreCatalog}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                itemsPerPage={20}
                            />
                        </div>
                    </div>
                </>
            );
        }

        if (activeTab === 'movies') {
            const indianOrMarvelMovies = movies.filter(isIndianOrMarvelContent);
            const displayedMovies = isQuotaExceeded
                ? [...movies].sort((a, b) => (isIndianOrMarvelContent(b) ? 1 : 0) - (isIndianOrMarvelContent(a) ? 1 : 0))
                : movies;

            const movieHeroItems = randomizedMovieHeroes;
            const movieHero = movieHeroItems.length > 0 ? movieHeroItems[0] : (movies.find(m => m.youtubeId) || movies[0] || null);

            return (
                <div className="min-h-screen pb-24 md:pb-12 bg-[#141414]">
                    {movieHeroItems.length > 0 ? (
                        <HeroBanner
                            items={movieHeroItems}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    ) : movieHero && (
                        <HeroBanner
                            item={movieHero}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    )}

                    <div className="relative z-10 -mt-10 md:-mt-28 space-y-4 md:space-y-6">
                        {moviePersonalized.recommendations.length > 0 && (
                            <ContentRail
                                title="Recommended Movies For You"
                                items={moviePersonalized.recommendations}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                badge="✨ Tailored Movies"
                                subtitle={
                                    userFavoriteGenres.length > 0
                                        ? `Based on your watch history & ${userFavoriteGenres.join(', ')}`
                                        : 'Personalized movie picks matching your taste'
                                }
                                actionButton={
                                    <button
                                        onClick={() => setShowGenreModal(true)}
                                        className="btn-secondary px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-zinc-800/90 hover:bg-brand-red border border-white/20 hover:border-brand-red flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-md hover:shadow-brand-red/30 group"
                                    >
                                        <SlidersHorizontal size={14} className="text-brand-red group-hover:text-white transition-colors" />
                                        <span>Tune Taste</span>
                                    </button>
                                }
                            />
                        )}

                        {renderSections('movie')}

                        <div className="px-4 md:px-12">
                            <PaginatedMediaGrid
                                title="Explore All Movies"
                                subtitle="Endless collection of Indian cinema blockbusters, Hollywood hits & timeless favorites"
                                type="movie"
                                catalogItems={displayedMovies}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                itemsPerPage={20}
                            />
                        </div>
                    </div>
                </div>
            );
        }

        if (activeTab === 'tv') {
            const indianOrMarvelTV = tvShows.filter(isIndianOrMarvelContent);
            const displayedTV = isQuotaExceeded
                ? [...tvShows].sort((a, b) => (isIndianOrMarvelContent(b) ? 1 : 0) - (isIndianOrMarvelContent(a) ? 1 : 0))
                : tvShows;

            const tvHeroItems = randomizedTvHeroes;
            const tvHero = tvHeroItems.length > 0 ? tvHeroItems[0] : (tvShows.find(t => t.youtubeId) || tvShows[0] || null);

            return (
                <div className="min-h-screen pb-24 md:pb-12 bg-[#141414]">
                    {tvHeroItems.length > 0 ? (
                        <HeroBanner
                            items={tvHeroItems}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    ) : tvHero && (
                        <HeroBanner
                            item={tvHero}
                            onPlay={(item) => handlePlay(item, 'movie')}
                            onDetails={handleDetails}
                        />
                    )}

                    <div className="relative z-10 -mt-10 md:-mt-28 space-y-4 md:space-y-6">
                        {tvPersonalized.recommendations.length > 0 && (
                            <ContentRail
                                title="Recommended Shows For You"
                                items={tvPersonalized.recommendations}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                badge="✨ Tailored Shows"
                                subtitle={
                                    userFavoriteGenres.length > 0
                                        ? `Based on your watch history & ${userFavoriteGenres.join(', ')}`
                                        : 'Personalized series & TV picks matching your taste'
                                }
                                actionButton={
                                    <button
                                        onClick={() => setShowGenreModal(true)}
                                        className="btn-secondary px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-zinc-800/90 hover:bg-brand-red border border-white/20 hover:border-brand-red flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-md hover:shadow-brand-red/30 group"
                                    >
                                        <SlidersHorizontal size={14} className="text-brand-red group-hover:text-white transition-colors" />
                                        <span>Tune Taste</span>
                                    </button>
                                }
                            />
                        )}

                        {renderSections('tv')}

                        <div className="px-4 md:px-12">
                            <PaginatedMediaGrid
                                title="Explore All TV Shows"
                                subtitle="Endless binge-worthy web series, Indian originals & international hits"
                                type="tv"
                                catalogItems={displayedTV}
                                onDetails={handleDetails}
                                onPlay={handlePlay}
                                itemsPerPage={20}
                            />
                        </div>
                    </div>
                </div>
            );
        }

        if (activeTab === 'anime') {
            // Filter Anime Content
            let animeContent = content.filter(c =>
                c.genres?.some(g => g.toLowerCase() === 'anime' || g.toLowerCase() === 'animation') ||
                c.tags?.some(t => t.toLowerCase() === 'anime')
            );

            // Fallback guard: ensure Anime Library is populated even if cached data lacked anime
            if (animeContent.length === 0) {
                animeContent = FALLBACK_CATALOG.filter(c =>
                    c.genres?.some(g => g.toLowerCase() === 'anime' || g.toLowerCase() === 'animation') ||
                    c.tags?.some(t => t.toLowerCase() === 'anime')
                );
            }

            // Derived filtered list
            const filteredAnime = animeCategory === 'All'
                ? animeContent
                : animeContent.filter(c => c.genres?.includes(animeCategory));

            const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
            const visibleAnime = filteredAnime.slice(startIndex, startIndex + ITEMS_PER_PAGE);
            const totalPages = Math.ceil(filteredAnime.length / ITEMS_PER_PAGE);

            return (
                <div className="min-h-screen pt-20 sm:pt-24 px-4 md:px-12 pb-24 md:pb-12 relative overflow-hidden">
                    {/* Background Video */}
                    <div className="absolute inset-0 z-0">
                        <video
                            src="/Anime.mp4"
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/60" />
                    </div>

                    <div className="relative z-10">
                        <h1 className="text-3xl font-bold mb-8 flex items-center gap-3">
                            <span className="bg-gradient-to-r from-brand-red to-purple-600 bg-clip-text text-transparent">Anime Library</span>
                        </h1>

                        {filteredAnime.length > 0 ? (
                            <>
                                <div className="pt-6 md:pt-8">
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-8 gap-3 sm:gap-4">
                                        {visibleAnime.map(item => (
                                            <div key={item.id} onClick={() => handleDetails(item)} className="group cursor-pointer relative aspect-[2/3] overflow-hidden rounded-xl bg-zinc-900 border border-white/10 md:hover:border-brand-red/50 transition-transform duration-200 md:hover:scale-105 active:scale-[0.96] md:hover:shadow-[0_0_20px_rgba(229,9,20,0.4)] select-none">
                                                <img
                                                    src={item.poster_path_mobile || item.poster_path || '/logo.png'}
                                                    className={`w-full h-full ${(item.poster_path_mobile || item.poster_path) ? 'object-cover' : 'object-contain p-4 bg-zinc-900'} transition-transform duration-500 md:group-hover:scale-110`}
                                                    loading="lazy"
                                                    decoding="async"
                                                    alt={item.title}
                                                    onError={(e) => {
                                                        const t = e.currentTarget;
                                                        if (!t.src.endsWith('/logo.png')) {
                                                            t.src = '/logo.png';
                                                            t.className = "w-full h-full object-contain p-4 bg-zinc-900 transition-transform duration-500 md:group-hover:scale-110";
                                                        }
                                                    }}
                                                />
                                                <div className="hidden md:flex absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 items-end p-4">
                                                    <div>
                                                        <h3 className="font-bold text-white leading-tight mb-1">{item.title}</h3>
                                                        <div className="text-[10px] text-brand-red font-black uppercase">{item.genres?.[0]}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                {totalPages > 1 && (
                                    <Pagination
                                        currentPage={currentPage}
                                        totalPages={totalPages}
                                        onPageChange={(page) => {
                                            setCurrentPage(page);
                                            window.scrollTo({ top: 0, behavior: 'smooth' });
                                        }}
                                    />
                                )}
                            </>
                        ) : (
                            <div className="h-64 flex flex-col items-center justify-center text-gray-500 border border-dashed border-white/10 rounded-xl">
                                <p className="text-xl font-bold mb-2">No Anime Found</p>
                                <p className="text-sm">Check back later for new additions!</p>
                            </div>
                        )}
                    </div>
                </div>
            );
        }

        if (activeTab === 'my-list') {
            if (!isAuthenticated) return null;

            const myListView = content.filter(c => currentProfile?.myList?.includes(c.id));

            return (
                <div className="pt-20 sm:pt-24 px-4 md:px-12 pb-24 md:pb-12 min-h-screen">
                    <h1 className="text-2xl sm:text-3xl font-bold mb-6 sm:mb-8">My List</h1>
                    {myListView.length > 0 ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4 mb-12">
                            {myListView.map(item => (
                                <div key={item.id} onClick={() => handleDetails(item)} className="cursor-pointer transition-transform duration-200 md:hover:scale-105 active:scale-[0.96] relative aspect-[2/3] select-none">
                                    <img
                                        src={item.poster_path_mobile || item.poster_path}
                                        className="rounded-lg shadow-lg w-full aspect-[2/3] object-cover"
                                        loading="lazy"
                                        alt={item.title}
                                    />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-gray-400 mb-12">Your list is empty.</div>
                    )}
                </div>
            );
        }

        if (activeTab === 'search') {
            return <SearchPage onDetails={handleDetails} />;
        }

        if (activeTab === 'exclusive') {
            return <ExclusiveContentPage onDetails={handleDetails} />;
        }

        if (activeTab === 'categories' || activeTab === 'category') {
            return <CategoriesPage onDetails={handleDetails} onPlay={handlePlay} />;
        }

        if (activeTab === 'theatre-help' || activeTab === 'theater-help') {
            return <TheatreHelpPage />;
        }

        if (activeTab === 'theatre' || activeTab === 'theater') {
            return (
                <TheatreView
                    onExit={() => {
                        const prev = lastNonModalUrlRef.current;
                        if (prev && prev !== '/theatre' && prev !== '/theater') {
                            navigate(prev);
                        } else {
                            handleTabChange('home');
                        }
                    }}
                />
            );
        }

        if (activeTab === 'account') {
            if (!isAuthenticated) return <Navigate to="/login" state={{ from: '/account' }} replace />;
            return <AccountSettings setActiveTab={handleTabChange} />;
        }

        // If currently playing content or viewing browse modal, do NOT redirect URL!
        if (isModalRoute) {
            return null;
        }

        return <Navigate to="/" replace />;
    };

    const isWatchRoute = Boolean(playingContent && location.pathname.startsWith('/watch/'));
    const hideBackgroundLayout = isWatchRoute || (isTv && Boolean(viewingContent && location.pathname.startsWith('/browse/')));

    // Move heavy website catalog data to ROM (IndexedDB) and clear from RAM while VideoPlayer is active
    useEffect(() => {
        if (isLoading) return;
        if (isWatchRoute) {
            setHeroItems([]);
            void hibernateCatalogToRom();
        } else {
            void restoreCatalogFromRom();
        }
    }, [isLoading, isWatchRoute, hibernateCatalogToRom, restoreCatalogFromRom]);

    if (isLoading) {
        return <Loader />;
    }

    const isAdmin = currentUser?.role === 'admin' || Boolean(currentUser?.email && PERMANENT_ADMINS.includes(currentUser.email));

    // Global Maintenance Mode Guard (Admins retain access to manage and review platform)
    if (settings?.maintenanceMode && !isAdmin) {
        return (
            <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col items-center justify-center p-6 text-center">
                <div className="w-20 h-20 rounded-2xl bg-brand-red/10 border border-brand-red/30 flex items-center justify-center mb-6 shadow-[0_0_50px_rgba(229,9,20,0.3)]">
                    <span className="text-4xl">🛠️</span>
                </div>
                <h1 className="text-3xl sm:text-4xl font-black mb-3 tracking-tight">System Under Maintenance</h1>
                <p className="text-gray-400 max-w-md text-base leading-relaxed mb-6">
                    {settings?.siteName || 'My Donkey'} is currently undergoing scheduled platform upgrades. We will be back online shortly!
                </p>
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate('/login')}
                        className="px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-semibold border border-white/10 transition"
                    >
                        Admin Sign In
                    </button>
                    <button
                        onClick={() => window.location.reload()}
                        className="px-5 py-2.5 rounded-lg bg-brand-red hover:bg-red-700 text-sm font-semibold transition shadow-lg shadow-brand-red/20"
                    >
                        Refresh Page
                    </button>
                </div>
            </div>
        );
    }

    // Guest Browsing Access Guard: if disabled by admin, require authentication to view catalog
    if (settings?.guestAccessEnabled === false && !isAuthenticated) {
        return <Navigate to="/login" replace />;
    }



    return (
        <div className="bg-[#141414] min-h-screen text-white font-sans selection:bg-red-600 selection:text-white">

            {/* Anime Intro Overlay */}
            {showAnimeIntro && <AnimeIntro mode={animeIntroMode} onComplete={handleIntroComplete} />}

            {!hideBackgroundLayout && activeTab !== 'theatre' && (
                <TopNav
                    activeTab={activeTab}
                    setTab={handleTabChange}
                    onSearch={() => handleTabChange('search')}
                    onUnlock={() => setShowUnlockModal(true)}
                    onLoginClick={() => navigate('/login')}
                    onDetails={handleDetails}
                />
            )}

            {!hideBackgroundLayout && (
                <main>
                    {renderContent()}
                </main>
            )}

            {!hideBackgroundLayout && activeTab !== 'theatre' && (
                <>
                    <Footer onNavigate={handleNavigate} />
                    <MobileNav activeTab={activeTab} setTab={handleTabChange} currentProfile={currentProfile} />
                </>
            )}

            {/* Deep link resolving modal skeleton */}
            {isModalRoute && (isResolvingModalContent || (location.pathname.startsWith('/browse/') && !viewingContent) || (location.pathname.startsWith('/watch/') && !playingContent)) && (
                <Loader variant={location.pathname.startsWith('/watch/') ? 'watch' : 'details'} />
            )}

            {!isWatchRoute && viewingContent && location.pathname.startsWith('/browse/') && (
                <ContentDetails
                    content={viewingContent}
                    onClose={handleCloseDetails}
                    onPlay={handlePlay}
                    onDetails={handleDetails}
                />
            )}

            {isWatchRoute && playingContent && (
                <ErrorBoundary
                    onClose={handleClosePlayer}
                    resetKey={playingContent.id}
                    title="Unable to Play This Title"
                    subtitle="The video player ran into an error loading this stream. Go back to the previous page or search for another movie or show."
                >
                    <VideoPlayer
                        key={playingContent.id}
                        content={playingContent}
                        onClose={handleClosePlayer}
                        onSelectContent={(nextItem) => handlePlay(nextItem, 'movie')}
                    />
                </ErrorBoundary>
            )}
            <UnlockContentModal
                isOpen={showUnlockModal}
                onClose={() => setShowUnlockModal(false)}
            />
            {showGenreModal && (
                <GenrePreferenceModal
                    isOpen={showGenreModal}
                    onClose={() => setShowGenreModal(false)}
                />
            )}

            {!isTv && activeTab !== 'theatre' && !location.pathname.startsWith('/watch/') && (
                <TheatreFAB onClick={() => handleTabChange('theatre')} />
            )}

        </div>
    );
};

const SitemapHandler = () => {
    const [xmlContent, setXmlContent] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const location = useLocation();

    useEffect(() => {
        const targetUrl = location.pathname || '/sitemap.xml';
        fetch(targetUrl, { cache: 'reload', headers: { Accept: 'application/xml, text/xml' } })
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.text();
            })
            .then(text => {
                if (text.startsWith('<?xml') || text.includes('<urlset') || text.includes('<sitemapindex')) {
                    setXmlContent(text);
                } else {
                    throw new Error('Received non-XML response');
                }
            })
            .catch(err => {
                setError(err.message);
            });
    }, [location.pathname]);

    if (error) {
        return (
            <div className="p-6 bg-[#0a0a0a] text-red-400 font-mono text-sm min-h-screen">
                Failed to load sitemap: {error}
            </div>
        );
    }

    if (!xmlContent) {
        return <Loader />;
    }

    return (
        <pre className="m-0 p-4 bg-white text-black font-mono text-xs whitespace-pre-wrap break-all min-h-screen">
            {xmlContent}
        </pre>
    );
};

const RobotsHandler = () => {
    const [content, setContent] = useState<string | null>(null);

    useEffect(() => {
        fetch('/robots.txt', { cache: 'reload' })
            .then(res => res.text())
            .then(text => setContent(text))
            .catch(() => setContent('User-agent: *\nAllow: /\nSitemap: https://www.mydonkey.in/sitemap.xml'));
    }, []);

    if (!content) return <Loader />;

    return (
        <pre className="m-0 p-4 bg-white text-black font-mono text-sm whitespace-pre-wrap min-h-screen">
            {content}
        </pre>
    );
};

const AppRoutes = () => {
    const { currentUser, isLoading, isAuthenticated } = useStore();
    const navigate = useNavigate();

    const isAlreadyLoggedIn = !isLoading && isAuthenticated && currentUser && !currentUser.isGuest;
    const isAdminUser = Boolean(
        isAuthenticated &&
        currentUser &&
        !currentUser.isGuest &&
        (currentUser.role === 'admin' || (currentUser.email && PERMANENT_ADMINS.includes(currentUser.email)))
    );

    return (
        <Routes>
            <Route path="/sitemap.xml" element={<SitemapHandler />} />
            <Route path="/sitemap-:slug" element={<SitemapHandler />} />
            <Route path="/robots.txt" element={<RobotsHandler />} />
            <Route
                path="/login"
                element={
                    isLoading ? (
                        <Loader variant="login" />
                    ) : isAlreadyLoggedIn ? (
                        <Navigate
                            to={(() => {
                                const raw = new URLSearchParams(window.location.search).get('redirect');
                                return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
                            })()}
                            replace
                        />
                    ) : (
                        <LoginPage />
                    )
                }
            />
            <Route path="/scan" element={<MobileScannerPage />} />
            <Route path="/app-auth" element={<AppAuthHandoffPage />} />
            <Route path="/adblocker" element={<AdblockerGuidePage />} />
            <Route path="/adblockers" element={<Navigate to="/adblocker" replace />} />
            <Route path="/sound-enhancements" element={<SoundEnhancementsPage />} />
            <Route path="/sound-enhancement" element={<Navigate to="/sound-enhancements" replace />} />
            <Route path="/support" element={<SupportHubPage />} />
            <Route path="/help" element={<Navigate to="/support" replace />} />
            <Route path="/help-center" element={<Navigate to="/support" replace />} />
            <Route path="/devices" element={<DevicesGuidePage />} />
            <Route path="/supported-devices" element={<Navigate to="/devices" replace />} />
            <Route path="/contact" element={<ContactDeskPage />} />
            <Route path="/contact-us" element={<Navigate to="/contact" replace />} />
            <Route path="/community-chat" element={<CommunityHelpChatPage />} />
            <Route path="/help-chat" element={<Navigate to="/community-chat" replace />} />
            <Route path="/community-help" element={<Navigate to="/community-chat" replace />} />
            <Route path="/chat-help" element={<Navigate to="/community-chat" replace />} />
            <Route path="/theatre-help" element={<TheatreHelpPage />} />
            <Route path="/theater-help" element={<Navigate to="/theatre-help" replace />} />
            <Route path="/cinema-help" element={<Navigate to="/theatre-help" replace />} />
            <Route
                path="/admin/*"
                element={
                    isLoading ? (
                        <Loader variant="admin" />
                    ) : isAdminUser ? (
                        <AdminLayout onExit={() => navigate('/')} />
                    ) : (
                        <Navigate to="/" replace />
                    )
                }
            />
            <Route path="/*" element={<MainLayout />} />
        </Routes>
    );
};

export default function AppNew() {
    return (
        <StoreProvider>
            <FontLoader />
            <ScrollToTop />
            <AppRoutes />
        </StoreProvider>
    );
}
