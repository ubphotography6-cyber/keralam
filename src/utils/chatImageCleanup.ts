import { collection, deleteDoc, doc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { toMillis } from '../components/MessageTicks';
import { deleteChatImageFromCloudinary } from './cloudinary';
import type { ChatMessage, UserProfile } from '../types';

export const CHAT_IMAGE_TTL_MS = 24 * 60 * 60 * 1000; // 1 day

const inFlightCleanupPaths = new Set<string>();

export function canUserSendGroupChatImage(
  profile?: Pick<UserProfile, 'level' | 'canSendGroupImage'> | null,
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  if (!profile) return false;
  if (profile.canSendGroupImage === true) return true;
  if (profile.canSendGroupImage === false) return false;
  return (profile.level || 1) >= 8;
}

export function canUserSendPrivateChatImage(
  profile?: Pick<UserProfile, 'level'> | null,
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  if (!profile) return false;
  return (profile.level || 1) >= 8;
}

export function isChatImageExpired(
  msg: Partial<Pick<ChatMessage, 'imageUrl' | 'imagePublicId' | 'imageExpiresAt' | 'createdAt'>>,
  nowMs = Date.now()
): boolean {
  if (!msg.imageUrl && !msg.imagePublicId) return false;
  if (typeof msg.imageExpiresAt === 'number' && msg.imageExpiresAt > 0) {
    return nowMs >= msg.imageExpiresAt;
  }
  const createdMs = toMillis(msg.createdAt);
  return createdMs > 0 && nowMs - createdMs >= CHAT_IMAGE_TTL_MS;
}

export async function cleanupExpiredChatImageMessages(
  items: Array<{ msg: ChatMessage; messagePath: string }>
): Promise<number> {
  const nowMs = Date.now();
  let deletedCount = 0;

  for (const item of items) {
    if (!isChatImageExpired(item.msg, nowMs)) continue;
    if (!item.messagePath || inFlightCleanupPaths.has(item.messagePath)) continue;

    inFlightCleanupPaths.add(item.messagePath);
    try {
      if (item.msg.imagePublicId) {
        await deleteChatImageFromCloudinary(item.msg.imagePublicId, item.messagePath).catch(() => {});
      }
      const segments = item.messagePath.split('/').filter(Boolean);
      if (segments.length >= 2 && segments.length % 2 === 0) {
        await deleteDoc(doc(db, segments[0], ...segments.slice(1))).catch(() => {});
        deletedCount++;
      }
    } finally {
      inFlightCleanupPaths.delete(item.messagePath);
    }
  }

  return deletedCount;
}

export async function runBackgroundExpiredChatImageCleanup(
  privateChatIds: string[]
): Promise<number> {
  const nowMs = Date.now();
  const pending: Array<{ msg: ChatMessage; messagePath: string }> = [];

  try {
    const groupSnap = await getDocs(
      query(
        collection(db, 'groupChat', 'main', 'messages'),
        where('imageExpiresAt', '<=', nowMs),
        limit(40)
      )
    );
    groupSnap.docs.forEach((d) => {
      pending.push({
        msg: { id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) },
        messagePath: `groupChat/main/messages/${d.id}`,
      });
    });
  } catch {
    // Non-blocking
  }

  for (const chatId of privateChatIds.slice(0, 15)) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'chats', chatId, 'messages'),
          where('imageExpiresAt', '<=', nowMs),
          limit(20)
        )
      );
      snap.docs.forEach((d) => {
        pending.push({
          msg: { id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) },
          messagePath: `chats/${chatId}/messages/${d.id}`,
        });
      });
    } catch {
      // Non-blocking
    }
  }

  if (pending.length === 0) return 0;
  return cleanupExpiredChatImageMessages(pending);
}
