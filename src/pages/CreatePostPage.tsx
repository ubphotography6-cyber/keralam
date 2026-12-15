import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { AlertCircle, ArrowLeft, ExternalLink, ImagePlus, Loader2, Lock, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { MIN_POST_LEVEL } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import { allocateUniquePostId } from '../utils/idGenerator';
import { compressImageUnder90KB } from '../utils/imageCompression';
import { checkCloudinaryAvailability, isCloudinaryConfigured, uploadImageToCloudinary } from '../utils/cloudinary';
import {
  calculateLevelFromXp,
  checkClientRateLimit,
  evaluateTextModeration,
} from '../utils/moderation';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { CircleLoader } from '../components/CircleLoader';
import type { Post, PostImage } from '../types';

export const CreatePostPage: React.FC = () => {
  const { postId } = useParams<{ postId: string }>();
  const isEditing = Boolean(postId);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    firebaseUser,
    profile,
    isAdmin,
    categories,
    keywords,
    gamification,
    moderationSettings,
  } = useAuth();

  const activeCategories = categories.filter((c) => c.active);

  const [categoryId, setCategoryId] = useState(activeCategories[0]?.id || 'general');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  // Job-specific fields
  const [jobTitle, setJobTitle] = useState('');
  const [jobLocation, setJobLocation] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactWhatsapp, setContactWhatsapp] = useState('');

  // Admin-only custom link button fields
  const [linkButtonLabel, setLinkButtonLabel] = useState('');
  const [linkButtonUrl, setLinkButtonUrl] = useState('');
  const [originalAuthorId, setOriginalAuthorId] = useState<string | null>(null);

  // Images state
  const [existingImages, setExistingImages] = useState<PostImage[]>([]);
  const [pendingImages, setPendingImages] = useState<
    { file: File; previewUrl: string; sizeKB: number }[]
  >([]);
  const [compressing, setCompressing] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedCategory = categories.find((c) => c.id === categoryId);
  const isJobPost = Boolean(selectedCategory?.isJob || categoryId === 'job');
  const [cloudinaryReady, setCloudinaryReady] = useState<boolean>(() => isCloudinaryConfigured());

  useEffect(() => {
    void checkCloudinaryAvailability().then((ready) => setCloudinaryReady(ready));
  }, []);

  // Load existing post when editing
  useEffect(() => {
    if (!postId) return;
    getDoc(doc(db, 'posts', postId))
      .then((snap) => {
        if (!snap.exists()) {
          navigate('/');
          return;
        }
        const data = snap.data() as Post;
        if (data.authorId !== firebaseUser?.uid && !isAdmin) {
          navigate('/');
          return;
        }
        setCategoryId(data.categoryId);
        setTitle(data.title);
        setDescription(data.description);
        setJobTitle(data.jobTitle || '');
        setJobLocation(data.jobLocation || '');
        setContactEmail(data.contactEmail || '');
        setContactPhone(data.contactPhone || '');
        setContactWhatsapp(data.contactWhatsapp || '');
        setLinkButtonLabel(data.linkButtonLabel || '');
        setLinkButtonUrl(data.linkButtonUrl || '');
        setOriginalAuthorId(data.authorId);
        setExistingImages(data.images || []);
      })
      .catch((err) => handleFirestoreError(err, OperationType.GET, `posts/${postId}`));
  }, [postId, firebaseUser?.uid, isAdmin, navigate]);

  const handleSelectImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = 5 - (existingImages.length + pendingImages.length);
    const toProcess = files.slice(0, Math.max(0, remainingSlots));
    if (toProcess.length === 0) return;

    setCompressing(true);
    setErrorMsg(null);
    try {
      const results = await Promise.all(
        toProcess.map((f) => compressImageUnder90KB(f, { maxDimension: 1080 }))
      );
      setPendingImages((prev) => [
        ...prev,
        ...results.map((r) => ({ file: r.file, previewUrl: r.previewUrl, sizeKB: r.sizeKB })),
      ]);
    } catch {
      setErrorMsg(t('common.errorGeneric'));
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const removePendingImage = (idx: number) => {
    setPendingImages((prev) => {
      URL.revokeObjectURL(prev[idx].previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const currentLevel = profile?.level || 1;
  const canCreatePost = isEditing || isAdmin || currentLevel >= MIN_POST_LEVEL;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    setErrorMsg(null);

    if (!isEditing && !isAdmin && (profile.level || 1) < MIN_POST_LEVEL) {
      setErrorMsg(
        t('createPost.minLevelDesc', {
          current: profile.level || 1,
          required: MIN_POST_LEVEL,
        })
      );
      return;
    }

    if (!checkClientRateLimit('create_post', 3, 60_000)) {
      setErrorMsg(t('createPost.rateLimitError'));
      return;
    }

    // Only admin has permission to post links
    if (!isAdmin) {
      const hasUrlPattern = /(https?:\/\/|www\.)\S+/i;
      if (
        hasUrlPattern.test(title) ||
        hasUrlPattern.test(description) ||
        hasUrlPattern.test(jobTitle) ||
        hasUrlPattern.test(jobLocation)
      ) {
        setErrorMsg(t('createPost.linksAdminOnlyError'));
        return;
      }
    }

    // Validate optional Admin Custom Link Button
    let cleanLinkLabel = '';
    let cleanLinkUrl = '';
    if (isAdmin) {
      const rawLabel = linkButtonLabel.trim();
      const rawUrl = linkButtonUrl.trim();
      if ((rawLabel && !rawUrl) || (!rawLabel && rawUrl)) {
        setErrorMsg(t('createPost.customLinkIncompleteError'));
        return;
      }
      if (rawLabel && rawUrl) {
        const candidateUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        try {
          const parsed = new URL(candidateUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            setErrorMsg(t('createPost.customLinkInvalidError'));
            return;
          }
          cleanLinkUrl = parsed.href.slice(0, 500);
          cleanLinkLabel = rawLabel.slice(0, 60);
        } catch {
          setErrorMsg(t('createPost.customLinkInvalidError'));
          return;
        }
      }
    }

    // Validate Job required fields
    if (isJobPost) {
      const hasContact =
        contactEmail.trim().length >= 3 ||
        contactPhone.trim().length >= 5 ||
        contactWhatsapp.trim().length >= 5;
      if (!jobTitle.trim() || !jobLocation.trim() || !description.trim()) {
        setErrorMsg(t('createPost.contactValidationError'));
        return;
      }
      if (!hasContact) {
        setErrorMsg(t('createPost.contactValidationError'));
        return;
      }
    }

    // Client-side moderation check (first layer before server Cloud Function)
    const combinedText = `${title} ${description} ${jobTitle} ${jobLocation}`;
    const modResult = evaluateTextModeration(combinedText, keywords);
    if (modResult.flagged) {
      // Log moderation attempt and record strike
      try {
        await addDoc(collection(db, 'moderationLogs'), {
          userId: firebaseUser.uid,
          userNumericId: profile.numericId,
          contentType: 'post_blocked',
          contentPreview: combinedText.slice(0, 350),
          matchedKeywords: modResult.matchedPhrases.slice(0, 10),
          severity: modResult.severity === 'severe' ? 'severe' : 'strike',
          actionTaken: 'blocked_client_submission',
          createdAt: serverTimestamp(),
        });

        const nextStrikes = (profile.strikes || 0) + 1;
        const shouldBan =
          modResult.severity === 'severe' || nextStrikes >= (moderationSettings.banThreshold || 3);
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          strikes: nextStrikes,
          isBanned: shouldBan,
          banReason: shouldBan ? `Auto-moderation: ${modResult.matchedPhrases.join(', ')}` : '',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log
      }
      setErrorMsg(t('createPost.moderationBlocked'));
      return;
    }

    setSubmitting(true);
    try {
      // Upload compressed <=90KB images to Cloudinary if configured
      let uploadedImages: PostImage[] = [...existingImages];
      if (pendingImages.length > 0 && cloudinaryReady) {
        const uploads = await Promise.all(
          pendingImages.map((img) => uploadImageToCloudinary(img.file, 'bahrain_malayali/posts'))
        );
        uploadedImages = [...uploadedImages, ...uploads];
      }

      if (isEditing && postId) {
        const editPayload: Record<string, unknown> = {
          categoryId,
          district: 'kerala',
          title: (isJobPost && !title.trim() ? jobTitle : title).trim(),
          description: description.trim(),
          images: uploadedImages,
          isJob: isJobPost,
          jobTitle: isJobPost ? jobTitle.trim() : '',
          jobLocation: isJobPost ? jobLocation.trim() : '',
          contactEmail: isJobPost ? contactEmail.trim() : '',
          contactPhone: isJobPost ? contactPhone.trim() : '',
          contactWhatsapp: isJobPost ? contactWhatsapp.trim() : '',
          updatedAt: serverTimestamp(),
        };
        if (!originalAuthorId || originalAuthorId === firebaseUser.uid) {
          editPayload.authorIsPrivate = profile.isPrivate;
        }
        if (isAdmin) {
          editPayload.linkButtonUrl = cleanLinkUrl;
          editPayload.linkButtonLabel = cleanLinkLabel;
        }
        await updateDoc(doc(db, 'posts', postId), editPayload);
        navigate(`/post/${postId}`);
        return;
      }

      const newPostRef = doc(collection(db, 'posts'));
      const numericId = await allocateUniquePostId(newPostRef.id, firebaseUser.uid);

      const postPayload = {
        numericId,
        authorId: firebaseUser.uid,
        authorName: profile.name,
        authorNumericId: profile.numericId,
        authorAvatar: profile.avatarUrl || '',
        authorLevel: profile.level || 1,
        categoryId,
        district: 'kerala',
        title: (isJobPost && !title.trim() ? jobTitle : title).trim(),
        description: description.trim(),
        images: uploadedImages,
        isJob: isJobPost,
        jobTitle: isJobPost ? jobTitle.trim() : '',
        jobLocation: isJobPost ? jobLocation.trim() : '',
        contactEmail: isJobPost ? contactEmail.trim() : '',
        contactPhone: isJobPost ? contactPhone.trim() : '',
        contactWhatsapp: isJobPost ? contactWhatsapp.trim() : '',
        ...(isAdmin
          ? {
              linkButtonUrl: cleanLinkUrl,
              linkButtonLabel: cleanLinkLabel,
            }
          : {}),
        likesCount: 0,
        commentsCount: 0,
        status: 'active',
        authorIsPrivate: profile.isPrivate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(newPostRef, postPayload);

      // Award XP for posting
      const nextXp = (profile.xp || 0) + (gamification.xpPost || 20);
      const { level } = calculateLevelFromXp(
        nextXp,
        gamification.levelThresholds,
        profile.level || 1
      );
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        xp: nextXp,
        level,
        postsCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      navigate(`/post/${newPostRef.id}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'posts');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E4E8E5] bg-white text-[#111916]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold text-[#111916]">
          {isEditing ? t('createPost.editTitle') : t('createPost.title')}
        </h1>
      </div>

      {!canCreatePost && profile ? (
        <div className="bg-white border border-[#E4E8E5] rounded-2xl p-6 md:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0B5D46]/10 text-[#0B5D46] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#111916]">
              {t('createPost.minLevelTitle', { required: MIN_POST_LEVEL })}
            </h2>
            <p className="text-sm text-[#5C6963] max-w-md mx-auto leading-relaxed">
              {t('createPost.minLevelDesc', {
                current: currentLevel,
                required: MIN_POST_LEVEL,
              })}
            </p>
          </div>

          <div className="max-w-xs mx-auto bg-[#F7F8F6] border border-[#E4E8E5] rounded-xl p-3.5 space-y-2 text-left">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#0B5D46]">Lv{currentLevel}</span>
              <span className="font-mono-tabular text-[#5C6963]">
                {profile.xp || 0} XP · Target Lv{MIN_POST_LEVEL}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white border border-[#E4E8E5] overflow-hidden">
              <div
                className="h-full bg-[#0B5D46] transition-all"
                style={{ width: `${Math.min(100, (currentLevel / MIN_POST_LEVEL) * 100)}%` }}
              />
            </div>
          </div>

          <p className="text-xs text-[#5C6963] max-w-md mx-auto">
            {t('createPost.minLevelHint')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/daily-tasks')}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#0B5D46] text-white text-sm font-semibold hover:bg-[#094B38] min-h-[44px]"
            >
              {t('dailyTasks.earnXpCta')}
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl border border-[#D4DCD7] bg-white text-sm font-semibold text-[#111916] hover:bg-[#F7F8F6] min-h-[44px]"
            >
              {t('createPost.backToFeed')}
            </button>
          </div>
        </div>
      ) : (
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E4E8E5] rounded-2xl p-5 md:p-6 space-y-5"
      >
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-[#111916] mb-1.5">
            {t('createPost.category')} *
          </label>
          <select
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px] focus:outline-none focus:border-[#0B5D46]"
          >
            {activeCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.en}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#111916] mb-1.5">
            {t('createPost.postTitle')} *
          </label>
          <input
            type="text"
            required={!isJobPost}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('createPost.postTitlePlaceholder')}
            className="w-full rounded-xl border border-[#D4DCD7] px-4 py-2.5 text-sm min-h-[44px] focus:outline-none focus:border-[#0B5D46]"
          />
        </div>

        {/* Job-Specific Required Fields */}
        {isJobPost && (
          <div className="p-4 rounded-2xl bg-[#F7F8F6] border border-[#E4E8E5] space-y-4">
            <h2 className="text-sm font-semibold text-[#0B5D46]">{t('feed.jobDetails')}</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111916] mb-1">
                  {t('createPost.jobTitle')} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder={t('createPost.jobTitlePlaceholder')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#111916] mb-1">
                  {t('createPost.jobLocation')} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={jobLocation}
                  onChange={(e) => setJobLocation(e.target.value)}
                  placeholder={t('createPost.jobLocationPlaceholder')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-medium text-[#111916]">{t('createPost.contactHeading')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="email"
                  maxLength={160}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder={t('createPost.contactEmail')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3 py-2.5 text-xs min-h-[42px]"
                />
                <input
                  type="tel"
                  maxLength={30}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder={t('createPost.contactPhone')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3 py-2.5 text-xs min-h-[42px]"
                />
                <input
                  type="tel"
                  maxLength={30}
                  value={contactWhatsapp}
                  onChange={(e) => setContactWhatsapp(e.target.value)}
                  placeholder={t('createPost.contactWhatsapp')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3 py-2.5 text-xs min-h-[42px]"
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-[#111916] mb-1.5">
            {isJobPost ? t('createPost.jobDescription') : t('createPost.description')} *
          </label>
          <textarea
            required
            rows={5}
            maxLength={3000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('createPost.descriptionPlaceholder')}
            className="w-full rounded-xl border border-[#D4DCD7] px-4 py-3 text-sm focus:outline-none focus:border-[#0B5D46]"
          />
        </div>

        {/* Admin-Only Custom Link Button */}
        {isAdmin && (
          <div className="p-4 rounded-2xl bg-[#ECFDF5]/60 border border-[#0B5D46]/25 space-y-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-[#0B5D46] flex items-center gap-1.5">
                <ExternalLink className="w-4 h-4" />
                <span>{t('createPost.customLinkHeading')}</span>
              </h2>
              <p className="text-xs text-[#5C6963]">{t('createPost.customLinkHint')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111916] mb-1">
                  {t('createPost.linkButtonLabel')}
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={linkButtonLabel}
                  onChange={(e) => setLinkButtonLabel(e.target.value)}
                  placeholder={t('createPost.linkButtonLabelPlaceholder')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111916] mb-1">
                  {t('createPost.linkButtonUrl')}
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={linkButtonUrl}
                  onChange={(e) => setLinkButtonUrl(e.target.value)}
                  placeholder={t('createPost.linkButtonUrlPlaceholder')}
                  className="w-full rounded-xl border border-[#D4DCD7] bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Image Uploader with <=90KB High-Quality Compression */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-[#111916]">
              {t('createPost.images')} ({t('common.optional')})
            </label>
            <span className="text-xs text-[#5C6963]">Max 5 · ≤ 90 KB</span>
          </div>

          {!cloudinaryReady && (
            <p className="text-xs text-[#B47B1E] bg-[#FEFCE8] border border-[#FDE68A] rounded-xl p-3">
              {t('createPost.cloudinaryMissing')}
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            {existingImages.map((img, i) => (
              <div key={img.public_id} className="relative w-24 h-24 rounded-xl overflow-hidden border border-[#E4E8E5]">
                <img src={img.secure_url} alt="" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setExistingImages((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {pendingImages.map((img, i) => (
              <div key={img.previewUrl} className="relative w-24 h-24 rounded-xl overflow-hidden border border-[#E4E8E5]">
                <img src={img.previewUrl} alt="" className="w-full h-full object-cover" />
                <span className="absolute bottom-1 left-1 bg-black/70 text-white text-[10px] font-mono-tabular px-1.5 py-0.5 rounded">
                  {img.sizeKB} KB
                </span>
                <button
                  type="button"
                  onClick={() => removePendingImage(i)}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {existingImages.length + pendingImages.length < 5 && (
              <label className="w-24 h-24 rounded-xl border border-dashed border-[#CBD5CF] hover:border-[#0B5D46] flex flex-col items-center justify-center gap-1 cursor-pointer text-[#5C6963] hover:text-[#0B5D46] transition-colors">
                {compressing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ImagePlus className="w-5 h-5" />
                )}
                <span className="text-[11px] font-medium">
                  {compressing ? '...' : '+ Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleSelectImages}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || compressing}
          className="w-full py-3 rounded-xl bg-[#0B5D46] text-white text-sm font-semibold hover:bg-[#094B38] disabled:opacity-50 min-h-[48px] flex items-center justify-center"
        >
          {submitting ? (
            <CircleLoader size="sm" tone="light" />
          ) : isEditing ? (
            t('createPost.update')
          ) : (
            t('createPost.publish')
          )}
        </button>
      </form>
      )}
    </div>
  );
};
