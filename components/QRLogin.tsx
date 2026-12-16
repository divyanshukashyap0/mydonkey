import React, { useState, useEffect, useRef, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { signInWithCustomToken } from 'firebase/auth';
import { RefreshCw, Tv, Smartphone, Monitor } from 'lucide-react';
import { db, auth } from '../firebase';

interface QRLoginProps {
    onLoginSuccess: () => void;
    onError: (msg: string) => void;
}

function detectTargetDevice(): { label: string; kind: 'tv' | 'mobile' | 'desktop' } {
    if (typeof navigator === 'undefined') {
        return { label: 'Web Browser', kind: 'desktop' };
    }
    const ua = navigator.userAgent || '';
    if (/Android TV|GoogleTV|BRAVIA|SHIELD|MIBOX/i.test(ua)) return { label: 'Android TV', kind: 'tv' };
    if (/AFT[A-Z0-9]*|FireTV/i.test(ua)) return { label: 'Fire TV', kind: 'tv' };
    if (/Tizen/i.test(ua)) return { label: 'Samsung Smart TV', kind: 'tv' };
    if (/Web0S|WebOS/i.test(ua)) return { label: 'LG Smart TV', kind: 'tv' };
    if (/SmartTV|Roku|Viera|NetCast|Xbox|PlayStation|CrKey|HbbTV|\bTV\b/i.test(ua)) return { label: 'Smart TV', kind: 'tv' };
    if (/iPhone/i.test(ua)) return { label: 'iPhone', kind: 'mobile' };
    if (/iPad/i.test(ua)) return { label: 'iPad', kind: 'mobile' };
    if (/Android/i.test(ua)) {
        return /Mobile/i.test(ua)
            ? { label: 'Android Phone', kind: 'mobile' }
            : { label: 'Android Tablet', kind: 'mobile' };
    }
    if (/Macintosh/i.test(ua)) return { label: 'Mac Browser', kind: 'desktop' };
    if (/Windows/i.test(ua)) return { label: 'Windows PC', kind: 'desktop' };
    return { label: 'Web Browser', kind: 'desktop' };
}

const QRLogin: React.FC<QRLoginProps> = ({ onLoginSuccess, onError }) => {
    const [sessionId, setSessionId] = useState<string>('');
    const [qrValue, setQrValue] = useState<string>('');
    const [timeLeft, setTimeLeft] = useState<number>(120);
    const [phase, setPhase] = useState<'creating' | 'waiting' | 'signing_in'>('creating');

    const mountedRef = useRef(true);
    const signingInRef = useRef(false);
    const deviceInfo = useRef(detectTargetDevice());

    const completeSignIn = useCallback(async (customToken: string) => {
        if (signingInRef.current || !mountedRef.current) return;
        signingInRef.current = true;
        setPhase('signing_in');
        onError('');

        try {
            await signInWithCustomToken(auth, customToken);
            if (mountedRef.current) {
                onLoginSuccess();
            }
        } catch (err) {
            console.error('Failed to sign in with QR custom token:', err);
            signingInRef.current = false;
            if (mountedRef.current) {
                setPhase('waiting');
                onError('Failed to complete QR sign in. Please refresh the code and try again.');
            }
        }
    }, [onError, onLoginSuccess]);

    const generateQR = useCallback(async () => {
        if (!mountedRef.current) return;
        signingInRef.current = false;
        setPhase('creating');
        onError('');

        const newSessionId = Math.floor(100000 + Math.random() * 900000).toString();
        const targetDevice = deviceInfo.current.label;
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const loginUrl = `${origin}/scan?sessionId=${newSessionId}`;

        // Set local state immediately once session is persisted via Firestore or API fallback
        let created = false;
        try {
            await setDoc(doc(db, 'qr_sessions', newSessionId), {
                sessionId: newSessionId,
                status: 'pending',
                targetDevice,
                createdAt: serverTimestamp(),
                expiresAt: new Date(Date.now() + 120 * 1000)
            });
            created = true;
        } catch (firestoreErr) {
            console.warn('Direct Firestore QR session write failed, trying API fallback:', firestoreErr);
            try {
                const res = await fetch('/api/approve-qr', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'create',
                        sessionId: newSessionId,
                        targetDevice
                    })
                });
                if (res.ok) {
                    created = true;
                }
            } catch (apiErr) {
                console.error('QR API create fallback error:', apiErr);
            }
        }

        if (!mountedRef.current) return;

        if (created) {
            setSessionId(newSessionId);
            setQrValue(loginUrl);
            setTimeLeft(120);
            setPhase('waiting');
        } else {
            onError('Unable to create QR session. Check your internet connection and tap Refresh.');
            setPhase('waiting');
        }
    }, [onError]);

    useEffect(() => {
        mountedRef.current = true;
        generateQR();
        return () => {
            mountedRef.current = false;
        };
    }, [generateQR]);

    // Real-time Firestore listener + HTTPS polling fallback (crucial for Smart TVs / strict WebViews)
    useEffect(() => {
        if (!sessionId) return;

        let active = true;

        const unsubscribe = onSnapshot(
            doc(db, 'qr_sessions', sessionId),
            (docSnap) => {
                if (!active || !docSnap.exists()) return;
                const data = docSnap.data();
                if (data.status === 'approved' && data.customToken) {
                    completeSignIn(data.customToken);
                } else if (data.status === 'expired' && !signingInRef.current) {
                    generateQR();
                }
            },
            (err) => {
                // Silent fallback: HTTPS polling below keeps working even if Firestore WebChannel fails on TV
                console.warn('QR onSnapshot fallback active:', err?.message || err);
            }
        );

        const pollTimer = setInterval(async () => {
            if (!active || signingInRef.current) return;
            try {
                const res = await fetch(`/api/approve-qr?sessionId=${encodeURIComponent(sessionId)}`, {
                    cache: 'no-store'
                });
                if (!active || !res.ok) return;
                const data = await res.json();
                if (data?.status === 'approved' && data?.customToken) {
                    completeSignIn(data.customToken);
                } else if (data?.status === 'expired' && !signingInRef.current) {
                    generateQR();
                }
            } catch (_) {
                // Ignore transient network errors between polls
            }
        }, 2500);

        return () => {
            active = false;
            unsubscribe();
            clearInterval(pollTimer);
        };
    }, [sessionId, completeSignIn, generateQR]);

    // Clean countdown timer (never runs generateQR inside setState updater)
    useEffect(() => {
        if (!sessionId || phase !== 'waiting') return;
        const timer = setInterval(() => {
            setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);

        return () => clearInterval(timer);
    }, [sessionId, phase]);

    useEffect(() => {
        if (timeLeft === 0 && sessionId && phase === 'waiting' && !signingInRef.current) {
            generateQR();
        }
    }, [timeLeft, sessionId, phase, generateQR]);

    const formattedCode = sessionId ? `${sessionId.slice(0, 3)} ${sessionId.slice(3)}` : '--- ---';
    const scanHost = typeof window !== 'undefined' ? `${window.location.host}/scan` : 'mydonkey.in/scan';
    const DeviceIcon = deviceInfo.current.kind === 'tv' ? Tv : deviceInfo.current.kind === 'mobile' ? Smartphone : Monitor;

    return (
        <div className="flex flex-col items-center justify-center py-2 sm:py-4 animate-in fade-in duration-500">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-gray-200 mb-3">
                <DeviceIcon size={13} className="text-brand-red" />
                <span>Signing in to {deviceInfo.current.label}</span>
            </div>

            <h3 className="text-lg sm:text-xl font-bold mb-1.5 text-center">Scan or Pair with Code</h3>
            <p className="text-xs sm:text-sm text-gray-300 mb-5 text-center max-w-xs leading-relaxed">
                Point your phone camera at this QR code, or open{' '}
                <span className="text-white font-semibold">{scanHost}</span>{' '}
                on a logged-in device and enter the 6-digit code.
            </p>

            <div className="bg-white p-4 sm:p-5 rounded-2xl mb-4 shadow-2xl shadow-brand-red/20 border-4 border-white/15 relative group">
                {/* Precision HUD Corner Reticles */}
                <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-brand-red pointer-events-none" />
                <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-brand-red pointer-events-none" />
                <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-brand-red pointer-events-none" />
                <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-brand-red pointer-events-none" />

                {qrValue ? (
                    <div className="flex flex-col items-center relative">
                        <div className="relative overflow-hidden rounded-lg w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center bg-white">
                            <QRCodeSVG
                                value={qrValue}
                                size={220}
                                level="M"
                                includeMargin={true}
                                className="w-full h-full"
                            />
                            {/* Subtle ambient scan line */}
                            <div className="absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-brand-red/60 to-transparent pointer-events-none animate-qr-ambient" />
                        </div>
                        <div className="mt-3 pt-3 border-t border-gray-200 w-full text-center">
                            <p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1 font-semibold">Pairing Code</p>
                            <p className="text-2xl sm:text-3xl font-mono font-black tracking-[0.18em] text-black select-all">
                                {formattedCode}
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="w-44 h-44 sm:w-52 sm:h-52 bg-gray-900 rounded-xl animate-pulse flex items-center justify-center">
                        <div className="w-10 h-10 border-4 border-brand-red border-t-transparent rounded-full animate-spin"></div>
                    </div>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 text-xs sm:text-sm text-gray-300">
                <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${phase === 'signing_in' ? 'bg-emerald-400' : 'bg-brand-red'} animate-pulse`}></div>
                    {phase === 'signing_in' ? (
                        <span className="text-emerald-400 font-semibold">Approved! Signing you in...</span>
                    ) : (
                        <span>
                            Refreshes in <span className="font-bold text-white">{timeLeft}s</span>
                        </span>
                    )}
                </div>

                {phase !== 'signing_in' && (
                    <button
                        type="button"
                        onClick={generateQR}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
                    >
                        <RefreshCw size={12} />
                        <span>New Code</span>
                    </button>
                )}
            </div>

            <style dangerouslySetInnerHTML={{__html: `
                @keyframes qrAmbient {
                    0% { top: 2%; opacity: 0; }
                    15% { opacity: 0.8; }
                    85% { opacity: 0.8; }
                    100% { top: 96%; opacity: 0; }
                }
                .animate-qr-ambient {
                    animation: qrAmbient 3s ease-in-out infinite;
                }
            `}} />
        </div>
    );
};

export default QRLogin;
