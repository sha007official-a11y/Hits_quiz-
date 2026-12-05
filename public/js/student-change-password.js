// HITS Secure Quiz Portal - Student First-Login Password Change Logic

document.addEventListener('DOMContentLoaded', async () => {
  const studentIdentity = document.getElementById('studentIdentity');
  const form = document.getElementById('changePasswordForm');
  const newPasswordInput = document.getElementById('newPassword');
  const confirmPasswordInput = document.getElementById('confirmPassword');
  const toggleNewBtn = document.getElementById('toggleNewPassword');
  const toggleConfirmBtn = document.getElementById('toggleConfirmPassword');
  const savePasswordBtn = document.getElementById('savePasswordBtn');
  const alertBox = document.getElementById('changePasswordAlert');
  const headerLogoutBtn = document.getElementById('headerLogoutBtn');

  function showAlert(type, message) {
    if (!alertBox) return;
    alertBox.className = `form-alert ${
      type === 'success' ? 'form-alert-success' : 'form-alert-error'
    }`;
    alertBox.textContent = message;
    alertBox.hidden = false;
  }

  function clearAlert() {
    if (!alertBox) return;
    alertBox.textContent = '';
    alertBox.hidden = true;
  }

  function wireToggle(button, input, showLabel, hideLabel) {
    if (!button || !input) return;
    button.addEventListener('click', () => {
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      button.textContent = isPassword ? 'Hide' : 'Show';
      button.setAttribute('aria-label', isPassword ? hideLabel : showLabel);
      button.setAttribute('aria-pressed', String(isPassword));
    });
  }

  wireToggle(toggleNewBtn, newPasswordInput, 'Show new password', 'Hide new password');
  wireToggle(
    toggleConfirmBtn,
    confirmPasswordInput,
    'Show confirm password',
    'Hide confirm password'
  );

  // Require valid student session
  try {
    const meResponse = await fetch('/api/student/me', {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (!meResponse.ok) {
      window.location.replace('/student-login.html');
      return;
    }

    const data = await meResponse.json();
    if (studentIdentity && data.student) {
      studentIdentity.textContent = data.student.must_change_password
        ? `First-login password change required for ${data.student.name} (${data.student.roll_number}).`
        : `Update password for ${data.student.name} (${data.student.roll_number}).`;
    }
  } catch {
    window.location.replace('/student-login.html');
    return;
  }

  if (headerLogoutBtn) {
    headerLogoutBtn.addEventListener('click', async () => {
      headerLogoutBtn.disabled = true;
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

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlert();

      const newPassword = newPasswordInput ? newPasswordInput.value : '';
      const confirmPassword = confirmPasswordInput ? confirmPasswordInput.value : '';

      if (!newPassword || newPassword.length < 8) {
        showAlert('error', 'New password must be at least 8 characters long.');
        if (newPasswordInput) newPasswordInput.focus();
        return;
      }

      if (newPassword !== confirmPassword) {
        showAlert('error', 'New password and confirmation do not match.');
        if (confirmPasswordInput) confirmPasswordInput.focus();
        return;
      }

      if (savePasswordBtn) {
        savePasswordBtn.disabled = true;
        savePasswordBtn.textContent = 'Saving Password...';
      }

      try {
        const response = await fetch('/api/student/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify({ newPassword, confirmPassword }),
        });

        if (response.status === 401) {
          window.location.replace('/student-login.html');
          return;
        }

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          showAlert('error', data.message || 'Unable to update password.');
          if (savePasswordBtn) {
            savePasswordBtn.disabled = false;
            savePasswordBtn.textContent = 'Save New Password';
          }
          return;
        }

        showAlert('success', 'Password updated successfully. Redirecting to Student Dashboard...');
        window.location.assign('/student-dashboard.html');
      } catch {
        showAlert('error', 'Unable to reach the server. Please try again.');
        if (savePasswordBtn) {
          savePasswordBtn.disabled = false;
          savePasswordBtn.textContent = 'Save New Password';
        }
      }
    });
  }
});
