import React from 'react';
import { useApp } from '../context/AppContext.js';
import { LogOut, X, AlertTriangle } from 'lucide-react';

export function LogoutConfirmModal() {
  const { isLogoutConfirmOpen, cancelSignOut, confirmSignOut, user } = useApp();

  if (!isLogoutConfirmOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-title"
      onClick={cancelSignOut}
    >
      <div
        className="w-full max-w-[400px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative text-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={cancelSignOut}
          className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Icon Badge */}
        <div className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-900 border border-gray-200 flex items-center justify-center mx-auto">
          <LogOut className="w-6 h-6 stroke-[2.2]" />
        </div>

        {/* Title & Body */}
        <div>
          <h3 id="logout-title" className="text-xl font-bold font-display text-gray-950 tracking-tight">
            Log Out of Driver Ping?
          </h3>
          <p className="text-xs text-gray-500 mt-1.5 leading-relaxed px-2">
            Are you sure you want to end your session
            {user?.fullName ? (
              <>
                {' '}for <strong className="text-gray-950 font-semibold">{user.fullName}</strong>
              </>
            ) : null}
            ? You will need your credentials to log back in.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2.5 pt-2">
          <button
            type="button"
            onClick={cancelSignOut}
            className="h-[50px] px-4 rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm transition-all cursor-pointer active:scale-[0.985]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirmSignOut}
            className="h-[50px] px-4 rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm transition-all cursor-pointer active:scale-[0.985] flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            <span>Yes, Log Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
