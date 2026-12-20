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
import {
  MIN_SITE_AGE,
  calculateAgeFromDob,
  getMaxDobFor18Plus,
  getMinDob,
} from '../utils/age';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { CircleLoader } from '../components/CircleLoader';

export const AuthPage: React.FC = () => {
  const { t } = useTranslation();
  const { firebaseUser, profile, bannedReason, branding, refreshProfile, logout } = useAuth();

  const [name, setName] = useState('');
  const [district, setDistrict] = useState(KERALA_DISTRICTS[6].id);
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>('');
  const [dob, setDob] = useState('');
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
    if (!gender || !dob || !district || !resolvedCity) {
      setErrorMsg('Please select your gender, date of birth, district, and city.');
      return;
    }
    const computedAge = calculateAgeFromDob(dob);
    if (computedAge === null) {
      setErrorMsg('Please enter a valid date of birth.');
      return;
    }
    if (computedAge < MIN_SITE_AGE) {
      setErrorMsg('Only users aged 18 and above are allowed to use this site.');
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
        age: computedAge,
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
        dob: dob.trim(),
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
      <div className="min-h-[100dvh] bg-[#FAF8F2] flex items-center justify-center p-4 pb-safe">
        <div className="max-w-md w-full bg-white border border-[#E8E3D5] rounded-3xl p-6 sm:p-7 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#18221E]">{t('auth.bannedTitle')}</h1>
          <p className="text-sm text-[#5E6B65] leading-relaxed">{t('auth.bannedMessage')}</p>
          <div className="p-3.5 rounded-2xl bg-[#FAF8F2] border border-[#E8E3D5] text-xs text-[#394640]">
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
      <div className="min-h-[100dvh] bg-[#FAF8F2] flex items-center justify-center p-4 pb-safe">
        <div className="max-w-md w-full bg-white border border-[#E8E3D5] rounded-3xl overflow-hidden shadow-sm">
          <div className="h-2 bg-gradient-to-r from-[#0B5345] via-[#D4AF37] to-[#0B5345]" />
          <div className="p-5 sm:p-7 space-y-5">
            <div className="flex items-center gap-2.5">
              <img
                src={branding.logoUrl}
                alt={branding.siteName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full aspect-square object-cover ring-2 ring-[#D4AF37]/50 bg-[#085541] shrink-0"
              />
              <span className="text-base font-extrabold text-[#0B5345]">{branding.siteName}</span>
            </div>
            <div className="flex items-center gap-3">
              {firebaseUser.photoURL && (
                <img
                  src={firebaseUser.photoURL}
                  alt={firebaseUser.displayName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover ring-2 ring-[#E8E3D5] shrink-0"
                />
              )}
              <div>
                <h1 className="text-xl font-bold text-[#18221E]">
                  {t('auth.completeProfileTitle')}
                </h1>
                <p className="mt-0.5 text-xs text-[#5E6B65]">{firebaseUser.email}</p>
              </div>
            </div>
            {errorMsg && (
              <div className="p-3 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            <form onSubmit={handleCompleteProfile} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[#18221E] mb-1.5">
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
                  className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-4 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#18221E] mb-1.5">
                  {t('profile.gender')} <span className="text-[#B91C1C]">*</span>
                </label>
                <select
                  required
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other' | '')}
                  className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
                >
                  <option value="">{t('profile.selectGender')}</option>
                  <option value="male">{t('profile.male')}</option>
                  <option value="female">{t('profile.female')}</option>
                  <option value="other">{t('profile.otherGender')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#18221E] mb-1.5">
                  Date of Birth <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="date"
                  required
                  min={getMinDob()}
                  max={getMaxDobFor18Plus()}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
                />
                {dob && (() => {
                  const calculated = calculateAgeFromDob(dob);
                  if (calculated === null) return null;
                  return calculated < MIN_SITE_AGE ? (
                    <p className="mt-1 text-[11px] font-semibold text-[#B91C1C]">
                      Only users aged 18+ are permitted on this site.
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-[#0B5345] font-medium">
                      Age: {calculated} years (18+ verified)
                    </p>
                  );
                })()}
              </div>

              <div>
                <label className="block text-sm font-medium text-[#18221E] mb-1.5">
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
                  className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
                >
                  {KERALA_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.en}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#18221E] mb-1.5">
                  {t('profile.city')}
                </label>
                <select
                  required
                  value={cityChoice}
                  onChange={(e) => setCityChoice(e.target.value)}
                  className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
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
                    className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-4 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-full bg-[#0B5345] text-white text-sm font-semibold hover:bg-[#083F35] disabled:opacity-50 min-h-[48px] transition-colors shadow-sm"
              >
                {loading ? <CircleLoader size="sm" tone="light" /> : t('auth.saveAndContinue')}
              </button>
              <button
                type="button"
                onClick={logout}
                className="w-full py-2 text-xs text-[#5E6B65] hover:text-[#18221E]"
              >
                {t('nav.logout')}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-gradient-to-b from-[#0E5E4E] via-[#0B5345] to-[#083D32] text-white flex flex-col justify-between pt-safe pb-safe pl-safe pr-safe relative">
      {/* Subtle decorative warm-gold glow accent */}
      <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[min(92vw,560px)] aspect-square rounded-full bg-[#D4AF37]/10 blur-3xl" />

      {/* Top right install button */}
      <div className="relative z-10 w-full px-4 sm:px-6 lg:px-8 pt-4 flex items-center justify-end min-h-[48px]">
        <PWAInstallButton compact />
      </div>

      {/* Centered Kerala emerald & gold login stage (matches reference Login mockup) */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-5 py-6 sm:py-10">
        <div className="w-full max-w-md flex flex-col items-center text-center">
          {/* Warm gold circular emblem holding dynamic app logo */}
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#F2B632] p-1 shadow-2xl shadow-black/25 ring-4 ring-[#F2B632]/25 flex items-center justify-center overflow-hidden">
            <img
              src={branding.logoUrl}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full aspect-square object-cover bg-[#085541]"
            />
          </div>

          <h1 className="mt-6 sm:mt-7 fluid-hero-title font-extrabold tracking-tight text-white">
            {branding.siteName}
          </h1>

          <p className="mt-3 text-lg sm:text-xl font-semibold text-white/95">
            മലയാളികളുടെ സ്വന്തം ഇടം
          </p>

          <p className="mt-3.5 text-sm sm:text-base text-white/80 max-w-sm leading-relaxed">
            {t('tagline')}
          </p>

          {errorMsg && (
            <div className="mt-6 w-full p-3.5 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-start gap-2.5 text-left shadow-lg">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="mt-9 w-full py-3.5 px-6 rounded-full bg-white hover:bg-[#FAF8F2] text-[15px] font-bold text-[#18221E] flex items-center justify-center gap-3 min-h-[54px] shadow-xl shadow-black/20 active:scale-[0.99] transition-all disabled:opacity-60"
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
              className="mt-4 py-2 text-xs text-white/80 hover:text-white underline"
            >
              {t('nav.logout')}
            </button>
          )}

          <p className="mt-5 text-xs text-white/75 leading-relaxed max-w-xs">
            {t('auth.agreeTerms')}{' '}
            <Link to="/privacy" className="text-[#F2B632] underline font-semibold hover:text-white">
              {t('nav.privacy')}
            </Link>
          </p>
        </div>
      </main>

      <div className="relative z-10 h-6" />
    </div>
  );
};
