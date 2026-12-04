// "My car": spec sheet, part warranties, the mod build sheet, tyre tread and fuel economy.
import {
  buildSheet, fuelEconomy, SPEC_SUGGESTIONS, TYRE_LABELS, TYRE_POSITIONS, treadSeries, updateSpec, warranties,
} from '../core/extras.js';
import { formatDate, formatKm } from '../core/schedule.js';
import { h, submitting } from './dom.js';
import { t } from '../core/i18n.js';

const baht = (value) => t('{amount} บาท', { amount: formatKm(value) });
const kmLabel = (km, isEstimated) => `${isEstimated ? '~' : ''}${formatKm(km)} km`;

// Suggested labels are stored as their Thai source text, so they follow the language switch.
const specRow = (row = { label: '', value: '' }) => {
  const shown = t(row.label);
  return h('div', { class: 'grid-2 spec-row' },
    h('input', {
      name: 'specLabel', 'aria-label': t('หัวข้อ'), maxlength: 60, value: shown, placeholder: t('หัวข้อ'), 'data-key': row.label,
    }),
    h('input', { name: 'specValue', 'aria-label': shown || t('ค่า'), maxlength: 200, value: row.value, placeholder: t('ค่า') }));
};

const labelOf = (input) => (input.dataset.key && input.value === t(input.dataset.key) ? input.dataset.key : input.value);

const specSection = (ctx) => {
  const saved = ctx.data.car.spec ?? [];
  const rows = saved.length ? saved : SPEC_SUGGESTIONS.map((label) => ({ label, value: '' }));
  const list = h('div', { class: 'stack' }, rows.map(specRow));
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, t('บันทึกสเปก'));
  const onSubmit = async (event) => {
    event.preventDefault();
    error.hidden = true;
    const labels = [...event.target.querySelectorAll('[name=specLabel]')].map(labelOf);
    const values = [...event.target.querySelectorAll('[name=specValue]')].map((input) => input.value);
    // Rows left without a value are suggestions the owner skipped.
    const entered = labels.map((label, index) => ({ label, value: values[index] })).filter((row) => row.value.trim());
    try {
      await submitting(save, () => ctx.mutate((data) => updateSpec(data, entered), 'car: spec'));
      ctx.toast(t('บันทึกแล้ว'));
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    }
  };
  return h('section', { id: 's-spec' },
    h('h2', {}, t('สเปกรถ')),
    h('form', { class: 'card stack', onSubmit, novalidate: true },
      h('p', { class: 'muted' }, t('ข้อมูลที่ต้องใช้ตอนเข้าร้าน แถวที่ไม่ใส่ค่าจะไม่ถูกบันทึก')),
      list,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onClick: () => list.append(specRow()) }, t('เพิ่มแถว')),
        save),
      error));
};

const warrantyRow = (cover) => h('li', { class: 'row' },
  h('span', { class: 'row-name' }, [cover.name, cover.brand].filter(Boolean).join(' · ')),
  h('span', { class: `row-left${cover.isActive ? '' : ' muted'}` },
    cover.isActive ? t('อีก {days} วัน', { days: cover.daysLeft }) : t('หมดแล้ว')),
  h('span', { class: 'row-sub' }, [t('ถึง {date}', { date: formatDate(cover.until) }), cover.shop].filter(Boolean).join(' · ')));

const warrantySection = (ctx) => {
  const list = warranties(ctx.data, ctx.today);
  return h('section', { id: 's-warranty' },
    h('h2', {}, t('ประกันชิ้นส่วน')),
    list.length ? h('ul', { class: 'list' }, list.map(warrantyRow))
      : h('p', { class: 'card muted' }, t('ยังไม่มีประกัน ใส่ "ประกันถึง" ตอนบันทึกการเข้าอู่')));
};

const modRow = (mod) => h('li', { class: 'row' },
  h('a', { class: 'row-name', href: `#/visit/${encodeURIComponent(mod.id)}` }, mod.note.split(' · ')[0] || mod.names.join(', ')),
  h('span', { class: 'row-left' }, mod.cost === null ? t('ไม่ทราบราคา') : baht(mod.cost)),
  h('span', { class: 'row-sub' }, [formatDate(mod.date), kmLabel(mod.km, mod.isKmEstimated), mod.brands.join(' · '), mod.shop]
    .filter(Boolean).join(' · ')));

const buildSection = (ctx) => {
  const sheet = buildSheet(ctx.data);
  if (sheet.mods.length === 0) return null;
  const unknown = sheet.unknownCount ? t(' · ไม่ทราบราคา {count} รายการ', { count: sheet.unknownCount }) : '';
  return h('section', { id: 's-build' },
    h('h2', {}, t('ของแต่ง')),
    h('p', { class: 'muted' }, t('รวมที่รู้ราคา {amount}', { amount: baht(sheet.total) }) + unknown),
    h('ul', { class: 'list' }, sheet.mods.map(modRow)));
};

const treadSection = (ctx) => {
  const series = treadSeries(ctx.data);
  const last = series.points[series.points.length - 1];
  const pressure = [...ctx.data.readings].reverse().find((reading) => Number.isFinite(reading.pressure));
  const body = last
    ? [
      h('div', { class: 'stats' }, TYRE_POSITIONS.map((position) => h('div', { class: 'stat' },
        h('b', { class: 'num' }, last.values[position] === undefined ? '–' : `${last.values[position]}`),
        h('span', {}, t(TYRE_LABELS[position]))))),
      h('p', { class: 'muted' }, [
        t('วัดล่าสุด {date} ที่ {km}', { date: formatDate(last.date), km: kmLabel(last.km, false) }),
        series.wearPer10k === null ? t('วัดอีกครั้งเพื่อดูอัตราสึก') : t('สึก {mm} มม. ต่อ 10,000 km', { mm: series.wearPer10k }),
        series.kmToLimit === null ? '' : t('ถึง {limit} มม. อีกราว {km} km', { limit: series.limitMm, km: formatKm(series.kmToLimit) }),
      ].filter(Boolean).join(' · ')),
    ]
    : h('p', { class: 'muted' }, t('ยังไม่มีข้อมูลดอกยาง กรอกได้ตอนจดเลขไมล์ (ข้อมูลเพิ่มเติม)'));
  return h('section', { id: 's-tread' },
    h('h2', {}, t('ยาง')),
    h('div', { class: 'card stack' }, body,
      pressure ? h('p', { class: 'muted' }, t('ลมยางล่าสุด {psi} psi เมื่อ {date}', { psi: pressure.pressure, date: formatDate(pressure.date) })) : null));
};

const tankRow = (tank) => h('li', { class: 'row' },
  h('span', { class: 'row-name' }, t('{from} ถึง {to}', { from: formatDate(tank.from), to: formatDate(tank.to) })),
  h('span', { class: 'row-left' }, t('{value} km/ลิตร', { value: tank.kmPerLitre })),
  h('span', { class: 'row-sub' }, [`${formatKm(tank.km)} km`, t('{litres} ลิตร', { litres: tank.litres }),
    tank.bahtPerKm === null ? '' : t('{baht} บาท/km', { baht: tank.bahtPerKm })].filter(Boolean).join(' · ')));

const fuelSection = (ctx) => {
  const economy = fuelEconomy(ctx.data);
  return h('section', { id: 's-fuel' },
    h('h2', {}, t('สิ้นเปลืองน้ำมัน')),
    economy.average === null
      ? h('p', { class: 'card muted' }, t('ต้องมีการเติมเต็มถังอย่างน้อย 2 ครั้ง กรอกได้ตอนจดเลขไมล์ (ข้อมูลเพิ่มเติม)'))
      : [h('p', { class: 'muted' }, t('เฉลี่ย {value} km/ลิตร', { value: economy.average })),
        h('ul', { class: 'list' }, [...economy.tanks].reverse().map(tankRow))]);
};

export const renderMyCar = (ctx) => h('div', { class: 'stack' },
  h('h1', {}, t('รถของฉัน')),
  h('p', { class: 'muted' }, ctx.data.car.name),
  warrantySection(ctx),
  specSection(ctx),
  buildSection(ctx),
  treadSection(ctx),
  fuelSection(ctx));
