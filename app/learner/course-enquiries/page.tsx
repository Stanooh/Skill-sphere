import { ProtectedRoute } from '@/components/guards/RouteGuards';
import { LearnerCourseEnquiriesPage } from '@/views/learner/LearnerCourseEnquiries';

export default function Page() {
  return (
    <ProtectedRoute role="learner">
      <LearnerCourseEnquiriesPage />
    </ProtectedRoute>
  );
}
