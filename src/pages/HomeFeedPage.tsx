import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { ChevronRight, ListChecks, Plus, Search, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { getCityLabel, getDistrictLabel } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { isProfileComplete } from '../components/CompleteProfileForm';
import { PostCard } from '../components/PostCard';
import { ReportModal } from '../components/ReportModal';
import { CircleLoader } from '../components/CircleLoader';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { calculateLevelFromXp } from '../utils/moderation';
import { getAvatarColorClass, getInitials } from '../utils/avatarColors';
import type { Post } from '../types';

const PAGE_SIZE = 10;

export const HomeFeedPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    firebaseUser,
    profile,
    blockedUserIds,
    blockedByUserIds,
    gamification,
    awardActivityXp,
  } = useAuth();
  const navigate = useNavigate();

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);

  const [searchTerm, setSearchTerm] = useState('');

  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [followingApprovedIds, setFollowingApprovedIds] = useState<Set<string>>(new Set());
  const [reportTarget, setReportTarget] = useState<Post | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Load user's saved posts and approved following list once
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    getDocs(query(collection(db, 'users', uid, 'savedPosts'), limit(100)))
      .then((snap) => setSavedIds(new Set(snap.docs.map((d) => d.id))))
      .catch(() => {});

    getDocs(
      query(
        collection(db, 'users', uid, 'following'),
        where('status', '==', 'approved'),
        limit(100)
      )
    )
      .then((snap) => setFollowingApprovedIds(new Set(snap.docs.map((d) => d.id))))
      .catch(() => {});
  }, [firebaseUser]);

  const fetchPosts = useCallback(
    async (reset = false) => {
      if (!firebaseUser) return;
      if (reset) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const constraints = [
          where('status', '==', 'active'),
          where('authorIsPrivate', '==', false),
          orderBy('createdAt', 'desc'),
          orderBy(documentId()),
          ...(reset || !lastDoc ? [] : [startAfter(lastDoc)]),
          limit(PAGE_SIZE),
        ];

        const q = query(collection(db, 'posts'), ...constraints);
        const snap = await getDocs(q);
        const loaded = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Post, 'id'>),
        }));

        // Check likes for loaded posts
        const uid = firebaseUser.uid;
        const likeChecks = await Promise.all(
          loaded.map((p) =>
            getDocs(
              query(collection(db, 'posts', p.id, 'likes'), where('uid', '==', uid), limit(1))
            )
          )
        );

        setLikedIds((prev) => {
          const next = new Set(reset ? [] : prev);
          likeChecks.forEach((lSnap, i) => {
            if (!lSnap.empty) next.add(loaded[i].id);
          });
          return next;
        });

        setLastDoc(snap.docs[snap.docs.length - 1] ?? null);
        setHasMore(snap.docs.length === PAGE_SIZE);
        setPosts((prev) => (reset ? loaded : [...prev, ...loaded]));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'posts');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [firebaseUser, lastDoc]
  );

  useEffect(() => {
    setLastDoc(null);
    fetchPosts(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser]);

  // Infinite scroll IntersectionObserver
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          fetchPosts(false);
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, fetchPosts]);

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

    try {
      await batch.commit();
      if (!liked) {
        void awardActivityXp(2, `xp_like_${post.id}`, 3_600_000);
      }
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
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/likes/${uid}`);
    }
  };

  const handleToggleSave = async (post: Post) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const saved = savedIds.has(post.id);
    const saveRef = doc(db, 'users', uid, 'savedPosts', post.id);
    try {
      if (saved) {
        await deleteDoc(saveRef);
      } else {
        const batch = writeBatch(db);
        batch.set(saveRef, { postId: post.id, savedAt: serverTimestamp() });
        await batch.commit();
      }
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (saved) next.delete(post.id);
        else next.add(post.id);
        return next;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/savedPosts/${post.id}`);
    }
  };

  const handleDeletePost = async (post: Post) => {
    if (!window.confirm(t('postDetail.deletePostConfirm'))) return;
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  // Client-side filter for blocked users, private accounts, and search term (6-digit Post ID or keyword)
  const visiblePosts = posts.filter((post) => {
    if (blockedUserIds.has(post.authorId) || blockedByUserIds.has(post.authorId)) return false;
    if (
      post.authorIsPrivate &&
      post.authorId !== firebaseUser?.uid &&
      !followingApprovedIds.has(post.authorId)
    ) {
      return false;
    }
    if (!searchTerm.trim()) return true;
    const q = searchTerm.trim().toLowerCase();
    return (
      post.numericId.includes(q) ||
      post.title.toLowerCase().includes(q) ||
      post.description.toLowerCase().includes(q) ||
      post.authorName.toLowerCase().includes(q) ||
      (post.jobLocation || '').toLowerCase().includes(q)
    );
  });

  const levelInfo = calculateLevelFromXp(
    profile?.xp || 0,
    gamification.levelThresholds,
    profile?.level || 1
  );

  return (
    <div className="w-full grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_270px] lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_368px] gap-4 lg:gap-6 items-start">
      {/* Left Main Feed Column */}
      <div className="space-y-4 min-w-0 w-full max-w-3xl mx-auto">
        {profile && !isProfileComplete(profile) && (
          <div className="bg-white border border-[#D4AF37]/50 rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#18221E]">
                {t('profile.incompleteNoticeTitle')}
              </p>
              <p className="text-xs text-[#5E6B65] leading-relaxed">
                {t('profile.incompleteNoticeDesc')}
              </p>
            </div>
            <Link
              to="/complete-profile"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] shrink-0 min-h-[40px] transition-colors"
            >
              {t('profile.completeNow')}
            </Link>
          </div>
        )}

        {profile && (
          <Link
            to="/daily-tasks"
            className="md:hidden bg-gradient-to-r from-[#0B5345] to-[#117A65] text-white rounded-3xl px-4 py-3.5 flex items-center justify-between gap-3 shadow-sm hover:opacity-95 transition-opacity"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[#F2B632] text-[#18221E] flex items-center justify-center shrink-0">
                <ListChecks className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {t('dailyTasks.title')} · {t('dailyTasks.xpRange')}
                </p>
                <p className="text-[11px] font-mono-tabular text-white/80 truncate">
                  Lv{levelInfo.level} · {profile.xp} XP
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#F2B632] shrink-0" />
          </Link>
        )}

        {/* Search Bar */}
        <div className="min-w-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5E6B65] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('feed.searchPlaceholder')}
              className="w-full h-9 min-h-[36px] pl-9 pr-3.5 rounded-full bg-[#EFECE2] border border-transparent text-[#18221E] placeholder:text-[#6D7872] text-[13px] sm:text-xs focus:outline-none focus:bg-white focus:border-[#0B5345] transition-colors"
            />
          </div>
        </div>

        {/* Posts List */}
        {loading ? (
          <div className="bg-white border border-[#E8E3D5] rounded-3xl p-10 flex items-center justify-center">
            <CircleLoader size="md" />
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="bg-white border border-[#E8E3D5] rounded-3xl p-8 text-center space-y-4">
            <p className="text-sm text-[#5E6B65]">{t('feed.noPosts')}</p>
            <button
              type="button"
              onClick={() => navigate('/create')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0B5345] text-white text-sm font-semibold hover:bg-[#083F35] min-h-[44px] transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t('feed.createFirstPost')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {visiblePosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                isLiked={likedIds.has(post.id)}
                isSaved={savedIds.has(post.id)}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onReport={(p) => setReportTarget(p)}
                onDelete={handleDeletePost}
                onEdit={(p) => navigate(`/edit/${p.id}`)}
                compact
              />
            ))}

            <div ref={sentinelRef} className="py-4 text-center">
              {loadingMore && (
                <CircleLoader size="sm" />
              )}
              {!loadingMore && hasMore && (
                <button
                  type="button"
                  onClick={() => fetchPosts(false)}
                  className="px-5 py-2 rounded-full border border-[#E8E3D5] bg-white text-xs font-semibold text-[#0B5345] hover:bg-[#EFECE2] min-h-[40px] transition-colors"
                >
                  {t('common.loadMore')}
                </button>
              )}
              {!hasMore && visiblePosts.length > 0 && (
                <span className="text-xs text-[#5E6B65]">{t('common.noMorePosts')}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right Tablet & Desktop Info / Daily Task Sidebar */}
      <aside className="hidden md:block space-y-4 sticky top-[4.75rem] lg:top-6 min-w-0">
        {profile && (
          <div className="bg-white border border-[#E8E3D5] rounded-3xl overflow-hidden shadow-[0_2px_12px_rgba(11,83,69,0.05)]">
            <div className="h-14 bg-gradient-to-r from-[#0B5345] via-[#117A65] to-[#0B5345]" />
            <div className="px-5 pb-5 -mt-7 space-y-4">
              <div className="flex items-end gap-3">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.name}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-full object-cover ring-4 ring-white bg-white shrink-0"
                  />
                ) : (
                  <div
                    className={`w-14 h-14 rounded-full ring-4 ring-white flex items-center justify-center font-bold text-base shrink-0 ${getAvatarColorClass(
                      profile.uid || profile.name
                    )}`}
                  >
                    {getInitials(profile.name)}
                  </div>
                )}
                <div className="min-w-0 pb-0.5">
                  <p className="font-bold text-sm text-[#18221E] truncate">{profile.name}</p>
                  <p className="text-[11px] text-[#5E6B65] font-mono-tabular truncate">
                    ID: {profile.numericId}
                    {profile.district && profile.district !== 'private'
                      ? ` · ${
                          profile.city
                            ? `${getCityLabel(profile.city, profile.district)}, ${getDistrictLabel(profile.district)}`
                            : getDistrictLabel(profile.district)
                        }`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#0B5345] text-white space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#F2B632]">
                    Lv{levelInfo.level} · {levelInfo.en}
                  </span>
                  <span className="font-mono-tabular text-white/85">{profile.xp} XP</span>
                </div>
                {levelInfo.nextLevelXp && (
                  <div className="w-full h-2 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-[#F2B632] rounded-full transition-all"
                      style={{ width: `${Math.min(100, (profile.xp / levelInfo.nextLevelXp) * 100)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/daily-tasks"
                  className="col-span-2 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] min-h-[42px] transition-colors"
                >
                  <ListChecks className="w-3.5 h-3.5 text-[#F2B632]" />
                  <span>{t('dailyTasks.earnXpCta')}</span>
                </Link>
                <Link
                  to="/group-chat"
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-full bg-[#EFECE2] text-[#0B5345] text-xs font-semibold hover:bg-[#E5E0D2] transition-colors"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{t('nav.groupChat')}</span>
                </Link>
                <Link
                  to="/saved"
                  className="flex items-center justify-center py-2.5 px-3 rounded-full border border-[#E8E3D5] text-xs font-semibold text-[#18221E] hover:bg-[#FAF8F2] transition-colors"
                >
                  {t('nav.saved')}
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Community Cultural Highlight Card */}
        <div className="bg-white border border-[#E8E3D5] rounded-3xl overflow-hidden shadow-[0_2px_12px_rgba(11,83,69,0.04)]">
          <img
            src="/src/assets/images/community_sadya_event_1796799011744.jpg"
            alt="Kerala Community Gathering"
            referrerPolicy="no-referrer"
            className="w-full h-36 object-cover"
          />
          <div className="p-4 space-y-1.5">
            <h4 className="text-sm font-bold text-[#18221E]">
              Safe &amp; United Community
            </h4>
            <p className="text-xs text-[#5E6B65] leading-relaxed">
              Chats auto-clear every 7 days. Posts archive after 30 days.
            </p>
            <Link to="/privacy" className="inline-block text-xs font-semibold text-[#0B5345] hover:underline pt-1">
              {t('nav.privacy')}
            </Link>
          </div>
        </div>
      </aside>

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
