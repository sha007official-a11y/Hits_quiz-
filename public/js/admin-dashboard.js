// HITS Secure Quiz Portal - Admin Dashboard & Student Management Logic

document.addEventListener('DOMContentLoaded', async () => {
  const adminInfo = document.getElementById('adminInfo');
  const adminHeaderName = document.getElementById('adminHeaderName');
  const logoutButton = document.getElementById('logoutButton');

  const sidebar = document.getElementById('adminSidebar');
  const sidebarToggle = document.getElementById('sidebarToggle');
  const sidebarCloseBtn = document.getElementById('sidebarCloseBtn');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const sidebarLinks = document.querySelectorAll('.sidebar-link[data-view]');
  const navTargets = document.querySelectorAll('[data-nav-target]');
  const views = document.querySelectorAll('.admin-view');

  const dashboardLoading = document.getElementById('dashboardLoading');
  const dashboardError = document.getElementById('dashboardError');
  const statTotalStudents = document.getElementById('statTotalStudents');
  const statTotalQuestions = document.getElementById('statTotalQuestions');
  const statTotalQuizzes = document.getElementById('statTotalQuizzes');
  const statCompletedAttempts = document.getElementById('statCompletedAttempts');
  const recentActivityContainer = document.getElementById('recentActivityContainer');

  const rosterFileInput = document.getElementById('rosterFileInput');
  const selectCsvBtn = document.getElementById('selectCsvBtn');
  const selectExcelBtn = document.getElementById('selectExcelBtn');
  const importBtn = document.getElementById('importBtn');
  const selectedFileDisplay = document.getElementById('selectedFileDisplay');

  const importAlert = document.getElementById('importAlert');
  const importSummarySection = document.getElementById('importSummarySection');
  const summaryTotal = document.getElementById('summaryTotal');
  const summaryImported = document.getElementById('summaryImported');
  const summaryDuplicates = document.getElementById('summaryDuplicates');
  const summaryInvalid = document.getElementById('summaryInvalid');
  const importIssuesContainer = document.getElementById('importIssuesContainer');
  const importIssuesHeading = document.getElementById('importIssuesHeading');
  const importIssuesBody = document.getElementById('importIssuesBody');

  const totalStudentCount = document.getElementById('totalStudentCount');
  const studentActionAlert = document.getElementById('studentActionAlert');
  const studentSearchForm = document.getElementById('studentSearchForm');
  const studentSearchInput = document.getElementById('studentSearchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const selectAllStudentsCheckbox = document.getElementById('selectAllStudentsCheckbox');
  const selectedStudentsCountLabel = document.getElementById('selectedStudentsCountLabel');
  const removeSelectedStudentsBtn = document.getElementById('removeSelectedStudentsBtn');
  const deleteStudentsConfirmBox = document.getElementById('deleteStudentsConfirmBox');
  const deleteStudentsConfirmText = document.getElementById('deleteStudentsConfirmText');
  const deleteStudentsActiveWarning = document.getElementById('deleteStudentsActiveWarning');
  const confirmDeleteStudentsBtn = document.getElementById('confirmDeleteStudentsBtn');
  const confirmCancelActiveAndDeleteStudentsBtn = document.getElementById(
    'confirmCancelActiveAndDeleteStudentsBtn'
  );
  const cancelDeleteStudentsBtn = document.getElementById('cancelDeleteStudentsBtn');
  const studentTableBody = document.getElementById('studentTableBody');
  const paginationInfo = document.getElementById('paginationInfo');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');

  const totalImportFilesCount = document.getElementById('totalImportFilesCount');
  const studentImportsAlert = document.getElementById('studentImportsAlert');
  const deleteImportConfirmBox = document.getElementById('deleteImportConfirmBox');
  const deleteImportConfirmText = document.getElementById('deleteImportConfirmText');
  const alsoRemoveImportStudentsLabel = document.getElementById('alsoRemoveImportStudentsLabel');
  const alsoRemoveImportStudentsCheckbox = document.getElementById('alsoRemoveImportStudentsCheckbox');
  const alsoRemoveImportStudentsText = document.getElementById('alsoRemoveImportStudentsText');
  const deleteImportActiveWarning = document.getElementById('deleteImportActiveWarning');
  const confirmDeleteImportBtn = document.getElementById('confirmDeleteImportBtn');
  const confirmDeleteImportCancelActiveBtn = document.getElementById(
    'confirmDeleteImportCancelActiveBtn'
  );
  const cancelDeleteImportBtn = document.getElementById('cancelDeleteImportBtn');
  const studentImportsTableBody = document.getElementById('studentImportsTableBody');

  const questionImportMode = document.getElementById('questionImportMode');
  const importNewSetTitleGroup = document.getElementById('importNewSetTitleGroup');
  const importNewSetDescGroup = document.getElementById('importNewSetDescGroup');
  const importSetTitle = document.getElementById('importSetTitle');
  const importSetDescription = document.getElementById('importSetDescription');
  const importExistingSetGroup = document.getElementById('importExistingSetGroup');
  const importTargetSetSelect = document.getElementById('importTargetSetSelect');
  const importReplaceNotice = document.getElementById('importReplaceNotice');

  const questionFileInput = document.getElementById('questionFileInput');
  const selectQuestionFileBtn = document.getElementById('selectQuestionFileBtn');
  const extractQuestionsBtn = document.getElementById('extractQuestionsBtn');
  const selectedQuestionFileDisplay = document.getElementById('selectedQuestionFileDisplay');
  const questionImportAlert = document.getElementById('questionImportAlert');
  const questionReviewSection = document.getElementById('questionReviewSection');
  const reviewTotalExtracted = document.getElementById('reviewTotalExtracted');
  const reviewReadyCount = document.getElementById('reviewReadyCount');
  const reviewNeedsAttentionCount = document.getElementById('reviewNeedsAttentionCount');
  const reviewSelectedCount = document.getElementById('reviewSelectedCount');
  const selectAllValidBtn = document.getElementById('selectAllValidBtn');
  const deselectAllBtn = document.getElementById('deselectAllBtn');
  const assignDefaultMarksBtn = document.getElementById('assignDefaultMarksBtn');
  const approveQuestionsBtn = document.getElementById('approveQuestionsBtn');
  const reviewQuestionsList = document.getElementById('reviewQuestionsList');

  const totalQuestionSetsCount = document.getElementById('totalQuestionSetsCount');
  const toggleNewSetFormBtn = document.getElementById('toggleNewSetFormBtn');
  const questionSetsAlert = document.getElementById('questionSetsAlert');
  const createEmptySetForm = document.getElementById('createEmptySetForm');
  const newSetTitleInput = document.getElementById('newSetTitleInput');
  const newSetDescInput = document.getElementById('newSetDescInput');
  const saveNewSetBtn = document.getElementById('saveNewSetBtn');
  const cancelNewSetBtn = document.getElementById('cancelNewSetBtn');
  const deleteSetConfirmBox = document.getElementById('deleteSetConfirmBox');
  const deleteSetConfirmText = document.getElementById('deleteSetConfirmText');
  const deleteSetUsageWarning = document.getElementById('deleteSetUsageWarning');
  const confirmDeleteSetBtn = document.getElementById('confirmDeleteSetBtn');
  const cancelDeleteSetBtn = document.getElementById('cancelDeleteSetBtn');
  const questionSetsTableBody = document.getElementById('questionSetsTableBody');

  const setInspectorPanel = document.getElementById('setInspectorPanel');
  const inspectorSetTitle = document.getElementById('inspectorSetTitle');
  const inspectorSetDescription = document.getElementById('inspectorSetDescription');
  const inspectorEditSetMetaBtn = document.getElementById('inspectorEditSetMetaBtn');
  const inspectorReplaceFileBtn = document.getElementById('inspectorReplaceFileBtn');
  const closeSetInspectorBtn = document.getElementById('closeSetInspectorBtn');
  const inspectorQuizUsageNotice = document.getElementById('inspectorQuizUsageNotice');
  const inspectorActionAlert = document.getElementById('inspectorActionAlert');
  const editSetMetaForm = document.getElementById('editSetMetaForm');
  const editSetMetaTitle = document.getElementById('editSetMetaTitle');
  const editSetMetaDesc = document.getElementById('editSetMetaDesc');
  const saveSetMetaBtn = document.getElementById('saveSetMetaBtn');
  const cancelSetMetaBtn = document.getElementById('cancelSetMetaBtn');
  const deleteSetQuestionConfirmBox = document.getElementById('deleteSetQuestionConfirmBox');
  const deleteSetQuestionConfirmText = document.getElementById('deleteSetQuestionConfirmText');
  const confirmDeleteSetQuestionBtn = document.getElementById('confirmDeleteSetQuestionBtn');
  const cancelDeleteSetQuestionBtn = document.getElementById('cancelDeleteSetQuestionBtn');
  const editSetQuestionForm = document.getElementById('editSetQuestionForm');
  const editSetQText = document.getElementById('editSetQText');
  const editSetOptA = document.getElementById('editSetOptA');
  const editSetOptB = document.getElementById('editSetOptB');
  const editSetOptC = document.getElementById('editSetOptC');
  const editSetOptD = document.getElementById('editSetOptD');
  const editSetCorrectAns = document.getElementById('editSetCorrectAns');
  const editSetMarks = document.getElementById('editSetMarks');
  const saveEditedSetQuestionBtn = document.getElementById('saveEditedSetQuestionBtn');
  const cancelEditSetQuestionBtn = document.getElementById('cancelEditSetQuestionBtn');
  const inspectorQuestionsTableBody = document.getElementById('inspectorQuestionsTableBody');

  const totalQuestionBankCount = document.getElementById('totalQuestionBankCount');
  const addSingleQuestionForm = document.getElementById('addSingleQuestionForm');
  const singleQuestionSetSelect = document.getElementById('singleQuestionSetSelect');
  const singleQuestionAlert = document.getElementById('singleQuestionAlert');
  const saveSingleQuestionBtn = document.getElementById('saveSingleQuestionBtn');

  const questionSearchForm = document.getElementById('questionSearchForm');
  const questionBankSetFilter = document.getElementById('questionBankSetFilter');
  const questionSearchInput = document.getElementById('questionSearchInput');
  const clearQuestionSearchBtn = document.getElementById('clearQuestionSearchBtn');
  const questionBankTableBody = document.getElementById('questionBankTableBody');
  const questionPaginationInfo = document.getElementById('questionPaginationInfo');
  const prevQuestionPageBtn = document.getElementById('prevQuestionPageBtn');
  const nextQuestionPageBtn = document.getElementById('nextQuestionPageBtn');

  const createQuizForm = document.getElementById('createQuizForm');
  const createQuizHeading = document.getElementById('createQuizHeading');
  const createQuizBankCount = document.getElementById('createQuizBankCount');
  const createQuizAlert = document.getElementById('createQuizAlert');
  const createQuizSubmitBtn = document.getElementById('createQuizSubmitBtn');
  const previewQuizBtn = document.getElementById('previewQuizBtn');
  const cancelEditQuizBtn = document.getElementById('cancelEditQuizBtn');
  const quizPoolModeSelect = document.getElementById('quizPoolModeSelect');
  const quizSelectedPoolCountBadge = document.getElementById('quizSelectedPoolCountBadge');
  const quizSelectedSetsSummary = document.getElementById('quizSelectedSetsSummary');
  const quizSetsSelectionContainer = document.getElementById('quizSetsSelectionContainer');
  const quizSetsChecklist = document.getElementById('quizSetsChecklist');
  const quizSelectAllSetsBtn = document.getElementById('quizSelectAllSetsBtn');
  const quizDeselectAllSetsBtn = document.getElementById('quizDeselectAllSetsBtn');
  const quizCustomPoolContainer = document.getElementById('quizCustomPoolContainer');
  const quizPoolChecklist = document.getElementById('quizPoolChecklist');
  const quizSelectAllPoolQuestionsBtn = document.getElementById('quizSelectAllPoolQuestionsBtn');
  const quizDeselectAllPoolQuestionsBtn = document.getElementById('quizDeselectAllPoolQuestionsBtn');
  const quizPoolHint = document.getElementById('quizPoolHint');
  const quizTotalQuestionsInput = document.getElementById('quizTotalQuestions');
  const quizTimerModeSelect = document.getElementById('quizTimerMode');
  const perQuestionTimerGroup = document.getElementById('perQuestionTimerGroup');
  const overallTimerGroup = document.getElementById('overallTimerGroup');
  const quizPerQuestionSecondsInput = document.getElementById('quizPerQuestionSeconds');
  const quizReviewPeriodSecondsInput = document.getElementById('quizReviewPeriodSeconds');
  const quizTimerCalculatedSummary = document.getElementById('quizTimerCalculatedSummary');
  const quizDurationInput = document.getElementById('quizDuration');
  const quizMarksPerQuestionInput = document.getElementById('quizMarksPerQuestion');
  const quizUseBankMarksCheckbox = document.getElementById('quizUseBankMarks');
  const quizTotalMarksInput = document.getElementById('quizTotalMarks');
  const quizMaxAttemptsInput = document.getElementById('quizMaxAttempts');
  const quizPreviewPanel = document.getElementById('quizPreviewPanel');
  const previewQuizTitle = document.getElementById('previewQuizTitle');
  const previewQuizQuestions = document.getElementById('previewQuizQuestions');
  const previewQuizDuration = document.getElementById('previewQuizDuration');
  const previewQuizTotalMarks = document.getElementById('previewQuizTotalMarks');
  const previewQuizBankCount = document.getElementById('previewQuizBankCount');
  const previewQuizStatus = document.getElementById('previewQuizStatus');
  const editFromPreviewBtn = document.getElementById('editFromPreviewBtn');
  const confirmSaveQuizBtn = document.getElementById('confirmSaveQuizBtn');
  const durationPresetBtns = document.querySelectorAll('.duration-preset-btn');

  const manageQuizzesAlert = document.getElementById('manageQuizzesAlert');
  const manageQuizzesTableBody = document.getElementById('manageQuizzesTableBody');
  const deleteQuizConfirmBox = document.getElementById('deleteQuizConfirmBox');
  const deleteQuizConfirmText = document.getElementById('deleteQuizConfirmText');
  const deleteQuizImpactSummary = document.getElementById('deleteQuizImpactSummary');
  const deleteQuizActiveWarning = document.getElementById('deleteQuizActiveWarning');
  const deleteQuizConfirmInput = document.getElementById('deleteQuizConfirmInput');
  const confirmDeleteQuizBtn = document.getElementById('confirmDeleteQuizBtn');
  const cancelDeleteQuizBtn = document.getElementById('cancelDeleteQuizBtn');
  const quizDetailsPanel = document.getElementById('quizDetailsPanel');
  const closeQuizDetailsBtn = document.getElementById('closeQuizDetailsBtn');
  const detailQuizTitle = document.getElementById('detailQuizTitle');
  const detailQuizDescription = document.getElementById('detailQuizDescription');
  const detailQuizQuestions = document.getElementById('detailQuizQuestions');
  const detailQuizDuration = document.getElementById('detailQuizDuration');
  const detailQuizMarks = document.getElementById('detailQuizMarks');
  const detailQuizMaxAttempts = document.getElementById('detailQuizMaxAttempts');
  const detailQuizPoolSize = document.getElementById('detailQuizPoolSize');
  const detailQuizStatus = document.getElementById('detailQuizStatus');

  const resultsAlert = document.getElementById('resultsAlert');
  const overviewAttemptedStudents = document.getElementById('overviewAttemptedStudents');
  const overviewSubmittedAttempts = document.getElementById('overviewSubmittedAttempts');
  const overviewCancelledAttempts = document.getElementById('overviewCancelledAttempts');
  const overviewAverageScore = document.getElementById('overviewAverageScore');
  const overviewQuizzesWithResults = document.getElementById('overviewQuizzesWithResults');
  const resultsQuizDirectoryPanel = document.getElementById('resultsQuizDirectoryPanel');
  const adminQuizResultsCardGrid = document.getElementById('adminQuizResultsCardGrid');
  const refreshQuizDirectoryBtn = document.getElementById('refreshQuizDirectoryBtn');
  const resultsQuizDetailView = document.getElementById('resultsQuizDetailView');
  const backToQuizzesBtn = document.getElementById('backToQuizzesBtn');
  const selectedQuizResultsTitle = document.getElementById('selectedQuizResultsTitle');
  const selectedQuizResultsMeta = document.getElementById('selectedQuizResultsMeta');
  const selectedQuizReleaseBtn = document.getElementById('selectedQuizReleaseBtn');
  const resultsQuizFilter = document.getElementById('resultsQuizFilter');
  const resultsStatusFilter = document.getElementById('resultsStatusFilter');
  const resultsSearchInput = document.getElementById('resultsSearchInput');
  const resultsSearchBtn = document.getElementById('resultsSearchBtn');
  const clearResultsFilterBtn = document.getElementById('clearResultsFilterBtn');
  const refreshResultsBtn = document.getElementById('refreshResultsBtn');
  const exportResultsCsvBtn = document.getElementById('exportResultsCsvBtn');
  const selectAllResultsCheckbox = document.getElementById('selectAllResultsCheckbox');
  const selectedResultsCountLabel = document.getElementById('selectedResultsCountLabel');
  const resultsDeleteScopeHint = document.getElementById('resultsDeleteScopeHint');
  const deleteResultsBtn = document.getElementById('deleteResultsBtn');
  const deleteResultsConfirmBox = document.getElementById('deleteResultsConfirmBox');
  const deleteResultsConfirmText = document.getElementById('deleteResultsConfirmText');
  const deleteResultsImpactWarning = document.getElementById('deleteResultsImpactWarning');
  const confirmDeleteResultsBtn = document.getElementById('confirmDeleteResultsBtn');
  const cancelDeleteResultsBtn = document.getElementById('cancelDeleteResultsBtn');
  const selectedQuizResultsLabel = document.getElementById('selectedQuizResultsLabel');
  const adminResultsLoading = document.getElementById('adminResultsLoading');
  const adminResultsTableBody = document.getElementById('adminResultsTableBody');
  const adminResultDetailPanel = document.getElementById('adminResultDetailPanel');
  const adminResultDetailTitle = document.getElementById('adminResultDetailTitle');
  const adminResultDetailMeta = document.getElementById('adminResultDetailMeta');
  const adminResultCancelledBanner = document.getElementById('adminResultCancelledBanner');
  const closeAdminResultDetailBtn = document.getElementById('closeAdminResultDetailBtn');
  const adminResultDetailViolations = document.getElementById('adminResultDetailViolations');
  const adminResultDetailQuestions = document.getElementById('adminResultDetailQuestions');

  const VALID_VIEWS = new Set([
    'dashboard',
    'student-management',
    'question-bank',
    'create-quiz',
    'manage-quizzes',
    'results',
  ]);

  let selectedFile = null;
  let currentPage = 1;
  let currentSearch = '';
  const PAGE_LIMIT = 10;
  const selectedStudentIds = new Set();
  let cachedPageStudents = [];
  let pendingDeleteStudentIds = [];
  let pendingDeleteImportItem = null;
  let selectedQuestionFile = null;
  let extractedReviewItems = [];
  let questionPage = 1;
  let questionSearch = '';
  let questionBankSetFilterId = '';
  let cachedBankQuestions = [];
  let cachedQuestionSets = [];
  let activeInspectorSetId = null;
  let editingSetQuestionId = null;
  let pendingDeleteSetId = null;
  let pendingDeleteSetQuestionId = null;
  const selectedQuizSetIds = new Set();
  const selectedQuizManualQuestionIds = new Set();
  let editingQuizId = null;
  let pendingDeleteQuizId = null;
  let pendingDeleteQuizTitle = '';
  let pendingDeleteQuizHasActive = false;
  let isDeletingQuiz = false;
  const RESULTS_QUIZ_FILTER_STORAGE_KEY = 'hits_admin_results_quiz_filter';
  let cachedAdminQuizzes = [];
  let cachedAdminResults = [];
  const selectedResultKeys = new Set();
  let pendingResultsDeleteAction = null;
  let isDeletingResults = false;
  let hasInitializedResultsQuizFilter = false;
  let activeResultsQuizId = null;
  let initialDashboardReady = false;
  let resultsFetchSequence = 0;
  let dashboardOverviewDirty = false;
  let resultsViewDirty = false;
  let questionSetsDirty = false;

  function makeResultSelectionKey(quizId, studentId) {
    const qId = Number(quizId);
    const sId = Number(studentId);
    if (!Number.isInteger(qId) || qId < 1 || !Number.isInteger(sId) || sId < 1) return '';
    return `${qId}:${sId}`;
  }

  function getSavedResultsQuizFilterValue() {
    try {
      return window.sessionStorage.getItem(RESULTS_QUIZ_FILTER_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  function saveResultsQuizFilterValue(val) {
    try {
      window.sessionStorage.setItem(RESULTS_QUIZ_FILTER_STORAGE_KEY, String(val || ''));
    } catch {
      // Ignore storage access errors in restricted browser contexts
    }
  }

  function redirectToLogin() {
    window.location.replace('/admin-login.html');
  }

  function closeMobileSidebar() {
    if (sidebar) sidebar.classList.remove('is-open');
    if (sidebarBackdrop) sidebarBackdrop.hidden = true;
    if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'false');
  }

  function openMobileSidebar() {
    if (sidebar) sidebar.classList.add('is-open');
    if (sidebarBackdrop) sidebarBackdrop.hidden = false;
    if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'true');
  }

  function activateView(viewName, focusTarget = null) {
    const resolvedView = VALID_VIEWS.has(viewName) ? viewName : 'dashboard';

    views.forEach((section) => {
      section.hidden = section.id !== `view-${resolvedView}`;
    });

    sidebarLinks.forEach((link) => {
      const isMatch = link.getAttribute('data-view') === resolvedView;
      link.classList.toggle('active', isMatch);
    });

    if (window.location.hash !== `#${resolvedView}`) {
      history.replaceState(null, '', `#${resolvedView}`);
    }

    closeMobileSidebar();

    if (resolvedView === 'dashboard') {
      if (initialDashboardReady && dashboardOverviewDirty) {
        dashboardOverviewDirty = false;
        loadDashboardOverview();
      }
    } else if (resolvedView === 'question-bank') {
      if (initialDashboardReady && questionSetsDirty) {
        questionSetsDirty = false;
        loadQuestionSets();
      }
    } else if (resolvedView === 'student-management') {
      if (focusTarget === 'search' && studentSearchInput) {
        studentSearchInput.focus();
      } else if (focusTarget === 'upload' && selectCsvBtn) {
        selectCsvBtn.focus();
      }
    } else if (resolvedView === 'manage-quizzes') {
      if (initialDashboardReady) {
        loadAdminQuizzes();
      }
    } else if (resolvedView === 'results') {
      if (initialDashboardReady) {
        resultsViewDirty = false;
        loadAdminQuizzes().then(() =>
          activeResultsQuizId ? loadAdminResults() : loadResultsOverviewOnly()
        );
      }
    }
  }

  function renderRecentActivity(items) {
    if (!recentActivityContainer) return;
    recentActivityContainer.replaceChildren();

    if (!Array.isArray(items) || items.length === 0) {
      const box = document.createElement('div');
      box.className = 'empty-state-box';

      const title = document.createElement('p');
      title.className = 'empty-state-title';
      title.textContent = 'No recent activity yet.';

      const text = document.createElement('p');
      text.className = 'empty-state-text';
      text.textContent =
        'Activity will appear here once quizzes are created or examination attempts are completed.';

      box.append(title, text);
      recentActivityContainer.appendChild(box);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'activity-list';

    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'activity-item';

      const desc = document.createElement('span');
      desc.className = 'activity-desc';
      desc.textContent = item.description || '';

      const ts = document.createElement('span');
      ts.className = 'activity-time';
      ts.textContent = item.timestamp || '';

      li.append(desc, ts);
      list.appendChild(li);
    });

    recentActivityContainer.appendChild(list);
  }

  async function loadDashboardOverview() {
    if (dashboardLoading) dashboardLoading.hidden = false;
    if (dashboardError) {
      dashboardError.textContent = '';
      dashboardError.hidden = true;
    }

    try {
      const response = await fetch('/api/admin/dashboard', {
        method: 'GET',
        credentials: 'same-origin',
      });

      if (response.status === 401) {
        redirectToLogin();
        return false;
      }

      if (!response.ok) {
        if (dashboardError) {
          dashboardError.textContent = 'Unable to load dashboard statistics.';
          dashboardError.hidden = false;
        }
        return false;
      }

      const data = await response.json();
      const admin = data.admin || {};
      const stats = data.stats || {};

      if (adminInfo && admin.username) {
        adminInfo.textContent = `Signed in as ${admin.username}`;
      }
      if (adminHeaderName && admin.username) {
        adminHeaderName.textContent = admin.username;
      }

      if (statTotalStudents) {
        statTotalStudents.textContent = String(stats.totalStudents ?? 0);
      }
      if (statTotalQuestions) {
        statTotalQuestions.textContent = String(stats.totalQuestions ?? 0);
      }
      if (statTotalQuizzes) {
        statTotalQuizzes.textContent = String(stats.totalQuizzes ?? 0);
      }
      if (statCompletedAttempts) {
        statCompletedAttempts.textContent = String(stats.completedAttempts ?? 0);
      }

      renderRecentActivity(data.recentActivity);
      return true;
    } catch {
      if (dashboardError) {
        dashboardError.textContent =
          'Unable to connect to the server while loading dashboard statistics.';
        dashboardError.hidden = false;
      }
      return false;
    } finally {
      if (dashboardLoading) dashboardLoading.hidden = true;
    }
  }

  function showImportAlert(type, message) {
    if (!importAlert) return;
    importAlert.className = `form-alert ${
      type === 'success' ? 'form-alert-success' : 'form-alert-error'
    }`;
    importAlert.textContent = message;
    importAlert.hidden = false;
  }

  function clearImportAlert() {
    if (!importAlert) return;
    importAlert.textContent = '';
    importAlert.hidden = true;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function renderImportSummary(summary, issues, headingLabel) {
    if (!importSummarySection || !summary) return;

    summaryTotal.textContent = String(summary.totalRows ?? 0);
    summaryImported.textContent = String(summary.importedCount ?? 0);
    summaryDuplicates.textContent = String(summary.duplicateCount ?? 0);
    summaryInvalid.textContent = String(summary.invalidCount ?? 0);
    importSummarySection.hidden = false;

    if (!importIssuesContainer || !importIssuesBody) return;
    importIssuesBody.replaceChildren();

    if (!Array.isArray(issues) || issues.length === 0) {
      importIssuesContainer.hidden = true;
      return;
    }

    if (importIssuesHeading) {
      importIssuesHeading.textContent = headingLabel || 'Row Issues';
    }

    issues.forEach((item) => {
      const tr = document.createElement('tr');

      const tdRow = document.createElement('td');
      tdRow.textContent = String(item.rowNumber ?? '-');

      const tdRoll = document.createElement('td');
      tdRoll.textContent = item.roll_number || '-';

      const tdEmail = document.createElement('td');
      tdEmail.textContent = item.email || '-';

      const tdStatus = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `status-badge ${
        item.status === 'Invalid' ? 'status-badge-danger' : 'status-badge-warning'
      }`;
      badge.textContent = item.status || 'Issue';
      tdStatus.appendChild(badge);

      const tdReason = document.createElement('td');
      tdReason.textContent = item.reason || '';

      tr.append(tdRow, tdRoll, tdEmail, tdStatus, tdReason);
      importIssuesBody.appendChild(tr);
    });

    importIssuesContainer.hidden = false;
  }

  async function refreshStudentCount() {
    const response = await fetch('/api/admin/students/count', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    if (!response.ok) return;

    const data = await response.json();
    if (totalStudentCount && typeof data.totalStudents === 'number') {
      totalStudentCount.textContent = String(data.totalStudents);
    }
  }

  function updateBulkStudentSelectionUI() {
    if (selectedStudentsCountLabel) {
      selectedStudentsCountLabel.textContent = `${selectedStudentIds.size} selected`;
    }
    if (removeSelectedStudentsBtn) {
      removeSelectedStudentsBtn.disabled = selectedStudentIds.size === 0;
    }
    if (selectAllStudentsCheckbox) {
      const pageIds = cachedPageStudents.map((s) => s.id);
      const allPageSelected =
        pageIds.length > 0 && pageIds.every((id) => selectedStudentIds.has(id));
      selectAllStudentsCheckbox.checked = allPageSelected;
      selectAllStudentsCheckbox.indeterminate =
        !allPageSelected && pageIds.some((id) => selectedStudentIds.has(id));
    }
  }

  function openStudentDeleteConfirmation(studentList) {
    clearBoxAlert(studentActionAlert);
    if (!Array.isArray(studentList) || studentList.length === 0) return;

    pendingDeleteStudentIds = studentList.map((s) => s.id);
    if (deleteStudentsActiveWarning) {
      deleteStudentsActiveWarning.textContent = '';
      deleteStudentsActiveWarning.hidden = true;
    }
    if (confirmCancelActiveAndDeleteStudentsBtn) {
      confirmCancelActiveAndDeleteStudentsBtn.hidden = true;
    }
    if (confirmDeleteStudentsBtn) {
      confirmDeleteStudentsBtn.hidden = false;
    }

    if (deleteStudentsConfirmText) {
      if (studentList.length === 1) {
        const st = studentList[0];
        deleteStudentsConfirmText.textContent = `Remove student "${st.name}" (Roll No: ${st.roll_number})? They will no longer be able to log in; any historical exam attempts, answers, and results will be safely preserved.`;
      } else {
        deleteStudentsConfirmText.textContent = `Remove ${studentList.length} selected student(s)? They will no longer be able to log in; any historical exam attempts, answers, and results will be safely preserved.`;
      }
    }

    if (deleteStudentsConfirmBox) {
      deleteStudentsConfirmBox.hidden = false;
      deleteStudentsConfirmBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  async function loadStudents() {
    if (!studentTableBody) return;

    const params = new URLSearchParams({
      page: String(currentPage),
      limit: String(PAGE_LIMIT),
    });
    if (currentSearch) {
      params.set('search', currentSearch);
    }

    const response = await fetch(`/api/admin/students?${params.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (response.status === 401) {
      redirectToLogin();
      return;
    }

    if (!response.ok) {
      cachedPageStudents = [];
      updateBulkStudentSelectionUI();
      studentTableBody.replaceChildren();
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'table-empty';
      td.textContent = 'Unable to load student records.';
      tr.appendChild(td);
      studentTableBody.appendChild(tr);
      return;
    }

    const data = await response.json();
    const students = data.students || [];
    cachedPageStudents = students;
    const pagination = data.pagination || { page: 1, total: 0, totalPages: 1 };

    studentTableBody.replaceChildren();

    if (students.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'table-empty';
      td.textContent = currentSearch
        ? 'No matching students found.'
        : 'No students imported yet. Upload a CSV or Excel file to begin.';
      tr.appendChild(td);
      studentTableBody.appendChild(tr);
    } else {
      students.forEach((student) => {
        const tr = document.createElement('tr');

        const tdCheck = document.createElement('td');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'student-row-checkbox';
        cb.value = String(student.id);
        cb.checked = selectedStudentIds.has(student.id);
        cb.setAttribute('aria-label', `Select ${student.name} (${student.roll_number})`);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedStudentIds.add(student.id);
          else selectedStudentIds.delete(student.id);
          updateBulkStudentSelectionUI();
        });
        tdCheck.appendChild(cb);

        const tdRoll = document.createElement('td');
        tdRoll.textContent = student.roll_number;

        const tdName = document.createElement('td');
        tdName.textContent = student.name;

        const tdEmail = document.createElement('td');
        tdEmail.textContent = student.email;

        const tdStatus = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = 'status-badge status-badge-success';
        badge.textContent = student.account_status || 'Imported';
        tdStatus.appendChild(badge);
        if ((student.active_attempt_count || 0) > 0) {
          const examBadge = document.createElement('span');
          examBadge.className = 'status-badge status-badge-warning';
          examBadge.style.marginLeft = '0.35rem';
          examBadge.textContent = 'Exam Active';
          tdStatus.appendChild(examBadge);
        }

        const tdAction = document.createElement('td');
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-outline btn-sm';
        delBtn.textContent = 'Remove';
        delBtn.addEventListener('click', () => openStudentDeleteConfirmation([student]));
        tdAction.appendChild(delBtn);

        tr.append(tdCheck, tdRoll, tdName, tdEmail, tdStatus, tdAction);
        studentTableBody.appendChild(tr);
      });
    }

    updateBulkStudentSelectionUI();

    if (paginationInfo) {
      paginationInfo.textContent = `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} total)`;
    }
    if (prevPageBtn) {
      prevPageBtn.disabled = pagination.page <= 1;
    }
    if (nextPageBtn) {
      nextPageBtn.disabled = pagination.page >= pagination.totalPages;
    }
  }

  async function loadStudentImportFiles() {
    if (!studentImportsTableBody) return;
    const response = await fetch('/api/admin/students/imports', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    if (!response.ok) return;

    const data = await response.json().catch(() => ({}));
    const files = data.files || [];
    if (totalImportFilesCount) totalImportFilesCount.textContent = String(files.length);

    studentImportsTableBody.replaceChildren();
    if (files.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'table-empty';
      td.textContent = 'No student CSV or Excel files uploaded yet.';
      tr.appendChild(td);
      studentImportsTableBody.appendChild(tr);
      return;
    }

    files.forEach((fileItem) => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      const strongName = document.createElement('strong');
      strongName.textContent = fileItem.original_filename;
      const metaLine = document.createElement('div');
      metaLine.className = 'auth-helper-note';
      metaLine.textContent = `${formatBytes(fileItem.file_size_bytes || 0)} · ${fileItem.active_linked_count || 0} active student(s)`;
      tdName.append(strongName, metaLine);

      const tdDate = document.createElement('td');
      tdDate.textContent = fileItem.created_at || '-';

      const tdCounts = document.createElement('td');
      tdCounts.textContent = `${fileItem.imported_count} imported / ${fileItem.total_rows} rows (${fileItem.duplicate_count} dup)`;

      const tdStatus = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `status-badge ${
        fileItem.status === 'imported' ? 'status-badge-success' : 'status-badge-warning'
      }`;
      badge.textContent = fileItem.status === 'imported' ? 'Imported' : 'Duplicates / Partial';
      tdStatus.appendChild(badge);

      const tdAction = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-outline btn-sm';
      delBtn.textContent = 'Delete File';
      delBtn.addEventListener('click', () => {
        clearBoxAlert(studentImportsAlert);
        pendingDeleteImportItem = fileItem;
        if (deleteImportActiveWarning) {
          deleteImportActiveWarning.textContent = '';
          deleteImportActiveWarning.hidden = true;
        }
        if (confirmDeleteImportCancelActiveBtn) {
          confirmDeleteImportCancelActiveBtn.hidden = true;
        }
        if (confirmDeleteImportBtn) confirmDeleteImportBtn.hidden = false;

        if (deleteImportConfirmText) {
          deleteImportConfirmText.textContent = `Delete uploaded file "${fileItem.original_filename}" and its import record? Deleting the file alone does NOT delete student accounts.`;
        }
        if (alsoRemoveImportStudentsCheckbox) alsoRemoveImportStudentsCheckbox.checked = false;
        if (alsoRemoveImportStudentsLabel) {
          if ((fileItem.exclusive_active_count || 0) > 0) {
            if (alsoRemoveImportStudentsText) {
              alsoRemoveImportStudentsText.textContent = `Also remove ${fileItem.exclusive_active_count} active student(s) imported exclusively from this file (students also in other imports will stay active)`;
            }
            alsoRemoveImportStudentsLabel.hidden = false;
          } else {
            alsoRemoveImportStudentsLabel.hidden = true;
          }
        }
        if (deleteImportConfirmBox) {
          deleteImportConfirmBox.hidden = false;
          deleteImportConfirmBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
      tdAction.appendChild(delBtn);

      tr.append(tdName, tdDate, tdCounts, tdStatus, tdAction);
      studentImportsTableBody.appendChild(tr);
    });
  }

  // Bind navigation & mobile sidebar drawer immediately
  const initialHash = window.location.hash.replace('#', '');
  activateView(initialHash || 'dashboard');

  if (sidebarToggle) {
    sidebarToggle.addEventListener('click', () => {
      if (sidebar && sidebar.classList.contains('is-open')) {
        closeMobileSidebar();
      } else {
        openMobileSidebar();
      }
    });
  }

  if (sidebarCloseBtn) {
    sidebarCloseBtn.addEventListener('click', closeMobileSidebar);
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', closeMobileSidebar);
  }

  sidebarLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const targetView = link.getAttribute('data-view');
      activateView(targetView);
    });
  });

  navTargets.forEach((el) => {
    el.addEventListener('click', (event) => {
      event.preventDefault();
      const targetView = el.getAttribute('data-nav-target');
      const focusTarget = el.getAttribute('data-focus');
      activateView(targetView, focusTarget);
    });
  });

  window.addEventListener('hashchange', () => {
    const hashView = window.location.hash.replace('#', '');
    activateView(hashView || 'dashboard');
  });

  const ok = await loadDashboardOverview();
  if (!ok) {
    return;
  }
  initialDashboardReady = true;

  await Promise.allSettled([
    refreshStudentCount(),
    loadQuestionSets(),
    loadStudents(),
    loadStudentImportFiles(),
    loadQuestionBank(),
    loadAdminQuizzes().then(() =>
      activeResultsQuizId ? loadAdminResults() : loadResultsOverviewOnly()
    ),
    refreshQuizPoolChecklist(),
  ]);

  if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true;
      logoutButton.textContent = 'Logging out...';

      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      } finally {
        redirectToLogin();
      }
    });
  }

  if (selectCsvBtn && rosterFileInput) {
    selectCsvBtn.addEventListener('click', () => {
      rosterFileInput.accept = '.csv,text/csv';
      rosterFileInput.value = '';
      rosterFileInput.click();
    });
  }

  if (selectExcelBtn && rosterFileInput) {
    selectExcelBtn.addEventListener('click', () => {
      rosterFileInput.accept =
        '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
      rosterFileInput.value = '';
      rosterFileInput.click();
    });
  }

  if (rosterFileInput) {
    rosterFileInput.addEventListener('change', () => {
      clearImportAlert();
      const file = rosterFileInput.files && rosterFileInput.files[0];
      selectedFile = file || null;

      if (!selectedFile) {
        if (selectedFileDisplay) {
          selectedFileDisplay.textContent =
            'No file selected. Supported formats: .csv, .xlsx, .xls (max 5 MB).';
        }
        if (importBtn) importBtn.disabled = true;
        return;
      }

      if (selectedFileDisplay) {
        selectedFileDisplay.textContent = `Selected file: ${selectedFile.name} (${formatBytes(
          selectedFile.size
        )})`;
      }
      if (importBtn) importBtn.disabled = false;
    });
  }

  if (importBtn) {
    importBtn.addEventListener('click', async () => {
      clearImportAlert();
      if (!selectedFile) {
        showImportAlert('error', 'Please select a CSV or Excel file first.');
        return;
      }

      const formData = new FormData();
      formData.append('file', selectedFile);

      importBtn.disabled = true;
      importBtn.textContent = 'Importing...';

      try {
        const response = await fetch('/api/admin/students/import', {
          method: 'POST',
          credentials: 'same-origin',
          body: formData,
        });

        if (response.status === 401) {
          redirectToLogin();
          return;
        }

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          showImportAlert('error', data.message || 'Failed to import student roster.');
          if (data.summary) {
            renderImportSummary(
              data.summary,
              data.invalid || [],
              'Invalid Rows (Fix Before Importing)'
            );
          } else if (importSummarySection) {
            importSummarySection.hidden = true;
          }
          return;
        }

        showImportAlert('success', data.message || 'Student roster imported successfully.');
        renderImportSummary(
          data.summary,
          data.conflicts || [],
          'Duplicate / Conflicting Records Skipped'
        );

        currentPage = 1;
        await Promise.all([
          loadDashboardOverview(),
          refreshStudentCount(),
          loadStudents(),
          loadStudentImportFiles(),
        ]);
      } catch {
        showImportAlert('error', 'Unable to reach the server during import. Please try again.');
      } finally {
        importBtn.textContent = 'Upload and Import';
        importBtn.disabled = !selectedFile;
      }
    });
  }

  if (studentSearchForm) {
    studentSearchForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      currentSearch = studentSearchInput ? studentSearchInput.value.trim() : '';
      currentPage = 1;
      if (clearSearchBtn) {
        clearSearchBtn.hidden = !currentSearch;
      }
      await loadStudents();
    });
  }

  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', async () => {
      if (studentSearchInput) studentSearchInput.value = '';
      currentSearch = '';
      currentPage = 1;
      clearSearchBtn.hidden = true;
      await loadStudents();
    });
  }

  if (prevPageBtn) {
    prevPageBtn.addEventListener('click', async () => {
      if (currentPage > 1) {
        currentPage -= 1;
        await loadStudents();
      }
    });
  }

  if (nextPageBtn) {
    nextPageBtn.addEventListener('click', async () => {
      currentPage += 1;
      await loadStudents();
    });
  }

  if (selectAllStudentsCheckbox) {
    selectAllStudentsCheckbox.addEventListener('change', () => {
      cachedPageStudents.forEach((s) => {
        if (selectAllStudentsCheckbox.checked) selectedStudentIds.add(s.id);
        else selectedStudentIds.delete(s.id);
      });
      if (studentTableBody) {
        studentTableBody.querySelectorAll('.student-row-checkbox').forEach((cb) => {
          cb.checked = selectAllStudentsCheckbox.checked;
        });
      }
      updateBulkStudentSelectionUI();
    });
  }

  if (removeSelectedStudentsBtn) {
    removeSelectedStudentsBtn.addEventListener('click', () => {
      if (selectedStudentIds.size === 0) return;
      const pageMap = new Map(cachedPageStudents.map((s) => [s.id, s]));
      const items = Array.from(selectedStudentIds).map(
        (id) => pageMap.get(id) || { id, name: `Student #${id}`, roll_number: '' }
      );
      openStudentDeleteConfirmation(items);
    });
  }

  async function executeStudentRemoval(cancelActiveExams = false) {
    if (pendingDeleteStudentIds.length === 0) return;
    clearBoxAlert(studentActionAlert);

    const activeBtn = cancelActiveExams
      ? confirmCancelActiveAndDeleteStudentsBtn
      : confirmDeleteStudentsBtn;
    if (activeBtn) activeBtn.disabled = true;

    try {
      const isSingle = pendingDeleteStudentIds.length === 1;
      const url = isSingle
        ? `/api/admin/students/${pendingDeleteStudentIds[0]}`
        : '/api/admin/students/bulk';
      const bodyPayload = isSingle
        ? { cancelActiveExams }
        : { studentIds: pendingDeleteStudentIds, cancelActiveExams };

      const response = await fetch(url, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(bodyPayload),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (response.status === 409 && data.code === 'ACTIVE_EXAM_IN_PROGRESS') {
        if (deleteStudentsActiveWarning) {
          deleteStudentsActiveWarning.textContent = `${data.message} Click "Cancel Active Exams & Remove" only if you intend to immediately cancel those in-progress exams.`;
          deleteStudentsActiveWarning.hidden = false;
        }
        if (confirmDeleteStudentsBtn) confirmDeleteStudentsBtn.hidden = true;
        if (confirmCancelActiveAndDeleteStudentsBtn) {
          confirmCancelActiveAndDeleteStudentsBtn.hidden = false;
        }
        return;
      }

      if (!response.ok) {
        setBoxAlert(studentActionAlert, 'error', data.message || 'Unable to remove student(s).');
        if (deleteStudentsConfirmBox) deleteStudentsConfirmBox.hidden = true;
        pendingDeleteStudentIds = [];
        return;
      }

      pendingDeleteStudentIds.forEach((id) => selectedStudentIds.delete(id));
      pendingDeleteStudentIds = [];
      if (deleteStudentsConfirmBox) deleteStudentsConfirmBox.hidden = true;
      setBoxAlert(studentActionAlert, 'success', data.message || 'Student(s) removed.');

      await Promise.all([
        loadDashboardOverview(),
        refreshStudentCount(),
        loadStudents(),
        loadStudentImportFiles(),
        loadAdminQuizzes(),
        loadAdminResults(),
      ]);
    } finally {
      if (activeBtn) activeBtn.disabled = false;
    }
  }

  if (cancelDeleteStudentsBtn) {
    cancelDeleteStudentsBtn.addEventListener('click', () => {
      pendingDeleteStudentIds = [];
      if (deleteStudentsConfirmBox) deleteStudentsConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteStudentsBtn) {
    confirmDeleteStudentsBtn.addEventListener('click', () => executeStudentRemoval(false));
  }

  if (confirmCancelActiveAndDeleteStudentsBtn) {
    confirmCancelActiveAndDeleteStudentsBtn.addEventListener('click', () =>
      executeStudentRemoval(true)
    );
  }

  async function executeImportFileDeletion(cancelActiveExams = false) {
    if (!pendingDeleteImportItem) return;
    clearBoxAlert(studentImportsAlert);

    const removeStudents = Boolean(
      alsoRemoveImportStudentsCheckbox &&
        !alsoRemoveImportStudentsLabel.hidden &&
        alsoRemoveImportStudentsCheckbox.checked
    );

    const activeBtn = cancelActiveExams
      ? confirmDeleteImportCancelActiveBtn
      : confirmDeleteImportBtn;
    if (activeBtn) activeBtn.disabled = true;

    try {
      const response = await fetch(`/api/admin/students/imports/${pendingDeleteImportItem.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ removeStudents, cancelActiveExams }),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (response.status === 409 && data.code === 'ACTIVE_EXAM_IN_PROGRESS') {
        if (deleteImportActiveWarning) {
          deleteImportActiveWarning.textContent = `${data.message} Click "Cancel Active Exams & Delete" if you want to cancel those active exams and remove the exclusive students.`;
          deleteImportActiveWarning.hidden = false;
        }
        if (confirmDeleteImportBtn) confirmDeleteImportBtn.hidden = true;
        if (confirmDeleteImportCancelActiveBtn) confirmDeleteImportCancelActiveBtn.hidden = false;
        return;
      }

      if (!response.ok) {
        setBoxAlert(
          studentImportsAlert,
          'error',
          data.message || 'Unable to delete imported file record.'
        );
        if (deleteImportConfirmBox) deleteImportConfirmBox.hidden = true;
        pendingDeleteImportItem = null;
        return;
      }

      if (data.studentRemovalSummary && Array.isArray(data.studentRemovalSummary.removedStudents)) {
        data.studentRemovalSummary.removedStudents.forEach((s) => selectedStudentIds.delete(s.id));
      }
      pendingDeleteImportItem = null;
      if (deleteImportConfirmBox) deleteImportConfirmBox.hidden = true;
      setBoxAlert(studentImportsAlert, 'success', data.message || 'Imported file deleted.');

      await Promise.all([
        loadDashboardOverview(),
        refreshStudentCount(),
        loadStudents(),
        loadStudentImportFiles(),
        loadAdminQuizzes(),
        loadAdminResults(),
      ]);
    } finally {
      if (activeBtn) activeBtn.disabled = false;
    }
  }

  if (cancelDeleteImportBtn) {
    cancelDeleteImportBtn.addEventListener('click', () => {
      pendingDeleteImportItem = null;
      if (deleteImportConfirmBox) deleteImportConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteImportBtn) {
    confirmDeleteImportBtn.addEventListener('click', () => executeImportFileDeletion(false));
  }

  if (confirmDeleteImportCancelActiveBtn) {
    confirmDeleteImportCancelActiveBtn.addEventListener('click', () =>
      executeImportFileDeletion(true)
    );
  }

  // =========================================================================
  // Phase 2.3: Question File Import, Review, Question Bank & Quiz Config
  // =========================================================================
  function setBoxAlert(el, type, message) {
    if (!el) return;
    el.className = `form-alert ${
      type === 'success' ? 'form-alert-success' : 'form-alert-error'
    }`;
    el.textContent = message;
    el.hidden = false;
  }

  function clearBoxAlert(el) {
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  function evaluateReviewItem(item) {
    const hasText = Boolean(String(item.question_text || '').trim());
    const hasOpts =
      Boolean(String(item.option_a || '').trim()) &&
      Boolean(String(item.option_b || '').trim()) &&
      Boolean(String(item.option_c || '').trim()) &&
      Boolean(String(item.option_d || '').trim());
    const hasAns = ['A', 'B', 'C', 'D'].includes(String(item.correct_answer || '').trim().toUpperCase());
    const parsedMarks = Number.parseInt(item.marks, 10);
    const hasMarks = Number.isInteger(parsedMarks) && parsedMarks >= 1;

    item.is_valid = hasText && hasOpts && hasAns && hasMarks;
    if (!hasAns && !hasOpts) {
      item.status = 'Incomplete Options & Answer Required';
    } else if (!hasAns) {
      item.status = 'Answer Required';
    } else if (!hasText || !hasOpts) {
      item.status = 'Incomplete Options';
    } else if (!hasMarks) {
      item.status = 'Marks Required';
    } else {
      item.status = 'Ready';
    }

    if (!item.is_valid) {
      item.selected = false;
    }
    return item.is_valid;
  }

  function updateReviewCounters() {
    const total = extractedReviewItems.length;
    const ready = extractedReviewItems.filter((q) => q.is_valid).length;
    const selected = extractedReviewItems.filter((q) => q.selected && q.is_valid).length;

    if (reviewTotalExtracted) reviewTotalExtracted.textContent = String(total);
    if (reviewReadyCount) reviewReadyCount.textContent = String(ready);
    if (reviewNeedsAttentionCount) reviewNeedsAttentionCount.textContent = String(total - ready);
    if (reviewSelectedCount) reviewSelectedCount.textContent = String(selected);
    if (approveQuestionsBtn) approveQuestionsBtn.disabled = selected === 0;
  }

  function renderReviewList() {
    if (!reviewQuestionsList || !questionReviewSection) return;
    reviewQuestionsList.replaceChildren();

    if (extractedReviewItems.length === 0) {
      questionReviewSection.hidden = true;
      return;
    }

    questionReviewSection.hidden = false;

    extractedReviewItems.forEach((item, idx) => {
      evaluateReviewItem(item);

      const card = document.createElement('div');
      card.className = 'review-question-card';

      const topBar = document.createElement('div');
      topBar.className = 'review-card-top';

      const checkLabel = document.createElement('label');
      checkLabel.className = 'checkbox-inline';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = Boolean(item.selected && item.is_valid);
      checkbox.disabled = !item.is_valid;
      checkbox.addEventListener('change', () => {
        item.selected = checkbox.checked;
        updateReviewCounters();
      });

      const titleSpan = document.createElement('strong');
      titleSpan.textContent = `${item.question_number || `Q${idx + 1}`}`;
      checkLabel.append(checkbox, titleSpan);

      const rightTop = document.createElement('div');
      rightTop.className = 'review-card-actions';

      if (item.is_duplicate) {
        const dupBadge = document.createElement('span');
        dupBadge.className = 'status-badge status-badge-danger';
        dupBadge.textContent = item.duplicate_reason || 'Duplicate Question';
        rightTop.appendChild(dupBadge);
      }

      const statusBadge = document.createElement('span');
      statusBadge.className = `status-badge ${
        item.is_valid ? 'status-badge-success' : 'status-badge-warning'
      }`;
      statusBadge.textContent = item.status;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-outline btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        extractedReviewItems.splice(idx, 1);
        renderReviewList();
      });

      rightTop.append(statusBadge, removeBtn);
      topBar.append(checkLabel, rightTop);

      const qGroup = document.createElement('div');
      qGroup.className = 'form-group';
      const qLbl = document.createElement('label');
      qLbl.className = 'form-label';
      qLbl.textContent = 'Question Text';
      const qTextarea = document.createElement('textarea');
      qTextarea.className = 'form-input';
      qTextarea.rows = 2;
      qTextarea.value = item.question_text || '';
      qTextarea.addEventListener('input', () => {
        item.question_text = qTextarea.value;
        const valid = evaluateReviewItem(item);
        checkbox.disabled = !valid;
        checkbox.checked = Boolean(item.selected && valid);
        statusBadge.className = `status-badge ${valid ? 'status-badge-success' : 'status-badge-warning'}`;
        statusBadge.textContent = item.status;
        updateReviewCounters();
      });
      qGroup.append(qLbl, qTextarea);

      const optsGrid = document.createElement('div');
      optsGrid.className = 'options-form-grid';

      [
        ['option_a', 'Option A'],
        ['option_b', 'Option B'],
        ['option_c', 'Option C'],
        ['option_d', 'Option D'],
      ].forEach(([field, labelText]) => {
        const g = document.createElement('div');
        g.className = 'form-group';
        const l = document.createElement('label');
        l.className = 'form-label';
        l.textContent = labelText;
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'form-input';
        inp.value = item[field] || '';
        inp.addEventListener('input', () => {
          item[field] = inp.value;
          const valid = evaluateReviewItem(item);
          checkbox.disabled = !valid;
          checkbox.checked = Boolean(item.selected && valid);
          statusBadge.className = `status-badge ${valid ? 'status-badge-success' : 'status-badge-warning'}`;
          statusBadge.textContent = item.status;
          updateReviewCounters();
        });
        g.append(l, inp);
        optsGrid.appendChild(g);
      });

      const metaGrid = document.createElement('div');
      metaGrid.className = 'options-form-grid';

      const ansGroup = document.createElement('div');
      ansGroup.className = 'form-group';
      const ansLabel = document.createElement('label');
      ansLabel.className = 'form-label';
      ansLabel.textContent = 'Correct Answer';
      const ansSelect = document.createElement('select');
      ansSelect.className = 'form-input';
      [
        ['', 'Answer Required'],
        ['A', 'Option A'],
        ['B', 'Option B'],
        ['C', 'Option C'],
        ['D', 'Option D'],
      ].forEach(([val, text]) => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = text;
        if (String(item.correct_answer || '').toUpperCase() === val) {
          opt.selected = true;
        }
        ansSelect.appendChild(opt);
      });
      ansSelect.addEventListener('change', () => {
        item.correct_answer = ansSelect.value;
        const valid = evaluateReviewItem(item);
        if (valid) item.selected = true;
        checkbox.disabled = !valid;
        checkbox.checked = Boolean(item.selected && valid);
        statusBadge.className = `status-badge ${valid ? 'status-badge-success' : 'status-badge-warning'}`;
        statusBadge.textContent = item.status;
        updateReviewCounters();
      });
      ansGroup.append(ansLabel, ansSelect);

      const marksGroup = document.createElement('div');
      marksGroup.className = 'form-group';
      const marksLabel = document.createElement('label');
      marksLabel.className = 'form-label';
      marksLabel.textContent = 'Marks';
      const marksInput = document.createElement('input');
      marksInput.type = 'number';
      marksInput.min = '1';
      marksInput.placeholder = 'Assign marks';
      marksInput.className = 'form-input';
      marksInput.value = item.marks !== null && item.marks !== undefined ? String(item.marks) : '';
      marksInput.addEventListener('input', () => {
        item.marks = marksInput.value ? Number.parseInt(marksInput.value, 10) : null;
        const valid = evaluateReviewItem(item);
        if (valid) item.selected = true;
        checkbox.disabled = !valid;
        checkbox.checked = Boolean(item.selected && valid);
        statusBadge.className = `status-badge ${valid ? 'status-badge-success' : 'status-badge-warning'}`;
        statusBadge.textContent = item.status;
        updateReviewCounters();
      });
      marksGroup.append(marksLabel, marksInput);

      metaGrid.append(ansGroup, marksGroup);
      card.append(topBar, qGroup, optsGrid, metaGrid);
      reviewQuestionsList.appendChild(card);
    });

    updateReviewCounters();
  }

  function syncImportSetModeUI() {
    if (!questionImportMode) return;
    const mode = questionImportMode.value;
    const isNew = mode === 'new';
    if (importNewSetTitleGroup) importNewSetTitleGroup.hidden = !isNew;
    if (importNewSetDescGroup) importNewSetDescGroup.hidden = !isNew;
    if (importExistingSetGroup) importExistingSetGroup.hidden = isNew;
    if (importReplaceNotice) importReplaceNotice.hidden = mode !== 'replace';
  }

  function populateSetDropdowns() {
    const sets = cachedQuestionSets || [];

    const populateSelect = (selectEl, includeEmptyAllLabel = '') => {
      if (!selectEl) return;
      const prev = selectEl.value;
      selectEl.replaceChildren();
      if (includeEmptyAllLabel) {
        const allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = includeEmptyAllLabel;
        selectEl.appendChild(allOpt);
      }
      if (!includeEmptyAllLabel && sets.length === 0) {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = 'No question sets yet — create one first';
        selectEl.appendChild(emptyOpt);
        return;
      }
      sets.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = String(s.id);
        opt.textContent = `${s.title} (${s.question_count} Qs)`;
        if (prev && prev === String(s.id)) opt.selected = true;
        selectEl.appendChild(opt);
      });
    };

    populateSelect(importTargetSetSelect);
    populateSelect(singleQuestionSetSelect);
    populateSelect(questionBankSetFilter, 'All Question Sets');
  }

  function renderQuestionSetsTable() {
    if (!questionSetsTableBody) return;
    const sets = cachedQuestionSets || [];
    if (totalQuestionSetsCount) totalQuestionSetsCount.textContent = String(sets.length);

    questionSetsTableBody.replaceChildren();
    if (sets.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'table-empty';
      td.textContent = 'No question sets created yet. Upload a question file or create a set above.';
      tr.appendChild(td);
      questionSetsTableBody.appendChild(tr);
      return;
    }

    sets.forEach((setItem) => {
      const tr = document.createElement('tr');

      const tdTitle = document.createElement('td');
      const strongTitle = document.createElement('strong');
      strongTitle.textContent = setItem.title;
      tdTitle.appendChild(strongTitle);

      const tdDesc = document.createElement('td');
      tdDesc.className = 'table-wrap-cell';
      tdDesc.textContent = setItem.description || '-';

      const tdCount = document.createElement('td');
      const countBadge = document.createElement('span');
      countBadge.className = 'status-badge status-badge-success';
      countBadge.textContent = `${setItem.question_count} question(s)`;
      tdCount.appendChild(countBadge);

      const tdUsage = document.createElement('td');
      if (setItem.quiz_usage_count > 0) {
        const quizNames = (setItem.used_in_quizzes || []).map((q) => q.title).join(', ');
        const usageBadge = document.createElement('span');
        usageBadge.className = 'status-badge status-badge-warning';
        usageBadge.textContent = `${setItem.quiz_usage_count} quiz(zes)`;
        usageBadge.title = quizNames;
        tdUsage.appendChild(usageBadge);
      } else {
        tdUsage.textContent = 'Unused';
      }

      const tdUpdated = document.createElement('td');
      tdUpdated.textContent = setItem.updated_at || setItem.created_at || '-';

      const tdActions = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'table-actions-inline';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-outline btn-sm';
      openBtn.textContent = 'Open Set';
      openBtn.addEventListener('click', () => openSetInspector(setItem.id));

      const replaceBtn = document.createElement('button');
      replaceBtn.type = 'button';
      replaceBtn.className = 'btn btn-outline btn-sm';
      replaceBtn.textContent = 'Replace File';
      replaceBtn.addEventListener('click', () => {
        if (questionImportMode) questionImportMode.value = 'replace';
        syncImportSetModeUI();
        if (importTargetSetSelect) importTargetSetSelect.value = String(setItem.id);
        const importCard = document.getElementById('importQuestionsHeading');
        if (importCard) importCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-outline btn-sm';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => {
        pendingDeleteSetId = setItem.id;
        if (deleteSetConfirmText) {
          deleteSetConfirmText.textContent = `Are you sure you want to delete question set "${setItem.title}" (${setItem.question_count} question(s))?`;
        }
        if (deleteSetUsageWarning) {
          if (setItem.quiz_usage_count > 0) {
            const names = (setItem.used_in_quizzes || []).map((q) => `${q.title} (${q.status})`).join(', ');
            deleteSetUsageWarning.textContent = `Warning: This question set is used in existing quiz(zes): ${names}. Deleting removes the set from future selection while safely preserving historical student attempts and results.`;
            deleteSetUsageWarning.hidden = false;
          } else {
            deleteSetUsageWarning.textContent = '';
            deleteSetUsageWarning.hidden = true;
          }
        }
        if (deleteSetConfirmBox) deleteSetConfirmBox.hidden = false;
      });

      wrap.append(openBtn, replaceBtn, deleteBtn);
      tdActions.appendChild(wrap);

      tr.append(tdTitle, tdDesc, tdCount, tdUsage, tdUpdated, tdActions);
      questionSetsTableBody.appendChild(tr);
    });
  }

  async function loadQuestionSets() {
    const response = await fetch('/api/admin/question-sets', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    if (!response.ok) return;
    const data = await response.json().catch(() => ({}));
    cachedQuestionSets = data.sets || [];

    // Keep valid selectedQuizSetIds on reload
    const validIds = new Set(cachedQuestionSets.map((s) => s.id));
    Array.from(selectedQuizSetIds).forEach((id) => {
      if (!validIds.has(id)) selectedQuizSetIds.delete(id);
    });

    populateSetDropdowns();
    renderQuestionSetsTable();
    renderQuizSetsAndPool();
  }

  async function openSetInspector(setId) {
    clearBoxAlert(inspectorActionAlert);
    if (editSetMetaForm) editSetMetaForm.hidden = true;
    if (editSetQuestionForm) editSetQuestionForm.hidden = true;
    if (deleteSetQuestionConfirmBox) deleteSetQuestionConfirmBox.hidden = true;
    editingSetQuestionId = null;
    pendingDeleteSetQuestionId = null;

    const response = await fetch(`/api/admin/question-sets/${setId}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.set) {
      setBoxAlert(questionSetsAlert, 'error', data.message || 'Unable to load question set details.');
      return;
    }

    activeInspectorSetId = data.set.id;
    if (inspectorSetTitle) {
      inspectorSetTitle.textContent = `${data.set.title} (${data.set.question_count} question(s))`;
    }
    if (inspectorSetDescription) {
      inspectorSetDescription.textContent = data.set.description || 'No description provided.';
    }
    if (editSetMetaTitle) editSetMetaTitle.value = data.set.title || '';
    if (editSetMetaDesc) editSetMetaDesc.value = data.set.description || '';

    if (inspectorQuizUsageNotice) {
      const usages = data.used_in_quizzes || [];
      if (usages.length > 0) {
        const listText = usages.map((qz) => `${qz.title} [${qz.status}]`).join(', ');
        inspectorQuizUsageNotice.className = 'form-alert alert-error';
        inspectorQuizUsageNotice.textContent = `Used by quiz(zes): ${listText}. Editing or deleting questions here preserves historical student answers & results safely.`;
        inspectorQuizUsageNotice.hidden = false;
      } else {
        inspectorQuizUsageNotice.hidden = true;
      }
    }

    if (inspectorQuestionsTableBody) {
      inspectorQuestionsTableBody.replaceChildren();
      const qs = data.questions || [];
      if (qs.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.className = 'table-empty';
        td.textContent = 'This question set has no questions yet. Import a file or add a question below.';
        tr.appendChild(td);
        inspectorQuestionsTableBody.appendChild(tr);
      } else {
        qs.forEach((q) => {
          const tr = document.createElement('tr');

          const tdId = document.createElement('td');
          tdId.textContent = String(q.id);

          const tdBody = document.createElement('td');
          tdBody.className = 'table-wrap-cell';
          const qStrong = document.createElement('div');
          qStrong.style.fontWeight = '600';
          qStrong.textContent = q.question_text;
          const optsText = document.createElement('div');
          optsText.style.fontSize = '0.82rem';
          optsText.style.color = '#475569';
          optsText.textContent = `A) ${q.option_a} | B) ${q.option_b} | C) ${q.option_c} | D) ${q.option_d}`;
          tdBody.append(qStrong, optsText);

          const tdAns = document.createElement('td');
          tdAns.textContent = q.correct_answer;

          const tdMarks = document.createElement('td');
          tdMarks.textContent = String(q.marks);

          const tdActions = document.createElement('td');
          const wrap = document.createElement('div');
          wrap.className = 'table-actions-inline';

          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'btn btn-outline btn-sm';
          editBtn.textContent = 'Edit';
          editBtn.addEventListener('click', () => {
            clearBoxAlert(inspectorActionAlert);
            if (deleteSetQuestionConfirmBox) deleteSetQuestionConfirmBox.hidden = true;
            editingSetQuestionId = q.id;
            if (editSetQText) editSetQText.value = q.question_text || '';
            if (editSetOptA) editSetOptA.value = q.option_a || '';
            if (editSetOptB) editSetOptB.value = q.option_b || '';
            if (editSetOptC) editSetOptC.value = q.option_c || '';
            if (editSetOptD) editSetOptD.value = q.option_d || '';
            if (editSetCorrectAns) editSetCorrectAns.value = q.correct_answer || 'A';
            if (editSetMarks) editSetMarks.value = String(q.marks || 1);
            if (editSetQuestionForm) {
              editSetQuestionForm.hidden = false;
              editSetQuestionForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-outline btn-sm';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', () => {
            clearBoxAlert(inspectorActionAlert);
            if (editSetQuestionForm) editSetQuestionForm.hidden = true;
            pendingDeleteSetQuestionId = q.id;
            if (deleteSetQuestionConfirmText) {
              deleteSetQuestionConfirmText.textContent = `Delete question #${q.id} from "${data.set.title}"? Historical student answers and results remain untouched.`;
            }
            if (deleteSetQuestionConfirmBox) deleteSetQuestionConfirmBox.hidden = false;
          });

          wrap.append(editBtn, delBtn);
          tdActions.appendChild(wrap);
          tr.append(tdId, tdBody, tdAns, tdMarks, tdActions);
          inspectorQuestionsTableBody.appendChild(tr);
        });
      }
    }

    if (setInspectorPanel) setInspectorPanel.hidden = false;
  }

  async function loadQuestionBank() {
    if (!questionBankTableBody) return;
    const params = new URLSearchParams({
      page: String(questionPage),
      limit: '10',
    });
    if (questionSearch) params.set('search', questionSearch);
    if (questionBankSetFilterId) params.set('question_set_id', questionBankSetFilterId);

    const response = await fetch(`/api/admin/questions?${params.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    if (!response.ok) return;

    const data = await response.json();
    const questions = data.questions || [];
    const pagination = data.pagination || { page: 1, total: 0, totalPages: 1 };

    if (totalQuestionBankCount && !questionSearch && !questionBankSetFilterId) {
      totalQuestionBankCount.textContent = String(pagination.total);
    }

    questionBankTableBody.replaceChildren();
    if (questions.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'table-empty';
      td.textContent =
        questionSearch || questionBankSetFilterId
          ? 'No matching questions found.'
          : 'No questions in the Question Bank yet. Import a file or add a question above.';
      tr.appendChild(td);
      questionBankTableBody.appendChild(tr);
    } else {
      questions.forEach((q) => {
        const tr = document.createElement('tr');

        const tdId = document.createElement('td');
        tdId.textContent = String(q.id);

        const tdSet = document.createElement('td');
        tdSet.textContent = q.set_title || 'General Question Bank';

        const tdText = document.createElement('td');
        tdText.className = 'table-wrap-cell';
        tdText.textContent = q.question_text;

        const tdAns = document.createElement('td');
        tdAns.textContent = q.correct_answer;

        const tdMarks = document.createElement('td');
        tdMarks.textContent = String(q.marks);

        tr.append(tdId, tdSet, tdText, tdAns, tdMarks);
        questionBankTableBody.appendChild(tr);
      });
    }

    if (questionPaginationInfo) {
      questionPaginationInfo.textContent = `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} total)`;
    }
    if (prevQuestionPageBtn) prevQuestionPageBtn.disabled = pagination.page <= 1;
    if (nextQuestionPageBtn) nextQuestionPageBtn.disabled = pagination.page >= pagination.totalPages;
  }

  function getSelectedQuizPoolMode() {
    return quizPoolModeSelect ? quizPoolModeSelect.value : 'all';
  }

  function getSelectedQuizPoolRows() {
    const mode = getSelectedQuizPoolMode();
    if (mode === 'all') {
      return cachedBankQuestions;
    }
    if (mode === 'sets') {
      return cachedBankQuestions.filter((q) => selectedQuizSetIds.has(q.question_set_id));
    }
    return cachedBankQuestions.filter(
      (q) =>
        selectedQuizSetIds.has(q.question_set_id) &&
        selectedQuizManualQuestionIds.has(q.id)
    );
  }

  function updateQuizPoolSummaryUI() {
    const mode = getSelectedQuizPoolMode();
    const selectedPoolRows = getSelectedQuizPoolRows();

    if (quizSelectedPoolCountBadge) {
      quizSelectedPoolCountBadge.textContent = String(selectedPoolRows.length);
    }
    if (quizSelectedSetsSummary) {
      if (mode === 'all') {
        quizSelectedSetsSummary.textContent = `Using all ${cachedQuestionSets.length} active question set(s).`;
      } else {
        const activeNames = cachedQuestionSets
          .filter((s) => selectedQuizSetIds.has(s.id))
          .map((s) => `${s.title} (${s.question_count})`);
        quizSelectedSetsSummary.textContent =
          activeNames.length > 0
            ? `Selected sets: ${activeNames.join(' + ')}`
            : 'No question sets selected.';
      }
    }
    if (quizPoolHint) {
      if (selectedPoolRows.length > 0) {
        quizPoolHint.textContent = `Selected pool contains ${selectedPoolRows.length} approved question(s). Choose between 1 and ${selectedPoolRows.length}.`;
      } else if (cachedBankQuestions.length === 0) {
        quizPoolHint.textContent = 'Question Bank is empty. Import and approve questions before creating a quiz.';
      } else {
        quizPoolHint.textContent = 'Select at least one question set or individual question below.';
      }
    }
    if (quizTotalQuestionsInput && selectedPoolRows.length > 0) {
      quizTotalQuestionsInput.max = String(selectedPoolRows.length);
    }
    updateCalculatedQuizTotalMarks();
  }

  function renderQuizManualChecklist() {
    if (!quizPoolChecklist) return;
    quizPoolChecklist.replaceChildren();

    const chosenSets = cachedQuestionSets.filter((s) => selectedQuizSetIds.has(s.id));
    if (chosenSets.length === 0) {
      const emptyP = document.createElement('p');
      emptyP.className = 'auth-helper-note';
      emptyP.textContent = 'Select one or more Question Sets above to browse and pick individual questions from those sets.';
      quizPoolChecklist.appendChild(emptyP);
      updateQuizPoolSummaryUI();
      return;
    }

    chosenSets.forEach((setItem) => {
      const setQuestions = cachedBankQuestions.filter((q) => q.question_set_id === setItem.id);
      const groupCard = document.createElement('div');
      groupCard.className = 'set-group-card';

      const header = document.createElement('div');
      header.className = 'set-group-header';
      const titleEl = document.createElement('strong');
      titleEl.textContent = `${setItem.title} (${setQuestions.length} approved)`;

      const btnRow = document.createElement('div');
      btnRow.className = 'table-actions-inline';

      const selAllBtn = document.createElement('button');
      selAllBtn.type = 'button';
      selAllBtn.className = 'btn btn-outline btn-sm';
      selAllBtn.textContent = 'Select All in Set';
      selAllBtn.addEventListener('click', () => {
        setQuestions.forEach((q) => selectedQuizManualQuestionIds.add(q.id));
        renderQuizManualChecklist();
      });

      const deselAllBtn = document.createElement('button');
      deselAllBtn.type = 'button';
      deselAllBtn.className = 'btn btn-outline btn-sm';
      deselAllBtn.textContent = 'Deselect All in Set';
      deselAllBtn.addEventListener('click', () => {
        setQuestions.forEach((q) => selectedQuizManualQuestionIds.delete(q.id));
        renderQuizManualChecklist();
      });

      btnRow.append(selAllBtn, deselAllBtn);
      header.append(titleEl, btnRow);

      const listBody = document.createElement('div');
      listBody.className = 'set-group-questions';

      if (setQuestions.length === 0) {
        const noQ = document.createElement('p');
        noQ.className = 'auth-helper-note';
        noQ.textContent = 'No approved questions in this set.';
        listBody.appendChild(noQ);
      } else {
        setQuestions.forEach((q) => {
          const lbl = document.createElement('label');
          lbl.className = 'checkbox-inline pool-item';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = String(q.id);
          cb.checked = selectedQuizManualQuestionIds.has(q.id);
          cb.addEventListener('change', () => {
            if (cb.checked) {
              selectedQuizManualQuestionIds.add(q.id);
            } else {
              selectedQuizManualQuestionIds.delete(q.id);
            }
            updateQuizPoolSummaryUI();
          });
          const span = document.createElement('span');
          span.textContent = `#${q.id}: ${q.question_text} (${q.marks}m)`;
          lbl.append(cb, span);
          listBody.appendChild(lbl);
        });
      }

      groupCard.append(header, listBody);
      quizPoolChecklist.appendChild(groupCard);
    });

    updateQuizPoolSummaryUI();
  }

  function renderQuizSetsAndPool() {
    const mode = getSelectedQuizPoolMode();
    if (quizSetsSelectionContainer) quizSetsSelectionContainer.hidden = mode === 'all';
    if (quizCustomPoolContainer) quizCustomPoolContainer.hidden = mode !== 'manual';

    if (quizSetsChecklist) {
      quizSetsChecklist.replaceChildren();
      if (cachedQuestionSets.length === 0) {
        const emptyMsg = document.createElement('p');
        emptyMsg.className = 'auth-helper-note';
        emptyMsg.textContent = 'No active question sets available.';
        quizSetsChecklist.appendChild(emptyMsg);
      } else {
        cachedQuestionSets.forEach((setItem) => {
          const lbl = document.createElement('label');
          lbl.className = 'checkbox-inline pool-item';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = String(setItem.id);
          cb.checked = selectedQuizSetIds.has(setItem.id);
          cb.addEventListener('change', () => {
            const setQuestions = cachedBankQuestions.filter((q) => q.question_set_id === setItem.id);
            if (cb.checked) {
              selectedQuizSetIds.add(setItem.id);
              // When adding a set in manual mode, pre-select its questions so the admin can deselect unwanted ones easily
              setQuestions.forEach((q) => selectedQuizManualQuestionIds.add(q.id));
            } else {
              selectedQuizSetIds.delete(setItem.id);
              setQuestions.forEach((q) => selectedQuizManualQuestionIds.delete(q.id));
            }
            renderQuizManualChecklist();
          });
          const span = document.createElement('span');
          span.textContent = `${setItem.title} — ${setItem.question_count} approved question(s)`;
          lbl.append(cb, span);
          quizSetsChecklist.appendChild(lbl);
        });
      }
    }

    if (mode === 'manual') {
      renderQuizManualChecklist();
    } else {
      updateQuizPoolSummaryUI();
    }
  }

  function updateCalculatedQuizTotalMarks() {
    if (!quizTotalMarksInput) return;
    const count = Number.parseInt(quizTotalQuestionsInput ? quizTotalQuestionsInput.value : '0', 10) || 0;
    const useBankMarks = quizUseBankMarksCheckbox ? quizUseBankMarksCheckbox.checked : false;

    if (quizMarksPerQuestionInput) {
      quizMarksPerQuestionInput.disabled = useBankMarks;
    }

    if (count < 1) {
      quizTotalMarksInput.value = '';
      return;
    }

    if (!useBankMarks) {
      const mpq = Number.parseInt(quizMarksPerQuestionInput ? quizMarksPerQuestionInput.value : '1', 10) || 1;
      quizTotalMarksInput.value = String(count * Math.max(1, mpq));
      return;
    }

    const poolRows = getSelectedQuizPoolRows();
    if (poolRows.length === 0) {
      quizTotalMarksInput.value = String(count);
      return;
    }
    const avg = poolRows.reduce((s, r) => s + (r.marks || 1), 0) / poolRows.length;
    quizTotalMarksInput.value = String(Math.max(count, Math.round(avg * count)));
  }

  function formatQuizTimingSummary(quiz) {
    if (quiz && quiz.timer_mode === 'per_question') {
      return `${quiz.per_question_seconds || 60}s/Q + ${quiz.review_period_seconds || 180}s review`;
    }
    return `${quiz ? quiz.duration_minutes : 15} mins (overall)`;
  }

  function updateCalculatedQuizTimerSummary() {
    if (!quizTimerCalculatedSummary) return;
    const mode = quizTimerModeSelect ? quizTimerModeSelect.value : 'per_question';
    if (mode === 'overall') {
      const mins = Number.parseInt(quizDurationInput ? quizDurationInput.value : '15', 10) || 15;
      quizTimerCalculatedSummary.textContent = `Legacy single countdown: ${mins} minute(s) total`;
      return;
    }
    const qs = Number.parseInt(quizTotalQuestionsInput ? quizTotalQuestionsInput.value : '10', 10) || 1;
    const perQ = Number.parseInt(quizPerQuestionSecondsInput ? quizPerQuestionSecondsInput.value : '60', 10) || 60;
    const rev = Number.parseInt(quizReviewPeriodSecondsInput ? quizReviewPeriodSecondsInput.value : '180', 10) || 180;
    const totalSecs = qs * perQ + rev;
    const totalMins = Math.floor(totalSecs / 60);
    const remSecs = totalSecs % 60;
    quizTimerCalculatedSummary.textContent = `${qs} Q × ${perQ}s + ${rev}s review (max ${totalMins}m ${remSecs}s total)`;
  }

  function syncQuizTimerModeUI() {
    const mode = quizTimerModeSelect ? quizTimerModeSelect.value : 'per_question';
    const isPerQuestion = mode === 'per_question';
    if (perQuestionTimerGroup) perQuestionTimerGroup.hidden = !isPerQuestion;
    if (overallTimerGroup) overallTimerGroup.hidden = isPerQuestion;
    if (quizPerQuestionSecondsInput) {
      quizPerQuestionSecondsInput.required = isPerQuestion;
      quizPerQuestionSecondsInput.disabled = !isPerQuestion;
    }
    if (quizReviewPeriodSecondsInput) {
      quizReviewPeriodSecondsInput.required = isPerQuestion;
      quizReviewPeriodSecondsInput.disabled = !isPerQuestion;
    }
    if (quizDurationInput) {
      quizDurationInput.required = !isPerQuestion;
      quizDurationInput.disabled = isPerQuestion;
    }
    updateCalculatedQuizTimerSummary();
  }

  function resetQuizFormMode() {
    editingQuizId = null;
    if (createQuizHeading) createQuizHeading.textContent = 'Create Quiz';
    if (createQuizSubmitBtn) createQuizSubmitBtn.textContent = 'Save Quiz';
    if (cancelEditQuizBtn) cancelEditQuizBtn.hidden = true;
    if (quizPreviewPanel) quizPreviewPanel.hidden = true;
    if (createQuizForm) createQuizForm.reset();
    if (quizTotalQuestionsInput) quizTotalQuestionsInput.value = '10';
    if (quizTimerModeSelect) quizTimerModeSelect.value = 'per_question';
    if (quizPerQuestionSecondsInput) quizPerQuestionSecondsInput.value = '60';
    if (quizReviewPeriodSecondsInput) quizReviewPeriodSecondsInput.value = '180';
    if (quizDurationInput) quizDurationInput.value = '15';
    syncQuizTimerModeUI();
    if (quizMarksPerQuestionInput) {
      quizMarksPerQuestionInput.value = '1';
      quizMarksPerQuestionInput.disabled = false;
    }
    if (quizUseBankMarksCheckbox) quizUseBankMarksCheckbox.checked = false;
    if (quizMaxAttemptsInput) quizMaxAttemptsInput.value = '1';
    if (quizPoolModeSelect) quizPoolModeSelect.value = 'all';
    selectedQuizSetIds.clear();
    selectedQuizManualQuestionIds.clear();
    cachedQuestionSets.forEach((s) => selectedQuizSetIds.add(s.id));
    cachedBankQuestions.forEach((q) => selectedQuizManualQuestionIds.add(q.id));
    renderQuizSetsAndPool();
  }

  async function refreshQuizPoolChecklist() {
    const response = await fetch('/api/admin/questions?all=true', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!response.ok) return;

    const data = await response.json();
    cachedBankQuestions = data.questions || [];
    const availableCount = cachedBankQuestions.length;

    if (createQuizBankCount) {
      createQuizBankCount.textContent = String(availableCount);
    }

    if (quizTotalQuestionsInput && availableCount > 0) {
      quizTotalQuestionsInput.max = String(availableCount);
      if (Number(quizTotalQuestionsInput.value) > availableCount) {
        quizTotalQuestionsInput.value = String(availableCount);
      }
    }

    // Remove stale IDs
    const validQIds = new Set(cachedBankQuestions.map((q) => q.id));
    Array.from(selectedQuizManualQuestionIds).forEach((id) => {
      if (!validQIds.has(id)) selectedQuizManualQuestionIds.delete(id);
    });

    renderQuizSetsAndPool();
  }

  async function showQuizDetails(quizId) {
    clearBoxAlert(manageQuizzesAlert);
    const response = await fetch(`/api/admin/quizzes/${quizId}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.quiz) {
      setBoxAlert(manageQuizzesAlert, 'error', data.message || 'Unable to load quiz details.');
      return;
    }

    const q = data.quiz;
    if (detailQuizTitle) detailQuizTitle.textContent = q.title;
    if (detailQuizDescription) detailQuizDescription.textContent = q.description || 'No description provided.';
    if (detailQuizQuestions) detailQuizQuestions.textContent = `${q.total_questions} per student`;
    if (detailQuizDuration) detailQuizDuration.textContent = formatQuizTimingSummary(q);
    if (detailQuizMarks) {
      detailQuizMarks.textContent = q.marks_per_question
        ? `${q.total_marks} (${q.marks_per_question}/question)`
        : `${q.total_marks} (Question Bank marks)`;
    }
    if (detailQuizMaxAttempts) detailQuizMaxAttempts.textContent = String(q.max_attempts || 1);
    if (detailQuizPoolSize) {
      detailQuizPoolSize.textContent = q.selected_set_titles
        ? `${q.pool_count} approved questions (Sets: ${q.selected_set_titles})`
        : `${q.pool_count} approved questions`;
    }
    if (detailQuizStatus) {
      detailQuizStatus.textContent = `${q.status} (${q.attempt_count} total attempts, ${q.active_attempt_count} active)`;
    }
    if (quizDetailsPanel) quizDetailsPanel.hidden = false;
  }

  async function startEditDraftQuiz(quizId) {
    clearBoxAlert(manageQuizzesAlert);
    clearBoxAlert(createQuizAlert);
    const response = await fetch(`/api/admin/quizzes/${quizId}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.quiz) {
      setBoxAlert(manageQuizzesAlert, 'error', data.message || 'Unable to load draft quiz for editing.');
      return;
    }

    const quiz = data.quiz;
    if (quiz.status !== 'draft') {
      setBoxAlert(manageQuizzesAlert, 'error', 'Only draft quizzes can be edited.');
      return;
    }

    editingQuizId = quiz.id;
    if (createQuizHeading) createQuizHeading.textContent = `Edit Draft Quiz: ${quiz.title}`;
    if (createQuizSubmitBtn) createQuizSubmitBtn.textContent = 'Update Draft Quiz';
    if (cancelEditQuizBtn) cancelEditQuizBtn.hidden = false;
    if (quizPreviewPanel) quizPreviewPanel.hidden = true;

    document.getElementById('quizTitle').value = quiz.title || '';
    document.getElementById('quizDescription').value = quiz.description || '';
    if (quizTotalQuestionsInput) quizTotalQuestionsInput.value = String(quiz.total_questions);
    if (quizTimerModeSelect) {
      quizTimerModeSelect.value = quiz.timer_mode === 'overall' ? 'overall' : 'per_question';
    }
    if (quizPerQuestionSecondsInput) {
      quizPerQuestionSecondsInput.value = String(quiz.per_question_seconds || 60);
    }
    if (quizReviewPeriodSecondsInput) {
      quizReviewPeriodSecondsInput.value = String(quiz.review_period_seconds || 180);
    }
    if (quizDurationInput) quizDurationInput.value = String(quiz.duration_minutes || 15);
    syncQuizTimerModeUI();
    if (quizMaxAttemptsInput) quizMaxAttemptsInput.value = String(quiz.max_attempts || 1);
    document.getElementById('quizInitialStatus').value = quiz.status;

    if (quiz.marks_per_question) {
      if (quizUseBankMarksCheckbox) quizUseBankMarksCheckbox.checked = false;
      if (quizMarksPerQuestionInput) {
        quizMarksPerQuestionInput.disabled = false;
        quizMarksPerQuestionInput.value = String(quiz.marks_per_question);
      }
    } else {
      if (quizUseBankMarksCheckbox) quizUseBankMarksCheckbox.checked = true;
      if (quizMarksPerQuestionInput) quizMarksPerQuestionInput.disabled = true;
    }

    const linkedIds = new Set(data.question_ids || []);
    const linkedSetIds = new Set(data.question_set_ids || []);
    const allMatch =
      cachedBankQuestions.length > 0 && linkedIds.size === cachedBankQuestions.length;

    selectedQuizSetIds.clear();
    selectedQuizManualQuestionIds.clear();

    if (allMatch) {
      if (quizPoolModeSelect) quizPoolModeSelect.value = 'all';
      cachedQuestionSets.forEach((s) => selectedQuizSetIds.add(s.id));
      cachedBankQuestions.forEach((q) => selectedQuizManualQuestionIds.add(q.id));
    } else {
      linkedSetIds.forEach((sid) => selectedQuizSetIds.add(sid));
      linkedIds.forEach((qid) => selectedQuizManualQuestionIds.add(qid));

      // Check whether the quiz selects ALL active questions of those sets or only a manual subset
      const fullSetsQuestions = cachedBankQuestions.filter((q) =>
        selectedQuizSetIds.has(q.question_set_id)
      );
      const isFullSetsMatch =
        selectedQuizSetIds.size > 0 &&
        fullSetsQuestions.length === linkedIds.size &&
        fullSetsQuestions.every((q) => linkedIds.has(q.id));

      if (quizPoolModeSelect) {
        quizPoolModeSelect.value = isFullSetsMatch ? 'sets' : 'manual';
      }
    }

    renderQuizSetsAndPool();
    updateCalculatedQuizTotalMarks();
    activateView('create-quiz');
  }

  function renderAdminQuizzesRows(quizzes) {
    if (!manageQuizzesTableBody) return;
    manageQuizzesTableBody.replaceChildren();
    if (!Array.isArray(quizzes) || quizzes.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 8;
      td.className = 'table-empty';
      td.textContent = 'No quizzes created yet.';
      tr.appendChild(td);
      manageQuizzesTableBody.appendChild(tr);
      return;
    }

    quizzes.forEach((quiz) => {
      const tr = document.createElement('tr');

      const tdTitle = document.createElement('td');
      tdTitle.textContent = quiz.title;

      const tdPerStudent = document.createElement('td');
      tdPerStudent.textContent = `${quiz.total_questions} / ${quiz.pool_count}`;

      const tdDur = document.createElement('td');
      tdDur.textContent = formatQuizTimingSummary(quiz);

      const tdMarks = document.createElement('td');
      tdMarks.textContent = String(quiz.total_marks);

      const tdAttempts = document.createElement('td');
      tdAttempts.textContent = String(quiz.max_attempts || 1);

      const tdStatus = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `status-badge ${
        quiz.status === 'published'
          ? 'status-badge-success'
          : quiz.status === 'closed'
            ? 'status-badge-danger'
            : 'status-badge-warning'
      }`;
      badge.textContent = quiz.status;
      tdStatus.appendChild(badge);

      const tdCreated = document.createElement('td');
      tdCreated.textContent = quiz.created_at || '-';

      const tdActions = document.createElement('td');
      const btnWrap = document.createElement('div');
      btnWrap.className = 'table-actions';

      const detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'btn btn-outline btn-sm';
      detailsBtn.textContent = 'Details';
      detailsBtn.addEventListener('click', () => showQuizDetails(quiz.id));
      btnWrap.appendChild(detailsBtn);

      if (quiz.status === 'draft') {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-outline btn-sm';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => startEditDraftQuiz(quiz.id));
        btnWrap.appendChild(editBtn);

        const pubBtn = document.createElement('button');
        pubBtn.type = 'button';
        pubBtn.className = 'btn btn-primary btn-sm';
        pubBtn.textContent = 'Publish';
        pubBtn.addEventListener('click', () => updateQuizStatusHandler(quiz.id, 'published'));
        btnWrap.appendChild(pubBtn);
      } else if (quiz.status === 'published') {
        const unpubBtn = document.createElement('button');
        unpubBtn.type = 'button';
        unpubBtn.className = 'btn btn-outline btn-sm';
        unpubBtn.textContent = 'Unpublish';
        unpubBtn.addEventListener('click', () => updateQuizStatusHandler(quiz.id, 'draft'));
        btnWrap.appendChild(unpubBtn);

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'btn btn-outline btn-sm';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => updateQuizStatusHandler(quiz.id, 'closed'));
        btnWrap.appendChild(closeBtn);
      } else if (quiz.status === 'closed') {
        const pubBtn = document.createElement('button');
        pubBtn.type = 'button';
        pubBtn.className = 'btn btn-primary btn-sm';
        pubBtn.textContent = 'Re-Publish';
        pubBtn.addEventListener('click', () => updateQuizStatusHandler(quiz.id, 'published'));
        btnWrap.appendChild(pubBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Delete Quiz';
      delBtn.addEventListener('click', () => openDeleteQuizConfirm(quiz));
      btnWrap.appendChild(delBtn);

      tdActions.appendChild(btnWrap);
      tr.append(tdTitle, tdPerStudent, tdDur, tdMarks, tdAttempts, tdStatus, tdCreated, tdActions);
      manageQuizzesTableBody.appendChild(tr);
    });
  }

  async function loadAdminQuizzes() {
    if (!manageQuizzesTableBody) return;
    const response = await fetch('/api/admin/quizzes', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    if (!response.ok) return;

    const data = await response.json();
    const quizzes = data.quizzes || [];
    cachedAdminQuizzes = quizzes;

    renderQuizReleaseControls(quizzes);
    populateResultsQuizFilter(quizzes);
    updateSelectedQuizBanner(quizzes);
    updateResultsBulkControls();
    renderAdminQuizzesRows(quizzes);
  }

  async function updateQuizStatusHandler(quizId, nextStatus) {
    clearBoxAlert(manageQuizzesAlert);
    const response = await fetch(`/api/admin/quizzes/${quizId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setBoxAlert(manageQuizzesAlert, 'error', data.message || 'Unable to update quiz status.');
      return;
    }
    setBoxAlert(manageQuizzesAlert, 'success', data.message || 'Quiz status updated.');
    await Promise.all([loadAdminQuizzes(), loadDashboardOverview(), loadQuestionSets()]);
  }

  if (selectQuestionFileBtn && questionFileInput) {
    selectQuestionFileBtn.addEventListener('click', () => {
      questionFileInput.value = '';
      questionFileInput.click();
    });
  }

  if (questionFileInput) {
    questionFileInput.addEventListener('change', () => {
      clearBoxAlert(questionImportAlert);
      const file = questionFileInput.files && questionFileInput.files[0];
      selectedQuestionFile = file || null;
      if (!selectedQuestionFile) {
        if (selectedQuestionFileDisplay) {
          selectedQuestionFileDisplay.textContent =
            'No file selected. Supported formats: .csv, .xlsx, .xls, .pdf, .docx, .txt (max 10 MB).';
        }
        if (extractQuestionsBtn) extractQuestionsBtn.disabled = true;
        return;
      }
      if (selectedQuestionFileDisplay) {
        selectedQuestionFileDisplay.textContent = `Selected file: ${selectedQuestionFile.name} (${formatBytes(
          selectedQuestionFile.size
        )})`;
      }
      if (extractQuestionsBtn) extractQuestionsBtn.disabled = false;
    });
  }

  if (questionImportMode) {
    syncImportSetModeUI();
    questionImportMode.addEventListener('change', syncImportSetModeUI);
  }

  if (extractQuestionsBtn) {
    extractQuestionsBtn.addEventListener('click', async () => {
      clearBoxAlert(questionImportAlert);
      if (!selectedQuestionFile) return;

      const formData = new FormData();
      formData.append('file', selectedQuestionFile);
      const importMode = questionImportMode ? questionImportMode.value : 'new';
      if (importMode === 'existing' && importTargetSetSelect && importTargetSetSelect.value) {
        formData.append('question_set_id', importTargetSetSelect.value);
      }

      extractQuestionsBtn.disabled = true;
      extractQuestionsBtn.textContent = 'Extracting...';

      try {
        const response = await fetch('/api/admin/questions/extract', {
          method: 'POST',
          credentials: 'same-origin',
          body: formData,
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(questionImportAlert, 'error', data.message || 'Failed to extract questions.');
          return;
        }

        extractedReviewItems = (data.questions || []).map((q) => ({
          ...q,
          selected: Boolean(q.is_valid && !q.is_duplicate),
        }));
        const dupNote =
          data.summary && data.summary.duplicateCount > 0
            ? ` (${data.summary.duplicateCount} duplicate(s) flagged and unchecked)`
            : '';
        setBoxAlert(
          questionImportAlert,
          'success',
          `${data.message}${dupNote} Review extracted questions below before importing.`
        );
        renderReviewList();
      } catch {
        setBoxAlert(questionImportAlert, 'error', 'Unable to reach server during extraction.');
      } finally {
        extractQuestionsBtn.textContent = 'Extract Questions for Review';
        extractQuestionsBtn.disabled = !selectedQuestionFile;
      }
    });
  }

  if (selectAllValidBtn) {
    selectAllValidBtn.addEventListener('click', () => {
      extractedReviewItems.forEach((item) => {
        if (evaluateReviewItem(item)) item.selected = true;
      });
      renderReviewList();
    });
  }

  if (deselectAllBtn) {
    deselectAllBtn.addEventListener('click', () => {
      extractedReviewItems.forEach((item) => {
        item.selected = false;
      });
      renderReviewList();
    });
  }

  if (assignDefaultMarksBtn) {
    assignDefaultMarksBtn.addEventListener('click', () => {
      extractedReviewItems.forEach((item) => {
        if (item.marks === null || item.marks === undefined || item.marks < 1) {
          item.marks = 1;
        }
        if (evaluateReviewItem(item) && !item.is_duplicate) {
          item.selected = true;
        }
      });
      renderReviewList();
    });
  }

  if (approveQuestionsBtn) {
    approveQuestionsBtn.addEventListener('click', async () => {
      clearBoxAlert(questionImportAlert);
      const selectedItems = extractedReviewItems.filter((item) => {
        evaluateReviewItem(item);
        return item.selected && item.is_valid;
      });

      if (selectedItems.length === 0) {
        setBoxAlert(
          questionImportAlert,
          'error',
          'Select at least one valid question with 4 options, confirmed answer, and marks.'
        );
        return;
      }

      const mode = questionImportMode ? questionImportMode.value : 'new';
      let url = '/api/admin/questions/approve';
      let requestBody = { questions: selectedItems };

      if (mode === 'new') {
        const titleVal = importSetTitle ? importSetTitle.value.trim() : '';
        if (!titleVal) {
          setBoxAlert(
            questionImportAlert,
            'error',
            'Please enter a Question Set Title for this uploaded question set.'
          );
          if (importSetTitle) importSetTitle.focus();
          return;
        }
        requestBody = {
          questions: selectedItems,
          set_title: titleVal,
          set_description: importSetDescription ? importSetDescription.value.trim() : '',
        };
      } else {
        const targetId = importTargetSetSelect ? Number.parseInt(importTargetSetSelect.value, 10) : NaN;
        if (!Number.isInteger(targetId) || targetId < 1) {
          setBoxAlert(questionImportAlert, 'error', 'Please select an existing target Question Set.');
          return;
        }
        if (mode === 'replace') {
          url = `/api/admin/question-sets/${targetId}/replace`;
          requestBody = { questions: selectedItems };
        } else {
          requestBody = { questions: selectedItems, question_set_id: targetId };
        }
      }

      approveQuestionsBtn.disabled = true;
      approveQuestionsBtn.textContent = mode === 'replace' ? 'Replacing Set...' : 'Importing...';

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(requestBody),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(questionImportAlert, 'error', data.message || 'Unable to save approved questions.');
          return;
        }

        setBoxAlert(questionImportAlert, 'success', data.message || 'Questions imported.');
        if (mode === 'new') {
          if (importSetTitle) importSetTitle.value = '';
          if (importSetDescription) importSetDescription.value = '';
        }
        extractedReviewItems = extractedReviewItems.filter((item) => !item.selected);
        renderReviewList();
        questionPage = 1;
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          loadDashboardOverview(),
          refreshQuizPoolChecklist(),
        ]);
        if (activeInspectorSetId) {
          await openSetInspector(activeInspectorSetId);
        }
      } finally {
        approveQuestionsBtn.textContent = 'Approve and Import Selected';
        updateReviewCounters();
      }
    });
  }

  if (toggleNewSetFormBtn && createEmptySetForm) {
    toggleNewSetFormBtn.addEventListener('click', () => {
      clearBoxAlert(questionSetsAlert);
      createEmptySetForm.hidden = !createEmptySetForm.hidden;
      if (!createEmptySetForm.hidden && newSetTitleInput) newSetTitleInput.focus();
    });
  }

  if (cancelNewSetBtn && createEmptySetForm) {
    cancelNewSetBtn.addEventListener('click', () => {
      createEmptySetForm.reset();
      createEmptySetForm.hidden = true;
    });
  }

  if (createEmptySetForm) {
    createEmptySetForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearBoxAlert(questionSetsAlert);
      if (saveNewSetBtn) saveNewSetBtn.disabled = true;

      try {
        const response = await fetch('/api/admin/question-sets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            title: newSetTitleInput ? newSetTitleInput.value.trim() : '',
            description: newSetDescInput ? newSetDescInput.value.trim() : '',
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(questionSetsAlert, 'error', data.message || 'Failed to create question set.');
          return;
        }
        createEmptySetForm.reset();
        createEmptySetForm.hidden = true;
        setBoxAlert(questionSetsAlert, 'success', data.message || 'Question set created.');
        await loadQuestionSets();
      } finally {
        if (saveNewSetBtn) saveNewSetBtn.disabled = false;
      }
    });
  }

  if (cancelDeleteSetBtn) {
    cancelDeleteSetBtn.addEventListener('click', () => {
      pendingDeleteSetId = null;
      if (deleteSetConfirmBox) deleteSetConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteSetBtn) {
    confirmDeleteSetBtn.addEventListener('click', async () => {
      if (!pendingDeleteSetId) return;
      clearBoxAlert(questionSetsAlert);
      confirmDeleteSetBtn.disabled = true;

      try {
        const deletingId = pendingDeleteSetId;
        const response = await fetch(`/api/admin/question-sets/${deletingId}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(questionSetsAlert, 'error', data.message || 'Unable to delete question set.');
          return;
        }
        if (activeInspectorSetId === deletingId && setInspectorPanel) {
          activeInspectorSetId = null;
          setInspectorPanel.hidden = true;
        }
        setBoxAlert(questionSetsAlert, 'success', data.message || 'Question set deleted.');
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          loadDashboardOverview(),
          refreshQuizPoolChecklist(),
        ]);
      } finally {
        pendingDeleteSetId = null;
        if (deleteSetConfirmBox) deleteSetConfirmBox.hidden = true;
        confirmDeleteSetBtn.disabled = false;
      }
    });
  }

  if (closeSetInspectorBtn && setInspectorPanel) {
    closeSetInspectorBtn.addEventListener('click', () => {
      activeInspectorSetId = null;
      setInspectorPanel.hidden = true;
    });
  }

  if (inspectorEditSetMetaBtn && editSetMetaForm) {
    inspectorEditSetMetaBtn.addEventListener('click', () => {
      clearBoxAlert(inspectorActionAlert);
      editSetMetaForm.hidden = !editSetMetaForm.hidden;
    });
  }

  if (cancelSetMetaBtn && editSetMetaForm) {
    cancelSetMetaBtn.addEventListener('click', () => {
      editSetMetaForm.hidden = true;
    });
  }

  if (editSetMetaForm) {
    editSetMetaForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!activeInspectorSetId) return;
      clearBoxAlert(inspectorActionAlert);
      if (saveSetMetaBtn) saveSetMetaBtn.disabled = true;

      try {
        const response = await fetch(`/api/admin/question-sets/${activeInspectorSetId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            title: editSetMetaTitle ? editSetMetaTitle.value.trim() : '',
            description: editSetMetaDesc ? editSetMetaDesc.value.trim() : '',
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(inspectorActionAlert, 'error', data.message || 'Unable to update question set.');
          return;
        }
        editSetMetaForm.hidden = true;
        setBoxAlert(inspectorActionAlert, 'success', data.message || 'Set updated.');
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          openSetInspector(activeInspectorSetId),
        ]);
      } finally {
        if (saveSetMetaBtn) saveSetMetaBtn.disabled = false;
      }
    });
  }

  if (inspectorReplaceFileBtn) {
    inspectorReplaceFileBtn.addEventListener('click', () => {
      if (!activeInspectorSetId) return;
      if (questionImportMode) questionImportMode.value = 'replace';
      syncImportSetModeUI();
      if (importTargetSetSelect) importTargetSetSelect.value = String(activeInspectorSetId);
      const importCard = document.getElementById('importQuestionsHeading');
      if (importCard) importCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  if (cancelEditSetQuestionBtn && editSetQuestionForm) {
    cancelEditSetQuestionBtn.addEventListener('click', () => {
      editingSetQuestionId = null;
      editSetQuestionForm.hidden = true;
    });
  }

  if (editSetQuestionForm) {
    editSetQuestionForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!editingSetQuestionId) return;
      clearBoxAlert(inspectorActionAlert);
      if (saveEditedSetQuestionBtn) saveEditedSetQuestionBtn.disabled = true;

      try {
        const payload = {
          question_text: editSetQText ? editSetQText.value.trim() : '',
          option_a: editSetOptA ? editSetOptA.value.trim() : '',
          option_b: editSetOptB ? editSetOptB.value.trim() : '',
          option_c: editSetOptC ? editSetOptC.value.trim() : '',
          option_d: editSetOptD ? editSetOptD.value.trim() : '',
          correct_answer: editSetCorrectAns ? editSetCorrectAns.value : '',
          marks: Number.parseInt(editSetMarks ? editSetMarks.value : '1', 10),
        };

        const response = await fetch(`/api/admin/question-sets/questions/${editingSetQuestionId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(inspectorActionAlert, 'error', data.message || 'Unable to update question.');
          return;
        }
        editingSetQuestionId = null;
        editSetQuestionForm.hidden = true;
        setBoxAlert(inspectorActionAlert, 'success', data.message || 'Question updated.');
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          refreshQuizPoolChecklist(),
          activeInspectorSetId ? openSetInspector(activeInspectorSetId) : Promise.resolve(),
        ]);
      } finally {
        if (saveEditedSetQuestionBtn) saveEditedSetQuestionBtn.disabled = false;
      }
    });
  }

  if (cancelDeleteSetQuestionBtn) {
    cancelDeleteSetQuestionBtn.addEventListener('click', () => {
      pendingDeleteSetQuestionId = null;
      if (deleteSetQuestionConfirmBox) deleteSetQuestionConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteSetQuestionBtn) {
    confirmDeleteSetQuestionBtn.addEventListener('click', async () => {
      if (!pendingDeleteSetQuestionId) return;
      clearBoxAlert(inspectorActionAlert);
      confirmDeleteSetQuestionBtn.disabled = true;

      try {
        const response = await fetch(
          `/api/admin/question-sets/questions/${pendingDeleteSetQuestionId}`,
          {
            method: 'DELETE',
            credentials: 'same-origin',
          }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(inspectorActionAlert, 'error', data.message || 'Unable to delete question.');
          return;
        }
        setBoxAlert(inspectorActionAlert, 'success', data.message || 'Question removed.');
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          loadDashboardOverview(),
          refreshQuizPoolChecklist(),
          activeInspectorSetId ? openSetInspector(activeInspectorSetId) : Promise.resolve(),
        ]);
      } finally {
        pendingDeleteSetQuestionId = null;
        if (deleteSetQuestionConfirmBox) deleteSetQuestionConfirmBox.hidden = true;
        confirmDeleteSetQuestionBtn.disabled = false;
      }
    });
  }

  if (addSingleQuestionForm) {
    addSingleQuestionForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearBoxAlert(singleQuestionAlert);
      if (saveSingleQuestionBtn) saveSingleQuestionBtn.disabled = true;

      try {
        const selectedSetId =
          singleQuestionSetSelect && singleQuestionSetSelect.value
            ? Number.parseInt(singleQuestionSetSelect.value, 10)
            : undefined;
        const payload = {
          question_set_id: selectedSetId,
          question_text: document.getElementById('singleQText').value.trim(),
          option_a: document.getElementById('singleOptA').value.trim(),
          option_b: document.getElementById('singleOptB').value.trim(),
          option_c: document.getElementById('singleOptC').value.trim(),
          option_d: document.getElementById('singleOptD').value.trim(),
          correct_answer: document.getElementById('singleCorrectAns').value,
          marks: Number.parseInt(document.getElementById('singleMarks').value, 10),
        };

        const response = await fetch('/api/admin/questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(singleQuestionAlert, 'error', data.message || 'Failed to add question.');
          return;
        }

        addSingleQuestionForm.reset();
        document.getElementById('singleMarks').value = '1';
        setBoxAlert(singleQuestionAlert, 'success', data.message || 'Question added.');
        questionPage = 1;
        await Promise.all([
          loadQuestionSets(),
          loadQuestionBank(),
          loadDashboardOverview(),
          refreshQuizPoolChecklist(),
        ]);
        if (activeInspectorSetId) {
          await openSetInspector(activeInspectorSetId);
        }
      } finally {
        if (saveSingleQuestionBtn) saveSingleQuestionBtn.disabled = false;
      }
    });
  }

  if (questionBankSetFilter) {
    questionBankSetFilter.addEventListener('change', async () => {
      questionBankSetFilterId = questionBankSetFilter.value || '';
      questionPage = 1;
      await loadQuestionBank();
    });
  }

  if (questionSearchForm) {
    questionSearchForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      questionSearch = questionSearchInput ? questionSearchInput.value.trim() : '';
      questionPage = 1;
      if (clearQuestionSearchBtn) clearQuestionSearchBtn.hidden = !questionSearch;
      await loadQuestionBank();
    });
  }

  if (clearQuestionSearchBtn) {
    clearQuestionSearchBtn.addEventListener('click', async () => {
      if (questionSearchInput) questionSearchInput.value = '';
      questionSearch = '';
      questionPage = 1;
      clearQuestionSearchBtn.hidden = true;
      await loadQuestionBank();
    });
  }

  if (prevQuestionPageBtn) {
    prevQuestionPageBtn.addEventListener('click', async () => {
      if (questionPage > 1) {
        questionPage -= 1;
        await loadQuestionBank();
      }
    });
  }

  if (nextQuestionPageBtn) {
    nextQuestionPageBtn.addEventListener('click', async () => {
      questionPage += 1;
      await loadQuestionBank();
    });
  }

  if (quizPoolModeSelect) {
    quizPoolModeSelect.addEventListener('change', () => {
      renderQuizSetsAndPool();
    });
  }

  if (quizSelectAllSetsBtn) {
    quizSelectAllSetsBtn.addEventListener('click', () => {
      cachedQuestionSets.forEach((s) => selectedQuizSetIds.add(s.id));
      cachedBankQuestions.forEach((q) => {
        if (selectedQuizSetIds.has(q.question_set_id)) {
          selectedQuizManualQuestionIds.add(q.id);
        }
      });
      renderQuizSetsAndPool();
    });
  }

  if (quizDeselectAllSetsBtn) {
    quizDeselectAllSetsBtn.addEventListener('click', () => {
      selectedQuizSetIds.clear();
      selectedQuizManualQuestionIds.clear();
      renderQuizSetsAndPool();
    });
  }

  if (quizSelectAllPoolQuestionsBtn) {
    quizSelectAllPoolQuestionsBtn.addEventListener('click', () => {
      cachedBankQuestions.forEach((q) => {
        if (selectedQuizSetIds.has(q.question_set_id)) {
          selectedQuizManualQuestionIds.add(q.id);
        }
      });
      renderQuizManualChecklist();
    });
  }

  if (quizDeselectAllPoolQuestionsBtn) {
    quizDeselectAllPoolQuestionsBtn.addEventListener('click', () => {
      cachedBankQuestions.forEach((q) => {
        if (selectedQuizSetIds.has(q.question_set_id)) {
          selectedQuizManualQuestionIds.delete(q.id);
        }
      });
      renderQuizManualChecklist();
    });
  }

  if (quizTotalQuestionsInput) {
    quizTotalQuestionsInput.addEventListener('input', () => {
      updateCalculatedQuizTotalMarks();
      updateCalculatedQuizTimerSummary();
    });
  }
  if (quizTimerModeSelect) {
    syncQuizTimerModeUI();
    quizTimerModeSelect.addEventListener('change', syncQuizTimerModeUI);
  }
  if (quizPerQuestionSecondsInput) {
    quizPerQuestionSecondsInput.addEventListener('input', updateCalculatedQuizTimerSummary);
  }
  if (quizReviewPeriodSecondsInput) {
    quizReviewPeriodSecondsInput.addEventListener('input', updateCalculatedQuizTimerSummary);
  }
  if (quizDurationInput) {
    quizDurationInput.addEventListener('input', updateCalculatedQuizTimerSummary);
  }
  if (quizMarksPerQuestionInput) {
    quizMarksPerQuestionInput.addEventListener('input', updateCalculatedQuizTotalMarks);
  }
  if (quizUseBankMarksCheckbox) {
    quizUseBankMarksCheckbox.addEventListener('change', updateCalculatedQuizTotalMarks);
  }

  durationPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = btn.getAttribute('data-duration');
      if (quizDurationInput && mins) {
        quizDurationInput.value = mins;
        updateCalculatedQuizTimerSummary();
      }
    });
  });

  function buildQuizPayloadFromForm() {
    const mode = getSelectedQuizPoolMode();
    const useAll = mode === 'all';
    const setIds = useAll ? [] : Array.from(selectedQuizSetIds);
    const selectedIds =
      mode === 'manual'
        ? cachedBankQuestions
            .filter(
              (q) =>
                selectedQuizSetIds.has(q.question_set_id) &&
                selectedQuizManualQuestionIds.has(q.id)
            )
            .map((q) => q.id)
        : [];

    const useBankMarks = quizUseBankMarksCheckbox ? quizUseBankMarksCheckbox.checked : false;
    const marksPerQuestion = useBankMarks
      ? null
      : Number.parseInt(quizMarksPerQuestionInput ? quizMarksPerQuestionInput.value : '1', 10);
    const totalMarks = Number.parseInt(
      quizTotalMarksInput ? quizTotalMarksInput.value : '',
      10
    );
    const timerMode = quizTimerModeSelect ? quizTimerModeSelect.value : 'per_question';
    const perQuestionSeconds = Number.parseInt(
      quizPerQuestionSecondsInput ? quizPerQuestionSecondsInput.value : '60',
      10
    );
    const reviewPeriodSeconds = Number.parseInt(
      quizReviewPeriodSecondsInput ? quizReviewPeriodSecondsInput.value : '180',
      10
    );
    const overallDurationMinutes = Number.parseInt(
      quizDurationInput ? quizDurationInput.value : '15',
      10
    );

    const basePayload = {
      title: document.getElementById('quizTitle').value.trim(),
      description: document.getElementById('quizDescription').value.trim(),
      total_questions: Number.parseInt(
        quizTotalQuestionsInput ? quizTotalQuestionsInput.value : '0',
        10
      ),
      timer_mode: timerMode,
      marks_per_question: marksPerQuestion,
      total_marks: Number.isInteger(totalMarks) && totalMarks > 0 ? totalMarks : undefined,
      max_attempts: Number.parseInt(
        quizMaxAttemptsInput ? quizMaxAttemptsInput.value : '1',
        10
      ),
      status: document.getElementById('quizInitialStatus').value,
      pool_mode: mode,
      use_all_bank_questions: useAll,
      question_set_ids: setIds,
      question_ids: selectedIds,
    };

    if (timerMode === 'overall') {
      basePayload.duration_minutes = overallDurationMinutes;
    } else {
      basePayload.per_question_seconds = perQuestionSeconds;
      basePayload.review_period_seconds = reviewPeriodSeconds;
    }

    return basePayload;
  }

  function validateQuizClientPayload(payload) {
    const poolCount = getSelectedQuizPoolRows().length;
    if (!payload.title) {
      return 'Quiz title is required.';
    }
    if (poolCount === 0) {
      return 'No approved questions are available in the selected pool.';
    }
    if (!Number.isInteger(payload.total_questions) || payload.total_questions < 1) {
      return 'Number of questions per student must be at least 1.';
    }
    if (payload.total_questions > poolCount) {
      return `Questions per student (${payload.total_questions}) cannot exceed available approved questions (${poolCount}).`;
    }
    if (payload.timer_mode === 'per_question') {
      if (
        !Number.isInteger(payload.per_question_seconds) ||
        payload.per_question_seconds < 10 ||
        payload.per_question_seconds > 600
      ) {
        return 'Time per question must be between 10 and 600 seconds.';
      }
      if (
        !Number.isInteger(payload.review_period_seconds) ||
        payload.review_period_seconds < 10 ||
        payload.review_period_seconds > 1800
      ) {
        return 'Review period must be between 10 and 1800 seconds.';
      }
    } else if (
      !Number.isInteger(payload.duration_minutes) ||
      payload.duration_minutes < 1 ||
      payload.duration_minutes > 600
    ) {
      return 'Quiz duration must be between 1 and 600 minutes.';
    }
    if (!Number.isInteger(payload.max_attempts) || payload.max_attempts < 1) {
      return 'Maximum attempts per student must be at least 1.';
    }
    return null;
  }

  if (previewQuizBtn) {
    previewQuizBtn.addEventListener('click', () => {
      clearBoxAlert(createQuizAlert);
      updateCalculatedQuizTotalMarks();
      const payload = buildQuizPayloadFromForm();
      const errMsg = validateQuizClientPayload(payload);
      if (errMsg) {
        setBoxAlert(createQuizAlert, 'error', errMsg);
        if (quizPreviewPanel) quizPreviewPanel.hidden = true;
        return;
      }

      const poolCount = getSelectedQuizPoolRows().length;
      if (previewQuizTitle) previewQuizTitle.textContent = payload.title;
      if (previewQuizQuestions) previewQuizQuestions.textContent = `${payload.total_questions} questions`;
      if (previewQuizDuration) previewQuizDuration.textContent = formatQuizTimingSummary(payload);
      if (previewQuizTotalMarks) {
        previewQuizTotalMarks.textContent = payload.marks_per_question
          ? `${payload.total_marks} (${payload.marks_per_question} mark/question)`
          : `${payload.total_marks || 0} (Question Bank marks)`;
      }
      if (previewQuizBankCount) {
        previewQuizBankCount.textContent = `${poolCount} selected (${cachedBankQuestions.length} total approved)`;
      }
      if (previewQuizStatus) {
        previewQuizStatus.textContent = `${payload.status} · Max attempts: ${payload.max_attempts}`;
      }
      if (quizPreviewPanel) quizPreviewPanel.hidden = false;
    });
  }

  if (editFromPreviewBtn) {
    editFromPreviewBtn.addEventListener('click', () => {
      if (quizPreviewPanel) quizPreviewPanel.hidden = true;
      const titleInput = document.getElementById('quizTitle');
      if (titleInput) titleInput.focus();
    });
  }

  if (cancelEditQuizBtn) {
    cancelEditQuizBtn.addEventListener('click', () => {
      clearBoxAlert(createQuizAlert);
      resetQuizFormMode();
    });
  }

  async function saveQuizFromForm() {
    clearBoxAlert(createQuizAlert);
    updateCalculatedQuizTotalMarks();
    const payload = buildQuizPayloadFromForm();
    const clientErr = validateQuizClientPayload(payload);
    if (clientErr) {
      setBoxAlert(createQuizAlert, 'error', clientErr);
      return;
    }

    if (createQuizSubmitBtn) createQuizSubmitBtn.disabled = true;
    if (confirmSaveQuizBtn) confirmSaveQuizBtn.disabled = true;

    try {
      const isEditing = Number.isInteger(editingQuizId) && editingQuizId > 0;
      const url = isEditing ? `/api/admin/quizzes/${editingQuizId}` : '/api/admin/quizzes';
      const method = isEditing ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setBoxAlert(createQuizAlert, 'error', data.message || 'Unable to save quiz.');
        return;
      }

      resetQuizFormMode();
      setBoxAlert(createQuizAlert, 'success', data.message || 'Quiz saved.');
      await Promise.all([loadAdminQuizzes(), loadDashboardOverview(), loadQuestionSets()]);
    } finally {
      if (createQuizSubmitBtn) createQuizSubmitBtn.disabled = false;
      if (confirmSaveQuizBtn) confirmSaveQuizBtn.disabled = false;
    }
  }

  if (createQuizForm) {
    createQuizForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      await saveQuizFromForm();
    });
  }

  if (confirmSaveQuizBtn) {
    confirmSaveQuizBtn.addEventListener('click', async () => {
      await saveQuizFromForm();
    });
  }

  function syncConfirmDeleteQuizButton() {
    if (!confirmDeleteQuizBtn) return;
    const typed = deleteQuizConfirmInput ? deleteQuizConfirmInput.value.trim() : '';
    const titleMatches = Boolean(pendingDeleteQuizTitle && typed === pendingDeleteQuizTitle.trim());
    confirmDeleteQuizBtn.disabled =
      isDeletingQuiz || !pendingDeleteQuizId || pendingDeleteQuizHasActive || !titleMatches;
  }

  function openDeleteQuizConfirm(quiz) {
    clearBoxAlert(manageQuizzesAlert);
    pendingDeleteQuizId = quiz.id;
    pendingDeleteQuizTitle = String(quiz.title || '').trim();
    const activeCount = Number(quiz.active_attempt_count || 0);
    pendingDeleteQuizHasActive = activeCount > 0;

    if (deleteQuizConfirmText) {
      deleteQuizConfirmText.textContent = `Permanently delete quiz "${quiz.title}" (${quiz.status})? This cannot be undone.`;
    }
    if (deleteQuizImpactSummary) {
      deleteQuizImpactSummary.textContent = `Impact: ${quiz.attempt_count || 0} exam attempt(s), ${quiz.evaluated_count || 0} result record(s), and quiz-specific assignments will be permanently removed. Shared Question Bank questions, student accounts, and other quizzes will remain intact.`;
    }
    if (deleteQuizActiveWarning) {
      if (activeCount > 0) {
        deleteQuizActiveWarning.textContent = `Deletion blocked: ${activeCount} active in-progress student attempt(s) currently exist. Close the quiz or wait until active attempts conclude.`;
        deleteQuizActiveWarning.hidden = false;
      } else {
        deleteQuizActiveWarning.hidden = true;
      }
    }
    if (deleteQuizConfirmInput) {
      deleteQuizConfirmInput.value = '';
      deleteQuizConfirmInput.disabled = pendingDeleteQuizHasActive;
    }
    syncConfirmDeleteQuizButton();
    if (deleteQuizConfirmBox) deleteQuizConfirmBox.hidden = false;
    if (!pendingDeleteQuizHasActive && deleteQuizConfirmInput) {
      deleteQuizConfirmInput.focus();
    }
  }

  if (deleteQuizConfirmInput) {
    deleteQuizConfirmInput.addEventListener('input', syncConfirmDeleteQuizButton);
  }

  if (cancelDeleteQuizBtn) {
    cancelDeleteQuizBtn.addEventListener('click', () => {
      if (isDeletingQuiz) return;
      pendingDeleteQuizId = null;
      pendingDeleteQuizTitle = '';
      pendingDeleteQuizHasActive = false;
      if (deleteQuizConfirmInput) deleteQuizConfirmInput.value = '';
      if (deleteQuizConfirmBox) deleteQuizConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteQuizBtn) {
    confirmDeleteQuizBtn.addEventListener('click', async () => {
      if (!pendingDeleteQuizId || pendingDeleteQuizHasActive || isDeletingQuiz) return;
      const typedTitle = deleteQuizConfirmInput ? deleteQuizConfirmInput.value.trim() : '';
      if (typedTitle !== pendingDeleteQuizTitle) {
        setBoxAlert(
          manageQuizzesAlert,
          'error',
          `Please type the exact quiz name "${pendingDeleteQuizTitle}" to confirm deletion.`
        );
        return;
      }

      clearBoxAlert(manageQuizzesAlert);
      isDeletingQuiz = true;
      confirmDeleteQuizBtn.disabled = true;
      confirmDeleteQuizBtn.textContent = 'Deleting quiz...';
      if (cancelDeleteQuizBtn) cancelDeleteQuizBtn.disabled = true;
      if (deleteQuizConfirmInput) deleteQuizConfirmInput.disabled = true;

      try {
        const deletedId = pendingDeleteQuizId;
        const response = await fetch(`/api/admin/quizzes/${deletedId}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ confirm_title: typedTitle }),
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(manageQuizzesAlert, 'error', data.message || 'Unable to permanently delete quiz.');
          return;
        }
        if (quizDetailsPanel) quizDetailsPanel.hidden = true;
        if (Number(activeResultsQuizId) === Number(deletedId)) {
          setResultsSubView(null);
        } else if (resultsQuizFilter && String(resultsQuizFilter.value) === String(deletedId)) {
          resultsQuizFilter.value = '';
          saveResultsQuizFilterValue('');
        }
        selectedResultKeys.clear();
        if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
        pendingDeleteQuizId = null;
        pendingDeleteQuizTitle = '';
        pendingDeleteQuizHasActive = false;
        if (deleteQuizConfirmInput) deleteQuizConfirmInput.value = '';
        if (deleteQuizConfirmBox) deleteQuizConfirmBox.hidden = true;

        cachedAdminQuizzes = cachedAdminQuizzes.filter((q) => Number(q.id) !== Number(deletedId));
        cachedAdminResults = cachedAdminResults.filter((r) => Number(r.quiz_id) !== Number(deletedId));
        renderAdminQuizzesRows(cachedAdminQuizzes);
        renderQuizReleaseControls(cachedAdminQuizzes);
        populateResultsQuizFilter(cachedAdminQuizzes);
        updateSelectedQuizBanner(cachedAdminQuizzes);
        updateResultsBulkControls();
        dashboardOverviewDirty = true;
        questionSetsDirty = true;
        resultsViewDirty = true;

        setBoxAlert(manageQuizzesAlert, 'success', data.message || 'Quiz permanently deleted.');
        // Keep quiz list consistent in background without reloading entire dashboard
        loadAdminQuizzes().catch(() => {});
      } catch {
        setBoxAlert(manageQuizzesAlert, 'error', 'Network error while deleting quiz.');
      } finally {
        isDeletingQuiz = false;
        confirmDeleteQuizBtn.textContent = 'Permanently Delete Quiz';
        if (cancelDeleteQuizBtn) cancelDeleteQuizBtn.disabled = false;
        if (deleteQuizConfirmInput) deleteQuizConfirmInput.disabled = pendingDeleteQuizHasActive;
        syncConfirmDeleteQuizButton();
      }
    });
  }

  if (closeQuizDetailsBtn && quizDetailsPanel) {
    closeQuizDetailsBtn.addEventListener('click', () => {
      quizDetailsPanel.hidden = true;
    });
  }

  function formatResultDateTime(value) {
    if (!value) return '-';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return String(value);
    return dt.toLocaleString();
  }

  function setResultsSubView(quizId) {
    const numericId = Number.parseInt(quizId, 10);
    const hasQuiz = Number.isInteger(numericId) && numericId > 0;
    activeResultsQuizId = hasQuiz ? numericId : null;

    if (resultsQuizDirectoryPanel) {
      resultsQuizDirectoryPanel.hidden = hasQuiz;
    }
    if (resultsQuizDetailView) {
      resultsQuizDetailView.hidden = !hasQuiz;
    }

    if (hasQuiz) {
      if (resultsQuizFilter) {
        resultsQuizFilter.value = String(numericId);
      }
      saveResultsQuizFilterValue(String(numericId));
      updateSelectedQuizBanner(cachedAdminQuizzes);
      return;
    }

    selectedResultKeys.clear();
    pendingResultsDeleteAction = null;
    if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
    if (adminResultDetailPanel) adminResultDetailPanel.hidden = true;
    if (selectAllResultsCheckbox) {
      selectAllResultsCheckbox.checked = false;
      selectAllResultsCheckbox.indeterminate = false;
    }
    if (resultsQuizFilter) resultsQuizFilter.value = '';
    if (resultsStatusFilter) resultsStatusFilter.value = '';
    if (resultsSearchInput) resultsSearchInput.value = '';
    saveResultsQuizFilterValue('');
    cachedAdminResults = [];
    renderAdminResultsRows([]);
    updateSelectedQuizBanner(cachedAdminQuizzes);
  }

  async function openQuizResultsView(quizId) {
    const numericId = Number.parseInt(quizId, 10);
    if (!Number.isInteger(numericId) || numericId < 1) return;
    selectedResultKeys.clear();
    pendingResultsDeleteAction = null;
    if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
    if (adminResultDetailPanel) adminResultDetailPanel.hidden = true;
    if (selectAllResultsCheckbox) {
      selectAllResultsCheckbox.checked = false;
      selectAllResultsCheckbox.indeterminate = false;
    }
    if (resultsStatusFilter) resultsStatusFilter.value = '';
    if (resultsSearchInput) resultsSearchInput.value = '';
    setResultsSubView(numericId);
    updateResultsBulkControls();
    await loadAdminResults();
  }

  async function loadResultsOverviewOnly() {
    try {
      const response = await fetch('/api/admin/results/overview', {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) return;
      const data = await response.json().catch(() => ({}));
      if (data.overview) {
        renderResultsOverview(data.overview);
      }
    } catch {
      // ignore transient overview errors
    }
  }

  function populateResultsQuizFilter(quizzes) {
    if (!resultsQuizFilter) return;
    const quizList = Array.isArray(quizzes) ? quizzes : [];
    let targetValue = activeResultsQuizId ? String(activeResultsQuizId) : resultsQuizFilter.value;

    if (!hasInitializedResultsQuizFilter) {
      hasInitializedResultsQuizFilter = true;
      if (!targetValue) {
        const savedValue = getSavedResultsQuizFilterValue();
        if (savedValue && quizList.some((q) => String(q.id) === savedValue)) {
          targetValue = savedValue;
          setResultsSubView(Number.parseInt(savedValue, 10));
        } else {
          setResultsSubView(null);
        }
      }
    }

    if (targetValue && !quizList.some((q) => String(q.id) === targetValue)) {
      targetValue = '';
      setResultsSubView(null);
    }

    resultsQuizFilter.replaceChildren();

    const placeholderOpt = document.createElement('option');
    placeholderOpt.value = '';
    placeholderOpt.textContent = 'Select a quiz...';
    placeholderOpt.disabled = true;
    placeholderOpt.hidden = true;
    resultsQuizFilter.appendChild(placeholderOpt);

    quizList.forEach((quiz) => {
      const opt = document.createElement('option');
      opt.value = String(quiz.id);
      opt.textContent = quiz.title;
      if (targetValue && targetValue === String(quiz.id)) {
        opt.selected = true;
      }
      resultsQuizFilter.appendChild(opt);
    });

    resultsQuizFilter.value = targetValue;
  }

  function renderResultsOverview(overview) {
    const stats = overview || {};
    if (overviewAttemptedStudents) {
      overviewAttemptedStudents.textContent = String(stats.totalStudentsAttempted ?? 0);
    }
    if (overviewSubmittedAttempts) {
      overviewSubmittedAttempts.textContent = String(stats.totalSubmittedAttempts ?? 0);
    }
    if (overviewCancelledAttempts) {
      overviewCancelledAttempts.textContent = String(stats.totalCancelledAttempts ?? 0);
    }
    if (overviewAverageScore) {
      overviewAverageScore.textContent = `${stats.averageMarks ?? 0} (${stats.averagePercentage ?? 0}%)`;
    }
    if (overviewQuizzesWithResults) {
      overviewQuizzesWithResults.textContent = String(stats.quizzesWithResults ?? 0);
    }
  }

  function updateSelectedQuizBanner(quizzes) {
    const selectedId = activeResultsQuizId
      ? String(activeResultsQuizId)
      : resultsQuizFilter
      ? resultsQuizFilter.value
      : '';
    const found = selectedId
      ? (quizzes || []).find((q) => String(q.id) === String(selectedId))
      : null;

    if (selectedQuizResultsTitle) {
      selectedQuizResultsTitle.textContent = found
        ? found.title
        : selectedId
        ? `Quiz #${selectedId}`
        : 'Quiz Results';
    }
    if (selectedQuizResultsMeta) {
      if (found) {
        const attempted = Number(found.attempted_students_count || 0);
        const submitted = Number(found.submitted_count || 0);
        const cancelled = Number(found.cancelled_count || 0);
        const inProgress = Number(found.active_attempt_count || 0);
        selectedQuizResultsMeta.textContent = `Attempted: ${attempted} · Submitted: ${submitted} · Cancelled: ${cancelled} · In Progress: ${inProgress}`;
      } else {
        selectedQuizResultsMeta.textContent = '';
      }
    }
    if (selectedQuizResultsLabel) {
      selectedQuizResultsLabel.textContent = found
        ? `Showing student results for: ${found.title}`
        : selectedId
        ? `Showing student results for: Quiz #${selectedId}`
        : 'Select a quiz card to view results.';
    }
    if (selectedQuizReleaseBtn) {
      if (!found) {
        selectedQuizReleaseBtn.hidden = true;
      } else {
        const evaluatedCount = Number(found.evaluated_count || 0);
        const released = Boolean(found.results_released);
        selectedQuizReleaseBtn.hidden = false;
        selectedQuizReleaseBtn.disabled = !released && evaluatedCount < 1;
        selectedQuizReleaseBtn.className = released
          ? 'btn btn-outline btn-sm'
          : 'btn btn-primary btn-sm';
        selectedQuizReleaseBtn.textContent = released
          ? 'Revoke Release'
          : evaluatedCount > 0
          ? 'Release Results'
          : 'No Evaluations Yet';
      }
    }
  }

  function formatQuizCardStatusBadge(statusVal) {
    const badge = document.createElement('span');
    if (statusVal === 'published') {
      badge.className = 'status-badge status-badge-success';
      badge.textContent = 'Published';
    } else if (statusVal === 'closed') {
      badge.className = 'status-badge status-badge-warning';
      badge.textContent = 'Closed';
    } else {
      badge.className = 'status-badge status-badge-neutral';
      badge.textContent = statusVal ? String(statusVal) : 'Draft';
    }
    return badge;
  }

  function renderQuizReleaseControls(quizzes) {
    if (!adminQuizResultsCardGrid) return;
    adminQuizResultsCardGrid.replaceChildren();

    if (!Array.isArray(quizzes) || quizzes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'table-empty';
      empty.textContent = 'No quizzes found yet.';
      adminQuizResultsCardGrid.appendChild(empty);
      updateSelectedQuizBanner(quizzes);
      return;
    }

    const fragment = document.createDocumentFragment();
    quizzes.forEach((quiz) => {
      const card = document.createElement('article');
      card.className = 'quiz-results-card';
      card.setAttribute('data-quiz-id', String(quiz.id));

      const evaluatedCount = Number(quiz.evaluated_count || 0);
      const submittedCount = Number(quiz.submitted_count || 0);
      const cancelledCount = Number(quiz.cancelled_count || 0);
      const inProgressCount = Number(quiz.active_attempt_count || 0);
      const attemptedStudents = Number(quiz.attempted_students_count || 0);
      const released = Boolean(quiz.results_released);

      const header = document.createElement('div');
      header.className = 'quiz-results-card-header';

      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'quiz-results-card-title-btn';
      titleBtn.textContent = quiz.title;
      titleBtn.addEventListener('click', () => openQuizResultsView(quiz.id));

      const badges = document.createElement('div');
      badges.className = 'quiz-results-card-badges';
      const relBadge = document.createElement('span');
      relBadge.className = `status-badge ${
        released ? 'status-badge-success' : 'status-badge-warning'
      }`;
      relBadge.textContent = released ? 'Released' : 'Hidden';
      badges.append(formatQuizCardStatusBadge(quiz.status), relBadge);
      header.append(titleBtn, badges);

      const metrics = document.createElement('div');
      metrics.className = 'quiz-results-metrics';
      [
        { label: 'Total Attempted', value: attemptedStudents, metric: 'attempted' },
        { label: 'Submitted', value: submittedCount, metric: 'submitted' },
        { label: 'Cancelled', value: cancelledCount, metric: 'cancelled' },
        { label: 'In Progress', value: inProgressCount, metric: 'in_progress' },
      ].forEach((m) => {
        const box = document.createElement('div');
        box.className = 'quiz-results-metric';
        box.setAttribute('data-metric', m.metric);
        const lbl = document.createElement('span');
        lbl.className = 'quiz-results-metric-label';
        lbl.textContent = m.label;
        const val = document.createElement('strong');
        val.className = 'quiz-results-metric-value';
        val.textContent = String(m.value);
        box.append(lbl, val);
        metrics.appendChild(box);
      });

      const actions = document.createElement('div');
      actions.className = 'quiz-results-card-actions';

      const viewResultsBtn = document.createElement('button');
      viewResultsBtn.type = 'button';
      viewResultsBtn.className = 'btn btn-primary btn-sm';
      viewResultsBtn.textContent = 'View Results';
      viewResultsBtn.addEventListener('click', () => openQuizResultsView(quiz.id));

      const releaseBtn = document.createElement('button');
      releaseBtn.type = 'button';
      if (released) {
        releaseBtn.className = 'btn btn-outline btn-sm';
        releaseBtn.textContent = 'Revoke Release';
        releaseBtn.addEventListener('click', () => toggleQuizResultsRelease(quiz.id, false));
      } else {
        releaseBtn.className = 'btn btn-outline btn-sm';
        releaseBtn.textContent = evaluatedCount > 0 ? 'Release Results' : 'No Evaluations Yet';
        releaseBtn.disabled = evaluatedCount < 1;
        releaseBtn.addEventListener('click', () => toggleQuizResultsRelease(quiz.id, true));
      }

      actions.append(viewResultsBtn, releaseBtn);
      card.append(header, metrics, actions);
      fragment.appendChild(card);
    });
    adminQuizResultsCardGrid.appendChild(fragment);
    updateSelectedQuizBanner(quizzes);
  }

  async function toggleQuizResultsRelease(quizId, released) {
    clearBoxAlert(resultsAlert);
    const response = await fetch(`/api/admin/quizzes/${quizId}/release-results`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ released }),
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setBoxAlert(resultsAlert, 'error', data.message || 'Unable to update result release status.');
      return;
    }
    setBoxAlert(
      resultsAlert,
      'success',
      data.message || (released ? 'Results released.' : 'Result release revoked.')
    );
    await loadAdminQuizzes();
    if (activeResultsQuizId) {
      await loadAdminResults({ preserveAlert: true });
    } else {
      await loadResultsOverviewOnly();
    }
  }

  function formatAdminAttemptStatusBadge(statusVal) {
    const span = document.createElement('span');
    if (statusVal === 'cancelled') {
      span.className = 'status-badge status-badge-danger';
      span.textContent = 'Cancelled';
    } else if (statusVal === 'in_progress') {
      span.className = 'status-badge status-badge-warning';
      span.textContent = 'In Progress';
    } else if (statusVal === 'auto_submitted') {
      span.className = 'status-badge status-badge-success';
      span.textContent = 'Expired (Auto)';
    } else {
      span.className = 'status-badge status-badge-success';
      span.textContent = 'Submitted';
    }
    return span;
  }

  function getSelectedResultsQuizObj() {
    const selectedQuizId = resultsQuizFilter ? Number.parseInt(resultsQuizFilter.value, 10) : NaN;
    if (!Number.isInteger(selectedQuizId) || selectedQuizId < 1) return null;
    return (
      cachedAdminQuizzes.find((q) => Number(q.id) === selectedQuizId) || {
        id: selectedQuizId,
        title: `Quiz #${selectedQuizId}`,
      }
    );
  }

  function getSelectedResultSelectionSummary(selectedQuiz) {
    const matchingRows = cachedAdminResults.filter((item) => {
      const key = makeResultSelectionKey(item.quiz_id, item.student_id);
      if (!key || !selectedResultKeys.has(key)) return false;
      if (selectedQuiz && Number(item.quiz_id) !== Number(selectedQuiz.id)) return false;
      return true;
    });

    const selectedQuizIds = new Set(matchingRows.map((r) => Number(r.quiz_id)));
    const studentIdsByQuiz = new Map();
    matchingRows.forEach((r) => {
      const qId = Number(r.quiz_id);
      const sId = Number(r.student_id);
      if (!studentIdsByQuiz.has(qId)) {
        studentIdsByQuiz.set(qId, new Set());
      }
      studentIdsByQuiz.get(qId).add(sId);
    });

    let targetQuizForSelected = selectedQuiz;
    if (!targetQuizForSelected && selectedQuizIds.size === 1) {
      const inferredQuizId = Array.from(selectedQuizIds)[0];
      targetQuizForSelected =
        cachedAdminQuizzes.find((q) => Number(q.id) === inferredQuizId) || {
          id: inferredQuizId,
          title:
            (matchingRows[0] && matchingRows[0].quiz_title) || `Quiz #${inferredQuizId}`,
        };
    }

    const selectedStudentIdsForTarget = targetQuizForSelected
      ? Array.from(studentIdsByQuiz.get(Number(targetQuizForSelected.id)) || [])
      : [];

    return {
      matchingRows,
      selectedQuizIds,
      targetQuizForSelected,
      selectedStudentIdsForTarget,
      selectedDistinctKeysCount: new Set(
        matchingRows.map((r) => makeResultSelectionKey(r.quiz_id, r.student_id))
      ).size,
    };
  }

  function updateResultsBulkControls() {
    const selectedQuiz = getSelectedResultsQuizObj();
    const hasSpecificQuiz = Boolean(selectedQuiz);
    const visibleKeys = [
      ...new Set(
        cachedAdminResults
          .map((item) => makeResultSelectionKey(item.quiz_id, item.student_id))
          .filter(Boolean)
      ),
    ];
    const selectedVisibleCount = visibleKeys.filter((key) =>
      selectedResultKeys.has(key)
    ).length;

    const selectionSummary = getSelectedResultSelectionSummary(selectedQuiz);
    const selectedCount = selectionSummary.selectedDistinctKeysCount;

    if (selectedResultsCountLabel) {
      selectedResultsCountLabel.textContent = `${selectedCount} ${
        selectedCount === 1 ? 'student' : 'students'
      } selected`;
    }
    if (selectAllResultsCheckbox) {
      selectAllResultsCheckbox.disabled = visibleKeys.length === 0 || isDeletingResults;
      selectAllResultsCheckbox.checked =
        visibleKeys.length > 0 && selectedVisibleCount === visibleKeys.length;
      selectAllResultsCheckbox.indeterminate =
        selectedVisibleCount > 0 && selectedVisibleCount < visibleKeys.length;
    }

    const quizHasAttempts = selectedQuiz
      ? Number(selectedQuiz.attempt_count || 0) > 0 ||
        cachedAdminResults.some((r) => Number(r.quiz_id) === Number(selectedQuiz.id))
      : false;

    const canDelete =
      !isDeletingResults &&
      Boolean(selectionSummary.targetQuizForSelected) &&
      selectionSummary.selectedStudentIdsForTarget.length > 0 &&
      (hasSpecificQuiz || selectionSummary.selectedQuizIds.size === 1);

    if (resultsDeleteScopeHint) {
      if (hasSpecificQuiz) {
        resultsDeleteScopeHint.textContent = quizHasAttempts
          ? `Target quiz: "${selectedQuiz.title}"`
          : `Target quiz: "${selectedQuiz.title}" (no results to delete)`;
      } else if (selectionSummary.selectedQuizIds.size > 1) {
        resultsDeleteScopeHint.textContent =
          'Selected rows span multiple quizzes. Select a specific quiz above, or select students from one quiz only.';
      } else if (selectionSummary.targetQuizForSelected) {
        resultsDeleteScopeHint.textContent = `Target quiz: "${selectionSummary.targetQuizForSelected.title}"`;
      } else {
        resultsDeleteScopeHint.textContent =
          'Select student rows or use Select All in the table header to delete results.';
      }
    }
    if (deleteResultsBtn) {
      deleteResultsBtn.disabled = !canDelete;
    }
  }

  function openDeleteResultsConfirmation() {
    clearBoxAlert(resultsAlert);
    const selectedQuiz = getSelectedResultsQuizObj();
    const selectionSummary = getSelectedResultSelectionSummary(selectedQuiz);

    if (!selectedQuiz && selectionSummary.selectedQuizIds.size > 1) {
      setBoxAlert(
        resultsAlert,
        'error',
        'Selected students belong to multiple quizzes. Please select a specific quiz in the filter above first.'
      );
      return;
    }

    const targetQuiz = selectionSummary.targetQuizForSelected || selectedQuiz;
    const selectedIds = selectionSummary.selectedStudentIdsForTarget;
    if (!targetQuiz || selectedIds.length === 0) {
      setBoxAlert(
        resultsAlert,
        'error',
        'Select at least one student with results for the target quiz first.'
      );
      return;
    }

    const selectedSet = new Set(selectedIds);
    const matchingRows = cachedAdminResults.filter(
      (r) => Number(r.quiz_id) === Number(targetQuiz.id) && selectedSet.has(Number(r.student_id))
    );
    const matchedStudentIds = new Set(matchingRows.map((r) => Number(r.student_id)));
    if (matchingRows.length === 0 || matchedStudentIds.size !== selectedIds.length) {
      setBoxAlert(
        resultsAlert,
        'error',
        `All selected students must have results or attempts belonging to "${targetQuiz.title}".`
      );
      return;
    }

    pendingResultsDeleteAction = {
      quizId: targetQuiz.id,
      quizTitle: targetQuiz.title,
      studentIds: selectedIds,
    };
    if (deleteResultsConfirmText) {
      const studentLabel = selectedIds.length === 1 ? 'student' : 'students';
      deleteResultsConfirmText.textContent = `Delete results for ${selectedIds.length} ${studentLabel} (${matchingRows.length} attempt/result record(s)) in "${targetQuiz.title}"?`;
    }
    if (deleteResultsImpactWarning) {
      deleteResultsImpactWarning.textContent =
        'Only records belonging to the selected student(s) in this quiz will be deleted. Unselected students, other quizzes, Question Bank, and student accounts remain untouched.';
    }
    if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = false;
  }

  function renderAdminResultsRows(results) {
    if (!adminResultsTableBody) return;
    adminResultsTableBody.replaceChildren();

    if (!Array.isArray(results) || results.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 15;
      td.className = 'table-empty';
      td.textContent = 'No attempts match the selected quiz or filter criteria.';
      tr.appendChild(td);
      adminResultsTableBody.appendChild(tr);
      updateResultsBulkControls();
      return;
    }

    const fragment = document.createDocumentFragment();
    results.forEach((item) => {
      const tr = document.createElement('tr');
      const isInProgress = item.attempt_status === 'in_progress';
      const sid = Number(item.student_id);
      const qid = Number(item.quiz_id);
      const selKey = makeResultSelectionKey(qid, sid);

      const tdSelect = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(selKey) && selectedResultKeys.has(selKey);
      cb.setAttribute(
        'aria-label',
        `Select ${item.student_name || 'student'} results for ${item.quiz_title || 'quiz'}`
      );
      cb.addEventListener('change', () => {
        if (selKey) {
          if (cb.checked) {
            selectedResultKeys.add(selKey);
          } else {
            selectedResultKeys.delete(selKey);
          }
        }
        // Keep duplicate attempts by same student within the same quiz visually synchronized
        loadAdminResultsCheckSync(qid, sid, cb.checked);
        updateResultsBulkControls();
      });
      cb.setAttribute('data-student-id', String(sid));
      cb.setAttribute('data-quiz-id', String(qid));
      tdSelect.appendChild(cb);

      const tdStudent = document.createElement('td');
      tdStudent.textContent = item.student_name || '-';

      const tdRoll = document.createElement('td');
      tdRoll.textContent = item.student_roll_number || '-';

      const tdEmail = document.createElement('td');
      tdEmail.textContent = item.student_email || '-';

      const tdAttemptStatus = document.createElement('td');
      tdAttemptStatus.appendChild(formatAdminAttemptStatusBadge(item.attempt_status));

      const tdTotalQs = document.createElement('td');
      tdTotalQs.textContent = String(item.total_questions ?? '-');

      const tdCorrect = document.createElement('td');
      tdCorrect.textContent = isInProgress ? '-' : String(item.correct_count ?? 0);

      const tdWrong = document.createElement('td');
      tdWrong.textContent = isInProgress ? '-' : String(item.wrong_count ?? 0);

      const tdUnanswered = document.createElement('td');
      tdUnanswered.textContent = isInProgress ? '-' : String(item.unanswered_count ?? 0);

      const tdScore = document.createElement('td');
      tdScore.textContent = isInProgress
        ? `- / ${item.total_marks ?? 0}`
        : `${item.marks_obtained ?? 0} / ${item.total_marks ?? 0}`;

      const tdPct = document.createElement('td');
      tdPct.textContent = isInProgress ? '-' : `${item.percentage ?? 0}%`;

      const tdViolations = document.createElement('td');
      tdViolations.textContent =
        item.violation_count > 0 && item.violation_types
          ? `${item.violation_count} (${item.violation_types})`
          : String(item.violation_count || 0);

      const tdSubmittedAt = document.createElement('td');
      tdSubmittedAt.textContent = isInProgress ? '-' : formatResultDateTime(item.submitted_at);

      const tdRel = document.createElement('td');
      const relBadge = document.createElement('span');
      relBadge.className = `status-badge ${
        item.results_released ? 'status-badge-success' : 'status-badge-warning'
      }`;
      relBadge.textContent = item.results_released ? 'Released' : 'Hidden';
      tdRel.appendChild(relBadge);

      const tdAct = document.createElement('td');
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn btn-outline btn-sm';
      viewBtn.textContent = isInProgress ? 'In Progress' : 'View Details';
      viewBtn.disabled = isInProgress;
      if (!isInProgress) {
        viewBtn.addEventListener('click', () => showAdminResultDetails(item.attempt_id));
      }
      tdAct.appendChild(viewBtn);

      tr.append(
        tdSelect,
        tdStudent,
        tdRoll,
        tdEmail,
        tdAttemptStatus,
        tdTotalQs,
        tdCorrect,
        tdWrong,
        tdUnanswered,
        tdScore,
        tdPct,
        tdViolations,
        tdSubmittedAt,
        tdRel,
        tdAct
      );
      fragment.appendChild(tr);
    });
    adminResultsTableBody.appendChild(fragment);
    updateResultsBulkControls();
  }

  async function loadAdminResults({ preserveAlert = false } = {}) {
    if (!adminResultsTableBody) return;
    const requestSeq = ++resultsFetchSequence;
    if (!preserveAlert) {
      clearBoxAlert(resultsAlert);
    }

    const scopedQuizId =
      activeResultsQuizId ||
      (resultsQuizFilter && resultsQuizFilter.value
        ? Number.parseInt(resultsQuizFilter.value, 10)
        : null);
    if (!Number.isInteger(scopedQuizId) || scopedQuizId < 1) {
      cachedAdminResults = [];
      renderAdminResultsRows([]);
      if (adminResultsLoading) adminResultsLoading.hidden = true;
      return;
    }

    if (adminResultsLoading) adminResultsLoading.hidden = false;

    const queryParams = new URLSearchParams();
    queryParams.set('quizId', String(scopedQuizId));
    if (resultsStatusFilter && resultsStatusFilter.value) {
      queryParams.set('status', resultsStatusFilter.value);
    }
    if (resultsSearchInput && resultsSearchInput.value.trim()) {
      queryParams.set('search', resultsSearchInput.value.trim());
    }
    const qs = queryParams.toString();
    const url = `/api/admin/results?${qs}`;

    try {
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (requestSeq !== resultsFetchSequence) {
        return;
      }
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (requestSeq !== resultsFetchSequence) {
        return;
      }
      if (!response.ok) {
        setBoxAlert(resultsAlert, 'error', data.message || 'Unable to load examination results.');
        return;
      }

      if (data.overview) {
        renderResultsOverview(data.overview);
      }

      const results = (data.results || []).filter(
        (r) => Number(r.quiz_id) === Number(scopedQuizId)
      );
      cachedAdminResults = results;
      const visibleKeySet = new Set(
        results
          .map((r) => makeResultSelectionKey(r.quiz_id, r.student_id))
          .filter(Boolean)
      );
      Array.from(selectedResultKeys).forEach((key) => {
        if (!visibleKeySet.has(key)) {
          selectedResultKeys.delete(key);
        }
      });

      renderAdminResultsRows(results);
    } catch {
      if (requestSeq === resultsFetchSequence) {
        setBoxAlert(resultsAlert, 'error', 'Network error while loading results.');
      }
    } finally {
      if (adminResultsLoading && requestSeq === resultsFetchSequence) {
        adminResultsLoading.hidden = true;
      }
    }
  }

  function loadAdminResultsCheckSync(quizId, studentId, checked) {
    if (!adminResultsTableBody) return;
    adminResultsTableBody
      .querySelectorAll(
        `input[type="checkbox"][data-quiz-id="${quizId}"][data-student-id="${studentId}"]`
      )
      .forEach((box) => {
        box.checked = checked;
      });
  }

  async function showAdminResultDetails(attemptId) {
    clearBoxAlert(resultsAlert);
    const response = await fetch(`/api/admin/results/${attemptId}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      redirectToLogin();
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.result) {
      setBoxAlert(resultsAlert, 'error', data.message || 'Unable to load evaluation details.');
      return;
    }

    const res = data.result;
    if (adminResultDetailTitle) {
      adminResultDetailTitle.textContent = `${res.quiz_title} — ${res.student_name} (${res.student_roll_number})`;
    }
    if (adminResultDetailMeta) {
      adminResultDetailMeta.textContent = `Attempt #${res.attempt_id} · Email: ${res.student_email || '-'} · Score: ${res.marks_obtained}/${res.total_marks} (${res.percentage}%) · Correct: ${res.correct_count}, Wrong: ${res.wrong_count}, Unanswered: ${res.unanswered_count} · Status: ${res.attempt_status} · Violations: ${res.violation_count || 0}`;
    }

    if (adminResultCancelledBanner) {
      if (res.attempt_status === 'cancelled') {
        adminResultCancelledBanner.textContent = `Attempt Cancelled (0 Marks Awarded): ${
          res.cancellation_reason || 'Cancelled due to repeated exam violations.'
        } Previously saved answers remain preserved below for audit.`;
        adminResultCancelledBanner.hidden = false;
      } else {
        adminResultCancelledBanner.hidden = true;
      }
    }

    if (adminResultDetailViolations) {
      const violationList = Array.isArray(data.violations) ? data.violations : [];
      adminResultDetailViolations.replaceChildren();
      if (violationList.length > 0) {
        violationList.forEach((v, idx) => {
          const vCard = document.createElement('div');
          vCard.className = 'result-review-card';
          const vHeader = document.createElement('div');
          vHeader.className = 'result-review-header';
          const vTitle = document.createElement('strong');
          vTitle.textContent = `Violation #${idx + 1}: ${v.violation_type}`;
          const vBadge = document.createElement('span');
          vBadge.className = `status-badge ${
            v.severity === 'confirmed' ? 'review-status-wrong' : 'review-status-unanswered'
          }`;
          vBadge.textContent = `${v.severity} · count: ${v.violation_count} · cancelled: ${
            res.attempt_status === 'cancelled' && Number(v.violation_count) >= 2 ? 'Yes' : 'No'
          }`;
          vHeader.append(vTitle, vBadge);

          const vTime = document.createElement('p');
          vTime.className = 'text-muted';
          vTime.textContent = `Date/Time: ${v.occurred_at}${
            v.details ? ` · Details: ${v.details}` : ''
          }${
            res.attempt_status === 'cancelled' && Number(v.violation_count) >= 2 && res.cancellation_reason
              ? ` · Reason: ${res.cancellation_reason}`
              : ''
          }`;
          vCard.append(vHeader, vTime);
          adminResultDetailViolations.appendChild(vCard);
        });
      } else {
        const emptyNote = document.createElement('p');
        emptyNote.className = 'text-muted';
        emptyNote.textContent = 'No violations recorded for this attempt.';
        adminResultDetailViolations.appendChild(emptyNote);
      }
    }

    if (adminResultDetailQuestions) {
      adminResultDetailQuestions.replaceChildren();
      (data.questions || []).forEach((q) => {
        const card = document.createElement('article');
        card.className = 'result-review-card';

        const header = document.createElement('div');
        header.className = 'result-review-header';
        const qTitle = document.createElement('strong');
        qTitle.textContent = `Question ${q.question_number}`;

        const badge = document.createElement('span');
        badge.className = `status-badge review-status-${q.answer_status}`;
        badge.textContent = `${
          q.answer_status === 'correct'
            ? 'Correct'
            : q.answer_status === 'wrong'
              ? 'Wrong'
              : 'Unanswered'
        } (${q.marks_awarded} / ${q.max_marks} marks)`;
        header.append(qTitle, badge);

        const qText = document.createElement('p');
        qText.className = 'exam-question-text';
        qText.textContent = q.question_text;

        const optionsWrap = document.createElement('div');
        optionsWrap.className = 'admin-review-options';
        (q.options || []).forEach((opt) => {
          const optBox = document.createElement('div');
          const isCorrectOpt = opt.option_id === q.correct_option_id;
          const isSelectedOpt = opt.option_id === q.selected_option_id;
          optBox.className = [
            'admin-review-option',
            isCorrectOpt ? 'is-correct-option' : '',
            isSelectedOpt && !isCorrectOpt ? 'is-wrong-selected' : '',
            isSelectedOpt && isCorrectOpt ? 'is-selected-correct' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const tags = [];
          if (isCorrectOpt) tags.push('Correct');
          if (isSelectedOpt) tags.push('Selected');
          const tagText = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
          optBox.textContent = `${opt.display_label} (${opt.option_id}). ${opt.text}${tagText}`;
          optionsWrap.appendChild(optBox);
        });

        const meta = document.createElement('div');
        meta.className = 'result-review-meta';
        const pSel = document.createElement('p');
        pSel.textContent = `Student Selected: ${
          q.selected_option_id
            ? `${q.selected_option_id} — ${q.selected_option_text || ''}`
            : 'Unanswered'
        }`;
        const pCor = document.createElement('p');
        pCor.textContent = `Correct Answer: ${q.correct_option_id} — ${q.correct_option_text || ''}`;
        meta.append(pSel, pCor);

        card.append(header, qText, optionsWrap, meta);
        adminResultDetailQuestions.appendChild(card);
      });
    }

    if (adminResultDetailPanel) adminResultDetailPanel.hidden = false;
  }

  if (backToQuizzesBtn) {
    backToQuizzesBtn.addEventListener('click', async () => {
      clearBoxAlert(resultsAlert);
      setResultsSubView(null);
      await Promise.all([loadAdminQuizzes(), loadResultsOverviewOnly()]);
    });
  }

  if (refreshQuizDirectoryBtn) {
    refreshQuizDirectoryBtn.addEventListener('click', async () => {
      clearBoxAlert(resultsAlert);
      await Promise.all([loadAdminQuizzes(), loadResultsOverviewOnly()]);
    });
  }

  if (selectedQuizReleaseBtn) {
    selectedQuizReleaseBtn.addEventListener('click', async () => {
      if (!activeResultsQuizId) return;
      const quizObj = cachedAdminQuizzes.find(
        (q) => Number(q.id) === Number(activeResultsQuizId)
      );
      if (!quizObj) return;
      const nextReleased = !Boolean(quizObj.results_released);
      await toggleQuizResultsRelease(quizObj.id, nextReleased);
    });
  }

  if (resultsQuizFilter) {
    resultsQuizFilter.addEventListener('change', async () => {
      const nextId = Number.parseInt(resultsQuizFilter.value, 10);
      if (!Number.isInteger(nextId) || nextId < 1) {
        setResultsSubView(null);
        await Promise.all([loadAdminQuizzes(), loadResultsOverviewOnly()]);
        return;
      }
      await openQuizResultsView(nextId);
    });
  }

  if (selectAllResultsCheckbox) {
    selectAllResultsCheckbox.addEventListener('change', () => {
      const shouldCheck = selectAllResultsCheckbox.checked;
      cachedAdminResults.forEach((item) => {
        const qid = Number(item.quiz_id);
        const sid = Number(item.student_id);
        const key = makeResultSelectionKey(qid, sid);
        if (key) {
          if (shouldCheck) {
            selectedResultKeys.add(key);
          } else {
            selectedResultKeys.delete(key);
          }
          loadAdminResultsCheckSync(qid, sid, shouldCheck);
        }
      });
      updateResultsBulkControls();
    });
  }

  if (deleteResultsBtn) {
    deleteResultsBtn.addEventListener('click', () => openDeleteResultsConfirmation());
  }

  if (cancelDeleteResultsBtn) {
    cancelDeleteResultsBtn.addEventListener('click', () => {
      if (isDeletingResults) return;
      pendingResultsDeleteAction = null;
      if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
    });
  }

  if (confirmDeleteResultsBtn) {
    confirmDeleteResultsBtn.addEventListener('click', async () => {
      if (!pendingResultsDeleteAction || isDeletingResults) return;
      clearBoxAlert(resultsAlert);
      isDeletingResults = true;
      confirmDeleteResultsBtn.disabled = true;
      confirmDeleteResultsBtn.textContent = 'Deleting...';
      if (cancelDeleteResultsBtn) cancelDeleteResultsBtn.disabled = true;
      updateResultsBulkControls();

      try {
        const action = pendingResultsDeleteAction;
        const response = await fetch(`/api/admin/results/quiz/${action.quizId}/selected`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ student_ids: action.studentIds }),
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBoxAlert(resultsAlert, 'error', data.message || 'Unable to delete results.');
          return;
        }

        selectedResultKeys.clear();
        pendingResultsDeleteAction = null;
        if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
        if (adminResultDetailPanel) adminResultDetailPanel.hidden = true;
        if (selectAllResultsCheckbox) {
          selectAllResultsCheckbox.checked = false;
          selectAllResultsCheckbox.indeterminate = false;
        }

        // Immediately update results table, quiz release counts, and overview cards, then refresh from server
        const deletedStudentSet = new Set((action.studentIds || []).map(Number));
        cachedAdminResults = cachedAdminResults.filter(
          (r) =>
            !(
              Number(r.quiz_id) === Number(action.quizId) &&
              deletedStudentSet.has(Number(r.student_id))
            )
        );
        const remainingForQuiz = cachedAdminResults.filter(
          (r) => Number(r.quiz_id) === Number(action.quizId)
        );
        const deletedAttemptsNum = Number(data.deleted_attempts || 0);
        const deletedResultsNum = Number(data.deleted_results || 0);
        const deletedStudentsNum = Number(data.deleted_students || 0);
        const hasTableSubFilter = Boolean(
          (resultsStatusFilter && resultsStatusFilter.value) ||
            (resultsSearchInput && resultsSearchInput.value.trim())
        );
        cachedAdminQuizzes = cachedAdminQuizzes.map((q) => {
          if (Number(q.id) !== Number(action.quizId)) return q;
          const nextAttempts = Math.max(0, Number(q.attempt_count || 0) - deletedAttemptsNum);
          const nextEvaluated = Math.max(0, Number(q.evaluated_count || 0) - deletedResultsNum);
          const nextStudents = Math.max(
            0,
            Number(q.attempted_students_count || 0) - deletedStudentsNum
          );
          return {
            ...q,
            attempt_count: nextAttempts,
            evaluated_count: nextEvaluated,
            attempted_students_count: nextStudents,
            results_released: nextEvaluated === 0 ? 0 : q.results_released,
            submitted_count: hasTableSubFilter
              ? q.submitted_count
              : Math.max(
                  0,
                  remainingForQuiz.filter(
                    (r) =>
                      r.attempt_status === 'submitted' || r.attempt_status === 'auto_submitted'
                  ).length
                ),
            cancelled_count: hasTableSubFilter
              ? q.cancelled_count
              : Math.max(
                  0,
                  remainingForQuiz.filter((r) => r.attempt_status === 'cancelled').length
                ),
          };
        });

        if (data.overview) {
          renderResultsOverview(data.overview);
        }
        renderQuizReleaseControls(cachedAdminQuizzes);
        renderAdminResultsRows(cachedAdminResults);
        dashboardOverviewDirty = true;

        const successMessage = data.message || 'Results deleted successfully.';
        setBoxAlert(resultsAlert, 'success', successMessage);

        await loadAdminResults({ preserveAlert: true });
        if (hasTableSubFilter) {
          loadAdminQuizzes().catch(() => {});
        }
      } catch {
        setBoxAlert(resultsAlert, 'error', 'Network error while deleting results.');
      } finally {
        isDeletingResults = false;
        confirmDeleteResultsBtn.disabled = false;
        confirmDeleteResultsBtn.textContent = 'Confirm Delete Results';
        if (cancelDeleteResultsBtn) cancelDeleteResultsBtn.disabled = false;
        updateResultsBulkControls();
      }
    });
  }

  if (resultsStatusFilter) {
    resultsStatusFilter.addEventListener('change', loadAdminResults);
  }

  if (resultsSearchBtn) {
    resultsSearchBtn.addEventListener('click', loadAdminResults);
  }

  if (resultsSearchInput) {
    resultsSearchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        loadAdminResults();
      }
    });
  }

  if (clearResultsFilterBtn) {
    clearResultsFilterBtn.addEventListener('click', async () => {
      if (resultsStatusFilter) resultsStatusFilter.value = '';
      if (resultsSearchInput) resultsSearchInput.value = '';
      selectedResultKeys.clear();
      pendingResultsDeleteAction = null;
      if (deleteResultsConfirmBox) deleteResultsConfirmBox.hidden = true;
      if (adminResultDetailPanel) adminResultDetailPanel.hidden = true;
      if (selectAllResultsCheckbox) {
        selectAllResultsCheckbox.checked = false;
        selectAllResultsCheckbox.indeterminate = false;
      }
      if (activeResultsQuizId) {
        await Promise.all([loadAdminQuizzes(), loadAdminResults()]);
      } else {
        await Promise.all([loadAdminQuizzes(), loadResultsOverviewOnly()]);
      }
    });
  }

  if (refreshResultsBtn) {
    refreshResultsBtn.addEventListener('click', async () => {
      await loadAdminQuizzes();
      if (activeResultsQuizId) {
        await loadAdminResults();
      } else {
        await loadResultsOverviewOnly();
      }
    });
  }

  if (exportResultsCsvBtn) {
    exportResultsCsvBtn.addEventListener('click', () => {
      const queryParams = new URLSearchParams();
      const exportQuizId = activeResultsQuizId
        ? String(activeResultsQuizId)
        : resultsQuizFilter
        ? resultsQuizFilter.value
        : '';
      if (exportQuizId) {
        queryParams.set('quizId', exportQuizId);
      }
      if (resultsStatusFilter && resultsStatusFilter.value) {
        queryParams.set('status', resultsStatusFilter.value);
      }
      if (resultsSearchInput && resultsSearchInput.value.trim()) {
        queryParams.set('search', resultsSearchInput.value.trim());
      }
      const qs = queryParams.toString();
      window.location.href = qs ? `/api/admin/results/export?${qs}` : '/api/admin/results/export';
    });
  }

  if (closeAdminResultDetailBtn && adminResultDetailPanel) {
    closeAdminResultDetailBtn.addEventListener('click', () => {
      adminResultDetailPanel.hidden = true;
    });
  }
});
