import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { AlertCircle, Camera, CheckCircle2, Lock, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import {
  KERALA_DISTRICTS,
  KERALA_STATE,
  getCitiesForDistrict,
} from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { ScrollableSelect } from './ScrollableSelect';
import { CircleLoader } from './CircleLoader';
import { replaceProfileAvatar } from '../utils/cloudinary';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { UserProfile } from '../types';

export function isProfileComplete(profile: UserProfile | null | undefined): boolean {
  if (!profile) return false;
  return Boolean(profile.profileCompleted);
}

interface CompleteProfileFormProps {
  onCompleted?: () => void;
}

export const CompleteProfileForm: React.FC<CompleteProfileFormProps> = ({ onCompleted }) => {
  const { t } = useTranslation();
  const { firebaseUser, profile, refreshProfile } = useAuth();

  const initialHasSavedDetails = Boolean(profile?.profileCompleted);
  const initialDistrict =
    initialHasSavedDetails && profile?.district && profile.district !== 'private'
      ? profile.district
      : '';

  const [name, setName] = useState(profile?.name || firebaseUser?.displayName || '');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>(profile?.gender || '');
  const [district, setDistrict] = useState<string>(initialDistrict);

  const citiesForSelectedDistrict = useMemo(
    () => (district ? getCitiesForDistrict(district) : []),
    [district]
  );

  const initialCity = profile?.city || '';
  const matchesKnownCity = initialDistrict
    ? getCitiesForDistrict(initialDistrict).some((c) => c.id === initialCity)
    : false;

  const [cityChoice, setCityChoice] = useState<string>(
    initialCity ? (matchesKnownCity ? initialCity : '__other__') : ''
  );
  const [customCity, setCustomCity] = useState<string>(
    initialCity && !matchesKnownCity ? initialCity : ''
  );

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!profile || !firebaseUser) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setUploadingAvatar(true);
    try {
      const result = await replaceProfileAvatar({
        file,
        uid: firebaseUser.uid,
        previousPublicId: profile.avatarPublicId || '',
        previousUrl: profile.avatarUrl || '',
      });
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        avatarUrl: result.secure_url,
        avatarPublicId: result.public_id,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setErrorMsg(
        message === 'CLOUDINARY_NOT_CONFIGURED'
          ? t('profile.cloudinaryConfigHint')
          : t('common.errorGeneric')
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = name.trim().slice(0, 80);
    const resolvedCity = (
      cityChoice === '__other__' ? customCity.trim() : cityChoice
    ).slice(0, 80);

    if (trimmedName.length < 2) {
      setErrorMsg(t('auth.namePlaceholder'));
      return;
    }

    if (!gender || !district || !resolvedCity) {
      setErrorMsg(t('auth.completeProfileRequiredError'));
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        name: trimmedName,
        gender,
        district: 'private',
        city: '',
        profileCompleted: true,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'userPrivate', firebaseUser.uid),
        {
          uid: firebaseUser.uid,
          email: (firebaseUser.email || `${firebaseUser.uid}@user.local`).toLowerCase().slice(0, 160),
          district,
          city: resolvedCity,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await batch.commit();
      await refreshProfile();
      onCompleted?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      setErrorMsg(t('common.errorGeneric'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto w-full">
      <div className="bg-white border border-[#E4E8E5] rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="relative shrink-0">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border border-[#E4E8E5]"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-[#0B5D46]/10 text-[#0B5D46] flex items-center justify-center text-lg font-bold">
                {(profile.name || 'B').charAt(0).toUpperCase()}
              </div>
            )}
            {uploadingAvatar && (
              <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
                <CircleLoader size="xs" tone="light" />
              </div>
            )}
            <label
              aria-label={t('profile.changePhoto')}
              title={t('profile.changePhoto')}
              className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#0B5D46] text-white border-2 border-white flex items-center justify-center cursor-pointer hover:bg-[#094B38]"
            >
              <Camera className="w-3 h-3" />
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                disabled={uploadingAvatar}
                className="hidden"
              />
            </label>
          </div>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D46] mb-0.5">
              <UserCheck className="w-3.5 h-3.5" />
              <span>ID: {profile.numericId}</span>
            </div>
            <h1 className="text-xl font-bold text-[#111916] leading-snug">
              {t('auth.completeProfileTitle')}
            </h1>
          </div>
        </div>

        <p className="text-sm text-[#5C6963] leading-relaxed">
          {t('auth.completeProfileSubtitle')}
        </p>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#111916] mb-1.5">
              {t('auth.name')}
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('auth.namePlaceholder')}
              className="w-full rounded-xl border border-[#D4DCD7] px-4 py-2.5 text-base sm:text-sm focus:outline-none focus:border-[#0B5D46] min-h-[44px]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#111916] mb-1.5">
              {t('profile.gender')} <span className="text-[#B91C1C]">*</span>
            </label>
            <select
              required
              value={gender}
              onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other' | '')}
              className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#111916] focus:outline-none focus:border-[#0B5D46] min-h-[44px]"
            >
              <option value="">{t('profile.selectGender')}</option>
              <option value="male">{t('profile.male')}</option>
              <option value="female">{t('profile.female')}</option>
              <option value="other">{t('profile.otherGender')}</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('auth.state')}
              </label>
              <div className="relative">
                <select
                  disabled
                  value={KERALA_STATE.id}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-[#F7F8F6] px-4 py-2.5 text-sm text-[#5C6963] min-h-[44px] cursor-not-allowed appearance-none"
                >
                  <option value={KERALA_STATE.id}>
                    {KERALA_STATE.en}
                  </option>
                </select>
                <Lock className="w-3.5 h-3.5 text-[#5C6963] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <p className="mt-1 text-[11px] text-[#5C6963]">{t('auth.stateLockedNote')}</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('auth.district')} <span className="text-[#B91C1C]">*</span>
              </label>
              <ScrollableSelect
                ariaLabel={t('auth.district')}
                placeholder={t('auth.selectDistrict')}
                value={district}
                onChange={(nextDistrict) => {
                  setDistrict(nextDistrict);
                  setCityChoice('');
                  setCustomCity('');
                }}
                options={KERALA_DISTRICTS.map((d) => ({
                  value: d.id,
                  label: d.en,
                }))}
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#111916] mb-1.5">
              {t('profile.city')} <span className="text-[#B91C1C]">*</span>
            </label>
            <ScrollableSelect
              ariaLabel={t('profile.city')}
              placeholder={t('profile.selectCity')}
              disabled={!district}
              value={cityChoice}
              onChange={(nextCity) => setCityChoice(nextCity)}
              options={[
                ...citiesForSelectedDistrict.map((c) => ({
                  value: c.id,
                  label: c.en,
                })),
                ...(district ? [{ value: '__other__', label: t('profile.otherCity') }] : []),
              ]}
            />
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
                className="w-full rounded-xl border border-[#D4DCD7] px-4 py-2.5 text-base sm:text-sm focus:outline-none focus:border-[#0B5D46] min-h-[44px]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-[#0B5D46] text-white text-sm font-semibold hover:bg-[#094B38] disabled:opacity-50 min-h-[48px] flex items-center justify-center gap-2 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? <CircleLoader size="sm" tone="light" /> : t('auth.saveAndContinue')}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
