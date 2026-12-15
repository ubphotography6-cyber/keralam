import { auth } from '../firebase';
import { compressImageUnder90KB } from './imageCompression';
import type { PostImage } from '../types';

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined;
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined;

type CloudinaryUploadScope = 'avatar' | 'post' | 'branding' | 'chat';

interface SignedUploadResponse {
  configured?: boolean;
  cloudName?: string;
  apiKey?: string;
  timestamp?: number;
  signature?: string;
  folder?: string;
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    CLOUD_NAME &&
      UPLOAD_PRESET &&
      !CLOUD_NAME.startsWith('your_') &&
      !CLOUD_NAME.startsWith('MY_')
  );
}

let cachedServerStatus: { signedConfigured: boolean; deleteConfigured: boolean } | null = null;

export async function fetchCloudinaryServerStatus(forceRefresh = false): Promise<{
  signedConfigured: boolean;
  deleteConfigured: boolean;
}> {
  if (cachedServerStatus && !forceRefresh) {
    return cachedServerStatus;
  }
  try {
    const res = await fetch('/api/cloudinary/status');
    if (!res.ok) {
      return { signedConfigured: false, deleteConfigured: false };
    }
    const data = (await res.json()) as {
      signedConfigured?: boolean;
      deleteConfigured?: boolean;
    };
    cachedServerStatus = {
      signedConfigured: Boolean(data.signedConfigured),
      deleteConfigured: Boolean(data.deleteConfigured),
    };
    return cachedServerStatus;
  } catch {
    return { signedConfigured: false, deleteConfigured: false };
  }
}

export async function checkCloudinaryAvailability(): Promise<boolean> {
  if (isCloudinaryConfigured()) return true;
  const server = await fetchCloudinaryServerStatus();
  return server.signedConfigured;
}

function resolveScope(folder: string): CloudinaryUploadScope {
  if (folder.startsWith('bahrain_malayali/avatars')) return 'avatar';
  if (folder.startsWith('bahrain_malayali/branding')) return 'branding';
  if (folder.startsWith('bahrain_malayali/chat_images')) return 'chat';
  return 'post';
}

async function trySignedUpload(
  file: File,
  scope: CloudinaryUploadScope,
  chatMode?: 'group' | 'private'
): Promise<PostImage | null> {
  const user = auth.currentUser;
  if (!user) return null;

  let sigRes: Response;
  try {
    const idToken = await user.getIdToken();
    sigRes = await fetch('/api/cloudinary/sign-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ scope, ...(chatMode ? { chatMode } : {}) }),
    });
  } catch {
    return null;
  }

  if (sigRes.status === 403) {
    throw new Error('CHAT_IMAGE_PERMISSION_DENIED');
  }
  if (!sigRes.ok) return null;
  const sig = (await sigRes.json()) as SignedUploadResponse;
  if (!sig.configured || !sig.cloudName || !sig.apiKey || !sig.timestamp || !sig.signature || !sig.folder) {
    return null;
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('signature', sig.signature);
  formData.append('folder', sig.folder);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Cloudinary upload failed: ${errText}`);
  }

  const data = (await response.json()) as { secure_url?: string; public_id?: string };
  if (!data.secure_url || !data.public_id) {
    throw new Error('Invalid Cloudinary response');
  }

  return {
    secure_url: data.secure_url,
    public_id: data.public_id,
  };
}

export async function uploadImageToCloudinary(
  file: File,
  folder = 'bahrain_malayali/posts'
): Promise<PostImage> {
  const signedResult = await trySignedUpload(file, resolveScope(folder));
  if (signedResult) {
    return signedResult;
  }

  if (!isCloudinaryConfigured() || !CLOUD_NAME || !UPLOAD_PRESET) {
    throw new Error('CLOUDINARY_NOT_CONFIGURED');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', UPLOAD_PRESET);
  formData.append('folder', folder);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD_NAME)}/image/upload`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Cloudinary upload failed: ${errText}`);
  }

  const data = (await response.json()) as { secure_url?: string; public_id?: string };
  if (!data.secure_url || !data.public_id) {
    throw new Error('Invalid Cloudinary response');
  }

  return {
    secure_url: data.secure_url,
    public_id: data.public_id,
  };
}

export function extractCloudinaryPublicIdFromUrl(rawUrl?: string | null): string {
  const url = (rawUrl || '').trim();
  if (!url || !url.includes('res.cloudinary.com/')) return '';
  try {
    const parsed = new URL(url);
    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return '';
    let rest = parsed.pathname.slice(idx + marker.length);
    // Strip optional version segment (e.g. v1700000000/)
    rest = rest.replace(/^v\d+\//, '');
    // Strip file extension
    rest = rest.replace(/\.[^/.]+$/, '');
    return /^[a-zA-Z0-9_/-]+$/.test(rest) ? rest : '';
  } catch {
    return '';
  }
}

export async function deleteAvatarFromCloudinary(
  publicId?: string | null,
  keepPublicId?: string | null
): Promise<{ deleted: boolean; reason?: string }> {
  const cleanId = (publicId || '').trim();
  const cleanKeepId = (keepPublicId || '').trim();
  if (!cleanId && !cleanKeepId) return { deleted: false };

  const user = auth.currentUser;
  if (!user) return { deleted: false, reason: 'UNAUTHENTICATED' };

  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/cloudinary/delete-avatar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        ...(cleanId ? { publicId: cleanId } : {}),
        ...(cleanKeepId ? { keepPublicId: cleanKeepId } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      deleted?: boolean;
      reason?: string;
    };
    if (!res.ok) {
      return { deleted: false, reason: data.reason || `HTTP_${res.status}` };
    }
    return { deleted: Boolean(data.deleted), reason: data.reason };
  } catch {
    return { deleted: false, reason: 'NETWORK_ERROR' };
  }
}

export async function replaceProfileAvatar(options: {
  file: File;
  uid: string;
  previousPublicId?: string | null;
  previousUrl?: string | null;
}): Promise<PostImage & { sizeKB: number; oldDeleted: boolean; deleteReason?: string }> {
  const maxBytes = 90 * 1024;
  const compressed = await compressImageUnder90KB(options.file, {
    maxDimension: 512,
    maxBytes,
  });
  if (compressed.blob.size > maxBytes) {
    URL.revokeObjectURL(compressed.previewUrl);
    throw new Error('AVATAR_TOO_LARGE');
  }

  let uploaded: PostImage;
  try {
    uploaded = await uploadImageToCloudinary(
      compressed.file,
      `bahrain_malayali/avatars/${options.uid}`
    );
  } finally {
    URL.revokeObjectURL(compressed.previewUrl);
  }

  let oldDeleted = true;
  let deleteReason: string | undefined;
  const prevId =
    (options.previousPublicId || '').trim() ||
    extractCloudinaryPublicIdFromUrl(options.previousUrl);
  if ((prevId && prevId !== uploaded.public_id) || uploaded.public_id) {
    const delRes = await deleteAvatarFromCloudinary(
      prevId && prevId !== uploaded.public_id ? prevId : undefined,
      uploaded.public_id
    );
    if (prevId && prevId !== uploaded.public_id) {
      oldDeleted = delRes.deleted;
      deleteReason = delRes.reason;
    }
  }

  return {
    secure_url: uploaded.secure_url,
    public_id: uploaded.public_id,
    sizeKB: compressed.sizeKB,
    oldDeleted,
    deleteReason,
  };
}

export async function uploadChatImage(options: {
  file: File;
  uid: string;
  chatMode: 'group' | 'private';
}): Promise<PostImage & { sizeKB: number }> {
  const maxBytes = 90 * 1024;
  const compressed = await compressImageUnder90KB(options.file, {
    maxDimension: 1080,
    maxBytes,
  });
  if (compressed.blob.size > maxBytes) {
    URL.revokeObjectURL(compressed.previewUrl);
    throw new Error('CHAT_IMAGE_TOO_LARGE');
  }

  try {
    const signed = await trySignedUpload(compressed.file, 'chat', options.chatMode);
    if (signed) {
      return { ...signed, sizeKB: compressed.sizeKB };
    }
    const uploaded = await uploadImageToCloudinary(
      compressed.file,
      `bahrain_malayali/chat_images/${options.uid}`
    );
    return { ...uploaded, sizeKB: compressed.sizeKB };
  } finally {
    URL.revokeObjectURL(compressed.previewUrl);
  }
}

export async function deleteChatImageFromCloudinary(
  publicId?: string | null,
  messagePath?: string
): Promise<{ deleted: boolean; reason?: string }> {
  const cleanId = (publicId || '').trim();
  if (!cleanId) return { deleted: false };

  const user = auth.currentUser;
  if (!user) return { deleted: false, reason: 'UNAUTHENTICATED' };

  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/cloudinary/delete-chat-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        publicId: cleanId,
        ...(messagePath ? { messagePath } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      deleted?: boolean;
      reason?: string;
    };
    if (!res.ok) {
      return { deleted: false, reason: data.reason || `HTTP_${res.status}` };
    }
    return { deleted: Boolean(data.deleted), reason: data.reason };
  } catch {
    return { deleted: false, reason: 'NETWORK_ERROR' };
  }
}
