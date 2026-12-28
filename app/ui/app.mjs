import {
  defaults, modes, modeEvent, colors, uid, load, newTimer, remaining, nextMode,
  prettyDuration, clockLabel, dateKey, parseDateKey, addDays, rangeFor, matchesRange, sum, completedRounds,
  shortDate, fullDate, clockTime, chartBuckets, finishEstimate, todoistEstimate, csvReport,
  dailyTask, tasksForDay, updateTaskDay
} from './model.mjs';
import { unlockSound, playAlarm, startAmbient, stopAmbient } from './sound.mjs';
import { createCloudModel } from './cloud-model.mjs';
import { logExtraFocus, restoreSharedRound, updateRoundCheckpoint } from './round-sync.mjs';
import { createFirebaseCloud } from './firebase-cloud.mjs';
import { firebaseConfig } from './firebase-config.mjs';

const native = window.stillpoint;
const mobile = native?.platform === 'android';
const firebase = native?.firebaseVault && native?.firebaseFetch ? createFirebaseCloud(firebaseConfig, native.firebaseVault,
  async (url, options) => {
    const result = await native.firebaseFetch({ url, method: options.method, headers: options.headers, body: options.body });
    return new Response(result.body || null, { status: result.status });
  }) : null;
const legacyKey = 'stillpoint-v1';
const activeProfileKey = 'focus-active-profile';
const deviceKey = 'focus-device-id';
const deviceId = localStorage.getItem(deviceKey) || uid();
localStorage.setItem(deviceKey, deviceId);
let profileKey = localStorage.getItem(activeProfileKey) || legacyKey;
let state = load({ getItem: () => localStorage.getItem(profileKey) });
let cloudModel = createCloudModel(state);
const $ = (selector, root = document) => root.querySelector(selector);
const dialog = $('#dialog');
const welcome = $('#welcome');
const shell = $('#shell');
let cloudAccessPending = false;
let googleAttempt;
let view = 'focus';
let period = 'week';
let anchor = new Date();
let taskDate = '';
let lastToday = '';
let projectFilter = '';
let compact = false;
let credentials = { todoist: false, webhook: false, persistent: false };
let settingsTab = 'timer';
let dueToast;
let delivering = false;
let reminderMark = '';
let lastPaint = '';
let importItems = [];
let cloudAccount = null;
let cloudPersistent = false;
let cloudSyncing = false;
let cloudError = '';
let cloudWake;
let lastNativeAlarm = '';
let lastNativeTheme;
const syncInFlight = new Set();
const reportPeriods = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']];

const paths = {
  timer: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l2 1M9 2h6m-3 0v4m6 1 1.5-1.5"/>',
  chart: '<path d="M4 4v15h16M8 15v-3m4 3V8m4 7V5m4 10v-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-.5 2.2-2 .9-2-.8-2 2 .8 2-.9 2L1.5 12l1.9.7.9 2-.8 2 2 2 2-.8 2 .9.5 2.2H13l.6-2.2 2-.9 2 .8 2-2-.8-2 .9-2 2.1-.7v-2l-2.1-.6-.9-2 .8-2-2-2-2 .8-2-.9L13 3h-3Z" transform="translate(1 0) scale(.96 1)"/>',
  minimize: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 10v5h5"/>',
  maximize: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2.3 6M4 5v6h6"/>',
  skip: '<path d="m5 5 10 7-10 7V5Zm13 1v12"/>',
  play: '<path d="m8 5 11 7-11 7V5Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  squarecheck: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  edit: '<path d="m13 6 5 5M5 19l4-.8 11-11a2 2 0 0 0-3-3l-11 11L5 19Z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="2.5"/>',
  inbox: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 13h5l1.5 2h3l1.5-2h5"/>',
  folder: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/>',
  up: '<path d="M12 19V5m-5 5 5-5 5 5"/>',
  down: '<path d="M12 5v14m-5-5 5 5 5-5"/>',
  link: '<path d="M9 15l6-6m-5 8-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2-3 2-2a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0"/>'
};
const icon = name => '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || '') + '</svg>';
const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const attr = escape;
const todayKey = () => dateKey(new Date());
const selectedTaskDate = () => taskDate || todayKey();
const tasksForDate = () => tasksForDay(state, selectedTaskDate(), todayKey());
function activeTask(tasks = tasksForDate()) {
  return tasks.find(task => task.id === state.active && !task.done) || tasks.find(task => !task.done);
}
const projectById = id => state.projects.find(project => project.id === id);
const safeColor = (color, fallback = colors[0]) => /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
const option = (value, label, current) =>
  '<option value="' + attr(value) + '"' + (value === current ? ' selected' : '') + '>' + escape(label) + '</option>';
const iconButton = (action, label, picture, id = '', className = '') =>
  '<button type="button" class="icon-button ' + className + '" data-action="' + action + '" data-id="' +
  attr(id) + '" title="' + attr(label) + '" aria-label="' + attr(label) + '">' + icon(picture) + '</button>';
const button = (action, label, picture = '', className = 'secondary', id = '') =>
  '<button type="button" class="button ' + className + '" data-action="' + action + '" data-id="' +
  attr(id) + '">' + (picture ? icon(picture) : '') + '<span>' + escape(label) + '</span></button>';

function persist({ capture = true } = {}) {
  if (capture && cloudModel.capture()) planCloudSync(1200);
  try { localStorage.setItem(profileKey, JSON.stringify(state)); }
  catch { toast('Could not save on this device. Check available storage.'); }
  updateNativeAlarm();
}

function updateNativeAlarm() {
  if (!mobile) return;
  const { timer, settings } = state;
  const alarm = [timer.id, timer.mode, timer.deadline, timer.total,
    settings.reminder, settings.reminderMinutes, settings.notifications];
  const signature = alarm.join('|');
  if (signature !== lastNativeAlarm) {
    lastNativeAlarm = signature;
    void native.updateAlarm(...alarm).catch(() => { lastNativeAlarm = ''; });
  }
}

function toast(message) {
  if (!welcome.hidden) {
    $('#welcome-feedback').textContent = message;
    return;
  }
  const element = dialog.open ? $('.modal-feedback', dialog) : $('#toast');
  document.querySelectorAll('#toast.visible, .modal-feedback.visible').forEach(item => item.classList.remove('visible'));
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(dueToast);
  dueToast = setTimeout(() => element.classList.remove('visible'), 5000);
}

function theme() {
  const { settings, timer } = state;
  const dark = settings.theme === 'dark' ||
    (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ||
    (settings.darkRunning && timer.deadline);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.mode = timer.mode;
  document.documentElement.style.setProperty('--mode-custom', safeColor({
    focus: settings.accent, short: settings.shortAccent, long: settings.longAccent
  }[timer.mode]));
  if (mobile && lastNativeTheme !== Boolean(dark)) {
    lastNativeTheme = Boolean(dark);
    void native.setTheme(lastNativeTheme).catch(() => {});
  }
}

function sidebar() {
  const items = [['focus', 'Focus room', 'timer'], ['reports', 'Reports', 'chart'], ['templates', 'Templates', 'layers']];
  $('#nav').innerHTML = items.map(([id, label, picture]) =>
    '<button type="button" class="nav-button' + (view === id && !(id === 'reports' && projectFilter) ? ' active' : '') +
    '" data-action="view" aria-label="' + label + '" data-id="' + id + '" ' + (view === id && !(id === 'reports' && projectFilter) ? 'aria-current="page"' : '') +
    '>' + icon(picture) + '<span>' + label + '</span></button>').join('');
  $('#sidebar-projects').innerHTML = '<div class="sidebar-heading"><span>Projects</span>' +
    iconButton('project-new', 'New project', 'plus') + '</div>' +
    (state.projects.length ? state.projects.map(project =>
      '<button type="button" class="nav-button project-nav' + (view === 'reports' && projectFilter === project.id ? ' active' : '') +
      '" data-action="project-view" data-id="' + attr(project.id) + '"><i class="dot" style="--dot:' +
      safeColor(project.color) + '"></i><span>' + escape(project.name) + '</span></button>').join('') :
      '<button type="button" class="nav-button empty-project" data-action="project-new">' + icon('plus') +
      '<span>New project</span></button>');
}

function renderHeader() {
  const project = projectById(projectFilter);
  let heading = 'Focus room';
  let detail = fullDate(new Date());
  if (view === 'reports') { heading = project?.name || 'Focus reports'; detail = project ? 'Project activity' : 'Focus history and project totals'; }
  if (view === 'templates') { heading = 'Task templates'; detail = 'Save a queue and use it again'; }
  const headerIcon = mobile && view === 'focus' ? '<img class="app-logo" src="assets/icon.png" alt="">' :
    icon(view === 'focus' ? 'calendar' : (view === 'reports' ? 'chart' : 'layers'));
  $('#topbar').innerHTML = '<div class="page-title"><div class="today">' + headerIcon +
    '<span>' + escape(detail) + '</span></div><h1>' + escape(heading) +
    '</h1></div><div class="top-actions">' +
    (view === 'reports'
      ? (mobile ? iconButton('project-menu', 'Projects', 'folder') :
        (project ? button('project-edit', 'Edit project', 'edit', 'secondary', project.id) : '')) + button('export', 'Export', 'download')
      : view === 'templates' ? button('template-new', 'New template', 'plus', 'primary')
        : iconButton('compact', 'Compact timer', 'minimize', '', 'top-compact') +
          button('task-new', 'New task', 'plus', 'primary top-new')) + '</div>';
}

function timerPanel() {
  const timer = state.timer;
  const ticks = Array.from({ length: 60 }, (_, index) =>
    '<i class="' + (index % 5 === 0 ? 'major' : '') + '" style="--i:' + index + '"></i>').join('');
  return '<section class="panel timer-panel" aria-label="Focus timer">' +
    '<div class="timer-top"><div class="modes" role="group" aria-label="Timer mode">' +
    Object.entries(modes).map(([mode, label]) =>
      '<button type="button" data-action="mode" data-id="' + mode + '" aria-pressed="' +
      (mode === timer.mode) + '">' + label + '</button>').join('') + '</div>' +
    iconButton(compact ? 'compact' : 'settings', compact ? 'Expand window' : 'Timer settings', compact ? 'maximize' : 'settings', '', 'timer-settings') +
    '</div><div class="dial" id="dial"><div class="dial-ticks" aria-hidden="true">' + ticks +
    '</div><div class="dial-track" aria-hidden="true"></div><div class="dial-core"><span class="dial-caption" id="timer-caption"></span>' +
    '<div class="digits" id="timer-digits" role="timer" aria-live="off"></div>' +
    '<span class="dial-round" id="timer-round"></span></div></div>' +
    '<div class="timer-controls">' + iconButton('reset', 'Reset timer', 'reset') +
    '<button type="button" class="button start" data-action="toggle" id="toggle-timer"></button>' +
    iconButton('skip', 'Skip to next round', 'skip') + '</div>' +
    '<button type="button" class="button text-button timer-restart" data-action="restart-round" id="restart-round" hidden>Start new round</button>' +
    '<div class="timer-context" id="timer-context"></div></section>';
}

function paintTimer() {
  const timer = state.timer;
  const now = Date.now();
  const left = remaining(timer, now);
  const digits = $('#timer-digits');
  if (!digits) return;
  const text = clockLabel(left);
  const started = Boolean(timer.deadline);
  const task = timer.context ? timer.context.taskName : activeTask()?.title;
  const round = timer.mode === 'focus'
    ? 'Round ' + (state.round % state.settings.interval + 1) + ' of ' + state.settings.interval
    : (timer.mode === 'short' ? 'Take a breather' : 'Time to recharge');
  const label = started ? 'In progress' : (timer.started ? 'Paused' : (timer.mode === 'focus' ? 'Ready to focus' : 'Ready for a break'));
  const action = started ? 'Pause' : timer.started ? 'Resume' : ('Start ' + (timer.mode === 'focus' ? 'focus' : 'break'));
  const context = timer.mode === 'focus'
    ? (task || 'Choose a task to track your focus')
    : (activeTask() ? 'Up next: ' + activeTask().title : 'Your next focus round is up after the break');
  const paint = [text, label, round, action, context].join('|');
  if (lastPaint !== paint) {
    digits.textContent = text;
    $('#timer-caption').textContent = label;
    $('#timer-round').textContent = round;
    $('#toggle-timer').innerHTML = icon(started ? 'pause' : 'play') + '<span>' + action + '</span>';
    $('#restart-round').hidden = started || !timer.started;
    $('#timer-context').innerHTML = icon(timer.mode === 'focus' ? 'squarecheck' : 'timer') + '<span>' + escape(context) + '</span>';
    document.title = (timer.started ? text + ' · ' : '') + 'Focus';
    lastPaint = paint;
  }
  $('#dial').style.setProperty('--sweep', Math.min(359.9, (1 - left / timer.total) * 360) + 'deg');
}

function taskQueue() {
  const date = selectedTaskDate();
  const isToday = date === todayKey();
  const dayTasks = tasksForDate();
  const active = activeTask(dayTasks);
  const openCount = dayTasks.filter(task => !task.done).length;
  const tasks = state.settings.completedLast
    ? [...dayTasks].sort((a, b) => Number(a.done) - Number(b.done)) : dayTasks;
  const rows = tasks.map(task => {
    const project = projectById(task.project);
    const details = [
      project && '<i class="dot" style="--dot:' + safeColor(project.color) + '"></i>' + escape(project.name),
      task.due && escape(task.due),
      task.repeatDaily && 'Daily'
    ].filter(Boolean);
    return '<div class="task-row ' + (active?.id === task.id ? 'current ' : '') + (task.done ? 'complete' : '') + '">' +
      '<button type="button" class="task-check' + (task.done ? ' checked' : '') + '" data-action="task-check" data-id="' +
      attr(task.id) + '" aria-pressed="' + task.done + '" aria-label="' +
      attr((task.done ? 'Reopen ' : 'Complete ') + task.title) + '">' + (task.done ? icon('check') : '') + '</button>' +
      '<button class="task-name" type="button" data-action="' + (task.done ? 'task-edit' : 'task-select') + '" data-id="' +
      attr(task.id) + '" title="' + attr(task.notes || task.title) + '"><strong>' + escape(task.title) + '</strong>' +
      (details.length ? '<span class="task-meta">' + details.join(' · ') + '</span>' : '') + '</button>' +
      '<span class="task-count" title="Completed / estimated focus rounds">' + task.actual + '<span>/</span>' + task.estimate + '</span>' +
      iconButton('task-edit', 'Edit ' + task.title, 'more', task.id) + '</div>';
  }).join('');
  const timer = isToday ? state.timer : { mode: 'focus', remaining: state.settings.focus * 60_000 };
  const estimate = finishEstimate(dayTasks, timer, Date.now(), isToday ? state.round : 0, state.settings);
  const datePicker = '<div class="queue-date" role="group" aria-label="Task queue date">' +
    iconButton('task-date-back', 'Previous day', 'left') +
    '<input id="task-queue-date" type="date" aria-label="Task date" value="' + attr(date) + '">' +
    iconButton('task-date-forward', 'Next day', 'right') + button('task-date-today', 'Today') + '</div>';
  const content = state.settings.hidden
    ? '<div class="queue-empty"><span class="empty-symbol">' + icon('eye') + '</span><strong>Tasks are hidden</strong>' +
      button('hide-tasks', 'Show tasks') + '</div>'
    : (tasks.length ? '<div class="task-list">' + rows + '</div>' :
      '<div class="queue-empty"><span class="empty-symbol">' + icon('squarecheck') +
      '</span><strong>No tasks for this date</strong></div>') +
      '<button type="button" class="add-task-inline" data-action="task-new">' + icon('plus') + ' Add a task</button>';
  return '<section class="panel queue"><div class="section-header"><div><h2>Task queue</h2><p>' +
    openCount + (openCount === 1 ? ' task open' : ' tasks open') + '</p></div>' +
    iconButton('task-tools', 'Task queue options', 'more') + '</div>' + datePicker + '<div class="queue-content">' + content +
    '</div><div class="queue-footer"><div><span>Rounds left</span><strong>' + estimate.left +
    '</strong></div><div><span>' + (isToday ? 'Estimated finish' : 'Estimated time') + '</span><strong>' + (estimate.left
      ? (isToday ? escape(clockTime(new Date(estimate.end), state.settings.use24h)) : estimate.minutes + ' min') : '—') +
    '</strong></div></div></section>';
}

function barChart(buckets, className = '') {
  const max = Math.max(60, ...buckets.map(bucket => bucket.seconds));
  const today = dateKey(new Date());
  return '<div class="chart ' + className + '" aria-label="Focus time chart">' + buckets.map(bucket => {
    const tooltip = bucket.label + ' · ' + prettyDuration(bucket.seconds);
    const ratio = Math.round(bucket.seconds / max * 100);
    return '<div class="chart-group' + (today === bucket.key ? ' today-bar' : '') + '" title="' + attr(tooltip) +
      '" aria-label="' + attr(tooltip) + '"><div class="chart-track"><i style="--fill:' + ratio + '%"></i></div><span>' +
      escape(bucket.label) + '</span></div>';
  }).join('') + '</div>';
}

function activity() {
  const range = rangeFor('week', new Date(), state.settings.weekStart);
  const entries = matchesRange(state.history, range);
  const total = sum(entries);
  const rounds = completedRounds(entries);
  return '<section class="panel weekly"><div class="section-header"><div><h2>This week</h2><p>' +
    escape(shortDate(range.start)) + ' – ' + escape(shortDate(addDays(range.end, -1))) +
    '</p></div>' + button('view', 'View reports', 'arrow', 'text-button', 'reports') +
    '</div><div class="week-bottom"><div class="week-total"><strong>' + prettyDuration(total) +
    '</strong><span>' + rounds + (rounds === 1 ? ' round focused' : ' rounds focused') + '</span></div>' +
    barChart(chartBuckets('week', range, entries), 'small-chart') + '</div></section>';
}

function cadence() {
  const done = state.round % state.settings.interval;
  const label = state.settings.interval - done;
  const pips = Array.from({ length: state.settings.interval }, (_, i) => '<i class="' + (i < done ? 'lit' : '') + '"></i>').join('');
  const text = state.timer.mode === 'long' ? 'Long break is ready' :
    label + (label === 1 ? ' round until your long break' : ' rounds until your long break');
  return '<section class="panel cadence"><div class="section-header"><div><h2>Focus cycle</h2><p>' + escape(text) +
    '</p></div><span class="cadence-icon">' + icon('timer') + '</span></div><div class="cycle-track" aria-hidden="true">' +
    pips + '</div><div class="cycle-label"><span>' + done + ' complete</span><span>' + state.settings.interval + ' rounds</span></div></section>';
}

function reportView() {
  const range = rangeFor(period, anchor, state.settings.weekStart);
  const entries = matchesRange(state.history, range, projectFilter);
  const total = sum(entries);
  const rounds = completedRounds(entries);
  const extraTime = sum(entries.filter(item => item.complete === false));
  const seenDays = new Set(entries.map(item => dateKey(new Date(item.end))));
  let heading = shortDate(range.start) + ' – ' + shortDate(addDays(range.end, -1)) + ', ' + range.end.getFullYear();
  if (period === 'day') heading = fullDate(range.start);
  if (period === 'year') heading = String(range.start.getFullYear());
  if (period === 'month') heading = range.start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const groups = new Map();
  for (const item of entries) {
    const key = item.projectId || 'none';
    const stored = groups.get(key) || { name: projectById(key)?.name || item.projectName || 'Unassigned', color: projectById(key)?.color, seconds: 0 };
    stored.seconds += item.seconds;
    groups.set(key, stored);
  }
  const projectOptions = option('', 'All projects', projectFilter) +
    state.projects.map(project => option(project.id, project.name, projectFilter)).join('') +
    option('none', 'Unassigned', projectFilter);
  const projects = [...groups.values()].sort((a, b) => b.seconds - a.seconds)
    .map(item => '<div class="report-project"><div><span><i class="dot" style="--dot:' + safeColor(item.color, '#777b71') +
      '"></i>' + escape(item.name) + '</span><strong>' + prettyDuration(item.seconds) + '</strong></div>' +
      '<div class="report-track"><i style="--fill:' + Math.round(item.seconds * 100 / total) + '%;--bar:' +
      safeColor(item.color, '#777b71') + '"></i></div></div>').join('');
  const history = [...entries].sort((a, b) => b.end - a.end).map(item =>
    '<tr><td>' + escape(shortDate(new Date(item.end)) + ' · ' + clockTime(new Date(item.end), state.settings.use24h)) +
    '</td><td>' + escape(item.taskName || 'Untitled focus') + '</td><td>' + escape(item.projectName || '—') +
    '</td><td>' + prettyDuration(item.seconds, item.complete === false) + '</td><td>' +
    (item.complete === false ? 'Extra time' : 'Completed') + '</td></tr>').join('');
  return '<div class="report-toolbar"><div class="segments" role="group" aria-label="Report period">' +
    reportPeriods.map(([id, label]) => '<button type="button" data-action="period" data-id="' + id +
      '" aria-pressed="' + (id === period) + '">' + label + '</button>').join('') + '</div>' +
    '<label><span class="sr-only">Filter by project</span><select id="report-project">' + projectOptions + '</select></label></div>' +
    '<div class="report-stats">' + [[prettyDuration(total, true), 'Focus time'], [rounds, 'Focus rounds'],
      [prettyDuration(extraTime, true), 'Extra time'],
      [seenDays.size, 'Active days']].map(([amount, label]) =>
      '<div class="panel stat"><span>' + label + '</span><strong>' + amount + '</strong></div>').join('') + '</div>' +
    '<div class="reports-grid"><section class="panel report-card"><div class="section-header"><div><h2>Focus time</h2><p>' +
    escape(heading) + '</p></div><div class="period-arrows">' + iconButton('range-back', 'Previous period', 'left') +
    iconButton('range-forward', 'Next period', 'right') + '</div></div>' +
    barChart(chartBuckets(period, range, entries)) + '</section><section class="panel report-card project-card">' +
    '<div class="section-header"><div><h2>By project</h2><p>Time in this period</p></div></div>' +
    (projects || '<p class="inline-empty">No focus time in this period.</p>') +
    '</section></div><section class="panel history"><div class="section-header"><div><h2>Session history</h2><p>' +
    entries.length + (entries.length === 1 ? ' session' : ' sessions') + '</p></div></div>' +
    (history ? '<div class="table-wrap"><table><thead><tr><th scope="col">Finished</th><th scope="col">Task</th><th scope="col">Project</th><th scope="col">Focus time</th><th scope="col">Round status</th></tr></thead><tbody>' +
      history + '</tbody></table></div>' : '<p class="inline-empty">No focus sessions in this period.</p>') + '</section>';
}

function templateView() {
  if (!state.templates.length) return '<section class="panel template-empty"><span class="empty-symbol">' +
    icon('layers') + '</span><h2>No templates yet</h2><p>Save tasks from your queue as a template to reuse them later.</p>' +
    button('template-new', 'Create a template', 'plus', 'primary') + '</section>';
  return '<div class="template-grid">' + state.templates.map(template =>
    '<article class="panel template-card"><div class="section-header"><span class="empty-symbol">' + icon('layers') +
    '</span>' + iconButton('template-edit', 'Edit ' + template.name, 'more', template.id) + '</div><h2>' +
    escape(template.name) + '</h2><ul>' + template.tasks.map(task => '<li>' + escape(task.title) + '</li>').join('') +
    '</ul>' + button('template-use', 'Add to queue', 'plus', 'secondary', template.id) + '</article>').join('') + '</div>';
}

function render() {
  lastToday = todayKey();
  theme();
  if (!welcome.hidden) return;
  document.body.classList.toggle('compact', compact);
  renderHeader();
  sidebar();
  $('#view').innerHTML = view === 'focus' || compact
    ? '<div class="dashboard">' + timerPanel() + taskQueue() + activity() + cadence() + '</div>'
    : (view === 'reports' ? reportView() : templateView());
  lastPaint = '';
  paintTimer();
}

function contextForTimer(timer = state.timer) {
  if (timer.context) return timer.context;
  const task = activeTask();
  const project = projectById(task?.project);
  return {
    taskId: task?.id || '', taskName: task?.title || '', projectId: project?.id || '', projectName: project?.name || '',
    ...(task ? { taskDate: selectedTaskDate() } : {})
  };
}

function recordEvent(type, when, timer = state.timer) {
  if (!native || !credentials.webhook) return;
  const context = contextForTimer(timer);
  state.webOutbox.push({
    event_id: uid(), type, round: modeEvent[timer.mode], task: context.taskName || null,
    project: context.projectName || null, session_start: new Date(timer.started || when).toISOString(),
    session_end: type === 'start' ? null : new Date(when).toISOString(),
    seconds: type === 'start' ? 0 : Math.max(0, Math.round((when - timer.segmentStart) / 1000))
  });
}

async function deliverEvents() {
  if (!native || !credentials.webhook || delivering) return;
  delivering = true;
  try {
    while (state.webOutbox.length) {
      const event = state.webOutbox[0];
      const sent = await native.webhook(event);
      if (!sent) break;
      state.webOutbox = state.webOutbox.filter(candidate => candidate.event_id !== event.event_id);
      persist();
    }
  } catch (error) {
    toast(error.message + ' Events will retry automatically.');
  } finally { delivering = false; }
}

function startTimer(now = Date.now(), paint = true) {
  const timer = state.timer;
  if (timer.deadline) return;
  const resumed = timer.started && updateRoundCheckpoint(state, timer, deviceId, 'released', now);
  if (!timer.started) {
    timer.started = now;
    timer.context = contextForTimer(timer);
  }
  timer.segmentStart = now;
  timer.deadline = now + timer.remaining;
  if (timer.mode === 'focus') startAmbient(state.settings.ambient, state.settings.ambientVolume);
  recordEvent('start', now);
  persist();
  if (resumed) planCloudSync(0);
  void deliverEvents();
  if (paint) { theme(); paintTimer(); }
}

function pauseTimer(now = Date.now()) {
  const timer = state.timer;
  if (!timer.deadline) return;
  if (now >= timer.deadline) { completeTimer(timer.deadline); return; }
  recordEvent('pause', now);
  timer.remaining = remaining(timer, now);
  timer.deadline = 0;
  timer.pausedAt = now;
  updateRoundCheckpoint(state, timer, deviceId, 'paused', now);
  stopAmbient();
  persist();
  planCloudSync(0);
  void deliverEvents();
  theme();
  paintTimer();
}

function startNewRound() {
  const timer = state.timer;
  if (timer.deadline || !timer.started) return;
  const now = Date.now();
  const logged = logExtraFocus(state, timer, now, contextForTimer(timer));
  updateRoundCheckpoint(state, timer, deviceId, 'released', now);
  state.timer = newTimer(timer.mode, state.settings);
  reminderMark = '';
  unlockSound();
  startTimer(now, false);
  planCloudSync(0);
  render();
  if (logged) toast('Elapsed focus time recorded in Reports as extra time.');
}

function setMode(mode, count = state.round) {
  if (!Object.hasOwn(modes, mode)) return;
  const timer = state.timer;
  const now = Date.now();
  if (timer.deadline) pauseTimer(now);
  const logged = state.timer === timer && logExtraFocus(state, timer, now, contextForTimer(timer));
  if (state.timer === timer) state.round = count;
  updateRoundCheckpoint(state, timer, deviceId, 'released', now);
  state.timer = newTimer(mode, state.settings);
  reminderMark = '';
  persist();
  if (logged) planCloudSync(0);
  render();
  if (logged) toast('Elapsed focus time recorded in Reports as extra time.');
}

function completeTimer(end) {
  const timer = state.timer;
  if (!timer.deadline) return;
  updateRoundCheckpoint(state, timer, deviceId, 'released', end);
  stopAmbient();
  recordEvent('finish', end, timer);
  let completedTask;
  if (timer.mode === 'focus' && !state.history.some(item => item.id === timer.id)) {
    const context = contextForTimer(timer);
    state.history.push({ id: timer.id, start: timer.started, end, seconds: timer.total / 1000, ...context });
    state.round++;
    const definition = state.tasks.find(item => item.id === context.taskId);
    if (definition) {
      const date = context.taskDate || dateKey(new Date(timer.started));
      const progress = definition.repeatDaily && state.taskDays.find(day => day.taskId === definition.id && day.date === date);
      const task = definition.repeatDaily ? dailyTask(definition, date, progress) : definition;
      updateTaskProgress(task, { actual: task.actual + 1 });
      if (state.settings.autoCheck && !task.done && task.actual >= task.estimate) {
        changeCompletion(task, true);
        completedTask = task;
      }
    }
  }
  const next = nextMode(timer.mode, state.round, state.settings.interval);
  state.timer = newTimer(next, state.settings);
  reminderMark = '';
  if (state.settings.notifications && native) {
    void native.notify(timer.mode === 'focus' ? 'Focus round complete' : 'Break complete',
      timer.mode === 'focus' ? modes[next] + ' is ready.' : 'Your next focus round is ready.',
      timer.id + ':finish').catch(() => {});
  }
  toast(timer.mode === 'focus' ? 'Focus round complete' : 'Break complete');
  playAlarm(state.settings.alarm, state.settings.alarmVolume, state.settings.repeats);
  const auto = (next === 'focus' ? state.settings.autoFocus : state.settings.autoBreak);
  if (auto) startTimer(Date.now(), false);
  persist();
  render();
  void deliverEvents();
  if (completedTask) void syncTodoist(completedTask);
}

function tick() {
  if (!welcome.hidden) return;
  const timer = state.timer;
  if (timer.deadline && timer.deadline <= Date.now()) {
    completeTimer(timer.deadline);
    return;
  }
  if (timer.deadline && state.settings.reminder !== 'off') {
    const every = state.settings.reminderMinutes * 60_000;
    const left = remaining(timer);
    const passed = timer.total - left;
    const slot = state.settings.reminder === 'last' ? (left <= every && timer.total > every ? 1 : 0) : Math.floor(passed / every);
    const key = timer.id + ':' + slot;
    if (slot && key !== reminderMark) {
      reminderMark = key;
      if (state.settings.notifications && native) {
        void native.notify(modes[timer.mode] + ' reminder', clockLabel(left) + ' remaining',
          timer.id + ':reminder:' + slot).catch(() => {});
      }
    }
  }
  if (view === 'focus' && !dialog.open && todayKey() !== lastToday) render();
  else paintTimer();
}

function showDialog(title, body, { wide = false, caption = '' } = {}) {
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = '<div class="modal-top"><div><h2 id="dialog-title">' + escape(title) + '</h2>' +
    (caption ? '<p>' + escape(caption) + '</p>' : '') + '</div>' +
    iconButton('dialog-close', 'Close dialog', 'close') + '</div>' + body +
    '<div class="modal-feedback" role="status" aria-live="polite"></div>';
  if (!dialog.open) dialog.showModal();
  const focus = $('[data-autofocus]', dialog);
  if (focus) focus.focus();
}

function form(id, contents, label = 'Save', extra = '') {
  return '<form id="' + id + '">' + contents + '<div class="modal-footer">' + extra +
    button('dialog-close', 'Cancel') + '<button class="button primary" type="submit">' + escape(label) +
    '</button></div></form>';
}

const labeled = (name, field, className = '') => '<label class="field ' + className + '"><span>' + name + '</span>' + field + '</label>';
const input = (name, value, attributes = '') => '<input name="' + name + '" value="' + attr(value) + '" ' + attributes + '>';
const number = (name, value, min, max) => input(name, value, 'type="number" step="1" min="' + min + '" max="' + max + '" required');
const select = (name, choices, value) => '<select name="' + name + '">' +
  choices.map(([id, label]) => option(id, label, value)).join('') + '</select>';
const check = (name, label, checked) => '<label class="switch-row"><span>' + label + '</span><input type="checkbox" name="' + name +
  '"' + (checked ? ' checked' : '') + '><i></i></label>';

function taskDialog(id) {
  const task = state.tasks.find(item => item.id === id);
  const original = task || { title: '', estimate: 1, project: '', notes: '' };
  const date = task?.scheduledDate || selectedTaskDate();
  const footer = task?.repeatDaily
    ? button('daily-task-delete-ask', 'Delete daily task', '', 'danger push', id)
    : task ? button('task-delete', 'Delete', '', 'danger push', id) : '';
  const order = task ? '<div class="move-row">' + button('task-move-up', 'Move up', 'up', 'secondary', id) +
    button('task-move-down', 'Move down', 'down', 'secondary', id) + '</div>' : '';
  showDialog(task ? 'Edit task' : 'New task', form('task-form',
    '<input type="hidden" name="id" value="' + attr(id || '') + '">' +
    labeled('Task name', input('title', original.title, 'data-autofocus required maxlength="180" placeholder="What will you work on?"')) +
    '<div class="field-pair">' + labeled('Scheduled date', input('scheduledDate', date, 'type="date" required')) +
    labeled('Estimated focus rounds', number('estimate', original.estimate, 1, 99)) + '</div>' +
    (task?.todoistId ? '' : check('repeatDaily', 'Repeat daily', original.repeatDaily)) +
    (task?.repeatDaily ? '<p class="modal-note">Edits apply to the daily task across all dates.</p>' : '') +
    labeled('Project', select('project', [['', 'No project'], ...state.projects.map(project => [project.id, project.name])], original.project)) +
    labeled('Notes', '<textarea name="notes" maxlength="4000" rows="3" placeholder="Add a note">' +
    escape(original.notes) + '</textarea>') + order, task ? 'Save changes' : 'Add task', footer));
}

function updateTaskProgress(task, patch) {
  if (task.occurrenceDate) updateTaskDay(state, task.id, task.occurrenceDate, patch);
  Object.assign(task, patch);
}

function changeCompletion(task, done) {
  updateTaskProgress(task, { done });
  if (task.todoistId) task.pending = uid();
  if (done && state.active === task.id) state.active = activeTask()?.id || '';
}

async function syncTodoist(task, feedback = false) {
  if (!native || !task?.todoistId || !task.pending || syncInFlight.has(task.id)) return;
  if (!credentials.todoist) {
    if (feedback) toast('Todoist sync is pending. Add your API token in Settings.');
    return;
  }
  syncInFlight.add(task.id);
  if (typeof task.pending !== 'string') {
    task.pending = uid();
    persist();
  }
  const requestId = task.pending;
  let success = false;
  try {
    await native.setTodoist(task.todoistId, task.done, requestId);
    if (task.pending === requestId) {
      task.pending = false;
      persist();
    }
    success = true;
  } catch (error) {
    if (feedback) toast('Todoist sync is pending. ' + error.message);
  } finally {
    syncInFlight.delete(task.id);
  }
  if (success && task.pending && state.tasks.includes(task)) void syncTodoist(task, feedback);
}

function taskTools() {
  const tools = [
    ...(mobile ? [['project-menu', 'Projects', 'folder']] : []),
    ['view', 'Use a template', 'layers', 'templates'],
    ['template-new', 'Save queue as a template', 'layers'],
    ['todoist-import', 'Import from Todoist', 'download'],
    ['hide-tasks', state.settings.hidden ? 'Show tasks' : 'Hide tasks', 'eye'],
    ['clear-actual-ask', 'Reset completed rounds on tasks', 'reset'],
    ['clear-finished-ask', 'Clear completed tasks', 'check'],
    ['clear-all-ask', 'Clear all tasks', 'inbox']
  ];
  showDialog('Task queue options', '<div class="menu-list">' + tools.map(([action, label, picture, id]) =>
    button(action, label, picture, 'secondary', id)).join('') + '</div>');
}

function projectMenu() {
  const projects = state.projects.map(project => button('project-edit', project.name, 'edit', 'secondary', project.id));
  showDialog('Projects', '<div class="menu-list">' + button('project-new', 'New project', 'plus', 'primary') +
    projects.join('') + '</div>');
}

function projectDialog(id) {
  const project = projectById(id);
  const color = project?.color || colors[state.projects.length % colors.length];
  const swatches = colors.includes(color) ? colors : [color, ...colors];
  showDialog(project ? 'Edit project' : 'New project', form('project-form',
    '<input type="hidden" name="id" value="' + attr(id || '') + '">' +
    labeled('Project name', input('name', project?.name || '', 'data-autofocus required maxlength="60" placeholder="e.g. Writing"')) +
    '<fieldset class="swatches"><legend>Project colour</legend>' + swatches.map(value =>
      '<label><input type="radio" name="color" aria-label="' + value + '" value="' + value + '"' +
      (value === color ? ' checked' : '') + '><i style="--dot:' + value + '"></i></label>').join('') + '</fieldset>',
    project ? 'Save changes' : 'Create project',
    project ? button('project-delete-ask', 'Delete', '', 'danger push', id) : ''));
}

function templateDialog(id) {
  const template = state.templates.find(item => item.id === id);
  const tasks = template?.tasks || tasksForDate();
  if (!template && !tasks.length) {
    showDialog('Create a template', '<p class="modal-note">Add at least one task to your queue to start a template.</p>' +
      '<div class="modal-footer">' + button('task-new', 'Add a task', 'plus', 'primary') + '</div>');
    return;
  }
  const choices = tasks.map((task, index) =>
    '<label class="choose-row"><input type="checkbox" name="member" value="' + (template ? index : attr(task.id)) +
    '"' + (template || !task.done ? ' checked' : '') + '><span>' + escape(task.title) + '</span>' +
    '<small>' + task.estimate + (task.estimate === 1 ? ' round' : ' rounds') + '</small></label>').join('');
  showDialog(template ? 'Edit template' : 'Save as template', form('template-form',
    '<input type="hidden" name="id" value="' + attr(id || '') + '">' +
    labeled('Template name', input('name', template?.name || '', 'data-autofocus required maxlength="80" placeholder="e.g. Morning routine"')) +
    '<div class="choose-list" aria-label="Tasks in this template">' + choices + '</div>',
    template ? 'Save changes' : 'Save template',
    template ? button('template-delete-ask', 'Delete', '', 'danger push', id) : ''));
}

function confirmDialog(title, description, action, id = '') {
  showDialog(title, '<p class="modal-note">' + escape(description) + '</p><div class="modal-footer">' +
    button('dialog-close', 'Cancel') + button(action, 'Confirm', '', 'danger solid', id) + '</div>');
}

function exportDialog() {
  showDialog('Export focus history', form('export-form',
    labeled('Include', select('scope', [['filtered', 'Current view'], ['all', 'All focus history']], 'filtered')) +
    labeled('Delimiter', select('delimiter', [['comma', 'Comma'], ['tab', 'Tab']], 'comma')), 'Save CSV'));
}

const cloudDialogOpen = () => dialog.open && settingsTab === 'cloud' && Boolean($('#cloud-settings', dialog));

function googleControls(link = false) {
  if (!native?.googleSignIn) return '';
  return button('cloud-google', link ? 'Link Google account' : 'Continue with Google', '', 'secondary google-sign-in') +
    '<button type="button" class="button text-button" data-action="cloud-google-cancel" hidden>Cancel Google sign-in</button>';
}

function cloudAccessForm(startup = false) {
  if (cloudAccount) {
    return '<p class="modal-note">Open the verification link sent to <strong>' + escape(cloudAccount.email) +
      '</strong>, then return to Focus.</p><div class="connect-actions cloud-actions">' +
      button('cloud-confirm-email', 'I verified my email', 'check', 'primary') +
      button('cloud-resend', 'Resend email') + button('cloud-sign-out', 'Sign out') + '</div>';
  }
  const fields = labeled('Email address', input('email', '', 'type="email" required autocomplete="username" maxlength="254"')) +
    labeled('Password', input('password', '', 'type="password" autocomplete="current-password" maxlength="4096"'));
  const alternatives = button('cloud-register', 'Create account') + button('cloud-reset', 'Set or reset password');
  if (!startup) return form('firebase-login-form', fields, 'Sign in', alternatives + googleControls());
  return '<form id="firebase-login-form">' + fields +
    '<button class="button primary welcome-submit" type="submit">Sign in</button>' +
    '<div class="welcome-actions">' + alternatives + '</div>' +
    googleControls() +
    button('cloud-local', 'Continue offline', '', 'text-button welcome-offline') + '</form>';
}

function showWelcome() {
  if (dialog.open) dialog.close();
  shell.hidden = true;
  welcome.hidden = false;
  $('#welcome-title').textContent = cloudAccount ? 'Verify your email' : 'Sign in to Focus';
  $('#welcome-access').innerHTML = cloudAccessForm(true);
  $('#welcome-feedback').textContent = '';
  $('#welcome-title').focus();
  theme();
}

function openWorkspace() {
  if (welcome.hidden) return;
  welcome.hidden = true;
  $('#welcome-access').replaceChildren();
  $('#welcome-feedback').textContent = '';
  shell.hidden = false;
  render();
  tick();
  updateNativeAlarm();
  if (state.timer.mode === 'focus' && state.timer.deadline) startAmbient(state.settings.ambient, state.settings.ambientVolume);
  void deliverEvents();
  void syncPending();
}

function cloudSettings() {
  let content;
  if (!firebase) {
    content = '<p class="modal-note">Cloud sync requires the Focus Firebase configuration in this build.</p>';
  } else if (cloudAccount?.verified) {
    content = '<div class="connect-section"><div class="connect-heading"><h3>Focus account</h3></div>' +
      '<p>' + escape(cloudAccount.email) + '</p><p id="cloud-status" role="status"></p>' +
      '<div class="connect-actions cloud-actions">' + button('cloud-sync', 'Sync now', 'reset') +
      button('cloud-sign-out', 'Sign out') + googleControls(true) + '</div></div>' +
      (cloudPersistent ? '' : '<p class="modal-note">Focus couldn’t save this sign-in. Sign in again after restarting the app.</p>');
  } else {
    content = cloudAccessForm();
  }
  return '<section id="cloud-settings" aria-label="Cloud sync">' + content + '</section>';
}

function updateCloudStatus() {
  const text = $('#cloud-status', dialog);
  if (!text || !cloudAccount) return;
  const pending = Object.keys(state.sync?.pending || {}).length;
  const last = state.sync?.lastSuccess;
  text.textContent = cloudSyncing ? 'Syncing…' : cloudError || (pending ? 'Local changes are waiting to sync.' :
    (last ? 'Last synced ' + new Date(last).toLocaleString() : 'Ready to sync'));
  text.classList.toggle('cloud-error', Boolean(cloudError && !cloudSyncing));
  const syncButton = $('[data-action="cloud-sync"]', dialog);
  if (syncButton) syncButton.disabled = cloudSyncing;
}

function useProfile(key) {
  if (profileKey === key) return;
  persist({ capture: false });
  if (state.timer.deadline && mobile) {
    void native.updateAlarm(state.timer.id, state.timer.mode, 0, state.timer.total, 'off', 0, false).catch(() => {});
  }
  stopAmbient();
  localStorage.setItem(activeProfileKey, key);
  profileKey = key;
  state = load({ getItem: () => localStorage.getItem(profileKey) });
  cloudModel = createCloudModel(state);
  lastNativeAlarm = '';
  updateNativeAlarm();
  render();
}

async function connectCloud(status) {
  cloudPersistent = status.persistent;
  cloudAccount = status.account;
  cloudError = '';
  if (cloudAccount?.verified) {
    const owner = cloudAccount.id;
    const key = 'focus-profile:' + owner;
    if (!localStorage.getItem(key)) {
      const legacy = localStorage.getItem(legacyKey);
      const oldState = load({ getItem: () => legacy });
      const claimed = localStorage.getItem('focus-legacy-owner');
      if (legacy && (!claimed || claimed === owner) && (!oldState.sync || oldState.sync.owner === owner)) {
        localStorage.setItem(key, legacy);
        localStorage.setItem('focus-legacy-owner', owner);
      }
    }
    useProfile(key);
    cloudModel.attach(owner);
    if (!state.roundCheckpoint && state.timer.started && !state.timer.deadline) {
      const pausedAt = state.timer.pausedAt || Date.now();
      updateRoundCheckpoint(state, state.timer, deviceId, 'paused', pausedAt);
      cloudModel.capture();
    }
    if (state.sync.backend !== 'firebase') {
      state.sync.backend = 'firebase';
      state.sync.cursor = '';
      state.sync.lastSuccess = 0;
    }
    if (restoreSharedRound(state, deviceId)) {
      stopAmbient();
      reminderMark = '';
      render();
    }
    persist({ capture: false });
    planCloudSync(0);
    openWorkspace();
  } else if (!welcome.hidden) {
    showWelcome();
  }
  if (cloudDialogOpen()) settingsDialog('cloud');
}

async function returnToSignIn(status) {
  cloudAccount = status.account;
  cloudPersistent = status.persistent;
  clearTimeout(cloudWake);
  showWelcome();
  useProfile('focus-guest');
  if (compact) await compactWindow();
}

async function withCloudAccess(action) {
  if (cloudAccessPending) return;
  cloudAccessPending = true;
  try { await action(); }
  finally { cloudAccessPending = false; }
}

function updateGoogleControls(pending) {
  for (const control of document.querySelectorAll('[data-action="cloud-google"]')) control.disabled = pending;
  for (const control of document.querySelectorAll('[data-action="cloud-google-cancel"]')) control.hidden = !pending;
}

async function openGoogleSignIn() {
  const link = Boolean(cloudAccount?.verified);
  const nativeGoogle = native.googleSignIn;
  let key;
  updateGoogleControls(true);
  try {
    key = await nativeGoogle.open(firebaseConfig);
    googleAttempt = key;
    toast('Complete Google sign-in in your browser, then return to Focus.');
    while (googleAttempt === key) {
      const result = await nativeGoogle.take(key);
      if (googleAttempt !== key || result?.cancelled) return;
      if (result?.expired) throw new Error('Google sign-in expired. Try again.');
      if (result?.idToken || result?.accessToken) {
        await connectCloud(await firebase.signInWithGoogle(result, link));
        if (link) toast('Google account linked to this Focus profile.');
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 600));
    }
  } finally {
    googleAttempt = undefined;
    if (key) await nativeGoogle.cancel(key).catch(() => {});
    updateGoogleControls(false);
  }
}

function planCloudSync(delay) {
  if (!cloudAccount?.verified) return;
  clearTimeout(cloudWake);
  cloudWake = setTimeout(() => { void runCloudSync(); }, delay);
}

async function runCloudSync() {
  if (!cloudAccount?.verified || cloudSyncing || !state.sync || state.sync.owner !== cloudAccount.id) return;
  const account = cloudAccount;
  cloudSyncing = true;
  updateCloudStatus();
  let renderedChange = false;
  try {
    const pending = Object.values(state.sync.pending).slice(0, 90);
    for (let offset = 0; offset < pending.length && cloudAccount === account; offset += 6) {
      const chunk = pending.slice(offset, offset + 6);
      const results = await Promise.allSettled(chunk.map(item => firebase.push(account.id, item.id, item.payload)));
      if (cloudAccount !== account) return;
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') cloudModel.acknowledge(chunk[index]);
      });
      persist({ capture: false });
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    }
    if (cloudAccount !== account) return;
    let more;
    do {
      const cursor = state.sync.cursor;
      const page = await firebase.pull(account.id, cursor);
      if (cloudAccount !== account) return;
      if (page.more && page.cursor === cursor) throw new Error('Firestore repeated a page of sync records.');
      if (cloudModel.applyPage(page)) renderedChange = true;
      persist({ capture: false });
      more = page.more;
    } while (more);
    if (restoreSharedRound(state, deviceId)) {
      stopAmbient();
      reminderMark = '';
      renderedChange = true;
    }
    cloudError = '';
    state.sync.lastSuccess = Date.now();
    persist({ capture: false });
    if (Object.keys(state.sync.pending).length) planCloudSync(1800);
  } catch (error) {
    if (cloudAccount !== account) return;
    cloudError = error.message;
    const status = await firebase.status().catch(() => null);
    if (status && !status.account && cloudAccount === account) {
      await returnToSignIn(status);
      toast('Sign in again to resume cloud sync.');
    }
  } finally {
    cloudSyncing = false;
    if (renderedChange && cloudAccount === account) {
      if (!state.timer.started && state.timer.total !== state.settings[state.timer.mode] * 60_000) {
        state.timer = newTimer(state.timer.mode, state.settings);
        persist({ capture: false });
      }
      render();
    }
    updateCloudStatus();
    if (cloudAccount !== account) planCloudSync(0);
  }
}

function settingsDialog(tab = settingsTab) {
  settingsTab = tab;
  const s = state.settings;
  const tabs = '<div class="segments setting-tabs" role="group" aria-label="Settings section">' +
    [['timer', 'Timer'], ['sound', 'Sound'], ['appearance', 'Appearance'], ['integrations', 'Integrations'], ['cloud', 'Cloud sync']]
      .map(([id, label]) => '<button type="button" data-action="setting-tab" data-id="' + id + '" aria-pressed="' +
        (id === tab) + '">' + label + '</button>').join('') + '</div>';
  let fields;
  if (tab === 'timer') {
    fields = '<div class="field-triplet">' + labeled('Focus minutes', number('focus', s.focus, 1, 180)) +
      labeled('Short break', number('short', s.short, 1, 90)) + labeled('Long break', number('long', s.long, 1, 120)) +
      '</div>' + labeled('Rounds before a long break', number('interval', s.interval, 1, 12)) +
      check('autoBreak', 'Automatically start breaks', s.autoBreak) + check('autoFocus', 'Automatically start focus rounds', s.autoFocus) +
      check('autoCheck', 'Complete tasks when they reach their estimate', s.autoCheck) +
      check('completedLast', 'Move completed tasks to the bottom', s.completedLast) +
      check('notifications', mobile ? 'Timer notifications' : 'Desktop notifications', s.notifications) +
      (mobile ? '<div class="cloud-actions">' + button('timer-precision', 'Android timer permissions', 'settings') + '</div>' : '') +
      '<div class="field-pair">' + labeled('Reminder', select('reminder', [['off', 'Off'], ['every', 'Every interval'], ['last', 'Before the end']], s.reminder)) +
      labeled('Reminder minutes', number('reminderMinutes', s.reminderMinutes, 1, 60)) + '</div>';
  } else if (tab === 'sound') {
    fields = '<div class="field-pair">' + labeled('Alarm sound', select('alarm',
      [['none', 'None'], ['bell', 'Bell'], ['bird', 'Bird'], ['digital', 'Digital'], ['kitchen', 'Kitchen'], ['wood', 'Wood']], s.alarm)) +
      labeled('Alarm repeats', number('repeats', s.repeats, 1, 5)) + '</div>' +
      labeled('Alarm volume', input('alarmVolume', s.alarmVolume, 'type="range" min="0" max="100"')) +
      button('preview-alarm', 'Play sample', 'play') +
      labeled('Focus sound', select('ambient', [['none', 'None'], ['fast', 'Fast ticking'], ['slow', 'Slow ticking'],
        ['white', 'White noise'], ['brown', 'Brown noise']], s.ambient)) +
      labeled('Focus sound volume', input('ambientVolume', s.ambientVolume, 'type="range" min="0" max="100"'));
  } else if (tab === 'appearance') {
    fields = '<div class="field-pair">' + labeled('Theme', select('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], s.theme)) +
      labeled('Clock format', select('use24h', [['false', '12-hour'], ['true', '24-hour']], String(s.use24h))) + '</div>' +
      check('darkRunning', 'Use dark mode while the timer runs', s.darkRunning) +
      labeled('Start of week', select('weekStart', [['1', 'Monday'], ['6', 'Saturday'], ['0', 'Sunday']], String(s.weekStart))) +
      '<div class="field-triplet">' + labeled('Focus colour', input('accent', s.accent, 'type="color"')) +
      labeled('Short break colour', input('shortAccent', s.shortAccent, 'type="color"')) +
      labeled('Long break colour', input('longAccent', s.longAccent, 'type="color"')) + '</div>';
  } else if (tab === 'cloud') {
    showDialog('Settings', tabs + cloudSettings(), { wide: true });
    updateCloudStatus();
    return;
  } else {
    const body = native ? '<form id="connect-form" autocomplete="off"><div class="connect-section"><div class="connect-heading"><h3>Todoist</h3>' +
      '<span>' + (credentials.todoist ? 'Token saved' : 'Disconnected') + '</span></div><p>Import tasks and sync completion changes back to Todoist.</p>' +
      labeled('API token', input('token', '', 'type="password" autocomplete="off" placeholder="' +
        (credentials.todoist ? 'Enter a new token to replace it' : 'Paste your Todoist API token') + '"')) +
      '<div class="connect-actions">' + button('todoist-help', 'Find your token', 'link') +
      (credentials.todoist ? button('disconnect-todoist', 'Disconnect') : '') + '</div></div>' +
      '<div class="connect-section"><div class="connect-heading"><h3>Webhook</h3><span>' +
      (credentials.webhook ? 'URL saved' : 'Disconnected') + '</span></div>' +
      '<p>Send start, pause and finish events to an HTTPS endpoint. Events include the current task and project names.</p>' +
      labeled('Webhook URL', input('webhook', '', 'type="url" autocomplete="off" placeholder="' +
        (credentials.webhook ? 'Enter a new URL to replace it' : 'https://hooks.example.com/…') + '"')) +
      '<div class="connect-actions">' + (credentials.webhook ? button('test-webhook', 'Send test', 'play') +
        button('disconnect-webhook', 'Disconnect') : '') + '</div></div>' +
      (credentials.persistent ? '' : '<p class="modal-note">Without an unlocked OS keyring, connections are kept for this app session.</p>') +
      '<div class="modal-footer">' + button('dialog-close', 'Close') +
      '<button class="button primary" type="submit">Save connections</button></div></form>' :
      '<p class="modal-note">Install the Linux app to connect Todoist and webhooks.</p>';
    showDialog('Settings', tabs + body, { wide: true });
    return;
  }
  showDialog('Settings', tabs + form('settings-form', fields), { wide: true });
}

async function todoistDialog() {
  if (!native || !credentials.todoist) {
    settingsDialog('integrations');
    if (native) toast('Add your Todoist API token to import tasks.');
    return;
  }
  showDialog('Import from Todoist', '<p class="modal-note">Loading active tasks…</p>', { wide: true });
  try {
    const tasks = await native.listTodoist();
    if (!dialog.open || $('#dialog-title').textContent !== 'Import from Todoist') return;
    importItems = tasks.filter(item => !state.tasks.some(task => task.todoistId === item.id &&
      (!item.recurring || !task.done || task.due === item.due)));
    if (!importItems.length) {
      showDialog('Import from Todoist', '<p class="modal-note">There are no new active tasks to import.</p>' +
        '<div class="modal-footer">' + button('dialog-close', 'Close') + '</div>', { wide: true });
      return;
    }
    showDialog('Import from Todoist', form('import-form',
      labeled('Search active tasks', input('query', '', 'type="search" data-autofocus placeholder="Search tasks…"')) +
      '<div class="choose-list" id="import-choices">' + importItems.map((task, index) =>
        '<label class="choose-row" data-search="' + attr(task.title.toLocaleLowerCase()) + '">' +
        '<input type="checkbox" name="member" value="' + index + '"><span>' + escape(task.title) +
        '</span><small>' + escape(task.due) + '</small></label>').join('') + '</div>',
      'Import selected tasks', button('select-import', 'Select visible', '', 'secondary push')), { wide: true });
  } catch (error) {
    if (dialog.open && $('#dialog-title').textContent === 'Import from Todoist') {
      showDialog('Import from Todoist', '<p class="modal-note">' + escape(error.message) +
        '</p><div class="modal-footer">' + button('todoist-import', 'Retry', '', 'secondary') +
        button('dialog-close', 'Close') + '</div>');
    }
  }
}

function changeView(id) {
  view = id;
  projectFilter = '';
  if (dialog.open) dialog.close();
  render();
}

const closeAndRender = () => {
  if (dialog.open) dialog.close();
  persist();
  render();
};

function moveRange(direction) {
  const { start, end } = rangeFor(period, anchor, state.settings.weekStart);
  anchor = direction > 0 ? end : addDays(start, -1);
  render();
}

async function compactWindow() {
  if (!native) {
    toast('The compact window is available in the Linux app.');
    return;
  }
  compact = !compact;
  if (!compact) view = 'focus';
  render();
  await native.compact(compact);
}

async function updateCredentials(patch) {
  const before = credentials.webhook;
  const updated = await native.saveCredentials(patch);
  // Pending events belong to the endpoint configured when they occurred.
  if (Object.hasOwn(patch, 'webhook') && before) state.webOutbox = [];
  credentials = updated;
  persist();
  settingsDialog('integrations');
  if (Object.hasOwn(patch, 'token') && patch.token) void syncPending();
  toast(credentials.persistent ? 'Connection settings saved' : 'Connection settings updated for this app session');
}

async function syncPending() {
  for (const task of state.tasks.filter(item => item.pending)) await syncTodoist(task);
}

const actions = {
  view: changeView,
  settings: () => settingsDialog('timer'),
  'setting-tab': id => settingsDialog(id),
  'cloud-google': () => withCloudAccess(openGoogleSignIn),
  'cloud-google-cancel': async () => {
    const key = googleAttempt;
    if (!key) return;
    googleAttempt = undefined;
    await native.googleSignIn.cancel(key);
    toast('Google sign-in cancelled.');
  },
  'cloud-register': () => withCloudAccess(async () => {
    const form = $('#firebase-login-form');
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const password = String(data.get('password') || '');
    if (password.length < 6) throw new Error('Enter a password with at least six characters.');
    await connectCloud(await firebase.signIn(clean(data, 'email'), password, true));
  }),
  'cloud-reset': () => withCloudAccess(async () => {
    const email = $('#firebase-login-form input[name=email]');
    if (!email.reportValidity()) return;
    await firebase.resetPassword(email.value.trim());
    toast('If that account exists, Firebase will email a link to set a password.');
  }),
  'cloud-confirm-email': () => withCloudAccess(async () => connectCloud(await firebase.reloadAccount())),
  'cloud-resend': () => withCloudAccess(async () => { await firebase.verifyEmail(); toast('Verification email sent.'); }),
  'cloud-sync': () => runCloudSync(),
  'cloud-sign-out': () => withCloudAccess(async () => {
    await returnToSignIn(await firebase.signOut());
    toast('Signed out. Your Focus profile is saved on this device.');
  }),
  'cloud-local': () => {
    if (cloudAccessPending || cloudAccount) return;
    if (profileKey.startsWith('focus-profile:') || (profileKey === legacyKey &&
        (state.sync?.owner || localStorage.getItem('focus-legacy-owner')))) useProfile('focus-guest');
    openWorkspace();
  },
  'dialog-close': () => dialog.close(),
  'task-date-back': () => moveTaskDate(-1),
  'task-date-forward': () => moveTaskDate(1),
  'task-date-today': () => showTaskDate(todayKey()),
  'task-new': () => taskDialog(),
  'task-edit': taskDialog,
  'task-select': id => { state.active = id; persist(); render(); },
  'task-check': id => {
    const task = tasksForDate().find(item => item.id === id);
    if (!task) return;
    changeCompletion(task, !task.done);
    persist();
    render();
    void syncTodoist(task, true);
  },
  'daily-task-delete-ask': id => confirmDialog('Delete this daily task?', 'This removes the task from all dates. Focus history stays in reports.', 'task-delete', id),
  'task-delete': id => {
    state.tasks = state.tasks.filter(task => task.id !== id);
    state.taskDays = state.taskDays.filter(day => day.taskId !== id);
    if (state.active === id) state.active = activeTask()?.id || '';
    closeAndRender();
  },
  'task-move-up': id => moveTask(id, -1),
  'task-move-down': id => moveTask(id, 1),
  'task-tools': taskTools,
  'hide-tasks': () => { state.settings.hidden = !state.settings.hidden; closeAndRender(); },
  'clear-actual-ask': () => confirmDialog('Reset task progress?', 'Round counts for tasks on this date will return to zero. Focus history stays in reports.', 'clear-actual'),
  'clear-actual': () => { tasksForDate().forEach(task => updateTaskProgress(task, { actual: 0 })); closeAndRender(); },
  'clear-finished-ask': () => confirmDialog('Clear completed tasks?', 'This removes completed tasks on this date.', 'clear-finished'),
  'clear-finished': () => clearTasks(true),
  'clear-all-ask': () => confirmDialog('Clear the task queue?', 'This removes all tasks on this date.', 'clear-all'),
  'clear-all': () => clearTasks(false),
  'project-view': id => { view = 'reports'; projectFilter = id; render(); },
  'project-new': () => projectDialog(),
  'project-menu': projectMenu,
  'project-edit': projectDialog,
  'project-delete-ask': id => confirmDialog('Delete this project?', 'Its tasks will be unassigned. Focus history keeps the project name.', 'project-delete', id),
  'project-delete': id => {
    state.projects = state.projects.filter(project => project.id !== id);
    state.tasks.filter(task => task.project === id).forEach(task => { task.project = ''; });
    state.templates.forEach(template => template.tasks.filter(task => task.project === id).forEach(task => { task.project = ''; }));
    projectFilter = '';
    closeAndRender();
  },
  'template-new': () => templateDialog(),
  'template-edit': templateDialog,
  'template-delete-ask': id => confirmDialog('Delete this template?', 'Tasks already added to your queue will stay there.', 'template-delete', id),
  'template-delete': id => { state.templates = state.templates.filter(template => template.id !== id); closeAndRender(); },
  'template-use': id => {
    const template = state.templates.find(item => item.id === id);
    if (!template) return;
    const scheduledDate = selectedTaskDate();
    const tasks = template.tasks.map(task => ({ ...task, id: uid(), actual: 0, done: false, scheduledDate }));
    state.tasks.push(...tasks);
    activateFirst();
    persist();
    changeView('focus');
    toast('Added ' + tasks.length + (tasks.length === 1 ? ' task' : ' tasks') + ' to the queue');
  },
  mode: id => { if (id !== state.timer.mode) setMode(id); },
  toggle: () => { unlockSound(); if (state.timer.deadline) pauseTimer(); else startTimer(); },
  'restart-round': startNewRound,
  reset: () => setMode(state.timer.mode),
  skip: () => setMode(state.timer.mode === 'focus' ? nextMode('focus', state.round + 1, state.settings.interval) : 'focus'),
  compact: compactWindow,
  'timer-precision': () => native.timerPrecision(),
  period: id => { period = id; render(); },
  'range-back': () => moveRange(-1),
  'range-forward': () => moveRange(1),
  export: exportDialog,
  'todoist-help': () => native.todoistSettings(),
  'todoist-import': todoistDialog,
  'select-import': () => {
    const items = [...dialog.querySelectorAll('.choose-row:not([hidden]) input')];
    const selectAll = items.some(item => !item.checked);
    items.forEach(item => { item.checked = selectAll; });
  },
  'disconnect-todoist': () => updateCredentials({ token: '' }),
  'disconnect-webhook': () => updateCredentials({ webhook: '' }),
  'test-webhook': async () => {
    await native.webhook({ type: 'test', event_id: uid(), seconds: 0 });
    toast('Webhook test delivered');
  },
  'preview-alarm': () => {
    const data = new FormData($('#settings-form'));
    playAlarm(data.get('alarm'), Number(data.get('alarmVolume')));
  }
};

function showTaskDate(date) {
  if (!parseDateKey(date)) return;
  taskDate = date === todayKey() ? '' : date;
  const queue = $('.queue');
  if (!queue) return;
  const updated = document.createElement('template');
  updated.innerHTML = taskQueue();
  // Keep the date input focused while its segments are edited from the keyboard.
  for (const selector of ['.section-header p', '.queue-content', '.queue-footer']) {
    $(selector, queue).replaceWith($(selector, updated.content));
  }
  const picker = $('#task-queue-date');
  if (picker.value !== date) picker.value = date;
  paintTimer();
}

function moveTaskDate(offset) {
  showTaskDate(dateKey(addDays(parseDateKey(selectedTaskDate()), offset)));
}

function clearTasks(completedOnly) {
  const removed = new Set();
  for (const task of tasksForDate()) {
    if (completedOnly && !task.done) continue;
    if (task.repeatDaily) updateTaskProgress(task, { hidden: true });
    else removed.add(task.id);
  }
  state.tasks = state.tasks.filter(task => !removed.has(task.id));
  activateFirst();
  closeAndRender();
}

function moveTask(id, offset) {
  const visible = new Map(tasksForDate().map(task => [task.id, task]));
  const from = state.tasks.findIndex(item => item.id === id);
  const task = visible.get(id);
  if (!task) return;
  const sameGroup = item => visible.has(item.id) &&
    (!state.settings.completedLast || visible.get(item.id).done === task.done);
  let to = from + offset;
  while (state.tasks[to] && !sameGroup(state.tasks[to])) to += offset;
  if (!state.tasks[to]) { toast('Task is already at the ' + (offset < 0 ? 'top' : 'bottom')); return; }
  const [definition] = state.tasks.splice(from, 1);
  state.tasks.splice(to, 0, definition);
  persist();
  render();
  toast(offset < 0 ? 'Task moved up' : 'Task moved down');
}

function activateFirst() {
  state.active = activeTask()?.id || '';
}

const clean = (data, key) => String(data.get(key) || '').trim();

async function submit(formElement) {
  const data = new FormData(formElement);
  const id = clean(data, 'id');
  switch (formElement.getAttribute('id')) {
    case 'task-form': {
      const title = clean(data, 'title');
      if (!title) { toast('Enter a task name.'); return; }
      const scheduledDate = clean(data, 'scheduledDate');
      if (!parseDateKey(scheduledDate)) { toast('Choose a valid date.'); return; }
      const task = state.tasks.find(item => item.id === id);
      const repeatDaily = data.has('repeatDaily') && !task?.todoistId;
      const viewedDate = selectedTaskDate();
      const values = {
        title, estimate: Number(data.get('estimate')), notes: clean(data, 'notes'),
        project: clean(data, 'project'), scheduledDate, repeatDaily
      };
      const wasDaily = task?.repeatDaily;
      if (task) {
        if (repeatDaily && !wasDaily) {
          updateTaskDay(state, task.id, scheduledDate, { actual: task.actual, done: task.done });
          Object.assign(task, { actual: 0, done: false });
        } else if (wasDaily && !repeatDaily) {
          const progress = state.taskDays.find(day => day.taskId === id && day.date === viewedDate);
          Object.assign(task, { actual: progress?.actual ?? 0, done: progress?.done ?? false });
          state.taskDays = state.taskDays.filter(day => day.taskId !== id);
        }
        Object.assign(task, values);
      } else {
        state.tasks.push({ ...values, id: uid(), done: false, actual: 0 });
      }
      const date = wasDaily && repeatDaily && viewedDate >= scheduledDate ? viewedDate : scheduledDate;
      taskDate = date === todayKey() ? '' : date;
      activateFirst();
      closeAndRender();
      break;
    }
    case 'project-form': {
      const name = clean(data, 'name');
      if (!name) { toast('Enter a project name.'); return; }
      const color = safeColor(clean(data, 'color'));
      const existing = projectById(id);
      if (existing) Object.assign(existing, { name, color });
      else state.projects.push({ id: uid(), name, color });
      closeAndRender();
      break;
    }
    case 'template-form': {
      const name = clean(data, 'name');
      const source = state.templates.find(template => template.id === id);
      const tasks = data.getAll('member').map(member =>
        source ? source.tasks[Number(member)] : state.tasks.find(task => task.id === member)).filter(Boolean)
        .map(({ title, estimate, notes, project, repeatDaily }) =>
          ({ title, estimate, notes, project, ...(repeatDaily ? { repeatDaily: true } : {}) }));
      if (!name || !tasks.length) { toast('Enter a name and select at least one task.'); return; }
      if (source) Object.assign(source, { name, tasks });
      else state.templates.push({ id: uid(), name, tasks });
      closeAndRender();
      toast('Template saved');
      break;
    }
    case 'settings-form': {
      const previous = { ...state.settings };
      for (const field of formElement.elements) {
        if (!field.name || !Object.hasOwn(defaults, field.name)) continue;
        if (field.type === 'checkbox') state.settings[field.name] = field.checked;
        else if (typeof defaults[field.name] === 'number') state.settings[field.name] = Number(field.value);
        else if (typeof defaults[field.name] === 'boolean') state.settings[field.name] = field.value === 'true';
        else state.settings[field.name] = field.value;
      }
      const timer = state.timer;
      if (!timer.started && previous[timer.mode] !== state.settings[timer.mode]) state.timer = newTimer(timer.mode, state.settings);
      else if (timer.deadline && timer.mode === 'focus') startAmbient(state.settings.ambient, state.settings.ambientVolume);
      closeAndRender();
      toast('Settings saved');
      break;
    }
    case 'connect-form': {
      const patch = {};
      for (const key of ['token', 'webhook']) if (clean(data, key)) patch[key] = clean(data, key);
      if (!Object.keys(patch).length) { toast('Enter a token or webhook URL to save.'); return; }
      await updateCredentials(patch);
      break;
    }
    case 'firebase-login-form': {
      const password = String(data.get('password') || '');
      if (!password) throw new Error('Enter your password.');
      await withCloudAccess(async () => connectCloud(await firebase.signIn(clean(data, 'email'), password)));
      break;
    }
    case 'import-form': {
      const choices = data.getAll('member').map(index => importItems[Number(index)]).filter(Boolean);
      if (!choices.length) { toast('Select at least one task to import.'); return; }
      const tasks = choices.filter(item => !state.tasks.some(task => task.todoistId === item.id &&
        (!item.recurring || !task.done || task.due === item.due))).map(item => ({
        ...todoistEstimate(item.title), id: uid(), todoistId: item.id, due: item.due,
        notes: item.notes, project: '', done: false, actual: 0, scheduledDate: selectedTaskDate()
      }));
      state.tasks.push(...tasks);
      activateFirst();
      view = 'focus';
      closeAndRender();
      toast('Imported ' + tasks.length + (tasks.length === 1 ? ' task' : ' tasks'));
      break;
    }
    case 'export-form': {
      const entries = data.get('scope') === 'all' ? state.history :
        matchesRange(state.history, rangeFor(period, anchor, state.settings.weekStart), projectFilter);
      const name = 'focus-history-' + dateKey(new Date()) + '.csv';
      const content = csvReport(entries, data.get('delimiter') === 'tab' ? '\t' : ',');
      if (native) {
        if (!await native.saveReport(name, content)) return;
      } else {
        const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
      dialog.close();
      toast('Focus history exported');
      break;
    }
  }
}

document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
if (!native && location.protocol.startsWith('http')) {
  const download = document.createElement('a');
  download.className = 'nav-button';
  download.href = '/downloads/focus_1.5.0_amd64.deb';
  download.setAttribute('aria-label', 'Download for Linux');
  download.title = 'Download for Linux';
  download.innerHTML = icon('download') + '<span>Download for Linux</span>';
  $('.sidebar-bottom').prepend(download);
}
document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) {
    event.preventDefault();
    const action = actions[control.dataset.action];
    if (action) Promise.resolve().then(() => action(control.dataset.id)).catch(error => toast(error.message));
  } else if (event.target === dialog) {
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  }
});
document.addEventListener('submit', event => {
  if (!dialog.contains(event.target) && !welcome.contains(event.target)) return;
  event.preventDefault();
  const submitter = event.submitter;
  if (submitter) submitter.disabled = true;
  submit(event.target).catch(error => toast(error.message)).finally(() => {
    if (submitter) submitter.disabled = false;
  });
});
document.addEventListener('change', event => {
  if (event.target.id === 'task-queue-date') {
    if (event.target.value) showTaskDate(event.target.value);
    else event.target.value = selectedTaskDate();
    return;
  }
  if (event.target.id !== 'report-project') return;
  projectFilter = event.target.value;
  render();
});
document.addEventListener('input', event => {
  if (event.target.name !== 'query' || !$('#import-choices')) return;
  const term = event.target.value.toLocaleLowerCase().trim();
  for (const row of $('#import-choices').children) row.hidden = !row.dataset.search.includes(term);
});
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || dialog.open || !welcome.hidden ||
      event.target.closest('input, select, textarea, [contenteditable]')) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && !event.target.closest('button, a')) { event.preventDefault(); actions.toggle(); }
  if (key === '1') actions.mode('focus');
  if (key === '2') actions.mode('short');
  if (key === '3') actions.mode('long');
  if (key === 't' && !compact) taskDialog();
  if (key === 'r' && !compact) changeView(view === 'reports' ? 'focus' : 'reports');
  if (key === 's') settingsDialog('timer');
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
if (firebase) {
  theme();
  firebase.status().then(connectCloud).catch(error => {
    showWelcome();
    toast(error.message);
  });
} else openWorkspace();
if (mobile) {
  window.addEventListener('focus-android-resume', () => {
    if (!welcome.hidden) return;
    tick();
    lastNativeAlarm = '';
    updateNativeAlarm();
    planCloudSync(500);
  });
  window.addEventListener('focus-android-back', () => {
    if (dialog.open) dialog.close();
    else if (welcome.hidden && view !== 'focus') changeView('focus');
    else void native.background();
  });
}
if (native) {
  native.credentials().then(value => {
    credentials = value;
    if (!welcome.hidden) return;
    tick();
    void deliverEvents();
    void syncPending();
  }).catch(error => { toast(error.message); tick(); });
}
setInterval(tick, 250);
setInterval(() => { if (welcome.hidden) { void deliverEvents(); void syncPending(); } }, 45_000);
setInterval(() => { if (!document.hidden && cloudAccount?.verified) void runCloudSync(); }, 15_000);
window.addEventListener('focus', () => planCloudSync(250));
window.addEventListener('online', () => planCloudSync(250));
