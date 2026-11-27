/* NSUK Academic Result & Certificate Portal
 * Modeled after https://ug.nsuk.edu.ng/ — Strict Student/Staff Privacy & Role Management
 */
(function () {
  'use strict';

  const STAFF_ROLES = ['registrar', 'result_admin', 'academic_secretary'];

  const ROLE_LABELS = {
    student: 'Student',
    registrar: 'University Registrar',
    result_admin: 'Result Admin',
    academic_secretary: 'Academic Secretary',
  };

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    'student-result': 'My Official Academic Result',
    profile: 'Profile & Account Settings',
    issue: 'Issue Academic Results',
    registry: 'Master Result & Certificate Registry',
    verify: 'Verify Academic Result',
    ledger: 'Academic Audit Ledger',
    'staff-settings': 'Staff & Role Management',
  };

  const state = {
    token: localStorage.getItem('nsuk_portal_token') || null,
    user: null,
    loginPortalTab: 'student',
    activeView: 'dashboard',
    pendingVerifyQuery: null,
    blocks: [],
    selectedBlockIndex: 0,
    revokeTargetId: null,
  };

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortHash(hash, lead = 12, tail = 8) {
    if (!hash) return '—';
    const s = String(hash);
    if (s.length <= lead + tail + 3) return s;
    return `${s.slice(0, lead)}...${s.slice(-tail)}`;
  }

  function getInitials(name = '') {
    const parts = String(name)
      .replace(/\(.*?\)/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return 'NS';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function apiFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    const res = await fetch(url, Object.assign({}, options, { headers }));
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await res.json()
      : await res.text();

    if (!res.ok) {
      const msg =
        data && typeof data === 'object' && data.error
          ? data.error
          : `Request failed (${res.status})`;
      throw new Error(msg);
    }
    return data;
  }

  /* ---------------------------------------------------------
   * Theme Management
   * --------------------------------------------------------- */
  function initTheme() {
    const saved = localStorage.getItem('nsuk_portal_theme') || 'light';
    applyTheme(saved);
    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(current === 'light' ? 'dark' : 'light');
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('nsuk_portal_theme', theme);
    document
      .getElementById('themeIconMoon')
      .classList.toggle('hidden', theme === 'dark');
    document
      .getElementById('themeIconSun')
      .classList.toggle('hidden', theme !== 'dark');
  }

  /* ---------------------------------------------------------
   * Screen Switching & Strict Auth Guard
   * --------------------------------------------------------- */
  function showLoginScreen() {
    document.getElementById('nsukLoginScreen').classList.remove('hidden');
    document.getElementById('nsukPortalShell').classList.add('hidden');
    closeMobileSidebar();
  }

  function showPortalShell(initialView = 'dashboard') {
    if (!state.user) {
      showLoginScreen();
      return;
    }
    document.getElementById('nsukLoginScreen').classList.add('hidden');
    document.getElementById('nsukPortalShell').classList.remove('hidden');
    syncSidebarAndProfileUI();
    switchView(initialView);
  }

  function closeMobileSidebar() {
    document.getElementById('nsukSidebar').classList.remove('open');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  }

  async function restoreSession() {
    if (!state.token) return false;
    try {
      const data = await apiFetch('/api/auth/me');
      state.user = data.user;
      return true;
    } catch {
      state.token = null;
      state.user = null;
      localStorage.removeItem('nsuk_portal_token');
      return false;
    }
  }

  function setSession(token, user) {
    state.token = token;
    state.user = user;
    localStorage.setItem('nsuk_portal_token', token);
    syncSidebarAndProfileUI();
  }

  function clearSession() {
    state.token = null;
    state.user = null;
    localStorage.removeItem('nsuk_portal_token');
    showLoginScreen();
    showToast('Signed out of NSUK Portal.', 'info');
  }

  function syncSidebarAndProfileUI() {
    if (!state.user) return;
    const role = state.user.role;
    const isStudent = role === 'student';
    const isStaff = STAFF_ROLES.includes(role);

    document.getElementById('navGroupStudent').classList.toggle('hidden', !isStudent);
    document.getElementById('navGroupStaff').classList.toggle('hidden', !isStaff);

    if (isStaff) {
      document
        .getElementById('navLinkIssue')
        .classList.toggle('hidden', !['registrar', 'result_admin'].includes(role));
      document
        .getElementById('navLinkLedger')
        .classList.toggle('hidden', !['registrar', 'academic_secretary'].includes(role));
      document
        .getElementById('navLinkStaffSettings')
        .classList.toggle('hidden', role !== 'registrar');
    }

    document.getElementById('sidebarPortalLabel').textContent = isStudent
      ? 'Student Portal'
      : 'Staff & Registry Portal';
    document.getElementById('topbarRoleBadge').textContent =
      ROLE_LABELS[role] || 'Portal User';

    document.getElementById('sidebarUserName').textContent = state.user.fullName;
    document.getElementById('sidebarUserSub').textContent =
      state.user.matricNumber || ROLE_LABELS[role] || state.user.email;

    const avatarImg = document.getElementById('sidebarAvatarImg');
    const initialsEl = document.getElementById('sidebarUserInitials');
    if (state.user.photoDataUrl) {
      avatarImg.src = state.user.photoDataUrl;
      avatarImg.classList.remove('hidden');
      initialsEl.classList.add('hidden');
    } else {
      avatarImg.removeAttribute('src');
      avatarImg.classList.add('hidden');
      initialsEl.textContent = getInitials(state.user.fullName);
      initialsEl.classList.remove('hidden');
    }

    populateProfileSettingsForm();
  }

  /* ---------------------------------------------------------
   * Login Toggle (Student vs Staff / Registrar)
   * --------------------------------------------------------- */
  function selectLoginRoleTab(tab) {
    state.loginPortalTab = tab;
    document.querySelectorAll('.role-toggle-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.loginRole === tab);
    });

    // Always ensure sign-in form is shown when switching role tabs
    document.getElementById('unifiedRegisterForm').classList.add('hidden');
    document.getElementById('unifiedLoginForm').classList.remove('hidden');
    document.getElementById('loginHeadingTitle').textContent = 'Welcome Back';
    document.getElementById('loginHeadingSubtitle').textContent =
      'Please login below to continue';

    const labelEl = document.getElementById('loginIdentifierLabel');
    const inputEl = document.getElementById('loginIdentifierInput');
    const regToggle = document.getElementById('toggleRegisterModeBtn');

    if (tab === 'staff') {
      labelEl.textContent = 'Staff ID / Official Email';
      inputEl.placeholder = 'Enter your Staff ID or official email';
      regToggle.classList.add('hidden');
    } else {
      labelEl.textContent = 'Student ID';
      inputEl.placeholder = 'Enter your Student ID (e.g. FT22ACMP0818)';
      regToggle.classList.remove('hidden');
    }
  }

  /* ---------------------------------------------------------
   * Navigation & Role Access Enforcement
   * --------------------------------------------------------- */
  function switchView(viewName) {
    if (!state.user) {
      showLoginScreen();
      return;
    }

    const role = state.user.role;
    const isStudent = role === 'student';

    // Strict student isolation: students can ONLY view dashboard, student-result, or profile
    if (isStudent && !['dashboard', 'student-result', 'profile'].includes(viewName)) {
      viewName = 'dashboard';
    }
    if (!isStudent && viewName === 'student-result') {
      viewName = 'dashboard';
    }
    if (viewName === 'staff-settings' && role !== 'registrar') {
      showToast('Only the University Registrar can manage staff roles.', 'error');
      return;
    }

    state.activeView = viewName;
    closeMobileSidebar();

    const activeGroup = isStudent
      ? document.getElementById('navGroupStudent')
      : document.getElementById('navGroupStaff');

    document.querySelectorAll('.drawer-link').forEach((btn) => {
      btn.classList.remove('active');
    });
    activeGroup.querySelectorAll('.drawer-link').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });

    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });

    document.getElementById('topbarPageTitle').textContent =
      VIEW_TITLES[viewName] || 'Dashboard';

    if (viewName === 'dashboard') {
      renderDashboard();
    } else if (viewName === 'student-result') {
      renderStudentResultPage();
    } else if (viewName === 'profile') {
      populateProfileSettingsForm();
    } else if (viewName === 'registry') {
      loadRegistryTable();
    } else if (viewName === 'ledger') {
      loadAuditLedger();
    } else if (viewName === 'staff-settings') {
      loadStaffDirectory();
    }
  }

  /* ---------------------------------------------------------
   * Official NSUK Result Sheet HTML Builder (Clean + Photo + QR ONLY)
   * Used for Student Result View, Student Print, and Staff Result Preview
   * --------------------------------------------------------- */
  function buildOfficialResultSheetHtml(cert, overridePhotoUrl = null) {
    const photoUrl = overridePhotoUrl || cert.studentPhotoDataUrl || null;
    const passportInner = photoUrl
      ? `<img src="${photoUrl}" alt="${escapeHtml(cert.studentName)} Passport" />`
      : `<div class="result-passport-empty">STUDENT<br/>PASSPORT<br/>PHOTOGRAPH</div>`;

    const cgpaText =
      cert.cgpa !== null && cert.cgpa !== undefined
        ? ` • CGPA: ${Number(cert.cgpa).toFixed(2)} / 5.00`
        : '';

    const revokedNotice =
      cert.status === 'REVOKED'
        ? `<div class="status-banner revoked mb-12"><div><div class="status-badge-lg">WITHDRAWN BY SENATE</div><div>${escapeHtml(
            cert.revocationReason || 'This academic result has been revoked by the University Senate.'
          )}</div></div></div>`
        : '';

    return `
      ${revokedNotice}
      <div class="official-result-sheet" id="printableResultSheet">
        <div class="result-top-row">
          <div class="result-ref-no">REF NO: ${escapeHtml(cert.certificateId)}</div>
          <div class="result-uni-header">
            <img src="/nsuk-logo.png" alt="NSUK Coat of Arms" class="result-crest-img" />
            <h2 class="result-uni-title">${escapeHtml(cert.institutionName || 'Nasarawa State University, Keffi')}</h2>
            <div class="result-uni-loc">P.M.B. 1022, KEFFI, NASARAWA STATE, NIGERIA</div>
            <div class="result-uni-motto">Motto: “${escapeHtml(cert.institutionMotto || 'Knowledge for Development')}”</div>
          </div>
          <div class="result-passport-box">
            ${passportInner}
          </div>
        </div>

        <div class="result-gold-divider"></div>

        <div class="result-body-center">
          <div class="result-doc-heading">OFFICIAL STATEMENT OF ACADEMIC RESULT &amp; DEGREE CONFERMENT</div>
          <p class="result-prelude">This is to certify that by authority of the University Senate,</p>
          <div class="result-student-name">${escapeHtml(cert.studentName)}</div>
          <div class="result-matric-line">Matriculation Number: ${escapeHtml(cert.matricNumber)}</div>
          <p class="result-prelude">
            having fulfilled all prescribed academic requirements and passed the approved examinations, has been awarded
          </p>
          <div class="result-degree-title">${escapeHtml(cert.degreeType)} (${escapeHtml(cert.programme)})</div>
          <div class="result-honours-badge">Class of Degree: ${escapeHtml(cert.honoursClass)}${cgpaText}</div>
          <div class="result-faculty-line">
            ${escapeHtml(cert.faculty)} &nbsp;•&nbsp; Date of Senate Approval: <strong>${escapeHtml(cert.graduationDate)}</strong>
          </div>
        </div>

        <div class="result-signatures-grid">
          <div class="sig-block">
            <div class="sig-script">Vice-Chancellor</div>
            <div class="sig-role">VICE-CHANCELLOR, NSUK</div>
          </div>

          <div class="senate-seal-circle">
            <span>NSUK SENATE</span>
            <span style="color:#926b16">OFFICIAL SEAL</span>
            <span>KEFFI</span>
          </div>

          <div class="sig-block">
            <div class="sig-script">Registrar</div>
            <div class="sig-role">REGISTRAR &amp; SECRETARY TO SENATE</div>
          </div>

          <div class="result-qr-card">
            ${cert.qrDataUrl ? `<img src="${cert.qrDataUrl}" alt="Verification QR Code" />` : ''}
            <div class="result-qr-caption">SCAN QR CODE</div>
          </div>
        </div>

        <div class="result-bottom-note">
          Issued by the Office of the Registrar, Nasarawa State University, P.M.B. 1022, Keffi, Nasarawa State.
        </div>
      </div>
    `;
  }

  /* ---------------------------------------------------------
   * Dashboard Renderer (Student Personal vs Staff/Registrar Executive)
   * --------------------------------------------------------- */
  async function renderDashboard() {
    const root = document.getElementById('dashboardDynamicRoot');
    root.innerHTML = '<div class="card"><p class="muted-text">Loading your portal dashboard...</p></div>';

    if (state.user.role === 'student') {
      await renderStudentDashboard(root);
    } else {
      await renderStaffDashboard(root);
    }
  }

  async function renderStudentDashboard(root) {
    try {
      const data = await apiFetch('/api/certificates/my');
      const results = data.certificates || [];
      const primary = results[0] || null;
      const u = state.user;

      const avatarHtml = u.photoDataUrl
        ? `<img src="${u.photoDataUrl}" alt="${escapeHtml(u.fullName)}" class="image-nsuk" />`
        : `<div class="image-nsuk-placeholder">${escapeHtml(getInitials(u.fullName))}</div>`;

      root.innerHTML = `
        <div class="nsuk-profile-banner">
          <div class="profile-banner-left">
            ${avatarHtml}
            <div>
              <h2 class="profile-banner-title">${escapeHtml(u.fullName)}</h2>
              <div class="muted-text">${escapeHtml(u.faculty || 'Faculty of Natural and Applied Sciences')} • Department of ${escapeHtml(u.department || (primary ? primary.programme : 'Computer Science'))}</div>
              <div class="profile-meta-chips">
                <span class="pill accent-pill">Student ID: ${escapeHtml(u.matricNumber || 'N/A')}</span>
                <span class="pill">${escapeHtml(u.email)}</span>
                <span class="pill status-pill-active">${
                  primary && primary.status === 'ACTIVE'
                    ? 'Senate Approved'
                    : primary
                    ? escapeHtml(primary.status)
                    : 'Registered Student'
                }</span>
              </div>
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="stuGoResultBtn">
              View &amp; Print My Result
            </button>
            <button type="button" class="btn btn-secondary" id="stuGoProfileBtn">
              ${u.photoDataUrl ? 'Profile & Settings' : 'Upload Passport Picture'}
            </button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Programme</div>
              <div class="stat-card-val" style="font-size:1.12rem">${
                primary
                  ? `${escapeHtml(primary.degreeType)} ${escapeHtml(primary.programme)}`
                  : escapeHtml(u.department || '—')
              }</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Class of Degree</div>
              <div class="stat-card-val" style="font-size:1.08rem">${
                primary ? escapeHtml(primary.honoursClass) : 'Pending Senate Release'
              }</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Cumulative GPA</div>
              <div class="stat-card-val">${
                primary && primary.cgpa !== null
                  ? `${Number(primary.cgpa).toFixed(2)} / 5.00`
                  : '—'
              }</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Academic Standing</div>
              <div class="stat-card-val" style="color:var(--success-text)">${
                primary ? (primary.status === 'ACTIVE' ? 'CLEARED' : 'WITHDRAWN') : 'ACTIVE'
              }</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            </div>
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-header">
            <div>
              <h3>Personal Academic Information</h3>
              <p class="muted-text">Official student bio-data and Senate academic summary for ${escapeHtml(u.fullName)}.</p>
            </div>
            ${
              primary
                ? `<button type="button" class="btn btn-primary btn-sm" id="stuOpenPrintCardBtn">Open Official Result &amp; QR Code →</button>`
                : ''
            }
          </div>

          <div class="details-grid-table">
            <div class="detail-cell">
              <div class="detail-cell-lbl">Full Name</div>
              <div class="detail-cell-val">${escapeHtml(u.fullName)}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Student ID / Matric No</div>
              <div class="detail-cell-val">${escapeHtml(u.matricNumber || '—')}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Faculty</div>
              <div class="detail-cell-val">${escapeHtml((primary && primary.faculty) || u.faculty || '—')}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Department</div>
              <div class="detail-cell-val">${escapeHtml((primary && primary.programme) || u.department || '—')}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Result Reference No</div>
              <div class="detail-cell-val">${primary ? escapeHtml(primary.certificateId) : 'Not Yet Issued'}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Senate Approval Date</div>
              <div class="detail-cell-val">${primary ? escapeHtml(primary.graduationDate) : '—'}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Phone Number</div>
              <div class="detail-cell-val">${escapeHtml(u.phone || 'Not set — update in Profile')}</div>
            </div>
            <div class="detail-cell">
              <div class="detail-cell-lbl">Passport Photograph</div>
              <div class="detail-cell-val">${u.photoDataUrl ? 'Uploaded & Embedded in Result' : 'Not uploaded yet'}</div>
            </div>
          </div>
        </div>
      `;

      document
        .getElementById('stuGoResultBtn')
        .addEventListener('click', () => switchView('student-result'));
      document
        .getElementById('stuGoProfileBtn')
        .addEventListener('click', () => switchView('profile'));
      const openBtn = document.getElementById('stuOpenPrintCardBtn');
      if (openBtn) {
        openBtn.addEventListener('click', () => switchView('student-result'));
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------
   * Student Official Result Page (Clean Result + Photo + QR + Print Only)
   * --------------------------------------------------------- */
  async function renderStudentResultPage() {
    const root = document.getElementById('studentResultViewRoot');
    root.innerHTML = '<div class="card"><p class="muted-text">Loading your official NSUK result...</p></div>';

    try {
      const data = await apiFetch('/api/certificates/my');
      const results = data.certificates || [];

      if (results.length === 0) {
        root.innerHTML = `
          <div class="card">
            <h3>No Senate Result Published Yet</h3>
            <p class="muted-text mt-8">
              Your official Statement of Result has not yet been released for Student ID <strong>${escapeHtml(
                state.user.matricNumber || 'N/A'
              )}</strong>. Please check back after Senate approval.
            </p>
          </div>
        `;
        return;
      }

      const photoNotice = !state.user.photoDataUrl
        ? `<span class="muted-text">Tip: Upload your passport photograph in <strong>Profile &amp; Settings</strong> so it appears on your printed result.</span>`
        : `<span class="muted-text">Official Statement of Result • Ready for Print</span>`;

      root.innerHTML = `
        <div class="card result-action-bar no-print">
          <div>
            <h3 style="margin:0 0 2px">Official NSUK Result &amp; Degree Certificate</h3>
            ${photoNotice}
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="resultGoUploadPhotoBtn">
              ${state.user.photoDataUrl ? 'Change Passport Picture' : 'Upload Passport Picture'}
            </button>
            <button type="button" class="btn btn-primary btn-lg" id="studentPrintResultBtn">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              <span>Print / Download Result</span>
            </button>
          </div>
        </div>

        ${results
          .map((cert) => buildOfficialResultSheetHtml(cert, state.user.photoDataUrl))
          .join('<div class="mt-20"></div>')}
      `;

      document
        .getElementById('studentPrintResultBtn')
        .addEventListener('click', () => window.print());
      document
        .getElementById('resultGoUploadPhotoBtn')
        .addEventListener('click', () => switchView('profile'));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------
   * Staff / Registrar Executive Dashboard
   * --------------------------------------------------------- */
  async function renderStaffDashboard(root) {
    try {
      const data = await apiFetch('/api/certificates/analytics');
      const m = data.metrics;
      const role = state.user.role;
      const canIssue = ['registrar', 'result_admin'].includes(role);
      const isRegistrar = role === 'registrar';

      const maxHonours = Math.max(
        1,
        ...(data.distributions.byHonours || []).map((d) => d.count)
      );
      const maxFaculty = Math.max(
        1,
        ...(data.distributions.byFaculty || []).map((d) => d.count)
      );

      const avatarHtml = state.user.photoDataUrl
        ? `<img src="${state.user.photoDataUrl}" alt="${escapeHtml(state.user.fullName)}" class="image-nsuk" />`
        : `<img src="/nsuk-logo.png" alt="NSUK Crest" class="image-nsuk" style="padding:4px" />`;

      root.innerHTML = `
        <div class="nsuk-profile-banner">
          <div class="profile-banner-left">
            ${avatarHtml}
            <div>
              <h2 class="profile-banner-title">${escapeHtml(state.user.fullName)}</h2>
              <div class="muted-text">${escapeHtml(state.user.department || 'Registry Division')} • Nasarawa State University, Keffi</div>
              <div class="profile-meta-chips">
                <span class="pill accent-pill">Staff ID: ${escapeHtml(state.user.matricNumber || 'STAFF')}</span>
                <span class="pill status-pill-active">${escapeHtml(ROLE_LABELS[role] || role)}</span>
              </div>
            </div>
          </div>
          <div class="btn-row">
            ${
              canIssue
                ? `<button type="button" class="btn btn-primary btn-sm" id="stfDashIssueBtn">+ Issue Result</button>`
                : ''
            }
            <button type="button" class="btn btn-secondary btn-sm" id="stfDashVerifyBtn">Verify Certificate</button>
            ${
              isRegistrar
                ? `<button type="button" class="btn btn-secondary btn-sm" id="stfDashStaffBtn">Manage Staff &amp; Roles</button>`
                : ''
            }
          </div>
        </div>

        <div class="kpi-grid">
          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Total Results Issued</div>
              <div class="stat-card-val">${m.totalCertificates}</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Active Standing</div>
              <div class="stat-card-val" style="color:var(--success-text)">${m.activeCertificates}</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Revoked Records</div>
              <div class="stat-card-val" style="color:var(--warning-text)">${m.revokedCertificates}</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">Student Accounts</div>
              <div class="stat-card-val">${m.totalStudents}</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            </div>
          </div>

          <div class="nsuk-stat-card">
            <div>
              <div class="stat-card-lbl">University Staff</div>
              <div class="stat-card-val">${m.totalStaff}</div>
            </div>
            <div class="stat-card-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
            </div>
          </div>
        </div>

        <div class="two-col-grid mt-20">
          <div class="card">
            <div class="card-header">
              <h3>Class of Honours Distribution</h3>
              <span class="pill accent-pill">Senate Records</span>
            </div>
            <div class="bar-chart-list">
              ${(data.distributions.byHonours || [])
                .map(
                  (row) => `
                <div>
                  <div class="bar-row-top">
                    <span>${escapeHtml(row.label)}</span>
                    <span>${row.count}</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${Math.round((row.count / maxHonours) * 100)}%"></div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3>Results Issued by Faculty</h3>
              <span class="pill">NSUK Faculties</span>
            </div>
            <div class="bar-chart-list">
              ${(data.distributions.byFaculty || [])
                .map(
                  (row) => `
                <div>
                  <div class="bar-row-top">
                    <span>${escapeHtml(row.label)}</span>
                    <span>${row.count}</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${Math.round((row.count / maxFaculty) * 100)}%"></div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="card mt-20">
          <div class="card-header">
            <h3>Recent Verification Activity</h3>
            <button type="button" class="btn btn-secondary btn-sm" id="stfDashRegistryBtn">Open Result Registry →</button>
          </div>
          <div class="table-wrap">
            ${
              (data.recentVerifications || []).length
                ? `
              <table>
                <thead><tr><th>Reference ID</th><th>Method</th><th>Status</th><th>Timestamp</th></tr></thead>
                <tbody>
                  ${data.recentVerifications
                    .map(
                      (l) => `
                    <tr>
                      <td><code>${escapeHtml(l.certificateId || 'UNKNOWN')}</code></td>
                      <td>${escapeHtml(l.method)}</td>
                      <td><span class="pill ${
                        l.status === 'VALID' ? 'status-pill-active' : 'status-pill-revoked'
                      }">${escapeHtml(l.status)}</span></td>
                      <td class="muted-text">${escapeHtml(l.createdAt)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            `
                : '<p class="muted-text">No verification checks logged yet.</p>'
            }
          </div>
        </div>
      `;

      const issBtn = document.getElementById('stfDashIssueBtn');
      if (issBtn) issBtn.addEventListener('click', () => switchView('issue'));
      document
        .getElementById('stfDashVerifyBtn')
        .addEventListener('click', () => switchView('verify'));
      document
        .getElementById('stfDashRegistryBtn')
        .addEventListener('click', () => switchView('registry'));
      const stfBtn = document.getElementById('stfDashStaffBtn');
      if (stfBtn) stfBtn.addEventListener('click', () => switchView('staff-settings'));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------
   * Profile & Passport Picture Upload
   * --------------------------------------------------------- */
  function populateProfileSettingsForm() {
    if (!state.user) return;
    const u = state.user;
    document.getElementById('profFullName').value = u.fullName || '';
    document.getElementById('profIdLabel').textContent =
      u.role === 'student' ? 'Student ID / Matriculation No' : 'Official Staff ID';
    document.getElementById('profIdNumber').value = u.matricNumber || '';
    document.getElementById('profEmail').value = u.email || '';
    document.getElementById('profPhone').value = u.phone || '';
    document.getElementById('profDepartment').value = u.department || '';
    document.getElementById('profFaculty').value = u.faculty || '';
    document.getElementById('profAddress').value = u.address || '';

    const imgEl = document.getElementById('profilePhotoPreviewImg');
    const phEl = document.getElementById('profilePhotoPlaceholder');
    if (u.photoDataUrl) {
      imgEl.src = u.photoDataUrl;
      imgEl.classList.remove('hidden');
      phEl.classList.add('hidden');
    } else {
      imgEl.removeAttribute('src');
      imgEl.classList.add('hidden');
      phEl.classList.remove('hidden');
    }
  }

  function formatImageToPassportDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read selected image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file selected.'));
        img.onload = () => {
          const targetW = 440;
          const targetH = 528;
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);

          // Center-crop cover fit for crisp passport proportion
          const scale = Math.max(targetW / img.width, targetH / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const dx = (targetW - drawW) / 2;
          const dy = (targetH - drawH) / 2;
          ctx.drawImage(img, dx, dy, drawW, drawH);

          resolve(canvas.toDataURL('image/jpeg', 0.92));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handlePassportFileUpload(file) {
    const btn = document.getElementById('choosePassportBtn');
    const prevText = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Uploading Picture...';
    try {
      const imageDataUrl = await formatImageToPassportDataUrl(file);
      const res = await apiFetch('/api/auth/profile/photo', {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl }),
      });
      state.user = res.user;
      syncSidebarAndProfileUI();
      showToast(res.message, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = prevText;
    }
  }

  /* ---------------------------------------------------------
   * Registrar — Staff & Role Management
   * --------------------------------------------------------- */
  async function loadStaffDirectory() {
    const wrap = document.getElementById('staffDirectoryTableWrap');
    wrap.innerHTML = '<p class="muted-text">Loading staff directory...</p>';
    try {
      const data = await apiFetch('/api/staff');
      const staffList = data.staff || [];

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Staff Member</th>
              <th>Staff ID</th>
              <th>Department / Unit</th>
              <th>Assigned Role</th>
              <th>Status</th>
              <th>Access Control</th>
            </tr>
          </thead>
          <tbody>
            ${staffList
              .map(
                (s) => `
              <tr>
                <td>
                  <div><strong>${escapeHtml(s.fullName)}</strong></div>
                  <div class="muted-text" style="font-size:0.77rem">${escapeHtml(s.email)}</div>
                </td>
                <td><code>${escapeHtml(s.matricNumber || '—')}</code></td>
                <td>${escapeHtml(s.department || '—')}</td>
                <td>
                  <select class="inline-role-select staff-role-dropdown" data-staff-id="${s.id}">
                    <option value="registrar" ${s.role === 'registrar' ? 'selected' : ''}>University Registrar (Full Admin)</option>
                    <option value="result_admin" ${s.role === 'result_admin' ? 'selected' : ''}>Result Admin / Exams Officer</option>
                    <option value="academic_secretary" ${s.role === 'academic_secretary' ? 'selected' : ''}>Academic Secretary / Verifier</option>
                  </select>
                </td>
                <td>
                  <span class="pill ${s.isActive ? 'status-pill-active' : 'status-pill-revoked'}">
                    ${s.isActive ? 'ACTIVE' : 'SUSPENDED'}
                  </span>
                </td>
                <td>
                  ${
                    s.id === state.user.id
                      ? '<span class="muted-text" style="font-size:0.78rem">Current Account</span>'
                      : `<button type="button" class="btn ${
                          s.isActive ? 'btn-danger-outline' : 'btn-secondary'
                        } btn-sm toggle-staff-status-btn" data-staff-id="${s.id}" data-next="${
                          s.isActive ? '0' : '1'
                        }">
                          ${s.isActive ? 'Suspend Access' : 'Activate Access'}
                        </button>`
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;

      wrap.querySelectorAll('.staff-role-dropdown').forEach((sel) => {
        sel.addEventListener('change', async () => {
          const staffId = sel.dataset.staffId;
          try {
            const res = await apiFetch(`/api/staff/${staffId}/role`, {
              method: 'PUT',
              body: JSON.stringify({ role: sel.value }),
            });
            showToast(res.message, 'success');
            loadStaffDirectory();
          } catch (err) {
            showToast(err.message, 'error');
            loadStaffDirectory();
          }
        });
      });

      wrap.querySelectorAll('.toggle-staff-status-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const staffId = btn.dataset.staffId;
          const isActive = btn.dataset.next === '1';
          try {
            const res = await apiFetch(`/api/staff/${staffId}/status`, {
              method: 'PUT',
              body: JSON.stringify({ isActive }),
            });
            showToast(res.message, 'success');
            loadStaffDirectory();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------
   * Staff — Master Result Registry & Staff Verification
   * --------------------------------------------------------- */
  async function loadRegistryTable() {
    try {
      const search = document.getElementById('regSearchInput').value.trim();
      const status = document.getElementById('regStatusFilter').value;
      const qs = new URLSearchParams({ search, status }).toString();
      const data = await apiFetch(`/api/certificates?${qs}`);
      const list = data.certificates || [];
      const isRegistrar = state.user && state.user.role === 'registrar';

      document.getElementById('regCertificatesTable').innerHTML = list.length
        ? `
          <table>
            <thead>
              <tr>
                <th>Reference ID</th>
                <th>Student Name</th>
                <th>Student ID</th>
                <th>Programme</th>
                <th>Class of Degree</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (c) => `
                <tr>
                  <td><code>${escapeHtml(c.certificateId)}</code></td>
                  <td><strong>${escapeHtml(c.studentName)}</strong></td>
                  <td><code>${escapeHtml(c.matricNumber)}</code></td>
                  <td>${escapeHtml(c.degreeType)} ${escapeHtml(c.programme)}</td>
                  <td>${escapeHtml(c.honoursClass)}</td>
                  <td><span class="pill ${
                    c.status === 'ACTIVE' ? 'status-pill-active' : 'status-pill-revoked'
                  }">${escapeHtml(c.status)}</span></td>
                  <td>
                    <div class="btn-row">
                      <button type="button" class="btn btn-secondary btn-sm reg-preview-btn" data-id="${escapeHtml(
                        c.certificateId
                      )}">View / Print</button>
                      <button type="button" class="btn btn-secondary btn-sm reg-verify-btn" data-id="${escapeHtml(
                        c.certificateId
                      )}">Verify</button>
                      ${
                        isRegistrar && c.status === 'ACTIVE'
                          ? `<button type="button" class="btn btn-danger-outline btn-sm reg-revoke-btn" data-id="${escapeHtml(
                              c.certificateId
                            )}">Revoke</button>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `
        : '<p class="muted-text">No matching student results found.</p>';

      document.querySelectorAll('.reg-preview-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await apiFetch(
              `/api/certificates/${encodeURIComponent(btn.dataset.id)}`
            );
            document.getElementById('staffPreviewBody').innerHTML =
              buildOfficialResultSheetHtml(res.certificate);
            document.getElementById('staffPreviewModal').classList.remove('hidden');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });

      document.querySelectorAll('.reg-verify-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = btn.dataset.id;
          switchView('verify');
          document.getElementById('verifyQueryInput').value = cid;
          runStaffVerification(cid);
        });
      });

      document.querySelectorAll('.reg-revoke-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.revokeTargetId = btn.dataset.id;
          document.getElementById('revokeTargetCertId').textContent = btn.dataset.id;
          document.getElementById('revokeReasonInput').value = '';
          document.getElementById('revokeModal').classList.remove('hidden');
        });
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function runStaffVerification(query, method = 'ID_LOOKUP') {
    const btn = document.getElementById('lookupSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
      const result = await apiFetch('/api/verify/lookup', {
        method: 'POST',
        body: JSON.stringify({ query, method }),
      });
      renderStaffVerificationResult(result);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verify Record';
    }
  }

  async function runStaffPdfVerification(file) {
    const dropZone = document.getElementById('pdfDropZone');
    dropZone.classList.add('dragover');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await apiFetch('/api/verify/pdf', {
        method: 'POST',
        body: formData,
      });
      renderStaffVerificationResult(result);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      dropZone.classList.remove('dragover');
    }
  }

  function renderStaffVerificationResult(res) {
    const container = document.getElementById('verificationResultContainer');
    container.classList.remove('hidden');

    const statusClassMap = {
      VALID: 'valid',
      REVOKED: 'revoked',
      TAMPERED: 'tampered',
      NOT_FOUND: 'not-found',
    };
    const bannerClass = statusClassMap[res.status] || 'not-found';
    const cert = res.certificate || null;

    if (!cert) {
      container.innerHTML = `
        <div class="card">
          <div class="status-banner ${bannerClass}">
            <div>
              <div class="status-badge-lg">${escapeHtml(res.status)}</div>
              <h3 style="margin:4px 0">${escapeHtml(res.message)}</h3>
            </div>
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="card">
        <div class="status-banner ${bannerClass} no-print">
          <div>
            <div class="status-badge-lg">${escapeHtml(res.status)}</div>
            <h3 style="margin:4px 0">${escapeHtml(res.message)}</h3>
          </div>
          <div class="btn-row">
            <a href="/api/certificates/${encodeURIComponent(cert.certificateId)}/pdf?token=${encodeURIComponent(
              state.token
            )}" class="btn btn-secondary btn-sm">Download Official PDF</a>
            <button type="button" class="btn btn-primary btn-sm" id="staffPrintVerifiedBtn">Print Verified Result</button>
          </div>
        </div>

        ${buildOfficialResultSheetHtml(
          Object.assign({}, cert, { qrDataUrl: res.qrDataUrl })
        )}
      </div>
    `;

    document
      .getElementById('staffPrintVerifiedBtn')
      .addEventListener('click', () => window.print());
  }

  /* ---------------------------------------------------------
   * Registrar / Academic Secretary — Audit Ledger
   * --------------------------------------------------------- */
  async function loadAuditLedger() {
    try {
      const data = await apiFetch('/api/blockchain/blocks');
      state.blocks = data.blocks || [];
      document.getElementById('explorerBlockCountBadge').textContent =
        `${state.blocks.length} Blocks`;

      renderBlocksTimeline();
      if (state.blocks.length > 0) {
        const idx =
          state.selectedBlockIndex < state.blocks.length
            ? state.selectedBlockIndex
            : state.blocks[state.blocks.length - 1].index;
        inspectSingleBlock(idx);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderBlocksTimeline() {
    const ribbon = document.getElementById('chainHorizontalRibbon');
    ribbon.innerHTML = state.blocks
      .map((b, i) => {
        const connector =
          i < state.blocks.length - 1
            ? '<span class="ribbon-connector" aria-hidden="true">──►</span>'
            : '';
        return `
          <div class="ribbon-node ${b.index === state.selectedBlockIndex ? 'selected' : ''}" data-block-idx="${b.index}">
            <div class="block-node-top">
              <span>${b.index === 0 ? 'Genesis #0' : `Block #${b.index}`}</span>
              <span class="pill">${b.txCount} TX</span>
            </div>
            <div class="mono-xs">${shortHash(b.hash, 8, 6)}</div>
          </div>
          ${connector}
        `;
      })
      .join('');

    ribbon.querySelectorAll('.ribbon-node').forEach((node) => {
      node.addEventListener('click', () => {
        inspectSingleBlock(Number(node.dataset.blockIdx));
      });
    });

    const list = document.getElementById('blocksTimelineList');
    list.innerHTML = state.blocks
      .slice()
      .reverse()
      .map(
        (b) => `
      <div class="block-node ${b.index === state.selectedBlockIndex ? 'selected' : ''}" data-block-idx="${b.index}">
        <div class="block-node-top">
          <span>${b.index === 0 ? 'Genesis Block #0' : `Block #${b.index}`}</span>
          <span class="pill">${b.txCount} Record${b.txCount === 1 ? '' : 's'}</span>
        </div>
        <div class="mono-xs">Hash: ${shortHash(b.hash, 12, 8)}</div>
        <div style="font-size:0.73rem;color:var(--text-muted);margin-top:4px">${escapeHtml(b.timestamp)}</div>
      </div>
    `
      )
      .join('');

    list.querySelectorAll('.block-node').forEach((el) => {
      el.addEventListener('click', () => {
        inspectSingleBlock(Number(el.dataset.blockIdx));
      });
    });
  }

  async function inspectSingleBlock(index) {
    state.selectedBlockIndex = index;
    renderBlocksTimeline();
    try {
      const data = await apiFetch(`/api/blockchain/blocks/${index}`);
      const b = data.block;
      document.getElementById('selectedBlockTitle').textContent =
        b.index === 0 ? 'Genesis Block #0' : `Block #${b.index} Audit Details`;

      document.getElementById('blockDetailInspector').innerHTML = `
        <div class="mono-box">
          <div><strong>Block Height        :</strong> #${b.index}</div>
          <div><strong>Timestamp (UTC)     :</strong> ${escapeHtml(b.timestamp)}</div>
          <div><strong>Block Hash          :</strong> ${escapeHtml(b.hash)}</div>
          <div><strong>Previous Block Hash :</strong> ${escapeHtml(b.previousHash)}</div>
          <div><strong>Merkle Root         :</strong> ${escapeHtml(b.merkleRoot)}</div>
        </div>
        <h3 class="mt-16">Anchored Records (${b.transactions.length})</h3>
        ${b.transactions
          .map(
            (tx) => `
          <div class="mono-box mt-8">
            <div><strong>Action:</strong> <span class="pill accent-pill">${escapeHtml(tx.txType)}</span> ${
              tx.certificateId ? `• <strong>Ref:</strong> <code>${escapeHtml(tx.certificateId)}</code>` : ''
            }</div>
            <div><strong>TX Hash:</strong> ${escapeHtml(tx.txHash)}</div>
            <div><strong>Timestamp:</strong> ${escapeHtml(tx.timestamp)}</div>
          </div>
        `
          )
          .join('')}
      `;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------
   * Bind All UI Event Listeners
   * --------------------------------------------------------- */
  function bindEvents() {
    // Login Role Toggle (Student | Staff)
    document.querySelectorAll('.role-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => selectLoginRoleTab(btn.dataset.loginRole));
    });

    // Show / Hide Password Eye Toggle
    document.getElementById('togglePwdVisBtn').addEventListener('click', () => {
      const pwdInput = document.getElementById('loginPasswordInput');
      const isPwd = pwdInput.type === 'password';
      pwdInput.type = isPwd ? 'text' : 'password';
      document.getElementById('eyeOpenIcon').classList.toggle('hidden', isPwd);
      document.getElementById('eyeOffIcon').classList.toggle('hidden', !isPwd);
    });

    // Activate Student Account toggle
    document
      .getElementById('toggleRegisterModeBtn')
      .addEventListener('click', () => {
        document.getElementById('unifiedLoginForm').classList.add('hidden');
        document.getElementById('unifiedRegisterForm').classList.remove('hidden');
        document.getElementById('loginHeadingTitle').textContent = 'Activate Student Account';
        document.getElementById('loginHeadingSubtitle').textContent =
          'Enter your NSUK Student ID to activate portal access';
      });

    document.getElementById('backToSignInBtn').addEventListener('click', () => {
      document.getElementById('unifiedRegisterForm').classList.add('hidden');
      document.getElementById('unifiedLoginForm').classList.remove('hidden');
      document.getElementById('loginHeadingTitle').textContent = 'Welcome Back';
      document.getElementById('loginHeadingSubtitle').textContent =
        'Please login below to continue';
    });

    // Forgot Password Modal
    document.getElementById('forgotPwdBtn').addEventListener('click', () => {
      document.getElementById('forgotModal').classList.remove('hidden');
    });
    document.getElementById('closeForgotModalBtn').addEventListener('click', () => {
      document.getElementById('forgotModal').classList.add('hidden');
    });

    // Sign In Submit
    document
      .getElementById('unifiedLoginForm')
      .addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('unifiedSignInBtn');
        btn.disabled = true;
        btn.textContent = 'Signing in...';
        try {
          const identifier = document
            .getElementById('loginIdentifierInput')
            .value.trim();
          const password = document.getElementById('loginPasswordInput').value;
          const data = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier,
              password,
              portalType: state.loginPortalTab,
            }),
          });
          setSession(data.token, data.user);
          document.getElementById('loginPasswordInput').value = '';
          showToast(`Welcome back, ${data.user.fullName}!`, 'success');

          if (state.pendingVerifyQuery && STAFF_ROLES.includes(data.user.role)) {
            const q = state.pendingVerifyQuery;
            state.pendingVerifyQuery = null;
            showPortalShell('verify');
            document.getElementById('verifyQueryInput').value = q;
            runStaffVerification(q, 'QR_SCAN');
          } else {
            showPortalShell('dashboard');
          }
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Sign In';
        }
      });

    // Student Account Activation Submit
    document
      .getElementById('unifiedRegisterForm')
      .addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const payload = {
            fullName: document.getElementById('regStuName').value,
            matricNumber: document.getElementById('regStuMatric').value,
            email: document.getElementById('regStuEmail').value,
            password: document.getElementById('regStuPass').value,
          };
          const data = await apiFetch('/api/auth/register-student', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSession(data.token, data.user);
          showToast('Student account created!', 'success');
          showPortalShell('dashboard');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

    // Sidebar Links & Logout
    document.querySelectorAll('.drawer-link').forEach((link) => {
      link.addEventListener('click', () => switchView(link.dataset.view));
    });
    document
      .getElementById('sidebarLogoutBtn')
      .addEventListener('click', clearSession);

    // Mobile Drawer
    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      document.getElementById('nsukSidebar').classList.toggle('open');
      document.getElementById('sidebarOverlay').classList.toggle('hidden');
    });
    document
      .getElementById('sidebarOverlay')
      .addEventListener('click', closeMobileSidebar);

    // Profile & Settings Events
    const passportInput = document.getElementById('passportFileInput');
    document
      .getElementById('choosePassportBtn')
      .addEventListener('click', () => passportInput.click());
    passportInput.addEventListener('change', () => {
      if (passportInput.files && passportInput.files[0]) {
        handlePassportFileUpload(passportInput.files[0]);
        passportInput.value = '';
      }
    });

    document
      .getElementById('updateProfileForm')
      .addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const payload = {
            email: document.getElementById('profEmail').value.trim(),
            phone: document.getElementById('profPhone').value.trim(),
            department: document.getElementById('profDepartment').value.trim(),
            faculty: document.getElementById('profFaculty').value.trim(),
            address: document.getElementById('profAddress').value.trim(),
          };
          const res = await apiFetch('/api/auth/profile', {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          state.user = res.user;
          syncSidebarAndProfileUI();
          showToast(res.message, 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

    document
      .getElementById('changePasswordForm')
      .addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentPassword = document.getElementById('curPasswordInput').value;
        const newPassword = document.getElementById('newPasswordInput').value;
        const confirmPassword = document.getElementById('confirmPasswordInput').value;
        if (newPassword !== confirmPassword) {
          showToast('New password and confirmation do not match.', 'error');
          return;
        }
        try {
          const res = await apiFetch('/api/auth/password', {
            method: 'PUT',
            body: JSON.stringify({ currentPassword, newPassword }),
          });
          e.target.reset();
          showToast(res.message, 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

    // Issue Sub-tabs (Single vs Batch CSV)
    document.querySelectorAll('[data-issue-mode]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.issueMode;
        document.querySelectorAll('[data-issue-mode]').forEach((t) => {
          t.classList.toggle('active', t.dataset.issueMode === mode);
        });
        document
          .getElementById('issueMode-single')
          .classList.toggle('hidden', mode !== 'single');
        document
          .getElementById('issueMode-batch')
          .classList.toggle('hidden', mode !== 'batch');
      });
    });

    document
      .getElementById('fillSampleGraduateBtn')
      .addEventListener('click', () => {
        const randNum = Math.floor(400 + Math.random() * 550);
        document.getElementById('issStudentName').value = 'Musa Abubakar Doma';
        document.getElementById('issMatric').value = `FT22ACMP0${randNum}`;
        document.getElementById('issEmail').value = `musa.doma${randNum}@student.nsuk.edu.ng`;
        document.getElementById('issDegreeType').value = 'B.Sc.';
        document.getElementById('issProgramme').value = 'Computer Science';
        document.getElementById('issFaculty').value =
          'Faculty of Natural and Applied Sciences';
        document.getElementById('issHonours').value = 'First Class Honours';
        document.getElementById('issCgpa').value = '4.84';
        document.getElementById('issGradDate').value = '2026-07-18';
      });

    document.getElementById('issueCertForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('issueCertSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Issuing Official Result...';
      try {
        const payload = {
          studentName: document.getElementById('issStudentName').value,
          matricNumber: document.getElementById('issMatric').value,
          studentEmail: document.getElementById('issEmail').value,
          degreeType: document.getElementById('issDegreeType').value,
          programme: document.getElementById('issProgramme').value,
          faculty: document.getElementById('issFaculty').value,
          honoursClass: document.getElementById('issHonours').value,
          cgpa: document.getElementById('issCgpa').value,
          graduationDate: document.getElementById('issGradDate').value,
        };

        const res = await apiFetch('/api/certificates/issue', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const c = res.certificate;
        const banner = document.getElementById('issuedSuccessBanner');
        banner.classList.remove('hidden');
        banner.innerHTML = `
          <div class="status-banner valid">
            <div>
              <div class="status-badge-lg">RESULT ISSUED</div>
              <h3 style="margin:4px 0">${escapeHtml(c.certificateId)} — ${escapeHtml(c.studentName)} (${escapeHtml(c.matricNumber)})</h3>
              <div class="muted-text">Student portal account automatically provisioned for ${escapeHtml(c.matricNumber)}.</div>
            </div>
            <div class="btn-row">
              <a href="/api/certificates/${encodeURIComponent(c.certificateId)}/pdf?token=${encodeURIComponent(
                state.token
              )}" class="btn btn-primary btn-sm">Download Official PDF</a>
            </div>
          </div>
        `;
        e.target.reset();
        document.getElementById('issFaculty').value =
          'Faculty of Natural and Applied Sciences';
        document.getElementById('issGradDate').value = '2026-07-18';
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Approve & Issue Official NSUK Result';
      }
    });

    document.getElementById('downloadSampleCsvBtn').addEventListener('click', () => {
      window.location.href = `/api/certificates/sample-csv?token=${encodeURIComponent(
        state.token
      )}`;
    });

    document.getElementById('batchCsvForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fileInput = document.getElementById('batchCsvInput');
      if (!fileInput.files || !fileInput.files[0]) return;
      const btn = document.getElementById('batchSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Processing Batch...';
      try {
        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        const res = await apiFetch('/api/certificates/batch-csv', {
          method: 'POST',
          body: fd,
        });
        const banner = document.getElementById('batchResultBanner');
        banner.classList.remove('hidden');
        banner.innerHTML = `
          <div class="status-banner valid">
            <div style="width:100%">
              <div class="status-badge-lg">BATCH COMPLETED</div>
              <h3 style="margin:4px 0">${escapeHtml(res.message)}</h3>
              <div class="table-wrap mt-12">
                <table>
                  <thead><tr><th>Ref ID</th><th>Student</th><th>Student ID</th><th>Programme</th></tr></thead>
                  <tbody>
                    ${res.certificates
                      .map(
                        (c) => `
                      <tr>
                        <td><code>${escapeHtml(c.certificateId)}</code></td>
                        <td><strong>${escapeHtml(c.studentName)}</strong></td>
                        <td><code>${escapeHtml(c.matricNumber)}</code></td>
                        <td>${escapeHtml(c.degreeType)} ${escapeHtml(c.programme)}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
        fileInput.value = '';
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Validate Roster & Issue Batch Results';
      }
    });

    // Staff Verify Sub-tabs & Forms
    document.querySelectorAll('[data-verify-mode]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.verifyMode;
        document.querySelectorAll('[data-verify-mode]').forEach((t) => {
          t.classList.toggle('active', t.dataset.verifyMode === mode);
        });
        document
          .getElementById('verifyMode-lookup')
          .classList.toggle('hidden', mode !== 'lookup');
        document
          .getElementById('verifyMode-pdf')
          .classList.toggle('hidden', mode !== 'pdf');
      });
    });

    document.getElementById('lookupVerifyForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('verifyQueryInput').value.trim();
      if (q) runStaffVerification(q);
    });

    const dropZone = document.getElementById('pdfDropZone');
    const pdfInput = document.getElementById('pdfFileInput');
    dropZone.addEventListener('click', () => pdfInput.click());
    pdfInput.addEventListener('change', () => {
      if (pdfInput.files && pdfInput.files[0]) {
        runStaffPdfVerification(pdfInput.files[0]);
        pdfInput.value = '';
      }
    });
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        runStaffPdfVerification(e.dataTransfer.files[0]);
      }
    });

    // Registry Search, Preview Modal, and Revocation Modal
    document.getElementById('regSearchBtn').addEventListener('click', loadRegistryTable);
    document.getElementById('regSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadRegistryTable();
      }
    });
    document
      .getElementById('regStatusFilter')
      .addEventListener('change', loadRegistryTable);

    document
      .getElementById('closeStaffPreviewBtn')
      .addEventListener('click', () => {
        document.getElementById('staffPreviewModal').classList.add('hidden');
      });
    document
      .getElementById('printStaffPreviewBtn')
      .addEventListener('click', () => window.print());

    document.getElementById('cancelRevokeBtn').addEventListener('click', () => {
      document.getElementById('revokeModal').classList.add('hidden');
    });
    document.getElementById('revokeCertForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.revokeTargetId) return;
      try {
        const reason = document.getElementById('revokeReasonInput').value.trim();
        const res = await apiFetch(
          `/api/certificates/${encodeURIComponent(state.revokeTargetId)}/revoke`,
          {
            method: 'POST',
            body: JSON.stringify({ reason }),
          }
        );
        document.getElementById('revokeModal').classList.add('hidden');
        showToast(res.message, 'success');
        loadRegistryTable();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Audit Ledger Buttons
    document.getElementById('runChainAuditBtn').addEventListener('click', async () => {
      try {
        const report = await apiFetch('/api/blockchain/audit');
        const out = document.getElementById('chainAuditOutput');
        out.classList.remove('hidden');
        out.innerHTML = `
          <div class="status-banner ${report.valid ? 'valid' : 'tampered'}">
            <div>
              <div class="status-badge-lg">${
                report.valid ? 'LEDGER INTEGRITY VERIFIED' : 'INTEGRITY ALERT'
              }</div>
              <h3 style="margin:4px 0">Audited ${report.totalBlocks} blocks (${report.totalTransactions} signed records) in ${report.durationMs}ms.</h3>
            </div>
          </div>
        `;
        showToast('Full ledger integrity check passed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    document
      .getElementById('refreshExplorerBtn')
      .addEventListener('click', loadAuditLedger);

    // Registrar — Add Staff Form
    document.getElementById('addStaffForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('addStaffSubmitBtn');
      btn.disabled = true;
      try {
        const payload = {
          fullName: document.getElementById('stfFullName').value,
          staffId: document.getElementById('stfStaffId').value,
          email: document.getElementById('stfEmail').value,
          department: document.getElementById('stfDepartment').value,
          role: document.getElementById('stfRole').value,
          password: document.getElementById('stfPassword').value,
        };
        const res = await apiFetch('/api/staff', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        e.target.reset();
        showToast(res.message, 'success');
        loadStaffDirectory();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------------------------------------------------------
   * Bootstrap Application
   * --------------------------------------------------------- */
  (async function init() {
    initTheme();
    bindEvents();
    const hasSession = await restoreSession();

    const params = new URLSearchParams(window.location.search);
    const verifyParam = params.get('verify');

    if (verifyParam) {
      if (hasSession && STAFF_ROLES.includes(state.user.role)) {
        showPortalShell('verify');
        document.getElementById('verifyQueryInput').value = verifyParam;
        runStaffVerification(verifyParam, 'QR_SCAN');
      } else {
        state.pendingVerifyQuery = verifyParam;
        showLoginScreen();
        selectLoginRoleTab('staff');
      }
    } else if (hasSession) {
      showPortalShell('dashboard');
    } else {
      showLoginScreen();
    }
  })();
})();
