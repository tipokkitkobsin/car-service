// Decides what to send. Sending and saving are the caller's job.
import { daysBetween } from './schedule.js';

const LAST_STAGE_DAYS = 7;
const LAST_STAGE_KM = 300;
const ASK_KM_EVERY_DAYS = 30;
const MONDAY = 1;

const WATCH_STAGE = 3;
const WARRANTY_NOTICE_DAYS = 30;

const stageFor = (row) => (row.state === 'watch' ? WATCH_STAGE : null) ?? (
  row.daysLeft <= LAST_STAGE_DAYS || (row.kmLeft !== null && row.kmLeft <= LAST_STAGE_KM) ? 2 : 1
);
const keyFor = (row) => `${row.item.id}:${row.dueDate}:${row.dueKm ?? ''}`;
const isMonday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() === MONDAY;
const isDue = (since, today) => !since || daysBetween(since, today) >= ASK_KM_EVERY_DAYS;

const planSoon = (rows, sent) => {
  const soon = rows.filter((row) => row.state === 'soon' || row.state === 'watch');
  const nextSent = Object.fromEntries(soon.map((row) => [
    keyFor(row), Math.max(stageFor(row), sent[keyFor(row)] ?? 0),
  ]));
  const fresh = soon.filter((row) => stageFor(row) > (sent[keyFor(row)] ?? 0));
  return { fresh, nextSent };
};

// A part warranty about to end is sent once, so there is time to claim it.
const warrantyKey = (cover) => `${cover.itemId}:${cover.until}`;
const planWarranty = (covers, warned) => {
  const ending = covers.filter((cover) => cover.isActive && cover.daysLeft <= WARRANTY_NOTICE_DAYS && !warned[warrantyKey(cover)]);
  return { ending, nextWarned: { ...warned, ...Object.fromEntries(ending.map((cover) => [warrantyKey(cover), true])) } };
};

export const planReminders = ({
  rows, today, lastReadingDate, estimateKm, state = {}, warranties = [],
}) => {
  const { fresh, nextSent } = planSoon(rows, state.sent ?? {});
  const { ending, nextWarned } = planWarranty(warranties, state.warned ?? {});
  const overdue = rows.filter((row) => row.state === 'overdue');
  const shouldDigest = overdue.length > 0 && isMonday(today) && state.lastDigest !== today;
  const shouldAsk = isDue(lastReadingDate, today) && isDue(state.lastAsk, today);
  const messages = [
    ...(fresh.some((row) => row.state === 'soon') ? [{ kind: 'soon', rows: fresh.filter((row) => row.state === 'soon') }] : []),
    ...(fresh.some((row) => row.state === 'watch') ? [{ kind: 'watch', rows: fresh.filter((row) => row.state === 'watch') }] : []),
    ...(shouldDigest ? [{ kind: 'overdue', rows: overdue }] : []),
    ...(ending.length ? [{ kind: 'warranty', rows: ending }] : []),
    ...(shouldAsk ? [{ kind: 'askKm', estimateKm, lastReadingDate }] : []),
  ];
  const nextState = {
    sent: nextSent,
    warned: nextWarned,
    lastDigest: shouldDigest ? today : state.lastDigest ?? null,
    lastAsk: shouldAsk ? today : state.lastAsk ?? null,
  };
  return { messages, nextState };
};
