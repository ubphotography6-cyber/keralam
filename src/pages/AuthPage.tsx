import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AlertCircle, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { auth, db } from '../firebase';
import { KERALA_DISTRICTS, getCitiesForDistrict } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { allocateUniqueUserId } from '../utils/idGenerator';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { CircleLoader } from '../components/CircleLoader';

export const AuthPage: React.FC = () => {
  const { t } = useTranslation();
  const { firebaseUser, profile, bannedReason, branding, refreshProfile, logout } = useAuth();

  const [name, setName] = useState('');
  const [district, setDistrict] = useState(KERALA_DISTRICTS[6].id);
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>('');
  const [cityChoice, setCityChoice] = useState('');
  const [customCity, setCustomCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/popup-blocked'
    ) {
      return t('auth.googleSignInFailed');
    }
    return err instanceof Error ? err.message : t('common.errorGeneric');
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;

      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (userSnap.exists()) {
        if (userSnap.data().isBanned) {
          await logout();
          setErrorMsg(t('auth.bannedMessage'));
          return;
        }
        await refreshProfile();
        return;
      }

      // First-time Google sign-up: create profile with Google DP & Google name
      const rawName = (user.displayName || '').trim();
      const safeName = (rawName.length >= 2 ? rawName : 'Keralam').slice(0, 80);
      const safePhoto = user.photoURL && user.photoURL.length <= 500 ? user.photoURL : '';

      const numericId = await allocateUniqueUserId(user.uid);
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), {
        uid: user.uid,
        numericId,
        name: safeName,
        state: 'Kerala',
        district: 'private',
        city: '',
        gender: '',
        profileCompleted: false,
        bio: '',
        avatarUrl: safePhoto,
        avatarPublicId: '',
        level: 1,
        xp: 0,
        postsCount: 0,
        followersCount: 0,
        followingCount: 0,
        isPrivate: false,
        whoCanMessage: 'everyone',
        hideOnlineStatus: false,
        hideContactInfo: false,
        isOnline: true,
        language: 'en',
        isBanned: false,
        banReason: '',
        strikes: 0,
        isMutedInGroup: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'userPrivate', user.uid), {
        uid: user.uid,
        email: (user.email || `${user.uid}@google.user`).toLowerCase().slice(0, 160),
        phone: '',
        district: '',
        city: '',
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, `users/${user.uid}`);
      }

      await refreshProfile();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const displayName = (name.trim() || firebaseUser.displayName || '').trim().slice(0, 80);
    const resolvedCity = (cityChoice === '__other__' ? customCity.trim() : cityChoice).slice(0, 80);
    if (displayName.length < 2) {
      setErrorMsg(t('auth.namePlaceholder'));
      return;
    }
    if (!gender || !district || !resolvedCity) {
      setErrorMsg(t('auth.completeProfileRequiredError'));
      return;
    }
    const safePhoto =
      firebaseUser.photoURL && firebaseUser.photoURL.length <= 500 ? firebaseUser.photoURL : '';
    setErrorMsg(null);
    setLoading(true);
    try {
      const numericId = await allocateUniqueUserId(firebaseUser.uid);
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', firebaseUser.uid), {
        uid: firebaseUser.uid,
        numericId,
        name: displayName,
        state: 'Kerala',
        district: 'private',
        city: '',
        gender,
        profileCompleted: true,
        bio: '',
        avatarUrl: safePhoto,
        avatarPublicId: '',
        level: 1,
        xp: 0,
        postsCount: 0,
        followersCount: 0,
        followingCount: 0,
        isPrivate: false,
        whoCanMessage: 'everyone',
        hideOnlineStatus: false,
        hideContactInfo: false,
        isOnline: true,
        language: 'en',
        isBanned: false,
        banReason: '',
        strikes: 0,
        isMutedInGroup: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'userPrivate', firebaseUser.uid), {
        uid: firebaseUser.uid,
        email: (firebaseUser.email || `${firebaseUser.uid}@user.local`).toLowerCase().slice(0, 160),
        phone: '',
        district,
        city: resolvedCity,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await refreshProfile();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // Banned User Gate
  if (bannedReason) {
    return (
      <div className="min-h-[100dvh] bg-[#F7F8F6] flex items-center justify-center p-3 sm:p-4 pb-safe">
        <div className="max-w-md w-full bg-white border border-[#E4E8E5] rounded-2xl p-5 sm:p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#111916]">{t('auth.bannedTitle')}</h1>
          <p className="text-sm text-[#5C6963] leading-relaxed">{t('auth.bannedMessage')}</p>
          <div className="p-3 rounded-xl bg-[#F7F8F6] text-xs text-[#36423D]">
            <span className="font-semibold">{t('auth.reasonLabel')}: </span>
            <span>{bannedReason}</span>
          </div>
        </div>
      </div>
    );
  }

  // Fallback Complete Profile Gate if an authenticated user doesn't have a Firestore profile doc yet
  if (firebaseUser && firebaseUser.emailVerified && !profile) {
    const citiesForDist = getCitiesForDistrict(district);
    return (
      <div className="min-h-[100dvh] bg-[#F7F8F6] flex items-center justify-center p-3 sm:p-4 pb-safe">
        <div className="max-w-md w-full bg-white border border-[#E4E8E5] rounded-2xl p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <img
              src={branding.logoUrl}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-[#E4E8E5] bg-white shrink-0"
            />
            <span className="text-base font-bold text-[#0B5D46]">{branding.siteName}</span>
          </div>
          <div className="flex items-center gap-3">
            {firebaseUser.photoURL && (
              <img
                src={firebaseUser.photoURL}
                alt={firebaseUser.displayName || 'Profile'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-[#E4E8E5] shrink-0"
              />
            )}
            <div>
              <h1 className="text-xl font-bold text-[#111916]">
                {t('auth.completeProfileTitle')}
              </h1>
              <p className="mt-0.5 text-xs text-[#5C6963]">{firebaseUser.email}</p>
            </div>
          </div>
          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <form onSubmit={handleCompleteProfile} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('auth.name')}
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name || firebaseUser.displayName || ''}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('auth.namePlaceholder')}
                className="w-full rounded-xl border border-[#D4DCD7] px-4 py-2.5 text-base sm:text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('profile.gender')}
              </label>
              <select
                required
                value={gender}
                onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other' | '')}
                className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-base sm:text-sm min-h-[44px]"
              >
                <option value="">{t('profile.selectGender')}</option>
                <option value="male">{t('profile.male')}</option>
                <option value="female">{t('profile.female')}</option>
                <option value="other">{t('profile.otherGender')}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('auth.district')}
              </label>
              <select
                required
                value={district}
                onChange={(e) => {
                  setDistrict(e.target.value);
                  setCityChoice('');
                  setCustomCity('');
                }}
                className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-base sm:text-sm min-h-[44px]"
              >
                {KERALA_DISTRICTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.en}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('profile.city')}
              </label>
              <select
                required
                value={cityChoice}
                onChange={(e) => setCityChoice(e.target.value)}
                className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-base sm:text-sm min-h-[44px]"
              >
                <option value="">{t('profile.selectCity')}</option>
                {citiesForDist.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.en}
                  </option>
                ))}
                <option value="__other__">{t('profile.otherCity')}</option>
              </select>
            </div>

            {cityChoice === '__other__' && (
              <div>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={customCity}
                  onChange={(e) => setCustomCity(e.target.value)}
                  placeholder={t('profile.enterCityPlaceholder')}
                  className="w-full rounded-xl border border-[#D4DCD7] px-4 py-2.5 text-base sm:text-sm min-h-[44px]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#0B5D46] text-white text-sm font-semibold hover:bg-[#094B38] disabled:opacity-50 min-h-[48px]"
            >
              {loading ? <CircleLoader size="sm" tone="light" /> : t('auth.saveAndContinue')}
            </button>
            <button
              type="button"
              onClick={logout}
              className="w-full py-2 text-xs text-[#5C6963] hover:text-[#111916]"
            >
              {t('nav.logout')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[#F7F8F6] flex flex-col pb-safe">
      {/* Compact Top Bar */}
      <header className="bg-white border-b border-[#E4E8E5] pt-safe">
        <div className="h-14 sm:h-16 px-3 sm:px-4 md:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <img
              src={branding.logoUrl}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border border-[#E4E8E5] bg-white shrink-0"
            />
            <span className="text-base sm:text-lg font-bold text-[#0B5D46] whitespace-nowrap truncate">
              {branding.siteName}
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      {/* Main Split Hero + Google Sign-In Card */}
      <div className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-6 md:py-10 grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-8 items-stretch">
        {/* Left: Kerala Community Cultural Visual */}
        <div className="relative rounded-2xl sm:rounded-3xl overflow-hidden min-h-[200px] sm:min-h-[260px] lg:min-h-[540px] border border-[#E4E8E5] bg-[#0B5D46]">
          <img
            src="/src/assets/images/hero_kerala_vista_1797313251321.jpg"
            alt={branding.siteName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-5 sm:p-6 md:p-8 text-white">
            <p className="text-xs font-medium tracking-wide text-[#F6C86E]">
              {branding.siteName}
            </p>
            <h1 className="mt-1.5 sm:mt-2 text-xl sm:text-2xl md:text-4xl font-bold leading-tight text-balance">
              {t('tagline')}
            </h1>
            <p className="mt-2 sm:mt-3 text-xs sm:text-sm text-white/85 max-w-md leading-relaxed">
              Job opportunities, community support, local events, and safe chats — a trusted network for the Keralam community.
            </p>
          </div>
        </div>

        {/* Right: Google Auth Card */}
        <div className="bg-white border border-[#E4E8E5] rounded-2xl sm:rounded-3xl p-5 sm:p-6 md:p-10 flex flex-col justify-center space-y-5 sm:space-y-6">
          <div>
            <div className="flex items-center gap-3 mb-3">
              <img
                src={branding.logoUrl}
                alt={branding.siteName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-2xl object-cover border border-[#E4E8E5] bg-white shrink-0"
              />
              <div>
                <p className="text-xs font-semibold text-[#0B5D46] tracking-wide">
                  {branding.siteName}
                </p>
                <h2 className="mt-0.5 text-2xl md:text-3xl font-bold text-[#111916]">
                  {t('auth.loginTitle')}
                </h2>
              </div>
            </div>
            <p className="mt-2 text-sm text-[#5C6963] leading-relaxed">
              {t('auth.signupSubtitle')}
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full py-3.5 px-5 rounded-xl border border-[#D4DCD7] bg-white hover:bg-[#F7F8F6] text-sm font-semibold text-[#111916] flex items-center justify-center gap-3 min-h-[52px] transition-colors disabled:opacity-50"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{loading ? <CircleLoader size="sm" /> : t('auth.continueWithGoogle')}</span>
          </button>

          {firebaseUser && !firebaseUser.emailVerified && (
            <button
              type="button"
              onClick={logout}
              className="w-full py-2 text-xs text-[#5C6963] hover:text-[#111916]"
            >
              {t('nav.logout')}
            </button>
          )}

          <p className="text-xs text-[#5C6963] leading-relaxed">
            {t('auth.agreeTerms')}{' '}
            <Link to="/privacy" className="text-[#0B5D46] underline font-medium">
              {t('nav.privacy')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
