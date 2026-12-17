import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Search, Menu, X, User, LogOut, Settings, LayoutDashboard, ChevronRight, ChevronDown, Smartphone, Download, Loader2, Star, Play, Film, Armchair, Mic } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { searchTMDBMulti, tmdbPosterUrl, tmdbBackdropUrl, mapTMDBGenres } from '../services/tmdbService';
import { buildEmbedUrl } from '../utils/embedUrl';
import { saveContentTitle, setWebpageTitle } from '../utils/titleManager';
import { isTvDevice, startVoiceSearch } from '../utils/tvMode';
import { Content } from '../types';

interface TopNavProps {
    activeTab: string;
    setTab: (id: string) => void;
    onSearch: () => void;
    onUnlock: () => void;
    onDetails?: (item: Content) => void;
}

const TopNav: React.FC<TopNavProps & { onLoginClick?: () => void }> = ({ activeTab, setTab, onSearch, onUnlock, onLoginClick, onDetails }) => {
    const [isScrolled, setIsScrolled] = useState(false);
    const [isMobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [isProfileMenuOpen, setProfileMenuOpen] = useState(false);
    const [isSearchFocused, setIsSearchFocused] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<Partial<Content>[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [isVoiceListening, setIsVoiceListening] = useState(false);
    const isTv = isTvDevice();
    const stopVoiceRef = useRef<(() => void) | null>(null);

    const profileRef = useRef<HTMLDivElement>(null);
    const searchContainerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

    const { logout, currentUser, currentProfile, userProfiles, isInstallable, installPwa, content, settings } = useStore();
    const navigate = useNavigate();
    const location = useLocation();

    const activeAvatarUrl = currentProfile?.avatarUrl || userProfiles?.[0]?.avatarUrl || '/Mydonkey%20user.jpg';
    const activeProfileName = currentProfile?.name || userProfiles?.[0]?.name || currentUser?.name || 'Account';
    const [avatarFailed, setAvatarFailed] = useState(false);

    useEffect(() => {
        setAvatarFailed(false);
    }, [activeAvatarUrl]);

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 10);
        };
        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    // Lock body scroll while mobile drawer is open
    useEffect(() => {
        if (!isMobileMenuOpen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isMobileMenuOpen]);

    // Clean up debounce timer on unmount
    useEffect(() => {
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }
        };
    }, []);

    // Close dropdown & drawer on route change
    useEffect(() => {
        setIsDropdownOpen(false);
        setMobileMenuOpen(false);
    }, [location.pathname]);

    // --- Click Outside to Close ---
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
                setProfileMenuOpen(false);
            }
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    const handleNavClick = (id: string) => {
        setTab(id);
        setMobileMenuOpen(false);
        setIsDropdownOpen(false);
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setSearchQuery(val);

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        if (!val.trim()) {
            setSearchResults([]);
            setIsDropdownOpen(false);
            setIsSearching(false);
            return;
        }

        setIsDropdownOpen(true);
        setIsSearching(true);

        debounceTimerRef.current = setTimeout(async () => {
            try {
                const lower = val.toLowerCase().trim();

                // 1. Local catalog search (instant) - strictly match content name (title)
                const localMatches = (content || []).filter(c =>
                    Boolean(c.title && c.title.toLowerCase().includes(lower))
                );

                // 2. TMDB Multi Search
                let tmdbResults: any[] = [];
                try {
                    tmdbResults = await searchTMDBMulti(val);
                } catch (e) {
                    console.warn("TMDB dropdown search error:", e);
                }

                // 3. Map TMDB items
                const mappedTMDB: Partial<Content>[] = (tmdbResults || []).map(r => {
                    const releaseDate = r.release_date || r.first_air_date || '';
                    const year = releaseDate ? parseInt(releaseDate.split('-')[0]) : 0;
                    const effectiveType: 'movie' | 'tv' = r.media_type === 'tv' ? 'tv' : 'movie';
                    return {
                        id: `tmdb_${r.id}`,
                        tmdbId: r.id,
                        title: r.title || r.name || 'Untitled',
                        type: effectiveType,
                        poster_path: r.poster_path ? tmdbPosterUrl(r.poster_path, 'w342') : '',
                        backdrop_path: r.backdrop_path ? tmdbBackdropUrl(r.backdrop_path, 'w780') : '',
                        release_date: releaseDate,
                        year: year,
                        vote_average: r.vote_average || 0,
                        rating: r.vote_average ? String(r.vote_average) : '0',
                        youtubeId: '',
                        overview: r.overview || '',
                        genres: mapTMDBGenres(r.genre_ids || []),
                        allowPlayback: true,
                        isPublished: true
                    };
                });

                // 4. Combine & Deduplicate (prioritize local matches)
                const combined: Partial<Content>[] = [...localMatches];
                mappedTMDB.forEach(t => {
                    const existingIndex = combined.findIndex(c =>
                        (c.tmdbId && c.tmdbId === t.tmdbId) ||
                        (c.title && c.title.toLowerCase() === t.title?.toLowerCase())
                    );
                    if (existingIndex >= 0) {
                        combined[existingIndex] = { ...t, ...combined[existingIndex] };
                    } else {
                        combined.push(t);
                    }
                });

                // Rank results strictly by title relevance to what user typed
                combined.sort((a, b) => {
                    const aTitle = (a.title || '').toLowerCase().trim();
                    const bTitle = (b.title || '').toLowerCase().trim();
                    const aExact = aTitle === lower;
                    const bExact = bTitle === lower;
                    if (aExact && !bExact) return -1;
                    if (bExact && !aExact) return 1;
                    const aStarts = aTitle.startsWith(lower);
                    const bStarts = bTitle.startsWith(lower);
                    if (aStarts && !bStarts) return -1;
                    if (bStarts && !aStarts) return 1;
                    const aIncludes = aTitle.includes(lower);
                    const bIncludes = bTitle.includes(lower);
                    if (aIncludes && !bIncludes) return -1;
                    if (bIncludes && !aIncludes) return 1;
                    return 0;
                });

                setSearchResults(combined.slice(0, 8));
            } catch (err) {
                console.error("Search dropdown error:", err);
            } finally {
                setIsSearching(false);
            }
        }, 250);
    };

    const handleVoiceSearch = () => {
        if (isVoiceListening) {
            stopVoiceRef.current?.();
            stopVoiceRef.current = null;
            setIsVoiceListening(false);
            return;
        }
        stopVoiceRef.current = startVoiceSearch({
            onListeningChange: setIsVoiceListening,
            onResult: (transcript) => {
                setSearchQuery(transcript);
                setIsDropdownOpen(false);
                navigate(`/search?q=${encodeURIComponent(transcript)}`);
            },
            onError: (msg) => {
                navigate('/search');
                alert(msg);
            },
        });
    };

    const handleSelectResult = (item: Partial<Content>) => {
        setIsDropdownOpen(false);
        setIsSearchFocused(false);
        searchInputRef.current?.blur();

        const localMatch = content?.find(c => (item.tmdbId && c.tmdbId === item.tmdbId) || (item.id && c.id === item.id));
        if (localMatch) {
            setWebpageTitle(localMatch.title);
            saveContentTitle(localMatch.id, localMatch.title);
            if (onDetails) {
                onDetails(localMatch);
            } else {
                const titleParam = (localMatch.title && localMatch.title !== 'undefined' && localMatch.title !== 'null') ? `?title=${encodeURIComponent(localMatch.title.trim())}` : '';
                navigate(`/browse/${localMatch.id}${titleParam}`, { state: { item: localMatch } });
            }
            return;
        }

        const immediateType: 'movie' | 'tv' = (item.type as 'movie' | 'tv') || 'movie';
        const streamId = String(item.tmdbId || item.id || '');
        const immediateContent: Content = {
            id: (item.id && !item.id.startsWith('tmdb_')) ? item.id : `tmdb_${item.tmdbId}`,
            tmdbId: item.tmdbId,
            title: item.title || 'Untitled',
            type: immediateType,
            poster_path: item.poster_path || '',
            backdrop_path: item.backdrop_path || '',
            release_date: item.release_date || '',
            year: item.year || (item.release_date ? parseInt(item.release_date.split('-')[0]) : 0),
            vote_average: item.vote_average || 0,
            rating: item.rating ? String(item.rating) : (item.vote_average ? String(item.vote_average) : '0'),
            youtubeId: item.youtubeId || '',
            overview: item.overview || '',
            genres: item.genres || [],
            videoUrl: buildEmbedUrl(streamId, immediateType, settings),
            allowPlayback: true,
            isPublished: true,
            createdAt: new Date().toISOString()
        };

        if (immediateContent.title && immediateContent.title !== 'undefined' && immediateContent.title !== 'null') {
            setWebpageTitle(immediateContent.title);
            saveContentTitle(immediateContent.id, immediateContent.title);
        }

        if (onDetails) {
            onDetails(immediateContent);
        } else {
            const titleParam = (immediateContent.title && immediateContent.title !== 'undefined' && immediateContent.title !== 'null') ? `?title=${encodeURIComponent(immediateContent.title.trim())}` : '';
            navigate(`/browse/${immediateContent.id}${titleParam}`, { state: { item: immediateContent } });
        }
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (searchResults.length > 0) {
            handleSelectResult(searchResults[0]);
        }
    };

    const handleSearchIconClick = () => {
        if (searchInputRef.current) {
            searchInputRef.current.focus();
        }
        if (searchQuery.trim()) {
            setIsDropdownOpen(true);
        }
    };

    const handleClearSearch = (e?: React.MouseEvent) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        setSearchQuery('');
        setSearchResults([]);
        setIsDropdownOpen(false);
        setIsSearching(false);
        searchInputRef.current?.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
            setIsDropdownOpen(false);
            if (searchQuery) {
                handleClearSearch();
            } else {
                searchInputRef.current?.blur();
            }
        }
    };

    const isAdmin = Boolean(currentUser && !currentUser.isGuest && currentUser.role === 'admin');

    return (
        <nav
            style={{ top: 0 }}
            className={`fixed top-0 left-0 right-0 z-[100] pt-safe px-safe transition-all duration-300 ${isScrolled ? 'bg-black/85 backdrop-blur-xl border-b border-white/[0.06] shadow-lg' : 'bg-gradient-to-b from-black/95 via-black/50 to-transparent'}`}
        >
            {settings?.announcementBanner?.trim() && (
                <aside aria-label="Site announcement" className="w-full bg-gradient-to-r from-red-700 via-brand-red to-red-700 text-white text-xs font-semibold py-2.5 px-4 text-center tracking-wide flex items-center justify-center gap-2 border-b border-red-500/30 shadow-md">
                    <span className="inline-block animate-pulse">📢</span>
                    <span>{settings.announcementBanner}</span>
                </aside>
            )}
            <div className="max-w-[1920px] mx-auto px-3 sm:px-6 md:px-8 xl:px-10 h-16 md:h-20 flex items-center justify-between gap-2 lg:gap-4">

                {/* Logo & Desktop Links */}
                <div className="flex items-center gap-2.5 sm:gap-3 md:gap-4 lg:gap-5 xl:gap-7 min-w-0">
                    <div
                        className="cursor-pointer flex items-center gap-2 shrink-0 group select-none"
                        onClick={() => handleNavClick('home')}
                        title="My Donkey Home"
                    >
                        <img
                            src="/logo.png"
                            onError={(e) => {
                                const target = e.currentTarget;
                                if (!target.src.includes('cloudinary')) {
                                    target.src = 'https://res.cloudinary.com/dpba1gvra/image/upload/v1770155013/logo_mgcysp.png';
                                }
                            }}
                            className="h-8 sm:h-9 md:h-10 lg:h-11 w-auto object-contain drop-shadow-[0_2px_12px_rgba(229,9,20,0.5)] transition-transform group-hover:scale-105"
                            alt="MY DONKEY Logo"
                        />

                    </div>

                    <div className="hidden lg:flex items-center gap-1.5 xl:gap-2.5 2xl:gap-3.5 shrink-0">
                        {[
                            { id: 'home', label: 'Home' },
                            { id: 'tv', label: 'TV Shows' },
                            { id: 'movies', label: 'Movies' },
                            { id: 'categories', label: 'Categories' },
                            { id: 'anime', label: 'Anime' },
                            ...(!isTv ? [
                                { id: 'theatre', label: '3D Theatre' },
                                { id: 'my-list', label: 'My List' },
                            ] : []),
                        ].map(item => {
                            const isActive = activeTab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => handleNavClick(item.id)}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`text-xs xl:text-sm font-bold transition-all duration-300 relative px-3 py-1.5 xl:px-4 xl:py-2 rounded-full group shrink-0 whitespace-nowrap cursor-pointer
                                        ${isActive
                                            ? 'bg-white text-black font-extrabold shadow-[0_0_20px_rgba(255,255,255,0.5)] scale-105 border-2 border-brand-red ring-2 ring-brand-red/40'
                                            : 'bg-white/5 text-gray-300 border border-white/10 hover:bg-white/10 hover:border-white/30 hover:text-white hover:shadow-[0_0_15px_rgba(255,255,255,0.1)] hover:scale-105'
                                        }
                                    `}
                                >
                                    <span className="relative z-10 flex items-center gap-1.5">
                                        {item.id === 'theatre' && <Armchair size={14} className={isActive ? "text-black inline-block" : "text-gray-300 inline-block group-hover:text-white"} />}
                                        {item.label}
                                    </span>
                                    {isActive && (
                                        <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-brand-red rounded-full" />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Right Actions */}
                <div className="flex items-center gap-1.5 sm:gap-2.5 md:gap-3.5 shrink-0">
                    {/* Search Container with Instant Dropdown Results */}
                    <div ref={searchContainerRef} className="relative shrink-0">
                        <form
                            onSubmit={handleSearchSubmit}
                            role="search"
                            aria-label="Site search"
                            className={`relative flex items-center transition-all duration-300 rounded-full border backdrop-blur-md group
                                ${isSearchFocused || searchQuery
                                    ? 'w-44 sm:w-52 md:w-60 lg:w-52 xl:w-72 bg-zinc-950/95 border-brand-red shadow-[0_0_20px_rgba(229,9,20,0.35)]'
                                    : 'w-28 xs:w-36 sm:w-44 md:w-48 lg:w-40 xl:w-56 bg-zinc-900/90 hover:bg-zinc-850 border-white/25 hover:border-white/40 shadow-inner'
                                }
                                h-9 md:h-10 px-2.5 sm:px-3
                            `}
                        >
                            <button
                                type="button"
                                onClick={handleSearchIconClick}
                                className="text-gray-300 group-hover:text-white group-focus-within:text-brand-red transition-colors flex-shrink-0 p-0.5"
                                aria-label="Search"
                                title="Search"
                            >
                                <Search size={18} className="transition-transform group-hover:scale-110" />
                            </button>
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={searchQuery}
                                onChange={handleInputChange}
                                onFocus={() => {
                                    setIsSearchFocused(true);
                                    if (searchQuery.trim()) setIsDropdownOpen(true);
                                }}
                                onBlur={() => setIsSearchFocused(false)}
                                onKeyDown={handleKeyDown}
                                placeholder="Search movies, TV shows..."
                                aria-label="Search query"
                                className="w-full bg-transparent text-white text-xs md:text-sm pl-2 pr-1 focus:outline-none placeholder-gray-300 font-medium tracking-wide"
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck="false"
                            />
                            {isSearching ? (
                                <Loader2 size={16} className="text-brand-red animate-spin flex-shrink-0" />
                            ) : searchQuery ? (
                                <button
                                    type="button"
                                    onClick={handleClearSearch}
                                    className="text-gray-400 hover:text-white hover:bg-white/20 p-1 rounded-full transition-colors flex-shrink-0 cursor-pointer"
                                    aria-label="Clear search"
                                    title="Clear"
                                >
                                    <X size={14} />
                                </button>
                            ) : null}
                            <button
                                type="button"
                                onClick={handleVoiceSearch}
                                className={`ml-1 p-1.5 rounded-full transition-all flex-shrink-0 cursor-pointer ${
                                    isVoiceListening
                                        ? 'bg-brand-red text-white animate-pulse shadow-[0_0_12px_rgba(229,9,20,0.8)]'
                                        : 'text-gray-300 hover:text-white hover:bg-white/15'
                                }`}
                                aria-label="Search with microphone"
                                title={isVoiceListening ? 'Listening... Tap to stop' : 'Voice Search'}
                            >
                                <Mic size={15} />
                            </button>
                        </form>

                        {/* Dropdown Results Panel */}
                        {isDropdownOpen && searchQuery.trim().length > 0 && (
                            <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-full mt-2 sm:w-[420px] md:w-[460px] bg-[#0e0e0e]/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.95),0_0_30px_rgba(229,9,20,0.2)] overflow-hidden z-[300] animate-in fade-in slide-in-from-top-2 duration-200 overscroll-contain">
                                {/* Header */}
                                <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-white/5">
                                    <span className="text-xs font-semibold text-gray-300">
                                        {isSearching ? 'Searching...' : searchResults.length > 0 ? `${searchResults.length} Titles Found` : 'Search Results'}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setIsDropdownOpen(false)}
                                        className="text-gray-400 hover:text-white p-1.5 rounded-md hover:bg-white/10 transition active:scale-90"
                                        aria-label="Close dropdown"
                                    >
                                        <X size={14} />
                                    </button>
                                </div>

                                {/* Results List */}
                                <div className="max-h-[65dvh] sm:max-h-[380px] overflow-y-auto overscroll-contain p-2 space-y-1 divide-y divide-white/5 custom-scrollbar">
                                    {isSearching && searchResults.length === 0 ? (
                                        <div className="py-10 flex flex-col items-center justify-center text-gray-400 gap-2">
                                            <Loader2 size={24} className="animate-spin text-brand-red" />
                                            <span className="text-xs">Searching catalog & TMDB...</span>
                                        </div>
                                    ) : searchResults.length > 0 ? (
                                        searchResults.map((item, idx) => {
                                            const poster = item.poster_path || '';
                                            const rating = item.vote_average ? item.vote_average.toFixed(1) : null;
                                            const isSeries = item.type === 'tv';
                                            const isAnime = item.genres?.some(g => g.toLowerCase().includes('anime'));
                                            const displayType = isAnime ? 'Anime' : isSeries ? 'Series' : 'Movie';

                                            return (
                                                <div
                                                    key={item.id || item.tmdbId || idx}
                                                    onClick={() => handleSelectResult(item)}
                                                    className="flex items-center gap-3 p-2 hover:bg-white/10 rounded-xl cursor-pointer transition-all duration-150 group relative pt-2"
                                                >
                                                    {/* Poster Thumbnail */}
                                                    <div className="relative w-11 h-16 sm:w-12 sm:h-18 flex-shrink-0 rounded-md overflow-hidden bg-neutral-900 shadow-md">
                                                        {poster ? (
                                                            <img
                                                                src={poster}
                                                                alt={item.title || 'Poster'}
                                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                                                loading="lazy"
                                                            />
                                                        ) : (
                                                            <div className="w-full h-full flex items-center justify-center text-gray-600">
                                                                <Film size={20} />
                                                            </div>
                                                        )}
                                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                            <div className="w-6 h-6 rounded-full bg-brand-red flex items-center justify-center text-white shadow-lg">
                                                                <Play size={10} className="fill-white ml-0.5" />
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Meta Info */}
                                                    <div className="flex-1 min-w-0">
                                                        <div className="font-bold text-sm text-white truncate group-hover:text-brand-red transition-colors">
                                                            {item.title}
                                                        </div>
                                                        <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-400">
                                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider ${isAnime
                                                                    ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
                                                                    : isSeries
                                                                        ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                                                                        : 'bg-red-500/20 text-red-300 border border-red-500/30'
                                                                }`}>
                                                                {displayType}
                                                            </span>
                                                            {item.year ? <span>{item.year}</span> : null}
                                                            {rating && parseFloat(rating) > 0 ? (
                                                                <span className="flex items-center gap-0.5 text-amber-400 font-semibold">
                                                                    <Star size={11} className="fill-amber-400 text-amber-400" />
                                                                    {rating}
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                        {item.genres && item.genres.length > 0 ? (
                                                            <div className="text-[10px] text-gray-400 truncate mt-0.5">
                                                                {item.genres.slice(0, 3).join(' • ')}
                                                            </div>
                                                        ) : item.overview ? (
                                                            <div className="text-[10px] text-gray-400 truncate mt-0.5">
                                                                {item.overview}
                                                            </div>
                                                        ) : null}
                                                    </div>

                                                    <ChevronRight size={16} className="text-gray-500 group-hover:text-white transition-colors flex-shrink-0" />
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="py-8 text-center px-4">
                                            <p className="text-sm font-medium text-gray-300">No matches found for &ldquo;{searchQuery}&rdquo;</p>
                                            <p className="text-xs text-gray-500 mt-1">Try checking your spelling or searching for another title.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {currentUser ? (
                        <>
                            {/* Profile / Account Nav & Dropdown */}
                            <div className="relative flex items-center gap-0.5 sm:gap-1 shrink-0" ref={profileRef}>
                                <button
                                    onClick={() => {
                                        setProfileMenuOpen(false);
                                        handleNavClick('account');
                                    }}
                                    className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-gray-200 hover:text-white transition-all cursor-pointer shadow-sm group active:scale-95 shrink-0"
                                    title="Go to Account & Settings"
                                >
                                    <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-brand-red to-amber-500 flex items-center justify-center text-white shrink-0 overflow-hidden shadow-inner border border-white/20">
                                        {activeAvatarUrl && !avatarFailed ? (
                                            <img
                                                src={activeAvatarUrl}
                                                referrerPolicy="no-referrer"
                                                className="w-full h-full object-cover"
                                                alt={activeProfileName}
                                                onError={() => setAvatarFailed(true)}
                                            />
                                        ) : (
                                            <User size={14} className="text-white" />
                                        )}
                                    </div>
                                    <span className="text-xs font-bold hidden md:inline-block max-w-[80px] truncate">
                                        {activeProfileName.split(' ')[0]}
                                    </span>
                                </button>
                                <button
                                    onClick={() => setProfileMenuOpen(!isProfileMenuOpen)}
                                    className="text-gray-400 hover:text-white p-1 rounded-full hover:bg-white/10 transition cursor-pointer shrink-0"
                                    aria-label="Toggle profile menu"
                                    title="Account Quick Menu"
                                >
                                    <ChevronDown size={14} className={`transition-transform duration-200 ${isProfileMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isProfileMenuOpen && (
                                    <div className="absolute top-12 right-0 w-56 bg-cinema-black/95 backdrop-blur-xl border border-white/10 rounded-lg shadow-2xl py-2 animate-in slide-in-from-top-2 z-50">
                                        <div className="px-4 py-3 border-b border-white/10 mb-2 flex items-center gap-3">
                                            <div className="w-9 h-9 rounded-full bg-white/10 overflow-hidden shrink-0 flex items-center justify-center border border-white/15">
                                                {activeAvatarUrl && !avatarFailed ? (
                                                    <img
                                                        src={activeAvatarUrl}
                                                        referrerPolicy="no-referrer"
                                                        alt={activeProfileName}
                                                        className="w-full h-full object-cover"
                                                        onError={() => setAvatarFailed(true)}
                                                    />
                                                ) : (
                                                    <User size={16} className="text-gray-300" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="font-bold text-sm truncate text-white">{activeProfileName || currentUser?.email?.split('@')[0]}</div>
                                                <div className="text-[10px] text-gray-500 truncate">{currentUser?.email}</div>
                                            </div>
                                        </div>

                                        {isAdmin && (
                                            <button onClick={() => handleNavClick('admin')} className="w-full flex items-center gap-3 px-4 py-2 text-sm hover:bg-white/10 transition text-brand-red font-bold">
                                                <LayoutDashboard size={18} /> Admin Panel
                                            </button>
                                        )}

                                        <button onClick={() => handleNavClick('account')} className="w-full flex items-center gap-3 px-4 py-2 text-sm hover:bg-white/10 transition text-gray-300 hover:text-white">
                                            <User size={18} /> Account
                                        </button>
                                        <div className="border-t border-white/10 mt-2 pt-2">
                                            <button onClick={logout} className="w-full flex items-center gap-3 px-4 py-2 text-sm hover:bg-white/10 transition text-gray-400 hover:text-white">
                                                <LogOut size={18} /> Sign Out
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </>
                    ) : (
                        <button
                            onClick={onLoginClick}
                            className="bg-brand-red hover:bg-red-700 text-white px-3 sm:px-3.5 py-1.5 rounded-full font-bold text-xs flex items-center gap-1.5 transition active:scale-95 shadow-md shadow-brand-red/25 cursor-pointer shrink-0 whitespace-nowrap"
                            title="Account Sign In"
                        >
                            <User size={14} />
                            <span>Sign In</span>
                        </button>
                    )}

                    <button
                        onClick={() => setMobileMenuOpen(true)}
                        className="lg:hidden text-white p-2 -mr-1 rounded-full hover:bg-white/10 active:scale-90 transition shrink-0"
                        aria-label="Open mobile menu"
                    >
                        <Menu size={22} />
                    </button>
                </div>
            </div>

            {/* Mobile Sidebar Navigation */}
            {
                isMobileMenuOpen && (
                    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[200] lg:hidden animate-in fade-in duration-200">
                        <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
                        <div className="absolute right-0 top-0 bottom-0 w-[84%] max-w-sm bg-[#09090d]/95 backdrop-blur-2xl border-l border-white/10 px-6 pt-safe pb-safe flex flex-col shadow-2xl overflow-y-auto overscroll-contain animate-in slide-in-from-right duration-250">
                            <div className="flex justify-between items-center py-5 mb-4 border-b border-white/10">
                                <span className="font-black text-brand-red text-2xl tracking-tighter">MY DONKEY</span>
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setMobileMenuOpen(false);
                                    }}
                                    className="text-gray-400 hover:text-white p-2 -mr-2 rounded-full hover:bg-white/10 active:scale-90 transition"
                                    aria-label="Close menu"
                                >
                                    <X size={26} />
                                </button>
                            </div>

                            <div className="flex-1 space-y-1.5 py-2">
                                {[
                                    { id: 'home', label: 'Home' },
                                    { id: 'movies', label: 'Movies' },
                                    { id: 'tv', label: 'TV Shows' },
                                    { id: 'categories', label: 'Categories' },
                                    { id: 'anime', label: 'Anime' },
                                    ...(!isTv ? [{ id: 'theatre', label: '3D Theatre' }] : []),
                                    { id: 'search', label: 'Search' },
                                    ...(!isTv ? [{ id: 'my-list', label: 'My List' }] : []),
                                    { id: 'support', label: 'Help & Support' },
                                ].map(item => (
                                    <button
                                        key={item.id}
                                        onClick={() => handleNavClick(item.id)}
                                        className={`w-full text-left text-xl font-bold py-3 px-4 rounded-xl transition active:scale-[0.98] flex items-center justify-between ${activeTab === item.id ? 'bg-white/10 text-white border-l-4 border-brand-red' : 'text-gray-300 hover:text-white hover:bg-white/5'}`}
                                    >
                                        <span>{item.label}</span>
                                        <ChevronRight size={18} className={activeTab === item.id ? 'text-brand-red' : 'text-gray-600'} />
                                    </button>
                                ))}
                            </div>

                            <div className="space-y-3 py-6 border-t border-white/10">
                                {isInstallable && (
                                    <button onClick={() => { installPwa(); setMobileMenuOpen(false); }} className="w-full flex items-center gap-3 px-4 py-3 bg-gradient-to-r from-brand-red/20 to-transparent border border-brand-red/30 rounded-xl active:scale-[0.98] transition">
                                        <Smartphone size={20} className="text-brand-red" />
                                        <div className="text-left">
                                            <div className="text-white font-bold text-sm">Install App</div>
                                            <div className="text-[11px] text-gray-400">Add to Home Screen</div>
                                        </div>
                                    </button>
                                )}

                                {currentUser ? (
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <button onClick={() => handleNavClick('account')} className="w-full text-center font-bold text-gray-200 hover:text-white bg-white/5 border border-white/10 px-4 py-2.5 rounded-xl active:scale-95 transition text-sm">Account</button>
                                        <button onClick={logout} className="w-full text-center font-bold text-brand-red bg-brand-red/10 border border-brand-red/25 px-4 py-2.5 rounded-xl active:scale-95 transition text-sm">Sign Out</button>
                                    </div>
                                ) : (
                                    <button onClick={onLoginClick} className="w-full text-center font-bold text-white bg-brand-red hover:bg-red-700 px-4 py-3 rounded-xl active:scale-95 transition">Sign In</button>
                                )}
                            </div>
                        </div>
                    </div>
                )
            }
        </nav >
    );
};

export default TopNav;