import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PlayCircle, Info, Volume2, VolumeX, ChevronLeft, ChevronRight } from 'lucide-react';
import { Content } from '../types';
import { useStore } from '../context/StoreContext';

interface HeroBannerProps {
    /** Support both single item (legacy) and multi-item carousel */
    item?: Content;
    items?: Content[];
    onDetails: (item: Content) => void;
    onPlay: (item: Content) => void;
}

const AUTO_ADVANCE_MS = 7000;

const HeroBanner: React.FC<HeroBannerProps> = ({ item, items, onDetails, onPlay }) => {
    const { settings, currentUser } = useStore();

    // Normalise to array
    const slides: Content[] = items && items.length > 0 ? items : (item ? [item] : []);

    const [activeIdx, setActiveIdx] = useState(0);
    const safeActiveIdx = slides.length > 0 ? activeIdx % slides.length : 0;
    const [loadedSlides, setLoadedSlides] = useState<Set<number>>(() => new Set([0]));
    const [showVideo, setShowVideo] = useState(false);
    const [videoPlaying, setVideoPlaying] = useState(false);
    // Permanent mute: background trailer must never play sound or music
    const isMuted = true;
    const [isPaused, setIsPaused] = useState(false);
    const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
    const [swipeOffset, setSwipeOffset] = useState(0);
    const playerRef = useRef<any>(null);
    const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const shouldAutoplay = isMobile
        ? (currentUser?.autoplayEnabled === true)
        : (currentUser?.autoplayEnabled !== false);

    const currentItem = slides[safeActiveIdx] ?? null;

    // Reset index smoothly if the hero items pool changes completely
    const slidesSignature = slides.map(s => s.id).join(',');
    useEffect(() => {
        setActiveIdx(0);
    }, [slidesSignature]);

    // Track active and adjacent slides to load images on demand without blocking initial boot
    useEffect(() => {
        setLoadedSlides(prev => {
            const next = new Set(prev);
            next.add(activeIdx);
            if (slides.length > 1) {
                next.add((activeIdx + 1) % slides.length);
            }
            return next;
        });
    }, [activeIdx, slides.length]);

    // ── Helpers ────────────────────────────────────────────────────────────

    const destroyPlayer = () => {
        if (playerRef.current) {
            try { playerRef.current.destroy(); } catch (_) { }
            playerRef.current = null;
        }
    };

    const resetVideoState = () => {
        setShowVideo(false);
        setVideoPlaying(false);
        destroyPlayer();
    };

    const goTo = useCallback((idx: number) => {
        const target = (idx + slides.length) % slides.length;
        setShowVideo(false);
        setVideoPlaying(false);
        destroyPlayer();
        setActiveIdx(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slides.length]);

    const goNext = useCallback(() => goTo(activeIdx + 1), [goTo, activeIdx]);
    const goPrev = useCallback(() => goTo(activeIdx - 1), [goTo, activeIdx]);

    const goNextRef = useRef(goNext);
    goNextRef.current = goNext;

    // ── Auto-advance ──────────────────────────────────────────────────────
    // When a trailer starts playing, pause auto-advance and let it play until it ends.
    // When the trailer finishes (e.data === 0), it advances to the next card immediately.
    useEffect(() => {
        if (slides.length <= 1 || isPaused || videoPlaying || (showVideo && currentItem?.youtubeId)) return;
        if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
        autoTimerRef.current = setTimeout(goNext, AUTO_ADVANCE_MS);
        return () => { if (autoTimerRef.current) clearTimeout(autoTimerRef.current); };
    }, [activeIdx, isPaused, videoPlaying, showVideo, currentItem?.youtubeId, goNext, slides.length]);

    // Failsafe: if trailer fails to start within 8 seconds of showVideo, fallback advance
    useEffect(() => {
        if (!showVideo || videoPlaying || !currentItem?.youtubeId) return;
        const failsafe = setTimeout(() => {
            if (!videoPlaying) {
                setShowVideo(false);
                if (slides.length > 1 && !isPaused) {
                    goNextRef.current();
                }
            }
        }, 8000);
        return () => clearTimeout(failsafe);
    }, [showVideo, videoPlaying, currentItem?.youtubeId, slides.length, isPaused]);

    // Helper to check if video player is currently active on the page
    const isVideoPlayerActive = () => {
        return typeof document !== 'undefined' && (
            document.body.classList.contains('video-player-active') ||
            window.location.pathname.startsWith('/watch/')
        );
    };

    // Listen for VideoPlayer mounting or navigation to /watch/ to immediately stop background trailer
    useEffect(() => {
        const handlePlayerState = () => {
            if (isVideoPlayerActive()) {
                resetVideoState();
            }
        };

        handlePlayerState();
        const observer = new MutationObserver(handlePlayerState);
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        window.addEventListener('popstate', handlePlayerState);

        return () => {
            observer.disconnect();
            window.removeEventListener('popstate', handlePlayerState);
        };
    }, []);

    // ── Trailer autoplay ──────────────────────────────────────────────────

    useEffect(() => {
        if (!currentItem) return;
        resetVideoState();
        if (!shouldAutoplay || isVideoPlayerActive()) return;
        const timer = setTimeout(() => {
            if (!isVideoPlayerActive()) {
                setShowVideo(true);
            }
        }, 3000);
        return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeIdx, shouldAutoplay]);

    useEffect(() => {
        if (!showVideo || !currentItem?.youtubeId || isVideoPlayerActive()) return;

        const initPlayer = () => {
            if (window.YT && window.YT.Player) {
                destroyPlayer();
                playerRef.current = new window.YT.Player('hero-player', {
                    host: 'https://www.youtube.com',
                    videoId: currentItem.youtubeId,
                    width: '100%',
                    height: '100%',
                    playerVars: {
                        autoplay: 1, controls: 0, mute: 1, start: 0,
                        loop: 0,
                        modestbranding: 1, playsinline: 1, rel: 0,
                        iv_load_policy: 3, disablekb: 1, fs: 0, enablejsapi: 1,
                    },
                    events: {
                        onReady: (e: any) => {
                            // Enforce permanent mute
                            try {
                                e.target.mute();
                                e.target.setVolume(0);
                            } catch (_) { }
                            e.target.playVideo();
                        },
                        onStateChange: (e: any) => {
                            // Keep permanently muted even if external commands try to unmute
                            try {
                                e.target.mute();
                                e.target.setVolume(0);
                            } catch (_) { }

                            // YT.PlayerState.PLAYING = 1
                            if (e.data === 1) {
                                setVideoPlaying(true);
                            }
                            // YT.PlayerState.ENDED = 0: Trailer ended naturally -> advance to next card!
                            if (e.data === 0) {
                                setVideoPlaying(false);
                                setShowVideo(false);
                                goNextRef.current();
                            }
                        },
                        onError: () => {
                            setVideoPlaying(false);
                            setShowVideo(false);
                            if (slides.length > 1 && !isPaused) {
                                setTimeout(() => { goNextRef.current(); }, 1500);
                            }
                        },
                    },
                });
            }
        };

        if (window.YT && window.YT.Player) {
            initPlayer();
        } else {
            setTimeout(initPlayer, 1000);
        }

        return destroyPlayer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showVideo, currentItem?.youtubeId]);

    // ── Touch swipe (directional lock so vertical page scroll never triggers slide switch) ──

    const handleTouchStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        setTouchStart({ x: t.clientX, y: t.clientY });
        setSwipeOffset(0);
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        if (!touchStart || slides.length <= 1) return;
        const t = e.touches[0];
        const diffX = t.clientX - touchStart.x;
        const diffY = t.clientY - touchStart.y;
        // Only apply subtle live horizontal feedback when gesture is clearly horizontal
        if (Math.abs(diffX) > 12 && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
            setSwipeOffset(Math.max(-60, Math.min(60, diffX * 0.35)));
        }
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (!touchStart) return;
        const t = e.changedTouches[0];
        const diffX = touchStart.x - t.clientX;
        const diffY = touchStart.y - t.clientY;
        if (slides.length > 1 && Math.abs(diffX) > 42 && Math.abs(diffX) > Math.abs(diffY) * 1.25) {
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate(8);
            }
            diffX > 0 ? goNext() : goPrev();
        }
        setTouchStart(null);
        setSwipeOffset(0);
    };

    // ── Mute toggle ────────────────────────────────────────────────────────

    const handleMuteToggle = () => {
        // Enforce permanent mute
        if (playerRef.current?.mute) {
            playerRef.current.mute();
            playerRef.current.setVolume?.(0);
        }
    };

    if (!currentItem) return null;

    const isOriginal = currentItem.tags?.includes('Original');
    const ratingScore = currentItem.vote_average ? currentItem.vote_average.toFixed(1) : '';

    return (
        <div
            className="relative w-full overflow-hidden group bg-cinema-black h-[64dvh] min-h-[430px] max-h-[600px] md:h-[75vh] md:max-h-none lg:h-[85vh] select-none touch-pan-y"
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={() => { setTouchStart(null); setSwipeOffset(0); }}
        >
            {/* ── Slides (stacked, cross-fade) ─────────────────────────── */}
            {slides.map((slide, idx) => {
                const shouldRender = idx === 0 || loadedSlides.has(idx) || idx === activeIdx;
                const isCurrent = idx === activeIdx;
                const mobileImg = slide.poster_path_mobile || slide.poster_path;
                const desktopImg = slide.backdrop_path || slide.poster_path;
                const fallbackImg = '/logo.png';

                return (
                    <div
                        key={slide.id + idx}
                        className={`absolute inset-0 transition-opacity duration-700 ${
                            isCurrent
                                ? (videoPlaying ? 'opacity-0 pointer-events-none z-0 invisible' : 'opacity-100 z-10 visible')
                                : 'opacity-0 z-0 pointer-events-none invisible'
                        }`}
                    >
                        {shouldRender && (
                            <picture className="w-full h-full block">
                                {desktopImg && (
                                    <source media="(min-width: 768px)" srcSet={desktopImg} />
                                )}
                                <img
                                    src={mobileImg || desktopImg || fallbackImg}
                                    className={`w-full h-full ${(mobileImg || desktopImg) ? 'object-cover' : 'object-contain p-12 bg-black'}`}
                                    alt={slide.title}
                                    loading={idx === 0 ? 'eager' : 'lazy'}
                                    fetchPriority={idx === 0 ? 'high' : 'auto'}
                                    decoding="async"
                                    width={1280}
                                    height={720}
                                    style={{ aspectRatio: '16/9' }}
                                    onError={(e) => {
                                        const t = e.currentTarget;
                                        if (!t.src.endsWith('/logo.png')) {
                                            t.src = '/logo.png';
                                            t.className = "w-full h-full object-contain p-12 bg-black";
                                        }
                                    }}
                                />
                            </picture>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-cinema-black via-cinema-black/20 to-transparent md:bg-gradient-to-r md:from-black md:via-black/40 md:to-transparent" />
                    </div>
                );
            })}

            {/* ── YouTube player ────────────────────────────────────────── */}
            {showVideo && currentItem.youtubeId && (
                <div className={`absolute inset-0 z-20 overflow-hidden pointer-events-none transition-opacity duration-700 ${videoPlaying ? 'opacity-100' : 'opacity-0'}`}>
                    <div className="w-[135%] h-[135%] absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-100">
                        <div id="hero-player" className="w-full h-full" />
                    </div>
                </div>
            )}

            {/* ── Gradient overlays ─────────────────────────────────────── */}
            <div className="absolute inset-0 bg-gradient-to-t from-cinema-black via-cinema-black/30 to-transparent z-30" />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-cinema-black to-transparent z-30" />

            {/* ── Content overlay ───────────────────────────────────────── */}
            <div
                className="absolute bottom-0 left-0 right-0 z-40 px-5 sm:px-6 md:px-12 lg:px-16 pb-8 md:pb-12 pointer-events-none transition-transform duration-150 ease-out"
                style={swipeOffset ? { transform: `translate3d(${swipeOffset}px, 0, 0)` } : undefined}
            >
                <div className="max-w-4xl flex items-end justify-between">
                    <div className={`max-w-2xl space-y-3 md:space-y-4 pointer-events-auto transition-opacity duration-700 ${videoPlaying ? 'opacity-50 group-hover:opacity-100' : 'opacity-100'}`}>
                        {isOriginal && (
                            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-left duration-700">
                                <img src="/logo.png" className="h-5 w-auto object-contain" alt="Logo" />
                                <div className="text-gray-300 text-xs font-bold tracking-widest">ORIGINAL</div>
                            </div>
                        )}

                        <h1
                            className="text-3xl md:text-5xl lg:text-7xl font-black text-white leading-none drop-shadow-2xl animate-fade-up"
                            style={{ fontFamily: 'var(--font-hero)' }}
                        >
                            {currentItem.title}
                        </h1>

                        <div className="flex flex-wrap items-center gap-2 md:gap-4 text-white font-medium text-sm md:text-base animate-fade-up delay-100 opacity-0">
                            {ratingScore && (
                                <span className="text-green-400 font-bold">{ratingScore}/10 Rating</span>
                            )}
                            <span>{currentItem.release_date ? currentItem.release_date.split('-')[0] : ''}</span>
                            {currentItem.rating && <span className="bg-gray-800 px-2 py-0.5 rounded border border-gray-600 text-xs">{currentItem.rating}</span>}
                            <span className="bg-brand-red/20 text-brand-red border border-brand-red px-2 py-0.5 rounded text-xs">{currentItem.resolution || '4K'}</span>
                            {(currentItem.genres || []).slice(0, 3).map(g => (
                                <span key={g} className="text-gray-400 text-sm hidden md:inline">• {g}</span>
                            ))}
                        </div>

                        <div className="animate-fade-up delay-200 opacity-0 max-w-xl">
                            <p className="text-gray-200 text-sm md:text-base line-clamp-3 drop-shadow-md leading-relaxed">
                                {currentItem.overview}
                            </p>
                        </div>

                        <div className="flex gap-3 pt-2 animate-fade-up delay-300 opacity-0">
                            <button
                                onClick={() => onPlay({ ...currentItem, playMode: 'movie' })}
                                className="btn-primary px-5 md:px-8 py-2.5 md:py-3 rounded-full font-bold text-base md:text-lg flex items-center gap-2 cursor-pointer shadow-lg"
                            >
                                <PlayCircle size={22} fill="black" /> Play
                            </button>
                            <button
                                onClick={() => onDetails(currentItem)}
                                className="btn-secondary px-5 md:px-8 py-2.5 md:py-3 rounded-full font-bold text-base md:text-lg flex items-center gap-2 cursor-pointer shadow-lg"
                            >
                                <Info size={22} /> More Info
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Arrow navigation ──────────────────────────────────────── */}
            {slides.length > 1 && (
                <>
                    <button
                        onClick={goPrev}
                        tabIndex={-1}
                        data-tv-skip="true"
                        aria-label="Previous slide"
                        className="absolute left-3 md:left-6 top-1/2 -translate-y-1/2 z-50 bg-black/40 border border-white/20 p-2 md:p-3 rounded-full text-white hover:bg-white/10 transition opacity-0 group-hover:opacity-100 focus:opacity-100 hidden md:flex items-center justify-center"
                    >
                        <ChevronLeft size={22} />
                    </button>
                    <button
                        onClick={goNext}
                        tabIndex={-1}
                        data-tv-skip="true"
                        aria-label="Next slide"
                        className="absolute right-3 md:right-6 top-1/2 -translate-y-1/2 z-50 bg-black/40 border border-white/20 p-2 md:p-3 rounded-full text-white hover:bg-white/10 transition opacity-0 group-hover:opacity-100 focus:opacity-100 hidden md:flex items-center justify-center"
                    >
                        <ChevronRight size={22} />
                    </button>
                </>
            )}

            {/* ── Progress bar ──────────────────────────────────────────── */}
            {slides.length > 1 && !videoPlaying && !isPaused && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 z-50 bg-white/10">
                    <div
                        key={`prog-${activeIdx}`}
                        className="h-full bg-brand-red origin-left"
                        style={{ animation: `hero-progress ${AUTO_ADVANCE_MS}ms linear forwards` }}
                    />
                </div>
            )}

            {/* ── Mute indicator (Permanently muted) ─────────────────────── */}
            {videoPlaying && (
                <div
                    className="absolute bottom-24 right-6 md:bottom-12 md:right-12 z-40 bg-black/40 border border-white/20 p-2.5 md:p-3 rounded-full text-white/70 pointer-events-none animate-in fade-in"
                    title="Muted background trailer"
                >
                    <VolumeX size={18} />
                </div>
            )}

            {/* ── CSS keyframe for progress bar ─────────────────────────── */}
            <style>{`
                @keyframes hero-progress {
                    from { transform: scaleX(0); }
                    to   { transform: scaleX(1); }
                }
            `}</style>
        </div>
    );
};

export default HeroBanner;
