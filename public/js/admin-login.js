// HITS Secure Quiz Portal - Admin Login Page Logic

document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('adminLoginForm');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const togglePasswordBtn = document.getElementById('togglePassword');
  const loginButton = document.getElementById('loginButton');
  const errorBox = document.getElementById('loginError');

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

  // Redirect to dashboard if already authenticated
  try {
    const meResponse = await fetch('/api/admin/me', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (meResponse.ok) {
      window.location.replace('/admin-dashboard.html');
      return;
    }
  } catch {
    // Allow user to proceed to login form if pre-check fails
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

      const username = usernameInput ? usernameInput.value.trim() : '';
      const password = passwordInput ? passwordInput.value : '';

      if (!username || !password.trim()) {
        showError('Please enter both username and password.');
        if (!username && usernameInput) {
          usernameInput.focus();
        } else if (passwordInput) {
          passwordInput.focus();
        }
        return;
      }

      setLoading(true);
      try {
        const response = await fetch('/api/admin/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify({ username, password }),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          showError(data.message || 'Invalid username or password.');
          setLoading(false);
          return;
        }

        window.location.assign('/admin-dashboard.html');
      } catch {
        showError('Unable to reach the server. Please try again.');
        setLoading(false);
      }
    });
  }
});
