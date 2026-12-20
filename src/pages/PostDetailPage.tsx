import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  addDoc,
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
import { ArrowLeft, Flag, Send, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { PostCard } from '../components/PostCard';
import { ReportModal } from '../components/ReportModal';
import { CircleLoader } from '../components/CircleLoader';
import {
  calculateLevelFromXp,
  checkClientRateLimit,
  evaluateTextModeration,
} from '../utils/moderation';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { CommentItem, Post, ReportTargetType } from '../types';

export const PostDetailPage: React.FC = () => {
  const { postId } = useParams<{ postId: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    firebaseUser,
    profile,
    isAdmin,
    keywords,
    blockedUserIds,
    blockedByUserIds,
    gamification,
    moderationSettings,
    awardActivityXp,
  } = useAuth();

  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [isLiked, setIsLiked] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reportInfo, setReportInfo] = useState<{
    type: ReportTargetType;
    id: string;
    ownerId?: string;
  } | null>(null);

  useEffect(() => {
    if (!postId || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const postRef = doc(db, 'posts', postId);

    const unsubPost = onSnapshot(
      postRef,
      (snap) => {
        if (!snap.exists()) {
          setPost(null);
          setLoading(false);
          return;
        }
        setPost({ id: snap.id, ...(snap.data() as Omit<Post, 'id'>) });
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `posts/${postId}`);
      }
    );

    getDoc(doc(db, 'posts', postId, 'likes', uid)).then((s) => setIsLiked(s.exists())).catch(() => {});
    getDoc(doc(db, 'users', uid, 'savedPosts', postId)).then((s) => setIsSaved(s.exists())).catch(() => {});

    const commentsQuery = query(
      collection(db, 'posts', postId, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(60)
    );
    const unsubComments = onSnapshot(
      commentsQuery,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `posts/${postId}/comments`);
      }
    );

    return () => {
      unsubPost();
      unsubComments();
    };
  }, [postId, firebaseUser]);

  const handleToggleLike = async (target: Post) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', target.id, 'likes', uid);
    const postRef = doc(db, 'posts', target.id);
    if (isLiked) {
      batch.delete(likeRef);
      batch.update(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
    } else {
      batch.set(likeRef, { uid, postId: target.id, createdAt: serverTimestamp() });
      batch.update(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
    }
    try {
      await batch.commit();
      if (!isLiked) {
        void awardActivityXp(2, `xp_like_${target.id}`, 3_600_000);
      }
      setIsLiked(!isLiked);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${target.id}/likes/${uid}`);
    }
  };

  const handleToggleSave = async (target: Post) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const saveRef = doc(db, 'users', uid, 'savedPosts', target.id);
    try {
      if (isSaved) {
        await deleteDoc(saveRef);
      } else {
        const batch = writeBatch(db);
        batch.set(saveRef, { postId: target.id, savedAt: serverTimestamp() });
        await batch.commit();
      }
      setIsSaved(!isSaved);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/savedPosts/${target.id}`);
    }
  };

  const handleDeletePost = async (target: Post) => {
    if (!window.confirm(t('postDetail.deletePostConfirm'))) return;
    try {
      await deleteDoc(doc(db, 'posts', target.id));
      navigate('/');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${target.id}`);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || !post || !commentText.trim()) return;
    setErrorMsg(null);

    if (blockedByUserIds.has(post.authorId) || blockedUserIds.has(post.authorId)) {
      setErrorMsg(t('postDetail.blockedFromCommenting'));
      return;
    }

    if (!checkClientRateLimit('comment', 6, 30_000)) {
      setErrorMsg(t('createPost.rateLimitError'));
      return;
    }

    const mod = evaluateTextModeration(commentText, keywords);
    if (mod.flagged) {
      try {
        await addDoc(collection(db, 'moderationLogs'), {
          userId: firebaseUser.uid,
          userNumericId: profile.numericId,
          contentType: 'comment_blocked',
          contentPreview: commentText.slice(0, 300),
          matchedKeywords: mod.matchedPhrases.slice(0, 10),
          severity: mod.severity === 'severe' ? 'severe' : 'strike',
          actionTaken: 'blocked_client_comment',
          createdAt: serverTimestamp(),
        });
        const nextStrikes = (profile.strikes || 0) + 1;
        const shouldBan =
          mod.severity === 'severe' || nextStrikes >= (moderationSettings.banThreshold || 3);
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          strikes: nextStrikes,
          isBanned: shouldBan,
          banReason: shouldBan ? `Auto-moderation: ${mod.matchedPhrases.join(', ')}` : '',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }
      setErrorMsg(t('createPost.moderationBlocked'));
      return;
    }

    setSubmitting(true);
    try {
      const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
      const batch = writeBatch(db);
      batch.set(commentRef, {
        postId: post.id,
        authorId: firebaseUser.uid,
        authorName: profile.name,
        authorNumericId: profile.numericId,
        authorAvatar: profile.avatarUrl || '',
        authorLevel: profile.level || 1,
        text: commentText.trim(),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const nextXp = (profile.xp || 0) + (gamification.xpComment || 5);
      const { level } = calculateLevelFromXp(
        nextXp,
        gamification.levelThresholds,
        profile.level || 1
      );
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        xp: nextXp,
        level,
        updatedAt: serverTimestamp(),
      });

      setCommentText('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/comments`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!post) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id, 'comments', commentId));
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}/comments/${commentId}`);
    }
  };

  if (loading) {
    return (
      <div className="w-full max-w-3xl mx-auto p-10 flex items-center justify-center">
        <CircleLoader size="md" />
      </div>
    );
  }

  if (!post) {
    return <div className="w-full max-w-3xl mx-auto p-6 text-center text-sm text-[#5E6B65]">{t('feed.noPosts')}</div>;
  }

  return (
    <div className="w-full max-w-3xl mx-auto min-w-0 space-y-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E8E3D5] bg-white"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="text-sm font-semibold font-mono-tabular text-[#5E6B65]">
          #{post.numericId}
        </span>
      </div>

      <PostCard
        post={post}
        isLiked={isLiked}
        isSaved={isSaved}
        onToggleLike={handleToggleLike}
        onToggleSave={handleToggleSave}
        onReport={(p) => setReportInfo({ type: 'post', id: p.id, ownerId: p.authorId })}
        onDelete={handleDeletePost}
        onEdit={(p) => navigate(`/edit/${p.id}`)}
      />

      {/* Comments Section */}
      <section className="bg-white border border-[#E8E3D5] rounded-2xl p-4 md:p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#18221E]">
          {t('postDetail.comments')} ({comments.length})
        </h2>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs">{errorMsg}</div>
        )}

        <form onSubmit={handleAddComment} className="flex gap-2">
          <input
            type="text"
            maxLength={800}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={t('postDetail.addComment')}
            className="flex-1 rounded-xl border border-[#E8E3D5] px-3.5 py-2.5 text-sm min-h-[44px] focus:outline-none focus:border-[#0B5345]"
          />
          <button
            type="submit"
            disabled={submitting || !commentText.trim()}
            className="px-4 rounded-xl bg-[#0B5345] text-white flex items-center justify-center disabled:opacity-50 min-h-[44px] min-w-[44px]"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        {comments.length === 0 ? (
          <p className="text-xs text-[#5E6B65] py-4 text-center">{t('postDetail.noComments')}</p>
        ) : (
          <div className="divide-y divide-[#EFECE2]">
            {comments
              .filter((c) => !blockedUserIds.has(c.authorId) && !blockedByUserIds.has(c.authorId))
              .map((comment) => {
                const canRemove = comment.authorId === firebaseUser?.uid || isAdmin;
                return (
                  <div key={comment.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <Link
                          to={`/profile/${comment.authorId}`}
                          className="font-semibold text-[#18221E] hover:text-[#0B5345]"
                        >
                          {comment.authorName}
                        </Link>
                        <span className="text-[#0B5345] font-medium">Lv{comment.authorLevel}</span>
                      </div>
                      <p className="mt-1 text-sm text-[#394640] break-words">{comment.text}</p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(comment.id)}
                          aria-label={t('common.delete')}
                          className="p-2 rounded-lg text-[#5E6B65] hover:text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {comment.authorId !== firebaseUser?.uid && (
                        <button
                          type="button"
                          onClick={() =>
                            setReportInfo({
                              type: 'comment',
                              id: `${post.id}_${comment.id}`,
                              ownerId: comment.authorId,
                            })
                          }
                          aria-label={t('feed.report')}
                          className="p-2 rounded-lg text-[#5E6B65] hover:text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      <ReportModal
        isOpen={!!reportInfo}
        onClose={() => setReportInfo(null)}
        targetType={reportInfo?.type || 'post'}
        targetId={reportInfo?.id || ''}
        targetOwnerId={reportInfo?.ownerId}
      />
    </div>
  );
};
