import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Bell, LogOut, ShieldCheck, SlidersHorizontal, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { NotificationItem, UserProfile } from '../types';

export const SettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const { firebaseUser, profile, logout } = useAuth();
  const findPeopleRef = useRef<HTMLElement | null>(null);
  const [highlightFindPeople, setHighlightFindPeople] = useState(false);

  const [blockedUsers, setBlockedUsers] = useState<{ blockId: string; user: UserProfile | null; uid: string }[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Find People discovery preferences (used by Chats FAB Search)
  const [discoverGender, setDiscoverGender] = useState<'all' | 'male' | 'female' | 'other'>('all');
  const [discoverMinAge, setDiscoverMinAge] = useState<string>('18');
  const [discoverMaxAge, setDiscoverMaxAge] = useState<string>('120');
  const [savingDiscover, setSavingDiscover] = useState(false);
  const [discoverStatus, setDiscoverStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const hasProfile = Boolean(profile);

  useEffect(() => {
    if (!hasProfile || location.hash !== '#find-people') return;
    const el = findPeopleRef.current;
    if (!el) return;
    const scrollTimer = window.setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightFindPeople(true);
    }, 60);
    const clearTimer = window.setTimeout(() => setHighlightFindPeople(false), 2200);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [hasProfile, location.hash]);

  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;

    getDocs(query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(50)))
      .then(async (snap) => {
        const rows = await Promise.all(
          snap.docs.map(async (d) => {
            const targetUid = String(d.data().blockedId);
            const uSnap = await getDoc(doc(db, 'users', targetUid));
            return {
              blockId: d.id,
              uid: targetUid,
              user: uSnap.exists() ? (uSnap.data() as UserProfile) : null,
            };
          })
        );
        setBlockedUsers(rows);
      })
      .catch(() => {});

    getDocs(
      query(
        collection(db, 'users', uid, 'notifications'),
        orderBy('createdAt', 'desc'),
        limit(20)
      )
    )
      .then((snap) => {
        setNotifications(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
        );
      })
      .catch(() => {});
    getDoc(doc(db, 'userPrivate', uid))
      .then((snap) => {
        if (!snap.exists()) return;
        const priv = snap.data();
        if (
          priv.discoverGender === 'all' ||
          priv.discoverGender === 'male' ||
          priv.discoverGender === 'female' ||
          priv.discoverGender === 'other'
        ) {
          setDiscoverGender(priv.discoverGender);
        }
        if (typeof priv.discoverMinAge === 'number') {
          setDiscoverMinAge(String(priv.discoverMinAge));
        }
        if (typeof priv.discoverMaxAge === 'number') {
          setDiscoverMaxAge(String(priv.discoverMaxAge));
        }
      })
      .catch(() => {});
  }, [firebaseUser]);

  const handleSaveDiscoverPrefs = async () => {
    if (!firebaseUser) return;
    setDiscoverStatus(null);
    const minVal = discoverMinAge.trim() ? Number(discoverMinAge.trim()) : 18;
    const maxVal = discoverMaxAge.trim() ? Number(discoverMaxAge.trim()) : 120;
    if (!Number.isInteger(minVal) || minVal < 18 || minVal > 120) {
      setDiscoverStatus({ type: 'error', text: 'Minimum age must be between 18 and 120.' });
      return;
    }
    if (!Number.isInteger(maxVal) || maxVal < 18 || maxVal > 120) {
      setDiscoverStatus({ type: 'error', text: 'Maximum age must be between 18 and 120.' });
      return;
    }
    if (minVal > maxVal) {
      setDiscoverStatus({ type: 'error', text: 'Minimum age cannot be greater than maximum age.' });
      return;
    }

    setSavingDiscover(true);
    try {
      await setDoc(
        doc(db, 'userPrivate', firebaseUser.uid),
        {
          uid: firebaseUser.uid,
          email: (firebaseUser.email || `${firebaseUser.uid}@user.local`).toLowerCase().slice(0, 160),
          discoverGender,
          discoverMinAge: minVal,
          discoverMaxAge: maxVal,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setDiscoverMinAge(String(minVal));
      setDiscoverMaxAge(String(maxVal));
      setDiscoverStatus({ type: 'success', text: 'Discovery preferences saved.' });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `userPrivate/${firebaseUser.uid}`);
      setDiscoverStatus({ type: 'error', text: t('common.errorGeneric') });
    } finally {
      setSavingDiscover(false);
    }
  };

  const updatePrivacyField = async (patch: Partial<UserProfile>) => {
    if (!firebaseUser) return;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  };

  const handleUnblock = async (blockId: string) => {
    try {
      await deleteDoc(doc(db, 'blocks', blockId));
      setBlockedUsers((prev) => prev.filter((b) => b.blockId !== blockId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `blocks/${blockId}`);
    }
  };

  const markRead = async (notifId: string) => {
    if (!firebaseUser) return;
    await updateDoc(doc(db, 'users', firebaseUser.uid, 'notifications', notifId), {
      read: true,
    });
    setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, read: true } : n)));
  };

  if (!profile) return null;

  return (
    <div className="w-full max-w-4xl mx-auto min-w-0 space-y-5">
      <h1 className="fluid-page-title font-extrabold tracking-tight text-[#18221E]">{t('settings.title')}</h1>

      {/* Privacy Settings */}
      <section className="bg-white border border-[#E8E3D5] rounded-3xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18221E]">
          <ShieldCheck className="w-4 h-4 text-[#0B5345]" />
          <span>{t('settings.privacySection')}</span>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#5E6B65] mb-1.5">
              {t('settings.accountVisibility')}
            </label>
            <select
              value={profile.isPrivate ? 'private' : 'public'}
              onChange={(e) => updatePrivacyField({ isPrivate: e.target.value === 'private' })}
              className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#18221E] min-h-[44px] focus:outline-none focus:bg-white focus:border-[#0B5345] transition-colors"
            >
              <option value="public">{t('settings.publicAccount')}</option>
              <option value="private">{t('settings.privateAccount')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E6B65] mb-1.5">
              {t('settings.whoCanMessage')}
            </label>
            <select
              value={profile.whoCanMessage}
              onChange={(e) =>
                updatePrivacyField({ whoCanMessage: e.target.value as 'everyone' | 'nobody' })
              }
              className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#18221E] min-h-[44px] focus:outline-none focus:bg-white focus:border-[#0B5345] transition-colors"
            >
              <option value="everyone">{t('settings.everyone')}</option>
              <option value="nobody">{t('settings.nobody')}</option>
            </select>
          </div>

          <label className="flex items-center justify-between py-2 cursor-pointer">
            <span className="text-sm text-[#18221E]">{t('settings.hideOnlineStatus')}</span>
            <input
              type="checkbox"
              checked={profile.hideOnlineStatus}
              onChange={(e) => updatePrivacyField({ hideOnlineStatus: e.target.checked })}
              className="w-5 h-5 accent-[#0B5345]"
            />
          </label>

          <label className="flex items-center justify-between py-2 cursor-pointer">
            <span className="text-sm text-[#18221E]">{t('settings.hideContactInfo')}</span>
            <input
              type="checkbox"
              checked={profile.hideContactInfo}
              onChange={(e) => updatePrivacyField({ hideContactInfo: e.target.checked })}
              className="w-5 h-5 accent-[#0B5345]"
            />
          </label>
        </div>
      </section>

      {/* Find People Preferences (Age Limit & Gender for Chats Search FAB) */}
      <section
        id="find-people"
        ref={findPeopleRef}
        className={`scroll-mt-20 bg-white border rounded-3xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-4 transition-all duration-300 ${
          highlightFindPeople
            ? 'border-[#0B5345] ring-2 ring-[#0B5345]/25'
            : 'border-[#E8E3D5]'
        }`}
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18221E]">
            <SlidersHorizontal className="w-4 h-4 text-[#0B5345]" />
            <span>Find People Preferences</span>
          </div>
          <p className="text-xs text-[#5E6B65]">
            Used by the Search button inside Chats to find new online users.
          </p>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5E6B65]">
              {t('profile.gender')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'male', label: t('profile.male') },
                  { id: 'female', label: t('profile.female') },
                  { id: 'other', label: t('profile.otherGender') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setDiscoverGender(opt.id);
                    setDiscoverStatus(null);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold min-h-[34px] transition-all ${
                    discoverGender === opt.id
                      ? 'bg-[#0B5345] text-white shadow-sm'
                      : 'bg-[#FAF8F2] border border-[#E8E3D5] text-[#18221E] hover:bg-[#EFECE2]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#5E6B65]">
              Age Limit (18+)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { label: 'Any (18+)', min: '18', max: '120' },
                  { label: '18–25', min: '18', max: '25' },
                  { label: '26–35', min: '26', max: '35' },
                  { label: '36+', min: '36', max: '120' },
                ] as const
              ).map((preset) => {
                const isActive =
                  discoverMinAge === preset.min && discoverMaxAge === preset.max;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setDiscoverMinAge(preset.min);
                      setDiscoverMaxAge(preset.max);
                      setDiscoverStatus(null);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold min-h-[32px] transition-all ${
                      isActive
                        ? 'bg-[#0B5345] text-white shadow-sm'
                        : 'bg-[#FAF8F2] border border-[#E8E3D5] text-[#18221E] hover:bg-[#EFECE2]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <div>
                <label className="block text-[11px] font-medium text-[#5E6B65] mb-1">
                  Min Age
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={18}
                  max={120}
                  value={discoverMinAge}
                  onChange={(e) => {
                    setDiscoverMinAge(e.target.value);
                    setDiscoverStatus(null);
                  }}
                  className="w-full h-10 px-3 rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] text-sm text-[#18221E] focus:outline-none focus:bg-white focus:border-[#0B5345]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E6B65] mb-1">
                  Max Age
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={18}
                  max={120}
                  value={discoverMaxAge}
                  onChange={(e) => {
                    setDiscoverMaxAge(e.target.value);
                    setDiscoverStatus(null);
                  }}
                  className="w-full h-10 px-3 rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] text-sm text-[#18221E] focus:outline-none focus:bg-white focus:border-[#0B5345]"
                />
              </div>
            </div>
          </div>

          {discoverStatus && (
            <p
              className={`text-xs font-medium px-3 py-2 rounded-xl ${
                discoverStatus.type === 'success'
                  ? 'bg-[#ECFDF5] text-[#0B5345]'
                  : 'bg-[#FEF2F2] text-[#B91C1C]'
              }`}
            >
              {discoverStatus.text}
            </p>
          )}

          <button
            type="button"
            disabled={savingDiscover}
            onClick={() => void handleSaveDiscoverPrefs()}
            className="px-5 py-2 rounded-full bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] disabled:opacity-50 min-h-[38px] transition-colors"
          >
            {savingDiscover ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </section>

      {/* Blocked Users */}
      <section className="bg-white border border-[#E8E3D5] rounded-3xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18221E]">
          <UserX className="w-4 h-4 text-[#B91C1C]" />
          <span>{t('settings.blockedUsers')}</span>
        </div>
        {blockedUsers.length === 0 ? (
          <p className="text-xs text-[#5E6B65]">{t('settings.noBlockedUsers')}</p>
        ) : (
          <div className="divide-y divide-[#EFECE2]">
            {blockedUsers.map((item) => (
              <div key={item.blockId} className="py-2.5 flex items-center justify-between">
                <span className="text-sm text-[#18221E]">
                  {item.user ? `${item.user.name} (ID: ${item.user.numericId})` : item.uid}
                </span>
                <button
                  type="button"
                  onClick={() => handleUnblock(item.blockId)}
                  className="px-3.5 py-1.5 rounded-full border border-[#E8E3D5] text-xs font-semibold text-[#18221E] hover:bg-[#EFECE2] transition-colors"
                >
                  {t('profile.unblockUser')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notifications */}
      <section className="bg-white border border-[#E8E3D5] rounded-3xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18221E]">
          <Bell className="w-4 h-4 text-[#0B5345]" />
          <span>{t('settings.notifications')}</span>
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#5E6B65]">{t('settings.noNotifications')}</p>
        ) : (
          <div className="divide-y divide-[#EFECE2]">
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => !n.read && markRead(n.id)}
                className={`py-2.5 cursor-pointer ${n.read ? 'opacity-65' : ''}`}
              >
                <p className="text-xs font-semibold text-[#18221E]">{n.title}</p>
                <p className="text-xs text-[#5E6B65] mt-0.5">{n.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* PWA Install, Quick Links, Logout */}
      <div className="bg-white border border-[#E8E3D5] rounded-3xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/daily-tasks" className="text-sm font-medium text-[#0B5345] hover:underline">
              {t('dailyTasks.title')}
            </Link>
            <Link to="/saved" className="text-sm font-medium text-[#0B5345] hover:underline">
              {t('nav.saved')}
            </Link>
            <Link to="/privacy" className="text-sm font-medium text-[#0B5345] hover:underline">
              {t('settings.privacyPolicyLink')}
            </Link>
          </div>
          <PWAInstallButton />
        </div>

        <button
          type="button"
          onClick={logout}
          className="w-full py-3 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px] hover:bg-[#FEE2E2] transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{t('nav.logout')}</span>
        </button>
      </div>
    </div>
  );
};
