/*!
 * 德州之王 · 页面交互
 * 依赖 engine.js、charts.js、advisor.js。
 */
(function () {
  'use strict';

  const E = window.PokerEngine;
  const C = window.PokerCharts;
  const A = window.PokerAdvisor;
  if (!E || !C || !A) {
    document.body.innerHTML = '<div style="padding:40px;color:#fff">脚本加载失败：请确认 js 文件夹中的文件完整。</div>';
    return;
  }

  const $ = (id) => document.getElementById(id);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  const STORAGE_FORM = 'texas-king-form-v1';
  const STORAGE_HISTORY = 'texas-king-history-v1';
  const MAX_HISTORY = 50;
  const ITERATION_OPTIONS = [5000, 20000, 50000];
  const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const TONES = ['aggressive', 'good', 'fold', 'check', 'warn', 'unknown'];

  const DEMO = {
    hero: [E.parseCard('As'), E.parseCard('Ks')],
    board: [E.parseCard('Ah'), E.parseCard('7d'), E.parseCard('2c'), null, null],
    opponents: 1,
    tableSize: 6,
    position: 'BTN',
    scenario: 'rfi',
    raiserPosition: 'CO',
    potBefore: 6,
    bet: 3,
    stack: 94,
    rangePreset: 'standard',
    customRange: '',
    iterations: 20000
  };

  const state = {
    hero: [null, null],
    board: [null, null, null, null, null],
    opponents: 1,
    tableSize: 6,
    position: 'BTN',
    scenario: 'rfi',
    raiserPosition: null,
    potBefore: '',
    bet: '',
    stack: '',
    rangePreset: 'standard',
    customRange: '',
    iterations: 20000,
    chartState: { tableSize: 6, position: 'BTN', scenario: 'rfi', raiserPosition: null },
    result: null,
    resultStale: false,
    running: false,
    simToken: 0,
    simulation: null,
    progress: { done: 0, total: 0 },
    activeTab: 'analyze',
    history: [],
    historyAvailable: true,
    picker: { type: null, index: null, lastFocus: null },
    bootTimer: null,
    currentChart: null,
    currentHeroKey: null,
    toastTimer: null
  };

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function validCardValue(v) {
    return Number.isInteger(v) && v >= 0 && v < 52;
  }

  function normalizeBoard(input) {
    const out = [null, null, null, null, null];
    if (!Array.isArray(input)) return out;
    for (let i = 0; i < 5; i++) {
      if (validCardValue(input[i])) out[i] = input[i];
    }
    const flopComplete = out[0] != null && out[1] != null && out[2] != null;
    if (!flopComplete) return [null, null, null, null, null];
    if (out[3] == null) return [out[0], out[1], out[2], null, null];
    return out;
  }

  function getBoardInfo() {
    const b = state.board;
    const flopFilled = b[0] != null && b[1] != null && b[2] != null;
    const flopAny = b[0] != null || b[1] != null || b[2] != null;
    const turnFilled = b[3] != null;
    const riverFilled = b[4] != null;
    if (!flopAny && !turnFilled && !riverFilled) {
      return { street: 'preflop', cards: [], flopFilled: false, turnFilled: false, riverFilled: false };
    }
    if (!flopFilled || (riverFilled && !turnFilled)) {
      return { street: 'incomplete', cards: b.filter((x) => x != null), flopFilled, turnFilled, riverFilled };
    }
    return {
      street: riverFilled ? 'river' : (turnFilled ? 'turn' : 'flop'),
      cards: b.filter((x) => x != null),
      flopFilled: true,
      turnFilled,
      riverFilled
    };
  }

  function cardPretty(card) {
    if (!validCardValue(card)) return '';
    const s = E.cardToString(card);
    return (s[0] === 'T' ? '10' : s[0]) + SUIT_SYMBOLS[s[1]];
  }

  function cardRed(card) {
    const suit = E.cardSuit(card);
    return suit === 1 || suit === 2;
  }

  function handCardHTML(card) {
    if (!validCardValue(card)) return '';
    const s = E.cardToString(card);
    return '<span class="hand-card' + (cardRed(card) ? ' red' : '') + '">' +
      (s[0] === 'T' ? '10' : s[0]) + SUIT_SYMBOLS[s[1]] + '</span>';
  }

  function pctOfPercent(value, digits) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(digits == null ? 1 : digits) + '%' : '—';
  }

  function formatTime(ts) {
    try {
      return new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    } catch (err) {
      return '';
    }
  }

  function toast(message, isError) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.classList.remove('show');
      state.toastTimer = null;
    }, 2600);
  }

  /* ------------------------------------------------------------------ *
   * 状态与选择
   * ------------------------------------------------------------------ */

  function applyDemoToState() {
    state.hero = DEMO.hero.slice();
    state.board = DEMO.board.slice();
    state.opponents = DEMO.opponents;
    state.tableSize = DEMO.tableSize;
    state.position = DEMO.position;
    state.scenario = DEMO.scenario;
    state.raiserPosition = DEMO.raiserPosition;
    state.potBefore = DEMO.potBefore;
    state.bet = DEMO.bet;
    state.stack = DEMO.stack;
    state.rangePreset = DEMO.rangePreset;
    state.customRange = DEMO.customRange;
    state.iterations = DEMO.iterations;
    state.chartState = {
      tableSize: DEMO.tableSize,
      position: DEMO.position,
      scenario: DEMO.scenario,
      raiserPosition: null
    };
  }

  function ensureMainSelections() {
    state.tableSize = Number(state.tableSize) === 9 ? 9 : 6;
    const positions = C.getPositions(state.tableSize);
    if (positions.indexOf(state.position) < 0) {
      state.position = positions.indexOf('BTN') >= 0 ? 'BTN' : positions[0];
    }
    if (!C.SCENARIOS.some((s) => s.id === state.scenario)) state.scenario = 'rfi';
    if (state.scenario === 'vsOpen' || state.scenario === 'vs3bet') {
      const options = C.getRaiserOptions({
        tableSize: state.tableSize,
        position: state.position,
        scenario: state.scenario
      });
      if (options.indexOf(state.raiserPosition) < 0) {
        state.raiserPosition = options.length ? options[0] : null;
      }
    }
    const opp = parseInt(state.opponents, 10);
    state.opponents = Number.isFinite(opp) ? Math.min(8, Math.max(1, opp)) : 1;
    const it = Number(state.iterations);
    state.iterations = ITERATION_OPTIONS.indexOf(it) >= 0 ? it : 20000;
    if (state.rangePreset !== 'custom' && !C.OPPONENT_RANGES[state.rangePreset]) {
      state.rangePreset = 'standard';
    }
    if (typeof state.customRange !== 'string') state.customRange = '';
    state.hero = [
      validCardValue(state.hero[0]) ? state.hero[0] : null,
      validCardValue(state.hero[1]) ? state.hero[1] : null
    ];
    state.board = normalizeBoard(state.board);
  }

  function ensureChartSelections() {
    const cs = state.chartState;
    cs.tableSize = Number(cs.tableSize) === 9 ? 9 : 6;
    const positions = C.getPositions(cs.tableSize);
    if (positions.indexOf(cs.position) < 0) {
      cs.position = positions.indexOf('BTN') >= 0 ? 'BTN' : positions[0];
    }
    if (!C.SCENARIOS.some((s) => s.id === cs.scenario)) cs.scenario = 'rfi';
    if (cs.scenario === 'vsOpen' || cs.scenario === 'vs3bet') {
      const options = C.getRaiserOptions({
        tableSize: cs.tableSize,
        position: cs.position,
        scenario: cs.scenario
      });
      if (options.indexOf(cs.raiserPosition) < 0) cs.raiserPosition = options.length ? options[0] : null;
    } else {
      cs.raiserPosition = null;
    }
  }

  function saveFormState() {
    try {
      const payload = {
        version: 1,
        hero: state.hero,
        board: state.board,
        opponents: state.opponents,
        tableSize: state.tableSize,
        position: state.position,
        scenario: state.scenario,
        raiserPosition: state.raiserPosition,
        potBefore: state.potBefore,
        bet: state.bet,
        stack: state.stack,
        rangePreset: state.rangePreset,
        customRange: state.customRange,
        iterations: state.iterations,
        chartState: state.chartState
      };
      localStorage.setItem(STORAGE_FORM, JSON.stringify(payload));
    } catch (err) {
      /* localStorage 不可用时不影响使用，只是不记住表单。 */
    }
  }

  function loadSavedForm() {
    let data = null;
    try {
      const raw = localStorage.getItem(STORAGE_FORM);
      if (!raw) return false;
      data = JSON.parse(raw);
    } catch (err) {
      return false;
    }
    if (!data || typeof data !== 'object') return false;

    applyDemoToState();

    if (Array.isArray(data.hero) && data.hero.length === 2) {
      state.hero = [
        validCardValue(data.hero[0]) ? data.hero[0] : null,
        validCardValue(data.hero[1]) ? data.hero[1] : null
      ];
    }
    if (Array.isArray(data.board) && data.board.length === 5) {
      state.board = normalizeBoard(data.board);
    }
    if (data.opponents !== undefined) {
      const n = parseInt(data.opponents, 10);
      if (Number.isFinite(n)) state.opponents = n;
    }
    if (Number(data.tableSize) === 6 || Number(data.tableSize) === 9) state.tableSize = Number(data.tableSize);
    if (typeof data.position === 'string') state.position = data.position;
    if (typeof data.scenario === 'string') state.scenario = data.scenario;
    if (typeof data.raiserPosition === 'string' || data.raiserPosition === null) {
      state.raiserPosition = data.raiserPosition;
    }
    if (data.potBefore !== undefined && Number.isFinite(Number(data.potBefore))) state.potBefore = data.potBefore;
    if (data.bet !== undefined && Number.isFinite(Number(data.bet))) state.bet = data.bet;
    if (data.stack !== undefined && Number.isFinite(Number(data.stack))) state.stack = data.stack;
    if (typeof data.rangePreset === 'string') state.rangePreset = data.rangePreset;
    if (typeof data.customRange === 'string') state.customRange = data.customRange;
    if (data.iterations !== undefined && ITERATION_OPTIONS.indexOf(Number(data.iterations)) >= 0) {
      state.iterations = Number(data.iterations);
    }
    if (data.chartState && typeof data.chartState === 'object') {
      state.chartState = {
        tableSize: Number(data.chartState.tableSize) === 9 ? 9 : 6,
        position: typeof data.chartState.position === 'string' ? data.chartState.position : 'BTN',
        scenario: typeof data.chartState.scenario === 'string' ? data.chartState.scenario : 'rfi',
        raiserPosition: data.chartState.raiserPosition || null
      };
    }
    ensureMainSelections();
    ensureChartSelections();
    return true;
  }

  function applyContextToState(ctx) {
    const hero = Array.isArray(ctx.hero) ? ctx.hero : [];
    state.hero = [
      validCardValue(hero[0]) ? hero[0] : null,
      validCardValue(hero[1]) ? hero[1] : null
    ];
    state.board = normalizeBoard(ctx.board);
    state.opponents = Number(ctx.opponents) || 1;
    state.tableSize = Number(ctx.tableSize) === 9 ? 9 : 6;
    state.position = typeof ctx.position === 'string' ? ctx.position : 'BTN';
    state.scenario = typeof ctx.scenario === 'string' ? ctx.scenario : 'rfi';
    state.raiserPosition = typeof ctx.raiserPosition === 'string' ? ctx.raiserPosition : null;
    state.potBefore = ctx.potBefore == null ? '' : ctx.potBefore;
    state.bet = ctx.bet == null ? '' : ctx.bet;
    state.stack = ctx.stack == null ? '' : ctx.stack;
    state.rangePreset = typeof ctx.rangePreset === 'string' ? ctx.rangePreset : (ctx.rangeText ? 'custom' : 'standard');
    state.customRange = typeof ctx.customRange === 'string' ? ctx.customRange : '';
    if (state.rangePreset === 'custom' && !state.customRange && ctx.rangeText) {
      state.customRange = String(ctx.rangeText);
    }
    state.iterations = ITERATION_OPTIONS.indexOf(Number(ctx.iterations)) >= 0 ? Number(ctx.iterations) : 20000;
  }

  /* ------------------------------------------------------------------ *
   * 卡牌与弹窗
   * ------------------------------------------------------------------ */

  function slotButtonHTML(opts) {
    const type = opts.type;
    const index = opts.index;
    const card = opts.card;
    const label = opts.label;
    const locked = !!opts.locked;
    const kindLabel = type === 'hero' ? '手牌' : (index < 3 ? '翻牌' : (index === 3 ? '转牌' : '河牌'));
    const positionText = type === 'board' && index < 3 ? '第 ' + (index + 1) + ' 张' : '';
    let cls = 'card-slot';
    let inner;
    if (card != null) {
      const s = E.cardToString(card);
      cls += ' filled ' + (cardRed(card) ? 'red' : 'black');
      inner = '<span class="card-rank">' + (s[0] === 'T' ? '10' : s[0]) +
        '</span><span class="card-suit">' + SUIT_SYMBOLS[s[1]] + '</span>';
    } else {
      if (locked) cls += ' locked';
      inner = '<span class="plus">+</span><span class="slot-label">' + esc(label) + '</span>';
    }
    const aria = card != null
      ? '更换' + kindLabel + positionText + '（当前 ' + cardPretty(card) + '）'
      : (locked ? kindLabel + positionText + '：先选好前面的牌' : '选择' + kindLabel + positionText);
    const button = '<button type="button" class="' + cls + '" data-slot="' + type + '" data-index="' + index + '"' +
      (card == null && locked ? ' disabled' : '') + ' aria-label="' + esc(aria) + '">' + inner + '</button>';
    if (card != null) {
      return '<div class="card-slot-wrap">' + button +
        '<button type="button" class="clear-btn" data-clear="' + type + '" data-index="' + index +
        '" aria-label="清除这张牌">×</button></div>';
    }
    return '<div class="card-slot-wrap">' + button + '</div>';
  }

  function renderCards() {
    const info = getBoardInfo();
    $('heroSlots').innerHTML = [0, 1].map(function (i) {
      return slotButtonHTML({
        type: 'hero',
        index: i,
        card: state.hero[i],
        label: i === 0 ? '手牌 1' : '手牌 2',
        locked: false
      });
    }).join('');

    $('flopSlots').innerHTML = [0, 1, 2].map(function (i) {
      return slotButtonHTML({
        type: 'board',
        index: i,
        card: state.board[i],
        label: String(i + 1),
        locked: false
      });
    }).join('');

    const turnLocked = !info.flopFilled && state.board[3] == null;
    $('turnSlots').innerHTML = slotButtonHTML({
      type: 'board',
      index: 3,
      card: state.board[3],
      label: turnLocked ? '先选翻牌' : '转牌',
      locked: turnLocked
    });

    const riverLocked = !info.turnFilled && state.board[4] == null;
    $('riverSlots').innerHTML = slotButtonHTML({
      type: 'board',
      index: 4,
      card: state.board[4],
      label: riverLocked ? '先选转牌' : '河牌',
      locked: riverLocked
    });
  }

  function buildPickerGrid() {
    const ranks = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
    const suits = [['s', '♠'], ['h', '♥'], ['d', '♦'], ['c', '♣']];
    let html = '<div class="picker-head"></div>';
    ranks.forEach(function (r) {
      html += '<div class="picker-head">' + r + '</div>';
    });
    suits.forEach(function (item) {
      const suit = item[0];
      const symbol = item[1];
      const red = suit === 'h' || suit === 'd';
      html += '<div class="picker-suit-label' + (red ? ' red' : '') + '">' + symbol + '</div>';
      ranks.forEach(function (r) {
        const card = E.parseCard(r + suit);
        const rankText = r === 'T' ? '10' : r;
        html += '<button type="button" class="picker-card' + (red ? ' red' : '') + '" data-card="' + card +
          '" aria-label="' + rankText + symbol + '"><span class="pc-rank">' + rankText +
          '</span><span class="pc-suit">' + symbol + '</span></button>';
      });
    });
    $('pickerGrid').innerHTML = html;
  }

  function openPicker(type, index) {
    const info = getBoardInfo();
    if (type === 'board') {
      if (index === 3 && !info.flopFilled) {
        toast('请先选好翻牌的 3 张牌');
        return;
      }
      if (index === 4 && !info.turnFilled) {
        toast('请先选择转牌');
        return;
      }
    }
    cancelBootAutoRun();
    const p = state.picker;
    p.type = type;
    p.index = index;
    p.lastFocus = document.activeElement;

    const current = type === 'hero' ? state.hero[index] : state.board[index];
    let title;
    if (type === 'hero') title = '选择我的手牌（第 ' + (index + 1) + ' 张）';
    else if (index < 3) title = '选择翻牌（第 ' + (index + 1) + ' 张）';
    else if (index === 3) title = '选择转牌';
    else title = '选择河牌';
    $('pickerTitle').textContent = title;
    $('pickerSubtitle').textContent = current != null
      ? '当前：' + cardPretty(current) + '。选一张新牌替换，或清除。'
      : '已使用的牌会变灰，点一张牌即可。';
    $('pickerClear').classList.toggle('hidden', current == null);

    const used = new Set();
    state.hero.forEach(function (card) { if (card != null) used.add(card); });
    state.board.forEach(function (card) { if (card != null) used.add(card); });
    if (current != null) used.delete(current);
    $$('.picker-card', $('pickerGrid')).forEach(function (btn) {
      btn.disabled = used.has(Number(btn.getAttribute('data-card')));
    });

    $('cardPicker').classList.remove('hidden');
    document.body.classList.add('modal-open');
    setTimeout(function () {
      const first = Array.from($('cardPicker').querySelectorAll('.picker-card')).find(function (btn) {
        return !btn.disabled;
      });
      if (first) first.focus();
      else $('pickerClose').focus();
    }, 0);
  }

  function closePicker() {
    const modal = $('cardPicker');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    document.body.classList.remove('modal-open');
    const p = state.picker;
    const lastFocus = p.lastFocus;
    p.type = null;
    p.index = null;
    p.lastFocus = null;
    if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
      try { lastFocus.focus(); } catch (err) { /* ignore */ }
    }
  }

  function setTargetCard(card) {
    const p = state.picker;
    if (p.type == null) return;
    const type = p.type;
    const index = p.index;
    const current = type === 'hero' ? state.hero[index] : state.board[index];
    if (current === card) {
      closePicker();
      return;
    }
    if (type === 'hero') state.hero[index] = card;
    else state.board[index] = card;
    closePicker();
    afterCardChange();
    const slot = document.querySelector('.card-slot[data-slot="' + type + '"][data-index="' + index + '"]');
    if (slot) slot.focus();
  }

  function clearPickerTarget() {
    const p = state.picker;
    if (p.type == null) return;
    const type = p.type;
    const index = p.index;
    closePicker();
    clearSlot(type, index);
    const slot = document.querySelector('.card-slot[data-slot="' + type + '"][data-index="' + index + '"]');
    if (slot) slot.focus();
  }

  function clearSlot(type, index) {
    if (type === 'hero') {
      if (state.hero[index] == null) return;
      state.hero[index] = null;
    } else if (type === 'board') {
      if (state.board[index] == null) return;
      state.board[index] = null;
      if (index <= 2) {
        state.board[3] = null;
        state.board[4] = null;
      } else if (index === 3) {
        state.board[4] = null;
      }
    }
    afterCardChange();
  }

  function clearAllCards() {
    state.hero = [null, null];
    state.board = [null, null, null, null, null];
    afterCardChange();
  }

  /* ------------------------------------------------------------------ *
   * 主表单
   * ------------------------------------------------------------------ */

  function setSelectOptions(select, items, value) {
    if (!select) return;
    select.innerHTML = '';
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const opt = document.createElement('option');
      if (typeof item === 'string') {
        opt.value = item;
        opt.textContent = item;
      } else {
        opt.value = String(item.value);
        opt.textContent = item.label;
        if (item.disabled) opt.disabled = true;
      }
      select.appendChild(opt);
    }
    if (value !== undefined && value !== null) {
      const sv = String(value);
      let found = false;
      for (let i = 0; i < select.options.length; i++) {
        if (select.options[i].value === sv) {
          select.selectedIndex = i;
          found = true;
          break;
        }
      }
      if (!found && select.options.length) select.selectedIndex = 0;
    } else if (select.options.length) {
      select.selectedIndex = 0;
    }
  }

  function tableItems() {
    return [{ value: 6, label: '6 人桌' }, { value: 9, label: '9 人桌' }];
  }

  function opponentsItems() {
    const out = [];
    for (let i = 1; i <= 8; i++) out.push({ value: i, label: String(i) });
    return out;
  }

  function iterationItems() {
    return ITERATION_OPTIONS.map(function (n) {
      return {
        value: n,
        label: n === 5000 ? '5,000 次（快速）' : (n === 20000 ? '20,000 次（标准）' : '50,000 次（精确）')
      };
    });
  }

  function scenarioItems() {
    return C.SCENARIOS.map(function (s) { return { value: s.id, label: s.label }; });
  }

  function positionItems(tableSize) {
    return C.getPositions(tableSize).map(function (p) {
      return { value: p, label: C.getPositionLabel(p) };
    });
  }

  function rangeItems() {
    const out = Object.keys(C.OPPONENT_RANGES).map(function (id) {
      return { value: id, label: C.OPPONENT_RANGES[id].labelWithPercent };
    });
    out.push({ value: 'custom', label: '自定义范围' });
    return out;
  }

  function populateRaiserSelect(select, tableSize, position, scenario, current) {
    const needs = scenario === 'vsOpen' || scenario === 'vs3bet';
    if (!needs) {
      setSelectOptions(select, [{ value: current || '', label: current ? C.getPositionLabel(current) : '—' }], current || '');
      select.disabled = true;
      return { needs: false, options: [], selected: current || null };
    }
    const options = C.getRaiserOptions({ tableSize, position, scenario });
    if (!options.length) {
      setSelectOptions(select, [{ value: '', label: '无可用位置', disabled: true }], '');
      select.disabled = true;
      return { needs: true, options: [], selected: null };
    }
    setSelectOptions(select, positionItems(tableSize).filter(function (x) {
      return options.indexOf(x.value) >= 0;
    }), current || options[0]);
    select.disabled = false;
    return { needs: true, options, selected: select.value || null };
  }

  function updateRangeMeta() {
    const meta = $('rangeMeta');
    const wrap = $('customRangeWrap');
    const isCustom = state.rangePreset === 'custom';
    wrap.classList.toggle('hidden', !isCustom);
    if (isCustom) {
      const text = state.customRange;
      if (!text.trim()) {
        meta.classList.remove('error');
        meta.textContent = '请输入范围，例如：JJ+, AQs+, AKo。';
        return;
      }
      try {
        const parsed = E.parseRange(text);
        meta.classList.remove('error');
        meta.textContent = '可玩组合 ' + parsed.count + ' 种（' + parsed.percent.toFixed(1) + '%）' +
          (parsed.isAll ? ' · 任意两张牌' : '');
      } catch (err) {
        meta.classList.add('error');
        meta.textContent = '范围无法解析：' + err.message;
      }
    } else {
      const preset = C.getOpponentRange(state.rangePreset);
      if (preset) {
        meta.classList.remove('error');
        meta.textContent = preset.desc + ' · ' + preset.combos + ' 种组合 · 覆盖 ' + preset.percent.toFixed(1) + '%';
      } else {
        meta.textContent = '';
      }
    }
  }

  function updateFieldVisibility() {
    const info = getBoardInfo();
    const labels = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', incomplete: '牌面未完成' };
    $('streetBadge').textContent = labels[info.street] || '翻前';
    const isPreflop = info.street === 'preflop';
    $$('.preflop-field').forEach(function (el) {
      el.classList.toggle('hidden', !isPreflop);
    });
    const needsRaiser = state.scenario === 'vsOpen' || state.scenario === 'vs3bet';
    $('fieldRaiser').classList.toggle('hidden', !(isPreflop && needsRaiser));

    const hint = $('raiserHint');
    if (isPreflop && needsRaiser) {
      const options = C.getRaiserOptions({
        tableSize: state.tableSize,
        position: state.position,
        scenario: state.scenario
      });
      if (!options.length) {
        hint.textContent = state.scenario === 'vsOpen'
          ? '这个位置是第一个行动的，无法面对前面的开池；请改选“开池”或换一个位置。'
          : '这个位置后面没有其他玩家，无法面对 3bet；请换位置或改选其他翻前情况。';
        hint.classList.remove('hidden');
      } else {
        hint.textContent = '';
        hint.classList.add('hidden');
      }
    } else {
      hint.textContent = '';
      hint.classList.add('hidden');
    }

    const potHint = $('potHint');
    if (info.street === 'incomplete') {
      potHint.textContent = '公共牌不完整：翻牌需要 3 张，转牌和河牌按顺序选择。';
    } else if (isPreflop) {
      potHint.textContent = '底池填“对手下注前”的底池；开池时填 0。有效筹码填你当前剩余的全部筹码（含本次跟注要用的部分）。';
    } else {
      potHint.textContent = '底池填“对手下注前”的底池；没面对下注时“需跟注”填 0。有效筹码填你当前剩余的全部筹码（含本次跟注要用的部分）。';
    }

    const boardHint = $('boardHint');
    if (info.street === 'incomplete') {
      boardHint.textContent = '请补全翻牌的三张牌；下面两张会显示为未完成。';
    } else if (isPreflop) {
      boardHint.textContent = '可以先不选公共牌；选了翻牌 3 张后，转牌和河牌才可选。';
    } else if (info.street === 'flop') {
      boardHint.textContent = '已选翻牌。继续选择转牌和河牌可以模拟到河牌；不选则从翻牌开始模拟。';
    } else if (info.street === 'turn') {
      boardHint.textContent = '已选转牌。继续选择河牌可以模拟到河牌；不选则从转牌开始模拟。';
    } else {
      boardHint.textContent = '已选到河牌；权益就是当前摊牌胜率。';
    }

    const hasCards = state.hero.some(function (c) { return c != null; }) ||
      state.board.some(function (c) { return c != null; });
    $('btnClearBoard').disabled = !hasCards;
  }

  function renderMainControls() {
    ensureMainSelections();
    setSelectOptions($('opponents'), opponentsItems(), state.opponents);
    setSelectOptions($('tableSize'), tableItems(), state.tableSize);
    setSelectOptions($('position'), positionItems(state.tableSize), state.position);
    setSelectOptions($('scenario'), scenarioItems(), state.scenario);
    const raiserResult = populateRaiserSelect($('raiserPosition'), state.tableSize, state.position,
      state.scenario, state.raiserPosition);
    if (raiserResult.needs) state.raiserPosition = raiserResult.selected;
    setSelectOptions($('rangePreset'), rangeItems(), state.rangePreset);
    setSelectOptions($('iterations'), iterationItems(), state.iterations);
    $('potBefore').value = state.potBefore === null || state.potBefore === undefined ? '' : state.potBefore;
    $('bet').value = state.bet === null || state.bet === undefined ? '' : state.bet;
    $('stack').value = state.stack === null || state.stack === undefined ? '' : state.stack;
    $('customRange').value = state.customRange;
    renderCards();
    updateFieldVisibility();
    updateRangeMeta();
    syncAnalyzeButton();
  }

  /* ------------------------------------------------------------------ *
   * 起手牌表
   * ------------------------------------------------------------------ */

  function populateChartControls() {
    ensureChartSelections();
    const cs = state.chartState;
    setSelectOptions($('chartTableSize'), tableItems(), cs.tableSize);
    setSelectOptions($('chartPosition'), positionItems(cs.tableSize), cs.position);
    setSelectOptions($('chartScenario'), scenarioItems(), cs.scenario);
    const needs = cs.scenario === 'vsOpen' || cs.scenario === 'vs3bet';
    $('chartRaiserField').classList.toggle('hidden', !needs);
    if (needs) {
      const options = C.getRaiserOptions({
        tableSize: cs.tableSize,
        position: cs.position,
        scenario: cs.scenario
      });
      if (!options.length) {
        setSelectOptions($('chartRaiserPosition'), [{ value: '', label: '无可用位置', disabled: true }], '');
        $('chartRaiserPosition').disabled = true;
        cs.raiserPosition = null;
      } else {
        setSelectOptions($('chartRaiserPosition'),
          positionItems(cs.tableSize).filter(function (x) { return options.indexOf(x.value) >= 0; }),
          cs.raiserPosition || options[0]);
        $('chartRaiserPosition').disabled = false;
        cs.raiserPosition = $('chartRaiserPosition').value || null;
      }
    } else {
      setSelectOptions($('chartRaiserPosition'), [{ value: '', label: '—' }], '');
      $('chartRaiserPosition').disabled = true;
    }
  }

  function renderChart() {
    ensureChartSelections();
    populateChartControls();
    const cs = state.chartState;
    const chart = C.getChart({
      tableSize: cs.tableSize,
      position: cs.position,
      scenario: cs.scenario,
      raiserPosition: cs.raiserPosition
    });
    state.currentChart = chart;
    const heroKey = (validCardValue(state.hero[0]) && validCardValue(state.hero[1]))
      ? E.handKey(state.hero[0], state.hero[1])
      : null;
    state.currentHeroKey = heroKey;

    $('chartTitle').textContent = chart.valid
      ? chart.title
      : C.getPositionLabel(cs.position) + ' · ' + C.getScenarioLabel(cs.scenario);
    $('chartSubtitle').textContent = chart.tableLabel + ' · ' + chart.scenarioLabel;

    if (!chart.valid) {
      $('rangeGridWrap').innerHTML = '<div class="chart-empty">' + esc(chart.message || '这个局面没有固定范围。') + '</div>';
      $('chartSummary').innerHTML = '<div class="eyebrow">' +
        esc(chart.tableLabel + ' · ' + chart.scenarioLabel) + '</div><div>当前情景没有固定的起手牌表。</div>';
      $('chartLegend').innerHTML = '';
      $('chartNote').textContent = chart.note || '';
      $('chartCellInfo').textContent = '请调整局面，或回到“决策分析”按权益和底池赔率计算。';
      return;
    }

    const parts = [];
    parts.push('<div class="eyebrow">' + esc(chart.tableLabel + ' · ' + chart.scenarioLabel) + '</div>');
    parts.push('<div>' + esc(chart.raiseLabel) + '：<b>' + chart.raisePercent.toFixed(1) + '%</b>' +
      (chart.callPercent > 0 ? ' · 跟注：<b>' + chart.callPercent.toFixed(1) + '%</b>' : '') + '</div>');
    if (chart.scenario === 'vsOpen' || chart.scenario === 'vs3bet') {
      parts.push('<div>对手：' + esc(C.getPositionLabel(chart.raiserPosition)) + ' · ' +
        (chart.ip ? '你有位置' : '你无位置') + '</div>');
    }

    let heroAction = null;
    if (heroKey) {
      if (chart.raiseRange.keys.has(heroKey)) heroAction = 'raise';
      else if (chart.callRange.keys.has(heroKey)) heroAction = 'call';
      else heroAction = 'fold';
      const actionText = heroAction === 'raise'
        ? chart.raiseLabel + '范围'
        : (heroAction === 'call' ? '跟注范围' : '不在加注/跟注范围内');
      parts.push('<div class="hero-line">你的手牌 ' + esc(heroKey) + '：' + esc(actionText) + '</div>');
    }
    $('chartSummary').innerHTML = parts.join('');

    const legend = [];
    legend.push('<span class="legend-item"><i class="swatch raise"></i>' + esc(chart.raiseLabel) + '</span>');
    if (chart.callPercent > 0) legend.push('<span class="legend-item"><i class="swatch call"></i>跟注</span>');
    legend.push('<span class="legend-item"><i class="swatch fold"></i>弃牌</span>');
    if (heroKey) legend.push('<span class="legend-item"><i class="swatch hero"></i>当前手牌</span>');
    $('chartLegend').innerHTML = legend.join('');

    const ranks = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
    let html = '<div class="range-head"></div>';
    ranks.forEach(function (r) { html += '<div class="range-head">' + r + '</div>'; });
    for (let i = 0; i < ranks.length; i++) {
      html += '<div class="range-head">' + ranks[i] + '</div>';
      for (let j = 0; j < ranks.length; j++) {
        let key;
        if (i === j) key = ranks[i] + ranks[i];
        else if (i < j) key = ranks[i] + ranks[j] + 's';
        else key = ranks[j] + ranks[i] + 'o';
        let action = 'fold';
        if (chart.raiseRange.keys.has(key)) action = 'raise';
        else if (chart.callRange.keys.has(key)) action = 'call';
        const actionLabel = action === 'raise' ? chart.raiseLabel : (action === 'call' ? '跟注' : '弃牌');
        html += '<button type="button" class="range-cell ' + action + (key === heroKey ? ' hero' : '') +
          '" data-hand="' + key + '" data-action="' + action + '" title="' + key + ' · ' +
          esc(actionLabel) + '">' + key + '</button>';
      }
    }
    $('rangeGridWrap').innerHTML = '<div class="range-grid" id="rangeGrid">' + html + '</div>';
    $('chartNote').textContent = chart.note || '';

    if (heroKey) {
      const text = chart.raiseRange.keys.has(heroKey)
        ? heroKey + ' 属于 ' + chart.raiseLabel + ' 范围（' + chart.raisePercent.toFixed(1) + '%）'
        : (chart.callRange.keys.has(heroKey)
          ? heroKey + ' 属于跟注范围（' + chart.callPercent.toFixed(1) + '%）'
          : heroKey + ' 不在加注或跟注范围内（默认弃牌）');
      $('chartCellInfo').textContent = '你的当前手牌：' + text + '。点击任意格子查看。';
    } else {
      $('chartCellInfo').textContent = '点击格子查看该手牌属于哪个行动范围；在“决策分析”里选好手牌后，这里会自动高亮。';
    }
  }

  /* ------------------------------------------------------------------ *
   * 牌局记录
   * ------------------------------------------------------------------ */

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY);
      if (!raw) {
        state.history = [];
        state.historyAvailable = true;
        return;
      }
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) throw new Error('bad history');
      state.history = data.filter(function (r) {
        return r && typeof r === 'object' && r.result && r.result.context && r.result.action;
      }).slice(0, MAX_HISTORY);
      state.historyAvailable = true;
    } catch (err) {
      state.history = [];
      state.historyAvailable = false;
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_HISTORY, JSON.stringify(state.history));
      state.historyAvailable = true;
      return true;
    } catch (err) {
      state.historyAvailable = false;
      return false;
    }
  }

  function renderHistory() {
    const list = $('historyList');
    if (!list) return;
    let html = '';
    if (!state.historyAvailable) {
      html += '<div class="history-empty">浏览器本地存储不可用或已被禁用；记录只在本次页面中有效。</div>';
    }
    if (!state.history.length) {
      html += '<div class="history-empty">还没有记录。完成一次分析后，在结果底部点“保存到记录”即可。</div>';
      list.innerHTML = html;
      return;
    }
    state.history.forEach(function (record) {
      const r = record.result || {};
      const ctx = r.context || {};
      const tone = r.action && TONES.indexOf(r.action.tone) >= 0 ? r.action.tone : 'unknown';
      const actionLabel = r.action && r.action.label ? r.action.label : '—';
      const heroHTML = Array.isArray(ctx.hero) ? ctx.hero.map(handCardHTML).join('') : '';
      const boardHTML = Array.isArray(ctx.board) && ctx.board.length
        ? ctx.board.map(handCardHTML).join('')
        : '<span class="muted">翻前</span>';
      const equityText = r.equity && Number.isFinite(Number(r.equity.value))
        ? (Number(r.equity.value) * 100).toFixed(1) + '%'
        : '—';
      const metaParts = [];
      if (r.streetLabel) metaParts.push(r.streetLabel);
      if (ctx.tableSize) metaParts.push(C.getTableSizeLabel(ctx.tableSize));
      if (ctx.position) metaParts.push('位置 ' + C.getPositionLabel(ctx.position));
      if (ctx.opponents) metaParts.push(ctx.opponents === 1 ? '单挑' : ctx.opponents + ' 个对手');
      if (r.rangeInfo && r.rangeInfo.label) metaParts.push(r.rangeInfo.label);
      if (r.chart && r.chart.title) metaParts.push(r.chart.title);
      html += '<div class="history-item">' +
        '<div class="history-main">' +
          '<div class="history-top">' +
            '<span class="history-action ' + tone + '">' + esc(actionLabel) + '</span>' +
            '<span class="history-time">' + esc(formatTime(record.createdAt)) + '</span>' +
            '<span class="history-equity">权益 <b>' + esc(equityText) + '</b></span>' +
          '</div>' +
          '<div class="history-hand">' + heroHTML + '<span class="hand-sep">｜</span>' + boardHTML + '</div>' +
          '<div class="history-meta">' + metaParts.map(esc).join(' · ') + '</div>' +
        '</div>' +
        '<div class="history-buttons">' +
          '<button type="button" class="btn ghost small" data-history-action="load" data-id="' + esc(record.id || '') + '">载入</button>' +
          '<button type="button" class="btn ghost small danger" data-history-action="delete" data-id="' + esc(record.id || '') + '">删除</button>' +
        '</div>' +
      '</div>';
    });
    list.innerHTML = html;
  }

  function saveCurrentResult() {
    if (!state.result || state.running || state.resultStale || state.result.saved) return;
    const record = {
      id: state.result.id,
      createdAt: state.result.createdAt || Date.now(),
      savedAt: Date.now(),
      result: state.result
    };
    state.history.unshift(record);
    if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
    state.result.saved = true;
    const persisted = saveHistory();
    renderResultPanel();
    if (state.activeTab === 'history') renderHistory();
    toast(persisted ? '已保存到牌局记录' : '已加入记录，但浏览器本地存储不可用，刷新后会丢失', !persisted);
  }

  function loadHistoryRecord(id) {
    const record = state.history.find(function (r) { return r.id === id; });
    if (!record) return;
    try {
      const result = record.result;
      if (!result || !result.context) throw new Error('记录数据不完整');
      cancelBootAutoRun();
      cancelSimulation();
      hideFormError();
      applyContextToState(result.context);
      ensureMainSelections();
      state.running = false;
      state.result = result;
      state.result.saved = true;
      state.resultStale = false;
      if (result.chart) {
        state.chartState = {
          tableSize: result.chart.tableSize,
          position: result.chart.position,
          scenario: result.chart.scenario,
          raiserPosition: result.chart.raiserPosition || null
        };
        ensureChartSelections();
      }
      renderMainControls();
      populateChartControls();
      syncAnalyzeButton();
      renderResultPanel();
      saveFormState();
      switchTab('analyze');
      toast('已载入这条记录');
    } catch (err) {
      toast('载入失败：' + (err.message || '记录数据不完整'), true);
    }
  }

  function deleteHistoryRecord(id) {
    const index = state.history.findIndex(function (r) { return r.id === id; });
    if (index < 0) return;
    const removed = state.history[index];
    state.history.splice(index, 1);
    if (state.result && removed && state.result.id === removed.id) {
      state.result.saved = false;
      renderResultPanel();
    }
    const persisted = saveHistory();
    renderHistory();
    toast(persisted ? '已删除记录' : '已删除，但本地存储不可用', !persisted);
  }

  function clearHistory() {
    if (!state.history.length) {
      toast('还没有记录');
      return;
    }
    if (!window.confirm('确定清空全部牌局记录吗？此操作无法撤销。')) return;
    state.history = [];
    if (state.result) state.result.saved = false;
    const persisted = saveHistory();
    renderHistory();
    renderResultPanel();
    toast(persisted ? '已清空记录' : '已清空，但本地存储不可用', !persisted);
  }

  function downloadFile(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportHistory() {
    if (!state.history.length) {
      toast('还没有可导出的记录');
      return;
    }
    const now = new Date();
    const stamp = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') +
      String(now.getDate()).padStart(2, '0') + '-' + String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0');
    downloadFile('德州之王-牌局记录-' + stamp + '.json', JSON.stringify(state.history, null, 2));
    toast('已导出 JSON 文件');
  }

  function importHistoryFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('文件太大，无法导入', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const data = JSON.parse(String(reader.result));
        const list = Array.isArray(data) ? data : (data && Array.isArray(data.records) ? data.records : []);
        const seen = new Set(state.history.map(function (r) { return r.id; }));
        const incoming = [];
        list.forEach(function (item, idx) {
          if (!item || typeof item !== 'object') return;
          const r = item.result;
          if (!r || !r.context || !r.action) return;
          const id = String(item.id || r.id || ('imported-' + Date.now() + '-' + idx));
          if (seen.has(id)) return;
          seen.add(id);
          incoming.push({
            id: id,
            createdAt: item.createdAt || r.createdAt || Date.now(),
            savedAt: item.savedAt || Date.now(),
            result: r
          });
        });
        if (!incoming.length) {
          toast('没有找到可导入的记录', true);
          return;
        }
        state.history = incoming.concat(state.history).sort(function (a, b) {
          return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
        }).slice(0, MAX_HISTORY);
        const persisted = saveHistory();
        renderHistory();
        toast('已导入 ' + incoming.length + ' 条记录' + (persisted ? '' : '（本地存储不可用）'), !persisted);
      } catch (err) {
        toast('导入失败：JSON 格式不正确', true);
      }
    };
    reader.onerror = function () {
      toast('读取文件失败', true);
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ------------------------------------------------------------------ *
   * 结果渲染
   * ------------------------------------------------------------------ */

  function resultEmptyHTML() {
    return '<div class="result-empty">' +
      '<div class="big-suit" aria-hidden="true">♠</div>' +
      '<h3>准备开始分析</h3>' +
      '<p>在左侧选好手牌和公共牌，填入底池与下注，选择一个对手范围，然后点击“开始分析”。<br>第一次使用可以先点“示例牌局”。</p>' +
      '</div>';
  }

  function resultLoadingHTML() {
    return '<div class="result-loading">' +
      '<div class="spinner" aria-hidden="true"></div>' +
      '<h3>正在计算权益…</h3>' +
      '<p id="simProgressText">正在模拟…</p>' +
      '<div class="progress"><i id="simProgressBar"></i></div>' +
      '<p>蒙特卡洛模拟会逐步给出结果，通常不到一秒。</p>' +
      '</div>';
  }

  function updateProgress(done, total) {
    const bar = $('simProgressBar');
    const text = $('simProgressText');
    if (bar) {
      const p = total > 0 ? Math.min(100, (Number(done) / Number(total)) * 100) : 0;
      bar.style.width = p.toFixed(1) + '%';
    }
    if (text) {
      text.textContent = '正在模拟：' + Number(done).toLocaleString('zh-CN') + ' / ' +
        Number(total).toLocaleString('zh-CN') + ' 手牌';
    }
  }

  function resultHTML(result, stale) {
    const ctx = result.context || {};
    const action = result.action || {};
    const equity = result.equity || {};
    const pot = result.pot || {};
    const chart = result.chart || null;
    const rangeInfo = result.rangeInfo || {};
    const hero = Array.isArray(ctx.hero) ? ctx.hero : [];
    const board = Array.isArray(ctx.board) ? ctx.board : [];
    const tone = TONES.indexOf(action.tone) >= 0 ? action.tone : 'unknown';
    const equityValue = Number.isFinite(Number(equity.value)) ? Number(equity.value) : 0;
    const clampedEquity = Math.max(0, Math.min(1, equityValue));
    const equityPercent = (clampedEquity * 100).toFixed(1);
    const facing = !!(pot.facingBet && Number(pot.effectiveBet) > 0);
    const requiredValue = result.requiredEquity != null ? result.requiredEquity : pot.requiredEquity;
    const requiredText = facing ? A.pct(Number(requiredValue)) : '—';
    const ev = result.evCall;
    const evText = ev == null ? '—' : (Number(ev) > 0 ? '+' : '') + Number(ev).toFixed(2) + ' BB';
    const evClass = ev == null ? '' : (Number(ev) > 0 ? ' pos' : (Number(ev) < 0 ? ' neg' : ''));
    const spr = Number(pot.spr);
    const sprText = Number.isFinite(spr) ? A.fmtNum(spr) : '—';
    const reasons = Array.isArray(result.reasons) ? result.reasons : [];
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    const metaParts = [];
    if (result.streetLabel) metaParts.push(result.streetLabel);
    if (ctx.tableSize === 6 || ctx.tableSize === 9) metaParts.push(C.getTableSizeLabel(ctx.tableSize));
    if (ctx.position) metaParts.push('位置 ' + C.getPositionLabel(ctx.position));
    if (ctx.opponents) metaParts.push(ctx.opponents === 1 ? '单挑' : ctx.opponents + ' 个对手');
    const meta = metaParts.map(esc).join(' · ');

    const heroCards = hero.length ? hero.map(handCardHTML).join('') : '<span class="muted">—</span>';
    const boardCards = board.length ? board.map(handCardHTML).join('') : '<span class="muted">翻前</span>';

    const win = Number(equity.win);
    const tie = Number(equity.tie);
    const lose = Number(equity.lose);
    const captionParts = [];
    if (Number.isFinite(win)) captionParts.push('胜 ' + A.pct(win));
    if (Number.isFinite(tie)) captionParts.push('平 ' + A.pct(tie));
    if (Number.isFinite(lose)) captionParts.push('负 ' + A.pct(lose));
    const caption = captionParts.join(' · ');

    let drawHTML = '';
    if (result.street === 'flop' || result.street === 'turn') {
      const draws = result.draws || {};
      const chips = [];
      if (draws.flushDraw) chips.push('<span class="chip draw">同花听牌</span>');
      if (draws.straightType === 'oesd') {
        chips.push('<span class="chip draw">两头顺听牌（8 张补牌）</span>');
      } else if (draws.straightType === 'double-gutter') {
        chips.push('<span class="chip draw">双卡顺听牌（' + Number(draws.straightOuts) + ' 张补牌）</span>');
      } else if (draws.straightType === 'gutshot') {
        chips.push('<span class="chip draw">卡顺听牌（' + Number(draws.straightOuts) + ' 张补牌）</span>');
      }
      if (chips.length) drawHTML = '<div class="chips">' + chips.join('') + '</div>';
    }

    const reasonsHTML = reasons.length
      ? '<div class="reasons"><h3>为什么这样建议</h3><ul>' +
        reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      : '';
    const warningsHTML = warnings.length
      ? '<div class="warnings">' + warnings.map(function (x) {
        return '<div class="warning">' + esc(x) + '</div>';
      }).join('') + '</div>'
      : '';

    let chartHTML = '';
    if (chart) {
      const chartRaiseLabel = esc(chart.raiseLabel || '加注');
      let heroPart = '';
      if (chart.heroAction === 'raise') heroPart = ' · 你的手牌属于 ' + (chart.raiseLabel || '加注') + ' 范围';
      else if (chart.heroAction === 'call') heroPart = ' · 你的手牌属于跟注范围';
      else if (chart.heroAction === 'fold') heroPart = ' · 你的手牌不在加注/跟注范围内';
      const callPart = Number(chart.callPercent) > 0 ? ' · 跟注 ' + pctOfPercent(chart.callPercent) : '';
      chartHTML = '<div class="chart-callout">' +
        '<div class="cc-main">' +
          '<div class="cc-title"><b>起手牌表</b> · ' + esc(chart.title || '') + '</div>' +
          '<div class="cc-sub">' + chartRaiseLabel + ' ' + pctOfPercent(chart.raisePercent) +
            callPart + esc(heroPart) + '</div>' +
        '</div>' +
        '<button type="button" class="btn ghost small" data-action="view-chart"' +
          (stale ? ' disabled' : '') + '>查看完整范围</button>' +
      '</div>';
    }

    const validCombos = Number(equity.validCombos);
    const totalCombos = Number(rangeInfo.count);
    let details = '<div>对手范围：' + esc(rangeInfo.label || '—') + '。</div>';
    if (validCombos > 0) {
      details += '<div>已知牌剔除后参与模拟的组合：' +
        validCombos.toLocaleString('zh-CN') +
        (totalCombos > 0 ? ' / ' + totalCombos.toLocaleString('zh-CN') : '') + '。</div>';
    }
    const iterationsCount = Number(equity.iterations) || 0;
    if (iterationsCount > 0) {
      details += '<div>模拟 ' + iterationsCount.toLocaleString('zh-CN') +
        ' 次 · 标准误差约 ±' + (Number(equity.standardError || 0) * 100).toFixed(2) + '%。</div>';
    }
    if (rangeInfo.text) {
      details += '<details class="range-details"><summary>查看范围文本</summary><code>' +
        esc(rangeInfo.text) + '</code></details>';
    }
    details += '<div>建议为基于权益与规则的启发式参考，不是 GTO 精确解。</div>';

    const staleHTML = stale
      ? '<div class="stale-banner">输入已修改，以下结果基于旧设置。重新分析后才能保存、复制或查看完整范围。</div>'
      : '';
    const actionSizing = action.sizing
      ? '<div class="sizing-box"><b>尺度参考</b> · ' + esc(action.sizing) + '</div>'
      : '';
    const saveText = result.saved ? '已保存' : '保存到记录';

    return staleHTML +
      '<div class="result-top">' +
        '<div class="action-badge ' + tone + '">' + esc(action.label || '—') + '</div>' +
        '<div class="result-sub">' +
          '<span class="eyebrow">' + meta + '</span>' +
          (rangeInfo.label ? '<span class="meta">对手范围：' + esc(rangeInfo.label) + '</span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="result-hand">' +
        '<span class="result-hand-label">手牌</span>' + heroCards +
        '<span class="hand-sep">｜</span>' +
        '<span class="result-hand-label">公共牌</span>' + boardCards +
      '</div>' +
      '<div class="equity-block">' +
        '<div class="equity-value">' + equityPercent + '<span>%</span></div>' +
        '<div class="equity-side">' +
          '<div class="equity-label">当前权益（胜率 / 平局分摊后）</div>' +
          '<div class="equity-bar"><i style="width:' + (clampedEquity * 100).toFixed(1) + '%"></i></div>' +
          (caption ? '<div class="equity-caption">' + caption + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="metrics-grid">' +
        '<div class="metric"><span class="m-label">底池赔率所需权益</span><span class="m-value">' + requiredText + '</span></div>' +
        '<div class="metric"><span class="m-label">跟注 EV</span><span class="m-value' + evClass + '">' + evText + '</span></div>' +
        '<div class="metric"><span class="m-label">当前牌型</span><span class="m-value">' + esc(result.handName || '—') + '</span></div>' +
        '<div class="metric"><span class="m-label">SPR（筹码底池比）</span><span class="m-value">' + sprText + '</span></div>' +
      '</div>' +
      actionSizing +
      drawHTML +
      reasonsHTML +
      warningsHTML +
      chartHTML +
      '<div class="result-actions">' +
        '<button type="button" class="btn ghost small" data-action="copy"' + (stale ? ' disabled' : '') + '>复制结论</button>' +
        '<button type="button" class="btn ghost small" data-action="save-result"' +
          (stale || result.saved ? ' disabled' : '') + '>' + esc(saveText) + '</button>' +
      '</div>' +
      '<div class="result-details">' + details + '</div>';
  }

  function renderResultPanel() {
    const panel = $('resultPanel');
    if (!panel) return;
    if (state.running) {
      panel.innerHTML = resultLoadingHTML();
      updateProgress(state.progress.done, state.progress.total);
      return;
    }
    if (!state.result) {
      panel.innerHTML = resultEmptyHTML();
      return;
    }
    try {
      panel.innerHTML = resultHTML(state.result, state.resultStale);
    } catch (err) {
      console.error(err);
      panel.innerHTML = '<div class="result-empty"><h3>结果无法显示</h3><p>这条记录的数据可能不完整，请重新分析或载入其他记录。</p></div>';
    }
  }

  function syncAnalyzeButton() {
    const btn = $('btnAnalyze');
    if (!btn) return;
    btn.disabled = state.running;
    btn.textContent = state.running ? '分析中…' : '开始分析';
  }

  function revealResultOnNarrowScreen() {
    if (state.activeTab !== 'analyze') return;
    if (!window.matchMedia || !window.matchMedia('(max-width: 980px)').matches) return;
    const panel = $('resultPanel');
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.2) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function showFormError(message) {
    const el = $('formError');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function hideFormError() {
    const el = $('formError');
    if (!el) return;
    el.textContent = '';
    el.classList.add('hidden');
  }

  /* ------------------------------------------------------------------ *
   * 分析
   * ------------------------------------------------------------------ */

  function cancelBootAutoRun() {
    if (state.bootTimer !== null) {
      clearTimeout(state.bootTimer);
      state.bootTimer = null;
    }
  }

  function cancelSimulation() {
    state.simToken++;
    state.running = false;
    state.simulation = null;
  }

  function afterCardChange() {
    renderCards();
    updateFieldVisibility();
    afterInputChange();
  }

  function afterInputChange() {
    cancelBootAutoRun();
    hideFormError();
    const hadResult = !!state.result;
    const wasRunning = state.running;
    cancelSimulation();
    if (hadResult) state.resultStale = true;
    saveFormState();
    if (hadResult || wasRunning) {
      syncAnalyzeButton();
      renderResultPanel();
    }
  }

  function buildContext() {
    const hero = state.hero;
    if (hero[0] == null || hero[1] == null) throw new Error('请先选择两张手牌。');
    const info = getBoardInfo();
    if (info.street === 'incomplete') {
      throw new Error('公共牌不完整：翻牌需要 3 张，转牌和河牌按顺序选择。');
    }
    const board = info.cards;
    const allCards = hero.concat(board);
    if (new Set(allCards).size !== allCards.length) throw new Error('手牌与公共牌中有重复的牌。');
    if (!(state.opponents >= 1 && state.opponents <= 8)) throw new Error('对手数量需要在 1 到 8 之间。');

    const potBefore = Number(state.potBefore);
    if (!Number.isFinite(potBefore) || potBefore <= 0) {
      throw new Error('底池必须大于 0（翻前至少包含盲注）。');
    }
    const bet = Number(state.bet);
    if (!Number.isFinite(bet) || bet < 0) {
      throw new Error('“对手下注 / 需跟注”必须是一个大于等于 0 的数。');
    }
    const stack = Number(state.stack);
    if (!Number.isFinite(stack) || stack <= 0) throw new Error('有效筹码必须大于 0。');

    let scenario = state.scenario;
    let raiserPosition = null;
    if (info.street === 'preflop') {
      if (!C.SCENARIOS.some(function (s) { return s.id === scenario; })) {
        throw new Error('请选择一个翻前情况。');
      }
      if (scenario === 'vsOpen' || scenario === 'vs3bet') {
        const options = C.getRaiserOptions({
          tableSize: state.tableSize,
          position: state.position,
          scenario: scenario
        });
        if (!options.length) {
          throw new Error(scenario === 'vsOpen'
            ? '按行动顺序，你现在的位置无法面对前面的开池；请改选“开池”或换一个位置。'
            : '按行动顺序，你现在的位置后面没有玩家，无法面对 3bet；请换一个位置。');
        }
        if (options.indexOf(state.raiserPosition) < 0) throw new Error('请选择对手位置。');
        raiserPosition = state.raiserPosition;
      }
      if (scenario === 'vsShove' && !(bet > 0)) {
        throw new Error('“面对全下”时，请把对手的全下额填到“对手下注 / 需跟注”。');
      }
    } else {
      raiserPosition = null;
    }

    let rangeInfo;
    let parsed;
    if (state.rangePreset === 'custom') {
      if (!state.customRange.trim()) throw new Error('自定义对手范围不能为空。');
      try {
        rangeInfo = C.makeCustomRangeInfo(state.customRange);
        parsed = rangeInfo.parsed;
      } catch (err) {
        throw new Error('对手范围无法解析：' + err.message);
      }
    } else {
      rangeInfo = C.getOpponentRange(state.rangePreset);
      if (!rangeInfo) throw new Error('请选择有效的对手范围。');
      parsed = rangeInfo.parsed;
    }
    if (!parsed || !parsed.combos.length) throw new Error('对手范围为空。');

    return {
      hero: hero.slice(),
      board: board.slice(),
      opponents: state.opponents,
      tableSize: state.tableSize,
      position: state.position,
      scenario: scenario,
      raiserPosition: raiserPosition,
      potBefore: potBefore,
      bet: bet,
      stack: stack,
      rangePreset: state.rangePreset,
      customRange: state.customRange,
      rangeText: rangeInfo.text,
      rangeLabel: rangeInfo.labelWithPercent,
      rangePercent: rangeInfo.percent,
      rangeCount: rangeInfo.combos,
      rangeIsAny: !!parsed.isAll,
      range: parsed,
      iterations: Number(state.iterations)
    };
  }

  function runAnalysis(options) {
    options = options || {};
    cancelBootAutoRun();
    const wasRunning = state.running;
    if (wasRunning) cancelSimulation();

    let ctx;
    try {
      ctx = buildContext();
    } catch (err) {
      if (!options.silent) showFormError(err.message || '输入不完整。');
      else hideFormError();
      syncAnalyzeButton();
      if (wasRunning) renderResultPanel();
      return;
    }
    hideFormError();
    cancelSimulation();
    const token = ++state.simToken;
    state.running = true;
    state.simulation = null;
    state.progress = { done: 0, total: ctx.iterations };
    syncAnalyzeButton();
    renderResultPanel();
    if (options.reveal) revealResultOnNarrowScreen();

    let sim;
    try {
      sim = E.createEquitySimulation({
        hero: ctx.hero,
        board: ctx.board,
        opponents: ctx.opponents,
        range: ctx.range,
        iterations: ctx.iterations,
        seed: (Math.random() * 0x100000000) >>> 0
      });
    } catch (err) {
      state.running = false;
      state.simulation = null;
      syncAnalyzeButton();
      renderResultPanel();
      showFormError(err.message || '无法开始模拟。');
      return;
    }
    state.simulation = sim;
    const chunk = ctx.opponents <= 2 ? 4000 : 2000;

    function tick() {
      if (token !== state.simToken) return;
      try {
        sim.step(chunk);
        state.progress.done = sim.done;
        updateProgress(sim.done, sim.iterations);
        if (sim.done < sim.iterations) {
          setTimeout(tick, 0);
          return;
        }
        if (token !== state.simToken) return;
        const equityResult = sim.result();
        const result = A.analyzeHand(ctx, equityResult);
        state.running = false;
        state.simulation = null;
        state.result = result;
        state.resultStale = false;
        state.progress.done = sim.iterations;
        syncAnalyzeButton();
        renderResultPanel();
        if (options.reveal) revealResultOnNarrowScreen();
        saveFormState();
      } catch (err) {
        if (token !== state.simToken) return;
        state.running = false;
        state.simulation = null;
        syncAnalyzeButton();
        renderResultPanel();
        showFormError(err && err.message ? err.message : '分析失败，请调整输入后重试。');
      }
    }
    setTimeout(tick, options.delay == null ? 30 : options.delay);
  }

  function loadDemoAndRun() {
    cancelBootAutoRun();
    cancelSimulation();
    hideFormError();
    applyDemoToState();
    ensureMainSelections();
    ensureChartSelections();
    state.result = null;
    state.resultStale = false;
    state.running = false;
    state.simulation = null;
    renderMainControls();
    populateChartControls();
    syncAnalyzeButton();
    saveFormState();
    switchTab('analyze');
    runAnalysis({ delay: 20, reveal: true });
  }

  /* ------------------------------------------------------------------ *
   * 复制建议
   * ------------------------------------------------------------------ */

  function resultSummaryText() {
    const r = state.result;
    if (!r) return '';
    const ctx = r.context || {};
    const lines = [];
    lines.push('【德州之王 · 策略建议】');
    const hero = Array.isArray(ctx.hero) ? ctx.hero.map(cardPretty).join(' ') : '';
    const board = Array.isArray(ctx.board) && ctx.board.length ? ctx.board.map(cardPretty).join(' ') : '翻前';
    lines.push('手牌：' + hero + ' ｜ 公共牌：' + board);
    const meta = [];
    if (r.streetLabel) meta.push(r.streetLabel);
    meta.push(C.getTableSizeLabel(ctx.tableSize));
    meta.push('位置 ' + C.getPositionLabel(ctx.position));
    meta.push(ctx.opponents === 1 ? '单挑' : (ctx.opponents || 1) + ' 个对手');
    lines.push('局面：' + meta.join(' · '));
    const pot = r.pot || {};
    lines.push('底池 ' + A.fmtNum(Number(pot.potBefore)) + ' ｜ 需跟注 ' + A.fmtNum(Number(pot.bet)) +
      ' ｜ 有效筹码 ' + A.fmtNum(Number(pot.stack)));
    if (r.rangeInfo && r.rangeInfo.label) lines.push('对手范围：' + r.rangeInfo.label);
    if (r.equity) {
      lines.push('权益：' + A.pct(Number(r.equity.value)) + '（胜 ' + A.pct(Number(r.equity.win)) +
        ' / 平 ' + A.pct(Number(r.equity.tie)) + ' / 负 ' + A.pct(Number(r.equity.lose)) + '）');
    }
    if (r.pot && r.pot.facingBet && Number(r.pot.effectiveBet) > 0) {
      lines.push('底池赔率：需要 ' + A.pct(Number(r.requiredEquity)) + ' 权益 ｜ 跟注 EV：' +
        (Number(r.evCall) > 0 ? '+' : '') + A.fmtNum(Number(r.evCall)) + ' BB');
    }
    if (r.handName) lines.push('当前牌型：' + r.handName);
    if (r.action) {
      lines.push('建议：' + (r.action.label || '—') + (r.action.sizing ? '（' + r.action.sizing + '）' : ''));
    }
    if (r.chart) {
      lines.push('起手牌表：' + r.chart.title + '（' + r.chart.raiseLabel + ' ' +
        pctOfPercent(r.chart.raisePercent) +
        (Number(r.chart.callPercent) > 0 ? ' / 跟注 ' + pctOfPercent(r.chart.callPercent) : '') + '）');
    }
    if (Array.isArray(r.reasons) && r.reasons.length) {
      lines.push('理由：');
      r.reasons.forEach(function (x) { lines.push('· ' + x); });
    }
    if (Array.isArray(r.warnings) && r.warnings.length) {
      lines.push('提醒：');
      r.warnings.forEach(function (x) { lines.push('· ' + x); });
    }
    lines.push('（本地工具，基于权益与规则启发式，仅供参考；不是 GTO 精确解。）');
    return lines.join('\n');
  }

  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function copyResultSummary() {
    if (!state.result || state.resultStale) {
      toast('请先重新分析', true);
      return;
    }
    const text = resultSummaryText();
    copyText(text).then(function (ok) {
      toast(ok ? '结论已复制' : '复制失败，请手动选择文本复制', !ok);
    });
  }

  function viewResultChart() {
    if (!state.result || state.resultStale) return;
    const chart = state.result.chart;
    if (!chart) return;
    state.chartState = {
      tableSize: chart.tableSize,
      position: chart.position,
      scenario: chart.scenario,
      raiserPosition: chart.raiserPosition || null
    };
    ensureChartSelections();
    switchTab('charts');
  }

  /* ------------------------------------------------------------------ *
   * 导航
   * ------------------------------------------------------------------ */

  function switchTab(tabId) {
    if (['analyze', 'charts', 'history', 'guide'].indexOf(tabId) < 0) return;
    state.activeTab = tabId;
    $$('.tab').forEach(function (tab) {
      const active = tab.getAttribute('data-tab') === tabId;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $$('.view').forEach(function (view) {
      view.classList.toggle('active', view.id === 'view-' + tabId);
    });
    if (tabId === 'charts') {
      populateChartControls();
      renderChart();
    } else if (tabId === 'history') {
      renderHistory();
    } else if (tabId === 'analyze') {
      renderResultPanel();
    }
  }

  /* ------------------------------------------------------------------ *
   * 初始自动分析
   * ------------------------------------------------------------------ */

  function scheduleInitialRun() {
    let valid = false;
    try {
      buildContext();
      valid = true;
    } catch (err) {
      valid = false;
    }
    if (!valid) return;
    state.bootTimer = setTimeout(function () {
      state.bootTimer = null;
      if (state.running || state.result) return;
      try {
        buildContext();
      } catch (err) {
        return;
      }
      runAnalysis({ silent: true, delay: 0 });
    }, 420);
  }

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */

  function bindEvents() {
    $$('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        switchTab(tab.getAttribute('data-tab'));
      });
    });

    $('setupCard').addEventListener('click', function (e) {
      const clearBtn = e.target.closest('.clear-btn');
      if (clearBtn) {
        e.preventDefault();
        clearSlot(clearBtn.getAttribute('data-clear'), Number(clearBtn.getAttribute('data-index')));
        return;
      }
      const slot = e.target.closest('.card-slot');
      if (!slot || slot.disabled) return;
      openPicker(slot.getAttribute('data-slot'), Number(slot.getAttribute('data-index')));
    });

    $('btnClearBoard').addEventListener('click', clearAllCards);
    $('btnAnalyze').addEventListener('click', function () { runAnalysis({ reveal: true }); });
    $('btnDemo').addEventListener('click', loadDemoAndRun);

    $('opponents').addEventListener('change', function (e) {
      state.opponents = Number(e.target.value);
      afterInputChange();
    });
    $('tableSize').addEventListener('change', function (e) {
      state.tableSize = Number(e.target.value);
      ensureMainSelections();
      renderMainControls();
      afterInputChange();
    });
    $('position').addEventListener('change', function (e) {
      state.position = e.target.value;
      ensureMainSelections();
      renderMainControls();
      afterInputChange();
    });
    $('scenario').addEventListener('change', function (e) {
      state.scenario = e.target.value;
      ensureMainSelections();
      renderMainControls();
      afterInputChange();
    });
    $('raiserPosition').addEventListener('change', function (e) {
      state.raiserPosition = e.target.value || null;
      afterInputChange();
    });
    ['potBefore', 'bet', 'stack'].forEach(function (id) {
      $(id).addEventListener('input', function (e) {
        state[id] = e.target.value;
        afterInputChange();
      });
    });
    $('rangePreset').addEventListener('change', function (e) {
      const previous = state.rangePreset;
      state.rangePreset = e.target.value;
      if (state.rangePreset === 'custom' && !state.customRange.trim()) {
        const prev = C.getOpponentRange(previous);
        if (prev) {
          state.customRange = prev.text;
          $('customRange').value = state.customRange;
        }
      }
      updateRangeMeta();
      afterInputChange();
    });
    $('customRange').addEventListener('input', function (e) {
      state.customRange = e.target.value;
      updateRangeMeta();
      afterInputChange();
    });
    $('iterations').addEventListener('change', function (e) {
      state.iterations = Number(e.target.value);
      afterInputChange();
    });

    $('resultPanel').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      const action = btn.getAttribute('data-action');
      if (action === 'copy') copyResultSummary();
      else if (action === 'save-result') saveCurrentResult();
      else if (action === 'view-chart') viewResultChart();
    });

    ['chartTableSize', 'chartPosition', 'chartScenario', 'chartRaiserPosition'].forEach(function (id) {
      $(id).addEventListener('change', function (e) {
        const cs = state.chartState;
        if (id === 'chartTableSize') cs.tableSize = Number(e.target.value);
        else if (id === 'chartPosition') cs.position = e.target.value;
        else if (id === 'chartScenario') cs.scenario = e.target.value;
        else cs.raiserPosition = e.target.value || null;
        ensureChartSelections();
        renderChart();
        saveFormState();
      });
    });

    $('rangeGridWrap').addEventListener('click', function (e) {
      const cell = e.target.closest('.range-cell');
      if (!cell) return;
      const chart = state.currentChart;
      if (!chart || !chart.valid) return;
      $$('.range-cell.selected', $('rangeGridWrap')).forEach(function (el) {
        el.classList.remove('selected');
      });
      cell.classList.add('selected');
      const key = cell.getAttribute('data-hand');
      const action = cell.getAttribute('data-action');
      let text;
      if (action === 'raise') {
        text = key + ' 属于 ' + chart.raiseLabel + ' 范围（' + chart.raisePercent.toFixed(1) + '%）';
      } else if (action === 'call') {
        text = key + ' 属于跟注范围（' + chart.callPercent.toFixed(1) + '%）';
      } else {
        text = key + ' 不在加注或跟注范围内（默认弃牌）';
      }
      if (state.currentHeroKey === key) text += ' · 这是你的当前手牌';
      $('chartCellInfo').textContent = text + '。';
    });

    $('historyList').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-history-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-history-action');
      const id = btn.getAttribute('data-id');
      if (action === 'load') loadHistoryRecord(id);
      else if (action === 'delete') deleteHistoryRecord(id);
    });
    $('btnClearHistory').addEventListener('click', clearHistory);
    $('btnExportHistory').addEventListener('click', exportHistory);
    $('btnImportHistory').addEventListener('click', function () {
      $('historyImport').click();
    });
    $('historyImport').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      importHistoryFile(file);
    });

    $('pickerGrid').addEventListener('click', function (e) {
      const btn = e.target.closest('.picker-card');
      if (!btn || btn.disabled) return;
      setTargetCard(Number(btn.getAttribute('data-card')));
    });
    $('pickerClose').addEventListener('click', closePicker);
    $('pickerClear').addEventListener('click', clearPickerTarget);
    $('cardPicker').addEventListener('click', function (e) {
      if (e.target === $('cardPicker')) closePicker();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('cardPicker').classList.contains('hidden')) {
        closePicker();
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */

  function init() {
    loadHistory();
    if (!loadSavedForm()) applyDemoToState();
    ensureMainSelections();
    ensureChartSelections();
    buildPickerGrid();
    renderMainControls();
    populateChartControls();
    renderHistory();
    renderResultPanel();
    bindEvents();
    switchTab('analyze');
    scheduleInitialRun();
  }

  init();
})();
