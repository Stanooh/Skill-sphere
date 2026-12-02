import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const base = new URL(process.env.SKILLSPHERE_TEST_APP);
const api = new URL(process.env.SKILLSPHERE_TEST_URL);
const loopback = url => ['127.0.0.1', 'localhost'].includes(url.hostname);
assert(loopback(base) && loopback(api), 'Use a locally built app and disposable local Supabase');
const state = JSON.parse(readFileSync(process.env.SKILLSPHERE_TEST_STATE, 'utf8'));
const { chromium } = await import(process.env.SKILLSPHERE_PLAYWRIGHT
  ? pathToFileURL(process.env.SKILLSPHERE_PLAYWRIGHT).href : 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.SKILLSPHERE_CHROMIUM, headless: true });
const localClient = key => createClient(api.href, key, { auth: { autoRefreshToken: false, persistSession: false } });
const service = localClient(process.env.SKILLSPHERE_TEST_SERVICE_KEY);
const anon = localClient(process.env.SKILLSPHERE_TEST_ANON_KEY);
const suffix = randomUUID().slice(0, 8);
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const goto = (page, path) => page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
function ok(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
async function pageFor(account) {
  const context = await browser.newContext({ baseURL: base.href });
  // Prevent a build configured for a hosted backend from writing test records there.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return loopback(url) || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  if (account) {
    await goto(page, '/login');
    await page.locator('input[type=email]').fill(account.email);
    await page.locator('input[type=password]').fill(state.password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(url => /^\/(learner|mentor|admin)(\/|$)/.test(url.pathname));
  }
  return page;
}

async function recommendations() {
  const mentor = await pageFor(state.mentor);
  const learner = await pageFor(state.learner);
  const guest = await pageFor();
  const admin = await pageFor(state.admin);
  const endorsement = 'Demonstrated clear reasoning and strong collaboration throughout the mentorship ' + suffix;
  const edited = endorsement + ' after leading the final project.';
  await goto(mentor, '/mentor/student-recommendations');
  async function compose() {
    await btn(mentor, 'Recommend Student').first().click();
    await btn(mentor, 'Collaboration').click();
    await btn(mentor, 'Software Engineer').click();
    await mentor.getByPlaceholder(/Throughout our mentorship/).fill(endorsement);
    await btn(mentor, 'Submit Recommendation').click();
    await btn(mentor, 'Edit Recommendation').first().waitFor();
  }
  await compose();
  await goto(learner, '/learner/profile');
  await btn(learner, 'Accept for Public Display').click();
  await btn(learner, 'Withdraw Public Permission').waitFor();
  await goto(guest, '/talent');
  await guest.getByRole('link', { name: /View Profile/i }).first().waitFor();
  await goto(guest, '/talent/' + state.learner.id);
  await guest.getByRole('heading', { name: 'Public Learner' }).waitFor();
  assert((await guest.locator('body').innerText()).includes(endorsement));
  // Consent changed the revision. Reopen the latest version before editing it.
  await mentor.reload();
  await btn(mentor, 'Edit Recommendation').first().click();
  await mentor.getByPlaceholder(/Throughout our mentorship/).fill(edited);
  await btn(mentor, 'Update Recommendation').click();
  await mentor.getByPlaceholder(/Throughout our mentorship/).waitFor({ state: 'hidden' });
  await mentor.reload();
  await btn(mentor, 'Edit Recommendation').first().click();
  assert.equal(await mentor.getByPlaceholder(/Throughout our mentorship/).inputValue(), edited);
  const persisted = ok(await service.from('student_recommendations').select('recommendation,student_approval_status')
    .eq('mentor_id', state.mentor.id).eq('student_id', state.learner.id).single());
  assert.equal(persisted.recommendation, edited);
  assert.equal(persisted.student_approval_status, 'pending');
  await guest.reload();
  await guest.getByRole('heading', { name: 'Profile Not Discoverable' }).waitFor();
  await btn(mentor, 'Cancel').click();
  await mentor.getByRole('button', { name: /Submitted Recommendations/ }).click();
  await mentor.getByTitle('Withdraw recommendation').click();
  await mentor.getByText('No recommendations submitted yet').waitFor();
  await goto(mentor, '/mentor/student-recommendations');
  await compose();
  await goto(admin, '/admin/recommendations');
  const rec = admin.locator('.card').filter({ hasText: endorsement });
  await btn(rec, 'Remove').click();
  await btn(admin, 'Confirm Removal').click();
  await rec.waitFor({ state: 'hidden' });
  assert.equal(ok(await service.from('student_recommendations').select('id').eq('mentor_id', state.mentor.id)).length, 0);
  await goto(admin, '/admin/settings');
  await admin.locator('input[name=name]').fill('Browser Admin ' + suffix);
  await btn(admin, 'Save changes').click();
  await admin.getByText('Display name saved.').waitFor();
  await admin.reload();
  await admin.locator('input[name=name]').waitFor();
  assert.equal(await admin.locator('input[name=name]').inputValue(), 'Browser Admin ' + suffix);
  await goto(learner, '/admin/settings');
  await learner.waitForURL('**/learner');
  console.log('PASS browser recommendation create/edit/reopen, direct DB read, consent, public directory, withdrawal, admin removal, admin settings and route guard');
}

async function workshops() {
  const mentor = await pageFor(state.mentor);
  const learner = await pageFor(state.learner);
  const guest = await pageFor();
  const title = 'Browser workshop ' + suffix;
  await goto(mentor, '/mentor/workshops');
  await btn(mentor, 'Create workshop').first().click();
  await mentor.getByPlaceholder('Advanced React Patterns Workshop').fill(title);
  await mentor.getByPlaceholder(/Describe what learners will gain/).fill('Practice with a mentor');
  await mentor.locator('select').filter({ has: mentor.locator('option[value="skill-js"]') }).selectOption('skill-js');
  await mentor.locator('input[type=date]').fill('2027-03-10');
  await mentor.locator('input[type=time]').nth(0).fill('10:00');
  await mentor.locator('input[type=time]').nth(1).fill('11:00');
  await mentor.locator('input[type=number]').fill('1');
  await mentor.getByPlaceholder('https://meet.example.com/your-room').fill('https://example.test/class');
  await btn(mentor, 'Publish workshop').click();
  await mentor.getByRole('heading', { name: title }).waitFor();
  await goto(learner, '/learner/workshops');
  const card = learner.locator('.card').filter({ has: learner.getByRole('heading', { name: title }) });
  await btn(card, 'Register').click();
  await btn(card, 'Unregister').waitFor();
  await goto(guest, '/workshops');
  const publicCard = guest.locator('.card').filter({ has: guest.getByRole('heading', { name: title }) });
  await publicCard.getByText('1/1 registered').waitFor();
  await publicCard.getByText('Full', { exact: true }).waitFor();
  await btn(card, 'Unregister').click();
  await btn(card, 'Register').waitFor();
  await guest.reload();
  await publicCard.getByText('1 seat remaining').waitFor();
  await goto(learner, '/learner');
  await learner.getByRole('heading', { name: /Welcome back/ }).waitFor();
  const dbTitles = ok(await anon.from('workshops').select('title').eq('status', 'published'));
  const section = learner.getByRole('heading', { name: 'Recommended Workshops' }).locator('../..');
  const shown = await section.locator('.card h3').allTextContents();
  assert(shown.length > 0 && shown.every(heading => dbTitles.some(row => row.title === heading)));
  await learner.route('**/rest/v1/workshops?**', route => route.fulfill({ json: [] }));
  await learner.reload();
  await learner.getByText('No published workshops yet.').waitFor();
  console.log('PASS browser workshop form, publication, registration, full state, cancellation, learner dashboard and public occupancy');
}

async function roadmaps() {
  const page = await pageFor(state.learner);
  const other = await pageFor(state.other);
  const title = 'Saved roadmap ' + suffix;
  const stage = { id: 's1', title: 'Fundamentals', description: 'Study plan', estimatedDuration: '1 week',
    topics: [{ id: 't1', title: 'Browser topic ' + suffix }], exercises: [], projects: [], resources: [], milestones: [] };
  const owner = localClient(process.env.SKILLSPHERE_TEST_ANON_KEY);
  ok(await owner.auth.signInWithPassword({ email: state.learner.email, password: state.password }));
  const saved = ok(await owner.from('learning_roadmaps').insert({ user_id: state.learner.id, title, starting_level: 'beginner',
    target_level: 'advanced', career_goal: title, estimated_duration: '1 week', roadmap_data: { title, targetCareerOrSkill: title,
      startingLevel: 'beginner', targetLevel: 'advanced', overallEstimatedDuration: '1 week', stages: [stage] } }).select('id').single());
  await goto(page, '/learner/roadmap');
  const topic = page.getByRole('button', { name: stage.topics[0].title });
  const summary = page.locator('.card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const progressUrl = '/api/ai/roadmaps/' + saved.id + '/progress';
  let releaseWrite;
  const gate = new Promise(resolve => { releaseWrite = resolve; });
  await page.route(progressUrl, async route => { await gate; await route.continue(); }, { times: 1 });
  try {
    await topic.click();
    await summary.getByText('Saving progress…').waitFor();
    assert.equal(await topic.isDisabled(), true);
    assert.equal(await summary.getByText('0%', { exact: true }).isVisible(), true);
  } finally { releaseWrite(); }
  const records = async () => ok(await owner.from('roadmap_progress').select('completed').eq('roadmap_id', saved.id));
  await summary.getByText('100%', { exact: true }).waitFor();
  await page.reload();
  await summary.getByText('100%', { exact: true }).waitFor();
  assert.equal((await records())[0].completed, true);
  const reopened = await (await page.request.get('/api/ai/roadmaps')).json();
  assert(reopened.roadmaps.some(row => row.id === saved.id));
  assert.equal((await (await other.request.get('/api/ai/roadmaps')).json()).roadmaps.some(row => row.id === saved.id), false);
  const denied = await other.request.put('/api/ai/roadmaps/' + saved.id + '/progress', {
    data: { stageId: 's1', itemId: 't1', itemType: 'topic', completed: false } });
  assert.equal(denied.status(), 404);
  const invalid = await other.request.put('/api/ai/roadmaps/invalid-id/progress', {
    data: { stageId: 's1', itemId: 't1', itemType: 'topic', completed: false } });
  assert.equal(invalid.status(), 404);
  await goto(other, '/learner/roadmap');
  await other.getByText('No roadmap yet').waitFor();
  await goto(page, '/learner/progress');
  await page.getByText(title, { exact: true }).first().waitFor();
  await goto(other, '/roadmaps');
  await other.getByText(/Example roadmap/).waitFor();
  console.log('PASS browser roadmap tracker, API ownership, persisted progress after reload, learner empty state and labelled public example');
}

async function deliveredAuthLink(mail, email, type) {
  assert(loopback(mail), 'Use the disposable local Mailpit inbox');
  const search = new URL('/api/v1/search', mail);
  search.searchParams.set('query', 'to:' + email);
  const checked = new Set();
  for (let attempt = 0; attempt < 25; attempt++) {
    const response = await fetch(search);
    assert(response.ok, 'Local mail search failed');
    for (const { ID } of (await response.json()).messages) {
      if (checked.has(ID)) continue;
      const message = await fetch(new URL('/api/v1/message/' + ID, mail));
      assert(message.ok, 'Could not open the local email');
      const { HTML } = await message.json();
      const link = [...HTML.matchAll(/href="([^"]+)"/gi)].map(match => new URL(match[1].replaceAll('&amp;', '&')))
        .find(url => loopback(url) && url.port === api.port && url.pathname.endsWith('/verify') && url.searchParams.get('type') === type);
      if (link) return link.href;
      checked.add(ID);
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw new Error('Local Auth email did not arrive for ' + type);
}

async function authFlows() {
  const page = await pageFor();
  const errorText = 'Confirmation service at 100% capacity.';
  await goto(page, '/login?error=' + encodeURIComponent(errorText));
  await page.getByText(errorText, { exact: true }).waitFor();
  const email = 'registration-' + randomUUID() + '@example.test';
  const password = 'Signup-' + randomUUID() + '!Aa9';
  await goto(page, '/register');
  await page.getByPlaceholder('e.g. Brian Mwangi').fill('Registration Learner');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(url => ['/learner', '/verify-email'].includes(url.pathname));
  const confirmEmail = 'confirmation-' + randomUUID() + '@example.test';
  const signup = ok(await service.auth.admin.generateLink({ type: 'signup', email: confirmEmail, password }));
  const confirm = await pageFor();
  await goto(confirm, '/auth/confirm?type=signup&token_hash=' + encodeURIComponent(signup.properties.hashed_token));
  await confirm.getByRole('heading', { name: /Welcome back/ }).waitFor();
  const reset = await pageFor();
  if (process.env.SKILLSPHERE_TEST_MAIL) {
    const mail = new URL(process.env.SKILLSPHERE_TEST_MAIL);
    const pendingEmail = 'resend-' + randomUUID() + '@example.test';
    ok(await service.auth.admin.createUser({ email: pendingEmail, password, email_confirm: false }));
    const resend = await pageFor();
    await goto(resend, '/verify-email?email=' + encodeURIComponent(pendingEmail));
    await btn(resend, 'Resend Verification Email').click();
    await resend.getByText(/A fresh verification link has been sent/).waitFor();
    await goto(resend, await deliveredAuthLink(mail, pendingEmail, 'signup'));
    await resend.waitForURL(url => url.pathname === '/login' || url.pathname === '/learner');
    const landing = new URL(resend.url());
    assert(!landing.searchParams.has('error') && !landing.hash.includes('token'));
    if (landing.pathname === '/login') {
      await resend.locator('input[type=email]').fill(pendingEmail);
      await resend.locator('input[type=password]').fill(password);
      await resend.locator('button[type=submit]').click();
    }
    await resend.getByRole('heading', { name: /Welcome back/ }).waitFor();
    await goto(reset, '/forgot-password');
    await reset.locator('input[type=email]').fill(confirmEmail);
    await reset.locator('button[type=submit]').click();
    await reset.getByText(/password reset instructions have been sent/i).waitFor();
    await goto(reset, await deliveredAuthLink(mail, confirmEmail, 'recovery'));
  } else {
    const recovery = ok(await service.auth.admin.generateLink({ type: 'recovery', email: confirmEmail }));
    await goto(reset, '/auth/callback?type=recovery&token_hash=' + encodeURIComponent(recovery.properties.hashed_token));
  }
  const newPassword = 'Changed-' + randomUUID() + '!Aa9';
  await reset.getByPlaceholder('Enter your new password', { exact: true }).fill(newPassword);
  await reset.getByPlaceholder('Re-enter your new password').fill(newPassword);
  await reset.locator('button[type=submit]').click();
  await reset.waitForURL(url => url.pathname === '/login', {timeout: 30_000});
  ok(await localClient(process.env.SKILLSPHERE_TEST_ANON_KEY).auth.signInWithPassword({ email: confirmEmail, password: newPassword }));
  console.log('PASS browser signup, confirmation callback, recovery callback, password change and fresh login' +
    (process.env.SKILLSPHERE_TEST_MAIL ? ' using delivered local confirmation and recovery emails' : ' using generated verification links'));
}

async function ai() {
  const page = await pageFor(state.learner);
  const failures = [];
  for (const [path, input] of [
    ['career-advisor', { message: 'What is one practical JavaScript exercise for a beginner?' }],
    ['roadmaps', { careerGoal: 'Entry-level web developer', startingLevel: 'beginner', targetLevel: 'intermediate',
      availableHoursPerWeek: 6, targetTimeframe: '8 weeks', existingSkills: ['JavaScript'], interests: ['Frontend'] }],
  ]) {
    const response = await page.request.post('/api/ai/' + path, { data: input, timeout: 120_000 });
    const result = await response.json();
    if (!response.ok()) { failures.push(path + ' ' + response.status() + ' ' + result.error); continue; }
    if (path === 'roadmaps') {
      const saved = await (await page.request.get('/api/ai/roadmaps')).json();
      assert(saved.roadmaps.some(row => row.id === result.roadmap.id && row.roadmap_data.availableHoursPerWeek === 6));
    } else {
      const saved = await (await page.request.get('/api/ai/career-conversations')).json();
      assert(saved.conversations.some(row => row.id === result.conversationId && row.career_messages.some(message => message.content === result.content)));
    }
    if (process.env.SKILLSPHERE_TEST_FIXTURE_AI) {
      assert(path === 'roadmaps' ? result.roadmap.title === 'Fixture learning roadmap' : result.content.startsWith('Fixture response'));
    }
    console.log('PASS authenticated generation and persistence for ' + path + (process.env.SKILLSPHERE_TEST_FIXTURE_AI ? ' (fixture provider)' : ' (live provider)'));
  }
  assert.equal(failures.length, 0, failures.join(', '));
}

async function dashboards() {
  const learner = await pageFor(state.learner);
  const mentor = await pageFor(state.mentor);
  const admin = await pageFor(state.admin);
  const guest = await pageFor();
  for (const [page, path, text] of [
    [guest, '/mentors/' + state.mentor.id, 'Workshop Mentor'],
    [learner, '/learner/saved', 'Workshop Mentor'],
    [learner, '/learner/sessions', 'My Sessions'],
    [learner, '/learner/messages', 'Workshop Mentor'],
    [mentor, '/mentor/requests', 'Mentorship Requests'],
    [mentor, '/notifications', 'New Rating & Review'],
    [admin, '/admin/dashboard', 'Platform Overview'],
  ]) {
    await goto(page, path);
    await page.getByText(text, { exact: true }).first().waitFor();
    if (path === '/learner/sessions') {
      await page.getByRole('button', { name: /^Completed/ }).click();
      await page.getByText('Review fixture', { exact: true }).first().waitFor();
    }
    if (path === '/learner/messages') {
      const message = 'Browser message ' + suffix;
      const conversation = ok(await service.from('conversations').select('id')
        .eq('learner_id', state.learner.id).eq('mentor_id', state.mentor.id).single());
      await goto(page, '/learner/messages?conversationId=' + conversation.id);
      const input = page.getByPlaceholder(/Type your message/);
      await input.fill(message);
      await input.press('Enter');
      await page.getByText(message, { exact: true }).first().waitFor();
      await goto(mentor, '/mentor/messages?conversationId=' + conversation.id);
      await mentor.getByText(message, { exact: true }).first().waitFor();
    }
    if (path === '/notifications') {
      await btn(page.locator('main'), 'Mark all read').click();
      await btn(page.locator('main'), 'Mark all read').waitFor({ state: 'hidden' });
      const unread = ok(await service.from('notifications').select('id').eq('user_id', state.mentor.id).eq('read', false));
      assert.equal(unread.length, 0);
    }
  }
  console.log('PASS browser public mentor, saved mentors, sessions, conversation list, mentor requests, notifications and admin dashboard');
}
async function sessions() {
  const learner = await pageFor(state.learner);
  const mentor = await pageFor(state.mentor);
  const card = (page, title) => page.locator('.card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  for (const decision of ['completed', 'cancelled', 'declined']) {
    const title = `Browser session ${decision} ${suffix}`;
    await goto(learner, '/learner/mentors/' + state.mentor.id);
    await btn(learner, 'Request Mentorship').click();
    await learner.getByPlaceholder('e.g., React Component Architecture').fill(title);
    await learner.locator('input[type=datetime-local]').fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await btn(learner, 'Send Request').click();
    await learner.waitForURL('**/learner/sessions');
    await goto(mentor, '/mentor/requests');
    await btn(card(mentor, title), decision === 'declined' ? 'Decline' : 'Accept').click();
    await card(mentor, title).waitFor({ state: 'hidden' });
    if (decision === 'completed') {
      await goto(mentor, '/mentor/sessions');
      await btn(card(mentor, title), 'Mark completed').click();
      await card(mentor, title).waitFor({ state: 'hidden' });
    } else if (decision === 'cancelled') {
      await learner.reload();
      await btn(card(learner, title), 'Cancel Session').click();
      await card(learner, title).waitFor({ state: 'hidden' });
    }
    const saved = ok(await service.from('sessions').select('status').eq('learner_id', state.learner.id)
      .eq('mentor_id', state.mentor.id).eq('title', title).single());
    assert.equal(saved.status, decision);
  }
  console.log('PASS browser session request, mentor accept/decline/complete and learner cancellation with direct DB readback');
}

async function mentorOnboarding() {
  const name = 'Mentor Applicant ' + suffix;
  const email = 'mentor-applicant-' + suffix + '@example.test';
  const { user } = ok(await service.auth.admin.createUser({ email, password: state.password, email_confirm: true,
    user_metadata: { name, role: 'mentor' } }));
  const published = () => anon.rpc('is_public_mentor_profile', { profile_user_id: user.id });
  assert.equal(ok(await published()), false);
  const mentor = await pageFor({ email });
  await goto(mentor, '/mentor/apply');
  await mentor.getByPlaceholder('Senior Frontend Engineer').fill('Browser application ' + suffix);
  await mentor.getByPlaceholder(/Describe your experience/).fill('Teaching JavaScript through practical projects.');
  await mentor.getByPlaceholder('Nairobi, Kenya').fill('Nairobi');
  await btn(mentor, 'Save professional details').click();
  await mentor.getByText(/Application created|Profile details saved/).first().waitFor();
  await mentor.getByRole('checkbox', { name: 'JavaScript', exact: true }).check();
  await btn(mentor, 'Submit application').click();
  await mentor.getByText(/Current status:\s*Pending Verification/i).waitFor();
  const admin = await pageFor(state.admin);
  await goto(admin, '/admin/verification');
  await admin.getByPlaceholder('Search applicant').fill(name);
  await admin.getByRole('button', { name: new RegExp(name) }).click();
  await btn(admin, 'Verify identity').click();
  await admin.getByText('Identity: Verified', { exact: true }).waitFor();
  await btn(admin, 'Approve skill').click();
  await admin.getByText('Skill marked verified.').waitFor();
  await btn(admin, 'Pass competency').click();
  await admin.getByText('Competency: Passed', { exact: true }).waitFor();
  admin.once('dialog', dialog => dialog.accept());
  await btn(admin, 'Approve mentor').click();
  await admin.getByText('Admin approval: Approved', { exact: true }).waitFor();
  assert.equal(ok(await published()), false);
  await goto(mentor, '/mentor/profile');
  const title = 'Frontend Mentor ' + suffix;
  await mentor.getByPlaceholder('e.g. Full-Stack Developer & Mentor').fill(title);
  await mentor.getByPlaceholder(/A short description of yourself/).fill('Learn JavaScript through practical projects.');
  const selectAll = btn(mentor, 'Select All');
  if (await selectAll.isVisible()) await selectAll.click();
  await mentor.getByPlaceholder('e.g. 4').fill('4');
  const beginner = btn(mentor, 'Beginner');
  if (await beginner.isVisible()) await beginner.click();
  await btn(mentor, 'Save Profile').click();
  await mentor.getByText('Profile is Published & Live', { exact: true }).waitFor();
  assert.equal(ok(await published()), true);
  const guest = await pageFor();
  await goto(guest, '/mentors/' + user.id);
  await guest.getByText(title, { exact: true }).first().waitFor();
  console.log('PASS browser mentor draft, submission, identity and skill review, admin approval, publication and anonymous discovery');
}

const suites = {recommendations, workshops, roadmaps, authFlows, dashboards, sessions, mentorOnboarding, ai};
const selected = process.argv.slice(2);
try {
  for (const name of selected.length ? selected : Object.keys(suites)) {
    try { await suites[name](); }
    catch (error) {
      console.error('FAIL ' + name + ': ' + error.message);
      for (const context of browser.contexts()) {
        for (const page of context.pages()) {
          const heading = await page.locator('h1').allTextContents().catch(() => []);
          console.error(new URL(page.url()).pathname, heading.join(' / '));
        }
      }
      process.exitCode = 1;
    }
    finally { await Promise.all(browser.contexts().map(context => context.close())); }
  }
} finally { await browser.close(); }
