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
import { getInitials } from '../utils/avatarColors';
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
    return <div className="max-w-3xl mx-auto p-8 text-center text-sm text-[#5E6B65]">{t('feed.noPosts')}</div>;
  }

  const levelInfo = calculateLevelFromXp(
    viewProfile.xp || 0,
    gamification.levelThresholds,
    viewProfile.level || 1
  );
  const displayedPosts = activeTab === 'saved' && isOwn ? savedPosts : userPosts;

  return (
    <div className="w-full max-w-5xl mx-auto min-w-0 space-y-4 lg:space-y-5">
      {/* Profile Summary Card (matches Profile mockup) */}
      <div className="bg-white border border-[#E8E3D5] rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(11,83,69,0.05)]">
        {/* Deep Emerald Top Banner Header */}
        <div className="h-20 sm:h-24 bg-gradient-to-br from-[#0B5345] via-[#0F6554] to-[#083E33] relative">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_85%_25%,rgba(242,182,50,0.18),transparent_55%)]" />
        </div>

        <div className="px-3.5 sm:px-5 pb-4 space-y-3">
          {/* Overlapping Avatar + Right-aligned Primary Action */}
          <div className="flex items-end justify-between gap-2.5 -mt-9 sm:-mt-10 relative z-10">
            <div className="relative shrink-0">
              {viewProfile.avatarUrl ? (
                <img
                  src={viewProfile.avatarUrl}
                  alt={viewProfile.name}
                  referrerPolicy="no-referrer"
                  className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full object-cover ring-[3px] ring-white bg-white shadow-md"
                />
              ) : (
                <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-[#B5840E] text-white ring-[3px] ring-white flex items-center justify-center text-2xl font-extrabold shadow-md">
                  {getInitials(viewProfile.name)}
                </div>
              )}

              {uploadingAvatar && (
                <div className="absolute inset-0 rounded-full bg-black/45 flex items-center justify-center">
                  <CircleLoader size="sm" tone="light" />
                </div>
              )}

              {isOwn && (
                <label
                  aria-label={t('profile.changePhoto')}
                  title={t('profile.changePhoto')}
                  className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#0B5345] text-white ring-2 ring-white flex items-center justify-center cursor-pointer hover:bg-[#083F35] shadow-sm transition-colors"
                >
                  <Camera className="w-3 h-3" />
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

            <div className="flex flex-wrap items-center justify-end gap-1.5 pb-0.5">
              {isOwn ? (
                <>
                  <Link
                    to="/profile/edit"
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border-[1.5px] border-[#0B5345] text-[11px] font-bold text-[#0B5345] hover:bg-[#0B5345] hover:text-white transition-colors min-h-[34px]"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{t('profile.editProfile')}</span>
                  </Link>
                  {isAdmin && (
                    <Link
                      to="/admin"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#0B5345] text-white text-[11px] font-semibold hover:bg-[#083F35] min-h-[34px] transition-colors"
                    >
                      <Shield className="w-3 h-3 text-[#F2B632]" />
                      <span>{t('nav.admin')}</span>
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleFollowToggle}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold min-h-[40px] transition-colors ${
                      followStatus === 'none'
                        ? 'bg-[#0B5345] text-white hover:bg-[#083F35]'
                        : 'border-2 border-[#0B5345] text-[#0B5345] hover:bg-[#EFECE2]'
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
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-semibold min-h-[40px] transition-colors ${
                        !canInitiateNewPrivateChat && !hasExistingPrivateChat
                          ? 'border-[#E8E3D5] bg-[#EFECE2] text-[#5E6B65]'
                          : 'border-[#E8E3D5] bg-white text-[#18221E] hover:bg-[#EFECE2]'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#0B5345]" />
                      <span>{t('chat.startChat')}</span>
                      {!canInitiateNewPrivateChat && !hasExistingPrivateChat && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-[#B5840E]">
                          <Lock className="w-3 h-3" />
                          Lv{MIN_FIRST_PRIVATE_CHAT_LEVEL}
                        </span>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {viewProfile.isBanned && (
            <div className="p-3 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold">
              {t('admin.bannedStatus')}
              {viewProfile.banReason ? `: ${viewProfile.banReason}` : ''}
            </div>
          )}
          {isBlocked && (
            <div className="p-3 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-medium">
              {t('profile.blockedBanner')}
            </div>
          )}

          {avatarFeedback && (
            <div
              className={`p-3 rounded-2xl text-xs font-medium ${
                avatarFeedback.type === 'error'
                  ? 'bg-[#FEF2F2] text-[#B91C1C]'
                  : 'bg-[#ECFDF5] text-[#0B5345]'
              }`}
            >
              {avatarFeedback.text}
            </div>
          )}

          {/* Identity, Location, Bio & Gold Badge */}
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#18221E] leading-tight">
              {viewProfile.name}
            </h1>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-[#5E6B65] font-mono-tabular leading-tight">
              <span>@{viewProfile.numericId}</span>
              {viewProfile.gender && (
                <span>
                  {`· ${
                    viewProfile.gender === 'male'
                      ? t('profile.male')
                      : viewProfile.gender === 'female'
                        ? t('profile.female')
                        : t('profile.otherGender')
                  }`}
                </span>
              )}
              {isOwn && myProfile?.district && myProfile.district !== 'private' && (
                <span
                  className="inline-flex items-center gap-1 text-[#5E6B65]"
                  title="Only visible to you"
                >
                  <span>·</span>
                  <Lock className="w-2.5 h-2.5 shrink-0 text-[#0B5345]" aria-hidden="true" />
                  <span>
                    {myProfile.city
                      ? `${getCityLabel(myProfile.city, myProfile.district)}, ${getDistrictLabel(myProfile.district)}`
                      : getDistrictLabel(myProfile.district)}
                  </span>
                </span>
              )}
            </p>
            {viewProfile.bio && (
              <p className="text-xs sm:text-[13px] text-[#394640] pt-0.5 max-w-xl leading-snug">
                {viewProfile.bio}
              </p>
            )}
            <div className="pt-1 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F2B632] text-[#18221E] text-[11px] font-bold shadow-sm">
                Lv{levelInfo.level} · {levelInfo.en}
              </span>
              {isOwn && !isProfileComplete(myProfile) && (
                <Link
                  to="/complete-profile"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#0B5345]/10 text-[#0B5345] text-[11px] font-semibold hover:bg-[#0B5345]/15"
                >
                  {t('profile.completeNow')}
                </Link>
              )}
            </div>
          </div>

          {/* Secondary Action Row for Other Users (Block, Report, Admin Ban) */}
          {!isOwn && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleBlockToggle}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#E8E3D5] text-xs font-medium text-[#5E6B65] hover:text-[#B91C1C] hover:bg-[#FEF2F2] min-h-[36px] transition-colors"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{isBlocked ? t('profile.unblockUser') : t('profile.blockUser')}</span>
              </button>

              <button
                type="button"
                onClick={() => setReportOpen(true)}
                aria-label={t('feed.report')}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full border border-[#E8E3D5] text-[#5E6B65] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
              >
                <Flag className="w-3.5 h-3.5" />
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
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold min-h-[36px] disabled:opacity-50 ${
                    viewProfile.isBanned
                      ? 'bg-[#0B5345] text-white hover:bg-[#083F35]'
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
            </div>
          )}

          {/* Centered Stats Row (matches Profile mockup) */}
          <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[#F0ECE0] text-center">
            <div>
              <p className="text-base sm:text-lg font-extrabold font-mono-tabular text-[#18221E] leading-tight">
                {viewProfile.postsCount || userPosts.length}
              </p>
              <p className="text-[11px] text-[#5E6B65] font-medium">{t('profile.posts')}</p>
            </div>
            <div>
              <p className="text-base sm:text-lg font-extrabold font-mono-tabular text-[#18221E] leading-tight">
                {viewProfile.followersCount || 0}
              </p>
              <p className="text-[11px] text-[#5E6B65] font-medium">{t('profile.followers')}</p>
            </div>
            <div>
              <p className="text-base sm:text-lg font-extrabold font-mono-tabular text-[#18221E] leading-tight">
                {viewProfile.followingCount || 0}
              </p>
              <p className="text-[11px] text-[#5E6B65] font-medium">{t('profile.following')}</p>
            </div>
          </div>

          {/* Own XP Progress & Daily Tasks Shortcut */}
          {isOwn && (
            <div className="px-3 py-2 rounded-xl bg-[#FAF8F2] border border-[#E8E3D5] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
              <div className="flex-1 min-w-[140px] space-y-1">
                <div className="flex items-center justify-between text-[11px] leading-tight">
                  <span className="font-bold text-[#18221E]">
                    {t('profile.xpProgress')} · Lv{levelInfo.level}
                  </span>
                  <span className="font-mono-tabular text-[#5E6B65]">
                    {viewProfile.xp || 0}
                    {levelInfo.nextLevelXp ? ` / ${levelInfo.nextLevelXp} XP` : ' XP'}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#EFECE2] overflow-hidden">
                  <div
                    className="h-full bg-[#F2B632] rounded-full transition-all"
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
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-full bg-[#0B5345] text-white text-[11px] font-semibold hover:bg-[#083F35] whitespace-nowrap shrink-0 min-h-[32px] transition-colors"
              >
                <ListChecks className="w-3 h-3 text-[#F2B632]" />
                <span>{t('dailyTasks.title')}</span>
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Pending Follow Requests (Own Profile) */}
      {isOwn && pendingRequests.length > 0 && (
        <div className="bg-white border border-[#E8E3D5] rounded-3xl p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#18221E]">{t('profile.followRequests')}</h2>
          <div className="divide-y divide-[#F0ECE0]">
            {pendingRequests.map((req) => (
              <div key={req.uid} className="py-2.5 flex items-center justify-between gap-3">
                <Link to={`/profile/${req.uid}`} className="text-sm font-semibold text-[#18221E] hover:underline">
                  {req.name}
                </Link>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFollowRequestAction(req.uid, true)}
                    className="px-3.5 py-1.5 rounded-full bg-[#0B5345] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('profile.approve')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFollowRequestAction(req.uid, false)}
                    className="px-3.5 py-1.5 rounded-full border border-[#E8E3D5] text-xs font-semibold text-[#5E6B65] inline-flex items-center gap-1 hover:bg-[#EFECE2]"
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
        <div className="flex items-center gap-1 bg-[#EFECE2] rounded-full p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('posts')}
            className={`flex-1 py-1.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 min-h-[34px] transition-all ${
              activeTab === 'posts'
                ? 'bg-[#0B5345] text-white shadow-sm'
                : 'text-[#5E6B65] hover:text-[#18221E]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>{t('profile.postsTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex-1 py-1.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 min-h-[34px] transition-all ${
              activeTab === 'saved'
                ? 'bg-[#0B5345] text-white shadow-sm'
                : 'text-[#5E6B65] hover:text-[#18221E]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>{t('profile.savedTab')}</span>
          </button>
        </div>
      )}

      {/* Private Account Gate or Tight 3-Column Square Posts Grid */}
      {!isOwn && viewProfile.isPrivate && followStatus !== 'approved' && !isAdmin ? (
        <div className="bg-white border border-[#E8E3D5] rounded-3xl p-10 text-center space-y-2">
          <Lock className="w-6 h-6 text-[#5E6B65] mx-auto" />
          <p className="text-sm text-[#5E6B65]">{t('feed.privateAccountNotice')}</p>
        </div>
      ) : displayedPosts.length === 0 ? (
        <div className="bg-white border border-[#E8E3D5] rounded-3xl p-8 text-center text-sm text-[#5E6B65]">
          {t('feed.noPosts')}
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-1 sm:gap-2 rounded-2xl overflow-hidden">
          {displayedPosts.map((p, idx) => (
            <Link
              key={p.id}
              to={`/post/${p.id}`}
              className={`group overflow-hidden aspect-square flex flex-col justify-between transition-opacity hover:opacity-90 ${
                p.images && p.images.length > 0
                  ? 'bg-[#E8EFEA]'
                  : idx % 3 === 0
                  ? 'bg-[#D3E3DC] text-[#0B5345]'
                  : idx % 3 === 1
                  ? 'bg-[#F3DFAA] text-[#5C4305]'
                  : 'bg-[#DFECE6] text-[#0B5345]'
              }`}
            >
              {p.images && p.images.length > 0 ? (
                <img
                  src={p.images[0].secure_url}
                  alt={p.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                />
              ) : (
                <div className="p-2.5 sm:p-3.5 flex flex-col justify-between h-full">
                  <span className="text-[10px] font-mono-tabular font-bold opacity-75">
                    #{p.numericId}
                  </span>
                  <p className="text-[11px] sm:text-xs font-bold line-clamp-3 leading-snug">
                    {p.title}
                  </p>
                  <span className="text-[10px] font-semibold opacity-80">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 pt-safe pb-safe">
          <div className="w-full max-w-md rounded-3xl bg-white border border-[#E8E3D5] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-[#B91C1C]">
              <Ban className="w-5 h-5" />
              <h3 className="text-base font-bold text-[#18221E]">
                {t('admin.banUserTitle')}: {viewProfile.name}
              </h3>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#18221E]">
                {t('admin.banReasonLabel')}
              </label>
              <input
                type="text"
                maxLength={300}
                value={adminBanReason}
                onChange={(e) => setAdminBanReason(e.target.value)}
                placeholder={t('admin.banReasonPlaceholder')}
                className="w-full rounded-2xl border border-[#E8E3D5] bg-[#FAF8F2] px-4 py-2.5 text-sm min-h-[42px] focus:outline-none focus:border-[#0B5345]"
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
                className="px-4 py-2 rounded-full border border-[#E8E3D5] text-xs font-semibold text-[#5E6B65] hover:bg-[#EFECE2] min-h-[40px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={adminBanBusy}
                onClick={() => void handleAdminBanUpdate(true, adminBanReason)}
                className="px-5 py-2 rounded-full bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-50 min-h-[40px]"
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
