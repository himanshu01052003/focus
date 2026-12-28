import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCloudModel } from '../app/ui/cloud-model.mjs';
import { completedRounds, csvReport, load, remaining, sum } from '../app/ui/model.mjs';
import { logExtraFocus, restoreSharedRound, updateRoundCheckpoint } from '../app/ui/round-sync.mjs';

const start = Date.parse('2026-12-01T10:00:00Z');
const pausedAt = start + 35_400;
const context = { taskId: 'task-1', taskName: 'Plan the day', projectId: 'project-1', projectName: 'Focus', taskDate: '2026-12-01' };

function profile() {
  const state = load({ getItem: () => null });
  const cloud = createCloudModel(state);
  cloud.attach('owner');
  return { state, cloud };
}

function pause(profile, device) {
  const { state, cloud } = profile;
  Object.assign(state.timer, { started: start, pausedAt, remaining: state.timer.total - 35_400, context });
  assert.equal(updateRoundCheckpoint(state, state.timer, device, 'paused', pausedAt), true);
  assert.equal(cloud.capture(), true);
  return state.sync.pending['round:current'];
}

function receive(profile, entry, device) {
  profile.cloud.applyPage({ records: [entry.payload], cursor: 'cursor' });
  return restoreSharedRound(profile.state, device);
}

test('abandoned focus shows in totals and CSV exactly once without counting a completed round', () => {
  const { state } = profile();
  const total = state.timer.total;
  Object.assign(state.timer, { started: start, pausedAt, remaining: total - 35_400, context });
  const restartAt = pausedAt + 60_000;
  assert.equal(logExtraFocus(state, state.timer, restartAt, context), true);
  assert.equal(logExtraFocus(state, state.timer, restartAt, context), false);
  assert.equal(sum(state.history), 35);
  assert.equal(completedRounds(state.history), 0);
  assert.equal(state.round, 0);
  assert.equal(state.history[0].end, pausedAt);
  assert.match(csvReport(state.history, ','), /"Plan the day","Focus","35","0\.58","Extra time"/);
});

test('paused state transfers exact remaining time and clears on the other device when resumed', () => {
  const first = profile();
  const second = profile();
  first.state.round = 2;
  const pauseEntry = pause(first, 'first-device');
  first.cloud.acknowledge(pauseEntry);
  assert.equal(receive(second, pauseEntry, 'second-device'), true);
  assert.equal(second.state.timer.deadline, 0);
  assert.equal(remaining(second.state.timer, pausedAt + 60_000), first.state.timer.remaining);
  assert.equal(second.state.timer.id, first.state.timer.id);
  assert.deepEqual(second.state.timer.context, context);
  assert.equal(second.state.round, 2);

  assert.equal(updateRoundCheckpoint(second.state, second.state.timer, 'second-device', 'released', pausedAt + 60_000), true);
  second.cloud.capture();
  const claim = second.state.sync.pending['round:current'];
  assert.equal(receive(first, claim, 'first-device'), true);
  assert.equal(first.state.timer.started, 0);
  assert.equal(receive(first, pauseEntry, 'first-device'), false);
  assert.equal(first.state.timer.started, 0);
});

test('an incoming paused round waits for an unrelated local round to finish', () => {
  const first = profile();
  const second = profile();
  const pauseEntry = pause(first, 'first-device');
  Object.assign(second.state.timer, { started: start, deadline: start + second.state.timer.total });
  assert.equal(receive(second, pauseEntry, 'second-device'), false);
  assert.notEqual(second.state.timer.id, first.state.timer.id);
  assert.equal(second.state.roundCheckpoint.id, first.state.timer.id);
  second.state.timer = profile().state.timer;
  assert.equal(restoreSharedRound(second.state, 'second-device'), true);
  assert.equal(second.state.timer.id, first.state.timer.id);
});
