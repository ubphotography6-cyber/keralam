import { DEFAULT_SITE_LOGO, DEFAULT_SITE_NAME } from '../constants/keralaDistricts';
import type { BrandingSettings } from '../types';

let latestSyncToken = 0;
let activeManifestBlobUrl: string | null = null;

function resolveAbsoluteUrl(rawUrl: string): string {
  if (typeof window === 'undefined') return rawUrl;
  try {
    return new URL(rawUrl, window.location.origin).href;
  } catch {
    return rawUrl;
  }
}

function loadCorsImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for PWA icon'));
    img.src = src;
  });
}

function renderSquarePng(
  img: HTMLImageElement,
  size: number,
  paddingRatio = 0,
  bgColor?: string,
  clipCircle = false
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.save();
  if (clipCircle) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  }

  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, size, size);
  }

  const pad = Math.round(size * paddingRatio);
  const targetSize = size - pad * 2;
  const srcW = img.naturalWidth || img.width || size;
  const srcH = img.naturalHeight || img.height || size;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, (srcW - side) / 2);
  const sy = Math.max(0, (srcH - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, pad, pad, targetSize, targetSize);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

function setLinkHref(rel: string, href: string, type?: string) {
  let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    if (type) el.type = type;
    document.head.appendChild(el);
  }
  el.href = href;
}

export async function syncPwaBrandingAssets(branding: BrandingSettings): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const syncToken = ++latestSyncToken;

  const siteName = (branding.siteName || DEFAULT_SITE_NAME).trim() || DEFAULT_SITE_NAME;
  const shortName = siteName.slice(0, 12);
  const rawLogoUrl = (branding.logoUrl || DEFAULT_SITE_LOGO).trim() || DEFAULT_SITE_LOGO;
  const absoluteLogoUrl = resolveAbsoluteUrl(rawLogoUrl);

  document.title = siteName;
  const appleTitleMeta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appleTitleMeta) {
    appleTitleMeta.content = shortName;
  }
  const ogTitleMeta = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  if (ogTitleMeta) {
    ogTitleMeta.content = siteName;
  }

  const isDefaultBranding =
    siteName === DEFAULT_SITE_NAME &&
    (rawLogoUrl === DEFAULT_SITE_LOGO || rawLogoUrl === '/favicon.png');

  if (isDefaultBranding) {
    setLinkHref('icon', '/favicon.png', 'image/png');
    setLinkHref('apple-touch-icon', '/apple-touch-icon.png');
    if (activeManifestBlobUrl) {
      setLinkHref('manifest', '/manifest.webmanifest', 'application/manifest+json');
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }
    return;
  }

  let icon192 = absoluteLogoUrl;
  let icon512 = absoluteLogoUrl;
  let maskable512 = absoluteLogoUrl;
  let apple180 = absoluteLogoUrl;

  try {
    const img = await loadCorsImage(absoluteLogoUrl);
    if (syncToken !== latestSyncToken) return;
    apple180 = renderSquarePng(img, 180, 0.04, '#085541', false);
    icon192 = renderSquarePng(img, 192, 0, undefined, true);
    icon512 = renderSquarePng(img, 512, 0, undefined, true);
    maskable512 = renderSquarePng(img, 512, 0.1, '#085541', false);
  } catch {
    // Fallback to direct logo URL when cross-origin image cannot be read on canvas
  }

  if (syncToken !== latestSyncToken) return;

  setLinkHref('icon', icon192, 'image/png');
  setLinkHref('apple-touch-icon', apple180);

  const origin = window.location.origin;
  const dynamicManifest = {
    id: `${origin}/`,
    name: siteName,
    short_name: shortName,
    description: 'Community platform for Kerala.',
    theme_color: '#085541',
    background_color: '#FAF8F2',
    display: 'standalone',
    start_url: `${origin}/`,
    scope: `${origin}/`,
    icons: [
      {
        src: icon192,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: icon512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: maskable512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };

  try {
    const nextBlob = new Blob([JSON.stringify(dynamicManifest)], {
      type: 'application/manifest+json',
    });
    const nextBlobUrl = URL.createObjectURL(nextBlob);
    const prevBlobUrl = activeManifestBlobUrl;
    activeManifestBlobUrl = nextBlobUrl;
    setLinkHref('manifest', nextBlobUrl, 'application/manifest+json');
    if (prevBlobUrl) {
      URL.revokeObjectURL(prevBlobUrl);
    }
  } catch {
    // Ignore blob manifest creation errors
  }
}
