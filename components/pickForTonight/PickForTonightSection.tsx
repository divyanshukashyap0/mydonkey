import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, RotateCcw, Shuffle, Sparkles, SlidersHorizontal, ChevronRight } from 'lucide-react';
import { Content, ContinueWatchingItem, Profile } from '../../types';
import {
    PICK_MOOD_OPTIONS,
    PICK_PREFERENCE_OPTIONS,
    PICK_TIME_OPTIONS,
    PickMood,
    PickPreferenceOption,
    PickRecommendation,
    PickSelections,
    PickTimeOption,
    DismissedPickEntry,
    addDismissedPick,
    clearDismissedPicks,
    getPickForTonightRecommendations,
    readDismissedPicks,
} from '../../services/pickForTonightService';
import PickStepWizard from './PickStepWizard';
import PickResultCard from './PickResultCard';

interface PickForTonightSectionProps {
    allContent: Content[];
    watchHistory?: (ContinueWatchingItem | { movieId: string; progress?: number; lastWatchedAt?: string })[];
    favoriteGenres?: string[];
    currentProfile?: Profile | null;
    onPlay: (item: Content, mode?: 'trailer' | 'movie') => void;
    onDetails: (item: Content) => void;
}

type ViewMode = 'banner' | 'wizard' | 'results';

const PickForTonightSection: React.FC<PickForTonightSectionProps> = ({
    allContent,
    watchHistory,
    favoriteGenres,
    currentProfile,
    onPlay,
    onDetails,
}) => {
    const profileId = currentProfile?.id ?? null;

    const [viewMode, setViewMode] = useState<ViewMode>('banner');
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [mood, setMood] = useState<PickMood | null>(null);
    const [time, setTime] = useState<PickTimeOption | null>(null);
    const [preference, setPreference] = useState<PickPreferenceOption | null>(null);
    const [shuffleSeed, setShuffleSeed] = useState<number>(0);
    const [dismissedEntries, setDismissedEntries] = useState<DismissedPickEntry[]>(() =>
        readDismissedPicks(profileId)
    );
    const [displayedPicks, setDisplayedPicks] = useState<PickRecommendation[]>([]);
    const [statusMessage, setStatusMessage] = useState<string>('');

    const sectionRef = useRef<HTMLElement>(null);
    const resultsHeadingRef = useRef<HTMLHeadingElement>(null);

    // Sync dismissed titles when active profile changes
    useEffect(() => {
        setDismissedEntries(readDismissedPicks(profileId));
    }, [profileId]);

    const activeSelections: PickSelections | null = useMemo(() => {
        if (!mood || !time || !preference) return null;
        return { mood, time, preference };
    }, [mood, time, preference]);

    const computePicks = (
        selections: PickSelections,
        seed: number,
        dismissed: DismissedPickEntry[],
        priorIds?: Set<string>
    ): { picks: PickRecommendation[]; totalMatchingCount: number } => {
        const res = getPickForTonightRecommendations({
            allContent,
            selections,
            watchHistory,
            favoriteGenres,
            currentProfile,
            dismissedEntries: dismissed,
            shuffleSeed: seed,
            limit: 5,
        });

        // On shuffle, rotate away from the previously shown 5 items whenever > 5 eligible exist
        if (seed > 0 && priorIds && priorIds.size > 0 && res.allEligible.length > 5) {
            const unseenFirst = res.allEligible.filter((rec) => !priorIds.has(rec.item.id));
            const seenFallback = res.allEligible.filter((rec) => priorIds.has(rec.item.id));
            return {
                picks: [...unseenFirst, ...seenFallback].slice(0, 5),
                totalMatchingCount: res.totalMatchingCount,
            };
        }

        return {
            picks: res.picks,
            totalMatchingCount: res.totalMatchingCount,
        };
    };

    // Total available matching items for current selections (for UI messaging / shuffle disable)
    const totalEligibleCount = useMemo(() => {
        if (!activeSelections) return 0;
        return getPickForTonightRecommendations({
            allContent,
            selections: activeSelections,
            watchHistory,
            favoriteGenres,
            currentProfile,
            dismissedEntries,
            shuffleSeed,
            limit: 5,
        }).totalMatchingCount;
    }, [allContent, activeSelections, watchHistory, favoriteGenres, currentProfile, dismissedEntries, shuffleSeed]);

    // Backfill if catalog finishes loading asynchronously while results are visible and < 5 picks
    useEffect(() => {
        if (viewMode !== 'results' || !activeSelections) return;
        if (displayedPicks.length >= 5) return;

        const existingIds = new Set(displayedPicks.map((p) => p.item.id));
        const existingDedupKeys = new Set(displayedPicks.map((p) => p.dedupKey));

        const extra = getPickForTonightRecommendations({
            allContent,
            selections: activeSelections,
            watchHistory,
            favoriteGenres,
            currentProfile,
            dismissedEntries,
            shuffleSeed,
            excludeIds: existingIds,
            excludeDedupKeys: existingDedupKeys,
            limit: 5 - displayedPicks.length,
        });

        if (extra.picks.length > 0) {
            setDisplayedPicks((prev) => [...prev, ...extra.picks].slice(0, 5));
        }
    }, [allContent.length, viewMode, activeSelections, displayedPicks, watchHistory, favoriteGenres, currentProfile, dismissedEntries, shuffleSeed]);

    const scrollSectionIntoView = () => {
        if (!sectionRef.current) return;
        const prefersReduced =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        sectionRef.current.scrollIntoView({
            behavior: prefersReduced ? 'auto' : 'smooth',
            block: 'nearest',
        });
    };

    const handleOpenWizard = (preselectedMood?: PickMood) => {
        if (preselectedMood) {
            setMood(preselectedMood);
            setTime(null);
            setPreference(null);
            setStep(2);
        } else {
            setStep(1);
        }
        setViewMode('wizard');
        setStatusMessage(
            preselectedMood
                ? `Selected ${preselectedMood} mood. Step 2: choose available time.`
                : 'Pick for Tonight started. Step 1: choose your mood.'
        );
    };

    const handleSelectMood = (selectedMood: PickMood) => {
        setMood(selectedMood);
        setStep(2);
        setStatusMessage(`Mood set to ${selectedMood}. Step 2: choose available time.`);
    };

    const handleSelectTime = (selectedTime: PickTimeOption) => {
        setTime(selectedTime);
        setStep(3);
        const label = PICK_TIME_OPTIONS.find((t) => t.id === selectedTime)?.label || selectedTime;
        setStatusMessage(`Time set to ${label}. Step 3: choose audio or subtitle preference.`);
    };

    const handleSelectPreference = (selectedPref: PickPreferenceOption) => {
        if (!mood || !time) return;
        const nextSelections: PickSelections = { mood, time, preference: selectedPref };
        setPreference(selectedPref);
        setShuffleSeed(0);

        const result = computePicks(nextSelections, 0, dismissedEntries);
        setDisplayedPicks(result.picks);
        setViewMode('results');
        setStatusMessage(
            result.picks.length > 0
                ? `Found ${result.picks.length} recommendations for tonight.`
                : 'No matching titles found for those filters.'
        );

        requestAnimationFrame(() => {
            resultsHeadingRef.current?.focus();
            scrollSectionIntoView();
        });
    };

    const handleShuffle = () => {
        if (!activeSelections) return;
        const nextSeed = shuffleSeed + 1;
        const priorIds = new Set(displayedPicks.map((p) => p.item.id));
        const result = computePicks(activeSelections, nextSeed, dismissedEntries, priorIds);

        setShuffleSeed(nextSeed);
        setDisplayedPicks(result.picks);
        setStatusMessage(
            result.picks.length > 0
                ? `Shuffled picks. Showing ${result.picks.length} recommendations.`
                : 'No more recommendations available.'
        );
    };

    const handleDismissPick = (targetPick: PickRecommendation) => {
        const nextDismissed = addDismissedPick(targetPick, dismissedEntries, profileId);
        setDismissedEntries(nextDismissed);

        if (!activeSelections) return;

        const targetIndex = displayedPicks.findIndex((p) => p.item.id === targetPick.item.id);
        const remainingOther = displayedPicks.filter((p) => p.item.id !== targetPick.item.id);
        const excludeIds = new Set(remainingOther.map((p) => p.item.id));
        const excludeDedupKeys = new Set(remainingOther.map((p) => p.dedupKey));

        const replacementResult = getPickForTonightRecommendations({
            allContent,
            selections: activeSelections,
            watchHistory,
            favoriteGenres,
            currentProfile,
            dismissedEntries: nextDismissed,
            shuffleSeed,
            excludeIds,
            excludeDedupKeys,
            limit: 1,
        });

        const replacement = replacementResult.picks[0];

        if (replacement && targetIndex >= 0) {
            const nextList = [...displayedPicks];
            nextList[targetIndex] = replacement;
            setDisplayedPicks(nextList);
            setStatusMessage(
                `Dismissed ${targetPick.item.title}. Replaced with ${replacement.item.title}.`
            );
        } else {
            setDisplayedPicks(remainingOther);
            setStatusMessage(
                `Dismissed ${targetPick.item.title}. No additional replacement matches available.`
            );
        }
    };

    const handleStartAgain = () => {
        setMood(null);
        setTime(null);
        setPreference(null);
        setShuffleSeed(0);
        setDisplayedPicks([]);
        setStep(1);
        setViewMode('wizard');
        setStatusMessage('Started Pick for Tonight again. Step 1: choose your mood.');
    };

    const handleResetDismissed = () => {
        if (!activeSelections) return;
        const cleared = clearDismissedPicks(profileId);
        setDismissedEntries(cleared);
        const result = computePicks(activeSelections, shuffleSeed, cleared);
        setDisplayedPicks(result.picks);
        setStatusMessage(`Restored dismissed titles. Showing ${result.picks.length} recommendations.`);
    };

    const timeLabel = time ? PICK_TIME_OPTIONS.find((t) => t.id === time)?.label : null;
    const prefLabel = preference ? PICK_PREFERENCE_OPTIONS.find((p) => p.id === preference)?.label : null;

    return (
        <section
            ref={sectionRef}
            aria-labelledby="pick-for-tonight-heading"
            className="pick-tonight-section px-4 md:px-12 pt-3 md:pt-4"
        >
            {/* Screen-reader live status announcements */}
            <div className="sr-only" aria-live="polite" aria-atomic="true">
                {statusMessage}
            </div>

            {viewMode === 'banner' && (
                <div className="relative rounded-2xl bg-gradient-to-r from-[#240b0e] via-[#17171a] to-[#131826] border border-white/15 shadow-2xl p-5 sm:p-6 md:p-7 overflow-hidden">
                    <div
                        aria-hidden="true"
                        className="absolute -top-24 -left-20 w-64 h-64 bg-brand-red/20 rounded-full blur-3xl pointer-events-none"
                    />
                    <div
                        aria-hidden="true"
                        className="absolute -bottom-24 -right-20 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"
                    />

                    <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                        <div className="space-y-2 max-w-2xl">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-widest bg-brand-red/20 border border-brand-red/40 text-red-200">
                                <Clapperboard size={12} aria-hidden="true" />
                                <span>3-Step Tonight Concierge</span>
                            </div>

                            <h2
                                id="pick-for-tonight-heading"
                                className="text-xl sm:text-2xl md:text-3xl font-black text-white tracking-tight"
                            >
                                Pick for Tonight
                            </h2>

                            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
                                Choose your mood, available time, and audio or subtitle preference in three quick steps — get five curated picks tailored to your taste.
                            </p>

                            {/* Quick-start mood pills */}
                            <div className="pt-1 flex flex-wrap items-center gap-1.5">
                                {PICK_MOOD_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => handleOpenWizard(opt.id)}
                                        className="px-2.5 py-1 rounded-full text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.14] text-gray-200 hover:text-white border border-white/10 hover:border-white/25 inline-flex items-center gap-1 transition-colors motion-reduce:transition-none cursor-pointer"
                                    >
                                        <span aria-hidden="true">{opt.emoji}</span>
                                        <span>{opt.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                            <button
                                type="button"
                                onClick={() => handleOpenWizard()}
                                className="btn-primary px-5 sm:px-6 py-3 rounded-xl text-sm sm:text-base font-bold shadow-[0_8px_28px_rgba(229,9,20,0.35)] cursor-pointer motion-reduce:transition-none motion-reduce:transform-none"
                            >
                                <Sparkles size={18} aria-hidden="true" />
                                <span>Pick for Tonight</span>
                                <ChevronRight size={17} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {viewMode === 'wizard' && (
                <div>
                    <h2 id="pick-for-tonight-heading" className="sr-only">
                        Pick for Tonight
                    </h2>
                    <PickStepWizard
                        step={step}
                        mood={mood}
                        time={time}
                        preference={preference}
                        onSelectMood={handleSelectMood}
                        onSelectTime={handleSelectTime}
                        onSelectPreference={handleSelectPreference}
                        onStepChange={setStep}
                        onClose={() => setViewMode('banner')}
                    />
                </div>
            )}

            {viewMode === 'results' && activeSelections && (
                <div className="pick-tonight-panel rounded-2xl bg-gradient-to-b from-[#1a1416] to-[#131315] border border-white/15 shadow-2xl p-5 sm:p-6 md:p-7 space-y-5">
                    {/* Results Header */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-4">
                        <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-widest bg-brand-red/20 border border-brand-red/40 text-red-200">
                                    <Sparkles size={12} aria-hidden="true" />
                                    Pick for Tonight
                                </span>
                                <span className="text-xs text-gray-400">
                                    {displayedPicks.length} {displayedPicks.length === 1 ? 'recommendation' : 'recommendations'}
                                </span>
                            </div>

                            <h2
                                id="pick-for-tonight-heading"
                                ref={resultsHeadingRef}
                                tabIndex={-1}
                                className="text-xl sm:text-2xl font-bold text-white tracking-tight focus:outline-none"
                            >
                                Your Picks for Tonight
                            </h2>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-300">
                                <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 font-medium">
                                    {mood}
                                </span>
                                {timeLabel && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 font-medium">
                                        {timeLabel}
                                    </span>
                                )}
                                {prefLabel && (
                                    <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 font-medium">
                                        {prefLabel}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Result Controls: Shuffle picks, Start again, Adjust */}
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={handleShuffle}
                                disabled={totalEligibleCount <= 1}
                                className="btn-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed motion-reduce:transition-none motion-reduce:transform-none"
                            >
                                <Shuffle size={14} aria-hidden="true" />
                                <span>Shuffle picks</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleStartAgain}
                                className="btn-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer motion-reduce:transition-none motion-reduce:transform-none"
                            >
                                <RotateCcw size={14} aria-hidden="true" />
                                <span>Start again</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('banner')}
                                className="btn-ghost px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer motion-reduce:transition-none"
                            >
                                <span>Minimize</span>
                            </button>
                        </div>
                    </div>

                    {/* Picks Grid */}
                    {displayedPicks.length > 0 ? (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 sm:gap-4">
                                {displayedPicks.map((pick, index) => (
                                    <PickResultCard
                                        key={pick.item.id}
                                        pick={pick}
                                        rank={index + 1}
                                        onPlay={onPlay}
                                        onDetails={onDetails}
                                        onDismiss={handleDismissPick}
                                    />
                                ))}
                            </div>

                            {displayedPicks.length < 5 && (
                                <p className="text-xs text-gray-400">
                                    Showing all {displayedPicks.length} matching {displayedPicks.length === 1 ? 'title' : 'titles'} currently available for these filters.
                                </p>
                            )}
                        </>
                    ) : (
                        <div className="rounded-xl bg-black/30 border border-white/10 p-6 text-center space-y-3">
                            <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/5 border border-white/10 text-gray-300">
                                <SlidersHorizontal size={20} aria-hidden="true" />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-base font-bold text-white">
                                    No matching titles left for this combination
                                </h3>
                                <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
                                    Try loosening your time limit or audio preference, or restore dismissed titles if you passed on earlier picks.
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={handleStartAgain}
                                    className="btn-primary px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
                                >
                                    <RotateCcw size={14} aria-hidden="true" />
                                    <span>Start again</span>
                                </button>
                                {dismissedEntries.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleResetDismissed}
                                        className="btn-secondary px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                                    >
                                        <span>Restore {dismissedEntries.length} dismissed</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};

export default PickForTonightSection;
