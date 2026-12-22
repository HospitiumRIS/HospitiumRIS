/**
 * Custom forms (#253): the rules engine. Show/hide rules on fields and sections, and
 * calculated fields. One engine for the form in the browser and the server on submit,
 * so the server never accepts what the form would reject. Pure.
 *
 * A rule (field.showIf or section.showIf):
 *   { match: 'all' | 'any', conditions: [{ source: 'field' | 'fact', key, op, value }] }
 *   null = always shown.
 *
 * A calculated field (type 'calculated', read-only) has config:
 *   { operation, inputs: [fieldKey], table, column, decimals, prefix, suffix }
 *
 * Rules and calculations may only use fields placed above them (and proposal facts).
 * That keeps every form free of circular rules, and lets one pass in form order work
 * out what is shown and every calculated value.
 */
import { FIELD_TYPES, allFields, definitionErrors, isInput } from './definition.js';

// ---------------------------------------------------------------------------
// Proposal facts a rule can use (given by the place the form is used, #254)

export const FACTS = {
  fundingSource: {
    label: 'Proposal: funding source',
    options: ['Internal Hospital Fund', 'National Health Institute', 'Government Research Grant', 'Private Industry Sponsor', 'Charitable Foundation', 'Academic Institution', 'Clinical Trial Sponsor', 'International Research Fund'],
  },
  researchArea: { label: 'Proposal: research area (study type)', list: true },
  submissionRoute: { label: 'Proposal: submission route', options: ['FORM', 'UPLOAD'], optionLabels: { FORM: 'Filled in the form', UPLOAD: 'Uploaded a document' } },
  department: { label: 'Proposal: department', list: true },
};

// ---------------------------------------------------------------------------
// Operators

export const OPERATORS = {
  equals: { label: 'is', needsValue: true },
  not_equals: { label: 'is not', needsValue: true },
  any_of: { label: 'is any of', needsValue: true, multiple: true },
  contains: { label: 'includes', needsValue: true },
  answered: { label: 'is answered', needsValue: false },
  empty: { label: 'is not answered', needsValue: false },
  gt: { label: 'is more than', needsValue: true },
  lt: { label: 'is less than', needsValue: true },
  before: { label: 'is before', needsValue: true },
  after: { label: 'is after', needsValue: true },
};

const NUMERIC = ['number', 'currency', 'rating', 'calculated'];
const TEXT = ['short_text', 'long_text', 'rich_text', 'email', 'phone', 'url', 'department'];

/** The operators that make sense for a field type (or a fact). */
export function operatorsFor(type) {
  if (type === 'single_choice') return ['equals', 'not_equals', 'any_of', 'answered', 'empty'];
  if (type === 'multi_choice') return ['contains', 'any_of', 'answered', 'empty'];
  if (type === 'yes_no') return ['equals'];
  if (NUMERIC.includes(type)) return ['equals', 'not_equals', 'gt', 'lt', 'answered', 'empty'];
  if (type === 'date') return ['equals', 'before', 'after', 'answered', 'empty'];
  if (TEXT.includes(type)) return ['equals', 'not_equals', 'contains', 'answered', 'empty'];
  if (type === 'fact:list') return ['contains', 'any_of', 'empty', 'answered'];
  if (type === 'fact') return ['equals', 'not_equals', 'any_of', 'answered', 'empty'];
  return ['answered', 'empty'];
}

/** Field types a rule can look at. */
export const canBeRuleSource = (type) => isInput(type) && !['group', 'file', 'date_range', 'person'].includes(type);
/** Field types a calculation can use. */
export const canBeCalcInput = (type) => NUMERIC.includes(type);

export const CALC_OPERATIONS = {
  sum: { label: 'Sum of', inputs: 'many' },
  subtract: { label: 'First minus the others', inputs: 'many' },
  multiply: { label: 'Multiply', inputs: 'many' },
  divide: { label: 'First divided by second', inputs: 2 },
  average: { label: 'Average of', inputs: 'many' },
  percent: { label: 'First as a % of second', inputs: 2 },
  count_answered: { label: 'Number of answered fields', inputs: 'many', anyType: true },
  table_sum: { label: 'Total of a table column', table: true },
  table_rows: { label: 'Number of rows in a table', table: true, noColumn: true },
};

// ---------------------------------------------------------------------------
// Values

const stripTags = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Is the answer empty for this type? */
export function isEmpty(type, v) {
  if (v === null || v === undefined) return true;
  if (type === 'rich_text') return !stripTags(v);
  if (type === 'yes_no') return typeof v !== 'boolean';
  if (type === 'declaration') return v !== true;
  if (type === 'date_range') return !v?.start && !v?.end;
  if (type === 'person') return !String(v?.name || '').trim();
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'number') return Number.isNaN(v);
  return String(v).trim() === '';
}

const toNumber = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const lower = (v) => String(v ?? '').trim().toLowerCase();

/** Does one condition hold? value: the answer (or fact) it looks at; type: its field type. */
export function testCondition(cond, value, type) {
  const v = value;
  const target = cond.value;
  switch (cond.op) {
    case 'answered': return !isEmpty(type, v);
    case 'empty': return isEmpty(type, v);
    case 'equals':
      if (type === 'yes_no') return v === (target === true || target === 'true' || target === 'yes');
      if (NUMERIC.includes(type)) return toNumber(v) !== null && toNumber(v) === toNumber(target);
      if (Array.isArray(v)) return v.map(lower).includes(lower(target));
      return !isEmpty(type, v) && lower(v) === lower(target);
    case 'not_equals':
      if (NUMERIC.includes(type)) return toNumber(v) !== toNumber(target);
      if (Array.isArray(v)) return !v.map(lower).includes(lower(target));
      return lower(v) !== lower(target);
    case 'any_of': {
      const list = (Array.isArray(target) ? target : [target]).map(lower);
      if (Array.isArray(v)) return v.some((x) => list.includes(lower(x)));
      return !isEmpty(type, v) && list.includes(lower(v));
    }
    case 'contains':
      if (Array.isArray(v)) return v.map(lower).includes(lower(target));
      return !isEmpty(type, v) && lower(type === 'rich_text' ? stripTags(v) : v).includes(lower(target));
    case 'gt': return toNumber(v) !== null && toNumber(target) !== null && toNumber(v) > toNumber(target);
    case 'lt': return toNumber(v) !== null && toNumber(target) !== null && toNumber(v) < toNumber(target);
    case 'before': return !isEmpty(type, v) && Boolean(target) && String(v) < String(target);
    case 'after': return !isEmpty(type, v) && Boolean(target) && String(v) > String(target);
    default: return false;
  }
}

/** Is a rule met? get(key) gives a field's current value; typeOf(key) its type. */
export function ruleHolds(rule, { get, typeOf, facts = {} }) {
  const conds = rule?.conditions || [];
  if (!conds.length) return true;
  const results = conds.map((c) => {
    if (c.source === 'fact') {
      const def = FACTS[c.key];
      return def ? testCondition(c, facts[c.key], def.list ? 'fact:list' : 'fact') : false;
    }
    return testCondition(c, get(c.key), typeOf(c.key));
  });
  return rule.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

/** A calculated value from the values around it, or null. */
export function calculate(field, get, typeOf) {
  const c = field.config || {};
  const op = c.operation;
  const round = (n) => (n === null || !Number.isFinite(n) ? null : Number(n.toFixed(Math.min(Math.max(c.decimals ?? 2, 0), 6))));
  if (op === 'table_rows') return (Array.isArray(get(c.table)) ? get(c.table) : []).length;
  if (op === 'table_sum') {
    const rows = Array.isArray(get(c.table)) ? get(c.table) : [];
    return round(rows.reduce((t, r) => t + (toNumber(r?.[c.column]) ?? 0), 0));
  }
  const inputs = c.inputs || [];
  if (op === 'count_answered') return inputs.filter((k) => !isEmpty(typeOf(k), get(k))).length;
  const nums = inputs.map((k) => toNumber(get(k)));
  const present = nums.filter((n) => n !== null);
  switch (op) {
    case 'sum': return round(present.reduce((a, b) => a + b, 0));
    case 'subtract': return nums[0] === null ? null : round(nums.slice(1).reduce((a, b) => a - (b ?? 0), nums[0]));
    case 'multiply': return present.length !== nums.length || !nums.length ? null : round(nums.reduce((a, b) => a * b, 1));
    case 'average': return present.length ? round(present.reduce((a, b) => a + b, 0) / present.length) : null;
    case 'divide': return nums[0] === null || !nums[1] ? null : round(nums[0] / nums[1]);
    case 'percent': return nums[0] === null || !nums[1] ? null : round((nums[0] / nums[1]) * 100);
    default: return null;
  }
}

// ---------------------------------------------------------------------------
// The form as a whole

/**
 * Work out what is shown and every calculated value, in form order.
 * @returns {
 *   answers,          // the answers with calculated values filled in
 *   hidden: Set,      // hidden section ids and field paths (key, sectionId.i.key, tableKey.i.subKey)
 *   isHidden(path),
 * }
 */
export function evaluateForm(def, answers = {}, { facts = {} } = {}) {
  const types = new Map(allFields(def).map(({ field }) => [field.key, field.type]));
  const typeOf = (k) => types.get(k);
  const hidden = new Set();
  const out = JSON.parse(JSON.stringify(answers || {}));

  // Values visible so far: a hidden field counts as unanswered.
  const top = {};

  const evalFields = (fields, values, scopeGet, prefix) => {
    fields.forEach((f) => {
      const path = `${prefix}${f.key}`;
      const get = (k) => (k in local ? local[k] : scopeGet(k));
      const shown = !f.showIf || ruleHolds(f.showIf, { get, typeOf, facts });
      if (!shown) {
        hidden.add(path);
        local[f.key] = undefined;
        return;
      }
      if (f.type === 'calculated') {
        values[f.key] = calculate(f, get, typeOf);
      } else if (f.type === 'group') {
        const rows = Array.isArray(values[f.key]) ? values[f.key] : [];
        rows.forEach((row, i) => {
          const rowLocal = {};
          (f.fields || []).forEach((col) => {
            const rowGet = (k) => (k in rowLocal ? rowLocal[k] : get(k));
            if (col.type === 'calculated') row[col.key] = calculate(col, rowGet, typeOf);
            rowLocal[col.key] = row[col.key];
          });
          void i;
        });
      }
      local[f.key] = values[f.key];
    });
  };
  let local = top;

  (def?.sections || []).forEach((s) => {
    const shown = !s.showIf || ruleHolds(s.showIf, { get: (k) => top[k], typeOf, facts });
    if (!shown) {
      hidden.add(s.id);
      (s.fields || []).forEach((f) => { top[f.key] = undefined; });
      return;
    }
    if (s.repeat?.enabled) {
      const entries = Array.isArray(out[s.id]) ? out[s.id] : [];
      entries.forEach((entry, i) => {
        local = {};
        evalFields(s.fields || [], entry, (k) => top[k], `${s.id}.${i}.`);
      });
      local = top;
    } else {
      local = top;
      evalFields(s.fields || [], out, (k) => top[k], '');
    }
  });

  const isHidden = (path) => {
    if (hidden.has(path)) return true;
    const first = String(path).split('.')[0];
    if (hidden.has(first)) return true;
    // A field of a hidden section (ordinary sections store fields at the top level)
    const sec = (def?.sections || []).find((s) => (s.fields || []).some((f) => f.key === first));
    return Boolean(sec && hidden.has(sec.id));
  };
  return { answers: out, hidden, isHidden };
}

/**
 * The answers to keep: calculated values filled in, hidden fields and sections dropped
 * (decision for #253: hidden answers are cleared on save, so nothing is kept that the
 * researcher can no longer see or change).
 */
export function pruneHidden(def, answers, ctx) {
  const { answers: filled, isHidden } = evaluateForm(def, answers, ctx);
  const out = {};
  (def?.sections || []).forEach((s) => {
    if (isHidden(s.id)) return;
    const keep = (fields, values, prefix) => {
      const kept = {};
      fields.filter((f) => isInput(f.type)).forEach((f) => {
        if (isHidden(`${prefix}${f.key}`)) return;
        if (values?.[f.key] !== undefined) kept[f.key] = values[f.key];
      });
      return kept;
    };
    if (s.repeat?.enabled) out[s.id] = (filled[s.id] || []).map((entry, i) => keep(s.fields || [], entry, `${s.id}.${i}.`));
    else Object.assign(out, keep(s.fields || [], filled, ''));
  });
  return out;
}

// ---------------------------------------------------------------------------
// Checking rules in the builder

/** Fields above a position (in form order), that a rule or calculation there may use. */
export function fieldsAbove(def, key) {
  const order = [];
  (def?.sections || []).forEach((s) => (s.fields || []).forEach((f) => {
    order.push({ field: f, section: s });
    (f.fields || []).forEach((sub) => order.push({ field: sub, section: s, parent: f }));
  }));
  const at = order.findIndex((x) => x.field.key === key);
  return (at < 0 ? order : order.slice(0, at)).filter((x) => !x.parent);
}

/** The fields above a section (everything in earlier sections). */
export function fieldsAboveSection(def, sectionId) {
  const out = [];
  for (const s of def?.sections || []) {
    if (s.id === sectionId) break;
    (s.fields || []).forEach((f) => out.push({ field: f, section: s }));
  }
  return out;
}

/** What uses a field: rules and calculations that would break if it were removed. */
export function usesOf(def, key) {
  const uses = [];
  const ruleUses = (rule) => (rule?.conditions || []).some((c) => c.source !== 'fact' && c.key === key);
  (def?.sections || []).forEach((s) => {
    if (ruleUses(s.showIf)) uses.push({ kind: 'section', id: s.id, label: s.title || 'a section', what: 'show/hide rule' });
    allFields({ sections: [s] }).forEach(({ field }) => {
      if (field.key === key) return;
      if (ruleUses(field.showIf)) uses.push({ kind: 'field', id: field.key, label: field.label || 'a field', what: 'show/hide rule' });
      const c = field.config || {};
      if (field.type === 'calculated' && ((c.inputs || []).includes(key) || c.table === key || c.column === key)) {
        uses.push({ kind: 'field', id: field.key, label: field.label || 'a calculated field', what: 'calculation' });
      }
    });
  });
  return uses;
}

/**
 * Problems with rules and calculations: [{ key, message }]. A rule or calculation may
 * use only fields above it, which also rules out circular rules.
 */
export function logicErrors(def) {
  const errors = [];
  const types = new Map(allFields(def).map(({ field }) => [field.key, field.type]));
  const label = (k) => allFields(def).find((x) => x.field.key === k)?.field.label || k;

  const checkRule = (rule, allowed, where, ownerKey) => {
    if (!rule) return;
    if (!['all', 'any'].includes(rule.match)) errors.push({ key: ownerKey, message: `${where}: choose whether all or any conditions must hold.` });
    if (!(rule.conditions || []).length) errors.push({ key: ownerKey, message: `${where}: the show/hide rule has no conditions.` });
    (rule.conditions || []).forEach((c) => {
      if (c.source === 'fact') {
        const fact = FACTS[c.key];
        if (!fact) { errors.push({ key: ownerKey, message: `${where}: the rule uses an unknown proposal fact.` }); return; }
        if (!operatorsFor(fact.list ? 'fact:list' : 'fact').includes(c.op)) errors.push({ key: ownerKey, message: `${where}: "${OPERATORS[c.op]?.label || c.op}" does not work with ${fact.label}.` });
      } else {
        if (!types.has(c.key)) { errors.push({ key: ownerKey, message: `${where}: the rule uses a field that no longer exists.` }); return; }
        if (c.key === ownerKey) { errors.push({ key: ownerKey, message: `${where}: a field cannot depend on itself.` }); return; }
        if (!allowed.has(c.key)) { errors.push({ key: ownerKey, message: `${where}: the rule uses "${label(c.key)}", which comes later in the form. Rules can only use fields above them, so they can never go round in circles.` }); return; }
        if (!canBeRuleSource(types.get(c.key))) errors.push({ key: ownerKey, message: `${where}: rules cannot look at "${label(c.key)}".` });
        else if (!operatorsFor(types.get(c.key)).includes(c.op)) errors.push({ key: ownerKey, message: `${where}: "${OPERATORS[c.op]?.label || c.op}" does not work with "${label(c.key)}".` });
      }
      if (OPERATORS[c.op]?.needsValue && (c.value === '' || c.value === null || c.value === undefined || (Array.isArray(c.value) && !c.value.length))) {
        errors.push({ key: ownerKey, message: `${where}: a condition needs a value.` });
      }
    });
  };

  (def?.sections || []).forEach((s, si) => {
    const sName = s.title || `Section ${si + 1}`;
    checkRule(s.showIf, new Set(fieldsAboveSection(def, s.id).map((x) => x.field.key)), sName, null);
    (s.fields || []).forEach((f) => {
      const above = new Set(fieldsAbove(def, f.key).map((x) => x.field.key));
      const where = `${sName} → ${f.label || FIELD_TYPES[f.type]?.label}`;
      checkRule(f.showIf, above, where, f.key);
      if (f.type === 'calculated') checkCalc(f, above, where, null);
      (f.fields || []).forEach((col, ci) => {
        if (col.type !== 'calculated') return;
        // A column may use the columns to its left, and fields above the table
        const left = new Set([...above, ...(f.fields || []).slice(0, ci).map((x) => x.key)]);
        checkCalc(col, left, `${where} → ${col.label || 'column'}`, f);
      });
    });
  });

  function checkCalc(f, allowed, where, table) {
    const c = f.config || {};
    const op = CALC_OPERATIONS[c.operation];
    if (!op) { errors.push({ key: f.key, message: `${where}: choose a calculation.` }); return; }
    if (op.table) {
      if (table) { errors.push({ key: f.key, message: `${where}: a column cannot total a table.` }); return; }
      if (!types.has(c.table) || types.get(c.table) !== 'group') { errors.push({ key: f.key, message: `${where}: choose a table above this field.` }); return; }
      if (!allowed.has(c.table)) { errors.push({ key: f.key, message: `${where}: the table must come before this field.` }); return; }
      if (!op.noColumn) {
        const tbl = allFields(def).find((x) => x.field.key === c.table)?.field;
        const col = (tbl?.fields || []).find((x) => x.key === c.column);
        if (!col) errors.push({ key: f.key, message: `${where}: choose the column to total.` });
        else if (!canBeCalcInput(col.type)) errors.push({ key: f.key, message: `${where}: "${col.label}" is not a number column.` });
      }
      return;
    }
    const inputs = c.inputs || [];
    if (!inputs.length) errors.push({ key: f.key, message: `${where}: choose the fields to calculate from.` });
    if (op.inputs === 2 && inputs.length !== 2) errors.push({ key: f.key, message: `${where}: choose exactly two fields.` });
    inputs.forEach((k) => {
      if (!types.has(k)) errors.push({ key: f.key, message: `${where}: the calculation uses a field that no longer exists.` });
      else if (k === f.key) errors.push({ key: f.key, message: `${where}: a calculation cannot use itself.` });
      else if (!allowed.has(k)) errors.push({ key: f.key, message: `${where}: the calculation uses "${label(k)}", which comes later. Calculations can only use fields above them.` });
      else if (!op.anyType && !canBeCalcInput(types.get(k))) errors.push({ key: f.key, message: `${where}: "${label(k)}" is not a number.` });
    });
  }

  return errors;
}

/** Everything that stops a form being saved: the definition checks and the rule checks. */
export function formErrors(def) {
  return [...definitionErrors(def), ...logicErrors(def)];
}
