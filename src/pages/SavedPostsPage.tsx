import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { Bookmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { PostCard } from '../components/PostCard';
import { ReportModal } from '../components/ReportModal';
import { CircleLoader } from '../components/CircleLoader';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { Post } from '../types';

export const SavedPostsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { firebaseUser } = useAuth();

  const [posts, setPosts] = useState<Post[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [reportTarget, setReportTarget] = useState<Post | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    setLoading(true);

    getDocs(query(collection(db, 'users', uid, 'savedPosts'), limit(50)))
      .then(async (snap) => {
        const postSnaps = await Promise.all(
          snap.docs.map((d) => getDoc(doc(db, 'posts', d.id)))
        );
        const loaded = postSnaps
          .filter((s) => s.exists())
          .map((s) => ({ id: s.id, ...(s.data() as Omit<Post, 'id'>) }));

        const likes = await Promise.all(
          loaded.map((p) => getDoc(doc(db, 'posts', p.id, 'likes', uid)))
        );
        const likedSet = new Set<string>();
        likes.forEach((l, i) => {
          if (l.exists()) likedSet.add(loaded[i].id);
        });
        setLikedIds(likedSet);
        setPosts(loaded);
      })
      .catch((err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/savedPosts`))
      .finally(() => setLoading(false));
  }, [firebaseUser]);

  const handleUnsave = async (post: Post) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedPosts', post.id));
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/savedPosts/${post.id}`);
    }
  };

  const handleToggleLike = async (post: Post) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const liked = likedIds.has(post.id);
    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', post.id, 'likes', uid);
    const postRef = doc(db, 'posts', post.id);

    if (liked) {
      batch.delete(likeRef);
      batch.update(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
    } else {
      batch.set(likeRef, { uid, postId: post.id, createdAt: serverTimestamp() });
      batch.update(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
    }
    await batch.commit();
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (liked) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: Math.max(0, (p.likesCount || 0) + (liked ? -1 : 1)) } : p
      )
    );
  };

  return (
    <div className="w-full max-w-5xl mx-auto min-w-0 space-y-4 lg:space-y-5">
      <div className="flex items-center gap-2.5">
        <Bookmark className="w-5 h-5 text-[#0B5345] shrink-0" />
        <h1 className="fluid-page-title font-extrabold tracking-tight text-[#18221E]">{t('nav.saved')}</h1>
      </div>

      {loading ? (
        <div className="p-10 flex items-center justify-center">
          <CircleLoader size="md" />
        </div>
      ) : posts.length === 0 ? (
        <div className="bg-white border border-[#E8E3D5] rounded-3xl p-8 text-center text-sm text-[#5E6B65] shadow-[0_2px_12px_rgba(11,83,69,0.04)]">
          {t('feed.noPosts')}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 lg:gap-5 items-start">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              isLiked={likedIds.has(post.id)}
              isSaved
              onToggleLike={handleToggleLike}
              onToggleSave={handleUnsave}
              onReport={(p) => setReportTarget(p)}
              onEdit={(p) => navigate(`/edit/${p.id}`)}
            />
          ))}
        </div>
      )}

      <ReportModal
        isOpen={!!reportTarget}
        onClose={() => setReportTarget(null)}
        targetType="post"
        targetId={reportTarget?.id || ''}
        targetOwnerId={reportTarget?.authorId}
      />
    </div>
  );
};
