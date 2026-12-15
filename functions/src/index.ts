import * as admin from 'firebase-admin';
import { v2 as cloudinary } from 'cloudinary';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

admin.initializeApp();
const db = admin.firestore();

// Cloudinary Admin SDK configuration (API secret stays strictly server-side)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

interface KeywordDoc {
  phrase: string;
  category: 'sexual_contact' | 'illegal_deals' | 'scams' | 'abuse';
  severity: 'severe' | 'strike';
  active: boolean;
}

const FALLBACK_KEYWORDS: KeywordDoc[] = [
  { phrase: 'paid sex', category: 'sexual_contact', severity: 'severe', active: true },
  { phrase: 'escort service', category: 'sexual_contact', severity: 'severe', active: true },
  { phrase: 'call girl', category: 'sexual_contact', severity: 'severe', active: true },
  { phrase: 'ganja', category: 'illegal_deals', severity: 'severe', active: true },
  { phrase: 'kanjav', category: 'illegal_deals', severity: 'severe', active: true },
  { phrase: 'fake visa', category: 'scams', severity: 'severe', active: true },
];

async function scanTextWithFirestoreKeywords(text: string) {
  const snap = await db.collection('keywords').where('active', '==', true).get();
  const list: KeywordDoc[] = snap.empty
    ? FALLBACK_KEYWORDS
    : snap.docs.map((d) => d.data() as KeywordDoc);

  const normalized = text.toLowerCase();
  const matched: string[] = [];
  const categories = new Set<string>();
  let severity: 'none' | 'strike' | 'severe' = 'none';

  for (const kw of list) {
    if (kw.phrase && normalized.includes(kw.phrase.toLowerCase())) {
      matched.push(kw.phrase);
      categories.add(kw.category);
      if (kw.severity === 'severe') severity = 'severe';
      else if (severity !== 'severe') severity = 'strike';
    }
  }

  return {
    flagged: matched.length > 0,
    hasSexualContent: categories.has('sexual_contact'),
    hasIllegalDeal: categories.has('illegal_deals'),
    severity,
    matched,
  };
}

async function applyStrikeAndMaybeBan(uid: string, reason: string, severe: boolean) {
  const userRef = db.collection('users').doc(uid);
  const modSnap = await db.collection('settings').doc('moderation').get();
  const banThreshold = Number(modSnap.data()?.banThreshold || 3);

  let bannedNow = false;
  await db.runTransaction(async (tx) => {
    const uSnap = await tx.get(userRef);
    if (!uSnap.exists) return;
    const currentStrikes = Number(uSnap.data()?.strikes || 0);
    const nextStrikes = currentStrikes + 1;
    bannedNow = severe || nextStrikes >= banThreshold;
    tx.update(userRef, {
      strikes: nextStrikes,
      isBanned: bannedNow,
      banReason: bannedNow ? reason : '',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  if (bannedNow) {
    await admin.auth().revokeRefreshTokens(uid).catch(() => {});
  }
}

// 1. Server-side Moderation Trigger: Posts
export const moderatePostOnCreate = onDocumentCreated('posts/{postId}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const data = snap.data();
  const combined = `${data.title || ''} ${data.description || ''} ${data.jobTitle || ''} ${data.jobLocation || ''}`;
  const result = await scanTextWithFirestoreKeywords(combined);

  if (!result.flagged) return;

  if (result.hasSexualContent || result.severity === 'severe') {
    // Delete post immediately & destroy images if any
    const images = (data.images || []) as { public_id?: string }[];
    for (const img of images) {
      if (img.public_id) {
        await cloudinary.uploader.destroy(img.public_id).catch(() => {});
      }
    }
    await snap.ref.delete();
  } else {
    await snap.ref.update({ status: 'removed' });
  }

  await db.collection('moderationLogs').add({
    userId: data.authorId,
    userNumericId: data.authorNumericId || '',
    contentType: 'post',
    contentPreview: combined.slice(0, 350),
    matchedKeywords: result.matched,
    severity: result.severity === 'severe' ? 'severe' : 'strike',
    actionTaken: 'auto_removed_post',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  await db.collection('users').doc(data.authorId).collection('notifications').add({
    uid: data.authorId,
    title: 'Content Removed',
    body: 'Your post was automatically removed because it violated community guidelines.',
    read: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  await applyStrikeAndMaybeBan(
    data.authorId,
    `Auto-moderation post: ${result.matched.join(', ')}`,
    result.severity === 'severe'
  );
});

// 2. Server-side Moderation Trigger: Comments
export const moderateCommentOnCreate = onDocumentCreated(
  'posts/{postId}/comments/{commentId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data();
    const result = await scanTextWithFirestoreKeywords(data.text || '');
    if (!result.flagged) return;

    await snap.ref.delete();
    await db.collection('posts').doc(event.params.postId).update({
      commentsCount: admin.firestore.FieldValue.increment(-1),
    }).catch(() => {});

    await db.collection('moderationLogs').add({
      userId: data.authorId,
      userNumericId: data.authorNumericId || '',
      contentType: 'comment',
      contentPreview: String(data.text || '').slice(0, 350),
      matchedKeywords: result.matched,
      severity: result.severity === 'severe' ? 'severe' : 'strike',
      actionTaken: 'auto_removed_comment',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await db.collection('users').doc(data.authorId).collection('notifications').add({
      uid: data.authorId,
      title: 'Comment Removed',
      body: 'Your comment was automatically removed because it violated community guidelines.',
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await applyStrikeAndMaybeBan(
      data.authorId,
      `Auto-moderation comment: ${result.matched.join(', ')}`,
      result.severity === 'severe'
    );
  }
);

// 3. Server-side Moderation Trigger: Private Chat Messages (Flags ONLY violating messages for Admin)
export const moderatePrivateMessageOnCreate = onDocumentCreated(
  'chats/{chatId}/messages/{messageId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data();
    const result = await scanTextWithFirestoreKeywords(data.text || '');
    if (!result.flagged) return;

    await snap.ref.update({ isFlagged: true });
    await db.collection('flaggedChats').add({
      userId: data.senderId,
      userName: data.senderName || 'Member',
      chatType: 'private',
      chatId: event.params.chatId,
      messageId: event.params.messageId,
      messageText: String(data.text || '').slice(0, 1500),
      matchedKeywords: result.matched,
      status: 'open',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await applyStrikeAndMaybeBan(
      data.senderId,
      `Flagged private chat: ${result.matched.join(', ')}`,
      result.severity === 'severe'
    );
  }
);

// 4. Server-side Moderation Trigger: Group Chat Messages
export const moderateGroupMessageOnCreate = onDocumentCreated(
  'groupChat/main/messages/{messageId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data();
    const result = await scanTextWithFirestoreKeywords(data.text || '');
    if (!result.flagged) return;

    await snap.ref.update({ isFlagged: true });
    await db.collection('flaggedChats').add({
      userId: data.senderId,
      userName: data.senderName || 'Member',
      userNumericId: data.senderNumericId || '',
      chatType: 'group',
      chatId: 'main',
      messageId: event.params.messageId,
      messageText: String(data.text || '').slice(0, 1500),
      matchedKeywords: result.matched,
      status: 'open',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await applyStrikeAndMaybeBan(
      data.senderId,
      `Flagged group chat: ${result.matched.join(', ')}`,
      result.severity === 'severe'
    );
  }
);

// 5. Daily Scheduled Cleanup: Delete posts > 30 days + subcollections + Cloudinary images
async function runPostCleanup(): Promise<number> {
  const cutoff = admin.firestore.Timestamp.fromMillis(
    Date.now() - 30 * 24 * 60 * 60 * 1000
  );
  const oldPosts = await db
    .collection('posts')
    .where('createdAt', '<', cutoff)
    .limit(200)
    .get();

  let deletedCount = 0;
  for (const postDoc of oldPosts.docs) {
    const data = postDoc.data();
    const images = (data.images || []) as { public_id?: string }[];
    for (const img of images) {
      if (img.public_id) {
        await cloudinary.uploader.destroy(img.public_id).catch(() => {});
      }
    }

    const comments = await postDoc.ref.collection('comments').get();
    const likes = await postDoc.ref.collection('likes').get();
    const batch = db.batch();
    comments.docs.forEach((c) => batch.delete(c.ref));
    likes.docs.forEach((l) => batch.delete(l.ref));
    batch.delete(postDoc.ref);
    await batch.commit();
    deletedCount++;
  }
  return deletedCount;
}

export const dailyCleanupOldPosts = onSchedule('every 24 hours', async () => {
  await runPostCleanup();
});

// 6. Hourly Scheduled Cleanup: Delete chat images older than 24 hours from Cloudinary & chat
async function runExpiredChatImagesCleanup(): Promise<number> {
  const nowMs = Date.now();
  const cutoffTs = admin.firestore.Timestamp.fromMillis(nowMs - 24 * 60 * 60 * 1000);
  let cleanedCount = 0;

  const destroyAndDelete = async (docSnap: admin.firestore.QueryDocumentSnapshot) => {
    const data = docSnap.data();
    const publicId = typeof data.imagePublicId === 'string' ? data.imagePublicId : '';
    const expiresAt = typeof data.imageExpiresAt === 'number' ? data.imageExpiresAt : 0;
    const createdMs = data.createdAt?.toMillis?.() ?? 0;
    const isExpired =
      (expiresAt > 0 && nowMs >= expiresAt) ||
      (createdMs > 0 && createdMs <= cutoffTs.toMillis());
    if (!publicId || !isExpired) return;
    await cloudinary.uploader.destroy(publicId, { invalidate: true }).catch(() => {});
    await docSnap.ref.delete().catch(() => {});
    cleanedCount++;
  };

  const groupExpired = await db
    .collection('groupChat')
    .doc('main')
    .collection('messages')
    .where('imageExpiresAt', '<=', nowMs)
    .limit(200)
    .get();
  for (const docSnap of groupExpired.docs) {
    await destroyAndDelete(docSnap);
  }

  const chatsSnap = await db.collection('chats').limit(200).get();
  for (const chatDoc of chatsSnap.docs) {
    const expiredMsgs = await chatDoc.ref
      .collection('messages')
      .where('imageExpiresAt', '<=', nowMs)
      .limit(100)
      .get();
    for (const msgDoc of expiredMsgs.docs) {
      await destroyAndDelete(msgDoc);
    }
  }

  return cleanedCount;
}

export const hourlyCleanupExpiredChatImages = onSchedule('every 1 hours', async () => {
  await runExpiredChatImagesCleanup();
});

// 7. Weekly Scheduled Cleanup: Clear ALL private & group chat messages every 7 days
async function runChatCleanup(): Promise<void> {
  // Delete group chat messages in batches
  const groupMsgs = await db.collection('groupChat').doc('main').collection('messages').limit(500).get();
  if (!groupMsgs.empty) {
    const batch = db.batch();
    for (const d of groupMsgs.docs) {
      const publicId = d.data()?.imagePublicId;
      if (typeof publicId === 'string' && publicId) {
        await cloudinary.uploader.destroy(publicId, { invalidate: true }).catch(() => {});
      }
      batch.delete(d.ref);
    }
    await batch.commit();
  }

  // Delete all private chat messages
  const chatsSnap = await db.collection('chats').get();
  for (const chatDoc of chatsSnap.docs) {
    const msgs = await chatDoc.ref.collection('messages').limit(500).get();
    if (!msgs.empty) {
      const batch = db.batch();
      for (const m of msgs.docs) {
        const publicId = m.data()?.imagePublicId;
        if (typeof publicId === 'string' && publicId) {
          await cloudinary.uploader.destroy(publicId, { invalidate: true }).catch(() => {});
        }
        batch.delete(m.ref);
      }
      batch.update(chatDoc.ref, { lastMessage: '', unreadCounts: {} });
      await batch.commit();
    }
  }
}

export const weeklyCleanupChats = onSchedule('0 3 * * 0', async () => {
  await runChatCleanup();
});

// 7. Admin Custom Claim + Manual Cleanup Callable Endpoints
async function assertCallerIsAdmin(uid?: string, token?: Record<string, unknown>) {
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required');
  if (token?.admin === true) return;
  const adminSnap = await db.collection('admins').doc(uid).get();
  if (!adminSnap.exists) {
    throw new HttpsError('permission-denied', 'Admin privileges required');
  }
}

export const setAdminClaim = onCall(async (request) => {
  await assertCallerIsAdmin(request.auth?.uid, request.auth?.token);
  const { targetUid, isAdmin } = request.data as { targetUid: string; isAdmin: boolean };
  await admin.auth().setCustomUserClaims(targetUid, { admin: Boolean(isAdmin) });
  if (isAdmin) {
    await db.collection('admins').doc(targetUid).set({
      uid: targetUid,
      grantedBy: request.auth?.uid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } else {
    await db.collection('admins').doc(targetUid).delete();
  }
  return { success: true };
});

export const manualCleanupPosts = onCall(async (request) => {
  await assertCallerIsAdmin(request.auth?.uid, request.auth?.token);
  const deletedCount = await runPostCleanup();
  return { deletedCount };
});

export const manualCleanupChats = onCall(async (request) => {
  await assertCallerIsAdmin(request.auth?.uid, request.auth?.token);
  await runChatCleanup();
  return { cleared: true };
});

// 8. Daily Scheduled Cleanup: Auto-remove profiles & details inactive for > 6 months (180 days)
const INACTIVE_USER_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

async function deleteSubcollectionAll(
  parentRef: admin.firestore.DocumentReference,
  subcollectionName: string
): Promise<void> {
  const snap = await parentRef.collection(subcollectionName).limit(500).get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

async function runInactiveUsersCleanup(): Promise<number> {
  const cutoffMs = Date.now() - INACTIVE_USER_MAX_AGE_MS;
  const [usersSnap, adminsSnap] = await Promise.all([
    db.collection('users').limit(500).get(),
    db.collection('admins').get(),
  ]);
  const adminUids = new Set(adminsSnap.docs.map((d) => d.id));
  let deletedCount = 0;

  for (const userDoc of usersSnap.docs) {
    const uid = userDoc.id;
    if (adminUids.has(uid)) continue;

    const data = userDoc.data();
    const toMs = (val: unknown): number => {
      if (!val || typeof val !== 'object') return 0;
      const maybe = val as { toMillis?: () => number };
      return typeof maybe.toMillis === 'function' ? maybe.toMillis() : 0;
    };
    const lastActiveMs = Math.max(
      toMs(data.lastSeen),
      toMs(data.updatedAt),
      toMs(data.createdAt)
    );
    if (lastActiveMs <= 0 || lastActiveMs > cutoffMs) continue;

    if (typeof data.avatarPublicId === 'string' && data.avatarPublicId) {
      await cloudinary.uploader.destroy(data.avatarPublicId).catch(() => {});
    }

    // Delete user's posts and their images/comments/likes
    const userPosts = await db.collection('posts').where('authorId', '==', uid).limit(200).get();
    for (const postDoc of userPosts.docs) {
      const imgs = (postDoc.data().images || []) as { public_id?: string }[];
      for (const img of imgs) {
        if (img.public_id) {
          await cloudinary.uploader.destroy(img.public_id).catch(() => {});
        }
      }
      await deleteSubcollectionAll(postDoc.ref, 'comments');
      await deleteSubcollectionAll(postDoc.ref, 'likes');
      await postDoc.ref.delete();
    }

    await Promise.all([
      deleteSubcollectionAll(userDoc.ref, 'savedPosts'),
      deleteSubcollectionAll(userDoc.ref, 'followers'),
      deleteSubcollectionAll(userDoc.ref, 'following'),
      deleteSubcollectionAll(userDoc.ref, 'notifications'),
      db.collection('userPrivate').doc(uid).delete().catch(() => {}),
      db.collection('groupChat').doc('main').collection('receipts').doc(uid).delete().catch(() => {}),
      typeof data.numericId === 'string' && data.numericId
        ? db.collection('userIdRegistry').doc(data.numericId).delete().catch(() => {})
        : Promise.resolve(),
    ]);

    await userDoc.ref.delete();
    await admin.auth().deleteUser(uid).catch(() => {});
    deletedCount++;
  }

  return deletedCount;
}

export const dailyCleanupInactiveUsers = onSchedule('every 24 hours', async () => {
  await runInactiveUsersCleanup();
});

export const manualCleanupInactiveUsers = onCall(async (request) => {
  await assertCallerIsAdmin(request.auth?.uid, request.auth?.token);
  const deletedCount = await runInactiveUsersCleanup();
  return { deletedCount };
});

