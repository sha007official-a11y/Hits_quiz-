// HITS Secure Quiz Portal - Phase 1.1 Frontend Navigation

document.addEventListener('DOMContentLoaded', () => {
  const navToggle = document.getElementById('navToggle');
  const primaryNav = document.getElementById('primaryNav');
  const portalNotice = document.getElementById('portalNotice');
  const portalNoticeText = document.getElementById('portalNoticeText');
  const dismissNotice = document.getElementById('dismissNotice');
  const portalTriggers = document.querySelectorAll('[data-portal]');
  const navLinks = document.querySelectorAll('.nav-link');

  if (navToggle && primaryNav) {
    navToggle.addEventListener('click', () => {
      const isOpen = primaryNav.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  navLinks.forEach((link) => {
    link.addEventListener('click', () => {
      if (primaryNav && primaryNav.classList.contains('is-open')) {
        primaryNav.classList.remove('is-open');
        if (navToggle) {
          navToggle.setAttribute('aria-expanded', 'false');
        }
      }
    });
  });

  portalTriggers.forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const portalType = trigger.getAttribute('data-portal');
      if (!portalNotice || !portalNoticeText) {
        return;
      }

      const label = portalType === 'admin' ? 'Admin Login' : 'Student Login';
      portalNoticeText.textContent =
        `${label} navigation is ready. Authentication will be implemented in the next phase.`;
      portalNotice.hidden = false;
    });
  });

  if (dismissNotice && portalNotice) {
    dismissNotice.addEventListener('click', () => {
      portalNotice.hidden = true;
    });
  }
});
