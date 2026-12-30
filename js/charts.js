/*!
 * 德州之王 · 翻前参考范围
 * 6/9 人桌、100BB 现金局的常见参考范围（非 GTO 精确解）。
 * 依赖 engine.js。
 */
(function (root) {
  'use strict';

  const E = root.PokerEngine;
  if (!E) throw new Error('charts.js 需要先加载 engine.js');

  const POSITIONS_9 = ['UTG', 'UTG+1', 'MP', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  const POSITIONS_6 = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  const POSTFLOP_ORDER = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'HJ', 'CO', 'BTN'];

  const POSITION_LABELS = {
    UTG: '枪口位 UTG',
    'UTG+1': '枪口+1 UTG+1',
    MP: '中位 MP',
    HJ: '劫位 HJ',
    CO: '关位 CO',
    BTN: '按钮位 BTN',
    SB: '小盲 SB',
    BB: '大盲 BB'
  };

  const TABLE_LABELS = { 6: '6 人桌', 9: '9 人桌' };

  const SCENARIOS = [
    { id: 'rfi', label: '开池（无人入池）' },
    { id: 'vsOpen', label: '面对加注' },
    { id: 'vs3bet', label: '面对 3bet' },
    { id: 'vsShove', label: '面对全下' }
  ];
  const SCENARIO_LABELS = {};
  for (const s of SCENARIOS) SCENARIO_LABELS[s.id] = s.label;

  const GROUP_LABELS = {
    EP: '前位（UTG/UTG+1/MP）',
    MP: '中位（HJ/CO）',
    LP: '后位或盲注（BTN/SB/BB）'
  };

  /* 开池范围：6 人桌的 UTG/HJ 分别对应 9 人桌 MP/HJ 的剩余对手数。 */
  const RFI_9 = {
    UTG: '77+, ATs+, KTs+, QTs+, JTs, T9s, 98s, 87s, AJo+, KQo',
    'UTG+1': '66+, A9s+, KTs+, QTs+, JTs, T9s, 98s, 87s, 76s, ATo+, KJo+, QJo',
    MP: '55+, A5s+, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 65s, ATo+, KJo+, QJo, JTo',
    HJ: '44+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, 54s, A9o+, KTo+, QJo, JTo',
    CO: '22+, A2s+, K7s+, Q8s+, J8s+, T7s+, 97s+, 86s+, 76s, 65s, 54s, A8o+, KTo+, QTo+, JTo',
    BTN: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o',
    SB: '22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 96s+, 86s+, 75s+, 65s, 54s, A5o+, K9o+, Q9o+, J9o+, T9o',
    BB: ''
  };

  const RFI_6 = {
    UTG: RFI_9.MP,
    HJ: RFI_9.HJ,
    CO: RFI_9.CO,
    BTN: RFI_9.BTN,
    SB: RFI_9.SB,
    BB: ''
  };

  /* 面对开池加注：raise = 3bet 范围，call = 跟注范围 */
  const VS_OPEN = {
    EP_IP: {
      raise: 'QQ+, AKs, AKo, A5s',
      call: '22-JJ, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, 98s, 87s, 76s, AQo, KQo'
    },
    EP_OOP: {
      raise: 'QQ+, AKs, AKo',
      call: '22-JJ, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, 98s, 87s, 76s, AQo'
    },
    MP_IP: {
      raise: 'JJ+, AQs, AKs, AKo, A5s-A3s, KQs',
      call: '22-TT, AJs, ATs, KJs, QJs, JTs, T9s, 98s, 87s, 76s, 65s, AQo, AJo, KQo'
    },
    MP_OOP: {
      raise: 'TT+, AQs, AKs, AKo, A5s-A4s',
      call: '22-99, AJs, ATs, KQs, KJs, QJs, JTs, T9s, 98s, 87s, 76s, AQo, AJo, KQo'
    },
    LP_IP: {
      raise: 'TT+, AQs, AKs, AKo, A5s-A2s, KQs',
      call: '22-99, A9s, ATs, KJs, KTs, QJs, QTs, JTs, T9s, 98s, 87s, 76s, 65s, AJo, ATo, KJo, KTo, QJo'
    },
    LP_OOP: {
      raise: 'TT+, AQs, AKs, AKo, A5s-A2s, KQs',
      call: '22-99, A9s, K9s, Q9s, J9s, T8s, 98s, 87s, 76s, 65s, ATo, KJo, KTo, QJo, JTo'
    }
  };

  /* 面对 3bet：raise = 4bet 范围，call = 跟注范围 */
  const VS_3BET = {
    IP: {
      raise: 'QQ+, AKs, AKo, A5s',
      call: 'JJ-99, AQs, AJs, KQs, QJs, JTs, T9s, 98s, 87s, 76s, AQo'
    },
    OOP: {
      raise: 'QQ+, AKs, AKo',
      call: 'JJ-TT, AQs, AJs, KQs, QJs, JTs, T9s, AQo'
    }
  };

  const OPPONENT_RANGE_DEFS = {
    any: {
      label: '随机手牌',
      text: 'any',
      desc: '任意两张牌，不设范围限制'
    },
    nit: {
      label: '超紧',
      text: '99+, AJs+, KQs, AQo+',
      desc: '只有强牌，常见于非常紧的对手'
    },
    tight: {
      label: '紧',
      text: '77+, A9s+, KTs+, QJs, JTs, ATo+, KJo+',
      desc: '偏紧的常态范围'
    },
    standard: {
      label: '标准',
      text: '44+, A2s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 76s, 65s, ATo+, KJo+, QJo, JTo',
      desc: '较常见的正常范围'
    },
    loose: {
      label: '松',
      text: '22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, A8o+, KTo+, QTo+, JTo',
      desc: '偏松、跟注较多的范围'
    }
  };

  const OPPONENT_RANGES = {};
  for (const id of Object.keys(OPPONENT_RANGE_DEFS)) {
    const def = OPPONENT_RANGE_DEFS[id];
    const parsed = E.parseRange(def.text);
    OPPONENT_RANGES[id] = {
      id,
      label: def.label,
      labelWithPercent: def.label + '（约 ' + parsed.percent.toFixed(0) + '%）',
      text: def.text,
      desc: def.desc,
      parsed,
      percent: parsed.percent,
      combos: parsed.count
    };
  }

  function emptyRange() {
    return {
      text: '',
      keys: new Set(),
      combos: [],
      isAll: false,
      count: 0,
      percent: 0
    };
  }
  const EMPTY_RANGE = emptyRange();

  function getPositions(tableSize) {
    return (Number(tableSize) === 9 ? POSITIONS_9 : POSITIONS_6).slice();
  }

  function getPositionLabel(position) {
    return POSITION_LABELS[position] || position;
  }

  function getTableSizeLabel(tableSize) {
    return TABLE_LABELS[Number(tableSize) === 9 ? 9 : 6];
  }

  function getScenarioLabel(scenario) {
    return SCENARIO_LABELS[scenario] || scenario;
  }

  function positionGroup(position) {
    if (position === 'UTG' || position === 'UTG+1' || position === 'MP') return 'EP';
    if (position === 'HJ' || position === 'CO') return 'MP';
    return 'LP';
  }

  function isInPosition(heroPosition, villainPosition) {
    const h = POSTFLOP_ORDER.indexOf(heroPosition);
    const v = POSTFLOP_ORDER.indexOf(villainPosition);
    return h >= 0 && v >= 0 && h > v;
  }

  /**
   * 对手位置选项：
   * - 面对加注：对手必须在翻前行动顺序中位于你之前；
   * - 面对 3bet：对手必须位于你之后。
   */
  function getRaiserOptions(options) {
    const tableSize = Number(options.tableSize) === 9 ? 9 : 6;
    const order = getPositions(tableSize);
    const idx = order.indexOf(options.position);
    if (idx < 0) return [];
    if (options.scenario === 'vsOpen') return order.slice(0, idx);
    if (options.scenario === 'vs3bet') return order.slice(idx + 1);
    return [];
  }

  function getChart(options) {
    const opt = options || {};
    const tableSize = Number(opt.tableSize) === 9 ? 9 : 6;
    const positions = getPositions(tableSize);
    const scenario = opt.scenario || 'rfi';
    const scenarioLabel = getScenarioLabel(scenario);
    const position = positions.indexOf(opt.position) >= 0 ? opt.position : null;
    const base = {
      valid: false,
      message: '',
      note: '',
      tableSize,
      tableLabel: getTableSizeLabel(tableSize),
      scenario,
      scenarioLabel,
      position,
      positionLabel: position ? getPositionLabel(position) : '',
      raiserPosition: opt.raiserPosition || null,
      raiserGroup: null,
      groupLabel: null,
      ip: null,
      raiseLabel: '加注',
      callLabel: '跟注',
      raiseRange: EMPTY_RANGE,
      callRange: EMPTY_RANGE,
      raisePercent: 0,
      callPercent: 0,
      title: scenarioLabel
    };

    if (!position) {
      base.message = '请选择有效的位置。';
      return base;
    }

    if (scenario === 'rfi') {
      if (position === 'BB') {
        base.title = '大盲位 · 开池';
        base.message = '大盲位没有开池决策：如果前面全弃牌，你直接赢下盲注；如果有人平跟，通常过牌看翻牌，或按“面对加注”处理。';
        return base;
      }
      const text = (tableSize === 6 ? RFI_6 : RFI_9)[position] || '';
      if (!text) {
        base.message = '该位置暂无参考范围。';
        return base;
      }
      base.valid = true;
      base.raiseRange = E.parseRange(text);
      base.raisePercent = base.raiseRange.percent;
      base.raiseLabel = '加注';
      base.callLabel = '跟注';
      base.title = getPositionLabel(position) + ' · 开池加注范围';
      base.note = '100BB 现金局常用开池范围；实际对手越紧，可适当收紧范围。';
      return base;
    }

    if (scenario === 'vsOpen' || scenario === 'vs3bet') {
      const raiserOptions = getRaiserOptions({ tableSize, position, scenario });
      if (!raiserOptions.length) {
        base.message = scenario === 'vsOpen'
          ? '你是第一个行动的玩家，无法面对前面的开池；请改选“开池”或换一个位置。'
          : '你后面没有其他玩家，无法面对 3bet；请调整位置或翻前情况。';
        return base;
      }
      if (!opt.raiserPosition || raiserOptions.indexOf(opt.raiserPosition) < 0) {
        base.message = '请选择有效的对手位置。';
        return base;
      }
      if (opt.raiserPosition === position) {
        base.message = '对手位置不能与你相同。';
        return base;
      }

      const ip = isInPosition(position, opt.raiserPosition);
      const group = positionGroup(opt.raiserPosition);
      base.raiserPosition = opt.raiserPosition;
      base.ip = ip;
      base.raiserGroup = group;
      base.groupLabel = GROUP_LABELS[group];

      if (scenario === 'vsOpen') {
        const data = VS_OPEN[group + '_' + (ip ? 'IP' : 'OOP')];
        base.raiseRange = E.parseRange(data.raise);
        base.callRange = E.parseRange(data.call);
        base.raiseLabel = '3bet';
        base.callLabel = '跟注';
        base.title = getPositionLabel(position) + ' 面对' + GROUP_LABELS[group] +
          '加注（' + (ip ? '有位置' : '无位置') + '）';
        base.note = '3bet 范围偏极化（强牌 + 部分诈唬），跟注范围以可玩性好的牌为主。';
      } else {
        const data = VS_3BET[ip ? 'IP' : 'OOP'];
        base.raiseRange = E.parseRange(data.raise);
        base.callRange = E.parseRange(data.call);
        base.raiseLabel = '4bet';
        base.callLabel = '跟注';
        base.title = getPositionLabel(position) + ' 面对 3bet（' + (ip ? '有位置' : '无位置') + '）';
        base.note = '4bet 范围以强价值牌为主，搭配少量阻挡牌诈唬；跟注范围需考虑实现权益的能力。';
      }
      base.valid = true;
      base.raisePercent = base.raiseRange.percent;
      base.callPercent = base.callRange.percent;
      return base;
    }

    if (scenario === 'vsShove') {
      base.title = '面对全下';
      base.message = '面对全下没有固定的起手牌表。请回到“决策分析”，比较权益与底池赔率；对手全下范围通常比普通加注范围更紧。';
      return base;
    }

    base.message = '未知的翻前情况。';
    return base;
  }

  function getOpponentRange(id) {
    return OPPONENT_RANGES[id] || null;
  }

  function makeCustomRangeInfo(text) {
    const parsed = E.parseRange(text);
    return {
      id: 'custom',
      label: '自定义范围',
      labelWithPercent: '自定义范围（约 ' + parsed.percent.toFixed(0) + '%）',
      text: parsed.text,
      desc: '你输入的起手牌范围',
      parsed,
      percent: parsed.percent,
      combos: parsed.count
    };
  }

  const Charts = {
    POSITIONS_9,
    POSITIONS_6,
    POSTFLOP_ORDER,
    POSITION_LABELS,
    SCENARIOS,
    SCENARIO_LABELS,
    GROUP_LABELS,
    RFI_9,
    RFI_6,
    VS_OPEN,
    VS_3BET,
    OPPONENT_RANGE_DEFS,
    OPPONENT_RANGES,
    getPositions,
    getPositionLabel,
    getTableSizeLabel,
    getScenarioLabel,
    positionGroup,
    isInPosition,
    getRaiserOptions,
    getChart,
    getOpponentRange,
    makeCustomRangeInfo
  };

  root.PokerCharts = Charts;
  if (typeof module !== 'undefined' && module.exports) module.exports = Charts;
})(typeof globalThis !== 'undefined' ? globalThis : this);
