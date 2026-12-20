// Pure presentational helper for deterministic Kerala-inspired avatar & sender colors

const AVATAR_BG_CLASSES = [
  'bg-[#0B5345] text-white',
  'bg-[#8B4513] text-white',
  'bg-[#1B5E7A] text-white',
  'bg-[#6C3B8E] text-white',
  'bg-[#B5840E] text-white',
] as const;

const SENDER_TEXT_CLASSES = [
  'text-[#8B4513]',
  'text-[#1B5E7A]',
  'text-[#6C3B8E]',
  'text-[#0B5345]',
  'text-[#9A6B0A]',
] as const;

function hashKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function getAvatarColorClass(seed: string): string {
  return AVATAR_BG_CLASSES[hashKey(seed || 'k') % AVATAR_BG_CLASSES.length];
}

export function getSenderNameColorClass(seed: string): string {
  return SENDER_TEXT_CLASSES[hashKey(seed || 'k') % SENDER_TEXT_CLASSES.length];
}

export function getInitials(name: string): string {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'K';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}
