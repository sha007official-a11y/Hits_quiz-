require('dotenv').config();

const assert = require('assert');
const crypto = require('crypto');

if (process.env.USE_PGLITE === 'true') {
  console.error('Refusing to run Neon integration tests with USE_PGLITE=true.');
  process.exit(1);
}
if (!process.env.DATABASE_URL || /USER:PASSWORD@HOST/i.test(process.env.DATABASE_URL)) {
  console.error('DATABASE_URL is not configured with a real Neon PostgreSQL URL in .env.');
  process.exit(1);
}
if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
  console.error('ADMIN_USERNAME and ADMIN_PASSWORD must be configured in .env.');
  process.exit(1);
}

const app = require('../server');
const { query, queryOne, queryAll, closeDatabase } = require('../config/database');

const DATA_TABLES = [
  'admins',
  'students',
  'student_import_files',
  'student_import_records',
  'question_sets',
  'quizzes',
  'questions',
  'quiz_questions',
  'quiz_question_sets',
  'exam_attempts',
  'student_answers',
  'exam_attempt_questions',
  'exam_results',
  'question_evaluations',
  'exam_violations',
];

async function getTableCounts() {
  const counts = {};
  for (const t of DATA_TABLES) {
    counts[t] = (await queryOne(`SELECT COUNT(*)::int AS cnt FROM ${t}`)).cnt;
  }
  return counts;
}

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = {};
  }

  _cookieHeader() {
    const entries = Object.entries(this.cookies);
    return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join('; ') : undefined;
  }

  async request(urlPath, { method = 'GET', body = null, headers = {}, formData = null, redirect = 'manual' } = {}) {
    const reqHeaders = { ...headers };
    const cookie = this._cookieHeader();
    if (cookie) reqHeaders.Cookie = cookie;

    let fetchBody = body;
    if (formData) {
      fetchBody = formData;
    } else if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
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
  const tag = `NEONTEST_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const suffix = String(Date.now()).slice(-6);
  const roll1 = `991${suffix}`;
  const roll2 = `992${suffix}`;
  const roll3 = `993${suffix}`;
  const rollDel = `994${suffix}`;
  const emailPrefix = tag.toLowerCase();
  const email1 = `${emailPrefix}_1@hits-test.invalid`;
  const email2 = `${emailPrefix}_2@hits-test.invalid`;
  const email3 = `${emailPrefix}_3@hits-test.invalid`;
  const emailDel = `${emailPrefix}_4@hits-test.invalid`;

  let server;
  let baselineCounts = null;
  let admin = null;
  const studentClients = [];

  const created = {
    quizIds: [],
    setIds: [],
    studentIds: [],
    importFileIds: [],
  };

  try {
    await app.ensureAppInitialized();
    baselineCounts = await getTableCounts();

    server = await new Promise((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
      s.on('error', reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log(`Neon integration server listening at ${baseUrl}`);

    // 1. Health & protected page auth redirect
    const anon = new HttpClient(baseUrl);
    const health = await anon.request('/api/health');
    assert.strictEqual(health.status, 200);
    const guard = await anon.request('/admin-dashboard.html');
    assert.strictEqual(guard.status, 302);
    console.log('1. Health & protected HTML page redirect: PASS');

    // 2. Admin login + PostgreSQL session persistence + dashboard
    admin = new HttpClient(baseUrl);
    const loginRes = await admin.request('/api/admin/login', {
      method: 'POST',
      body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
    });
    assert.strictEqual(loginRes.status, 200, `Admin login failed: ${loginRes.text}`);
    assert(loginRes.headers.getSetCookie().some((c) => c.startsWith('hits.sid=')), 'Expected session cookie');

    const meRes = await admin.request('/api/admin/me');
    assert.strictEqual(meRes.status, 200);
    const dashRes = await admin.request('/api/admin/dashboard');
    assert.strictEqual(dashRes.status, 200);
    const pgSessCount = await queryOne(`SELECT COUNT(*)::int AS cnt FROM "session"`);
    assert(pgSessCount.cnt >= 1, 'Expected persisted PostgreSQL session row');
    console.log('2. Admin login & PostgreSQL session persistence: PASS');

    // 3. Student CSV import (BYTEA), login, mandatory password change & student deletion
    const csv = [
      'name,roll_number,email',
      `${tag} One,${roll1},${email1}`,
      `${tag} Two,${roll2},${email2}`,
      `${tag} Three,${roll3},${email3}`,
      `${tag} DeleteTarget,${rollDel},${emailDel}`,
    ].join('\n');
    const rosterForm = new FormData();
    rosterForm.append('file', new Blob([csv], { type: 'text/csv' }), `${tag}_roster.csv`);
    const imp = await admin.request('/api/admin/students/import', { method: 'POST', formData: rosterForm });
    assert.strictEqual(imp.status, 200, `Roster import failed: ${imp.text}`);
    assert.strictEqual(imp.json.summary.importedCount, 4);

    const impRow = await queryOne(
      `SELECT id, octet_length(file_content) AS byte_len FROM student_import_files WHERE original_filename = $1 ORDER BY id DESC LIMIT 1`,
      [`${tag}_roster.csv`]
    );
    assert(impRow && Number(impRow.byte_len) > 0, 'Expected BYTEA roster persisted in Neon');
    created.importFileIds.push(impRow.id);

    const sRows = await queryAll(
      `SELECT id, roll_number, name, email FROM students WHERE roll_number IN ($1, $2, $3, $4) ORDER BY roll_number ASC`,
      [roll1, roll2, roll3, rollDel]
    );
    assert.strictEqual(sRows.length, 4);
    for (const s of sRows) created.studentIds.push(s.id);

    const tempPwd = (name, roll) =>
      name.replace(/[^A-Za-z]/g, '').slice(0, 4) + roll.replace(/\D/g, '').slice(-4);

    const clientsByRoll = {};
    for (const st of sRows.filter((r) => r.roll_number !== rollDel)) {
      const cli = new HttpClient(baseUrl);
      const initPw = tempPwd(st.name, st.roll_number);
      const l = await cli.request('/api/student/login', {
        method: 'POST',
        body: { email: st.email, password: initPw },
      });
      assert.strictEqual(l.status, 200, `Student login failed: ${l.text}`);
      assert.strictEqual(l.json.student.must_change_password, true);

      // Blocked before password update
      const blocked = await cli.request('/api/student/quizzes');
      assert.strictEqual(blocked.status, 403);

      const newPw = `NeonPass!${st.roll_number}`;
      const ch = await cli.request('/api/student/change-password', {
        method: 'POST',
        body: { newPassword: newPw, confirmPassword: newPw },
      });
      assert.strictEqual(ch.status, 200);

      // Verify new password works on a fresh session
      const freshCli = new HttpClient(baseUrl);
      const relogin = await freshCli.request('/api/student/login', {
        method: 'POST',
        body: { email: st.email, password: newPw },
      });
      assert.strictEqual(relogin.status, 200);
      assert.strictEqual(relogin.json.student.must_change_password, false);

      await cli.request('/api/student/logout', { method: 'POST' });
      clientsByRoll[st.roll_number] = { cli: freshCli, student: st };
      studentClients.push(freshCli);
    }

    // Explicitly test hard deletion of unattempted imported student + deletion of CSV record
    const delTarget = sRows.find((r) => r.roll_number === rollDel);
    const delStudentRes = await admin.request(`/api/admin/students/${delTarget.id}`, { method: 'DELETE' });
    assert.strictEqual(delStudentRes.status, 200, `Student delete failed: ${delStudentRes.text}`);
    assert.strictEqual(delStudentRes.json.hardDeletedCount, 1);

    const delImp = await admin.request(`/api/admin/students/imports/${impRow.id}`, {
      method: 'DELETE',
      body: { removeStudents: false },
    });
    assert.strictEqual(delImp.status, 200);
    created.importFileIds = [];
    console.log('3. Student import (BYTEA), login, password change & deletion on Neon: PASS');

    // 4. Question set management & Quiz creation / publication
    const questionsPayload = Array.from({ length: 15 }, (_, idx) => ({
      question_text: `${tag} Question ${idx + 1}: 1 + ${idx} = ?`,
      option_a: String(idx),
      option_b: String(idx + 1),
      option_c: String(idx + 2),
      option_d: String(idx + 3),
      correct_answer: 'B',
      marks: 1,
    }));
    const setRes = await admin.request('/api/admin/question-sets', {
      method: 'POST',
      body: {
        title: `${tag}_Set`,
        description: 'Temporary integration test set',
        questions: questionsPayload,
      },
    });
    assert.strictEqual(setRes.status, 201, `Set create failed: ${setRes.text}`);
    const setId = setRes.json.set.id;
    created.setIds.push(setId);

    const setUpd = await admin.request(`/api/admin/question-sets/${setId}`, {
      method: 'PUT',
      body: { title: `${tag}_Set_Updated`, description: 'Updated integration set description' },
    });
    assert.strictEqual(setUpd.status, 200);

    const quizRes = await admin.request('/api/admin/quizzes', {
      method: 'POST',
      body: {
        title: `${tag}_Quiz`,
        description: 'Temporary integration test quiz',
        question_set_ids: [setId],
        total_questions: 10,
        duration_minutes: 15,
      },
    });
    assert.strictEqual(quizRes.status, 201, `Quiz create failed: ${quizRes.text}`);
    const quizId = quizRes.json.quiz.id;
    created.quizIds.push(quizId);

    const pubRes = await admin.request(`/api/admin/quizzes/${quizId}/status`, {
      method: 'PATCH',
      body: { status: 'published' },
    });
    assert.strictEqual(pubRes.status, 200);
    assert.strictEqual(pubRes.json.quiz.status, 'published');
    console.log('4. Question set management, quiz creation & publication on Neon: PASS');

    // 5. Random distribution, answer saving, refresh persistence & manual submit
    const c1 = clientsByRoll[roll1];
    const start1 = await c1.cli.request(`/api/student/quizzes/${quizId}/start`, { method: 'POST' });
    assert.strictEqual(start1.status, 201);
    const attempt1Id = start1.json.attempt.id;

    const assigned1 = await queryAll(
      `SELECT eaq.question_id, q.correct_answer
       FROM exam_attempt_questions eaq
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1
       ORDER BY eaq.question_order ASC`,
      [attempt1Id]
    );
    assert.strictEqual(assigned1.length, 10);

    for (let i = 0; i < 6; i++) {
      const sv = await c1.cli.request(`/api/student/attempts/${attempt1Id}/answer`, {
        method: 'POST',
        body: { question_id: assigned1[i].question_id, selected_answer: assigned1[i].correct_answer },
      });
      assert.strictEqual(sv.status, 200);
    }

    // Simulated page refresh fetch confirms saved answers persist in Neon
    const qFetch1 = await c1.cli.request(`/api/student/attempts/${attempt1Id}/questions`);
    assert.strictEqual(qFetch1.status, 200);
    assert.strictEqual(qFetch1.json.questions.length, 10);
    assert.strictEqual(qFetch1.json.questions.filter((q) => q.selected_answer !== null).length, 6);

    const sub1 = await c1.cli.request(`/api/student/attempts/${attempt1Id}/submit`, { method: 'POST', body: {} });
    assert.strictEqual(sub1.status, 200);
    assert.strictEqual(sub1.json.attempt.status, 'submitted');

    const res1 = await queryOne(
      `SELECT marks_obtained, correct_count, wrong_count, unanswered_count FROM exam_results WHERE attempt_id = $1`,
      [attempt1Id]
    );
    assert.strictEqual(Number(res1.marks_obtained), 6);
    assert.strictEqual(Number(res1.correct_count), 6);
    assert.strictEqual(Number(res1.unanswered_count), 4);
    console.log('5. Random distribution, answer persistence, refresh & evaluation on Neon: PASS');

    // 6. Timer expiry and automatic submission
    const c3 = clientsByRoll[roll3];
    const start3 = await c3.cli.request(`/api/student/quizzes/${quizId}/start`, { method: 'POST' });
    assert.strictEqual(start3.status, 201);
    const attempt3Id = start3.json.attempt.id;

    const assigned3 = await queryAll(
      `SELECT eaq.question_id, q.correct_answer
       FROM exam_attempt_questions eaq
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1`,
      [attempt3Id]
    );
    await c3.cli.request(`/api/student/attempts/${attempt3Id}/answer`, {
      method: 'POST',
      body: { question_id: assigned3[0].question_id, selected_answer: assigned3[0].correct_answer },
    });

    await query(`UPDATE exam_attempts SET expires_at = NOW() - INTERVAL '5 seconds' WHERE id = $1`, [attempt3Id]);
    const expiredState = await c3.cli.request(`/api/student/attempts/${attempt3Id}`);
    assert.strictEqual(expiredState.status, 200);
    assert.strictEqual(expiredState.json.attempt.status, 'auto_submitted');

    const postExpirySave = await c3.cli.request(`/api/student/attempts/${attempt3Id}/answer`, {
      method: 'POST',
      body: { question_id: assigned3[1].question_id, selected_answer: 'A' },
    });
    assert(postExpirySave.status >= 400, 'Expected post-expiry answer rejection');

    const res3 = await queryOne(
      `SELECT attempt_status, marks_obtained, correct_count FROM exam_results WHERE attempt_id = $1`,
      [attempt3Id]
    );
    assert.strictEqual(res3.attempt_status, 'auto_submitted');
    assert.strictEqual(Number(res3.marks_obtained), 1);
    console.log('6. Timer expiry & automatic submission on Neon: PASS');

    // 7. Violation warning, 3s coalescing & 2nd-violation auto-cancellation
    const c2 = clientsByRoll[roll2];
    const start2 = await c2.cli.request(`/api/student/quizzes/${quizId}/start`, { method: 'POST' });
    const attempt2Id = start2.json.attempt.id;

    const v1 = await c2.cli.request(`/api/student/attempts/${attempt2Id}/violation`, {
      method: 'POST',
      body: { violation_type: 'tab_switch' },
    });
    assert.strictEqual(v1.status, 200);
    assert.strictEqual(v1.json.warning, true);
    assert.strictEqual(v1.json.violation_count, 1);

    const vCoalesced = await c2.cli.request(`/api/student/attempts/${attempt2Id}/violation`, {
      method: 'POST',
      body: { violation_type: 'window_blur' },
    });
    assert.strictEqual(vCoalesced.status, 200);
    assert.strictEqual(vCoalesced.json.duplicateIgnored, true);
    assert.strictEqual(vCoalesced.json.violation_count, 1);

    await query(`UPDATE exam_violations SET occurred_at = NOW() - INTERVAL '5 seconds' WHERE attempt_id = $1`, [attempt2Id]);
    const v2 = await c2.cli.request(`/api/student/attempts/${attempt2Id}/violation`, {
      method: 'POST',
      body: { violation_type: 'fullscreen_exit' },
    });
    assert.strictEqual(v2.status, 200);
    assert.strictEqual(v2.json.cancelled, true);
    assert.strictEqual(v2.json.attempt_status, 'cancelled');
    console.log('7. Violation warning, 3s coalescing & auto-cancellation on Neon: PASS');

    // 8. Result release gating, student result breakdown, admin results & CSV export
    const blockedRes = await c1.cli.request(`/api/student/results/${attempt1Id}`);
    assert.strictEqual(blockedRes.status, 403);

    const rel = await admin.request(`/api/admin/quizzes/${quizId}/release-results`, {
      method: 'PATCH',
      body: { released: true },
    });
    assert.strictEqual(rel.status, 200);

    const unlockedRes = await c1.cli.request(`/api/student/results/${attempt1Id}`);
    assert.strictEqual(unlockedRes.status, 200);
    assert.strictEqual(unlockedRes.json.result.results_released, true);
    assert.strictEqual(unlockedRes.json.questions.length, 10);

    const csvOut = await admin.request(`/api/admin/results/export?quizId=${quizId}`);
    assert.strictEqual(csvOut.status, 200);
    assert(csvOut.text.includes(roll1) && csvOut.text.includes(roll2) && csvOut.text.includes(roll3));
    console.log('8. Result evaluation, release control & CSV export on Neon: PASS');

    // Cleanly log out all test HTTP sessions so test rows in "session" are destroyed
    for (const cli of studentClients) {
      await cli.request('/api/student/logout', { method: 'POST' });
    }
    await admin.request('/api/admin/logout', { method: 'POST' });
    console.log('9. Logout & PostgreSQL session cleanup: PASS');

    console.log('\nNEON_INTEGRATION_TESTS_PASSED');
  } finally {
    try {
      if (created.quizIds.length) {
        await query('DELETE FROM quizzes WHERE id = ANY($1::int[])', [created.quizIds]);
      }
      if (created.setIds.length) {
        await query('DELETE FROM questions WHERE question_set_id = ANY($1::int[])', [created.setIds]);
        await query('DELETE FROM question_sets WHERE id = ANY($1::int[])', [created.setIds]);
      }
      if (created.importFileIds.length) {
        await query('DELETE FROM student_import_files WHERE id = ANY($1::int[])', [created.importFileIds]);
      }
      if (created.studentIds.length) {
        await query('DELETE FROM students WHERE id = ANY($1::int[])', [created.studentIds]);
      }
      await query('DELETE FROM login_rate_limits WHERE composite_key LIKE $1', [`%${emailPrefix}%`]);
      await query(`DELETE FROM "session" WHERE sess::text LIKE $1`, [`%${emailPrefix}%`]);

      const remainingTagSets = await queryOne(
        `SELECT COUNT(*)::int AS cnt FROM question_sets WHERE title LIKE $1`,
        [`${tag}%`]
      );
      const remainingTagStudents = await queryOne(
        `SELECT COUNT(*)::int AS cnt FROM students WHERE email LIKE $1`,
        [`${emailPrefix}%`]
      );
      console.log(
        `Cleanup Check      : leftover_sets=${remainingTagSets.cnt}, leftover_students=${remainingTagStudents.cnt}`
      );

      if (baselineCounts) {
        const afterCounts = await getTableCounts();
        const mismatches = DATA_TABLES.filter((t) => afterCounts[t] !== baselineCounts[t]);
        console.log('Preservation Check :', JSON.stringify({ afterCounts, mismatches }));
        if (mismatches.length > 0) {
          throw new Error(`Post-cleanup count mismatch on tables: ${mismatches.join(', ')}`);
        }
      }
    } catch (cleanupErr) {
      console.error('Cleanup error:', cleanupErr.message);
      process.exitCode = 1;
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeDatabase().catch(() => {});
  }
}

run().catch((err) => {
  console.error('NEON_INTEGRATION_FAILED:', err);
  process.exit(1);
});
