// Validation and immutable updates for maintenance items and car details.
import { isValidDate } from './records.js';
import { LANGUAGES, t } from './i18n.js';

export const RULES = ['interval', 'calendar', 'inspect', 'record', 'event'];

const MAX_NAME_LENGTH = 80;
const MAX_GROUP_LENGTH = 40;
const MAX_KM = 1000000;
const MAX_MONTHS = 240;
const MAX_DAYS = 7300;
const ID_SUFFIX_LENGTH = 4;
const COMMON_FIELDS = ['id', 'name', 'group', 'rule', 'qty', 'price', 'hasBrand', 'originalBrand', 'assumedLast'];
const RULE_FIELDS = {
  interval: ['intervalKm', 'intervalMonths', 'intervalDays', 'isSoft'],
  inspect: ['intervalKm', 'intervalMonths'],
  calendar: ['calendarMonth'],
  record: [],
  event: [],
};
const CAR_FIELDS = ['name', 'deliveredOn', 'deliveredKm', 'roundKm', 'roundMonths', 'language'];

const isWhole = (value, max) => Number.isInteger(value) && value > 0 && value <= max;

const intervalErrors = (item) => {
  const hasKmMonths = item.intervalKm !== undefined || item.intervalMonths !== undefined;
  if (item.rule === 'interval' && item.intervalDays !== undefined && !hasKmMonths) {
    return isWhole(item.intervalDays, MAX_DAYS) ? [] : [t('จำนวนวันต้องเป็นจำนวนเต็มบวก')];
  }
  return [
    ...(isWhole(item.intervalKm, MAX_KM) ? [] : [t('ระยะ km ต้องเป็นจำนวนเต็มบวก')]),
    ...(isWhole(item.intervalMonths, MAX_MONTHS) ? [] : [t('จำนวนเดือนต้องเป็นจำนวนเต็มบวก')]),
  ];
};

const ruleErrors = (item) => {
  if (!RULES.includes(item.rule)) return [t('แบบของรายการไม่ถูกต้อง')];
  if (item.rule === 'interval' || item.rule === 'inspect') return intervalErrors(item);
  if (item.rule === 'calendar') return isWhole(item.calendarMonth, 12) ? [] : [t('เดือนต้องอยู่ระหว่าง 1-12')];
  return [];
};

// The starting point of an item with no visit yet: a past date, and a whole km when given.
const startErrors = (start, today) => {
  if (start === undefined) return [];
  const isDateOk = isValidDate(start.date) && (!today || start.date <= today);
  const isKmOk = start.km === undefined || start.km === null || (Number.isInteger(start.km) && start.km >= 0 && start.km <= MAX_KM);
  return [
    ...(isDateOk ? [] : [t('วันที่ทำล่าสุดต้องเป็นวันที่ที่ผ่านมาแล้ว')]),
    ...(isKmOk ? [] : [t('เลขไมล์ที่ทำล่าสุดต้องเป็นจำนวนเต็มบวก')]),
  ];
};

export const validateItem = (item, today) => {
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  const group = item.group ?? '';
  return [
    ...(name && name.length <= MAX_NAME_LENGTH ? [] : [t('ต้องมีชื่อรายการ ไม่เกิน 80 ตัวอักษร')]),
    ...(typeof group === 'string' && group.length <= MAX_GROUP_LENGTH ? [] : [t('ชื่อหมวดยาวเกินไป')]),
    ...ruleErrors(item),
    ...startErrors(item.assumedLast, today),
  ];
};

// Keeps only the fields that mean something for the item's rule.
const cleanItem = (item) => {
  const allowed = new Set([...COMMON_FIELDS, ...(RULE_FIELDS[item.rule] ?? [])]);
  return Object.fromEntries(Object.entries(item)
    .filter(([key, value]) => allowed.has(key) && value !== undefined && value !== '')
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]));
};

const checked = (item, today) => {
  const errors = validateItem(item, today);
  if (errors.length) throw new Error(errors.join(' · '));
  return item;
};

const slugOf = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

export const makeItemId = (name, existingIds, random = Math.random) => {
  const base = slugOf(String(name)) || 'item';
  const taken = new Set(existingIds);
  for (;;) {
    const suffix = Math.floor(random() * 36 ** ID_SUFFIX_LENGTH).toString(36).padStart(ID_SUFFIX_LENGTH, '0');
    const id = `${base}-${suffix}`;
    if (!taken.has(id)) return id;
  }
};

// The item editor offers the groups already in use, plus a "new group" choice with its own name box.
export const NEW_GROUP = '__new__';

export const groupNames = (items) => [...new Set(items
  .map((item) => item.group)
  .filter((group) => typeof group === 'string' && group.trim()))];

export const chosenGroup = (choice, typed) => {
  if (choice !== NEW_GROUP) return choice;
  const name = typed.trim();
  if (!name) throw new Error(t('ใส่ชื่อหมวดใหม่'));
  return name;
};

export const itemInUse = (data, id) => data.visits.some((visit) => visit.itemIds.includes(id));

export const addItem = (data, item, today) => {
  if (data.items.some((entry) => entry.id === item.id)) throw new Error(t('รหัสรายการซ้ำ'));
  return { ...data, items: [...data.items, checked(cleanItem(item), today)] };
};

export const updateItem = (data, id, changes, today) => {
  if (!data.items.some((item) => item.id === id)) throw new Error(t('ไม่พบรายการนี้'));
  return {
    ...data,
    items: data.items.map((item) => (item.id === id ? checked(cleanItem({ ...item, ...changes, id }), today) : item)),
  };
};

export const deleteItem = (data, id) => {
  if (itemInUse(data, id)) throw new Error(t('ลบไม่ได้ เพราะมีประวัติใช้รายการนี้'));
  return { ...data, items: data.items.filter((item) => item.id !== id) };
};

const carErrors = (car) => [
  ...(typeof car.name === 'string' && car.name.trim() && car.name.length <= MAX_NAME_LENGTH ? [] : [t('ต้องมีชื่อรถ')]),
  ...(isValidDate(car.deliveredOn) ? [] : [t('วันรับรถไม่ถูกต้อง')]),
  ...(car.deliveredKm === undefined || (Number.isInteger(car.deliveredKm) && car.deliveredKm >= 0 && car.deliveredKm <= MAX_KM)
    ? [] : [t('เลขไมล์ตอนรับรถต้องเป็นจำนวนเต็ม 0 ขึ้นไป')]),
  ...(isWhole(car.roundKm, MAX_KM) ? [] : [t('ระยะรอบเช็คต้องเป็นจำนวนเต็มบวก')]),
  ...(isWhole(car.roundMonths, MAX_MONTHS) ? [] : [t('จำนวนเดือนของรอบต้องเป็นจำนวนเต็มบวก')]),
  ...(car.language === undefined || car.language in LANGUAGES ? [] : [t('ภาษาไม่ถูกต้อง')]),
];

export const updateCar = (data, changes) => {
  const allowed = Object.fromEntries(Object.entries(changes).filter(([key]) => CAR_FIELDS.includes(key)));
  const car = { ...data.car, ...allowed, name: String(allowed.name ?? data.car.name).trim() };
  const errors = carErrors(car);
  if (errors.length) throw new Error(errors.join(' · '));
  return { ...data, car };
};
