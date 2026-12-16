import React, { useState, useEffect, useRef } from 'react';
import { Scanner } from '@yudiel/react-qr-scanner';
import { doc, getDoc } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { useStore } from '../context/StoreContext';
import { useNavigate, useLocation } from 'react-router-dom';
import {
    ArrowLeft,
    CheckCircle2,
    XCircle,
    Loader2,
    Sparkles,
    Camera,
    Keyboard,
    RefreshCw,
    SwitchCamera,
    Tv
} from 'lucide-react';

function detectApprovingDeviceName(): string {
    if (typeof navigator === 'undefined') return 'Web Browser';
    const ua = navigator.userAgent || '';
    if (/iPhone/i.test(ua)) return 'iPhone Browser';
    if (/iPad/i.test(ua)) return 'iPad Browser';
    if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Phone' : 'Android Tablet';
    if (/Macintosh/i.test(ua)) return 'Mac Browser';
    if (/Windows/i.test(ua)) return 'Windows Browser';
    return 'Web Browser';
}

const MobileScannerPage = () => {
    const { currentUser, isAuthenticated, isLoading } = useStore();
    const navigate = useNavigate();
    const location = useLocation();
    const manualInputRef = useRef<HTMLInputElement>(null);

    const [scannedSession, setScannedSession] = useState<string | null>(null);
    const [targetDeviceLabel, setTargetDeviceLabel] = useState<string | null>(null);
    const [status, setStatus] = useState<'scanning' | 'captured' | 'confirming' | 'success' | 'error'>('scanning');
    const [errorMessage, setErrorMessage] = useState('');
    const [loading, setLoading] = useState(false);

    const [inputMode, setInputMode] = useState<'camera' | 'manual'>(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            if (params.get('mode') === 'manual') return 'manual';
            const hasMediaDevices = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
            if (!hasMediaDevices) return 'manual';
        }
        return 'camera';
    });
    const [manualCode, setManualCode] = useState('');
    const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [scannerKey, setScannerKey] = useState(0);

    // Audio chirp synthesizer for camera shutter / scanner lock-on
    const playCaptureChirp = () => {
        try {
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(880, ctx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.12);
                gain.gain.setValueAtTime(0.12, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.15);
            }
        } catch (_) {}
    };

    // Best-effort lookup of target device label (fails silently if offline or blocked)
    const loadSessionInfo = async (sid: string) => {
        try {
            const snap = await getDoc(doc(db, 'qr_sessions', sid));
            if (snap.exists()) {
                const data = snap.data();
                if (data?.targetDevice) {
                    setTargetDeviceLabel(String(data.targetDevice));
                }
            }
        } catch (_) {
            // Optional metadata only; approval API will still validate the session
        }
    };

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const urlSessionId = params.get('sessionId');
        const mode = params.get('mode');

        if (mode === 'manual') {
            setInputMode('manual');
            setTimeout(() => {
                manualInputRef.current?.focus();
            }, 250);
        }

        if (urlSessionId && /^\d{6}$/.test(urlSessionId.trim()) && isAuthenticated && currentUser && !currentUser.isGuest) {
            const cleanId = urlSessionId.trim();
            setScannedSession(cleanId);
            setStatus('confirming');
            loadSessionInfo(cleanId);
        }
    }, [currentUser, isAuthenticated, location.search]);

    // Wait for auth initialization
    if (isLoading) {
        return (
            <div className="min-h-screen bg-black flex items-center justify-center">
                <Loader2 className="w-10 h-10 text-brand-red animate-spin" />
            </div>
        );
    }

    // Require a signed-in non-guest account before approving another device
    if (!isAuthenticated || !currentUser || currentUser.isGuest) {
        const redirectTarget = encodeURIComponent(location.pathname + location.search);
        return (
            <div className="min-h-screen bg-black flex flex-col items-center justify-center p-6 text-white text-center">
                <div className="w-full max-w-sm bg-white/5 border border-white/10 rounded-2xl p-8">
                    <h2 className="text-2xl font-bold mb-3">Sign In Required</h2>
                    <p className="mb-6 text-sm text-gray-300 leading-relaxed">
                        {currentUser?.isGuest
                            ? 'Guest sessions cannot approve another device. Sign in with your My Donkey account (Email or Google) to continue.'
                            : 'Sign in on this device to approve the QR login request.'}
                    </p>
                    <div className="flex flex-col gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(`/login?redirect=${redirectTarget}`)}
                            className="w-full bg-white text-black px-6 py-3.5 rounded-xl font-bold transition-transform active:scale-95 cursor-pointer"
                        >
                            Sign In to Continue
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 px-6 py-3 rounded-xl text-sm font-medium transition cursor-pointer"
                        >
                            Back to Home
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    const extractSessionId = (rawText: string): string => {
        const cleanedText = rawText.trim();
        if (!cleanedText) return '';

        const paramMatch = cleanedText.match(/sessionId=([0-9]{6})/i);
        if (paramMatch) return paramMatch[1];

        const onlyDigits = cleanedText.replace(/\s+/g, '');
        if (/^\d{6}$/.test(onlyDigits)) return onlyDigits;

        if (cleanedText.startsWith('{')) {
            try {
                const data = JSON.parse(cleanedText);
                const candidate = String(data.sessionId || '').trim();
                if (/^\d{6}$/.test(candidate)) return candidate;
            } catch (_) {}
        }

        try {
            const urlStr = cleanedText.startsWith('http') ? cleanedText : `https://${cleanedText}`;
            const url = new URL(urlStr);
            const fromUrl = (url.searchParams.get('sessionId') || '').trim();
            if (/^\d{6}$/.test(fromUrl)) return fromUrl;
        } catch (_) {}

        return '';
    };

    const handleScan = async (text: string, skipChirpDelay = false) => {
        if (status !== 'scanning') return;

        try {
            const sessionId = extractSessionId(text);

            if (sessionId && /^\d{6}$/.test(sessionId)) {
                setScannedSession(sessionId);
                loadSessionInfo(sessionId);

                if (skipChirpDelay) {
                    setStatus('confirming');
                    return;
                }

                setStatus('captured');
                playCaptureChirp();

                if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                    try {
                        navigator.vibrate([40, 60, 40]);
                    } catch (_) {}
                }

                setTimeout(() => {
                    setStatus('confirming');
                }, 750);
            } else {
                setStatus('error');
                setErrorMessage('Invalid pairing code or QR code. Please enter the 6-digit code shown on the other screen.');
            }
        } catch (err) {
            console.error('Scan error:', err);
            setStatus('error');
            setErrorMessage('Something went wrong reading the code. Please try again.');
        }
    };

    const handleCameraError = (err: unknown) => {
        const errObj = err as { name?: string; message?: string };
        const errName = errObj?.name || '';
        const errMsg = errObj?.message || '';
        console.warn('Scanner error:', errName, errMsg);

        // If rear camera isn't present (e.g., laptop webcam), automatically try front camera
        if (facingMode === 'environment' && (errName === 'OverconstrainedError' || errName === 'NotFoundError' || /Overconstrained|Constraint/i.test(errMsg))) {
            setFacingMode('user');
            setScannerKey((k) => k + 1);
            return;
        }

        if (errName === 'NotAllowedError' || /Permission denied|NotAllowedError/i.test(errMsg)) {
            setCameraError('Camera permission denied. Allow camera access in your browser settings or enter the 6-digit pairing code.');
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
            setCameraError('No camera detected on this device. Enter the 6-digit pairing code instead.');
        } else if (typeof window !== 'undefined' && window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            setCameraError('Camera access requires HTTPS. Enter the 6-digit pairing code below.');
        } else {
            setCameraError('Camera unavailable on this browser. Use the 6-digit pairing code tab.');
        }
    };

    const approveLogin = async () => {
        if (!scannedSession || !currentUser) return;

        setLoading(true);
        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) {
                throw new Error('Your login session could not be verified. Please sign out and sign back in.');
            }

            const response = await fetch('/api/approve-qr', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({
                    action: 'approve',
                    sessionId: scannedSession,
                    userId: currentUser.uid,
                    deviceName: detectApprovingDeviceName()
                })
            });

            let errData: any = {};
            if (!response.ok) {
                const text = await response.text();
                try {
                    errData = JSON.parse(text);
                } catch {
                    errData = { error: text || 'Unknown server error' };
                }
                throw new Error(errData.error || 'Failed to approve login');
            }

            setStatus('success');
            setTimeout(() => navigate('/'), 2000);
        } catch (err: any) {
            console.error('Approval error:', err);
            setStatus('error');
            setErrorMessage(err.message || 'Failed to approve login. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const resetScanner = () => {
        setScannedSession(null);
        setTargetDeviceLabel(null);
        setManualCode('');
        setStatus('scanning');
        setErrorMessage('');
        // Strip stale ?sessionId= from URL cleanly if retrying
        if (location.search.includes('sessionId=')) {
            navigate('/scan', { replace: true });
        }
    };

    const handleBack = () => {
        const hasHistory =
            (window.history.state && typeof window.history.state.idx === 'number' && window.history.state.idx > 0) ||
            (window.history.length > 1 && Boolean(document.referrer));
        if (hasHistory) {
            navigate(-1);
        } else {
            navigate('/', { replace: true });
        }
    };

    return (
        <div className="min-h-screen bg-black text-white flex flex-col">
            <div className="p-4 flex items-center justify-between border-b border-white/10 bg-black/70 sticky top-0 z-30 backdrop-blur-md">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={handleBack}
                        className="p-2 -ml-2 text-gray-400 hover:text-white transition-colors rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
                        aria-label="Go back"
                    >
                        <ArrowLeft size={22} />
                    </button>
                    <h1 className="text-lg sm:text-xl font-bold">Connect TV or Device</h1>
                </div>
                <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="cursor-pointer transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-md p-1"
                    title="Return to Home"
                >
                    <img
                        src="/logo.png"
                        className="h-7 sm:h-8 w-auto object-contain drop-shadow"
                        alt="My Donkey"
                    />
                </button>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-6">
                {(status === 'scanning' || status === 'captured') && (
                    <div className="w-full max-w-md flex flex-col items-center">
                        {/* Mode Toggle: Scan Camera | Enter 6-Digit Code */}
                        {status === 'scanning' && (
                            <div className="w-full flex bg-white/5 p-1 rounded-xl mb-6 border border-white/10">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInputMode('camera');
                                        setCameraError(null);
                                        setScannerKey((k) => k + 1);
                                    }}
                                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                                        inputMode === 'camera' ? 'bg-white/20 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    <Camera size={16} /> Scan QR
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInputMode('manual');
                                        setTimeout(() => manualInputRef.current?.focus(), 100);
                                    }}
                                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                                        inputMode === 'manual' ? 'bg-white/20 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    <Keyboard size={16} /> Enter 6-Digit Code
                                </button>
                            </div>
                        )}

                        {inputMode === 'camera' && (
                            <>
                                {cameraError ? (
                                    <div className="w-full aspect-square max-w-[340px] rounded-3xl bg-zinc-950 border border-white/10 p-6 flex flex-col items-center justify-center text-center">
                                        <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-300 mb-4">
                                            <Camera size={26} />
                                        </div>
                                        <p className="text-sm text-gray-300 leading-relaxed mb-5">{cameraError}</p>
                                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setCameraError(null);
                                                    setScannerKey((k) => k + 1);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition cursor-pointer"
                                            >
                                                <RefreshCw size={14} /> Retry Camera
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setInputMode('manual');
                                                    setTimeout(() => manualInputRef.current?.focus(), 100);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-red hover:bg-red-700 text-xs font-semibold text-white transition cursor-pointer"
                                            >
                                                <Keyboard size={14} /> Type Code
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="w-full aspect-square max-w-[340px] rounded-3xl overflow-hidden bg-gray-950 border border-white/10 shadow-[0_0_50px_rgba(0,0,0,0.8)] relative flex items-center justify-center">
                                        <Scanner
                                            key={scannerKey}
                                            constraints={{ facingMode }}
                                            formats={['qr_code']}
                                            sound={false}
                                            paused={status !== 'scanning'}
                                            onScan={(detectedCodes) => {
                                                if (detectedCodes && detectedCodes.length > 0) {
                                                    const text = detectedCodes[0]?.rawValue;
                                                    if (text) {
                                                        handleScan(text);
                                                    }
                                                }
                                            }}
                                            onError={handleCameraError}
                                            components={{
                                                finder: false,
                                            }}
                                            styles={{
                                                container: { width: '100%', height: '100%' },
                                                video: { objectFit: 'cover', width: '100%', height: '100%' }
                                            }}
                                        />

                                        {/* Vignette mask */}
                                        <div className="absolute inset-0 pointer-events-none z-10 bg-[radial-gradient(ellipse_at_center,_transparent_45%,_rgba(0,0,0,0.7)_85%)]" />

                                        {/* Viewfinder Target HUD Box */}
                                        <div className="absolute w-[220px] h-[220px] sm:w-[250px] sm:h-[250px] pointer-events-none z-20 flex items-center justify-center">
                                            <div className={`absolute top-0 left-0 w-8 h-8 sm:w-10 sm:h-10 border-t-[3.5px] border-l-[3.5px] rounded-tl-xl transition-all duration-300 ${status === 'captured' ? 'border-emerald-400 scale-95 shadow-[0_0_25px_#10b981]' : 'border-brand-red shadow-[0_0_15px_rgba(229,9,20,0.8)]'}`} />
                                            <div className={`absolute top-0 right-0 w-8 h-8 sm:w-10 sm:h-10 border-t-[3.5px] border-r-[3.5px] rounded-tr-xl transition-all duration-300 ${status === 'captured' ? 'border-emerald-400 scale-95 shadow-[0_0_25px_#10b981]' : 'border-brand-red shadow-[0_0_15px_rgba(229,9,20,0.8)]'}`} />
                                            <div className={`absolute bottom-0 left-0 w-8 h-8 sm:w-10 sm:h-10 border-b-[3.5px] border-l-[3.5px] rounded-bl-xl transition-all duration-300 ${status === 'captured' ? 'border-emerald-400 scale-95 shadow-[0_0_25px_#10b981]' : 'border-brand-red shadow-[0_0_15px_rgba(229,9,20,0.8)]'}`} />
                                            <div className={`absolute bottom-0 right-0 w-8 h-8 sm:w-10 sm:h-10 border-b-[3.5px] border-r-[3.5px] rounded-br-xl transition-all duration-300 ${status === 'captured' ? 'border-emerald-400 scale-95 shadow-[0_0_25px_#10b981]' : 'border-brand-red shadow-[0_0_15px_rgba(229,9,20,0.8)]'}`} />

                                            {status === 'scanning' && (
                                                <div className="absolute left-1 right-1 pointer-events-none animate-laser-sweep z-20">
                                                    <div className="h-14 -mt-14 bg-gradient-to-t from-red-500/25 via-red-500/5 to-transparent w-full" />
                                                    <div className="h-[3px] w-full bg-gradient-to-r from-transparent via-red-500 to-transparent shadow-[0_0_14px_#ff0033,0_0_28px_#e50914]" />
                                                    <div className="h-6 bg-gradient-to-b from-red-500/15 to-transparent w-full" />
                                                </div>
                                            )}

                                            {status === 'captured' && (
                                                <div className="absolute inset-0 flex flex-col items-center justify-center z-30 rounded-2xl bg-emerald-500/15 border-2 border-emerald-400 shadow-[0_0_40px_rgba(16,185,129,0.7),inset_0_0_30px_rgba(16,185,129,0.3)] animate-capture-pulse">
                                                    <div className="absolute w-36 h-36 rounded-full border-2 border-emerald-400 animate-ping opacity-75" />
                                                    <div className="relative flex flex-col items-center scale-up-spring">
                                                        <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 backdrop-blur-md border border-emerald-400/80 flex items-center justify-center text-emerald-400 shadow-[0_0_35px_rgba(16,185,129,0.85)]">
                                                            <CheckCircle2 size={36} className="text-emerald-400 stroke-[2.5]" />
                                                        </div>
                                                        <div className="mt-3 px-3.5 py-1 bg-black/85 backdrop-blur-md border border-emerald-400/50 rounded-full text-[11px] font-bold tracking-widest text-emerald-300 uppercase shadow-lg flex items-center gap-1.5">
                                                            <Sparkles size={12} className="text-emerald-400 animate-spin-slow" />
                                                            <span>Code Captured</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Top Floating Status & Camera Switch Button */}
                                        <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex items-center justify-between pointer-events-none">
                                            {status === 'scanning' ? (
                                                <div className="bg-black/75 backdrop-blur-md px-3 py-1 rounded-full border border-white/15 text-xs text-gray-200 flex items-center gap-2 shadow-lg">
                                                    <span className="relative flex h-2 w-2">
                                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                                        <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-red"></span>
                                                    </span>
                                                    <span className="font-medium">Scanning QR</span>
                                                </div>
                                            ) : (
                                                <div className="bg-emerald-950/85 backdrop-blur-md px-3 py-1 rounded-full border border-emerald-400/50 text-xs text-emerald-300 flex items-center gap-2 shadow-lg">
                                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                                                    <span className="font-semibold">Target Acquired</span>
                                                </div>
                                            )}

                                            {status === 'scanning' && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'));
                                                        setScannerKey((k) => k + 1);
                                                    }}
                                                    className="pointer-events-auto p-2 rounded-full bg-black/75 hover:bg-black/95 border border-white/15 text-white transition cursor-pointer"
                                                    title="Flip Camera"
                                                    aria-label="Flip Camera"
                                                >
                                                    <SwitchCamera size={16} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <p className="mt-5 text-center text-gray-400 text-xs sm:text-sm max-w-xs">
                                    {status === 'captured' ? (
                                        <span className="text-emerald-400 font-semibold animate-pulse">Preparing approval...</span>
                                    ) : (
                                        'Point your camera at the QR code shown on your Smart TV, phone, or browser.'
                                    )}
                                </p>
                            </>
                        )}

                        {/* Manual 6-Digit Code Entry (Always visible in Manual mode, or below Camera as quick fallback) */}
                        <div className={`w-full ${inputMode === 'camera' ? 'mt-8 pt-6 border-t border-white/10' : 'bg-white/5 border border-white/10 rounded-2xl p-6 sm:p-8'}`}>
                            {inputMode === 'manual' && (
                                <div className="text-center mb-6">
                                    <div className="w-12 h-12 rounded-2xl bg-brand-red/15 border border-brand-red/30 text-brand-red flex items-center justify-center mx-auto mb-3">
                                        <Tv size={24} />
                                    </div>
                                    <h2 className="text-xl font-bold mb-1">Enter Pairing Code</h2>
                                    <p className="text-xs sm:text-sm text-gray-400">
                                        Type the 6-digit code displayed on your TV or other device.
                                    </p>
                                </div>
                            )}
                            {inputMode === 'camera' && (
                                <p className="text-xs text-gray-400 mb-3 text-center">Or enter the 6-digit pairing code manually:</p>
                            )}
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    handleScan(manualCode, true);
                                }}
                                className="flex gap-2"
                            >
                                <input
                                    ref={manualInputRef}
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    value={manualCode}
                                    placeholder="000000"
                                    className="flex-1 bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-xl font-mono font-bold tracking-[0.25em] text-center focus:border-brand-red focus:outline-none transition-colors text-white placeholder-white/20"
                                    maxLength={6}
                                    onChange={(e) => {
                                        const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
                                        setManualCode(cleaned);
                                        if (cleaned.length === 6) {
                                            handleScan(cleaned, true);
                                        }
                                    }}
                                />
                                <button
                                    type="submit"
                                    disabled={manualCode.length !== 6}
                                    className="bg-white text-black disabled:bg-white/10 disabled:text-gray-500 px-5 py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                                >
                                    Sync
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {status === 'confirming' && (
                    <div className="w-full max-w-md bg-white/5 border border-white/10 rounded-2xl p-6 sm:p-8 flex flex-col items-center text-center animate-in fade-in zoom-in">
                        <div className="w-16 h-16 bg-blue-500/20 text-blue-400 rounded-full flex items-center justify-center mb-5">
                            <CheckCircle2 size={32} />
                        </div>
                        <h2 className="text-2xl font-bold mb-2">Approve Sign In?</h2>
                        <p className="text-sm sm:text-base text-gray-300 mb-2 leading-relaxed">
                            Sign in on <strong className="text-white">{targetDeviceLabel || 'the other device'}</strong> as:
                        </p>
                        <div className="px-4 py-2 rounded-xl bg-white/10 border border-white/10 text-sm font-semibold text-white mb-7 break-all">
                            {currentUser.email || currentUser.name}
                        </div>

                        <div className="flex flex-col gap-3 w-full">
                            <button
                                type="button"
                                onClick={approveLogin}
                                disabled={loading}
                                className="w-full bg-brand-red text-white py-3.5 sm:py-4 rounded-xl font-bold text-base sm:text-lg hover:bg-red-700 transition-colors shadow-lg shadow-brand-red/20 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 size={18} className="animate-spin" />
                                        <span>Approving...</span>
                                    </>
                                ) : (
                                    'Approve Login'
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={resetScanner}
                                disabled={loading}
                                className="w-full bg-transparent border border-white/20 text-white py-3.5 rounded-xl font-bold text-base hover:bg-white/5 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}

                {status === 'success' && (
                    <div className="w-full max-w-md bg-white/5 border border-green-500/30 rounded-2xl p-8 flex flex-col items-center text-center animate-in fade-in zoom-in">
                        <div className="w-20 h-20 bg-green-500/20 text-green-400 rounded-full flex items-center justify-center mb-6 shadow-[0_0_30px_rgba(34,197,94,0.3)]">
                            <CheckCircle2 size={40} />
                        </div>
                        <h2 className="text-2xl font-bold mb-2 text-white">Device Connected!</h2>
                        <p className="text-sm text-gray-300 mb-8">
                            {targetDeviceLabel || 'The other device'} is now signed in to your account.
                        </p>

                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="w-full bg-white text-black py-3.5 rounded-xl font-bold text-base hover:bg-gray-200 transition-colors shadow-xl cursor-pointer"
                        >
                            Return to Home
                        </button>
                    </div>
                )}

                {status === 'error' && (
                    <div className="w-full max-w-md bg-white/5 border border-red-500/30 rounded-2xl p-8 flex flex-col items-center text-center animate-in fade-in zoom-in">
                        <div className="w-16 h-16 bg-red-500/20 text-red-400 rounded-full flex items-center justify-center mb-5">
                            <XCircle size={32} />
                        </div>
                        <h2 className="text-2xl font-bold mb-2">Pairing Failed</h2>
                        <p className="text-sm text-gray-300 mb-7 leading-relaxed">{errorMessage}</p>

                        <button
                            type="button"
                            onClick={resetScanner}
                            className="w-full bg-white/10 text-white py-3.5 rounded-xl font-bold text-base hover:bg-white/20 transition-colors border border-white/10 cursor-pointer"
                        >
                            Try Again
                        </button>
                    </div>
                )}
            </div>

            <style dangerouslySetInnerHTML={{__html: `
                @keyframes laserSweep {
                    0% {
                        top: 2%;
                        opacity: 0.85;
                    }
                    48% {
                        opacity: 1;
                    }
                    50% {
                        top: calc(98% - 3px);
                        opacity: 0.85;
                    }
                    98% {
                        opacity: 1;
                    }
                    100% {
                        top: 2%;
                        opacity: 0.85;
                    }
                }
                @keyframes capturePulse {
                    0% {
                        transform: scale(0.96);
                        opacity: 0.5;
                    }
                    50% {
                        transform: scale(1.02);
                        opacity: 1;
                    }
                    100% {
                        transform: scale(1);
                        opacity: 1;
                    }
                }
                @keyframes scaleUpSpring {
                    0% {
                        transform: scale(0.65);
                        opacity: 0;
                    }
                    70% {
                        transform: scale(1.08);
                        opacity: 1;
                    }
                    100% {
                        transform: scale(1);
                        opacity: 1;
                    }
                }
                .animate-laser-sweep {
                    animation: laserSweep 2.2s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
                }
                .animate-capture-pulse {
                    animation: capturePulse 0.4s ease-out forwards;
                }
                .scale-up-spring {
                    animation: scaleUpSpring 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
                }
                .animate-spin-slow {
                    animation: spin 6s linear infinite;
                }
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}} />
        </div>
    );
};

export default MobileScannerPage;
