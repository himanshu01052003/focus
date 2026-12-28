import { defaults, parseDateKey, taskDayKey, uid } from './model.mjs';
import { acceptRoundCheckpoint, readRoundCheckpoint } from './round-sync.mjs';

const validKey = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(value);
const text = (value, size) => typeof value === 'string' ? value.slice(0, size) : '';
const natural = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const keyOrEmpty = value => validKey(value) ? value : '';
const color = (value, fallback = defaults.accent) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const groups = { task: 'tasks', taskDay: 'taskDays', project: 'projects', template: 'templates', session: 'history' };
const validEntityKey = (kind, key) => kind === 'taskDay'
  ? typeof key === 'string' && validKey(key.slice(0, -11)) && key.at(-11) === '.' && Boolean(parseDateKey(key.slice(-10)))
  : validKey(key);

function taskFields(value) {
  return {
    title: text(value.title, 2048), estimate: Math.min(99, Math.max(1, natural(value.estimate))),
    notes: text(value.notes, 32_000), project: keyOrEmpty(value.project),
    ...(value.repeatDaily === true ? { repeatDaily: true } : {})
  };
}

function entity(kind, id, value) {
  if (!value || typeof value !== 'object') return null;
  if (kind === 'task') {
    const scheduledDate = parseDateKey(value.scheduledDate) ? value.scheduledDate : '';
    const fields = taskFields(value);
    if (!scheduledDate || value.todoistId) delete fields.repeatDaily;
    return {
      id, ...fields, actual: natural(value.actual), done: value.done === true,
      ...(validKey(value.todoistId) ? { todoistId: value.todoistId } : {}),
      ...(typeof value.due === 'string' && value.due ? { due: value.due.slice(0, 32) } : {}),
      ...(scheduledDate ? { scheduledDate } : {})
    };
  }
  if (kind === 'taskDay') {
    const { taskId, date } = value;
    if (!validKey(taskId) || !parseDateKey(date) || id !== taskDayKey(taskId, date)) return null;
    return {
      id, taskId, date, actual: natural(value.actual), done: value.done === true,
      ...(value.hidden === true ? { hidden: true } : {})
    };
  }
  if (kind === 'project') return { id, name: text(value.name, 60), color: color(value.color) };
  if (kind === 'template') return {
    id, name: text(value.name, 80),
    tasks: Array.isArray(value.tasks) ? value.tasks.filter(item => item && typeof item === 'object').map(taskFields) : []
  };
  if (kind === 'session') {
    const { start, end, seconds } = value;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end < start ||
        end > 8.64e15 || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 10_800) return null;
    return {
      id, start, end, seconds, taskId: keyOrEmpty(value.taskId), taskName: text(value.taskName, 2048),
      projectId: keyOrEmpty(value.projectId), projectName: text(value.projectName, 60),
      ...(parseDateKey(value.taskDate) ? { taskDate: value.taskDate } : {}),
      ...(value.complete === false ? { complete: false } : {})
    };
  }
  return null;
}

const choices = {
  theme: ['light', 'dark', 'system'], weekStart: [0, 1, 6], reminder: ['off', 'every', 'last'],
  alarm: ['none', 'bell', 'bird', 'digital', 'kitchen', 'wood'],
  ambient: ['none', 'fast', 'slow', 'white', 'brown']
};
const bounds = {
  focus: [1, 180], short: [1, 90], long: [1, 120], interval: [1, 12],
  reminderMinutes: [1, 60], alarmVolume: [0, 100], ambientVolume: [0, 100], repeats: [1, 5]
};
function setting(key, value) {
  const fallback = defaults[key];
  if (Object.hasOwn(choices, key)) return choices[key].includes(value) ? value : fallback;
  if (Object.hasOwn(bounds, key)) {
    const [min, max] = bounds[key];
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  }
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
  return color(value, fallback);
}

const record = (kind, key, data) => ({ v: 1, kind, key, data });
const recordKey = item => item.kind + ':' + item.key;
function snapshot(state) {
  const map = new Map();
  const put = item => map.set(recordKey(item), JSON.stringify(item));
  for (const [kind, group] of Object.entries(groups)) {
    for (const item of state[group]) {
      if (!validEntityKey(kind, item?.id)) continue;
      const value = entity(kind, item.id, item);
      if (value) put(record(kind, item.id, value));
    }
  }
  for (const [key, value] of Object.entries(defaults)) {
    const current = setting(key, state.settings[key]);
    if (current !== value) put(record('setting', key, current));
  }
  const order = state.tasks.map(task => task.id).filter(validKey);
  if (order.length) put(record('order', 'queue', order));
  const checkpoint = readRoundCheckpoint(state.roundCheckpoint);
  if (checkpoint) put(record('round', 'current', checkpoint));
  return map;
}

export function readRecord(payload) {
  if (typeof payload !== 'string' || payload.length > 900_000) return null;
  let row;
  try { row = JSON.parse(payload); }
  catch { return null; }
  if (row?.v !== 1 || !validEntityKey(row.kind, row.key)) return null;
  const { kind, key, data } = row;
  if (kind === 'setting' && Object.hasOwn(defaults, key)) {
    return record(kind, key, setting(key, data));
  }
  if (kind === 'order' && key === 'queue' && (data === null || Array.isArray(data))) {
    return record(kind, key, data?.filter(validKey) || []);
  }
  if (kind === 'round' && key === 'current') {
    const checkpoint = readRoundCheckpoint(data);
    return checkpoint ? record(kind, key, checkpoint) : null;
  }
  if (!Object.hasOwn(groups, kind)) return null;
  if (data === null) return row;
  const item = entity(kind, key, data);
  return item ? record(kind, key, item) : null;
}

export function createCloudModel(state) {
  let previous = snapshot(state);
  if (state.sync) {
    state.sync.pending ||= {};
    if (typeof state.sync.cursor !== 'string') state.sync.cursor = '';
  }

  function queue(payload) {
    const item = JSON.parse(payload);
    state.sync.pending[recordKey(item)] = { id: uid(), payload };
  }

  function attach(owner) {
    if (state.sync && state.sync.owner !== owner) {
      throw new Error('This local profile belongs to a different Focus sync account.');
    }
    if (state.sync) return false;
    state.sync = { owner, cursor: '', pending: {}, lastSuccess: 0, order: [] };
    previous = snapshot(state);
    for (const payload of previous.values()) queue(payload);
    return true;
  }

  function capture() {
    if (!state.sync) return false;
    const current = snapshot(state);
    let changed = false;
    for (const [key, payload] of current) {
      if (previous.get(key) === payload) continue;
      queue(payload);
      changed = true;
    }
    for (const [key, payload] of previous) {
      if (current.has(key)) continue;
      const item = JSON.parse(payload);
      queue(JSON.stringify(record(item.kind, item.key, null)));
      changed = true;
    }
    previous = current;
    return changed;
  }

  function acknowledge(change) {
    const key = recordKey(JSON.parse(change.payload));
    if (state.sync.pending[key]?.id === change.id) delete state.sync.pending[key];
  }

  function applyPage(page) {
    let changed = false;
    for (const payload of page.records) {
      const item = readRecord(payload);
      if (!item || Object.hasOwn(state.sync.pending, recordKey(item))) continue;
      const { kind, key, data } = item;
      if (kind === 'round') {
        acceptRoundCheckpoint(state, data);
        continue;
      }
      if (kind === 'order') {
        state.sync.order = data;
      } else if (kind === 'setting') {
        state.settings[key] = data;
      } else {
        const list = state[groups[kind]];
        const existing = list.findIndex(entry => entry.id === key);
        if (data === null) {
          if (existing >= 0) list.splice(existing, 1);
        } else if (existing >= 0) {
          const current = list[existing];
          if (kind === 'task' && current.pending && current.done === data.done &&
              current.todoistId === data.todoistId) data.pending = current.pending;
          list[existing] = data;
        } else {
          list.push(data);
        }
      }
      changed = true;
    }
    if (changed && !Object.hasOwn(state.sync.pending, 'order:queue')) {
      const rank = new Map((state.sync.order || []).map((id, i) => [id, i]));
      state.tasks.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
    }
    if (!state.tasks.some(task => task.id === state.active && !task.done)) {
      state.active = state.tasks.find(task => !task.done)?.id || '';
    }
    state.sync.cursor = page.cursor;
    previous = snapshot(state);
    return changed;
  }

  return { attach, capture, acknowledge, applyPage };
}
