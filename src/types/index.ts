import type { Timestamp } from 'firebase/firestore';

export type LanguageCode = 'ml' | 'en';

export interface PostImage {
  secure_url: string;
  public_id: string;
}

export interface UserProfile {
  uid: string;
  numericId: string; // 5-digit unique ID (10000-99999)
  name: string;
  state: 'Kerala';
  district: string;
  city?: string;
  gender?: 'male' | 'female' | 'other' | '';
  age?: number | null;
  profileCompleted?: boolean;
  bio?: string;
  avatarUrl?: string;
  avatarPublicId?: string;
  level: number;
  xp: number;
  postsCount: number;
  followersCount: number;
  followingCount: number;
  isPrivate: boolean;
  whoCanMessage: 'everyone' | 'nobody';
  hideOnlineStatus: boolean;
  hideContactInfo: boolean;
  isOnline: boolean;
  lastSeen?: Timestamp | Date | null;
  language: LanguageCode;
  isBanned: boolean;
  banReason?: string;
  strikes: number;
  isMutedInGroup: boolean;
  groupMutedUntil?: number;
  canSendGroupImage?: boolean;
  lastDailyLogin?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  phone?: string;
  district?: string;
  city?: string;
  dob?: string;
  discoverGender?: 'all' | 'male' | 'female' | 'other';
  discoverMinAge?: number;
  discoverMaxAge?: number;
  updatedAt?: Timestamp | Date | null;
}

export interface Post {
  id: string;
  numericId: string; // 6-digit unique ID (100000-999999)
  authorId: string;
  authorName: string;
  authorNumericId: string;
  authorAvatar?: string;
  authorLevel: number;
  categoryId: string;
  district: string;
  title: string;
  description: string;
  images: PostImage[];
  isJob: boolean;
  jobTitle?: string;
  jobLocation?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactWhatsapp?: string;
  linkButtonUrl?: string;
  linkButtonLabel?: string;
  likesCount: number;
  commentsCount: number;
  status: 'active' | 'removed' | 'pending';
  authorIsPrivate: boolean;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface CommentItem {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorNumericId: string;
  authorAvatar?: string;
  authorLevel: number;
  text: string;
  createdAt?: Timestamp | Date | null;
}

export interface CategoryItem {
  id: string;
  ml: string;
  en: string;
  isJob: boolean;
  active: boolean;
  order: number;
}

export interface PrivateChat {
  id: string;
  chatId: string;
  participants: string[];
  participantNames?: Record<string, string>;
  participantAvatars?: Record<string, string>;
  lastMessage?: string;
  lastMessageSenderId?: string;
  lastMessageAt?: Timestamp | Date | null;
  unreadCounts: Record<string, number>;
  lastDeliveredAt?: Record<string, Timestamp | Date | null>;
  lastReadAt?: Record<string, Timestamp | Date | null>;
  updatedAt?: Timestamp | Date | null;
}

export interface GroupReceipt {
  uid: string;
  lastDeliveredAt?: Timestamp | Date | null;
  lastReadAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface ChatReplyRef {
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  senderNumericId?: string;
  senderAvatar?: string;
  senderLevel?: number;
  text: string;
  imageUrl?: string;
  imagePublicId?: string;
  imageExpiresAt?: number;
  replyTo?: ChatReplyRef | null;
  deletedFor?: string[];
  isFlagged: boolean;
  createdAt?: Timestamp | Date | null;
}

export type ReportTargetType = 'post' | 'comment' | 'user' | 'chat_message' | 'group_message';
export type ReportReason = 'spam' | 'sexual_content' | 'scam_illegal' | 'harassment' | 'other';

export interface ReportItem {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetKey: string;
  targetOwnerId?: string;
  reason: ReportReason;
  note?: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt?: Timestamp | Date | null;
}

export interface KeywordItem {
  id: string;
  phrase: string;
  category: 'sexual_contact' | 'illegal_deals' | 'scams' | 'abuse';
  language: 'ml' | 'manglish' | 'en';
  severity: 'severe' | 'strike';
  active: boolean;
}

export interface ModerationLog {
  id: string;
  userId: string;
  userNumericId?: string;
  contentType: string;
  contentPreview?: string;
  matchedKeywords?: string[];
  severity: 'severe' | 'strike';
  actionTaken: string;
  createdAt?: Timestamp | Date | null;
}

export interface FlaggedChat {
  id: string;
  userId: string;
  userName: string;
  userNumericId?: string;
  chatType: 'private' | 'group';
  chatId: string;
  messageId: string;
  messageText: string;
  matchedKeywords: string[];
  status: 'open' | 'reviewed';
  createdAt?: Timestamp | Date | null;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp | Date | null;
}

export interface NotificationItem {
  id: string;
  uid: string;
  title: string;
  body: string;
  read: boolean;
  createdAt?: Timestamp | Date | null;
}

export interface GamificationSettings {
  xpPost: number;
  xpComment: number;
  xpLikeReceived: number;
  xpDailyLogin: number;
  levelThresholds: { level: number; minXp: number; ml: string; en: string }[];
}

export interface ModerationSettings {
  banThreshold: number;
}

export interface BrandingSettings {
  siteName: string;
  logoUrl: string;
  logoPublicId?: string;
}

export interface DailyTaskClaim {
  id: string;
  uid: string;
  date: string;
  taskId: string;
  xpEarned: number;
  createdAt?: Timestamp | Date | null;
}

