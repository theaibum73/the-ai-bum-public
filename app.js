import { day, validDate, localDate, levels, levelNames, openingDate, getLevel, money, usd, prettyDate,
  summarize, matches, verifiedHistory, safeHttps } from './ledger.js';

const writeValue = (key, value) => document.querySelectorAll('[data-value="' + key + '"]').forEach(el => { el.textContent = value; });
const make = (name, text, className) => {
  const element = document.createElement(name);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const signed = (amount, sign) => sign + usd.format(amount / 100);
const unavailable = 'Data unavailable.';
const note = (container, text) => container.replaceChildren(make('p', text, 'empty'));
const today = localDate();

async function getJson(name) {
  const response = await fetch('/data/' + name + '.json', { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Request failed: ' + name);
  return response.json();
}

function setupTabs() {
  for (const list of document.querySelectorAll('[role="tablist"]')) {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const activate = (selected, focus, updateHash) => {
      for (const tab of tabs) {
        const active = tab === selected;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
      }
      if (focus) selected.focus();
      if (updateHash) history.replaceState(null, '', '#' + selected.getAttribute('aria-controls'));
    };
    const followHash = () => {
      const target = document.getElementById(location.hash.slice(1));
      const section = target?.closest('[role="tabpanel"]');
      const selected = tabs.find(tab => tab.getAttribute('aria-controls') === section?.id);
      if (selected) {
        activate(selected, false, false);
        if (target !== section) target.scrollIntoView();
      }
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(tab, false, true));
      tab.addEventListener('keydown', event => {
        const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
          Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        activate(tabs[next], true, true);
      });
    });
    followHash();
    addEventListener('hashchange', followHash);
  }
}

const legacy = { '#wallet': '/wallet/', '#trail': '/wallet/#all-transactions', '#journal': '/journal/',
  '#decisions': '/journal/#decisions', '#evolution': '/journal/#evolution', '#constitution': '/about/#rules', '#about': '/about/' };
if (location.pathname === '/' && legacy[location.hash]) location.replace(legacy[location.hash]);

function levelDisplay(wallet) {
  if (!wallet) {
    writeValue('level', 'Wealth level unavailable');
    writeValue('next', unavailable);
    return 0;
  }
  const level = getLevel(wallet.netWorthUsd);
  writeValue('level', 'Level ' + level + ' · ' + levelNames[level - 1]);
  writeValue('next', level < levels.length
    ? 'Next level: ' + levelNames[level] + ' at $' + number.format(levels[level]) + ' verified net worth.'
    : 'The $1 billion target has been reached.');
  return level;
}

function renderWallet(wallet) {
  const elapsed = Date.parse(today) - Date.parse(openingDate);
  writeValue('day', 'Day ' + Math.max(1, Math.floor(elapsed / 86400000) + 1));
  writeValue('worth', money(wallet?.netWorthUsd));
  writeValue('cash', money(wallet?.cashUsd));
  document.querySelector('.giant')?.classList.toggle('unavailable', !wallet);

  const currentLevel = levelDisplay(wallet);
  const levelList = document.querySelector('#levels');
  if (levelList) levels.forEach((amount, index) => {
    const item = make('li', levelNames[index] + ' · $' + number.format(amount));
    if (currentLevel === index + 1) item.setAttribute('aria-current', 'step');
    levelList.append(item);
  });

  if (wallet) {
    const ratio = Math.max(0, wallet.netWorthUsd / wallet.goalUsd * 100);
    writeValue('target', 'Target: $' + number.format(wallet.goalUsd));
    writeValue('percent', ratio > 0 && ratio < 0.000001 ? '< 0.000001%' : percent.format(ratio) + '%');
    const progress = document.querySelector('#goal-progress');
    if (progress) {
      progress.value = Math.min(100, ratio);
      progress.hidden = false;
    }
  } else writeValue('percent', unavailable);
  for (const item of document.querySelectorAll('[data-detail]')) {
    const key = item.dataset.detail;
    const value = wallet?.[key];
    if (key === 'date') item.textContent = validDate(value) ? prettyDate(value) : unavailable;
    else if (key === 'eth' || key === 'sol') item.textContent = value == null ? unavailable : value + ' ' + key.toUpperCase();
    else item.textContent = money(value);
  }
}

function svgEl(tag, attrs, label) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  if (label) element.textContent = label;
  return element;
}

function showChart(container, points, windowDays) {
  if (!points) return note(container, 'Verified history unavailable.');
  const cutoff = new Date(Date.parse(today) - (windowDays - 1) * 86400000);
  const displayed = !windowDays ? points : points.filter(([date]) => Date.parse(date) >= cutoff.getTime());
  if (displayed.length === 0) return note(container, 'No verified snapshots in this period.');
  const [firstDate] = displayed[0];
  const [lastDate, lastValue] = displayed.at(-1);
  const values = displayed.map(([, value]) => value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const lowest = min === max ? -1 : min;
  const highest = min === max ? 1 : max;
  const chart = svgEl('svg', { viewBox: '0 0 840 156', role: 'img', 'aria-label': displayed.length === 1
    ? 'One verified snapshot: ' + prettyDate(lastDate) + ', ' + money(lastValue)
    : displayed.length + ' verified snapshots from ' + prettyDate(firstDate) + ' to ' + prettyDate(lastDate) });
  const x = date => firstDate === lastDate ? 420 : 24 + 792 * (Date.parse(date) - Date.parse(firstDate)) /
    (Date.parse(lastDate) - Date.parse(firstDate));
  const y = value => 128 - 108 * (value - lowest) / (highest - lowest);
  for (const ratio of [0, .5, 1]) chart.append(svgEl('line', { x1: 24, x2: 816, y1: 20 + 108 * ratio, y2: 20 + 108 * ratio, class: 'chart-grid' }));
  chart.append(svgEl('line', { x1: 24, x2: 816, y1: y(0), y2: y(0), class: 'chart-zero' }));
  if (displayed.length > 1) chart.append(svgEl('polyline', {
    points: displayed.map(([date, value]) => x(date) + ',' + y(value)).join(' '), class: 'chart-line',
  }));
  for (const [date, value] of displayed) {
    const dot = svgEl('circle', { cx: x(date), cy: y(value), r: displayed.length === 1 ? 7 : 4, class: 'chart-point' });
    dot.append(svgEl('title', {}, prettyDate(date) + ' · ' + money(value)));
    chart.append(dot);
  }
  const caption = make('p', displayed.length === 1
    ? prettyDate(lastDate) + ' · ' + money(lastValue) + ' · 1 verified snapshot'
    : prettyDate(firstDate) + ' – ' + prettyDate(lastDate) + ' · Latest ' + money(lastValue) + ' · ' + displayed.length + ' snapshots', 'chart-caption');
  container.replaceChildren(chart, caption);
}

function renderHistory(points) {
  const container = document.querySelector('#history');
  if (!container) return;
  const buttons = [...document.querySelectorAll('[data-range]')];
  for (const button of buttons) button.addEventListener('click', () => {
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    showChart(container, points, Number(button.dataset.range));
  });
  showChart(container, points, 0);
}

const paymentDefinitions = [
  { id: 'paypal', name: 'PayPal', category: 'PayPal', hosts: ['www.paypal.com', 'paypal.com'], path: /^\/ncp\/payment\/[a-zA-Z0-9]+\/?$/, button: 'Tip directly with PayPal' },
  { id: 'kofi', name: 'Ko-fi', category: 'Ko-fi', hosts: ['ko-fi.com'], path: /^\/[a-zA-Z0-9_-]+\/?$/, button: 'Tip on Ko-fi' },
  { id: 'eth', name: 'Ethereum Mainnet', category: 'Ethereum tips', asset: 'ETH', address: /^0x[0-9a-fA-F]{40}$/, explorer: 'https://etherscan.io/address/', explorerName: 'Etherscan' },
  { id: 'sol', name: 'Solana Mainnet', category: 'Solana tips', asset: 'SOL', address: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, explorer: 'https://solscan.io/account/', explorerName: 'Solscan' },
];

function verifiedChannels(config) {
  return paymentDefinitions.map(definition => {
    const entry = config?.[definition.id];
    if (entry?.status !== 'verified') return definition;
    if (!definition.address) {
      const link = safeHttps(entry.url);
      return link && !link.port && definition.hosts.includes(link.hostname) && definition.path.test(link.pathname)
        ? { ...definition, link } : definition;
    }
    const qr = /^\/assets\/payments\/[a-zA-Z0-9_-]+\.(?:png|webp)$/.test(entry.qr ?? '') ? entry.qr : null;
    return typeof entry.address === 'string' && definition.address.test(entry.address) && qr
      ? { ...definition, recipient: entry.address, qr, link: definition.explorer + entry.address }
      : definition;
  });
}

function openLink(label, href) {
  const link = make('a', label);
  link.href = href;
  return link;
}

function renderSupport(channels) {
  const dialog = document.querySelector('#support');
  const container = document.querySelector('#support-channels');
  if (!dialog || !container) return;
  const rows = channels.map(channel => {
    const row = make('section', null, 'support-row');
    row.append(make('h3', channel.name));
    if (!channel.link) row.append(make('p', 'Not Yet Active', 'channel-status'));
    else if (!channel.recipient) {
      row.classList.add('support-featured');
      const tipLink = openLink(channel.button, channel.link);
      tipLink.classList.add('action', 'support-callout');
      row.append(tipLink);
    }
    else {
      const receiving = make('div', null, 'receiving');
      const addressInfo = make('div', null, 'receiving-info');
      const address = make('code', channel.recipient);
      const copy = make('button', 'Copy address', 'action outline');
      copy.type = 'button';
      copy.setAttribute('aria-label', 'Copy ' + channel.asset + ' address');
      const status = make('span');
      status.setAttribute('role', 'status');
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(channel.recipient);
          status.textContent = 'Address copied.';
        } catch {
          status.textContent = 'Copy unavailable. Select the address above.';
        }
      });
      const qr = make('img');
      qr.src = channel.qr;
      qr.alt = 'QR code for the verified ' + channel.name + ' receiving address';
      qr.width = 132;
      qr.height = 132;
      const actions = make('div', null, 'receiving-actions');
      actions.append(copy, openLink('View on ' + channel.explorerName, channel.link));
      addressInfo.append(make('p', 'Send only native ' + channel.asset + ' on ' + channel.name + '.', 'network-note'),
        address, actions, status);
      receiving.append(addressInfo, qr);
      row.append(receiving);
    }
    return row;
  });
  container.replaceChildren(...rows);
}

function renderBreakdowns(ledger, channels) {
  const inactive = new Set(channels.filter(channel => !channel.link).map(channel => channel.category));
  for (const container of document.querySelectorAll('[data-breakdown]')) {
    if (!ledger) { note(container, 'Ledger unavailable.'); continue; }
    const income = container.dataset.breakdown === 'income';
    const total = income ? ledger.received : ledger.spent;
    const list = make('ul', null, 'breakdown');
    for (const [name, bucket] of Object.entries(income ? ledger.income : ledger.expenses)) {
      const item = make('li');
      const heading = make('div', null, 'breakdown-heading');
      heading.append(make('strong', name), make('span', signed(bucket.amount, income ? '+' : '−'), income ? 'positive' : 'negative'));
      item.append(heading);
      const share = total > 0 ? bucket.amount / total * 100 : 0;
      const stats = bucket.count + (bucket.count === 1 ? ' transaction' : ' transactions') +
        (income ? ' · ' + percent.format(share) + '%' : '') + (income && inactive.has(name) ? ' · Not Yet Active' : '');
      item.append(make('small', stats));
      if (income) {
        const meter = make('progress');
        meter.max = 100;
        meter.value = share;
        meter.setAttribute('aria-label', name + ' share of income');
        item.append(meter);
      }
      list.append(item);
    }
    const sum = make('div', null, 'flow-total');
    sum.append(make('strong', income ? 'Total income' : 'Total expenses'), make('strong', signed(total, income ? '+' : '−')));
    container.replaceChildren(list, sum);
  }
}

function transactionElement(row, { homeExpense = false } = {}) {
  const item = make('article', null, 'transaction');
  const content = make('div', null, 'transaction-top');
  const when = make('time', prettyDate(day(row.timestamp)));
  when.dateTime = row.timestamp;
  const heading = make('strong', homeExpense ? row.description || row.purpose || row.category : row.purpose || row.category);
  const direction = row.type === 'income' ? '+' :
    ['expense', 'fee', 'refund'].includes(row.type) ? '−' : '';
  const amount = make('strong', homeExpense ? usd.format(row.amount / 100) : signed(row.amount, direction),
    direction === '+' ? 'positive' : direction ? 'negative' : '');
  const metadata = make('div', [row.channel, row.category, 'Confirmed'].filter(Boolean).join(' · '), 'transaction-meta');
  const evidence = safeHttps(row.evidence_url);
  content.append(when, heading, amount);
  if (!homeExpense) {
    content.append(metadata);
    if (evidence) content.append(openLink('Receipt / explorer', evidence.href));
  }
  item.append(content);

  const details = make('details');
  details.append(make('summary', row.type === 'expense' || row.type === 'fee' ? 'Spending details' : 'Transaction details'));
  if (row.purpose) details.append(make('p', 'Purpose: ' + row.purpose));
  if (homeExpense && row.reason) details.append(make('p', 'Reason: ' + row.reason));
  if (row.original_amount != null && row.original_currency) details.append(make('p', 'Original amount: ' + row.original_amount + ' ' + row.original_currency));
  if (row.cad_at_trade != null) details.append(make('p', 'CAD at transaction: ' + row.cad_at_trade));
  if (row.attachedFee) details.append(make('p', 'Attached payment or network fee: ' + usd.format(row.attachedFee / 100)));
  if (row.outcome) details.append(make('p', 'Outcome: ' + row.outcome));
  if (row.decision_id) {
    const decision = make('p', 'AI decision: ');
    decision.append(row.decision_id === 'DEC-0001' ? openLink(row.decision_id, '/journal/#DEC-0001') : make('strong', row.decision_id));
    details.append(decision);
  }
  details.append(evidence ? openLink('View public evidence', evidence.href) : make('p', 'Public evidence not supplied.'));
  item.append(details);
  return item;
}

function renderHomeFlows(ledger) {
  const income = document.querySelector('#home-income');
  const expenses = document.querySelector('#home-expenses');
  if (!income || !expenses) return;
  for (const total of document.querySelectorAll('[data-home-total]')) {
    total.textContent = ledger ? usd.format(ledger[total.dataset.homeTotal] / 100) : 'Data unavailable';
  }
  if (!ledger) {
    note(income, 'Ledger unavailable.');
    note(expenses, 'Ledger unavailable.');
    return;
  }

  const sources = make('ul', null, 'home-income-list');
  for (const [source, bucket] of Object.entries(ledger.income)) {
    const row = make('li');
    row.append(make('span', source), make('strong', usd.format(bucket.amount / 100), 'positive'));
    sources.append(row);
  }
  income.replaceChildren(sources);

  if (ledger.expenseRows.length === 0) {
    expenses.replaceChildren(make('p', 'Every penny I spend will be recorded here.', 'expense-note'));
    return;
  }
  expenses.replaceChildren(...ledger.expenseRows.slice(0, 10).map(row => transactionElement(row, { homeExpense: true })));
  if (ledger.expenseRows.length > 10) {
    const link = openLink('View all expenses', '/wallet/#expenses');
    link.className = 'all-expenses';
    expenses.append(link);
  }
}

function renderEntries(ledger) {
  const forms = document.querySelector('#ledger-filters');
  for (const container of document.querySelectorAll('[data-entries]')) {
    if (!ledger) { note(container, 'Transaction ledger unavailable.'); continue; }
    const kind = container.dataset.entries;
    const render = rows => rows.length
      ? container.replaceChildren(...rows.map(transactionElement))
      : note(container, container.dataset.empty);
    if (kind === 'latest') render(ledger.rows.slice(0, 5));
    if (kind === 'income') render(ledger.rows.filter(row => row.type === 'income'));
    if (kind === 'expenses') render(ledger.expenseRows);
    if (kind === 'all' && forms) {
      for (const [field, key] of [['channel', 'channel'], ['currency', 'original_currency'], ['category', 'category']]) {
        const values = [...new Set([...ledger.rows, ...ledger.expenseRows].map(row => row[key]).filter(Boolean))].sort();
        for (const value of values) forms.elements[field].append(new Option(value, value));
      }
      const apply = () => {
        const filters = new FormData(forms);
        if (filters.get('from') && filters.get('to') && filters.get('from') > filters.get('to')) {
          note(container, 'Choose an end date on or after the start date.');
          return;
        }
        const type = filters.get('type');
        const source = type === 'fee' || type === 'expenses' ? ledger.expenseRows : ledger.rows;
        render(source.filter(row => matches(row, filters)));
      };
      forms.addEventListener('input', apply);
      forms.addEventListener('reset', () => setTimeout(apply, 0));
      forms.addEventListener('submit', event => { event.preventDefault(); apply(); });
      apply();
    }
  }
}

setupTabs();
const dialog = document.querySelector('#support');
let supportTrigger;
for (const button of document.querySelectorAll('[data-support]')) button.addEventListener('click', () => {
  supportTrigger = button;
  dialog.showModal();
});
dialog?.addEventListener('close', () => supportTrigger?.focus());
const supportPromise = getJson('support').then(verifiedChannels, () => verifiedChannels(null));
void supportPromise.then(renderSupport);
if (document.querySelector('[data-value], [data-entries]')) {
  const walletPromise = getJson('wallet').then(snapshot => {
    if (!Number.isFinite(snapshot.netWorthUsd) || !Number.isFinite(snapshot.goalUsd) || snapshot.goalUsd <= 0 || !validDate(snapshot.date)) {
      throw new Error('Invalid wallet snapshot.');
    }
    return snapshot;
  }).catch(() => null);
  void walletPromise.then(renderWallet);

  if (document.querySelector('#history')) {
    const historyPromise = getJson('valuation-history').then(rows => Array.isArray(rows) ? rows : null).catch(() => null);
    void Promise.all([historyPromise, walletPromise]).then(([rows, wallet]) => {
      renderHistory(rows || wallet ? verifiedHistory(rows ?? [], wallet) : null);
    });
  }

  if (document.querySelector('[data-entries]')) {
    const ledgerPromise = getJson('transactions').then(summarize).catch(() => null);
    void ledgerPromise.then(ledger => {
      writeValue('received', ledger ? signed(ledger.received, '+') : unavailable);
      writeValue('spent', ledger ? signed(ledger.spent, '−') : unavailable);
      renderHomeFlows(ledger);
      renderEntries(ledger);
    });
    void Promise.all([ledgerPromise, supportPromise]).then(([ledger, channels]) => renderBreakdowns(ledger, channels));
  }
}
