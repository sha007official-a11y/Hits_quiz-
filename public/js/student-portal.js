// HITS Secure Quiz Portal - Student Portal Placeholder Logic

document.addEventListener('DOMContentLoaded', async () => {
  const subtitle = document.getElementById('studentPortalSubtitle');
  const nameEl = document.getElementById('studentName');
  const rollEl = document.getElementById('studentRoll');
  const emailEl = document.getElementById('studentEmail');
  const logoutBtn = document.getElementById('studentLogoutBtn');

  try {
    const response = await fetch('/api/student/portal-status', {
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
      window.location.replace('/student-login.html');
      return;
    }

    const data = await response.json();
    if (data.student) {
      if (subtitle) subtitle.textContent = `Signed in as ${data.student.name}`;
      if (nameEl) nameEl.textContent = data.student.name;
      if (rollEl) rollEl.textContent = data.student.roll_number;
      if (emailEl) emailEl.textContent = data.student.email;
    }
  } catch {
    window.location.replace('/student-login.html');
    return;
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
