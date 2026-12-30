/*!
 * 德州之王 · 计算引擎
 * 纯计算、无依赖，可在浏览器 <script> 与 Node.js 中运行。
 * 提供：牌型评估、起手牌范围解析、蒙特卡洛胜率、底池赔率、听牌识别。
 */
(function (root) {
  'use strict';

  const RANK_CHARS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const SUIT_CHARS = ['s', 'h', 'd', 'c'];
  const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const RANK_INDEX = Object.create(null);
  for (let i = 0; i < RANK_CHARS.length; i++) RANK_INDEX[RANK_CHARS[i]] = i;

  const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

  /* ------------------------------------------------------------------ *
   * 牌面与编码
   * card id = rankIndex * 4 + suitIndex；rankIndex: 2..A => 0..12
   * suitIndex: s=0, h=1, d=2, c=3
   * ------------------------------------------------------------------ */

  function parseCard(input) {
    if (typeof input === 'number') {
      if (Number.isInteger(input) && input >= 0 && input < 52) return input;
      throw new Error('无效的牌编号：' + input);
    }
    const raw = String(input == null ? '' : input).trim();
    if (!raw) throw new Error('空牌');
    let suitPart = raw.slice(-1);
    let rankPart = raw.slice(0, -1);
    const suitMap = {
      '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c',
      S: 's', H: 'h', D: 'd', C: 'c'
    };
    suitPart = suitMap[suitPart] || suitPart.toLowerCase();
    if (rankPart === '10') rankPart = 'T';
    rankPart = rankPart.toUpperCase();
    const rankIdx = RANK_INDEX[rankPart];
    const suitIdx = SUIT_CHARS.indexOf(suitPart);
    if (rankIdx === undefined || suitIdx < 0) throw new Error('无法识别牌面："' + raw + '"');
    return rankIdx * 4 + suitIdx;
  }

  function cardRankIndex(card) { return card >> 2; }
  function cardRank(card) { return (card >> 2) + 2; }
  function cardSuit(card) { return card & 3; }
  function cardToString(card) { return RANK_CHARS[card >> 2] + SUIT_CHARS[card & 3]; }
  function cardLabel(card) { return RANK_CHARS[card >> 2] + SUIT_SYMBOLS[SUIT_CHARS[card & 3]]; }
  function rankChar(value) { return RANK_CHARS[value - 2]; }

  function handKey(c1, c2) {
    if (typeof c1 !== 'number') c1 = parseCard(c1);
    if (typeof c2 !== 'number') c2 = parseCard(c2);
    let hi = c1 >> 2;
    let lo = c2 >> 2;
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    if (hi === lo) return RANK_CHARS[hi] + RANK_CHARS[lo];
    return RANK_CHARS[hi] + RANK_CHARS[lo] + ((c1 & 3) === (c2 & 3) ? 's' : 'o');
  }

  /* ------------------------------------------------------------------ *
   * 牌型评估
   * 分数：category * 16^5 + 5 个 4-bit 踢脚，分数越大牌越好。
   * evaluate 使用模块级暂存数组，不能重入（本项目内不会重入）。
   * ------------------------------------------------------------------ */

  const _rankCounts = new Uint8Array(15);
  const _suitMasks = new Uint32Array(4);
  const _suitCounts = new Uint8Array(4);
  const _top = new Uint8Array(5);

  function straightHigh(mask) {
    for (let high = 14; high >= 6; high--) {
      const need = (1 << high) | (1 << (high - 1)) | (1 << (high - 2)) |
        (1 << (high - 3)) | (1 << (high - 4));
      if ((mask & need) === need) return high;
    }
    const wheel = (1 << 14) | (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2);
    return (mask & wheel) === wheel ? 5 : 0;
  }

  function fillTop(mask, count) {
    let filled = 0;
    for (let r = 14; r >= 2 && filled < count; r--) {
      if (mask & (1 << r)) _top[filled++] = r;
    }
    return filled;
  }

  function pack(category, r1, r2, r3, r4, r5) {
    return (category << 20) | ((r1 || 0) << 16) | ((r2 || 0) << 12) |
      ((r3 || 0) << 8) | ((r4 || 0) << 4) | (r5 || 0);
  }

  function evaluate(cards) {
    if (!cards || cards.length < 5) throw new Error('评估牌型至少需要 5 张牌');

    _rankCounts.fill(0);
    _suitCounts.fill(0);
    _suitMasks[0] = 0;
    _suitMasks[1] = 0;
    _suitMasks[2] = 0;
    _suitMasks[3] = 0;

    let rankMask = 0;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const rank = (card >> 2) + 2;
      const suit = card & 3;
      _rankCounts[rank]++;
      _suitCounts[suit]++;
      const bit = 1 << rank;
      rankMask |= bit;
      _suitMasks[suit] |= bit;
    }

    let flushSuit = -1;
    for (let s = 0; s < 4; s++) {
      if (_suitCounts[s] >= 5) { flushSuit = s; break; }
    }

    if (flushSuit >= 0) {
      const sf = straightHigh(_suitMasks[flushSuit]);
      if (sf) return pack(8, sf);
    }

    let quad = 0;
    const trips = [];
    const pairs = [];
    for (let r = 14; r >= 2; r--) {
      const n = _rankCounts[r];
      if (n === 4) quad = r;
      else if (n === 3) trips.push(r);
      else if (n === 2) pairs.push(r);
    }

    if (quad) {
      fillTop(rankMask & ~(1 << quad), 1);
      return pack(7, quad, _top[0]);
    }

    if (trips.length) {
      const pairRank = pairs.length ? pairs[0] : (trips.length > 1 ? trips[1] : 0);
      if (pairRank) return pack(6, trips[0], pairRank);
    }

    if (flushSuit >= 0) {
      fillTop(_suitMasks[flushSuit], 5);
      return pack(5, _top[0], _top[1], _top[2], _top[3], _top[4]);
    }

    const straight = straightHigh(rankMask);
    if (straight) return pack(4, straight);

    if (trips.length) {
      fillTop(rankMask & ~(1 << trips[0]), 2);
      return pack(3, trips[0], _top[0], _top[1]);
    }

    if (pairs.length >= 2) {
      fillTop(rankMask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1);
      return pack(2, pairs[0], pairs[1], _top[0]);
    }

    if (pairs.length === 1) {
      fillTop(rankMask & ~(1 << pairs[0]), 3);
      return pack(1, pairs[0], _top[0], _top[1], _top[2]);
    }

    fillTop(rankMask, 5);
    return pack(0, _top[0], _top[1], _top[2], _top[3], _top[4]);
  }

  function categoryOf(score) { return score >>> 20; }
  function categoryName(score) { return CATEGORY_NAMES[categoryOf(score)]; }

  function describeScore(score) {
    const category = score >>> 20;
    const r1 = (score >>> 16) & 15;
    const r2 = (score >>> 12) & 15;
    const n = (v) => rankChar(v);
    switch (category) {
      case 8:
        return r1 === 14 ? '皇家同花顺' : '同花顺 ' + n(r1) + ' 高';
      case 7:
        return '四条 ' + n(r1);
      case 6:
        return '葫芦 ' + n(r1) + ' / ' + n(r2);
      case 5:
        return '同花 ' + n(r1) + ' 高';
      case 4:
        return '顺子 ' + n(r1) + ' 高';
      case 3:
        return '三条 ' + n(r1);
      case 2:
        return '两对 ' + n(r1) + ' / ' + n(r2);
      case 1:
        return '一对 ' + n(r1);
      default:
        return n(r1) + ' 高牌';
    }
  }

  /* ------------------------------------------------------------------ *
   * 起手牌范围解析
   * 支持：AA、JJ+、AQs、AKo、AK、ATs+、A5s-、T9s+、22-TT、
   *       A2s-A5s、AhKd、any；多个条目用逗号/空格分隔。
   * ------------------------------------------------------------------ */

  const KEY_COMBO_CACHE = new Map();

  function keyCombos(hi, lo, type) {
    const key = RANK_CHARS[hi] + RANK_CHARS[lo] + (type === 'p' ? '' : type);
    let combos = KEY_COMBO_CACHE.get(key);
    if (combos) return combos;
    combos = [];
    if (type === 'p') {
      for (let s1 = 0; s1 < 4; s1++) {
        for (let s2 = s1 + 1; s2 < 4; s2++) combos.push([hi * 4 + s1, hi * 4 + s2]);
      }
    } else if (type === 's') {
      for (let s = 0; s < 4; s++) combos.push([hi * 4 + s, lo * 4 + s]);
    } else if (type === 'o') {
      for (let s1 = 0; s1 < 4; s1++) {
        for (let s2 = 0; s2 < 4; s2++) {
          if (s1 !== s2) combos.push([hi * 4 + s1, lo * 4 + s2]);
        }
      }
    } else {
      throw new Error('无效的手牌类型：' + type);
    }
    KEY_COMBO_CACHE.set(key, combos);
    return combos;
  }

  const ALL_COMBOS = (() => {
    const out = [];
    for (let a = 0; a < 52; a++) {
      for (let b = a + 1; b < 52; b++) out.push([a, b]);
    }
    return out;
  })();

  const ALL_KEYS = (() => {
    const set = new Set();
    for (let a = 0; a < 52; a++) {
      for (let b = a + 1; b < 52; b++) set.add(handKey(a, b));
    }
    return set;
  })();

  const RANGE_CACHE = new Map();

  function parseRange(input) {
    if (input && typeof input === 'object' && Array.isArray(input.combos)) return input;
    const raw = String(input == null ? '' : input).trim();
    if (RANGE_CACHE.has(raw)) return RANGE_CACHE.get(raw);
    const result = expandRange(raw);
    RANGE_CACHE.set(raw, result);
    return result;
  }

  function expandRange(raw) {
    const normalized = raw.replace(/[\uFF0C\u3001]/g, ',').replace(/\s+/g, ' ').trim();
    if (!normalized) throw new Error('范围为空，请填写例如 "JJ+, AQs+, AKo"');
    const tokens = normalized.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) throw new Error('范围为空，请填写例如 "JJ+, AQs+, AKo"');

    const range = {
      text: normalized,
      keys: new Set(),
      comboMap: new Map(),
      combos: [],
      isAll: false,
      count: 0,
      percent: 0
    };

    function addComboPair(a, b) {
      const loCard = a < b ? a : b;
      const hiCard = a < b ? b : a;
      const code = loCard * 52 + hiCard;
      if (!range.comboMap.has(code)) range.comboMap.set(code, [loCard, hiCard]);
    }

    function addKey(hi, lo, type) {
      if (type === 'b') {
        addKey(hi, lo, 's');
        addKey(hi, lo, 'o');
        return;
      }
      if (type === 'p') {
        if (hi !== lo) throw new Error('内部错误：对子区间无效');
        range.keys.add(RANK_CHARS[hi] + RANK_CHARS[lo]);
        const combos = keyCombos(hi, lo, 'p');
        for (let i = 0; i < combos.length; i++) addComboPair(combos[i][0], combos[i][1]);
        return;
      }
      if (hi <= lo) throw new Error('内部错误：非对子牌面无效');
      range.keys.add(RANK_CHARS[hi] + RANK_CHARS[lo] + type);
      const combos = keyCombos(hi, lo, type);
      for (let i = 0; i < combos.length; i++) addComboPair(combos[i][0], combos[i][1]);
    }

    function parseSpec(text) {
      const mm = text.match(/^([2-9TJQKA])([2-9TJQKA])([so]?)$/i);
      if (!mm) throw new Error('无法解析手牌："' + text + '"');
      let a = RANK_INDEX[mm[1].toUpperCase()];
      let b = RANK_INDEX[mm[2].toUpperCase()];
      const t = mm[3] ? mm[3].toLowerCase() : '';
      if (a === b) {
        if (t) throw new Error('对子不能带 s/o："' + text + '"');
        return { hi: a, lo: a, type: 'p' };
      }
      if (a < b) { const tmp = a; a = b; b = tmp; }
      return { hi: a, lo: b, type: t || 'b' };
    }

    let isAll = false;

    for (let ti = 0; ti < tokens.length; ti++) {
      const token = tokens[ti];
      const lower = token.toLowerCase();
      if (lower === 'any' || lower === 'all' || lower === 'random' || lower === '*' ||
          token === '随机' || token === '任意') {
        isAll = true;
        break;
      }

      // 具体花色组合：AhKd
      let m = token.match(/^([2-9TJQKA])([shdc])([2-9TJQKA])([shdc])$/i);
      if (m) {
        const a = parseCard(m[1] + m[2]);
        const b = parseCard(m[3] + m[4]);
        if (a === b) throw new Error('范围中的具体组合重复使用了同一张牌："' + token + '"');
        range.keys.add(handKey(a, b));
        addComboPair(a, b);
        continue;
      }

      // 区间：A2s-A5s、22-TT、54s-T9s
      if (token.indexOf('-') > 0 && token.lastIndexOf('-') < token.length - 1) {
        m = token.match(/^([2-9TJQKA]{2}[so]?)-([2-9TJQKA]{2}[so]?)$/i);
        if (!m) throw new Error('无法解析范围："' + token + '"');
        const from = parseSpec(m[1]);
        const to = parseSpec(m[2]);
        if (from.type !== to.type) throw new Error('区间两端必须是同一类型："' + token + '"');
        if (from.type === 'p') {
          if (from.hi !== from.lo || to.hi !== to.lo) throw new Error('无法解析对子区间："' + token + '"');
          const loR = Math.min(from.hi, to.hi);
          const hiR = Math.max(from.hi, to.hi);
          for (let r = loR; r <= hiR; r++) addKey(r, r, 'p');
        } else if (from.hi === to.hi) {
          const loR = Math.min(from.lo, to.lo);
          const hiR = Math.max(from.lo, to.lo);
          for (let r = loR; r <= hiR; r++) addKey(from.hi, r, from.type);
        } else if (from.hi - from.lo === 1 && to.hi - to.lo === 1) {
          const loR = Math.min(from.hi, to.hi);
          const hiR = Math.max(from.hi, to.hi);
          for (let r = loR; r <= hiR; r++) addKey(r, r - 1, from.type);
        } else {
          throw new Error('暂不支持这种区间写法："' + token + '"（两端需同高牌，或都是连续牌）');
        }
        continue;
      }

      // 普通手牌 + 可选 +/-：AA、JJ+、AQs、AK、ATs+、T9s+
      m = token.match(/^([2-9TJQKA])([2-9TJQKA])([so]?)([+-]?)$/i);
      if (!m) throw new Error('无法解析范围："' + token + '"');
      let r1 = RANK_INDEX[m[1].toUpperCase()];
      let r2 = RANK_INDEX[m[2].toUpperCase()];
      const typeRaw = m[3] ? m[3].toLowerCase() : '';
      const suffix = m[4] || '';

      if (r1 === r2) {
        if (typeRaw) throw new Error('对子不能带 s/o："' + token + '"');
        if (!suffix) addKey(r1, r1, 'p');
        else if (suffix === '+') {
          for (let r = r1; r <= 12; r++) addKey(r, r, 'p');
        } else {
          for (let r = r1; r >= 0; r--) addKey(r, r, 'p');
        }
        continue;
      }

      let hi = r1;
      let lo = r2;
      if (hi < lo) { const t = hi; hi = lo; lo = t; }
      const type = typeRaw || 'b';
      if (!suffix) {
        addKey(hi, lo, type);
      } else if (hi - lo === 1) {
        if (suffix === '+') {
          for (let h = hi; h <= 12; h++) addKey(h, h - 1, type);
        } else {
          for (let h = hi; h >= 1; h--) addKey(h, h - 1, type);
        }
      } else if (suffix === '+') {
        for (let l = lo; l <= hi - 1; l++) addKey(hi, l, type);
      } else {
        for (let l = lo; l >= 0; l--) addKey(hi, l, type);
      }
    }

    if (isAll) {
      range.isAll = true;
      range.keys = new Set(ALL_KEYS);
      range.combos = ALL_COMBOS.slice();
      range.count = range.combos.length;
      range.percent = 100;
      return range;
    }

    range.combos = Array.from(range.comboMap.values());
    range.count = range.combos.length;
    range.percent = (range.count / 1326) * 100;
    return range;
  }

  /* ------------------------------------------------------------------ *
   * 底池赔率
   * potBefore：对手下注前的底池
   * bet：对手本次下注（也是需要跟注的数额）
   * stack：你现在的有效筹码（包含本次跟注要用的部分）
   * ------------------------------------------------------------------ */

  function calculatePotInfo(potBeforeInput, betInput, stackInput) {
    const potBefore = Math.max(0, Number(potBeforeInput) || 0);
    const bet = Math.max(0, Number(betInput) || 0);
    const stack = Math.max(0, Number(stackInput) || 0);
    const facingBet = bet > 0;
    const effectiveBet = facingBet ? Math.min(bet, stack) : 0;
    const callAmount = effectiveBet;
    const finalPot = potBefore + effectiveBet * 2;
    const currentPot = potBefore + effectiveBet;
    const requiredEquity = effectiveBet > 0 ? effectiveBet / finalPot : 0;
    const stackBehind = stack - callAmount;
    const spr = facingBet
      ? (finalPot > 0 ? stackBehind / finalPot : 0)
      : (potBefore > 0 ? stack / potBefore : 0);
    return {
      potBefore,
      bet,
      stack,
      facingBet,
      effectiveBet,
      callAmount,
      finalPot,
      currentPot,
      requiredEquity,
      stackBehind,
      spr,
      capped: facingBet && bet > stack
    };
  }

  function potOdds(potBefore, bet, stack) {
    return calculatePotInfo(potBefore, bet, stack);
  }

  /* ------------------------------------------------------------------ *
   * 听牌识别（翻牌 / 转牌）
   * ------------------------------------------------------------------ */

  function hasFourConsecutive(mask) {
    for (let high = 14; high >= 5; high--) {
      const need = (1 << high) | (1 << (high - 1)) | (1 << (high - 2)) | (1 << (high - 3));
      if ((mask & need) === need) return true;
    }
    return false;
  }

  function detectDraws(hero, board) {
    const result = {
      flushDraw: false,
      straightType: null,
      straightOuts: 0,
      straightRanks: [],
      score: 0,
      category: 0
    };
    if (!board || (board.length !== 3 && board.length !== 4)) return result;

    const known = hero.concat(board);
    const rankCounts = new Uint8Array(15);
    const suitCounts = new Uint8Array(4);
    let rankMask = 0;
    for (let i = 0; i < known.length; i++) {
      const c = known[i];
      const r = (c >> 2) + 2;
      rankCounts[r]++;
      suitCounts[c & 3]++;
      rankMask |= 1 << r;
    }
    const score = evaluate(known);
    const category = score >>> 20;

    let maxSuit = 0;
    for (let s = 0; s < 4; s++) if (suitCounts[s] > maxSuit) maxSuit = suitCounts[s];
    result.flushDraw = maxSuit === 4;

    if (category < 4) {
      let outs = 0;
      const ranks = [];
      for (let r = 2; r <= 14; r++) {
        if (rankMask & (1 << r)) continue;
        if (straightHigh(rankMask | (1 << r))) {
          const available = 4 - rankCounts[r];
          if (available > 0) {
            ranks.push(r);
            outs += available;
          }
        }
      }
      if (outs > 0) {
        result.straightOuts = outs;
        result.straightRanks = ranks;
        if (ranks.length >= 2) {
          result.straightType = hasFourConsecutive(rankMask) ? 'oesd' : 'double-gutter';
        } else {
          result.straightType = 'gutshot';
        }
      }
    }

    result.score = score;
    result.category = category;
    return result;
  }

  /* ------------------------------------------------------------------ *
   * 蒙特卡洛胜率模拟
   * 每个对手独立从给定范围中均匀抽取；平局按赢家数分摊。
   * ------------------------------------------------------------------ */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createEquitySimulation(options) {
    const opt = options || {};
    const hero = (opt.hero || []).map(parseCard);
    const board = (opt.board || []).map(parseCard);
    if (hero.length !== 2) throw new Error('需要正好两张手牌');
    if (![0, 3, 4, 5].includes(board.length)) throw new Error('公共牌只能是 0、3、4 或 5 张');

    const opponents = Number(opt.opponents);
    if (!Number.isInteger(opponents) || opponents < 1) throw new Error('对手数量至少为 1');
    if (opponents > 8) throw new Error('对手数量最多为 8');

    const iterations = Math.floor(Number(opt.iterations) || 20000);
    if (iterations < 1) throw new Error('模拟次数至少为 1');

    let range = opt.range;
    if (typeof range === 'string') range = parseRange(range);
    let sourceCombos = Array.isArray(range) ? range : (range && range.combos);
    if (!sourceCombos || !sourceCombos.length) throw new Error('对手范围为空');

    const knownSet = new Set(hero.concat(board));
    if (knownSet.size !== hero.length + board.length) throw new Error('手牌与公共牌中有重复的牌');

    const combos = [];
    const seen = new Set();
    for (let i = 0; i < sourceCombos.length; i++) {
      const combo = sourceCombos[i];
      if (!combo || combo.length !== 2) continue;
      let a = combo[0];
      let b = combo[1];
      if (a === b) continue;
      if (a < 0 || a > 51 || b < 0 || b > 51) continue;
      if (knownSet.has(a) || knownSet.has(b)) continue;
      if (a > b) { const t = a; a = b; b = t; }
      const code = a * 52 + b;
      if (seen.has(code)) continue;
      seen.add(code);
      combos.push([a, b]);
    }
    if (!combos.length) throw new Error('对手范围内没有与已知牌相容的手牌');
    if (combos.length < opponents) {
      throw new Error('对手范围太窄：只有 ' + combos.length + ' 种组合，无法分给 ' + opponents + ' 个对手');
    }

    const seed = opt.seed === undefined
      ? ((Math.random() * 0x100000000) >>> 0)
      : (Number(opt.seed) >>> 0);
    const rng = mulberry32(seed);

    let baseLo = 0;
    let baseHi = 0;
    for (const c of knownSet) {
      if (c < 32) baseLo |= 1 << c;
      else baseHi |= 1 << (c - 32);
    }

    const seven = new Int32Array(7);
    for (let i = 0; i < board.length; i++) seven[i] = board[i];
    const scores = new Int32Array(opponents + 1);
    const oppA = new Uint8Array(opponents);
    const oppB = new Uint8Array(opponents);
    const boardCount = board.length;

    let completed = 0;
    let equitySum = 0;
    let equitySqSum = 0;
    let winCount = 0;
    let tieCount = 0;
    let loseCount = 0;
    let failures = 0;
    let failStreak = 0;
    const maxFailStreak = 5000;
    const maxFailures = Math.max(12000, iterations);

    function trial() {
      let lo = baseLo;
      let hi = baseHi;

      // 先为每个对手抽一手范围中的牌：顺序必须是手牌先于公共牌，
      // 否则“剩余范围组合数”会随公共牌变化，导致分布偏差。
      for (let p = 0; p < opponents; p++) {
        let picked = null;
        for (let t = 0; t < 150; t++) {
          const combo = combos[(rng() * combos.length) | 0];
          const a = combo[0];
          const b = combo[1];
          if (a < 32) {
            if (lo & (1 << a)) continue;
          } else if (hi & (1 << (a - 32))) continue;
          if (b < 32) {
            if (lo & (1 << b)) continue;
          } else if (hi & (1 << (b - 32))) continue;
          picked = combo;
          break;
        }
        if (!picked) return false;
        const a = picked[0];
        const b = picked[1];
        if (a < 32) lo |= 1 << a;
        else hi |= 1 << (a - 32);
        if (b < 32) lo |= 1 << b;
        else hi |= 1 << (b - 32);
        oppA[p] = a;
        oppB[p] = b;
      }

      // 再从剩余牌中补齐公共牌
      for (let i = boardCount; i < 5; i++) {
        let card = -1;
        for (let t = 0; t < 80; t++) {
          const cand = (rng() * 52) | 0;
          if (cand < 32) {
            if (!(lo & (1 << cand))) { card = cand; break; }
          } else if (!(hi & (1 << (cand - 32)))) {
            card = cand;
            break;
          }
        }
        if (card < 0) {
          for (let cand = 0; cand < 52; cand++) {
            if (cand < 32) {
              if (!(lo & (1 << cand))) { card = cand; break; }
            } else if (!(hi & (1 << (cand - 32)))) {
              card = cand;
              break;
            }
          }
        }
        if (card < 0) return false;
        if (card < 32) lo |= 1 << card;
        else hi |= 1 << (card - 32);
        seven[i] = card;
      }

      // 评估
      seven[5] = hero[0];
      seven[6] = hero[1];
      scores[0] = evaluate(seven);
      for (let p = 0; p < opponents; p++) {
        seven[5] = oppA[p];
        seven[6] = oppB[p];
        scores[p + 1] = evaluate(seven);
      }

      let best = scores[0];
      for (let i = 1; i <= opponents; i++) {
        if (scores[i] > best) best = scores[i];
      }
      let winners = 0;
      for (let i = 0; i <= opponents; i++) {
        if (scores[i] === best) winners++;
      }
      if (scores[0] === best) {
        const share = 1 / winners;
        equitySum += share;
        equitySqSum += share * share;
        if (winners === 1) winCount++;
        else tieCount++;
      } else {
        loseCount++;
      }
      return true;
    }

    function step(count) {
      const n = Math.max(1, Math.floor(Number(count) || 1));
      const target = Math.min(iterations, completed + n);
      while (completed < target) {
        if (trial()) {
          completed++;
          failStreak = 0;
        } else {
          failures++;
          failStreak++;
          if (failStreak > maxFailStreak || failures > maxFailures) {
            throw new Error('无法为所有对手分配合法手牌：请减少对手数量或放宽对手范围');
          }
        }
      }
      return completed;
    }

    function result() {
      if (completed === 0) throw new Error('还没有完成任何模拟');
      const equity = equitySum / completed;
      const variance = Math.max(0, equitySqSum / completed - equity * equity);
      return {
        iterations: completed,
        equity,
        win: winCount / completed,
        tie: tieCount / completed,
        lose: loseCount / completed,
        standardError: Math.sqrt(variance / completed),
        rangeComboCount: combos.length,
        sourceComboCount: sourceCombos.length
      };
    }

    return {
      iterations,
      get done() { return completed; },
      step,
      run() {
        while (completed < iterations) step(iterations - completed);
        return result();
      },
      result
    };
  }

  /* ------------------------------------------------------------------ *
   * 导出
   * ------------------------------------------------------------------ */

  const Engine = {
    RANK_CHARS,
    SUIT_CHARS,
    SUIT_SYMBOLS,
    CATEGORY_NAMES,
    parseCard,
    cardRankIndex,
    cardRank,
    cardSuit,
    cardToString,
    cardLabel,
    rankChar,
    handKey,
    evaluate,
    categoryOf,
    categoryName,
    describeScore,
    parseRange,
    allHandKeys: () => new Set(ALL_KEYS),
    allCombos: () => ALL_COMBOS.slice(),
    calculatePotInfo,
    potOdds,
    detectDraws,
    mulberry32,
    createEquitySimulation
  };

  root.PokerEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
