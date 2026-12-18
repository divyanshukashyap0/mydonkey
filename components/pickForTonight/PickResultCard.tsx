import React, { useState } from 'react';
import { Film, Info, Play, Star, ThumbsDown } from 'lucide-react';
import { Content } from '../../types';
import { PickRecommendation } from '../../services/pickForTonightService';

interface PickResultCardProps {
    pick: PickRecommendation;
    rank: number;
    onPlay: (item: Content, mode?: 'trailer' | 'movie') => void;
    onDetails: (item: Content) => void;
    onDismiss: (pick: PickRecommendation) => void;
}

const getOptimizedPoster = (url: string): string => {
    if (url.includes('image.tmdb.org/t/p/')) {
        return url.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w342/');
    }
    return url;
};

const PickResultCard: React.FC<PickResultCardProps> = ({
    pick,
    rank,
    onPlay,
    onDetails,
    onDismiss,
}) => {
    const { item, metadata, explanation } = pick;
    const [imgFailed, setImgFailed] = useState(false);

    const hasPoster = Boolean(metadata.posterUrl && !imgFailed);

    return (
        <article
            aria-label={`Recommendation ${rank}: ${item.title}`}
            className="pick-tonight-card group flex flex-row sm:flex-col rounded-xl bg-[#181818] border border-white/10 hover:border-white/25 overflow-hidden shadow-xl transition-colors duration-200 motion-reduce:transition-none"
        >
            {/* Poster Button */}
            <button
                type="button"
                onClick={() => onDetails(item)}
                aria-label={`Open details for ${item.title}`}
                className="relative w-28 xs:w-32 sm:w-full aspect-[2/3] shrink-0 bg-zinc-900 overflow-hidden cursor-pointer text-left focus-visible:z-20"
            >
                {hasPoster && metadata.posterUrl ? (
                    <img
                        src={getOptimizedPoster(metadata.posterUrl)}
                        alt={`${item.title} poster`}
                        loading="lazy"
                        decoding="async"
                        onError={() => setImgFailed(true)}
                        className="w-full h-full object-cover sm:group-hover:scale-105 transition-transform duration-300 motion-reduce:transition-none motion-reduce:transform-none"
                    />
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 bg-gradient-to-br from-zinc-800 to-zinc-950 text-gray-400">
                        <Film size={28} aria-hidden="true" className="mb-1.5 text-gray-500" />
                        <span className="text-[11px] font-semibold text-center line-clamp-2 text-gray-300">
                            {item.title}
                        </span>
                    </div>
                )}

                <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none"
                />

                {/* Pick Rank Badge */}
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[11px] font-bold text-white backdrop-blur-sm">
                    #{rank}
                </span>

                {/* Quality Badge (only when quality exists on item) */}
                {metadata.qualityLabel && (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-brand-red/90 text-[10px] font-bold text-white tracking-wide shadow">
                        {metadata.qualityLabel}
                    </span>
                )}

                {/* Rating Badge (only when vote_average > 0) */}
                {metadata.ratingScore && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-xs font-bold text-amber-300 backdrop-blur-sm">
                        <Star size={11} className="fill-amber-300 text-amber-300" aria-hidden="true" />
                        {metadata.ratingScore}
                    </span>
                )}
            </button>

            {/* Card Body */}
            <div className="flex flex-col flex-1 justify-between p-3 sm:p-3.5 gap-2.5 min-w-0">
                <div className="space-y-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={() => onDetails(item)}
                        className="text-left w-full cursor-pointer group/title"
                    >
                        <h3 className="text-sm sm:text-base font-bold text-white group-hover/title:text-red-300 transition-colors motion-reduce:transition-none line-clamp-2 leading-snug">
                            {item.title}
                        </h3>
                    </button>

                    {/* Metadata Badges — Strictly rendered ONLY when real fields exist */}
                    {(metadata.year ||
                        metadata.runtimeLabel ||
                        metadata.languageLabel ||
                        metadata.subtitleLabel ||
                        metadata.censorRating) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-300">
                            {metadata.year && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-medium">
                                    {metadata.year}
                                </span>
                            )}
                            {metadata.runtimeLabel && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-medium">
                                    {metadata.runtimeLabel}
                                </span>
                            )}
                            {metadata.languageLabel && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-medium">
                                    {metadata.languageLabel}
                                </span>
                            )}
                            {metadata.subtitleLabel && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 font-medium">
                                    {metadata.subtitleLabel}
                                </span>
                            )}
                            {metadata.censorRating && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-gray-300 font-medium">
                                    {metadata.censorRating}
                                </span>
                            )}
                        </div>
                    )}

                    {/* One-line explanation */}
                    <p className="text-xs text-red-200/90 leading-relaxed line-clamp-2">
                        {explanation}
                    </p>
                </div>

                {/* Actions */}
                <div className="pt-1 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onPlay(item, 'movie')}
                            className="btn-primary flex-1 py-2 px-3 rounded-lg text-xs font-bold cursor-pointer motion-reduce:transition-none motion-reduce:transform-none"
                        >
                            <Play size={13} className="fill-white" aria-hidden="true" />
                            <span>Play</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => onDetails(item)}
                            aria-label={`More info about ${item.title}`}
                            title="More Info"
                            className="btn-secondary py-2 px-2.5 rounded-lg text-xs font-semibold cursor-pointer motion-reduce:transition-none motion-reduce:transform-none"
                        >
                            <Info size={14} aria-hidden="true" />
                            <span className="sm:hidden">Info</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => onDismiss(pick)}
                        aria-label={`Not interested in ${item.title}`}
                        className="w-full py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-gray-400 hover:text-white hover:bg-white/10 border border-transparent hover:border-white/15 inline-flex items-center justify-center gap-1.5 transition-colors motion-reduce:transition-none cursor-pointer"
                    >
                        <ThumbsDown size={12} aria-hidden="true" />
                        <span>Not interested</span>
                    </button>
                </div>
            </div>
        </article>
    );
};

export default PickResultCard;
