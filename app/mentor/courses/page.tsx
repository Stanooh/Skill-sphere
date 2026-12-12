import { MentorAccessGuard } from '@/components/guards/MentorAccessGuard';
import { MentorCoursesPage } from '@/views/mentor/MentorCourses';

export default function Page() {
  return (
    <MentorAccessGuard>
      <MentorCoursesPage />
    </MentorAccessGuard>
  );
}
