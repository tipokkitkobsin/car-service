import test from 'node:test';
import assert from 'node:assert/strict';
import { planReminders } from '../web/core/alerts.js';

const row = (id, state, daysLeft, kmLeft, roundsOver = 0) => ({
  item: { id, name: id }, state, daysLeft, kmLeft, roundsOver, dueDate: '2027-01-01', dueKm: 120000,
});
const base = { rows: [], lastReadingDate: '2026-11-20', estimateKm: 100000, state: {} };
const kinds = (plan) => plan.messages.map((message) => message.kind);

test('soon item is sent once at the first stage', () => {
  const input = { ...base, today: '2026-11-24', rows: [row('oil', 'soon', 20, 900)] };
  const first = planReminders(input);
  assert.deepEqual(kinds(first), ['soon']);
  assert.deepEqual(kinds(planReminders({ ...input, state: first.nextState })), []);
});

test('item is sent again when it enters the last stage', () => {
  const first = planReminders({ ...base, today: '2026-11-24', rows: [row('oil', 'soon', 20, 900)] });
  const second = planReminders({
    ...base, today: '2026-12-10', rows: [row('oil', 'soon', 6, 250)], state: first.nextState,
  });
  assert.deepEqual(kinds(second), ['soon']);
});

test('overdue digest goes out on Monday only, once a day', () => {
  const rows = [row('plug', 'overdue', -10, -100, 1)];
  assert.deepEqual(kinds(planReminders({ ...base, today: '2026-11-24', rows })), []);
  const monday = planReminders({ ...base, today: '2026-11-23', rows });
  assert.deepEqual(kinds(monday), ['overdue']);
  assert.deepEqual(kinds(planReminders({ ...base, today: '2026-11-23', rows, state: monday.nextState })), []);
});

test('mileage is asked after 30 days without a reading, then not again for 30 days', () => {
  const input = { ...base, today: '2026-12-21' };
  const first = planReminders(input);
  assert.deepEqual(kinds(first), ['askKm']);
  assert.deepEqual(kinds(planReminders({ ...input, today: '2026-12-25', state: first.nextState })), []);
});

test('planReminders does not change the state it was given', () => {
  const state = Object.freeze({ sent: Object.freeze({}) });
  assert.doesNotThrow(() => planReminders({
    ...base, today: '2026-11-24', rows: [row('oil', 'soon', 20, 900)], state,
  }));
});

test('a warranty ending within 30 days is sent once', () => {
  const cover = { itemId: 'battery', name: 'Battery', brand: 'GS', until: '2027-12-03', daysLeft: 20, isActive: true };
  const input = { ...base, today: '2027-11-13', lastReadingDate: '2027-11-13', warranties: [cover, { ...cover, itemId: 'tyre', daysLeft: 90 }] };
  const first = planReminders(input);
  assert.deepEqual(kinds(first), ['warranty']);
  assert.deepEqual(first.messages[0].rows.map((entry) => entry.itemId), ['battery']);
  assert.deepEqual(kinds(planReminders({ ...input, state: first.nextState })), []);
});

test('an ended or replaced warranty is not sent', () => {
  const cover = { itemId: 'battery', until: '2027-12-03', daysLeft: 5, isActive: false };
  assert.deepEqual(kinds(planReminders({ ...base, today: '2027-11-28', lastReadingDate: '2027-11-28', warranties: [cover] })), []);
});

test('warned keys are dropped once a warranty is no longer active', () => {
  const state = { warned: { 'battery:2025-01-01': true, 'shock:2027-12-20': true } };
  const covers = [{ itemId: 'shock', until: '2027-12-20', daysLeft: 10, isActive: true }];
  const plan = planReminders({ ...base, today: '2027-12-10', lastReadingDate: '2027-12-10', warranties: covers, state });
  assert.deepEqual(plan.nextState.warned, { 'shock:2027-12-20': true });
});

test('a long warranty list is sent in batches, so none is marked without being sent', () => {
  const covers = Array.from({ length: 12 }, (_, index) => ({ itemId: `p${index}`, until: '2027-12-20', daysLeft: 5, isActive: true }));
  const plan = planReminders({ ...base, today: '2027-12-15', lastReadingDate: '2027-12-15', warranties: covers });
  assert.equal(plan.messages[0].rows.length, 10);
  assert.equal(Object.keys(plan.nextState.warned).length, 10);
});
