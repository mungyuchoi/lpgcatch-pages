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
  ['뮌징엔', 46.874, 7.561, 'Münsingen', 'Muensingen'],
  ['볼로냐', 44.494, 11.343, 'Bologna'],
  ['자그레브', 45.813, 15.977, 'Zagreb'],
  ['스플리트', 43.509, 16.44, 'Split'],
  ['두브로브니크', 42.65, 18.092, 'Dubrovnik'],
  ['아테네', 37.984, 23.728, 'Athens', 'Αθήνα'],
  ['브라티슬라바', 48.1486, 17.1077, 'Bratislava'],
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
  if (s.operatorUrl?.startsWith('https://') && s.operatorChecked) {
    const source = document.createElement('a');
    source.href = s.operatorUrl;
    source.textContent = '운영사 LPG 안내 · ' + s.operatorChecked + ' 자료 확인';
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    get('.facts').append(source);
  }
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
  if (typeof bindReviews === 'function') bindReviews(node, s);
  else get('.review-button').hidden = true;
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
  updateView();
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
// Only load the map library and request visible tiles after an explicit switch.
const mapSwitch = $('#map-switch');
const statusText = $('#map-status');
let map;
let markers;
let mapRequest;
let mapTimer;
let showMap = false;

function loadLeaflet() {
  if (mapRequest) return mapRequest;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = './vendor/leaflet/leaflet.css';
  const js = document.createElement('script');
  js.src = './vendor/leaflet/leaflet.js';
  mapRequest = Promise.all([css, js].map(asset => new Promise((resolve, reject) => {
    asset.onload = resolve;
    asset.onerror = reject;
    document.head.append(asset);
  })));
  return mapRequest;
}

function initializeMap() {
  const el = $('#station-map');
  map = L.map(el, {minZoom: 2, maxZoom: 19, scrollWheelZoom: false, zoomControl: false});
  map.attributionControl.setPrefix(false);
  L.control.zoom({zoomInTitle: '확대', zoomOutTitle: '축소'}).addTo(map);
  L.tileLayer(el.dataset.tiles, {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom: 19, noWrap: true, updateWhenIdle: true, updateWhenZooming: false,
    referrerPolicy: 'strict-origin-when-cross-origin',
  }).on('tileerror', () => {
    statusText.textContent = '지도 배경을 불러오지 못했어요. 목록 보기에서 충전소를 확인할 수 있습니다.';
  }).addTo(map);
  markers = L.layerGroup().addTo(map);
  map.on('moveend', drawPins);
}

function openStation(entry) {
  // Use the same text-only fields and destination links as the accessible list.
  const row = stationItem(entry, 0);
  const box = document.createElement('div');
  const panel = row.querySelector('.review-panel');
  box.append(row.querySelector('h3'), row.querySelector('.address'), row.querySelector('.review-button'),
    row.querySelector('.route'), panel);
  const popup = L.popup({maxWidth: Math.min(275, map.getSize().x - 80), maxHeight: map.getSize().y - 100, offset: [0, -14]})
    .setLatLng(entry.station).setContent(box).openOn(map);
  panel.addEventListener('reviewresize', () => popup.update());
}

function drawPins() {
  if (!showMap || !matches.length) return;
  markers.clearLayers();
  const bounds = map.getBounds();
  const groups = new Map();
  const zoom = map.getZoom();
  const size = zoom >= 18 ? 1 : 46;
  // Group only the currently visible results in screen space.
  for (const entry of matches) {
    const point = entry.station;
    if (!bounds.contains(point)) continue;
    const p = map.project(point);
    const x = Math.floor(p.x / size);
    const y = Math.floor(p.y / size);
    const key = x + ':' + y;
    let bucket = groups.get(key);
    if (!bucket && zoom < 18) {
      // Adjacent cells can have pins straddling their common edge.
      for (let dx = -1; dx <= 1 && !bucket; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const neighbor = groups.get((x + dx) + ':' + (y + dy));
          if (neighbor && p.distanceTo(neighbor.pixel) < size) {
            bucket = neighbor;
            break;
          }
        }
      }
    }
    if (!bucket) {
      bucket = {pixel: p, group: []};
      groups.set(key, bucket);
    }
    bucket.group.push(entry);
  }
  if (centre) {
    L.circleMarker(centre, {radius: 6, color: 'white', weight: 3, fillColor: '#1273df',
      fillOpacity: 1, interactive: false}).addTo(markers);
  }
  for (const {group} of groups.values()) {
    const entry = group[0];
    const many = group.length > 1;
    const point = entry.station;
    const icon = L.divIcon({
      className: many ? 'cluster' : 'pin', html: many ? String(group.length) : '',
      iconSize: many ? [43, 43] : [36, 36],
    });
    const title = many ? '충전소 ' + group.length + '곳 확대' : entry.station.name + ' 상세 정보';
    const marker = L.marker(point, {icon, title, riseOnHover: true})
      .on('add', event => event.target.getElement().setAttribute('aria-label', title))
      .addTo(markers);
    marker.on('click', () => {
      if (many) map.setView(point, Math.min(19, zoom + 2));
      else openStation(entry);
    });
  }
}

async function displayMap() {
  statusText.textContent = '지도를 불러오고 있어요.';
  try {
    await loadLeaflet();
    if (!showMap || !matches.length) return;
    if (!map) initializeMap();
    map.invalidateSize({pan: false});
    map.closePopup();
    const padding = [44, 44];
    if (centre) {
      // Include the nearest station and the selected centre even in sparse areas.
      const first = matches[0].station;
      const opposite = [2 * centre.lat - first.lat, 2 * centre.lon - first.lon];
      const area = L.latLngBounds([first, opposite]);
      map.fitBounds(area, {padding, maxZoom: 13, animate: false});
    } else {
      map.fitBounds(matches.map(entry => entry.station), {padding, maxZoom: 15, animate: false});
    }
    statusText.textContent = (centre ? '파란 점은 검색 중심입니다. ' : '') +
      '숫자를 누르면 확대되고 핀을 누르면 주소와 길찾기가 표시됩니다.';
  } catch {
    statusText.textContent = '지도를 불러오지 못했어요. 목록 보기를 이용하거나 새로고침해 주세요.';
  }
}

function updateView() {
  clearTimeout(mapTimer);
  mapSwitch.disabled = !matches.length && !showMap;
  $('#list-panel').hidden = showMap;
  $('#map-panel').hidden = !showMap || !matches.length;
  mapSwitch.setAttribute('aria-expanded', String(showMap && matches.length > 0));
  mapSwitch.querySelector('span').textContent = showMap ? '목록 보기' : '지도 보기';
  mapSwitch.querySelector('use').setAttribute('href', showMap ? '#rows' : '#map');
  if ((!showMap || !matches.length) && map) {
    // A hidden Leaflet instance would continue reacting to window resizes.
    map.remove();
    map = markers = null;
  }
  if (showMap && matches.length) {
    // Avoid refetching intermediate viewports while typing an address.
    mapTimer = setTimeout(displayMap, document.activeElement === query ? 450 : 0);
  }
}

mapSwitch.addEventListener('click', () => {
  showMap = !showMap;
  updateView();
});

load();
