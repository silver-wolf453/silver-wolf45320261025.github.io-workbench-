/* IE Engineer Workbench - Phase 6 OEE / DLE / UPH 数据分析模块 (#oee-analysis)
 * 功能：生产台账 CRUD 与 Excel 批量导入、企业自定义计算口径持久化 (system_meta)、
 * 加权 OEE/DLE/UPH/UPPH 核算、SVG 趋势图与时间损失瀑布图、多表 Excel 与 A4 PDF 报表导出。
 */
(function (root) {
  var _logs = [];
  var _config = null;
  var _filterLine = '';
  var _filterFrom = '';
  var _filterTo = '';
  var _showConfig = false;
  var _showForm = false;
  var _editingId = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function eng() {
    return root.OeeDowntimeEngine;
  }

  function ensureExcelJsLib() {
    if (typeof root.ensureExcelJS === 'function') return root.ensureExcelJS();
    if (root.ExcelJS) return Promise.resolve(root.ExcelJS);
    return Promise.reject(new Error('ExcelJS 组件未加载'));
  }

  function downloadBlob(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function loadData() {
    if (!root.IEDB) return Promise.resolve();
    return Promise.all([
      root.IEDB.getAll('production_logs'),
      root.IEDB.getMeta('oee_calc_config', null)
    ]).then(function (res) {
      _logs = (res[0] || []).sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || ''));
      });
      _config = eng().mergeConfig(res[1]);
    });
  }

  function getFilteredLogs() {
    return _logs.filter(function (r) {
      if (_filterLine && r.lineName !== _filterLine) return false;
      if (_filterFrom && String(r.date || '') < _filterFrom) return false;
      if (_filterTo && String(r.date || '') > _filterTo) return false;
      return true;
    });
  }

  /* ---------- SVG 图表：趋势图 ---------- */
  function renderTrendSvg(byDate, cfg) {
    if (!byDate || !byDate.length) {
      return '<div style="padding:36px;text-align:center;color:#64748b;font-size:13px;">录入或导入生产台账后自动生成 OEE / DLE 日趋势图</div>';
    }
    var W = 680, H = 240, padL = 44, padR = 20, padT = 20, padB = 34;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var maxY = 110;
    byDate.forEach(function (d) {
      maxY = Math.max(maxY, d.oeePct, d.dlePct, d.availabilityPct, d.performancePct);
    });
    maxY = Math.ceil(maxY / 10) * 10;

    function xPos(i) {
      if (byDate.length === 1) return padL + plotW / 2;
      return padL + (i / (byDate.length - 1)) * plotW;
    }
    function yPos(v) {
      return padT + plotH - (Math.max(0, Math.min(maxY, v)) / maxY) * plotH;
    }
    function polyline(key, color, width) {
      var pts = byDate.map(function (d, i) { return xPos(i).toFixed(1) + ',' + yPos(d[key]).toFixed(1); }).join(' ');
      var dots = byDate.map(function (d, i) {
        return '<circle cx="' + xPos(i).toFixed(1) + '" cy="' + yPos(d[key]).toFixed(1) + '" r="3.2" fill="' + color + '"><title>' + esc(d.date) + ': ' + d[key] + '%</title></circle>';
      }).join('');
      return '<polyline fill="none" stroke="' + color + '" stroke-width="' + (width || 2) + '" points="' + pts + '"/>' + dots;
    }

    var grid = '';
    for (var g = 0; g <= 5; g++) {
      var val = Math.round((maxY / 5) * g);
      var y = yPos(val).toFixed(1);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="#e2e8f0" stroke-width="1"/>' +
        '<text x="' + (padL - 6) + '" y="' + (Number(y) + 4) + '" text-anchor="end" font-size="10" fill="#64748b">' + val + '%</text>';
    }

    var targetY = yPos(cfg.targetOee || 85).toFixed(1);
    var targetLine = '<line x1="' + padL + '" y1="' + targetY + '" x2="' + (W - padR) + '" y2="' + targetY + '" stroke="#dc2626" stroke-dasharray="4,4" stroke-width="1.2"/>' +
      '<text x="' + (W - padR - 2) + '" y="' + (Number(targetY) - 4) + '" text-anchor="end" font-size="10" fill="#dc2626">目标 OEE ' + (cfg.targetOee || 85) + '%</text>';

    var xLabels = '';
    var step = Math.max(1, Math.ceil(byDate.length / 8));
    byDate.forEach(function (d, i) {
      if (i % step === 0 || i === byDate.length - 1) {
        xLabels += '<text x="' + xPos(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10" fill="#64748b">' + esc(d.date.slice(5)) + '</text>';
      }
    });

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' +
      grid + targetLine +
      polyline('availabilityPct', '#94a3b8', 1.4) +
      polyline('dlePct', '#10b981', 2.2) +
      polyline('oeePct', '#2563eb', 2.6) +
      xLabels +
    '</svg>' +
    '<div style="display:flex;gap:14px;justify-content:center;font-size:11px;color:#475569;margin-top:4px;">' +
      '<span><b style="color:#2563eb;">●</b> OEE</span>' +
      '<span><b style="color:#10b981;">●</b> DLE</span>' +
      '<span><b style="color:#94a3b8;">●</b> 时间稼动率 A</span>' +
      '<span><b style="color:#dc2626;">---</b> 目标线</span>' +
    '</div>';
  }

  /* ---------- SVG 图表：时间损失瀑布条形图 ---------- */
  function renderLossWaterfallSvg(ov) {
    if (!ov || !ov.count || ov.plannedTimeMin <= 0) {
      return '<div style="padding:36px;text-align:center;color:#64748b;font-size:13px;">暂无时间结构数据</div>';
    }
    var items = [
      { label: '计划时间', val: ov.plannedTimeMin, color: '#475569' },
      { label: '负荷时间', val: ov.loadingTimeMin, color: '#3b82f6' },
      { label: '实际运行', val: ov.operatingTimeMin, color: '#0ea5e9' },
      { label: '净运行时间', val: ov.netRunTimeMin, color: '#14b8a6' },
      { label: '价值稼动', val: ov.valuableTimeMin, color: '#16a34a' }
    ];
    var maxV = Math.max(1, ov.plannedTimeMin, ov.netRunTimeMin);
    var W = 420, rowH = 38, padL = 78, padR = 72, H = items.length * rowH + 16;
    var barW = W - padL - padR;

    var rows = items.map(function (it, idx) {
      var y = 10 + idx * rowH;
      var w = Math.max(2, (it.val / maxV) * barW);
      var pct = Math.round((it.val / maxV) * 100);
      return '<text x="' + (padL - 8) + '" y="' + (y + 18) + '" text-anchor="end" font-size="11" fill="#334155">' + it.label + '</text>' +
        '<rect x="' + padL + '" y="' + (y + 4) + '" width="' + w.toFixed(1) + '" height="20" rx="4" fill="' + it.color + '"/>' +
        '<text x="' + (padL + w + 6).toFixed(1) + '" y="' + (y + 18) + '" font-size="11" fill="#0f172a">' + it.val + 'm (' + pct + '%)</text>';
    }).join('');

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' + rows + '</svg>' +
      '<div style="font-size:11px;color:#64748b;margin-top:6px;">停机损失：<b>' + ov.losses.downtimeLossMin + 'm</b> ｜ 速度损失：<b>' + ov.losses.speedLossMin + 'm</b> ｜ 质量损失：<b>' + ov.losses.qualityLossMin + 'm</b></div>';
  }

  function exportPdfReport(filtered, agg) {
    var ov = agg.overall;
    var rows = filtered.map(function (r) {
      var m = eng().calculateRecordMetrics(r, _config);
      return '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.shift) + '</td><td>' + esc(r.lineName) + '</td><td>' + esc(r.productPn || '-') + '</td>' +
        '<td>' + m.loadingTimeMin + '</td><td>' + m.operatingTimeMin + '</td><td>' + m.goodOutput + '/' + m.totalOutput + '</td>' +
        '<td>' + m.availabilityPct + '%</td><td>' + m.performancePct + '%</td><td>' + m.qualityPct + '%</td>' +
        '<td><strong>' + m.oeePct + '%</strong></td><td><strong>' + m.dlePct + '%</strong></td><td>' + m.uph + '</td><td>' + m.upph + '</td></tr>';
    }).join('');

    var html = '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>OEE/DLE/UPH 分析报表</title>' +
      '<style>@page{size:A4 landscape;margin:10mm}body{font-family:"Microsoft YaHei",Arial,sans-serif;font-size:11px;color:#0f172a;margin:0;padding:10px}' +
      'h1{font-size:16px;margin:0 0 6px}.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:10px 0}' +
      '.kpi{border:1px solid #cbd5e1;border-radius:6px;padding:8px}.kpi span{display:block;font-size:10px;color:#64748b}.kpi b{font-size:16px}' +
      'table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #94a3b8;padding:4px 6px;text-align:center}th{background:#f1f5f9}</style></head><body>' +
      '<h1>生产效率 OEE / DLE / UPH 综合分析报表</h1>' +
      '<div style="color:#475569;">统计记录：' + filtered.length + ' 条 ｜ 导出日期：' + new Date().toISOString().slice(0, 10) + ' ｜ 口径：' +
      (_config.plannedBase === 'calendar' ? '计划总时间' : '负荷时间') + ' / DLE-' + (_config.dleBase === 'net' ? '净人时' : '总出勤') + '</div>' +
      '<div class="kpis">' +
        '<div class="kpi"><span>综合 OEE</span><b>' + ov.oeePct + '%</b></div>' +
        '<div class="kpi"><span>A × P × Q</span><b>' + ov.availabilityPct + '% × ' + ov.performancePct + '% × ' + ov.qualityPct + '%</b></div>' +
        '<div class="kpi"><span>直接人工效率 DLE</span><b>' + ov.dlePct + '%</b></div>' +
        '<div class="kpi"><span>平均 UPH / UPPH</span><b>' + ov.uph + ' / ' + ov.upph + '</b></div>' +
        '<div class="kpi"><span>总良品 / 总产量</span><b>' + ov.goodOutput + ' / ' + ov.totalOutput + '</b></div>' +
      '</div>' +
      '<table><thead><tr><th>日期</th><th>班次</th><th>产线</th><th>料号</th><th>负荷(m)</th><th>运行(m)</th><th>良品/总产</th><th>A%</th><th>P%</th><th>Q%</th><th>OEE%</th><th>DLE%</th><th>UPH</th><th>UPPH</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<script>window.onload=function(){window.print();};<\/script></body></html>';

    var win = window.open('', '_blank');
    if (win) { win.document.open(); win.document.write(html); win.document.close(); }
    else notify('浏览器拦截了打印弹窗，请允许弹窗后重试');
  }

  function renderView() {
    var view = document.getElementById('view-oee-analysis');
    if (!view) return;
    loadData().then(function () { renderShell(view); });
  }

  function renderShell(view) {
    var filtered = getFilteredLogs();
    var agg = eng().aggregateOeeLogs(filtered, _config);
    var ov = agg.overall;

    var linesSet = {};
    _logs.forEach(function (r) { if (r.lineName) linesSet[r.lineName] = true; });
    var lineOpts = '<option value="">全部产线</option>' + Object.keys(linesSet).sort().map(function (l) {
      return '<option value="' + esc(l) + '"' + (_filterLine === l ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');

    var oeeColor = ov.oeePct >= _config.targetOee ? '#16a34a' : (ov.oeePct >= _config.targetOee - 10 ? '#d97706' : '#dc2626');
    var dleColor = ov.dlePct >= _config.targetDle ? '#16a34a' : (ov.dlePct >= _config.targetDle - 10 ? '#d97706' : '#dc2626');

    var configHtml = _showConfig
      ? '<div style="margin-top:12px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;">' +
          '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">企业 OEE / DLE 计算口径配置（实时生效并持久化）</div>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;font-size:12px;">' +
            '<label>OEE 时间分母<select id="oeeCfgBase" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' +
              '<option value="loading"' + (_config.plannedBase === 'loading' ? ' selected' : '') + '>负荷时间 (计划时间 − 计划停机)</option>' +
              '<option value="calendar"' + (_config.plannedBase === 'calendar' ? ' selected' : '') + '>班次计划总时间</option>' +
            '</select></label>' +
            '<label>性能稼动率上限<select id="oeeCfgCap" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' +
              '<option value="0"' + (!_config.performanceCap ? ' selected' : '') + '>不封顶（暴露节拍失真）</option>' +
              '<option value="1"' + (_config.performanceCap ? ' selected' : '') + '>封顶 100%</option>' +
            '</select></label>' +
            '<label>DLE 投入人时口径<select id="oeeCfgDleBase" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' +
              '<option value="net"' + (_config.dleBase === 'net' ? ' selected' : '') + '>净投入人时 (扣除异常损失)</option>' +
              '<option value="gross"' + (_config.dleBase === 'gross' ? ' selected' : '') + '>总出勤人时 (人数×出勤)</option>' +
            '</select></label>' +
            '<label>DLE 产出工时口径<select id="oeeCfgDleOut" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' +
              '<option value="good"' + (_config.dleOutputBasis === 'good' ? ' selected' : '') + '>仅计良品产出</option>' +
              '<option value="total"' + (_config.dleOutputBasis === 'total' ? ' selected' : '') + '>计入总产量</option>' +
            '</select></label>' +
            '<label>OEE 目标 (%)<input type="number" id="oeeCfgTargetOee" value="' + esc(_config.targetOee) + '" min="1" max="100" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
            '<label>DLE 目标 (%)<input type="number" id="oeeCfgTargetDle" value="' + esc(_config.targetDle) + '" min="1" max="150" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">' +
            '<button type="button" class="btn sm" id="oeeCfgCancel">收起</button>' +
            '<button type="button" class="btn primary sm" id="oeeCfgSave">保存口径配置</button>' +
          '</div>' +
        '</div>'
      : '';

    var formHtml = _showForm ? renderLogForm() : '';

    var rowsHtml = filtered.length
      ? filtered.map(function (r) {
          var m = eng().calculateRecordMetrics(r, _config);
          return '<tr>' +
            '<td>' + esc(r.date) + '</td>' +
            '<td>' + esc(r.shift) + '</td>' +
            '<td>' + esc(r.lineName) + '</td>' +
            '<td>' + esc(r.productPn || '-') + '</td>' +
            '<td>' + m.operatingTimeMin + ' / ' + m.loadingTimeMin + 'm</td>' +
            '<td>' + m.goodOutput + ' / ' + m.totalOutput + '</td>' +
            '<td>' + m.availabilityPct + '% / ' + m.performancePct + '% / ' + m.qualityPct + '%</td>' +
            '<td><strong style="color:' + (m.oeePct >= _config.targetOee ? '#16a34a' : '#dc2626') + ';">' + m.oeePct + '%</strong></td>' +
            '<td><strong style="color:' + (m.dlePct >= _config.targetDle ? '#16a34a' : '#d97706') + ';">' + m.dlePct + '%</strong></td>' +
            '<td>' + m.uph + ' / ' + m.upph + '</td>' +
            '<td><button type="button" class="btn sm" data-oee-edit="' + esc(r.id) + '">编辑</button> <button type="button" class="btn sm danger" data-oee-del="' + esc(r.id) + '">删</button></td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="11" style="text-align:center;padding:28px;color:#64748b;">暂无生产台账数据。可点击「+ 录入生产记录」或下载模板后导入 .xlsx 台账。</td></tr>';

    view.innerHTML =
      '<div class="ie-panel" style="margin-bottom:14px;">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">OEE / DLE / UPH 数据分析</h2>' +
            '<p class="ie-panel-sub">严格按加权时间与产出人时核算，支持企业自定义口径、Excel 批量导入、日趋势与六大损失分析。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="oeeAddBtn">+ 录入生产记录</button>' +
            '<button type="button" class="btn sm" id="oeeTplBtn">下载导入模板</button>' +
            '<label class="btn sm" style="cursor:pointer;margin:0;">导入 .xlsx<input type="file" id="oeeImportInput" accept=".xlsx" style="display:none"></label>' +
            '<button type="button" class="btn sm" id="oeeCfgToggle">计算口径设置</button>' +
            '<button type="button" class="btn sm" id="oeeExportXlsx">导出报表 .xlsx</button>' +
            '<button type="button" class="btn sm" id="oeeExportPdf">打印 / PDF</button>' +
          '</div>' +
        '</div>' +
        configHtml + formHtml +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;">' +
          '<select id="oeeFilterLine" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' + lineOpts + '</select>' +
          '<input type="date" id="oeeFilterFrom" value="' + esc(_filterFrom) + '" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' +
          '<span style="color:#64748b;font-size:12px;">至</span>' +
          '<input type="date" id="oeeFilterTo" value="' + esc(_filterTo) + '" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' +
          '<button type="button" class="btn sm" id="oeeClearFilter">重置筛选</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px;">' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">加权综合 OEE（目标 ' + _config.targetOee + '%）</div><div class="ie-kpi-value" style="color:' + oeeColor + ';">' + ov.oeePct + '%</div><div style="font-size:11px;color:#64748b;">A ' + ov.availabilityPct + '% × P ' + ov.performancePct + '% × Q ' + ov.qualityPct + '%</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">直接人工效率 DLE（目标 ' + _config.targetDle + '%）</div><div class="ie-kpi-value" style="color:' + dleColor + ';">' + ov.dlePct + '%</div><div style="font-size:11px;color:#64748b;">产出 ' + ov.earnedHours + 'h / 投入 ' + ov.inputHours + 'h</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">平均 UPH / UPPH</div><div class="ie-kpi-value">' + ov.uph + ' <small style="font-size:13px;color:#64748b;">/ ' + ov.upph + '</small></div><div style="font-size:11px;color:#64748b;">件/小时 · 件/人·小时</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">累计良品 / 良品率</div><div class="ie-kpi-value">' + ov.goodOutput + '</div><div style="font-size:11px;color:#64748b;">总产 ' + ov.totalOutput + ' · 良率 ' + ov.qualityPct + '%</div></div>' +
        '</div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:14px;margin-bottom:14px;">' +
        '<div class="ie-panel"><h3 style="margin:0 0 8px;font-size:14px;">OEE / DLE 日趋势图</h3>' + renderTrendSvg(agg.byDate, _config) + '</div>' +
        '<div class="ie-panel"><h3 style="margin:0 0 8px;font-size:14px;">时间损失瀑布结构</h3>' + renderLossWaterfallSvg(ov) + '</div>' +
      '</div>' +
      '<div class="ie-panel">' +
        '<h3 style="margin:0 0 10px;font-size:14px;">生产台账明细（共 ' + filtered.length + ' 条）</h3>' +
        '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>日期</th><th>班次</th><th>产线</th><th>料号</th><th>运行/负荷</th><th>良品/总产</th><th>A / P / Q</th><th>OEE</th><th>DLE</th><th>UPH / UPPH</th><th>操作</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
      '</div>';

    bindEvents(view, filtered, agg);
  }

  function renderLogForm() {
    var rec = _editingId ? _logs.find(function (x) { return x.id === _editingId; }) : null;
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [] };
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var defProdId = rec ? rec.productId : (activeProd ? activeProd.id : '');
    var prodOpts = '<option value="">-- 手动填写/不绑定 --</option>' + (snap.products || []).map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (defProdId === p.id ? ' selected' : '') + '>' + esc(p.pn + ' · ' + p.name) + '</option>';
    }).join('');
    var today = new Date().toISOString().slice(0, 10);

    return '<div style="margin-top:12px;padding:12px;border:1px solid #93c5fd;border-radius:10px;background:#eff6ff;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">' + (rec ? '编辑生产记录' : '录入生产记录') + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;font-size:12px;">' +
        '<label>日期*<input type="date" id="fOeeDate" value="' + esc(rec ? rec.date : today) + '" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>班次<input type="text" id="fOeeShift" value="' + esc(rec ? rec.shift : '白班') + '" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>产线*<input type="text" id="fOeeLine" value="' + esc(rec ? rec.lineName : (activeProd && activeProd.lineName ? activeProd.lineName : '')) + '" placeholder="如 总装1线" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>关联产品<select id="fOeeProd" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;">' + prodOpts + '</select></label>' +
        '<label>计划时间(分)<input type="number" id="fOeePlan" value="' + esc(rec ? rec.plannedTimeMin : 480) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>计划停机(分)<input type="number" id="fOeePlanStop" value="' + esc(rec ? rec.plannedStopMin : 0) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>非计划停机(分)<input type="number" id="fOeeDown" value="' + esc(rec ? rec.downtimeMin : 0) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>理论节拍(s)*<input type="number" step="0.1" id="fOeeCt" value="' + esc(rec ? rec.idealCtSec : '') + '" placeholder="秒/件" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>标准工时(s)<input type="number" step="0.1" id="fOeeStd" value="' + esc(rec ? rec.stdTimeSec : '') + '" placeholder="单件总人时(s)" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>总产量*<input type="number" id="fOeeTotal" value="' + esc(rec ? rec.totalOutput : '') + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>良品数*<input type="number" id="fOeeGood" value="' + esc(rec ? rec.goodOutput : '') + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>出勤人数<input type="number" step="0.5" id="fOeeOps" value="' + esc(rec ? rec.operators : 1) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>人均出勤(h)<input type="number" step="0.1" id="fOeeAtt" value="' + esc(rec ? rec.attendanceHours : 8) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>异常损失(人时)<input type="number" step="0.1" id="fOeeLoss" value="' + esc(rec ? rec.lossHours : 0) + '" min="0" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
      '</div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">' +
        '<button type="button" class="btn sm" id="fOeeCancel">取消</button>' +
        '<button type="button" class="btn primary sm" id="fOeeSave">保存记录</button>' +
      '</div>' +
    '</div>';
  }

  function bindEvents(view, filtered, agg) {
    view.querySelector('#oeeAddBtn').onclick = function () {
      _editingId = '';
      _showForm = !_showForm;
      renderShell(view);
    };
    view.querySelector('#oeeCfgToggle').onclick = function () {
      _showConfig = !_showConfig;
      renderShell(view);
    };
    view.querySelector('#oeeTplBtn').onclick = function () {
      ensureExcelJsLib().then(function (ExcelJS) {
        return eng().buildProductionTemplateBuffer(ExcelJS);
      }).then(function (buf) {
        downloadBlob('生产台账_OEE_DLE导入模板.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        notify('已下载生产台账导入模板');
      });
    };
    view.querySelector('#oeeImportInput').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      ensureExcelJsLib().then(function (ExcelJS) {
        return f.arrayBuffer().then(function (buf) {
          return eng().parseProductionLogsFromWorkbook(buf, ExcelJS);
        });
      }).then(function (res) {
        if (!res.records.length) {
          notify('未解析到有效记录' + (res.errors.length ? '：' + res.errors[0] : ''));
          return;
        }
        return Promise.all(res.records.map(function (r) { return root.IEDB.put('production_logs', r); })).then(function () {
          notify('成功导入 ' + res.records.length + ' 条生产记录' + (res.errors.length ? '（跳过 ' + res.errors.length + ' 行异常）' : ''));
          renderView();
        });
      }).catch(function (err) {
        notify('导入失败：' + (err && err.message ? err.message : '未知错误'));
      });
    };
    view.querySelector('#oeeExportXlsx').onclick = function () {
      if (!filtered.length) { notify('当前无记录可导出'); return; }
      ensureExcelJsLib().then(function (ExcelJS) {
        return eng().exportOeeReportWorkbook(filtered, agg, _config, ExcelJS);
      }).then(function (buf) {
        downloadBlob('OEE_DLE_UPH分析报表_' + new Date().toISOString().slice(0, 10) + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        notify('已导出 Excel 分析报表');
      });
    };
    view.querySelector('#oeeExportPdf').onclick = function () {
      if (!filtered.length) { notify('当前无记录可打印'); return; }
      exportPdfReport(filtered, agg);
    };

    view.querySelector('#oeeFilterLine').onchange = function (e) { _filterLine = e.target.value; renderShell(view); };
    view.querySelector('#oeeFilterFrom').onchange = function (e) { _filterFrom = e.target.value; renderShell(view); };
    view.querySelector('#oeeFilterTo').onchange = function (e) { _filterTo = e.target.value; renderShell(view); };
    view.querySelector('#oeeClearFilter').onclick = function () { _filterLine = ''; _filterFrom = ''; _filterTo = ''; renderShell(view); };

    if (_showConfig) {
      view.querySelector('#oeeCfgCancel').onclick = function () { _showConfig = false; renderShell(view); };
      view.querySelector('#oeeCfgSave').onclick = function () {
        var nextCfg = {
          plannedBase: view.querySelector('#oeeCfgBase').value,
          performanceCap: view.querySelector('#oeeCfgCap').value === '1',
          dleBase: view.querySelector('#oeeCfgDleBase').value,
          dleOutputBasis: view.querySelector('#oeeCfgDleOut').value,
          targetOee: Number(view.querySelector('#oeeCfgTargetOee').value) || 85,
          targetDle: Number(view.querySelector('#oeeCfgTargetDle').value) || 90
        };
        _config = eng().mergeConfig(nextCfg);
        root.IEDB.setMeta('oee_calc_config', _config).then(function () {
          _showConfig = false;
          notify('企业 OEE / DLE 计算口径已保存');
          renderShell(view);
        });
      };
    }

    if (_showForm) {
      view.querySelector('#fOeeCancel').onclick = function () { _showForm = false; _editingId = ''; renderShell(view); };
      view.querySelector('#fOeeSave').onclick = function () {
        var date = view.querySelector('#fOeeDate').value;
        var lineName = view.querySelector('#fOeeLine').value.trim();
        var totalOutput = Number(view.querySelector('#fOeeTotal').value);
        var goodOutput = Number(view.querySelector('#fOeeGood').value);
        var idealCtSec = Number(view.querySelector('#fOeeCt').value);
        if (!date || !lineName || !Number.isFinite(totalOutput) || !Number.isFinite(idealCtSec)) {
          notify('请完整填写日期、产线、理论节拍与总产量');
          return;
        }
        var prodId = view.querySelector('#fOeeProd').value;
        var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [] };
        var prod = (snap.products || []).find(function (p) { return p.id === prodId; });
        var now = new Date().toISOString();
        var existing = _editingId ? _logs.find(function (x) { return x.id === _editingId; }) : null;
        var rec = {
          id: existing ? existing.id : eng().uid('plog'),
          date: date,
          shift: view.querySelector('#fOeeShift').value.trim() || '白班',
          lineName: lineName,
          productId: prod ? prod.id : '',
          productPn: prod ? prod.pn : (existing ? existing.productPn : ''),
          productName: prod ? prod.name : (existing ? existing.productName : ''),
          plannedTimeMin: Number(view.querySelector('#fOeePlan').value) || 480,
          plannedStopMin: Number(view.querySelector('#fOeePlanStop').value) || 0,
          downtimeMin: Number(view.querySelector('#fOeeDown').value) || 0,
          idealCtSec: idealCtSec,
          stdTimeSec: Number(view.querySelector('#fOeeStd').value) || idealCtSec,
          totalOutput: Math.max(0, totalOutput),
          goodOutput: Number.isFinite(goodOutput) ? Math.max(0, Math.min(totalOutput, goodOutput)) : Math.max(0, totalOutput),
          operators: Number(view.querySelector('#fOeeOps').value) || 1,
          attendanceHours: Number(view.querySelector('#fOeeAtt').value) || 8,
          lossHours: Number(view.querySelector('#fOeeLoss').value) || 0,
          createdAt: existing ? existing.createdAt : now,
          updatedAt: now
        };
        rec.defectQty = Math.max(0, rec.totalOutput - rec.goodOutput);
        root.IEDB.put('production_logs', rec).then(function () {
          _showForm = false;
          _editingId = '';
          notify('生产记录已保存');
          renderView();
        });
      };
    }

    view.querySelectorAll('[data-oee-edit]').forEach(function (btn) {
      btn.onclick = function () {
        _editingId = btn.getAttribute('data-oee-edit');
        _showForm = true;
        renderShell(view);
      };
    });

    view.querySelectorAll('[data-oee-del]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-oee-del');
        if (!confirm('确认删除该条生产台账记录？')) return;
        root.IEDB.remove('production_logs', id).then(function () {
          notify('已删除记录');
          renderView();
        });
      };
    });
  }

  function install() {
    if (root.renderers) {
      root.renderers['oee-analysis'] = renderView;
    }
  }

  root.IEOeeModule = {
    install: install,
    render: renderView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
