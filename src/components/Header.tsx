import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { Bell, ChevronLeft, FileText } from 'lucide-react';
import { loadDrafts } from '../utils/reportDrafts.js';

export function Header() {
  const {
    activeTab,
    previousTab,
    unreadAlertsCount,
    setActiveTab,
  } = useApp();

  const [draftCount, setDraftCount] = useState<number>(() => loadDrafts().length);

  // Keep the drafts badge in sync with navigation and draft saves.
  useEffect(() => {
    const syncCount = () => setDraftCount(loadDrafts().length);
    syncCount();
    window.addEventListener('driver-ping-drafts-changed', syncCount);
    window.addEventListener('storage', syncCount);
    return () => {
      window.removeEventListener('driver-ping-drafts-changed', syncCount);
      window.removeEventListener('storage', syncCount);
    };
  }, [activeTab]);

  const subPageTitle =
    activeTab === 'report'
      ? 'Report Vehicle'
      : activeTab === 'alerts'
        ? 'Alerts'
        : activeTab === 'drafts'
          ? 'Saved Drafts'
          : activeTab === 'settings'
            ? 'Settings'
            : activeTab === 'admin'
              ? 'Compliance'
              : null;

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 bg-[#941329] border-b border-white/10 text-white transition-colors shadow-xs">
      <div className="max-w-[440px] mx-auto px-4 h-14 flex items-center justify-between gap-3">
        {/* Left Zone: Back Link on Sub-screens or Compact Brand Mark */}
        {subPageTitle ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setActiveTab(previousTab && previousTab !== activeTab ? previousTab : 'home');
            }}
            className="flex items-center gap-1.5 text-left focus:outline-none cursor-pointer min-h-[40px] pr-2 text-white/95 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-5 h-5 stroke-[2.4]" />
            <span className="font-semibold text-sm font-display tracking-tight">
              {subPageTitle}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setActiveTab('home');
            }}
            className="flex items-center gap-2.5 text-left group focus:outline-none cursor-pointer whitespace-nowrap shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-xs p-1 transition-transform group-hover:scale-105">
              <img
                src="https://res.cloudinary.com/dwd83begj/image/upload/v1792686945/logo_icon-removebg-preview_e6k6ne.png"
                alt="Driver Ping Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <span className="font-bold text-base tracking-tight font-display text-white whitespace-nowrap">
              Driver Ping
            </span>
          </button>
        )}

        {/* Right Controls: Drafts and Alerts */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (activeTab === 'drafts') {
                setActiveTab(previousTab === 'drafts' ? 'home' : previousTab || 'home');
              } else {
                setActiveTab('drafts');
              }
            }}
            className={`relative w-9 h-9 rounded-full transition-colors focus:outline-none border cursor-pointer flex items-center justify-center active:scale-95 ${
              activeTab === 'drafts'
                ? 'bg-white text-[#941329] border-white shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-white border-white/20'
            }`}
            title={activeTab === 'drafts' ? 'Back' : 'Saved report drafts'}
            aria-label={activeTab === 'drafts' ? 'Back' : `Saved report drafts${draftCount > 0 ? ` (${draftCount})` : ''}`}
          >
            <FileText className="w-4 h-4" />
            {draftCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 bg-white text-[#941329] rounded-full text-[9px] font-black flex items-center justify-center shadow-xs border border-[#941329] tabular-nums">
                {draftCount > 9 ? '9+' : draftCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (activeTab === 'alerts') {
                setActiveTab(previousTab === 'alerts' ? 'home' : previousTab || 'home');
              } else {
                setActiveTab('alerts');
              }
            }}
            className={`relative w-9 h-9 rounded-full transition-colors focus:outline-none border cursor-pointer flex items-center justify-center active:scale-95 ${
              activeTab === 'alerts'
                ? 'bg-white text-[#941329] border-white shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-white border-white/20'
            }`}
            title={activeTab === 'alerts' ? 'Back' : 'Alerts - Notifications and reports'}
            aria-label={activeTab === 'alerts' ? 'Back' : 'View alerts'}
          >
            <Bell className="w-4 h-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 bg-white text-[#941329] rounded-full text-[9px] font-black flex items-center justify-center shadow-xs border border-[#941329] tabular-nums">
                {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
