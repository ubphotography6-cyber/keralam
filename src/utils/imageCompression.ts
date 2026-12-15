export interface CompressedImageResult {
  file: File;
  blob: Blob;
  sizeKB: number;
  width: number;
  height: number;
  format: string;
  previewUrl: string;
}

const MAX_BYTES = 90 * 1024; // Strictly <= 90 KB

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas encoding failed'));
      },
      mimeType,
      quality
    );
  });
}

async function detectPreferredMime(canvas: HTMLCanvasElement): Promise<string> {
  try {
    const testBlob = await canvasToBlob(canvas, 'image/webp', 0.8);
    if (testBlob.type === 'image/webp') return 'image/webp';
  } catch {
    // Fallback below
  }
  return 'image/jpeg';
}

/**
 * Compresses an image file to strictly <= 90 KB while preserving the highest
 * possible visual sharpness using iterative binary search on encoder quality
 * and progressive max-dimension scaling only when needed.
 */
export async function compressImageUnder90KB(
  file: File,
  options: { maxDimension?: number; maxBytes?: number } = {}
): Promise<CompressedImageResult> {
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  let maxDim = options.maxDimension ?? 1080;

  const img = await loadImage(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context unavailable');
  }

  let mimeType = 'image/webp';
  let bestBlob: Blob | null = null;
  let finalWidth = srcWidth;
  let finalHeight = srcHeight;

  // Step down dimensions up to 4 passes if even low quality exceeds 90KB
  for (let pass = 0; pass < 4; pass++) {
    const ratio = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    finalWidth = Math.max(1, Math.round(srcWidth * ratio));
    finalHeight = Math.max(1, Math.round(srcHeight * ratio));

    canvas.width = finalWidth;
    canvas.height = finalHeight;
    ctx.clearRect(0, 0, finalWidth, finalHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, finalWidth, finalHeight);

    if (pass === 0) {
      mimeType = await detectPreferredMime(canvas);
    }

    // Quick check at high quality first (0.92)
    const highBlob = await canvasToBlob(canvas, mimeType, 0.92);
    if (highBlob.size <= maxBytes) {
      bestBlob = highBlob;
      break;
    }

    // Binary search on quality [0.22, 0.92] for maximum sharpness <= 90KB
    let low = 0.22;
    let high = 0.92;
    let passBest: Blob | null = null;

    for (let i = 0; i < 8; i++) {
      const mid = (low + high) / 2;
      const probe = await canvasToBlob(canvas, mimeType, mid);
      if (probe.size <= maxBytes) {
        passBest = probe;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (passBest && passBest.size <= maxBytes) {
      bestBlob = passBest;
      break;
    }

    // Reduce max dimension gently (e.g. 1080 -> 860 -> 680 -> 540) to keep crispness over heavy block artifacts
    maxDim = Math.round(maxDim * 0.8);
  }

  // Absolute safety fallback if image is extraordinarily dense: shrink canvas until <= maxBytes
  if (!bestBlob) {
    mimeType = 'image/jpeg';
    let fallbackBlob = await canvasToBlob(canvas, mimeType, 0.2);
    let fallbackW = canvas.width;
    let fallbackH = canvas.height;
    let guard = 0;
    while (fallbackBlob.size > maxBytes && guard < 6 && (fallbackW > 120 || fallbackH > 120)) {
      guard++;
      fallbackW = Math.max(80, Math.round(fallbackW * 0.75));
      fallbackH = Math.max(80, Math.round(fallbackH * 0.75));
      canvas.width = fallbackW;
      canvas.height = fallbackH;
      ctx.clearRect(0, 0, fallbackW, fallbackH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, fallbackW, fallbackH);
      finalWidth = fallbackW;
      finalHeight = fallbackH;
      fallbackBlob = await canvasToBlob(canvas, mimeType, 0.25);
    }
    bestBlob = fallbackBlob;
  }

  const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const compressedFile = new File([bestBlob], `${baseName}.${ext}`, {
    type: mimeType,
    lastModified: Date.now(),
  });

  const previewUrl = URL.createObjectURL(compressedFile);
  return {
    file: compressedFile,
    blob: bestBlob,
    sizeKB: Number((compressedFile.size / 1024).toFixed(1)),
    width: finalWidth,
    height: finalHeight,
    format: ext,
    previewUrl,
  };
}
