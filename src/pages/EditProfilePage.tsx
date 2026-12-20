import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { ArrowLeft, Camera, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import {
  KERALA_DISTRICTS,
  getCitiesForDistrict,
} from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { ScrollableSelect } from '../components/ScrollableSelect';
import { CircleLoader } from '../components/CircleLoader';
import {
  deleteAvatarFromCloudinary,
  extractCloudinaryPublicIdFromUrl,
  replaceProfileAvatar,
} from '../utils/cloudinary';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import {
  MIN_SITE_AGE,
  calculateAgeFromDob,
  getMaxDobFor18Plus,
  getMinDob,
} from '../utils/age';

export const EditProfilePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { firebaseUser, profile, refreshProfile, switchLanguage } = useAuth();

  const initialDistrict =
    profile?.district && profile.district !== 'private' ? profile.district : 'ernakulam';
  const initialCity = profile?.city || '';
  const knownCityMatch = getCitiesForDistrict(initialDistrict).some((c) => c.id === initialCity);

  const [name, setName] = useState(profile?.name || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>(profile?.gender || '');
  const [dob, setDob] = useState<string>('');
  const [district, setDistrict] = useState(initialDistrict);
  const [cityChoice, setCityChoice] = useState(
    initialCity ? (knownCityMatch ? initialCity : '__other__') : ''
  );
  const [customCity, setCustomCity] = useState(
    initialCity && !knownCityMatch ? initialCity : ''
  );
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '');
  const [avatarPublicId, setAvatarPublicId] = useState(profile?.avatarPublicId || '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [compressedLabel, setCompressedLabel] = useState<string | null>(null);
  const [photoStatusMsg, setPhotoStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    getDoc(doc(db, 'userPrivate', firebaseUser.uid))
      .then((snap) => {
        if (snap.exists()) {
          const priv = snap.data();
          setPhone(String(priv.phone || ''));
          if (typeof priv.dob === 'string' && priv.dob) {
            setDob(priv.dob);
          }
          if (priv.district) {
            const d = String(priv.district);
            setDistrict(d);
            const c = String(priv.city || '');
            if (c) {
              const known = getCitiesForDistrict(d).some((item) => item.id === c);
              setCityChoice(known ? c : '__other__');
              setCustomCity(known ? '' : c);
            }
          }
        }
      })
      .catch(() => {});
  }, [firebaseUser]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;
    setErrorMsg(null);
    setPhotoStatusMsg(null);
    setUploadingAvatar(true);
    try {
      const previousPublicId = avatarPublicId || profile?.avatarPublicId || '';
      const previousUrl = avatarUrl || profile?.avatarUrl || '';
      const result = await replaceProfileAvatar({
        file,
        uid: firebaseUser.uid,
        previousPublicId,
        previousUrl,
      });

      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        avatarUrl: result.secure_url,
        avatarPublicId: result.public_id,
        updatedAt: serverTimestamp(),
      });

      setAvatarUrl(result.secure_url);
      setAvatarPublicId(result.public_id);
      setCompressedLabel(`${result.sizeKB} KB`);

      if ((previousPublicId || previousUrl.includes('res.cloudinary.com/')) && !result.oldDeleted) {
        setPhotoStatusMsg(t('profile.oldPhotoDeleteFailed'));
      } else {
        setPhotoStatusMsg(`${t('profile.photoUpdated')} (${result.sizeKB} KB)`);
      }

      await refreshProfile();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message === 'CLOUDINARY_NOT_CONFIGURED') {
        setErrorMsg(t('profile.cloudinaryConfigHint'));
      } else {
        setErrorMsg(t('common.errorGeneric'));
      }
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!firebaseUser || (!avatarUrl && !avatarPublicId)) return;
    setErrorMsg(null);
    setPhotoStatusMsg(null);
    setUploadingAvatar(true);
    try {
      const previousPublicId =
        avatarPublicId ||
        profile?.avatarPublicId ||
        extractCloudinaryPublicIdFromUrl(avatarUrl || profile?.avatarUrl);
      if (previousPublicId) {
        await deleteAvatarFromCloudinary(previousPublicId);
      }

      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        avatarUrl: '',
        avatarPublicId: '',
        updatedAt: serverTimestamp(),
      });

      setAvatarUrl('');
      setAvatarPublicId('');
      setCompressedLabel(null);
      setPhotoStatusMsg(t('profile.photoRemoved'));
      await refreshProfile();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      setErrorMsg(t('common.errorGeneric'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const resolvedCity = (
      cityChoice === '__other__' ? customCity.trim() : cityChoice
    ).slice(0, 80);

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

    setSaving(true);
    setErrorMsg(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        name: name.trim(),
        bio: bio.trim(),
        gender,
        age: computedAge,
        district: 'private',
        city: '',
        profileCompleted: true,
        avatarUrl,
        avatarPublicId,
        language: 'en',
        updatedAt: serverTimestamp(),
      });

      batch.set(
        doc(db, 'userPrivate', firebaseUser.uid),
        {
          uid: firebaseUser.uid,
          email: (firebaseUser.email || `${firebaseUser.uid}@user.local`).toLowerCase().slice(0, 160),
          phone: phone.trim(),
          district,
          city: resolvedCity,
          dob: dob.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();
      await switchLanguage('en');
      await refreshProfile();
      navigate('/profile');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto min-w-0">
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E8E3D5] bg-white"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold text-[#18221E]">{t('profile.editProfile')}</h1>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E8E3D5] rounded-2xl p-5 md:p-6 space-y-5"
      >
        {errorMsg && <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] p-3 rounded-xl">{errorMsg}</p>}
        {photoStatusMsg && !errorMsg && (
          <p className="text-xs text-[#0B5345] bg-[#ECFDF5] p-3 rounded-xl">{photoStatusMsg}</p>
        )}

        {/* Avatar */}
        <div className="flex flex-wrap items-center gap-4">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover border border-[#E8E3D5] shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-[#0B5345]/10 text-[#0B5345] flex items-center justify-center text-xl font-bold shrink-0">
              {name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E8E3D5] text-xs font-medium cursor-pointer hover:bg-[#FAF8F2] min-h-[40px]">
                {uploadingAvatar ? (
                  <CircleLoader size="xs" />
                ) : (
                  <Camera className="w-4 h-4 text-[#0B5345]" />
                )}
                <span>{t('profile.changePhoto')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  disabled={uploadingAvatar}
                  className="hidden"
                />
              </label>

              {(avatarUrl || avatarPublicId) && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  disabled={uploadingAvatar}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FECACA] text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50 min-h-[40px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('profile.removePhoto')}</span>
                </button>
              )}
            </div>
            {compressedLabel && (
              <p className="text-[11px] font-mono-tabular text-[#0B5345]">
                {compressedLabel} (≤ 90 KB)
              </p>
            )}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#18221E] mb-1.5">{t('auth.name')}</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-[#E8E3D5] px-4 py-2.5 text-base sm:text-sm min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-[#18221E] mb-1.5">{t('profile.bio')}</label>
          <textarea
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={t('profile.bioPlaceholder')}
            className="w-full rounded-xl border border-[#E8E3D5] px-4 py-2.5 text-base sm:text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-[#18221E] mb-1.5">
              {t('profile.gender')} <span className="text-[#B91C1C]">*</span>
            </label>
            <select
              required
              value={gender}
              onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other' | '')}
              className="w-full rounded-xl border border-[#E8E3D5] bg-white px-3.5 py-2.5 text-base sm:text-sm min-h-[44px]"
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
              className="w-full rounded-xl border border-[#E8E3D5] bg-white px-3.5 py-2.5 text-base sm:text-sm min-h-[44px]"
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-[#18221E] mb-1.5">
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

          <div>
            <label className="block text-sm font-medium text-[#18221E] mb-1.5">
              {t('profile.city')} <span className="text-[#B91C1C]">*</span>
            </label>
            <ScrollableSelect
              ariaLabel={t('profile.city')}
              placeholder={t('profile.selectCity')}
              value={cityChoice}
              onChange={(nextCity) => setCityChoice(nextCity)}
              options={[
                ...getCitiesForDistrict(district).map((c) => ({
                  value: c.id,
                  label: c.en,
                })),
                { value: '__other__', label: t('profile.otherCity') },
              ]}
            />
          </div>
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
              className="w-full rounded-xl border border-[#E8E3D5] px-4 py-2.5 text-base sm:text-sm min-h-[44px]"
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-[#18221E] mb-1.5">
            {t('profile.phone')} ({t('common.optional')})
          </label>
          <input
            type="tel"
            maxLength={30}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-xl border border-[#E8E3D5] px-4 py-2.5 text-base sm:text-sm min-h-[44px]"
          />
        </div>

        <button
          type="submit"
          disabled={saving || uploadingAvatar}
          className="w-full py-3 rounded-xl bg-[#0B5345] text-white text-sm font-semibold hover:bg-[#083F35] disabled:opacity-50 min-h-[48px]"
        >
          {saving ? <CircleLoader size="sm" tone="light" /> : t('common.save')}
        </button>
      </form>
    </div>
  );
};
