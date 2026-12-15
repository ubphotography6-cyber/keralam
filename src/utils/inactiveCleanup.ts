import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { toMillis } from '../components/MessageTicks';
import type { UserProfile } from '../types';

export const INACTIVE_USER_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000; // 6 months (180 days)

export function getUserLastActivityMs(user: Partial<UserProfile> | null | undefined): number {
  if (!user) return 0;
  return Math.max(
    toMillis(user.lastSeen),
    toMillis(user.updatedAt),
    toMillis(user.createdAt)
  );
}

export function isUserInactiveOver6Months(
  user: Partial<UserProfile> | null | undefined,
  nowMs = Date.now()
): boolean {
  const lastMs = getUserLastActivityMs(user);
  if (lastMs <= 0) return false;
  return nowMs - lastMs >= INACTIVE_USER_MAX_AGE_MS;
}

async function deleteSubcollectionDocs(uid: string, subcollectionName: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, subcollectionName), limit(200)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch {
    // Non-blocking subcollection cleanup
  }
}

export async function cleanupInactiveUsersClient(options?: {
  currentUid?: string;
  maxDeletes?: number;
}): Promise<number> {
  const nowMs = Date.now();
  const maxDeletes = options?.maxDeletes ?? 25;

  const [usersSnap, adminsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(300))),
    getDocs(query(collection(db, 'admins'), limit(100))),
  ]);

  const adminUids = new Set(adminsSnap.docs.map((d) => d.id));
  const inactiveUsers = usersSnap.docs
    .map((d) => d.data() as UserProfile)
    .filter((u) => {
      if (!u.uid) return false;
      if (u.uid === options?.currentUid) return false;
      if (adminUids.has(u.uid)) return false;
      return isUserInactiveOver6Months(u, nowMs);
    })
    .slice(0, maxDeletes);

  let removedCount = 0;

  for (const user of inactiveUsers) {
    try {
      await Promise.all([
        deleteSubcollectionDocs(user.uid, 'savedPosts'),
        deleteSubcollectionDocs(user.uid, 'followers'),
        deleteSubcollectionDocs(user.uid, 'following'),
        deleteSubcollectionDocs(user.uid, 'notifications'),
      ]);

      // Delete user's posts if any
      try {
        const postsSnap = await getDocs(
          query(collection(db, 'posts'), where('authorId', '==', user.uid), limit(100))
        );
        if (!postsSnap.empty) {
          const postBatch = writeBatch(db);
          postsSnap.docs.forEach((p) => postBatch.delete(p.ref));
          await postBatch.commit();
        }
      } catch {
        // Non-blocking
      }

      const deletions: Promise<unknown>[] = [
        deleteDoc(doc(db, 'userPrivate', user.uid)).catch(() => {}),
        deleteDoc(doc(db, 'groupChat', 'main', 'receipts', user.uid)).catch(() => {}),
      ];
      if (user.numericId) {
        deletions.push(deleteDoc(doc(db, 'userIdRegistry', user.numericId)).catch(() => {}));
      }
      await Promise.all(deletions);

      await deleteDoc(doc(db, 'users', user.uid));
      removedCount++;
    } catch {
      // Skip if single record fails
    }
  }

  return removedCount;
}
