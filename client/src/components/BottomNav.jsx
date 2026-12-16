import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAppMode } from '../context/AppModeContext';
import { useQuickMatch } from '../context/QuickMatchContext';
import { sounds } from '../utils/sound';

const navItems = [
    {
      id: 'home',
      label: 'HOME',
      path: '/dashboard',
      icon: (active) => (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? '#00e676' : '#4a4a5a'} className="w-5 h-5">
          <path d="M11.47 3.841a.75.75 0 011.06 0l8.69 8.69a.75.75 0 101.06-1.061l-8.689-8.69a2.25 2.25 0 00-3.182 0l-8.69 8.69a.75.75 0 001.061 1.06l8.69-8.689z" />
          <path d="M12 5.432l8.159 8.159c.03.03.06.058.091.086v6.198c0 1.035-.84 1.875-1.875 1.875H15.75a.75.75 0 01-.75-.75v-4.5a.75.75 0 00-.75-.75h-4.5a.75.75 0 00-.75.75V21a.75.75 0 01-.75.75H5.625a1.875 1.875 0 01-1.875-1.875v-6.198a.748.748 0 01.091-.086L12 5.432z" />
        </svg>
      ),
    },
    {
      id: 'people',
      label: 'PEOPLE',
      path: '/profile',
      icon: (active) => (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? '#00e676' : '#4a4a5a'} className="w-5 h-5">
          <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM3.751 20.105a8.25 8.25 0 0116.498 0 .75.75 0 01-.437.695A18.683 18.683 0 0112 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 01-.437-.695z" clipRule="evenodd" />
        </svg>
      ),
    },
    {
      id: 'play',
      label: 'Quick Match',
      isCenter: true,
      icon: () => null,
    },
    {
      id: 'journey',
      label: 'JOURNEY',
      path: '/journey',
      icon: (active) => (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? '#00e676' : '#4a4a5a'} className="w-5 h-5">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      ),
    },
    {
      id: 'notebook',
      label: 'NOTEBOOK',
      accessibleLabel: 'Mistake Notebook',
      path: '/notebook',
      icon: (active) => (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke={active ? '#00e676' : '#94a3b8'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="w-5 h-5">
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M5 7H3m2 5H3m2 5H3m6-9h6m-6 4h4" />
        </svg>
      ),
    },
];

const BottomNav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { mode } = useAppMode();
  const { search, startSearch } = useQuickMatch();
  const searching = Boolean(search && search.phase !== 'failed');

  const isActive = (item) => {
    if (item.id === 'play') return false;
    return location.pathname === item.path || location.pathname.startsWith(item.path + '/');
  };

  const handleClick = (item) => {
    navigate(item.path);
  };

  const handleQuickMatch = () => {
    const subject = location.pathname === '/journey' ? window.__journeySubject : undefined;
    sounds.click();
    if (location.pathname !== '/dashboard') navigate('/dashboard');
    startSearch({ subject, mode });
  };

  return (
    <nav id="bottom-nav" className="fixed bottom-0 left-0 right-0 z-50 glass-surface border-t border-dh-border/50" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-end justify-around px-2 h-16 max-w-lg mx-auto">
        {navItems.map((item) => {
          const active = isActive(item);

          if (item.isCenter) {
            return (
              <button
                key={item.id}
                id="nav-play-btn"
                type="button"
                onClick={handleQuickMatch}
                disabled={searching}
                className="group flex flex-col items-center gap-1 rounded-xl px-1 pb-2 text-white focus-visible:outline-2 focus-visible:outline-dh-accent disabled:opacity-60"
              >
                <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-dh-red to-dh-red-dark text-2xl shadow-lg shadow-dh-red/40 transition duration-300 group-hover:scale-105 group-hover:shadow-dh-red/60 group-active:scale-95">
                  ⚡
                </span>
                <span className="whitespace-nowrap font-heading text-[10px] leading-3 font-bold tracking-wide">{item.label}</span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              id={`nav-${item.id}-btn`}
              type="button"
              onClick={() => handleClick(item)}
              aria-label={item.accessibleLabel}
              aria-current={active ? 'page' : undefined}
              className="flex flex-col items-center justify-center gap-0.5 py-2 px-1 sm:px-3 transition-all duration-200 group min-w-[52px]"
            >
              <div className={`transition-transform duration-200 ${active ? 'scale-110' : 'group-hover:scale-105'}`}>
                {item.icon(active)}
              </div>
              <span className={`text-[10px] font-heading font-bold tracking-wider transition-colors duration-200 ${active ? 'text-dh-accent' : 'text-dh-text-muted group-hover:text-dh-accent-light'}`}>
                {item.label}
              </span>
              {active && (
                <div className="w-1 h-1 rounded-full bg-dh-accent mt-0.5" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNav;
