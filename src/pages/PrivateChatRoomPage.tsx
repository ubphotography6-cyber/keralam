import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Clock, Flag, ImagePlus, Lock, Reply, Send, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { MIN_FIRST_PRIVATE_CHAT_LEVEL } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { ReportModal } from '../components/ReportModal';
import { MessageTicks, toMillis, type MessageTickStatus } from '../components/MessageTicks';
import { SwipeableMessageBubble } from '../components/SwipeableMessageBubble';
import { CircleLoader } from '../components/CircleLoader';
import { compressImageUnder90KB } from '../utils/imageCompression';
import {
  checkCloudinaryAvailability,
  deleteChatImageFromCloudinary,
  uploadChatImage,
} from '../utils/cloudinary';
import {
  CHAT_IMAGE_TTL_MS,
  canUserSendPrivateChatImage,
  cleanupExpiredChatImageMessages,
  isChatImageExpired,
} from '../utils/chatImageCleanup';
import {
  checkClientRateLimit,
  evaluateChatNumberAndLink,
  evaluateTextModeration,
} from '../utils/moderation';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { ChatMessage, ChatReplyRef, PrivateChat, UserProfile } from '../types';

export const PrivateChatRoomPage: React.FC = () => {
  const { chatId } = useParams<{ chatId: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    firebaseUser,
    profile,
    isAdmin,
    keywords,
    blockedUserIds,
    blockedByUserIds,
    moderationSettings,
    setActivePrivateChatId,
    setChatHeader,
    awardActivityXp,
  } = useAuth();

  const [chat, setChat] = useState<PrivateChat | null>(null);
  const [partner, setPartner] = useState<UserProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reportMsg, setReportMsg] = useState<ChatMessage | null>(null);
  const [actionMenuMsgId, setActionMenuMsgId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatReplyRef | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    previewUrl: string;
    sizeKB: number;
  } | null>(null);
  const [compressingImage, setCompressingImage] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canSendImage = canUserSendPrivateChatImage(profile, isAdmin);
  const hasAnyImageMsg = messages.some((m) => Boolean(m.imageUrl || m.imagePublicId));

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lastAckedReadKeyRef = useRef<string>('');

  useEffect(() => {
    if (!hasAnyImageMsg) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [hasAnyImageMsg]);

  useEffect(() => {
    return () => {
      if (pendingImage) {
        URL.revokeObjectURL(pendingImage.previewUrl);
      }
    };
  }, [pendingImage]);

  useEffect(() => {
    if (!firebaseUser || !chatId || messages.length === 0) return;
    const expired = messages
      .filter((m) => isChatImageExpired(m, nowMs))
      .map((m) => ({ msg: m, messagePath: `chats/${chatId}/messages/${m.id}` }));
    if (expired.length > 0) {
      void cleanupExpiredChatImageMessages(expired);
    }
  }, [firebaseUser, chatId, messages, nowMs]);

  const startReplyTo = (msg: ChatMessage, fallbackPartnerName: string) => {
    if (cannotMessage) return;
    const senderLabel =
      msg.senderId === firebaseUser?.uid
        ? t('chat.you')
        : msg.senderName || fallbackPartnerName || 'Member';
    setReplyingTo({
      messageId: msg.id,
      senderId: msg.senderId,
      senderName: senderLabel.slice(0, 80),
      text: (msg.text || (msg.imageUrl ? '[Photo]' : '')).slice(0, 300),
    });
    setActionMenuMsgId(null);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1400);
  };

  useEffect(() => {
    setActivePrivateChatId(chatId || null);
    return () => {
      setActivePrivateChatId(null);
    };
  }, [chatId, setActivePrivateChatId]);

  useEffect(() => {
    if (!chatId || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const chatRef = doc(db, 'chats', chatId);

    const unsubChat = onSnapshot(
      chatRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = { id: snap.id, ...(snap.data() as Omit<PrivateChat, 'id'>) };
        setChat(data);

        const partnerId = data.participants.find((p) => p !== uid);
        if (partnerId) {
          getDoc(doc(db, 'users', partnerId))
            .then((uSnap) => {
              if (uSnap.exists()) setPartner(uSnap.data() as UserProfile);
            })
            .catch(() => {});
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `chats/${chatId}`)
    );

    const msgsQ = query(
      collection(db, 'chats', chatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80)
    );
    const unsubMsgs = onSnapshot(
      msgsQ,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
        );
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${chatId}/messages`)
    );

    return () => {
      unsubChat();
      unsubMsgs();
    };
  }, [chatId, firebaseUser]);

  // Mark messages delivered & read (blue ticks) whenever this room is open
  useEffect(() => {
    if (!chat || !chatId || !firebaseUser?.emailVerified || !profile || profile.isBanned) return;
    const uid = firebaseUser.uid;
    const lastMsgMs = toMillis(chat.lastMessageAt);
    const myReadMs = toMillis(chat.lastReadAt?.[uid]);
    const needsClearUnread = (chat.unreadCounts?.[uid] || 0) > 0;
    const needsReadTimestamp =
      !chat.lastReadAt?.[uid] ||
      (chat.lastMessageSenderId && chat.lastMessageSenderId !== uid && lastMsgMs > myReadMs);

    if (!needsClearUnread && !needsReadTimestamp) return;

    const key = `${chatId}_${lastMsgMs}_${chat.unreadCounts?.[uid] || 0}_${myReadMs}`;
    if (lastAckedReadKeyRef.current === key) return;
    lastAckedReadKeyRef.current = key;

    updateDoc(doc(db, 'chats', chatId), {
      [`unreadCounts.${uid}`]: 0,
      [`lastDeliveredAt.${uid}`]: serverTimestamp(),
      [`lastReadAt.${uid}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [chat, chatId, firebaseUser, profile]);

  const partnerId = chat?.participants.find((p) => p !== firebaseUser?.uid) || '';
  const isBlocked = blockedUserIds.has(partnerId) || blockedByUserIds.has(partnerId);
  const cannotMessage = isBlocked || partner?.whoCanMessage === 'nobody';
  const hasConversationStarted = messages.length > 0 || Boolean(chat?.lastMessageSenderId);
  const canSendInThisChat =
    isAdmin ||
    (profile?.level || 1) >= MIN_FIRST_PRIVATE_CHAT_LEVEL ||
    hasConversationStarted;

  useEffect(() => {
    const title = partner?.name || (partnerId ? chat?.participantNames?.[partnerId] : '') || '...';
    const subtitle =
      partner && !partner.hideOnlineStatus
        ? partner.isOnline
          ? t('chat.online')
          : t('chat.offline')
        : partner?.numericId
        ? `ID: ${partner.numericId}`
        : undefined;
    setChatHeader({
      title,
      subtitle,
      to: partnerId ? `/profile/${partnerId}` : undefined,
      backTo: '/chats',
    });
    return () => {
      setChatHeader(null);
    };
  }, [partner, chat, partnerId, setChatHeader, t]);

  const handleSelectImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!canSendImage) {
      setErrorMsg(t('chat.privateImageLockedHint'));
      return;
    }

    setErrorMsg(null);
    setCompressingImage(true);
    try {
      const compressed = await compressImageUnder90KB(file, {
        maxDimension: 1080,
        maxBytes: 90 * 1024,
      });
      setPendingImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return {
          file: compressed.file,
          previewUrl: compressed.previewUrl,
          sizeKB: compressed.sizeKB,
        };
      });
    } catch {
      setErrorMsg(t('common.errorGeneric'));
    } finally {
      setCompressingImage(false);
    }
  };

  const clearPendingImage = () => {
    setPendingImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || !chatId || (!text.trim() && !pendingImage)) return;
    setErrorMsg(null);

    if (cannotMessage) {
      setErrorMsg(t('chat.messageBlocked'));
      return;
    }

    if (!canSendInThisChat) {
      setErrorMsg(
        t('chat.firstMessageMinLevelError', {
          required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
          current: profile.level || 1,
        })
      );
      return;
    }

    if (pendingImage && !canSendImage) {
      setErrorMsg(t('chat.privateImageLockedHint'));
      return;
    }

    const trimmed = text.trim();

    if (trimmed && !isAdmin && evaluateChatNumberAndLink(trimmed).blocked) {
      setErrorMsg(t('chat.numberOrLinkAdminOnly'));
      return;
    }

    if (!checkClientRateLimit('private_msg', 12, 20_000)) {
      setErrorMsg(t('createPost.rateLimitError'));
      return;
    }

    const mod = trimmed
      ? evaluateTextModeration(trimmed, keywords)
      : { flagged: false, hasSexualContent: false, severity: 'none' as const, matchedPhrases: [] as string[] };

    // Block sexual content immediately before sending
    if (mod.hasSexualContent) {
      setErrorMsg(t('createPost.moderationBlocked'));
      try {
        await addDoc(collection(db, 'moderationLogs'), {
          userId: firebaseUser.uid,
          userNumericId: profile.numericId,
          contentType: 'private_chat_blocked',
          contentPreview: trimmed.slice(0, 300),
          matchedKeywords: mod.matchedPhrases.slice(0, 10),
          severity: 'severe',
          actionTaken: 'blocked_sexual_chat',
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }
      return;
    }

    setSending(true);
    try {
      let imagePayload:
        | { imageUrl: string; imagePublicId: string; imageExpiresAt: number }
        | undefined;
      if (pendingImage) {
        const cloudinaryReady = await checkCloudinaryAvailability();
        if (!cloudinaryReady) {
          setErrorMsg(t('chat.cloudinaryNotConfigured'));
          setSending(false);
          return;
        }
        const uploaded = await uploadChatImage({
          file: pendingImage.file,
          uid: firebaseUser.uid,
          chatMode: 'private',
        });
        imagePayload = {
          imageUrl: uploaded.secure_url,
          imagePublicId: uploaded.public_id,
          imageExpiresAt: Date.now() + CHAT_IMAGE_TTL_MS,
        };
      }

      const msgRef = doc(collection(db, 'chats', chatId, 'messages'));
      const batch = writeBatch(db);
      batch.set(msgRef, {
        senderId: firebaseUser.uid,
        senderName: profile.name,
        text: trimmed,
        ...(imagePayload || {}),
        ...(replyingTo ? { replyTo: replyingTo } : {}),
        deletedFor: [],
        isFlagged: mod.flagged,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'chats', chatId), {
        lastMessage: trimmed ? trimmed.slice(0, 120) : '[Photo]',
        lastMessageSenderId: firebaseUser.uid,
        lastMessageAt: serverTimestamp(),
        [`unreadCounts.${partnerId}`]: increment(1),
        [`lastDeliveredAt.${firebaseUser.uid}`]: serverTimestamp(),
        [`lastReadAt.${firebaseUser.uid}`]: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // If illegal deals or banned words detected, create Admin high-priority flaggedChats alert
      if (mod.flagged) {
        await addDoc(collection(db, 'flaggedChats'), {
          userId: firebaseUser.uid,
          userName: profile.name,
          userNumericId: profile.numericId,
          chatType: 'private',
          chatId,
          messageId: msgRef.id,
          messageText: trimmed || '[Photo]',
          matchedKeywords: mod.matchedPhrases.slice(0, 10),
          status: 'open',
          createdAt: serverTimestamp(),
        });

        const nextStrikes = (profile.strikes || 0) + 1;
        const shouldBan =
          mod.severity === 'severe' || nextStrikes >= (moderationSettings.banThreshold || 3);
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          strikes: nextStrikes,
          isBanned: shouldBan,
          banReason: shouldBan ? `Auto-moderation chat: ${mod.matchedPhrases.join(', ')}` : '',
          updatedAt: serverTimestamp(),
        });
      } else {
        void awardActivityXp(3, 'xp_private_chat', 15_000);
      }

      setText('');
      clearPendingImage();
      setReplyingTo(null);
    } catch (error) {
      if (error instanceof Error && error.message === 'CHAT_IMAGE_PERMISSION_DENIED') {
        setErrorMsg(t('chat.privateImageLockedHint'));
      } else if (error instanceof Error && error.message === 'CLOUDINARY_NOT_CONFIGURED') {
        setErrorMsg(t('chat.cloudinaryNotConfigured'));
      } else {
        handleFirestoreError(error, OperationType.WRITE, `chats/${chatId}/messages`);
      }
    } finally {
      setSending(false);
    }
  };

  const handleDeleteForSelf = async (messageId: string) => {
    setActionMenuMsgId(null);
    if (!chatId || !firebaseUser) return;
    try {
      await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
        deletedFor: arrayUnion(firebaseUser.uid),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
    }
  };

  const handleAdminDeleteMessage = async (msg: ChatMessage) => {
    setActionMenuMsgId(null);
    if (!chatId || !isAdmin) return;
    try {
      if (msg.imagePublicId) {
        await deleteChatImageFromCloudinary(
          msg.imagePublicId,
          `chats/${chatId}/messages/${msg.id}`
        ).catch(() => {});
      }
      await deleteDoc(doc(db, 'chats', chatId, 'messages', msg.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `chats/${chatId}/messages/${msg.id}`);
    }
  };

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col bg-[#FAF8F2] md:bg-white md:border md:border-[#E8E3D5] md:rounded-3xl md:shadow-[0_2px_16px_rgba(11,83,69,0.05)] overflow-hidden">
      {/* 7-day auto clear notice */}
      <div className="shrink-0 bg-[#EFECE2] border-b border-[#E8E3D5] px-3 sm:px-4 py-1.5 sm:py-2 flex items-center justify-center gap-2 text-[11px] font-medium text-[#5E6B65]">
        <Clock className="w-3.5 h-3.5 shrink-0 text-[#B5840E]" />
        <span className="truncate">{t('chat.autoClearNotice')}</span>
      </div>

      {/* Messages */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden chat-scroll px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-2.5 bg-[#FAF8F2]"
        onClick={() => {
          if (actionMenuMsgId) setActionMenuMsgId(null);
        }}
      >
        {messages
          .filter((m) => !(m.deletedFor || []).includes(firebaseUser?.uid || '') && !isChatImageExpired(m, nowMs))
          .map((msg, idx, list) => {
            const isMine = msg.senderId === firebaseUser?.uid;
            const showActionMenu = actionMenuMsgId === msg.id;
            const msgMs = toMillis(msg.createdAt);
            const prevMsgMs = idx > 0 ? toMillis(list[idx - 1].createdAt) : 0;
            const msgDateKey = msgMs > 0 ? new Date(msgMs).toDateString() : '';
            const prevDateKey = prevMsgMs > 0 ? new Date(prevMsgMs).toDateString() : '';
            const showDateChip = Boolean(msgDateKey && msgDateKey !== prevDateKey);
            const dateLabel = showDateChip
              ? msgDateKey === new Date().toDateString()
                ? 'Today'
                : msgDateKey === new Date(Date.now() - 86_400_000).toDateString()
                ? 'Yesterday'
                : new Intl.DateTimeFormat('en-GB', {
                    day: 'numeric',
                    month: 'short',
                  }).format(new Date(msgMs))
              : '';
            const partnerReadMs = toMillis(chat?.lastReadAt?.[partnerId]);
            const partnerDeliveredMs = toMillis(chat?.lastDeliveredAt?.[partnerId]);
            let tickStatus: MessageTickStatus = 'sent';
            if (msgMs > 0) {
              if (partnerReadMs >= msgMs) {
                tickStatus = 'read';
              } else if (partnerDeliveredMs >= msgMs) {
                tickStatus = 'delivered';
              }
            }
            const timeLabel =
              msgMs > 0
                ? new Intl.DateTimeFormat(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(msgMs))
                : '';
            const partnerDisplayName =
              partner?.name || (partnerId ? chat?.participantNames?.[partnerId] : '') || 'Member';
            return (
              <React.Fragment key={msg.id}>
                {showDateChip && (
                  <div className="flex justify-center py-1.5">
                    <span className="px-3.5 py-1 rounded-full bg-[#EFECE2] text-[#3F4B45] text-[11px] font-semibold">
                      {dateLabel}
                    </span>
                  </div>
                )}
                <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  <SwipeableMessageBubble
                    id={`msg-${msg.id}`}
                    isMine={isMine}
                    highlighted={highlightedMsgId === msg.id}
                    onReply={() => startReplyTo(msg, partnerDisplayName)}
                    onLongPress={() => setActionMenuMsgId(msg.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setActionMenuMsgId(msg.id);
                    }}
                    onBubbleClick={(e) => {
                      if (showActionMenu) e.stopPropagation();
                    }}
                    className={`max-w-[85%] sm:max-w-[74%] lg:max-w-[62%] xl:max-w-[54%] rounded-2xl px-3 py-1.5 text-[13.5px] leading-snug select-none shadow-[0_1px_3px_rgba(11,83,69,0.04)] ${
                      isMine
                        ? 'bg-[#0B5345] text-white'
                        : 'bg-white border border-[#E8E3D5] text-[#18221E]'
                    } ${showActionMenu ? 'ring-2 ring-[#D4AF37]/70 scale-[0.99]' : ''}`}
                  >
                    {msg.replyTo && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          scrollToMessage(msg.replyTo!.messageId);
                        }}
                        className={`w-full text-left mb-1 px-2 py-1 rounded-lg border-l-2 text-xs transition-colors ${
                          isMine
                            ? 'bg-black/20 border-[#F2B632] hover:bg-black/30'
                            : 'bg-[#FAF8F2] border-[#0B5345] hover:bg-[#EFECE2]'
                        }`}
                      >
                        <p
                          className={`font-semibold text-[11px] truncate ${
                            isMine ? 'text-[#F2B632]' : 'text-[#0B5345]'
                          }`}
                        >
                          {msg.replyTo.senderName}
                        </p>
                        <p
                          className={`text-[11px] line-clamp-1 break-all ${
                            isMine ? 'text-white/85' : 'text-[#5E6B65]'
                          }`}
                        >
                          {msg.replyTo.text}
                        </p>
                      </button>
                    )}

                    {msg.imageUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewImageUrl(msg.imageUrl!);
                        }}
                        className="block mb-1 overflow-hidden rounded-xl border border-black/10 bg-black/5"
                      >
                        <img
                          src={msg.imageUrl}
                          alt={t('chat.sharedPhotoAlt')}
                          loading="lazy"
                          className="max-h-60 w-auto max-w-full object-cover rounded-xl"
                        />
                      </button>
                    )}

                    {msg.text ? (
                      <p className="min-w-0 max-w-full whitespace-pre-wrap break-words leading-snug">
                        {msg.text}
                      </p>
                    ) : (
                      <span className={`text-[10px] ${isMine ? 'text-white/75' : 'text-[#738079]'}`}>
                        {t('chat.autoDeletes24h')}
                      </span>
                    )}
                    {msg.isFlagged && (
                      <p className="mt-0.5 text-[10px] opacity-80">{t('chat.flaggedWarning')}</p>
                    )}
                  </SwipeableMessageBubble>

                  <div
                    className={`mt-0.5 px-1.5 flex items-center gap-1 text-[9.5px] leading-none text-[#7A8680] ${
                      isMine ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {timeLabel && <span className="font-mono-tabular">{timeLabel}</span>}
                    {isMine ? (
                      <MessageTicks status={tickStatus} variant="light" />
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReportMsg(msg);
                        }}
                        title={t('feed.report')}
                        aria-label={t('feed.report')}
                        className="p-0.5 text-[#7A8680] hover:text-[#B91C1C]"
                      >
                        <Flag className="w-2.5 h-2.5" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleAdminDeleteMessage(msg);
                        }}
                        title={t('admin.deleteMessage')}
                        aria-label={t('admin.deleteMessage')}
                        className="p-0.5 rounded text-[#B91C1C] transition-opacity hover:opacity-80"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>

                  {showActionMenu && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 bg-white border border-[#E8E3D5] rounded-2xl p-1 shadow-lg z-10"
                    >
                      {!cannotMessage && (
                        <button
                          type="button"
                          onClick={() => startReplyTo(msg, partnerDisplayName)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B5345]/10 text-[#0B5345] text-xs font-semibold hover:bg-[#0B5345]/15 min-h-[34px]"
                        >
                          <Reply className="w-3.5 h-3.5" />
                          <span>{t('chat.reply')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteForSelf(msg.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEE2E2] min-h-[34px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('chat.deleteForMe')}</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleAdminDeleteMessage(msg)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] min-h-[34px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('admin.deleteMessage')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActionMenuMsgId(null)}
                        className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#5E6B65] hover:bg-[#FAF8F2] min-h-[34px]"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="shrink-0 px-2.5 sm:px-4 lg:px-5 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom,0px))] pl-safe pr-safe border-t border-[#E8E3D5] bg-white">
        {errorMsg && <p className="mb-2 text-xs text-[#B91C1C]">{errorMsg}</p>}
        {cannotMessage ? (
          <p className="text-xs text-center text-[#5E6B65] py-2">{t('chat.messageBlocked')}</p>
        ) : !canSendInThisChat ? (
          <div className="flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-2xl bg-[#EFECE2] border border-[#D4AF37]/40 text-xs text-[#73560A] font-medium text-center">
            <Lock className="w-3.5 h-3.5 shrink-0 text-[#B5840E]" />
            <span>
              {t('chat.firstMessageLockedNotice', {
                required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
                current: profile?.level || 1,
              })}
            </span>
          </div>
        ) : (
          <>
            {replyingTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-[#FAF8F2] border border-[#E8E3D5] border-l-4 border-l-[#0B5345] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#0B5345] truncate">
                    {t('chat.replyingTo', { name: replyingTo.senderName })}
                  </p>
                  <p className="text-xs text-[#5E6B65] truncate">{replyingTo.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  aria-label={t('chat.cancelReply')}
                  className="p-1.5 rounded-full text-[#5E6B65] hover:bg-[#EFECE2] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {pendingImage && (
              <div className="mb-2 flex items-center justify-between gap-2.5 rounded-2xl bg-[#FAF8F2] border border-[#E8E3D5] px-2.5 py-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={pendingImage.previewUrl}
                    alt="Preview"
                    className="w-11 h-11 rounded-xl object-cover border border-[#E8E3D5] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#18221E] truncate">
                      {t('chat.imageReadyBadge', { size: pendingImage.sizeKB })}
                    </p>
                    <p className="text-[11px] text-[#5E6B65] truncate">
                      {t('chat.autoDeletes24h')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPendingImage}
                  aria-label={t('common.cancel')}
                  className="p-1.5 rounded-full text-[#5E6B65] hover:bg-[#EFECE2] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <form onSubmit={handleSend} className="flex items-center gap-1.5 w-full">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectImage}
                className="hidden"
              />
              <div className="flex-1 min-w-0 flex items-center gap-1 rounded-full bg-[#EFECE2] border border-transparent focus-within:bg-white focus-within:border-[#0B5345] pl-1 pr-3 h-9 transition-colors">
                <button
                  type="button"
                  disabled={sending || compressingImage}
                  onClick={() => {
                    if (!canSendImage) {
                      setErrorMsg(t('chat.privateImageLockedHint'));
                      return;
                    }
                    imageInputRef.current?.click();
                  }}
                  title={canSendImage ? t('chat.sendPhoto') : t('chat.privateImageLockedHint')}
                  aria-label={t('chat.sendPhoto')}
                  className={`relative rounded-full flex items-center justify-center h-7 w-7 shrink-0 transition-colors ${
                    canSendImage
                      ? 'text-[#0B5345] hover:bg-[#E5E0D2]'
                      : 'text-[#9BA5A0]'
                  }`}
                >
                  {compressingImage ? (
                    <CircleLoader size="xs" />
                  ) : (
                    <>
                      <ImagePlus className="w-4 h-4" />
                      {!canSendImage && (
                        <Lock className="w-2.5 h-2.5 absolute bottom-0.5 right-0.5 text-[#9BA5A0]" />
                      )}
                    </>
                  )}
                </button>
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={1500}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder={t('chat.typeMessage')}
                  className="flex-1 min-w-0 bg-transparent border-0 py-1 text-[#18221E] placeholder:text-[#6D7872] text-[15px] sm:text-sm h-full focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={sending || compressingImage || (!text.trim() && !pendingImage)}
                className="rounded-full bg-[#0B5345] hover:bg-[#083F35] text-white flex items-center justify-center disabled:opacity-45 h-9 w-9 shrink-0 transition-colors shadow-sm"
              >
                {sending ? <CircleLoader size="xs" tone="light" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        )}
      </div>

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 pt-safe pb-safe"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            aria-label={t('common.close')}
            className="absolute top-[max(1rem,env(safe-area-inset-top,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt={t('chat.sharedPhotoAlt')}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}

      <ReportModal
        isOpen={!!reportMsg}
        onClose={() => setReportMsg(null)}
        targetType="chat_message"
        targetId={`${chatId}_${reportMsg?.id || ''}`}
        targetOwnerId={reportMsg?.senderId}
      />
    </div>
  );
};
