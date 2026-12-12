import type { UserRole } from '@/types';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getSafePostAuthPath(nextPath: string | null, role: UserRole): string | null {
  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) return null;

  let destination: URL;
  try {
    destination = new URL(nextPath, 'https://skillsphere.local');
  } catch {
    return null;
  }
  if (destination.origin !== 'https://skillsphere.local') return null;

  const isWorkshopDestination =
    nextPath === '/workshops'
    || nextPath.startsWith('/workshops?')
    || nextPath.startsWith('/workshops/');
  if (isWorkshopDestination) return nextPath;

  if (role === 'learner') {
    const mentorProfile = /^\/mentors\/([0-9a-f-]{36})$/i.exec(destination.pathname);
    const courseId = destination.searchParams.get('courseEnquiry');
    if (
      mentorProfile
      && uuidPattern.test(mentorProfile[1])
      && courseId
      && uuidPattern.test(courseId)
      && destination.searchParams.toString() === `courseEnquiry=${courseId}`
      && !destination.hash
    ) {
      return `${destination.pathname}?courseEnquiry=${courseId}`;
    }
  }

  if (role === 'admin' && destination.pathname.startsWith('/admin')) return nextPath;
  if (role === 'mentor' && destination.pathname.startsWith('/mentor')) return nextPath;
  if (role === 'learner' && destination.pathname.startsWith('/learner')) return nextPath;
  return null;
}
