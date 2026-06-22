(function () {
  'use strict';

  var palette = [
    '#00d46a',
    '#ff7a00',
    '#2f80ed',
    '#f7c948',
    '#e13d72',
    '#16a085',
    '#9b59b6',
    '#ef4444',
    '#14b8a6',
    '#f97316'
  ];

  var collator = new Intl.Collator('ko-KR', { numeric: true, sensitivity: 'base' });
  var STORAGE_KEY = 'sibf:selected:v1';
  var exhibitors = Array.isArray(window.SIBF_EXHIBITORS) ? window.SIBF_EXHIBITORS.map(normalizeItem) : [];
  var boothRows = new Map();
  var itemsByKey = new Map();
  var selected = new Map();
  var boothColors = new Map();

  exhibitors.forEach(function (item) {
    itemsByKey.set(item.key, item);
    if (!boothRows.has(item.booth)) boothRows.set(item.booth, []);
    boothRows.get(item.booth).push(item);
  });

  var els = {
    form: document.getElementById('search-form'),
    input: document.getElementById('search-input'),
    status: document.getElementById('search-status'),
    searchPanel: document.getElementById('search-panel'),
    searchToggle: document.getElementById('search-toggle'),
    selectedPanel: document.querySelector('.selected'),
    selectedToggle: document.getElementById('selected-toggle'),
    resultList: document.getElementById('result-list'),
    resultsCount: document.getElementById('results-count'),
    selectedList: document.getElementById('selected-list'),
    selectedCount: document.getElementById('selected-count'),
    selectedEmpty: document.getElementById('selected-empty'),
    clearSelected: document.getElementById('clear-selected'),
    mapStage: document.getElementById('map-stage'),
    zoomIn: document.getElementById('zoom-in'),
    zoomOut: document.getElementById('zoom-out'),
    fitSelected: document.getElementById('fit-selected'),
    resetMap: document.getElementById('reset-map')
  };

  var map = {
    svg: null,
    overlay: null,
    boothPopup: null,
    activeBooth: null,
    hoveredBooth: null,
    originalViewBox: null,
    viewBox: null,
    pointers: new Map(),
    drag: null,
    pinch: null,
    moved: false,
    suppressClick: false
  };

  function normalizeItem(raw) {
    var item = Object.assign({}, raw);
    item.no = Number(item.no || 0);
    item.booth = String(item.booth || '').trim();
    item.origBooth = String(item.origBooth || '').trim();
    item.nameKo = String(item.nameKo || '').trim();
    item.nameEn = String(item.nameEn || '').trim();
    item.countryKo = String(item.countryKo || '').trim();
    item.countryEn = String(item.countryEn || '').trim();
    item.key = item.no ? 'no:' + item.no : [item.booth, item.origBooth, item.nameKo, item.nameEn].join('|');
    item.displayBooth = item.origBooth || item.booth;
    item.displayName = item.nameKo || item.nameEn || item.displayBooth;
    item.searchNorm = normalizeText([
      item.displayBooth,
      item.booth,
      item.nameKo,
      item.nameEn,
      item.countryKo,
      item.countryEn
    ].join(' '));
    item.searchCompact = compactText(item.searchNorm);
    item.boothCompact = compactText(item.booth);
    item.origBoothCompact = compactText(item.origBooth);
    item.displayBoothCompact = compactText(item.displayBooth);
    item.nameNorm = normalizeText([item.nameKo, item.nameEn].join(' '));
    return item;
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function compactText(value) {
    return normalizeText(value).replace(/[^\p{L}\p{N}]/gu, '');
  }

  function esc(value) {
    return String(value || '');
  }

  function setStatus(message, isError) {
    els.status.textContent = message;
    els.status.classList.toggle('is-error', !!isError);
  }

  function search(query) {
    var norm = normalizeText(query);
    var compact = compactText(query);
    if (!norm && !compact) return exhibitors.slice().sort(compareItems);

    return exhibitors
      .map(function (item) {
        return { item: item, score: scoreItem(item, norm, compact) };
      })
      .filter(function (entry) {
        return entry.score < Infinity;
      })
      .sort(function (a, b) {
        if (a.score !== b.score) return a.score - b.score;
        return compareItems(a.item, b.item);
      })
      .slice(0, 80)
      .map(function (entry) {
        return entry.item;
      });
  }

  function compareItems(a, b) {
    var boothCompare = collator.compare(a.displayBooth, b.displayBooth);
    if (boothCompare !== 0) return boothCompare;
    return collator.compare(a.displayName, b.displayName);
  }

  function scoreItem(item, norm, compact) {
    if (!compact && !norm) return Infinity;

    if (compact && (compact === item.boothCompact || compact === item.origBoothCompact || compact === item.displayBoothCompact)) {
      return 0;
    }
    if (compact && (item.boothCompact.startsWith(compact) || item.origBoothCompact.startsWith(compact) || item.displayBoothCompact.startsWith(compact))) {
      return 10;
    }
    if (norm && item.displayName && normalizeText(item.displayName) === norm) return 20;
    if (norm && item.nameNorm.startsWith(norm)) return 30;
    if (norm && item.searchNorm.indexOf(norm) !== -1) return 45;
    if (compact && item.searchCompact.indexOf(compact) !== -1) return 55;

    var terms = norm.split(' ').filter(Boolean);
    if (terms.length > 1 && terms.every(function (term) { return item.searchNorm.indexOf(term) !== -1; })) {
      return 65;
    }
    return Infinity;
  }

  function renderResults(items) {
    els.resultList.replaceChildren();
    els.resultsCount.textContent = String(items.length);

    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'result-item';
      li.dataset.key = item.key;

      var select = document.createElement('button');
      select.type = 'button';
      select.className = 'result-select';
      select.dataset.addKey = item.key;
      select.classList.toggle('is-added', selected.has(item.key));
      select.setAttribute('aria-label', item.displayName + ' 저장');

      var main = document.createElement('div');
      main.className = 'item-main';

      var title = document.createElement('span');
      title.className = 'item-title';
      var booth = document.createElement('span');
      booth.className = 'booth-pill';
      booth.textContent = item.displayBooth;
      title.append(booth, document.createTextNode(item.displayName));

      var subtitle = document.createElement('span');
      subtitle.className = 'item-subtitle';
      subtitle.textContent = getSubtitle(item);

      main.append(title, subtitle);
      select.append(main);
      li.append(select);
      els.resultList.append(li);
    });
  }

  function getSubtitle(item) {
    var parts = [];
    if (item.nameKo && item.nameEn) parts.push(item.nameEn);
    if (item.origBooth && item.origBooth !== item.booth) parts.push('지도 위치 ' + item.booth);
    if (item.countryKo || item.countryEn) parts.push([item.countryKo, item.countryEn].filter(Boolean).join(' / '));
    return parts.join(' · ') || '부스 ' + item.displayBooth;
  }

  function updateSearch() {
    var query = els.input.value;
    var results = search(query);
    renderResults(results);

    if (!exhibitors.length) {
      setStatus('참가사 데이터가 없습니다. tools/update-sibf-assets.ps1을 실행해 data/exhibitors.js를 생성하세요.', true);
    } else if (!query.trim()) {
      setStatus('전체 참가사 ' + results.length + '개를 표시 중입니다.', false);
    } else if (!results.length) {
      setStatus('일치하는 참가사나 부스가 없습니다.', true);
    } else {
      setStatus(results.length + '개 결과가 있습니다. 항목을 누르면 저장됩니다.', false);
    }
  }

  function saveSelected() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(selected.keys())));
    } catch (error) {
      setStatus('선택 목록을 이 브라우저에 저장하지 못했습니다.', true);
    }
  }

  function restoreSelected() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var keys = JSON.parse(raw);
      if (!Array.isArray(keys)) return;
      keys.forEach(function (key) {
        var item = itemsByKey.get(String(key));
        if (item) selected.set(item.key, item);
      });
    } catch (error) {
      selected.clear();
    }
  }

  function clearSearchInput() {
    els.input.value = '';
    renderResults(search(''));
  }

  function addItem(item, shouldFit) {
    if (!item) return;
    selected.set(item.key, item);
    saveSelected();
    renderSelected();
    clearSearchInput();
    renderHighlights();
    refreshBoothPopup();
    if (map.svg && !getBoothNode(item.booth)) {
      setStatus(item.displayBooth + '은 지도 SVG에서 찾지 못해 목록에만 저장했습니다.', true);
    } else {
      setStatus(item.displayBooth + ' 위치를 저장했습니다.', false);
    }
    if (shouldFit !== false) fitSelectedItems();
  }

  function addFirstResult() {
    if (!els.input.value.trim()) {
      updateSearch();
      return;
    }
    var results = search(els.input.value);
    if (!results.length) {
      setStatus('저장할 검색 결과가 없습니다.', true);
      return;
    }
    addItem(results[0], true);
  }

  function removeItem(key) {
    selected.delete(key);
    saveSelected();
    renderSelected();
    renderResults(search(els.input.value));
    renderHighlights();
    refreshBoothPopup();
  }

  function clearSelected() {
    selected.clear();
    boothColors.clear();
    saveSelected();
    renderSelected();
    renderResults(search(els.input.value));
    renderHighlights();
    refreshBoothPopup();
  }

  function renderSelected() {
    var items = Array.from(selected.values());
    var boothNumbers = getBoothNumberMap();
    els.selectedList.replaceChildren();
    els.selectedCount.textContent = String(items.length);
    els.selectedEmpty.classList.toggle('is-hidden', items.length > 0);
    els.selectedPanel.classList.toggle('has-selection', items.length > 0);

    items.forEach(function (item) {
      var color = getBoothColor(item.booth);
      var li = document.createElement('li');
      li.className = 'selected-item';
      li.dataset.key = item.key;

      var index = document.createElement('span');
      index.className = 'item-index';
      index.style.backgroundColor = color;
      index.style.color = readableTextColor(color);
      index.textContent = String(boothNumbers.get(item.booth) || 1);

      var main = document.createElement('div');
      main.className = 'item-main';

      var title = document.createElement('span');
      title.className = 'item-title';
      var booth = document.createElement('span');
      booth.className = 'booth-pill';
      booth.textContent = item.displayBooth;
      title.append(booth, document.createTextNode(item.displayName));

      var subtitle = document.createElement('span');
      subtitle.className = 'item-subtitle';
      subtitle.textContent = getSubtitle(item);
      main.append(title, subtitle);

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      var show = document.createElement('button');
      show.type = 'button';
      show.className = 'item-command';
      show.dataset.showKey = item.key;
      show.title = '지도에서 보기';
      show.setAttribute('aria-label', item.displayName + ' 지도에서 보기');
      show.textContent = '◎';

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'item-command item-command--remove';
      remove.dataset.removeKey = item.key;
      remove.title = '삭제';
      remove.setAttribute('aria-label', item.displayName + ' 삭제');
      remove.textContent = '×';

      actions.append(show, remove);
      li.append(index, main, actions);
      els.selectedList.append(li);
    });
  }

  function getBoothNumberMap() {
    var numbers = new Map();
    var order = 1;
    groupSelectedByBooth().forEach(function (_, booth) {
      numbers.set(booth, order);
      order += 1;
    });
    return numbers;
  }

  function getBoothColor(booth) {
    if (!boothColors.has(booth)) {
      boothColors.set(booth, palette[boothColors.size % palette.length]);
    }
    return boothColors.get(booth);
  }

  function loadMap() {
    fetch('assets/floorplan.svg')
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
      })
      .then(function (svgText) {
        els.mapStage.innerHTML = svgText;
        setupMap();
      })
      .catch(function () {
        els.mapStage.innerHTML = '<p class="map-error">지도 파일을 불러오지 못했습니다. assets/floorplan.svg가 있는지 확인하세요. 로컬 파일로 직접 열었다면 정적 서버로 실행해야 합니다.</p>';
      });
  }

  function setupMap() {
    map.svg = els.mapStage.querySelector('svg');
    if (!map.svg) {
      els.mapStage.innerHTML = '<p class="map-error">지도 SVG를 찾지 못했습니다.</p>';
      return;
    }

    map.svg.removeAttribute('width');
    map.svg.removeAttribute('height');
    map.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    map.originalViewBox = parseViewBox(map.svg.getAttribute('viewBox')) || { x: 0, y: 0, width: 3230, height: 3650 };
    map.viewBox = Object.assign({}, map.originalViewBox);
    setViewBox(map.viewBox);

    map.overlay = createSvg('g', { id: 'selection-layer', 'pointer-events': 'none' });
    map.svg.append(map.overlay);
    map.boothPopup = document.createElement('section');
    map.boothPopup.className = 'booth-popup';
    map.boothPopup.setAttribute('aria-live', 'polite');
    map.boothPopup.hidden = true;
    els.mapStage.append(map.boothPopup);
    markKnownBooths();
    bindMapControls();
    renderHighlights();
  }

  function parseViewBox(value) {
    if (!value) return null;
    var parts = value.split(/\s+/).map(Number);
    if (parts.length !== 4 || parts.some(isNaN)) return null;
    return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }

  function setViewBox(next) {
    if (!map.svg || !map.originalViewBox) return;
    map.viewBox = clampViewBox(next);
    map.svg.setAttribute('viewBox', [
      round(map.viewBox.x),
      round(map.viewBox.y),
      round(map.viewBox.width),
      round(map.viewBox.height)
    ].join(' '));
  }

  function clampViewBox(box) {
    var full = map.originalViewBox;
    var minWidth = full.width / 28;
    var maxWidth = full.width * 1.18;
    var width = clamp(box.width, minWidth, maxWidth);
    var height = width * (box.height / box.width);
    var minHeight = full.height / 28;
    var maxHeight = full.height * 1.18;
    if (height < minHeight) {
      height = minHeight;
      width = height * (box.width / box.height);
    }
    if (height > maxHeight) {
      height = maxHeight;
      width = height * (box.width / box.height);
    }

    var edgeX = full.width * 0.08;
    var edgeY = full.height * 0.08;
    var minX = full.x - edgeX;
    var maxX = full.x + full.width + edgeX - width;
    var minY = full.y - edgeY;
    var maxY = full.y + full.height + edgeY - height;

    return {
      x: minX <= maxX ? clamp(box.x, minX, maxX) : full.x + (full.width - width) / 2,
      y: minY <= maxY ? clamp(box.y, minY, maxY) : full.y + (full.height - height) / 2,
      width: width,
      height: height
    };
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function createSvg(name, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.keys(attrs || {}).forEach(function (key) {
      el.setAttribute(key, attrs[key]);
    });
    return el;
  }

  function markKnownBooths() {
    boothRows.forEach(function (_, booth) {
      var node = getBoothNode(booth);
      if (!node) return;
      node.classList.add('booth-hotspot');
      node.setAttribute('tabindex', '0');
      node.setAttribute('role', 'button');
      node.setAttribute('aria-label', booth + ' 부스 저장');
    });
  }

  function bindMapControls() {
    map.svg.addEventListener('wheel', function (event) {
      event.preventDefault();
      var factor = event.deltaY > 0 ? 1.12 : 0.88;
      zoomAt(factor, event.clientX, event.clientY);
    }, { passive: false });

    map.svg.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      map.pointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
      try {
        map.svg.setPointerCapture(event.pointerId);
      } catch (error) {
        // Some mobile browsers may skip pointer capture after gesture changes.
      }

      if (map.pointers.size >= 2) {
        startPinch();
        map.svg.classList.add('is-panning');
        return;
      }

      map.drag = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        viewBox: Object.assign({}, map.viewBox)
      };
      map.pinch = null;
      map.moved = false;
      map.svg.classList.add('is-panning');
    });

    map.svg.addEventListener('pointermove', function (event) {
      if (!map.pointers.has(event.pointerId)) return;
      event.preventDefault();
      map.pointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });

      if (map.pointers.size >= 2) {
        if (!map.pinch) startPinch();
        updatePinch();
        return;
      }

      if (!map.drag || map.drag.pointerId !== event.pointerId) return;
      var dx = event.clientX - map.drag.clientX;
      var dy = event.clientY - map.drag.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 4) map.moved = true;
      var scaleX = map.drag.viewBox.width / Math.max(1, map.svg.clientWidth);
      var scaleY = map.drag.viewBox.height / Math.max(1, map.svg.clientHeight);
      setViewBox({
        x: map.drag.viewBox.x - dx * scaleX,
        y: map.drag.viewBox.y - dy * scaleY,
        width: map.drag.viewBox.width,
        height: map.drag.viewBox.height
      });
    });

    map.svg.addEventListener('pointerup', endPointer);
    map.svg.addEventListener('pointercancel', endPointer);
    map.svg.addEventListener('pointerover', function (event) {
      var booth = findBoothFromTarget(event.target);
      if (booth) setHoveredBooth(booth);
    });
    map.svg.addEventListener('pointerout', function (event) {
      var booth = findBoothFromTarget(event.target);
      if (!booth) return;
      var nextBooth = findBoothFromTarget(event.relatedTarget);
      if (nextBooth === booth) return;
      setHoveredBooth(nextBooth);
    });
    map.svg.addEventListener('pointerleave', function () {
      setHoveredBooth(null);
    });

    map.svg.addEventListener('click', function (event) {
      if (map.suppressClick) {
        event.preventDefault();
        return;
      }
      var booth = findBoothFromEvent(event);
      if (booth) {
        showBoothInfo(booth);
      } else {
        hideBoothInfo();
      }
    });

    map.svg.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var booth = findBoothFromTarget(event.target);
      if (!booth) return;
      event.preventDefault();
      showBoothInfo(booth);
    });
  }

  function endPointer(event) {
    if (!map.pointers.has(event.pointerId)) return;
    var wasTap = map.pointers.size === 1 && !map.moved;
    var tapBooth = wasTap ? findBoothFromEvent(event) : null;
    map.pointers.delete(event.pointerId);
    try {
      map.svg.releasePointerCapture(event.pointerId);
    } catch (error) {
      // Pointer capture may already be released by the browser.
    }

    if (map.pointers.size >= 2) {
      startPinch();
      return;
    }

    if (map.pointers.size === 1) {
      var pointer = getPointerList()[0];
      map.pinch = null;
      map.drag = {
        pointerId: pointer.id,
        clientX: pointer.clientX,
        clientY: pointer.clientY,
        viewBox: Object.assign({}, map.viewBox)
      };
      return;
    }

    map.svg.classList.remove('is-panning');
    if (tapBooth) {
      showBoothInfo(tapBooth);
      map.suppressClick = true;
    } else {
      map.suppressClick = map.moved;
    }
    map.drag = null;
    map.pinch = null;
    window.setTimeout(function () {
      map.suppressClick = false;
    }, 0);
  }

  function findBoothFromTarget(target) {
    var node = target;
    while (node && node !== map.svg) {
      if (node.id && boothRows.has(node.id)) return node.id;
      node = node.parentNode;
    }
    return null;
  }

  function findBoothFromEvent(event) {
    return findBoothFromTarget(event.target) || findBoothFromPoint(event.clientX, event.clientY);
  }

  function findBoothFromPoint(clientX, clientY) {
    if (!document.elementsFromPoint || !isFinite(clientX) || !isFinite(clientY)) return null;
    var stack = document.elementsFromPoint(clientX, clientY);
    for (var i = 0; i < stack.length; i += 1) {
      var booth = findBoothFromTarget(stack[i]);
      if (booth) return booth;
    }
    return null;
  }

  function setHoveredBooth(booth) {
    if (map.hoveredBooth === booth) return;
    map.hoveredBooth = booth;
    updateSelectionHover();
  }

  function updateSelectionHover() {
    if (!map.overlay) return;
    map.overlay.querySelectorAll('.selection-marker').forEach(function (marker) {
      marker.classList.toggle('is-hovered', marker.dataset.booth === map.hoveredBooth);
    });
  }

  function showBoothInfo(booth) {
    var rows = (boothRows.get(booth) || []).slice().sort(compareItems);
    if (!rows.length || !map.boothPopup) return;
    map.activeBooth = booth;
    renderBoothPopup(rows);
    map.boothPopup.hidden = false;
    setStatus(rows[0].displayBooth + ' 부스의 참가사 ' + rows.length + '개를 표시 중입니다.', false);
  }

  function renderBoothPopup(rows) {
    map.boothPopup.replaceChildren();

    var head = document.createElement('div');
    head.className = 'booth-popup__head';

    var titleWrap = document.createElement('div');
    titleWrap.className = 'booth-popup__title-wrap';

    var booth = document.createElement('span');
    booth.className = 'booth-popup__booth';
    booth.textContent = rows[0].displayBooth;

    var title = document.createElement('strong');
    title.className = 'booth-popup__title';
    title.textContent = '참가사 ' + rows.length + '개';

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'booth-popup__close';
    close.dataset.closeBoothPopup = 'true';
    close.setAttribute('aria-label', '부스 정보 닫기');
    close.textContent = '×';

    titleWrap.append(booth, title);
    head.append(titleWrap, close);

    var list = document.createElement('ol');
    list.className = 'booth-popup__list';

    rows.forEach(function (item) {
      var li = document.createElement('li');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'booth-popup__item';
      button.dataset.popupKey = item.key;
      button.classList.toggle('is-added', selected.has(item.key));
      button.setAttribute('aria-label', item.displayName + ' 저장');

      var name = document.createElement('span');
      name.className = 'booth-popup__name';
      name.textContent = item.displayName;

      var subtitle = document.createElement('span');
      subtitle.className = 'booth-popup__subtitle';
      subtitle.textContent = getSubtitle(item);

      button.append(name, subtitle);
      li.append(button);
      list.append(li);
    });

    map.boothPopup.append(head, list);
  }

  function refreshBoothPopup() {
    if (!map.activeBooth || !map.boothPopup || map.boothPopup.hidden) return;
    var rows = (boothRows.get(map.activeBooth) || []).slice().sort(compareItems);
    if (rows.length) renderBoothPopup(rows);
  }

  function hideBoothInfo() {
    map.activeBooth = null;
    if (map.boothPopup) map.boothPopup.hidden = true;
  }

  function getPointerList() {
    var pointers = [];
    map.pointers.forEach(function (point, id) {
      pointers.push({ id: id, clientX: point.clientX, clientY: point.clientY });
    });
    return pointers;
  }

  function getPinchGeometry() {
    var pointers = getPointerList();
    if (pointers.length < 2) return null;
    var a = pointers[0];
    var b = pointers[1];
    var dx = b.clientX - a.clientX;
    var dy = b.clientY - a.clientY;
    return {
      distance: Math.max(1, Math.hypot(dx, dy)),
      centerX: (a.clientX + b.clientX) / 2,
      centerY: (a.clientY + b.clientY) / 2
    };
  }

  function startPinch() {
    var geom = getPinchGeometry();
    if (!geom || !map.viewBox) return;
    map.pinch = {
      distance: geom.distance,
      centerSvg: clientToSvgWithBox(geom.centerX, geom.centerY, map.viewBox),
      viewBox: Object.assign({}, map.viewBox)
    };
    map.drag = null;
    map.moved = true;
  }

  function updatePinch() {
    var geom = getPinchGeometry();
    if (!geom || !map.pinch) return;
    var factor = map.pinch.distance / geom.distance;
    var width = map.pinch.viewBox.width * factor;
    var height = map.pinch.viewBox.height * factor;
    var rect = map.svg.getBoundingClientRect();
    var relX = (geom.centerX - rect.left) / Math.max(1, rect.width);
    var relY = (geom.centerY - rect.top) / Math.max(1, rect.height);
    setViewBox({
      x: map.pinch.centerSvg.x - width * relX,
      y: map.pinch.centerSvg.y - height * relY,
      width: width,
      height: height
    });
  }

  function zoomAt(factor, clientX, clientY) {
    if (!map.svg || !map.viewBox) return;
    var point = clientToSvg(clientX, clientY);
    var width = map.viewBox.width * factor;
    var height = map.viewBox.height * factor;
    var relX = (point.x - map.viewBox.x) / map.viewBox.width;
    var relY = (point.y - map.viewBox.y) / map.viewBox.height;
    setViewBox({
      x: point.x - width * relX,
      y: point.y - height * relY,
      width: width,
      height: height
    });
  }

  function clientToSvg(clientX, clientY) {
    return clientToSvgWithBox(clientX, clientY, map.viewBox);
  }

  function clientToSvgWithBox(clientX, clientY, box) {
    var rect = map.svg.getBoundingClientRect();
    var x = box.x + ((clientX - rect.left) / Math.max(1, rect.width)) * box.width;
    var y = box.y + ((clientY - rect.top) / Math.max(1, rect.height)) * box.height;
    return { x: x, y: y };
  }

  function zoomBy(factor) {
    if (!map.svg) return;
    var rect = map.svg.getBoundingClientRect();
    zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  function resetMap() {
    if (!map.originalViewBox) return;
    setViewBox(Object.assign({}, map.originalViewBox));
  }

  function fitSelectedItems(items) {
    if (!map.svg) return;
    var source = items || Array.from(selected.values());
    if (!source.length) {
      resetMap();
      return;
    }

    var union = null;
    source.forEach(function (item) {
      var node = getBoothNode(item.booth);
      if (!node) return;
      var box = safeBBox(node);
      if (!box) return;
      union = union ? unionBBox(union, box) : box;
    });

    if (!union) return;
    setViewBox(viewBoxForBounds(expandBBox(union, Math.max(90, Math.max(union.width, union.height) * 0.22))));
  }

  function viewBoxForBounds(bounds) {
    var ratio = Math.max(0.1, (map.svg.clientWidth || 1) / (map.svg.clientHeight || 1));
    var width = Math.max(bounds.width, 150);
    var height = Math.max(bounds.height, 150);
    if (width / height > ratio) {
      height = width / ratio;
    } else {
      width = height * ratio;
    }
    return {
      x: bounds.x + bounds.width / 2 - width / 2,
      y: bounds.y + bounds.height / 2 - height / 2,
      width: width,
      height: height
    };
  }

  function renderHighlights() {
    if (!map.svg || !map.overlay) return;
    map.overlay.replaceChildren();
    map.svg.querySelectorAll('.booth-hotspot.is-selected').forEach(function (node) {
      node.classList.remove('is-selected');
    });

    var grouped = groupSelectedByBooth();
    var order = 1;
    grouped.forEach(function (items, booth) {
      var node = getBoothNode(booth);
      if (!node) return;
      var box = safeBBox(node);
      if (!box) return;

      node.classList.add('is-selected');
      var color = getBoothColor(booth);

      var marker = createSvg('g', {
        class: 'selection-marker',
        'data-booth': booth,
        'pointer-events': 'none'
      });

      var fill = createSvg('rect', {
        class: 'selection-fill',
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        fill: color
      });

      var number = createSelectionNumber(box, color, String(order));
      marker.append(fill, number);
      map.overlay.append(marker);
      order += 1;
    });
    updateSelectionHover();
  }

  function createSelectionNumber(box, color, label) {
    var centerX = box.x + box.width / 2;
    var centerY = box.y + box.height / 2;
    var size = Math.max(15, Math.min(38, Math.max(box.width, box.height) * 0.28));
    var text = createSvg('text', {
      class: 'selection-number',
      x: centerX,
      y: centerY,
      'pointer-events': 'none'
    });
    text.style.fill = readableTextColor(color);
    text.style.fontSize = size + 'px';
    text.textContent = label;
    return text;
  }

  function readableTextColor(hex) {
    var value = hex.replace('#', '');
    if (value.length !== 6) return '#111';
    var r = parseInt(value.slice(0, 2), 16) / 255;
    var g = parseInt(value.slice(2, 4), 16) / 255;
    var b = parseInt(value.slice(4, 6), 16) / 255;
    var lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum < 0.48 ? '#fff' : '#111';
  }

  function groupSelectedByBooth() {
    var grouped = new Map();
    selected.forEach(function (item) {
      if (!grouped.has(item.booth)) grouped.set(item.booth, []);
      grouped.get(item.booth).push(item);
    });
    return grouped;
  }

  function getBoothNode(booth) {
    if (!map.svg || !booth) return null;
    return map.svg.getElementById ? map.svg.getElementById(booth) : document.getElementById(booth);
  }

  function safeBBox(node) {
    try {
      var box = node.getBBox();
      if (!box || !isFinite(box.x) || !isFinite(box.y) || box.width <= 0 || box.height <= 0) return null;
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    } catch (error) {
      return null;
    }
  }

  function expandBBox(box, pad) {
    return {
      x: box.x - pad,
      y: box.y - pad,
      width: box.width + pad * 2,
      height: box.height + pad * 2
    };
  }

  function unionBBox(a, b) {
    var x1 = Math.min(a.x, b.x);
    var y1 = Math.min(a.y, b.y);
    var x2 = Math.max(a.x + a.width, b.x + b.width);
    var y2 = Math.max(a.y + a.height, b.y + b.height);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  function isMobileLayout() {
    return window.matchMedia && window.matchMedia('(max-width: 980px)').matches;
  }

  function setPanelCollapsed(panel, toggle, collapsed) {
    if (!panel || !toggle) return;
    panel.classList.toggle('is-collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }

  function collapseMobilePanels() {
    if (!isMobileLayout()) return;
    setPanelCollapsed(els.searchPanel, els.searchToggle, true);
    setPanelCollapsed(els.selectedPanel, els.selectedToggle, true);
  }

  function bindEvents() {
    els.form.addEventListener('submit', function (event) {
      event.preventDefault();
      addFirstResult();
    });

    els.input.addEventListener('input', updateSearch);

    if (els.searchToggle) {
      els.searchToggle.addEventListener('click', function () {
        var collapsed = els.searchPanel.classList.toggle('is-collapsed');
        els.searchToggle.setAttribute('aria-expanded', String(!collapsed));
        if (!collapsed) {
          if (isMobileLayout()) setPanelCollapsed(els.selectedPanel, els.selectedToggle, true);
          window.setTimeout(function () { els.input.focus(); }, 0);
        }
      });
    }

    if (els.selectedToggle) {
      els.selectedToggle.addEventListener('click', function () {
        var collapsed = els.selectedPanel.classList.toggle('is-collapsed');
        els.selectedToggle.setAttribute('aria-expanded', String(!collapsed));
        if (!collapsed && isMobileLayout()) setPanelCollapsed(els.searchPanel, els.searchToggle, true);
      });
    }

    els.resultList.addEventListener('click', function (event) {
      var button = event.target.closest('[data-add-key]');
      if (!button) return;
      var item = itemsByKey.get(button.dataset.addKey);
      addItem(item, true);
    });

    els.mapStage.addEventListener('click', function (event) {
      var close = event.target.closest('[data-close-booth-popup]');
      if (close) {
        hideBoothInfo();
        return;
      }

      var popupItem = event.target.closest('[data-popup-key]');
      if (!popupItem) return;
      var item = itemsByKey.get(popupItem.dataset.popupKey);
      if (!item) return;
      addItem(item, true);
    });

    els.selectedList.addEventListener('click', function (event) {
      var show = event.target.closest('[data-show-key]');
      if (show) {
        var item = selected.get(show.dataset.showKey);
        if (item) fitSelectedItems([item]);
        return;
      }

      var remove = event.target.closest('[data-remove-key]');
      if (remove) removeItem(remove.dataset.removeKey);
    });

    els.clearSelected.addEventListener('click', clearSelected);
    els.zoomIn.addEventListener('click', function () { zoomBy(0.82); });
    els.zoomOut.addEventListener('click', function () { zoomBy(1.18); });
    els.fitSelected.addEventListener('click', function () { fitSelectedItems(); });
    els.resetMap.addEventListener('click', resetMap);
  }

  function init() {
    bindEvents();
    restoreSelected();
    renderSelected();
    updateSearch();
    collapseMobilePanels();
    loadMap();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
