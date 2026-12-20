import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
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
} from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { auth, db } from '../firebase';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_LEVEL_THRESHOLDS,
  DEFAULT_SITE_LOGO,
  DEFAULT_SITE_NAME,
} from '../constants/keralaDistricts';
import {
  calculateLevelFromXp,
  checkClientRateLimit,
  DEFAULT_GAMIFICATION_SETTINGS,
} from '../utils/moderation';
import { cleanupInactiveUsersClient } from '../utils/inactiveCleanup';
import { runBackgroundExpiredChatImageCleanup } from '../utils/chatImageCleanup';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { syncPwaBrandingAssets } from '../utils/pwaBranding';
import { toMillis } from '../components/MessageTicks';
import type {
  Announcement,
  BrandingSettings,
  CategoryItem,
  GamificationSettings,
  KeywordItem,
  LanguageCode,
  ModerationSettings,
  UserProfile,
} from '../types';

const BOOTSTRAP_ADMIN_EMAIL = 'ubphotography6@gmail.com';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileLoaded: boolean;
  isAdmin: boolean;
  bannedReason: string | null;
  categories: CategoryItem[];
  keywords: KeywordItem[];
  announcements: Announcement[];
  blockedUserIds: Set<string>;
  blockedByUserIds: Set<string>;
  gamification: GamificationSettings;
  moderationSettings: ModerationSettings;
  branding: BrandingSettings;
  unreadNotifications: number;
  unreadPrivateChats: number;
  unreadGroupChats: number;
  chatHeader: {
    title: string;
    subtitle?: string;
    to?: string;
    backTo?: string;
  } | null;
  setChatHeader: (
    header: {
      title: string;
      subtitle?: string;
      to?: string;
      backTo?: string;
    } | null
  ) => void;
  markGroupChatRead: (latestMsgMs?: number, msgIds?: string[]) => void;
  setGroupChatOpen: (open: boolean) => void;
  setActivePrivateChatId: (chatId: string | null) => void;
  awardActivityXp: (deltaXp: number, cooldownKey?: string, cooldownMs?: number) => Promise<void>;
  switchLanguage: (lang: LanguageCode) => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { i18n } = useTranslation();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [rawPublicProfile, setRawPublicProfile] = useState<UserProfile | null>(null);
  const [userPrivateLoc, setUserPrivateLoc] = useState<{ district: string; city: string } | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [bannedReason, setBannedReason] = useState<string | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>(DEFAULT_CATEGORIES);
  const [keywords, setKeywords] = useState<KeywordItem[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const [blockedByUserIds, setBlockedByUserIds] = useState<Set<string>>(new Set());
  const [gamification, setGamification] = useState<GamificationSettings>(DEFAULT_GAMIFICATION_SETTINGS);
  const [moderationSettings, setModerationSettings] = useState<ModerationSettings>({ banThreshold: 3 });
  const [branding, setBranding] = useState<BrandingSettings>({
    siteName: DEFAULT_SITE_NAME,
    logoUrl: DEFAULT_SITE_LOGO,
  });
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [privateChatDocs, setPrivateChatDocs] = useState<
    Array<{
      id: string;
      participants: string[];
      unreadCounts?: Record<string, number>;
      lastMessageAtMs: number;
      lastMessageSenderId: string;
      myDeliveredMs: number;
    }>
  >([]);
  const [groupChatMsgs, setGroupChatMsgs] = useState<
    Array<{ id: string; senderId: string; createdAtMs: number }>
  >([]);
  const [groupLastReadMs, setGroupLastReadMs] = useState<number>(0);
  const [receiptLastReadMs, setReceiptLastReadMs] = useState<number>(0);
  const [seenGroupTick, setSeenGroupTick] = useState<number>(0);
  const [isGroupChatOpen, setIsGroupChatOpen] = useState<boolean>(false);
  const [activePrivateChatId, setActivePrivateChatId] = useState<string | null>(null);
  const [chatHeader, setChatHeader] = useState<{
    title: string;
    subtitle?: string;
    to?: string;
    backTo?: string;
  } | null>(null);
  const isGroupChatOpenRef = useRef<boolean>(false);
  const groupChatMsgsRef = useRef<Array<{ id: string; senderId: string; createdAtMs: number }>>([]);
  const groupLastReadMsRef = useRef<number>(0);
  const seenGroupMsgIdsRef = useRef<Set<string>>(new Set());
  const deliveredPrivateAckRef = useRef<Map<string, number>>(new Map());
  const deliveredGroupAckMsRef = useRef<number>(0);
  const rawPublicProfileRef = useRef<UserProfile | null>(null);
  const gamificationRef = useRef<GamificationSettings>(DEFAULT_GAMIFICATION_SETTINGS);
  const lastInteractionAtRef = useRef<number>(Date.now());

  useEffect(() => {
    rawPublicProfileRef.current = rawPublicProfile;
  }, [rawPublicProfile]);

  useEffect(() => {
    gamificationRef.current = gamification;
  }, [gamification]);

  const checkAdminStatus = useCallback(async (user: FirebaseUser) => {
    try {
      if (user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) {
        setIsAdmin(true);
        return;
      }
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      setIsAdmin(adminSnap.exists());
    } catch {
      setIsAdmin(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    await user.reload().catch(() => {});
    const currentUser = auth.currentUser || user;
    setFirebaseUser(currentUser);
    await checkAdminStatus(currentUser);
    const [snap, privSnap] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'userPrivate', currentUser.uid)).catch(() => null),
    ]);
    if (snap.exists()) {
      const base = snap.data() as UserProfile;
      const priv = privSnap && privSnap.exists() ? privSnap.data() : null;
      setUserPrivateLoc(
        priv
          ? {
              district: String(priv.district || ''),
              city: String(priv.city || ''),
            }
          : null
      );
      setRawPublicProfile(base);
    } else {
      setRawPublicProfile(null);
    }
    setProfileLoaded(true);
  }, [checkAdminStatus]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setRawPublicProfile(null);
        setUserPrivateLoc(null);
        setIsAdmin(false);
        setBlockedUserIds(new Set());
        setBlockedByUserIds(new Set());
        setUnreadNotifications(0);
        setPrivateChatDocs([]);
        setGroupChatMsgs([]);
        groupChatMsgsRef.current = [];
        setGroupLastReadMs(0);
        groupLastReadMsRef.current = 0;
        setReceiptLastReadMs(0);
        seenGroupMsgIdsRef.current = new Set();
        setSeenGroupTick((n) => n + 1);
        setIsGroupChatOpen(false);
        isGroupChatOpenRef.current = false;
        setActivePrivateChatId(null);
        deliveredPrivateAckRef.current.clear();
        deliveredGroupAckMsRef.current = 0;
        setProfileLoaded(true);
        setAuthReady(true);
        return;
      }
      if (!user.emailVerified) {
        setProfileLoaded(true);
        setAuthReady(true);
        return;
      }
      setProfileLoaded(false);
      const savedRead = Number(localStorage.getItem(`bm_group_last_read_${user.uid}`) || '0');
      const validRead = Number.isFinite(savedRead) && savedRead > 0 ? savedRead : 0;
      const savedDelivered = Number(localStorage.getItem(`bm_group_last_delivered_${user.uid}`) || '0');
      const validDelivered = Number.isFinite(savedDelivered) && savedDelivered > 0 ? savedDelivered : 0;
      let savedSeenIds: string[] = [];
      try {
        const rawSeen = localStorage.getItem(`bm_group_seen_ids_${user.uid}`);
        const parsed = rawSeen ? JSON.parse(rawSeen) : [];
        if (Array.isArray(parsed)) {
          savedSeenIds = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
        }
      } catch {
        savedSeenIds = [];
      }
      seenGroupMsgIdsRef.current = new Set(savedSeenIds.slice(-150));
      setSeenGroupTick((n) => n + 1);
      setGroupLastReadMs(validRead);
      groupLastReadMsRef.current = validRead;
      setReceiptLastReadMs(0);
      deliveredGroupAckMsRef.current = Math.max(validRead, validDelivered);
      await checkAdminStatus(user);
      setAuthReady(true);
    });
    return unsub;
  }, [checkAdminStatus]);

  // Live listener on public branding settings (logo & site name) — available pre-login and post-login
  useEffect(() => {
    const unsubBranding = onSnapshot(
      doc(db, 'settings', 'branding'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<BrandingSettings>;
          const rawSiteName = String(data.siteName || '').trim();
          const resolvedSiteName =
            !rawSiteName || rawSiteName.toLowerCase() === 'bahrain malayali'
              ? DEFAULT_SITE_NAME
              : rawSiteName;
          const rawLogoUrl = String(data.logoUrl || '').trim();
          const rawUpdatedAt = (data as { updatedAt?: { toMillis?: () => number } }).updatedAt;
          const updatedAtMs =
            rawUpdatedAt && typeof rawUpdatedAt.toMillis === 'function' ? rawUpdatedAt.toMillis() : 0;
          const logoRolloutMs = Date.parse('2026-12-20T05:50:00Z');
          const useNewDefaultLogo =
            !rawLogoUrl ||
            rawLogoUrl.includes('Gemini_Generated_Image_ajigiuajigiuajig_ba535630') ||
            rawLogoUrl.includes('png_9564fad5') ||
            (updatedAtMs > 0 && updatedAtMs < logoRolloutMs);
          setBranding({
            siteName: resolvedSiteName,
            logoUrl: useNewDefaultLogo ? DEFAULT_SITE_LOGO : rawLogoUrl,
            logoPublicId: useNewDefaultLogo
              ? undefined
              : data.logoPublicId
                ? String(data.logoPublicId)
                : undefined,
          });
        } else {
          setBranding({ siteName: DEFAULT_SITE_NAME, logoUrl: DEFAULT_SITE_LOGO });
        }
      },
      () => {}
    );
    return unsubBranding;
  }, []);

  // Sync browser tab title, app icon, and PWA manifest dynamically with admin branding settings
  useEffect(() => {
    void syncPwaBrandingAssets(branding);
  }, [branding]);

  // Live listener on current user profile + Ban Enforcement + Daily Login XP
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    let publicSettled = false;
    let privateSettled = false;

    const markSettledIfReady = () => {
      if (publicSettled && privateSettled) {
        setProfileLoaded(true);
      }
    };

    const unsub = onSnapshot(
      userRef,
      async (snap) => {
        if (!snap.exists()) {
          setRawPublicProfile(null);
          publicSettled = true;
          privateSettled = true;
          setProfileLoaded(true);
          return;
        }
        const data = snap.data() as UserProfile;

        // Enforce Ban Gate immediately
        if (data.isBanned) {
          setBannedReason(data.banReason || 'Community guideline violation');
          setRawPublicProfile(null);
          publicSettled = true;
          privateSettled = true;
          setProfileLoaded(true);
          await signOut(auth);
          return;
        }

        setBannedReason(null);
        const privSnap = await getDoc(doc(db, 'userPrivate', uid)).catch(() => null);
        if (privSnap && privSnap.exists()) {
          const priv = privSnap.data();
          setUserPrivateLoc({
            district: String(priv.district || ''),
            city: String(priv.city || ''),
          });
        }
        privateSettled = true;
        setRawPublicProfile(data);
        publicSettled = true;
        markSettledIfReady();

        // Ensure app stays in full English
        if (i18n.language !== 'en') {
          i18n.changeLanguage('en');
          localStorage.setItem('bm_lang', 'en');
        }

        // Daily Login XP check (at most once per calendar day) + keep lastSeen fresh every 30 min
        const today = new Date().toISOString().slice(0, 10);
        const lastTouchKey = `bm_last_seen_touch_${uid}`;
        const lastTouchMs = Number(localStorage.getItem(lastTouchKey) || '0');
        const shouldTouchLastSeen = Date.now() - lastTouchMs > 30 * 60 * 1000;

        if (firebaseUser.emailVerified && data.lastDailyLogin !== today) {
          const newXp = (data.xp || 0) + (gamification.xpDailyLogin || 10);
          const { level } = calculateLevelFromXp(
            newXp,
            gamification.levelThresholds,
            data.level || 1
          );
          localStorage.setItem(lastTouchKey, String(Date.now()));
          updateDoc(userRef, {
            xp: newXp,
            level,
            lastDailyLogin: today,
            isOnline: true,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else if (firebaseUser.emailVerified && shouldTouchLastSeen) {
          localStorage.setItem(lastTouchKey, String(Date.now()));
          updateDoc(userRef, {
            isOnline: true,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      },
      (error) => {
        publicSettled = true;
        privateSettled = true;
        setProfileLoaded(true);
        const code = (error as { code?: string })?.code;
        if (code === 'permission-denied') {
          handleFirestoreError(error, OperationType.GET, `users/${uid}`);
        }
      }
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'userPrivate', uid),
      (privSnap) => {
        if (privSnap.exists()) {
          const priv = privSnap.data();
          setUserPrivateLoc({
            district: String(priv.district || ''),
            city: String(priv.city || ''),
          });
        } else {
          setUserPrivateLoc(null);
        }
        privateSettled = true;
        markSettledIfReady();
      },
      () => {
        privateSettled = true;
        markSettledIfReady();
      }
    );

    return () => {
      unsub();
      unsubPrivate();
    };
  }, [authReady, firebaseUser, gamification.levelThresholds, gamification.xpDailyLogin, i18n]);

  const profile = useMemo<UserProfile | null>(() => {
    if (!rawPublicProfile) return null;
    const resolvedDistrict =
      (userPrivateLoc?.district && userPrivateLoc.district !== 'private'
        ? userPrivateLoc.district
        : '') ||
      (rawPublicProfile.district && rawPublicProfile.district !== 'private'
        ? rawPublicProfile.district
        : '');
    const resolvedCity = userPrivateLoc?.city || rawPublicProfile.city || '';
    return {
      ...rawPublicProfile,
      district: resolvedDistrict || rawPublicProfile.district,
      city: resolvedCity,
    };
  }, [rawPublicProfile, userPrivateLoc]);

  // Load Categories, Keywords, Announcements, Settings, Blocks, Notifications when signed in
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;

    // Categories
    const unsubCats = onSnapshot(
      query(collection(db, 'categories'), orderBy('order', 'asc'), limit(30)),
      (snap) => {
        if (!snap.empty) {
          setCategories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryItem, 'id'>) })));
        } else {
          setCategories(DEFAULT_CATEGORIES);
        }
      },
      () => setCategories(DEFAULT_CATEGORIES)
    );

    // Keywords
    const unsubKw = onSnapshot(
      query(collection(db, 'keywords'), limit(200)),
      (snap) => {
        setKeywords(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KeywordItem, 'id'>) })));
      },
      () => {}
    );

    // Active Announcements
    const unsubAnn = onSnapshot(
      query(collection(db, 'announcements'), where('active', '==', true), limit(5)),
      (snap) => {
        setAnnouncements(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) })));
      },
      () => {}
    );

    // Blocks (who I blocked & who blocked me)
    const unsubBlockedByMe = onSnapshot(
      query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(200)),
      (snap) => {
        setBlockedUserIds(new Set(snap.docs.map((d) => String(d.data().blockedId))));
      },
      () => {}
    );

    const unsubBlockedMe = onSnapshot(
      query(collection(db, 'blocks'), where('blockedId', '==', uid), limit(200)),
      (snap) => {
        setBlockedByUserIds(new Set(snap.docs.map((d) => String(d.data().blockerId))));
      },
      () => {}
    );

    // Unread Notifications count
    const unsubNotifs = onSnapshot(
      query(collection(db, 'users', uid, 'notifications'), where('read', '==', false), limit(30)),
      (snap) => {
        setUnreadNotifications(snap.size);
      },
      () => {}
    );

    // Private chats listener for real-time unread counts & delivery sync
    const unsubPrivateChats = onSnapshot(
      query(collection(db, 'chats'), where('participants', 'array-contains', uid), limit(50)),
      (snap) => {
        setPrivateChatDocs(
          snap.docs.map((d) => {
            const data = d.data() as {
              participants?: string[];
              unreadCounts?: Record<string, number>;
              lastMessageAt?: Parameters<typeof toMillis>[0];
              lastMessageSenderId?: string;
              lastDeliveredAt?: Record<string, Parameters<typeof toMillis>[0]>;
            };
            return {
              id: d.id,
              participants: Array.isArray(data.participants) ? data.participants : [],
              unreadCounts: data.unreadCounts,
              lastMessageAtMs: toMillis(data.lastMessageAt),
              lastMessageSenderId: String(data.lastMessageSenderId || ''),
              myDeliveredMs: toMillis(data.lastDeliveredAt?.[uid]),
            };
          })
        );
      },
      () => {}
    );

    // Live settings listeners (gamification & moderation)
    const unsubGamification = onSnapshot(
      doc(db, 'settings', 'gamification'),
      (snap) => {
        if (!snap.exists()) return;
        const val = snap.data() as Partial<GamificationSettings>;
        const loadedThresholds =
          Array.isArray(val.levelThresholds) &&
          val.levelThresholds.length >= DEFAULT_LEVEL_THRESHOLDS.length
            ? val.levelThresholds
            : DEFAULT_LEVEL_THRESHOLDS;
        setGamification({
          xpPost: val.xpPost ?? 20,
          xpComment: val.xpComment ?? 5,
          xpLikeReceived: val.xpLikeReceived ?? 3,
          xpDailyLogin: val.xpDailyLogin ?? 10,
          levelThresholds: loadedThresholds,
        });
      },
      () => {}
    );

    const unsubModeration = onSnapshot(
      doc(db, 'settings', 'moderation'),
      (snap) => {
        if (!snap.exists()) return;
        const val = snap.data() as Partial<ModerationSettings>;
        setModerationSettings({ banThreshold: val.banThreshold ?? 3 });
      },
      () => {}
    );

    return () => {
      unsubCats();
      unsubKw();
      unsubAnn();
      unsubBlockedByMe();
      unsubBlockedMe();
      unsubNotifs();
      unsubPrivateChats();
      unsubGamification();
      unsubModeration();
    };
  }, [authReady, firebaseUser]);

  const recordSeenGroupMsgs = useCallback(
    (uid: string, ids: string[], minReadMs?: number) => {
      let seenChanged = false;
      for (const id of ids) {
        if (id && !seenGroupMsgIdsRef.current.has(id)) {
          seenGroupMsgIdsRef.current.add(id);
          seenChanged = true;
        }
      }
      if (seenChanged) {
        if (seenGroupMsgIdsRef.current.size > 150) {
          seenGroupMsgIdsRef.current = new Set(Array.from(seenGroupMsgIdsRef.current).slice(-150));
        }
        try {
          localStorage.setItem(
            `bm_group_seen_ids_${uid}`,
            JSON.stringify(Array.from(seenGroupMsgIdsRef.current))
          );
        } catch {
          // Ignore storage quota errors
        }
        setSeenGroupTick((n) => n + 1);
      }

      if (typeof minReadMs === 'number' && minReadMs > groupLastReadMsRef.current) {
        groupLastReadMsRef.current = minReadMs;
        setGroupLastReadMs(minReadMs);
        localStorage.setItem(`bm_group_last_read_${uid}`, String(minReadMs));
      }
    },
    []
  );

  // Group chat messages & receipt listener (scoped to >= user join time for non-admins)
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) return;
    const uid = firebaseUser.uid;
    const createdAtVal = rawPublicProfile?.createdAt;
    const hasCreatedAtTs = Boolean(
      createdAtVal &&
        typeof createdAtVal === 'object' &&
        'toMillis' in createdAtVal &&
        typeof (createdAtVal as { toMillis?: unknown }).toMillis === 'function'
    );
    if (!isAdmin && !hasCreatedAtTs) return;

    const unsubReceipt = onSnapshot(
      doc(db, 'groupChat', 'main', 'receipts', uid),
      (snap) => {
        if (!snap.exists()) return;
        const readMs = toMillis(snap.data()?.lastReadAt);
        if (readMs > 0) {
          setReceiptLastReadMs((prev) => Math.max(prev, readMs));
        }
      },
      () => {}
    );

    const groupMsgQuery = isAdmin
      ? query(collection(db, 'groupChat', 'main', 'messages'), orderBy('createdAt', 'desc'), limit(80))
      : query(
          collection(db, 'groupChat', 'main', 'messages'),
          where('createdAt', '>=', createdAtVal),
          orderBy('createdAt', 'desc'),
          limit(80)
        );

    const unsubGroupChat = onSnapshot(
      groupMsgQuery,
      (snap) => {
        const mapped = snap.docs.map((d) => {
          const data = d.data() as {
            senderId?: string;
            createdAt?: { toMillis?: () => number } | null;
          };
          const createdAtMs =
            data.createdAt && typeof data.createdAt.toMillis === 'function'
              ? data.createdAt.toMillis()
              : 0;
          return {
            id: d.id,
            senderId: String(data.senderId || ''),
            createdAtMs,
          };
        });
        groupChatMsgsRef.current = mapped;
        setGroupChatMsgs(mapped);
        if (isGroupChatOpenRef.current) {
          const latestMs = mapped.reduce((max, m) => Math.max(max, m.createdAtMs), Date.now());
          recordSeenGroupMsgs(
            uid,
            mapped.map((m) => m.id),
            latestMs
          );
        }
      },
      () => {}
    );

    return () => {
      unsubReceipt();
      unsubGroupChat();
    };
  }, [authReady, firebaseUser?.uid, isAdmin, rawPublicProfile?.createdAt, recordSeenGroupMsgs]);

  // Acknowledge delivery (2 gray ticks) for private chats received while signed in
  useEffect(() => {
    if (!firebaseUser?.emailVerified || !profile || profile.isBanned) return;
    const uid = firebaseUser.uid;

    privateChatDocs.forEach((chat) => {
      if (chat.id === activePrivateChatId) return;
      if (chat.lastMessageAtMs <= 0) return;
      const isIncoming =
        (chat.unreadCounts?.[uid] || 0) > 0 ||
        (chat.lastMessageSenderId !== '' && chat.lastMessageSenderId !== uid);
      if (!isIncoming) return;
      if (chat.lastMessageAtMs <= chat.myDeliveredMs) return;
      if (deliveredPrivateAckRef.current.get(chat.id) === chat.lastMessageAtMs) return;

      deliveredPrivateAckRef.current.set(chat.id, chat.lastMessageAtMs);
      updateDoc(doc(db, 'chats', chat.id), {
        [`lastDeliveredAt.${uid}`]: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    });
  }, [firebaseUser, profile, privateChatDocs, activePrivateChatId]);

  // Acknowledge delivery (2 gray ticks) for group chat messages received while signed in
  useEffect(() => {
    if (!firebaseUser?.emailVerified || !profile || profile.isBanned || isGroupChatOpen) return;
    const uid = firebaseUser.uid;
    const latestOtherMsgMs = groupChatMsgs.reduce((max, m) => {
      if (!m.senderId || m.senderId === uid) return max;
      return Math.max(max, m.createdAtMs);
    }, 0);

    if (latestOtherMsgMs > deliveredGroupAckMsRef.current) {
      deliveredGroupAckMsRef.current = latestOtherMsgMs;
      localStorage.setItem(`bm_group_last_delivered_${uid}`, String(latestOtherMsgMs));
      setDoc(
        doc(db, 'groupChat', 'main', 'receipts', uid),
        {
          uid,
          lastDeliveredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }
  }, [firebaseUser, profile, groupChatMsgs, isGroupChatOpen]);

  const markGroupChatRead = useCallback(
    (latestMsgMs?: number, msgIds?: string[]) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      const maxFromDocs = groupChatMsgsRef.current.reduce(
        (max, m) => Math.max(max, m.createdAtMs),
        0
      );
      const nextMs = Math.max(Date.now(), latestMsgMs || 0, maxFromDocs);
      const combinedIds = [
        ...groupChatMsgsRef.current.map((m) => m.id),
        ...(msgIds || []),
      ];
      recordSeenGroupMsgs(uid, combinedIds, nextMs);
    },
    [firebaseUser?.uid, recordSeenGroupMsgs]
  );

  const setGroupChatOpen = useCallback((open: boolean) => {
    isGroupChatOpenRef.current = open;
    setIsGroupChatOpen(open);
  }, []);

  const awardActivityXp = useCallback(
    async (deltaXp: number, cooldownKey?: string, cooldownMs = 0) => {
      if (deltaXp <= 0) return;
      const user = auth.currentUser;
      const currentProfile = rawPublicProfileRef.current;
      if (!user || !user.emailVerified || !currentProfile || currentProfile.isBanned) return;
      if (cooldownKey && cooldownMs > 0 && !checkClientRateLimit(cooldownKey, 1, cooldownMs)) {
        return;
      }
      const currentXp = currentProfile.xp || 0;
      const currentLevel = currentProfile.level || 1;
      const nextXp = currentXp + deltaXp;
      const { level } = calculateLevelFromXp(
        nextXp,
        gamificationRef.current.levelThresholds,
        currentLevel
      );
      rawPublicProfileRef.current = { ...currentProfile, xp: nextXp, level };
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          xp: nextXp,
          level,
          isOnline: true,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking activity XP write
      }
    },
    []
  );

  // Award +5 XP every active minute while tab is visible and user interacted recently
  useEffect(() => {
    if (!authReady || !firebaseUser?.emailVerified) return;

    lastInteractionAtRef.current = Date.now();
    const markActive = () => {
      lastInteractionAtRef.current = Date.now();
    };

    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('scroll', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    document.addEventListener('visibilitychange', markActive);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInteractionAtRef.current > 90_000) return;
      awardActivityXp(5);
    }, 60_000);

    return () => {
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('scroll', markActive);
      window.removeEventListener('touchstart', markActive);
      document.removeEventListener('visibilitychange', markActive);
      window.clearInterval(intervalId);
    };
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, awardActivityXp]);

  // Background auto-removal of member profiles & details inactive for > 6 months (runs every 12h when an Admin is signed in)
  useEffect(() => {
    if (!authReady || !firebaseUser?.emailVerified || !isAdmin) return;
    const cleanupKey = 'bm_inactive_user_cleanup_ts';
    const lastRun = Number(localStorage.getItem(cleanupKey) || '0');
    if (Date.now() - lastRun < 12 * 60 * 60 * 1000) return;
    localStorage.setItem(cleanupKey, String(Date.now()));
    void cleanupInactiveUsersClient({ currentUid: firebaseUser.uid, maxDeletes: 20 });
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, isAdmin]);

  // Background auto-removal of chat images older than 1 day (24h) from Cloudinary & Firestore
  useEffect(() => {
    if (!authReady || !firebaseUser?.emailVerified) return;
    const key = `bm_chat_img_cleanup_${firebaseUser.uid}`;
    const lastRun = Number(localStorage.getItem(key) || '0');
    if (Date.now() - lastRun < 15 * 60 * 1000) return;
    localStorage.setItem(key, String(Date.now()));
    const chatIds = privateChatDocs.map((c) => c.id);
    void runBackgroundExpiredChatImageCleanup(chatIds);
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, privateChatDocs]);

  const unreadPrivateChats = useMemo(() => {
    if (!firebaseUser) return 0;
    const uid = firebaseUser.uid;
    return privateChatDocs.reduce((total, chat) => {
      if (chat.id === activePrivateChatId) return total;
      const partnerId = chat.participants.find((id) => id !== uid) || '';
      if (partnerId && (blockedUserIds.has(partnerId) || blockedByUserIds.has(partnerId))) {
        return total;
      }
      const count = Number(chat.unreadCounts?.[uid] || 0);
      return total + (Number.isFinite(count) && count > 0 ? count : 0);
    }, 0);
  }, [firebaseUser, privateChatDocs, activePrivateChatId, blockedUserIds, blockedByUserIds]);

  const unreadGroupChats = useMemo(() => {
    if (!firebaseUser || isGroupChatOpen) return 0;
    const uid = firebaseUser.uid;
    const userJoinedAtMs = isAdmin ? 0 : toMillis(rawPublicProfile?.createdAt);
    const effectiveLastReadMs = Math.max(userJoinedAtMs, receiptLastReadMs, groupLastReadMs);
    return groupChatMsgs.reduce((count, msg) => {
      if (!msg.senderId || msg.senderId === uid) return count;
      if (blockedUserIds.has(msg.senderId) || blockedByUserIds.has(msg.senderId)) return count;
      if (seenGroupMsgIdsRef.current.has(msg.id)) return count;
      if (msg.createdAtMs <= 0 || msg.createdAtMs <= effectiveLastReadMs) return count;
      return count + 1;
    }, 0);
  }, [
    firebaseUser,
    isAdmin,
    rawPublicProfile?.createdAt,
    isGroupChatOpen,
    groupChatMsgs,
    blockedUserIds,
    blockedByUserIds,
    receiptLastReadMs,
    groupLastReadMs,
    seenGroupTick,
  ]);

  const switchLanguage = useCallback(
    async (_lang: LanguageCode) => {
      await i18n.changeLanguage('en');
      localStorage.setItem('bm_lang', 'en');
      if (firebaseUser && profile && profile.language !== 'en') {
        try {
          await updateDoc(doc(db, 'users', firebaseUser.uid), {
            language: 'en',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
        }
      }
    },
    [firebaseUser, i18n, profile]
  );

  const logout = useCallback(async () => {
    if (firebaseUser && profile) {
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          isOnline: false,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking on logout
      }
    }
    await signOut(auth);
  }, [firebaseUser, profile]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        profileLoaded,
        isAdmin,
        bannedReason,
        categories,
        keywords,
        announcements,
        blockedUserIds,
        blockedByUserIds,
        gamification,
        moderationSettings,
        branding,
        unreadNotifications,
        unreadPrivateChats,
        unreadGroupChats,
        chatHeader,
        setChatHeader,
        markGroupChatRead,
        setGroupChatOpen,
        setActivePrivateChatId,
        awardActivityXp,
        switchLanguage,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
