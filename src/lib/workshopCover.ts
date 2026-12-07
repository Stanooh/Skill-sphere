export const WORKSHOP_COVER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_WORKSHOP_COVER_SIZE_BYTES = 5 * 1024 * 1024;

export function isValidImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u0020\u007f\\]/.test(trimmed)) return false;

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }

  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:')
      && Boolean(parsed.hostname)
      && !parsed.username
      && !parsed.password;
  } catch {
    return false;
  }
}

export function validateWorkshopCoverFile(file: File): string | null {
  if (!WORKSHOP_COVER_IMAGE_TYPES.includes(file.type)) {
    return 'Choose a JPEG, PNG, or WebP image.';
  }
  if (file.size < 1 || file.size > MAX_WORKSHOP_COVER_SIZE_BYTES) {
    return 'Cover images must be 5 MB or less.';
  }
  return null;
}
