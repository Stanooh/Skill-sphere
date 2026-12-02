import Link from 'next/link';
import { GraduationCap, ArrowRight, CheckCircle2 } from 'lucide-react';
import { PublicBrowseLayout } from '@/components/layout/PublicBrowseLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

const sample = {
    goal: 'Become a Full-Stack Developer',
    currentLevel: 'intermediate',
    targetSkills: ['TypeScript', 'Next.js', 'Node.js', 'Databases', 'Authentication', 'Deployment'],
    timeframe: '6 months',
    milestones: [
      { id: 'm-1', title: 'Advanced JavaScript', description: 'Master ES6+, async/await, and modern JS patterns.', order: 1, completed: true, completedAt: '2025-09-01T10:00:00Z' },
      { id: 'm-2', title: 'TypeScript Fundamentals', description: 'Learn types, interfaces, generics, and TS in React projects.', order: 2, completed: true, completedAt: '2025-09-10T10:00:00Z' },
      { id: 'm-3', title: 'Next.js Framework', description: 'Build SSR/SSG applications, routing, and API routes with Next.js.', order: 3, completed: false },
      { id: 'm-4', title: 'Backend Fundamentals', description: 'Node.js, Express, and building REST APIs.', order: 4, completed: false },
      { id: 'm-5', title: 'Databases & SQL', description: 'PostgreSQL, schema design, and database queries.', order: 5, completed: false },
      { id: 'm-6', title: 'Authentication', description: 'Implement auth with JWT, sessions, and secure auth patterns.', order: 6, completed: false },
      { id: 'm-7', title: 'Deployment', description: 'Deploy full-stack apps to production with CI/CD.', order: 7, completed: false },
    ],
  };

export function PublicRoadmapsPage() {

  return (
    <PublicBrowseLayout
      title="Learning Roadmaps"
      description="See how SkillSphere guides you from where you are to where you want to be — step by step."
    >
      <div className="grid md:grid-cols-2 gap-12 items-start">
        <div>
          <h2 className="text-2xl font-bold text-ink mb-4">A guided path to mastery</h2>
          <p className="text-ink-400 mb-6">
            After you set your skills and goals, SkillSphere generates a personalized roadmap with clear
            milestones — so you always know what to learn next and can track your progress along the way.
          </p>
          <div className="space-y-3">
            {[
              'AI-powered roadmap generation based on your goals',
              'Milestones mapped to the skills you need',
              'Track progress and check off steps as you go',
              'Connect with mentors for each stage of your journey',
            ].map((point) => (
              <div key={point} className="flex items-center gap-3">
                <div className="w-5 h-5 rounded-full bg-brand-50 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-brand" />
                </div>
                <span className="text-sm text-ink-600">{point}</span>
              </div>
            ))}
          </div>
          <Link href="/register" className="inline-block mt-8">
            <Button size="lg">Create your roadmap <ArrowRight className="w-4 h-4" /></Button>
          </Link>
        </div>

        {(
          <div className="card p-6">
            <div className="flex items-center gap-2 mb-4 pb-4 border-b border-ink-100">
              <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand flex items-center justify-center">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <p className="font-semibold text-ink">Example roadmap · {sample.goal}</p>
                <p className="text-sm text-ink-400">{sample.timeframe} &middot; {sample.currentLevel} level</p>
              </div>
            </div>
            <div className="space-y-3">
              {sample.milestones.map((m) => (
                <div key={m.id} className="flex items-start gap-3">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${m.completed ? 'bg-brand text-white' : 'bg-ink-100 text-ink-400'}`}>
                    {m.completed && <CheckCircle2 className="w-4 h-4" />}
                  </div>
                  <div>
                    <p className={`text-sm font-medium ${m.completed ? 'text-ink-400 line-through' : 'text-ink'}`}>{m.title}</p>
                    <p className="text-xs text-ink-400">{m.description}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-5 pt-4 border-t border-ink-100">
              {sample.targetSkills.map((name) => (
                <Badge key={name} variant="brand">{name}</Badge>
              ))}
            </div>
          </div>
        )}
      </div>
    </PublicBrowseLayout>
  );
}
