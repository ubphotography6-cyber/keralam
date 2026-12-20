import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  where,
} from 'firebase/firestore';
import { Clock, Loader2, Lock, MessageSquare, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { MIN_FIRST_PRIVATE_CHAT_LEVEL } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { MessageTicks, toMillis, type MessageTickStatus } from '../components/MessageTicks';
import { CircleLoader } from '../components/CircleLoader';
import { usePWAInstallBannerVisible } from '../components/PWAInstallButton';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { getAvatarColorClass, getInitials } from '../utils/avatarColors';
import type { PrivateChat, UserProfile } from '../types';

export const ChatListPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    firebaseUser,
    profile,
    isAdmin,
    blockedUserIds,
    blockedByUserIds,
    unreadGroupChats,
    branding,
  } = useAuth();

  const canInitiateNewPrivateChat =
    isAdmin || (profile?.level || 1) >= MIN_FIRST_PRIVATE_CHAT_LEVEL;

  const installBannerVisible = usePWAInstallBannerVisible();
  const [chats, setChats] = useState<PrivateChat[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Direct online new user finder state (chat-only FAB Search)
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverNotice, setDiscoverNotice] = useState<{
    text: string;
    showSettingsLink?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;

    const q = query(
      collection(db, 'chats'),
      where('participants', 'array-contains', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setChats(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PrivateChat, 'id'>) })));
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'chats');
      }
    );

    getDocs(query(collection(db, 'users'), where('isBanned', '==', false), limit(60)))
      .then((snap) => {
        setMembers(
          snap.docs
            .map((d) => d.data() as UserProfile)
            .filter((u) => u.uid !== uid)
        );
      })
      .catch(() => {});

    return unsub;
  }, [firebaseUser]);

  useEffect(() => {
    if (!discoverNotice) return;
    const timer = window.setTimeout(() => setDiscoverNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [discoverNotice]);

  const chattedUserIds = useMemo(() => {
    const ids = new Set<string>();
    chats.forEach((c) => {
      if (c.lastMessageSenderId || c.lastMessage) {
        c.participants.forEach((pid) => {
          if (pid !== firebaseUser?.uid) ids.add(pid);
        });
      }
    });
    return ids;
  }, [chats, firebaseUser?.uid]);

  const startOrOpenChat = useCallback(
    async (target: UserProfile) => {
      if (!firebaseUser || !profile) return;
      setErrorMsg(null);

      if (blockedUserIds.has(target.uid) || blockedByUserIds.has(target.uid)) {
        setErrorMsg(t('chat.messageBlocked'));
        return;
      }
      if (target.whoCanMessage === 'nobody') {
        setErrorMsg(t('chat.messageBlocked'));
        return;
      }

      const sorted = [firebaseUser.uid, target.uid].sort();
      const chatId = `${sorted[0]}_${sorted[1]}`;
      const existingActiveChat = chats.find(
        (c) => c.id === chatId && Boolean(c.lastMessageSenderId)
      );
      if (existingActiveChat) {
        navigate(`/chats/${chatId}`);
        return;
      }

      if (!canInitiateNewPrivateChat) {
        setErrorMsg(
          t('chat.firstMessageMinLevelError', {
            required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
            current: profile.level || 1,
          })
        );
        return;
      }

      try {
        await setDoc(
          doc(db, 'chats', chatId),
          {
            chatId,
            participants: sorted,
            participantNames: {
              [firebaseUser.uid]: profile.name,
              [target.uid]: target.name,
            },
            participantAvatars: {
              [firebaseUser.uid]: profile.avatarUrl || '',
              [target.uid]: target.avatarUrl || '',
            },
            unreadCounts: {
              [firebaseUser.uid]: 0,
              [target.uid]: 0,
            },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        navigate(`/chats/${chatId}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
      }
    },
    [
      firebaseUser,
      profile,
      blockedUserIds,
      blockedByUserIds,
      chats,
      canInitiateNewPrivateChat,
      navigate,
      t,
    ]
  );

  const handleFindAndOpenChat = useCallback(async () => {
    if (!firebaseUser || !profile || discoverLoading || loading) return;
    setErrorMsg(null);
    setDiscoverNotice(null);

    if (!canInitiateNewPrivateChat) {
      setDiscoverNotice({
        text: t('chat.firstMessageMinLevelError', {
          required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
          current: profile.level || 1,
        }),
      });
      return;
    }

    setDiscoverLoading(true);
    try {
      const [usersSnap, privSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('isBanned', '==', false), limit(150))),
        getDoc(doc(db, 'userPrivate', firebaseUser.uid)).catch(() => null),
      ]);

      let genderFilter: 'all' | 'male' | 'female' | 'other' = 'all';
      let minAge = 18;
      let maxAge = 120;

      if (privSnap && privSnap.exists()) {
        const priv = privSnap.data();
        if (
          priv.discoverGender === 'all' ||
          priv.discoverGender === 'male' ||
          priv.discoverGender === 'female' ||
          priv.discoverGender === 'other'
        ) {
          genderFilter = priv.discoverGender;
        }
        if (typeof priv.discoverMinAge === 'number' && priv.discoverMinAge >= 18) {
          minAge = priv.discoverMinAge;
        }
        if (typeof priv.discoverMaxAge === 'number' && priv.discoverMaxAge >= 18) {
          maxAge = priv.discoverMaxAge;
        }
      }

      const list = usersSnap.docs
        .map((d) => d.data() as UserProfile)
        .filter((u) => u.uid !== firebaseUser.uid);
      setMembers(list);

      const hasCustomAgeRange = minAge > 18 || maxAge < 120;
      const candidates = list.filter((u) => {
        if (!u.isOnline || u.hideOnlineStatus) return false;
        if (chattedUserIds.has(u.uid)) return false;
        if (blockedUserIds.has(u.uid) || blockedByUserIds.has(u.uid)) return false;
        if (u.whoCanMessage === 'nobody') return false;
        if (genderFilter !== 'all' && u.gender !== genderFilter) return false;
        if (hasCustomAgeRange) {
          if (typeof u.age !== 'number' || !Number.isFinite(u.age)) return false;
          if (u.age < minAge || u.age > maxAge) return false;
        }
        return true;
      });

      if (candidates.length === 0) {
        setDiscoverNotice({
          text: 'No new online users match your Settings.',
          showSettingsLink: true,
        });
        return;
      }

      const match = candidates[Math.floor(Math.random() * candidates.length)];
      await startOrOpenChat(match);
    } catch {
      setDiscoverNotice({
        text: 'Could not find an online user right now. Please try again.',
      });
    } finally {
      setDiscoverLoading(false);
    }
  }, [
    firebaseUser,
    profile,
    discoverLoading,
    loading,
    canInitiateNewPrivateChat,
    chattedUserIds,
    blockedUserIds,
    blockedByUserIds,
    startOrOpenChat,
    t,
  ]);

  const filteredMembers = memberSearch.trim()
    ? members.filter((m) => {
        if (blockedUserIds.has(m.uid) || blockedByUserIds.has(m.uid)) return false;
        const q = memberSearch.trim().toLowerCase();
        return m.name.toLowerCase().includes(q) || m.numericId.includes(q);
      })
    : [];

  return (
    <div className="w-full max-w-6xl mx-auto min-w-0 space-y-4 lg:space-y-5">
      {/* Screen Heading (matches Chats mockup) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <h1 className="fluid-page-title font-extrabold tracking-tight text-[#18221E]">
          {t('nav.chats')}
        </h1>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8C6D1F] bg-[#EFECE2] px-3 py-1 rounded-full shrink-0">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{t('chat.autoClearNotice')}</span>
          <span className="sm:hidden">7d auto-clear</span>
        </span>
      </div>

      {/* Adaptive 2-column workspace on tablet/desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,390px)_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
      <div className="space-y-4 min-w-0">

      {/* Search Members by Name or 5-Digit ID to Start Chat */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#5E6B65] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Search member by name or 5-digit ID (e.g. 10001)..."
            className="w-full pl-11 pr-4 py-2.5 rounded-full bg-[#EFECE2] border border-transparent text-[#18221E] placeholder:text-[#6D7872] text-base sm:text-sm min-h-[44px] focus:outline-none focus:bg-white focus:border-[#0B5345] transition-colors"
          />
        </div>

        {errorMsg && (
          <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-2xl px-3.5 py-2">
            {errorMsg}
          </p>
        )}

        {filteredMembers.length > 0 && (
          <div className="bg-white border border-[#E8E3D5] rounded-3xl divide-y divide-[#F0ECE0] overflow-hidden shadow-[0_2px_10px_rgba(11,83,69,0.04)]">
            {filteredMembers.slice(0, 8).map((member) => {
              const hasActiveChat = chats.some(
                (c) => c.participants.includes(member.uid) && Boolean(c.lastMessageSenderId)
              );
              const isLocked = !canInitiateNewPrivateChat && !hasActiveChat;
              return (
                <div key={member.uid} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {member.avatarUrl ? (
                      <img
                        src={member.avatarUrl}
                        alt={member.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover ring-1 ring-[#E8E3D5] shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${getAvatarColorClass(
                          member.uid || member.name
                        )}`}
                      >
                        {getInitials(member.name)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#18221E] truncate">{member.name}</p>
                      <p className="text-xs text-[#5E6B65] font-mono-tabular">
                        ID: {member.numericId}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => startOrOpenChat(member)}
                    className={`inline-flex items-center gap-1 px-4 py-2 rounded-full text-xs font-semibold min-h-[38px] transition-colors shrink-0 ${
                      isLocked
                        ? 'bg-[#EFECE2] text-[#5E6B65]'
                        : 'bg-[#0B5345] text-white hover:bg-[#083F35]'
                    }`}
                  >
                    {isLocked && <Lock className="w-3 h-3 text-[#B5840E]" />}
                    <span>{t('chat.startChat')}</span>
                    {isLocked && (
                      <span className="text-[10px] text-[#B5840E]">
                        Lv{MIN_FIRST_PRIVATE_CHAT_LEVEL}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Keralam Public Group Chat Card */}
      <Link
        to="/group-chat"
        className="flex items-center justify-between gap-2.5 sm:gap-3 bg-white border border-[#E8E3D5] rounded-2xl px-3.5 py-2.5 hover:border-[#0B5345]/50 shadow-[0_2px_10px_rgba(11,83,69,0.04)] transition-all"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#C69214] p-0.5 ring-2 ring-[#F2B632]/40 shrink-0">
            <img
              src={branding.logoUrl}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full aspect-square object-cover bg-[#085541]"
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#18221E] leading-tight truncate">
              {t('chat.groupChatTitle')}
            </h2>
            <p className="text-[11px] text-[#5E6B65] leading-tight truncate">
              Open community room for all registered members
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {unreadGroupChats > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#C69214] text-white text-[10px] font-mono-tabular font-bold flex items-center justify-center">
              {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
            </span>
          )}
          <span className="text-[11px] font-semibold text-[#0B5345] bg-[#EFECE2] px-2.5 py-1 rounded-full whitespace-nowrap">
            {t('nav.groupChat')} →
          </span>
        </div>
      </Link>
      </div>

      {/* Private Chats List */}
      <div className="bg-white border border-[#E8E3D5] rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(11,83,69,0.04)] min-w-0">
        <div className="px-5 py-3.5 border-b border-[#F0ECE0] flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0B5345]" />
          <h2 className="text-sm font-bold text-[#18221E]">{t('chat.privateChats')}</h2>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center">
            <CircleLoader size="md" />
          </div>
        ) : chats.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5E6B65]">{t('chat.noChats')}</div>
        ) : (
          <div className="divide-y divide-[#F0ECE0]">
            {chats.map((chat) => {
              const partnerId = chat.participants.find((id) => id !== firebaseUser?.uid) || '';
              if (blockedUserIds.has(partnerId) || blockedByUserIds.has(partnerId)) return null;
              if (!chat.lastMessageSenderId && !canInitiateNewPrivateChat) return null;
              const partnerName = chat.participantNames?.[partnerId] || 'Member';
              const partnerAvatar = chat.participantAvatars?.[partnerId] || '';
              const unread = chat.unreadCounts?.[firebaseUser?.uid || ''] || 0;
              const sentLastByMe =
                Boolean(chat.lastMessage) && chat.lastMessageSenderId === firebaseUser?.uid;
              const lastMsgMs = toMillis(chat.lastMessageAt);
              const partnerReadMs = toMillis(chat.lastReadAt?.[partnerId]);
              const partnerDeliveredMs = toMillis(chat.lastDeliveredAt?.[partnerId]);
              let lastTickStatus: MessageTickStatus = 'sent';
              if (lastMsgMs > 0) {
                if (partnerReadMs >= lastMsgMs) {
                  lastTickStatus = 'read';
                } else if (partnerDeliveredMs >= lastMsgMs) {
                  lastTickStatus = 'delivered';
                }
              }

              return (
                <Link
                  key={chat.id}
                  to={`/chats/${chat.id}`}
                  className="flex items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2 hover:bg-[#FAF8F2] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {partnerAvatar ? (
                      <img
                        src={partnerAvatar}
                        alt={partnerName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover ring-1 ring-[#E8E3D5] shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${getAvatarColorClass(
                          partnerId || partnerName
                        )}`}
                      >
                        {getInitials(partnerName)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#18221E] leading-tight truncate">{partnerName}</p>
                      <div className="flex items-center gap-1 min-w-0">
                        {sentLastByMe && (
                          <MessageTicks status={lastTickStatus} variant="light" />
                        )}
                        <p className="text-[11px] text-[#5E6B65] leading-tight truncate">
                          {chat.lastMessage || '...'}
                        </p>
                      </div>
                    </div>
                  </div>
                  {unread > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#C69214] text-white text-[10px] font-mono-tabular font-bold flex items-center justify-center shrink-0">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* Floating feedback notice when no online new user matches or level is restricted */}
      {discoverNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 md:right-6 ${
            installBannerVisible
              ? 'bottom-[calc(12.75rem+env(safe-area-inset-bottom,0px))] md:bottom-[5.75rem]'
              : 'bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] md:bottom-[5.75rem]'
          } z-40 max-w-[calc(100vw-2rem)] sm:max-w-xs bg-white border border-[#E8E3D5] rounded-2xl shadow-xl px-3.5 py-2.5 flex items-start gap-2.5`}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium text-[#18221E] leading-snug">
              {discoverNotice.text}
            </p>
            {discoverNotice.showSettingsLink && (
              <Link
                to="/settings#find-people"
                onClick={() => setDiscoverNotice(null)}
                className="inline-block text-[11px] font-semibold text-[#0B5345] hover:underline"
              >
                Adjust in Settings →
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDiscoverNotice(null)}
            aria-label={t('common.close')}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#18221E] shrink-0 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Chat-Only Floating Search FAB: directly opens chat with an online new user (Lv 6+ only) */}
      <button
        type="button"
        onClick={() => void handleFindAndOpenChat()}
        disabled={discoverLoading}
        aria-disabled={!canInitiateNewPrivateChat}
        title={
          canInitiateNewPrivateChat
            ? 'Open chat with an online new user'
            : `Reach Level ${MIN_FIRST_PRIVATE_CHAT_LEVEL} to use this feature`
        }
        aria-label={
          canInitiateNewPrivateChat
            ? 'Open chat with an online new user'
            : `Locked: Level ${MIN_FIRST_PRIVATE_CHAT_LEVEL} required to find online users`
        }
        className={`fixed right-4 md:right-6 ${
          installBannerVisible
            ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6'
            : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6'
        } z-40 w-[52px] h-[52px] rounded-full flex items-center justify-center active:scale-95 disabled:opacity-80 transition-all ${
          canInitiateNewPrivateChat
            ? 'bg-[#0B5345] text-white shadow-lg shadow-[#0B5345]/30 ring-2 ring-[#D4AF37]/40 hover:bg-[#083F35]'
            : 'bg-[#EFECE2] text-[#5E6B65] shadow-md ring-1 ring-[#D4AF37]/60 hover:bg-[#E7E2D4]'
        }`}
      >
        {discoverLoading ? (
          <Loader2 className="w-5 h-5 animate-spin" />
        ) : (
          <Search className="w-5 h-5" />
        )}
        {!canInitiateNewPrivateChat && (
          <span className="absolute -top-1 -right-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-white border border-[#D4AF37]/70 text-[9px] font-bold text-[#8C6D1F] shadow-sm leading-none">
            <Lock className="w-2.5 h-2.5 text-[#B5840E]" />
            <span>Lv{MIN_FIRST_PRIVATE_CHAT_LEVEL}</span>
          </span>
        )}
      </button>
    </div>
  );
};
