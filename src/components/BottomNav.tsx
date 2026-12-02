import React from 'react';
import { useApp, TabKey } from '../context/AppContext.js';
import { Home, Car, User } from 'lucide-react';

interface NavItem {
  key: TabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isCenter?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'vehicles', label: 'Vehicles', icon: Car },
  { key: 'home', label: 'Home', icon: Home, isCenter: true },
  { key: 'profile', label: 'Profile', icon: User },
];

export function BottomNav() {
  const { activeTab, setActiveTab, theme } = useApp();

  // Hide the bottom nav dock when the user is in the report form so it never blocks submit controls
  if (activeTab === 'report') {
    return null;
  }

  const isDark = theme === 'dark';

  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 pointer-events-none safe-area-pb">
      <div
        className={`pointer-events-auto max-w-[440px] mx-auto rounded-t-2xl border-t px-4 pt-2 pb-2.5 flex items-end justify-around transition-colors ${
          isDark
            ? 'bg-[#14161A]/98 border-white/10 shadow-[0_-8px_28px_rgba(0,0,0,0.65)] text-white'
            : 'bg-[#FAF8F6]/98 border-gray-200/90 shadow-[0_-8px_28px_rgba(25,2,7,0.2)] text-gray-900'
        }`}
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.key;
          const Icon = item.icon;

          if (item.isCenter) {
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className="flex-1 flex flex-col items-center justify-end cursor-pointer group focus:outline-none"
                title={item.label}
                aria-label={item.label}
              >
                {/* Raised Circular Medallion matching reference center button */}
                <span
                  className={`-mt-6 mb-1 w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 border-2 ${
                    isActive
                      ? 'bg-[#941329] text-white border-[#941329] ring-4 ring-white shadow-lg scale-[1.03]'
                      : isDark
                        ? 'bg-[#20232A] text-white/90 border-white/25 ring-4 ring-[#14161A] group-hover:border-white/50 shadow-md'
                        : 'bg-white text-gray-900 border-[#941329]/45 ring-4 ring-[#FAF8F6] group-hover:border-[#941329] shadow-md'
                  }`}
                >
                  <Icon className="w-5 h-5 stroke-[2.2]" />
                </span>
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    isActive
                      ? isDark
                        ? 'font-bold text-rose-400'
                        : 'font-bold text-[#941329]'
                      : isDark
                        ? 'font-medium text-white/65 group-hover:text-white'
                        : 'font-medium text-gray-600 group-hover:text-gray-950'
                  }`}
                >
                  {item.label}
                </span>
                <span
                  className={`mt-1.5 h-[2.5px] w-10 rounded-full transition-opacity ${
                    isActive
                      ? isDark
                        ? 'bg-rose-400 opacity-100'
                        : 'bg-[#941329] opacity-100'
                      : 'opacity-0'
                  }`}
                />
              </button>
            );
          }

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className="flex-1 flex flex-col items-center justify-end pt-0.5 cursor-pointer group focus:outline-none min-h-[44px]"
              title={item.label}
              aria-label={item.label}
            >
              <Icon
                className={`w-5 h-5 mb-1 transition-transform group-hover:scale-105 ${
                  isActive
                    ? isDark
                      ? 'text-rose-400 stroke-[2.4]'
                      : 'text-[#941329] stroke-[2.4]'
                    : isDark
                      ? 'text-white/60 group-hover:text-white stroke-[1.9]'
                      : 'text-gray-500 group-hover:text-gray-900 stroke-[1.9]'
                }`}
              />
              <span
                className={`text-[11px] leading-none tracking-tight ${
                  isActive
                    ? isDark
                      ? 'font-bold text-rose-400'
                      : 'font-bold text-[#941329]'
                    : isDark
                      ? 'font-medium text-white/65 group-hover:text-white'
                      : 'font-medium text-gray-600 group-hover:text-gray-950'
                }`}
              >
                {item.label}
              </span>
              <span
                className={`mt-1.5 h-[2.5px] w-10 rounded-full transition-opacity ${
                  isActive
                    ? isDark
                      ? 'bg-rose-400 opacity-100'
                      : 'bg-[#941329] opacity-100'
                    : 'opacity-0'
                }`}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
