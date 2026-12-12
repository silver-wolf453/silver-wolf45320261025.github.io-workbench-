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


  /* ================= MTM / PTS 动作分析算法 ================= */
  var TMU_TO_SEC = 0.036;

  function calculatePtsScheme(elements, options) {
    var opts = options || {};
    var list = Array.isArray(elements) ? elements : [];
    var allowancePct = Math.max(0, Number(opts.allowancePct) || 0);
    var allowanceMode = opts.allowanceMode === 'outer' ? 'outer' : 'inner';

    var totalTmu = 0;
    var normalized = list.map(function (el, idx) {
      var unitTmu = Math.max(0, Number(el.tmuPerUnit) || 0);
      var freq = Number(el.frequency);
      if (!Number.isFinite(freq) || freq < 0) freq = 1;
      var simo = !!el.simultaneous;
      var effTmu = simo ? 0 : unitTmu * freq;
      var effSec = effTmu * TMU_TO_SEC;
      totalTmu += effTmu;
      return {
        seq: idx + 1,
        description: String(el.description || '').trim() || ('动作 ' + (idx + 1)),
        systemType: String(el.systemType || 'CUSTOM').trim(),
        code: String(el.code || '').trim(),
        condition: String(el.condition || '').trim(),
        distanceCm: Math.max(0, Number(el.distanceCm) || 0),
        tmuPerUnit: round(unitTmu, 2),
        frequency: round(freq, 3),
        simultaneous: simo,
        effectiveTmu: round(effTmu, 2),
        effectiveSec: round(effSec, 4)
      };
    });

    var normalSec = totalTmu * TMU_TO_SEC;
    var stdCalc = calculateStandardTime(normalSec, 100, allowancePct, allowanceMode);

    return {
      elements: normalized,
      elementCount: normalized.length,
      totalTmu: round(totalTmu, 2),
      normalTimeSec: round(normalSec, 3),
      normalTimeMin: round(normalSec / 60, 4),
      allowancePct: stdCalc.allowancePct,
      allowanceMode: stdCalc.allowanceMode,
      standardTimeSec: stdCalc.standardTimeSec,
      standardTimeMin: stdCalc.standardTimeMin,
      theoreticalUph: stdCalc.theoreticalUph
    };
  }

  function comparePtsSchemes(schemes) {
    var list = Array.isArray(schemes) ? schemes : [];
    var evaluated = list.map(function (s) {
      var calc = calculatePtsScheme(s.elements, {
        allowancePct: s.allowancePct,
        allowanceMode: s.allowanceMode
      });
      return {
        id: s.id || '',
        schemeName: s.schemeName || '未命名方案',
        systemType: s.systemType || 'CUSTOM',
        totalTmu: calc.totalTmu,
        normalTimeSec: calc.normalTimeSec,
        standardTimeSec: calc.standardTimeSec,
        theoreticalUph: calc.theoreticalUph
      };
    });
    if (!evaluated.length) return { baseline: null, best: null, rows: [] };
    var baseline = evaluated[0];
    var best = evaluated.reduce(function (minObj, item) {
      return item.totalTmu < minObj.totalTmu ? item : minObj;
    }, evaluated[0]);

    var rows = evaluated.map(function (item) {
      var deltaTmu = round(baseline.totalTmu - item.totalTmu, 2);
      var deltaSec = round(baseline.standardTimeSec - item.standardTimeSec, 3);
      var savePct = baseline.totalTmu > 0 ? round((deltaTmu / baseline.totalTmu) * 100, 2) : 0;
      return Object.assign({}, item, {
        deltaTmuFromBase: deltaTmu,
        deltaSecFromBase: deltaSec,
        improvePctFromBase: savePct,
        isBest: item.id === best.id && item.totalTmu === best.totalTmu
      });
    });

    return { baseline: baseline, best: best, rows: rows };
  }

  function parseCsvLine(line) {
    var res = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ',') { res.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
    }
    res.push(cur.trim());
    return res;
  }

  function parsePtsLibraryCsv(csvText) {
    var lines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length < 2) return { records: [], errors: ['CSV 文件至少需要包含表头和 1 行数据'] };
    var headers = parseCsvLine(lines[0]).map(function (h) { return h.toLowerCase(); });
    function colIdx(names) {
      for (var i = 0; i < names.length; i++) {
        var idx = headers.indexOf(names[i].toLowerCase());
        if (idx >= 0) return idx;
      }
      return -1;
    }
    var idxSys = colIdx(['systemtype', 'system', '体系类型', '体系']);
    var idxCode = colIdx(['code', '动作代码', '编码']);
    var idxCat = colIdx(['category', '类别', '动作类别']);
    var idxCond = colIdx(['condition', '条件', '条件说明']);
    var idxDist = colIdx(['distance', 'distancecm', '距离', '距离(cm)']);
    var idxTmu = colIdx(['tmu', 'tmu值']);
    var idxDesc = colIdx(['description', 'desc', '说明', '动作说明']);

    if (idxCode < 0 || idxTmu < 0) {
      return { records: [], errors: ['缺少必需列：动作代码 (code) 和 TMU (tmu)'] };
    }

    var records = [], errors = [];
    for (var r = 1; r < lines.length; r++) {
      var cols = parseCsvLine(lines[r]);
      var code = cols[idxCode] || '';
      var tmuVal = Number(cols[idxTmu]);
      if (!code || !Number.isFinite(tmuVal) || tmuVal < 0) {
        errors.push('第 ' + (r + 1) + ' 行数据无效（代码为空或 TMU 非合法数字）');
        continue;
      }
      var sys = idxSys >= 0 && cols[idxSys] ? cols[idxSys].toUpperCase() : 'CUSTOM';
      records.push({
        id: 'ptslib_' + sys.replace(/[^A-Z0-9_-]/g, '_') + '_' + code.replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + r,
        systemType: sys,
        code: code,
        category: idxCat >= 0 ? (cols[idxCat] || '') : '',
        condition: idxCond >= 0 ? (cols[idxCond] || '') : '',
        distanceCm: idxDist >= 0 ? (Number(cols[idxDist]) || 0) : 0,
        tmu: round(tmuVal, 2),
        description: idxDesc >= 0 ? (cols[idxDesc] || '') : '',
        importedAt: new Date().toISOString()
      });
    }
    return { records: records, errors: errors };
  }

  /* ================= 产线平衡分析算法 (Line Balancing) ================= */
  function calculateLineBalance(stations, options) {
    var opts = options || {};
    var list = Array.isArray(stations) ? stations : [];
    var workHoursPerDay = Math.max(0.5, Number(opts.workHoursPerDay) || 8);
    var targetDailyOutput = Math.max(0, Number(opts.targetDailyOutput) || 0);
    var targetTaktSec = Math.max(0, Number(opts.targetTaktSec) || 0);
    if (!targetTaktSec && targetDailyOutput > 0) {
      targetTaktSec = (workHoursPerDay * 3600) / targetDailyOutput;
    }

    var totalCtSec = 0;
    var totalHeadcount = 0;
    var bottleneckSec = 0;

    var items = list.map(function (st, idx) {
      var ct = Math.max(0, Number(st.cycleTimeSec) || 0);
      var hc = Math.max(1, Math.round(Number(st.headcount) || 1));
      var effCt = ct / hc;
      totalCtSec += ct;
      totalHeadcount += hc;
      if (effCt > bottleneckSec) bottleneckSec = effCt;
      return {
        seq: idx + 1,
        stationNo: String(st.stationNo || ('ST-' + String(idx + 1).padStart(2, '0'))),
        operationName: String(st.operationName || ('工序 ' + (idx + 1))),
        cycleTimeSec: round(ct, 2),
        headcount: hc,
        effectivePitchSec: round(effCt, 2),
        notes: String(st.notes || '')
      };
    });

    var stationCount = items.length;
    var lobPct = (totalHeadcount > 0 && bottleneckSec > 0)
      ? (totalCtSec / (totalHeadcount * bottleneckSec)) * 100
      : 0;
    var balanceLossPct = stationCount > 0 && bottleneckSec > 0 ? Math.max(0, 100 - lobPct) : 0;

    var sumSqDiff = 0;
    var bottlenecks = [];
    items.forEach(function (it) {
      it.isBottleneck = bottleneckSec > 0 && Math.abs(it.effectivePitchSec - round(bottleneckSec, 2)) < 0.011;
      it.utilizationPct = bottleneckSec > 0 ? round((it.effectivePitchSec / bottleneckSec) * 100, 1) : 0;
      it.idleSecPerCycle = bottleneckSec > 0 ? round(Math.max(0, bottleneckSec - it.effectivePitchSec), 2) : 0;
      it.exceedsTakt = targetTaktSec > 0 && it.effectivePitchSec > targetTaktSec + 0.001;
      if (it.isBottleneck) bottlenecks.push(it.stationNo + ' ' + it.operationName);
      sumSqDiff += it.headcount * Math.pow(Math.max(0, bottleneckSec - it.effectivePitchSec), 2);
    });

    var smoothnessIndex = Math.sqrt(sumSqDiff);
    var uph = bottleneckSec > 0 ? 3600 / bottleneckSec : 0;
    var dailyCapacity = uph * workHoursPerDay;
    var upph = totalHeadcount > 0 ? uph / totalHeadcount : 0;
    var minTheoreticalHeadcount = targetTaktSec > 0 ? Math.ceil(totalCtSec / targetTaktSec) : 0;

    return {
      stations: items,
      stationCount: stationCount,
      totalHeadcount: totalHeadcount,
      totalCtSec: round(totalCtSec, 2),
      bottleneckSec: round(bottleneckSec, 2),
      bottlenecks: bottlenecks,
      lobPct: round(lobPct, 2),
      balanceLossPct: round(balanceLossPct, 2),
      smoothnessIndex: round(smoothnessIndex, 2),
      targetTaktSec: round(targetTaktSec, 2),
      workHoursPerDay: workHoursPerDay,
      targetDailyOutput: targetDailyOutput,
      uph: round(uph, 2),
      dailyCapacity: Math.floor(dailyCapacity),
      upph: round(upph, 2),
      minTheoreticalHeadcount: minTheoreticalHeadcount,
      meetsTakt: targetTaktSec > 0 ? bottleneckSec <= targetTaktSec + 0.001 : true
    };
  }

  function compareLineBalances(beforeRes, afterRes) {
    if (!beforeRes || !afterRes) return null;
    var bottleneckDiff = round(beforeRes.bottleneckSec - afterRes.bottleneckSec, 2);
    var lobGain = round(afterRes.lobPct - beforeRes.lobPct, 2);
    var headcountSaved = beforeRes.totalHeadcount - afterRes.totalHeadcount;
    var uphGainPct = beforeRes.uph > 0 ? round(((afterRes.uph - beforeRes.uph) / beforeRes.uph) * 100, 2) : 0;
    var upphGainPct = beforeRes.upph > 0 ? round(((afterRes.upph - beforeRes.upph) / beforeRes.upph) * 100, 2) : 0;
    var dailyOutputGain = afterRes.dailyCapacity - beforeRes.dailyCapacity;
    return {
      bottleneckDiffSec: bottleneckDiff,
      lobGainPct: lobGain,
      headcountSaved: headcountSaved,
      uphGainPct: uphGainPct,
      upphGainPct: upphGainPct,
      dailyOutputGain: dailyOutputGain
    };
  }

  return {
    round: round,
    parseObservationNumbers: parseObservationNumbers,
    basicStats: basicStats,
    analyzeTimeObservations: analyzeTimeObservations,
    calculateStandardTime: calculateStandardTime,
    calculateEcrsMetrics: calculateEcrsMetrics,
    TMU_TO_SEC: TMU_TO_SEC,
    calculatePtsScheme: calculatePtsScheme,
    comparePtsSchemes: comparePtsSchemes,
    parsePtsLibraryCsv: parsePtsLibraryCsv,
    calculateLineBalance: calculateLineBalance,
    compareLineBalances: compareLineBalances
  };
});
