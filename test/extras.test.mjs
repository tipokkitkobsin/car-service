import test from 'node:test';
import assert from 'node:assert/strict';
import { costSummary } from '../web/core/costs.js';
import {
  buildSheet, fuelEconomy, treadSeries, validateExtras, validateWarranty, warranties,
} from '../web/core/extras.js';
import { makeData, visit } from './fixture.mjs';

const paid = (id, date, km, cost, kind = 'part', itemIds = ['tyre']) => ({ ...visit(id, date, km, itemIds), cost, kind });

test('cost summary totals known costs and counts visits without a price', () => {
  const data = makeData({
    visits: [paid('a', '2025-03-01', 90000, 1000, 'service'), paid('b', '2026-02-01', 100000, 3000, 'mod'), visit('c', '2026-03-01', 101000, ['oil'])],
  });
  const summary = costSummary(data, '2026-06-01');
  assert.equal(summary.total, 4000);
  assert.equal(summary.knownCount, 2);
  assert.equal(summary.unknownCount, 1);
  assert.equal(summary.thisYear, 3000);
  assert.deepEqual(summary.byKind.map((row) => [row.kind, row.total]), [['mod', 3000], ['service', 1000]]);
  assert.deepEqual(summary.byYear.map((row) => [row.year, row.total, row.unknownCount]), [['2026', 3000, 1], ['2025', 1000, 0]]);
});

test('cost per km divides the known total by the km driven since delivery', () => {
  const data = makeData({ visits: [paid('a', '2025-03-01', 100000, 5000)] });
  assert.equal(costSummary(data, '2025-03-01').perKm, 0.05);
});

test('cost summary of a car with no prices is empty, not NaN', () => {
  const summary = costSummary(makeData({ visits: [visit('a', '2025-03-01', 1000, ['oil'])] }), '2025-03-01');
  assert.equal(summary.total, 0);
  assert.equal(summary.perKm, null);
});

test('warranties list each covered part with days left, active first', () => {
  const data = makeData({
    items: [...makeData().items, { id: 'battery', name: 'Battery', rule: 'interval', intervalDays: 600 }],
    visits: [
      { ...visit('a', '2024-01-01', 80000, ['tyre']), parts: { tyre: 'Old' }, warranty: { tyre: '2025-01-01' } },
      { ...visit('b', '2026-12-04', 113000, ['battery']), parts: { battery: 'GS' }, warranty: { battery: '2027-12-03' } },
    ],
  });
  const list = warranties(data, '2026-12-04');
  assert.deepEqual(list.map((row) => [row.itemId, row.brand, row.isActive, row.daysLeft]), [
    ['battery', 'GS', true, 364], ['tyre', 'Old', false, -702],
  ]);
});

test('a warranty is replaced by a newer install of the same part', () => {
  const data = makeData({
    visits: [
      { ...visit('a', '2024-01-01', 80000, ['tyre']), warranty: { tyre: '2027-01-01' } },
      visit('b', '2025-01-01', 90000, ['tyre']),
    ],
  });
  assert.equal(warranties(data, '2025-06-01')[0].isActive, false);
});

test('warranty dates must be real, after the visit, and for a chosen item', () => {
  const base = { ...visit('a', '2026-01-01', 1000, ['tyre']) };
  assert.deepEqual(validateWarranty({ ...base, warranty: { tyre: '2027-01-01' } }), []);
  assert.equal(validateWarranty({ ...base, warranty: { tyre: '2025-01-01' } }).length, 1);
  assert.equal(validateWarranty({ ...base, warranty: { oil: '2027-01-01' } }).length, 1);
  assert.equal(validateWarranty({ ...base, warranty: { tyre: '2027-02-30' } }).length, 1);
  assert.deepEqual(validateWarranty(base), []);
});

test('build sheet lists mods newest first with names, brands and total cost', () => {
  const data = makeData({
    visits: [
      { ...paid('a', '2024-01-01', 80000, 20000, 'mod'), parts: { tyre: 'Wheels X' }, note: 'Wheels · 18 inch' },
      { ...paid('b', '2025-01-01', 90000, null, 'mod', ['cloth']) },
      paid('c', '2025-02-01', 91000, 500, 'part'),
    ],
  });
  const sheet = buildSheet(data);
  assert.deepEqual(sheet.mods.map((mod) => mod.date), ['2025-01-01', '2024-01-01']);
  assert.deepEqual(sheet.mods[1].names, ['Tyre']);
  assert.deepEqual(sheet.mods[1].brands, ['Wheels X']);
  assert.equal(sheet.total, 20000);
  assert.equal(sheet.unknownCount, 1);
});

test('tread series gives the shallowest tyre per check and wear per 10,000 km', () => {
  const data = makeData({
    readings: [
      { date: '2025-01-01', km: 90000, tread: { fl: 7, fr: 7.2, rl: 7.5, rr: 7.4 } },
      { date: '2025-06-01', km: 95000 },
      { date: '2026-01-01', km: 100000, tread: { fl: 5, fr: 5.4, rl: 6, rr: 6.1 } },
    ],
  });
  const series = treadSeries(data);
  assert.deepEqual(series.points.map((point) => [point.km, point.min]), [[90000, 7], [100000, 5]]);
  assert.equal(series.wearPer10k, 2);
  assert.equal(series.kmToLimit, 17000);
});

test('fuel economy counts km per litre from one full tank to the next', () => {
  const data = makeData({
    readings: [
      { date: '2026-01-01', km: 100000, fuel: { litres: 40, cost: 1400, isFull: true } },
      { date: '2026-01-05', km: 100200, fuel: { litres: 10, cost: 350, isFull: false } },
      { date: '2026-01-10', km: 100600, fuel: { litres: 30, cost: 1050, isFull: true } },
    ],
  });
  const economy = fuelEconomy(data);
  assert.equal(economy.tanks.length, 1);
  assert.equal(economy.tanks[0].kmPerLitre, 15);
  assert.equal(economy.tanks[0].bahtPerKm, 2.33);
  assert.equal(economy.average, 15);
});

test('fuel economy needs two full tanks', () => {
  const data = makeData({ readings: [{ date: '2026-01-01', km: 100000, fuel: { litres: 40, cost: 1400, isFull: true } }] });
  assert.equal(fuelEconomy(data).average, null);
});

test('reading extras accept sane tread, pressure and fuel and reject nonsense', () => {
  assert.deepEqual(validateExtras({ tread: { fl: 6, fr: 6, rl: 7, rr: 7 }, pressure: 35, fuel: { litres: 40, cost: 1400, isFull: true } }), []);
  assert.deepEqual(validateExtras({}), []);
  assert.equal(validateExtras({ tread: { fl: 40 } }).length, 1);
  assert.equal(validateExtras({ pressure: 300 }).length, 1);
  assert.equal(validateExtras({ fuel: { litres: 0, isFull: true } }).length, 1);
});

test('spec rows are trimmed, blank rows dropped, and too-long text rejected', async () => {
  const { cleanSpec } = await import('../web/core/extras.js');
  assert.deepEqual(cleanSpec([{ label: ' Oil ', value: ' 0W-20 4.2 L ' }, { label: '', value: '' }]), [{ label: 'Oil', value: '0W-20 4.2 L' }]);
  assert.throws(() => cleanSpec([{ label: 'x'.repeat(61), value: 'y' }]), /ยาว/);
  assert.throws(() => cleanSpec([{ label: '', value: 'y' }]), /หัวข้อ/);
});

test('tread wear compares only the tyres measured both times', () => {
  const data = makeData({
    readings: [
      { date: '2025-01-01', km: 90000, tread: { rl: 8 } },
      { date: '2026-01-01', km: 100000, tread: { fl: 5, fr: 5, rl: 7, rr: 7 } },
    ],
  });
  assert.equal(treadSeries(data).wearPer10k, 1);
});

test('a tank with no distance is skipped, not shown as null', () => {
  const data = makeData({
    readings: [
      { date: '2026-01-01', km: 100000, fuel: { litres: 40, cost: 1400, isFull: true } },
      { date: '2026-01-02', km: 100000, fuel: { litres: 2, cost: 70, isFull: true } },
      { date: '2026-01-10', km: 100500, fuel: { litres: 25, cost: 875, isFull: true } },
    ],
  });
  const economy = fuelEconomy(data);
  assert.deepEqual(economy.tanks.map((tank) => tank.kmPerLitre), [20]);
  assert.equal(economy.average, 20);
});

test('km at delivery is taken off the km counted from delivery', async () => {
  const { lifespans } = await import('../web/core/insights.js');
  const base = makeData({ visits: [paid('a', '2025-03-01', 100014, 5000)] });
  const data = { ...base, car: { ...base.car, deliveredKm: 14 } };
  assert.equal(costSummary(data, '2025-03-01').perKm, 0.05);
  assert.equal(lifespans(data, 'tyre', '2025-03-01')[0].km, 100000);
});

test('the car accepts a km at delivery and rejects a negative one', async () => {
  const { updateCar } = await import('../web/core/items.js');
  assert.equal(updateCar(makeData(), { deliveredKm: 14 }).car.deliveredKm, 14);
  assert.throws(() => updateCar(makeData(), { deliveredKm: -1 }));
});
