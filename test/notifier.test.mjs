import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMessage } from '../notifier/format.js';
import { runReminders } from '../notifier/run.js';
import { makeData, visit } from './fixture.mjs';

const row = { item: { name: 'Oil' }, state: 'overdue', dueDate: '2026-10-05', dueKm: 120000, kmLeft: 500, daysLeft: -50, roundsOver: 1 };

test('overdue message names the item and how many rounds it is late', () => {
  const payload = formatMessage({ kind: 'overdue', rows: [row] }, 'https://example.test/');
  assert.match(payload.content, /Oil/);
  assert.match(payload.content, /เกินมา 1 รอบ/);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
});

test('mileage question carries the estimate and an input button', () => {
  const payload = formatMessage({ kind: 'askKm', estimateKm: 115000, lastReadingDate: '2026-11-23' }, 'https://example.test/');
  assert.match(payload.content, /115,000/);
  assert.equal(payload.components[0].components[0].custom_id, 'km:open');
});

test('a long list stays inside the Discord limit', () => {
  const rows = Array.from({ length: 200 }, (_, index) => ({ ...row, item: { name: `Item ${index}` } }));
  assert.ok(formatMessage({ kind: 'overdue', rows }, 'https://example.test/').content.length <= 2000);
});

const data = () => makeData({ visits: [visit('v1', '2026-01-01', 100000, ['oil'])] });

test('state is returned only after every message is sent', async () => {
  const sent = [];
  const next = await runReminders({
    data: data(), state: {}, today: '2026-07-06', siteUrl: 'https://example.test/', send: async (payload) => sent.push(payload),
  });
  assert.ok(sent.length >= 1);
  assert.equal(next.lastDigest, '2026-07-06');
});

test('a failure keeps the state of messages already sent', async () => {
  const saved = [];
  let calls = 0;
  const twoKinds = makeData({
    visits: [visit('v1', '2026-01-01', 100000, ['oil']), visit('v2', '2026-01-01', 100000, ['plug'])],
    readings: [{ date: '2026-01-01', km: 100000 }],
  });
  const send = async () => { calls += 1; if (calls === 2) throw new Error('down'); };
  await assert.rejects(runReminders({
    data: twoKinds, state: {}, today: '2026-07-06', siteUrl: 'https://example.test/', send, save: async (state) => saved.push(state),
  }), /down/);
  assert.equal(saved.at(-1).lastDigest, '2026-07-06');
  assert.equal(saved.at(-1).lastAsk ?? null, null);
});

test('a failed send rejects', async () => {
  await assert.rejects(runReminders({
    data: data(), state: {}, today: '2026-07-06', siteUrl: 'https://example.test/', send: async () => { throw new Error('down'); },
  }), /down/);
});

test('readJson falls back when the file does not exist yet', async () => {
  const { readJson } = await import('../notifier/state.js');
  const readState = (read) => readJson(read, {});
  const missing = async () => { throw Object.assign(new Error('nope'), { code: 'ENOENT' }); };
  assert.deepEqual(await readState(missing), {});
  assert.deepEqual(await readState(async () => '{"a":1}'), { a: 1 });
  await assert.rejects(readState(async () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); }));
});

test('readJson can report a missing car file as null', async () => {
  const { readJson } = await import('../notifier/state.js');
  assert.equal(await readJson(async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); }, null), null);
});

test('reminder messages follow the chosen language', async () => {
  const { setLanguage } = await import('../web/core/i18n.js');
  setLanguage('en');
  const message = formatMessage({ kind: 'askKm', estimateKm: 12000, lastReadingDate: null }, 'https://example.test/');
  setLanguage('th');
  assert.match(message.content, /What is the odometer now/);
  assert.equal(message.components[0].components[0].label, 'Enter odometer');
});

test('with several cars, a message starts with the car name and its button names the car', () => {
  const message = formatMessage({ kind: 'askKm', estimateKm: 1000, lastReadingDate: null }, 'https://x/', { id: 'yaris', name: 'Yaris' });
  assert.match(message.content, /^\*\*Yaris\*\*\n/);
  const kmButton = message.components[0].components.find((button) => button.custom_id);
  assert.equal(kmButton.custom_id, 'km:open:yaris');
});

test('the first car keeps the old button id, so old messages still work', () => {
  const message = formatMessage({ kind: 'askKm', estimateKm: 1000, lastReadingDate: null }, 'https://x/', { id: 'main', name: 'Civic' });
  assert.equal(message.components[0].components.find((button) => button.custom_id).custom_id, 'km:open');
});

test('warranty reminder names the part, brand and end date', async () => {
  const { formatMessage } = await import('../notifier/format.js');
  const message = formatMessage({ kind: 'warranty', rows: [{ name: 'Battery', brand: 'GS', until: '2027-12-03', daysLeft: 20 }] }, 'https://example.test/');
  assert.match(message.content, /Battery/);
  assert.match(message.content, /GS/);
  assert.match(message.content, /03\/12\/27/);
});
