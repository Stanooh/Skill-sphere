import { LearnerRoadmapPage } from '@/views/learner/LearnerRoadmap';
import { ProtectedRoute } from '@/components/guards/RouteGuards';

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const { id } = await searchParams;
  return (
    <ProtectedRoute role="learner">
      <LearnerRoadmapPage selectedRoadmapId={typeof id === 'string' ? id : undefined} />
    </ProtectedRoute>
  );
}
