import React, { useEffect, useState, useRef, useCallback } from 'react';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Loader2, ExternalLink, RefreshCw } from 'lucide-react';
import { auth, db } from '../firebase';
import { useStore } from '../context/StoreContext';

const PENDING_KEY = 'mydonkey_app_auth_pending';

function extractGooglePhoto(user: any): string {
    if (!user) return '';
    if (user.photoURL && typeof user.photoURL === 'string') return user.photoURL;
    if (Array.isArray(user.providerData)) {
        const googleProvider = user.providerData.find((p: any) => p?.providerId === 'google.com' && p?.photoURL);
        if (googleProvider?.photoURL) return googleProvider.photoURL;
    }
    return '';
}

const AppAuthHandoffPage: React.FC = () => {
    const { isLoading } = useStore();
    const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    const sessionId = (params.get('sessionId') || '').trim();
    const isAuto = params.get('auto') === '1';

    const [phase, setPhase] = useState<'checking' | 'redirecting' | 'ready_confirm' | 'approving' | 'done' | 'error'>('checking');
    const [message, setMessage] = useState('Connecting to Google...');
    const startedRedirectRef = useRef(false);
    const approvingRef = useRef(false);

    const callbackUrl = sessionId
        ? `mydonkey://auth-callback?sessionId=${encodeURIComponent(sessionId)}`
        : 'mydonkey://auth-callback?cancelled=1';

    const completeApproval = useCallback(async (user: any) => {
        if (!user || user.isAnonymous || !/^\d{6}$/.test(sessionId) || approvingRef.current) return;
        approvingRef.current = true;
        setPhase('approving');
        setMessage('Finishing sign in and returning to My Donkey...');

        try {
            try {
                sessionStorage.removeItem(PENDING_KEY);
            } catch {}

            const googlePhoto = extractGooglePhoto(user);
            if (googlePhoto) {
                updateDoc(doc(db, 'users', user.uid, 'profiles', 'main'), {
                    avatarUrl: googlePhoto
                }).catch(() => {});
            }

            const idToken = await user.getIdToken();
            const res = await fetch('/api/approve-qr', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({
                    action: 'approve',
                    sessionId,
                    userId: user.uid,
                    deviceName: 'My Donkey Android App'
                })
            });

            if (!res.ok) {
                const text = await res.text();
                let errMsg = 'Could not complete sign in.';
                try {
                    const parsed = JSON.parse(text);
                    if (parsed?.error) errMsg = parsed.error;
                } catch {}
                throw new Error(errMsg);
            }

            setPhase('done');
            setMessage('Signed in! Returning to My Donkey...');
            window.location.replace(callbackUrl);
        } catch (err: any) {
            approvingRef.current = false;
            setPhase('error');
            setMessage(err?.message || 'Sign in failed. Please try again.');
        }
    }, [sessionId, callbackUrl]);

    const startGoogleRedirect = useCallback(async () => {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        setPhase('redirecting');
        setMessage('Redirecting to Google...');
        try {
            sessionStorage.setItem(PENDING_KEY, sessionId);
        } catch {}

        try {
            await signInWithRedirect(auth, provider);
        } catch (err: any) {
            setPhase('error');
            setMessage(err?.message || 'Unable to open Google sign in.');
        }
    }, [sessionId]);

    const startGooglePopupFallback = async () => {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        setPhase('redirecting');
        setMessage('Waiting for Google account selection...');
        try {
            const cred = await signInWithPopup(auth, provider);
            if (cred?.user) {
                await completeApproval(cred.user);
            }
        } catch (err: any) {
            if (err?.code === 'auth/popup-blocked') {
                await startGoogleRedirect();
            } else if (err?.code !== 'auth/popup-closed-by-user') {
                setPhase('error');
                setMessage(err?.message || 'Google sign in failed.');
            } else {
                setPhase('ready_confirm');
                setMessage('Sign in cancelled. Tap below to continue with Google.');
            }
        }
    };

    useEffect(() => {
        if (!/^\d{6}$/.test(sessionId)) {
            setPhase('error');
            setMessage('Invalid authentication session. Please return to the app and try again.');
            return;
        }
        if (isLoading) return;

        const current = auth.currentUser;
        const returnedFromRedirect = (() => {
            try {
                return sessionStorage.getItem(PENDING_KEY) === sessionId;
            } catch {
                return false;
            }
        })();

        // If we just returned from Google OAuth redirect and have a real user, hand session back immediately
        if (returnedFromRedirect && current && !current.isAnonymous) {
            completeApproval(current);
            return;
        }

        // If browser already has a signed-in Google/MyDonkey account from Chrome, offer 1-tap or switch account
        if (current && !current.isAnonymous) {
            setPhase('ready_confirm');
            setMessage(`Signed in as ${current.email || current.displayName || 'your account'}`);
            return;
        }

        // Returned from redirect with no user (e.g. user pressed Back or browser blocked redirect storage)
        if (returnedFromRedirect) {
            try {
                sessionStorage.removeItem(PENDING_KEY);
            } catch {}
            setPhase('ready_confirm');
            setMessage('Tap Continue with Google to finish signing in.');
            return;
        }

        // Fresh launch from Android app -> immediately redirect straight to Google in Chrome Custom Tab
        if (isAuto && !startedRedirectRef.current) {
            startedRedirectRef.current = true;
            startGoogleRedirect();
        } else {
            setPhase('ready_confirm');
            setMessage('Continue with your Google account.');
        }
    }, [isLoading, sessionId, isAuto, completeApproval, startGoogleRedirect]);

    return (
        <div className="min-h-screen bg-[#0A0A0C] text-white flex flex-col items-center justify-center p-6">
            <div className="w-full max-w-sm bg-[#141418] border border-white/10 rounded-2xl p-7 text-center shadow-2xl">
                <img src="/logo.png" alt="My Donkey" className="h-12 w-auto mx-auto mb-6 object-contain" />

                {(phase === 'checking' || phase === 'redirecting' || phase === 'approving') && (
                    <div className="flex flex-col items-center">
                        <Loader2 className="w-9 h-9 text-brand-red animate-spin mb-4" />
                        <h1 className="text-lg font-bold mb-1.5">Google Sign In</h1>
                        <p className="text-sm text-gray-300 leading-relaxed mb-5">{message}</p>
                        <button
                            type="button"
                            onClick={startGooglePopupFallback}
                            className="text-xs text-gray-400 hover:text-white underline cursor-pointer"
                        >
                            Not redirecting? Tap here
                        </button>
                    </div>
                )}

                {phase === 'ready_confirm' && (
                    <div className="flex flex-col gap-3">
                        <h1 className="text-xl font-bold">Sign in to My Donkey</h1>
                        <p className="text-sm text-gray-300 mb-3 leading-relaxed">{message}</p>

                        {auth.currentUser && !auth.currentUser.isAnonymous && (
                            <button
                                type="button"
                                onClick={() => completeApproval(auth.currentUser)}
                                className="w-full bg-brand-red hover:bg-red-700 text-white py-3.5 rounded-xl font-bold text-sm transition cursor-pointer"
                            >
                                Continue as {auth.currentUser.email || 'Current Account'}
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={startGooglePopupFallback}
                            className="w-full bg-white text-black hover:bg-gray-200 py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                        >
                            <span className="w-4 h-4 rounded-full bg-black text-white text-[10px] font-bold flex items-center justify-center">G</span>
                            <span>{auth.currentUser && !auth.currentUser.isAnonymous ? 'Use Another Google Account' : 'Continue with Google'}</span>
                        </button>

                        <a
                            href="mydonkey://auth-callback?cancelled=1"
                            className="mt-1 text-xs text-gray-400 hover:text-white py-2"
                        >
                            Cancel and return to app
                        </a>
                    </div>
                )}

                {phase === 'done' && (
                    <div className="flex flex-col items-center">
                        <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mb-4">
                            <CheckCircle2 size={30} />
                        </div>
                        <h1 className="text-xl font-bold mb-1.5">Signed In</h1>
                        <p className="text-sm text-gray-300 mb-6">{message}</p>
                        <a
                            href={callbackUrl}
                            className="w-full bg-white text-black py-3.5 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2"
                        >
                            <span>Return to My Donkey App</span>
                            <ExternalLink size={16} />
                        </a>
                    </div>
                )}

                {phase === 'error' && (
                    <div className="flex flex-col items-center">
                        <h1 className="text-xl font-bold mb-2 text-red-400">Sign In Issue</h1>
                        <p className="text-sm text-gray-300 mb-6 leading-relaxed">{message}</p>
                        <button
                            type="button"
                            onClick={startGooglePopupFallback}
                            className="w-full bg-white text-black py-3 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 mb-3 cursor-pointer"
                        >
                            <RefreshCw size={15} />
                            <span>Try Google Again</span>
                        </button>
                        <a
                            href="mydonkey://auth-callback?cancelled=1"
                            className="text-xs text-gray-400 hover:text-white py-1.5"
                        >
                            Return to App
                        </a>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AppAuthHandoffPage;
