// Money spent on the car, from the cost saved on each visit. Visits without a price are counted, not guessed.
import { deliveryKm, estimateKm, kmAt } from './schedule.js';
import { kindOf } from './timeline.js';

const roundTo = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
const hasCost = (visit) => Number.isFinite(visit.cost);
const sumCost = (visits) => visits.filter(hasCost).reduce((sum, visit) => sum + visit.cost, 0);
const perKmOf = (total, km) => (total > 0 && km > 0 ? roundTo(total / km, 2) : null);

// km driven in a calendar year; the delivery year starts from 0.
export const kmInYear = (data, year, today) => {
  const startKm = `${year}-01-01` <= data.car.deliveredOn ? deliveryKm(data.car) : kmAt(data, `${Number(year) - 1}-12-31`);
  const endDate = `${year}-12-31` > today ? today : `${year}-12-31`;
  return Math.max(0, kmAt(data, endDate) - startKm);
};

const yearRow = (data, visits, year, today) => {
  const inYear = visits.filter((visit) => visit.date.startsWith(year));
  const total = sumCost(inYear);
  const km = kmInYear(data, year, today);
  return {
    year, total, km, perKm: perKmOf(total, km), unknownCount: inYear.filter((visit) => !hasCost(visit)).length,
  };
};

const kindRows = (visits) => {
  const totals = visits.filter(hasCost).reduce((acc, visit) => {
    const kind = kindOf(visit);
    return { ...acc, [kind]: (acc[kind] ?? 0) + visit.cost };
  }, {});
  return Object.entries(totals)
    .map(([kind, total]) => ({ kind, total }))
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total);
};

export const costSummary = (data, today) => {
  const visits = data.visits.filter((visit) => visit.date <= today);
  const total = sumCost(visits);
  const years = [...new Set(visits.map((visit) => visit.date.slice(0, 4)))].sort().reverse();
  return {
    total,
    knownCount: visits.filter(hasCost).length,
    unknownCount: visits.filter((visit) => !hasCost(visit)).length,
    thisYear: sumCost(visits.filter((visit) => visit.date.startsWith(today.slice(0, 4)))),
    perKm: perKmOf(total, estimateKm(data, today).km - deliveryKm(data.car)),
    byKind: kindRows(visits),
    byYear: years.map((year) => yearRow(data, visits, year, today)),
  };
};
