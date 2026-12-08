// HITS Secure Quiz Portal - Student Dashboard Logic

document.addEventListener('DOMContentLoaded', async () => {
  const dashboardError = document.getElementById('dashboardError');
  const welcomeHeading = document.getElementById('welcomeHeading');
  const welcomeRollNumber = document.getElementById('welcomeRollNumber');

  const availableQuizzesCount = document.getElementById('availableQuizzesCount');
  const completedQuizzesCount = document.getElementById('completedQuizzesCount');
  const pendingQuizzesCount = document.getElementById('pendingQuizzesCount');

  const quizzesListContainer = document.getElementById('quizzesListContainer');
  const resultsListContainer = document.getElementById('resultsListContainer');

  const profileName = document.getElementById('profileName');
  const profileRollNumber = document.getElementById('profileRollNumber');
  const profileEmail = document.getElementById('profileEmail');

  const logoutBtn = document.getElementById('studentLogoutBtn');

  function showError(message) {
    if (!dashboardError) return;
    dashboardError.textContent = message;
    dashboardError.hidden = false;
  }

  function renderQuizzes(quizzes) {
    if (!quizzesListContainer) return;
    quizzesListContainer.replaceChildren();

    if (!Array.isArray(quizzes) || quizzes.length === 0) {
      const box = document.createElement('div');
      box.className = 'empty-state-box';
      box.id = 'quizzesEmptyState';

      const title = document.createElement('p');
      title.className = 'empty-state-title';
      title.textContent = 'No quizzes are available right now.';

      const text = document.createElement('p');
      text.className = 'empty-state-text';
      text.textContent =
        'Published quizzes assigned by your faculty will appear here when scheduled.';

      box.append(title, text);
      quizzesListContainer.appendChild(box);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'quiz-card-grid';

    quizzes.forEach((quiz) => {
      const card = document.createElement('article');
      card.className = 'quiz-item-card';

      const topRow = document.createElement('div');
      topRow.className = 'quiz-card-top';

      const title = document.createElement('h3');
      title.className = 'quiz-item-title';
      title.textContent = quiz.title;

      const statusBadge = document.createElement('span');
      const avail = quiz.availability_status || 'Available';
      statusBadge.className = `status-badge ${
        avail === 'Available'
          ? 'status-badge-success'
          : avail === 'In Progress'
            ? 'status-badge-warning'
            : 'status-badge-danger'
      }`;
      statusBadge.textContent = avail;

      topRow.append(title, statusBadge);

      const desc = document.createElement('p');
      desc.className = 'quiz-item-desc';
      desc.textContent = quiz.description || 'Scheduled academic assessment.';

      const meta = document.createElement('p');
      meta.className = 'quiz-item-meta';
      const timingLabel =
        quiz.timer_mode === 'per_question'
          ? `${quiz.per_question_seconds || 60}s/question + ${Math.round((quiz.review_period_seconds || 180) / 60)}m review`
          : `${quiz.duration_minutes} mins`;
      meta.textContent = `${quiz.total_questions} questions · ${timingLabel} · ${quiz.total_marks} marks · Attempts: ${quiz.completed_attempts || 0}/${quiz.max_attempts || 1}`;

      const actionLink = document.createElement('a');
      if (quiz.has_active_attempt) {
        actionLink.href = `/student-quiz.html?quizId=${encodeURIComponent(quiz.id)}`;
        actionLink.className = 'btn btn-sm quiz-open-btn btn-primary';
        actionLink.textContent = 'Resume Quiz';
      } else if (quiz.can_start === false) {
        actionLink.className = 'btn btn-sm quiz-open-btn btn-outline';
        if (quiz.latest_attempt_results_released && quiz.latest_attempt_id) {
          actionLink.href = `/student-quiz.html?quizId=${encodeURIComponent(quiz.id)}&attemptId=${encodeURIComponent(quiz.latest_attempt_id)}&view=result`;
          actionLink.textContent = 'View Result';
        } else {
          actionLink.href = `/student-quiz.html?quizId=${encodeURIComponent(quiz.id)}`;
          actionLink.textContent = 'Submission Status';
        }
      } else {
        actionLink.href = `/student-quiz.html?quizId=${encodeURIComponent(quiz.id)}`;
        actionLink.className = 'btn btn-sm quiz-open-btn btn-primary';
        actionLink.textContent = 'Start Quiz';
      }

      card.append(topRow, desc, meta, actionLink);
      grid.appendChild(card);
    });

    quizzesListContainer.appendChild(grid);
  }

  function renderResults(results) {
    if (!resultsListContainer) return;
    resultsListContainer.replaceChildren();

    if (!Array.isArray(results) || results.length === 0) {
      const box = document.createElement('div');
      box.className = 'empty-state-box';
      box.id = 'resultsEmptyState';

      const title = document.createElement('p');
      title.className = 'empty-state-title';
      title.textContent = "You haven't completed any quizzes yet.";

      const text = document.createElement('p');
      text.className = 'empty-state-text';
      text.textContent =
        'Your submitted quiz scores and completion timestamps will appear here once you complete an exam.';

      box.append(title, text);
      resultsListContainer.appendChild(box);
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'table-responsive';

    const table = document.createElement('table');
    table.className = 'data-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    ['Quiz', 'Score / Result', 'Status', 'Submitted At', 'Action'].forEach((heading) => {
      const th = document.createElement('th');
      th.textContent = heading;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    const tbody = document.createElement('tbody');
    results.forEach((result) => {
      const tr = document.createElement('tr');

      const tdTitle = document.createElement('td');
      tdTitle.textContent = result.quiz_title;

      const tdScore = document.createElement('td');
      if (result.results_released) {
        tdScore.textContent = `${result.score} / ${result.total_marks} (${result.percentage ?? 0}%)`;
      } else {
        const badge = document.createElement('span');
        badge.className = 'status-badge status-badge-warning';
        badge.textContent = 'Not Released';
        tdScore.appendChild(badge);
      }

      const tdStatus = document.createElement('td');
      tdStatus.textContent =
        result.status === 'cancelled'
          ? 'Cancelled (Violations)'
          : result.status === 'auto_submitted'
            ? 'Expired (Auto-Submitted)'
            : 'Submitted';

      const tdDate = document.createElement('td');
      tdDate.textContent = result.submitted_at || '-';

      const tdAction = document.createElement('td');
      if (result.results_released) {
        const viewBtn = document.createElement('a');
        viewBtn.href = `/student-quiz.html?quizId=${encodeURIComponent(result.quiz_id)}&attemptId=${encodeURIComponent(result.attempt_id)}&view=result`;
        viewBtn.className = 'btn btn-primary btn-sm';
        viewBtn.textContent = 'View Result';
        tdAction.appendChild(viewBtn);
      } else {
        const pendingText = document.createElement('span');
        pendingText.className = 'text-muted';
        pendingText.textContent = 'Awaiting Release';
        tdAction.appendChild(pendingText);
      }

      tr.append(tdTitle, tdScore, tdStatus, tdDate, tdAction);
      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    wrapper.appendChild(table);
    resultsListContainer.appendChild(wrapper);
  }

  try {
    const response = await fetch('/api/student/dashboard', {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (response.status === 401) {
      window.location.replace('/student-login.html');
      return;
    }

    if (response.status === 403) {
      window.location.replace('/student-change-password.html');
      return;
    }

    if (!response.ok) {
      showError('Unable to load your student dashboard right now.');
      return;
    }

    const data = await response.json();
    const student = data.student || {};
    const summary = data.summary || {};

    if (welcomeHeading) {
      welcomeHeading.textContent = `Welcome, ${student.name || 'Student'}`;
    }
    if (welcomeRollNumber) {
      welcomeRollNumber.textContent = student.roll_number || '-';
    }

    if (availableQuizzesCount) {
      availableQuizzesCount.textContent = String(summary.availableQuizzes ?? 0);
    }
    if (completedQuizzesCount) {
      completedQuizzesCount.textContent = String(summary.completedQuizzes ?? 0);
    }
    if (pendingQuizzesCount) {
      pendingQuizzesCount.textContent = String(summary.pendingQuizzes ?? 0);
    }

    if (profileName) profileName.textContent = student.name || '-';
    if (profileRollNumber) profileRollNumber.textContent = student.roll_number || '-';
    if (profileEmail) profileEmail.textContent = student.email || '-';

    renderQuizzes(data.quizzes);
    renderResults(data.results);
  } catch {
    showError('Unable to connect to the server. Please refresh the page.');
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Logging out...';

      try {
        await fetch('/api/student/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      } finally {
        window.location.replace('/student-login.html');
      }
    });
  }
});
