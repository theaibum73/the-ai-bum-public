const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const thresholds = [0, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000];
const money = value => Number.isFinite(value) ? usd.format(value) : 'Unavailable';

async function readData(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  return response.json();
}

async function showWallet() {
  const status = document.querySelector('#wallet-status');
  try {
    const snapshot = await readData('data/wallet.json');
    if (!Number.isFinite(snapshot.netWorthUsd) || !Number.isFinite(snapshot.goalUsd) || snapshot.goalUsd <= 0) {
      throw new Error('Invalid financial snapshot');
    }
    for (const field of document.querySelectorAll('[data-field]')) {
      const key = field.dataset.field;
      const value = snapshot[key];
      if (key === 'eth' || key === 'sol') {
        field.textContent = value == null ? 'Unavailable' : `${value} ${key.toUpperCase()}`;
      } else {
        field.textContent = money(value);
      }
    }
    const progress = Math.max(0, snapshot.netWorthUsd / snapshot.goalUsd * 100);
    const progressBar = document.querySelector('#progress');
    progressBar.value = Math.min(100, progress);
    progressBar.hidden = false;
    document.querySelector('#percentage').textContent = progress > 0 && progress < .000001
      ? '< 0.000001%' : `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }).format(progress)}%`;
    document.querySelector('#headline-worth').textContent = money(snapshot.netWorthUsd);
    document.querySelector('#snapshot-basis').textContent = snapshot.basis === 'opening-baseline'
      ? `Opening baseline · ${snapshot.date}` : `Reconciled snapshot · ${snapshot.date}`;
    const level = Math.max(1, thresholds.filter(amount => snapshot.netWorthUsd >= amount).length);
    document.querySelector(`[data-level="${level}"]`).setAttribute('aria-current', 'true');
    if (snapshot.basis === 'opening-baseline') {
      status.textContent = 'The experiment opened at $0. Project crypto wallets have yet to be configured.';
    }
  } catch {
    status.textContent = 'The financial snapshot is currently unavailable.';
    document.querySelector('#snapshot-basis').textContent = 'Snapshot unavailable';
  }
}

async function showTransactions() {
  const status = document.querySelector('#trail-status');
  try {
    const records = await readData('data/transactions.json');
    if (!Array.isArray(records)) throw new Error('Invalid ledger');
    const confirmed = records.filter(record => record.status === 'confirmed');
    if (confirmed.length === 0) {
      status.textContent = 'No confirmed transactions have been recorded.';
      return;
    }
    status.textContent = `${confirmed.length} confirmed transaction(s).`;
    const table = document.createElement('table');
    const headings = table.createTHead().insertRow();
    for (const label of ['ID', 'Timestamp', 'Purpose', 'Net amount', 'Evidence']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      headings.append(cell);
    }
    const body = table.createTBody();
    for (const record of confirmed) {
      const row = body.insertRow();
      for (const value of [record.id, record.timestamp, record.purpose, `${record.net_amount} ${record.net_currency}`]) {
        row.insertCell().textContent = value;
      }
      const evidence = row.insertCell();
      if (typeof record.evidence_url === 'string' && URL.canParse(record.evidence_url)) {
        const url = new URL(record.evidence_url);
        if (url.protocol === 'https:') {
          const link = document.createElement('a');
          link.href = url.href;
          link.textContent = `View evidence for ${record.id}`;
          evidence.append(link);
        }
      }
    }
    const region = document.querySelector('#trail-rows');
    region.append(table);
    region.hidden = false;
  } catch {
    status.textContent = 'The transaction ledger is currently unavailable.';
  }
}

void showWallet();
void showTransactions();
