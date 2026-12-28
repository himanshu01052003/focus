import { modes, newTimer, parseDateKey, remaining, uid } from './model.mjs';

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;
const milliseconds = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
const id = value => typeof value === 'string' && idPattern.test(value);

export function logExtraFocus(state, timer, end, context) {
  if (timer.mode !== 'focus' || !timer.started || state.history.some(item => item.id === timer.id)) return false;
  const elapsed = timer.total - remaining(timer, end);
  if (elapsed <= 0) return false;
  state.history.push({
    ...context, id: timer.id, start: timer.started, end: Math.max(timer.started, timer.pausedAt || end),
    seconds: Math.max(1, Math.round(elapsed / 1000)), complete: false
  });
  return true;
}

export function readRoundCheckpoint(data) {
  if (!data || !id(data.id) || !id(data.change) || !id(data.device) || !milliseconds(data.at) || !data.at) return null;
  const next = { id: data.id, change: data.change, device: data.device, at: data.at };
  if (data.phase === 'released') return { ...next, phase: 'released' };
  if (data.phase !== 'paused' || !Object.hasOwn(modes, data.mode) || !milliseconds(data.started) || !data.started ||
      !milliseconds(data.pausedAt) || data.pausedAt < data.started || data.pausedAt > data.at ||
      !Number.isSafeInteger(data.total) || data.total <= 0 || data.total > 180 * 60_000 ||
      !Number.isSafeInteger(data.remaining) || data.remaining <= 0 || data.remaining > data.total ||
      !Number.isSafeInteger(data.round) || data.round < 0) return null;
  const source = data.context || {};
  const text = (value, length) => typeof value === 'string' ? value.slice(0, length) : '';
  return { ...next, phase: 'paused', mode: data.mode, started: data.started, pausedAt: data.pausedAt,
    total: data.total, remaining: data.remaining, round: data.round, context: {
      taskId: id(source.taskId) ? source.taskId : '', taskName: text(source.taskName, 2048),
      projectId: id(source.projectId) ? source.projectId : '', projectName: text(source.projectName, 60),
      ...(parseDateKey(source.taskDate) ? { taskDate: source.taskDate } : {})
    } };
}

export function updateRoundCheckpoint(state, timer, device, phase, now) {
  const previous = readRoundCheckpoint(state.roundCheckpoint);
  if (phase === 'released' && (previous?.id !== timer.id || previous.phase !== 'paused')) return false;
  const stamp = { id: timer.id, change: uid(), device,
    at: Math.max(now, timer.started || 0, timer.pausedAt || 0, (previous?.at || 0) + 1), phase };
  const entry = phase === 'paused' ? { ...stamp, mode: timer.mode, total: timer.total, remaining: timer.remaining,
    started: timer.started, pausedAt: Math.max(timer.started, timer.pausedAt || now), round: state.round, context: timer.context } : stamp;
  const next = readRoundCheckpoint(entry);
  if (!next) return false;
  state.roundCheckpoint = next;
  return true;
}

export function acceptRoundCheckpoint(state, next) {
  const previous = readRoundCheckpoint(state.roundCheckpoint);
  if (previous && (next.at < previous.at || (next.at === previous.at && next.change <= previous.change))) return false;
  state.roundCheckpoint = next;
  return true;
}

export function restoreSharedRound(state, device) {
  const shared = readRoundCheckpoint(state.roundCheckpoint);
  if (!shared || shared.device === device) return false;
  const local = state.timer;
  const sameRound = local.id === shared.id;
  const logged = state.history.some(item => item.id === shared.id);
  if (shared.phase === 'released' || logged) {
    if (!sameRound) return false;
    state.timer = newTimer(local.mode, state.settings);
    return true;
  }
  if (local.started && !sameRound) return false;
  if (sameRound && !local.deadline && local.pausedAt === shared.pausedAt && local.remaining === shared.remaining) return false;
  state.timer = { id: shared.id, mode: shared.mode, total: shared.total, remaining: shared.remaining,
    started: shared.started, pausedAt: shared.pausedAt, deadline: 0, segmentStart: 0, context: shared.context };
  state.round = shared.round;
  return true;
}
