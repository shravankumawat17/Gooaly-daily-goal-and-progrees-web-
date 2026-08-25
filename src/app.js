// ─── Supabase Client ─────────────────────────────────────────
// Credentials are injected by server at /config.js (loaded before this module)
let supabase;
try {
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error("Supabase SDK not loaded. Check your internet connection.");
  }
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
    throw new Error("Supabase credentials missing. Check server config.");
  }
  supabase = window.supabase.createClient(
    window.SUPABASE_URL,
    window.SUPABASE_ANON_KEY
  );
} catch (initError) {
  console.error("Supabase init failed:", initError);
  document.addEventListener("DOMContentLoaded", () => {
    const app = document.querySelector("#app");
    if (app) {
      app.innerHTML = `<div class="auth-loading" style="color:var(--red,#c00);flex-direction:column;gap:8px;">
        <div style="font-weight:700;">Failed to initialize</div>
        <div>${initError.message}</div>
        <button onclick="location.reload()" style="margin-top:12px;padding:8px 20px;cursor:pointer;">Retry</button>
      </div>`;
    }
  });
}

// ─── Utilities ───────────────────────────────────────────────
function getTodayKey() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}
const todayKey = getTodayKey();

// Map a Supabase DB row (snake_case) to the frontend task shape (camelCase)
function rowToTask(row) {
  return {
    id: row.id,
    title: row.title,
    note: row.note || "No note",
    category: row.category,
    priority: row.priority,
    planned: row.planned,
    actual: row.actual,
    status: row.status,
    date: row.date,
    originalDate: row.original_date || null,
    completedAt: row.completed_at || null
  };
}

// ─── App State ───────────────────────────────────────────────
const state = {
  // Auth
  user: null,
  authLoading: true,   // true while checking session on startup
  authView: "login",   // "login" | "register" | "reset"
  authError: null,
  authSuccess: null,

  // App
  sidebarOpen: false,
  view: "workspace",
  workspaceTab: "today",
  analyticsRange: "7d",
  selectedDate: todayKey,
  calendarMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  search: "",
  timer: {
    taskId: null,
    duration: 25 * 60,
    seconds: 25 * 60,
    running: false,
    interval: null
  },
  storage: "saved",
  tasks: []
};


function render() {
  const app = document.querySelector("#app");
  if (!app) return;  // DOM not ready yet

  try {
    // ── Loading state: show spinner while Supabase resolves session ──
    if (state.authLoading) {
      app.innerHTML = `<div class="auth-loading">Verifying session…</div>`;
      return;
    }

    // ── Unauthenticated: show auth screens ──
    if (!state.user) {
      app.innerHTML = renderAuthScreen();
      bindAuthEvents();
      return;
    }

    // ── Authenticated: render the full app shell ──
    let shell = document.querySelector(".app-shell");
    if (!shell) {
      app.innerHTML = `
        <div class="app-shell">
          <div class="sidebar-overlay" data-overlay-close></div>
          <div id="sidebar-container"></div>
          <main class="main">
            <div id="topbar-container"></div>
            <div id="view-container"></div>
          </main>
        </div>
      `;
      shell = document.querySelector(".app-shell");
    }

    // Toggle open class based on state
    shell.classList.toggle("sidebar-open", state.sidebarOpen);

    document.querySelector("#sidebar-container").innerHTML = renderSidebar();

    const searchInput = document.querySelector("[data-search]");
    const hadFocus = document.activeElement === searchInput;
    const selectionStart = searchInput?.selectionStart;
    const selectionEnd = searchInput?.selectionEnd;

    document.querySelector("#topbar-container").innerHTML = renderTopbar();

    if (hadFocus) {
      const newSearchInput = document.querySelector("[data-search]");
      if (newSearchInput) {
        newSearchInput.focus();
        newSearchInput.setSelectionRange(selectionStart, selectionEnd);
      }
    }

    document.querySelector("#view-container").innerHTML = renderCurrentView();
    bindEvents();
  } catch (renderError) {
    console.error("Render error:", renderError);
    app.innerHTML = `<div class="auth-loading" style="color:var(--red,#c00);flex-direction:column;gap:8px;">
      <div style="font-weight:700;">Something went wrong</div>
      <div style="font-size:12px;max-width:400px;word-break:break-all;">${escapeHtml(renderError.message)}</div>
      <button onclick="location.reload()" style="margin-top:12px;padding:8px 20px;cursor:pointer;">Reload</button>
    </div>`;
  }
}

// ─── Auth UI ─────────────────────────────────────────────────

function renderAuthScreen() {
  if (state.authView === "register") return renderRegisterScreen();
  if (state.authView === "reset")    return renderResetScreen();
  return renderLoginScreen();
}

function renderAuthBrand() {
  return `
    <div class="auth-brand">
      <div class="auth-brand-mark">G</div>
      <div class="auth-brand-title">Gooaly</div>
    </div>
  `;
}

function renderAuthError() {
  if (!state.authError) return "";
  return `<div class="auth-error">${escapeHtml(state.authError)}</div>`;
}

function renderAuthSuccess() {
  if (!state.authSuccess) return "";
  return `<div class="auth-success">${escapeHtml(state.authSuccess)}</div>`;
}

function renderLoginScreen() {
  return `
    <div class="auth-shell">
      <div class="auth-card">
        ${renderAuthBrand()}
        <h1 class="auth-title">Sign in</h1>
        <p class="auth-subtitle">Access your private progress workspace.</p>
        ${renderAuthError()}
        ${renderAuthSuccess()}
        <form class="auth-form" id="auth-login-form" novalidate>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-email">Email</label>
            <input class="auth-input" id="auth-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" />
          </div>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-password">Password</label>
            <input class="auth-input" id="auth-password" name="password" type="password" autocomplete="current-password" required placeholder="••••••••" />
          </div>
          <button class="button primary auth-submit" type="submit">Sign in</button>
        </form>
        <div class="auth-links">
          <button class="auth-link" data-auth-view="reset">Forgot password?</button>
          <span class="auth-divider">·</span>
          <button class="auth-link" data-auth-view="register">Create an account</button>
        </div>
      </div>
    </div>
  `;
}

function renderRegisterScreen() {
  return `
    <div class="auth-shell">
      <div class="auth-card">
        ${renderAuthBrand()}
        <h1 class="auth-title">Create account</h1>
        <p class="auth-subtitle">Start tracking your progress privately.</p>
        ${renderAuthError()}
        ${renderAuthSuccess()}
        <form class="auth-form" id="auth-register-form" novalidate>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-name">Full name</label>
            <input class="auth-input" id="auth-name" name="full_name" type="text" autocomplete="name" required placeholder="Your name" />
          </div>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-email">Email</label>
            <input class="auth-input" id="auth-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" />
          </div>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-password">Password</label>
            <input class="auth-input" id="auth-password" name="password" type="password" autocomplete="new-password" required placeholder="Min 6 characters" />
          </div>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-confirm">Confirm password</label>
            <input class="auth-input" id="auth-confirm" name="confirm" type="password" autocomplete="new-password" required placeholder="Repeat password" />
          </div>
          <button class="button primary auth-submit" type="submit">Create account</button>
        </form>
        <div class="auth-links">
          <button class="auth-link" data-auth-view="login">Already have an account? Sign in</button>
        </div>
      </div>
    </div>
  `;
}

function renderResetScreen() {
  return `
    <div class="auth-shell">
      <div class="auth-card">
        ${renderAuthBrand()}
        <h1 class="auth-title">Reset password</h1>
        <p class="auth-subtitle">Enter your email to receive a reset link.</p>
        ${renderAuthError()}
        ${renderAuthSuccess()}
        <form class="auth-form" id="auth-reset-form" novalidate>
          <div class="auth-field-group">
            <label class="auth-label" for="auth-email">Email</label>
            <input class="auth-input" id="auth-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" />
          </div>
          <button class="button primary auth-submit" type="submit">Send reset link</button>
        </form>
        <div class="auth-links">
          <button class="auth-link" data-auth-view="login">Back to sign in</button>
        </div>
      </div>
    </div>
  `;
}

function bindAuthEvents() {
  // Switch views (login / register / reset)
  document.querySelectorAll("[data-auth-view]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.authView = btn.dataset.authView;
      state.authError = null;
      state.authSuccess = null;
      render();
    });
  });

  // Login
  document.querySelector("#auth-login-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = fd.get("email")?.trim();
    const password = fd.get("password");
    if (!email || !password) { state.authError = "Please fill in all fields."; render(); return; }
    state.authError = null;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { state.authError = friendlyAuthError(error.message); render(); }
  });

  // Register
  document.querySelector("#auth-register-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const full_name = fd.get("full_name")?.trim();
    const email    = fd.get("email")?.trim();
    const password = fd.get("password");
    const confirm  = fd.get("confirm");
    if (!full_name || !email || !password || !confirm) { state.authError = "Please fill in all fields."; render(); return; }
    if (password !== confirm) { state.authError = "Passwords do not match."; render(); return; }
    if (password.length < 6)  { state.authError = "Password must be at least 6 characters."; render(); return; }
    state.authError = null;
    const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name } } });
    if (error) { state.authError = friendlyAuthError(error.message); render(); }
    else { state.authSuccess = "Account created! Check your email to confirm before signing in."; state.authView = "login"; render(); }
  });

  // Reset
  document.querySelector("#auth-reset-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = fd.get("email")?.trim();
    if (!email) { state.authError = "Please enter your email address."; render(); return; }
    state.authError = null;
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/`
    });
    if (error) { state.authError = friendlyAuthError(error.message); render(); }
    else { state.authSuccess = "Reset link sent! Check your inbox."; render(); }
  });
}

function friendlyAuthError(msg) {
  if (!msg) return "An unexpected error occurred.";
  if (/invalid login/i.test(msg)) return "Invalid email or password.";
  if (/already registered/i.test(msg) || /already exists/i.test(msg)) return "An account with this email already exists.";
  if (/invalid email/i.test(msg)) return "Please enter a valid email address.";
  if (/network/i.test(msg)) return "Network error. Please check your connection.";
  return msg;
}


function renderSidebar() {
  const nav = [
    ["workspace", "Workspace", "Daily table"],
    ["timer", "Timer", "Focus session"],
    ["calendar", "Calendar", "Memory"],
    ["analytics", "Analytics", "Progress stats"]
  ];
  return `
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">G</div>
        <div>
          <div class="brand-title">Gooaly</div>
          <div class="brand-subtitle">Private progress workspace</div>
        </div>
      </div>
      <nav class="nav">
        ${nav.map(([id, label, hint]) => `
          <button class="nav-button ${state.view === id ? "active" : ""}" data-view="${id}">
            <span>${navIcon(id)}${label}</span>
            <small>${hint}</small>
          </button>
        `).join("")}
      </nav>
      <div class="quick-panel">
        <h3>Quick Task</h3>
        <p>Add a task to today without leaving the current screen.</p>
        <button class="button primary" data-quick-task>+ Add task</button>
      </div>
      <div style="margin-top:auto; padding-top:12px; border-top:1px solid var(--line);">
        <div class="user-badge" style="margin-bottom:8px;">
          <span>Signed in as</span>
          <strong>${escapeHtml(state.user?.email || "")}</strong>
        </div>
        <button class="button" style="width:100%;" data-logout>Sign out</button>
      </div>
    </aside>
  `;
}

function navIcon(id) {
  return {
    workspace: `<span class="nav-icon grid-icon" aria-hidden="true"></span>`,
    timer: `<span class="nav-icon timer-icon" aria-hidden="true"></span>`,
    calendar: `<span class="nav-icon calendar-icon" aria-hidden="true"></span>`,
    analytics: `<span class="nav-icon analytics-icon" aria-hidden="true"></span>`
  }[id];
}

function renderTopbar() {
  const titles = {
    workspace: ["Daily Workspace", readableDate(todayKey)],
    timer: ["Focus Timer", "Track a session against a task"],
    calendar: ["Calendar Memory", "Browse past and future daily plans"],
    day: ["Day Review", readableDate(state.selectedDate)],
    analytics: ["Analytics", "Derived from tasks and focus sessions"]
  };
  const [title, subtitle] = titles[state.view] || ["", ""];
  return `
    <header class="topbar">
      <div style="display:flex; align-items:center; gap:12px; min-width:0;">
        <button class="button menu-toggle" data-sidebar-toggle aria-label="Toggle Navigation" style="padding:0 10px; min-height:36px;">☰</button>
        <div class="title-block">
          <h1>${title}</h1>
          <p>${subtitle}</p>
        </div>
      </div>
      <div class="top-actions">
        <span class="storage-status ${state.storage === "saved" ? "saved" : ""}" title="Storage status">${storageLabel()}</span>
        <div class="search-wrap">
          <span class="search-icon" aria-hidden="true"></span>
          <input class="search" data-search placeholder="Search tasks" value="${escapeHtml(state.search)}" />
        </div>

      </div>
    </header>
  `;
}

function renderCurrentView() {
  if (state.view === "timer") return renderTimer();
  if (state.view === "calendar") return renderCalendar();
  if (state.view === "day") return renderDayReview();
  if (state.view === "analytics") return renderAnalytics();
  return renderWorkspace();
}

function renderWorkspace() {
  const tasks = visibleTasks();
  const metrics = getMetrics(tasks);
  return `
    <section>
      ${renderMetrics(metrics)}
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2>Today's Plan</h2>
            <div class="subtle">${metrics.done} / ${metrics.total} complete</div>
          </div>
          <div class="toolbar">
            <div class="segmented">
              ${["today", "upcoming", "backlog"].map(tab => `
                <button class="${state.workspaceTab === tab ? "active" : ""}" data-tab="${tab}">${capitalize(tab)}</button>
              `).join("")}
            </div>
            <button class="button">Filter</button>
            <button class="button">Columns</button>
          </div>
        </div>
        ${tasks.length ? renderTaskTable(tasks, true) : `<div class="empty">No tasks in this view.</div>`}
        ${renderAddRow()}
      </div>
    </section>
  `;
}

function renderMetrics(metrics) {
  return `
    <div class="metric-grid">
      <div class="metric">
        <div class="metric-label">Completion</div>
        <div class="metric-value">${metrics.rate}%</div>
        <div class="metric-note"><div class="progress-bar"><span style="width:${metrics.rate}%"></span></div></div>
      </div>
      <div class="metric">
        <div class="metric-label">Tracked Today</div>
        <div class="metric-value">${formatHours(metrics.actual)}</div>
        <div class="metric-note">${metrics.actual} actual minutes</div>
      </div>
      <div class="metric">
        <div class="metric-label">Planned Load</div>
        <div class="metric-value">${formatHours(metrics.planned)}</div>
        <div class="metric-note">${metrics.planned} planned minutes</div>
      </div>
      <div class="metric">
        <div class="metric-label">Current Streak</div>
        <div class="metric-value">14</div>
        <div class="metric-note">Mock streak for frontend phase</div>
      </div>
    </div>
  `;
}

function renderTaskTable(tasks, actions) {
  return `
    <table class="task-table">
      <colgroup>
        <col style="width:48px" />
        <col />
        <col style="width:140px" />
        <col style="width:116px" />
        <col style="width:96px" />
        <col style="width:96px" />
        <col style="width:92px" />
        ${actions ? `<col style="width:190px" />` : ""}
      </colgroup>
      <thead>
        <tr>
          <th>#</th>
          <th>Task</th>
          <th>Category</th>
          <th>Priority</th>
          <th>Planned</th>
          <th>Actual</th>
          <th>Status</th>
          ${actions ? `<th>Actions</th>` : ""}
        </tr>
      </thead>
      <tbody>
        ${tasks.map((task, index) => `
          <tr>
            <td class="mono">${index + 1}</td>
            <td>
              <div class="task-name">${escapeHtml(task.title)}</div>
              <div class="task-note">${escapeHtml(task.note)}</div>
            </td>
            <td data-label="Category">${task.category}</td>
            <td data-label="Priority"><span class="pill ${task.priority.toLowerCase()}">${task.priority}</span></td>
            <td data-label="Planned" class="mono">${task.planned}m</td>
            <td data-label="Actual">
              ${actions ? `
                <div class="time-input-wrap">
                  <input class="actual-input mono" data-actual="${task.id}" type="number" min="0" step="5" value="${task.actual || 0}" aria-label="Actual minutes for ${escapeHtml(task.title)}" />
                  <span>m</span>
                </div>
              ` : `<span class="mono">${task.actual ? `${task.actual}m` : "-"}</span>`}
            </td>
            <td data-label="Status"><button class="status-toggle ${task.status === "done" ? "done" : ""}" data-toggle="${task.id}" title="Toggle completion">${task.status === "done" ? "✓" : ""}</button></td>
            ${actions ? `
              <td data-label="Actions">
                <div class="inline-actions">
                  <button class="button" data-start="${task.id}"><span class="button-icon timer-icon small" aria-hidden="true"></span>${state.timer.taskId === task.id && state.timer.running ? "Active" : "Start"}</button>
                  <button class="button" data-delete="${task.id}">Delete</button>
                </div>
              </td>
            ` : ""}
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function renderAddRow() {
  return `
    <form class="add-row" data-add-form>
      <input class="field" name="title" placeholder="+ Add new task" required />
      <select class="field" name="category">
        <option>Development</option>
        <option>Learning</option>
        <option>Fitness</option>
        <option>Personal</option>
        <option>Admin</option>
      </select>
      <select class="field" name="priority">
        <option>High</option>
        <option>Medium</option>
        <option>Low</option>
      </select>
      <input class="field" name="planned" type="number" min="5" step="5" value="30" />
      <input class="field" name="note" placeholder="Optional note" />
      <button class="button primary">Add</button>
    </form>
  `;
}

function renderTimer() {
  const activeTask = state.tasks.find(task => task.id === state.timer.taskId) || todayTasks()[0];
  const recent = todayTasks().slice(0, 5);
  return `
    <section class="two-col">
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2>Current Session</h2>
            <div class="subtle">${activeTask ? escapeHtml(activeTask.title) : "No task selected"}</div>
          </div>
          <span class="pill ${state.timer.running ? "active" : "todo"}">${state.timer.running ? "Running" : "Paused"}</span>
        </div>
        <div class="timer-face">
          <div class="timer-task">${activeTask ? `Task ID ${String(activeTask.id).slice(0, 8).toUpperCase()}` : "Choose a task from today"}</div>
          <div class="timer-clock">${formatClock(state.timer.seconds)}</div>
          <div class="timer-duration-setting">
            <label for="timer-duration-input">Duration:</label>
            <input id="timer-duration-input" type="number" min="1" max="180" value="${Math.round(state.timer.duration / 60)}" />
            <span>minutes</span>
          </div>
          <div class="timer-controls">
            <button class="button primary" data-timer-toggle><span class="button-icon timer-icon small light" aria-hidden="true"></span>${state.timer.running ? "Pause" : "Start"}</button>
            <button class="button" data-timer-reset><span class="button-icon reset-icon" aria-hidden="true"></span>Restart</button>
            <button class="button success" data-timer-finish>Finish Session</button>
          </div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-header">
          <h2>Today's Tasks</h2>
          <span class="subtle">Start timer from any row</span>
        </div>
        <div class="list">
          ${recent.map(task => `
            <button class="list-row" data-start="${task.id}">
              <span>
                <strong>${escapeHtml(task.title)}</strong><br />
                <small>${task.category} · ${task.planned}m planned</small>
              </span>
              <span class="pill ${task.status === "done" ? "done" : "todo"}">${task.status}</span>
            </button>
          `).join("")}
        </div>
      </div>
    </section>
  `;
}

function renderCalendar() {
  return `
    <section class="calendar-layout calendar-layout-full">
      <div class="panel">
        <div class="panel-header">
          <button class="button" data-month="-1">Prev</button>
          <h2>${monthLabel(state.calendarMonth)}</h2>
          <button class="button" data-month="1">Next</button>
        </div>
        <div class="calendar-grid">
          ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => `<div class="day-name">${day}</div>`).join("")}
          ${renderCalendarDays()}
        </div>
      </div>
    </section>
  `;
}

function renderDayReview() {
  const selectedTasks = state.tasks.filter(task => task.date === state.selectedDate);
  const metrics = getMetrics(selectedTasks);
  return `
    <section>
      <div class="panel">
        <div class="panel-header">
          <div>
            <button class="button" data-back-calendar>Back to Calendar</button>
          </div>
          <div>
            <h2>${readableDate(state.selectedDate)}</h2>
            <div class="subtle">${metrics.done} / ${metrics.total} complete · ${formatHours(metrics.actual)} tracked</div>
          </div>
        </div>
        ${selectedTasks.length ? `
          <div class="day-review-summary">
            <div>
              <div class="metric-label">Daily completion</div>
              <div class="metric-value">${metrics.rate}%</div>
            </div>
            <div>
              <div class="metric-label">Actual time</div>
              <div class="metric-value">${formatHours(metrics.actual)}</div>
            </div>
            <div>
              <div class="metric-label">Planned time</div>
              <div class="metric-value">${formatHours(metrics.planned)}</div>
            </div>
          </div>
          <div style="padding:0 16px 16px;">
            <div class="progress-bar"><span style="width:${metrics.rate}%"></span></div>
          </div>
          ${renderTaskTable(selectedTasks, true)}
        ` : `
          <div class="empty">Nothing planned for this day.</div>
        `}
        <div style="border-top: 1px solid var(--line); padding: 16px 16px 0;">
          <h3 style="margin: 0; font-size: 14px;">Add Task for this Day</h3>
        </div>
        ${renderAddRowDay()}
      </div>
    </section>
  `;
}

function renderAddRowDay() {
  return `
    <form class="add-row" data-add-form-day>
      <input class="field" name="title" placeholder="+ Add task to this day" required />
      <select class="field" name="category">
        <option>Development</option>
        <option>Learning</option>
        <option>Fitness</option>
        <option>Personal</option>
        <option>Admin</option>
      </select>
      <select class="field" name="priority">
        <option>High</option>
        <option>Medium</option>
        <option>Low</option>
      </select>
      <input class="field" name="planned" type="number" min="5" step="5" value="30" />
      <input class="field" name="note" placeholder="Optional note" />
      <button class="button primary">Add</button>
    </form>
  `;
}

function renderCalendarDays() {
  const year = state.calendarMonth.getFullYear();
  const month = state.calendarMonth.getMonth();
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = toKey(date);
    const tasks = state.tasks.filter(task => task.date === key);
    const metrics = getMetrics(tasks);
    const classes = [
      "day-cell",
      date.getMonth() !== month ? "muted" : "",
      key === state.selectedDate ? "selected" : "",
      key === todayKey ? "today" : ""
    ].join(" ");
    cells.push(`
      <button class="${classes}" data-date="${key}">
        <div class="day-top">
          <span>${date.getDate()}</span>
          <span>${metrics.total ? `${metrics.rate}%` : ""}</span>
        </div>
        <div>
          <div class="tiny-bar"><span style="width:${metrics.rate}%"></span></div>
          <small>${metrics.total ? `${metrics.done}/${metrics.total}` : "No tasks"}</small>
        </div>
      </button>
    `);
  }
  return cells.join("");
}

function renderAnalytics() {
  const tasks = rangeTasks();
  const metrics = getMetrics(tasks);
  const byCategory = categoryStats(tasks);
  const daily = lastDays(state.analyticsRange === "30d" ? 30 : state.analyticsRange === "14d" ? 14 : 7);
  return `
    <section>
      ${renderMetrics({ ...metrics, total: metrics.total || 1 })}
      <div class="analytics-grid">
        <div class="panel">
          <div class="panel-header">
            <h2>Hours Tracked</h2>
            <div class="segmented">
              ${["7d", "14d", "30d"].map(range => `
                <button class="${state.analyticsRange === range ? "active" : ""}" data-range="${range}">${range.toUpperCase()}</button>
              `).join("")}
            </div>
          </div>
          <div class="chart">
            ${daily.map(day => {
              const minutes = state.tasks.filter(task => task.date === day.key).reduce((sum, task) => sum + task.actual, 0);
              const height = Math.max(8, Math.min(100, minutes / 2));
              return `
                <div class="chart-col">
                  <div class="chart-bar" style="height:${height}%"></div>
                  <div class="chart-label">${day.label}</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <h2>Time Allocation</h2>
            <span class="subtle">By category</span>
          </div>
          <div class="bar-list">
            ${byCategory.map(item => `
              <div class="bar-item">
                <div class="bar-meta"><strong>${item.category}</strong><span>${item.percent}% · ${formatHours(item.minutes)}</span></div>
                <div class="progress-bar"><span style="width:${item.percent}%"></span></div>
              </div>
            `).join("")}
          </div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <h2>Recent Sessions</h2>
            <span class="subtle">Mock sessions from completed work</span>
          </div>
          <div class="list">
            ${tasks.filter(task => task.actual > 0).slice(0, 6).map(task => `
              <div class="list-row">
                <span><strong>${escapeHtml(task.title)}</strong><br /><small>${task.date} · ${task.category}</small></span>
                <span class="mono">${task.actual}m</span>
              </div>
            `).join("")}
          </div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <h2>Activity Heatmap</h2>
            <span class="subtle">Last 8 weeks</span>
          </div>
          <div class="heatmap">
            ${lastDays(56).map(day => {
              const minutes = state.tasks.filter(task => task.date === day.key).reduce((sum, task) => sum + task.actual, 0);
              const level = minutes > 120 ? 4 : minutes > 75 ? 3 : minutes > 25 ? 2 : minutes > 0 ? 1 : 0;
              return `<span class="heat ${level ? `l${level}` : ""}" title="${day.key}: ${minutes}m"></span>`;
            }).join("")}
          </div>
        </div>
      </div>
    </section>
  `;
}

function bindEvents() {
  // Mobile navigation toggles
  document.querySelector("[data-sidebar-toggle]")?.addEventListener("click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    render();
  });

  document.querySelector("[data-overlay-close]")?.addEventListener("click", () => {
    state.sidebarOpen = false;
    render();
  });

  document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      state.sidebarOpen = false; // close drawer on click
      render();
    });
  });

  document.querySelector("[data-search]")?.addEventListener("input", event => {
    state.search = event.target.value;
    render();
  });

  document.querySelectorAll("[data-tab]").forEach(button => {
    button.addEventListener("click", () => {
      state.workspaceTab = button.dataset.tab;
      render();
    });
  });

  document.querySelector("[data-add-form]")?.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    addTask({
      title: data.get("title"),
      category: data.get("category"),
      priority: data.get("priority"),
      planned: Number(data.get("planned")),
      note: data.get("note") || "No note"
    });
  });

  document.querySelectorAll("[data-toggle]").forEach(button => {
    button.addEventListener("click", () => toggleTask(button.dataset.toggle));
  });

  document.querySelectorAll("[data-actual]").forEach(input => {
    input.addEventListener("change", () => updateActualTime(input.dataset.actual, input.value));
  });

  document.querySelectorAll("[data-delete]").forEach(button => {
    button.addEventListener("click", () => {
      const deletedId = button.dataset.delete;
      if (state.timer.taskId === deletedId) {
        state.timer.running = false;
        state.timer.seconds = state.timer.duration;
        clearInterval(state.timer.interval);
      }
      deleteTask(deletedId);
    });
  });

  document.querySelectorAll("[data-start]").forEach(button => {
    button.addEventListener("click", () => {
      state.timer.taskId = button.dataset.start;
      state.timer.seconds = state.timer.duration;
      state.timer.running = true;
      startTicking();
      state.view = "timer";
      render();
    });
  });

  document.querySelector("[data-timer-toggle]")?.addEventListener("click", () => {
    state.timer.running = !state.timer.running;
    startTicking();
    render();
  });

  document.querySelector("[data-timer-reset]")?.addEventListener("click", () => {
    state.timer.seconds = state.timer.duration;
    state.timer.running = false;
    startTicking();
    render();
  });

  document.querySelector("[data-timer-finish]")?.addEventListener("click", finishTimerSession);

  document.querySelector("#timer-duration-input")?.addEventListener("change", event => {
    const mins = Math.max(1, Math.min(180, Math.round(Number(event.target.value) || 25)));
    state.timer.duration = mins * 60;
    if (!state.timer.running) {
      state.timer.seconds = state.timer.duration;
    }
    render();
  });

  document.querySelector("[data-add-form-day]")?.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    addTaskToDate(state.selectedDate, {
      title: data.get("title"),
      category: data.get("category"),
      priority: data.get("priority"),
      planned: Number(data.get("planned")),
      note: data.get("note") || "No note"
    });
  });

  document.querySelectorAll("[data-month]").forEach(button => {
    button.addEventListener("click", () => {
      state.calendarMonth.setMonth(state.calendarMonth.getMonth() + Number(button.dataset.month));
      render();
    });
  });

  document.querySelectorAll("[data-date]").forEach(button => {
    button.addEventListener("click", () => {
      state.selectedDate = button.dataset.date;
      state.view = "day";
      render();
    });
  });

  document.querySelector("[data-back-calendar]")?.addEventListener("click", () => {
    state.view = "calendar";
    render();
  });

  document.querySelectorAll("[data-range]").forEach(button => {
    button.addEventListener("click", () => {
      state.analyticsRange = button.dataset.range;
      render();
    });
  });

  document.querySelector("[data-quick-task]")?.addEventListener("click", () => {
    state.view = "workspace";
    render();
    setTimeout(() => document.querySelector('input[name="title"]')?.focus(), 0);
  });

  document.querySelector("[data-logout]")?.addEventListener("click", async () => {
    clearInterval(state.timer.interval);
    await supabase.auth.signOut();
    state.tasks = [];
    state.timer.taskId = null;
    state.timer.running = false;
    state.timer.seconds = state.timer.duration;
    state.view = "workspace";
  });
}

function getTomorrowKey() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return toKey(tomorrow);
}

async function addTask(input) {
  const tabDate = state.workspaceTab === "upcoming" ? getTomorrowKey() : todayKey;
  const row = {
    user_id: state.user.id,
    title: String(input.title).trim(),
    note: String(input.note || "No note").trim(),
    category: input.category,
    priority: input.priority,
    planned: input.planned || 30,
    actual: 0,
    status: "todo",
    date: tabDate,
    completed_at: null
  };
  const { data, error } = await supabase.from("tasks").insert(row).select().single();
  if (error) { console.error("addTask:", error); return; }
  state.tasks.unshift(rowToTask(data));
  state.workspaceTab = tabDate === todayKey ? "today" : state.workspaceTab;
  updateStorageStatus();
  render();
}

async function addTaskToDate(date, input) {
  const row = {
    user_id: state.user.id,
    title: String(input.title).trim(),
    note: String(input.note || "No note").trim(),
    category: input.category,
    priority: input.priority,
    planned: input.planned || 30,
    actual: 0,
    status: "todo",
    date: date,
    completed_at: null
  };
  const { data, error } = await supabase.from("tasks").insert(row).select().single();
  if (error) { console.error("addTaskToDate:", error); return; }
  state.tasks.unshift(rowToTask(data));
  updateStorageStatus();
  render();
}

async function toggleTask(id) {
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;
  const newStatus = task.status === "done" ? "todo" : "done";
  const update = { status: newStatus, completed_at: null, date: task.date, original_date: task.originalDate || null };
  if (newStatus === "done") {
    update.completed_at = nowTime();
    if (task.date < todayKey) {
      update.original_date = task.date;
      update.date = todayKey;
    }
  } else {
    if (task.originalDate) {
      update.date = task.originalDate;
      update.original_date = null;
    }
  }
  const { error } = await supabase.from("tasks").update(update).eq("id", id);
  if (error) { console.error("toggleTask:", error); return; }
  Object.assign(task, {
    status: newStatus,
    completedAt: update.completed_at,
    date: update.date,
    originalDate: update.original_date
  });
  render();
}

async function updateActualTime(id, value) {
  const actual = Math.max(0, Math.round(Number(value) || 0));
  const { error } = await supabase.from("tasks").update({ actual }).eq("id", id);
  if (error) { console.error("updateActualTime:", error); return; }
  const task = state.tasks.find(item => item.id === id);
  if (task) task.actual = actual;
  render();
}

async function deleteTask(id) {
  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) { console.error("deleteTask:", error); return; }
  state.tasks = state.tasks.filter(task => task.id !== id);
  render();
}

async function finishTimerSession() {
  const task = state.tasks.find(item => item.id === state.timer.taskId);
  if (task) {
    const spent = Math.max(1, Math.round((state.timer.duration - state.timer.seconds) / 60));
    const newActual = task.actual + spent;
    const { error } = await supabase.from("tasks").update({ actual: newActual }).eq("id", task.id);
    if (!error) task.actual = newActual;
  }
  state.timer.running = false;
  state.timer.seconds = state.timer.duration;
  startTicking();
  render();
}

function startTicking() {
  clearInterval(state.timer.interval);
  if (!state.timer.running) return;
  state.timer.interval = setInterval(() => {
    state.timer.seconds = Math.max(0, state.timer.seconds - 1);
    if (state.timer.seconds === 0) {
      finishTimerSession();
      return;
    }
    document.querySelector(".timer-clock")?.replaceChildren(document.createTextNode(formatClock(state.timer.seconds)));
  }, 1000);
}

function visibleTasks() {
  const q = state.search.toLowerCase().trim();
  let tasks = state.tasks.filter(task => {
    if (state.workspaceTab === "today") return task.date === todayKey;
    if (state.workspaceTab === "upcoming") return task.date > todayKey;
    return task.status !== "done" && task.date < todayKey;
  });
  if (q) tasks = tasks.filter(task => `${task.title} ${task.note} ${task.category}`.toLowerCase().includes(q));
  return tasks;
}

function todayTasks() {
  return state.tasks.filter(task => task.date === todayKey);
}

function rangeTasks() {
  const days = Number.parseInt(state.analyticsRange, 10);
  const keys = new Set(lastDays(days).map(day => day.key));
  return state.tasks.filter(task => keys.has(task.date));
}

function getMetrics(tasks) {
  const total = tasks.length;
  const done = tasks.filter(task => task.status === "done").length;
  const planned = tasks.reduce((sum, task) => sum + task.planned, 0);
  const actual = tasks.reduce((sum, task) => sum + task.actual, 0);
  return { total, done, planned, actual, rate: total ? Math.round((done / total) * 100) : 0 };
}

function categoryStats(tasks) {
  const total = tasks.reduce((sum, task) => sum + task.actual, 0) || 1;
  const map = new Map();
  tasks.forEach(task => map.set(task.category, (map.get(task.category) || 0) + task.actual));
  return [...map.entries()]
    .map(([category, minutes]) => ({ category, minutes, percent: Math.round((minutes / total) * 100) }))
    .sort((a, b) => b.minutes - a.minutes)
    .filter(item => item.minutes > 0);
}

function lastDays(count) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(`${todayKey}T00:00:00`);
    date.setDate(date.getDate() - (count - index - 1));
    return { key: toKey(date), label: date.toLocaleDateString("en-US", { weekday: "short" }) };
  });
}

function toKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function readableDate(key) {
  return new Date(`${key}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
}

function monthLabel(date) {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function formatHours(minutes) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function nowTime() {
  return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function storageLabel() {
  return "Synced to cloud";
}

function updateStorageStatus() {
  const badge = document.querySelector(".storage-status");
  if (!badge) return;
  badge.textContent = "Synced";
  badge.classList.add("saved");
}

// ─── Load user tasks from Supabase ───────────────────────────
async function loadUserTasks() {
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) { console.error("loadUserTasks:", error); return; }
  state.tasks = (data || []).map(rowToTask);
}

// ─── App Entry Point ─────────────────────────────────────────

// Show the loading spinner immediately
render();

if (supabase) {
  // Listen for future auth state changes (sign-in, sign-out, token refresh)
  supabase.auth.onAuthStateChange(async (event, session) => {
    try {
      // Skip INITIAL_SESSION — we handle that explicitly below with getSession()
      if (event === "INITIAL_SESSION") return;

      state.user = session?.user ?? null;
      state.authLoading = false;

      if (state.user) {
        await loadUserTasks();
      } else {
        state.tasks = [];
        clearInterval(state.timer.interval);
        state.timer.running = false;
        state.timer.taskId = null;
      }
      render();
    } catch (err) {
      console.error("onAuthStateChange error:", err);
      state.authLoading = false;
      render();
    }
  });

  // Explicitly check the existing session on page load
  (async function initSession() {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        console.error("getSession error:", error);
      }
      state.user = data?.session?.user ?? null;
      state.authLoading = false;

      if (state.user) {
        await loadUserTasks();
      }
    } catch (err) {
      console.error("Session init error:", err);
      state.authLoading = false;
    }
    render();
  })();
} else {
  // Supabase failed to initialize — stop the loading spinner
  state.authLoading = false;
  state.authError = "Could not connect to authentication service.";
  render();
}
