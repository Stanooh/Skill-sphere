// Local provider for exercising the real Next.js routes and PostgreSQL persistence offline.
import { createServer } from 'node:http';

const roadmap = {
  title: 'Fixture learning roadmap', targetCareerOrSkill: 'Entry-level web developer',
  startingLevel: 'beginner', targetLevel: 'intermediate', overallEstimatedDuration: '8 weeks',
  stages: [{ id: 'foundation', title: 'Foundation', description: 'Practice JavaScript',
    estimatedDuration: '1 week', topics: [{ id: 'arrays', title: 'Arrays' }], exercises: [],
    projects: [], resources: [], milestones: [{ id: 'build', title: 'Build a list', completionCriteria: 'Render three items' }] }],
};
createServer(async (req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith(':generateContent')) {
    res.writeHead(404).end();
    return;
  }
  let body = '';
  for await (const chunk of req) body += chunk;
  const reply = body.includes('Generate a practical, personalized learning roadmap') ? roadmap
    : { content: 'Fixture response for the saved conversation.', includeRoadmapLink: false };
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }],
  }));
}).listen(3188, '127.0.0.1', () => console.log('Local test Gemini fixture listening on 3188'));
