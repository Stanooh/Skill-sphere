import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/network';
import { isValidImageUrl, validateWorkshopCoverFile } from '@/lib/workshopCover';
import type { Workshop, WorkshopStatus } from '@/types';

const WORKSHOP_COVER_BUCKET = 'workshop-covers';
const WORKSHOP_COVER_PATH_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export type WorkshopCoverSelection =
  | { method: 'url'; url: string }
  | { method: 'upload'; source: { type: 'new'; file: File } | { type: 'existing'; url: string } }
  | { method: 'none' };

export type WorkshopInput = Omit<Workshop, 'id' | 'mentorId' | 'registeredLearnerIds' | 'registeredCount' | 'status' | 'coverImage'> & {
  cover: WorkshopCoverSelection;
};

const workshopFields = 'id,mentor_id,skill_id,title,description,date,start_time,end_time,duration_minutes,capacity,status,cover_image,format,registered_count,location,learning_objectives,prerequisites,skills(name)';

type DbWorkshop = {
  id: string;
  mentor_id: string;
  skill_id: string | null;
  title: string;
  description: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number;
  capacity: number;
  status: WorkshopStatus;
  cover_image: string | null;
  format: string | null;
  registered_count: number;
  location: string | null;
  learning_objectives: string[];
  prerequisites: string | null;
  skills?: { name: string } | { name: string }[] | null;
};

type DbWorkshopRegistration = {
  workshop_id: string;
  created_at: string;
  completed_at: string | null;
};

type MentorMeta = {
  name: string;
  avatar?: string;
  title?: string;
};

export function getWorkshopCoverObjectPath(coverImage: string | null | undefined, mentorId?: string): string | null {
  if (!coverImage) return null;

  const bucket = createClient().storage.from(WORKSHOP_COVER_BUCKET);
  const marker = 'workshop-cover-url-marker';
  const markerUrl = bucket.getPublicUrl(marker).data.publicUrl;
  const prefix = markerUrl.endsWith(marker) ? markerUrl.slice(0, -marker.length) : '';
  if (!prefix) return null;

  const normalizedUrl = coverImage.split(/[?#]/, 1)[0];
  if (!normalizedUrl.startsWith(prefix)) return null;

  let path: string;
  try {
    path = decodeURIComponent(normalizedUrl.slice(prefix.length));
  } catch {
    return null;
  }
  if (!WORKSHOP_COVER_PATH_PATTERN.test(path)) return null;
  if (mentorId && path.split('/')[0] !== mentorId) return null;
  return path;
}

export function getWorkshopCoverUrl(path: string): string {
  return createClient().storage.from(WORKSHOP_COVER_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadMentorWorkshopCover(mentorId: string, file: File): Promise<string> {
  const validationError = validateWorkshopCoverFile(file);
  if (validationError) throw new Error(validationError);

  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(getErrorMessage(authError, 'Could not verify your account before uploading.'));
  if (!authData.user || authData.user.id !== mentorId) {
    throw new Error('You are not authorized to upload a cover image for this mentor.');
  }

  const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
  const path = `${mentorId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage
    .from(WORKSHOP_COVER_BUCKET)
    .upload(path, file, {
      cacheControl: '31536000',
      contentType: file.type,
      upsert: false,
    });

  if (error) throw new Error(getErrorMessage(error, 'Could not upload the workshop cover image.'));
  return getWorkshopCoverUrl(path);
}

export async function removeUnreferencedMentorWorkshopCover(mentorId: string, coverImage: string): Promise<void> {
  const path = getWorkshopCoverObjectPath(coverImage, mentorId);
  if (!path) return;

  const { error } = await createClient().storage.from(WORKSHOP_COVER_BUCKET).remove([path]);
  if (error) {
    console.error('Could not remove the unreferenced workshop cover image.', error);
  }
}

function mapWorkshop(
  row: DbWorkshop,
  mentorMap?: Map<string, MentorMeta>,
  registeredLearnerId?: string,
  meetingLink?: string,
  registration?: DbWorkshopRegistration
): Workshop {
  const mentor = mentorMap?.get(row.mentor_id);
  return {
    id: row.id,
    mentorId: row.mentor_id,
    mentorName: mentor?.name,
    mentorAvatar: mentor?.avatar,
    mentorTitle: mentor?.title,
    skillId: row.skill_id ?? '',
    title: row.title,
    description: row.description,
    date: row.date,
    startTime: row.start_time ?? undefined,
    endTime: row.end_time ?? undefined,
    durationMinutes: row.duration_minutes,
    capacity: row.capacity,
    registeredLearnerIds: registeredLearnerId ? [registeredLearnerId] : [],
    registeredCount: row.registered_count,
    registeredAt: registration?.created_at,
    registrationCompletedAt: registration?.completed_at ?? undefined,
    skillName: Array.isArray(row.skills) ? row.skills[0]?.name : row.skills?.name,
    location: row.location ?? undefined,
    learningObjectives: row.learning_objectives,
    prerequisites: row.prerequisites ?? undefined,
    status: row.status,
    coverImage: row.cover_image ?? undefined,
    format: row.format === 'in_person' ? 'in_person' : 'online',
    meetingLink,
  };
}

async function enrichWorkshops(rows: DbWorkshop[], learnerId?: string, includeJoinLinks = Boolean(learnerId)): Promise<Workshop[]> {
  if (rows.length === 0) return [];
  const mentorIds = Array.from(new Set(rows.map((r) => r.mentor_id)));
  const supabase = createClient();

  const workshopIds = rows.map((row) => row.id);
  const [{ data: profiles, error: identityError }, { data: mentorProfiles, error: mentorError }, registrations, links] = await Promise.all([
    supabase.from('profiles').select('id, full_name, avatar_url').in('id', mentorIds),
    supabase.from('mentor_profiles').select('user_id, professional_title, avatar_url').in('user_id', mentorIds),
    learnerId ? supabase.from('workshop_registrations').select('workshop_id,created_at,completed_at').eq('learner_id', learnerId)
      .in('workshop_id', workshopIds) : Promise.resolve({ data: [], error: null }),
    includeJoinLinks ? supabase.rpc('workshop_join_links', { p_workshop_ids: workshopIds }) : Promise.resolve({ data: [], error: null }),
  ]);
  const error = identityError ?? mentorError ?? registrations.error ?? links.error;
  if (error) throw new Error(getErrorMessage(error, 'Could not load the workshop details.'));
  const registrationByWorkshop = new Map(
    ((registrations.data ?? []) as DbWorkshopRegistration[]).map((registration) => [registration.workshop_id, registration])
  );
  const joinLinks = new Map<string, string>((links.data ?? []).map((link: { workshop_id: string; meeting_link: string }) => [link.workshop_id, link.meeting_link]));

  const titleById = new Map<string, { title?: string; avatar?: string }>();
  for (const mp of (mentorProfiles ?? []) as Array<{ user_id: string; professional_title: string | null; avatar_url: string | null }>) {
    titleById.set(mp.user_id, {
      title: mp.professional_title || undefined,
      avatar: mp.avatar_url || undefined,
    });
  }

  const mentorMap = new Map<string, MentorMeta>();
  for (const p of (profiles ?? []) as Array<{ id: string; full_name: string | null; avatar_url: string | null }>) {
    const mp = titleById.get(p.id);
    mentorMap.set(p.id, {
      name: p.full_name || 'SkillSphere Mentor',
      avatar: mp?.avatar || p.avatar_url || undefined,
      title: mp?.title,
    });
  }

  return rows.map((row) => {
    const registration = registrationByWorkshop.get(row.id);
    return mapWorkshop(
      row,
      mentorMap,
      registration ? learnerId : undefined,
      joinLinks.get(row.id),
      registration
    );
  });
}

export async function getMentorWorkshops(mentorId: string): Promise<Workshop[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('workshops')
    .select(workshopFields)
    .eq('mentor_id', mentorId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(getErrorMessage(error, 'Could not load your workshops.'));
  }
  return enrichWorkshops(data, undefined, true);
}

export async function getLearnerWorkshops(learnerId?: string): Promise<Workshop[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('workshops')
    .select(workshopFields)
    .in('status', ['published', 'completed'])
    .order('date', { ascending: true });

  if (error) {
    throw new Error(getErrorMessage(error, 'Could not load available workshops.'));
  }
  return enrichWorkshops(data, learnerId);
}

export async function getAllWorkshops(): Promise<Workshop[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('workshops')
    .select(workshopFields)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(getErrorMessage(error, 'Could not load workshops.'));
  }
  return enrichWorkshops(data);
}

export async function getWorkshopById(workshopId: string, learnerId?: string): Promise<Workshop | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('workshops')
    .select(workshopFields)
    .eq('id', workshopId)
    .maybeSingle();

  if (error) throw new Error(getErrorMessage(error, 'Could not load the workshop.'));
  if (!data) {
    return null;
  }
  const enriched = await enrichWorkshops([data], learnerId);
  return enriched[0] ?? null;
}

export async function saveMentorWorkshop(
  mentorId: string,
  input: WorkshopInput,
  workshopId?: string,
  publish = false,
  onCoverUpload?: () => void
): Promise<Workshop> {
  const supabase = createClient();

  let previousCoverImage: string | null = null;
  if (workshopId) {
    const { data: existingWorkshop, error: existingError } = await supabase
      .from('workshops')
      .select('cover_image')
      .eq('id', workshopId)
      .eq('mentor_id', mentorId)
      .single();
    if (existingError || !existingWorkshop) {
      throw new Error(getErrorMessage(existingError, 'Could not load the workshop before saving.'));
    }
    previousCoverImage = existingWorkshop.cover_image;
  }

  let coverImage: string | null = null;
  let newlyUploadedCover: string | null = null;
  if (input.cover.method === 'url') {
    const url = input.cover.url.trim();
    if (!isValidImageUrl(url)) {
      throw new Error('Enter a valid HTTP(S) image URL or a site-local image path.');
    }
    coverImage = url;
  } else if (input.cover.method === 'upload') {
    if (input.cover.source.type === 'new') {
      onCoverUpload?.();
      coverImage = await uploadMentorWorkshopCover(mentorId, input.cover.source.file);
      newlyUploadedCover = coverImage;
    } else {
      const path = getWorkshopCoverObjectPath(input.cover.source.url, mentorId);
      if (!path) throw new Error('Choose a valid cover image uploaded to your account.');
      coverImage = input.cover.source.url;
    }
  }

  if (publish && !coverImage) {
    throw new Error('Choose and preview a cover image before publishing this workshop.');
  }

  const payload = {
    title: input.title,
    description: input.description,
    skill_id: input.skillId || null,
    date: input.date.includes('T') ? input.date.split('T')[0] : input.date,
    start_time: input.startTime || null,
    end_time: input.endTime || null,
    duration_minutes: input.durationMinutes || 60,
    capacity: input.capacity,
    cover_image: coverImage,
    format: input.format || 'online',
    meeting_link: input.meetingLink || null,
    location: input.location || null,
    learning_objectives: input.learningObjectives ?? [],
    prerequisites: input.prerequisites || null,
    updated_at: new Date().toISOString(),
  };

  try {
    if (workshopId) {
      const { data, error } = await supabase
        .from('workshops')
        .update(publish ? { ...payload, status: 'published' } : payload)
        .eq('id', workshopId)
        .eq('mentor_id', mentorId)
        .select(workshopFields)
        .single();

      if (error?.code === '23514' && error.message.includes('workshops_registered_capacity')) {
        throw new Error('Capacity must cover all existing registrations. Increase the capacity and save again.');
      }
      if (error || !data) {
        throw new Error(getErrorMessage(error, 'Could not update the workshop.'));
      }
      if (previousCoverImage && previousCoverImage !== coverImage) {
        await removeUnreferencedMentorWorkshopCover(mentorId, previousCoverImage);
      }
      return mapWorkshop(data, undefined, undefined, input.meetingLink);
    }

    const { data, error } = await supabase
      .from('workshops')
      .insert({
        mentor_id: mentorId,
        ...payload,
        status: publish ? 'published' : 'draft',
      })
      .select(workshopFields)
      .single();

    if (error || !data) {
      throw new Error(getErrorMessage(error, 'Could not create the workshop. Only approved mentors can create workshops.'));
    }
    return mapWorkshop(data, undefined, undefined, input.meetingLink);
  } catch (error) {
    if (newlyUploadedCover) {
      await removeUnreferencedMentorWorkshopCover(mentorId, newlyUploadedCover);
    }
    throw error;
  }
}

export async function setMentorWorkshopStatus(
  mentorId: string,
  workshopId: string,
  status: Extract<WorkshopStatus, 'draft' | 'published' | 'cancelled'>
): Promise<Workshop> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('workshops')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', workshopId)
    .eq('mentor_id', mentorId)
    .select(workshopFields)
    .single();

  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not update the workshop status.'));
  }
  const [workshop] = await enrichWorkshops([data], undefined, true);
  return workshop;
}

export async function removeMentorWorkshop(mentorId: string, workshopId: string): Promise<void> {
  const supabase = createClient();
  const { data: workshop, error: readError } = await supabase
    .from('workshops')
    .select('cover_image')
    .eq('id', workshopId)
    .eq('mentor_id', mentorId)
    .single();

  if (readError || !workshop) {
    throw new Error(getErrorMessage(readError, 'Could not load the workshop before deleting it.'));
  }

  const { error } = await supabase
    .from('workshops')
    .delete()
    .eq('id', workshopId)
    .eq('mentor_id', mentorId)
    .select('id')
    .single();

  if (error) {
    throw new Error(getErrorMessage(error, 'Could not delete the workshop.'));
  }
  if (workshop.cover_image) {
    await removeUnreferencedMentorWorkshopCover(mentorId, workshop.cover_image);
  }
}

export async function registerLearnerForWorkshop(
  workshopId: string
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('register_for_workshop', { p_workshop_id: workshopId });
  if (error) throw new Error(getErrorMessage(error, 'Could not register for the workshop.'));
}

export async function completeLearnerWorkshopRegistration(workshopId: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('complete_workshop_registration', {
    p_workshop_id: workshopId,
  });

  if (error) throw new Error(getErrorMessage(error, 'Could not mark this workshop as complete.'));
  if (typeof data !== 'string') throw new Error('Could not confirm workshop completion. Please refresh and try again.');
  return data;
}

export async function leaveLearnerWorkshop(
  learnerId: string,
  workshopId: string
): Promise<void> {
  const supabase = createClient();
  const { error: delError } = await supabase
    .from('workshop_registrations')
    .delete()
    .eq('workshop_id', workshopId)
    .eq('learner_id', learnerId)
    .select('id')
    .single();

  if (delError) {
    throw new Error(getErrorMessage(delError, 'Could not leave this workshop.'));
  }
}
