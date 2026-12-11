/* IE Engineer Workbench - IE 核心算法与公式引擎 (UMD)
   严格遵循工业工程标准方法（Maynard IE Handbook / 国际劳工组织 ILO 作业测定规范） */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IEFormulas = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  /* Grubbs 检验单侧/双侧 alpha=0.05 临界值表 (n = 3..30) */
  var GRUBBS_CRIT_005 = {
    3: 1.153, 4: 1.463, 5: 1.672, 6: 1.822, 7: 1.938, 8: 2.032, 9: 2.110, 10: 2.176,
    11: 2.234, 12: 2.285, 13: 2.331, 14: 2.371, 15: 2.409, 16: 2.443, 17: 2.475, 18: 2.504,
    19: 2.532, 20: 2.557, 21: 2.580, 22: 2.603, 23: 2.624, 24: 2.644, 25: 2.663, 26: 2.681,
    27: 2.698, 28: 2.714, 29: 2.730, 30: 2.745
  };

  function round(val, digits) {
    var n = Number(val);
    if (!Number.isFinite(n)) return 0;
    var p = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(n * p) / p;
  }

  function parseObservationNumbers(raw) {
    if (Array.isArray(raw)) {
      return raw.map(Number).filter(function (v) { return Number.isFinite(v) && v > 0; });
    }
    return String(raw || '')
      .split(/[\s,，;；\t\r\n]+/)
      .map(function (s) { return Number(s.trim()); })
      .filter(function (v) { return Number.isFinite(v) && v > 0; });
  }

  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var pos = (sorted.length - 1) * q;
    var base = Math.floor(pos);
    var rest = pos - base;
    if (sorted[base + 1] !== undefined) {
      return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
    }
    return sorted[base];
  }

  function basicStats(values) {
    var n = values.length;
    if (!n) return { count: 0, mean: 0, stdDev: 0, cvPct: 0, min: 0, max: 0, range: 0, requiredN: 0 };
    var sum = 0;
    var sumSq = 0;
    var min = values[0];
    var max = values[0];
    for (var i = 0; i < n; i++) {
      var v = values[i];
      sum += v;
      sumSq += v * v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    var mean = sum / n;
    var variance = n > 1 ? values.reduce(function (acc, v) { return acc + Math.pow(v - mean, 2); }, 0) / (n - 1) : 0;
    var stdDev = Math.sqrt(variance);
    var cvPct = mean > 0 ? (stdDev / mean) * 100 : 0;

    /* 95% 置信度、±5% 相对误差最小测时样本量 N = (40 * sqrt(n*sum(x^2) - (sum(x))^2) / sum(x))^2 */
    var inner = Math.max(0, n * sumSq - sum * sum);
    var requiredN = sum > 0 && n > 1 ? Math.ceil(Math.pow((40 * Math.sqrt(inner)) / sum, 2)) : n;

    return {
      count: n,
      mean: round(mean, 3),
      stdDev: round(stdDev, 3),
      cvPct: round(cvPct, 2),
      min: round(min, 3),
      max: round(max, 3),
      range: round(max - min, 3),
      requiredN: Math.max(1, requiredN)
    };
  }

  /**
   * 多次测时统计与异常值自动识别
   * @param {number[]|string} rawSamples 测时数据（秒）
   * @param {object} options { method: 'three_sigma'|'iqr'|'grubbs'|'none', manualExcludedIndices: number[] }
   */
  function analyzeTimeObservations(rawSamples, options) {
    var opts = options || {};
    var method = opts.method || 'three_sigma';
    var manualSet = new Set(Array.isArray(opts.manualExcludedIndices) ? opts.manualExcludedIndices : []);
    var samples = parseObservationNumbers(rawSamples);
    var n = samples.length;

    if (!n) {
      return {
        method: method,
        rawCount: 0,
        validCount: 0,
        outliers: [],
        items: [],
        stats: basicStats([])
      };
    }

    var autoExcluded = new Set();

    if (method === 'three_sigma' && n >= 4) {
      var st = basicStats(samples);
      if (st.stdDev > 0) {
        var lo = st.mean - 3 * st.stdDev;
        var hi = st.mean + 3 * st.stdDev;
        samples.forEach(function (v, idx) {
          if (v < lo || v > hi) autoExcluded.add(idx);
        });
      }
    } else if (method === 'iqr' && n >= 4) {
      var sorted = samples.slice().sort(function (a, b) { return a - b; });
      var q1 = quantile(sorted, 0.25);
      var q3 = quantile(sorted, 0.75);
      var iqr = q3 - q1;
      var loIqr = q1 - 1.5 * iqr;
      var hiIqr = q3 + 1.5 * iqr;
      samples.forEach(function (v, idx) {
        if (v < loIqr || v > hiIqr) autoExcluded.add(idx);
      });
    } else if (method === 'grubbs' && n >= 3) {
      var stG = basicStats(samples);
      var gCrit = GRUBBS_CRIT_005[Math.min(30, n)] || 2.745;
      if (stG.stdDev > 0) {
        var maxIdx = -1;
        var maxG = 0;
        samples.forEach(function (v, idx) {
          var g = Math.abs(v - stG.mean) / stG.stdDev;
          if (g > maxG) { maxG = g; maxIdx = idx; }
        });
        if (maxIdx >= 0 && maxG > gCrit) {
          autoExcluded.add(maxIdx);
        }
      }
    }

    var items = samples.map(function (v, idx) {
      var isAuto = autoExcluded.has(idx);
      var isManual = manualSet.has(idx);
      return {
        index: idx,
        value: round(v, 3),
        autoOutlier: isAuto,
        manualExcluded: isManual,
        excluded: isAuto || isManual
      };
    });

    var validValues = items.filter(function (it) { return !it.excluded; }).map(function (it) { return it.value; });
    if (!validValues.length) validValues = samples.slice();

    return {
      method: method,
      rawCount: n,
      validCount: validValues.length,
      outliers: items.filter(function (it) { return it.excluded; }),
      items: items,
      stats: basicStats(validValues)
    };
  }

  /**
   * 标准工时计算（支持内乘法与外除法宽放口径）
   * @param {number} observedMeanSec 有效平均观测时间（秒）
   * @param {number} ratingPct 评比系数（%，默认 100）
   * @param {number} allowancePct 总宽放率（%，默认 15）
   * @param {string} allowanceMode 'inner' (Tn*(1+A)) | 'outer' (Tn/(1-A))
   */
  function calculateStandardTime(observedMeanSec, ratingPct, allowancePct, allowanceMode) {
    var obs = Math.max(0, Number(observedMeanSec) || 0);
    var rating = Number(ratingPct);
    if (!Number.isFinite(rating) || rating <= 0) rating = 100;
    var allow = Number(allowancePct);
    if (!Number.isFinite(allow) || allow < 0) allow = 0;
    var mode = allowanceMode === 'outer' ? 'outer' : 'inner';

    var normalSec = obs * (rating / 100);
    var allowRatio = allow / 100;
    var stdSec = 0;

    if (mode === 'outer') {
      if (allowRatio >= 0.99) throw new Error('外除法宽放率必须小于 99%');
      stdSec = normalSec / (1 - allowRatio);
    } else {
      stdSec = normalSec * (1 + allowRatio);
    }

    var uph = stdSec > 0 ? 3600 / stdSec : 0;
    return {
      observedMeanSec: round(obs, 3),
      ratingPct: round(rating, 2),
      allowancePct: round(allow, 2),
      allowanceMode: mode,
      normalTimeSec: round(normalSec, 3),
      standardTimeSec: round(stdSec, 3),
      standardTimeMin: round(stdSec / 60, 4),
      standardTimeHr: round(stdSec / 3600, 6),
      theoreticalUph: round(uph, 2)
    };
  }

  /**
   * ECRS 改善项目综合收益核算
   * @param {object} project
   */
  function calculateEcrsMetrics(project) {
    var p = project || {};
    var steps = Array.isArray(p.steps) ? p.steps : [];

    var totalBeforeSec = 0;
    var totalAfterSec = 0;
    var byCategory = {
      E: { label: '取消 (E)', count: 0, savedSec: 0 },
      C: { label: '合并 (C)', count: 0, savedSec: 0 },
      R: { label: '重排 (R)', count: 0, savedSec: 0 },
      S: { label: '简化 (S)', count: 0, savedSec: 0 },
      K: { label: '保持 (Keep)', count: 0, savedSec: 0 }
    };

    var normalizedSteps = steps.map(function (st, idx) {
      var beforeSec = Math.max(0, Number(st.beforeSec) || 0);
      var cat = ['E', 'C', 'R', 'S', 'K'].indexOf(st.ecrsType) >= 0 ? st.ecrsType : 'K';
      var afterSec = cat === 'E' ? 0 : Math.max(0, Number(st.afterSec) || 0);
      var savedSec = beforeSec - afterSec;
      totalBeforeSec += beforeSec;
      totalAfterSec += afterSec;
      byCategory[cat].count += 1;
      byCategory[cat].savedSec = round(byCategory[cat].savedSec + savedSec, 3);
      return {
        seq: idx + 1,
        stepName: st.stepName || ('步骤 ' + (idx + 1)),
        beforeProcess: st.beforeProcess || '',
        beforeSec: round(beforeSec, 3),
        ecrsType: cat,
        measure: st.measure || '',
        afterProcess: st.afterProcess || (cat === 'E' ? '已取消' : ''),
        afterSec: round(afterSec, 3),
        savedSec: round(savedSec, 3),
        improvePct: beforeSec > 0 ? round((savedSec / beforeSec) * 100, 2) : 0
      };
    });

    var savedSec = totalBeforeSec - totalAfterSec;
    var improvePct = totalBeforeSec > 0 ? (savedSec / totalBeforeSec) * 100 : 0;
    var uphBefore = totalBeforeSec > 0 ? 3600 / totalBeforeSec : 0;
    var uphAfter = totalAfterSec > 0 ? 3600 / totalAfterSec : 0;
    var uphGainPct = uphBefore > 0 ? ((uphAfter - uphBefore) / uphBefore) * 100 : 0;

    var annualVolume = Math.max(0, Number(p.annualVolume) || 0);
    var workHoursPerDay = Math.max(0.5, Number(p.workHoursPerDay) || 8);
    var workDaysPerYear = Math.max(1, Number(p.workDaysPerYear) || 250);
    var hourlyWage = Math.max(0, Number(p.hourlyWage) || 0);
    var investCost = Math.max(0, Number(p.investCost) || 0);

    var annualHoursPerWorker = workHoursPerDay * workDaysPerYear;
    var annualSavedHours = annualVolume > 0 ? (savedSec * annualVolume) / 3600 : 0;

    /* 理论节省人力 = 年度节省工时 / 单人年有效工时；若用户显式录入改善前后配置人数则一并核算 */
    var headcountBefore = Math.max(0, Number(p.headcountBefore) || 0);
    var headcountAfter = Math.max(0, Number(p.headcountAfter) || 0);
    var directHeadcountSaved = headcountBefore > 0 ? Math.max(0, headcountBefore - headcountAfter) : 0;
    var theoreticalHeadcountSaved = annualHoursPerWorker > 0 ? annualSavedHours / annualHoursPerWorker : 0;
    var effectiveHeadcountSaved = directHeadcountSaved > 0 ? directHeadcountSaved : theoreticalHeadcountSaved;

    var effectiveSavedHours = annualSavedHours > 0
      ? annualSavedHours
      : (directHeadcountSaved * annualHoursPerWorker);

    var annualSavingsCost = effectiveSavedHours * hourlyWage;
    var netAnnualBenefit = annualSavingsCost - investCost;
    var paybackMonths = annualSavingsCost > 0 && investCost > 0
      ? (investCost / (annualSavingsCost / 12))
      : 0;

    return {
      steps: normalizedSteps,
      stepCount: normalizedSteps.length,
      totalBeforeSec: round(totalBeforeSec, 3),
      totalAfterSec: round(totalAfterSec, 3),
      savedSec: round(savedSec, 3),
      improvePct: round(improvePct, 2),
      uphBefore: round(uphBefore, 2),
      uphAfter: round(uphAfter, 2),
      uphGainPct: round(uphGainPct, 2),
      annualSavedHours: round(effectiveSavedHours, 2),
      theoreticalHeadcountSaved: round(theoreticalHeadcountSaved, 2),
      directHeadcountSaved: round(directHeadcountSaved, 2),
      effectiveHeadcountSaved: round(effectiveHeadcountSaved, 2),
      annualSavingsCost: round(annualSavingsCost, 2),
      investCost: round(investCost, 2),
      netAnnualBenefit: round(netAnnualBenefit, 2),
      paybackMonths: round(paybackMonths, 2),
      byCategory: byCategory
    };
  }

  return {
    round: round,
    parseObservationNumbers: parseObservationNumbers,
    basicStats: basicStats,
    analyzeTimeObservations: analyzeTimeObservations,
    calculateStandardTime: calculateStandardTime,
    calculateEcrsMetrics: calculateEcrsMetrics
  };
});
