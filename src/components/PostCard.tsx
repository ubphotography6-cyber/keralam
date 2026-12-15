import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Heart,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Share2,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getDistrictLabel } from '../constants/keralaDistricts';
import { useAuth } from '../context/AuthContext';
import type { Post } from '../types';

interface PostCardProps {
  post: Post;
  isLiked: boolean;
  isSaved: boolean;
  onToggleLike: (post: Post) => void;
  onToggleSave: (post: Post) => void;
  onReport: (post: Post) => void;
  onDelete?: (post: Post) => void;
  onEdit?: (post: Post) => void;
  compact?: boolean;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  isLiked,
  isSaved,
  onToggleLike,
  onToggleSave,
  onReport,
  onDelete,
  onEdit,
  compact = false,
}) => {
  const { t } = useTranslation();
  const { firebaseUser, isAdmin, categories } = useAuth();
  const [imgIdx, setImgIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const categoryObj = categories.find((c) => c.id === post.categoryId);
  const categoryLabel = categoryObj ? categoryObj.en : post.categoryId;
  const districtLabel = getDistrictLabel(post.district);

  const isOwner = firebaseUser?.uid === post.authorId;
  const canEdit = isOwner || isAdmin;
  const canDelete = isOwner || isAdmin;

  const getSafeExternalUrl = (raw?: string): string | null => {
    if (!raw) return null;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch {
      // Invalid URL
    }
    return null;
  };
  const safeCustomLinkUrl = getSafeExternalUrl(post.linkButtonUrl);
  const customLinkLabel = post.linkButtonLabel?.trim();

  const formatTime = () => {
    if (!post.createdAt) return '';
    const date =
      typeof (post.createdAt as { toDate?: () => Date }).toDate === 'function'
        ? (post.createdAt as { toDate: () => Date }).toDate()
        : new Date(post.createdAt as Date);
    return date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/post/${post.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: post.title, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <article className="bg-white border border-[#E4E8E5] rounded-2xl overflow-hidden transition-colors">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#F1F4F2]">
        <Link to={`/profile/${post.authorId}`} className="flex items-center gap-3 min-w-0">
          {post.authorAvatar ? (
            <img
              src={post.authorAvatar}
              alt={post.authorName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-[#E4E8E5] shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#0B5D46]/10 text-[#0B5D46] flex items-center justify-center font-semibold text-sm shrink-0">
              {post.authorName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-[#111916] truncate">
                {post.authorName}
              </span>
              <span className="text-xs font-medium text-[#0B5D46] whitespace-nowrap">
                Lv{post.authorLevel}
              </span>
            </div>
            {/* Zero-Pill Metadata Discipline */}
            <div className="flex items-center gap-1.5 text-xs text-[#5C6963] truncate">
              <span className="font-medium text-[#0B5D46]">{categoryLabel}</span>
              {districtLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{districtLabel}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">#{post.numericId}</span>
              {formatTime() && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatTime()}</span>
                </>
              )}
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1 shrink-0">
          {canEdit && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(post)}
              aria-label={t('common.edit')}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(post)}
              aria-label={t('common.delete')}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Media Carousel */}
      {post.images && post.images.length > 0 && (
        <div className="relative bg-[#F1F4F2] aspect-[4/3] max-h-[460px] w-full overflow-hidden">
          <img
            src={post.images[imgIdx]?.secure_url}
            alt={post.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          {post.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setImgIdx((prev) => (prev - 1 + post.images.length) % post.images.length)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setImgIdx((prev) => (prev + 1) % post.images.length)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-2.5 right-3 bg-black/60 text-white text-xs font-mono-tabular px-2 py-0.5 rounded-md">
                {imgIdx + 1}/{post.images.length}
              </div>
            </>
          )}
        </div>
      )}

      {/* Body */}
      <div className="p-4 space-y-3">
        <Link to={`/post/${post.id}`} className="block group">
          <h3 className="text-base font-semibold text-[#111916] group-hover:text-[#0B5D46] transition-colors">
            {post.title}
          </h3>
          <p className={`mt-1.5 text-sm text-[#36423D] whitespace-pre-line leading-relaxed ${compact ? 'line-clamp-4' : ''}`}>
            {post.description}
          </p>
        </Link>

        {/* Admin Custom Link Button */}
        {safeCustomLinkUrl && customLinkLabel && (
          <div className="pt-1">
            <a
              href={safeCustomLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D46] text-white text-xs sm:text-sm font-semibold hover:bg-[#094B38] transition-colors min-h-[42px]"
            >
              <span>{customLinkLabel}</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          </div>
        )}

        {/* Job Metadata Block (when category is Job) */}
        {post.isJob && (
          <div className="pt-3 border-t border-[#F1F4F2] space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#36423D]">
              {post.jobTitle && (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#111916]">
                  <Briefcase className="w-3.5 h-3.5 text-[#0B5D46]" />
                  {post.jobTitle}
                </span>
              )}
              {post.jobLocation && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#B47B1E]" />
                  {post.jobLocation}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {post.contactPhone && (
                <a
                  href={`tel:${post.contactPhone}`}
                  aria-label={t('feed.call')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4DCD7] text-xs font-medium text-[#111916] hover:bg-[#F7F8F6] min-h-[40px]"
                >
                  <Phone className="w-3.5 h-3.5 text-[#0B5D46]" />
                  <span>{t('feed.call')}</span>
                </a>
              )}
              {post.contactWhatsapp && (
                <a
                  href={`https://wa.me/${post.contactWhatsapp.replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('feed.whatsapp')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B5D46]/10 text-xs font-medium text-[#0B5D46] hover:bg-[#0B5D46]/15 min-h-[40px]"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t('feed.whatsapp')}</span>
                </a>
              )}
              {post.contactEmail && (
                <a
                  href={`mailto:${post.contactEmail}`}
                  aria-label={t('feed.emailAction')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4DCD7] text-xs font-medium text-[#111916] hover:bg-[#F7F8F6] min-h-[40px]"
                >
                  <Mail className="w-3.5 h-3.5 text-[#0B5D46]" />
                  <span>{t('feed.emailAction')}</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="pt-2 border-t border-[#F1F4F2] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleLike(post)}
              className={`min-h-[42px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                isLiked
                  ? 'text-[#B91C1C] bg-[#FEF2F2]'
                  : 'text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              <span className="font-mono-tabular">{post.likesCount || 0}</span>
            </button>

            <Link
              to={`/post/${post.id}`}
              className="min-h-[42px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="font-mono-tabular">{post.commentsCount || 0}</span>
            </Link>

            <button
              type="button"
              onClick={handleShare}
              className="min-h-[42px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]"
            >
              <Share2 className="w-4 h-4" />
              {copied && <span className="text-[#0B5D46]">{t('common.copied')}</span>}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleSave(post)}
              aria-label={t('feed.save')}
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl transition-colors ${
                isSaved
                  ? 'text-[#0B5D46] bg-[#0B5D46]/10'
                  : 'text-[#5C6963] hover:bg-[#F7F8F6]'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>

            {!isOwner && (
              <button
                type="button"
                onClick={() => onReport(post)}
                aria-label={t('feed.report')}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
