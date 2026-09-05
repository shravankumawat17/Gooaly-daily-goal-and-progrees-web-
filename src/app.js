// ─── Local storage backend ───────────────────────────────────
// This app is fully local. There is no cloud, no database, and no
// accounts. Task data is saved two ways, so it survives a refresh
// no matter how the app is opened:
//   1) Primary: data/gooaly-state.json on this computer, written by
//      the local server (server.js) at /api/state — only available
//      when you run `node server.js`.
//   2) Backup: the browser's own localStorage, which always works
//      even if the server isn't running.

const API_STATE = "/api/state";
const STORAGE_KEY = "gooaly-state";
let usingServer = false; // becomes true once the local server responds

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

// Normalize a stored task into the shape the UI expects.
function normalizeTask(task) {
  return {
    id: task.id,
    title: task.title,
    note: task.note || "No note",
    category: task.category,
    priority: task.priority,
    planned: task.planned,
    actual: task.actual,
    status: task.status,
    date: task.date,
    originalDate: task.originalDate || null,
    completedAt: task.completedAt || null
  };
}

// Generate a unique local id for a new task.
function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `t${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

// ─── App State ───────────────────────────────────────────────
const state = {
  loading: true,       // true while the first load from disk is in flight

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
  storage: "saving",
  tasks: []
};


function render() {
  const app = document.querySelector("#app");
  if (!app) return;  // DOM not ready yet

  try {
    // ── Loading state: show spinner while data loads from disk ──
    if (state.loading) {
      app.innerHTML = `<div class="auth-loading">Loading…</div>`;
      return;
    }

    // ── Render the full app shell ──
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
        <div class="user-badge">
          <span>${usingServer ? "Saved on this computer" : "Saved in this browser"}</span>
          <strong>${usingServer ? "data/gooaly-state.json" : "run node server.js for a file"}</strong>
        </div>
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
        <span class="storage-status ${storageIsSaved() ? "saved" : ""}" title="Storage status">${storageLabel()}</span>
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
}

function getTomorrowKey() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return toKey(tomorrow);
}

function addTask(input) {
  const tabDate = state.workspaceTab === "upcoming" ? getTomorrowKey() : todayKey;
  const task = {
    id: newId(),
    title: String(input.title).trim(),
    note: String(input.note || "No note").trim(),
    category: input.category,
    priority: input.priority,
    planned: input.planned || 30,
    actual: 0,
    status: "todo",
    date: tabDate,
    originalDate: null,
    completedAt: null
  };
  state.tasks.unshift(task);
  state.workspaceTab = tabDate === todayKey ? "today" : state.workspaceTab;
  render();
  persistState();
}

function addTaskToDate(date, input) {
  const task = {
    id: newId(),
    title: String(input.title).trim(),
    note: String(input.note || "No note").trim(),
    category: input.category,
    priority: input.priority,
    planned: input.planned || 30,
    actual: 0,
    status: "todo",
    date: date,
    originalDate: null,
    completedAt: null
  };
  state.tasks.unshift(task);
  render();
  persistState();
}

function toggleTask(id) {
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;
  const newStatus = task.status === "done" ? "todo" : "done";
  if (newStatus === "done") {
    task.completedAt = nowTime();
    if (task.date < todayKey) {
      task.originalDate = task.date;
      task.date = todayKey;
    }
  } else {
    task.completedAt = null;
    if (task.originalDate) {
      task.date = task.originalDate;
      task.originalDate = null;
    }
  }
  task.status = newStatus;
  render();
  persistState();
}

function updateActualTime(id, value) {
  const actual = Math.max(0, Math.round(Number(value) || 0));
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;
  task.actual = actual;
  render();
  persistState();
}

function deleteTask(id) {
  state.tasks = state.tasks.filter(task => task.id !== id);
  render();
  persistState();
}

function finishTimerSession() {
  const task = state.tasks.find(item => item.id === state.timer.taskId);
  if (task) {
    const spent = Math.max(1, Math.round((state.timer.duration - state.timer.seconds) / 60));
    task.actual = task.actual + spent;
  }
  state.timer.running = false;
  state.timer.seconds = state.timer.duration;
  startTicking();
  render();
  if (task) persistState();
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

function storageIsSaved() {
  return state.storage === "file" || state.storage === "browser";
}

function storageLabel() {
  switch (state.storage) {
    case "saving":  return "Saving…";
    case "file":    return "Saved to file";
    case "browser": return "Saved in browser";
    case "error":   return "Not saved!";
    default:        return "Saved";
  }
}

function updateStorageStatus() {
  const badge = document.querySelector(".storage-status");
  if (!badge) return;
  badge.textContent = storageLabel();
  badge.classList.toggle("saved", storageIsSaved());
}

// ─── Local persistence ───────────────────────────────────────
// Primary store: data/gooaly-state.json on disk, via the local
// server (server.js). Backup store: the browser's localStorage, so
// your data survives a refresh even when the server isn't running.

function readLocalTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return Array.isArray(data?.tasks) ? data.tasks.map(normalizeTask) : null;
  } catch (error) {
    console.error("readLocalTasks:", error);
    return null;
  }
}

function writeLocalTasks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ tasks: state.tasks }));
    return true;
  } catch (error) {
    console.error("writeLocalTasks:", error);
    return false;
  }
}

async function loadTasks() {
  // 1) Try the local server (the on-disk JSON file) first.
  try {
    const response = await fetch(API_STATE, { cache: "no-store" });
    if (!response.ok) throw new Error(`Load failed (${response.status})`);
    const data = await response.json();
    const serverTasks = Array.isArray(data?.tasks) ? data.tasks.map(normalizeTask) : [];
    usingServer = true;

    // If the file is empty but the browser holds data (e.g. the app was
    // used before the server was started), keep that data and write it
    // back to the file so nothing is lost.
    const localTasks = readLocalTasks();
    if (serverTasks.length === 0 && localTasks && localTasks.length > 0) {
      state.tasks = localTasks;
      await persistState();
      return;
    }

    state.tasks = serverTasks;
    writeLocalTasks();          // keep a browser backup in sync
    state.storage = "file";
    return;
  } catch (error) {
    // 2) Server not reachable — fall back to the browser copy.
    console.warn("Local server not reachable; using browser storage.", error);
    usingServer = false;
    const localTasks = readLocalTasks();
    state.tasks = localTasks || [];
    state.storage = "browser";
  }
}

async function persistState() {
  state.storage = "saving";
  updateStorageStatus();

  // Always write the browser copy first. This is what guarantees your
  // data survives a refresh regardless of how the app is being served.
  const savedLocal = writeLocalTasks();

  // Best effort: also write to the on-disk file via the local server.
  try {
    const response = await fetch(API_STATE, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tasks: state.tasks })
    });
    if (!response.ok) throw new Error(`Save failed (${response.status})`);
    usingServer = true;
    state.storage = "file";
  } catch (error) {
    // Not fatal — the data is still safe in the browser backup.
    usingServer = false;
    state.storage = savedLocal ? "browser" : "error";
  }
  updateStorageStatus();
}

// ─── App Entry Point ─────────────────────────────────────────

// Show the loading spinner immediately
render();

(async function init() {
  await loadTasks();
  state.loading = false;
  render();
})();
