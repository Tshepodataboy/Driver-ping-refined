import React from 'react';
import { AlertCircle, X, ArrowRight, UserPlus, Lock } from 'lucide-react';

interface CredentialsErrorModalProps {
  isOpen: boolean;
  onClose: () => void;
  emailEntered?: string;
  errorMessage?: string | null;
  onSwitchToSignUp?: () => void;
}

export function CredentialsErrorModal({
  isOpen,
  onClose,
  emailEntered,
  errorMessage,
  onSwitchToSignUp,
}: CredentialsErrorModalProps) {
  if (!isOpen) return null;

  const isNotFound = errorMessage?.toLowerCase().includes('no account') || errorMessage?.toLowerCase().includes('not found');
  const isWrongPassword = errorMessage?.toLowerCase().includes('password');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[400px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-gray-950 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
          aria-label="Close error notice"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header Icon & Title */}
        <div className="flex items-center gap-3 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0 border border-red-200">
            {isWrongPassword ? (
              <Lock className="w-5 h-5 text-red-600" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600" />
            )}
          </div>
          <div>
            <p className="text-[11px] text-red-600 font-semibold uppercase tracking-wider">
              Authentication Notice
            </p>
            <h3 className="font-bold text-lg text-gray-950 font-display leading-tight mt-0.5">
              {isNotFound ? 'Account Not Found' : isWrongPassword ? 'Incorrect Password' : 'Login Credentials Error'}
            </h3>
          </div>
        </div>

        {/* Dynamic Detail Box */}
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 leading-relaxed">
          {errorMessage || 'The credentials you entered do not match any registered account in Driver Ping.'}
        </div>

        {emailEntered && (
          <div className="p-3 bg-gray-100 border border-gray-200/80 rounded-2xl text-xs text-gray-600 font-mono text-center truncate">
            Target email: <span className="font-semibold text-gray-950">{emailEntered}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-[50px] px-4 bg-gray-950 hover:bg-black text-white font-semibold text-sm rounded-full transition-all active:scale-[0.985] cursor-pointer"
          >
            Try Again
          </button>

          {onSwitchToSignUp && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToSignUp();
              }}
              className="w-full h-[50px] px-4 bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm rounded-full transition-all active:scale-[0.985] flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Create New Account</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
