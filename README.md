# HITS Secure Quiz Portal

A secure online examination portal for **Hindustan Institute of Technology and Science (HITS)** students and faculty.

> **Current Stage:** Phase 4.10 – Vercel + Neon PostgreSQL Migration (`feature/vercel-neon-migration` branch: stateless Express serverless handler via `api/index.js`, async `pg` PostgreSQL driver with transactions and `SELECT ... FOR UPDATE` row locking, `connect-pg-simple` session store, PostgreSQL login rate limiting, and in-memory `multer` uploads with `BYTEA` import history retention).

## Technology Stack

- **Frontend:** HTML, CSS, Vanilla JavaScript
- **Backend:** Node.js, Express.js (`api/index.js` + `vercel.json` for Vercel Serverless), `express-session`, `connect-pg-simple`, `bcrypt`, `multer` (memoryStorage), `csv-parse`, `xlsx`, `pdf-parse`, `mammoth`
- **Database:** PostgreSQL (`pg` + Neon PostgreSQL in production; `@electric-sql/pglite` supported locally in development/test when `USE_PGLITE=true`)
- **Configuration:** `dotenv`

## Project Structure

```text
Quiz for DevOps/
├── api/
│   └── index.js           # Vercel Serverless entry exporting the Express application
├── config/
│   ├── database.js        # PostgreSQL Pool, transaction helper, and schema initialization
│   └── sessionStore.js    # PostgreSQL express-session store (connect-pg-simple)
├── middleware/
│   ├── authMiddleware.js  # Admin and student session authentication guards
│   ├── errorHandler.js    # Centralized API 404 and JSON/server error handling
│   ├── rateLimitMiddleware.js # PostgreSQL-backed sliding-window login rate limiter
│   └── uploadMiddleware.js # 4 MB in-memory multer uploads (Vercel-compatible)
├── public/
│   ├── css/
│   │   └── style.css      # Mobile-first responsive styles (white & dark blue theme)
│   ├── js/
│   │   └── main.js        # Responsive navigation toggle and portal notice handling
│   └── index.html         # Portal homepage
├── routes/
│   └── healthRoutes.js    # Health-check API route (/api/health)
├── services/
│   └── quizDistributionService.js # Backend question selection & option order randomization
├── .env.example           # Example environment variables template
├── .gitignore
├── package.json
├── README.md
├── server.js              # Express application (exports app; listens only when run directly)
└── vercel.json            # Vercel Node serverless configuration routing traffic via Express
```

## Required Software

- **Node.js** (v20 or later; verified on v24.15.0)
- **npm** (included with Node.js)
- **PostgreSQL / Neon** (`DATABASE_URL` in production; or set `USE_PGLITE=true` locally in development/test)

## Installation & Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and update values as needed:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Default environment variables:

- `PORT=5000`
- `NODE_ENV=development`
- `DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require`
- `USE_PGLITE=true` *(optional local dev/test only without an external PostgreSQL server)*
- `SESSION_SECRET=replace_with_a_secure_random_secret`
- `ADMIN_USERNAME=replace_with_admin_username`
- `ADMIN_PASSWORD=replace_with_strong_admin_password`

> **Admin Account Initialization:** On cold-start initialization, if `ADMIN_USERNAME` and `ADMIN_PASSWORD` are set in environment variables and that username does not exist in `admins` yet, the server hashes the password with `bcrypt` and creates the initial admin account automatically.
>
> **Production HTTPS Requirement:** When `NODE_ENV=production`, session cookies are configured with `secure: true` (`trust proxy` enabled for Vercel HTTPS), and all traffic routes through `api/index.js` so Express enforces server-side page authentication before serving protected `.html` views. Keep `.env` and local SQLite backups out of version control (already listed in `.gitignore`).

### 3. Start the Server

```bash
npm start
```

Or directly with Node:

```bash
node server.js
```

## Database Initialization Details

When the server starts, [config/database.js](config/database.js) automatically:

1. Creates the `database/` directory (if missing) and initializes `database/hits_quiz.db` (or the path in `DB_PATH`) without overwriting existing records.
2. Enables `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
3. Creates the following seven tables (if they do not already exist) along with indexes and constraints:
   - `students` (`id`, `roll_number` UNIQUE, `name`, `email` UNIQUE, `password_hash`, `must_change_password`, `created_at`)
   - `admins` (`id`, `username` UNIQUE, `password_hash`, `created_at`)
   - `quizzes` (`id`, `title`, `description`, `duration_minutes`, `total_questions`, `total_marks`, `status`, `created_at`)
   - `questions` (`id`, `quiz_id` FK -> `quizzes.id`, `question_text`, `option_a`, `option_b`, `option_c`, `option_d`, `correct_answer`, `marks`)
   - `exam_attempts` (`id`, `student_id` FK -> `students.id`, `quiz_id` FK -> `quizzes.id`, `started_at`, `submitted_at`, `score`, `status`, `violation_count`)
   - `student_answers` (`id`, `attempt_id` FK -> `exam_attempts.id`, `question_id` FK -> `questions.id`, `selected_answer`)
   - `exam_attempt_questions` (`id`, `attempt_id` FK -> `exam_attempts.id`, `question_id` FK -> `questions.id`, `question_order`, `option_order`, UNIQUE `(attempt_id, question_id)`, UNIQUE `(attempt_id, question_order)`)

### Configurable Question Count & Random Distribution Foundation

- `quizzes.total_questions` stores the configured number of questions each student receives (validated between `1` and the total available questions in `questions`).
- [services/quizDistributionService.js](services/quizDistributionService.js) uses Node's `crypto.randomInt` to independently randomize question subsets, question order, and answer option order on the backend, persisting assignments in `exam_attempt_questions` so reconnects/refreshes preserve the exact question set and option order without ever exposing `correct_answer`.

## API & Homepage Testing Instructions

### 1. Homepage

Open in your browser:

```text
http://localhost:5000
```

### 2. Health Check Endpoint

Test with `curl`:

```bash
curl http://localhost:5000/api/health
```

Or in Windows PowerShell:

```powershell
Invoke-RestMethod -Uri http://localhost:5000/api/health
```

Expected HTTP `200` JSON response:

```json
{
  "status": "ok",
  "message": "HITS Quiz Portal API is running"
}
```

### 3. Admin Authentication Endpoints & Pages

- **Admin Login Page:** `http://localhost:5000/admin-login.html` (or `/admin/login`)
- **Admin Dashboard:** `http://localhost:5000/admin-dashboard.html` (or `/admin/dashboard`, protected server-side)
- `POST /api/admin/login` — Authenticates `{ "username", "password" }` via `bcrypt`, regenerates the server-side session, and sets an `HttpOnly` session cookie.
- `GET /api/admin/me` — Protected by [`requireAdminAuth`](middleware/authMiddleware.js); returns `{ "status": "ok", "admin": { "id", "username", "created_at" } }` without `password_hash`.
- `GET /api/admin/dashboard` — Protected by [`requireAdminAuth`](middleware/authMiddleware.js); returns genuine SQLite summary counts (`totalStudents`, `totalQuestions`, `totalQuizzes`, `completedAttempts`) and non-PII `recentActivity`.
- `POST /api/admin/logout` — Destroys the server-side session and clears the session cookie.

### 4. Student Roster Import Endpoints (Protected)

All student management endpoints require an active admin session (`requireAdminAuth`):

- `POST /api/admin/students/import` — Multipart upload (`file` field) supporting `.csv`, `.xlsx`, and `.xls` (max 5 MB). Validates file signature, required headers (`name`, `roll_number`, `email`), email format, within-file duplicates, and database conflicts, then deletes the temporary file from `uploads/tmp/`.
- `GET /api/admin/students?search=&page=1&limit=10` — Returns paginated student records (excluding `password_hash`) with search by `name`, `roll_number`, or `email`.
- `GET /api/admin/students/count` — Returns `{ "status": "ok", "totalStudents": <count> }`.

### 5. Student Authentication Endpoints & Pages

- **Student Login Page:** `http://localhost:5000/student-login.html` (or `/student/login`)
- **First-Login Password Change Page:** `http://localhost:5000/student-change-password.html` (or `/student/change-password`)
- **Student Dashboard:** `http://localhost:5000/student-dashboard.html` (or `/student/dashboard`, protected server-side)
- `POST /api/student/login` — Rate-limited login accepting `{ "email", "password" }`. Verifies email and bcrypt password hash, regenerates the server-side session (`req.session.student`), and returns safe student metadata (`name`, `roll_number`, `email`, `must_change_password`).
- `GET /api/student/me` — Protected by [`requireStudentAuth`](middleware/authMiddleware.js); returns `{ "status": "ok", "student": { "name", "roll_number", "email", "must_change_password" } }`.
- `GET /api/student/dashboard` — Protected by [`requireStudentAuth`](middleware/authMiddleware.js) and [`requireStudentPasswordUpdated`](middleware/authMiddleware.js); returns only the authenticated student's profile, genuine database counts (`availableQuizzes`, `completedQuizzes`, `pendingQuizzes`), published quizzes, and completed results.
- `POST /api/student/change-password` — Protected by [`requireStudentAuth`](middleware/authMiddleware.js); validates minimum 8-character password & confirmation, hashes with `bcrypt`, updates `password_hash`, and sets `must_change_password = 0`.
- `GET /api/student/portal-status` — Protected by [`requireStudentAuth`](middleware/authMiddleware.js) and [`requireStudentPasswordUpdated`](middleware/authMiddleware.js); blocks normal student portal access (`403`) until the temporary password is changed.
- `POST /api/student/logout` — Destroys the server-side session and clears the session cookie.

#### Initial Temporary Password Format

- Generated exclusively on the backend during CSV/Excel import (or startup backfill for pre-Phase 1.5 records with `password_hash IS NULL`):
  - **First 4 alphabetic characters** of the student's `name` (spaces and non-letters ignored, capitalization preserved) + **last 4 digits** of `roll_number`.
  - Example: `Arun Kumar` + `25CU039N0001` → `Arun0001` (stored only as a `bcrypt` hash with `must_change_password = 1`).

### 6. Question Bank, Quiz Configuration & Student Exam Endpoints (Phase 2.3)

**Admin Question Bank Endpoints (`requireAdminAuth`):**
- `POST /api/admin/questions/extract` — Extracts questions from `.csv`, `.xlsx`, `.xls`, `.pdf`, `.docx`, or `.txt` (max 10 MB) without AI; flags missing answers (`Answer Required`), missing options, or scanned PDFs requiring OCR.
- `POST /api/admin/questions/approve` — Validates and saves admin-reviewed approved questions into the reusable `questions` table.
- `POST /api/admin/questions` — Adds a single approved question manually.
- `GET /api/admin/questions` — Lists/searches approved Question Bank records.

**Admin Quiz Endpoints (`requireAdminAuth`):**
- `GET /api/admin/quizzes` — Lists quizzes with pool size, configured questions per student, duration, marks per question, total marks, max attempts, status, and created date.
- `GET /api/admin/quizzes/:id` — Returns full quiz configuration details and linked Question Bank IDs.
- `POST /api/admin/quizzes` — Creates a quiz linked to approved Question Bank items via `quiz_questions`, validating `1 <= total_questions <= pool_count`, `duration_minutes >= 1`, and `max_attempts >= 1`.
- `PUT /api/admin/quizzes/:id` — Updates a draft quiz (blocked if published or if active attempts exist).
- `PATCH /api/admin/quizzes/:id/status` — Updates quiz status (`draft`, `published`, `closed`); blocks unpublishing if students have active `in_progress` attempts, and publishing does not start student timers.
- `DELETE /api/admin/quizzes/:id` — Deletes a draft quiz that has zero attempt records without deleting Question Bank questions.

**Student Exam & Timer Endpoints (`requireStudentAuth` + `requireStudentPasswordUpdated`):**
- `GET /api/student/quizzes` & `GET /api/student/quizzes/:quizId` — Lists published quizzes and instructions without leaking answers.
- `POST /api/student/quizzes/:quizId/start` — Starts an individual attempt (`started_at`, `expires_at`), assigns independently randomized questions and shuffled options via `crypto.randomInt`, or resumes an active attempt without resetting questions or timer.
- `GET /api/student/attempts/:attemptId` — Restores active attempt state & remaining server time, or auto-submits when expired.
- `GET /api/student/attempts/:attemptId/questions` — Returns only the authenticated student's saved randomized questions and shuffled `option_order` without exposing `correct_answer`.
- `POST /api/student/attempts/:attemptId/answer` — Saves an answer strictly for a question assigned to that student's attempt.
- `POST /api/student/attempts/:attemptId/submit` — Evaluates and saves the score purely on the backend (never returning `correct_answer`).

### 7. Student Exam Interface & Answer Persistence (Phases 3.1–3.2)

- `GET /student-quiz.html?quizId=<id>` + `public/js/student-quiz.js` — Displays the authenticated student's name and roll number, quiz title, `Question X of N` header, single-question view with randomized options (`A`–`D`), touch-friendly selection highlighting, Previous/Next controls, clickable Question Navigator (`Current`, `Answered`, `Unanswered`), immediate auto-saving (`Saving...` → `Saved` after server confirmation) via `POST /api/student/attempts/:attemptId/answer`, duplicate-request prevention, failure error handling with **Retry Save** / `online` reconnect sync, server-anchored `MM:SS` countdown timer with `< 5 min` warning / `< 1 min` critical alerts and automatic expiry submission (`"Time is up. Your exam has been submitted."`), and visible `Submit Quiz` button (manual confirmation workflow in Phase 3.6).
- `student_answers` table stores `(id, attempt_id, question_id, selected_answer, answered_at)` with `UNIQUE(attempt_id, question_id)` so updating an answer updates the existing row atomically without duplicates.
- **Submission, Result Evaluation & Controlled Release (Phases 3.5–3.6):** Submitting manually (with an answered/unanswered confirmation dialog) or via expiry evaluates each assigned question once inside a transaction, permanently storing `exam_results` and `question_evaluations`. Students see a submission confirmation without marks or correct answers until the administrator explicitly releases results from the Admin Dashboard (`PATCH /api/admin/quizzes/:id/release-results`), after which students can open `"View Result"` for their own scores and question-by-question review.
- **Copy, Cut & Paste Restrictions (Phase 4.1):** While an exam attempt is active (`status === 'in_progress'`), `student-quiz.js` applies `.exam-no-select` (`user-select: none`, `-webkit-touch-callout: none`, `touch-action: manipulation`), blocks `copy`, `cut`, `paste`, `contextmenu`, `selectstart`, `dragstart`, and `Ctrl`/`Cmd` + `C`/`X`/`V`/`A`/`U`/`S`/`P` shortcuts with a throttled notice (`"Copying and pasting are disabled during the examination."`), and automatically removes all restrictions on submission or expiry while leaving dashboards and released result pages unaffected.
- **Tab Switching & Focus Detection (Phase 4.2):** Tracks active-exam `visibilitychange` (`hidden`) and debounced `window.blur` events via `POST /api/student/attempts/:attemptId/violation` (with 3-second server-side duplicate suppression). The 1st confirmed violation increments `violation_count = 1` and warns the student without resetting the timer or answers; the 2nd violation cancels the attempt (`status = 'cancelled'`, `0` marks) inside a transaction while preserving all saved answers and `exam_violations` audit logs for admin review.
- **Fullscreen Monitoring & Exit Detection (Phase 4.3):** Requires fullscreen mode on supported browsers via `Start Fullscreen Exam` before starting an attempt, monitors `fullscreenchange` and `document.fullscreenElement`, provides `Resume Fullscreen` user-gesture re-entry, shares the unified 2-strike Phase 4.2 violation/debounce pipeline without double-counting simultaneous blur/exit events, and displays a clear browser-support notice on unsupported devices.
- **Unified Violation Audit & Cancellation Security (Phase 4.4):** Combines tab switches, focus loss, and fullscreen exits into one backend-authoritative `violation_count`, protects against concurrent duplicate/cancellation race conditions via SQLite transactions, rejects post-cancellation edits/restarts, and surfaces attempt ID, violation count, violation types, timestamps, cancellation status, and preserved answers in the Admin Results UI and `/api/admin/results` endpoints.
- **Admin Results Dashboard (Phase 4.5):** Authenticated admins view overview metrics (`GET /api/admin/results/overview`), per-quiz submitted/cancelled/release counts, student results filtered by quiz, search (name/roll/email), or status (`submitted`, `auto_submitted`, `cancelled`, `in_progress`), full option-level question reviews preserving shuffled vs original option IDs, violation audit trails, and integrated release/revoke controls.
- **Question Set Management & Mixed Question Bank:**
  - Named question sets (`question_sets` & `quiz_question_sets` tables, plus `questions.question_set_id` and `status = 'archived'`) supporting upload into new sets, adding to existing sets, replacing sets with uploaded files, editing title/description, opening sets to view/edit/delete individual questions, duplicate validation on upload/approval, and safe archival deletion that preserves all historical `exam_attempts`, `student_answers`, `exam_results`, and `question_evaluations`.
  - Admin Quiz Creation (`#view-create-quiz`, `/api/admin/quizzes`) supports combining all available sets, combining specific multiple sets, or selecting individual questions scoped within chosen sets (never leaking unselected sets), feeding directly into Phase 2.5 cryptographic random distribution (`crypto.randomInt`) without duplicates.
  - Endpoints added under `/api/admin/question-sets` (`GET /`, `POST /`, `GET /:id`, `PUT /:id`, `POST /api/admin/question-sets/:id/replace`, `DELETE /api/admin/question-sets/:id`, `PUT /api/admin/question-sets/questions/:questionId`, `DELETE /api/admin/question-sets/questions/:questionId`).
- **Student Management – Delete Students & CSV Files:**
  - Retains uploaded student CSV/Excel files safely in `uploads/rosters/` (`student_import_files` & `student_import_records` tables) and tracks soft-deleted/deactivated student accounts (`students.is_active`, `students.deleted_at`).
  - Admins can view uploaded roster files (`GET /api/admin/students/imports`), delete an imported file without deleting student accounts (or optionally delete exclusive students with confirmation via `DELETE /api/admin/students/imports/:id`), and remove individual (`DELETE /api/admin/students/:id`) or bulk-selected (`DELETE /api/admin/students/bulk`) students safely—blocking active in-progress exams unless explicitly cancelled, preserving historical results/answers via soft deletion, invalidating removed student sessions, and preventing path traversal.
