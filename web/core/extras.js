// Enthusiast extras: part warranties, the mod build sheet, tyre tread and fuel economy.
import { daysBetween } from './schedule.js';
import { kindOf } from './timeline.js';
import { t, tx } from './i18n.js';

const TREAD_LIMIT_MM = 1.6;
const MAX_TREAD_MM = 20;
const MIN_PRESSURE = 10;
const MAX_PRESSURE = 80;
const MAX_LITRES = 200;
const MAX_FUEL_COST = 100000;
const KM_PER_WEAR_STEP = 10000;
export const TYRE_POSITIONS = ['fl', 'fr', 'rl', 'rr'];
export const TYRE_LABELS = { fl: tx('หน้าซ้าย'), fr: tx('หน้าขวา'), rl: tx('หลังซ้าย'), rr: tx('หลังขวา') };

const roundTo = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const nameMap = (data) => new Map(data.items.map((item) => [item.id, item.name]));

// One row per part a visit put under warranty. A newer install of the same part ends the old cover.
export const warranties = (data, today) => {
  const names = nameMap(data);
  const isReplaced = (visit, itemId) => data.visits.some((other) => other.date > visit.date && other.itemIds.includes(itemId));
  const rows = data.visits.flatMap((visit) => Object.entries(visit.warranty ?? {}).map(([itemId, until]) => {
    const daysLeft = daysBetween(today, until);
    return {
      itemId, name: names.get(itemId) ?? itemId, brand: visit.parts?.[itemId] ?? '', from: visit.date, until,
      shop: visit.shop ?? '', visitId: visit.id, daysLeft, isActive: daysLeft >= 0 && !isReplaced(visit, itemId),
    };
  }));
  const active = rows.filter((row) => row.isActive).sort((a, b) => a.daysLeft - b.daysLeft);
  const ended = rows.filter((row) => !row.isActive).sort((a, b) => b.until.localeCompare(a.until));
  return [...active, ...ended];
};

export const validateWarranty = (visit) => Object.entries(visit.warranty ?? {}).flatMap(([itemId, until]) => {
  if (!visit.itemIds.includes(itemId)) return [t('ประกันต้องเป็นของงานที่เลือก')];
  if (!isIsoDate(until)) return [t('วันหมดประกันไม่ถูกต้อง')];
  if (until <= visit.date) return [t('วันหมดประกันต้องหลังวันที่ทำ')];
  return [];
});

export const buildSheet = (data) => {
  const names = nameMap(data);
  const mods = data.visits
    .filter((visit) => kindOf(visit) === 'mod')
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((visit) => ({
      id: visit.id,
      date: visit.date,
      km: visit.km,
      isKmEstimated: Boolean(visit.isKmEstimated),
      names: visit.itemIds.map((id) => names.get(id) ?? id),
      brands: [...new Set(Object.values(visit.parts ?? {}))],
      cost: Number.isFinite(visit.cost) ? visit.cost : null,
      shop: visit.shop ?? '',
      note: visit.note ?? '',
    }));
  return {
    mods,
    total: mods.reduce((sum, mod) => sum + (mod.cost ?? 0), 0),
    unknownCount: mods.filter((mod) => mod.cost === null).length,
  };
};

const byDate = (a, b) => a.date.localeCompare(b.date);

// Shallowest tyre at each check, how fast it wears, and how far to the 1.6 mm wear bar.
export const treadSeries = (data) => {
  const points = data.readings
    .filter((reading) => reading.tread && Object.keys(reading.tread).length > 0)
    .sort(byDate)
    .map((reading) => ({
      date: reading.date, km: reading.km, values: reading.tread, min: Math.min(...Object.values(reading.tread)),
    }));
  const first = points[0];
  const last = points[points.length - 1];
  const kmSpan = points.length > 1 ? last.km - first.km : 0;
  // Wear compares only the tyres measured at both checks.
  const shared = first ? Object.keys(last.values).filter((position) => position in first.values) : [];
  const minOf = (values) => Math.min(...shared.map((position) => values[position]));
  const wear = kmSpan > 0 && shared.length
    ? roundTo(((minOf(first.values) - minOf(last.values)) / kmSpan) * KM_PER_WEAR_STEP, 2) : null;
  const kmToLimit = wear > 0 ? Math.max(0, Math.round(((last.min - TREAD_LIMIT_MM) / wear) * KM_PER_WEAR_STEP)) : null;
  return { points, wearPer10k: wear, kmToLimit, limitMm: TREAD_LIMIT_MM };
};

// km per litre from one full tank to the next; partial fills in between add their litres.
export const fuelEconomy = (data) => {
  const fills = data.readings.filter((reading) => reading.fuel).sort(byDate);
  const tanks = [];
  let lastFull = null;
  let pending = [];
  fills.forEach((fill) => {
    pending = [...pending, fill];
    if (!fill.fuel.isFull) return;
    const km = lastFull ? fill.km - lastFull.km : 0;
    // A full fill with no distance since the last one (a top-up) starts a new tank without a result.
    if (km > 0) {
      const litres = pending.reduce((sum, entry) => sum + entry.fuel.litres, 0);
      const costs = pending.map((entry) => entry.fuel.cost);
      const hasAllCosts = costs.every(Number.isFinite);
      tanks.push({
        from: lastFull.date, to: fill.date, km, litres,
        kmPerLitre: roundTo(km / litres, 1),
        bahtPerKm: hasAllCosts ? roundTo(costs.reduce((sum, cost) => sum + cost, 0) / km, 2) : null,
      });
    }
    lastFull = fill;
    pending = [];
  });
  const totalKm = tanks.reduce((sum, tank) => sum + tank.km, 0);
  const totalLitres = tanks.reduce((sum, tank) => sum + tank.litres, 0);
  return {
    fills,
    tanks,
    average: totalKm > 0 && totalLitres > 0 ? roundTo(totalKm / totalLitres, 1) : null,
  };
};

const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

const treadErrors = (tread) => {
  if (tread === undefined) return [];
  const entries = Object.entries(tread);
  const isOk = entries.every(([position, mm]) => TYRE_POSITIONS.includes(position) && inRange(mm, 0, MAX_TREAD_MM));
  return isOk ? [] : [t('ความลึกดอกยางต้องอยู่ระหว่าง 0–20 มม.')];
};

const fuelErrors = (fuel) => {
  if (fuel === undefined) return [];
  const isCostOk = fuel.cost === null || fuel.cost === undefined || inRange(fuel.cost, 0, MAX_FUEL_COST);
  return fuel.litres > 0 && fuel.litres <= MAX_LITRES && isCostOk && typeof fuel.isFull === 'boolean'
    ? [] : [t('ข้อมูลเติมน้ำมันไม่ถูกต้อง')];
};

export const validateExtras = ({ tread, pressure, fuel }) => [
  ...treadErrors(tread),
  ...(pressure === undefined || inRange(pressure, MIN_PRESSURE, MAX_PRESSURE) ? [] : [t('ลมยางต้องอยู่ระหว่าง 10–80 psi')]),
  ...fuelErrors(fuel),
];

const MAX_SPEC_ROWS = 40;
const MAX_SPEC_LABEL = 60;
const MAX_SPEC_VALUE = 200;

// Labels offered on an empty spec sheet. Values stay the owner's own.
export const SPEC_SUGGESTIONS = [
  tx('น้ำมันเครื่อง (เบอร์/ปริมาณ)'), tx('น้ำมันเกียร์'), tx('น้ำมันเบรก'), tx('น้ำยาหม้อน้ำ'), tx('ขนาดยาง'), tx('ลมยาง (หน้า/หลัง)'),
  tx('ขนาดแม็ก/ออฟเซ็ต'), tx('แรงบิดน็อตล้อ'), tx('แบตเตอรี่'), tx('หลอดไฟหน้า (ต่ำ/สูง)'), tx('หลอดไฟตัดหมอก'), tx('ใบปัดน้ำฝน (คนขับ/ผู้โดยสาร)'),
];

export const cleanSpec = (rows) => {
  const kept = rows
    .map((row) => ({ label: String(row.label ?? '').trim(), value: String(row.value ?? '').trim() }))
    .filter((row) => row.label || row.value);
  if (kept.length > MAX_SPEC_ROWS) throw new Error(t('สเปกยาวเกินไป'));
  if (kept.some((row) => !row.label)) throw new Error(t('ใส่หัวข้อของสเปกทุกแถว'));
  if (kept.some((row) => row.label.length > MAX_SPEC_LABEL || row.value.length > MAX_SPEC_VALUE)) throw new Error(t('ข้อความสเปกยาวเกินไป'));
  return kept;
};

export const updateSpec = (data, rows) => ({ ...data, car: { ...data.car, spec: cleanSpec(rows) } });

const sumFuel = (before, added) => ({
  litres: roundTo(before.litres + added.litres, 2),
  cost: Number.isFinite(before.cost) && Number.isFinite(added.cost) ? before.cost + added.cost : null,
  isFull: added.isFull,
});

// A new reading on a day that already has one keeps that day's details; a second fill adds up.
export const mergeReading = (existing, reading) => {
  if (!existing) return reading;
  const fuel = existing.fuel && reading.fuel ? sumFuel(existing.fuel, reading.fuel) : reading.fuel ?? existing.fuel;
  return { ...existing, ...reading, ...(fuel ? { fuel } : {}) };
};
