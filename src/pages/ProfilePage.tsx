import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Flag,
  Grid,
  ListChecks,
  Lock,
  MessageSquare,
  Shield,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import {
  MIN_FIRST_PRIVATE_CHAT_LEVEL,
  getCityLabel,
  getDistrictLabel,
} from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { isProfileComplete } from '../components/CompleteProfileForm';
import { ReportModal } from '../components/ReportModal';
import { CircleLoader } from '../components/CircleLoader';
import { calculateLevelFromXp } from '../utils/moderation';
import { replaceProfileAvatar } from '../utils/cloudinary';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { Post, UserProfile } from '../types';

export const ProfilePage: React.FC = () => {
  const { uid: paramUid } = useParams<{ uid: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    firebaseUser,
    profile: myProfile,
    isAdmin,
    blockedUserIds,
    blockedByUserIds,
    gamification,
    refreshProfile,
  } = useAuth();

  const targetUid = paramUid || firebaseUser?.uid || '';
  const isOwn = targetUid === firebaseUser?.uid;

  const [viewProfile, setViewProfile] = useState<UserProfile | null>(null);
  const [userPosts, setUserPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'saved'>('posts');
  const [followStatus, setFollowStatus] = useState<'none' | 'pending' | 'approved'>('none');
  const [pendingRequests, setPendingRequests] = useState<{ uid: string; name?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const [adminBanModalOpen, setAdminBanModalOpen] = useState(false);
  const [adminBanReason, setAdminBanReason] = useState('');
  const [adminBanBusy, setAdminBanBusy] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [hasExistingPrivateChat, setHasExistingPrivateChat] = useState(false);

  const isBlocked = blockedUserIds.has(targetUid);
  const amBlocked = blockedByUserIds.has(targetUid);

  useEffect(() => {
    if (!targetUid || !firebaseUser) return;
    setLoading(true);

    const load = async () => {
      try {
        const uSnap = await getDoc(doc(db, 'users', targetUid));
        if (!uSnap.exists()) {
          setViewProfile(null);
          setLoading(false);
          return;
        }
        const uData = uSnap.data() as UserProfile;
        setViewProfile(uData);

        let approvedFollow = isOwn;
        if (!isOwn) {
          const sorted = [firebaseUser.uid, targetUid].sort();
          const existingChatId = `${sorted[0]}_${sorted[1]}`;
          const [fSnap, cSnap] = await Promise.all([
            getDoc(doc(db, 'users', targetUid, 'followers', firebaseUser.uid)),
            getDoc(doc(db, 'chats', existingChatId)).catch(() => null),
          ]);
          setHasExistingPrivateChat(
            Boolean(cSnap && cSnap.exists() && cSnap.data()?.lastMessageSenderId)
          );
          if (fSnap.exists()) {
            const st = fSnap.data().status as 'pending' | 'approved';
            setFollowStatus(st);
            approvedFollow = st === 'approved';
          } else {
            setFollowStatus('none');
          }
        } else {
          // Load pending follow requests for own profile
          const reqSnap = await getDocs(
            query(
              collection(db, 'users', targetUid, 'followers'),
              where('status', '==', 'pending'),
              limit(30)
            )
          );
          const reqUsers = await Promise.all(
            reqSnap.docs.map(async (d) => {
              const pSnap = await getDoc(doc(db, 'users', d.id));
              return {
                uid: d.id,
                name: pSnap.exists() ? String(pSnap.data().name) : d.id,
              };
            })
          );
          setPendingRequests(reqUsers);

          // Load saved posts for own profile
          const sSnap = await getDocs(
            query(collection(db, 'users', targetUid, 'savedPosts'), limit(40))
          );
          const postSnaps = await Promise.all(sSnap.docs.map((d) => getDoc(doc(db, 'posts', d.id))));
          setSavedPosts(
            postSnaps
              .filter((s) => s.exists())
              .map((s) => ({ id: s.id, ...(s.data() as Omit<Post, 'id'>) }))
          );
        }

        // Load user posts if allowed
        if (!amBlocked && (!uData.isPrivate || approvedFollow || isAdmin)) {
          const pSnap = await getDocs(
            query(
              collection(db, 'posts'),
              where('authorId', '==', targetUid),
              where('status', '==', 'active'),
              orderBy('createdAt', 'desc'),
              limit(40)
            )
          );
          setUserPosts(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) })));
        } else {
          setUserPosts([]);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${targetUid}`);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [targetUid, firebaseUser, isOwn, isAdmin, amBlocked]);

  const handleFollowToggle = async () => {
    if (!firebaseUser || !viewProfile || isOwn) return;
    const myUid = firebaseUser.uid;
    const batch = writeBatch(db);
    const followerRef = doc(db, 'users', targetUid, 'followers', myUid);
    const followingRef = doc(db, 'users', myUid, 'following', targetUid);

    if (followStatus !== 'none') {
      batch.delete(followerRef);
      batch.delete(followingRef);
      if (followStatus === 'approved') {
        batch.update(doc(db, 'users', targetUid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', myUid), {
          followingCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFollowStatus('none');
      if (followStatus === 'approved') {
        setViewProfile((p) => (p ? { ...p, followersCount: Math.max(0, p.followersCount - 1) } : p));
      }
    } else {
      const nextStatus = viewProfile.isPrivate ? 'pending' : 'approved';
      batch.set(followerRef, {
        followerUid: myUid,
        targetUid,
        status: nextStatus,
        createdAt: serverTimestamp(),
      });
      batch.set(followingRef, {
        followerUid: myUid,
        targetUid,
        status: nextStatus,
        createdAt: serverTimestamp(),
      });
      if (nextStatus === 'approved') {
        batch.update(doc(db, 'users', targetUid), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', myUid), {
          followingCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFollowStatus(nextStatus);
      if (nextStatus === 'approved') {
        setViewProfile((p) => (p ? { ...p, followersCount: p.followersCount + 1 } : p));
      }
    }
  };

  const handleFollowRequestAction = async (requesterUid: string, approve: boolean) => {
    if (!firebaseUser) return;
    const batch = writeBatch(db);
    const followerRef = doc(db, 'users', firebaseUser.uid, 'followers', requesterUid);
    const followingRef = doc(db, 'users', requesterUid, 'following', firebaseUser.uid);

    if (approve) {
      batch.update(followerRef, { status: 'approved' });
      batch.update(followingRef, { status: 'approved' });
      batch.update(doc(db, 'users', firebaseUser.uid), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.delete(followerRef);
      batch.delete(followingRef);
    }
    await batch.commit();
    setPendingRequests((prev) => prev.filter((r) => r.uid !== requesterUid));
  };

  const handleBlockToggle = async () => {
    if (!firebaseUser || isOwn) return;
    const blockId = `${firebaseUser.uid}_${targetUid}`;
    const blockRef = doc(db, 'blocks', blockId);
    try {
      if (isBlocked) {
        await deleteDoc(blockRef);
      } else {
        await setDoc(blockRef, {
          blockerId: firebaseUser.uid,
          blockedId: targetUid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `blocks/${blockId}`);
    }
  };

  const canInitiateNewPrivateChat =
    isAdmin || (myProfile?.level || 1) >= MIN_FIRST_PRIVATE_CHAT_LEVEL;

  const handleStartChat = async () => {
    if (!firebaseUser || !myProfile || !viewProfile) return;
    if (!isProfileComplete(myProfile)) {
      navigate('/complete-profile');
      return;
    }
    if (isBlocked || amBlocked || viewProfile.whoCanMessage === 'nobody') return;

    const sorted = [firebaseUser.uid, viewProfile.uid].sort();
    const chatId = `${sorted[0]}_${sorted[1]}`;

    if (hasExistingPrivateChat) {
      navigate(`/chats/${chatId}`);
      return;
    }

    if (!canInitiateNewPrivateChat) {
      setAvatarFeedback({
        type: 'error',
        text: t('chat.firstMessageMinLevelError', {
          required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
          current: myProfile.level || 1,
        }),
      });
      return;
    }

    await setDoc(
      doc(db, 'chats', chatId),
      {
        chatId,
        participants: sorted,
        participantNames: {
          [firebaseUser.uid]: myProfile.name,
          [viewProfile.uid]: viewProfile.name,
        },
        participantAvatars: {
          [firebaseUser.uid]: myProfile.avatarUrl || '',
          [viewProfile.uid]: viewProfile.avatarUrl || '',
        },
        unreadCounts: {
          [firebaseUser.uid]: 0,
          [viewProfile.uid]: 0,
        },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    navigate(`/chats/${chatId}`);
  };

  const handleAdminBanUpdate = async (nextBanned: boolean, reason: string) => {
    if (!isAdmin || !viewProfile || isOwn) return;
    setAdminBanBusy(true);
    try {
      const cleanReason = nextBanned
        ? (reason.trim() || t('admin.defaultBanReason')).slice(0, 300)
        : '';
      await updateDoc(doc(db, 'users', viewProfile.uid), {
        isBanned: nextBanned,
        banReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
      setViewProfile((prev) =>
        prev ? { ...prev, isBanned: nextBanned, banReason: cleanReason } : prev
      );
      setAdminBanModalOpen(false);
      setAdminBanReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${viewProfile.uid}`);
    } finally {
      setAdminBanBusy(false);
    }
  };

  const handleQuickAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser || !isOwn) return;

    setAvatarFeedback(null);
    setUploadingAvatar(true);
    try {
      const previousPublicId = viewProfile?.avatarPublicId || myProfile?.avatarPublicId || '';
      const previousUrl = viewProfile?.avatarUrl || myProfile?.avatarUrl || '';
      const result = await replaceProfileAvatar({
        file,
        uid: firebaseUser.uid,
        previousPublicId,
        previousUrl,
      });

      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        avatarUrl: result.secure_url,
        avatarPublicId: result.public_id,
        updatedAt: serverTimestamp(),
      });

      setViewProfile((prev) =>
        prev
          ? { ...prev, avatarUrl: result.secure_url, avatarPublicId: result.public_id }
          : prev
      );

      if ((previousPublicId || previousUrl.includes('res.cloudinary.com/')) && !result.oldDeleted) {
        setAvatarFeedback({ type: 'success', text: t('profile.oldPhotoDeleteFailed') });
      } else {
        setAvatarFeedback({
          type: 'success',
          text: `${t('profile.photoUpdated')} (${result.sizeKB} KB · ≤ 90 KB)`,
        });
      }

      await refreshProfile();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setAvatarFeedback({
        type: 'error',
        text:
          message === 'CLOUDINARY_NOT_CONFIGURED'
            ? t('profile.cloudinaryConfigHint')
            : t('common.errorGeneric'),
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto p-10 flex items-center justify-center">
        <CircleLoader size="md" />
      </div>
    );
  }

  if (!viewProfile) {
    return <div className="max-w-3xl mx-auto p-8 text-center text-sm text-[#5C6963]">{t('feed.noPosts')}</div>;
  }

  const levelInfo = calculateLevelFromXp(
    viewProfile.xp || 0,
    gamification.levelThresholds,
    viewProfile.level || 1
  );
  const displayedPosts = activeTab === 'saved' && isOwn ? savedPosts : userPosts;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Profile Summary Card */}
      <div className="bg-white border border-[#E4E8E5] rounded-2xl p-5 md:p-6 space-y-5">
        {viewProfile.isBanned && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold flex items-center justify-between gap-2">
            <span>
              {t('admin.bannedStatus')}
              {viewProfile.banReason ? `: ${viewProfile.banReason}` : ''}
            </span>
          </div>
        )}
        {isBlocked && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-medium">
            {t('profile.blockedBanner')}
          </div>
        )}

        {avatarFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium ${
              avatarFeedback.type === 'error'
                ? 'bg-[#FEF2F2] text-[#B91C1C]'
                : 'bg-[#ECFDF5] text-[#0B5D46]'
            }`}
          >
            {avatarFeedback.text}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {viewProfile.avatarUrl ? (
                <img
                  src={viewProfile.avatarUrl}
                  alt={viewProfile.name}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-full object-cover border border-[#E4E8E5]"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-[#0B5D46]/10 text-[#0B5D46] flex items-center justify-center text-2xl font-bold">
                  {viewProfile.name.charAt(0).toUpperCase()}
                </div>
              )}

              {uploadingAvatar && (
                <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
                  <CircleLoader size="sm" tone="light" />
                </div>
              )}

              {isOwn && (
                <label
                  aria-label={t('profile.changePhoto')}
                  title={t('profile.changePhoto')}
                  className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#0B5D46] text-white border-2 border-white flex items-center justify-center cursor-pointer hover:bg-[#094B38] shadow-sm"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleQuickAvatarChange}
                    disabled={uploadingAvatar}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-[#111916]">{viewProfile.name}</h1>
                <span className="text-xs font-semibold text-[#0B5D46]">
                  Lv{levelInfo.level} · {levelInfo.en}
                </span>
              </div>
              <p className="text-xs text-[#5C6963] font-mono-tabular">
                {t('profile.userId')}: {viewProfile.numericId}
                {isOwn && myProfile?.district && myProfile.district !== 'private'
                  ? ` · ${
                      myProfile.city
                        ? `${getCityLabel(myProfile.city, myProfile.district)}, ${getDistrictLabel(myProfile.district)}`
                        : getDistrictLabel(myProfile.district)
                    }`
                  : ''}
                {viewProfile.gender
                  ? ` · ${
                      viewProfile.gender === 'male'
                        ? t('profile.male')
                        : viewProfile.gender === 'female'
                          ? t('profile.female')
                          : t('profile.otherGender')
                    }`
                  : ''}
              </p>
              {viewProfile.bio && (
                <p className="text-sm text-[#36423D] pt-1 max-w-lg">{viewProfile.bio}</p>
              )}
              {isOwn && !isProfileComplete(myProfile) && (
                <div className="pt-1.5">
                  <Link
                    to="/complete-profile"
                    className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#0B5D46]/10 text-[#0B5D46] text-xs font-semibold hover:bg-[#0B5D46]/15"
                  >
                    {t('profile.completeNow')}
                  </Link>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isOwn ? (
              <>
                <Link
                  to="/profile/edit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#D4DCD7] text-xs font-semibold text-[#111916] hover:bg-[#F7F8F6] min-h-[40px]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t('profile.editProfile')}</span>
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] min-h-[40px]"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{t('nav.admin')}</span>
                  </Link>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleFollowToggle}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
                    followStatus === 'none'
                      ? 'bg-[#0B5D46] text-white hover:bg-[#094B38]'
                      : 'border border-[#D4DCD7] text-[#111916] hover:bg-[#F7F8F6]'
                  }`}
                >
                  {followStatus === 'approved' ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{t('profile.unfollow')}</span>
                    </>
                  ) : followStatus === 'pending' ? (
                    <span>{t('profile.requested')}</span>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{t('profile.follow')}</span>
                    </>
                  )}
                </button>

                {!isBlocked && !amBlocked && viewProfile.whoCanMessage === 'everyone' && (
                  <button
                    type="button"
                    onClick={handleStartChat}
                    title={
                      !canInitiateNewPrivateChat && !hasExistingPrivateChat
                        ? t('chat.firstMessageMinLevelError', {
                            required: MIN_FIRST_PRIVATE_CHAT_LEVEL,
                            current: myProfile?.level || 1,
                          })
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold min-h-[40px] ${
                      !canInitiateNewPrivateChat && !hasExistingPrivateChat
                        ? 'border-[#E4E8E5] bg-[#F7F8F6] text-[#5C6963]'
                        : 'border-[#D4DCD7] text-[#111916] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{t('chat.startChat')}</span>
                    {!canInitiateNewPrivateChat && !hasExistingPrivateChat && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-[#B47B1E]">
                        <Lock className="w-3 h-3" />
                        Lv{MIN_FIRST_PRIVATE_CHAT_LEVEL}
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleBlockToggle}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E8E5] text-xs font-medium text-[#5C6963] hover:text-[#B91C1C] min-h-[40px]"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isBlocked ? t('profile.unblockUser') : t('profile.blockUser')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label={t('feed.report')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[#E4E8E5] text-[#5C6963] hover:text-[#B91C1C]"
                >
                  <Flag className="w-4 h-4" />
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    disabled={adminBanBusy}
                    onClick={() => {
                      if (viewProfile.isBanned) {
                        void handleAdminBanUpdate(false, '');
                      } else {
                        setAdminBanReason(t('admin.defaultBanReason'));
                        setAdminBanModalOpen(true);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[40px] disabled:opacity-50 ${
                      viewProfile.isBanned
                        ? 'bg-[#0B5D46] text-white hover:bg-[#094B38]'
                        : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2]'
                    }`}
                  >
                    {viewProfile.isBanned ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{t('admin.unban')}</span>
                      </>
                    ) : (
                      <>
                        <Shield className="w-3.5 h-3.5" />
                        <span>{t('admin.ban')}</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Own XP Progress & Daily Tasks Shortcut */}
        {isOwn && (
          <div className="pt-4 border-t border-[#F1F4F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111916]">
                  {t('profile.xpProgress')} · Lv{levelInfo.level}
                </span>
                <span className="font-mono-tabular text-[#5C6963]">
                  {viewProfile.xp || 0}
                  {levelInfo.nextLevelXp ? ` / ${levelInfo.nextLevelXp} XP` : ' XP'}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#F1F4F2] overflow-hidden">
                <div
                  className="h-full bg-[#0B5D46]"
                  style={{
                    width: `${
                      levelInfo.nextLevelXp
                        ? Math.min(100, ((viewProfile.xp || 0) / levelInfo.nextLevelXp) * 100)
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
            <Link
              to="/daily-tasks"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>{t('dailyTasks.title')}</span>
            </Link>
          </div>
        )}

        {/* Stats Row */}
        <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[#F1F4F2] text-center">
          <div>
            <p className="text-lg font-bold font-mono-tabular text-[#111916]">
              {viewProfile.postsCount || userPosts.length}
            </p>
            <p className="text-xs text-[#5C6963]">{t('profile.posts')}</p>
          </div>
          <div>
            <p className="text-lg font-bold font-mono-tabular text-[#111916]">
              {viewProfile.followersCount || 0}
            </p>
            <p className="text-xs text-[#5C6963]">{t('profile.followers')}</p>
          </div>
          <div>
            <p className="text-lg font-bold font-mono-tabular text-[#111916]">
              {viewProfile.followingCount || 0}
            </p>
            <p className="text-xs text-[#5C6963]">{t('profile.following')}</p>
          </div>
        </div>
      </div>

      {/* Pending Follow Requests (Own Profile) */}
      {isOwn && pendingRequests.length > 0 && (
        <div className="bg-white border border-[#E4E8E5] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[#111916]">{t('profile.followRequests')}</h2>
          <div className="divide-y divide-[#F1F4F2]">
            {pendingRequests.map((req) => (
              <div key={req.uid} className="py-2 flex items-center justify-between gap-3">
                <Link to={`/profile/${req.uid}`} className="text-sm font-medium text-[#111916] hover:underline">
                  {req.name}
                </Link>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFollowRequestAction(req.uid, true)}
                    className="px-3 py-1.5 rounded-lg bg-[#0B5D46] text-white text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('profile.approve')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFollowRequestAction(req.uid, false)}
                    className="px-3 py-1.5 rounded-lg border border-[#D4DCD7] text-xs font-medium text-[#5C6963] inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{t('profile.reject')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      {isOwn && (
        <div className="flex items-center gap-2 bg-white border border-[#E4E8E5] rounded-2xl p-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('posts')}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[40px] ${
              activeTab === 'posts' ? 'bg-[#0B5D46] text-white' : 'text-[#5C6963]'
            }`}
          >
            <Grid className="w-4 h-4" />
            <span>{t('profile.postsTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[40px] ${
              activeTab === 'saved' ? 'bg-[#0B5D46] text-white' : 'text-[#5C6963]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>{t('profile.savedTab')}</span>
          </button>
        </div>
      )}

      {/* Private Account Gate or Posts Grid */}
      {!isOwn && viewProfile.isPrivate && followStatus !== 'approved' && !isAdmin ? (
        <div className="bg-white border border-[#E4E8E5] rounded-2xl p-10 text-center space-y-2">
          <Lock className="w-6 h-6 text-[#5C6963] mx-auto" />
          <p className="text-sm text-[#5C6963]">{t('feed.privateAccountNotice')}</p>
        </div>
      ) : displayedPosts.length === 0 ? (
        <div className="bg-white border border-[#E4E8E5] rounded-2xl p-8 text-center text-sm text-[#5C6963]">
          {t('feed.noPosts')}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {displayedPosts.map((p) => (
            <Link
              key={p.id}
              to={`/post/${p.id}`}
              className="group bg-white border border-[#E4E8E5] rounded-2xl overflow-hidden aspect-square flex flex-col justify-between hover:border-[#0B5D46] transition-colors"
            >
              {p.images && p.images.length > 0 ? (
                <img
                  src={p.images[0].secure_url}
                  alt={p.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                />
              ) : (
                <div className="p-3.5 flex flex-col justify-between h-full">
                  <span className="text-[11px] font-mono-tabular text-[#0B5D46]">
                    #{p.numericId}
                  </span>
                  <p className="text-xs font-semibold text-[#111916] line-clamp-3">{p.title}</p>
                  <span className="text-[11px] text-[#5C6963]">
                    {p.likesCount} ♥ · {p.commentsCount} 💬
                  </span>
                </div>
              )}
            </Link>
          ))}
        </div>
      )}

      <ReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="user"
        targetId={targetUid}
        targetOwnerId={targetUid}
      />

      {adminBanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E4E8E5] p-5 space-y-4">
            <div className="flex items-center gap-2 text-[#B91C1C]">
              <Ban className="w-5 h-5" />
              <h3 className="text-base font-bold text-[#111916]">
                {t('admin.banUserTitle')}: {viewProfile.name}
              </h3>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#111916]">
                {t('admin.banReasonLabel')}
              </label>
              <input
                type="text"
                maxLength={300}
                value={adminBanReason}
                onChange={(e) => setAdminBanReason(e.target.value)}
                placeholder={t('admin.banReasonPlaceholder')}
                className="w-full rounded-xl border border-[#D4DCD7] px-3.5 py-2.5 text-sm min-h-[42px]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={adminBanBusy}
                onClick={() => {
                  setAdminBanModalOpen(false);
                  setAdminBanReason('');
                }}
                className="px-4 py-2 rounded-xl border border-[#D4DCD7] text-xs font-semibold text-[#5C6963] min-h-[40px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={adminBanBusy}
                onClick={() => void handleAdminBanUpdate(true, adminBanReason)}
                className="px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-50 min-h-[40px]"
              >
                {adminBanBusy ? <CircleLoader size="xs" tone="light" /> : t('admin.confirmBan')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
