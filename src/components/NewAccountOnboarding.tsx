import React, { useEffect, useRef, useState } from 'react';

const DRIVER_PING_LOGO_URL =
  'https://res.cloudinary.com/dwd83begj/image/upload/v1792686945/logo_icon-removebg-preview_e6k6ne.png';

interface OnboardingSlide {
  id: string;
  imageUrl: string;
  imageAlt: string;
  fallbackGradient: string;
  tintOverlay: string;
  variant: 'hero' | 'story';
  kickerTop?: string;
  kickerBottom?: string;
  headlineTop?: string;
  headlineBottom?: string;
  description: string;
  ctaLabel: string;
}

const SLIDES: OnboardingSlide[] = [
  {
    id: 'welcome',
    imageUrl: 'https://res.cloudinary.com/dwd83begj/image/upload/v1795529727/Gemini_Generated_Image_ngryudngryudngry_awzoaj.jpg',
    imageAlt: 'Driver Ping road safety welcome visual',
    fallbackGradient: 'linear-gradient(160deg, #941329 0%, #5F0D1B 50%, #1F050A 100%)',
    tintOverlay: 'rgba(12, 16, 22, 0.14)',
    variant: 'hero',
    kickerTop: 'ROAD SAFETY',
    kickerBottom: 'NEAR YOU',
    description:
      'Help fellow drivers stay safer on every trip—send instant anonymous vehicle alerts, spot road hazards nearby, and look out for each other.',
    ctaLabel: 'Get Started',
  },
  {
    id: 'anonymous-pings',
    imageUrl: 'https://res.cloudinary.com/dwd83begj/image/upload/v1795529725/Gemini_Generated_Image_c3q8fic3q8fic3q8_xk3wkk.jpg',
    imageAlt: 'Driver Ping anonymous plate alert visual',
    fallbackGradient: 'linear-gradient(160deg, #27374D 0%, #172230 52%, #0B1119 100%)',
    tintOverlay: 'rgba(12, 16, 22, 0.14)',
    variant: 'story',
    headlineTop: 'WHY EVERY PING',
    headlineBottom: 'STAYS PRIVATE?',
    description:
      'Warn a driver about a flat tyre, open door, or blown brake light using only their number plate. Your identity is never exposed.',
    ctaLabel: 'Next',
  },
  {
    id: 'live-road-hub',
    imageUrl: 'https://res.cloudinary.com/dwd83begj/image/upload/v1795529724/Gemini_Generated_Image_5ddxgd5ddxgd5ddx_gtnunc.jpg',
    imageAlt: 'Driver Ping live road hub visual',
    fallbackGradient: 'linear-gradient(160deg, #9E243B 0%, #6D1123 52%, #2B070E 100%)',
    tintOverlay: 'rgba(12, 16, 22, 0.14)',
    variant: 'story',
    headlineTop: 'LIVE ROAD INTEL',
    headlineBottom: 'IN YOUR POCKET',
    description:
      'See community road reports, potholes, and traffic hazards on the live map—and post location-pinned updates in seconds.',
    ctaLabel: 'Next',
  },
  {
    id: 'vehicle-protection',
    imageUrl: 'https://res.cloudinary.com/dwd83begj/image/upload/v1795529724/Gemini_Generated_Image_f0iar2f0iar2f0ia_g3bkwy.jpg',
    imageAlt: 'Driver Ping vehicle protection visual',
    fallbackGradient: 'linear-gradient(160deg, #27374D 0%, #172230 55%, #0B1119 100%)',
    tintOverlay: 'rgba(12, 16, 22, 0.14)',
    variant: 'story',
    headlineTop: 'YOUR VEHICLE',
    headlineBottom: 'ALWAYS PROTECTED',
    description:
      'Add your number plates under Vehicles to receive real-time safety pings and emergency alerts whenever someone spots an issue.',
    ctaLabel: 'Enter Driver Ping',
  },
];

const SLIDE_DURATION_MS = 5500;

interface NewAccountOnboardingProps {
  onComplete: () => void;
}

export function NewAccountOnboarding({ onComplete }: NewAccountOnboardingProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [progressPct, setProgressPct] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [logoFailed, setLogoFailed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const touchStartXRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);

  const currentSlide = SLIDES[currentIndex];
  const isLastSlide = currentIndex === SLIDES.length - 1;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const listener = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  // Keyboard support (Escape to skip, ArrowLeft/ArrowRight to navigate)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onComplete();
      } else if (e.key === 'ArrowRight') {
        if (currentIndex < SLIDES.length - 1) {
          setCurrentIndex((prev) => prev + 1);
          setProgressPct(0);
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentIndex > 0) {
          setCurrentIndex((prev) => prev - 1);
          setProgressPct(0);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, onComplete]);

  // Smooth story progress bar timer
  useEffect(() => {
    if (prefersReducedMotion) {
      setProgressPct(100);
      return;
    }
    if (isPaused) return;

    const tickMs = 50;
    const increment = (tickMs / SLIDE_DURATION_MS) * 100;

    const interval = window.setInterval(() => {
      setProgressPct((prev) => {
        const next = prev + increment;
        if (next >= 100) {
          if (currentIndex < SLIDES.length - 1) {
            setCurrentIndex((idx) => Math.min(idx + 1, SLIDES.length - 1));
            return 0;
          }
          return 100;
        }
        return next;
      });
    }, tickMs);

    return () => window.clearInterval(interval);
  }, [currentIndex, isPaused, prefersReducedMotion]);

  const goToSlide = (idx: number) => {
    if (idx < 0 || idx >= SLIDES.length) return;
    setCurrentIndex(idx);
    setProgressPct(prefersReducedMotion ? 100 : 0);
  };

  const handlePrimaryCta = () => {
    if (isLastSlide) {
      onComplete();
    } else {
      goToSlide(currentIndex + 1);
    }
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore short drag/swipes or holds
    if (Date.now() - touchStartTimeRef.current > 350 && touchStartTimeRef.current > 0) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    if (clickX < rect.width * 0.32) {
      if (currentIndex > 0) {
        goToSlide(currentIndex - 1);
      }
    } else if (currentIndex < SLIDES.length - 1) {
      goToSlide(currentIndex + 1);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartTimeRef.current = Date.now();
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    setIsPaused(false);
    if (touchStartXRef.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 48) {
      if (deltaX < 0 && currentIndex < SLIDES.length - 1) {
        goToSlide(currentIndex + 1);
      } else if (deltaX > 0 && currentIndex > 0) {
        goToSlide(currentIndex - 1);
      }
    }
  };

  const handleImageError = (id: string) => {
    setFailedImages((prev) => ({ ...prev, [id]: true }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Driver Ping New Account Onboarding"
      className="fixed inset-0 z-[80] bg-[#12070A]/95 backdrop-blur-sm flex items-center justify-center sm:p-6 animate-in fade-in duration-300"
    >
      {/* Mobile Story Frame */}
      <div
        className="relative w-full max-w-[420px] h-[100dvh] sm:h-[820px] sm:max-h-[92vh] sm:rounded-[38px] overflow-hidden shadow-[0_32px_96px_rgba(0,0,0,0.7)] sm:border sm:border-white/20 flex flex-col justify-between select-none"
        style={{ background: currentSlide.fallbackGradient }}
      >
        {/* Full-bleed Photo Layer with Resilient Gradient Fallback */}
        {SLIDES.map((slide, idx) => {
          const isActive = idx === currentIndex;
          const imgFailed = failedImages[slide.id];
          return (
            <div
              key={slide.id}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-opacity duration-500 ${
                isActive ? 'opacity-100 z-0' : 'opacity-0 pointer-events-none -z-10'
              }`}
              style={{ background: slide.fallbackGradient }}
            >
              {!imgFailed && (
                <img
                  src={slide.imageUrl}
                  alt={slide.imageAlt}
                  referrerPolicy="no-referrer"
                  onError={() => handleImageError(slide.id)}
                  className="w-full h-full object-cover object-center scale-[1.02]"
                />
              )}
              {/* Color-graded atmospheric tint */}
              <div
                className="absolute inset-0"
                style={{ backgroundColor: slide.tintOverlay }}
              />
              {/* Measured readability scrim (WCAG AA contrast for white copy) */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(8,12,16,0.48) 0%, rgba(8,12,16,0.12) 34%, rgba(8,12,16,0.44) 64%, rgba(8,12,16,0.88) 100%)',
                }}
              />
            </div>
          );
        })}

        {/* Tap / Swipe Navigation Surface (behind header controls & bottom CTA) */}
        <div
          className="absolute inset-0 z-10 cursor-pointer"
          onClick={handleSurfaceClick}
          onMouseDown={() => {
            touchStartTimeRef.current = Date.now();
            setIsPaused(true);
          }}
          onMouseUp={() => setIsPaused(false)}
          onMouseLeave={() => setIsPaused(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          aria-label="Tap left to go back or right to continue"
        />

        {/* Top Bar: 4-Segment Story Progress + Kicker / Brand Mark + Skip */}
        <div className="relative z-20 px-5 pt-[max(18px,env(safe-area-inset-top))] pointer-events-none">
          {/* Segmented Story Progress Bars */}
          <div
            className="grid grid-cols-4 gap-1.5 pointer-events-auto"
            role="tablist"
            aria-label="Onboarding steps"
          >
            {SLIDES.map((slide, idx) => {
              const fillWidth =
                idx < currentIndex
                  ? '100%'
                  : idx === currentIndex
                    ? `${Math.min(100, Math.max(0, progressPct))}%`
                    : '0%';
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === currentIndex}
                  aria-label={`Step ${idx + 1} of ${SLIDES.length}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    goToSlide(idx);
                  }}
                  className="h-7 flex items-center cursor-pointer focus:outline-none"
                >
                  <span className="w-full h-[3px] rounded-full bg-white/35 overflow-hidden block">
                    <span
                      className="h-full bg-white rounded-full block transition-[width] duration-75 ease-linear"
                      style={{ width: fillWidth }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Top Header Content Row */}
          <div className="mt-2 flex items-start justify-between">
            {currentSlide.variant === 'hero' ? (
              <div className="pt-1 text-left">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.06em] leading-[1.15] text-white drop-shadow-sm">
                  {currentSlide.kickerTop}
                </p>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.06em] leading-[1.15] text-white drop-shadow-sm">
                  {currentSlide.kickerBottom}
                </p>
              </div>
            ) : (
              <div className="pt-1 flex items-center gap-2">
                {!logoFailed && (
                  <div className="w-8 h-8 rounded-xl bg-white border border-white/90 flex items-center justify-center shadow-md p-1 shrink-0">
                    <img
                      src={DRIVER_PING_LOGO_URL}
                      alt="Driver Ping Logo"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
                <div className="flex flex-col text-left">
                  <span className="font-black text-base tracking-tight font-display text-white uppercase leading-none drop-shadow-sm">
                    Driver Ping
                  </span>
                  <span className="text-[9px] text-white/75 tracking-wider font-semibold uppercase mt-0.5 drop-shadow-sm">
                    South Africa · RSA
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onComplete();
              }}
              className="pointer-events-auto min-h-[44px] px-3 -mr-2 flex items-center justify-end text-xs font-bold text-white/85 hover:text-white transition-colors cursor-pointer"
            >
              Skip
            </button>
          </div>
        </div>

        {/* Center Hero Wordmark & Original Logo (Slide 1 only, matching reference layout) */}
        {currentSlide.variant === 'hero' && (
          <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-6 pointer-events-none">
            <div className="text-center flex flex-col items-center">
              {!logoFailed && (
                <div className="w-20 h-20 rounded-3xl bg-white flex items-center justify-center shadow-[0_16px_40px_rgba(0,0,0,0.45)] border-2 border-white/60 p-3 mb-4">
                  <img
                    src={DRIVER_PING_LOGO_URL}
                    alt="Driver Ping Original Logo"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-full h-full object-contain"
                  />
                </div>
              )}
              <h1 className="font-black font-display tracking-tight text-white uppercase text-[40px] sm:text-[44px] leading-none drop-shadow-[0_6px_24px_rgba(0,0,0,0.5)]">
                Driver Ping
              </h1>
              <span className="text-[11px] text-white/80 tracking-[0.2em] font-semibold uppercase mt-2 drop-shadow-sm">
                South Africa · RSA
              </span>
            </div>
          </div>
        )}

        {/* Bottom Copy + Primary Pill Action Button */}
        <div className="relative z-20 mt-auto px-5 pb-[max(28px,env(safe-area-inset-bottom))] pointer-events-none">
          {currentSlide.variant === 'story' && (
            <h2 className="font-display text-[26px] font-black uppercase leading-[1.06] tracking-tight text-white mb-2.5 drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
              <span className="block">{currentSlide.headlineTop}</span>
              <span className="block">{currentSlide.headlineBottom}</span>
            </h2>
          )}

          <p className="text-[13.5px] leading-[1.48] text-white/92 font-medium max-w-[330px] mb-6 drop-shadow-[0_1px_8px_rgba(0,0,0,0.5)]">
            {currentSlide.description}
          </p>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePrimaryCta();
            }}
            className="pointer-events-auto w-full h-[52px] rounded-full bg-white hover:bg-gray-100 text-gray-950 font-bold text-[15px] tracking-tight shadow-[0_14px_34px_rgba(0,0,0,0.4)] active:scale-[0.98] transition-all flex items-center justify-center cursor-pointer"
          >
            {currentSlide.ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
