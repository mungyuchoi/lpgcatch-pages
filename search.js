'use strict';

// City centres support Korean searches without disclosing the query to a geocoder.
const cities = [
  ['인터라켄', 46.6875, 7.865, 'Interlaken'],
  ['취리히', 47.3769, 8.5417, 'Zürich', 'Zuerich'],
  ['서울', 37.5665, 126.978, 'Seoul', '서울시', '서울특별시'],
  ['제주', 33.4996, 126.5312, 'Jeju', '제주시', '제주도'],
  ['부산', 35.1796, 129.0756, 'Busan', '부산시', '부산광역시'],
  ['루체른', 47.0502, 8.3093, 'Luzern', 'Lucerne'],
  ['제네바', 46.2044, 6.1432, 'Geneva', 'Genève'],
  ['베른', 46.948, 7.4474, 'Bern'],
  ['그린델발트', 46.6242, 8.0414, 'Grindelwald'],
  ['뮌헨', 48.1372, 11.5756, 'München', 'Munich'],
  ['프랑크푸르트', 50.1109, 8.6821, 'Frankfurt'],
  ['베를린', 52.52, 13.405, 'Berlin'],
  ['빈', 48.2082, 16.3738, 'Vienna', 'Wien', '비엔나'],
  ['밀라노', 45.4642, 9.19, 'Milano', 'Milan'],
  ['로마', 41.9028, 12.4964, 'Roma', 'Rome'],
  ['파리', 48.8566, 2.3522, 'Paris'],
  ['런던', 51.5072, -0.1276, 'London'],
  ['바르셀로나', 41.3874, 2.1686, 'Barcelona'],
  ['마드리드', 40.4168, -3.7038, 'Madrid'],
  ['암스테르담', 52.3676, 4.9041, 'Amsterdam'],
  ['프라하', 50.0755, 14.4378, 'Praha', 'Prague'],
  ['인천공항', 37.46, 126.44, 'Incheon Airport', 'ICN'],
  ['제주공항', 33.507, 126.493, 'Jeju Airport', 'CJU'],
  ['라우터브루넨', 46.593, 7.909, 'Lauterbrunnen'],
  ['잘츠부르크', 47.81, 13.055, 'Salzburg'],
  ['도쿄', 35.68, 139.76, 'Tokyo', '東京'],
  ['오사카', 34.6937, 135.502, 'Osaka', '大阪'],
  ['부다페스트', 47.4979, 19.0402, 'Budapest'],
].map(([name, lat, lon, ...aliases]) => ({name, lat, lon, terms: [name, ...aliases].map(normalize)}));

const $ = selector => document.querySelector(selector);
const query = $('#query');
const country = $('#country');
const locate = $('#locate');
const alwaysOpen = $('#open');
const list = $('#stations');
const more = $('.more');
const reset = $('.reset');
const notice = $('#notice');
const shortcuts = [...document.querySelectorAll('.shortcuts button')];
const regionNames = new Map();
const collator = new Intl.Collator('ko', {numeric: true});
const batch = 10;
const radius = 100;
let catalog;
let matches = [];
let centre = cities[0];
let timer;
let locationAttempt = 0;

function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/ß/g, 'ss').trim();
}

function distance(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function stationItem({station: s, km}, index) {
  const node = $('#station').content.firstElementChild.cloneNode(true);
  const get = selector => node.querySelector(selector);
  const coordinates = s.lat + ',' + s.lon;
  const title = s.name || s.brand || 'LPG';
  get('.rank').textContent = index + 1;
  get('h3').textContent = title;
  if (km != null) {
    get('.distance').textContent = km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km';
  } else {
    get('.distance').remove();
  }
  const location = s.address || [s.city, s.lat.toFixed(6) + ', ' + s.lon.toFixed(6)].filter(Boolean).join(' · ');
  get('.address').textContent = [regionNames.get(s.country), location].filter(Boolean).join(' · ');
  const number = s.phone?.split(';')[0].trim();
  if (number && /^\+?[\d ().-]{6,26}$/.test(number)) {
    get('.call').href = 'tel:' + number.replace(/[^\d+]/g, '');
    get('.call').append(number);
  } else get('.call').remove();
  if (s.hours) get('.hours').append(s.hours === '24/7' ? '24시간' : s.hours);
  else get('.hours').remove();
  if (s.adapter) get('.adapter').textContent = '커넥터 ' + s.adapter;
  else get('.adapter').remove();
  if (s.country === 'KR') {
    const point = encodeURIComponent(title.replaceAll(',', ' ')) + ',' + coordinates;
    get('.map').href = 'https://map.kakao.com/link/map/' + point;
    get('.route').href = 'https://map.kakao.com/link/to/' + point;
  } else {
    get('.map').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(coordinates);
    get('.route').href = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(coordinates);
  }
  for (const a of node.querySelectorAll('.actions a')) {
    a.setAttribute('aria-label', title + ' ' + a.textContent + ' (새 창)');
  }
  return node;
}

function appendPage() {
  const from = list.childElementCount;
  const additions = document.createDocumentFragment();
  matches.slice(from, from + batch).forEach((entry, i) => additions.append(stationItem(entry, from + i)));
  list.append(additions);
  more.hidden = list.childElementCount >= matches.length;
}

function render() {
  clearTimeout(timer);
  for (const button of shortcuts) {
    button.setAttribute('aria-pressed', String(centre?.name === button.textContent));
  }
  if (!catalog) return;

  const words = centre ? [] : normalize(query.value).split(/\s+/).filter(Boolean);
  const nonstop = alwaysOpen.getAttribute('aria-pressed') === 'true';
  matches = [];
  for (const {station, search} of catalog) {
    if (country.value && station.country !== country.value) continue;
    if (nonstop && station.hours !== '24/7') continue;
    if (!words.every(word => search.includes(word))) continue;
    const km = centre ? distance(centre, station) : null;
    if (km != null && km > radius) continue;
    matches.push({station, km});
  }
  if (centre) matches.sort((a, b) => a.km - b.km);
  const heading = centre ? centre.name + ' 주변' : words.length ? '검색 결과' : country.value ? regionNames.get(country.value) : '전체 충전소';
  $('#result-title').textContent = heading + ' ' + matches.length.toLocaleString('ko') + '곳';
  $('#summary').textContent = matches.length
    ? centre ? '반경 100 km 이내 · 직선거리순' : '충전소 이름순'
    : '다른 도시나 주소를 검색하거나 필터를 해제해 보세요.';
  list.replaceChildren();
  reset.hidden = matches.length !== 0;
  appendPage();
}

function cancelLocation() {
  locationAttempt++;
  locate.disabled = false;
  notice.hidden = true;
}

function useCentre(point) {
  cancelLocation();
  query.value = '';
  country.value = '';
  centre = point;
  render();
}

function search(immediate) {
  cancelLocation();
  clearTimeout(timer);
  const term = normalize(query.value);
  centre = cities.find(city => city.terms.includes(term));
  if (centre) country.value = '';
  if (immediate) render();
  else timer = setTimeout(render, 150);
}

$('form').addEventListener('submit', event => {
  event.preventDefault();
  search(true);
  $('#results').focus({preventScroll: true});
  $('#results').scrollIntoView({block: 'start'});
});
query.addEventListener('input', () => search(false));
shortcuts.forEach(button => button.addEventListener('click', () => {
  useCentre(cities.find(city => city.name === button.textContent));
}));
country.addEventListener('change', () => {
  cancelLocation();
  if (centre) query.value = '';
  centre = null;
  render();
});
alwaysOpen.addEventListener('click', () => {
  alwaysOpen.setAttribute('aria-pressed', String(alwaysOpen.getAttribute('aria-pressed') !== 'true'));
  render();
});
more.addEventListener('click', () => {
  const next = list.childElementCount;
  appendPage();
  list.children[next]?.querySelector('a')?.focus();
});
reset.addEventListener('click', () => {
  alwaysOpen.setAttribute('aria-pressed', 'false');
  useCentre(cities[0]);
  query.focus();
});

locate.addEventListener('click', () => {
  const attempt = ++locationAttempt;
  locate.disabled = true;
  notice.hidden = false;
  notice.textContent = '현재 위치를 확인하고 있어요.';
  function failed() {
    if (attempt !== locationAttempt) return;
    locate.disabled = false;
    notice.textContent = '위치를 확인하지 못했어요. 브라우저에서 위치를 허용하거나 도시 이름을 검색하세요.';
  }
  if (!navigator.geolocation) return failed();
  navigator.geolocation.getCurrentPosition(({coords}) => {
    if (attempt !== locationAttempt) return;
    useCentre({name: '내 위치', lat: coords.latitude, lon: coords.longitude});
  }, failed, {timeout: 12000, maximumAge: 60000});
});

async function load() {
  try {
    const response = await fetch('./stations.json');
    if (!response.ok) throw new Error('station list unavailable');
    const records = await response.json();
    const stations = records.filter(s => s && Number.isFinite(s.lat) && Number.isFinite(s.lon)
      && Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180 && /^[A-Z]{2}$/.test(s.country));
    if (!stations.length) throw new Error('empty station list');
    const languages = ['ko', 'en'].map(lang => Intl.DisplayNames && new Intl.DisplayNames(lang, {type: 'region'}));
    for (const code of new Set(stations.map(s => s.country))) {
      regionNames.set(code, languages[0]?.of(code) || code);
    }
    for (const [code, name] of [...regionNames].sort((a, b) => collator.compare(a[1], b[1]))) {
      country.add(new Option(name, code));
    }
    catalog = stations.map(station => {
      const {country, name, brand, city, address} = station;
      const search = normalize([country, regionNames.get(country), languages[1]?.of(country), name, brand, city, address].join(' '));
      return {station, search};
    }).sort((a, b) => collator.compare(a.station.name, b.station.name));
    render();
  } catch {
    $('#result-title').textContent = '충전소 목록을 불러오지 못했어요';
    $('#summary').textContent = '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    reset.textContent = '다시 시도';
    reset.hidden = false;
    reset.onclick = () => location.reload();
  }
}
load();
