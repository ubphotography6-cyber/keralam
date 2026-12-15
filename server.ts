import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

interface CloudinaryServerConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
  authToken?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    if (
      !parsed.projectId ||
      parsed.projectId === 'remixed-project-id' ||
      parsed.firestoreDatabaseId === 'remixed-firestore-database-id'
    ) {
      return {};
    }
    return parsed;
  } catch {
    return {};
  }
}

const firebaseConfig = loadFirebaseConfig();
const adminApp = firebaseConfig.projectId
  ? getApps().length > 0
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId })
  : null;

function isPlaceholder(val?: string): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return !trimmed || trimmed.startsWith('your_') || trimmed.startsWith('MY_');
}

function getCloudinaryServerConfig(): CloudinaryServerConfig | null {
  let cloudName =
    process.env.CLOUDINARY_CLOUD_NAME ||
    process.env.VITE_CLOUDINARY_CLOUD_NAME ||
    '';
  let apiKey = process.env.CLOUDINARY_API_KEY || '';
  let apiSecret = process.env.CLOUDINARY_API_SECRET || '';

  const cloudinaryUrl = process.env.CLOUDINARY_URL;
  if (cloudinaryUrl && cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      if (!apiKey && parsed.username) apiKey = decodeURIComponent(parsed.username);
      if (!apiSecret && parsed.password) apiSecret = decodeURIComponent(parsed.password);
      if (!cloudName && parsed.hostname) cloudName = parsed.hostname;
    } catch {
      // Ignore malformed CLOUDINARY_URL
    }
  }

  if (isPlaceholder(cloudName) || isPlaceholder(apiKey) || isPlaceholder(apiSecret)) {
    return null;
  }

  return {
    cloudName: cloudName.trim(),
    apiKey: apiKey.trim(),
    apiSecret: apiSecret.trim(),
  };
}

function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string
): string {
  const paramString = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${paramString}${apiSecret}`).digest('hex');
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!adminApp) {
    res.status(503).json({ error: 'Firebase Auth is not configured on the server.' });
    return;
  }
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || !match[1]) {
    res.status(401).json({ error: 'Missing Authorization bearer token.' });
    return;
  }
  const token = match[1].trim();
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    req.authUser = decoded;
    req.authToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

async function getUserAvatarPublicIdFromFirestore(
  uid: string,
  idToken: string
): Promise<string | null> {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      fields?: { avatarPublicId?: { stringValue?: string } };
    };
    return data.fields?.avatarPublicId?.stringValue ?? null;
  } catch {
    return null;
  }
}

async function checkIsAdminViaFirestore(
  decoded: DecodedIdToken,
  idToken: string
): Promise<boolean> {
  if (decoded.email === 'ubphotography6@gmail.com' && decoded.email_verified === true) {
    return true;
  }
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/admins/${encodeURIComponent(decoded.uid)}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

interface UserChatPermissionInfo {
  level: number;
  hasCanSendGroupImage: boolean;
  canSendGroupImage: boolean;
}

async function getUserChatPermissionInfoFromFirestore(
  uid: string,
  idToken: string
): Promise<UserChatPermissionInfo | null> {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      fields?: {
        level?: { integerValue?: string; doubleValue?: number };
        canSendGroupImage?: { booleanValue?: boolean };
      };
    };
    const fields = data.fields || {};
    const rawLevel = fields.level?.integerValue ?? fields.level?.doubleValue ?? 1;
    const level = Math.max(1, Number(rawLevel) || 1);
    const hasCanSendGroupImage = 'canSendGroupImage' in fields;
    const canSendGroupImage = Boolean(fields.canSendGroupImage?.booleanValue);
    return { level, hasCanSendGroupImage, canSendGroupImage };
  } catch {
    return null;
  }
}

async function verifyExpiredChatMessageInFirestore(
  messagePath: string,
  expectedPublicId: string,
  idToken: string
): Promise<boolean> {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) return false;

  const cleanPath = messagePath.replace(/^\/+/, '');
  const validPath =
    /^groupChat\/main\/messages\/[a-zA-Z0-9_-]+$/.test(cleanPath) ||
    /^chats\/[a-zA-Z0-9_-]+\/messages\/[a-zA-Z0-9_-]+$/.test(cleanPath);
  if (!validPath) return false;

  const encodedPath = cleanPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${encodedPath}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      fields?: {
        imagePublicId?: { stringValue?: string };
        imageExpiresAt?: { integerValue?: string; doubleValue?: number };
        createdAt?: { timestampValue?: string };
      };
    };
    const fields = data.fields;
    if (!fields || fields.imagePublicId?.stringValue !== expectedPublicId) return false;
    const nowMs = Date.now();
    const rawExp = fields.imageExpiresAt?.integerValue ?? fields.imageExpiresAt?.doubleValue;
    const expMs = rawExp !== undefined ? Number(rawExp) : 0;
    if (expMs > 0 && nowMs >= expMs) return true;
    const createdIso = fields.createdAt?.timestampValue;
    if (createdIso) {
      const createdMs = Date.parse(createdIso);
      if (Number.isFinite(createdMs) && nowMs - createdMs >= 24 * 60 * 60 * 1000) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

async function destroyCloudinaryImage(
  publicId: string,
  config: CloudinaryServerConfig
): Promise<{ ok: boolean; deleted: boolean; result: string; reason?: string }> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    {
      invalidate: 'true',
      public_id: publicId,
      timestamp,
    },
    config.apiSecret
  );

  try {
    const body = new URLSearchParams({
      public_id: publicId,
      invalidate: 'true',
      timestamp: String(timestamp),
      api_key: config.apiKey,
      signature,
    });

    const destroyRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/destroy`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      }
    );

    if (!destroyRes.ok) {
      return { ok: false, deleted: false, result: 'error', reason: 'CLOUDINARY_DESTROY_FAILED' };
    }

    const destroyJson = (await destroyRes.json()) as { result?: string };
    const result = destroyJson.result || 'unknown';
    return {
      ok: true,
      deleted: result === 'ok' || result === 'not found',
      result,
    };
  } catch {
    return { ok: false, deleted: false, result: 'error', reason: 'CLOUDINARY_NETWORK_ERROR' };
  }
}

async function cleanupExpiredCloudinaryChatImages(): Promise<void> {
  const config = getCloudinaryServerConfig();
  if (!config) return;
  try {
    const authHeader = `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}`;
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      config.cloudName
    )}/resources/image/upload?prefix=${encodeURIComponent('bahrain_malayali/chat_images/')}&max_results=100`;
    const res = await fetch(url, { headers: { Authorization: authHeader } });
    if (!res.ok) return;
    const data = (await res.json()) as {
      resources?: Array<{ public_id?: string; created_at?: string }>;
    };
    const nowMs = Date.now();
    const maxAgeMs = 24 * 60 * 60 * 1000;
    for (const item of data.resources || []) {
      const publicId = typeof item.public_id === 'string' ? item.public_id : '';
      const createdMs = item.created_at ? Date.parse(item.created_at) : 0;
      if (publicId && Number.isFinite(createdMs) && createdMs > 0 && nowMs - createdMs >= maxAgeMs) {
        await destroyCloudinaryImage(publicId, config);
      }
    }
  } catch {
    // Non-blocking background Cloudinary cleanup
  }
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafePublicVastUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_PROTOCOL');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('DISALLOWED_HOST');
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) throw new Error('PRIVATE_IP');
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((entry) => isPrivateIpAddress(entry.address))) {
    throw new Error('PRIVATE_IP');
  }
  return parsed;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/cloudinary/status', (_req: Request, res: Response) => {
    const config = getCloudinaryServerConfig();
    res.json({
      signedConfigured: Boolean(config),
      deleteConfigured: Boolean(config),
    });
  });

  app.post(
    '/api/cloudinary/sign-upload',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const config = getCloudinaryServerConfig();
      if (!config) {
        res.json({ configured: false });
        return;
      }

      const user = req.authUser;
      const idToken = req.authToken;
      if (!user || !idToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const rawScope = typeof req.body?.scope === 'string' ? req.body.scope : 'post';
      let folder = `bahrain_malayali/posts/${user.uid}`;

      if (rawScope === 'avatar') {
        folder = `bahrain_malayali/avatars/${user.uid}`;
      } else if (rawScope === 'chat') {
        const chatMode = req.body?.chatMode === 'private' ? 'private' : 'group';
        const isAdmin = await checkIsAdminViaFirestore(user, idToken);
        if (!isAdmin) {
          const perms = await getUserChatPermissionInfoFromFirestore(user.uid, idToken);
          if (!perms) {
            res.status(403).json({ error: 'Unable to verify user chat image permissions.' });
            return;
          }
          if (chatMode === 'private') {
            if (perms.level < 8) {
              res.status(403).json({ error: 'Level 8 is required to send images in private chat.' });
              return;
            }
          } else {
            const allowedGroup =
              perms.canSendGroupImage ||
              (perms.level >= 8 && (!perms.hasCanSendGroupImage || perms.canSendGroupImage !== false));
            if (!allowedGroup) {
              res.status(403).json({
                error: 'Group chat image sharing requires Level 8 or Admin permission.',
              });
              return;
            }
          }
        }
        folder = `bahrain_malayali/chat_images/${user.uid}`;
      } else if (rawScope === 'branding') {
        const isAdmin = await checkIsAdminViaFirestore(user, idToken);
        if (!isAdmin) {
          res.status(403).json({ error: 'Admin access required for branding upload.' });
          return;
        }
        folder = 'bahrain_malayali/branding';
      } else if (rawScope !== 'post') {
        res.status(400).json({ error: 'Invalid upload scope.' });
        return;
      }

      const timestamp = Math.floor(Date.now() / 1000);
      const signature = signCloudinaryParams({ folder, timestamp }, config.apiSecret);

      res.json({
        configured: true,
        cloudName: config.cloudName,
        apiKey: config.apiKey,
        timestamp,
        signature,
        folder,
      });
    }
  );

  app.post(
    '/api/cloudinary/delete-avatar',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser;
      const idToken = req.authToken;
      if (!user || !idToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const rawPublicId = typeof req.body?.publicId === 'string' ? req.body.publicId.trim() : '';
      const rawKeepPublicId =
        typeof req.body?.keepPublicId === 'string' ? req.body.keepPublicId.trim() : '';

      if (!rawPublicId && !rawKeepPublicId) {
        res.status(400).json({ error: 'publicId or keepPublicId is required.' });
        return;
      }

      const isValidPublicId = (id: string) =>
        Boolean(id && id.length <= 200 && !id.includes('..') && /^[a-zA-Z0-9_/-]+$/.test(id));

      if (rawPublicId && !isValidPublicId(rawPublicId)) {
        res.status(400).json({ error: 'Invalid publicId format.' });
        return;
      }
      if (rawKeepPublicId && !isValidPublicId(rawKeepPublicId)) {
        res.status(400).json({ error: 'Invalid keepPublicId format.' });
        return;
      }

      const avatarFolderPrefix = `bahrain_malayali/avatars/${user.uid}/`;
      if (rawKeepPublicId && !rawKeepPublicId.startsWith(avatarFolderPrefix)) {
        res.status(403).json({ error: 'Invalid keepPublicId ownership.' });
        return;
      }

      if (rawPublicId) {
        const ownsByUidPrefix = rawPublicId.startsWith(avatarFolderPrefix);
        let ownsByProfileDoc = false;
        if (!ownsByUidPrefix) {
          const savedPublicId = await getUserAvatarPublicIdFromFirestore(user.uid, idToken);
          ownsByProfileDoc = Boolean(savedPublicId && savedPublicId === rawPublicId);
        }
        if (!ownsByUidPrefix && !ownsByProfileDoc) {
          res.status(403).json({ error: 'You do not have permission to delete this image.' });
          return;
        }
      }

      const config = getCloudinaryServerConfig();
      if (!config) {
        res.status(503).json({
          deleted: false,
          reason: 'CLOUDINARY_DELETE_NOT_CONFIGURED',
        });
        return;
      }

      let deleted = false;
      let lastResult = 'none';
      if (rawPublicId && rawPublicId !== rawKeepPublicId) {
        const outcome = await destroyCloudinaryImage(rawPublicId, config);
        if (!outcome.ok) {
          res.status(502).json({ deleted: false, reason: outcome.reason || 'CLOUDINARY_DESTROY_FAILED' });
          return;
        }
        deleted = outcome.deleted;
        lastResult = outcome.result;
      }

      // Also prune any leftover older avatar images in the user's Cloudinary avatar folder
      let prunedCount = 0;
      if (rawKeepPublicId) {
        try {
          const authHeader = `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}`;
          const listUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
            config.cloudName
          )}/resources/image/upload?prefix=${encodeURIComponent(avatarFolderPrefix)}&max_results=50`;
          const listRes = await fetch(listUrl, { headers: { Authorization: authHeader } });
          if (listRes.ok) {
            const listData = (await listRes.json()) as {
              resources?: Array<{ public_id?: string }>;
            };
            for (const item of listData.resources || []) {
              const itemId = typeof item.public_id === 'string' ? item.public_id : '';
              if (itemId && itemId !== rawKeepPublicId && itemId !== rawPublicId) {
                const pruneRes = await destroyCloudinaryImage(itemId, config);
                if (pruneRes.deleted) {
                  prunedCount += 1;
                }
              }
            }
          }
          if (!rawPublicId) {
            deleted = true;
            lastResult = prunedCount > 0 ? 'pruned' : 'ok';
          }
        } catch {
          // Non-blocking fallback if Admin listing fails
        }
      }

      res.json({ deleted, prunedCount, result: lastResult });
    }
  );

  app.post(
    '/api/cloudinary/delete-chat-image',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser;
      const idToken = req.authToken;
      if (!user || !idToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const rawPublicId = req.body?.publicId;
      const rawMessagePath = typeof req.body?.messagePath === 'string' ? req.body.messagePath.trim() : '';
      if (typeof rawPublicId !== 'string') {
        res.status(400).json({ error: 'publicId is required.' });
        return;
      }

      const publicId = rawPublicId.trim();
      if (
        !publicId ||
        publicId.length > 200 ||
        publicId.includes('..') ||
        !/^[a-zA-Z0-9_/-]+$/.test(publicId) ||
        !publicId.startsWith('bahrain_malayali/chat_images/')
      ) {
        res.status(400).json({ error: 'Invalid chat image publicId.' });
        return;
      }

      const ownsByUidPrefix = publicId.startsWith(`bahrain_malayali/chat_images/${user.uid}/`);
      let allowed = ownsByUidPrefix;
      if (!allowed) {
        allowed = await checkIsAdminViaFirestore(user, idToken);
      }
      if (!allowed && rawMessagePath) {
        allowed = await verifyExpiredChatMessageInFirestore(rawMessagePath, publicId, idToken);
      }

      if (!allowed) {
        res.status(403).json({ error: 'You do not have permission to delete this chat image.' });
        return;
      }

      const config = getCloudinaryServerConfig();
      if (!config) {
        res.status(503).json({
          deleted: false,
          reason: 'CLOUDINARY_DELETE_NOT_CONFIGURED',
        });
        return;
      }

      const outcome = await destroyCloudinaryImage(publicId, config);
      if (!outcome.ok) {
        res.status(502).json({ deleted: false, reason: outcome.reason || 'CLOUDINARY_DESTROY_FAILED' });
        return;
      }
      res.json({ deleted: outcome.deleted, result: outcome.result });
    }
  );

  app.post(
    '/api/vast/fetch',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrl || rawUrl.length > 2000) {
        res.status(400).json({ ok: false, error: 'Valid VAST URL is required.' });
        return;
      }

      let safeUrl: URL;
      try {
        safeUrl = await assertSafePublicVastUrl(rawUrl);
      } catch {
        res.status(400).json({ ok: false, error: 'Disallowed or invalid VAST URL.' });
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      try {
        const userAgent =
          typeof req.headers['user-agent'] === 'string' && req.headers['user-agent']
            ? req.headers['user-agent']
            : 'Mozilla/5.0 (compatible; KeralamApp/1.0)';
        const acceptLang =
          typeof req.headers['accept-language'] === 'string' && req.headers['accept-language']
            ? req.headers['accept-language']
            : 'en-US,en;q=0.9';

        const upstream = await fetch(safeUrl.toString(), {
          method: 'GET',
          headers: {
            Accept: 'application/xml, text/xml, application/vast+xml, */*;q=0.8',
            'User-Agent': userAgent,
            'Accept-Language': acceptLang,
          },
          redirect: 'follow',
          signal: controller.signal,
        });

        const xml = await upstream.text();
        if (xml.length > 1_000_000) {
          res.status(502).json({ ok: false, error: 'VAST response too large.' });
          return;
        }

        res.json({
          ok: upstream.ok,
          status: upstream.status,
          xml,
          finalUrl: upstream.url || safeUrl.toString(),
        });
      } catch {
        res.status(502).json({ ok: false, error: 'Unable to fetch VAST ad tag.' });
      } finally {
        clearTimeout(timeoutId);
      }
    }
  );

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
    setTimeout(() => {
      void cleanupExpiredCloudinaryChatImages();
    }, 15_000).unref();
    setInterval(() => {
      void cleanupExpiredCloudinaryChatImages();
    }, 60 * 60 * 1000).unref();
  });
}

void startServer();
