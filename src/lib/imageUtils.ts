const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB
const TARGET_SIZE_PX = 220;
const MAX_DATA_URL_LENGTH = 75000;

export function getDoctorInitials(name: string): string {
  const cleaned = name
    .replace(/^(dr\.?|dentist)\s+/i, '')
    .trim();
  if (!cleaned) return 'DR';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isValidDoctorPhotoUrl(value: string): boolean {
  if (!value) return true;
  if (value.length > 80000) return false;
  return (
    value.startsWith('https://') ||
    /^data:image\/(jpeg|jpg|png|webp);base64,.+/.test(value)
  );
}

/**
 * Resizes and center-crops an uploaded image into a compact square avatar
 * (220×220 WebP/JPEG data URL under 75 KB) so it saves reliably without external storage setup.
 */
export async function compressDoctorAvatar(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP image.');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Image is too large. Please choose a file under 10 MB.');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read this image file.'));
      el.src = bitmapUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Invalid image dimensions.');
    }

    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    const sy = (height - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE_PX;
    canvas.height = TARGET_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image resizing.');
    }

    // Fill soft neutral background so transparent PNGs look crisp
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);

    const qualities = [0.82, 0.7, 0.56, 0.42];
    const mimeCandidates: Array<'image/webp' | 'image/jpeg'> = ['image/webp', 'image/jpeg'];

    for (const mime of mimeCandidates) {
      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (
          dataUrl.startsWith(`data:${mime};base64,`) &&
          dataUrl.length <= MAX_DATA_URL_LENGTH
        ) {
          return dataUrl;
        }
      }
    }

    throw new Error('Could not compress image small enough. Please try another photo.');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
