import React, { useEffect, useRef } from 'react';
import { ArrowLeft, Check, Clock, Film, Globe, Sparkles, X } from 'lucide-react';
import {
    PICK_MOOD_OPTIONS,
    PICK_PREFERENCE_OPTIONS,
    PICK_TIME_OPTIONS,
    PickMood,
    PickPreferenceOption,
    PickTimeOption,
} from '../../services/pickForTonightService';

interface PickStepWizardProps {
    step: 1 | 2 | 3;
    mood: PickMood | null;
    time: PickTimeOption | null;
    preference: PickPreferenceOption | null;
    onSelectMood: (mood: PickMood) => void;
    onSelectTime: (time: PickTimeOption) => void;
    onSelectPreference: (preference: PickPreferenceOption) => void;
    onStepChange: (step: 1 | 2 | 3) => void;
    onClose: () => void;
}

const STEP_LABELS: { step: 1 | 2 | 3; label: string }[] = [
    { step: 1, label: 'Mood' },
    { step: 2, label: 'Time' },
    { step: 3, label: 'Audio & Subs' },
];

const PickStepWizard: React.FC<PickStepWizardProps> = ({
    step,
    mood,
    time,
    preference,
    onSelectMood,
    onSelectTime,
    onSelectPreference,
    onStepChange,
    onClose,
}) => {
    const headingRef = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        headingRef.current?.focus();
    }, [step]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            if (step > 1) {
                onStepChange((step - 1) as 1 | 2);
            } else {
                onClose();
            }
        }
    };

    return (
        <div
            onKeyDown={handleKeyDown}
            className="pick-tonight-panel relative rounded-2xl bg-gradient-to-br from-[#1b1214] via-[#161616] to-[#11131a] border border-white/15 shadow-2xl p-5 sm:p-6 md:p-8 overflow-hidden"
        >
            <div
                aria-hidden="true"
                className="absolute -top-24 -right-24 w-64 h-64 bg-brand-red/15 rounded-full blur-3xl pointer-events-none"
            />

            {/* Header & Step Progress */}
            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-brand-red/20 border border-brand-red/40 flex items-center justify-center text-brand-red shrink-0">
                        <Sparkles size={20} />
                    </div>
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-widest text-red-300">
                            Pick for Tonight • Step {step} of 3
                        </p>
                        <h2
                            ref={headingRef}
                            tabIndex={-1}
                            className="text-lg sm:text-xl md:text-2xl font-bold text-white tracking-tight focus:outline-none"
                        >
                            {step === 1 && 'What mood are you in tonight?'}
                            {step === 2 && 'How much time do you have?'}
                            {step === 3 && 'Any audio or subtitle preference?'}
                        </h2>
                    </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2">
                    {/* Step Breadcrumbs */}
                    <nav aria-label="Pick for Tonight steps" className="flex items-center gap-1.5">
                        {STEP_LABELS.map((item) => {
                            const isActive = step === item.step;
                            const isReachable =
                                item.step === 1 ||
                                (item.step === 2 && mood !== null) ||
                                (item.step === 3 && mood !== null && time !== null);
                            const isCompleted =
                                (item.step === 1 && mood !== null && step > 1) ||
                                (item.step === 2 && time !== null && step > 2);

                            return (
                                <button
                                    key={item.step}
                                    type="button"
                                    disabled={!isReachable}
                                    onClick={() => isReachable && onStepChange(item.step)}
                                    aria-current={isActive ? 'step' : undefined}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors motion-reduce:transition-none ${
                                        isActive
                                            ? 'bg-brand-red text-white shadow-sm'
                                            : isReachable
                                                ? 'bg-white/10 text-gray-200 hover:bg-white/15 cursor-pointer'
                                                : 'bg-white/5 text-gray-500 cursor-not-allowed'
                                    }`}
                                >
                                    {isCompleted ? <Check size={12} aria-hidden="true" /> : <span>{item.step}.</span>}
                                    <span className="hidden xs:inline sm:inline">{item.label}</span>
                                </button>
                            );
                        })}
                    </nav>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-lg text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors motion-reduce:transition-none cursor-pointer"
                        aria-label="Close Pick for Tonight"
                        title="Close"
                    >
                        <X size={18} />
                    </button>
                </div>
            </div>

            {/* Step Body */}
            <div className="relative z-10 pt-5">
                {step === 1 && (
                    <div
                        role="group"
                        aria-label="Choose your mood"
                        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5 sm:gap-3"
                    >
                        {PICK_MOOD_OPTIONS.map((opt) => {
                            const selected = mood === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => onSelectMood(opt.id)}
                                    className={`group flex flex-col items-start justify-between text-left p-3.5 rounded-xl border min-h-[96px] transition-all motion-reduce:transition-none motion-reduce:transform-none cursor-pointer active:scale-[0.98] ${
                                        selected
                                            ? 'bg-brand-red/20 border-brand-red text-white shadow-[0_0_20px_rgba(229,9,20,0.25)]'
                                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 hover:border-white/25 text-gray-100'
                                    }`}
                                >
                                    <div className="w-full flex items-center justify-between">
                                        <span className="text-2xl leading-none" aria-hidden="true">
                                            {opt.emoji}
                                        </span>
                                        {selected && <Check size={15} className="text-red-300" aria-hidden="true" />}
                                    </div>
                                    <div className="mt-2.5">
                                        <div className="text-sm font-bold text-white">{opt.label}</div>
                                        <div className="text-[11px] text-gray-400 leading-snug mt-0.5 line-clamp-2">
                                            {opt.tagline}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}

                {step === 2 && (
                    <div
                        role="group"
                        aria-label="Choose available time"
                        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                    >
                        {PICK_TIME_OPTIONS.map((opt) => {
                            const selected = time === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => onSelectTime(opt.id)}
                                    className={`flex items-center justify-between gap-3 text-left p-4 rounded-xl border min-h-[76px] transition-all motion-reduce:transition-none motion-reduce:transform-none cursor-pointer active:scale-[0.99] ${
                                        selected
                                            ? 'bg-brand-red/20 border-brand-red text-white shadow-[0_0_20px_rgba(229,9,20,0.25)]'
                                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 hover:border-white/25 text-gray-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div
                                            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                                selected ? 'bg-brand-red text-white' : 'bg-white/10 text-gray-300'
                                            }`}
                                        >
                                            <Clock size={18} aria-hidden="true" />
                                        </div>
                                        <div>
                                            <div className="text-sm sm:text-base font-bold text-white">{opt.label}</div>
                                            <div className="text-xs text-gray-400 mt-0.5">{opt.description}</div>
                                        </div>
                                    </div>
                                    {selected && <Check size={16} className="text-red-300 shrink-0" aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                )}

                {step === 3 && (
                    <div
                        role="group"
                        aria-label="Choose audio or subtitle preference"
                        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                    >
                        {PICK_PREFERENCE_OPTIONS.map((opt) => {
                            const selected = preference === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => onSelectPreference(opt.id)}
                                    className={`flex items-center justify-between gap-3 text-left p-4 rounded-xl border min-h-[76px] transition-all motion-reduce:transition-none motion-reduce:transform-none cursor-pointer active:scale-[0.99] ${
                                        selected
                                            ? 'bg-brand-red/20 border-brand-red text-white shadow-[0_0_20px_rgba(229,9,20,0.25)]'
                                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 hover:border-white/25 text-gray-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div
                                            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                                selected ? 'bg-brand-red text-white' : 'bg-white/10 text-gray-300'
                                            }`}
                                        >
                                            <Globe size={18} aria-hidden="true" />
                                        </div>
                                        <div>
                                            <div className="text-sm sm:text-base font-bold text-white">{opt.label}</div>
                                            <div className="text-xs text-gray-400 mt-0.5">{opt.description}</div>
                                        </div>
                                    </div>
                                    {selected && <Check size={16} className="text-red-300 shrink-0" aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Footer Navigation */}
                <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
                        {mood && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                <Film size={12} aria-hidden="true" />
                                {mood}
                            </span>
                        )}
                        {time && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                <Clock size={12} aria-hidden="true" />
                                {PICK_TIME_OPTIONS.find((t) => t.id === time)?.label}
                            </span>
                        )}
                        {!mood && (
                            <span className="text-gray-400">Select a mood to continue</span>
                        )}
                    </div>

                    {step > 1 && (
                        <button
                            type="button"
                            onClick={() => onStepChange((step - 1) as 1 | 2)}
                            className="btn-secondary cursor-pointer"
                        >
                            <ArrowLeft size={14} aria-hidden="true" />
                            <span>Back</span>
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default PickStepWizard;
