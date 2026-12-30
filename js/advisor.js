/*!
 * 德州之王 · 策略建议
 * 翻前使用参考范围，翻后使用权益 / 底池赔率 / 听牌的启发式门槛。
 * 这不是 GTO 求解器，结果用于学习和朋友间娱乐参考。
 */
(function (root) {
  'use strict';

  const E = root.PokerEngine;
  const C = root.PokerCharts;
  if (!E || !C) throw new Error('advisor.js 需要先加载 engine.js 与 charts.js');

  const STREET_LABELS = {
    preflop: '翻前',
    flop: '翻牌',
    turn: '转牌',
    river: '河牌',
    incomplete: '牌面未完成'
  };

  function pct(x, digits) {
    if (!Number.isFinite(x)) return '—';
    return (x * 100).toFixed(digits == null ? 1 : digits) + '%';
  }

  function fmtNum(x) {
    if (!Number.isFinite(x)) return '—';
    return String(Math.round(x * 100) / 100);
  }

  function fmtSigned(x) {
    if (!Number.isFinite(x)) return '—';
    const rounded = Math.round(x * 100) / 100;
    return (rounded > 0 ? '+' : '') + String(rounded);
  }

  function streetFromBoard(board) {
    const n = board ? board.length : 0;
    if (n === 0) return 'preflop';
    if (n === 3) return 'flop';
    if (n === 4) return 'turn';
    if (n === 5) return 'river';
    return 'incomplete';
  }

  function makeAction(type, label, tone, sizing) {
    return {
      type,
      label,
      tone,
      sizing: sizing || ''
    };
  }

  function describeDraws(draws) {
    if (!draws) return '';
    const parts = [];
    if (draws.flushDraw) parts.push('同花听牌');
    if (draws.straightType === 'oesd') parts.push('两头顺听牌（8 张补牌）');
    else if (draws.straightType === 'double-gutter') parts.push('双卡顺听牌（' + draws.straightOuts + ' 张补牌）');
    else if (draws.straightType === 'gutshot') parts.push('卡顺听牌（' + draws.straightOuts + ' 张补牌）');
    return parts.join(' + ');
  }

  function valueThreshold(opponents, facingBet) {
    const n = Math.max(1, Number(opponents) || 1);
    if (facingBet) {
      return n === 1 ? 0.64 : Math.max(0.46, 0.64 - 0.055 * (n - 1));
    }
    return n === 1 ? 0.62 : Math.max(0.45, 0.62 - 0.055 * (n - 1));
  }

  function chartContextPhrase(chart) {
    if (chart.scenario === 'rfi') return chart.positionLabel + ' 开池时';
    if (chart.scenario === 'vsOpen') {
      return chart.positionLabel + ' 面对 ' + C.getPositionLabel(chart.raiserPosition) + ' 加注时';
    }
    if (chart.scenario === 'vs3bet') {
      return chart.positionLabel + ' 面对 ' + C.getPositionLabel(chart.raiserPosition) + ' 3bet 时';
    }
    return chart.scenarioLabel;
  }

  function suggestActionLabel(label) {
    return label === '加注' ? '建议加注' : '建议 ' + label;
  }

  function chartInfoFrom(chart, heroAction) {
    return {
      valid: true,
      scenario: chart.scenario,
      scenarioLabel: chart.scenarioLabel,
      tableSize: chart.tableSize,
      tableLabel: chart.tableLabel,
      position: chart.position,
      positionLabel: chart.positionLabel,
      raiserPosition: chart.raiserPosition,
      raiserGroup: chart.raiserGroup,
      groupLabel: chart.groupLabel,
      ip: chart.ip,
      raiseLabel: chart.raiseLabel,
      callLabel: chart.callLabel,
      raisePercent: chart.raisePercent,
      callPercent: chart.callPercent,
      heroAction,
      heroRangePercent: heroAction === 'raise'
        ? chart.raisePercent
        : (heroAction === 'call' ? chart.callPercent : 0),
      raiseRangeText: chart.raiseRange.text,
      callRangeText: chart.callRange.text,
      title: chart.title,
      note: chart.note
    };
  }

  function preflopSizing(chart, context, pot) {
    const stack = pot.stack;
    if (chart.scenario === 'rfi') {
      if (stack <= 2.5) return '筹码较浅，可直接全下（' + fmtNum(stack) + ' BB）';
      return '开池加注到约 2.5BB（前位可 2.5–3BB）';
    }
    if (chart.scenario === 'vsOpen') {
      const mult = chart.ip ? 3 : 4;
      if (context.bet > 0) {
        const to = context.bet * mult;
        if (to >= stack) return '3bet 到全下（' + fmtNum(stack) + ' BB）';
        return '3bet 到约 ' + fmtNum(to) + ' BB（约 ' + mult + '× 对手加注，' +
          (chart.ip ? '有位置' : '无位置') + '）';
      }
      return '3bet 到约 ' + mult + '× 对手加注（' + (chart.ip ? '有位置' : '无位置') + '）';
    }
    if (chart.scenario === 'vs3bet') {
      if (context.bet > 0) {
        const lo = context.bet * 2.2;
        const hi = context.bet * 2.5;
        if (lo >= stack) return '4bet 到全下（' + fmtNum(stack) + ' BB）';
        if (hi >= stack) return '4bet 到约 ' + fmtNum(lo) + '–' + fmtNum(stack) + ' BB（筹码深度有限）';
        return '4bet 到约 ' + fmtNum(lo) + '–' + fmtNum(hi) + ' BB（约 2.2–2.5× 对手 3bet）';
      }
      return '4bet 到约 2.2–2.5× 对手 3bet';
    }
    return '';
  }

  function snapshotContext(context) {
    return {
      hero: context.hero.slice(),
      board: context.board.slice(),
      opponents: context.opponents,
      tableSize: context.tableSize,
      position: context.position,
      scenario: context.scenario,
      raiserPosition: context.raiserPosition || null,
      potBefore: Number(context.potBefore),
      bet: Number(context.bet),
      stack: Number(context.stack),
      rangePreset: context.rangePreset || 'custom',
      customRange: context.customRange || '',
      rangeText: context.rangeText || '',
      rangeLabel: context.rangeLabel || '',
      rangePercent: Number(context.rangePercent) || 0,
      rangeCount: Number(context.rangeCount) || 0,
      rangeIsAny: !!context.rangeIsAny,
      iterations: Number(context.iterations) || 0
    };
  }

  let idSeq = 0;
  function makeId() {
    idSeq++;
    return 'r' + Date.now().toString(36) + '-' + idSeq.toString(36) + '-' +
      Math.random().toString(36).slice(2, 6);
  }

  function analyzeHand(context, equityResult) {
    if (!context) throw new Error('缺少牌局上下文');
    if (!equityResult) throw new Error('缺少胜率计算结果');
    if (streetFromBoard(context.board) === 'incomplete') {
      throw new Error('公共牌必须是 0、3、4 或 5 张');
    }

    const street = streetFromBoard(context.board);
    const pot = E.calculatePotInfo(context.potBefore, context.bet, context.stack);
    const equity = Math.max(0, Math.min(1, Number(equityResult.equity)));
    const standardError = Number(equityResult.standardError) || 0;
    const iterations = Number(equityResult.iterations) || 0;
    const required = pot.requiredEquity;
    const heroKey = E.handKey(context.hero[0], context.hero[1]);
    const draws = (street === 'flop' || street === 'turn')
      ? E.detectDraws(context.hero, context.board)
      : { flushDraw: false, straightType: null, straightOuts: 0, straightRanks: [], score: 0, category: 0 };
    const handName = street === 'preflop'
      ? '起手牌 ' + heroKey
      : E.describeScore(E.evaluate(context.hero.concat(context.board)));
    const evCall = pot.facingBet && pot.effectiveBet > 0
      ? equity * pot.finalPot - pot.effectiveBet
      : null;

    const reasons = [];
    const warnings = [];
    const addWarning = (msg) => {
      if (msg && warnings.indexOf(msg) < 0) warnings.push(msg);
    };

    let action = null;
    let chartInfo = null;

    if (street === 'preflop') {
      const scenario = context.scenario;
      const chart = C.getChart({
        tableSize: context.tableSize,
        position: context.position,
        scenario,
        raiserPosition: context.raiserPosition
      });

      if (scenario === 'vsShove') {
        if (!(pot.facingBet && pot.effectiveBet > 0)) {
          action = makeAction('unknown', '请填写全下额', 'unknown');
          reasons.push('面对全下时，需要把对手的全下额填入“对手下注 / 需跟注”。');
        } else {
          const edge = equity - required;
          if (equity >= required) {
            action = makeAction('call', '建议跟注全下', 'good');
            reasons.push('面对全下只需比较权益与底池赔率：权益 ' + pct(equity) + '，需要 ' + pct(required) + '。');
            reasons.push('跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB；这是全下，没有后续下注。');
          } else if (edge >= -0.02) {
            action = makeAction('fold', '边缘弃牌', 'warn');
            reasons.push('权益 ' + pct(equity) + ' 略低于底池赔率所需的 ' + pct(required) +
              '；边缘局面默认弃牌，若对手全下范围明显更松再考虑跟注。');
          } else {
            action = makeAction('fold', '建议弃牌', 'fold');
            reasons.push('权益 ' + pct(equity) + ' 低于所需的 ' + pct(required) +
              '，跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB。');
          }
          if (standardError > 0 && Math.abs(edge) <= 2 * standardError) {
            addWarning('权益与所需权益非常接近（相差 ' + pct(Math.abs(edge)) +
              '），结论对范围估计与模拟误差敏感，建议提高模拟次数。');
          }
        }
      } else if (scenario === 'rfi' && context.position === 'BB') {
        action = makeAction('check', '大盲无需开池', 'check');
        reasons.push('大盲位没有开池决策：如果前面全弃牌，你已经赢下盲注；如果有人平跟，通常过牌看翻牌，或加注隔离。');
        reasons.push('想分析“面对加注”，请把翻前情况改为“面对加注”并选择对手位置。');
      } else if (!chart.valid) {
        const raiserOptions = (scenario === 'vsOpen' || scenario === 'vs3bet')
          ? C.getRaiserOptions({ tableSize: context.tableSize, position: context.position, scenario })
          : [];
        let msg = chart.message || '无法生成参考范围。';
        if ((scenario === 'vsOpen' || scenario === 'vs3bet') && raiserOptions.length === 0) {
          msg = scenario === 'vsOpen'
            ? '你是第一个行动的玩家，无法面对前位开池；请改选“开池”或换一个位置。'
            : '你后面没有其他玩家，无法面对 3bet；请调整位置或翻前情况。';
        }
        action = makeAction('unknown', '无法判断', 'unknown');
        reasons.push(msg);
      } else {
        let heroAction = 'fold';
        if (chart.raiseRange.keys.has(heroKey)) heroAction = 'raise';
        else if (chart.callRange.keys.has(heroKey)) heroAction = 'call';
        chartInfo = chartInfoFrom(chart, heroAction);

        const canRaiseMore = !pot.facingBet || pot.stack > pot.effectiveBet + 1e-9;
        const contextPhrase = chartContextPhrase(chart);
        const raiseWord = chart.raiseLabel === '加注' ? '加注' : ' ' + chart.raiseLabel + ' ';
        const raiseAdvice = chart.raiseLabel === '加注' ? '加注' : ' ' + chart.raiseLabel;

        if (heroAction === 'raise') {
          if (pot.facingBet && !canRaiseMore) {
            if (equity >= required) {
              action = makeAction('call', '建议跟注全下', 'good');
              reasons.push('参考范围建议' + raiseAdvice + '，但你的筹码在跟注后会全部用尽；按全下权益比较，权益 ' +
                pct(equity) + ' 高于所需的 ' + pct(required) + '。');
            } else {
              action = makeAction('fold', '建议弃牌', 'fold');
              reasons.push('参考范围建议' + raiseAdvice + '，但你的筹码不足以再加注；按全下权益比较，权益 ' +
                pct(equity) + ' 低于所需的 ' + pct(required) + '。');
            }
          } else {
            action = makeAction('raise', suggestActionLabel(chart.raiseLabel), 'aggressive',
              preflopSizing(chart, context, pot));
            reasons.push('按' + contextPhrase + '的参考范围，' + heroKey + ' 属于' +
              raiseWord + '范围（' + chart.raisePercent.toFixed(1) + '%）。');
          }
        } else if (heroAction === 'call') {
          const allIn = pot.facingBet && pot.stack <= pot.effectiveBet + 1e-9;
          action = makeAction('call', allIn ? '建议跟注全下' : '建议跟注', 'good');
          reasons.push('按' + contextPhrase + '的参考范围，' + heroKey + ' 属于跟注范围（' +
            chart.callPercent.toFixed(1) + '%）。');
          if (allIn) reasons.push('跟注后筹码用尽，跟注即全下。');
        } else {
          action = makeAction('fold', '建议弃牌', 'fold');
          reasons.push('按' + contextPhrase + '的参考范围，' + heroKey + ' 不在' +
            raiseWord + '或跟注范围内，默认弃牌。');
        }

        if (pot.facingBet) {
          reasons.push('按你设置的对手范围，当前权益约 ' + pct(equity) + '；底池赔率需要 ' +
            pct(required) + '，跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB。');
        } else {
          reasons.push('按你设置的对手范围，当前权益约 ' + pct(equity) +
            '（翻前开池没有需要跟注的下注）。');
        }

        if (heroAction === 'fold' && pot.facingBet && equity >= required) {
          reasons.push('虽然权益高于底池赔率，翻前还要考虑位置、可实现性和身后玩家；参考范围优先，若判断对手明显偏离可调整对手范围后重算。');
        }
      }

      if ((scenario === 'vsOpen' || scenario === 'vs3bet') && !pot.facingBet) {
        addWarning('面对加注 / 3bet 时，请把“对手下注 / 需跟注”填成对手的加注额，才能显示底池赔率和跟注 EV。');
      }
      if (scenario === 'rfi' && pot.facingBet) {
        addWarning('“开池”情景通常没有需要跟注的下注；如果你面对加注，请把翻前情况改为“面对加注”。');
      }
      if (pot.stack > 0 && pot.stack < 40) {
        addWarning('参考范围按 100BB 现金局整理；当前有效筹码为 ' + fmtNum(pot.stack) +
          ' BB，短筹码请以全下 / 弃牌和底池赔率为主。');
      }
    } else {
      const n = Math.max(1, Number(context.opponents) || 1);
      const hasDraw = draws.flushDraw || draws.straightType !== null;
      const drawText = describeDraws(draws);

      if (pot.facingBet && pot.effectiveBet <= 0) {
        action = makeAction('fold', '建议弃牌', 'fold');
        reasons.push('有效筹码为 0，无法跟注。');
      } else if (pot.facingBet) {
        const vt = valueThreshold(n, true);
        const edge = equity - required;
        const canRaiseMore = pot.stack > pot.effectiveBet + 1e-9;
        const allInCall = pot.stack <= pot.effectiveBet + 1e-9;

        if (equity >= vt && equity >= required) {
          if (canRaiseMore) {
            const target = Math.min(pot.stack, pot.effectiveBet * 3);
            const allInRaise = target >= pot.stack - 1e-9;
            const sizing = allInRaise
              ? '加注到全下（' + fmtNum(pot.stack) + ' BB）'
              : '加注到约 ' + fmtNum(target) + ' BB（约 3× 对手下注）';
            action = makeAction('raise', '建议加注', 'aggressive', sizing);
            reasons.push('权益 ' + pct(equity) + ' 高于价值加注门槛 ' + pct(vt) +
              '，对手范围里有足够多更差的牌可能继续支付；加注能扩大价值。');
            reasons.push('底池赔率只需要 ' + pct(required) + ' 权益；跟注的简化 EV 为 ' +
              fmtSigned(evCall) + ' BB，但加注的价值更高。');
          } else {
            action = makeAction('call', allInCall ? '建议跟注全下' : '建议跟注', 'good');
            reasons.push('权益 ' + pct(equity) + ' 高于价值门槛 ' + pct(vt) +
              '，但你已经没有足够筹码加注，只能跟注' + (allInCall ? '全下' : '') + '。');
            reasons.push('跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB。');
          }
        } else if (equity >= required) {
          action = makeAction('call', allInCall ? '建议跟注全下' : '建议跟注', 'good');
          reasons.push('权益 ' + pct(equity) + ' 高于底池赔率所需的 ' + pct(required) +
            '，跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB；但未达到价值加注门槛 ' + pct(vt) + '。');
          if (hasDraw) {
            reasons.push('有' + drawText + '；权益已计入后续公共牌，实际还要考虑隐含赔率和对手支付意愿。');
          }
        } else if (hasDraw && edge >= -0.04 && pot.stackBehind > pot.effectiveBet * 3) {
          action = makeAction('call', '边缘跟注', 'warn');
          reasons.push('权益 ' + pct(equity) + ' 略低于所需的 ' + pct(required) + '（差 ' +
            pct(-edge) + '），但你有' + drawText + '且后手很深，可依赖隐含赔率；若对手不会支付，弃牌更稳。');
        } else {
          action = makeAction('fold', '建议弃牌', 'fold');
          reasons.push('权益 ' + pct(equity) + ' 低于底池赔率所需的 ' + pct(required) +
            '，跟注的简化 EV 为 ' + fmtSigned(evCall) + ' BB。');
          if (hasDraw) {
            reasons.push('虽然有' + drawText + '，但当前赔率不足；除非筹码很深、隐含赔率很好，否则弃牌更稳。');
          }
        }

        if (standardError > 0 && Math.abs(edge) <= 2 * standardError) {
          addWarning('权益与所需权益只差 ' + pct(Math.abs(edge)) +
            '，接近临界值；建议提高模拟次数或调整对手范围后重算。');
        }
        if (n > 1) {
          reasons.push('这是 ' + n + ' 人底池：权益是对所有对手的总胜率，价值门槛已随对手数量调整。');
        }
      } else {
        const vt = valueThreshold(n, false);
        const spr = pot.spr;
        const potSize = pot.potBefore;

        if (equity >= vt) {
          let sizing;
          if (spr <= 1.2) {
            sizing = '可直接全下（' + fmtNum(pot.stack) + ' BB），或下注约 1/2–2/3 底池';
          } else {
            sizing = '下注约 ' + fmtNum(potSize * 0.5) + '–' + fmtNum(potSize * 0.66) +
              ' BB（1/2–2/3 底池）';
          }
          action = makeAction('bet', '建议下注', 'aggressive', sizing);
          reasons.push('权益 ' + pct(equity) + ' 达到价值下注门槛 ' + pct(vt) + '（' +
            n + ' 个对手），下注可以获取价值。');
          if (spr <= 1.2) {
            reasons.push('SPR 约 ' + fmtNum(spr) + '，筹码相对底池较少，可以考虑直接全下。');
          }
        } else if (hasDraw && equity >= 0.30) {
          let sizing;
          if (spr <= 0.8) {
            sizing = '可直接全下（' + fmtNum(pot.stack) + ' BB）';
          } else {
            sizing = '下注约 ' + fmtNum(potSize * 0.33) + '–' + fmtNum(potSize * 0.5) +
              ' BB（1/3–1/2 底池）';
          }
          action = makeAction('bet', '建议下注（半诈唬）', 'aggressive', sizing);
          reasons.push('权益 ' + pct(equity) + ' 未达到价值下注门槛 ' + pct(vt) +
            '，但有' + drawText + '；下注可作为半诈唬，争取弃牌率并在成牌后获得价值。');
          reasons.push('半诈唬需要一定的弃牌率；如果对手很少弃牌，过牌更稳。');
        } else {
          action = makeAction('check', '建议过牌', 'check');
          reasons.push('权益 ' + pct(equity) + ' 未达到价值下注门槛 ' + pct(vt) +
            '，且没有足够强的听牌，过牌控制底池。');
          if (street === 'river') {
            reasons.push('河牌没有未来公共牌；边缘牌过牌，诈唬要基于对手的弃牌率。');
          }
        }

        if (n > 1) {
          reasons.push('这是 ' + n + ' 人底池：权益是对所有对手的总胜率，价值门槛已随对手数量调整。');
        }
      }
    }

    if (!action) action = makeAction('unknown', '无法判断', 'unknown');

    if (pot.capped) {
      addWarning('对手下注超过你的有效筹码，已按全下（' + fmtNum(pot.stack) + ' BB）计算底池赔率。');
    }
    if (context.rangeIsAny) {
      addWarning('对手范围是“随机手牌”，通常会高估你的权益；面对下注时建议设置更紧的范围后重算。');
    }
    if (iterations > 0 && iterations < 5000) {
      addWarning('模拟次数较少（' + iterations + ' 次），结果波动较大；可提高模拟次数。');
    }

    return {
      id: makeId(),
      createdAt: Date.now(),
      street,
      streetLabel: STREET_LABELS[street],
      context: snapshotContext(context),
      equity: {
        value: equity,
        win: Number(equityResult.win) || 0,
        tie: Number(equityResult.tie) || 0,
        lose: Number(equityResult.lose) || 0,
        iterations,
        standardError,
        validCombos: Number(equityResult.rangeComboCount) || 0,
        sourceCombos: Number(equityResult.sourceComboCount) || 0
      },
      pot,
      requiredEquity: required,
      evCall,
      handName,
      heroKey,
      draws,
      action,
      reasons,
      warnings,
      chart: chartInfo,
      rangeInfo: {
        label: context.rangeLabel || '',
        percent: Number(context.rangePercent) || 0,
        count: Number(context.rangeCount) || 0,
        isAny: !!context.rangeIsAny,
        text: context.rangeText || ''
      }
    };
  }

  const Advisor = {
    STREET_LABELS,
    pct,
    fmtNum,
    fmtSigned,
    streetFromBoard,
    describeDraws,
    valueThreshold,
    analyzeHand
  };

  root.PokerAdvisor = Advisor;
  if (typeof module !== 'undefined' && module.exports) module.exports = Advisor;
})(typeof globalThis !== 'undefined' ? globalThis : this);
