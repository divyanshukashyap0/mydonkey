import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRight, QrCode, Mail, Loader2 } from 'lucide-react';
import { useNavigate, Navigate, useLocation } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import QRLogin from './QRLogin';

const SMART_TV_UA_REGEX = /SmartTV|Tizen|Web0S|WebOS|Android TV|GoogleTV|BRAVIA|AFT[A-Z0-9]*|FireTV|CrKey|Roku|Viera|NetCast|Xbox|PlayStation|HbbTV|MIBOX|SHIELD|\bTV\b/i;

function getSafeRedirect(search: string): string {
    const raw = new URLSearchParams(search).get('redirect');
    return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
}

const LoginPage = () => {
    const { login, signup, loginWithGoogle, loginAsGuest, isAuthenticated, currentUser, isLoading } = useStore();
    const navigate = useNavigate();
    const location = useLocation();

    const safeRedirect = useMemo(() => getSafeRedirect(location.search), [location.search]);

    const isSmartTV = useMemo(() => {
        if (typeof navigator === 'undefined') return false;
        return SMART_TV_UA_REGEX.test(navigator.userAgent || '');
    }, []);

    // If user is already logged in (non-guest), redirect to safe target or home page
    const isAlreadyLoggedIn = !isLoading && isAuthenticated && currentUser && !currentUser.isGuest;

    useEffect(() => {
        if (isAlreadyLoggedIn) {
            navigate(safeRedirect, { replace: true });
        }
    }, [isAlreadyLoggedIn, navigate, safeRedirect]);

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [step, setStep] = useState<'email' | 'password'>('email');
    const [isSignUp, setIsSignUp] = useState(false);
    const [error, setError] = useState('');
    const [loginMethod, setLoginMethod] = useState<'email' | 'qr'>(() => {
        if (typeof window !== 'undefined') {
            const method = new URLSearchParams(window.location.search).get('method');
            if (method === 'qr') return 'qr';
            if (method === 'email') return 'email';
        }
        return typeof navigator !== 'undefined' && SMART_TV_UA_REGEX.test(navigator.userAgent || '')
            ? 'qr'
            : 'email';
    });
    const [isGoogleLoading, setIsGoogleLoading] = useState(false);

    if (isAlreadyLoggedIn) {
        return <Navigate to={safeRedirect} replace />;
    }

    const handleContinue = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        if (step === 'email' && email) {
            setStep('password');
        } else if (step === 'password' && password) {
            try {
                if (isSignUp) {
                    await signup(email, password);
                } else {
                    await login(email, password);
                }
                navigate(safeRedirect, { replace: true });
            } catch (err: any) {
                console.error(err);
                setError(err.message || 'Authentication failed. Check your credentials.');
            }
        }
    };

    return (
        <div className="min-h-screen w-full relative flex flex-col items-center justify-center overflow-y-auto px-4 py-8 bg-black font-sans text-white">

            {/* Background Image with Heavy Blur (Apple TV Style) */}
            <div className="fixed inset-0 z-0 pointer-events-none">
                <img
                    src="/login_bg.png"
                    className="w-full h-full object-cover scale-110 blur-2xl opacity-60"
                    alt="background"
                />
                <div className="absolute inset-0 bg-black/40" />
            </div>

            {/* Login Card */}
            <div className="relative z-10 w-full max-w-md p-6 sm:p-8 md:p-10 my-auto animate-in fade-in zoom-in-95 duration-500">

                <div className="flex flex-col items-center mb-8">
                    <div className="mb-5 flex items-center justify-center">
                        <img src="/logo.png" className="h-16 sm:h-20 w-auto object-contain drop-shadow-2xl" alt="MY DONKEY Logo" />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2 text-center">
                        {isSignUp ? 'Create ID' : 'Sign In'}
                    </h1>
                    <p className="text-gray-300 text-sm text-center">
                        {isSmartTV
                            ? 'Scan with your phone or enter your credentials below.'
                            : 'Your gateway to the next generation of streaming.'}
                    </p>
                </div>

                {/* Email / QR Login Tabs (Available on Phone, Smart TV, Tablet, and Desktop) */}
                <div className="flex bg-white/5 p-1 rounded-xl mb-6 border border-white/10" role="tablist" aria-label="Sign in method">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={loginMethod === 'email'}
                        onClick={() => {
                            setLoginMethod('email');
                            setError('');
                        }}
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            loginMethod === 'email' ? 'bg-white/20 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                        }`}
                    >
                        <Mail size={16} /> Email
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={loginMethod === 'qr'}
                        onClick={() => {
                            setLoginMethod('qr');
                            setError('');
                        }}
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            loginMethod === 'qr' ? 'bg-white/20 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                        }`}
                    >
                        <QrCode size={16} /> QR Code
                    </button>
                </div>

                {loginMethod === 'email' ? (
                    <form onSubmit={handleContinue} className="space-y-4">
                        <div className="bg-white/10 backdrop-blur-md rounded-xl border border-white/10 overflow-hidden shadow-lg transition-all focus-within:ring-2 focus-within:ring-white/50">
                            <div className="p-4 border-b border-white/10">
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Email</label>
                                <input
                                    type="email"
                                    autoFocus={!isSmartTV}
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    disabled={step === 'password'}
                                    className="w-full bg-transparent outline-none text-lg sm:text-xl font-medium placeholder-gray-500"
                                    placeholder="name@example.com"
                                />
                            </div>

                            {step === 'password' && (
                                <div className="p-4 animate-in slide-in-from-top-2">
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Password</label>
                                    <input
                                        type="password"
                                        autoFocus
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="w-full bg-transparent outline-none text-lg sm:text-xl font-medium placeholder-gray-500"
                                        placeholder="••••••••"
                                    />
                                </div>
                            )}
                        </div>

                        {error && <div className="text-red-400 text-xs text-center bg-red-500/10 border border-red-500/20 rounded-lg py-2 px-3">{error}</div>}

                        <button
                            type="submit"
                            className="w-full bg-white text-black py-3.5 sm:py-4 rounded-xl font-bold text-base sm:text-lg hover:bg-gray-200 transition-transform active:scale-95 shadow-xl flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                        >
                            {step === 'email' ? 'Continue' : (isSignUp ? 'Create Account' : 'Sign In')} <ArrowRight size={20} />
                        </button>
                    </form>
                ) : (
                    <>
                        {error && (
                            <div className="mb-3 text-red-400 text-xs text-center bg-red-500/10 border border-red-500/20 rounded-lg py-2 px-3">
                                {error}
                            </div>
                        )}
                        <QRLogin
                            onLoginSuccess={() => navigate(safeRedirect, { replace: true })}
                            onError={(err) => setError(err)}
                        />
                    </>
                )}

                <div className="mt-8 flex flex-col gap-4">
                    <button
                        type="button"
                        onClick={async () => {
                            try {
                                await loginAsGuest();
                                navigate(safeRedirect, { replace: true });
                            } catch (err: any) {
                                setError(err.message);
                            }
                        }}
                        className="w-full text-sm font-bold text-gray-400 hover:text-white transition uppercase tracking-wider mb-1 py-1.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                        Continue as Guest
                    </button>

                    <div className="relative">
                        <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/20"></div></div>
                        <div className="relative flex justify-center text-xs uppercase"><span className="bg-black/60 px-2 text-gray-400 backdrop-blur-sm rounded">Or sign in</span></div>
                    </div>

                    <div className="flex flex-col gap-4">
                        <button
                            type="button"
                            disabled={isGoogleLoading}
                            onClick={async () => {
                                try {
                                    setIsGoogleLoading(true);
                                    setError('');
                                    await loginWithGoogle();
                                    navigate(safeRedirect, { replace: true });
                                } catch (err: any) {
                                    console.error("Google Sign-In Error:", err);
                                    if (err.code !== 'auth/popup-closed-by-user') {
                                        setError(err.message || 'Google Sign-In failed');
                                    }
                                } finally {
                                    setIsGoogleLoading(false);
                                }
                            }}
                            className="flex items-center justify-center gap-2 bg-white/5 hover:bg-white/15 disabled:opacity-50 disabled:cursor-not-allowed border border-white/10 rounded-lg py-3 transition text-sm font-medium w-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                            {isGoogleLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin text-white" />
                            ) : (
                                <div className="w-4 h-4 bg-white rounded-full flex items-center justify-center text-black font-bold text-[10px]">G</div>
                            )}
                            <span>{isGoogleLoading ? 'Connecting to Google...' : 'Google'}</span>
                        </button>
                    </div>

                    <div className="text-center mt-2">
                        {step === 'password' && loginMethod === 'email' ? (
                            <button type="button" onClick={() => { setStep('email'); setEmail(''); setPassword(''); }} className="text-sm text-gray-400 hover:text-white transition">
                                Use a different email
                            </button>
                        ) : (
                            <button type="button" onClick={() => { setIsSignUp(!isSignUp); setLoginMethod('email'); }} className="text-sm text-gray-400 hover:text-white transition">
                                {isSignUp ? 'Already have an account? Sign In' : 'Create new My Donkey ID'}
                            </button>
                        )}
                        <span className="mx-2 text-gray-600">|</span>
                        <a href="#" className="text-sm text-gray-400 hover:text-white transition">Forgot Password?</a>
                    </div>
                </div>
            </div>

            <div className="relative z-10 mt-6 text-xs text-gray-500 text-center">
                &copy; 2026 My Donkey Inc. All rights reserved.
            </div>
        </div>
    );
};

export default LoginPage;
