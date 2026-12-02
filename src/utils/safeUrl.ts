const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeMediaUrl(url: unknown, options: { allowDataImage?: boolean } = {}): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  if (options.allowDataImage !== false && SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed.length <= 4_000_000;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
