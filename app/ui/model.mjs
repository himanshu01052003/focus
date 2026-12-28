export const defaults = {
  focus: 25, short: 5, long: 15, interval: 4, autoBreak: false, autoFocus: false,
  autoCheck: false, completedLast: true, hidden: false, weekStart: 1, use24h: false,
  theme: 'light', darkRunning: false, accent: '#59349b', shortAccent: '#535b9d',
  longAccent: '#493181', notifications: true, reminder: 'off', reminderMinutes: 5,
  alarm: 'bell', alarmVolume: 65, repeats: 2, ambient: 'none', ambientVolume: 25
};
export const modes = { focus: 'Focus', short: 'Short break', long: 'Long break' };
export const modeEvent = { focus: 'pomodoro', short: 'short_break', long: 'long_break' };
export const colors = ['#59349b', '#6170af', '#a05591', '#477d86', '#a46b48', '#59765f'];
const previousAccents = { accent: '#a54831', shortAccent: '#496e57', longAccent: '#4d6089' };
export const uid = () => crypto.randomUUID();

export function newTimer(mode, settings) {
  const total = settings[mode] * 60_000;
  return {
    mode, total, remaining: total, deadline: 0, started: 0, segmentStart: 0,
    context: null, id: uid()
  };
}

export function load(storage) {
  let saved;
  try { saved = JSON.parse(storage.getItem('stillpoint-v1') || '{}'); }
  catch { saved = {}; }
  saved ||= {};
  const settings = { ...defaults, ...saved.settings };
  for (const [key, previous] of Object.entries(previousAccents)) {
    if (settings[key] === previous) settings[key] = defaults[key];
  }
  return {
    settings, timer: saved.timer?.id ? saved.timer : newTimer('focus', settings),
    tasks: Array.isArray(saved.tasks) ? saved.tasks : [],
    taskDays: Array.isArray(saved.taskDays) ? saved.taskDays : [],
    projects: Array.isArray(saved.projects) ? saved.projects : [],
    templates: Array.isArray(saved.templates) ? saved.templates : [],
    history: Array.isArray(saved.history) ? saved.history : [],
    active: saved.active || '', round: saved.round || 0, roundCheckpoint: saved.roundCheckpoint || null,
    webOutbox: Array.isArray(saved.webOutbox) ? saved.webOutbox : [],
    sync: saved.sync?.owner ? saved.sync : null
  };
}

export const remaining = (timer, now = Date.now()) => timer.deadline
  ? Math.max(0, timer.deadline - now) : timer.remaining;

export function nextMode(mode, focusRounds, interval) {
  if (mode !== 'focus') return 'focus';
  return focusRounds % interval === 0 ? 'long' : 'short';
}

export function prettyDuration(seconds, includeSeconds = false) {
  if (!seconds) return '0m';
  if (seconds < 60) return seconds + 's';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  const s = includeSeconds ? seconds % 60 : 0;
  return [h && h + 'h', m && m + 'm', s && s + 's'].filter(Boolean).join(' ');
}

export function clockLabel(ms) {
  const seconds = Math.ceil(ms / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export function dateKey(date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}
export function parseDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const date = new Date(value + 'T00:00:00');
  return dateKey(date) === value ? date : null;
}

export function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  next.setHours(0, 0, 0, 0);
  return next;
}

export const taskDayKey = (taskId, date) => taskId + '.' + date;

export function dailyTask(task, date, progress) {
  return { ...task, occurrenceDate: date, done: progress?.done ?? false, actual: progress?.actual ?? 0 };
}

export function tasksForDay(state, date, today) {
  const progress = new Map(state.taskDays.filter(day => day.date === date).map(day => [day.taskId, day]));
  return state.tasks.flatMap(task => {
    const scheduledDate = task.scheduledDate || today;
    if (!task.repeatDaily) return scheduledDate === date ? [task] : [];
    const day = progress.get(task.id);
    return scheduledDate <= date && !day?.hidden ? [dailyTask(task, date, day)] : [];
  });
}

export function updateTaskDay(state, taskId, date, patch) {
  const id = taskDayKey(taskId, date);
  const index = state.taskDays.findIndex(day => day.id === id);
  const day = { id, taskId, date, done: false, actual: 0, ...state.taskDays[index], ...patch };
  if (day.done || day.actual || day.hidden) {
    if (index < 0) state.taskDays.push(day);
    else state.taskDays[index] = day;
  } else if (index >= 0) {
    state.taskDays.splice(index, 1);
  }
}

export function rangeFor(period, date, weekStart = 1) {
  const y = date.getFullYear();
  const m = date.getMonth();
  let start;
  let end;
  if (period === 'year') {
    start = new Date(y, 0, 1);
    end = new Date(y + 1, 0, 1);
  } else if (period === 'month') {
    start = new Date(y, m, 1);
    end = new Date(y, m + 1, 1);
  } else if (period === 'week') {
    start = addDays(date, -((date.getDay() - weekStart + 7) % 7));
    end = addDays(start, 7);
  } else {
    start = addDays(date, 0);
    end = addDays(start, 1);
  }
  return { start, end };
}

export function matchesRange(history, { start, end }, project = '') {
  return history.filter(item => item.end >= +start && item.end < +end &&
    (!project || ((item.projectId || 'none') === project)));
}

export const sum = history => history.reduce((acc, item) => acc + item.seconds, 0);
export const completedRounds = history => history.filter(item => item.complete !== false).length;
export const shortDate = date => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const fullDate = date => date.toLocaleDateString(undefined, {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
});
export const clockTime = (date, use24h) => date.toLocaleTimeString(undefined, {
  hour: 'numeric', minute: '2-digit', hourCycle: use24h ? 'h23' : 'h12'
});

export function chartBuckets(period, range, entries) {
  const { start, end } = range;
  if (period === 'day') {
    const byHour = Array.from({ length: 12 }, (_, index) => ({
      key: String(index), label: String(index * 2).padStart(2, '0'), seconds: 0
    }));
    entries.forEach(item => { byHour[Math.floor(new Date(item.end).getHours() / 2)].seconds += item.seconds; });
    return byHour;
  }
  const bins = new Map();
  const step = period === 'month' ? 5 : 1;
  for (let current = start; current < end;) {
    const next = period === 'year'
      ? new Date(current.getFullYear(), current.getMonth() + 1, 1)
      : addDays(current, step);
    const stop = next < end ? next : end;
    let label = String(current.getDate());
    if (period === 'week') label = current.toLocaleDateString(undefined, { weekday: 'short' });
    if (period === 'year') label = current.toLocaleDateString(undefined, { month: 'short' });
    const key = dateKey(current);
    bins.set(key, { key, label, seconds: sum(matchesRange(entries, { start: current, end: stop })) });
    current = next;
  }
  return [...bins.values()];
}

export function finishEstimate(tasks, timer, now, round, settings) {
  const left = tasks.filter(task => !task.done)
    .reduce((total, task) => total + Math.max(0, task.estimate - task.actual), 0);
  if (!left) return { left, minutes: 0, end: now };
  let elapsed = timer.mode === 'focus' ? remaining(timer, now)
    : remaining(timer, now) + settings.focus * 60_000;
  for (let session = 1; session < left; session++) {
    const pause = nextMode('focus', round + session, settings.interval);
    elapsed += (settings[pause] + settings.focus) * 60_000;
  }
  return { left, minutes: Math.ceil(elapsed / 60_000), end: now + elapsed };
}

export function todoistEstimate(title) {
  const suffix = /\s*(?:\((\d+)\s*(?:p|pomos?)?\)|\[(\d+)\s*(?:p|pomos?)?\]|(?:#|x|×)(\d+)|\s+(\d+)\s*(?:p|pomos?)|\s+(\d+))\s*$/i.exec(title);
  if (!suffix || !title.slice(0, suffix.index).trim()) return { title, estimate: 1 };
  return {
    title: title.slice(0, suffix.index).trim(),
    estimate: Math.max(1, Math.min(99, Number(suffix.slice(1).find(Boolean))))
  };
}

export function csvReport(history, delimiter = ',') {
  const escape = value => {
    let text = String(value ?? '');
    if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const header = ['Date', 'Started (UTC)', 'Finished (UTC)', 'Task', 'Project', 'Focus seconds', 'Focus minutes', 'Round status'];
  const rows = [...history].sort((a, b) => a.start - b.start).map(item => [
    dateKey(new Date(item.end)), new Date(item.start).toISOString(), new Date(item.end).toISOString(),
    item.taskName, item.projectName, item.seconds, (item.seconds / 60).toFixed(2),
    item.complete === false ? 'Extra time' : 'Completed'
  ]);
  return [header, ...rows].map(row => row.map(escape).join(delimiter)).join('\r\n') + '\r\n';
}
