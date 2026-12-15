import React, { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { isProfileComplete } from './CompleteProfileForm';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

const INSTALL_ID_KEY = 'bm_pwa_install_id';
const INSTALL_RECORDED_KEY = 'bm_pwa_install_recorded';
const INSTALL_PENDING_KEY = 'bm_pwa_install_pending';

function getOrCreateInstallId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = localStorage.getItem(INSTALL_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pwa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(INSTALL_ID_KEY, generated);
    return generated;
  } catch {
    return '';
  }
}

function detectDevicePlatform(): string {
  if (typeof window === 'undefined') return 'unknown';
  const ua = window.navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/windows|macintosh|linux/.test(ua)) return 'desktop';
  return 'unknown';
}

// Global module-level PWA install state so early `beforeinstallprompt` events are never missed
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalInstalledInSession = false;
let globalBannerDismissedForVisit = false;
let listenersInitialized = false;
let syncingInstallPromise: Promise<void> | null = null;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

export async function syncPendingPwaInstall(uid?: string | null): Promise<void> {
  if (typeof window === 'undefined' || !uid) return;
  const installId = getOrCreateInstallId();
  if (!installId) return;

  try {
    if (localStorage.getItem(INSTALL_RECORDED_KEY) === installId) return;
    const isStandalone = detectStandaloneMode();
    const pendingSource = localStorage.getItem(INSTALL_PENDING_KEY);
    if (!isStandalone && !pendingSource && !globalInstalledInSession) return;

    const source: 'appinstalled' | 'standalone' = isStandalone ? 'standalone' : 'appinstalled';

    if (!syncingInstallPromise) {
      syncingInstallPromise = setDoc(doc(db, 'appInstalls', installId), {
        installId,
        uid,
        source,
        platform: detectDevicePlatform(),
        installedAt: serverTimestamp(),
      })
        .then(() => {
          localStorage.setItem(INSTALL_RECORDED_KEY, installId);
          localStorage.removeItem(INSTALL_PENDING_KEY);
        })
        .catch(() => {
          // Non-blocking: ignore duplicate/offline failures and retry next time if still pending
        })
        .finally(() => {
          syncingInstallPromise = null;
        });
    }
    await syncingInstallPromise;
  } catch {
    // Storage access errors are non-blocking
  }
}

function markInstallDetected(source: 'appinstalled' | 'standalone') {
  if (typeof window === 'undefined') return;
  try {
    const installId = getOrCreateInstallId();
    if (installId && localStorage.getItem(INSTALL_RECORDED_KEY) !== installId) {
      localStorage.setItem(INSTALL_PENDING_KEY, source);
    }
  } catch {
    // Ignore storage errors
  }
  void syncPendingPwaInstall(auth.currentUser?.uid);
}

export function initPWAInstallListeners() {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;

  if (detectStandaloneMode()) {
    markInstallDetected('standalone');
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    globalInstalledInSession = false;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    globalInstalledInSession = true;
    markInstallDetected('appinstalled');
    notifySubscribers();
  });

  try {
    window.matchMedia('(display-mode: standalone)').addEventListener('change', (ev) => {
      if (ev.matches) {
        markInstallDetected('standalone');
      }
      notifySubscribers();
    });
  } catch {
    // Older Safari fallback
  }
}

initPWAInstallListeners();

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPWAInstallListeners();
    const sync = () => setTick((n) => n + 1);
    subscribers.add(sync);
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const isStandalone = detectStandaloneMode();
  const isInstalled = isStandalone || globalInstalledInSession;
  const userAgent =
    typeof window !== 'undefined' ? window.navigator.userAgent.toLowerCase() : '';
  const isIOS = /iphone|ipad|ipod/.test(userAgent);

  const install = async () => {
    if (!globalDeferredPrompt) return false;
    try {
      await globalDeferredPrompt.prompt();
      const { outcome } = await globalDeferredPrompt.userChoice;
      if (outcome === 'accepted') {
        globalInstalledInSession = true;
        globalDeferredPrompt = null;
        notifySubscribers();
        return true;
      }
      // Clear consumed prompt event; browser may fire a fresh one later
      globalDeferredPrompt = null;
      notifySubscribers();
    } catch {
      // Ignore prompt errors
    }
    return false;
  };

  const dismissBannerForVisit = () => {
    globalBannerDismissedForVisit = true;
    notifySubscribers();
  };

  return {
    isInstallable: !!globalDeferredPrompt,
    isInstalled,
    isStandalone,
    isIOS,
    bannerDismissed: globalBannerDismissedForVisit,
    dismissBannerForVisit,
    install,
  };
}

export function usePWAInstallBannerVisible(): boolean {
  const { isInstalled, bannerDismissed } = usePWAInstall();
  return !isInstalled && !bannerDismissed;
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useTranslation();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok && !globalDeferredPrompt) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-2 rounded-xl ${
          isInstallable
            ? 'bg-[#0B5D46] text-white hover:bg-[#094B38]'
            : 'border border-[#D4DCD7] bg-white text-[#111916] hover:bg-[#F7F8F6]'
        } font-medium transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'px-4 py-2.5 text-sm min-h-[44px]'
        }`}
      >
        <Download className={`w-4 h-4 ${isInstallable ? 'text-white' : 'text-[#0B5D46]'}`} />
        <span>{isIOS ? t('common.installIos') : t('common.installApp')}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 border border-[#E4E8E5]">
            <h3 className="text-base font-semibold text-[#111916]">
              {isIOS ? t('common.installIos') : t('common.installApp')}
            </h3>
            <p className="mt-3 text-sm text-[#5C6963] leading-relaxed">
              {isIOS ? t('common.iosInstallSteps') : t('common.browserInstallSteps')}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#0B5D46] py-2.5 text-sm font-medium text-white hover:bg-[#094B38] min-h-[44px]"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const { firebaseUser, profile, branding } = useAuth();
  const { isInstallable, isInstalled, isStandalone, isIOS, bannerDismissed, dismissBannerForVisit, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Sync any detected install (including standalone launch or prior browser install) once signed in
  useEffect(() => {
    if (!firebaseUser?.uid) return;
    if (isStandalone) {
      markInstallDetected('standalone');
    } else {
      void syncPendingPwaInstall(firebaseUser.uid);
    }
  }, [firebaseUser?.uid, isStandalone]);

  // Never show inside installed PWA (standalone) or right after installing
  if (isInstalled || bannerDismissed) return null;

  const isLoggedInShell = Boolean(firebaseUser && firebaseUser.emailVerified && profile);
  const isFullHeightChat =
    isLoggedInShell &&
    isProfileComplete(profile) &&
    (location.pathname === '/group-chat' || /^\/chats\/.+/.test(location.pathname));

  // Never show inside full-height chat rooms on small screens to keep chat viewport clean
  if (isFullHeightChat) return null;

  // Position cleanly above mobile bottom tab bar with safe-area padding
  const positionClass = isLoggedInShell
    ? 'bottom-[calc(4.65rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-3 right-3 md:left-auto md:right-6 md:w-[390px]'
    : 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-3 right-3 md:left-auto md:right-6 md:w-[390px]';

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <div
        role="region"
        aria-label={t('common.installPopupTitle')}
        className={`fixed z-50 ${positionClass} bg-white border border-[#D4DCD7] rounded-2xl shadow-xl p-3 flex items-center gap-3`}
      >
        <img
          src={branding.logoUrl}
          alt={branding.siteName}
          referrerPolicy="no-referrer"
          className="w-10 h-10 rounded-xl border border-[#E4E8E5] shrink-0 object-cover bg-white"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-[#111916] truncate">
            {branding.siteName}
          </p>
          <p className="text-[11px] text-[#5C6963] leading-snug line-clamp-2">
            {t('common.installPopupDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] shrink-0 min-h-[38px]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('common.installNow')}</span>
        </button>
        <button
          type="button"
          onClick={dismissBannerForVisit}
          aria-label={t('common.close')}
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {showGuide && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 border border-[#E4E8E5]">
            <h3 className="text-base font-semibold text-[#111916]">
              {isIOS ? t('common.installIos') : t('common.installApp')}
            </h3>
            <p className="mt-3 text-sm text-[#5C6963] leading-relaxed">
              {isIOS ? t('common.iosInstallSteps') : t('common.browserInstallSteps')}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#0B5D46] py-2.5 text-sm font-medium text-white hover:bg-[#094B38] min-h-[44px]"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const { t } = useTranslation();
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#B47B1E] px-3.5 py-2 text-xs font-medium text-white">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>{t('common.offlineBanner')}</span>
    </div>
  );
};
