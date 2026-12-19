/* IE Engineer Workbench - Phase 6 OEE / DLE / UPH 与生产停机分析引擎 (UMD)
 * 功能：支持企业自定义口径的 OEE（时间稼动率×性能稼动率×良品率）、DLE（直接人工效率）、
 * UPH / UPPH 核算与加权汇总、停机柏拉图（ABC 80/20 分类、MTTR/MTBF）、
 * Excel (.xlsx) 模板生成、台账导入解析与多工作表分析报表导出。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.OeeDowntimeEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var DEFAULT_CONFIG = {
    plannedBase: 'loading',      // 'loading' (负荷时间=计划-计划停机) | 'calendar' (计划总时间)
    performanceCap: false,       // true: 性能稼动率封顶 100%; false: 允许 >100% 以暴露基准节拍偏差
    dleBase: 'net',              // 'net' (实出勤人时-异常损失人时) | 'gross' (总出勤人时)
    dleOutputBasis: 'good',      // 'good' (良品产出工时) | 'total' (总产量产出工时)
    targetOee: 85,               // OEE 目标 (%)
    targetDle: 90                // DLE 目标 (%)
  };

  var DOWNTIME_CATEGORIES = [
    '设备故障',
    '换型调机',
    '缺料待料',
    '品质异常',
    '工艺调试',
    '计划保养',
    '人员短缺',
    '其他'
  ];

  function uid(prefix) {
    return (prefix || 'p6') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function num(v, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function round(v, digits) {
    var p = Math.pow(10, digits == null ? 2 : digits);
    return Math.round((Number(v) || 0) * p) / p;
  }

  function mergeConfig(cfg) {
    var out = {};
    Object.keys(DEFAULT_CONFIG).forEach(function (k) {
      out[k] = (cfg && cfg[k] !== undefined) ? cfg[k] : DEFAULT_CONFIG[k];
    });
    return out;
  }

  /* ---------- 1. 单条生产记录 OEE / DLE / UPH 核算 ---------- */
  function calculateRecordMetrics(rec, cfg) {
    var c = mergeConfig(cfg);
    var plannedTimeMin = Math.max(0, num(rec.plannedTimeMin));
    var plannedStopMin = Math.max(0, num(rec.plannedStopMin));
    var downtimeMin = Math.max(0, num(rec.downtimeMin));
    var idealCtSec = Math.max(0, num(rec.idealCtSec));
    var stdTimeSec = Math.max(0, num(rec.stdTimeSec) || idealCtSec);
    var totalOutput = Math.max(0, num(rec.totalOutput));
    var goodOutput = rec.goodOutput !== undefined && rec.goodOutput !== null && rec.goodOutput !== ''
      ? Math.max(0, Math.min(totalOutput || Infinity, num(rec.goodOutput)))
      : Math.max(0, totalOutput - Math.max(0, num(rec.defectQty)));
    var defectQty = Math.max(0, totalOutput - goodOutput);
    var operators = Math.max(0, num(rec.operators));
    var attendanceHours = Math.max(0, num(rec.attendanceHours) || (plannedTimeMin / 60));
    var lossHours = Math.max(0, num(rec.lossHours));

    var loadingTimeMin = c.plannedBase === 'calendar'
      ? plannedTimeMin
      : Math.max(0, plannedTimeMin - plannedStopMin);
    var operatingTimeMin = Math.max(0, loadingTimeMin - downtimeMin);

    var availability = loadingTimeMin > 0 ? (operatingTimeMin / loadingTimeMin) : 0;
    var netRunTimeMin = (totalOutput * idealCtSec) / 60;
    var performanceRaw = (operatingTimeMin > 0 && idealCtSec > 0) ? (netRunTimeMin / operatingTimeMin) : 0;
    var performance = c.performanceCap ? Math.min(1, performanceRaw) : performanceRaw;
    var quality = totalOutput > 0 ? (goodOutput / totalOutput) : 0;
    var oee = availability * performance * quality;
    var valuableTimeMin = (goodOutput * idealCtSec) / 60;

    var dleOutputQty = c.dleOutputBasis === 'total' ? totalOutput : goodOutput;
    var earnedHours = (dleOutputQty * stdTimeSec) / 3600;
    var grossLaborHours = operators * attendanceHours;
    var inputHours = c.dleBase === 'net' ? Math.max(0, grossLaborHours - lossHours) : grossLaborHours;
    var dle = inputHours > 0 ? (earnedHours / inputHours) : 0;

    var uph = operatingTimeMin > 0 ? (goodOutput / (operatingTimeMin / 60)) : 0;
    var upph = inputHours > 0 ? (goodOutput / inputHours) : 0;

    return {
      loadingTimeMin: round(loadingTimeMin, 2),
      operatingTimeMin: round(operatingTimeMin, 2),
      netRunTimeMin: round(netRunTimeMin, 2),
      valuableTimeMin: round(valuableTimeMin, 2),
      totalOutput: totalOutput,
      goodOutput: goodOutput,
      defectQty: defectQty,
      availabilityPct: round(availability * 100, 2),
      performancePct: round(performance * 100, 2),
      performanceRawPct: round(performanceRaw * 100, 2),
      qualityPct: round(quality * 100, 2),
      oeePct: round(oee * 100, 2),
      earnedHours: round(earnedHours, 2),
      grossLaborHours: round(grossLaborHours, 2),
      inputHours: round(inputHours, 2),
      dlePct: round(dle * 100, 2),
      uph: round(uph, 2),
      upph: round(upph, 2)
    };
  }

  /* ---------- 2. 多条生产台账加权汇总（严禁简单算术平均百分比） ---------- */
  function aggregateBucket(records, cfg) {
    var c = mergeConfig(cfg);
    var sumPlanned = 0, sumPlannedStop = 0, sumLoading = 0, sumDowntime = 0, sumOperating = 0;
    var sumNetRun = 0, sumValuable = 0;
    var sumTotalOut = 0, sumGoodOut = 0, sumDefect = 0;
    var sumEarnedH = 0, sumInputH = 0, sumGrossH = 0;

    (records || []).forEach(function (rec) {
      var m = calculateRecordMetrics(rec, c);
      sumPlanned += Math.max(0, num(rec.plannedTimeMin));
      sumPlannedStop += Math.max(0, num(rec.plannedStopMin));
      sumLoading += m.loadingTimeMin;
      sumDowntime += Math.max(0, num(rec.downtimeMin));
      sumOperating += m.operatingTimeMin;
      sumNetRun += m.netRunTimeMin;
      sumValuable += m.valuableTimeMin;
      sumTotalOut += m.totalOutput;
      sumGoodOut += m.goodOutput;
      sumDefect += m.defectQty;
      sumEarnedH += m.earnedHours;
      sumInputH += m.inputHours;
      sumGrossH += m.grossLaborHours;
    });

    var availability = sumLoading > 0 ? (sumOperating / sumLoading) : 0;
    var performanceRaw = sumOperating > 0 ? (sumNetRun / sumOperating) : 0;
    var performance = c.performanceCap ? Math.min(1, performanceRaw) : performanceRaw;
    var quality = sumTotalOut > 0 ? (sumGoodOut / sumTotalOut) : 0;
    var oee = availability * performance * quality;
    var dle = sumInputH > 0 ? (sumEarnedH / sumInputH) : 0;
    var uph = sumOperating > 0 ? (sumGoodOut / (sumOperating / 60)) : 0;
    var upph = sumInputH > 0 ? (sumGoodOut / sumInputH) : 0;

    return {
      count: (records || []).length,
      plannedTimeMin: round(sumPlanned, 2),
      plannedStopMin: round(sumPlannedStop, 2),
      loadingTimeMin: round(sumLoading, 2),
      downtimeMin: round(sumDowntime, 2),
      operatingTimeMin: round(sumOperating, 2),
      netRunTimeMin: round(sumNetRun, 2),
      valuableTimeMin: round(sumValuable, 2),
      totalOutput: sumTotalOut,
      goodOutput: sumGoodOut,
      defectQty: sumDefect,
      availabilityPct: round(availability * 100, 2),
      performancePct: round(performance * 100, 2),
      qualityPct: round(quality * 100, 2),
      oeePct: round(oee * 100, 2),
      earnedHours: round(sumEarnedH, 2),
      grossLaborHours: round(sumGrossH, 2),
      inputHours: round(sumInputH, 2),
      dlePct: round(dle * 100, 2),
      uph: round(uph, 2),
      upph: round(upph, 2),
      losses: {
        plannedStopMin: round(sumPlannedStop, 2),
        downtimeLossMin: round(Math.max(0, sumLoading - sumOperating), 2),
        speedLossMin: round(Math.max(0, sumOperating - sumNetRun), 2),
        qualityLossMin: round(Math.max(0, sumNetRun - sumValuable), 2)
      }
    };
  }

  function aggregateOeeLogs(logs, cfg) {
    var c = mergeConfig(cfg);
    var list = Array.isArray(logs) ? logs : [];
    var overall = aggregateBucket(list, c);

    var dateGroups = Object.create(null);
    var lineGroups = Object.create(null);
    list.forEach(function (rec) {
      var d = String(rec.date || '未知日期').slice(0, 10);
      var l = String(rec.lineName || '未指定产线').trim() || '未指定产线';
      if (!dateGroups[d]) dateGroups[d] = [];
      dateGroups[d].push(rec);
      if (!lineGroups[l]) lineGroups[l] = [];
      lineGroups[l].push(rec);
    });

    var byDate = Object.keys(dateGroups).sort().map(function (d) {
      var b = aggregateBucket(dateGroups[d], c);
      b.date = d;
      return b;
    });

    var byLine = Object.keys(lineGroups).sort().map(function (l) {
      var b = aggregateBucket(lineGroups[l], c);
      b.lineName = l;
      return b;
    });

    return {
      config: c,
      overall: overall,
      byDate: byDate,
      byLine: byLine
    };
  }

  /* ---------- 3. 停机原因柏拉图与趋势分析 ---------- */
  function buildParetoItems(records, keyFn) {
    var map = Object.create(null);
    var totalMin = 0;
    var totalCount = 0;

    (records || []).forEach(function (rec) {
      var key = String(keyFn(rec) || '未分类').trim() || '未分类';
      var dur = Math.max(0, num(rec.durationMin));
      if (!map[key]) {
        map[key] = { key: key, category: rec.category || key, count: 0, durationMin: 0 };
      }
      map[key].count += 1;
      map[key].durationMin += dur;
      totalMin += dur;
      totalCount += 1;
    });

    var items = Object.keys(map).map(function (k) {
      var it = map[k];
      return {
        key: it.key,
        category: it.category,
        count: it.count,
        durationMin: round(it.durationMin, 2),
        mttrMin: it.count > 0 ? round(it.durationMin / it.count, 2) : 0,
        sharePct: totalMin > 0 ? round((it.durationMin / totalMin) * 100, 2) : 0
      };
    }).sort(function (a, b) {
      return b.durationMin !== a.durationMin ? (b.durationMin - a.durationMin) : (b.count - a.count);
    });

    var cumMin = 0;
    items.forEach(function (it, idx) {
      var prevCumPct = totalMin > 0 ? (cumMin / totalMin) * 100 : 0;
      cumMin += it.durationMin;
      it.cumPct = totalMin > 0 ? round((cumMin / totalMin) * 100, 2) : 0;
      // ABC 分类：首项或累计未超过 80% 划为 A 类（关键少数）
      if (idx === 0 || prevCumPct < 80) it.abcClass = 'A';
      else if (prevCumPct < 95) it.abcClass = 'B';
      else it.abcClass = 'C';
    });

    return {
      totalDurationMin: round(totalMin, 2),
      totalCount: totalCount,
      items: items
    };
  }

  function analyzeDowntimeRecords(records, opts) {
    var list = Array.isArray(records) ? records : [];
    var totalOperatingMin = Math.max(0, num(opts && opts.totalOperatingMin));
    var byCategory = buildParetoItems(list, function (r) { return r.category || '其他'; });
    var byReason = buildParetoItems(list, function (r) {
      return (r.reason && String(r.reason).trim()) ? String(r.reason).trim() : (r.category || '未说明原因');
    });

    var dateMap = Object.create(null);
    var lineMap = Object.create(null);
    list.forEach(function (r) {
      var d = String(r.date || '未知日期').slice(0, 10);
      var l = String(r.lineName || '未指定产线').trim() || '未指定产线';
      var dur = Math.max(0, num(r.durationMin));
      if (!dateMap[d]) dateMap[d] = { date: d, count: 0, durationMin: 0 };
      dateMap[d].count += 1;
      dateMap[d].durationMin += dur;
      if (!lineMap[l]) lineMap[l] = { lineName: l, count: 0, durationMin: 0 };
      lineMap[l].count += 1;
      lineMap[l].durationMin += dur;
    });

    var byDate = Object.keys(dateMap).sort().map(function (d) {
      return { date: d, count: dateMap[d].count, durationMin: round(dateMap[d].durationMin, 2) };
    });
    var byLine = Object.keys(lineMap).map(function (l) {
      return { lineName: l, count: lineMap[l].count, durationMin: round(lineMap[l].durationMin, 2) };
    }).sort(function (a, b) { return b.durationMin - a.durationMin; });

    var totalCount = byCategory.totalCount;
    var totalDurationMin = byCategory.totalDurationMin;
    var mttrMin = totalCount > 0 ? round(totalDurationMin / totalCount, 2) : 0;
    var mtbfMin = (totalCount > 0 && totalOperatingMin > 0) ? round(totalOperatingMin / totalCount, 2) : null;
    var aClassCount = byCategory.items.filter(function (i) { return i.abcClass === 'A'; }).length;

    return {
      totalDurationMin: totalDurationMin,
      totalDurationHours: round(totalDurationMin / 60, 2),
      totalCount: totalCount,
      mttrMin: mttrMin,
      mtbfMin: mtbfMin,
      topCategory: byCategory.items[0] || null,
      topReason: byReason.items[0] || null,
      aClassCount: aClassCount,
      byCategory: byCategory.items,
      byReason: byReason.items,
      byDate: byDate,
      byLine: byLine
    };
  }

  /* ---------- 4. Excel (.xlsx) 模板、解析与分析报表导出 ---------- */
  function cellStr(val) {
    if (val == null) return '';
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    if (typeof val === 'object') {
      if (val.result != null) return String(val.result).trim();
      if (Array.isArray(val.richText)) return val.richText.map(function (t) { return t.text || ''; }).join('').trim();
      if (val.text != null) return String(val.text).trim();
    }
    return String(val).trim();
  }

  function matchHeader(headers, patterns) {
    for (var i = 0; i < headers.length; i++) {
      var h = headers[i];
      if (!h) continue;
      for (var p = 0; p < patterns.length; p++) {
        if (patterns[p].test(h)) return i;
      }
    }
    return -1;
  }

  function parseProductionLogsFromWorkbook(arrayBuffer, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var wb = new ExcelJS.Workbook();
    return wb.xlsx.load(arrayBuffer).then(function () {
      var ws = wb.worksheets[0];
      if (!ws) return { records: [], errors: ['工作簿中未找到工作表'] };
      var headers = [];
      ws.getRow(1).eachCell({ includeEmpty: true }, function (cell, colNumber) {
        headers[colNumber - 1] = cellStr(cell.value);
      });

      var idx = {
        date: matchHeader(headers, [/日期|Date/i]),
        shift: matchHeader(headers, [/班次|Shift/i]),
        lineName: matchHeader(headers, [/产线|线体|Line/i]),
        productPn: matchHeader(headers, [/料号|产品编码|PN/i]),
        productName: matchHeader(headers, [/产品名称|品名|Product/i]),
        plannedTimeMin: matchHeader(headers, [/计划时间|班次时间|Planned/i]),
        plannedStopMin: matchHeader(headers, [/计划停机|Planned\s*Stop/i]),
        downtimeMin: matchHeader(headers, [/非计划停机|异常停机|停机时长|停机时间|Downtime/i]),
        idealCtSec: matchHeader(headers, [/理论节拍|理想节拍|Ideal\s*CT|CT/i]),
        stdTimeSec: matchHeader(headers, [/标准工时|单件工时|Std/i]),
        totalOutput: matchHeader(headers, [/总产量|实际产量|投入数|Total\s*Out/i]),
        goodOutput: matchHeader(headers, [/良品数|合格数|Good/i]),
        defectQty: matchHeader(headers, [/不良数|次品数|Defect/i]),
        operators: matchHeader(headers, [/人数|出勤人数|直接人工|Operators/i]),
        attendanceHours: matchHeader(headers, [/出勤时长|人均工时|Attendance/i]),
        lossHours: matchHeader(headers, [/异常损失工时|非生产工时|Loss\s*Hours/i])
      };

      var records = [];
      var errors = [];
      var now = new Date().toISOString();
      ws.eachRow({ includeEmpty: false }, function (row, rowNumber) {
        if (rowNumber === 1) return;
        function get(k) {
          var ci = idx[k];
          return ci >= 0 ? cellStr(row.getCell(ci + 1).value) : '';
        }
        var date = get('date');
        var lineName = get('lineName');
        var totalOut = num(get('totalOutput'), NaN);
        if (!date && !lineName && !Number.isFinite(totalOut)) return;
        if (!date) {
          errors.push('第 ' + rowNumber + ' 行缺少日期，已跳过');
          return;
        }
        var totalOutput = Math.max(0, num(get('totalOutput'), 0));
        var goodRaw = get('goodOutput');
        var defectRaw = get('defectQty');
        var goodOutput = goodRaw !== '' ? Math.max(0, num(goodRaw, 0)) : Math.max(0, totalOutput - Math.max(0, num(defectRaw, 0)));
        var plannedTimeMin = Math.max(0, num(get('plannedTimeMin'), 480));
        records.push({
          id: uid('plog'),
          date: date.slice(0, 10),
          shift: get('shift') || '白班',
          lineName: lineName || '默认产线',
          productId: '',
          productPn: get('productPn'),
          productName: get('productName'),
          plannedTimeMin: plannedTimeMin,
          plannedStopMin: Math.max(0, num(get('plannedStopMin'), 0)),
          downtimeMin: Math.max(0, num(get('downtimeMin'), 0)),
          idealCtSec: Math.max(0, num(get('idealCtSec'), 0)),
          stdTimeSec: Math.max(0, num(get('stdTimeSec'), 0)),
          totalOutput: totalOutput,
          goodOutput: goodOutput,
          defectQty: Math.max(0, totalOutput - goodOutput),
          operators: Math.max(0, num(get('operators'), 1)),
          attendanceHours: Math.max(0, num(get('attendanceHours'), plannedTimeMin / 60)),
          lossHours: Math.max(0, num(get('lossHours'), 0)),
          createdAt: now,
          updatedAt: now
        });
      });

      return { records: records, errors: errors };
    });
  }

  function parseDowntimeFromWorkbook(arrayBuffer, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var wb = new ExcelJS.Workbook();
    return wb.xlsx.load(arrayBuffer).then(function () {
      var ws = wb.worksheets[0];
      if (!ws) return { records: [], errors: ['工作簿中未找到工作表'] };
      var headers = [];
      ws.getRow(1).eachCell({ includeEmpty: true }, function (cell, colNumber) {
        headers[colNumber - 1] = cellStr(cell.value);
      });

      var idx = {
        date: matchHeader(headers, [/日期|Date/i]),
        shift: matchHeader(headers, [/班次|Shift/i]),
        lineName: matchHeader(headers, [/产线|线体|Line/i]),
        stationName: matchHeader(headers, [/工位|设备|Station|Machine/i]),
        category: matchHeader(headers, [/停机大类|分类|类别|Category/i]),
        reason: matchHeader(headers, [/停机原因|故障描述|原因|Reason/i]),
        durationMin: matchHeader(headers, [/停机时长|时长|分钟|Duration/i]),
        ownerDept: matchHeader(headers, [/责任部门|责任人|Dept|Owner/i]),
        action: matchHeader(headers, [/处理措施|改善对策|备注|Action/i])
      };

      var records = [];
      var errors = [];
      var now = new Date().toISOString();
      ws.eachRow({ includeEmpty: false }, function (row, rowNumber) {
        if (rowNumber === 1) return;
        function get(k) {
          var ci = idx[k];
          return ci >= 0 ? cellStr(row.getCell(ci + 1).value) : '';
        }
        var date = get('date');
        var dur = num(get('durationMin'), NaN);
        if (!date && !Number.isFinite(dur)) return;
        if (!Number.isFinite(dur) || dur <= 0) {
          errors.push('第 ' + rowNumber + ' 行停机时长无效，已跳过');
          return;
        }
        records.push({
          id: uid('dt'),
          date: (date || now.slice(0, 10)).slice(0, 10),
          shift: get('shift') || '白班',
          lineName: get('lineName') || '默认产线',
          stationName: get('stationName'),
          category: get('category') || '其他',
          reason: get('reason') || get('category') || '未说明',
          durationMin: round(dur, 2),
          ownerDept: get('ownerDept'),
          action: get('action'),
          createdAt: now,
          updatedAt: now
        });
      });

      return { records: records, errors: errors };
    });
  }

  function buildProductionTemplateBuffer(ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('生产台账导入模板');
    ws.addRow([
      '日期', '班次', '产线', '料号', '产品名称',
      '计划时间(分)', '计划停机(分)', '非计划停机(分)',
      '理论节拍(s)', '标准工时(s)', '总产量', '良品数',
      '出勤人数', '出勤时长(h)', '异常损失工时(h)'
    ]);
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach(function (c) { c.width = 16; });
    return wb.xlsx.writeBuffer();
  }

  function buildDowntimeTemplateBuffer(ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('停机明细导入模板');
    ws.addRow([
      '日期', '班次', '产线', '工位', '停机大类', '停机原因', '停机时长(分)', '责任部门', '处理措施'
    ]);
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach(function (c) { c.width = 18; });
    return wb.xlsx.writeBuffer();
  }

  function exportOeeReportWorkbook(logs, agg, cfg, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var c = mergeConfig(cfg);
    var wb = new ExcelJS.Workbook();
    wb.creator = 'IE Engineer Workbench';

    var wsSum = wb.addWorksheet('OEE-DLE汇总');
    wsSum.addRow(['指标名称', '数值', '计算口径说明']);
    wsSum.getRow(1).font = { bold: true };
    var ov = agg.overall;
    wsSum.addRow(['OEE (%)', ov.oeePct, '时间稼动率 × 性能稼动率 × 良品率']);
    wsSum.addRow(['时间稼动率 A (%)', ov.availabilityPct, c.plannedBase === 'calendar' ? '运行时间 / 计划总时间' : '运行时间 / 负荷时间']);
    wsSum.addRow(['性能稼动率 P (%)', ov.performancePct, c.performanceCap ? '净运行时间 / 运行时间（封顶100%）' : '净运行时间 / 运行时间（不封顶）']);
    wsSum.addRow(['良品率 Q (%)', ov.qualityPct, '良品数 / 总产量']);
    wsSum.addRow(['DLE 直接人工效率 (%)', ov.dlePct, c.dleBase === 'net' ? '产出标准工时 / 净投入人时' : '产出标准工时 / 总出勤人时']);
    wsSum.addRow(['UPH (件/小时)', ov.uph, '良品数 / 实际运行小时']);
    wsSum.addRow(['UPPH (件/人·小时)', ov.upph, '良品数 / 投入人时']);
    wsSum.addRow(['总产量 / 良品数 / 不良数', ov.totalOutput + ' / ' + ov.goodOutput + ' / ' + ov.defectQty, '加权汇总']);
    wsSum.columns = [{ width: 24 }, { width: 22 }, { width: 40 }];

    var wsDetail = wb.addWorksheet('生产台账明细');
    wsDetail.addRow([
      '日期', '班次', '产线', '料号', '负荷时间(分)', '运行时间(分)', '停机(分)',
      '总产量', '良品数', '时间稼动率%', '性能稼动率%', '良品率%', 'OEE%', 'DLE%', 'UPH', 'UPPH'
    ]);
    wsDetail.getRow(1).font = { bold: true };
    (logs || []).forEach(function (rec) {
      var m = calculateRecordMetrics(rec, c);
      wsDetail.addRow([
        rec.date, rec.shift, rec.lineName, rec.productPn || '-',
        m.loadingTimeMin, m.operatingTimeMin, num(rec.downtimeMin),
        m.totalOutput, m.goodOutput, m.availabilityPct, m.performancePct, m.qualityPct,
        m.oeePct, m.dlePct, m.uph, m.upph
      ]);
    });
    wsDetail.columns.forEach(function (col) { col.width = 14; });

    return wb.xlsx.writeBuffer();
  }

  function exportDowntimeReportWorkbook(records, analysis, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) return Promise.reject(new Error('ExcelJS 组件未加载'));
    var wb = new ExcelJS.Workbook();
    wb.creator = 'IE Engineer Workbench';

    var wsPareto = wb.addWorksheet('停机柏拉图分析');
    wsPareto.addRow(['排名', '停机大类', 'ABC分类', '停机次数', '总停机时长(分)', '占比%', '累计占比%', 'MTTR(分/次)']);
    wsPareto.getRow(1).font = { bold: true };
    (analysis.byCategory || []).forEach(function (it, i) {
      wsPareto.addRow([i + 1, it.key, it.abcClass + '类', it.count, it.durationMin, it.sharePct, it.cumPct, it.mttrMin]);
    });
    wsPareto.columns.forEach(function (col) { col.width = 15; });

    var wsDetail = wb.addWorksheet('停机明细台账');
    wsDetail.addRow(['日期', '班次', '产线', '工位', '停机大类', '停机原因', '停机时长(分)', '责任部门', '处理措施']);
    wsDetail.getRow(1).font = { bold: true };
    (records || []).forEach(function (r) {
      wsDetail.addRow([r.date, r.shift, r.lineName, r.stationName || '', r.category, r.reason, num(r.durationMin), r.ownerDept || '', r.action || '']);
    });
    wsDetail.columns.forEach(function (col) { col.width = 16; });

    return wb.xlsx.writeBuffer();
  }

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    DOWNTIME_CATEGORIES: DOWNTIME_CATEGORIES,
    uid: uid,
    mergeConfig: mergeConfig,
    calculateRecordMetrics: calculateRecordMetrics,
    aggregateOeeLogs: aggregateOeeLogs,
    analyzeDowntimeRecords: analyzeDowntimeRecords,
    parseProductionLogsFromWorkbook: parseProductionLogsFromWorkbook,
    parseDowntimeFromWorkbook: parseDowntimeFromWorkbook,
    buildProductionTemplateBuffer: buildProductionTemplateBuffer,
    buildDowntimeTemplateBuffer: buildDowntimeTemplateBuffer,
    exportOeeReportWorkbook: exportOeeReportWorkbook,
    exportDowntimeReportWorkbook: exportDowntimeReportWorkbook
  };
});
