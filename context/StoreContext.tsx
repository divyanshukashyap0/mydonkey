import React, { createContext, useContext, useState, ReactNode, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    Content,
    User as AppUser,
    SiteSettings,
    Section,
    Profile,
    Notification,
    Plan,
    Subscription,
    PaymentMethod,
    Invoice,
    Device,
    ContentRequest,
    Page,
    ContinueWatchingItem,
} from '../types';
import Loader from '../components/Loader';
import { auth, db } from '../firebase';
import { sendSubscriptionEmail } from '../utils/emailService';
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut,
    createUserWithEmailAndPassword,
    User as FirebaseUser,
    GoogleAuthProvider,
    OAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    getRedirectResult,
    sendPasswordResetEmail,
    updateEmail,
    deleteUser,
    setPersistence,
    browserLocalPersistence,
    signInAnonymously,
    signInWithCustomToken
} from 'firebase/auth';
import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    orderBy,
    where,
    limit,
    serverTimestamp,
    getDocsFromCache,
    increment,
    writeBatch,
} from 'firebase/firestore';
import { idbGet, idbSet } from '../utils/idbCache';
import { FALLBACK_CATALOG, FALLBACK_SECTIONS, fetchDynamicFallbackContent, buildDynamicSections } from '../services/fallbackCatalog';
import { isIndianOrMarvelContent } from '../services/recommendationService';
import { deduplicateContentList, getContentIdentityKeys, isContentSeen, markContentSeen } from '../utils/contentDedup';
import { bulkSaveContentTitles, saveContentTitle } from '../utils/titleManager';

// Resolve the user's Google account profile photo from Firebase Auth user (upscaled to s256 for sharp rendering)
const getGoogleProfilePhoto = (user: FirebaseUser | null | undefined): string => {
    if (!user) return '';
    const googleProvider = user.providerData?.find(p => p.providerId === 'google.com');
    const rawUrl = googleProvider?.photoURL || (googleProvider ? user.photoURL : '') || '';
    if (!rawUrl) return '';
    return rawUrl.replace(/=s\d+-c$/, '=s256-c');
};

interface StoreContextType {
    isAuthenticated: boolean;
    isLoading: boolean;
    isQuotaExceeded: boolean;
    login: (email: string, password: string) => Promise<void>;
    signup: (email: string, password: string) => Promise<void>;
    loginWithGoogle: () => Promise<void>;
    loginWithApple: () => Promise<void>;
    loginAsGuest: () => Promise<void>;
    logout: () => void;
    content: Content[];
    rawContent: Content[];
    exclusiveContent: Content[];
    users: AppUser[];
    currentUser: AppUser | null;
    currentProfile: Profile | null;
    userProfiles: Profile[];
    settings: SiteSettings;
    sections: Section[];
    plans: Plan[];
    notifications: Notification[];
    addContent: (item: Content) => Promise<void>;
    updateContent: (id: string, updates: Partial<Content>) => Promise<void>;
    deleteContent: (id: string) => Promise<void>;
    updateSettings: (updates: Partial<SiteSettings>) => Promise<void>;
    updateSections: (sections: Section[]) => Promise<void>;
    toggleSectionVisibility: (id: string) => Promise<void>;
    updateUser: (updates: Partial<AppUser>) => Promise<void>;
    toggleWatchlist: (contentId: string) => Promise<void>;
    switchProfile: (profileId: string | null | Profile) => void;
    addProfile: (name: string, isKids: boolean, avatarUrl: string) => Promise<Profile | void>;
    updateProfile: (profileId: string, updates: Partial<Profile>) => Promise<void>;
    deleteProfile: (profileId: string) => Promise<void>;
    updatePlaybackProgress: (movieId: string, progress: number, stoppedAt: number, duration: number, contentData?: Partial<Content>) => Promise<void>;
    addToWatchHistory: (contentOrId: Content | string) => Promise<void>;
    removeFromContinueWatching: (movieId: string) => Promise<void>;
    updateFavoriteGenres: (genres: string[]) => Promise<void>;
    updateUserEmail: (newEmail: string) => Promise<void>;
    triggerPasswordReset: () => Promise<void>;
    updateSubscriptionPlan: (planId: string, paymentResponse?: any) => Promise<void>;
    addPaymentMethod: (method: Omit<PaymentMethod, 'id'>) => Promise<void>;
    deletePaymentMethod: (id: string) => Promise<void>;
    getBillingHistory: () => Promise<Invoice[]>;
    getDevices: () => Promise<Device[]>;
    logoutDevice: (deviceId: string) => Promise<void>;
    logoutAllDevices: () => Promise<void>;
    updateProfileAvatar: (url: string) => Promise<void>;
    unlockContent: (code: string) => Promise<{ success: boolean; contentId?: string; message: string }>;
    markNotificationAsRead: (id: string) => Promise<void>;
    isInstallable: boolean;
    isIOS: boolean;
    installPwa: () => void;
    contentRequests: ContentRequest[];
    submitContentRequest: (title: string) => Promise<void>;
    updateContentRequest: (id: string, updates: Partial<ContentRequest>) => Promise<void>;
    updateContentDuration: (id: string, duration: string) => Promise<void>;
    pages: Page[];
    addPage: (page: Page) => Promise<void>;
    updatePage: (id: string, updates: Partial<Page>) => Promise<void>;
    deletePage: (id: string) => Promise<void>;
    incrementViews: (contentId: string) => Promise<void>;
    incrementLikes: (contentId: string) => Promise<void>;
    publishCatalog: () => Promise<void>;
    fetchContentById: (id: string) => Promise<Content | null>;
    hibernateCatalogToRom: () => Promise<void>;
    restoreCatalogFromRom: () => Promise<void>;
    likedContent: string[];
    toggleLike: (contentId: string) => Promise<void>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

const DEFAULT_SETTINGS: SiteSettings = {
    siteName: "MY DONKEY",
    siteUrl: "https://www.mydonkey.in",
    heroVideoQuality: 'hd1080',
    heroContentIds: [],
    maintenanceMode: false,
    theme: 'default',
    websiteFont: 'Inter',
    rankFont: 'Anton',
    heroFont: 'Inter',
    facebookUrl: '',
    instagramUrl: '',
    twitterUrl: '',
    youtubeUrl: '',
    linkedinUrl: '',
    baseContentServer: 'nxsha',
    embedProxyBaseUrl: 'https://proxy.garageband.rocks',
    embedMovieType: 'movie',
    embedTvType: 'tv',
    announcementBanner: '',
    guestAccessEnabled: true,
    enableAdShield: true,
    adShieldMode: 'strict'
};

export const PERMANENT_ADMINS = ['divyanshukashyap2430955@gmail.com', 'divyanshu00884466@gmail.com'];

/**
 * Strict 5-Second Timeout Helper:
 * Ensures no Firebase operation hangs indefinitely (e.g. during exponential backoff after quota exhaustion).
 * If Firebase does not respond within 5000ms, the promise rejects and the fallback state takes over.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs = 5000): Promise<T> {
    let timer: any;
    const timeoutPromise = new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`Firebase operation timed out after ${timeoutMs}ms`));
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timer);
    });
}

/**
 * Ensures clean section configuration:
 * 1. Purges any "Marvel Series & Sagas", "Marvel Saga", or redundant Marvel sections.
 * 2. Strictly guarantees only ONE canonical "Marvel Cinematic Universe" rail exists.
 */
export function sanitizeSections(rawSections: Section[]): Section[] {
    if (!rawSections || !Array.isArray(rawSections)) return [];

    // Filter out any "marvel series", "marvel saga", "marvel series & sagas"
    const withoutSagas = rawSections.filter(s => {
        const title = (s.title || '').toLowerCase();
        if (title.includes('marvel') && (title.includes('saga') || title.includes('series'))) {
            return false;
        }
        return true;
    });

    // Deduplicate Marvel sections - strictly keep only ONE canonical "Marvel Cinematic Universe"
    let seenMarvel = false;
    const result: Section[] = [];
    for (const sec of withoutSagas) {
        const titleLower = (sec.title || '').toLowerCase();
        const tagLower = (sec.tagFilter || '').toLowerCase();
        const isMarvel = titleLower.includes('marvel') || tagLower === 'marvel';

        if (isMarvel) {
            if (!seenMarvel) {
                seenMarvel = true;
                result.push({
                    ...sec,
                    title: 'Marvel Cinematic Universe',
                    tagFilter: 'Marvel',
                    showRanking: true
                });
            }
        } else if (sec.id === 'sec_indian_webseries' || (titleLower.includes('web series') && sec.tagFilter === 'Indian') || titleLower.includes('web series')) {
            const fallbackSeriesIds = [
                'tmdb_79352', 'tmdb_84105', 'tmdb_93352', 'tmdb_101352', 'tmdb_111363',
                'tmdb_132117', 'tmdb_89113', 'tmdb_103051', 'tmdb_100911', 'tmdb_100612',
                'tmdb_124411', 'tmdb_138211', 'tmdb_90966', 'tmdb_87508', 'tmdb_213895',
                'tmdb_156714', 'tmdb_203832'
            ];
            const existingIds = Array.isArray(sec.contentIds) ? sec.contentIds : [];
            const mergedIds = existingIds.length >= 10 
                ? existingIds 
                : [...existingIds, ...fallbackSeriesIds].filter((id, idx, arr) => arr.indexOf(id) === idx);

            result.push({
                ...sec,
                title: sec.title || 'Top Indian Web Series',
                tagFilter: 'Web Series',
                contentIds: mergedIds
            });
        } else {
            result.push(sec);
        }
    }
    return result;
}

export const StoreProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
    const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
        try {
            const cached = localStorage.getItem('cachedUser');
            return cached ? JSON.parse(cached) : null;
        } catch {
            return null;
        }
    });
    const [currentProfile, setCurrentProfile] = useState<Profile | null>(() => {
        try {
            const cached = localStorage.getItem('cachedProfile');
            return cached ? JSON.parse(cached) : null;
        } catch {
            return null;
        }
    });
    const [userProfiles, setUserProfiles] = useState<Profile[]>(() => {
        try {
            const cached = localStorage.getItem('cachedUserProfiles');
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });
    const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
        try {
            return Boolean(localStorage.getItem('cachedUser'));
        } catch {
            return false;
        }
    });
    const [isLoading, setIsLoading] = useState(true);
    const firebaseDataReceivedRef = useRef(false);

    // Helpers to atomically update state and localStorage
    const setAndPersistUser = (user: AppUser | null) => {
        if (user) {
            try {
                const raw = localStorage.getItem('my_donkey_watch_history');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    user.continueWatching = Array.isArray(parsed) ? parsed.slice(0, 10) : [];
                }
            } catch (_) {}
        }
        setCurrentUser(user);
        try {
            if (user) {
                localStorage.setItem('cachedUser', JSON.stringify(user));
            } else {
                localStorage.removeItem('cachedUser');
            }
        } catch {}
    };

    const setAndPersistProfile = (profile: Profile | null) => {
        setCurrentProfile(profile);
        try {
            if (profile) {
                localStorage.setItem('cachedProfile', JSON.stringify(profile));
                localStorage.setItem('selectedProfileId', profile.id);
            } else {
                localStorage.removeItem('cachedProfile');
                localStorage.removeItem('selectedProfileId');
            }
        } catch {}
    };

    const setAndPersistUserProfiles = (profiles: Profile[]) => {
        setUserProfiles(profiles);
        try {
            if (profiles && profiles.length > 0) {
                localStorage.setItem('cachedUserProfiles', JSON.stringify(profiles));
            } else {
                localStorage.removeItem('cachedUserProfiles');
            }
        } catch {}
    };

    const [content, setContent] = useState<Content[]>(FALLBACK_CATALOG);
    // Load cached settings/plans if available
    const [settings, setSettings] = useState<SiteSettings>(() => {
        const cached = localStorage.getItem('globalSettings');
        return cached ? JSON.parse(cached) : DEFAULT_SETTINGS;
    });

    const [sections, setSections] = useState<Section[]>(() => sanitizeSections(FALLBACK_SECTIONS));
    const [isQuotaExceeded, setIsQuotaExceeded] = useState<boolean>(() => {
        try {
            return sessionStorage.getItem('firebase_quota_exceeded') === 'true';
        } catch {
            return false;
        }
    });
    const [users, setUsers] = useState<AppUser[]>([]);

    // Load cached plans if available
    const [plans, setPlans] = useState<Plan[]>(() => {
        const cached = localStorage.getItem('cachedPlans');
        return cached ? JSON.parse(cached) : [];
    });
    const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
    const [isInstallable, setIsInstallable] = useState(false);
    const [isIOS, setIsIOS] = useState(false);
    const [contentRequests, setContentRequests] = useState<ContentRequest[]>([]);
    const [pages, setPages] = useState<Page[]>([]);
    const [likedContent, setLikedContent] = useState<string[]>(() => {
        try {
            const cached = localStorage.getItem('my_donkey_liked_content');
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });

    // Track versions in memory to prevent infinite loops if LocalStorage fails
    const localContentVersionRef = React.useRef(parseInt(localStorage.getItem('contentVersion') || '0'));
    const localSectionsVersionRef = React.useRef(parseInt(localStorage.getItem('sectionsVersion') || '0'));
    const fetchedContentDocsRef = useRef<Map<string, Content>>(new Map());
    const inFlightDocFetchesRef = useRef<Map<string, Promise<Content | null>>>(new Map());
    const isHibernatedRef = useRef<boolean>(false);
    const latestContentRef = useRef<Content[]>(content);
    const latestSectionsRef = useRef<Section[]>(sections);
    const latestPagesRef = useRef<Page[]>(pages);
    latestContentRef.current = content;
    latestSectionsRef.current = sections;
    latestPagesRef.current = pages;

    // Helper to heal broken/dummy poster and backdrop URLs and synchronize with curated catalog
    const healAndMergeCatalog = useCallback((existing: Content[]): Content[] => {
        const curatedMap = new Map<string, Content>();
        const curatedByIdentity = new Map<string, Content>();
        FALLBACK_CATALOG.forEach(item => {
            curatedMap.set(item.id, item);
            getContentIdentityKeys(item).forEach(key => {
                if (!curatedByIdentity.has(key)) curatedByIdentity.set(key, item);
            });
        });

        const brokenPatterns = ['_poster.jpg', '_backdrop.jpg', 'geCRueV3ElhRTr0xtJu3J8WODRf', 'jYW3jHl8D1wS4w7w9H4t9w8l'];

        // Filter out zombie / phantom documents that have no valid title and no poster
        const validExisting = (existing || []).filter(item => {
            if (!item) return false;
            const hasTitle = item.title && item.title !== 'undefined' && item.title !== 'null' && item.title.trim() !== '';
            const hasImage = Boolean(item.poster_path || item.backdrop_path || (item as any).posterUrl || (item as any).bannerUrl);
            if (!hasTitle && !hasImage && !curatedMap.has(item.id)) {
                return false;
            }
            return true;
        });

        const healedRaw = validExisting.map(item => {
            let curated = curatedMap.get(item.id);
            if (!curated) {
                for (const key of getContentIdentityKeys(item)) {
                    const match = curatedByIdentity.get(key);
                    if (match) {
                        curated = match;
                        break;
                    }
                }
            }
            if (curated) {
                return {
                    ...item,
                    ...curated,
                    id: curated.id,
                    isPublished: true,
                    allowPlayback: true,
                };
            }
            const posterBroken = !item.poster_path || brokenPatterns.some(p => item.poster_path?.includes(p));
            const backdropBroken = !item.backdrop_path || brokenPatterns.some(p => item.backdrop_path?.includes(p));
            if (posterBroken && item.backdrop_path && !backdropBroken) {
                return { ...item, poster_path: item.backdrop_path };
            }
            return item;
        });

        const healed = deduplicateContentList(healedRaw);
        const seenKeys = new Set<string>();
        healed.forEach(h => markContentSeen(h, seenKeys));

        FALLBACK_CATALOG.forEach(item => {
            if (!isContentSeen(item, seenKeys)) {
                markContentSeen(item, seenKeys);
                healed.push(item);
            }
        });

        return healed;
    }, []);

    const handleQuotaExceeded = useCallback((forceOffline: boolean = false) => {
        setIsQuotaExceeded(true);
        setIsLoading(false);
        if (forceOffline) {
            try {
                sessionStorage.setItem('firebase_quota_exceeded', 'true');
            } catch (e) { }
            console.warn("[Quota Fallback] Database quota exceeded. Serving offline cached/curated catalog.");
        } else {
            console.warn("[Quota Fallback] Network delayed or database initial sync in progress. Seamlessly serving cached/curated titles.");
        }

        setContent(prev => {
            const healed = healAndMergeCatalog(prev && prev.length > 0 ? prev : FALLBACK_CATALOG);
            idbSet('cachedContent', healed).catch(() => {});
            return healed;
        });

        setSections(prev => {
            if (!prev || prev.length === 0) return sanitizeSections(FALLBACK_SECTIONS);
            return sanitizeSections(prev);
        });

        fetchDynamicFallbackContent().then(dynamicItems => {
            if (dynamicItems && dynamicItems.length > 0) {
                const healed = healAndMergeCatalog(dynamicItems);
                setContent(healed);
                idbSet('cachedContent', healed).catch(() => {});
                // Also update sections to match the dynamically fetched content
                const dynSections = sanitizeSections(buildDynamicSections(healed));
                setSections(dynSections);
            }
        }).catch(() => {});
    }, [healAndMergeCatalog]);

    const handleQuotaExceededRef = useRef(handleQuotaExceeded);
    handleQuotaExceededRef.current = handleQuotaExceeded;

    // --- Theme Application ---
    useEffect(() => {
        if (settings.theme === 'luxury') {
            document.body.classList.add('theme-luxury');
        } else {
            document.body.classList.remove('theme-luxury');
        }
    }, [settings.theme]);

    // --- PWA Installation Logic ---
    useEffect(() => {
        const checkIOS = () => {
            // @ts-ignore
            const isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
            setIsIOS(isIOSDevice);

            const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
            if (isIOSDevice && !isStandalone) {
                setIsInstallable(true);
            }
        };

        const handler = (e: any) => {
            e.preventDefault();
            setDeferredPrompt(e);
            setIsInstallable(true);
        };

        window.addEventListener('beforeinstallprompt', handler);
        checkIOS();

        return () => window.removeEventListener('beforeinstallprompt', handler);
    }, []);

    const installPwa = async () => {
        if (isIOS) {
            alert("To install My Donkey on your iPhone/iPad:\n\n1. Tap the 'Share' icon (square with arrow) at the bottom.\n2. Scroll down and tap 'Add to Home Screen'.\n3. Tap 'Add' to confirm.");
            return;
        }

        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            setIsInstallable(false);
        }
        setDeferredPrompt(null);
    };

    // 1. Auth Listener
    useEffect(() => {
        const initAuth = async () => {
            try {
                await setPersistence(auth, browserLocalPersistence);

                // Process redirect result if any
                const result = await getRedirectResult(auth);
                if (result?.user) {
                    // The onAuthStateChanged listener will pick this up automatically
                }
            } catch (error) {
                // Auth initialization error - silent fail
            }
        };

        initAuth();

        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            setFbUser(firebaseUser);

            try {
                if (firebaseUser) {
                    // Check for Anonymous Guest
                    // Check for Anonymous Guest
                    if (firebaseUser.isAnonymous) {
                        const guestUid = firebaseUser.uid;
                        const guestEmail = `guest-${guestUid.substring(0, 6)}@guest.local`;

                        // Guest logic flows into main logic below
                    }

                    // OPTIMISTIC UPDATE: Prevent "Login Page" flash by setting auth state immediately
                    // This ensures that even if DB fetch is slow/times out, we show ProfileSelection (loading) instead of Login

                    const isGuest = firebaseUser.isAnonymous;
                    const isGoogleAuth = Boolean(firebaseUser.providerData?.some(p => p.providerId === 'google.com'));
                    const googlePhotoUrl = isGoogleAuth ? getGoogleProfilePhoto(firebaseUser) : '';
                    const enforceGoogleAvatar = isGoogleAuth && (() => {
                        try { return sessionStorage.getItem('mydonkey_google_avatar_enforce') === '1'; } catch { return false; }
                    })();
                    const defaultAvatarForUser = (isGoogleAuth && googlePhotoUrl) ? googlePhotoUrl : '/Mydonkey%20user.jpg';
                    const userEmail = isGuest ? `guest-${firebaseUser.uid.substring(0, 6)}@guest.local` : (firebaseUser.email || '');

                    // Check for Permanent Admin
                    const isPermanentAdmin = PERMANENT_ADMINS.includes(userEmail);
                    const role = isPermanentAdmin ? 'admin' : (isGuest ? 'guest' : 'user');

                    const tempUser: AppUser = {
                        uid: firebaseUser.uid,
                        email: userEmail,
                        name: firebaseUser.displayName || userEmail.split('@')[0],
                        plan: 'Free',
                        role: role,
                        status: 'active',
                        lastLoginAt: new Date().toISOString(),
                        isGuest
                    };
                    setAndPersistUser(tempUser);
                    setIsAuthenticated(true);

                    // Optimistic profile: Ensure a profile is active immediately so ProfileSelection or Logged-out state never flashes
                    if (!currentProfile || enforceGoogleAvatar) {
                        try {
                            const cachedProfRaw = localStorage.getItem('cachedProfile');
                            if (cachedProfRaw && !enforceGoogleAvatar) {
                                const parsed = JSON.parse(cachedProfRaw);
                                if (isGoogleAuth && googlePhotoUrl && (!parsed.avatarUrl || parsed.avatarUrl === '/Mydonkey%20user.jpg')) {
                                    parsed.avatarUrl = googlePhotoUrl;
                                }
                                setCurrentProfile(parsed);
                            } else {
                                const existingCached = cachedProfRaw ? JSON.parse(cachedProfRaw) : null;
                                const optimisticProfile: Profile = {
                                    id: existingCached?.id || (isGuest ? 'guest' : 'main'),
                                    name: existingCached?.name || (isGuest ? 'Guest' : (firebaseUser.displayName || userEmail.split('@')[0] || 'Me')),
                                    avatarUrl: isGuest
                                        ? 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png'
                                        : defaultAvatarForUser,
                                    isKids: Boolean(existingCached?.isKids),
                                    myList: existingCached?.myList || []
                                };
                                setAndPersistProfile(optimisticProfile);
                                setAndPersistUserProfiles([optimisticProfile]);
                            }
                        } catch {}
                    }

                    const userRef = doc(db, 'users', firebaseUser.uid);
                    const userSnap = await withTimeout(getDoc(userRef), 5000);
                    if (userSnap.exists()) {
                        firebaseDataReceivedRef.current = true;
                    }

                    if (!userSnap.exists()) {
                        const nowIso = new Date().toISOString();
                        const newAppUser: AppUser = {
                            uid: firebaseUser.uid,
                            email: userEmail,
                            name: firebaseUser.displayName || userEmail.split('@')[0],
                            plan: 'Free',
                            role: role, // Use calculated role
                            status: 'active',
                            createdAt: nowIso,
                            lastLoginAt: nowIso,
                            lastActiveAt: nowIso,
                            isGuest
                        };
                        await withTimeout(setDoc(userRef, newAppUser), 5000).catch(() => {});

                        // Create default profile
                        const profileId = isGuest ? 'guest' : 'main';
                        const defaultProfile: Profile = {
                            id: profileId,
                            name: isGuest ? 'Guest' : (firebaseUser.displayName || 'Me'),
                            avatarUrl: isGuest
                                ? 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png'
                                : defaultAvatarForUser,
                            isKids: false,
                            myList: []
                        };
                        await withTimeout(setDoc(doc(db, 'users', firebaseUser.uid, 'profiles', profileId), defaultProfile), 5000).catch(() => {});
                        setAndPersistProfile(defaultProfile);
                        setAndPersistUserProfiles([defaultProfile]);
                        setAndPersistUser(newAppUser);
                    } else {
                        // Backfill name if missing for existing users
                        const userData = userSnap.data() as AppUser;
                        const nowIso = new Date().toISOString();
                        const userUpdates: Partial<AppUser> = {
                            lastLoginAt: nowIso,
                            lastActiveAt: nowIso
                        };

                        if (!userData.createdAt) {
                            userUpdates.createdAt = userData.lastLoginAt || nowIso;
                        }

                        // Force Admin Role for Permanent Admins
                        if (isPermanentAdmin && userData.role !== 'admin') {
                            userUpdates.role = 'admin';
                            userData.role = 'admin';
                        }

                        if (!userData.name) {
                            userUpdates.name = firebaseUser.displayName || userEmail.split('@')[0];
                            userData.name = userUpdates.name;
                        }

                        setDoc(userRef, userUpdates, { merge: true }).catch(() => {});
                        // Check token version to force logout if needed
                        const localTokenVersion = localStorage.getItem('tokenVersion');
                        if (userData.tokenVersion && localTokenVersion && parseInt(localTokenVersion) < userData.tokenVersion) {
                            await signOut(auth);
                            // Cleanup happens via auth listener
                            return;
                        }
                        if (userData.tokenVersion) {
                            localStorage.setItem('tokenVersion', userData.tokenVersion.toString());
                        }

                        setAndPersistUser(userData);

                        // If guest, auto-select profile
                        if (isGuest) {
                            try {
                                const profilesSnap = await withTimeout(getDocs(collection(db, 'users', firebaseUser.uid, 'profiles')), 5000);
                                if (!profilesSnap.empty) {
                                    const guestProf = profilesSnap.docs[0].data() as Profile;
                                    setAndPersistProfile(guestProf);
                                    setAndPersistUserProfiles(profilesSnap.docs.map(d => d.data() as Profile));
                                }
                            } catch { }
                        }
                    }
                } else {
                    setAndPersistUser(null);
                    setAndPersistProfile(null);
                    setAndPersistUserProfiles([]);
                    setIsAuthenticated(false);
                }
            } catch (error) {
                console.warn("[Auth] Firebase took >5s or failed. Assuming database quota exceeded and running fallback state:", error);

                if (firebaseUser) {
                    const fallbackUser: AppUser = {
                        uid: firebaseUser.uid,
                        email: firebaseUser.email || '',
                        name: firebaseUser.displayName || (firebaseUser.email || '').split('@')[0] || 'User',
                        plan: 'Free',
                        role: PERMANENT_ADMINS.includes(firebaseUser.email || '') ? 'admin' : 'user',
                        status: 'active',
                        lastLoginAt: new Date().toISOString()
                    };
                    setAndPersistUser(fallbackUser);
                    const fallbackGooglePhoto = getGoogleProfilePhoto(firebaseUser);
                    const fallbackProfile: Profile = {
                        id: 'main',
                        name: firebaseUser.displayName || 'User',
                        avatarUrl: fallbackGooglePhoto || '/Mydonkey%20user.jpg',
                        isKids: false,
                        myList: []
                    };
                    setAndPersistProfile(fallbackProfile);
                    setAndPersistUserProfiles([fallbackProfile]);
                    setIsAuthenticated(true);
                    handleQuotaExceededRef.current();
                } else {
                    setAndPersistUser(null);
                    setAndPersistProfile(null);
                    setAndPersistUserProfiles([]);
                    setIsAuthenticated(false);
                }
            } finally {
                setIsLoading(false);
            }
        });
        return () => unsubscribe();
    }, []);

    // In-memory session tracking for view increments (zero writes on repeat views)
    const viewedContentIds = useRef<Set<string>>(new Set());

    // Instant Boot from IndexedDB Cache (0 network reads)
    useEffect(() => {
        let isMounted = true;
        const loadCache = async () => {
            try {
                if (sessionStorage.getItem('firebase_quota_exceeded') === 'true') {
                    handleQuotaExceededRef.current();
                }

                const [cachedContent, cachedVer, cachedSections, cachedSecVer] = await Promise.all([
                    idbGet<Content[]>('cachedContent'),
                    idbGet<number>('contentVersion'),
                    idbGet<Section[]>('cachedSections'),
                    idbGet<number>('sectionsVersion'),
                ]);

                if (isMounted) {
                    if (cachedContent && cachedContent.length > 0) {
                        const healed = healAndMergeCatalog(cachedContent);
                        if (!isHibernatedRef.current) setContent(healed);
                        if (cachedVer) localContentVersionRef.current = cachedVer;
                        idbSet('cachedContent', healed).catch(() => {});
                    } else {
                        if (!isHibernatedRef.current) setContent(FALLBACK_CATALOG);
                        idbSet('cachedContent', FALLBACK_CATALOG).catch(() => {});
                    }
                    if (cachedSections && cachedSections.length > 0) {
                        const cleaned = sanitizeSections(cachedSections);
                        if (!isHibernatedRef.current) setSections(cleaned);
                        if (cleaned.length !== cachedSections.length) {
                            idbSet('cachedSections', cleaned).catch(() => {});
                        }
                        if (cachedSecVer) localSectionsVersionRef.current = cachedSecVer;
                    } else if (!isHibernatedRef.current) {
                        setSections(sanitizeSections(FALLBACK_SECTIONS));
                    }
                }
            } catch (err) {
                console.warn("IndexedDB boot error:", err);
                if (isMounted) {
                    setContent(FALLBACK_CATALOG);
                    setSections(sanitizeSections(FALLBACK_SECTIONS));
                }
            }
        };
        loadCache();
        return () => { isMounted = false; };
    }, []);

    // 2. Data Sync Listeners - Decoupled from user role (Runs ONCE on mount)
    useEffect(() => {
        // A. Settings Listener (Single Doc Read - Signal for updates)
        const unsubSettings = onSnapshot(doc(db, 'settings', 'global'), async (docSnap) => {
            if (docSnap.exists()) {
                firebaseDataReceivedRef.current = true;
                const serverSettings = docSnap.data() as SiteSettings;
                setSettings(serverSettings);
                try {
                    localStorage.setItem('globalSettings', JSON.stringify(serverSettings));
                } catch (e) { console.warn("LS Full (Settings)", e); }

                // B. Content Sync Logic
                const currentLocalContentVersion = localContentVersionRef.current;
                const serverContentVersion = Number(serverSettings.contentVersion || 0);

                // Check if fresh fetch is truly necessary
                const needsContentFetch = serverContentVersion === 0 || serverContentVersion !== currentLocalContentVersion;

                if (needsContentFetch) {
                    let freshContent: Content[] = [];
                    try {
                        // 1. Try single compact catalog read (1 read vs 734 reads!)
                        const catalogSnap = await withTimeout(getDoc(doc(db, 'catalogs', 'global')), 5000);
                        if (catalogSnap.exists() && catalogSnap.data()?.items?.length > 0) {
                            freshContent = catalogSnap.data().items;
                            firebaseDataReceivedRef.current = true;
                        } else {
                            // 2. Fallback: only if catalog is not built yet
                            const contentSnap = await withTimeout(getDocs(collection(db, 'content')), 5000);
                            freshContent = contentSnap.docs.map(d => ({ ...d.data(), id: d.id } as Content));
                            if (freshContent.length > 0) firebaseDataReceivedRef.current = true;
                        }
                    } catch (err) {
                        handleQuotaExceededRef.current();
                        try {
                            const contentSnap = await getDocsFromCache(collection(db, 'content'));
                            freshContent = contentSnap.docs.map(d => ({ ...d.data(), id: d.id } as Content));
                        } catch (cacheErr) {
                            // Keep existing state
                        }
                    }

                    if (freshContent.length > 0) {
                        const healed = healAndMergeCatalog(freshContent);
                        if (!isHibernatedRef.current) setContent(healed);
                        localContentVersionRef.current = serverContentVersion;
                        idbSet('cachedContent', healed).catch(() => {});
                        idbSet('contentVersion', serverContentVersion).catch(() => {});
                    }
                }

                // C. Sections Sync Logic
                const currentLocalSectionsVersion = localSectionsVersionRef.current;
                const serverSectionsVersion = Number(serverSettings.sectionsVersion || 0);
                const needsSectionsFetch = serverSectionsVersion === 0 || serverSectionsVersion !== currentLocalSectionsVersion;

                if (needsSectionsFetch) {
                    let freshSections: Section[] = [];
                    try {
                        const sectionsSnap = await withTimeout(getDocs(query(collection(db, 'sections'), orderBy('order'))), 5000);
                        freshSections = sectionsSnap.docs.map(d => ({ ...d.data(), id: d.id } as Section));
                        if (freshSections.length > 0) firebaseDataReceivedRef.current = true;
                    } catch (err) {
                        handleQuotaExceededRef.current();
                        try {
                            const sectionsSnap = await getDocsFromCache(query(collection(db, 'sections'), orderBy('order')));
                            freshSections = sectionsSnap.docs.map(d => ({ ...d.data(), id: d.id } as Section));
                        } catch (cacheErr) { }
                    }

                    if (freshSections.length > 0) {
                        const cleaned = sanitizeSections(freshSections);
                        if (!isHibernatedRef.current) setSections(cleaned);
                        localSectionsVersionRef.current = serverSectionsVersion;
                        idbSet('cachedSections', cleaned).catch(() => {});
                        idbSet('sectionsVersion', serverSectionsVersion).catch(() => {});
                    }
                }
            }
        }, (error) => {
            handleQuotaExceededRef.current();
            if (isHibernatedRef.current) return;

            // FAILSAFE: Try to load from IndexedDB / Cache
            idbGet<Content[]>('cachedContent').then(cached => {
                if (isHibernatedRef.current) return;
                if (cached && cached.length > 0) {
                    const healed = healAndMergeCatalog(cached);
                    setContent(healed);
                } else {
                    getDocsFromCache(collection(db, 'content')).then(snap => {
                        if (isHibernatedRef.current) return;
                        if (!snap.empty) {
                            const healed = healAndMergeCatalog(snap.docs.map(d => ({ ...d.data(), id: d.id } as Content)));
                            setContent(healed);
                        } else {
                            setContent(FALLBACK_CATALOG);
                        }
                    }).catch(() => { if (!isHibernatedRef.current) setContent(FALLBACK_CATALOG); });
                }
            }).catch(() => { if (!isHibernatedRef.current) setContent(FALLBACK_CATALOG); });

            idbGet<Section[]>('cachedSections').then(cached => {
                if (isHibernatedRef.current) return;
                if (cached && cached.length > 0) setSections(sanitizeSections(cached));
                else {
                    getDocsFromCache(query(collection(db, 'sections'), orderBy('order'))).then(snap => {
                        if (isHibernatedRef.current) return;
                        if (!snap.empty) setSections(sanitizeSections(snap.docs.map(d => ({ ...d.data(), id: d.id } as Section))));
                        else setSections(sanitizeSections(FALLBACK_SECTIONS));
                    }).catch(() => { if (!isHibernatedRef.current) setSections(sanitizeSections(FALLBACK_SECTIONS)); });
                }
            }).catch(() => { if (!isHibernatedRef.current) setSections(sanitizeSections(FALLBACK_SECTIONS)); });
        });

        // Plans: Fetch once with getDocs and cache (capped at 5 seconds)
        withTimeout(getDocs(collection(db, 'plans')), 5000).then(snap => {
            if (!snap.empty) firebaseDataReceivedRef.current = true;
            const data = snap.docs.map(d => ({ ...d.data(), id: d.id } as Plan));
            if (!isHibernatedRef.current) setPlans(data);
            try { localStorage.setItem('cachedPlans', JSON.stringify(data)); } catch (e) { }
        }).catch((err) => {
            handleQuotaExceededRef.current();
            getDocsFromCache(collection(db, 'plans')).then(snap => {
                if (!snap.empty && !isHibernatedRef.current) setPlans(snap.docs.map(d => ({ ...d.data(), id: d.id } as Plan)));
            }).catch(() => {});
        });

        // Pages: Fetch once with getDocs (capped at 5 seconds)
        withTimeout(getDocs(collection(db, 'pages')), 5000).then(snap => {
            if (!snap.empty) firebaseDataReceivedRef.current = true;
            const pageList = snap.docs.map(d => ({ ...d.data(), id: d.id } as Page));
            idbSet('cachedPages', pageList).catch(() => {});
            if (!isHibernatedRef.current) setPages(pageList);
        }).catch((err) => {
            handleQuotaExceededRef.current();
            getDocsFromCache(collection(db, 'pages')).then(snap => {
                if (!snap.empty) {
                    const pageList = snap.docs.map(d => ({ ...d.data(), id: d.id } as Page));
                    idbSet('cachedPages', pageList).catch(() => {});
                    if (!isHibernatedRef.current) setPages(pageList);
                }
            }).catch(() => {});
        });

        return () => {
            unsubSettings();
        };
    }, []);

    // Automatically synchronize library titles with fast title cache for instant title resolution
    useEffect(() => {
        if (content && content.length > 0) {
            bulkSaveContentTitles(content);
        }
    }, [content]);

    // Dedicated Admin Users Listener: Only active when an admin user is logged in
    useEffect(() => {
        if (currentUser?.role !== 'admin') {
            setUsers([]);
            return;
        }

        const qUsers = query(collection(db, 'users'));
        const handleDocs = (docs: any[]) => {
            if (isHibernatedRef.current) return;
            const list = docs.map(d => ({ uid: d.id, ...d.data() } as AppUser));
            list.sort((a, b) => {
                const timeA = new Date(a.lastActiveAt || a.lastLoginAt || a.createdAt || 0).getTime();
                const timeB = new Date(b.lastActiveAt || b.lastLoginAt || b.createdAt || 0).getTime();
                return timeB - timeA;
            });
            setUsers(list);
        };

        const unsubUsers = onSnapshot(qUsers, (snap) => {
            handleDocs(snap.docs);
        }, (error) => {
            console.warn("Admin users snapshot fetch error, falling back to getDocs:", error);
            getDocs(collection(db, 'users')).then(snap => {
                handleDocs(snap.docs);
            }).catch(e => console.warn("Admin users getDocs error:", e));
        });

        return () => unsubUsers();
    }, [currentUser?.role]);

    // 3. User Specific Sync
    useEffect(() => {
        if (!fbUser) return;

        const unsubUserDoc = onSnapshot(doc(db, 'users', fbUser.uid), (doc) => {
            if (doc.exists()) {
                const data = doc.data() as AppUser;
                const isPermanentAdmin = Boolean(data.email && PERMANENT_ADMINS.includes(data.email));
                setAndPersistUser(isPermanentAdmin ? { ...data, role: 'admin' } : data);
            }
        }, (error) => {
            if (error?.code === 'resource-exhausted' || error?.message?.toLowerCase().includes('quota')) {
                handleQuotaExceededRef.current();
            }
        });

        const unsubProfiles = onSnapshot(collection(db, 'users', fbUser.uid, 'profiles'), (snap) => {
            const isGoogleAuth = Boolean(fbUser.providerData?.some(p => p.providerId === 'google.com'));
            const googlePhotoUrl = isGoogleAuth ? getGoogleProfilePhoto(fbUser) : '';
            const defaultAvatar = googlePhotoUrl || '/Mydonkey%20user.jpg';
            let enforceGoogleAvatar = false;
            try {
                enforceGoogleAvatar = isGoogleAuth && sessionStorage.getItem('mydonkey_google_avatar_enforce') === '1';
                if (enforceGoogleAvatar) {
                    sessionStorage.removeItem('mydonkey_google_avatar_enforce');
                }
            } catch {}

            let profiles = snap.docs.map(d => ({ id: d.id, ...d.data() } as Profile));

            // If Google login just occurred or Google user still has empty/fallback avatar, use their Google profile photo
            if (isGoogleAuth && googlePhotoUrl && profiles.length > 0) {
                const activeId = currentProfile?.id || localStorage.getItem('selectedProfileId');
                profiles = profiles.map((p, idx) => {
                    const hasEmptyOrFallback = !p.avatarUrl || p.avatarUrl === '/Mydonkey%20user.jpg';
                    const shouldApplyGooglePhoto = (enforceGoogleAvatar && (idx === 0 || p.id === activeId)) || hasEmptyOrFallback;
                    if (shouldApplyGooglePhoto && p.avatarUrl !== googlePhotoUrl) {
                        updateDoc(doc(db, 'users', fbUser.uid, 'profiles', p.id), { avatarUrl: googlePhotoUrl }).catch(() => {});
                        return { ...p, avatarUrl: googlePhotoUrl };
                    }
                    return p;
                });
            }

            if (profiles.length === 0 && !fbUser.isAnonymous) {
                const defaultProfile: Profile = {
                    id: 'main',
                    name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Me',
                    avatarUrl: defaultAvatar,
                    isKids: false,
                    myList: []
                };
                setDoc(doc(db, 'users', fbUser.uid, 'profiles', 'main'), defaultProfile).catch(() => {});
                profiles = [defaultProfile];
            }

            setAndPersistUserProfiles(profiles);

            if (currentProfile) {
                const updated = profiles.find(p => p.id === currentProfile.id);
                if (updated) {
                    setAndPersistProfile(updated);
                } else if (profiles.length > 0) {
                    setAndPersistProfile(profiles[0]);
                } else {
                    setAndPersistProfile(null);
                }
            } else if (profiles.length > 0) {
                const savedId = localStorage.getItem('selectedProfileId');
                const matched = savedId ? profiles.find(p => p.id === savedId) : null;
                const active = matched || profiles[0];
                setAndPersistProfile(active);
            }
        }, (error) => {
            if (error?.code === 'resource-exhausted' || error?.message?.toLowerCase().includes('quota')) {
                handleQuotaExceededRef.current();
            }
            if (!currentProfile) {
                const fallbackGooglePhoto = getGoogleProfilePhoto(fbUser);
                const fallbackProfile: Profile = {
                    id: 'main',
                    name: fbUser.displayName || 'User',
                    avatarUrl: fallbackGooglePhoto || '/Mydonkey%20user.jpg',
                    isKids: false,
                    myList: []
                };
                setAndPersistProfile(fallbackProfile);
                setAndPersistUserProfiles([fallbackProfile]);
            }
        });

        return () => {
            unsubUserDoc();
            unsubProfiles();
        };
    }, [fbUser, currentProfile?.id]);

    // 4. Activity Tracker (Gentle Session Heartbeat, max once per 30 mins)
    const lastActivityRef = React.useRef<number>(0);

    useEffect(() => {
        if (!fbUser) return;

        const updateActivity = async () => {
            const now = Date.now();
            if (now - lastActivityRef.current > 30 * 60 * 1000) {
                lastActivityRef.current = now;
                try {
                    await updateDoc(doc(db, 'users', fbUser.uid), {
                        lastActiveAt: new Date().toISOString()
                    });
                } catch {
                    // Silently ignore background activity errors
                }
            }
        };

        // Gentle check 15s after initial login, then every 30 minutes
        const timer = setTimeout(updateActivity, 15000);
        const interval = setInterval(updateActivity, 30 * 60 * 1000);

        return () => {
            clearTimeout(timer);
            clearInterval(interval);
        };
    }, [fbUser?.uid]);

    // Methods
    const login = async (email: string, password: string) => {
        await signInWithEmailAndPassword(auth, email, password);
    };

    const signup = async (email: string, password: string) => {
        await createUserWithEmailAndPassword(auth, email, password);
    };

    const loginWithGoogle = async () => {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        try {
            sessionStorage.setItem('mydonkey_google_avatar_enforce', '1');
        } catch {}

        // Inside the My Donkey Android APK, redirect via Chrome Custom Tabs (user's existing signed-in Google Chrome)
        // instead of an isolated popup window so the user doesn't have to re-enter Google credentials.
        const androidBridge = typeof window !== 'undefined' ? (window as any).MyDonkeyAndroid : null;
        const canUseAndroidCustomTab = Boolean(
            androidBridge?.openAuthTab &&
            (!androidBridge.canUseCustomTabs || androidBridge.canUseCustomTabs())
        );

        if (canUseAndroidCustomTab) {
            const sessionId = Math.floor(100000 + Math.random() * 900000).toString();
            const targetDevice = 'My Donkey Android App';
            let created = false;

            try {
                await setDoc(doc(db, 'qr_sessions', sessionId), {
                    sessionId,
                    status: 'pending',
                    targetDevice,
                    createdAt: serverTimestamp(),
                    expiresAt: new Date(Date.now() + 180 * 1000)
                });
                created = true;
            } catch {
                try {
                    const createRes = await fetch('/api/approve-qr', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'create', sessionId, targetDevice })
                    });
                    if (createRes.ok) created = true;
                } catch {}
            }

            if (created) {
                const handoffUrl = `${window.location.origin}/app-auth?sessionId=${encodeURIComponent(sessionId)}&auto=1`;

                const customToken = await new Promise<string>((resolve, reject) => {
                    let settled = false;
                    let returnCheckTimer: ReturnType<typeof setTimeout> | null = null;
                    const launchedAt = Date.now();

                    const cleanup = () => {
                        clearTimeout(timeoutTimer);
                        clearInterval(pollTimer);
                        if (returnCheckTimer) clearTimeout(returnCheckTimer);
                        unsubscribe();
                        window.removeEventListener('mydonkey-app-auth-callback', onAppCallback as EventListener);
                        document.removeEventListener('visibilitychange', onVisibilityChange);
                    };

                    const finishResolve = (token: string) => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        resolve(token);
                    };

                    const finishReject = (codeOrMsg: string) => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        const err: any = new Error(codeOrMsg);
                        if (codeOrMsg === 'auth/popup-closed-by-user') err.code = codeOrMsg;
                        reject(err);
                    };

                    const checkServerSession = async (): Promise<boolean> => {
                        try {
                            const res = await fetch(`/api/approve-qr?sessionId=${encodeURIComponent(sessionId)}`, {
                                cache: 'no-store'
                            });
                            if (!res.ok) return false;
                            const data = await res.json();
                            if (data?.status === 'approved' && data?.customToken) {
                                finishResolve(data.customToken);
                                return true;
                            }
                            if (data?.status === 'expired') {
                                finishReject('Sign-in session expired. Please try again.');
                                return true;
                            }
                        } catch {}
                        return false;
                    };

                    const onAppCallback = async (evt: CustomEvent) => {
                        const detail = evt?.detail || {};
                        if (detail.cancelled) {
                            finishReject('auth/popup-closed-by-user');
                            return;
                        }
                        if (!detail.sessionId || detail.sessionId === sessionId) {
                            await checkServerSession();
                        }
                    };

                    const onVisibilityChange = () => {
                        if (document.visibilityState === 'visible' && Date.now() - launchedAt > 1200) {
                            if (returnCheckTimer) clearTimeout(returnCheckTimer);
                            returnCheckTimer = setTimeout(async () => {
                                const approved = await checkServerSession();
                                if (!approved && !settled) {
                                    finishReject('auth/popup-closed-by-user');
                                }
                            }, 1600);
                        }
                    };

                    const timeoutTimer = setTimeout(() => {
                        finishReject('Google Sign-In timed out. Please try again.');
                    }, 180000);

                    const unsubscribe = onSnapshot(doc(db, 'qr_sessions', sessionId), (snap) => {
                        if (!snap.exists()) return;
                        const data = snap.data();
                        if (data?.status === 'approved' && data?.customToken) {
                            finishResolve(data.customToken);
                        }
                    }, () => {});

                    const pollTimer = setInterval(() => {
                        checkServerSession();
                    }, 2000);

                    window.addEventListener('mydonkey-app-auth-callback', onAppCallback as EventListener);
                    document.addEventListener('visibilitychange', onVisibilityChange);

                    try {
                        androidBridge.openAuthTab(handoffUrl);
                    } catch (err: any) {
                        finishReject(err?.message || 'Unable to open Google sign in.');
                    }
                }).catch((err) => {
                    try { sessionStorage.removeItem('mydonkey_google_avatar_enforce'); } catch {}
                    throw err;
                });

                const cred = await signInWithCustomToken(auth, customToken);
                const googlePhoto = getGoogleProfilePhoto(cred?.user);
                if (cred?.user && googlePhoto) {
                    const targetProfileId = localStorage.getItem('selectedProfileId') || 'main';
                    updateDoc(doc(db, 'users', cred.user.uid, 'profiles', targetProfileId), {
                        avatarUrl: googlePhoto
                    }).catch(() => {});
                }
                return;
            }
        }

        try {
            const cred = await signInWithPopup(auth, provider);
            const googlePhoto = getGoogleProfilePhoto(cred?.user);
            if (cred?.user && googlePhoto) {
                const targetProfileId = localStorage.getItem('selectedProfileId') || 'main';
                updateDoc(doc(db, 'users', cred.user.uid, 'profiles', targetProfileId), {
                    avatarUrl: googlePhoto
                }).catch(() => {});
            }
        } catch (error: any) {
            console.error("Popup login failed, trying redirect override:", error);
            if (error.code === 'auth/popup-blocked' || error.code === 'auth/cancelled-popup-request') {
                await signInWithRedirect(auth, provider);
            } else {
                try { sessionStorage.removeItem('mydonkey_google_avatar_enforce'); } catch {}
                throw error;
            }
        }
    };

    const loginWithApple = async () => {
        const provider = new OAuthProvider('apple.com');
        provider.addScope('email');
        provider.addScope('name');

        try {
            await signInWithPopup(auth, provider);
        } catch (error: any) {
            console.error("Apple login failed:", error);

            // Fallback to redirect if popup is blocked
            if (error.code === 'auth/popup-blocked' || error.code === 'auth/operation-not-supported-in-this-environment') {
                await signInWithRedirect(auth, provider);
            } else if (error.code === 'auth/operation-not-allowed') {
                throw new Error("Apple Sign-In is not enabled in the database. Please contact support.");
            } else {
                throw error;
            }
        }
    };

    const loginAsGuest = async () => {
        await signInAnonymously(auth);
    };

    const logout = async () => {
        try {
            if (fbUser && !fbUser.isAnonymous) {
                await updateDoc(doc(db, 'users', fbUser.uid), { lastLogoutAt: new Date().toISOString() }).catch(() => {});
            }
        } catch {}
        try {
            await signOut(auth);
        } catch {}
        setAndPersistUser(null);
        setAndPersistProfile(null);
        setAndPersistUserProfiles([]);
        setIsAuthenticated(false);
        try {
            localStorage.removeItem('cachedUser');
            localStorage.removeItem('cachedProfile');
            localStorage.removeItem('cachedUserProfiles');
            localStorage.removeItem('selectedProfileId');
            localStorage.removeItem('tokenVersion');
        } catch {}
    };

    const publishCatalog = async () => {
        try {
            const contentSnap = await getDocs(collection(db, 'content'));
            const allContent = contentSnap.docs.map(d => {
                const data = d.data() as Content;
                // Compact summary: strip bulky nested seasons/episodes/cast to keep document small (< 100KB, well under 1MB Firestore limit)
                const { seasons, episodes, cast, ...summary } = data as any;
                return { ...summary, id: d.id } as Content;
            });
            
            const newVersion = Date.now();
            const batch = writeBatch(db);

            // 1. Write compact catalog
            batch.set(doc(db, 'catalogs', 'global'), {
                items: allContent,
                updatedAt: new Date().toISOString(),
                count: allContent.length
            });

            // 2. Atomically bump contentVersion in settings
            batch.set(doc(db, 'settings', 'global'), {
                contentVersion: newVersion
            }, { merge: true });

            // Commit atomically together
            await batch.commit();

            // Update local memory and IndexedDB cache
            localContentVersionRef.current = newVersion;
            setSettings(prev => ({ ...prev, contentVersion: newVersion }));
            await idbSet('cachedContent', allContent);
            await idbSet('contentVersion', newVersion);
        } catch (error) {
            console.error("[Catalog] Publication failed:", error);
        }
    };

    const fetchContentById = useCallback(async (id: string): Promise<Content | null> => {
        if (!id) return null;
        const cleanId = id.trim();

        // 1. Check in-memory cache of fully fetched docs
        const cached = fetchedContentDocsRef.current.get(cleanId);
        if (cached) return cached;

        // 2. Return existing in-flight promise if already being fetched
        if (inFlightDocFetchesRef.current.has(cleanId)) {
            return inFlightDocFetchesRef.current.get(cleanId)!;
        }

        // 3. Check memory content (match id, tmdbId, or imdbId)
        const existing = content.find(c => c.id === cleanId || (c.tmdbId && (`tmdb_${c.tmdbId}` === cleanId || String(c.tmdbId) === cleanId)) || (c.imdbId && c.imdbId.toLowerCase() === cleanId.toLowerCase()));
        if (existing && ((existing.type === 'movie' && (existing.cast?.length || 0) > 0) || (existing.seasons && existing.seasons.length > 0) || existing.videoUrl)) {
            fetchedContentDocsRef.current.set(cleanId, existing);
            return existing;
        }

        // 4. Check instant fallback catalog
        const fallbackMatch = FALLBACK_CATALOG.find(c => c.id === cleanId || (c.tmdbId && (`tmdb_${c.tmdbId}` === cleanId || String(c.tmdbId) === cleanId)) || (c.imdbId && c.imdbId.toLowerCase() === cleanId.toLowerCase()));
        if (fallbackMatch) {
            fetchedContentDocsRef.current.set(cleanId, fallbackMatch);
            return fallbackMatch;
        }

        const fetchPromise = (async () => {
            try {
                // 5. Check IndexedDB cachedContent before Firestore network
                const idbItems = await idbGet<Content[]>('cachedContent').catch(() => null);
                if (idbItems && Array.isArray(idbItems)) {
                    const idbMatch = idbItems.find(c => c.id === cleanId || (c.tmdbId && (`tmdb_${c.tmdbId}` === cleanId || String(c.tmdbId) === cleanId)) || (c.imdbId && c.imdbId.toLowerCase() === cleanId.toLowerCase()));
                    if (idbMatch) {
                        fetchedContentDocsRef.current.set(cleanId, idbMatch);
                        return idbMatch;
                    }
                }

                // 6. Firestore lookup
                const docSnap = await withTimeout(getDoc(doc(db, 'content', cleanId)), 5000);
                if (docSnap.exists()) {
                    const fullItem = { ...docSnap.data(), id: docSnap.id } as Content;
                    if (fullItem.title) {
                        saveContentTitle(fullItem.id, fullItem.title);
                    }
                    fetchedContentDocsRef.current.set(cleanId, fullItem);
                    setContent(prev => {
                        const idx = prev.findIndex(c => c.id === cleanId);
                        if (idx > -1) {
                            const curr = prev[idx];
                            const seasonsSame = (curr.seasons?.length || 0) === (fullItem.seasons?.length || 0);
                            const castSame = (curr.cast?.length || 0) === (fullItem.cast?.length || 0);
                            if (seasonsSame && castSame && curr.videoUrl === fullItem.videoUrl) {
                                return prev;
                            }
                            const updated = [...prev];
                            updated[idx] = { ...updated[idx], ...fullItem };
                            return updated;
                        }
                        return [fullItem, ...prev];
                    });
                    return fullItem;
                }
            } catch (e) {
                console.warn("[Content Fetch] Firebase took >5s or failed for doc:", cleanId, e);
            } finally {
                inFlightDocFetchesRef.current.delete(cleanId);
            }
            if (existing) {
                fetchedContentDocsRef.current.set(cleanId, existing);
            }
            return existing || null;
        })();

        inFlightDocFetchesRef.current.set(cleanId, fetchPromise);
        return fetchPromise;
    }, [content]);

    const addContent = async (item: Content) => {
        await setDoc(doc(db, 'content', item.id), item);
        await publishCatalog();
    };

    const updateContent = async (id: string, updates: Partial<Content>) => {
        await updateDoc(doc(db, 'content', id), updates);
        await publishCatalog();
    };

    const deleteContent = async (id: string) => {
        await deleteDoc(doc(db, 'content', id));
        setContent(prev => prev.filter(c => c.id !== id));
        await publishCatalog();
    };

    const updateSettings = async (updates: Partial<SiteSettings>) => {
        await setDoc(doc(db, 'settings', 'global'), updates, { merge: true });
    };

    const updateSections = async (newSections: Section[]) => {
        const cleaned = sanitizeSections(newSections);
        for (const s of cleaned) {
            await setDoc(doc(db, 'sections', s.id), s);
        }
        setSections(cleaned);
        idbSet('cachedSections', cleaned).catch(() => {});
    };

    const toggleSectionVisibility = async (id: string) => {
        const section = sections.find(s => s.id === id);
        if (section) {
            await updateDoc(doc(db, 'sections', id), { enabled: !section.enabled });
        }
    };

    const updateUser = async (updates: Partial<AppUser>) => {
        // Strip continueWatching: Continue Watching is strictly in browser cache, not database
        const { continueWatching: _cw, ...dbUpdates } = updates as any;
        setCurrentUser(prev => prev ? ({ ...prev, ...updates }) : null);
        if (fbUser && !isQuotaExceeded && Object.keys(dbUpdates).length > 0) {
            try {
                await updateDoc(doc(db, 'users', fbUser.uid), dbUpdates);
            } catch (err) {
                console.warn("updateUser Firestore skipped/failed:", err);
            }
        }
    };

    const switchProfile = (profileOrId: string | null | Profile) => {
        if (!profileOrId) {
            setAndPersistProfile(null);
            return;
        }

        if (typeof profileOrId === 'object') {
            setAndPersistProfile(profileOrId);
            return;
        }

        const profileId = profileOrId;
        const profile = userProfiles.find(p => p.id === profileId);
        if (profile) {
            setAndPersistProfile(profile);
        }
    };

    const addProfile = async (name: string, isKids: boolean, avatarUrl: string) => {
        if (!fbUser) return;
        const id = `profile_${Date.now()}`;
        const newProfile: Profile = { id, name, isKids, avatarUrl, myList: [] };
        await setDoc(doc(db, 'users', fbUser.uid, 'profiles', id), newProfile);
        setUserProfiles(prev => [...prev, newProfile]);
        return newProfile;
    };

    const updateProfile = async (profileId: string, updates: Partial<Profile>) => {
        if (!fbUser || !profileId) return;
        await updateDoc(doc(db, 'users', fbUser.uid, 'profiles', profileId), updates);
        setUserProfiles(prev => prev.map(p => p.id === profileId ? { ...p, ...updates } : p));

        // Update local state if it's the current profile
        if (currentProfile?.id === profileId) {
            setCurrentProfile(prev => prev ? { ...prev, ...updates } : null);
        }
    };

    const deleteProfile = async (profileId: string) => {
        if (!fbUser || !profileId) return;

        if (userProfiles.length <= 1) {
            alert("Cannot delete your only profile. You must keep at least one profile.");
            return;
        }

        try {
            await deleteDoc(doc(db, 'users', fbUser.uid, 'profiles', profileId));
        } catch (err) {
            console.error("Failed to delete profile document from Firestore:", err);
            throw err;
        }

        const remaining = userProfiles.filter(p => p.id !== profileId);
        setUserProfiles(remaining);

        if (currentProfile?.id === profileId) {
            const nextProfile = remaining[0] || null;
            setCurrentProfile(nextProfile);
            if (nextProfile) {
                localStorage.setItem('selectedProfileId', nextProfile.id);
            } else {
                localStorage.removeItem('selectedProfileId');
            }
        }
    };

    const toggleWatchlist = async (contentId: string) => {
        if (!fbUser || !currentProfile) return;
        const isAdded = currentProfile.myList.includes(contentId);
        const newList = isAdded
            ? currentProfile.myList.filter(id => id !== contentId)
            : [...currentProfile.myList, contentId];

        setCurrentProfile(prev => prev ? { ...prev, myList: newList } : null);
        if (!isQuotaExceeded) {
            try {
                await updateDoc(doc(db, 'users', fbUser.uid, 'profiles', currentProfile.id), { myList: newList });
            } catch (err) { }
        }
    };

    const toggleLike = async (contentId: string) => {
        if (!contentId) return;
        const isCurrentlyLiked = likedContent.includes(contentId);
        const updated = isCurrentlyLiked
            ? likedContent.filter(id => id !== contentId)
            : [...likedContent, contentId];

        setLikedContent(updated);
        try {
            localStorage.setItem('my_donkey_liked_content', JSON.stringify(updated));
        } catch (_) {}

        if (!isCurrentlyLiked) {
            try {
                const itemExists = content.some(c => c.id === contentId && c.title && c.title !== 'undefined');
                if (itemExists) {
                    await setDoc(doc(db, 'content', contentId), {
                        likes: increment(1)
                    }, { merge: true });
                }
            } catch (_) {}
        }
    };

    const getCachedWatchHistory = (): any[] => {
        try {
            const raw = localStorage.getItem('my_donkey_watch_history');
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    };

    const deduplicateWatchHistory = (list: any[]): any[] => {
        if (!Array.isArray(list)) return [];
        const result: any[] = [];
        const seenTitles = new Set<string>();
        const seenIds = new Set<string>();
        const seenTmdb = new Set<string>();
        const seenImdb = new Set<string>();

        for (const item of list) {
            if (!item) continue;
            const movieId = (item.movieId || item.id || '').toString().toLowerCase().trim();
            const normId = movieId.replace(/^tmdb_/, '').replace(/^imdb_/, '');
            const c = item.content || {};
            const title = (c.title || item.title || '').toString().toLowerCase().trim();
            const tmdbId = (c.tmdbId || item.tmdbId ? String(c.tmdbId || item.tmdbId) : '').trim();
            const imdbId = (c.imdbId || item.imdbId || '').toString().toLowerCase().trim();

            const isDuplicate =
                (movieId && seenIds.has(movieId)) ||
                (normId && seenIds.has(normId)) ||
                (title && seenTitles.has(title)) ||
                (tmdbId && seenTmdb.has(tmdbId)) ||
                (imdbId && seenImdb.has(imdbId));

            if (isDuplicate) continue;

            if (movieId) seenIds.add(movieId);
            if (normId) seenIds.add(normId);
            if (title) seenTitles.add(title);
            if (tmdbId) seenTmdb.add(tmdbId);
            if (imdbId) seenImdb.add(imdbId);

            result.push(item);
        }
        return result.slice(0, 10);
    };

    const isSameWatchItem = (item: any, targetId: string, targetContent?: Partial<Content>): boolean => {
        if (!item) return false;
        const targetClean = (targetId || '').toString().toLowerCase().trim();
        const targetNorm = targetClean.replace(/^tmdb_/, '').replace(/^imdb_/, '');

        const itemMovieId = (item.movieId || item.id || '').toString().toLowerCase().trim();
        const itemNorm = itemMovieId.replace(/^tmdb_/, '').replace(/^imdb_/, '');

        if (itemMovieId && targetClean && itemMovieId === targetClean) return true;
        if (itemNorm && targetNorm && itemNorm === targetNorm) return true;

        const c = item.content || {};
        const target = targetContent || {};

        const itemTitle = (c.title || item.title || '').toString().toLowerCase().trim();
        const targetTitle = (target.title || '').toString().toLowerCase().trim();
        if (itemTitle && targetTitle && itemTitle === targetTitle) return true;

        const itemTmdb = (c.tmdbId || item.tmdbId ? String(c.tmdbId || item.tmdbId) : '').trim();
        const targetTmdb = (target.tmdbId ? String(target.tmdbId) : '').trim();
        if (itemTmdb && targetTmdb && itemTmdb === targetTmdb) return true;
        if (itemTmdb && targetNorm && itemTmdb === targetNorm) return true;

        const itemImdb = (c.imdbId || item.imdbId || '').toString().toLowerCase().trim();
        const targetImdb = (target.imdbId || '').toString().toLowerCase().trim();
        if (itemImdb && targetImdb && itemImdb === targetImdb) return true;
        if (itemImdb && targetClean && itemImdb === targetClean) return true;

        return false;
    };

    const saveCachedWatchHistory = (list: any[], targetMovieId?: string) => {
        try {
            // Strictly deduplicate and cap to maximum 10 items (no duplicate content allowed)
            const cleaned = deduplicateWatchHistory(list);
            localStorage.setItem('my_donkey_watch_history', JSON.stringify(cleaned));
            window.dispatchEvent(new CustomEvent('mydonkey_watch_updated', { detail: { movieId: targetMovieId } }));
        } catch (e) {
            console.warn("Local watch history update failed:", e);
        }
    };

    const removeFromContinueWatching = useCallback(async (movieId: string) => {
        if (!movieId) return;
        // 1. Remove matching content across all identifier variants
        const list = getCachedWatchHistory();
        const updated = list.filter((i: any) => !isSameWatchItem(i, movieId));
        saveCachedWatchHistory(updated, movieId);

        // 2. Update currentUser in-memory state
        setCurrentUser(prev => {
            if (!prev) return null;
            return {
                ...prev,
                continueWatching: deduplicateWatchHistory(updated)
            };
        });
    }, []);

    const updatePlaybackProgress = async (
        movieId: string,
        progress: number,
        stoppedAt: number,
        duration: number,
        contentData?: Partial<Content>
    ) => {
        if (!movieId) return;
        const now = new Date().toISOString();

        // 1. Update browser cache (localStorage)
        const list = getCachedWatchHistory();
        let snapContent = contentData;
        if (!snapContent) {
            const found = content.find(c => c.id === movieId || (c.imdbId && c.imdbId === movieId));
            if (found) snapContent = found;
        }

        const prevEntry = list.find((i: any) => isSameWatchItem(i, movieId, snapContent));
        const filtered = list.filter((i: any) => !isSameWatchItem(i, movieId, snapContent));
        if (!snapContent && prevEntry?.content) {
            snapContent = prevEntry.content;
        }

        const newEntry: ContinueWatchingItem = {
            movieId,
            progress: Math.max(1, Math.min(100, Math.round(progress))),
            stoppedAt: Math.round(stoppedAt),
            duration: Math.round(duration),
            lastWatchedAt: now,
            ...(snapContent ? { content: snapContent as Content } : {})
        };

        // Most recently watched content is strictly first; deduplicated and capped to max 10
        filtered.unshift(newEntry);
        const cleaned = deduplicateWatchHistory(filtered);
        saveCachedWatchHistory(cleaned, movieId);

        // 2. In-memory state only (STRICTLY BROWSER CACHE - NO DATABASE / FIRESTORE WRITE)
        setCurrentUser(prev => {
            if (!prev) return null;
            return {
                ...prev,
                continueWatching: cleaned
            };
        });
    };

    const addToWatchHistory = useCallback(async (contentOrId: Content | string) => {
        if (!contentOrId) return;
        const movieId = typeof contentOrId === 'string' ? contentOrId : contentOrId.id;
        if (!movieId) return;
        const now = new Date().toISOString();

        // Snapshot content object so TMDB / external titles retain poster, title & metadata in browser cache
        let contentSnapshot: any = typeof contentOrId === 'object' ? contentOrId : null;
        if (!contentSnapshot) {
            contentSnapshot = content.find(c => c.id === movieId || (c.imdbId && c.imdbId === movieId)) || null;
        }

        // 1. Update browser cache (localStorage) with strict deduplication
        const list = getCachedWatchHistory();
        const prevEntry = list.find((i: any) => isSameWatchItem(i, movieId, contentSnapshot));
        const filtered = list.filter((i: any) => !isSameWatchItem(i, movieId, contentSnapshot));

        const progress = prevEntry?.progress ?? 10;
        const stoppedAt = prevEntry?.stoppedAt ?? 30;
        const duration = prevEntry?.duration ?? 7200;
        if (!contentSnapshot && prevEntry?.content) {
            contentSnapshot = prevEntry.content;
        }

        const newEntry: ContinueWatchingItem = {
            movieId,
            progress,
            stoppedAt,
            duration,
            lastWatchedAt: now,
            ...(contentSnapshot ? { content: contentSnapshot as Content } : {})
        };

        // Strictly place last watched content in first position; deduplicated & capped to max 10
        filtered.unshift(newEntry);
        const cleaned = deduplicateWatchHistory(filtered);
        saveCachedWatchHistory(cleaned, movieId);

        // 2. In-memory state only (avoid updating currentUser if already top item)
        setCurrentUser(prev => {
            if (!prev) return null;
            if (prev.continueWatching && prev.continueWatching.length > 0 && isSameWatchItem(prev.continueWatching[0], movieId, contentSnapshot)) {
                return prev;
            }
            return {
                ...prev,
                continueWatching: cleaned
            };
        });
    }, [content]);

    const updateFavoriteGenres = async (genres: string[]) => {
        const uniqueGenres = Array.from(new Set(genres.map(g => g.trim()).filter(Boolean)));

        // 1. Immediate localStorage persist
        try {
            localStorage.setItem('my_donkey_favorite_genres', JSON.stringify(uniqueGenres));
        } catch (e) {
            console.warn("Local favorite genres update failed:", e);
        }

        // 2. Update Current Profile if present
        if (currentProfile) {
            const updatedProfile = { ...currentProfile, favoriteGenres: uniqueGenres };
            setCurrentProfile(updatedProfile);
            setUserProfiles(prev => prev.map(p => p.id === currentProfile.id ? updatedProfile : p));

            if (fbUser) {
                try {
                    await updateDoc(doc(db, 'users', fbUser.uid, 'profiles', currentProfile.id), {
                        favoriteGenres: uniqueGenres
                    });
                } catch (err) {
                    console.error("Failed to update profile favorite genres in Firestore:", err);
                }
            }
        }

        // 3. Update User account level
        if (currentUser) {
            setCurrentUser(prev => prev ? { ...prev, favoriteGenres: uniqueGenres } : null);
            if (fbUser) {
                try {
                    await updateDoc(doc(db, 'users', fbUser.uid), {
                        favoriteGenres: uniqueGenres
                    });
                } catch (err) {
                    console.error("Failed to update user favorite genres in Firestore:", err);
                }
            }
        }
    };

    // --- New Account Management Methods ---

    const updateUserEmail = async (newEmail: string) => {
        if (!fbUser) return;
        await updateEmail(fbUser, newEmail);
        await updateUser({ email: newEmail });
    };

    const triggerPasswordReset = async () => {
        if (!fbUser || !fbUser.email) return;
        await sendPasswordResetEmail(auth, fbUser.email);
    };



    // ... existing imports

    // Inside StoreProvider logic (find updateSubscriptionPlan)

    const updateSubscriptionPlan = async (planId: string, paymentResponse?: any) => {
        if (!fbUser) return;
        const plan = plans.find(p => p.id === planId);
        if (!plan) throw new Error("Plan not found");

        await updateUser({ plan: plan.name, subscriptionStatus: 'active' });

        const invoice: Invoice = {
            id: `inv_${Date.now()}`,
            amount: plan.price,
            currency: 'INR', // Assuming INR based on mock data
            date: new Date().toISOString(),
            status: 'paid',
            planName: plan.name,
            periodStart: new Date().toISOString(),
            periodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            pdfUrl: paymentResponse?.razorpay_payment_id ? `Ref: ${paymentResponse.razorpay_payment_id}` : undefined
        };
        await setDoc(doc(db, 'users', fbUser.uid, 'billing', invoice.id), invoice);

        // Send Email Notification
        await sendSubscriptionEmail(fbUser.email || '', plan.name, plan.price.toString());
    };

    const addPaymentMethod = async (method: Omit<PaymentMethod, 'id'>) => {
        if (!fbUser) return;
        const id = `pm_${Date.now()}`;
        await setDoc(doc(db, 'users', fbUser.uid, 'paymentMethods', id), { ...method, id });
    };

    const deletePaymentMethod = async (id: string) => {
        if (!fbUser) return;
        await deleteDoc(doc(db, 'users', fbUser.uid, 'paymentMethods', id));
    };

    const getBillingHistory = async (): Promise<Invoice[]> => {
        if (!fbUser) return [];
        const snap = await getDocs(collection(db, 'users', fbUser.uid, 'billing'));
        return snap.docs.map(d => d.data() as Invoice);
    };

    const getDevices = async (): Promise<Device[]> => {
        if (!fbUser) return [];
        const currentDevice: Device = {
            id: 'current',
            name: 'Current Browser',
            type: 'desktop',
            lastActiveAt: new Date().toISOString(),
            isCurrent: true
        };
        const snap = await getDocs(collection(db, 'users', fbUser.uid, 'devices'));
        const storedDevices = snap.docs.map(d => ({ ...d.data(), id: d.id } as Device));
        return [currentDevice, ...storedDevices];
    };
    
    const logoutDevice = async (deviceId: string) => {
        if (!fbUser) return;
        await deleteDoc(doc(db, 'users', fbUser.uid, 'devices', deviceId));
    };

    const logoutAllDevices = async () => {
        if (!fbUser) return;
        await updateUser({ tokenVersion: Date.now() });
        await logout();
    };

    const updateProfileAvatar = async (url: string) => {
        if (!currentProfile || !fbUser) return;
        const profileRef = doc(db, 'users', fbUser.uid, 'profiles', currentProfile.id);
        await updateDoc(profileRef, { avatarUrl: url });
        setCurrentProfile({ ...currentProfile, avatarUrl: url });
        setUserProfiles(prev => prev.map(p => p.id === currentProfile.id ? { ...p, avatarUrl: url } : p));
    };



    const updateContentRequest = async (id: string, updates: Partial<ContentRequest>) => {
        const reqRef = doc(db, 'requests', id);
        await updateDoc(reqRef, { ...updates, updatedAt: new Date().toISOString() });
    };

    const submitContentRequest = async (title: string) => {
        if (!currentUser) throw new Error("Must be logged in");
        await addDoc(collection(db, 'requests'), {
            userId: currentUser.uid,
            userEmail: currentUser.email,
            userName: currentProfile?.name || 'User',
            contentTitle: title,
            status: 'pending',
            createdAt: new Date().toISOString()
        });
    };

    useEffect(() => {
        if (currentUser?.role !== 'admin') {
            setContentRequests([]);
            return;
        }

        const q = query(collection(db, 'requests'), orderBy('createdAt', 'desc'), limit(30));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const reqs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ContentRequest));
            setContentRequests(reqs);
        });

        return () => unsubscribe();
    }, [currentUser?.role, currentUser?.uid]);

    const unlockContent = async (code: string): Promise<{ success: boolean; contentId?: string; message: string }> => {
        if (!fbUser || !currentProfile) return { success: false, message: 'Please sign in first.' };

        const trimmed = (code || '').trim();
        if (!trimmed) return { success: false, message: 'Please enter an access code.' };

        // 1. Check Global Exclusive Code
        if (settings.globalExclusiveCode && trimmed.toLowerCase() === settings.globalExclusiveCode.trim().toLowerCase()) {
            if (currentProfile.unlockedContent?.includes('global_unlock')) {
                return { success: true, message: 'Exclusive library is already unlocked!' };
            }

            const newUnlockedList = [...(currentProfile.unlockedContent || []), 'global_unlock'];
            await updateDoc(doc(db, 'users', fbUser.uid, 'profiles', currentProfile.id), {
                unlockedContent: newUnlockedList
            });

            setCurrentProfile({ ...currentProfile, unlockedContent: newUnlockedList });
            return { success: true, message: `Access Granted. Exclusive library unlocked!` };
        }

        // 2. Check Specific Item Access Code across catalog
        const matchingItem = content.find(item =>
            item &&
            item.isExclusive &&
            item.accessCode &&
            item.accessCode.trim().toLowerCase() === trimmed.toLowerCase()
        );

        if (matchingItem) {
            if (currentProfile.unlockedContent?.includes(matchingItem.id) || currentProfile.unlockedContent?.includes('global_unlock')) {
                return { success: true, contentId: matchingItem.id, message: `"${matchingItem.title}" is already unlocked!` };
            }

            const newUnlockedList = [...(currentProfile.unlockedContent || []), matchingItem.id];
            await updateDoc(doc(db, 'users', fbUser.uid, 'profiles', currentProfile.id), {
                unlockedContent: newUnlockedList
            });

            setCurrentProfile({ ...currentProfile, unlockedContent: newUnlockedList });
            return { success: true, contentId: matchingItem.id, message: `Access Granted to "${matchingItem.title}"!` };
        }

        return { success: false, message: 'Invalid Access Code.' };
    };

    // Standard Content: Strictly NO exclusive items for anyone (filtered at this layer)
    const standardContent = useMemo(() => {
        return content.filter(item => !item.isExclusive);
    }, [content]);

    // Exclusive Content: Strictly ONLY exclusive items
    const exclusiveContent = useMemo(() => {
        return content.filter(item => item.isExclusive);
    }, [content]);

    const hibernateCatalogToRom = useCallback(async () => {
        if (isHibernatedRef.current) return;
        isHibernatedRef.current = true;

        const curContent = latestContentRef.current;
        const curSections = latestSectionsRef.current;
        const curPages = latestPagesRef.current;

        const [contentSaved, sectionsSaved, pagesSaved] = await Promise.all([
            curContent.length > 0 ? idbSet('cachedContent', curContent).catch(() => false) : idbGet<Content[]>('cachedContent').then(c => Boolean(c && c.length > 0)).catch(() => false),
            curSections.length > 0 ? idbSet('cachedSections', curSections).catch(() => false) : idbGet<Section[]>('cachedSections').then(s => Boolean(s && s.length > 0)).catch(() => false),
            curPages.length > 0 ? idbSet('cachedPages', curPages).catch(() => false) : Promise.resolve(true),
        ]);

        if (!isHibernatedRef.current) return;

        fetchedContentDocsRef.current.clear();
        inFlightDocFetchesRef.current.clear();
        setUsers([]);
        setContentRequests([]);
        setPlans([]);

        if (contentSaved) setContent([]);
        if (sectionsSaved) setSections([]);
        if (pagesSaved) setPages([]);
    }, []);

    const restoreCatalogFromRom = useCallback(async () => {
        if (!isHibernatedRef.current) return;
        isHibernatedRef.current = false;

        try {
            const [cachedContent, cachedSections, cachedPages] = await Promise.all([
                idbGet<Content[]>('cachedContent').catch(() => null),
                idbGet<Section[]>('cachedSections').catch(() => null),
                idbGet<Page[]>('cachedPages').catch(() => null),
            ]);

            if (isHibernatedRef.current) return;

            if (cachedContent && cachedContent.length > 0) {
                setContent(cachedContent);
            } else if (latestContentRef.current.length === 0) {
                setContent(FALLBACK_CATALOG);
            }

            if (cachedSections && cachedSections.length > 0) {
                setSections(sanitizeSections(cachedSections));
            } else if (latestSectionsRef.current.length === 0) {
                setSections(sanitizeSections(FALLBACK_SECTIONS));
            }

            if (cachedPages && cachedPages.length > 0) {
                setPages(cachedPages);
            }

            try {
                const cachedPlansRaw = localStorage.getItem('cachedPlans');
                if (cachedPlansRaw) setPlans(JSON.parse(cachedPlansRaw));
            } catch {}
        } catch {
            if (!isHibernatedRef.current && latestContentRef.current.length === 0) {
                setContent(FALLBACK_CATALOG);
                setSections(sanitizeSections(FALLBACK_SECTIONS));
            }
        }
    }, []);

    const contextValue = useMemo(() => ({
        isAuthenticated,
        isLoading,
        isQuotaExceeded,
        login,
        signup,
        loginWithGoogle,
        loginWithApple,
        loginAsGuest,
        logout,
        content: standardContent,
        rawContent: content,
        exclusiveContent,
        users,
        currentUser,
        currentProfile,
        userProfiles,
        settings,
        sections,
        plans,
        notifications: [] as Notification[],
        addContent,
        updateContent,
        deleteContent,
        updateSettings,
        updateSections,
        toggleSectionVisibility,
        updateUser,
        toggleWatchlist,
        likedContent,
        toggleLike,
        switchProfile,
        addProfile,
        updateProfile,
        deleteProfile,
        updatePlaybackProgress,
        addToWatchHistory,
        removeFromContinueWatching,
        updateFavoriteGenres,
        updateUserEmail,
        triggerPasswordReset,
        updateSubscriptionPlan,
        addPaymentMethod,
        deletePaymentMethod,
        getBillingHistory,
        getDevices,
        logoutDevice,
        logoutAllDevices,
        updateProfileAvatar,
        unlockContent,
        markNotificationAsRead: async () => {},
        isInstallable,
        isIOS,
        installPwa,
        updateContentRequest,
        submitContentRequest,
        contentRequests,
        pages,

        updateContentDuration: async (id: string, duration: string) => {
            if (!currentUser || currentUser.role !== 'admin') return;
            // Only update if it's a valid duration string
            if (duration && duration.length > 0) {
                await updateDoc(doc(db, 'content', id), { duration });
            }
        },

        addPage: async (page: Page) => {
            await setDoc(doc(db, 'pages', page.id), page);
        },
        updatePage: async (id: string, updates: Partial<Page>) => {
            await updateDoc(doc(db, 'pages', id), updates);
        },
        deletePage: async (id: string) => {
            await deleteDoc(doc(db, 'pages', id));
        },
        incrementViews: async (id: string) => {
            try {
                if (!id || viewedContentIds.current.has(id)) return;
                viewedContentIds.current.add(id);
                const itemExists = content.some(c => c.id === id && c.title && c.title !== 'undefined');
                if (itemExists) {
                    await setDoc(doc(db, 'content', id), {
                        views: increment(1)
                    }, { merge: true });
                }
            } catch {
                // Silently ignore
            }
        },
        incrementLikes: async (id: string) => {
            try {
                if (!id) return;
                const itemExists = content.some(c => c.id === id && c.title && c.title !== 'undefined');
                if (itemExists) {
                    await setDoc(doc(db, 'content', id), {
                        likes: increment(1)
                    }, { merge: true });
                }
            } catch {
                // Silently ignore
            }
        },
        publishCatalog,
        fetchContentById,
        hibernateCatalogToRom,
        restoreCatalogFromRom
    }), [
        isAuthenticated,
        isLoading,
        isQuotaExceeded,
        standardContent,
        content,
        exclusiveContent,
        pages,
        users,
        currentUser,
        currentProfile,
        userProfiles,
        settings,
        sections,
        plans,
        isInstallable,
        isIOS,
        contentRequests,
        submitContentRequest,
        updateContentRequest,
        pages,
        db,
        publishCatalog,
        fetchContentById,
        hibernateCatalogToRom,
        restoreCatalogFromRom,
        likedContent
    ]);

    // Master Non-blocking Deadline for Initial Fallback:
    // If initial Firebase response takes > 8s on slow connections, serve cached/curated fallback
    // while keeping Firestore network alive so admin operations and background sync succeed.
    useEffect(() => {
        const quotaTimeoutTimer = setTimeout(() => {
            if (!firebaseDataReceivedRef.current) {
                console.warn("[Quota Fallback] Initial database response delayed on slow network. Serving cached/curated content seamlessly while database connects in background.");
                handleQuotaExceededRef.current(false);
            }
            setIsLoading(false);
        }, 8000);
        return () => clearTimeout(quotaTimeoutTimer);
    }, []);

    // Minimum Loading Time Logic
    const [minLoadFinished, setMinLoadFinished] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => {
            setMinLoadFinished(true);
        }, 2200);
        return () => clearTimeout(timer);
    }, []);

    return (
        <StoreContext.Provider value={contextValue}>
            {(!minLoadFinished) ? (
                <Loader
                    dataReady={!isLoading}
                    onComplete={() => setMinLoadFinished(true)}
                />
            ) : (
                children
            )}
        </StoreContext.Provider>
    );
};

export const useStore = () => {
    const context = useContext(StoreContext);
    if (!context) throw new Error('useStore must be used within a StoreProvider');
    return context;
};