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
    <div className="w-full max-w-3xl mx-auto flex-1 min-h-0 flex flex-col bg-white md:border md:border-[#E4E8E5] md:rounded-2xl overflow-hidden">
      {/* Auto-clear 7 day notice */}
      <div className="shrink-0 bg-[#FEFCE8] border-b border-[#FDE68A] px-4 py-2 flex items-center gap-2 text-[11px] text-[#92400E]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{t('chat.autoClearNotice')}</span>
      </div>

      {/* Messages */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 md:p-4 space-y-3 bg-[#F7F8F6]"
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
          .map((msg) => {
            const isMine = msg.senderId === firebaseUser?.uid;
            const canDelete = isMine || isAdmin;
            const showActionMenu = actionMenuMsgId === msg.id;
            const msgMs = toMillis(msg.createdAt);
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
              <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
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
                  className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-sm select-none ${
                    isMine
                      ? 'bg-[#0B5D46] text-white'
                      : 'bg-white border border-[#E4E8E5] text-[#111916]'
                  } ${showActionMenu ? 'ring-2 ring-[#0B5D46]/40 scale-[0.99]' : ''}`}
                >
                  <div className="mb-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                    <Link
                      to={`/profile/${msg.senderId}`}
                      className={`font-semibold hover:underline ${
                        isMine ? 'text-[#F6C86E]' : 'text-[#0B5D46]'
                      }`}
                    >
                      {msg.senderName || (isMine ? profile?.name : '') || (msg.senderNumericId ? `ID: ${msg.senderNumericId}` : 'Member')}
                    </Link>
                    <span className={isMine ? 'text-white/75' : 'text-[#5C6963]'}>
                      Lv{msg.senderLevel || 1}
                    </span>
                  </div>

                  {msg.replyTo && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        scrollToMessage(msg.replyTo!.messageId);
                      }}
                      className={`w-full text-left mb-1.5 px-2.5 py-1.5 rounded-xl border-l-2 text-xs transition-colors ${
                        isMine
                          ? 'bg-black/20 border-[#F6C86E] hover:bg-black/30'
                          : 'bg-[#F1F4F2] border-[#0B5D46] hover:bg-[#E7ECE9]'
                      }`}
                    >
                      <p
                        className={`font-semibold text-[11px] truncate ${
                          isMine ? 'text-[#F6C86E]' : 'text-[#0B5D46]'
                        }`}
                      >
                        {msg.replyTo.senderName}
                      </p>
                      <p
                        className={`text-[11px] line-clamp-1 break-all ${
                          isMine ? 'text-white/85' : 'text-[#5C6963]'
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
                      className="block mb-1.5 overflow-hidden rounded-xl border border-black/10 bg-black/5"
                    >
                      <img
                        src={msg.imageUrl}
                        alt={t('chat.sharedPhotoAlt')}
                        loading="lazy"
                        className="max-h-60 w-auto max-w-full object-cover rounded-xl"
                      />
                    </button>
                  )}

                  <div className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
                    {msg.text ? (
                      <p className="min-w-0 max-w-full whitespace-pre-wrap break-words leading-snug">
                        {msg.text}
                      </p>
                    ) : (
                      <span className={`text-[10px] ${isMine ? 'text-white/70' : 'text-[#7A8680]'}`}>
                        {t('chat.autoDeletes24h')}
                      </span>
                    )}
                    <div
                      className={`ml-auto flex items-center gap-1 text-[10px] leading-none shrink-0 pb-0.5 ${
                        isMine ? 'text-white/75' : 'text-[#7A8680]'
                      }`}
                    >
                      {timeLabel && <span className="font-mono-tabular">{timeLabel}</span>}
                      {isMine ? (
                        <MessageTicks status={tickStatus} />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReportMsg(msg);
                          }}
                          aria-label={t('feed.report')}
                          className="p-0.5 hover:opacity-100"
                        >
                          <Flag className="w-3 h-3" />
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
                          className={`p-0.5 rounded transition-opacity hover:opacity-80 ${
                            isMine ? 'text-[#FECACA]' : 'text-[#B91C1C]'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  {msg.isFlagged && (
                    <p className="mt-0.5 text-[10px] opacity-80">{t('chat.flaggedWarning')}</p>
                  )}
                </SwipeableMessageBubble>

                {showActionMenu && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-1.5 inline-flex items-center gap-1.5 bg-white border border-[#E4E8E5] rounded-xl p-1 shadow-md z-10"
                  >
                    {!isMutedNow && (
                      <button
                        type="button"
                        onClick={() => startReplyTo(msg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECFDF5] text-[#0B5D46] text-xs font-semibold hover:bg-[#D1FAE5] min-h-[34px]"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>{t('chat.reply')}</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(msg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEE2E2] min-h-[34px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('common.delete')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActionMenuMsgId(null)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5C6963] hover:bg-[#F7F8F6] min-h-[34px]"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="shrink-0 p-2.5 sm:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] border-t border-[#E4E8E5] bg-white">
        {errorMsg && <p className="mb-2 text-xs text-[#B91C1C]">{errorMsg}</p>}
        {isMutedNow ? (
          <p className="text-xs font-medium text-center text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl py-2.5 px-3">
            {isLifetimeMuted
              ? t('chat.mutedLifetimeNotice')
              : t('chat.mutedUntilNotice', {
                  until: formatMuteUntil(profile?.groupMutedUntil),
                })}
          </p>
        ) : (
          <>
            {replyingTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-[#F7F8F6] border border-[#E4E8E5] border-l-4 border-l-[#0B5D46] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#0B5D46] truncate">
                    {t('chat.replyingTo', { name: replyingTo.senderName })}
                  </p>
                  <p className="text-xs text-[#5C6963] truncate">{replyingTo.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  aria-label={t('chat.cancelReply')}
                  className="p-1.5 rounded-lg text-[#5C6963] hover:bg-[#E4E8E5]/60 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {pendingImage && (
              <div className="mb-2 flex items-center justify-between gap-2.5 rounded-xl bg-[#F7F8F6] border border-[#E4E8E5] px-2.5 py-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={pendingImage.previewUrl}
                    alt="Preview"
                    className="w-11 h-11 rounded-lg object-cover border border-[#D4DCD7] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111916] truncate">
                      {t('chat.imageReadyBadge', { size: pendingImage.sizeKB })}
                    </p>
                    <p className="text-[11px] text-[#5C6963] truncate">
                      {t('chat.autoDeletes24h')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPendingImage}
                  aria-label={t('common.cancel')}
                  className="p-1.5 rounded-lg text-[#5C6963] hover:bg-[#E4E8E5]/60 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <form onSubmit={handleSend} className="flex gap-2">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectImage}
                className="hidden"
              />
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
                className={`relative px-3 rounded-xl border flex items-center justify-center min-h-[44px] min-w-[44px] shrink-0 ${
                  canSendImage
                    ? 'border-[#D4DCD7] text-[#0B5D46] hover:bg-[#F7F8F6]'
                    : 'border-[#E4E8E5] text-[#9CA3AF] bg-[#F7F8F6]'
                }`}
              >
                {compressingImage ? (
                  <CircleLoader size="xs" />
                ) : (
                  <>
                    <ImagePlus className="w-4 h-4" />
                    {!canSendImage && (
                      <Lock className="w-2.5 h-2.5 absolute bottom-1 right-1 text-[#9CA3AF]" />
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
                className="flex-1 min-w-0 rounded-xl border border-[#D4DCD7] px-3.5 py-2.5 text-base sm:text-sm min-h-[44px] focus:outline-none focus:border-[#0B5D46]"
              />
              <button
                type="submit"
                disabled={sending || compressingImage || (!text.trim() && !pendingImage)}
                className="px-4 rounded-xl bg-[#0B5D46] text-white flex items-center justify-center disabled:opacity-50 min-h-[44px] min-w-[44px] shrink-0"
              >
                {sending ? <CircleLoader size="xs" tone="light" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        )}
      </div>

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            aria-label={t('common.close')}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt={t('chat.sharedPhotoAlt')}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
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
