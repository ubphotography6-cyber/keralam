export interface ParsedVastMediaFile {
  url: string;
  type: string;
  width: number;
  height: number;
  bitrate: number;
}

export interface VastTrackingMap {
  start: string[];
  firstQuartile: string[];
  midpoint: string[];
  thirdQuartile: string[];
  complete: string[];
  creativeView: string[];
  mute: string[];
  unmute: string[];
}

export interface ResolvedVastAd {
  mediaUrl: string;
  mediaType: string;
  durationSeconds: number;
  impressions: string[];
  errorUrls: string[];
  clickThrough: string | null;
  clickTracking: string[];
  tracking: VastTrackingMap;
}

export type VastFailureReason = 'no_fill' | 'cors_or_network' | 'unsupported_media' | 'invalid_xml';

export type ResolveVastResult =
  | { ok: true; ad: ResolvedVastAd }
  | { ok: false; reason: VastFailureReason; message: string };

const MAX_WRAPPER_DEPTH = 4;

function cleanText(node: Element | null | undefined): string {
  return (node?.textContent || '').trim();
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\/.+/i.test(url.trim());
}

function dedupeHttpUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (!trimmed || !isHttpUrl(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function parseVastDuration(rawDuration: string): number {
  const trimmed = rawDuration.trim();
  if (!trimmed) return 0;
  const parts = trimmed.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) {
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (parts.length === 2) {
    return Math.round(parts[0] * 60 + parts[1]);
  }
  if (parts.length === 1) {
    return Math.round(parts[0]);
  }
  return 0;
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const result: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all.item(i);
    if (el && el.localName.toLowerCase() === target) {
      result.push(el);
    }
  }
  return result;
}

function isPlayableMediaType(type: string, url: string): boolean {
  const lowerType = type.toLowerCase();
  const lowerUrl = url.toLowerCase().split('?')[0];
  if (
    lowerType.includes('javascript') ||
    lowerType.includes('ecmascript') ||
    lowerType.includes('flash') ||
    lowerType.includes('vpaid')
  ) {
    return false;
  }
  if (
    lowerType === 'video/mp4' ||
    lowerType === 'video/webm' ||
    lowerType === 'video/ogg' ||
    lowerType === 'application/x-mpegurl' ||
    lowerType === 'application/vnd.apple.mpegurl'
  ) {
    return true;
  }
  if (lowerType.startsWith('video/')) {
    return true;
  }
  return (
    lowerUrl.endsWith('.mp4') ||
    lowerUrl.endsWith('.webm') ||
    lowerUrl.endsWith('.mov') ||
    lowerUrl.endsWith('.m4v') ||
    lowerUrl.endsWith('.ogg')
  );
}

function scoreMediaFile(file: ParsedVastMediaFile): number {
  const lowerType = file.type.toLowerCase();
  const lowerUrl = file.url.toLowerCase().split('?')[0];
  let score = 0;

  if (lowerType === 'video/mp4' || lowerUrl.endsWith('.mp4')) score += 100;
  else if (lowerType === 'video/webm' || lowerUrl.endsWith('.webm')) score += 80;
  else if (lowerType.startsWith('video/')) score += 50;

  // Prefer crisp, quick-loading SD/HD streams (around 480p-720p)
  if (file.height >= 360 && file.height <= 720) score += 25;
  else if (file.height > 720 && file.height <= 1080) score += 15;
  else if (file.height > 0) score += 5;

  if (file.bitrate > 0 && file.bitrate <= 2500) score += 10;
  return score;
}

function createEmptyTracking(): VastTrackingMap {
  return {
    start: [],
    firstQuartile: [],
    midpoint: [],
    thirdQuartile: [],
    complete: [],
    creativeView: [],
    mute: [],
    unmute: [],
  };
}

function collectContainerMetadata(
  container: Element,
  acc: {
    impressions: string[];
    errorUrls: string[];
    clickTracking: string[];
    tracking: VastTrackingMap;
    clickThrough: string | null;
  }
) {
  getElementsByLocalName(container, 'Impression').forEach((el) => {
    const val = cleanText(el);
    if (isHttpUrl(val)) acc.impressions.push(val);
  });

  getElementsByLocalName(container, 'Error').forEach((el) => {
    const val = cleanText(el);
    if (isHttpUrl(val)) acc.errorUrls.push(val);
  });

  getElementsByLocalName(container, 'Tracking').forEach((el) => {
    const evt = (el.getAttribute('event') || '').trim();
    const val = cleanText(el);
    if (!isHttpUrl(val)) return;
    if (evt === 'start') acc.tracking.start.push(val);
    else if (evt === 'firstQuartile') acc.tracking.firstQuartile.push(val);
    else if (evt === 'midpoint') acc.tracking.midpoint.push(val);
    else if (evt === 'thirdQuartile') acc.tracking.thirdQuartile.push(val);
    else if (evt === 'complete') acc.tracking.complete.push(val);
    else if (evt === 'creativeView') acc.tracking.creativeView.push(val);
    else if (evt === 'mute') acc.tracking.mute.push(val);
    else if (evt === 'unmute') acc.tracking.unmute.push(val);
  });

  getElementsByLocalName(container, 'ClickTracking').forEach((el) => {
    const val = cleanText(el);
    if (isHttpUrl(val)) acc.clickTracking.push(val);
  });

  if (!acc.clickThrough) {
    const ct = getElementsByLocalName(container, 'ClickThrough')[0];
    const ctVal = cleanText(ct);
    if (isHttpUrl(ctVal)) {
      acc.clickThrough = ctVal;
    }
  }
}

async function fetchVastXmlText(
  url: string,
  getIdToken: () => Promise<string | null>
): Promise<{ ok: true; xml: string } | { ok: false; error: string }> {
  // 1. Try direct browser fetch first (works when CORS is enabled and sends user browser context)
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      headers: {
        Accept: 'application/xml, text/xml, application/vast+xml, */*;q=0.8',
      },
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);
    if (res.ok) {
      const text = await res.text();
      if (text && text.trim()) {
        return { ok: true, xml: text };
      }
    }
  } catch {
    // Expected when VAST server disallows browser CORS — fall through to authenticated server proxy
  }

  // 2. Fallback to authenticated backend VAST proxy to bypass browser CORS restrictions safely
  try {
    const token = await getIdToken();
    const res = await fetch('/api/vast/fetch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      xml?: string;
      error?: string;
    } | null;

    if (data && typeof data.xml === 'string' && data.xml.trim()) {
      return { ok: true, xml: data.xml };
    }
    return {
      ok: false,
      error: data?.error || 'Could not retrieve VAST XML.',
    };
  } catch {
    return { ok: false, error: 'Network error while requesting VAST ad.' };
  }
}

export async function resolveVastAd(
  tagUrl: string,
  getIdToken: () => Promise<string | null>
): Promise<ResolveVastResult> {
  const acc = {
    impressions: [] as string[],
    errorUrls: [] as string[],
    clickTracking: [] as string[],
    tracking: createEmptyTracking(),
    clickThrough: null as string | null,
  };

  let currentUrl = tagUrl.trim();
  const visited = new Set<string>();

  for (let hop = 0; hop <= MAX_WRAPPER_DEPTH; hop += 1) {
    if (!currentUrl || !isHttpUrl(currentUrl) || visited.has(currentUrl)) {
      return {
        ok: false,
        reason: 'no_fill',
        message: 'No valid video ad was returned.',
      };
    }
    visited.add(currentUrl);

    const fetched = await fetchVastXmlText(currentUrl, getIdToken);
    if (!fetched.ok) {
      return {
        ok: false,
        reason: 'cors_or_network',
        message: fetched.error,
      };
    }

    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(fetched.xml, 'text/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      return {
        ok: false,
        reason: 'invalid_xml',
        message: 'Ad response could not be parsed as valid VAST XML.',
      };
    }

    // Collect top-level VAST Error nodes if present
    getElementsByLocalName(xmlDoc, 'Error').forEach((el) => {
      const val = cleanText(el);
      if (isHttpUrl(val)) acc.errorUrls.push(val);
    });

    const ads = getElementsByLocalName(xmlDoc, 'Ad');
    if (ads.length === 0) {
      return {
        ok: false,
        reason: 'no_fill',
        message: 'No video ad is available right now (empty VAST response).',
      };
    }

    const primaryAd = ads[0];
    const inlineEl = getElementsByLocalName(primaryAd, 'InLine')[0];
    if (inlineEl) {
      collectContainerMetadata(inlineEl, acc);

      const durationEl = getElementsByLocalName(inlineEl, 'Duration')[0];
      const durationSeconds = parseVastDuration(cleanText(durationEl));

      const rawMediaFiles = getElementsByLocalName(inlineEl, 'MediaFile')
        .map((el) => ({
          url: cleanText(el),
          type: (el.getAttribute('type') || '').trim(),
          width: Number.parseInt(el.getAttribute('width') || '0', 10) || 0,
          height: Number.parseInt(el.getAttribute('height') || '0', 10) || 0,
          bitrate: Number.parseInt(el.getAttribute('bitrate') || '0', 10) || 0,
        }))
        .filter((mf) => isHttpUrl(mf.url) && isPlayableMediaType(mf.type, mf.url));

      if (rawMediaFiles.length === 0) {
        return {
          ok: false,
          reason: 'unsupported_media',
          message: 'The ad tag did not provide a browser-playable video file.',
        };
      }

      rawMediaFiles.sort((a, b) => scoreMediaFile(b) - scoreMediaFile(a));
      const chosen = rawMediaFiles[0];

      return {
        ok: true,
        ad: {
          mediaUrl: chosen.url,
          mediaType: chosen.type || 'video/mp4',
          durationSeconds,
          impressions: dedupeHttpUrls(acc.impressions),
          errorUrls: dedupeHttpUrls(acc.errorUrls),
          clickThrough: acc.clickThrough,
          clickTracking: dedupeHttpUrls(acc.clickTracking),
          tracking: {
            start: dedupeHttpUrls(acc.tracking.start),
            firstQuartile: dedupeHttpUrls(acc.tracking.firstQuartile),
            midpoint: dedupeHttpUrls(acc.tracking.midpoint),
            thirdQuartile: dedupeHttpUrls(acc.tracking.thirdQuartile),
            complete: dedupeHttpUrls(acc.tracking.complete),
            creativeView: dedupeHttpUrls(acc.tracking.creativeView),
            mute: dedupeHttpUrls(acc.tracking.mute),
            unmute: dedupeHttpUrls(acc.tracking.unmute),
          },
        },
      };
    }

    const wrapperEl = getElementsByLocalName(primaryAd, 'Wrapper')[0];
    if (wrapperEl) {
      collectContainerMetadata(wrapperEl, acc);
      const nextTagEl = getElementsByLocalName(wrapperEl, 'VASTAdTagURI')[0];
      const nextUrl = cleanText(nextTagEl);
      if (!isHttpUrl(nextUrl)) {
        return {
          ok: false,
          reason: 'no_fill',
          message: 'Ad wrapper did not contain a valid follow-up VAST URI.',
        };
      }
      currentUrl = nextUrl;
      continue;
    }

    return {
      ok: false,
      reason: 'no_fill',
      message: 'No playable inline ad found in VAST response.',
    };
  }

  return {
    ok: false,
    reason: 'no_fill',
    message: 'Too many VAST wrapper redirects without a playable video ad.',
  };
}

export function fireVastTrackingUrls(urls: string[]): void {
  if (!urls.length) return;
  for (const url of urls) {
    if (!isHttpUrl(url)) continue;
    try {
      void fetch(url, {
        method: 'GET',
        mode: 'no-cors',
        credentials: 'omit',
        keepalive: true,
      }).catch(() => {});
    } catch {
      try {
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.src = url;
      } catch {
        // Non-blocking pixel beacon
      }
    }
  }
}
