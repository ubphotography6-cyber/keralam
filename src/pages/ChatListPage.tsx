import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { Clock, Lock, MessageSquare, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { MIN_FIRST_PRIVATE_CHAT_LEVEL } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { MessageTicks, toMillis, type MessageTickStatus } from '../components/MessageTicks';
import { CircleLoader } from '../components/CircleLoader';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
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

  const [chats, setChats] = useState<PrivateChat[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const startOrOpenChat = async (target: UserProfile) => {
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
  };

  const filteredMembers = memberSearch.trim()
    ? members.filter((m) => {
        if (blockedUserIds.has(m.uid) || blockedByUserIds.has(m.uid)) return false;
        const q = memberSearch.trim().toLowerCase();
        return m.name.toLowerCase().includes(q) || m.numericId.includes(q);
      })
    : [];

  return (
    <div className="max-w-3xl mx-auto w-full min-w-0 space-y-5">
      {/* Auto-Clear 7-Day Notice */}
      <div className="rounded-2xl bg-[#FEFCE8] border border-[#FDE68A] px-4 py-3 flex items-center gap-2.5 text-xs text-[#92400E]">
        <Clock className="w-4 h-4 shrink-0" />
        <span>{t('chat.autoClearNotice')}</span>
      </div>

      {/* Keralam Public Group Chat Card */}
      <Link
        to="/group-chat"
        className="flex items-center justify-between gap-3 sm:gap-4 bg-white border border-[#E4E8E5] rounded-2xl p-3.5 sm:p-4 hover:border-[#0B5D46] transition-colors"
      >
        <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
          <img
            src={branding.logoUrl}
            alt={branding.siteName}
            referrerPolicy="no-referrer"
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl object-cover border border-[#E4E8E5] bg-white shrink-0"
          />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#111916] truncate">
              {t('chat.groupChatTitle')}
            </h2>
            <p className="text-xs text-[#5C6963] truncate">
              Open community room for all registered members
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {unreadGroupChats > 0 && (
            <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#B91C1C] text-white text-xs font-mono-tabular font-bold flex items-center justify-center">
              {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
            </span>
          )}
          <span className="text-xs font-semibold text-[#0B5D46] whitespace-nowrap">
            {t('nav.groupChat')} →
          </span>
        </div>
      </Link>

      {/* Search Members by Name or 5-Digit ID to Start Chat */}
      <div className="bg-white border border-[#E4E8E5] rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#5C6963] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Search member by name or 5-digit ID (e.g. 10001)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#D4DCD7] text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5D46]"
          />
        </div>

        {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}

        {filteredMembers.length > 0 && (
          <div className="divide-y divide-[#F1F4F2] border-t border-[#F1F4F2]">
            {filteredMembers.slice(0, 8).map((member) => {
              const hasActiveChat = chats.some(
                (c) => c.participants.includes(member.uid) && Boolean(c.lastMessageSenderId)
              );
              const isLocked = !canInitiateNewPrivateChat && !hasActiveChat;
              return (
                <div key={member.uid} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111916] truncate">{member.name}</p>
                    <p className="text-xs text-[#5C6963] font-mono-tabular">
                      ID: {member.numericId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startOrOpenChat(member)}
                    className={`inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-medium min-h-[38px] ${
                      isLocked
                        ? 'bg-[#F7F8F6] border border-[#E4E8E5] text-[#5C6963]'
                        : 'bg-[#0B5D46] text-white hover:bg-[#094B38]'
                    }`}
                  >
                    {isLocked && <Lock className="w-3 h-3 text-[#B47B1E]" />}
                    <span>{t('chat.startChat')}</span>
                    {isLocked && (
                      <span className="text-[10px] text-[#B47B1E]">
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

      {/* Private Chats List */}
      <div className="bg-white border border-[#E4E8E5] rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#F1F4F2] flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0B5D46]" />
          <h1 className="text-sm font-semibold text-[#111916]">{t('chat.privateChats')}</h1>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center">
            <CircleLoader size="md" />
          </div>
        ) : chats.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C6963]">{t('chat.noChats')}</div>
        ) : (
          <div className="divide-y divide-[#F1F4F2]">
            {chats.map((chat) => {
              const partnerId = chat.participants.find((id) => id !== firebaseUser?.uid) || '';
              if (blockedUserIds.has(partnerId) || blockedByUserIds.has(partnerId)) return null;
              if (!chat.lastMessageSenderId && !canInitiateNewPrivateChat) return null;
              const partnerName = chat.participantNames?.[partnerId] || 'Member';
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
                  className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[#F7F8F6] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#0B5D46]/10 text-[#0B5D46] flex items-center justify-center font-semibold text-sm shrink-0">
                      {partnerName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111916] truncate">{partnerName}</p>
                      <div className="flex items-center gap-1 min-w-0">
                        {sentLastByMe && (
                          <MessageTicks status={lastTickStatus} variant="light" />
                        )}
                        <p className="text-xs text-[#5C6963] truncate">
                          {chat.lastMessage || '...'}
                        </p>
                      </div>
                    </div>
                  </div>
                  {unread > 0 && (
                    <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#B91C1C] text-white text-xs font-mono-tabular font-bold flex items-center justify-center shrink-0">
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
  );
};
