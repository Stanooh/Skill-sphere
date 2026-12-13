import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/network';
import type {
  CourseDeliveryMethod,
  CourseEnquiry,
  CourseEnquiryStatus,
  CoursePricingType,
  MentorCourse,
} from '@/types';

export interface MentorCourseInput {
  title: string;
  description: string;
  category: string;
  skills: string[];
  priceAmount: number;
  pricingType: CoursePricingType;
  duration: string;
  deliveryMethod: CourseDeliveryMethod;
  coverImage?: string;
}

type DbMentorCourse = {
  id: string;
  mentor_id: string;
  title: string;
  description: string;
  category: string;
  skills: string[];
  price_amount: number | string;
  currency: 'KES';
  pricing_type: CoursePricingType;
  duration: string;
  delivery_method: CourseDeliveryMethod;
  cover_image: string | null;
  is_published: boolean;
  is_available: boolean;
  created_at: string;
  updated_at: string;
};

type DbCourseEnquiry = {
  id: string;
  learner_id: string;
  mentor_id: string;
  conversation_id: string | null;
  course_id: string | null;
  course_title_snapshot: string;
  message: string | null;
  mentor_response: string | null;
  status: CourseEnquiryStatus;
  created_at: string;
  updated_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDbMentorCourse(value: unknown): value is DbMentorCourse {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.mentor_id === 'string'
    && typeof value.title === 'string'
    && typeof value.description === 'string'
    && typeof value.category === 'string'
    && Array.isArray(value.skills)
    && value.skills.every((skill: unknown) => typeof skill === 'string')
    && (typeof value.price_amount === 'number' || typeof value.price_amount === 'string')
    && Number.isFinite(Number(value.price_amount))
    && value.currency === 'KES'
    && (value.pricing_type === 'fixed' || value.pricing_type === 'hourly')
    && typeof value.duration === 'string'
    && (value.delivery_method === 'online' || value.delivery_method === 'in_person' || value.delivery_method === 'hybrid')
    && (typeof value.cover_image === 'string' || value.cover_image === null)
    && typeof value.is_published === 'boolean'
    && typeof value.is_available === 'boolean'
    && typeof value.created_at === 'string'
    && typeof value.updated_at === 'string';
}

function parseMentorCourse(value: unknown): DbMentorCourse {
  if (!isDbMentorCourse(value)) throw new Error('Could not read the course details. Refresh and try again.');
  return value;
}

function parseMentorCourses(value: unknown): DbMentorCourse[] {
  if (!Array.isArray(value)) throw new Error('Could not read the course list. Refresh and try again.');
  return value.map(parseMentorCourse);
}

function isDbCourseEnquiry(value: unknown): value is DbCourseEnquiry {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.learner_id === 'string'
    && typeof value.mentor_id === 'string'
    && (typeof value.conversation_id === 'string' || value.conversation_id === null)
    && (typeof value.course_id === 'string' || value.course_id === null)
    && typeof value.course_title_snapshot === 'string'
    && (typeof value.message === 'string' || value.message === null)
    && (typeof value.mentor_response === 'string' || value.mentor_response === null)
    && (value.status === 'new' || value.status === 'responded' || value.status === 'closed')
    && typeof value.created_at === 'string'
    && typeof value.updated_at === 'string';
}

function parseCourseEnquiry(value: unknown): DbCourseEnquiry {
  if (!isDbCourseEnquiry(value)) throw new Error('Could not read the course enquiry. Refresh and try again.');
  return value;
}

function parseCourseEnquiries(value: unknown): DbCourseEnquiry[] {
  if (!Array.isArray(value)) throw new Error('Could not read the course enquiries. Refresh and try again.');
  return value.map(parseCourseEnquiry);
}

const COURSE_FIELDS = [
  'id', 'mentor_id', 'title', 'description', 'category', 'skills', 'price_amount',
  'currency', 'pricing_type', 'duration', 'delivery_method', 'cover_image',
  'is_published', 'is_available', 'created_at', 'updated_at',
].join(',');

const ENQUIRY_FIELDS = [
  'id', 'learner_id', 'mentor_id', 'conversation_id', 'course_id', 'course_title_snapshot', 'message',
  'mentor_response', 'status', 'created_at', 'updated_at',
].join(',');

function mapCourse(row: DbMentorCourse): MentorCourse {
  return {
    id: row.id,
    mentorId: row.mentor_id,
    title: row.title,
    description: row.description,
    category: row.category,
    skills: row.skills,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    pricingType: row.pricing_type,
    duration: row.duration,
    deliveryMethod: row.delivery_method,
    coverImage: row.cover_image ?? undefined,
    isPublished: row.is_published,
    isAvailable: row.is_available,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEnquiry(row: DbCourseEnquiry): CourseEnquiry {
  return {
    id: row.id,
    learnerId: row.learner_id,
    mentorId: row.mentor_id,
    conversationId: row.conversation_id ?? undefined,
    courseId: row.course_id,
    courseTitle: row.course_title_snapshot,
    message: row.message ?? undefined,
    mentorResponse: row.mentor_response ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function requireCurrentUser(expectedUserId?: string): Promise<string> {
  const { data, error } = await createClient().auth.getUser();
  if (error || !data.user) {
    throw new Error(getErrorMessage(error, 'Please sign in again to continue.'));
  }
  if (expectedUserId && data.user.id !== expectedUserId) {
    throw new Error('You are not authorized to perform this action for another user.');
  }
  return data.user.id;
}

function validateCourse(input: MentorCourseInput): void {
  if (input.title.trim().length < 2 || input.title.trim().length > 120) {
    throw new Error('Course title must be between 2 and 120 characters.');
  }
  if (input.description.trim().length < 20 || input.description.trim().length > 5000) {
    throw new Error('Course description must be between 20 and 5,000 characters.');
  }
  if (input.category.trim().length < 2 || input.category.trim().length > 80) {
    throw new Error('Enter a course category between 2 and 80 characters.');
  }
  if (input.skills.length < 1 || input.skills.length > 20 || input.skills.some((skill) => !skill.trim())) {
    throw new Error('Add between 1 and 20 skills covered by this course.');
  }
  if (!Number.isFinite(input.priceAmount) || input.priceAmount <= 0) {
    throw new Error('Enter a course price greater than zero.');
  }
  if (!input.duration.trim() || input.duration.trim().length > 80) {
    throw new Error('Enter an estimated duration of up to 80 characters.');
  }
  if (input.coverImage && input.coverImage.length > 2048) {
    throw new Error('The course image URL is too long.');
  }
}

export async function getMentorCourses(mentorId: string): Promise<MentorCourse[]> {
  const { data, error } = await createClient()
    .from('mentor_courses')
    .select(COURSE_FIELDS)
    .eq('mentor_id', mentorId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(getErrorMessage(error, 'Could not load your courses.'));
  return parseMentorCourses(data ?? []).map(mapCourse);
}

export async function getPublishedMentorCourses(mentorId: string): Promise<MentorCourse[]> {
  const { data, error } = await createClient()
    .rpc('get_public_mentor_courses', { p_mentor_id: mentorId });

  if (error) throw new Error(getErrorMessage(error, 'Could not load this mentor’s courses.'));
  return parseMentorCourses(data ?? [])
    .map(mapCourse)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveMentorCourse(
  mentorId: string,
  input: MentorCourseInput,
  courseId?: string,
  publish = false,
): Promise<MentorCourse> {
  await requireCurrentUser(mentorId);
  validateCourse(input);

  const payload = {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category.trim(),
    skills: input.skills.map((skill) => skill.trim()).filter(Boolean),
    price_amount: input.priceAmount,
    currency: 'KES',
    pricing_type: input.pricingType,
    duration: input.duration.trim(),
    delivery_method: input.deliveryMethod,
    cover_image: input.coverImage?.trim() || null,
    is_published: publish,
  };
  const query = createClient().from('mentor_courses');
  const result = courseId
    ? await query.update(payload).eq('id', courseId).eq('mentor_id', mentorId).select(COURSE_FIELDS).single()
    : await query.insert({ mentor_id: mentorId, ...payload }).select(COURSE_FIELDS).single();

  if (result.error || !result.data) {
    throw new Error(getErrorMessage(result.error, 'Could not save this course.'));
  }
  return mapCourse(parseMentorCourse(result.data));
}

export async function setMentorCoursePublished(
  mentorId: string,
  courseId: string,
  isPublished: boolean,
): Promise<void> {
  await requireCurrentUser(mentorId);
  const { data, error } = await createClient()
    .from('mentor_courses')
    .update({ is_published: isPublished })
    .eq('id', courseId)
    .eq('mentor_id', mentorId)
    .select('id')
    .maybeSingle();

  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not update the course publication status.'));
  }
}

export async function setMentorCourseAvailable(
  mentorId: string,
  courseId: string,
  isAvailable: boolean,
): Promise<void> {
  await requireCurrentUser(mentorId);
  const { data, error } = await createClient()
    .from('mentor_courses')
    .update({ is_available: isAvailable })
    .eq('id', courseId)
    .eq('mentor_id', mentorId)
    .select('id')
    .maybeSingle();

  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not update course availability.'));
  }
}

export async function deleteMentorCourse(mentorId: string, courseId: string): Promise<void> {
  await requireCurrentUser(mentorId);
  const { data, error } = await createClient()
    .from('mentor_courses')
    .delete()
    .eq('id', courseId)
    .eq('mentor_id', mentorId)
    .select('id')
    .maybeSingle();

  if (error || !data) throw new Error(getErrorMessage(error, 'Could not delete this course.'));
}

export async function getMentorCourseEnquiries(mentorId: string): Promise<CourseEnquiry[]> {
  const { data, error } = await createClient()
    .from('course_enquiries')
    .select(ENQUIRY_FIELDS)
    .eq('mentor_id', mentorId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(getErrorMessage(error, 'Could not load course enquiries.'));
  return parseCourseEnquiries(data ?? []).map(mapEnquiry);
}

export async function getLearnerCourseEnquiries(learnerId: string): Promise<CourseEnquiry[]> {
  await requireCurrentUser(learnerId);
  const { data, error } = await createClient()
    .from('course_enquiries')
    .select(ENQUIRY_FIELDS)
    .eq('learner_id', learnerId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(getErrorMessage(error, 'Could not load your course enquiries.'));
  return parseCourseEnquiries(data ?? []).map(mapEnquiry);
}

export async function submitCourseEnquiry(
  mentorId: string,
  courseId: string,
  message: string,
): Promise<CourseEnquiry> {
  const learnerId = await requireCurrentUser();
  const trimmedMessage = message.trim();
  if (trimmedMessage.length > 2000) throw new Error('Your message must be 2,000 characters or fewer.');

  const supabase = createClient();
  const { data, error } = await supabase
    .from('course_enquiries')
    .insert({
      learner_id: learnerId,
      mentor_id: mentorId,
      course_id: courseId,
      message: trimmedMessage || null,
    })
    .select('id')
    .single();

  if (error?.code === '23505') {
    throw new Error('You already have an active enquiry for this course. Check your course enquiries for updates.');
  }
  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not send your course enquiry.'));
  }

  const { data: savedEnquiry, error: reloadError } = await supabase
    .from('course_enquiries')
    .select(ENQUIRY_FIELDS)
    .eq('id', data.id)
    .single();

  if (reloadError || !savedEnquiry) {
    throw new Error(getErrorMessage(reloadError, 'Your enquiry was sent, but its conversation could not be opened.'));
  }
  return mapEnquiry(parseCourseEnquiry(savedEnquiry));
}

export async function respondToCourseEnquiry(
  mentorId: string,
  enquiryId: string,
  response: string,
): Promise<void> {
  await requireCurrentUser(mentorId);
  const trimmedResponse = response.trim();
  if (!trimmedResponse || trimmedResponse.length > 2000) {
    throw new Error('Enter a response of up to 2,000 characters.');
  }

  const { data, error } = await createClient()
    .from('course_enquiries')
    .update({ mentor_response: trimmedResponse, status: 'responded' })
    .eq('id', enquiryId)
    .eq('mentor_id', mentorId)
    .select('id')
    .maybeSingle();

  if (error || !data) throw new Error(getErrorMessage(error, 'Could not send your response.'));
}

export async function closeCourseEnquiry(mentorId: string, enquiryId: string): Promise<void> {
  await requireCurrentUser(mentorId);
  const { data, error } = await createClient()
    .from('course_enquiries')
    .update({ status: 'closed' })
    .eq('id', enquiryId)
    .eq('mentor_id', mentorId)
    .select('id')
    .maybeSingle();

  if (error || !data) throw new Error(getErrorMessage(error, 'Could not close this course enquiry.'));
}
