import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
  updateDoc,
  where,
} from 'firebase/firestore';
import { Bell, LogOut, ShieldCheck, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { NotificationItem, UserProfile } from '../types';

export const SettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const { firebaseUser, profile, logout } = useAuth();

  const [blockedUsers, setBlockedUsers] = useState<{ blockId: string; user: UserProfile | null; uid: string }[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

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
  }, [firebaseUser]);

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
    <div className="max-w-2xl mx-auto space-y-5">
      <h1 className="text-xl font-bold text-[#111916]">{t('settings.title')}</h1>

      {/* Privacy Settings */}
      <section className="bg-white border border-[#E4E8E5] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111916]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D46]" />
          <span>{t('settings.privacySection')}</span>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#5C6963] mb-1.5">
              {t('settings.accountVisibility')}
            </label>
            <select
              value={profile.isPrivate ? 'private' : 'public'}
              onChange={(e) => updatePrivacyField({ isPrivate: e.target.value === 'private' })}
              className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="public">{t('settings.publicAccount')}</option>
              <option value="private">{t('settings.privateAccount')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C6963] mb-1.5">
              {t('settings.whoCanMessage')}
            </label>
            <select
              value={profile.whoCanMessage}
              onChange={(e) =>
                updatePrivacyField({ whoCanMessage: e.target.value as 'everyone' | 'nobody' })
              }
              className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="everyone">{t('settings.everyone')}</option>
              <option value="nobody">{t('settings.nobody')}</option>
            </select>
          </div>

          <label className="flex items-center justify-between py-2 cursor-pointer">
            <span className="text-sm text-[#111916]">{t('settings.hideOnlineStatus')}</span>
            <input
              type="checkbox"
              checked={profile.hideOnlineStatus}
              onChange={(e) => updatePrivacyField({ hideOnlineStatus: e.target.checked })}
              className="w-5 h-5 accent-[#0B5D46]"
            />
          </label>

          <label className="flex items-center justify-between py-2 cursor-pointer">
            <span className="text-sm text-[#111916]">{t('settings.hideContactInfo')}</span>
            <input
              type="checkbox"
              checked={profile.hideContactInfo}
              onChange={(e) => updatePrivacyField({ hideContactInfo: e.target.checked })}
              className="w-5 h-5 accent-[#0B5D46]"
            />
          </label>
        </div>
      </section>

      {/* Blocked Users */}
      <section className="bg-white border border-[#E4E8E5] rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111916]">
          <UserX className="w-4 h-4 text-[#B91C1C]" />
          <span>{t('settings.blockedUsers')}</span>
        </div>
        {blockedUsers.length === 0 ? (
          <p className="text-xs text-[#5C6963]">{t('settings.noBlockedUsers')}</p>
        ) : (
          <div className="divide-y divide-[#F1F4F2]">
            {blockedUsers.map((item) => (
              <div key={item.blockId} className="py-2.5 flex items-center justify-between">
                <span className="text-sm text-[#111916]">
                  {item.user ? `${item.user.name} (ID: ${item.user.numericId})` : item.uid}
                </span>
                <button
                  type="button"
                  onClick={() => handleUnblock(item.blockId)}
                  className="px-3 py-1.5 rounded-lg border border-[#D4DCD7] text-xs font-medium text-[#111916] hover:bg-[#F7F8F6]"
                >
                  {t('profile.unblockUser')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notifications */}
      <section className="bg-white border border-[#E4E8E5] rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111916]">
          <Bell className="w-4 h-4 text-[#0B5D46]" />
          <span>{t('settings.notifications')}</span>
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#5C6963]">{t('settings.noNotifications')}</p>
        ) : (
          <div className="divide-y divide-[#F1F4F2]">
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => !n.read && markRead(n.id)}
                className={`py-2.5 cursor-pointer ${n.read ? 'opacity-65' : ''}`}
              >
                <p className="text-xs font-semibold text-[#111916]">{n.title}</p>
                <p className="text-xs text-[#5C6963] mt-0.5">{n.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* PWA Install, Quick Links, Logout */}
      <div className="bg-white border border-[#E4E8E5] rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/daily-tasks" className="text-sm font-medium text-[#0B5D46] hover:underline">
              {t('dailyTasks.title')}
            </Link>
            <Link to="/saved" className="text-sm font-medium text-[#0B5D46] hover:underline">
              {t('nav.saved')}
            </Link>
            <Link to="/privacy" className="text-sm font-medium text-[#0B5D46] hover:underline">
              {t('settings.privacyPolicyLink')}
            </Link>
          </div>
          <PWAInstallButton />
        </div>

        <button
          type="button"
          onClick={logout}
          className="w-full py-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px]"
        >
          <LogOut className="w-4 h-4" />
          <span>{t('nav.logout')}</span>
        </button>
      </div>
    </div>
  );
};
