import { DEFAULT_LEVEL_THRESHOLDS } from '../constants/keralaDistricts';
import type { GamificationSettings, KeywordItem } from '../types';

// Baseline client-side moderation rules (supplemented by Firestore `keywords` collection)
export const DEFAULT_KEYWORDS: Omit<KeywordItem, 'id'>[] = [
  // Sexual contact
  { phrase: 'paid sex', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'escort service', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'call girl', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'nude video call', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'body massage fun', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'sex chat', category: 'sexual_contact', language: 'en', severity: 'severe', active: true },
  { phrase: 'kambi', category: 'sexual_contact', language: 'manglish', severity: 'severe', active: true },
  { phrase: 'kalikkan undo', category: 'sexual_contact', language: 'manglish', severity: 'severe', active: true },
  { phrase: 'kali venam', category: 'sexual_contact', language: 'manglish', severity: 'severe', active: true },

  // Illegal deals / drugs / alcohol / contraband
  { phrase: 'weed for sale', category: 'illegal_deals', language: 'en', severity: 'severe', active: true },
  { phrase: 'hashish', category: 'illegal_deals', language: 'en', severity: 'severe', active: true },
  { phrase: 'cocaine', category: 'illegal_deals', language: 'en', severity: 'severe', active: true },
  { phrase: 'mdma', category: 'illegal_deals', language: 'en', severity: 'severe', active: true },
  { phrase: 'illegal liquor', category: 'illegal_deals', language: 'en', severity: 'severe', active: true },
  { phrase: 'ganja', category: 'illegal_deals', language: 'manglish', severity: 'severe', active: true },
  { phrase: 'kanjav', category: 'illegal_deals', language: 'manglish', severity: 'severe', active: true },

  // Scams
  { phrase: 'send otp', category: 'scams', language: 'en', severity: 'strike', active: true },
  { phrase: 'double your money', category: 'scams', language: 'en', severity: 'strike', active: true },
  { phrase: 'fake visa', category: 'scams', language: 'en', severity: 'severe', active: true },

  // Abuse
  { phrase: 'myre', category: 'abuse', language: 'manglish', severity: 'strike', active: true },
  { phrase: 'poori', category: 'abuse', language: 'manglish', severity: 'strike', active: true },
  { phrase: 'thendi', category: 'abuse', language: 'manglish', severity: 'strike', active: true },
];

export interface ModerationMatchResult {
  flagged: boolean;
  hasSexualContent: boolean;
  hasIllegalDeal: boolean;
  severity: 'none' | 'strike' | 'severe';
  matchedPhrases: string[];
  categories: string[];
}

export function evaluateTextModeration(
  text: string,
  keywords: KeywordItem[]
): ModerationMatchResult {
  const normalized = text.toLowerCase().trim();
  const activeKeywords = keywords.length > 0
    ? keywords.filter((k) => k.active)
    : DEFAULT_KEYWORDS.map((k, idx) => ({ ...k, id: `default_${idx}` }));

  const matchedPhrases: string[] = [];
  const categories = new Set<string>();
  let severity: 'none' | 'strike' | 'severe' = 'none';

  for (const kw of activeKeywords) {
    const phraseLower = kw.phrase.toLowerCase().trim();
    if (!phraseLower) continue;
    if (normalized.includes(phraseLower)) {
      matchedPhrases.push(kw.phrase);
      categories.add(kw.category);
      if (kw.severity === 'severe') {
        severity = 'severe';
      } else if (severity !== 'severe') {
        severity = 'strike';
      }
    }
  }

  return {
    flagged: matchedPhrases.length > 0,
    hasSexualContent: categories.has('sexual_contact'),
    hasIllegalDeal: categories.has('illegal_deals'),
    severity,
    matchedPhrases,
    categories: Array.from(categories),
  };
}

// Client-side sliding rate limiter (prevents rapid spam clicks)
const rateBuckets: Record<string, number[]> = {};

export function checkClientRateLimit(actionKey: string, maxActions: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = (rateBuckets[actionKey] || []).filter((ts) => now - ts < windowMs);
  if (bucket.length >= maxActions) {
    rateBuckets[actionKey] = bucket;
    return false;
  }
  bucket.push(now);
  rateBuckets[actionKey] = bucket;
  return true;
}

export function calculateLevelFromXp(
  xp: number,
  thresholds = DEFAULT_LEVEL_THRESHOLDS,
  currentLevel = 1
): { level: number; ml: string; en: string; nextLevelXp: number | null } {
  const sorted = [...thresholds].sort((a, b) => a.minXp - b.minXp);
  let current = sorted[0];
  let nextLevelXp: number | null = sorted[1]?.minXp ?? null;

  for (let i = 0; i < sorted.length; i++) {
    if (xp >= sorted[i].minXp) {
      current = sorted[i];
      nextLevelXp = sorted[i + 1]?.minXp ?? null;
    }
  }

  if (currentLevel > current.level) {
    const matchedIdx = sorted.findIndex((item) => item.level === currentLevel);
    if (matchedIdx >= 0) {
      current = sorted[matchedIdx];
      nextLevelXp = sorted[matchedIdx + 1]?.minXp ?? null;
    } else {
      const highest = sorted[sorted.length - 1];
      return {
        level: currentLevel,
        ml: highest.ml,
        en: highest.en,
        nextLevelXp: null,
      };
    }
  }

  return {
    level: current.level,
    ml: current.ml,
    en: current.en,
    nextLevelXp,
  };
}

export const DEFAULT_GAMIFICATION_SETTINGS: GamificationSettings = {
  xpPost: 20,
  xpComment: 5,
  xpLikeReceived: 3,
  xpDailyLogin: 10,
  levelThresholds: DEFAULT_LEVEL_THRESHOLDS,
};

export function isUserCurrentlyMutedInGroup(
  user?: { isMutedInGroup?: boolean; groupMutedUntil?: number } | null,
  nowMs = Date.now()
): boolean {
  if (!user?.isMutedInGroup) return false;
  if (typeof user.groupMutedUntil === 'number' && user.groupMutedUntil > 0) {
    return nowMs < user.groupMutedUntil;
  }
  return true;
}

export function isLifetimeGroupMute(
  user?: { isMutedInGroup?: boolean; groupMutedUntil?: number } | null
): boolean {
  if (!user?.isMutedInGroup) return false;
  return !user.groupMutedUntil || user.groupMutedUntil <= 0;
}

export function formatMuteUntil(mutedUntil?: number, _lang: 'ml' | 'en' = 'en'): string {
  if (!mutedUntil || mutedUntil <= 0) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(mutedUntil));
}

const CHAT_LINK_REGEX =
  /(https?:\/\/|ftp:\/\/|www\.|wa\.me\/|t\.me\/|bit\.ly\/|goo\.gl\/|tinyurl\.com\/|youtu\.be\/|chat\.whatsapp\.com\/|[a-z0-9-]{2,}\.(com|net|org|in|me|io|co|bh|app|xyz|info|site|online|link|ly|tv|gg|edu|gov|dev|ai|shop|store|club|live|tech|pro|biz|uk|us|ae|sa|qa|kw|om)(?:\/|\?|#|\s|$))/i;

const CHAT_NUMBER_REGEX =
  /(?:(?:[0-9\u0660-\u0669\u06F0-\u06F9\u0D66-\u0D6F][ \t\n\r\-._()/]*){4,}|\+\s*(?:[0-9\u0660-\u0669\u06F0-\u06F9\u0D66-\u0D6F][ \t\-._()/]*){3,})/;

export function evaluateChatNumberAndLink(text: string): {
  hasNumber: boolean;
  hasLink: boolean;
  blocked: boolean;
} {
  const hasLink = CHAT_LINK_REGEX.test(text);
  const hasNumber = CHAT_NUMBER_REGEX.test(text);
  return {
    hasNumber,
    hasLink,
    blocked: hasNumber || hasLink,
  };
}

