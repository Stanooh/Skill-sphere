import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, reportNetworkError } from '@/lib/network';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface AvatarUploadResult {
  success: boolean;
  avatarUrl?: string;
  error?: string;
}

/**
 * Validates file type and size.
 */
export function validateAvatarFile(file: File): { isValid: boolean; error?: string } {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return {
      isValid: false,
      error: 'Please upload a valid image file (JPG, PNG, or WebP).',
    };
  }

  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    return {
      isValid: false,
      error: 'File size exceeds 5 MB. Please choose a smaller image.',
    };
  }

  return { isValid: true };
}

/**
 * Converts a File into a temporary object URL for immediate browser preview.
 */
export function createAvatarPreview(file: File): string {
  return URL.createObjectURL(file);
}

async function saveAvatarUrl(supabase: ReturnType<typeof createClient>, userId: string, avatarUrl: string | null) {
  const fallback = 'Could not update your profile picture. Please try again.';
  const { error: authError } = await supabase.auth.updateUser({ data: { avatar_url: avatarUrl ?? '' } });
  if (authError) throw new Error(getErrorMessage(authError, fallback));
  const { error } = await supabase.from('profiles').update({ avatar_url: avatarUrl })
    .eq('id', userId).select('id').single();
  if (error) throw new Error(getErrorMessage(error, fallback));
}

/**
 * Uploads user profile picture to Supabase Storage in bucket `avatars`.
 * Each replacement uses a separate object in the user's folder.
 * Stores the avatar URL in Supabase Auth user metadata and returns the public URL.
 */
export async function uploadUserAvatar(userId: string, file: File): Promise<AvatarUploadResult> {
  const validation = validateAvatarFile(file);
  if (!validation.isValid) {
    return { success: false, error: validation.error };
  }

  try {
    const supabase = createClient();
    const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
    const filePath = `${userId}/profile_${crypto.randomUUID()}.${ext}`;

    const bucket = supabase.storage.from('avatars');
    const { data: profile, error: lookupError } = await supabase.from('profiles').select('avatar_url')
      .eq('id', userId).single();
    if (lookupError) throw new Error(getErrorMessage(lookupError, 'Could not check your current profile picture.'));

    // Upload new image
    const { error: uploadError } = await bucket.upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type,
    });

    if (uploadError) {
      return { success: false, error: getErrorMessage(uploadError, 'Could not upload your profile picture.') };
    }

    // Get public URL from avatars bucket
    const { data: urlData } = bucket.getPublicUrl(filePath);
    const avatarUrl = urlData.publicUrl;

    await saveAvatarUrl(supabase, userId, avatarUrl);
    const prefix = bucket.getPublicUrl(userId + '/profile_').data.publicUrl;
    if (typeof profile?.avatar_url === 'string' && profile.avatar_url.startsWith(prefix)) {
      const oldFilename = profile.avatar_url.slice(prefix.length);
      if (/^[\w.-]+$/.test(oldFilename)) {
        const { error: cleanupError } = await bucket.remove([userId + '/profile_' + oldFilename]);
        reportNetworkError(cleanupError);
      }
    }

    return { success: true, avatarUrl };
  } catch (err: unknown) {
    const message = getErrorMessage(err, 'Could not save your profile picture.');
    return { success: false, error: message };
  }
}

/**
 * Removes user avatar from storage and clears avatar_url on the user record.
 */
export async function removeUserAvatar(userId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();

    const bucket = supabase.storage.from('avatars');
    const { data: existingFiles, error: listError } = await bucket.list(userId);
    if (listError) throw new Error(getErrorMessage(listError, 'Could not find your profile picture to remove it.'));
    await saveAvatarUrl(supabase, userId, null);
    if (existingFiles?.length) {
      const { error } = await bucket.remove(existingFiles.map((file) => userId + '/' + file.name));
      if (error) throw new Error(getErrorMessage(error, 'Could not remove your profile picture from storage.'));
    }

    return { success: true };
  } catch (err: unknown) {
    const message = getErrorMessage(err, 'Could not remove your profile picture.');
    return { success: false, error: message };
  }
}

