export const incomeCategories = ['PayPal', 'Ko-fi', 'Ethereum tips', 'Solana tips', 'Business revenue', 'Other income'];
export const expenseCategories = ['Product development', 'Tools & software', 'Marketing', 'Website & hosting', 'Payment & network fees', 'Other expenses'];
export const openingDate = '2026-12-02';
export const levels = [0, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000];
export const levelNames = ['Beggar', 'Survivor', 'Builder', 'Entrepreneur', 'Tycoon', 'Millionaire', 'Mogul', 'Ultra-Wealthy', 'Billionaire'];

const normalized = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = value => Number.isFinite(value) ? usd.format(value) : 'Data unavailable';
export const day = timestamp => typeof timestamp === 'string' ? timestamp.slice(0, 10) : '';
export const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const vancouverDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function localDate(date = new Date()) {
  const parts = Object.fromEntries(vancouverDate.formatToParts(date).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}
export const getLevel = worth => Math.max(1, levels.filter(threshold => worth >= threshold).length);
export const prettyDate = value => validDate(value) ? new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium', timeZone: 'UTC',
}).format(new Date(value)) : '—';

function cents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Missing USD value.');
  const decimal = String(value).match(/^[+-]?(\d+)(?:\.(\d+))?$/);
  if (!decimal) throw new Error('Invalid USD value.');
  const whole = Number(decimal[1]);
  const fraction = (decimal[2] ?? '').padEnd(3, '0');
  const total = whole * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(total)) throw new Error('USD value exceeds ledger precision.');
  return total;
}

function transactionType(record) {
  const classification = normalized(record.classification);
  const direction = normalized(record.direction);
  if (/transfer/.test(classification) || direction === 'transfer') return 'transfer';
  if (/refund|chargeback/.test(classification)) return 'refund';
  if (/^(fee|fees|payment (?:and network (?:fee|fees)|fee|fees)|network (?:fee|fees)|gas fee)$/.test(classification)) return 'fee';
  if (['in', 'inbound', 'incoming', 'income', 'credit', 'receive', 'received'].includes(direction)) return 'income';
  if (['out', 'outbound', 'outgoing', 'expense', 'debit', 'spend', 'spent', 'paid'].includes(direction)) return 'expense';
  throw new Error('Unknown transaction direction.');
}

function categoryFor(record, type) {
  const channel = normalized(record.channel);
  const classification = normalized(record.classification);
  if (type === 'income') {
    if (/business|revenue|sales|service income/.test(classification)) return 'Business revenue';
    if (/\b(?:ko fi|kofi)\b/.test(channel)) return 'Ko-fi';
    if (/\bpaypal\b/.test(channel)) return 'PayPal';
    if (/ethereum|\beth\b/.test(channel) && /tip/.test(classification)) return 'Ethereum tips';
    if (/solana|\bsol\b/.test(channel) && /tip/.test(classification)) return 'Solana tips';
    return 'Other income';
  }
  if (type === 'fee') return expenseCategories[4];
  if (type === 'refund') return 'Refunds';
  if (type === 'transfer') return 'Internal transfers';
  const hint = normalized(record.category || record.classification);
  if (/development|^product$/.test(hint)) return expenseCategories[0];
  if (/tool|software|subscription/.test(hint)) return expenseCategories[1];
  if (/market|advertis/.test(hint)) return expenseCategories[2];
  if (/website|hosting|domain/.test(hint)) return expenseCategories[3];
  return expenseCategories[5];
}

function attachedFee(record) {
  if (record.fee_usd_at_trade != null) return cents(record.fee_usd_at_trade);
  if (record.fee_amount == null || record.fee_amount === '' || Number(record.fee_amount) === 0) return 0;
  if (normalized(record.fee_currency) === 'usd') return cents(record.fee_amount);
  throw new Error('A non-USD fee needs a verified USD value.');
}

export function summarize(records) {
  if (!Array.isArray(records)) throw new Error('Invalid ledger.');
  const seen = new Set();
  const feesPostedSeparately = new Set(records.filter(record => record.status === 'confirmed' && record.test !== true &&
    record.related_transaction_id && transactionType(record) === 'fee').map(record => record.related_transaction_id));
  const rows = records.filter(record => record.status === 'confirmed' && record.test !== true).map(record => {
    if (!record.id || seen.has(record.id) || !validDate(day(record.timestamp)) || !Number.isFinite(Date.parse(record.timestamp))) {
      throw new Error('Missing, duplicate or invalid transaction ID/date.');
    }
    seen.add(record.id);
    const type = transactionType(record);
    return { ...record, type, category: categoryFor(record, type), amount: cents(record.usd_at_trade),
      attachedFee: type === 'fee' || feesPostedSeparately.has(record.id) ? 0 : attachedFee(record) };
  }).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  const makeBuckets = categories => Object.fromEntries(categories.map(name => [name, { amount: 0, count: 0 }]));
  const income = makeBuckets(incomeCategories);
  const expenses = makeBuckets(expenseCategories);
  const add = (bucket, amount) => {
    bucket.amount += amount;
    if (!Number.isSafeInteger(bucket.amount)) throw new Error('Ledger total exceeds precise USD range.');
    bucket.count += 1;
  };
  for (const row of rows) {
    if (row.type === 'income') add(income[row.category], row.amount);
    if (row.type === 'expense' || row.type === 'fee') add(expenses[row.category], row.amount);
    if (row.attachedFee) add(expenses[expenseCategories[4]], row.attachedFee);
  }
  const sum = buckets => Object.values(buckets).reduce((total, bucket) => total + bucket.amount, 0);
  const received = sum(income);
  const spent = sum(expenses);
  if (!Number.isSafeInteger(received) || !Number.isSafeInteger(spent)) throw new Error('Ledger totals exceed precise USD range.');
  const feeComponents = rows.filter(row => row.attachedFee > 0).map(row => ({
    ...row, type: 'fee', category: expenseCategories[4], amount: row.attachedFee, attachedFee: 0,
    purpose: 'Fee on ' + row.id + (row.purpose ? ' · ' + row.purpose : ''),
    original_amount: row.fee_amount, original_currency: row.fee_currency, cad_at_trade: null,
  }));
  const expenseRows = [...rows.filter(row => row.type === 'expense' || row.type === 'fee'), ...feeComponents]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return { rows, expenseRows, income, expenses, received, spent };
}

export function matches(row, filters) {
  const type = filters.get('type');
  const date = day(row.timestamp);
  return (!type || type === 'all' || (type === 'expenses' ? row.type === 'expense' || row.type === 'fee' : type === row.type)) &&
    ['channel', 'currency', 'category'].every(name => !filters.get(name) ||
      filters.get(name) === row[name === 'currency' ? 'original_currency' : name]) &&
    (!filters.get('from') || date >= filters.get('from')) && (!filters.get('to') || date <= filters.get('to'));
}

export function verifiedHistory(records, wallet) {
  if (!Array.isArray(records)) throw new Error('Invalid history.');
  const snapshots = new Map();
  for (const record of records) {
    if ((record.status === 'verified' || record.basis === 'opening-baseline') &&
        validDate(record.date) && Number.isFinite(record.netWorthUsd)) snapshots.set(record.date, record.netWorthUsd);
  }
  if (wallet && validDate(wallet.date) && Number.isFinite(wallet.netWorthUsd)) snapshots.set(wallet.date, wallet.netWorthUsd);
  return [...snapshots].sort(([a], [b]) => a.localeCompare(b));
}

export function safeHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
