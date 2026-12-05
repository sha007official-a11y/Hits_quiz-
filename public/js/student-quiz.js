// HITS Secure Quiz Portal - Student Quiz Start, Server Timer & Submission

document.addEventListener('DOMContentLoaded', async () => {
  const alertBox = document.getElementById('quizPageAlert');
  const introSection = document.getElementById('quizIntroSection');
  const examSection = document.getElementById('examActiveSection');
  const resultSection = document.getElementById('examResultSection');

  const introTitle = document.getElementById('introQuizTitle');
  const introDesc = document.getElementById('introQuizDescription');
  const introTotalQuestions = document.getElementById('introTotalQuestions');
  const introDuration = document.getElementById('introDuration');
  const introTotalMarks = document.getElementById('introTotalMarks');
  const introMaxAttempts = document.getElementById('introMaxAttempts');
  const eligibilityNotice = document.getElementById('eligibilityNotice');
  const fullscreenSupportNotice = document.getElementById('fullscreenSupportNotice');
  const startQuizBtn = document.getElementById('startQuizBtn');

  const examQuizTitle = document.getElementById('examQuizTitle');
  const examStudentName = document.getElementById('examStudentName');
  const examStudentRoll = document.getElementById('examStudentRoll');
  const examSaveStatus = document.getElementById('examSaveStatus');
  const retrySaveBtn = document.getElementById('retrySaveBtn');
  const examTimerBadge = document.getElementById('examTimerBadge');
  const examTimerDisplay = document.getElementById('examTimerDisplay');
  const examTimerStatus = document.getElementById('examTimerStatus');
  const examViolationBadge = document.getElementById('examViolationBadge');
  const examViolationCount = document.getElementById('examViolationCount');
  const examFullscreenStatus = document.getElementById('examFullscreenStatus');
  const examQuestionCounter = document.getElementById('examQuestionCounter');
  const examQuestionMarks = document.getElementById('examQuestionMarks');
  const examQuestionText = document.getElementById('examQuestionText');
  const examOptionsGroup = document.getElementById('examOptionsGroup');
  const prevQuestionBtn = document.getElementById('prevQuestionBtn');
  const nextQuestionBtn = document.getElementById('nextQuestionBtn');
  const examProgressText = document.getElementById('examProgressText');
  const questionNavGrid = document.getElementById('questionNavGrid');
  const examSubmitNotice = document.getElementById('examSubmitNotice');
  const examRestrictionNotice = document.getElementById('examRestrictionNotice');
  const fullscreenResumeBanner = document.getElementById('fullscreenResumeBanner');
  const resumeFullscreenBtn = document.getElementById('resumeFullscreenBtn');
  const submitExamBtn = document.getElementById('submitExamBtn');
  const submitConfirmModal = document.getElementById('submitConfirmModal');
  const confirmAnsweredCount = document.getElementById('confirmAnsweredCount');
  const confirmUnansweredCount = document.getElementById('confirmUnansweredCount');
  const confirmUnansweredWarning = document.getElementById('confirmUnansweredWarning');
  const cancelSubmitBtn = document.getElementById('cancelSubmitBtn');
  const confirmSubmitBtn = document.getElementById('confirmSubmitBtn');
  const violationWarningModal = document.getElementById('violationWarningModal');
  const violationWarningText = document.getElementById('violationWarningText');
  const violationWarningCount = document.getElementById('violationWarningCount');
  const resumeFullscreenModalBtn = document.getElementById('resumeFullscreenModalBtn');
  const acknowledgeViolationBtn = document.getElementById('acknowledgeViolationBtn');

  const resultHeaderBadge = document.getElementById('resultHeaderBadge');
  const resultQuizTitle = document.getElementById('resultQuizTitle');
  const resultStatusText = document.getElementById('resultStatusText');
  const resultStatusBadge = document.getElementById('resultStatusBadge');
  const resultSubmittedAt = document.getElementById('resultSubmittedAt');
  const resultPendingNotice = document.getElementById('resultPendingNotice');
  const resultReleasedPanel = document.getElementById('resultReleasedPanel');
  const releasedStudentName = document.getElementById('releasedStudentName');
  const releasedStudentRoll = document.getElementById('releasedStudentRoll');
  const resultScore = document.getElementById('resultScore');
  const resultPercentage = document.getElementById('resultPercentage');
  const resultBreakdown = document.getElementById('resultBreakdown');
  const resultQuestionsContainer = document.getElementById('resultQuestionsContainer');

  const params = new URLSearchParams(window.location.search);
  const quizId = params.get('quizId');
  const requestedAttemptId = params.get('attemptId');
  const requestedView = params.get('view');

  let activeAttemptId = null;
  let activeAttempt = null;
  let currentQuestionIndex = 0;
  let quizEligibleToStart = true;
  let timerInterval = null;
  let timerDeadlineMonoMs = null;
  let examLocked = false;
  let autoSubmitting = false;
  let pendingAutoSubmit = false;
  let copyRestrictionsActive = false;
  let lastRestrictionNoticeAt = 0;
  let restrictionNoticeTimer = null;
  let violationMonitoringActive = false;
  let lastViolationReportedAt = 0;
  let violationBlurTimer = null;
  let fullscreenMonitoringActive = false;
  let fullscreenWasActive = false;

  const BLOCKED_SHORTCUT_KEYS = new Set(['c', 'x', 'v', 'a', 'u', 's', 'p']);
  const VIOLATION_DEBOUNCE_MS = 3000;
  const BLUR_GRACE_MS = 250;

  function showError(message) {
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.hidden = false;
  }

  function clearError() {
    if (!alertBox) return;
    alertBox.textContent = '';
    alertBox.hidden = true;
  }

  function getMonotonicNow() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  function formatTimer(seconds) {
    const safeSeconds = Math.max(0, Number(seconds) || 0);
    const mins = Math.floor(safeSeconds / 60);
    const secs = safeSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function computeServerRemainingMs(attempt) {
    if (attempt && attempt.expires_at && attempt.server_time) {
      const expMs = new Date(attempt.expires_at).getTime();
      const srvMs = new Date(attempt.server_time).getTime();
      if (!Number.isNaN(expMs) && !Number.isNaN(srvMs)) {
        return Math.max(0, expMs - srvMs);
      }
    }
    return Math.max(0, (Number(attempt && attempt.remaining_seconds) || 0) * 1000);
  }

  function updateTimerDisplay(secsLeft) {
    if (examTimerDisplay) {
      examTimerDisplay.textContent = formatTimer(secsLeft);
    }

    if (examTimerBadge) {
      examTimerBadge.classList.remove('is-warning', 'is-critical');
      if (secsLeft < 60) {
        examTimerBadge.classList.add('is-critical');
      } else if (secsLeft < 300) {
        examTimerBadge.classList.add('is-warning');
      }
    }

    if (examTimerStatus) {
      if (secsLeft <= 0) {
        examTimerStatus.textContent = 'Time expired';
      } else if (secsLeft < 60) {
        examTimerStatus.textContent = 'Less than 1 minute left!';
      } else if (secsLeft < 300) {
        examTimerStatus.textContent = 'Less than 5 minutes remaining';
      } else {
        examTimerStatus.textContent = 'Server-synchronized';
      }
    }
  }

  function showRestrictionNotice() {
    if (!examRestrictionNotice || !copyRestrictionsActive || examLocked) return;
    const now = Date.now();
    if (now - lastRestrictionNoticeAt < 2500 && !examRestrictionNotice.hidden) {
      return;
    }
    lastRestrictionNoticeAt = now;
    examRestrictionNotice.textContent =
      'Copying and pasting are disabled during the examination.';
    examRestrictionNotice.hidden = false;

    if (restrictionNoticeTimer) {
      clearTimeout(restrictionNoticeTimer);
    }
    restrictionNoticeTimer = setTimeout(() => {
      if (examRestrictionNotice) {
        examRestrictionNotice.hidden = true;
      }
      restrictionNoticeTimer = null;
    }, 3500);
  }

  function handleRestrictedClipboardOrContext(event) {
    if (!copyRestrictionsActive || examLocked) return;
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    showRestrictionNotice();
  }

  function handleRestrictedSelectionOrDrag(event) {
    if (!copyRestrictionsActive || examLocked) return;
    const targetTag = event && event.target && event.target.tagName
      ? String(event.target.tagName).toUpperCase()
      : '';
    if (targetTag === 'TEXTAREA') return;
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
  }

  function handleRestrictedKeydown(event) {
    if (!copyRestrictionsActive || examLocked || !event) return;
    const hasModifier = Boolean(event.ctrlKey || event.metaKey);
    if (!hasModifier) return;
    const key = String(event.key || '').toLowerCase();
    if (!BLOCKED_SHORTCUT_KEYS.has(key)) return;

    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    showRestrictionNotice();
  }

  function enableExamCopyRestrictions() {
    if (copyRestrictionsActive) return;
    copyRestrictionsActive = true;
    if (examSection && examSection.classList) {
      examSection.classList.add('exam-no-select');
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('copy', handleRestrictedClipboardOrContext);
      document.addEventListener('cut', handleRestrictedClipboardOrContext);
      document.addEventListener('paste', handleRestrictedClipboardOrContext);
      document.addEventListener('contextmenu', handleRestrictedClipboardOrContext);
      document.addEventListener('keydown', handleRestrictedKeydown);
    }
    if (examSection && typeof examSection.addEventListener === 'function') {
      examSection.addEventListener('selectstart', handleRestrictedSelectionOrDrag);
      examSection.addEventListener('dragstart', handleRestrictedSelectionOrDrag);
    }
  }

  function disableExamCopyRestrictions() {
    copyRestrictionsActive = false;
    if (restrictionNoticeTimer) {
      clearTimeout(restrictionNoticeTimer);
      restrictionNoticeTimer = null;
    }
    if (examRestrictionNotice) {
      examRestrictionNotice.textContent = '';
      examRestrictionNotice.hidden = true;
    }
    if (examSection && examSection.classList) {
      examSection.classList.remove('exam-no-select');
    }
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('copy', handleRestrictedClipboardOrContext);
      document.removeEventListener('cut', handleRestrictedClipboardOrContext);
      document.removeEventListener('paste', handleRestrictedClipboardOrContext);
      document.removeEventListener('contextmenu', handleRestrictedClipboardOrContext);
      document.removeEventListener('keydown', handleRestrictedKeydown);
    }
    if (examSection && typeof examSection.removeEventListener === 'function') {
      examSection.removeEventListener('selectstart', handleRestrictedSelectionOrDrag);
      examSection.removeEventListener('dragstart', handleRestrictedSelectionOrDrag);
    }
  }

  function updateViolationBadge(count, maxViolations = 2) {
    const safeCount = Math.max(0, Number(count) || 0);
    const safeMax = Math.max(1, Number(maxViolations) || 2);
    if (examViolationCount) {
      examViolationCount.textContent = `${safeCount} / ${safeMax}`;
    }
    if (examViolationBadge) {
      examViolationBadge.classList.remove('has-warning', 'has-cancelled');
      if (safeCount >= safeMax) {
        examViolationBadge.classList.add('has-cancelled');
      } else if (safeCount >= 1) {
        examViolationBadge.classList.add('has-warning');
      }
    }
  }

  function clearViolationBlurTimer() {
    if (violationBlurTimer) {
      clearTimeout(violationBlurTimer);
      violationBlurTimer = null;
    }
  }

  async function reportFocusViolation(violationType) {
    if (!violationMonitoringActive || !activeAttemptId || examLocked || autoSubmitting) {
      return;
    }

    const now = Date.now();
    if (now - lastViolationReportedAt < VIOLATION_DEBOUNCE_MS) {
      return;
    }
    lastViolationReportedAt = now;

    try {
      const response = await fetch(`/api/student/attempts/${activeAttemptId}/violation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ violation_type: violationType }),
      });

      if (response.status === 401) {
        window.location.replace('/student-login.html');
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) return;

      if (data.alreadyFinalized) {
        await syncAttemptTimerFromServer();
        return;
      }

      updateViolationBadge(data.violation_count, data.max_violations || 2);

      if (data.cancelled) {
        stopTimer();
        lockExamInputs();
        await showResult(
          data.attempt || {
            ...(activeAttempt || {}),
            id: activeAttemptId,
            status: 'cancelled',
            submitted_at: new Date().toISOString(),
            violation_count: data.violation_count,
          }
        );
        return;
      }

      if (data.warning && violationWarningModal) {
        if (violationWarningText) {
          violationWarningText.textContent =
            data.message ||
            'Warning: You have switched away from the examination window. Please remain on the exam screen. Another detected violation may result in exam cancellation.';
        }
        if (violationWarningCount) {
          violationWarningCount.textContent = `${data.violation_count || 1} of ${data.max_violations || 2}`;
        }
        if (resumeFullscreenModalBtn) {
          resumeFullscreenModalBtn.hidden = !(
            isFullscreenSupported() && !getFullscreenElement()
          );
        }
        violationWarningModal.hidden = false;
      }
    } catch {
      // Allow exam continuity on transient offline glitch; timer & backend checks stay active
    }
  }

  function handleVisibilityChangeViolation() {
    if (!violationMonitoringActive || examLocked || autoSubmitting) return;
    if (document.visibilityState === 'hidden') {
      clearViolationBlurTimer();
      reportFocusViolation('tab_switch');
    } else if (document.visibilityState === 'visible' && activeAttemptId) {
      syncAttemptTimerFromServer();
    }
  }

  function handleWindowBlurViolation() {
    if (!violationMonitoringActive || examLocked || autoSubmitting) return;
    if (document.visibilityState === 'hidden') {
      clearViolationBlurTimer();
      reportFocusViolation('tab_switch');
      return;
    }
    clearViolationBlurTimer();
    violationBlurTimer = setTimeout(() => {
      violationBlurTimer = null;
      reportFocusViolation('window_blur');
    }, BLUR_GRACE_MS);
  }

  function handleWindowFocusRestore() {
    clearViolationBlurTimer();
  }

  function enableViolationMonitoring() {
    if (violationMonitoringActive) return;
    violationMonitoringActive = true;
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibilityChangeViolation);
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('blur', handleWindowBlurViolation);
      window.addEventListener('focus', handleWindowFocusRestore);
    }
  }

  function disableViolationMonitoring() {
    violationMonitoringActive = false;
    clearViolationBlurTimer();
    if (violationWarningModal) {
      violationWarningModal.hidden = true;
    }
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleVisibilityChangeViolation);
    }
    if (typeof window.removeEventListener === 'function') {
      window.removeEventListener('blur', handleWindowBlurViolation);
      window.removeEventListener('focus', handleWindowFocusRestore);
    }
  }

  function isFullscreenSupported() {
    const root = document.documentElement;
    if (!root) return false;
    const hasRequest = Boolean(
      root.requestFullscreen ||
        root.webkitRequestFullscreen ||
        root.mozRequestFullScreen ||
        root.msRequestFullscreen
    );
    const enabled =
      document.fullscreenEnabled !== false &&
      document.webkitFullscreenEnabled !== false;
    return hasRequest && enabled;
  }

  function getFullscreenElement() {
    return (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      null
    );
  }

  async function requestExamFullscreen() {
    const root = document.documentElement;
    if (!root || !isFullscreenSupported()) return false;
    try {
      const fn =
        root.requestFullscreen ||
        root.webkitRequestFullscreen ||
        root.mozRequestFullScreen ||
        root.msRequestFullscreen;
      const maybePromise = fn.call(root);
      if (maybePromise && typeof maybePromise.then === 'function') {
        await maybePromise;
      }
      return Boolean(getFullscreenElement());
    } catch {
      return false;
    }
  }

  async function exitExamFullscreenSafely() {
    if (!getFullscreenElement()) return;
    try {
      const exitFn =
        document.exitFullscreen ||
        document.webkitExitFullscreen ||
        document.mozCancelFullScreen ||
        document.msExitFullscreen;
      if (typeof exitFn === 'function') {
        const res = exitFn.call(document);
        if (res && typeof res.then === 'function') {
          await res;
        }
      }
    } catch {
      // Ignore fullscreen exit errors after exam ends
    }
  }

  function syncFullscreenBannerUi() {
    if (!isFullscreenSupported()) {
      if (examFullscreenStatus) examFullscreenStatus.textContent = 'Fullscreen unsupported';
      if (fullscreenResumeBanner) fullscreenResumeBanner.hidden = true;
      if (resumeFullscreenModalBtn) resumeFullscreenModalBtn.hidden = true;
      return;
    }

    const activeFs = Boolean(getFullscreenElement());
    if (activeFs) {
      fullscreenWasActive = true;
      if (examFullscreenStatus) examFullscreenStatus.textContent = 'Fullscreen active';
      if (fullscreenResumeBanner) fullscreenResumeBanner.hidden = true;
      if (resumeFullscreenModalBtn) resumeFullscreenModalBtn.hidden = true;
    } else {
      if (examFullscreenStatus) {
        examFullscreenStatus.textContent = fullscreenWasActive
          ? 'Fullscreen exited'
          : 'Fullscreen inactive';
      }
      if (fullscreenResumeBanner) {
        fullscreenResumeBanner.hidden = !fullscreenMonitoringActive || examLocked;
      }
      if (resumeFullscreenModalBtn) {
        resumeFullscreenModalBtn.hidden = !fullscreenMonitoringActive || examLocked;
      }
    }
  }

  function handleFullscreenChange() {
    if (!fullscreenMonitoringActive || examLocked || autoSubmitting) return;
    const activeFs = Boolean(getFullscreenElement());
    if (activeFs) {
      syncFullscreenBannerUi();
      return;
    }

    const exitedFromActiveFullscreen = fullscreenWasActive;
    fullscreenWasActive = false;
    syncFullscreenBannerUi();

    if (exitedFromActiveFullscreen) {
      reportFocusViolation('fullscreen_exit');
    }
  }

  function enableFullscreenMonitoring() {
    if (!fullscreenMonitoringActive) {
      fullscreenMonitoringActive = true;
      if (typeof document.addEventListener === 'function') {
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
      }
    }
    fullscreenWasActive = Boolean(getFullscreenElement());
    syncFullscreenBannerUi();
  }

  function disableFullscreenMonitoring() {
    fullscreenMonitoringActive = false;
    fullscreenWasActive = false;
    if (fullscreenResumeBanner) fullscreenResumeBanner.hidden = true;
    if (resumeFullscreenModalBtn) resumeFullscreenModalBtn.hidden = true;
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    }
  }

  async function handleResumeFullscreenClick() {
    clearError();
    const entered = await requestExamFullscreen();
    if (!entered || !getFullscreenElement()) {
      showError(
        'Could not re-enter fullscreen mode. Please allow fullscreen in your browser and click Resume Fullscreen.'
      );
      syncFullscreenBannerUi();
      return;
    }
    fullscreenWasActive = true;
    syncFullscreenBannerUi();
    if (violationWarningModal) {
      violationWarningModal.hidden = true;
    }
  }

  function lockExamInputs() {
    examLocked = true;
    disableExamCopyRestrictions();
    disableViolationMonitoring();
    disableFullscreenMonitoring();
    exitExamFullscreenSafely();
    if (prevQuestionBtn) prevQuestionBtn.disabled = true;
    if (nextQuestionBtn) nextQuestionBtn.disabled = true;
    if (submitExamBtn) submitExamBtn.disabled = true;
    if (retrySaveBtn) retrySaveBtn.hidden = true;

    if (examOptionsGroup) {
      Array.from(examOptionsGroup.children).forEach((labelNode) => {
        labelNode.classList.add('is-disabled');
        if (labelNode.children && labelNode.children[0]) {
          labelNode.children[0].disabled = true;
        }
      });
    }
    if (questionNavGrid) {
      Array.from(questionNavGrid.children).forEach((btnNode) => {
        btnNode.disabled = true;
      });
    }
  }

  function renderReleasedResultReview(payload) {
    if (!payload || !payload.result) return;
    const resObj = payload.result;
    const questions = payload.questions || [];

    if (introSection) introSection.hidden = true;
    if (examSection) examSection.hidden = true;
    if (resultSection) resultSection.hidden = false;

    if (resultHeaderBadge) resultHeaderBadge.textContent = 'Result Released';
    if (resultQuizTitle) resultQuizTitle.textContent = resObj.quiz_title || 'Quiz Result';
    if (resultStatusText) {
      resultStatusText.textContent =
        resObj.attempt_status === 'auto_submitted'
          ? 'Time is up. Your exam has been submitted.'
          : 'Your quiz has been submitted successfully.';
    }
    if (resultStatusBadge) {
      resultStatusBadge.textContent =
        resObj.attempt_status === 'auto_submitted' ? 'Expired (Auto-Submitted)' : 'Submitted';
    }
    if (resultSubmittedAt) resultSubmittedAt.textContent = resObj.submitted_at || '-';
    if (resultPendingNotice) resultPendingNotice.hidden = true;
    if (resultReleasedPanel) resultReleasedPanel.hidden = false;

    if (releasedStudentName) releasedStudentName.textContent = resObj.student_name || '-';
    if (releasedStudentRoll) releasedStudentRoll.textContent = resObj.student_roll_number || '-';
    if (resultScore) resultScore.textContent = `${resObj.marks_obtained ?? 0} / ${resObj.total_marks ?? 0}`;
    if (resultPercentage) resultPercentage.textContent = `${resObj.percentage ?? 0}%`;
    if (resultBreakdown) {
      resultBreakdown.textContent = `${resObj.correct_count ?? 0} / ${resObj.wrong_count ?? 0} / ${resObj.unanswered_count ?? 0}`;
    }

    if (!resultQuestionsContainer) return;
    resultQuestionsContainer.replaceChildren();

    questions.forEach((q) => {
      const card = document.createElement('article');
      card.className = 'result-review-card';

      const header = document.createElement('div');
      header.className = 'result-review-header';

      const title = document.createElement('strong');
      title.textContent = `Question ${q.question_number}`;

      const badgeWrap = document.createElement('div');
      badgeWrap.style.display = 'flex';
      badgeWrap.style.gap = '0.5rem';
      badgeWrap.style.alignItems = 'center';

      const statusBadge = document.createElement('span');
      statusBadge.className = `status-badge review-status-${q.answer_status}`;
      statusBadge.textContent =
        q.answer_status === 'correct'
          ? 'Correct'
          : q.answer_status === 'wrong'
            ? 'Wrong'
            : 'Unanswered';

      const marksBadge = document.createElement('span');
      marksBadge.className = 'exam-question-marks';
      marksBadge.textContent = `${q.marks_awarded} / ${q.max_marks} marks`;

      badgeWrap.append(statusBadge, marksBadge);
      header.append(title, badgeWrap);

      const qText = document.createElement('p');
      qText.className = 'exam-question-text';
      qText.textContent = q.question_text;

      const meta = document.createElement('div');
      meta.className = 'result-review-meta';

      const selectedInfo = document.createElement('p');
      selectedInfo.innerHTML = '';
      const selStrong = document.createElement('strong');
      selStrong.textContent = 'Your Answer: ';
      const selSpan = document.createElement('span');
      selSpan.textContent = q.selected_option_id
        ? q.selected_option_text || q.selected_option_id
        : 'Unanswered';
      selectedInfo.append(selStrong, selSpan);

      const correctInfo = document.createElement('p');
      const corStrong = document.createElement('strong');
      corStrong.textContent = 'Correct Answer: ';
      const corSpan = document.createElement('span');
      corSpan.textContent = q.correct_option_text || q.correct_option_id || '-';
      correctInfo.append(corStrong, corSpan);

      meta.append(selectedInfo, correctInfo);
      card.append(header, qText, meta);
      resultQuestionsContainer.appendChild(card);
    });
  }

  async function loadAndRenderReleasedResult(attemptId) {
    try {
      const res = await fetch(`/api/student/results/${encodeURIComponent(attemptId)}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        window.location.replace('/student-login.html');
        return false;
      }
      if (!res.ok) {
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (data && data.result && data.result.results_released) {
        renderReleasedResultReview(data);
        return true;
      }
    } catch {
      // Fallback to pending confirmation display
    }
    return false;
  }

  async function showResult(attempt) {
    stopTimer();
    lockExamInputs();
    if (submitConfirmModal) submitConfirmModal.hidden = true;
    if (introSection) introSection.hidden = true;
    if (examSection) examSection.hidden = true;
    if (resultSection) resultSection.hidden = false;

    if (resultHeaderBadge) {
      resultHeaderBadge.textContent =
        attempt.status === 'cancelled' ? 'Examination Cancelled' : 'Submission Recorded';
    }
    if (resultQuizTitle) resultQuizTitle.textContent = attempt.quiz_title || 'Quiz Completed';
    if (resultStatusText) {
      if (attempt.status === 'cancelled') {
        resultStatusText.textContent =
          'Your examination has been cancelled because of repeated violations.';
      } else if (attempt.status === 'auto_submitted') {
        resultStatusText.textContent = 'Time is up. Your exam has been submitted.';
      } else {
        resultStatusText.textContent = 'Your quiz has been submitted successfully.';
      }
    }
    if (resultStatusBadge) {
      if (attempt.status === 'cancelled') {
        resultStatusBadge.textContent = 'Cancelled (Violations)';
      } else if (attempt.status === 'auto_submitted') {
        resultStatusBadge.textContent = 'Expired (Auto-Submitted)';
      } else {
        resultStatusBadge.textContent = 'Submitted';
      }
    }
    if (resultSubmittedAt) {
      resultSubmittedAt.textContent = attempt.submitted_at || '-';
    }
    if (resultPendingNotice) {
      if (attempt.status === 'cancelled') {
        resultPendingNotice.textContent =
          'This attempt was cancelled due to repeated tab or window focus violations. Zero marks have been recorded, and your saved answers are preserved for administrator review.';
      } else {
        resultPendingNotice.textContent =
          'Your answers have been recorded securely. Results and answer review will be available once released by the administrator.';
      }
      resultPendingNotice.hidden = false;
    }
    if (resultReleasedPanel) resultReleasedPanel.hidden = true;

    if (attempt.status !== 'cancelled' && attempt.results_released && attempt.id) {
      await loadAndRenderReleasedResult(attempt.id);
    }
  }

  function openSubmitConfirmation() {
    if (!activeAttempt || examLocked) return;
    const questions = activeAttempt.questions || [];
    const answered = questions.filter((q) => Boolean(q.selected_answer)).length;
    const unanswered = Math.max(0, questions.length - answered);

    if (confirmAnsweredCount) confirmAnsweredCount.textContent = String(answered);
    if (confirmUnansweredCount) confirmUnansweredCount.textContent = String(unanswered);
    if (confirmUnansweredWarning) {
      if (unanswered > 0) {
        confirmUnansweredWarning.textContent = `You have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. You cannot change answers after submitting.`;
        confirmUnansweredWarning.hidden = false;
      } else {
        confirmUnansweredWarning.hidden = true;
      }
    }
    if (submitConfirmModal) submitConfirmModal.hidden = false;
  }

  function closeSubmitConfirmation() {
    if (submitConfirmModal) submitConfirmModal.hidden = true;
  }

  async function submitExamManually() {
    if (!activeAttemptId || autoSubmitting || examLocked) return;
    clearError();
    autoSubmitting = true;
    if (confirmSubmitBtn) {
      confirmSubmitBtn.disabled = true;
      confirmSubmitBtn.textContent = 'Submitting...';
    }
    if (cancelSubmitBtn) cancelSubmitBtn.disabled = true;

    try {
      // Flush any offline-queued answers before finalizing
      await retryUnsavedAnswers();
      const pendingAnswers = (activeAttempt && activeAttempt.questions ? activeAttempt.questions : [])
        .filter((q) => Boolean(q.pending_answer))
        .map((q) => ({
          question_id: q.question_id,
          selected_answer: q.pending_answer,
        }));

      stopTimer();
      lockExamInputs();

      const response = await fetch(`/api/student/attempts/${activeAttemptId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ answers: pendingAnswers }),
      });

      if (response.status === 401) {
        window.location.replace('/student-login.html');
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.attempt) {
        examLocked = false;
        autoSubmitting = false;
        showError(data.message || 'Unable to submit quiz right now. Please try again.');
        return;
      }

      await showResult(data.attempt);
    } catch {
      examLocked = false;
      autoSubmitting = false;
      showError('Network error while submitting quiz. Your saved answers are safe; please retry.');
    } finally {
      if (confirmSubmitBtn) {
        confirmSubmitBtn.disabled = false;
        confirmSubmitBtn.textContent = 'Confirm Submit';
      }
      if (cancelSubmitBtn) cancelSubmitBtn.disabled = false;
    }
  }

  async function handleTimeExpired() {
    if (!activeAttemptId || autoSubmitting) return;
    autoSubmitting = true;
    stopTimer();
    lockExamInputs();
    updateTimerDisplay(0);

    if (examSubmitNotice) {
      examSubmitNotice.textContent = 'Time is up. Your exam has been submitted.';
      examSubmitNotice.hidden = false;
    }

    try {
      const response = await fetch(`/api/student/attempts/${activeAttemptId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });

      if (response.status === 401) {
        window.location.replace('/student-login.html');
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (response.ok && data.attempt) {
        pendingAutoSubmit = false;
        showResult(data.attempt);
        return;
      }

      pendingAutoSubmit = true;
      autoSubmitting = false;
      if (examSubmitNotice) {
        examSubmitNotice.textContent =
          data.message || 'Time is up. Your exam has been submitted.';
        examSubmitNotice.hidden = false;
      }
    } catch {
      pendingAutoSubmit = true;
      autoSubmitting = false;
      if (examSubmitNotice) {
        examSubmitNotice.textContent =
          'Time is up. Your exam has expired and will finalize once connection is restored.';
        examSubmitNotice.hidden = false;
      }
    }
  }

  function startServerCountdown(attempt) {
    stopTimer();
    const initialRemainingMs = computeServerRemainingMs(attempt);
    timerDeadlineMonoMs = getMonotonicNow() + initialRemainingMs;

    function tick() {
      const remainingMs = Math.max(0, timerDeadlineMonoMs - getMonotonicNow());
      const secsLeft = Math.floor(remainingMs / 1000);
      updateTimerDisplay(secsLeft);
      if (remainingMs <= 0) {
        handleTimeExpired();
      }
    }

    tick();
    if (initialRemainingMs > 0) {
      timerInterval = setInterval(tick, 1000);
    }
  }

  async function syncAttemptTimerFromServer() {
    if (!activeAttemptId || autoSubmitting) return;
    if (pendingAutoSubmit) {
      await handleTimeExpired();
      return;
    }

    try {
      const res = await fetch(`/api/student/attempts/${activeAttemptId}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        window.location.replace('/student-login.html');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.attempt) return;

      if (data.attempt.status !== 'in_progress') {
        stopTimer();
        lockExamInputs();
        if (examSubmitNotice) {
          examSubmitNotice.textContent = 'Time is up. Your exam has been submitted.';
          examSubmitNotice.hidden = false;
        }
        showResult(data.attempt);
        return;
      }

      startServerCountdown(data.attempt);
    } catch {
      // Keep running local monotonic countdown anchored to original server deadline
    }
  }

  async function loadStudentProfile() {
    const response = await fetch('/api/student/me', {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (response.status === 401) {
      window.location.replace('/student-login.html');
      return false;
    }

    const data = await response.json().catch(() => ({}));
    if (response.ok && data.student) {
      if (data.student.must_change_password) {
        window.location.replace('/student-change-password.html');
        return false;
      }
      if (examStudentName) examStudentName.textContent = data.student.name || '--';
      if (examStudentRoll) examStudentRoll.textContent = data.student.roll_number || '--';
    }
    return true;
  }

  function updateSaveStatusBanner() {
    if (!examSaveStatus) return;
    const questions = (activeAttempt && activeAttempt.questions) || [];
    const currentQ = questions[currentQuestionIndex] || null;
    const failedQuestions = questions.filter((item) => item.save_state === 'error');

    if (currentQ && currentQ.save_state === 'saving') {
      examSaveStatus.textContent = 'Saving...';
      examSaveStatus.className = 'exam-save-status is-saving';
      if (retrySaveBtn) retrySaveBtn.hidden = true;
      return;
    }

    if (currentQ && currentQ.save_state === 'error') {
      examSaveStatus.textContent =
        currentQ.save_error || `Failed to save answer for Question ${currentQuestionIndex + 1}. Please retry.`;
      examSaveStatus.className = 'exam-save-status is-error';
      if (retrySaveBtn) retrySaveBtn.hidden = false;
      return;
    }

    if (failedQuestions.length > 0) {
      examSaveStatus.textContent = `${failedQuestions.length} answer(s) failed to save. Click Retry Save to sync.`;
      examSaveStatus.className = 'exam-save-status is-error';
      if (retrySaveBtn) retrySaveBtn.hidden = false;
      return;
    }

    if (currentQ && currentQ.save_state === 'saved') {
      examSaveStatus.textContent = `Saved (Question ${currentQuestionIndex + 1})`;
      examSaveStatus.className = 'exam-save-status is-saved';
      if (retrySaveBtn) retrySaveBtn.hidden = true;
      return;
    }

    examSaveStatus.textContent = 'Select an option to save automatically.';
    examSaveStatus.className = 'exam-save-status';
    if (retrySaveBtn) retrySaveBtn.hidden = true;
  }

  async function persistAnswer(questionObj, selectedKey, questionNumber) {
    if (examLocked) return false;
    questionObj.save_seq = (questionObj.save_seq || 0) + 1;
    const seq = questionObj.save_seq;
    questionObj.in_flight_answer = selectedKey;
    questionObj.save_state = 'saving';
    questionObj.save_error = '';
    updateSaveStatusBanner();

    try {
      const res = await fetch(`/api/student/attempts/${activeAttemptId}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          question_id: questionObj.question_id,
          selected_answer: selectedKey,
        }),
      });

      if (questionObj.in_flight_answer === selectedKey) {
        questionObj.in_flight_answer = null;
      }

      if (res.status === 401) {
        window.location.replace('/student-login.html');
        return false;
      }
      if (res.status === 403) {
        const forbiddenData = await res.json().catch(() => ({}));
        if (forbiddenData.must_change_password) {
          window.location.replace('/student-change-password.html');
          return false;
        }
        if (seq === questionObj.save_seq) {
          questionObj.save_state = 'error';
          questionObj.save_error = forbiddenData.message || 'Not authorized to save this answer.';
          renderQuestionNavigation();
          updateSaveStatusBanner();
        }
        return false;
      }

      const ansData = await res.json().catch(() => ({}));
      if (
        res.status === 409 &&
        (ansData.code === 'ATTEMPT_EXPIRED' ||
          ansData.code === 'ATTEMPT_ALREADY_SUBMITTED' ||
          ansData.code === 'ATTEMPT_CANCELLED')
      ) {
        await syncAttemptTimerFromServer();
        return false;
      }

      if (seq !== questionObj.save_seq) {
        // Newer answer selection superseded this in-flight request
        return false;
      }

      if (!res.ok || !ansData.saved) {
        questionObj.save_state = 'error';
        questionObj.save_error =
          ansData.message || `Unable to save answer for Question ${questionNumber}.`;
        renderQuestionNavigation();
        updateSaveStatusBanner();
        return false;
      }

      questionObj.saved_answer = ansData.saved.selected_answer;
      questionObj.selected_answer = ansData.saved.selected_answer;
      questionObj.pending_answer = null;
      questionObj.save_state = 'saved';
      questionObj.save_error = '';
      renderQuestionNavigation();
      updateSaveStatusBanner();
      return true;
    } catch {
      if (questionObj.in_flight_answer === selectedKey) {
        questionObj.in_flight_answer = null;
      }
      if (seq === questionObj.save_seq) {
        questionObj.save_state = 'error';
        questionObj.save_error = `Connection error saving Question ${questionNumber}. Reconnect and click Retry Save.`;
        renderQuestionNavigation();
        updateSaveStatusBanner();
      }
      return false;
    }
  }

  async function retryUnsavedAnswers() {
    if (!activeAttempt || !Array.isArray(activeAttempt.questions)) return;
    for (let idx = 0; idx < activeAttempt.questions.length; idx += 1) {
      const q = activeAttempt.questions[idx];
      if (q.pending_answer && q.save_state === 'error') {
        await persistAnswer(q, q.pending_answer, idx + 1);
      }
    }
  }

  function renderQuestionNavigation() {
    if (!activeAttempt || !questionNavGrid) return;
    const questions = activeAttempt.questions || [];
    const answeredCount = questions.filter((item) => Boolean(item.selected_answer)).length;

    if (examProgressText) {
      examProgressText.textContent = `Answered ${answeredCount} of ${questions.length}`;
    }

    questionNavGrid.replaceChildren();

    questions.forEach((q, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAnswered = Boolean(q.selected_answer);
      const isCurrent = idx === currentQuestionIndex;
      const hasSaveError = q.save_state === 'error';

      btn.className = [
        'q-nav-btn',
        isAnswered ? 'is-answered' : 'is-unanswered',
        hasSaveError ? 'is-pending-error' : '',
        isCurrent ? 'is-current' : '',
      ]
        .filter(Boolean)
        .join(' ');
      btn.textContent = String(idx + 1);
      btn.setAttribute(
        'aria-label',
        `Question ${idx + 1}, ${isAnswered ? 'answered' : 'unanswered'}${hasSaveError ? ', save pending retry' : ''}${isCurrent ? ', current' : ''}`
      );
      btn.setAttribute('aria-current', isCurrent ? 'step' : 'false');

      btn.addEventListener('click', () => {
        currentQuestionIndex = idx;
        renderCurrentQuestion();
        renderQuestionNavigation();
      });

      questionNavGrid.appendChild(btn);
    });
  }

  function renderCurrentQuestion() {
    if (!activeAttempt || !examOptionsGroup) return;
    const questions = activeAttempt.questions || [];
    if (questions.length === 0) {
      if (examQuestionCounter) examQuestionCounter.textContent = 'No questions assigned';
      if (examQuestionText) examQuestionText.textContent = 'No questions were found for this attempt.';
      examOptionsGroup.replaceChildren();
      if (prevQuestionBtn) prevQuestionBtn.disabled = true;
      if (nextQuestionBtn) nextQuestionBtn.disabled = true;
      updateSaveStatusBanner();
      return;
    }

    if (currentQuestionIndex < 0) currentQuestionIndex = 0;
    if (currentQuestionIndex >= questions.length) currentQuestionIndex = questions.length - 1;

    const q = questions[currentQuestionIndex];
    const questionNumber = currentQuestionIndex + 1;
    const letters = ['A', 'B', 'C', 'D'];

    if (examQuestionCounter) {
      examQuestionCounter.textContent = `Question ${questionNumber} of ${questions.length}`;
    }
    if (examQuestionMarks) {
      examQuestionMarks.textContent = `${q.marks} Mark${q.marks === 1 ? '' : 's'}`;
    }
    if (examQuestionText) {
      examQuestionText.textContent = q.question_text;
    }

    examOptionsGroup.replaceChildren();

    (q.options || []).forEach((opt, optIdx) => {
      const optionId = opt.option_id || opt.option_key;
      const displayLabel = opt.display_label || letters[optIdx] || optionId;
      const isSelected = q.selected_answer === optionId;
      const label = document.createElement('label');
      label.className = [
        'exam-option-label',
        isSelected ? 'is-selected' : '',
        examLocked ? 'is-disabled' : '',
      ]
        .filter(Boolean)
        .join(' ');
      label.setAttribute('data-option-id', optionId);

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.className = 'exam-option-radio';
      radio.name = `question_${q.question_id}`;
      radio.value = optionId;
      radio.checked = isSelected;
      radio.disabled = examLocked;

      radio.addEventListener('change', () => {
        if (examLocked) return;
        // Avoid unnecessary duplicate requests if same answer is already saved or currently saving
        if (
          (q.saved_answer === optionId && !q.pending_answer && q.save_state === 'saved') ||
          (q.save_state === 'saving' && q.in_flight_answer === optionId)
        ) {
          return;
        }

        q.selected_answer = optionId;
        q.pending_answer = optionId;

        Array.from(examOptionsGroup.children).forEach((optionNode) => {
          optionNode.classList.remove('is-selected');
        });
        label.classList.add('is-selected');
        renderQuestionNavigation();
        persistAnswer(q, optionId, questionNumber);
      });

      const keySpan = document.createElement('span');
      keySpan.className = 'exam-option-key';
      keySpan.textContent = displayLabel;

      const textSpan = document.createElement('span');
      textSpan.className = 'exam-option-text';
      textSpan.textContent = opt.text;

      label.append(radio, keySpan, textSpan);
      examOptionsGroup.appendChild(label);
    });

    if (prevQuestionBtn) {
      prevQuestionBtn.disabled = currentQuestionIndex === 0;
    }
    if (nextQuestionBtn) {
      nextQuestionBtn.disabled = currentQuestionIndex >= questions.length - 1;
    }

    updateSaveStatusBanner();
  }

  function renderExamAttempt(attempt) {
    activeAttemptId = attempt.id;
    examLocked = attempt.status !== 'in_progress';
    autoSubmitting = false;
    pendingAutoSubmit = false;
    activeAttempt = {
      ...attempt,
      questions: (attempt.questions || []).map((q) => ({
        ...q,
        saved_answer: q.selected_answer || null,
        pending_answer: null,
        save_state: q.selected_answer ? 'saved' : 'idle',
        save_error: '',
        in_flight_answer: null,
        save_seq: 0,
      })),
    };
    currentQuestionIndex = 0;

    if (introSection) introSection.hidden = true;
    if (resultSection) resultSection.hidden = true;
    if (examSection) examSection.hidden = false;
    if (examSubmitNotice) examSubmitNotice.hidden = true;

    if (examQuizTitle) examQuizTitle.textContent = attempt.quiz_title || 'Quiz in Progress';
    updateViolationBadge(attempt.violation_count || 0, attempt.max_violations || 2);

    renderCurrentQuestion();
    renderQuestionNavigation();
    startServerCountdown(attempt);
    if (attempt.status === 'in_progress') {
      enableExamCopyRestrictions();
      enableViolationMonitoring();
      enableFullscreenMonitoring();
    } else {
      disableExamCopyRestrictions();
      disableViolationMonitoring();
      disableFullscreenMonitoring();
    }
  }

  async function startOrResume() {
    clearError();
    if (startQuizBtn) {
      startQuizBtn.disabled = true;
      startQuizBtn.textContent = 'Starting Exam...';
    }
    try {
      if (isFullscreenSupported() && !getFullscreenElement()) {
        const entered = await requestExamFullscreen();
        if (!entered || !getFullscreenElement()) {
          showError(
            'Fullscreen mode is required to start this examination. Please allow fullscreen permission and click Start Fullscreen Exam.'
          );
          return;
        }
      }

      const response = await fetch(`/api/student/quizzes/${quizId}/start`, {
        method: 'POST',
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
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showError(data.message || 'Unable to start quiz.');
        return;
      }
      if (data.attempt && data.attempt.status !== 'in_progress') {
        showResult(data.attempt);
        return;
      }
      renderExamAttempt(data.attempt);
    } finally {
      if (startQuizBtn) {
        startQuizBtn.disabled = !quizEligibleToStart;
        startQuizBtn.textContent = quizEligibleToStart
          ? 'Start Fullscreen Exam'
          : 'Attempt Limit Reached';
      }
    }
  }

  async function loadQuizDetails() {
    clearError();
    if (requestedView === 'result' && requestedAttemptId) {
      const rendered = await loadAndRenderReleasedResult(requestedAttemptId);
      if (rendered) return;
    }
    if (!quizId) {
      showError('No quiz selected. Please open a quiz from the Student Dashboard.');
      return;
    }

    const response = await fetch(`/api/student/quizzes/${encodeURIComponent(quizId)}`, {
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

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showError(data.message || 'Unable to load quiz details.');
      return;
    }

    const quiz = data.quiz;
    const attempt = data.attempt;

    if (attempt && attempt.status === 'in_progress') {
      // Automatically restore active attempt & remaining timer on page refresh
      const activeRes = await fetch(`/api/student/attempts/${attempt.id}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      const activeData = await activeRes.json().catch(() => ({}));
      if (activeRes.ok && activeData.attempt) {
        if (activeData.attempt.status === 'in_progress') {
          renderExamAttempt(activeData.attempt);
        } else {
          showResult(activeData.attempt);
        }
        return;
      }
    }

    if (introSection) introSection.hidden = false;
    if (introTitle) introTitle.textContent = quiz.title;
    if (introDesc) introDesc.textContent = quiz.description || 'Complete all assigned questions before the timer expires.';
    if (introTotalQuestions) introTotalQuestions.textContent = String(quiz.total_questions);
    if (introDuration) introDuration.textContent = `${quiz.duration_minutes} mins`;
    if (introTotalMarks) introTotalMarks.textContent = String(quiz.total_marks);
    if (introMaxAttempts) {
      introMaxAttempts.textContent = `${quiz.max_attempts || 1} (${quiz.completed_attempts || 0} used)`;
    }

    quizEligibleToStart = Boolean(quiz.eligible_to_start);
    if (!quizEligibleToStart) {
      if (eligibilityNotice) {
        eligibilityNotice.textContent = `You have already completed the maximum allowed attempts (${quiz.completed_attempts} of ${quiz.max_attempts}) for this quiz.`;
        eligibilityNotice.hidden = false;
      }
      if (startQuizBtn) {
        startQuizBtn.disabled = true;
        startQuizBtn.textContent = 'Attempt Limit Reached';
      }
      if (attempt && attempt.status !== 'in_progress') {
        showResult(attempt);
        if (introSection) introSection.hidden = false;
      }
      return;
    }

    if (fullscreenSupportNotice) {
      if (!isFullscreenSupported()) {
        fullscreenSupportNotice.textContent =
          'Note: Your browser does not support fullscreen mode. Exam focus and tab-switch monitoring will remain active, though browsers cannot block operating-system controls or notifications.';
        fullscreenSupportNotice.hidden = false;
      } else {
        fullscreenSupportNotice.hidden = true;
      }
    }

    if (eligibilityNotice) eligibilityNotice.hidden = true;
    if (startQuizBtn) {
      startQuizBtn.disabled = false;
      startQuizBtn.textContent = 'Start Fullscreen Exam';
    }
  }

  if (startQuizBtn) {
    startQuizBtn.addEventListener('click', startOrResume);
  }

  if (prevQuestionBtn) {
    prevQuestionBtn.addEventListener('click', () => {
      if (currentQuestionIndex > 0) {
        currentQuestionIndex -= 1;
        renderCurrentQuestion();
        renderQuestionNavigation();
      }
    });
  }

  if (nextQuestionBtn) {
    nextQuestionBtn.addEventListener('click', () => {
      const total = activeAttempt && activeAttempt.questions ? activeAttempt.questions.length : 0;
      if (currentQuestionIndex < total - 1) {
        currentQuestionIndex += 1;
        renderCurrentQuestion();
        renderQuestionNavigation();
      }
    });
  }

  if (submitExamBtn) {
    submitExamBtn.addEventListener('click', openSubmitConfirmation);
  }

  if (cancelSubmitBtn) {
    cancelSubmitBtn.addEventListener('click', closeSubmitConfirmation);
  }

  if (confirmSubmitBtn) {
    confirmSubmitBtn.addEventListener('click', submitExamManually);
  }

  if (acknowledgeViolationBtn) {
    acknowledgeViolationBtn.addEventListener('click', () => {
      if (violationWarningModal) {
        violationWarningModal.hidden = true;
      }
      syncFullscreenBannerUi();
    });
  }

  if (resumeFullscreenBtn) {
    resumeFullscreenBtn.addEventListener('click', handleResumeFullscreenClick);
  }

  if (resumeFullscreenModalBtn) {
    resumeFullscreenModalBtn.addEventListener('click', handleResumeFullscreenClick);
  }

  if (retrySaveBtn) {
    retrySaveBtn.addEventListener('click', retryUnsavedAnswers);
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', async () => {
      await syncAttemptTimerFromServer();
      if (!examLocked) {
        await retryUnsavedAnswers();
      }
    });
  }

  const profileOk = await loadStudentProfile();
  if (profileOk) {
    await loadQuizDetails();
  }
});
