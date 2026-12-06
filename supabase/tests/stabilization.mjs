import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// Use only a disposable local Supabase project. The state file contains generated test credentials.
const url = new URL(process.env.SKILLSPHERE_TEST_URL ?? '');
assert(['localhost', '127.0.0.1'].includes(url.hostname), 'A loopback test API is required');
const stateFile = process.env.SKILLSPHERE_TEST_STATE;
assert(stateFile && process.env.SKILLSPHERE_TEST_ANON_KEY && process.env.SKILLSPHERE_TEST_SERVICE_KEY);
const client = (key = process.env.SKILLSPHERE_TEST_ANON_KEY) =>
  createClient(url.href, key, { auth: { persistSession: false, autoRefreshToken: false } });
const service = client(process.env.SKILLSPHERE_TEST_SERVICE_KEY);
const anon = client();
const mode = process.argv[2];
function ok(result, operation) {
  if (result.error) throw new Error(operation + ': ' + result.error.message);
  return result.data;
}
function denied(result, operation) {
  if (result.error) {
    assert(['42501', '23514', 'PGRST116'].includes(result.error.code), operation + ': ' + result.error.message);
  } else {
    assert(Array.isArray(result.data) && result.data.length === 0, operation + ' was unexpectedly allowed');
  }
}
async function sign(account, password) {
  const db = client();
  ok(await db.auth.signInWithPassword({ email: account.email, password }), 'sign in');
  return db;
}
const state = mode === 'prepare' ? { run: randomUUID(), password: randomUUID() + '!Aa9' } : JSON.parse(readFileSync(stateFile));
async function account(name, role) {
  const email = name.toLowerCase().replaceAll(' ', '-') + '.' + state.run + '@example.test';
  const meta = { name, role };
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await service.auth.admin.createUser({ email, password: state.password, email_confirm: true, user_metadata: meta });
    if (!result.error) return { email, id: result.data.user.id };
    if (result.error.status !== 504 && attempt === 0) throw result.error;
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const existing = data?.users.find((user) => user.email === email);
    if (existing) return { email, id: existing.id };
  }
  throw new Error('Local Auth timed out while creating ' + name);
}
async function prepare() {
  state.admin = await account('Administrator', 'learner');
  // Bootstrap the first administrator on a new fixture identity, before it has any relationships.
  ok(await service.from('profiles').delete().eq('id', state.admin.id).select('id').single(), 'bootstrap test admin');
  ok(await service.from('profiles').insert({ ...state.admin, full_name: 'Administrator', role: 'admin' }), 'insert test admin');
  state.mentor = await account('Workshop Mentor', 'mentor');
  state.learner = await account('Public Learner', 'learner');
  state.other = await account('Private Learner', 'learner');
  const mentor = await sign(state.mentor, state.password);
  const admin = await sign(state.admin, state.password);
  const learner = await sign(state.learner, state.password);
  const application = ok(await mentor.from('mentor_applications').insert({ user_id: state.mentor.id,
    professional_headline: 'Engineering mentor', biography: 'Verified application' }).select().single(), 'mentor application');
  // Exercise the deployed client's workflow before the forward migrations.
  ok(await mentor.from('mentor_application_skills').insert({ application_id: application.id,
    skill_id: 'skill-js', skill_name: 'JavaScript' }), 'save competency');
  ok(await mentor.rpc('submit_mentor_application', { application_id: application.id }), 'submit competency');
  ok(await admin.from('mentor_applications').update({ identity_verified: true, competency_verified: true, status: 'pending_admin_approval' })
    .eq('id', application.id).select('id').single(), 'verify application');
  ok(await admin.rpc('admin_approve_mentor_application', { application_id: application.id }), 'approve mentor');
  ok(await mentor.from('mentor_profiles').update({ professional_title: 'Engineer', bio: 'Public mentor biography', skill_ids: ['skill-js'],
    availability: 'available', profile_complete: true, published: true }).eq('user_id', state.mentor.id).select('id').single(), 'publish mentor');
  ok(await learner.from('learner_profiles').insert({ user_id: state.learner.id, bio: 'Public test biography', location: 'Nairobi',
    employer_visibility: true, profile_complete: true, skill_ids: ['skill-js'], learning_goal: 'Software engineering' }), 'learner opt-in');
  state.session = ok(await learner.from('sessions').insert({ learner_id: state.learner.id, mentor_id: state.mentor.id, title: 'Mentorship',
    scheduled_date: new Date(Date.now() + 86400000).toISOString() }).select('id').single(), 'request session').id;
  state.workshop = ok(await mentor.from('workshops').insert({ mentor_id: state.mentor.id, skill_id: 'skill-js', title: 'Concurrency workshop',
    description: 'Integration test', date: '2027-01-10', capacity: 20, status: 'published' }).select('id').single(), 'publish workshop').id;
  const registrations = [];
  for (let i = 0; i < 19; i++) registrations.push({ workshop_id: state.workshop, learner_id: (await account('seat' + i, 'learner')).id });
  ok(await service.from('workshop_registrations').insert(registrations), 'prepare 19 existing registrations');
  writeFileSync(stateFile, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  console.log('PASS existing-data fixture, real sign-in, onboarding, publication, pending session and 19 registrations');
}
async function verify() {
  const [mentor, learner, other, admin] = await Promise.all([state.mentor, state.learner, state.other, state.admin].map(a => sign(a, state.password)));
  const session = (db, status) => db.from('sessions').update({ status }).eq('id', state.session).select('id').single();
  denied(await learner.from('sessions').update({ mentor_id: state.other.id }).eq('id', state.session).select(), 'session ownership write');
  denied(await session(learner, 'accepted'), 'learner mentor decision');
  denied(await session(mentor, 'cancelled'), 'mentor learner consent');
  denied(await session(admin, 'accepted'), 'administrator mentor decision');
  denied(await other.from('sessions').select('id').eq('id', state.session), 'unrelated session read');
  denied(await session(other, 'declined'), 'unrelated decision');
  ok(await session(mentor, 'accepted'), 'mentor acceptance');
  ok(await session(learner, 'cancelled'), 'learner cancellation');
  const moderated = ok(await learner.from('sessions').insert({ learner_id: state.learner.id, mentor_id: state.mentor.id,
    title: 'Moderated session', scheduled_date: new Date().toISOString() }).select('id').single(), 'request moderated session');
  ok(await admin.from('sessions').update({ status: 'cancelled' }).eq('id', moderated.id).select('id').single(), 'admin cancellation');
  for (const participant of [learner, mentor]) {
    const notice = ok(await participant.from('notifications').select('message')
      .eq('related_entity_id', moderated.id).eq('notification_type', 'session_cancelled').single(), 'moderation notice');
    assert.match(notice.message, /administrator cancelled/i);
  }
  assert.equal(ok(await admin.from('admin_action_logs').select('id').eq('target_id', moderated.id), 'moderation audit').length, 1);
  console.log('PASS session participants, ownership, decisions, consent and attributed admin moderation');
  const newRec = () => mentor.rpc('submit_student_recommendation', {
    p_student_id: state.learner.id,
    p_strengths: ['Reasoning'],
    p_technical_skills: [],
    p_communication_assessment: '',
    p_problem_solving_assessment: '',
    p_achievements: [],
    p_career_areas: ['Software Engineer'],
    p_recommendation: 'Demonstrated careful reasoning and clear communication.',
  }).single();
  const rec = ok(await newRec(), 'write recommendation');
  assert.equal(ok(await newRec(), 'idempotent recommendation retry').id, rec.id);
  denied(await mentor.from('student_recommendations').insert({
    mentor_id: state.mentor.id, student_id: state.learner.id,
    recommendation: 'Direct writes must use the authorized submission function.',
    strengths: ['Reasoning'], career_areas: ['Software Engineer'],
  }), 'direct recommendation insert');
  const update = (db, values) => db.from('student_recommendations').update(values).eq('id', rec.id).select().single();
  const respond = (decision, updatedAt) => learner.rpc('respond_to_student_recommendation', {
    p_recommendation_id: rec.id, p_decision: decision, p_expected_updated_at: updatedAt,
  }).maybeSingle();
  const listing = async (db, id = state.learner.id) => ok(await db.rpc('list_public_talent', { p_student_id: id }), 'read directory');
  assert.equal((await listing(anon)).length, 0);
  denied(await update(mentor, { student_approval_status: 'accepted' }), 'mentor consent');
  denied(await update(learner, { recommendation: 'changed' }), 'learner authorship');
  denied(await update(learner, { admin_action: 'endorsed' }), 'learner moderation');
  denied(await update(other, { recommendation: 'unrelated update' }), 'unrelated recommendation author');
  denied(await update(mentor, { student_id: state.other.id }), 'recommendation ownership');
  const accepted = ok(await respond('accepted', rec.updated_at), 'learner consent');
  const declined = ok(await respond('declined', accepted.updated_at), 'decline publication');
  assert.equal((await listing(anon)).length, 0);
  assert.equal(ok(await respond('accepted', declined.updated_at), 'restore learner consent').student_approval_status, 'accepted');
  for (const flags of [{ employer_visibility: false }, { employer_visibility: true, profile_complete: false }]) {
    ok(await learner.from('learner_profiles').update(flags).eq('user_id', state.learner.id).select('id').single(), 'publication preferences');
    assert.equal((await listing(anon)).length, 0);
  }
  ok(await learner.from('learner_profiles').update({ employer_visibility: true, profile_complete: true })
    .eq('user_id', state.learner.id).select('id').single(), 'republish eligible profile');
  denied(await other.rpc('admin_revoke_talent_visibility', { p_student_id: state.learner.id }), 'protected visibility moderation');
  ok(await admin.rpc('admin_revoke_talent_visibility', { p_student_id: state.learner.id }), 'admin revokes publication');
  assert.equal((await listing(anon)).length, 0);
  denied(await admin.from('learner_profiles').update({ employer_visibility: true })
    .eq('user_id', state.learner.id).select('id'), 'administrator cannot grant learner consent');
  ok(await learner.from('learner_profiles').update({ employer_visibility: true })
    .eq('user_id', state.learner.id).select('id').single(), 'learner opts back in');
  for (const db of [anon, other]) {
    const rows = await listing(db);
    assert.equal(rows[0].full_name, 'Public Learner');
    assert.equal(rows[0].endorsements[0].id, rec.id);
    assert.equal(JSON.stringify(rows).includes('@example.test'), false);
    assert.equal((await listing(db, state.other.id)).length, 0);
  }
  denied(await anon.from('profiles').select('email').eq('id', state.learner.id), 'private email');
  denied(await anon.from('learner_profiles').select('*'), 'private learner rows');
  ok(await anon.from('employer_contact_requests').insert({ learner_id: state.learner.id, employer_name: 'Employer',
    employer_email: 'company@example.test', company_name: 'Employer', message: 'Interview invitation' }), 'public contact');
  ok(await update(admin, { admin_action: 'hidden' }), 'admin moderation');
  assert.equal((await listing(mentor)).length, 0);
  ok(await update(admin, { admin_action: 'none' }), 'restore moderation');
  const beforeEdit = ok(await learner.from('student_recommendations').select('updated_at').eq('id', rec.id).single(), 'read reviewed revision');
  const updated = ok(await update(mentor, { recommendation: 'Edited and persisted endorsement from the assigned mentor.' }), 'mentor edit');
  assert.equal(updated.student_approval_status, 'pending');
  const recommendationNotices = ok(await learner.from('notifications').select('event_key')
    .eq('related_entity_id', rec.id).eq('notification_type', 'recommendation_received'), 'revision notifications');
  assert.equal(recommendationNotices.length, 2);
  assert.notEqual(recommendationNotices[0].event_key, recommendationNotices[1].event_key);
  assert.equal(ok(await respond('accepted', beforeEdit.updated_at), 'stale consent leaves the new version pending'), null);
  assert.equal((await listing(anon)).length, 0);
  ok(await mentor.auth.signOut(), 'mentor sign out');
  const freshMentor = await sign(state.mentor, state.password);
  assert.equal(ok(await freshMentor.from('student_recommendations').select('recommendation').eq('id', rec.id).single(), 'read after sign in').recommendation, updated.recommendation);
  denied(await learner.rpc('admin_remove_recommendation', { p_id: rec.id, p_note: 'test' }), 'nonadmin deletion');
  ok(await freshMentor.from('student_recommendations').delete().eq('id', rec.id).select('id').single(), 'mentor withdraw');
  const removed = ok(await freshMentor.rpc('submit_student_recommendation', {
    p_student_id: state.learner.id,
    p_strengths: ['Reasoning'],
    p_technical_skills: [],
    p_communication_assessment: '',
    p_problem_solving_assessment: '',
    p_achievements: [],
    p_career_areas: ['Software Engineer'],
    p_recommendation: 'Administrative review of demonstrated skill.',
  }).single(), 'second recommendation');
  ok(await admin.rpc('admin_remove_recommendation', { p_id: removed.id, p_note: 'Test review' }), 'admin removal');
  assert.equal(ok(await admin.from('admin_action_logs').select('id').eq('target_id', removed.id), 'moderation log').length, 1);
  assert.equal(ok(await freshMentor.from('student_recommendations').select('id').in('id', [rec.id, removed.id]), 'persisted removals').length, 0);
  console.log('PASS recommendation persistence, consent, moderation, withdrawal, guest contact and talent privacy');
  const count = async () => ok(await anon.from('workshops').select('registered_count').eq('id', state.workshop).single(), 'public seats').registered_count;
  const register = db => db.rpc('register_for_workshop', { p_workshop_id: state.workshop });
  assert.equal(await count(), 19);
  const race = await Promise.all([register(learner), register(other)]);
  assert.equal(race.filter(r => !r.error).length, 1, 'one winner for last seat');
  assert.equal(await count(), 20);
  const [winner, loser, winnerId] = race[0].error ? [other, learner, state.other.id] : [learner, other, state.learner.id];
  ok(await register(winner), 'idempotent retry');
  assert.equal(await count(), 20);
  denied(await register(loser), 'full workshop');
  denied(await freshMentor.from('workshops').update({ capacity: 19 }).eq('id', state.workshop).select(), 'shrink below occupancy');
  denied(await freshMentor.from('workshops').update({ registered_count: 0 }).eq('id', state.workshop).select(), 'write counter');
  denied(await anon.from('workshop_registrations').select('learner_id'), 'guest attendee list');
  assert.equal(ok(await winner.from('workshop_registrations').select('id').eq('workshop_id', state.workshop), 'private registrations').length, 1);
  ok(await winner.from('workshop_registrations').delete().eq('workshop_id', state.workshop).eq('learner_id', winnerId).select('id').single(), 'cancel reservation');
  assert.equal(await count(), 19);
  ok(await register(loser), 'released seat');
  assert.equal(await count(), 20);
  ok(await freshMentor.from('workshops').update({ meeting_link: 'https://example.test/class' }).eq('id', state.workshop).select('id').single(), 'set class link');
  denied(await anon.from('workshops').select('meeting_link'), 'public join link column');
  const joinLink = db => db.rpc('workshop_join_links', { p_workshop_ids: [state.workshop] });
  assert.equal(ok(await joinLink(loser), 'registered join link')[0].meeting_link, 'https://example.test/class');
  assert.equal(ok(await joinLink(winner), 'cancelled join link').length, 0);
  console.log('PASS backfill, 20-seat concurrent race, duplicate retry, capacity change, cancellation and attendee privacy');

  for (const db of [learner, freshMentor, anon]) denied(await db.rpc('update_admin_display_name', { p_name: 'Test' }), 'protected admin settings');
  assert.equal(ok(await admin.rpc('update_admin_display_name', { p_name: '  Test Admin  ' }), 'admin settings'), 'Test Admin');
  assert.equal(ok(await admin.from('profiles').select('full_name').eq('id', state.admin.id).single(), 'persisted setting').full_name,'Test Admin');
  ok(await learner.from('saved_mentors').insert({ learner_id: state.learner.id, mentor_id: state.mentor.id }), 'save mentor');
  const conversation = ok(await learner.from('conversations').insert({ learner_id: state.learner.id, mentor_id: state.mentor.id }).select('id').single(), 'conversation');
  ok(await learner.from('messages').insert({ conversation_id: conversation.id, sender_id: state.learner.id, content: 'Hello mentor' }), 'message');
  assert.equal(ok(await freshMentor.from('messages').select('content').eq('conversation_id', conversation.id), 'recipient read')[0].content,'Hello mentor');
  assert(ok(await freshMentor.from('notifications').select('id').eq('notification_type','message_received'), 'message notification').length > 0);
  assert.equal(ok(await anon.from('mentor_profiles').select('user_id,profiles!inner(id,full_name,avatar_url)').eq('user_id', state.mentor.id), 'public mentor').length,1);
  console.log('PASS administrator settings, saved mentors, mentor discovery, messages and notifications');

  const requested = ok(await learner.from('sessions').insert({ learner_id: state.learner.id, mentor_id: state.mentor.id,
    title: 'Review fixture', scheduled_date: new Date().toISOString() }).select('id').single(), 'second session');
  ok(await freshMentor.from('sessions').update({ status: 'accepted' }).eq('id', requested.id).select('id').single(), 'accept second session');
  ok(await freshMentor.from('sessions').update({ status: 'completed' }).eq('id', requested.id).select('id').single(), 'complete session');
  const review = ok(await learner.from('mentor_reviews').insert({ mentor_id: state.mentor.id, learner_id: state.learner.id,
    session_id: requested.id, rating: 4, review: 'Useful practice' }).select('id').single(), 'eligible learner rating');
  ok(await learner.from('mentor_reviews').update({ rating: 5 }).eq('id', review.id).select('id').single(), 'edit own rating');
  assert.equal(ok(await anon.rpc('get_mentor_rating_summary', { p_mentor_id: state.mentor.id }), 'rating summary').averageRating, 5);
  const freshApplicant = await account('New Applicant', 'mentor');
  const applicant = await sign(freshApplicant, state.password);
  const draft = ok(await applicant.from('mentor_applications').insert({ user_id: freshApplicant.id }).select('id').single(), 'create application draft');
  ok(await applicant.rpc('submit_mentor_application_with_skills', { application_id: draft.id, selected_skills: [{ skillId: 'skill-js', skillName: 'JavaScript' }] }), 'transactional submission');
  const pending = await admin.from('mentor_applications').select('id', { count: 'exact', head: true })
    .in('status', ['pending_verification', 'pending_admin_approval']);
  ok(pending, 'count applications awaiting review');
  const stats = ok(await admin.rpc('get_admin_dashboard_stats').single(), 'admin database totals');
  assert.equal(stats.pendingApplications, pending.count);
  assert.equal(stats.totalUsers, stats.totalLearners + stats.totalMentors + stats.totalAdmins);
  for (const db of [anon, applicant, learner]) denied(await db.rpc('get_admin_dashboard_stats'), 'admin-only totals');
  denied(await applicant.from('mentor_application_skills').insert({ application_id: draft.id,
    skill_id: 'skill-sql', skill_name: 'SQL' }).select('id'), 'closed application skill list');
  denied(await applicant.from('mentor_applications').update({ admin_approved: true }).eq('id', draft.id).select(), 'self approval');
  ok(await learner.from('profiles').update({ full_name: 'Public Learner' }).eq('id', state.learner.id).select('full_name').single(), 'own profile update');
  denied(await learner.from('profiles').update({ role: 'admin' }).eq('id', state.learner.id).select(), 'protected role');
  denied(await learner.rpc('admin_remove_user', { p_user_id: freshApplicant.id }), 'protected account removal');
  ok(await admin.rpc('admin_remove_user', { p_user_id: freshApplicant.id }), 'remove disposable account');
  assert.equal(ok(await admin.from('profiles').select('id').eq('id', freshApplicant.id), 'removed account').length, 0);
  const quota = await Promise.all(Array.from({ length: 12 }, () => other.rpc('reserve_ai_request', { p_endpoint: 'roadmap' })));
  assert.equal(quota.map(result => ok(result, 'reserve quota')).filter(Boolean).length, 10);
  denied(await other.from('ai_usage').update({ request_count: 0 }).eq('user_id', state.other.id).select(), 'alter quota');
  console.log('PASS completed sessions, reviews, rating aggregates, transactional mentor submission, protected roles, account removal and concurrent AI quota');
  console.log('PASS admin-only database totals, exact pending-review count and submitted skill immutability');
}
if (mode === 'prepare') await prepare();
else if (mode === 'verify') await verify();
else throw new Error('Choose prepare or verify');
