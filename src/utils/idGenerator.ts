import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

/**
 * Generates a guaranteed-unique 5-digit numeric user ID (10000 - 99999)
 * using an atomic Firestore transaction + lookup registry.
 */
export async function allocateUniqueUserId(uid: string): Promise<string> {
  const counterRef = doc(db, 'counters', 'userSeq');
  try {
    return await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const exists = counterSnap.exists();
      const candidate = exists ? Number(counterSnap.data().nextId || 10001) : 10000;

      if (candidate < 10000 || candidate > 99999) {
        throw new Error('User ID range exhausted');
      }

      const finalCode = String(candidate);
      const finalRegRef = doc(db, 'userIdRegistry', finalCode);
      const regSnap = await tx.get(finalRegRef);
      if (regSnap.exists()) {
        throw new Error(`User ID ${finalCode} already allocated; retry transaction`);
      }

      // On create: nextId === 10001. On update: nextId === existing.nextId + 1.
      tx.set(counterRef, { nextId: candidate + 1 });
      tx.set(finalRegRef, { uid, createdAt: serverTimestamp() });
      return finalCode;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'counters/userSeq');
  }
}

/**
 * Generates a guaranteed-unique 6-digit numeric post ID (100000 - 999999)
 * using an atomic Firestore transaction + lookup registry.
 */
export async function allocateUniquePostId(postId: string, authorId: string): Promise<string> {
  const counterRef = doc(db, 'counters', 'postSeq');
  try {
    return await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const exists = counterSnap.exists();
      const candidate = exists ? Number(counterSnap.data().nextId || 100001) : 100000;

      if (candidate < 100000 || candidate > 999999) {
        throw new Error('Post ID range exhausted');
      }

      const finalCode = String(candidate);
      const finalRegRef = doc(db, 'postIdRegistry', finalCode);
      const regSnap = await tx.get(finalRegRef);
      if (regSnap.exists()) {
        throw new Error(`Post ID ${finalCode} already allocated; retry transaction`);
      }

      // On create: nextId === 100001. On update: nextId === existing.nextId + 1.
      tx.set(counterRef, { nextId: candidate + 1 });
      tx.set(finalRegRef, { postId, authorId, createdAt: serverTimestamp() });
      return finalCode;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'counters/postSeq');
  }
}
