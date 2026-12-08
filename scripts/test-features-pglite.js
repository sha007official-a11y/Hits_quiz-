process.env.USE_PGLITE = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const app = require('../server');
const { query, queryOne, queryAll, closeDatabase } = require('../config/database');
const { deleteQuizPermanently } = require('../services/adminQuizService');

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = {};
  }

  _cookieHeader() {
    const entries = Object.entries(this.cookies);
    return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join('; ') : undefined;
  }

  async request(urlPath, { method = 'GET', body = null, headers = {}, redirect = 'manual' } = {}) {
    const reqHeaders = { ...headers };
    const cookie = this._cookieHeader();
    if (cookie) reqHeaders.Cookie = cookie;

    let fetchBody = body;
    if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
      reqHeaders['Content-Type'] = 'application/json';
      fetchBody = JSON.stringify(body);
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: fetchBody,
      redirect,
    });

    const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const line of rawCookies) {
      const first = line.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) this.cookies[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }

    const ct = res.headers.get('content-type') || '';
    const text = await res.text();
    let json = null;
    if (ct.includes('application/json')) {
      try {
        json = JSON.parse(text);
      } catch {
        // leave null
      }
    }
    return { status: res.status, headers: res.headers, text, json };
  }
}

async function run() {
  const adminUsername = process.env.ADMIN_USERNAME || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD || 'HITS@Admin2026!';
  let server;

  try {
    server = await new Promise((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
      s.on('error', reject);
    });
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Admin login + seed students + question set + questions
    const admin = new HttpClient(baseUrl);
    const health = await admin.request('/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.status, 'ok');

    const adminLogin = await admin.request('/api/admin/login', {
      method: 'POST',
      body: { username: adminUsername, password: adminPassword },
    });
    assert.strictEqual(adminLogin.status, 200, `Admin login failed: ${adminLogin.text}`);

    const setRes = await admin.request('/api/admin/question-sets', {
      method: 'POST',
      body: { title: 'Test Set Alpha', description: 'Per-question & deletion tests' },
    });
    assert.strictEqual(setRes.status, 201);
    const setId = setRes.json.set.id;

    const sampleQuestions = Array.from({ length: 5 }, (_, idx) => ({
      question_text: `Sample Question #${idx + 1}: What is ${idx + 2} + ${idx + 3}?`,
      option_a: String(idx + 5),
      option_b: String(idx + 6),
      option_c: String(idx + 7),
      option_d: String(idx + 8),
      correct_answer: 'A',
      marks: 2,
      question_set_id: setId,
    }));
    const approveRes = await admin.request('/api/admin/questions/approve', {
      method: 'POST',
      body: { questions: sampleQuestions, question_set_id: setId },
    });
    assert.strictEqual(approveRes.status, 201, `Approve questions failed: ${approveRes.text}`);

    const studentsInput = [
      { roll_number: '2201001', name: 'Alice Student', email: 'alice@test.local' },
      { roll_number: '2201002', name: 'Bob Student', email: 'bob@test.local' },
      { roll_number: '2201003', name: 'Charlie Student', email: 'charlie@test.local' },
    ];
    for (const st of studentsInput) {
      await query(
        `INSERT INTO students (roll_number, name, email, must_change_password, is_active)
         VALUES ($1, $2, $3, 1, 1)`,
        [st.roll_number, st.name, st.email]
      );
    }
    const { initializeMissingStudentCredentials, generateTemporaryPassword } = require('../services/studentAuthService');
    await initializeMissingStudentCredentials();

    const dbStudents = await queryAll('SELECT id, roll_number, name, email FROM students ORDER BY id ASC');
    assert.strictEqual(dbStudents.length, 3);

    async function loginAndUpdateStudent(st) {
      const cli = new HttpClient(baseUrl);
      const tempPw = generateTemporaryPassword(st.name, st.roll_number).password;
      const lr = await cli.request('/api/student/login', {
        method: 'POST',
        body: { email: st.email, password: tempPw },
      });
      assert.strictEqual(lr.status, 200, `Student login failed (${st.roll_number}): ${lr.text}`);
      const cp = await cli.request('/api/student/change-password', {
        method: 'POST',
        body: {
          newPassword: `StrongPass!${st.roll_number}`,
          confirmPassword: `StrongPass!${st.roll_number}`,
        },
      });
      assert.strictEqual(cp.status, 200, `Change password failed (${st.roll_number}): ${cp.text}`);
      const dash = await cli.request('/api/student/dashboard');
      assert.strictEqual(dash.status, 200);
      return cli;
    }

    const s1 = await loginAndUpdateStudent(dbStudents[0]);
    const s2 = await loginAndUpdateStudent(dbStudents[1]);
    const s3 = await loginAndUpdateStudent(dbStudents[2]);
    console.log('1. Setup (PGlite schema, admin auth, student auth, question bank): PASS');

    // 2. Timer config validation & defaults
    const badTimerZero = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Invalid Zero Timer Quiz',
        question_set_ids: [setId],
        total_questions: 3,
        timer_mode: 'per_question',
        per_question_seconds: 0,
        review_period_seconds: 180,
      },
    });
    assert.strictEqual(badTimerZero.status, 400);

    const badReviewSmall = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Invalid Small Review Quiz',
        question_set_ids: [setId],
        total_questions: 3,
        timer_mode: 'per_question',
        per_question_seconds: 60,
        review_period_seconds: 5,
      },
    });
    assert.strictEqual(badReviewSmall.status, 400);

    const badMode = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Invalid Mode Quiz',
        question_set_ids: [setId],
        total_questions: 3,
        timer_mode: 'magic_mode',
      },
    });
    assert.strictEqual(badMode.status, 400);

    // Default 60s / 180s quiz
    const quiz1Create = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Per-Question Default Quiz',
        description: 'Tests 60s per question + 180s review',
        question_set_ids: [setId],
        total_questions: 3,
        timer_mode: 'per_question',
        marks_per_question: 2,
      },
    });
    assert.strictEqual(quiz1Create.status, 201, quiz1Create.text);
    const quiz1 = quiz1Create.json.quiz;
    assert.strictEqual(quiz1.timer_mode, 'per_question');
    assert.strictEqual(quiz1.per_question_seconds, 60);
    assert.strictEqual(quiz1.review_period_seconds, 180);

    // Draft edit changes custom timer without affecting other quizzes
    const quiz2Draft = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Custom Timer Quiz Two',
        question_set_ids: [setId],
        total_questions: 2,
        timer_mode: 'per_question',
        per_question_seconds: 45,
        review_period_seconds: 120,
      },
    });
    assert.strictEqual(quiz2Draft.status, 201);
    const quiz2Id = quiz2Draft.json.quiz.id;

    const quiz2Edit = await admin.request(`/api/admin/quizzes/${quiz2Id}`, {
      method: 'PUT',
      body: {
        title: 'Custom Timer Quiz Two',
        question_set_ids: [setId],
        total_questions: 2,
        timer_mode: 'per_question',
        per_question_seconds: 30,
        review_period_seconds: 90,
        status: 'draft',
      },
    });
    assert.strictEqual(quiz2Edit.status, 200);
    assert.strictEqual(quiz2Edit.json.quiz.per_question_seconds, 30);
    assert.strictEqual(quiz2Edit.json.quiz.review_period_seconds, 90);

    // Verify legacy overall quiz creation & lifecycle still works
    const overallQuizRes = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: 'Legacy Overall Quiz',
        question_set_ids: [setId],
        total_questions: 2,
        duration_minutes: 10,
      },
    });
    assert.strictEqual(overallQuizRes.status, 201);
    assert.strictEqual(overallQuizRes.json.quiz.timer_mode, 'overall');
    const overallQuizId = overallQuizRes.json.quiz.id;

    // Publish all 3 quizzes, verify Close & Re-Publish regression on overall quiz
    for (const qId of [quiz1.id, quiz2Id, overallQuizId]) {
      const pRes = await admin.request(`/api/admin/quizzes/${qId}/status`, {
        method: 'PATCH',
        body: { status: 'published' },
      });
      assert.strictEqual(pRes.status, 200);
    }
    const closeOverall = await admin.request(`/api/admin/quizzes/${overallQuizId}/status`, {
      method: 'PATCH',
      body: { status: 'closed' },
    });
    assert.strictEqual(closeOverall.status, 200);
    const repubOverall = await admin.request(`/api/admin/quizzes/${overallQuizId}/status`, {
      method: 'PATCH',
      body: { status: 'published' },
    });
    assert.strictEqual(repubOverall.status, 200);

    console.log('2. Admin timer configuration, validation, draft edit, publish/close/republish: PASS');

    // 3. Per-Question Timer (60s), Isolation, Refresh, Advance Concurrency & Review (180s)
    const start1 = await s1.request(`/api/student/quizzes/${quiz1.id}/start`, { method: 'POST' });
    assert.strictEqual(start1.status, 201);
    const att1 = start1.json.attempt;
    assert.strictEqual(att1.timer_mode, 'per_question');
    assert.strictEqual(att1.per_question_seconds, 60);
    assert.strictEqual(att1.review_period_seconds, 180);
    assert.strictEqual(att1.current_phase, 'question');
    assert.strictEqual(att1.current_question_order, 1);
    assert(att1.phase_remaining_seconds >= 58 && att1.phase_remaining_seconds <= 60);
    assert.strictEqual(att1.questions.length, 1, 'Future questions must NOT be leaked in question phase');

    const assignedQRows = await queryAll(
      `SELECT eaq.question_order, eaq.question_id, q.correct_answer
       FROM exam_attempt_questions eaq
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1
       ORDER BY eaq.question_order ASC`,
      [att1.id]
    );
    assert.strictEqual(assignedQRows.length, 3);
    assert.strictEqual(att1.questions[0].question_id, assignedQRows[0].question_id);

    // Repeated API calls & refresh must NOT extend Q1 deadline
    const initialPhaseExp = att1.phase_expires_at;
    const reopen1 = await s1.request(`/api/student/quizzes/${quiz1.id}/start`, { method: 'POST' });
    assert.strictEqual(reopen1.status, 200);
    assert.strictEqual(reopen1.json.attempt.phase_expires_at, initialPhaseExp);

    // Cannot answer Q2 while on Q1 (skipping ahead blocked)
    const skipSave = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[1].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(skipSave.status, 409);

    // Cannot manually advance Q1 while unanswered
    const earlyUnansweredAdv = await s1.request(`/api/student/attempts/${att1.id}/advance`, {
      method: 'POST',
      body: { from_question_order: 1 },
    });
    assert.strictEqual(earlyUnansweredAdv.status, 409);

    // Cannot manually submit during question phase
    const prematureSub = await s1.request(`/api/student/attempts/${att1.id}/submit`, {
      method: 'POST',
      body: {},
    });
    assert.strictEqual(prematureSub.status, 409);

    // Simulate 60s expiry on Q1 with NO answer selected -> leaves Q1 unanswered & advances to Q2 with fresh 60s
    await query(
      `UPDATE exam_attempts
       SET phase_started_at = NOW() - INTERVAL '65 seconds',
           phase_expires_at = NOW() - INTERVAL '5 seconds'
       WHERE id = $1`,
      [att1.id]
    );
    const afterQ1Exp = await s1.request(`/api/student/attempts/${att1.id}`);
    assert.strictEqual(afterQ1Exp.status, 200);
    assert.strictEqual(afterQ1Exp.json.attempt.current_phase, 'question');
    assert.strictEqual(afterQ1Exp.json.attempt.current_question_order, 2);
    assert(afterQ1Exp.json.attempt.phase_remaining_seconds >= 54 && afterQ1Exp.json.attempt.phase_remaining_seconds <= 60);
    assert.strictEqual(afterQ1Exp.json.attempt.questions.length, 1);
    assert.strictEqual(afterQ1Exp.json.attempt.questions[0].question_id, assignedQRows[1].question_id);
    assert.strictEqual(afterQ1Exp.json.attempt.question_progress[0].is_answered, false);

    // Cannot go backward to edit Q1 during question phase
    const backwardSave = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[0].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(backwardSave.status, 409);

    // Save wrong answer on Q2, then fire concurrent duplicate POST /advance calls (must advance only once to Q3)
    const saveQ2 = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[1].question_id, selected_answer: 'B' },
    });
    assert.strictEqual(saveQ2.status, 200);

    const [advA, advB] = await Promise.all([
      s1.request(`/api/student/attempts/${att1.id}/advance`, {
        method: 'POST',
        body: { from_question_order: 2 },
      }),
      s1.request(`/api/student/attempts/${att1.id}/advance`, {
        method: 'POST',
        body: { from_question_order: 2 },
      }),
    ]);
    assert.strictEqual(advA.status, 200);
    assert.strictEqual(advB.status, 200);
    assert.strictEqual(advA.json.attempt.current_question_order, 3);
    assert.strictEqual(advB.json.attempt.current_question_order, 3);
    assert.strictEqual(advA.json.attempt.current_phase, 'question');
    assert(advA.json.attempt.phase_remaining_seconds >= 58 && advA.json.attempt.phase_remaining_seconds <= 60);

    // Simulate Q3 expiring unanswered -> transitions into 180s Review Period!
    await query(
      `UPDATE exam_attempts
       SET phase_started_at = NOW() - INTERVAL '65 seconds',
           phase_expires_at = NOW() - INTERVAL '5 seconds'
       WHERE id = $1`,
      [att1.id]
    );
    const reviewState = await s1.request(`/api/student/attempts/${att1.id}`);
    assert.strictEqual(reviewState.status, 200);
    assert.strictEqual(reviewState.json.attempt.current_phase, 'review');
    assert.strictEqual(reviewState.json.attempt.review_period_seconds, 180);
    assert(reviewState.json.attempt.phase_remaining_seconds >= 174 && reviewState.json.attempt.phase_remaining_seconds <= 180);
    assert.strictEqual(reviewState.json.attempt.questions.length, 3, 'All questions must be accessible during review');
    assert.strictEqual(reviewState.json.attempt.questions[0].selected_answer, null);
    assert.strictEqual(reviewState.json.attempt.questions[1].selected_answer, 'B');
    assert.strictEqual(reviewState.json.attempt.questions[2].selected_answer, null);

    // Check admin overview dashboard remains accurate
    const adminDash = await admin.request('/api/admin/dashboard');
    assert.strictEqual(adminDash.status, 200);

    // During review: answer Q1 correctly, update Q2 to correct answer, leave Q3 unanswered, and manually submit
    const revSave1 = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[0].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(revSave1.status, 200);
    const revSave2 = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[1].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(revSave2.status, 200);

    const sub1 = await s1.request(`/api/student/attempts/${att1.id}/submit`, { method: 'POST', body: {} });
    assert.strictEqual(sub1.status, 200);
    assert.strictEqual(sub1.json.attempt.status, 'submitted');

    // Post-submission answer edit blocked & duplicate submit idempotent
    const postSubEdit = await s1.request(`/api/student/attempts/${att1.id}/answer`, {
      method: 'POST',
      body: { question_id: assignedQRows[2].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(postSubEdit.status, 409);
    const dupSub = await s1.request(`/api/student/attempts/${att1.id}/submit`, { method: 'POST', body: {} });
    assert.strictEqual(dupSub.status, 200);
    assert.strictEqual(dupSub.json.alreadySubmitted, true);

    const s1Result = await queryOne('SELECT correct_count, unanswered_count, marks_obtained FROM exam_results WHERE attempt_id = $1', [att1.id]);
    assert.strictEqual(s1Result.correct_count, 2);
    assert.strictEqual(s1Result.unanswered_count, 1);
    assert.strictEqual(Number(s1Result.marks_obtained), 4);
    console.log('3. Per-question 60s flow, lock/skip prevention, concurrency, 180s review, manual submit: PASS');

    // 4. Closed-browser / review expiry -> admin lazy auto-submit + violation expiry guard
    const start2 = await s2.request(`/api/student/quizzes/${quiz1.id}/start`, { method: 'POST' });
    assert.strictEqual(start2.status, 201);
    const att2 = start2.json.attempt;
    await s2.request(`/api/student/attempts/${att2.id}/answer`, {
      method: 'POST',
      body: { question_id: att2.questions[0].question_id, selected_answer: 'A' },
    });

    // Simulate student closing browser and total time (3 * 60s + 180s = 360s) fully elapsing!
    await query(
      `UPDATE exam_attempts
       SET started_at = NOW() - INTERVAL '400 seconds',
           phase_started_at = NOW() - INTERVAL '400 seconds',
           phase_expires_at = NOW() - INTERVAL '340 seconds',
           expires_at = NOW() - INTERVAL '40 seconds'
       WHERE id = $1`,
      [att2.id]
    );

    // Late violation after expiry must finalize as auto_submitted, NOT cancelled!
    const lateViolation = await s2.request(`/api/student/attempts/${att2.id}/violation`, {
      method: 'POST',
      body: { violation_type: 'tab_switch', severity: 'confirmed' },
    });
    assert.strictEqual(lateViolation.status, 200);
    assert.strictEqual(lateViolation.json.attempt_status, 'auto_submitted');

    // Student 3 starts Quiz 1, leaves browser closed past expiry; Admin Results endpoint reconciles & auto-submits!
    const start3 = await s3.request(`/api/student/quizzes/${quiz1.id}/start`, { method: 'POST' });
    assert.strictEqual(start3.status, 201);
    const att3 = start3.json.attempt;
    await s3.request(`/api/student/attempts/${att3.id}/answer`, {
      method: 'POST',
      body: { question_id: att3.questions[0].question_id, selected_answer: 'A' },
    });
    await query(
      `UPDATE exam_attempts
       SET started_at = NOW() - INTERVAL '400 seconds',
           phase_started_at = NOW() - INTERVAL '400 seconds',
           phase_expires_at = NOW() - INTERVAL '340 seconds',
           expires_at = NOW() - INTERVAL '40 seconds'
       WHERE id = $1`,
      [att3.id]
    );

    const adminResBeforeDel = await admin.request(`/api/admin/results?quizId=${quiz1.id}`);
    assert.strictEqual(adminResBeforeDel.status, 200);
    assert.strictEqual(adminResBeforeDel.json.results.length, 3);
    const s3Row = adminResBeforeDel.json.results.find((r) => r.attempt_id === att3.id);
    assert.strictEqual(s3Row.attempt_status, 'auto_submitted');
    assert.strictEqual(Number(s3Row.marks_obtained), 2);
    console.log('4. Serverless offline expiry, violation guard, admin lazy auto-submission: PASS');

    // 5. Quiz 2 + Overall Quiz completions for cross-quiz deletion isolation tests
    // Quiz 2 review-expiry auto-submission test (Bob answers in review, then 120s review expires)
    const s2Quiz2 = await s2.request(`/api/student/quizzes/${quiz2Id}/start`, { method: 'POST' });
    assert.strictEqual(s2Quiz2.status, 201);
    const q2AttemptId = s2Quiz2.json.attempt.id;
    await query(
      `UPDATE exam_attempts
       SET current_phase = 'review',
           current_question_order = 2,
           phase_started_at = NOW() - INTERVAL '125 seconds',
           phase_expires_at = NOW() - INTERVAL '5 seconds',
           review_started_at = NOW() - INTERVAL '125 seconds',
           review_expires_at = NOW() - INTERVAL '5 seconds',
           expires_at = NOW() - INTERVAL '5 seconds'
       WHERE id = $1`,
      [q2AttemptId]
    );
    const reviewExpiredFetch = await s2.request(`/api/student/attempts/${q2AttemptId}`);
    assert.strictEqual(reviewExpiredFetch.status, 200);
    assert.strictEqual(reviewExpiredFetch.json.attempt.status, 'auto_submitted');

    const postReviewExpSave = await s2.request(`/api/student/attempts/${q2AttemptId}/answer`, {
      method: 'POST',
      body: { question_id: s2Quiz2.json.attempt.questions[0].question_id, selected_answer: 'A' },
    });
    assert.strictEqual(postReviewExpSave.status, 409);

    const s1Overall = await s1.request(`/api/student/quizzes/${overallQuizId}/start`, { method: 'POST' });
    assert.strictEqual(s1Overall.status, 201);
    assert.strictEqual(s1Overall.json.attempt.questions.length, 2);
    const s1OverallSub = await s1.request(`/api/student/attempts/${s1Overall.json.attempt.id}/submit`, {
      method: 'POST',
      body: {
        answers: [{ question_id: s1Overall.json.attempt.questions[0].question_id, selected_answer: 'A' }],
      },
    });
    assert.strictEqual(s1OverallSub.status, 200);
    assert.strictEqual(s1OverallSub.json.attempt.status, 'submitted');

    // Security: Student must NEVER be able to call admin deletion routes
    const studentTryDelRes = await s1.request(`/api/admin/results/quiz/${quiz1.id}`, { method: 'DELETE' });
    assert(studentTryDelRes.status === 401 || studentTryDelRes.status === 403);
    const studentTryDelQuiz = await s1.request(`/api/admin/quizzes/${quiz1.id}`, {
      method: 'DELETE',
      body: { confirm_title: quiz1.title },
    });
    assert(studentTryDelQuiz.status === 401 || studentTryDelQuiz.status === 403);

    // Feature 1B: Validation rejects deleting selected student NOT in target quiz
    const bobId = dbStudents.find((s) => s.roll_number === '2201002').id;
    const aliceId = dbStudents.find((s) => s.roll_number === '2201001').id;

    // Put student 1 into overallQuiz only test: Alice has NO attempt in quiz2Id
    const invalidSelRes = await admin.request(`/api/admin/results/quiz/${quiz2Id}/selected`, {
      method: 'DELETE',
      body: { student_ids: [aliceId, bobId] },
    });
    assert.strictEqual(invalidSelRes.status, 400);

    // Delete ONLY Bob's result from Quiz 1
    const delSelQuiz1 = await admin.request(`/api/admin/results/quiz/${quiz1.id}/selected`, {
      method: 'DELETE',
      body: { student_ids: [bobId] },
    });
    assert.strictEqual(delSelQuiz1.status, 200, delSelQuiz1.text);
    assert.strictEqual(delSelQuiz1.json.deleted_students, 1);

    // Verify Bob still has Quiz 2 result & student account, Quiz 1 still has Alice & Charlie, CSV updated!
    const bobInQuiz2 = await admin.request(`/api/admin/results?quizId=${quiz2Id}`);
    assert.strictEqual(bobInQuiz2.json.results.length, 1);
    assert.strictEqual(bobInQuiz2.json.results[0].student_id, bobId);

    const csvAfterSel = await admin.request(`/api/admin/results/export?quizId=${quiz1.id}`);
    assert.strictEqual(csvAfterSel.status, 200);
    assert(csvAfterSel.text.includes('Alice Student'));
    assert(csvAfterSel.text.includes('Charlie Student'));
    assert(!csvAfterSel.text.includes('Bob Student'));

    // Feature 1A: Delete ALL remaining results for Quiz 1
    const delAllQuiz1 = await admin.request(`/api/admin/results/quiz/${quiz1.id}`, {
      method: 'DELETE',
    });
    assert.strictEqual(delAllQuiz1.status, 200);
    assert.strictEqual(delAllQuiz1.json.deleted_attempts, 2);

    const quiz1AfterDelAll = await admin.request(`/api/admin/results?quizId=${quiz1.id}`);
    assert.strictEqual(quiz1AfterDelAll.json.results.length, 0);
    const csvAfterAll = await admin.request(`/api/admin/results/export?quizId=${quiz1.id}`);
    assert(!csvAfterAll.text.includes('Alice Student'));
    assert(!csvAfterAll.text.includes('Charlie Student'));

    // Repeated delete fails cleanly with 400 (no duplicate crash), students & Quiz 1 & Question Bank intact!
    const repeatDelAll = await admin.request(`/api/admin/results/quiz/${quiz1.id}`, { method: 'DELETE' });
    assert.strictEqual(repeatDelAll.status, 400);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM students')).c, 3);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM questions')).c, 5);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM quizzes WHERE id = $1', [quiz1.id])).c, 1);
    console.log('5. Result deletion (selected + all, cross-quiz safety, CSV export, student/quiz preservation): PASS');

    // 6. Feature 2: Permanent Quiz Deletion (active attempt block, wrong confirmation block, TX rollback, cleanup)
    // Start active attempt by Alice on Quiz 2 -> deletion MUST be blocked (409)
    const aliceActiveQuiz2 = await s1.request(`/api/student/quizzes/${quiz2Id}/start`, { method: 'POST' });
    assert.strictEqual(aliceActiveQuiz2.status, 201);

    const blockedQuizDel = await admin.request(`/api/admin/quizzes/${quiz2Id}`, {
      method: 'DELETE',
      body: { confirm_title: 'Custom Timer Quiz Two' },
    });
    assert.strictEqual(blockedQuizDel.status, 409, `Expected active attempt block 409, got ${blockedQuizDel.status}`);

    // Wrong confirm_title blocked (400)
    const wrongConfirmDel = await admin.request(`/api/admin/quizzes/${quiz2Id}`, {
      method: 'DELETE',
      body: { confirm_title: 'Wrong Name' },
    });
    assert.strictEqual(wrongConfirmDel.status, 400);

    // Expire Alice's attempt on Quiz 2 so 0 active attempts exist -> now permanent delete succeeds cleanly!
    await query(
      `UPDATE exam_attempts
       SET started_at = NOW() - INTERVAL '300 seconds',
           phase_started_at = NOW() - INTERVAL '300 seconds',
           phase_expires_at = NOW() - INTERVAL '270 seconds',
           expires_at = NOW() - INTERVAL '150 seconds'
       WHERE id = $1`,
      [aliceActiveQuiz2.json.attempt.id]
    );

    const delQuiz2Res = await admin.request(`/api/admin/quizzes/${quiz2Id}`, {
      method: 'DELETE',
      body: { confirm_title: 'Custom Timer Quiz Two' },
    });
    assert.strictEqual(delQuiz2Res.status, 200, delQuiz2Res.text);
    assert.strictEqual(delQuiz2Res.json.deleted_attempts, 2);

    // Confirm all Quiz 2 records removed while questions, students, and Quiz 1 & Overall Quiz remain untouched!
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM quizzes WHERE id = $1', [quiz2Id])).c, 0);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM exam_attempts WHERE quiz_id = $1', [quiz2Id])).c, 0);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM exam_results WHERE quiz_id = $1', [quiz2Id])).c, 0);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM quiz_questions WHERE quiz_id = $1', [quiz2Id])).c, 0);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM quiz_question_sets WHERE quiz_id = $1', [quiz2Id])).c, 0);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM questions')).c, 5);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM question_sets WHERE id = $1', [setId])).c, 1);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM students')).c, 3);
    assert.strictEqual((await queryOne('SELECT COUNT(*)::int AS c FROM exam_results WHERE quiz_id = $1', [overallQuizId])).c, 1);

    // Transaction rollback check via bad confirm inside TX / DB check
    let rollbackCaught = false;
    try {
      await deleteQuizPermanently(999999, { confirmTitle: 'Ghost' });
    } catch (err) {
      rollbackCaught = err.status === 404;
    }
    assert.strictEqual(rollbackCaught, true);

    console.log('6. Permanent quiz deletion (active-attempt block, exact-name confirm, cascade cleanup, preservation): PASS');
    console.log('ALL LOCAL FEATURE & REGRESSION TESTS PASSED!');
  } finally {
    if (server) {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await new Promise((resolve) => server.close(resolve));
    }
    await closeDatabase();
  }
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
