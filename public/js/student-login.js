// HITS Secure Quiz Portal - Student Login Logic

document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('studentLoginForm');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const togglePasswordBtn = document.getElementById('togglePassword');
  const loginButton = document.getElementById('loginButton');
  const errorBox = document.getElementById('studentLoginError');
  const passwordChangePrompt = document.getElementById('passwordChangePrompt');

  function showError(message) {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    if (!errorBox) return;
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  function setLoading(isLoading) {
    if (!loginButton) return;
    loginButton.disabled = isLoading;
    loginButton.textContent = isLoading ? 'Logging in...' : 'Login';
  }

  // Redirect if student session is already active
  try {
    const meResponse = await fetch('/api/student/me', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (meResponse.ok) {
      const meData = await meResponse.json();
      if (meData.student && meData.student.must_change_password) {
        if (passwordChangePrompt) passwordChangePrompt.hidden = false;
        window.location.replace('/student-change-password.html');
        return;
      }
      window.location.replace('/student-dashboard.html');
      return;
    }
  } catch {
    // Allow user to proceed to login form
  }

  if (togglePasswordBtn && passwordInput) {
    togglePasswordBtn.addEventListener('click', () => {
      const isPassword = passwordInput.type === 'password';
      passwordInput.type = isPassword ? 'text' : 'password';
      togglePasswordBtn.textContent = isPassword ? 'Hide' : 'Show';
      togglePasswordBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
      togglePasswordBtn.setAttribute('aria-pressed', String(isPassword));
    });
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearError();

      const email = emailInput ? emailInput.value.trim() : '';
      const password = passwordInput ? passwordInput.value : '';

      if (!email || !password) {
        showError('Please enter both your college email and password.');
        if (!email && emailInput) {
          emailInput.focus();
        } else if (passwordInput) {
          passwordInput.focus();
        }
        return;
      }

      setLoading(true);
      try {
        const response = await fetch('/api/student/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify({ email, password }),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          showError(data.message || 'Unable to sign in. Please check your credentials.');
          setLoading(false);
          return;
        }

        if (data.student && data.student.must_change_password) {
          if (passwordChangePrompt) passwordChangePrompt.hidden = false;
          window.location.assign('/student-change-password.html');
          return;
        }

        window.location.assign('/student-dashboard.html');
      } catch {
        showError('Unable to reach the server. Please try again.');
        setLoading(false);
      }
    });
  }
});
