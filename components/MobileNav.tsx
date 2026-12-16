import React from 'react';
import { Home, Bookmark, Sparkles, Armchair } from 'lucide-react';
import { isTvDevice } from '../utils/tvMode';

interface MobileNavProps {
    activeTab: string;
    setTab: (tab: string) => void;
    currentProfile?: any;
}

const MobileNav: React.FC<MobileNavProps> = ({ activeTab, setTab, currentProfile }) => {
    const handleTabTap = (tabId: string) => {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(8);
        }
        if (activeTab === tabId) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            setTab(tabId);
        }
    };

    const isTv = isTvDevice();
    const navItems = [
        { id: 'home', label: 'Home', icon: Home },
        ...(!isTv ? [{ id: 'theatre', label: '3D Cinema', icon: Armchair, isTheatre: true }] : []),
        { id: 'anime', label: 'Anime', icon: Sparkles, isAnime: true },
        ...(!isTv ? [{ id: 'my-list', label: 'My List', icon: Bookmark }] : []),
    ];

    return (
        <nav
            aria-label="Mobile navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 bg-[#0b0b0f]/90 backdrop-blur-2xl border-t border-white/[0.09] z-[60] pb-safe px-safe shadow-[0_-10px_40px_rgba(0,0,0,0.85)] select-none"
        >
            <div className="flex items-center justify-between h-16 px-1.5">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;

                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => handleTabTap(item.id)}
                            aria-current={isActive ? 'page' : undefined}
                            className={`relative flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-90 cursor-pointer ${
                                item.isTheatre
                                    ? (isActive ? 'text-amber-400' : 'text-amber-400/80 hover:text-amber-300')
                                    : (isActive ? 'text-white' : 'text-gray-400 hover:text-gray-200')
                            }`}
                        >
                            {isActive && (
                                <span
                                    className={`absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full ${
                                        item.isTheatre ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]' : 'bg-brand-red shadow-[0_0_8px_rgba(229,9,20,0.9)]'
                                    }`}
                                />
                            )}
                            <div className={`p-1 rounded-xl transition-colors ${isActive ? (item.isTheatre ? 'bg-amber-400/15' : 'bg-white/10') : ''}`}>
                                <Icon
                                    size={19}
                                    strokeWidth={isActive ? 2.5 : 2}
                                    className={item.isAnime && isActive ? 'text-brand-red' : ''}
                                />
                            </div>
                            <span className={`text-[10px] leading-tight truncate max-w-full px-0.5 ${isActive ? 'font-bold' : 'font-medium'}`}>
                                {item.label}
                            </span>
                        </button>
                    );
                })}

                <button
                    type="button"
                    onClick={() => handleTabTap('account')}
                    aria-current={activeTab === 'account' ? 'page' : undefined}
                    className={`relative flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-90 cursor-pointer ${
                        activeTab === 'account' ? 'text-white' : 'text-gray-400 hover:text-gray-200'
                    }`}
                >
                    {activeTab === 'account' && (
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full bg-brand-red shadow-[0_0_8px_rgba(229,9,20,0.9)]" />
                    )}
                    <div className={`p-1 rounded-xl transition-colors ${activeTab === 'account' ? 'bg-white/10' : ''}`}>
                        <img
                            src={currentProfile?.avatarUrl || "/Mydonkey%20user.jpg"}
                            referrerPolicy="no-referrer"
                            className={`w-5 h-5 rounded-full object-cover ${activeTab === 'account' ? 'ring-2 ring-white' : 'opacity-85'}`}
                            alt="Profile"
                            onError={(e) => {
                                const t = e.currentTarget;
                                if (!t.src.endsWith('/Mydonkey%20user.jpg')) {
                                    t.src = '/Mydonkey%20user.jpg';
                                }
                            }}
                        />
                    </div>
                    <span className={`text-[10px] leading-tight truncate max-w-full px-0.5 ${activeTab === 'account' ? 'font-bold' : 'font-medium'}`}>
                        Profile
                    </span>
                </button>
            </div>
        </nav>
    );
};

export default MobileNav;
