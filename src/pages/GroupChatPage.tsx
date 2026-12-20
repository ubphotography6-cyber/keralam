import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Clock, Flag, ImagePlus, Lock, Reply, Send, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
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
  canUserSendGroupChatImage,
  cleanupExpiredChatImageMessages,
  isChatImageExpired,
} from '../utils/chatImageCleanup';
import {
  checkClientRateLimit,
  evaluateChatNumberAndLink,
  evaluateTextModeration,
  formatMuteUntil,
  isLifetimeGroupMute,
  isUserCurrentlyMutedInGroup,
} from '../utils/moderation';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { getSenderNameColorClass } from '../utils/avatarColors';
import type { ChatMessage, ChatReplyRef, GroupReceipt } from '../types';

export const GroupChatPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    firebaseUser,
    profile,
    isAdmin,
    keywords,
    blockedUserIds,
    blockedByUserIds,
    moderationSettings,
    markGroupChatRead,
    setGroupChatOpen,
    setChatHeader,
    awardActivityXp,
    branding,
  } = useAuth();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [receipts, setReceipts] = useState<GroupReceipt[]>([]);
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

  const isMutedNow = isUserCurrentlyMutedInGroup(profile, nowMs);
  const isLifetimeMuted = isLifetimeGroupMute(profile);
  const canSendImage = canUserSendGroupChatImage(profile, isAdmin);
  const hasAnyImageMsg = messages.some((m) => Boolean(m.imageUrl || m.imagePublicId));

  useEffect(() => {
    if (!profile?.isMutedInGroup && !hasAnyImageMsg) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), profile?.isMutedInGroup ? 15_000 : 60_000);
    return () => window.clearInterval(id);
  }, [profile?.isMutedInGroup, profile?.groupMutedUntil, hasAnyImageMsg]);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lastGroupReceiptAckRef = useRef<string>('');

  useEffect(() => {
    return () => {
      if (pendingImage) {
        URL.revokeObjectURL(pendingImage.previewUrl);
      }
    };
  }, [pendingImage]);

  useEffect(() => {
    if (!firebaseUser || messages.length === 0) return;
    const expired = messages
      .filter((m) => isChatImageExpired(m, nowMs))
      .map((m) => ({ msg: m, messagePath: `groupChat/main/messages/${m.id}` }));
    if (expired.length > 0) {
      void cleanupExpiredChatImageMessages(expired);
    }
  }, [firebaseUser, messages, nowMs]);

  const startReplyTo = (msg: ChatMessage) => {
    if (isMutedNow) return;
    const senderLabel =
      msg.senderId === firebaseUser?.uid
        ? t('chat.you')
        : msg.senderName || (msg.senderNumericId ? `ID: ${msg.senderNumericId}` : 'Member');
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
    setGroupChatOpen(true);
    markGroupChatRead();
    return () => {
      markGroupChatRead();
      setGroupChatOpen(false);
    };
  }, [setGroupChatOpen, markGroupChatRead]);

  useEffect(() => {
    setChatHeader({
      title: t('chat.groupChatTitle'),
      subtitle: branding.siteName,
    });
    return () => {
      setChatHeader(null);
    };
  }, [setChatHeader, t, branding.siteName]);

  const userJoinedAtMs = isAdmin ? 0 : toMillis(profile?.createdAt);

  useEffect(() => {
    if (!firebaseUser) return;
    const createdAtVal = profile?.createdAt;
    const hasCreatedAtTs = Boolean(
      createdAtVal &&
        typeof createdAtVal === 'object' &&
        'toMillis' in createdAtVal &&
        typeof (createdAtVal as { toMillis?: unknown }).toMillis === 'function'
    );
    if (!isAdmin && !hasCreatedAtTs) return;

    const q = isAdmin
      ? query(
          collection(db, 'groupChat', 'main', 'messages'),
          orderBy('createdAt', 'desc'),
          limit(80)
        )
      : query(
          collection(db, 'groupChat', 'main', 'messages'),
          where('createdAt', '>=', createdAtVal),
          orderBy('createdAt', 'desc'),
          limit(80)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .reverse();
        setMessages(docs);
        const latestMs = docs.reduce((max, m) => Math.max(max, toMillis(m.createdAt)), Date.now());
        markGroupChatRead(
          latestMs,
          docs.map((m) => m.id)
        );
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groupChat/main/messages')
    );

    const receiptsQ = query(collection(db, 'groupChat', 'main', 'receipts'), limit(100));
    const unsubReceipts = onSnapshot(
      receiptsQ,
      (snap) => {
        setReceipts(snap.docs.map((d) => d.data() as GroupReceipt));
      },
      () => {}
    );

    return () => {
      unsub();
      unsubReceipts();
    };
  }, [firebaseUser, isAdmin, profile?.createdAt, markGroupChatRead]);

  // Write current user's delivered & read timestamp for group chat whenever open or new message arrives
  useEffect(() => {
    if (!firebaseUser?.emailVerified || !profile || profile.isBanned) return;
    const uid = firebaseUser.uid;
    const latestOtherMs = messages.reduce((max, m) => {
      if (!m.senderId || m.senderId === uid) return max;
      return Math.max(max, toMillis(m.createdAt));
    }, 0);

    const key = `${uid}_${latestOtherMs}`;
    if (lastGroupReceiptAckRef.current === key) return;
    lastGroupReceiptAckRef.current = key;

    setDoc(
      doc(db, 'groupChat', 'main', 'receipts', uid),
      {
        uid,
        lastDeliveredAt: serverTimestamp(),
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
  }, [firebaseUser, profile, messages]);

  const handleSelectImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!canSendImage) {
      setErrorMsg(t('chat.groupImageLockedHint'));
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
    if (!firebaseUser || !profile || (!text.trim() && !pendingImage)) return;
    setErrorMsg(null);

    if (isUserCurrentlyMutedInGroup(profile)) {
      setErrorMsg(t('chat.mutedNotice'));
      return;
    }

    if (pendingImage && !canSendImage) {
      setErrorMsg(t('chat.groupImageLockedHint'));
      return;
    }

    const trimmed = text.trim();

    if (trimmed && !isAdmin && evaluateChatNumberAndLink(trimmed).blocked) {
      setErrorMsg(t('chat.numberOrLinkAdminOnly'));
      return;
    }

    if (!checkClientRateLimit('group_msg', 10, 20_000)) {
      setErrorMsg(t('createPost.rateLimitError'));
      return;
    }

    const mod = trimmed
      ? evaluateTextModeration(trimmed, keywords)
      : { flagged: false, hasSexualContent: false, severity: 'none' as const, matchedPhrases: [] as string[] };

    if (mod.hasSexualContent) {
      setErrorMsg(t('createPost.moderationBlocked'));
      try {
        await addDoc(collection(db, 'moderationLogs'), {
          userId: firebaseUser.uid,
          userNumericId: profile.numericId,
          contentType: 'group_chat_blocked',
          contentPreview: trimmed.slice(0, 300),
          matchedKeywords: mod.matchedPhrases.slice(0, 10),
          severity: 'severe',
          actionTaken: 'blocked_sexual_group_chat',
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
          chatMode: 'group',
        });
        imagePayload = {
          imageUrl: uploaded.secure_url,
          imagePublicId: uploaded.public_id,
          imageExpiresAt: Date.now() + CHAT_IMAGE_TTL_MS,
        };
      }

      const msgRef = await addDoc(collection(db, 'groupChat', 'main', 'messages'), {
        senderId: firebaseUser.uid,
        senderName: profile.name,
        senderNumericId: profile.numericId,
        senderAvatar: profile.avatarUrl || '',
        senderLevel: profile.level || 1,
        text: trimmed,
        ...(imagePayload || {}),
        ...(replyingTo ? { replyTo: replyingTo } : {}),
        isFlagged: mod.flagged,
        createdAt: serverTimestamp(),
      });

      if (mod.flagged) {
        await addDoc(collection(db, 'flaggedChats'), {
          userId: firebaseUser.uid,
          userName: profile.name,
          userNumericId: profile.numericId,
          chatType: 'group',
          chatId: 'main',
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
          banReason: shouldBan ? `Auto-moderation group chat: ${mod.matchedPhrases.join(', ')}` : '',
          updatedAt: serverTimestamp(),
        });
      } else {
        void awardActivityXp(3, 'xp_group_chat', 15_000);
      }

      setText('');
      clearPendingImage();
      setReplyingTo(null);
    } catch (error) {
      if (error instanceof Error && error.message === 'CHAT_IMAGE_PERMISSION_DENIED') {
        setErrorMsg(t('chat.groupImageLockedHint'));
      } else if (error instanceof Error && error.message === 'CLOUDINARY_NOT_CONFIGURED') {
        setErrorMsg(t('chat.cloudinaryNotConfigured'));
      } else {
        handleFirestoreError(error, OperationType.CREATE, 'groupChat/main/messages');
      }
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    setActionMenuMsgId(null);
    try {
      if (msg.imagePublicId) {
        await deleteChatImageFromCloudinary(msg.imagePublicId, `groupChat/main/messages/${msg.id}`).catch(() => {});
      }
      await deleteDoc(doc(db, 'groupChat', 'main', 'messages', msg.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `groupChat/main/messages/${msg.id}`);
    }
  };

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col bg-[#FAF8F2] md:bg-white md:border md:border-[#E8E3D5] md:rounded-3xl md:shadow-[0_2px_16px_rgba(11,83,69,0.05)] overflow-hidden">
      {/* Auto-clear 7 day notice */}
      <div className="shrink-0 bg-[#EFECE2] border-b border-[#E8E3D5] px-3 sm:px-4 py-1.5 sm:py-2 flex items-center justify-center gap-2 text-[11px] font-medium text-[#5E6B65]">
        <Clock className="w-3.5 h-3.5 shrink-0 text-[#B5840E]" />
        <span className="truncate">{t('chat.autoClearNotice')}</span>
      </div>

      {/* Messages */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden chat-scroll px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-3 bg-[#FAF8F2]"
        onClick={() => {
          if (actionMenuMsgId) setActionMenuMsgId(null);
        }}
      >
        {messages
          .filter((m) => {
            if (blockedUserIds.has(m.senderId) || blockedByUserIds.has(m.senderId)) return false;
            if (!isAdmin && userJoinedAtMs > 0) {
              const mMs = toMillis(m.createdAt);
              if (mMs > 0 && mMs < userJoinedAtMs) return false;
            }
            if (isChatImageExpired(m, nowMs)) return false;
            return true;
          })
          .map((msg, idx, list) => {
            const isMine = msg.senderId === firebaseUser?.uid;
            const canDelete = isMine || isAdmin;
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
            let tickStatus: MessageTickStatus = 'sent';
            if (isMine && msgMs > 0) {
              const otherReceipts = receipts.filter((r) => r.uid !== firebaseUser?.uid);
              if (otherReceipts.some((r) => toMillis(r.lastReadAt) >= msgMs)) {
                tickStatus = 'read';
              } else if (otherReceipts.some((r) => toMillis(r.lastDeliveredAt) >= msgMs)) {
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
                  {!isMine && (
                    <div className="mb-1 ml-2 flex items-center gap-1.5 text-[11px] leading-tight">
                      <Link
                        to={`/profile/${msg.senderId}`}
                        className={`font-bold hover:underline ${getSenderNameColorClass(
                          msg.senderId || msg.senderName || ''
                        )}`}
                      >
                        {msg.senderName || (msg.senderNumericId ? `ID: ${msg.senderNumericId}` : 'Member')}
                      </Link>
                      <span className="text-[#5E6B65] font-medium">
                        Lv{msg.senderLevel || 1}
                      </span>
                    </div>
                  )}

                  <SwipeableMessageBubble
                    id={`msg-${msg.id}`}
                    isMine={isMine}
                    highlighted={highlightedMsgId === msg.id}
                    onReply={() => startReplyTo(msg)}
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
                          void handleDeleteMessage(msg);
                        }}
                        aria-label={t('admin.deleteMessage')}
                        title={t('admin.deleteMessage')}
                        className="p-0.5 rounded text-[#B91C1C] transition-opacity hover:opacity-80"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>

                  {showActionMenu && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-1.5 inline-flex items-center gap-1.5 bg-white border border-[#E8E3D5] rounded-2xl p-1 shadow-lg z-10"
                    >
                      {!isMutedNow && (
                        <button
                          type="button"
                          onClick={() => startReplyTo(msg)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B5345]/10 text-[#0B5345] text-xs font-semibold hover:bg-[#0B5345]/15 min-h-[34px]"
                        >
                          <Reply className="w-3.5 h-3.5" />
                          <span>{t('chat.reply')}</span>
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(msg)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEE2E2] min-h-[34px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('common.delete')}</span>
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
        {isMutedNow ? (
          <p className="text-xs font-medium text-center text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-2xl py-2.5 px-3">
            {isLifetimeMuted
              ? t('chat.mutedLifetimeNotice')
              : t('chat.mutedUntilNotice', {
                  until: formatMuteUntil(profile?.groupMutedUntil),
                })}
          </p>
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
                      setErrorMsg(t('chat.groupImageLockedHint'));
                      return;
                    }
                    imageInputRef.current?.click();
                  }}
                  title={canSendImage ? t('chat.sendPhoto') : t('chat.groupImageLockedHint')}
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
        targetType="group_message"
        targetId={reportMsg?.id || ''}
        targetOwnerId={reportMsg?.senderId}
      />
    </div>
  );
};
