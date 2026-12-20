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
import { useAuth } from '../context/AuthContext';
import { getAvatarColorClass, getInitials } from '../utils/avatarColors';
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
  const { firebaseUser, isAdmin } = useAuth();
  const [imgIdx, setImgIdx] = useState(0);
  const [copied, setCopied] = useState(false);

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
    <article className="bg-white border border-[#E8E3D5] rounded-3xl overflow-hidden shadow-[0_2px_12px_rgba(11,83,69,0.04)] hover:shadow-[0_6px_22px_rgba(11,83,69,0.08)] transition-all">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <Link to={`/profile/${post.authorId}`} className="flex items-center gap-3 min-w-0">
          {post.authorAvatar ? (
            <img
              src={post.authorAvatar}
              alt={post.authorName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover ring-2 ring-[#E8E3D5] shrink-0"
            />
          ) : (
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${getAvatarColorClass(
                post.authorId || post.authorName
              )}`}
            >
              {getInitials(post.authorName)}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-[#18221E] truncate">
                {post.authorName}
              </span>
              <span className="text-[11px] font-semibold text-[#B5840E] whitespace-nowrap">
                Lv{post.authorLevel}
              </span>
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1 shrink-0">
          {canEdit && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(post)}
              aria-label={t('common.edit')}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#18221E] transition-colors"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(post)}
              aria-label={t('common.delete')}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-[#5E6B65] hover:bg-[#FEF2F2] hover:text-[#B91C1C] transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Media Carousel */}
      {post.images && post.images.length > 0 && (
        <div className="relative bg-[#E8EFEA] aspect-[4/3] max-h-[480px] w-full overflow-hidden">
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
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center hover:bg-black/70 transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setImgIdx((prev) => (prev + 1) % post.images.length)}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center hover:bg-black/70 transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-3 right-3 bg-black/55 backdrop-blur-sm text-white text-[11px] font-mono-tabular px-2.5 py-0.5 rounded-full">
                {imgIdx + 1}/{post.images.length}
              </div>
            </>
          )}
        </div>
      )}

      {/* Action Bar & Body (compact standard rhythm) */}
      <div className="px-3.5 pt-1.5 pb-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 -ml-1.5">
            <button
              type="button"
              onClick={() => onToggleLike(post)}
              aria-label="Like"
              className={`min-h-[32px] min-w-[32px] px-1.5 rounded-full inline-flex items-center justify-center gap-1 text-xs font-semibold transition-colors ${
                isLiked
                  ? 'text-[#B91C1C] bg-[#FEF2F2]'
                  : 'text-[#0B5345] hover:bg-[#EFECE2]'
              }`}
            >
              <Heart className={`w-[18px] h-[18px] ${isLiked ? 'fill-current' : ''}`} />
              {(post.likesCount || 0) > 0 && (
                <span className={`font-mono-tabular text-[11px] ${isLiked ? 'text-[#B91C1C]' : 'text-[#5E6B65]'}`}>
                  {post.likesCount}
                </span>
              )}
            </button>

            <Link
              to={`/post/${post.id}`}
              aria-label="Comments"
              className="min-h-[32px] px-1.5 rounded-full inline-flex items-center justify-center gap-1 text-xs font-semibold text-[#0B5345] hover:bg-[#EFECE2] transition-colors"
            >
              <MessageCircle className="w-[18px] h-[18px]" />
              {(post.commentsCount || 0) > 0 && (
                <span className="font-mono-tabular text-[11px] text-[#5E6B65]">{post.commentsCount}</span>
              )}
            </Link>

            <button
              type="button"
              onClick={handleShare}
              aria-label="Share"
              className="min-h-[32px] px-1.5 rounded-full inline-flex items-center justify-center gap-1 text-xs font-medium text-[#0B5345] hover:bg-[#EFECE2] transition-colors"
            >
              <Share2 className="w-[18px] h-[18px]" />
              {copied && <span className="text-[#0B5345] text-[11px] font-semibold">{t('common.copied')}</span>}
            </button>
          </div>

          <div className="flex items-center gap-0.5 -mr-1.5">
            <button
              type="button"
              onClick={() => onToggleSave(post)}
              aria-label={t('feed.save')}
              className={`min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full transition-colors ${
                isSaved
                  ? 'text-[#B5840E] bg-[#F2B632]/20'
                  : 'text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#0B5345]'
              }`}
            >
              <Bookmark className={`w-[18px] h-[18px] ${isSaved ? 'fill-current' : ''}`} />
            </button>

            {!isOwner && (
              <button
                type="button"
                onClick={() => onReport(post)}
                aria-label={t('feed.report')}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-[#5E6B65] hover:bg-[#FEF2F2] hover:text-[#B91C1C] transition-colors"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {(post.title || post.description) && (
          <Link to={`/post/${post.id}`} className="block group space-y-0.5">
            {post.title && (
              <h3 className="text-[13.5px] font-bold text-[#18221E] group-hover:text-[#0B5345] transition-colors leading-snug">
                {post.title}
              </h3>
            )}
            {post.description && (
              <p className={`text-[12.5px] text-[#394640] whitespace-pre-line leading-snug ${compact ? 'line-clamp-3' : ''}`}>
                {post.description}
              </p>
            )}
          </Link>
        )}

        {/* Admin Custom Link Button */}
        {safeCustomLinkUrl && customLinkLabel && (
          <div className="pt-1.5">
            <a
              href={safeCustomLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#0B5345] text-white text-xs sm:text-sm font-semibold hover:bg-[#083F35] transition-colors min-h-[42px] shadow-sm shadow-[#0B5345]/20"
            >
              <span>{customLinkLabel}</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          </div>
        )}

        {/* Job Metadata Block (when category is Job) */}
        {post.isJob && (
          <div className="pt-3 border-t border-[#F0ECE0] space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#394640]">
              {post.jobTitle && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#18221E]">
                  <Briefcase className="w-3.5 h-3.5 text-[#0B5345]" />
                  {post.jobTitle}
                </span>
              )}
              {post.jobLocation && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#B5840E]" />
                  {post.jobLocation}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {post.contactPhone && (
                <a
                  href={`tel:${post.contactPhone}`}
                  aria-label={t('feed.call')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#EFECE2] text-xs font-semibold text-[#18221E] hover:bg-[#E5E0D2] transition-colors min-h-[40px]"
                >
                  <Phone className="w-3.5 h-3.5 text-[#0B5345]" />
                  <span>{t('feed.call')}</span>
                </a>
              )}
              {post.contactWhatsapp && (
                <a
                  href={`https://wa.me/${post.contactWhatsapp.replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('feed.whatsapp')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#0B5345]/10 text-xs font-semibold text-[#0B5345] hover:bg-[#0B5345]/15 transition-colors min-h-[40px]"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t('feed.whatsapp')}</span>
                </a>
              )}
              {post.contactEmail && (
                <a
                  href={`mailto:${post.contactEmail}`}
                  aria-label={t('feed.emailAction')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#EFECE2] text-xs font-semibold text-[#18221E] hover:bg-[#E5E0D2] transition-colors min-h-[40px]"
                >
                  <Mail className="w-3.5 h-3.5 text-[#0B5345]" />
                  <span>{t('feed.emailAction')}</span>
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
};
