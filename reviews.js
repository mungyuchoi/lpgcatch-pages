'use strict';

// Read only the public projection for one requested station. Authentication,
// coordinates, free text and search terms are never used in this query.
const reviewCache = new Map();
const reviewTTL = 15 * 60 * 1000;
const reviewLabels = new Map([
  ['success', '충전 성공'], ['empty', '품절'], ['broken', '기기 고장'],
  ['closed', '영업 종료'], ['noLpg', '차량용 LPG 없음'],
]);
const reviewTime = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23',
});
const reviewPrice = new Intl.NumberFormat('ko-KR', {maximumFractionDigits: 4});
let reviewPanelId = 0;

function parseReview(fields, key) {
  const label = reviewLabels.get(fields.status?.stringValue);
  const visited = new Date(fields.visitedAt?.timestampValue);
  if (fields.stationKey?.stringValue !== key || !label || !Number.isFinite(+visited)) {
    throw new Error('Invalid review');
  }
  const price = Number(fields.price?.doubleValue ?? fields.price?.integerValue);
  const currency = fields.currency?.stringValue;
  const connector = fields.connector?.stringValue;
  const details = [];
  if (price > 0 && price <= 1000000 && /^[A-Z]{3}$/.test(currency)) {
    details.push(reviewPrice.format(price) + ' ' + currency + '/L');
  }
  if (['DISH', 'ACME', 'Bayonet', 'Euronozzle'].includes(connector)) {
    details.push('커넥터 ' + connector);
  }
  return {label, visited, details};
}

async function fetchReviews(id) {
  // Matches _key in lib/reports/reports.dart, including non-ASCII KGS IDs.
  const key = btoa(String.fromCharCode(...new TextEncoder().encode(id)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const query = {
    from: [{collectionId: 'reports'}],
    where: {fieldFilter: {field: {fieldPath: 'stationKey'}, op: 'EQUAL', value: {stringValue: key}}},
    orderBy: [{field: {fieldPath: 'visitedAt'}, direction: 'DESCENDING'}],
    limit: 3,
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('https://firestore.googleapis.com/v1/projects/lpgcatch-927/databases/(default)/documents:runQuery', {
      method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      signal: controller.signal, headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({structuredQuery: query}),
    });
    if (!response.ok) throw new Error('Reviews unavailable');
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some(row => row.error || (!row.document && !row.readTime))) {
      throw new Error('Invalid response');
    }
    return rows.filter(row => row.document).slice(0, 3)
      .map(row => parseReview(row.document.fields, key));
  } finally {
    clearTimeout(timeout);
  }
}

function recentReviews(id) {
  const saved = reviewCache.get(id);
  if (saved && saved.until > Date.now()) return saved.promise;
  // Share in-flight requests between list and map, and allow immediate retries.
  const entry = {until: Date.now() + reviewTTL, promise: fetchReviews(id)};
  reviewCache.set(id, entry);
  const evict = () => {
    if (reviewCache.get(id) === entry) reviewCache.delete(id);
  };
  entry.promise.then(() => setTimeout(evict, reviewTTL), evict);
  return entry.promise;
}

function reviewRow(review) {
  const row = document.createElement('div');
  const status = document.createElement('strong');
  status.textContent = review.label;
  const time = document.createElement('time');
  time.dateTime = review.visited.toISOString();
  time.textContent = reviewTime.format(review.visited);
  row.append(status, time);
  if (review.details.length) {
    const detail = document.createElement('span');
    detail.textContent = review.details.join(' · ');
    row.append(detail);
  }
  return row;
}

function bindReviews(node, station) {
  const button = node.querySelector('.review-button');
  const panel = node.querySelector('.review-panel');
  panel.id = 'reviews-' + ++reviewPanelId;
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-label', (station.name || 'LPG') + ' 최근 후기');
  const resize = () => {
    if (panel.isConnected) panel.dispatchEvent(new Event('reviewresize'));
  };
  button.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    if (panel.hidden) {
      panel.replaceChildren();
      resize();
      return;
    }
    panel.textContent = '최근 후기를 불러오고 있어요.';
    resize();
    try {
      const rows = await recentReviews(station.id);
      if (panel.hidden) return;
      if (rows.length === 0) {
        panel.textContent = '아직 등록된 충전 후기가 없어요.';
      } else {
        const note = document.createElement('small');
        note.textContent = '운전자 제보 · 내 기기 시간 기준 · 현재 재고는 충전소에 확인하세요.';
        panel.replaceChildren(note, ...rows.map(reviewRow));
      }
    } catch {
      if (panel.hidden) return;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = '다시 시도';
      retry.onclick = () => {
        panel.hidden = true;
        button.focus();
        button.click();
      };
      panel.replaceChildren('후기를 불러오지 못했어요. ', retry);
    }
    resize();
  });
}
