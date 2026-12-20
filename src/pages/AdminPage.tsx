import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  CheckCircle2,
  Flag,
  FolderCog,
  ImageOff,
  ImagePlus,
  Megaphone,
  MessageSquareWarning,
  RotateCcw,
  Shield,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { DEFAULT_SITE_LOGO, DEFAULT_SITE_NAME } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_KEYWORDS,
  formatMuteUntil,
  isLifetimeGroupMute,
  isUserCurrentlyMutedInGroup,
} from '../utils/moderation';
import { compressImageUnder90KB } from '../utils/imageCompression';
import {
  checkCloudinaryAvailability,
  deleteChatImageFromCloudinary,
  uploadImageToCloudinary,
} from '../utils/cloudinary';
import {
  canUserSendGroupChatImage,
  cleanupExpiredChatImageMessages,
  isChatImageExpired,
} from '../utils/chatImageCleanup';
import { cleanupInactiveUsersClient } from '../utils/inactiveCleanup';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { CircleLoader } from '../components/CircleLoader';
import type {
  Announcement,
  CategoryItem,
  ChatMessage,
  FlaggedChat,
  KeywordItem,
  ModerationLog,
  Post,
  ReportItem,
  UserProfile,
} from '../types';

type AdminTab =
  | 'dashboard'
  | 'users'
  | 'posts'
  | 'reports'
  | 'moderation'
  | 'categories'
  | 'announcements'
  | 'groupChat';

export const AdminPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    firebaseUser,
    isAdmin,
    categories,
    announcements,
    gamification,
    moderationSettings,
    branding,
  } = useAuth();

  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [stats, setStats] = useState({
    users: 0,
    appInstalls: 0,
    posts: 0,
    openReports: 0,
    flaggedChats: 0,
    banned: 0,
  });
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [adminUids, setAdminUids] = useState<Set<string>>(new Set());
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'banned'>('all');
  const [banModalUser, setBanModalUser] = useState<UserProfile | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('');
  const [banSubmitting, setBanSubmitting] = useState(false);

  const [posts, setPosts] = useState<Post[]>([]);
  const [postSearch, setPostSearch] = useState('');

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [flaggedChats, setFlaggedChats] = useState<FlaggedChat[]>([]);
  const [modLogs, setModLogs] = useState<ModerationLog[]>([]);
  const [keywordsList, setKeywordsList] = useState<KeywordItem[]>([]);
  const [groupMessages, setGroupMessages] = useState<ChatMessage[]>([]);
  const [groupUserSearch, setGroupUserSearch] = useState('');
  const [groupMsgSearch, setGroupMsgSearch] = useState('');
  const [deletingGroupMsgId, setDeletingGroupMsgId] = useState<string | null>(null);
  const [deletingUserMsgsUid, setDeletingUserMsgsUid] = useState<string | null>(null);
  const [muteModalUser, setMuteModalUser] = useState<UserProfile | null>(null);
  const [muteDurationChoice, setMuteDurationChoice] = useState<
    '1h' | '1d' | '2d' | '3d' | '4d' | '5d' | '6d' | '7d' | 'lifetime'
  >('1h');
  const [muteSubmitting, setMuteSubmitting] = useState(false);

  // Forms
  const [newKeyword, setNewKeyword] = useState({
    phrase: '',
    category: 'illegal_deals' as KeywordItem['category'],
    language: 'en' as KeywordItem['language'],
    severity: 'severe' as KeywordItem['severity'],
  });
  const [newCategory, setNewCategory] = useState({ id: '', en: '', isJob: false, order: 10 });
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', message: '' });
  const [xpForm, setXpForm] = useState<{
    xpPost: number | '';
    xpComment: number | '';
    xpDailyLogin: number | '';
    banThreshold: number | '';
  }>({
    xpPost: gamification.xpPost,
    xpComment: gamification.xpComment,
    xpDailyLogin: gamification.xpDailyLogin,
    banThreshold: moderationSettings.banThreshold,
  });
  const [siteNameInput, setSiteNameInput] = useState(branding.siteName);
  const [logoUrlInput, setLogoUrlInput] = useState(branding.logoUrl);
  const [logoPublicId, setLogoPublicId] = useState(branding.logoPublicId || '');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [savingBranding, setSavingBranding] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [cleaningInactive, setCleaningInactive] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setSiteNameInput(branding.siteName);
    setLogoUrlInput(branding.logoUrl);
    setLogoPublicId(branding.logoPublicId || '');
  }, [branding]);

  useEffect(() => {
    setXpForm({
      xpPost: gamification.xpPost,
      xpComment: gamification.xpComment,
      xpDailyLogin: gamification.xpDailyLogin,
      banThreshold: moderationSettings.banThreshold,
    });
  }, [
    gamification.xpPost,
    gamification.xpComment,
    gamification.xpDailyLogin,
    moderationSettings.banThreshold,
  ]);

  useEffect(() => {
    if (!isAdmin) return;

    const loadAll = async () => {
      try {
        const [uCount, iCount, pCount, rCount, fCount, bCount] = await Promise.all([
          getCountFromServer(collection(db, 'users')),
          getCountFromServer(collection(db, 'appInstalls')),
          getCountFromServer(collection(db, 'posts')),
          getCountFromServer(query(collection(db, 'reports'), where('status', '==', 'open'))),
          getCountFromServer(query(collection(db, 'flaggedChats'), where('status', '==', 'open'))),
          getCountFromServer(query(collection(db, 'users'), where('isBanned', '==', true))),
        ]);
        setStats({
          users: uCount.data().count,
          appInstalls: iCount.data().count,
          posts: pCount.data().count,
          openReports: rCount.data().count,
          flaggedChats: fCount.data().count,
          banned: bCount.data().count,
        });

        const [uSnap, privSnap, admSnap, pSnap, rSnap, fSnap, mSnap, kSnap, gSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), limit(200))),
          getDocs(query(collection(db, 'userPrivate'), limit(200))),
          getDocs(query(collection(db, 'admins'), limit(50))),
          getDocs(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(80))),
          getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(80))),
          getDocs(query(collection(db, 'flaggedChats'), orderBy('createdAt', 'desc'), limit(80))),
          getDocs(query(collection(db, 'moderationLogs'), orderBy('createdAt', 'desc'), limit(80))),
          getDocs(query(collection(db, 'keywords'), limit(200))),
          getDocs(query(collection(db, 'groupChat', 'main', 'messages'), orderBy('createdAt', 'desc'), limit(60))),
        ]);

        setUsers(uSnap.docs.map((d) => d.data() as UserProfile));
        const emails: Record<string, string> = {};
        privSnap.docs.forEach((d) => {
          emails[d.id] = String(d.data().email || '');
        });
        setUserEmails(emails);
        setAdminUids(new Set(admSnap.docs.map((d) => d.id)));
        setPosts(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) })));
        setReports(rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) })));
        setFlaggedChats(fSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FlaggedChat, 'id'>) })));
        setModLogs(mSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationLog, 'id'>) })));
        setKeywordsList(kSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KeywordItem, 'id'>) })));
        setGroupMessages(gSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) })));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'admin');
      }
    };

    loadAll();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || tab !== 'groupChat') return;
    const q = query(
      collection(db, 'groupChat', 'main', 'messages'),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setGroupMessages(docs);
        const now = Date.now();
        const expired = docs
          .filter((m) => isChatImageExpired(m, now))
          .map((m) => ({ msg: m, messagePath: `groupChat/main/messages/${m.id}` }));
        if (expired.length > 0) {
          void cleanupExpiredChatImageMessages(expired);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupChat/main/messages')
    );
    return () => unsub();
  }, [isAdmin, tab]);

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-[#E8E3D5] rounded-2xl p-8 text-center">
        <Shield className="w-8 h-8 text-[#B91C1C] mx-auto mb-2" />
        <p className="text-sm font-semibold text-[#18221E]">{t('admin.accessDenied')}</p>
      </div>
    );
  }

  // Group duplicate reports by targetKey
  const reportCounts = reports.reduce<Record<string, number>>((acc, r) => {
    acc[r.targetKey] = (acc[r.targetKey] || 0) + 1;
    return acc;
  }, {});

  const executeBanUpdate = async (user: UserProfile, nextBanned: boolean, reason: string) => {
    if (firebaseUser && user.uid === firebaseUser.uid) {
      setStatusMsg(t('admin.cannotBanSelf'));
      return;
    }
    setBanSubmitting(true);
    try {
      const cleanReason = nextBanned
        ? (reason.trim() || t('admin.defaultBanReason')).slice(0, 300)
        : '';
      await updateDoc(doc(db, 'users', user.uid), {
        isBanned: nextBanned,
        banReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === user.uid ? { ...u, isBanned: nextBanned, banReason: cleanReason } : u
        )
      );
      if (Boolean(user.isBanned) !== nextBanned) {
        setStats((prev) => ({
          ...prev,
          banned: Math.max(0, prev.banned + (nextBanned ? 1 : -1)),
        }));
      }
      setStatusMsg(
        nextBanned
          ? t('admin.userBannedSuccess', { name: user.name })
          : t('admin.userUnbannedSuccess', { name: user.name })
      );
      setBanModalUser(null);
      setBanReasonInput('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setBanSubmitting(false);
    }
  };

  const handleBanButtonClick = (user: UserProfile) => {
    if (firebaseUser && user.uid === firebaseUser.uid) {
      setStatusMsg(t('admin.cannotBanSelf'));
      return;
    }
    if (user.isBanned) {
      void executeBanUpdate(user, false, '');
    } else {
      setBanModalUser(user);
      setBanReasonInput(t('admin.defaultBanReason'));
    }
  };

  const handleToggleAdmin = async (user: UserProfile) => {
    if (!firebaseUser) return;
    const isCurrentlyAdmin = adminUids.has(user.uid);
    if (isCurrentlyAdmin) {
      await deleteDoc(doc(db, 'admins', user.uid));
      setAdminUids((prev) => {
        const next = new Set(prev);
        next.delete(user.uid);
        return next;
      });
    } else {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: user.uid,
        grantedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      setAdminUids((prev) => new Set(prev).add(user.uid));
    }
  };

  const handleUpdateUserLevel = async (user: UserProfile, nextLevel: number) => {
    await updateDoc(doc(db, 'users', user.uid), {
      level: nextLevel,
      updatedAt: serverTimestamp(),
    });
    setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, level: nextLevel } : u)));
  };

  const executeGroupMute = async (
    user: UserProfile,
    choice: 'unmute' | '1h' | '1d' | '2d' | '3d' | '4d' | '5d' | '6d' | '7d' | 'lifetime'
  ) => {
    if (firebaseUser && user.uid === firebaseUser.uid && choice !== 'unmute') {
      setStatusMsg(t('admin.cannotMuteSelf'));
      return;
    }
    setMuteSubmitting(true);
    try {
      const now = Date.now();
      let nextMuted = false;
      let nextMutedUntil = 0;
      let durationLabel = '';

      if (choice === 'unmute') {
        nextMuted = false;
        nextMutedUntil = 0;
      } else if (choice === 'lifetime') {
        nextMuted = true;
        nextMutedUntil = 0;
        durationLabel = t('admin.muteLifetime');
      } else if (choice === '1h') {
        nextMuted = true;
        nextMutedUntil = now + 3_600_000;
        durationLabel = t('admin.mute1Hour');
      } else {
        const days = Number(choice.replace('d', '')) || 1;
        nextMuted = true;
        nextMutedUntil = now + days * 86_400_000;
        durationLabel =
          days === 1
            ? t('admin.muteDays', { count: 1 })
            : t('admin.muteDaysPlural', { count: days });
      }

      await updateDoc(doc(db, 'users', user.uid), {
        isMutedInGroup: nextMuted,
        groupMutedUntil: nextMutedUntil,
        updatedAt: serverTimestamp(),
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === user.uid
            ? { ...u, isMutedInGroup: nextMuted, groupMutedUntil: nextMutedUntil }
            : u
        )
      );
      setStatusMsg(
        nextMuted
          ? t('admin.muteSuccess', { name: user.name, duration: durationLabel })
          : t('admin.unmuteSuccess', { name: user.name })
      );
      setMuteModalUser(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setMuteSubmitting(false);
    }
  };

  const handleGroupMuteButton = (user: UserProfile) => {
    if (firebaseUser && user.uid === firebaseUser.uid) {
      setStatusMsg(t('admin.cannotMuteSelf'));
      return;
    }
    if (isUserCurrentlyMutedInGroup(user)) {
      void executeGroupMute(user, 'unmute');
    } else {
      setMuteDurationChoice('1h');
      setMuteModalUser(user);
    }
  };

  const handlePostStatus = async (postId: string, status: 'active' | 'removed') => {
    await updateDoc(doc(db, 'posts', postId), { status, updatedAt: serverTimestamp() });
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, status } : p)));
  };

  const handleDeletePost = async (postId: string) => {
    await deleteDoc(doc(db, 'posts', postId));
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  const handleToggleGroupImagePermission = async (user: UserProfile) => {
    const currentlyAllowed = canUserSendGroupChatImage(user, false);
    const nextAllowed = !currentlyAllowed;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        canSendGroupImage: nextAllowed,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === user.uid ? { ...u, canSendGroupImage: nextAllowed } : u))
      );
      setStatusMsg(
        nextAllowed
          ? t('admin.groupImageAllowedMsg', { name: user.name })
          : t('admin.groupImageRevokedMsg', { name: user.name })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleDeleteGroupMessage = async (msg: ChatMessage) => {
    setDeletingGroupMsgId(msg.id);
    try {
      if (msg.imagePublicId) {
        await deleteChatImageFromCloudinary(
          msg.imagePublicId,
          `groupChat/main/messages/${msg.id}`
        ).catch(() => {});
      }
      await deleteDoc(doc(db, 'groupChat', 'main', 'messages', msg.id));
      setGroupMessages((prev) => prev.filter((x) => x.id !== msg.id));
      setStatusMsg(t('admin.messageDeleted'));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `groupChat/main/messages/${msg.id}`);
    } finally {
      setDeletingGroupMsgId(null);
    }
  };

  const handleDeleteAllGroupMessagesByUser = async (senderId: string, senderLabel: string) => {
    if (!senderId) return;
    setDeletingUserMsgsUid(senderId);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'groupChat', 'main', 'messages'),
          where('senderId', '==', senderId),
          limit(250)
        )
      );
      if (!snap.empty) {
        const batch = writeBatch(db);
        const imageCleanups: Promise<unknown>[] = [];
        snap.docs.forEach((d) => {
          const publicId = d.data()?.imagePublicId;
          if (typeof publicId === 'string' && publicId) {
            imageCleanups.push(
              deleteChatImageFromCloudinary(publicId, `groupChat/main/messages/${d.id}`).catch(() => {})
            );
          }
          batch.delete(d.ref);
        });
        await Promise.all(imageCleanups);
        await batch.commit();
      }
      setGroupMessages((prev) => prev.filter((m) => m.senderId !== senderId));
      setStatusMsg(
        t('admin.userMessagesDeleted', {
          count: snap.size,
          name: senderLabel || senderId,
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `groupChat/main/messages`);
    } finally {
      setDeletingUserMsgsUid(null);
    }
  };

  const handleDeleteFlaggedChatMessage = async (fc: FlaggedChat) => {
    try {
      if (fc.chatType === 'group' && fc.messageId) {
        const msgSnap = await getDoc(doc(db, 'groupChat', 'main', 'messages', fc.messageId)).catch(() => null);
        const publicId = msgSnap?.exists() ? msgSnap.data()?.imagePublicId : undefined;
        if (typeof publicId === 'string' && publicId) {
          await deleteChatImageFromCloudinary(publicId, `groupChat/main/messages/${fc.messageId}`).catch(() => {});
        }
        await deleteDoc(doc(db, 'groupChat', 'main', 'messages', fc.messageId));
        setGroupMessages((prev) => prev.filter((x) => x.id !== fc.messageId));
      } else if (fc.chatType === 'private' && fc.chatId && fc.messageId) {
        const msgSnap = await getDoc(doc(db, 'chats', fc.chatId, 'messages', fc.messageId)).catch(() => null);
        const publicId = msgSnap?.exists() ? msgSnap.data()?.imagePublicId : undefined;
        if (typeof publicId === 'string' && publicId) {
          await deleteChatImageFromCloudinary(publicId, `chats/${fc.chatId}/messages/${fc.messageId}`).catch(() => {});
        }
        await deleteDoc(doc(db, 'chats', fc.chatId, 'messages', fc.messageId));
      }
      await updateDoc(doc(db, 'flaggedChats', fc.id), { status: 'reviewed' });
      setFlaggedChats((prev) =>
        prev.map((x) => (x.id === fc.id ? { ...x, status: 'reviewed' } : x))
      );
      setStatusMsg(t('admin.messageDeleted'));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `flaggedChats/${fc.id}`);
    }
  };

  const handleReportAction = async (report: ReportItem, action: 'dismiss' | 'delete_content' | 'warn' | 'ban') => {
    if (action === 'delete_content') {
      if (report.targetType === 'post') {
        await updateDoc(doc(db, 'posts', report.targetId), { status: 'removed', updatedAt: serverTimestamp() }).catch(() => {});
      } else if (report.targetType === 'group_message' && report.targetId) {
        const msgSnap = await getDoc(doc(db, 'groupChat', 'main', 'messages', report.targetId)).catch(() => null);
        const publicId = msgSnap?.exists() ? msgSnap.data()?.imagePublicId : undefined;
        if (typeof publicId === 'string' && publicId) {
          await deleteChatImageFromCloudinary(publicId, `groupChat/main/messages/${report.targetId}`).catch(() => {});
        }
        await deleteDoc(doc(db, 'groupChat', 'main', 'messages', report.targetId)).catch(() => {});
        setGroupMessages((prev) => prev.filter((x) => x.id !== report.targetId));
        setStatusMsg(t('admin.messageDeleted'));
      } else if (report.targetType === 'chat_message' && report.targetId) {
        const sepIdx = report.targetId.lastIndexOf('_');
        if (sepIdx > 0) {
          const targetChatId = report.targetId.slice(0, sepIdx);
          const targetMsgId = report.targetId.slice(sepIdx + 1);
          if (targetChatId && targetMsgId) {
            const msgSnap = await getDoc(doc(db, 'chats', targetChatId, 'messages', targetMsgId)).catch(() => null);
            const publicId = msgSnap?.exists() ? msgSnap.data()?.imagePublicId : undefined;
            if (typeof publicId === 'string' && publicId) {
              await deleteChatImageFromCloudinary(publicId, `chats/${targetChatId}/messages/${targetMsgId}`).catch(() => {});
            }
            await deleteDoc(doc(db, 'chats', targetChatId, 'messages', targetMsgId)).catch(() => {});
            setStatusMsg(t('admin.messageDeleted'));
          }
        }
      }
    }
    if (action === 'warn' && report.targetOwnerId) {
      await addDoc(collection(db, 'users', report.targetOwnerId, 'notifications'), {
        uid: report.targetOwnerId,
        title: 'Community Warning',
        body: `Your reported content (${report.reason}) received an admin warning.`,
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    if (action === 'ban' && report.targetOwnerId) {
      await updateDoc(doc(db, 'users', report.targetOwnerId), {
        isBanned: true,
        banReason: `Report action: ${report.reason}`,
        updatedAt: serverTimestamp(),
      });
    }
    const nextStatus = action === 'dismiss' ? 'dismissed' : 'resolved';
    await updateDoc(doc(db, 'reports', report.id), { status: nextStatus });
    setReports((prev) => prev.map((r) => (r.id === report.id ? { ...r, status: nextStatus } : r)));
  };

  const handleAddKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyword.phrase.trim()) return;
    const ref = await addDoc(collection(db, 'keywords'), {
      ...newKeyword,
      phrase: newKeyword.phrase.trim(),
      active: true,
      createdAt: serverTimestamp(),
    });
    setKeywordsList((prev) => [...prev, { id: ref.id, ...newKeyword, active: true }]);
    setNewKeyword({ ...newKeyword, phrase: '' });
  };

  const handleSeedKeywords = async () => {
    const batch = writeBatch(db);
    DEFAULT_KEYWORDS.forEach((kw) => {
      const ref = doc(collection(db, 'keywords'));
      batch.set(ref, { ...kw, createdAt: serverTimestamp() });
    });
    await batch.commit();
    const kSnap = await getDocs(query(collection(db, 'keywords'), limit(200)));
    setKeywordsList(kSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KeywordItem, 'id'>) })));
    setStatusMsg('Default keywords seeded.');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategory.id.trim() || !newCategory.en.trim()) return;
    const id = newCategory.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!id) return;
    const labelEn = newCategory.en.trim();
    await setDoc(doc(db, 'categories', id), {
      ml: labelEn,
      en: labelEn,
      isJob: newCategory.isJob,
      active: true,
      order: Number(newCategory.order) || 10,
    });
    setNewCategory({ id: '', en: '', isJob: false, order: 10 });
    setStatusMsg('Category saved.');
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setSettingsFeedback(null);
    const nextXpPost = Math.max(0, Math.floor(Number(xpForm.xpPost) || 0));
    const nextXpComment = Math.max(0, Math.floor(Number(xpForm.xpComment) || 0));
    const nextXpDailyLogin = Math.max(0, Math.floor(Number(xpForm.xpDailyLogin) || 0));
    const nextBanThreshold = Math.max(1, Math.floor(Number(xpForm.banThreshold) || 1));

    try {
      await Promise.all([
        setDoc(
          doc(db, 'settings', 'gamification'),
          {
            xpPost: nextXpPost,
            xpComment: nextXpComment,
            xpLikeReceived: gamification.xpLikeReceived ?? 3,
            xpDailyLogin: nextXpDailyLogin,
            ...(Array.isArray(gamification.levelThresholds)
              ? { levelThresholds: gamification.levelThresholds }
              : {}),
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'settings', 'moderation'),
          {
            banThreshold: nextBanThreshold,
          },
          { merge: true }
        ),
      ]);
      setXpForm({
        xpPost: nextXpPost,
        xpComment: nextXpComment,
        xpDailyLogin: nextXpDailyLogin,
        banThreshold: nextBanThreshold,
      });
      setSettingsFeedback({ type: 'success', text: t('admin.settingsSaved') });
      setStatusMsg(t('admin.settingsSaved'));
    } catch (error) {
      const msg = error instanceof Error && error.message ? error.message : t('admin.settingsSaveError');
      setSettingsFeedback({ type: 'error', text: msg });
      setStatusMsg(msg);
      console.error('Failed to save settings:', error);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const compressed = await compressImageUnder90KB(file, {
        maxDimension: 320,
        maxBytes: 55 * 1024,
      });
      const canUseCloudinary = await checkCloudinaryAvailability();
      if (canUseCloudinary) {
        const uploaded = await uploadImageToCloudinary(
          compressed.file,
          'bahrain_malayali/branding'
        );
        setLogoUrlInput(uploaded.secure_url);
        setLogoPublicId(uploaded.public_id);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read image'));
          reader.readAsDataURL(compressed.blob);
        });
        setLogoUrlInput(dataUrl);
        setLogoPublicId('');
      }
      URL.revokeObjectURL(compressed.previewUrl);
      setStatusMsg(t('admin.logoReadyToSave'));
    } catch {
      setStatusMsg(t('common.errorGeneric'));
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = siteNameInput.trim();
    const trimmedLogo = logoUrlInput.trim();
    if (!trimmedName || !trimmedLogo) return;
    setSavingBranding(true);
    try {
      await setDoc(doc(db, 'settings', 'branding'), {
        siteName: trimmedName.slice(0, 80),
        logoUrl: trimmedLogo.slice(0, 150000),
        ...(logoPublicId ? { logoPublicId: logoPublicId.slice(0, 200) } : {}),
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(t('admin.brandingSaved'));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/branding');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleResetBranding = async () => {
    setSavingBranding(true);
    try {
      await setDoc(doc(db, 'settings', 'branding'), {
        siteName: DEFAULT_SITE_NAME,
        logoUrl: DEFAULT_SITE_LOGO,
        updatedAt: serverTimestamp(),
      });
      setSiteNameInput(DEFAULT_SITE_NAME);
      setLogoUrlInput(DEFAULT_SITE_LOGO);
      setLogoPublicId('');
      setStatusMsg(t('admin.brandingResetDone'));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/branding');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !newAnnouncement.title.trim()) return;
    await addDoc(collection(db, 'announcements'), {
      title: newAnnouncement.title.trim(),
      message: newAnnouncement.message.trim(),
      active: true,
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });
    setNewAnnouncement({ title: '', message: '' });
    setStatusMsg('Announcement published.');
  };

  const handleManualCleanupPosts = async () => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const oldSnap = await getDocs(query(collection(db, 'posts'), limit(100)));
    let count = 0;
    const batch = writeBatch(db);
    oldSnap.docs.forEach((d) => {
      const created = d.data().createdAt?.toDate?.()?.getTime?.();
      if (created && created < cutoff) {
        batch.delete(d.ref);
        count++;
      }
    });
    if (count > 0) await batch.commit();
    setStatusMsg(`Purged ${count} posts older than 30 days.`);
  };

  const handleManualCleanupChats = async () => {
    if (!window.confirm('Clear ALL private & group chat messages?')) return;
    const groupSnap = await getDocs(query(collection(db, 'groupChat', 'main', 'messages'), limit(200)));
    const batch = writeBatch(db);
    const imageCleanups: Promise<unknown>[] = [];
    groupSnap.docs.forEach((d) => {
      const publicId = d.data()?.imagePublicId;
      if (typeof publicId === 'string' && publicId) {
        imageCleanups.push(
          deleteChatImageFromCloudinary(publicId, `groupChat/main/messages/${d.id}`).catch(() => {})
        );
      }
      batch.delete(d.ref);
    });
    const chatsSnap = await getDocs(query(collection(db, 'chats'), limit(50)));
    for (const c of chatsSnap.docs) {
      const msgs = await getDocs(query(collection(db, 'chats', c.id, 'messages'), limit(200)));
      msgs.docs.forEach((m) => {
        const publicId = m.data()?.imagePublicId;
        if (typeof publicId === 'string' && publicId) {
          imageCleanups.push(
            deleteChatImageFromCloudinary(publicId, `chats/${c.id}/messages/${m.id}`).catch(() => {})
          );
        }
        batch.delete(m.ref);
      });
    }
    await Promise.all(imageCleanups);
    await batch.commit();
    setGroupMessages([]);
    setStatusMsg('All chat messages cleared.');
  };

  const handleManualCleanupInactiveUsers = async () => {
    setCleaningInactive(true);
    try {
      const removed = await cleanupInactiveUsersClient({
        currentUid: firebaseUser?.uid,
        maxDeletes: 50,
      });
      if (removed > 0) {
        const uSnap = await getDocs(query(collection(db, 'users'), limit(200)));
        setUsers(uSnap.docs.map((d) => d.data() as UserProfile));
        setStats((prev) => ({ ...prev, users: Math.max(0, prev.users - removed) }));
      }
      setStatusMsg(t('admin.inactiveUsersPurged', { count: removed }));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'users');
    } finally {
      setCleaningInactive(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (userFilter === 'active' && u.isBanned) return false;
    if (userFilter === 'banned' && !u.isBanned) return false;
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.numericId.includes(q) ||
      (userEmails[u.uid] || '').toLowerCase().includes(q)
    );
  });

  const filteredPosts = posts.filter((p) => {
    if (!postSearch.trim()) return true;
    const q = postSearch.trim().toLowerCase();
    return p.numericId.includes(q) || p.title.toLowerCase().includes(q);
  });

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: t('admin.tabs.dashboard'), icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'users', label: t('admin.tabs.users'), icon: <Users className="w-4 h-4" /> },
    { id: 'posts', label: t('admin.tabs.posts'), icon: <FolderCog className="w-4 h-4" /> },
    { id: 'reports', label: t('admin.tabs.reports'), icon: <Flag className="w-4 h-4" /> },
    { id: 'moderation', label: t('admin.tabs.moderation'), icon: <MessageSquareWarning className="w-4 h-4" /> },
    { id: 'categories', label: t('admin.tabs.categories'), icon: <Shield className="w-4 h-4" /> },
    { id: 'announcements', label: t('admin.tabs.announcements'), icon: <Megaphone className="w-4 h-4" /> },
    { id: 'groupChat', label: t('admin.tabs.groupChat'), icon: <AlertTriangle className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5 min-w-0 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-[#18221E]">{t('admin.title')}</h1>
        {statusMsg && (
          <div className="px-3.5 py-2 rounded-xl bg-[#ECFDF5] text-[#0B5345] text-xs font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] ${
              tab === item.id
                ? 'bg-[#0B5345] text-white'
                : 'bg-white border border-[#E8E3D5] text-[#5E6B65] hover:text-[#18221E]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* 1. Dashboard */}
      {tab === 'dashboard' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                label: t('admin.stats.totalUsers'),
                value: stats.users,
                onClick: () => {
                  setUserFilter('all');
                  setTab('users');
                },
              },
              {
                label: t('admin.stats.appInstalls'),
                value: stats.appInstalls,
                icon: <Smartphone className="w-3.5 h-3.5 text-[#0B5345]" />,
              },
              {
                label: t('admin.stats.totalPosts'),
                value: stats.posts,
                onClick: () => setTab('posts'),
              },
              {
                label: t('admin.stats.openReports'),
                value: stats.openReports,
                onClick: () => setTab('reports'),
              },
              {
                label: t('admin.stats.flaggedChats'),
                value: stats.flaggedChats,
                onClick: () => setTab('moderation'),
              },
              {
                label: t('admin.stats.bannedUsers'),
                value: stats.banned,
                highlightDanger: stats.banned > 0,
                onClick: () => {
                  setUserFilter('banned');
                  setTab('users');
                },
              },
            ].map((stat) => (
              <div
                key={stat.label}
                onClick={stat.onClick}
                className={`bg-white border border-[#E8E3D5] rounded-2xl p-4 ${
                  stat.onClick ? 'cursor-pointer hover:border-[#0B5345]/40 transition-colors' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <p className="text-xs text-[#5E6B65]">{stat.label}</p>
                  {stat.icon}
                </div>
                <p
                  className={`mt-1 text-2xl font-bold font-mono-tabular ${
                    stat.highlightDanger ? 'text-[#B91C1C]' : 'text-[#18221E]'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#18221E]">{t('admin.brandingTitle')}</h2>
              <button
                type="button"
                onClick={handleResetBranding}
                disabled={savingBranding}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8E3D5] text-xs font-medium text-[#5E6B65] hover:text-[#18221E] disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('admin.resetDefault')}</span>
              </button>
            </div>

            <form onSubmit={handleSaveBranding} className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl bg-[#FAF8F2] border border-[#E8E3D5]">
                <img
                  src={logoUrlInput || DEFAULT_SITE_LOGO}
                  alt={siteNameInput || DEFAULT_SITE_NAME}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full aspect-square object-cover border border-[#E8E3D5] bg-[#085541] shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <p className="text-sm font-bold text-[#0B5345] truncate">
                    {siteNameInput || DEFAULT_SITE_NAME}
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E8E3D5] bg-white text-xs font-semibold text-[#18221E] hover:bg-[#FAF8F2] cursor-pointer min-h-[38px]">
                    <ImagePlus className="w-4 h-4 text-[#0B5345]" />
                    <span>{uploadingLogo ? <CircleLoader size="xs" /> : t('admin.uploadLogo')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadLogo}
                      disabled={uploadingLogo}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-[#18221E] mb-1">
                    {t('admin.siteNameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={1}
                    maxLength={80}
                    value={siteNameInput}
                    onChange={(e) => setSiteNameInput(e.target.value)}
                    placeholder={DEFAULT_SITE_NAME}
                    className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-base sm:text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#18221E] mb-1">
                    {t('admin.logoUrlLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={logoUrlInput}
                    onChange={(e) => {
                      setLogoUrlInput(e.target.value);
                      setLogoPublicId('');
                    }}
                    placeholder="/assets/..."
                    className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-base sm:text-sm min-h-[42px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBranding || uploadingLogo}
                className="px-4 py-2.5 rounded-xl bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] disabled:opacity-50 min-h-[42px] inline-flex items-center justify-center"
              >
                {savingBranding ? <CircleLoader size="xs" tone="light" /> : t('admin.saveBranding')}
              </button>
            </form>
          </div>

          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-3">
            <p className="text-xs text-[#5E6B65]">{t('admin.inactiveAutoCleanupDesc')}</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleManualCleanupPosts}
                className="px-4 py-2.5 rounded-xl border border-[#E8E3D5] text-xs font-semibold text-[#18221E] hover:bg-[#FAF8F2] min-h-[42px]"
              >
                {t('admin.manualCleanupPosts')}
              </button>
              <button
                type="button"
                disabled={cleaningInactive}
                onClick={handleManualCleanupInactiveUsers}
                className="px-4 py-2.5 rounded-xl border border-[#E8E3D5] text-xs font-semibold text-[#18221E] hover:bg-[#FAF8F2] disabled:opacity-50 min-h-[42px] inline-flex items-center justify-center"
              >
                {cleaningInactive ? <CircleLoader size="xs" /> : t('admin.manualCleanupInactiveUsers')}
              </button>
              <button
                type="button"
                onClick={handleManualCleanupChats}
                className="px-4 py-2.5 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] min-h-[42px]"
              >
                {t('admin.manualCleanupChats')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Users */}
      {tab === 'users' && (
        <div className="bg-white border border-[#E8E3D5] rounded-2xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search name, email, or 5-digit ID..."
              className="flex-1 rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              {([
                { id: 'all', label: `${t('admin.usersFilterAll')} (${users.length})` },
                { id: 'active', label: `${t('admin.usersFilterActive')} (${users.filter((u) => !u.isBanned).length})` },
                { id: 'banned', label: `${t('admin.usersFilterBanned')} (${users.filter((u) => u.isBanned).length})` },
              ] as const).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
                    userFilter === f.id
                      ? f.id === 'banned'
                        ? 'bg-[#B91C1C] text-white'
                        : 'bg-[#0B5345] text-white'
                      : 'border border-[#E8E3D5] text-[#5E6B65] hover:text-[#18221E]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E8E3D5] text-[#5E6B65]">
                <tr>
                  <th className="py-2.5 pr-3">ID</th>
                  <th className="py-2.5 pr-3">Name / Email</th>
                  <th className="py-2.5 pr-3">{t('admin.status')}</th>
                  <th className="py-2.5 pr-3">Level</th>
                  <th className="py-2.5 pr-3">Strikes</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {filteredUsers.map((u) => {
                  const isSelf = firebaseUser?.uid === u.uid;
                  return (
                    <tr key={u.uid} className={u.isBanned ? 'bg-[#FEF2F2]/40' : ''}>
                      <td className="py-2.5 pr-3 font-mono-tabular">{u.numericId}</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5 font-semibold text-[#18221E]">
                          <span>{u.name}</span>
                          {adminUids.has(u.uid) && (
                            <span className="px-1.5 py-0.5 rounded bg-[#0B5345]/10 text-[#0B5345] text-[10px] font-semibold">
                              Admin
                            </span>
                          )}
                        </div>
                        <div className="text-[#5E6B65]">{userEmails[u.uid] || u.uid}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {u.isBanned ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] font-semibold">
                              <Ban className="w-3 h-3" />
                              <span>{t('admin.bannedStatus')}</span>
                            </span>
                            {u.banReason && (
                              <p className="text-[10px] text-[#B91C1C] max-w-[160px] truncate" title={u.banReason}>
                                {u.banReason}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#0B5345] font-semibold">
                            <UserCheck className="w-3 h-3" />
                            <span>{t('admin.activeStatus')}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <select
                          value={u.level}
                          onChange={(e) => handleUpdateUserLevel(u, Number(e.target.value))}
                          className="rounded-lg border border-[#E8E3D5] px-2 py-1 text-xs"
                        >
                          {Array.from({ length: 20 }, (_, i) => i + 1).map((lvl) => (
                            <option key={lvl} value={lvl}>Lv{lvl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 pr-3 font-mono-tabular">{u.strikes || 0}</td>
                      <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleToggleGroupImagePermission(u)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold ${
                            canUserSendGroupChatImage(u, false)
                              ? 'bg-[#ECFDF5] text-[#0B5345] border border-[#A7F3D0] hover:bg-[#D1FAE5]'
                              : 'border border-[#E8E3D5] text-[#5E6B65] hover:bg-[#FAF8F2]'
                          }`}
                        >
                          {canUserSendGroupChatImage(u, false) ? (
                            <ImagePlus className="w-3.5 h-3.5" />
                          ) : (
                            <ImageOff className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {canUserSendGroupChatImage(u, false)
                              ? t('admin.revokeGroupImage')
                              : t('admin.allowGroupImage')}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || banSubmitting}
                          onClick={() => handleBanButtonClick(u)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40 ${
                            u.isBanned
                              ? 'bg-[#0B5345] text-white hover:bg-[#083F35]'
                              : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2]'
                          }`}
                        >
                          {u.isBanned ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>{t('admin.unban')}</span>
                            </>
                          ) : (
                            <>
                              <Ban className="w-3.5 h-3.5" />
                              <span>{t('admin.ban')}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleAdmin(u)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E8E3D5] hover:bg-[#FAF8F2]"
                        >
                          {adminUids.has(u.uid) ? t('admin.removeAdmin') : t('admin.makeAdmin')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ban User Reason Modal */}
      {banModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E8E3D5] p-5 space-y-4">
            <div className="flex items-center gap-2 text-[#B91C1C]">
              <Ban className="w-5 h-5" />
              <h3 className="text-base font-bold text-[#18221E]">
                {t('admin.banUserTitle')}: {banModalUser.name}
              </h3>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#18221E]">
                {t('admin.banReasonLabel')}
              </label>
              <input
                type="text"
                maxLength={300}
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                placeholder={t('admin.banReasonPlaceholder')}
                className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[42px]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={banSubmitting}
                onClick={() => {
                  setBanModalUser(null);
                  setBanReasonInput('');
                }}
                className="px-4 py-2 rounded-xl border border-[#E8E3D5] text-xs font-semibold text-[#5E6B65] min-h-[40px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={banSubmitting}
                onClick={() => void executeBanUpdate(banModalUser, true, banReasonInput)}
                className="px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-50 min-h-[40px] inline-flex items-center justify-center"
              >
                {banSubmitting ? <CircleLoader size="xs" tone="light" /> : t('admin.confirmBan')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Posts */}
      {tab === 'posts' && (
        <div className="bg-white border border-[#E8E3D5] rounded-2xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="search"
              value={postSearch}
              onChange={(e) => setPostSearch(e.target.value)}
              placeholder="Search by 6-digit Post ID or title..."
              className="flex-1 rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <Link
              to="/create"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] whitespace-nowrap min-h-[44px]"
            >
              {t('admin.createLinkPost')}
            </Link>
          </div>
          <div className="divide-y divide-[#EFECE2]">
            {filteredPosts.map((p) => (
              <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#18221E]">
                    <span className="font-mono-tabular text-[#0B5345]">#{p.numericId}</span> · {p.title}
                  </p>
                  <p className="text-xs text-[#5E6B65]">
                    {p.authorName} · Status: {p.status}
                    {p.linkButtonLabel ? ` · 🔗 ${p.linkButtonLabel}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <Link
                    to={`/edit/${p.id}`}
                    className="px-3 py-1.5 rounded-lg border border-[#E8E3D5] hover:bg-[#FAF8F2] font-medium"
                  >
                    {t('common.edit')}
                  </Link>
                  {p.status !== 'active' ? (
                    <button
                      type="button"
                      onClick={() => handlePostStatus(p.id, 'active')}
                      className="px-3 py-1.5 rounded-lg bg-[#ECFDF5] text-[#0B5345] font-medium"
                    >
                      Approve / Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePostStatus(p.id, 'removed')}
                      className="px-3 py-1.5 rounded-lg border border-[#E8E3D5]"
                    >
                      Hide
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeletePost(p.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#FEF2F2] text-[#B91C1C] font-medium"
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Reports Queue */}
      {tab === 'reports' && (
        <div className="bg-white border border-[#E8E3D5] rounded-2xl divide-y divide-[#EFECE2]">
          {reports.length === 0 ? (
            <p className="p-6 text-center text-sm text-[#5E6B65]">No reports.</p>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#18221E]">
                    {r.targetType} ({r.targetId}) · {r.reason}
                  </p>
                  <p className="text-xs text-[#5E6B65]">
                    Reports on item: <span className="font-mono-tabular font-semibold">{reportCounts[r.targetKey] || 1}</span> · Status: {r.status}
                    {r.note ? ` · "${r.note}"` : ''}
                  </p>
                </div>
                {r.status === 'open' && (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'dismiss')}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E8E3D5]"
                    >
                      {t('admin.dismiss')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'warn')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#FEFCE8] text-[#92400E]"
                    >
                      {t('admin.warnUser')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'delete_content')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#FEF2F2] text-[#B91C1C]"
                    >
                      {t('admin.deleteContent')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'ban')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#B91C1C] text-white"
                    >
                      {t('admin.ban')}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. Moderation: Flagged Chats + Logs + Keywords */}
      {tab === 'moderation' && (
        <div className="space-y-5">
          {/* Flagged Chat Alerts (Only flagged messages, never private unflagged chats) */}
          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#B91C1C]">Flagged Chat Alerts</h2>
            {flaggedChats.length === 0 ? (
              <p className="text-xs text-[#5E6B65]">No flagged messages.</p>
            ) : (
              <div className="divide-y divide-[#EFECE2]">
                {flaggedChats.map((fc) => (
                  <div key={fc.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[#18221E]">
                        {fc.userName} (ID: {fc.userNumericId}) · {fc.chatType} chat
                      </p>
                      <p className="text-sm text-[#B91C1C] mt-0.5">"{fc.messageText}"</p>
                      <p className="text-[11px] text-[#5E6B65]">
                        Matched: {fc.matchedKeywords.join(', ')} · {fc.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {fc.messageId && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteFlaggedChatMessage(fc)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEE2E2] min-h-[34px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('admin.deleteMessage')}</span>
                        </button>
                      )}
                      {fc.status === 'open' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'flaggedChats', fc.id), { status: 'reviewed' });
                            setFlaggedChats((prev) =>
                              prev.map((x) => (x.id === fc.id ? { ...x, status: 'reviewed' } : x))
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#E8E3D5] text-xs font-medium min-h-[34px]"
                        >
                          Mark Reviewed
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Keyword List Editor */}
          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#18221E]">Moderation Keywords (ML / Manglish / EN)</h2>
              <button
                type="button"
                onClick={handleSeedKeywords}
                className="px-3 py-1.5 rounded-lg bg-[#0B5345]/10 text-[#0B5345] text-xs font-semibold"
              >
                {t('admin.seedDefaults')}
              </button>
            </div>

            <form onSubmit={handleAddKeyword} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="text"
                required
                placeholder="Phrase..."
                value={newKeyword.phrase}
                onChange={(e) => setNewKeyword({ ...newKeyword, phrase: e.target.value })}
                className="sm:col-span-2 rounded-xl border border-[#E8E3D5] px-3 py-2 text-xs min-h-[40px]"
              />
              <select
                value={newKeyword.category}
                onChange={(e) =>
                  setNewKeyword({ ...newKeyword, category: e.target.value as KeywordItem['category'] })
                }
                className="rounded-xl border border-[#E8E3D5] px-2.5 py-2 text-xs min-h-[40px]"
              >
                <option value="sexual_contact">Sexual Contact</option>
                <option value="illegal_deals">Illegal Deals</option>
                <option value="scams">Scams</option>
                <option value="abuse">Abuse</option>
              </select>
              <select
                value={newKeyword.language}
                onChange={(e) =>
                  setNewKeyword({ ...newKeyword, language: e.target.value as KeywordItem['language'] })
                }
                className="rounded-xl border border-[#E8E3D5] px-2.5 py-2 text-xs min-h-[40px]"
              >
                <option value="en">English</option>
              </select>
              <button
                type="submit"
                className="rounded-xl bg-[#0B5345] text-white text-xs font-semibold min-h-[40px]"
              >
                Add
              </button>
            </form>

            <div className="divide-y divide-[#EFECE2] max-h-64 overflow-y-auto">
              {keywordsList.map((kw) => (
                <div key={kw.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold">{kw.phrase}</span>{' '}
                    <span className="text-[#5E6B65]">
                      ({kw.category} · {kw.language} · {kw.severity})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'keywords', kw.id));
                      setKeywordsList((prev) => prev.filter((k) => k.id !== kw.id));
                    }}
                    className="text-[#B91C1C]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Moderation Log */}
          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-bold text-[#18221E]">Moderation Log</h2>
            <div className="divide-y divide-[#EFECE2] max-h-64 overflow-y-auto text-xs">
              {modLogs.map((log) => (
                <div key={log.id} className="py-2">
                  <span className="font-semibold">{log.actionTaken}</span> · User {log.userNumericId || log.userId} · {log.contentType}
                  {log.contentPreview && <p className="text-[#5E6B65] truncate">{log.contentPreview}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. Categories & XP/Threshold Settings */}
      {tab === 'categories' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#18221E]">Categories Manager</h2>
            <form onSubmit={handleAddCategory} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                required
                placeholder="ID (e.g. events)"
                value={newCategory.id}
                onChange={(e) => setNewCategory({ ...newCategory, id: e.target.value })}
                className="rounded-xl border border-[#E8E3D5] px-3 py-2 text-xs min-h-[40px]"
              />
              <input
                type="text"
                required
                placeholder="Category name (English)"
                value={newCategory.en}
                onChange={(e) => setNewCategory({ ...newCategory, en: e.target.value })}
                className="rounded-xl border border-[#E8E3D5] px-3 py-2 text-xs min-h-[40px]"
              />
              <label className="flex items-center gap-2 text-xs px-2">
                <input
                  type="checkbox"
                  checked={newCategory.isJob}
                  onChange={(e) => setNewCategory({ ...newCategory, isJob: e.target.checked })}
                />
                <span>Job Fields</span>
              </label>
              <button
                type="submit"
                className="rounded-xl bg-[#0B5345] text-white text-xs font-semibold min-h-[40px]"
              >
                Save Category
              </button>
            </form>

            <div className="divide-y divide-[#EFECE2]">
              {categories.map((cat: CategoryItem) => (
                <div key={cat.id} className="py-2 flex items-center justify-between text-xs">
                  <span>
                    <strong>{cat.en}</strong> ({cat.id}) {cat.isJob ? '· Job' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await setDoc(doc(db, 'categories', cat.id), { ...cat, active: !cat.active });
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#E8E3D5]"
                  >
                    {cat.active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#18221E]">XP &amp; Auto-Ban Settings</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[#5E6B65] mb-1">XP per Post</label>
                <input
                  type="number"
                  min={0}
                  value={xpForm.xpPost}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : Number(e.target.value);
                    setXpForm({ ...xpForm, xpPost: val });
                    if (settingsFeedback) setSettingsFeedback(null);
                  }}
                  className="w-full rounded-xl border border-[#E8E3D5] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#5E6B65] mb-1">XP per Comment</label>
                <input
                  type="number"
                  min={0}
                  value={xpForm.xpComment}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : Number(e.target.value);
                    setXpForm({ ...xpForm, xpComment: val });
                    if (settingsFeedback) setSettingsFeedback(null);
                  }}
                  className="w-full rounded-xl border border-[#E8E3D5] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#5E6B65] mb-1">XP Daily Login</label>
                <input
                  type="number"
                  min={0}
                  value={xpForm.xpDailyLogin}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : Number(e.target.value);
                    setXpForm({ ...xpForm, xpDailyLogin: val });
                    if (settingsFeedback) setSettingsFeedback(null);
                  }}
                  className="w-full rounded-xl border border-[#E8E3D5] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#5E6B65] mb-1">Auto-Ban Strikes</label>
                <input
                  type="number"
                  min={1}
                  value={xpForm.banThreshold}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : Number(e.target.value);
                    setXpForm({ ...xpForm, banThreshold: val });
                    if (settingsFeedback) setSettingsFeedback(null);
                  }}
                  className="w-full rounded-xl border border-[#E8E3D5] px-3 py-2"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="px-4 py-2 rounded-xl bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] disabled:opacity-50 min-h-[40px] inline-flex items-center justify-center"
            >
              {savingSettings ? <CircleLoader size="xs" tone="light" /> : t('common.save')}
            </button>
            {settingsFeedback && (
              <p
                className={`text-xs font-medium ${
                  settingsFeedback.type === 'error' ? 'text-[#B91C1C]' : 'text-[#0B5345]'
                }`}
              >
                {settingsFeedback.text}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 7. Announcements */}
      {tab === 'announcements' && (
        <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-4">
          <form onSubmit={handleCreateAnnouncement} className="space-y-3">
            <input
              type="text"
              required
              placeholder="Announcement title..."
              value={newAnnouncement.title}
              onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
              className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm"
            />
            <textarea
              required
              rows={2}
              placeholder="Announcement message..."
              value={newAnnouncement.message}
              onChange={(e) => setNewAnnouncement({ ...newAnnouncement, message: e.target.value })}
              className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#0B5345] text-white text-xs font-semibold min-h-[40px]"
            >
              Publish Announcement
            </button>
          </form>

          <div className="divide-y divide-[#EFECE2]">
            {announcements.map((a: Announcement) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-[#5E6B65]">{a.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteDoc(doc(db, 'announcements', a.id))}
                  className="text-[#B91C1C]"
                >
                  {t('common.delete')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 8. Group Chat Control */}
      {tab === 'groupChat' && (() => {
        const mutedMembers = users.filter((u) => isUserCurrentlyMutedInGroup(u));
        const filteredGroupUsers = users.filter((u) => {
          if (!groupUserSearch.trim()) return true;
          const q = groupUserSearch.trim().toLowerCase();
          return (
            u.name.toLowerCase().includes(q) ||
            u.numericId.includes(q) ||
            (userEmails[u.uid] || '').toLowerCase().includes(q)
          );
        });

        const renderMuteBadge = (u: UserProfile) => {
          if (!isUserCurrentlyMutedInGroup(u)) return null;
          if (isLifetimeGroupMute(u)) {
            return (
              <span className="px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] text-[10px] font-semibold">
                {t('admin.lifetimeBadge')}
              </span>
            );
          }
          return (
            <span className="px-2 py-0.5 rounded-full bg-[#FEFCE8] text-[#92400E] text-[10px] font-semibold">
              {t('admin.mutedUntilBadge', { until: formatMuteUntil(u.groupMutedUntil) })}
            </span>
          );
        };

        return (
          <div className="space-y-5">
            {/* Currently Muted Members */}
            <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#18221E] flex items-center gap-2">
                  <VolumeX className="w-4 h-4 text-[#B91C1C]" />
                  <span>
                    {t('admin.mutedMembersTitle')} ({mutedMembers.length})
                  </span>
                </h2>
              </div>

              {mutedMembers.length === 0 ? (
                <p className="text-xs text-[#5E6B65]">{t('admin.noMutedMembers')}</p>
              ) : (
                <div className="divide-y divide-[#EFECE2]">
                  {mutedMembers.map((u) => (
                    <div key={u.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#18221E]">{u.name}</span>
                        <span className="font-mono-tabular text-[#5E6B65]">#{u.numericId}</span>
                        {renderMuteBadge(u)}
                      </div>
                      <button
                        type="button"
                        disabled={muteSubmitting}
                        onClick={() => void executeGroupMute(u, 'unmute')}
                        className="px-3 py-1.5 rounded-lg bg-[#0B5345] text-white font-semibold hover:bg-[#083F35] disabled:opacity-50"
                      >
                        {t('admin.unmuteGroup')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* All Members Mute Control */}
            <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#18221E]">{t('admin.groupMembersTitle')}</h2>
              <input
                type="search"
                value={groupUserSearch}
                onChange={(e) => setGroupUserSearch(e.target.value)}
                placeholder="Search member by name, email, or 5-digit ID..."
                className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[42px]"
              />
              <div className="divide-y divide-[#EFECE2] max-h-80 overflow-y-auto">
                {filteredGroupUsers.map((u) => {
                  const isMuted = isUserCurrentlyMutedInGroup(u);
                  const isSelf = firebaseUser?.uid === u.uid;
                  const canSendGroupImg = canUserSendGroupChatImage(u, false);
                  return (
                    <div key={u.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#18221E]">{u.name}</span>
                        <span className="font-mono-tabular text-[#5E6B65]">#{u.numericId}</span>
                        <span className="font-mono-tabular text-[#5E6B65]">Lv{u.level || 1}</span>
                        {canSendGroupImg && (
                          <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#0B5345] text-[10px] font-semibold">
                            {t('admin.groupImageAllowedBadge')}
                          </span>
                        )}
                        {renderMuteBadge(u)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleGroupImagePermission(u)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold ${
                            canSendGroupImg
                              ? 'bg-[#ECFDF5] text-[#0B5345] border border-[#A7F3D0] hover:bg-[#D1FAE5]'
                              : 'border border-[#E8E3D5] text-[#18221E] hover:bg-[#FAF8F2]'
                          }`}
                        >
                          {canSendGroupImg ? (
                            <ImagePlus className="w-3.5 h-3.5" />
                          ) : (
                            <ImageOff className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {canSendGroupImg
                              ? t('admin.revokeGroupImage')
                              : t('admin.allowGroupImage')}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || muteSubmitting}
                          onClick={() => handleGroupMuteButton(u)}
                          className={`px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40 ${
                            isMuted
                              ? 'bg-[#0B5345] text-white hover:bg-[#083F35]'
                              : 'border border-[#E8E3D5] text-[#18221E] hover:bg-[#FAF8F2]'
                          }`}
                        >
                          {isMuted ? t('admin.unmuteGroup') : t('admin.muteGroup')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recent Group Messages */}
            <div className="bg-white border border-[#E8E3D5] rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#18221E]">{t('admin.recentMessagesTitle')}</h2>
                <span className="text-[11px] font-mono-tabular text-[#5E6B65]">
                  {groupMessages.length}
                </span>
              </div>
              <input
                type="search"
                value={groupMsgSearch}
                onChange={(e) => setGroupMsgSearch(e.target.value)}
                placeholder={t('admin.filterMessagesPlaceholder')}
                className="w-full rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[42px]"
              />
              {(() => {
                const needle = groupMsgSearch.trim().toLowerCase();
                const filteredMessages = groupMessages.filter((m) => {
                  if (isChatImageExpired(m)) return false;
                  if (!needle) return true;
                  return (
                    (m.senderName || '').toLowerCase().includes(needle) ||
                    (m.senderNumericId || '').toLowerCase().includes(needle) ||
                    m.senderId.toLowerCase().includes(needle) ||
                    m.text.toLowerCase().includes(needle)
                  );
                });
                if (filteredMessages.length === 0) {
                  return <p className="text-xs text-[#5E6B65] py-2">{t('admin.noMatchingMessages')}</p>;
                }
                return (
                  <div className="divide-y divide-[#EFECE2] max-h-[460px] overflow-y-auto">
                    {filteredMessages.map((m) => {
                      const senderUser = users.find((u) => u.uid === m.senderId);
                      const isMuted = senderUser ? isUserCurrentlyMutedInGroup(senderUser) : false;
                      const isSelf = m.senderId === firebaseUser?.uid;
                      const senderLabel =
                        m.senderName ||
                        senderUser?.name ||
                        (m.senderNumericId ? `ID: ${m.senderNumericId}` : m.senderId);
                      return (
                        <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="break-words">
                              <span className="font-semibold text-[#18221E]">{senderLabel}</span>
                              {m.senderNumericId && (
                                <span className="ml-1.5 font-mono-tabular text-[#5E6B65]">
                                  #{m.senderNumericId}
                                </span>
                              )}
                              <span className="text-[#18221E]">
                                : {m.text || (m.imageUrl ? '[Photo]' : '')}
                              </span>
                            </div>
                            {m.imageUrl && (
                              <img
                                src={m.imageUrl}
                                alt={t('chat.sharedPhotoAlt')}
                                className="h-14 w-14 rounded-lg object-cover border border-[#E8E3D5]"
                              />
                            )}
                            {senderUser && renderMuteBadge(senderUser)}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {senderUser && (
                              <button
                                type="button"
                                disabled={isSelf || muteSubmitting}
                                onClick={() => handleGroupMuteButton(senderUser)}
                                className={`px-2.5 py-1.5 rounded-lg font-semibold min-h-[34px] disabled:opacity-40 ${
                                  isMuted
                                    ? 'bg-[#0B5345] text-white'
                                    : 'border border-[#E8E3D5] hover:bg-[#FAF8F2]'
                                }`}
                              >
                                {isMuted ? t('admin.unmuteGroup') : t('admin.muteGroup')}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={deletingUserMsgsUid === m.senderId}
                              onClick={() => void handleDeleteAllGroupMessagesByUser(m.senderId, senderLabel)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] font-semibold hover:bg-[#FEF2F2] min-h-[34px] disabled:opacity-50"
                            >
                              {deletingUserMsgsUid === m.senderId ? (
                                <CircleLoader size="xs" />
                              ) : (
                                t('admin.deleteAllByUser')
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={deletingGroupMsgId === m.id}
                              onClick={() => void handleDeleteGroupMessage(m)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FEF2F2] text-[#B91C1C] font-semibold hover:bg-[#FEE2E2] min-h-[34px] disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t('common.delete')}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {/* Mute Duration Modal */}
      {muteModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E8E3D5] p-5 space-y-4">
            <div className="flex items-center gap-2 text-[#B91C1C]">
              <VolumeX className="w-5 h-5" />
              <h3 className="text-base font-bold text-[#18221E]">
                {t('admin.muteModalTitle')}: {muteModalUser.name}
              </h3>
            </div>
            <p className="text-xs text-[#5E6B65]">{t('admin.selectMuteDuration')}</p>

            <div className="grid grid-cols-3 gap-2 text-xs">
              {([
                { id: '1h', label: t('admin.mute1Hour') },
                { id: '1d', label: t('admin.muteDays', { count: 1 }) },
                { id: '2d', label: t('admin.muteDaysPlural', { count: 2 }) },
                { id: '3d', label: t('admin.muteDaysPlural', { count: 3 }) },
                { id: '4d', label: t('admin.muteDaysPlural', { count: 4 }) },
                { id: '5d', label: t('admin.muteDaysPlural', { count: 5 }) },
                { id: '6d', label: t('admin.muteDaysPlural', { count: 6 }) },
                { id: '7d', label: t('admin.muteDaysPlural', { count: 7 }) },
                { id: 'lifetime', label: t('admin.muteLifetime') },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMuteDurationChoice(opt.id)}
                  className={`px-2.5 py-2.5 rounded-xl font-semibold border transition-colors min-h-[42px] ${
                    muteDurationChoice === opt.id
                      ? opt.id === 'lifetime'
                        ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                        : 'bg-[#0B5345] text-white border-[#0B5345]'
                      : 'border-[#E8E3D5] text-[#18221E] hover:bg-[#FAF8F2]'
                  } ${opt.id === 'lifetime' ? 'col-span-3' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={muteSubmitting}
                onClick={() => setMuteModalUser(null)}
                className="px-4 py-2 rounded-xl border border-[#E8E3D5] text-xs font-semibold text-[#5E6B65] min-h-[40px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={muteSubmitting}
                onClick={() => void executeGroupMute(muteModalUser, muteDurationChoice)}
                className="px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-50 min-h-[40px] inline-flex items-center justify-center"
              >
                {muteSubmitting ? <CircleLoader size="xs" tone="light" /> : t('admin.confirmMute')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
