/* IE Engineer Workbench - Phase 6 生产停机分析模块 (#downtime-analysis)
 * 功能：停机明细 CRUD 与 Excel 批量导入、停机原因双轴柏拉图 (ABC 80/20 分类)、
 * 日停机趋势图、MTTR 核算、改善优先级清单、多工作表 Excel 与 A4 PDF 报表导出。
 */
(function (root) {
  var _records = [];
  var _paretoMode = 'category'; // 'category' | 'reason'
  var _filterLine = '';
  var _filterCat = '';
  var _filterFrom = '';
  var _filterTo = '';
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

  function loadRecords() {
    if (!root.IEDB) return Promise.resolve();
    return root.IEDB.getAll('downtime_records').then(function (list) {
      _records = (list || []).sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || ''));
      });
    });
  }

  function getFiltered() {
    return _records.filter(function (r) {
      if (_filterLine && r.lineName !== _filterLine) return false;
      if (_filterCat && r.category !== _filterCat) return false;
      if (_filterFrom && String(r.date || '') < _filterFrom) return false;
      if (_filterTo && String(r.date || '') > _filterTo) return false;
      return true;
    });
  }

  /* ---------- SVG 图表：停机柏拉图（双轴柱状 + 累计百分比折线） ---------- */
  function renderParetoSvg(items) {
    if (!items || !items.length) {
      return '<div style="padding:36px;text-align:center;color:#64748b;font-size:13px;">录入或导入停机记录后自动生成原因柏拉图（80/20 法则）</div>';
    }
    var list = items.slice(0, 10);
    var W = 680, H = 260, padL = 48, padR = 46, padT = 22, padB = 56;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var maxDur = Math.max(10, list[0].durationMin * 1.15);
    var slotW = plotW / list.length;
    var barW = Math.min(44, slotW * 0.58);

    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var y = padT + plotH - (g / 4) * plotH;
      var durVal = Math.round((maxDur / 4) * g);
      var pctVal = g * 25;
      grid += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="#e2e8f0" stroke-width="1"/>' +
        '<text x="' + (padL - 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#64748b">' + durVal + 'm</text>' +
        '<text x="' + (W - padR + 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="start" font-size="10" fill="#f97316">' + pctVal + '%</text>';
    }

    var y80 = padT + plotH - 0.8 * plotH;
    var line80 = '<line x1="' + padL + '" y1="' + y80.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y80.toFixed(1) + '" stroke="#dc2626" stroke-dasharray="4,4" stroke-width="1.2"/>' +
      '<text x="' + (W - padR - 4) + '" y="' + (y80 - 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#dc2626">80% 重点线</text>';

    var bars = '';
    var pts = [];
    var dots = '';
    list.forEach(function (it, i) {
      var cx = padL + slotW * i + slotW / 2;
      var bh = (it.durationMin / maxDur) * plotH;
      var bx = cx - barW / 2;
      var by = padT + plotH - bh;
      var fill = it.abcClass === 'A' ? '#2563eb' : (it.abcClass === 'B' ? '#60a5fa' : '#cbd5e1');
      bars += '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="4" fill="' + fill + '"><title>' + esc(it.key) + '：' + it.durationMin + '分钟 (' + it.sharePct + '%)</title></rect>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (by - 4).toFixed(1) + '" text-anchor="middle" font-size="10" fill="#0f172a">' + it.durationMin + '</text>';

      var label = it.key.length > 7 ? it.key.slice(0, 6) + '…' : it.key;
      bars += '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 16) + '" text-anchor="middle" font-size="10" fill="#334155">' + esc(label) + '</text>';

      var py = padT + plotH - (Math.min(100, it.cumPct) / 100) * plotH;
      pts.push(cx.toFixed(1) + ',' + py.toFixed(1));
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="3.4" fill="#f97316"><title>累计 ' + it.cumPct + '%</title></circle>';
    });

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' +
      grid + line80 + bars +
      '<polyline fill="none" stroke="#f97316" stroke-width="2.2" points="' + pts.join(' ') + '"/>' +
      dots +
    '</svg>' +
    '<div style="display:flex;gap:14px;justify-content:center;font-size:11px;color:#475569;">' +
      '<span><b style="color:#2563eb;">■</b> A类重点 (≤80%)</span>' +
      '<span><b style="color:#60a5fa;">■</b> B类关注 (80-95%)</span>' +
      '<span><b style="color:#f97316;">●—</b> 累计占比%</span>' +
    '</div>';
  }

  /* ---------- SVG 图表：日停机趋势图 ---------- */
  function renderTrendSvg(byDate) {
    if (!byDate || !byDate.length) {
      return '<div style="padding:36px;text-align:center;color:#64748b;font-size:13px;">暂无日停机趋势数据</div>';
    }
    var list = byDate.slice(-14);
    var W = 420, H = 220, padL = 42, padR = 16, padT = 18, padB = 34;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var maxV = Math.max(10, Math.max.apply(null, list.map(function (d) { return d.durationMin; })) * 1.15);
    var slotW = plotW / list.length;
    var bw = Math.min(24, slotW * 0.6);

    var bars = list.map(function (d, i) {
      var cx = padL + slotW * i + slotW / 2;
      var bh = (d.durationMin / maxV) * plotH;
      var by = padT + plotH - bh;
      return '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="3" fill="#ef4444"><title>' + esc(d.date) + '：' + d.durationMin + '分钟（' + d.count + '次）</title></rect>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="9" fill="#64748b">' + esc(d.date.slice(5)) + '</text>';
    }).join('');

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="#cbd5e1"/>' +
      '<text x="' + (padL - 6) + '" y="' + (padT + 8) + '" text-anchor="end" font-size="10" fill="#64748b">' + Math.round(maxV) + 'm</text>' +
      '<text x="' + (padL - 6) + '" y="' + (padT + plotH + 4) + '" text-anchor="end" font-size="10" fill="#64748b">0</text>' +
      bars +
    '</svg>';
  }

  function exportPdfReport(filtered, analysis) {
    var items = _paretoMode === 'reason' ? analysis.byReason : analysis.byCategory;
    var pRows = items.map(function (it, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(it.key) + '</td><td>' + it.abcClass + '类</td><td>' + it.count + '</td><td>' + it.durationMin + '</td><td>' + it.sharePct + '%</td><td>' + it.cumPct + '%</td><td>' + it.mttrMin + '</td></tr>';
    }).join('');

    var html = '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>生产停机柏拉图分析报告</title>' +
      '<style>@page{size:A4 landscape;margin:10mm}body{font-family:"Microsoft YaHei",Arial,sans-serif;font-size:11px;color:#0f172a;margin:0;padding:10px}' +
      'h1{font-size:16px;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #94a3b8;padding:4px 6px;text-align:center}th{background:#f1f5f9}</style></head><body>' +
      '<h1>生产停机原因柏拉图与改善优先级报告</h1>' +
      '<div style="color:#475569;">总停机：' + analysis.totalDurationMin + ' 分钟（' + analysis.totalDurationHours + ' 小时）｜ 停机次数：' + analysis.totalCount + ' 次 ｜ MTTR：' + analysis.mttrMin + ' 分钟/次 ｜ 导出日期：' + new Date().toISOString().slice(0, 10) + '</div>' +
      '<table><thead><tr><th>排名</th><th>停机项</th><th>ABC分类</th><th>停机次数</th><th>总停机(分)</th><th>占比%</th><th>累计占比%</th><th>MTTR(分/次)</th></tr></thead><tbody>' + pRows + '</tbody></table>' +
      '<script>window.onload=function(){window.print();};<\/script></body></html>';

    var win = window.open('', '_blank');
    if (win) { win.document.open(); win.document.write(html); win.document.close(); }
    else notify('浏览器拦截了打印弹窗，请允许弹窗后重试');
  }

  function renderView() {
    var view = document.getElementById('view-downtime-analysis');
    if (!view) return;
    loadRecords().then(function () { renderShell(view); });
  }

  function renderShell(view) {
    var filtered = getFiltered();
    var analysis = eng().analyzeDowntimeRecords(filtered);
    var paretoItems = _paretoMode === 'reason' ? analysis.byReason : analysis.byCategory;

    var lineSet = {};
    _records.forEach(function (r) { if (r.lineName) lineSet[r.lineName] = true; });
    var lineOpts = '<option value="">全部产线</option>' + Object.keys(lineSet).sort().map(function (l) {
      return '<option value="' + esc(l) + '"' + (_filterLine === l ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
    var catOpts = '<option value="">全部停机大类</option>' + eng().DOWNTIME_CATEGORIES.map(function (c) {
      return '<option value="' + esc(c) + '"' + (_filterCat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');

    var prioRows = paretoItems.length
      ? paretoItems.map(function (it, idx) {
          var badge = it.abcClass === 'A'
            ? '<span class="ie-badge" style="background:#fee2e2;color:#b91c1c;">A类 · 重点改善</span>'
            : (it.abcClass === 'B'
              ? '<span class="ie-badge" style="background:#fef3c7;color:#92400e;">B类 · 持续关注</span>'
              : '<span class="ie-badge">C类 · 常规监控</span>');
          return '<tr>' +
            '<td><strong>#' + (idx + 1) + '</strong></td>' +
            '<td><strong>' + esc(it.key) + '</strong></td>' +
            '<td>' + badge + '</td>' +
            '<td>' + it.count + ' 次</td>' +
            '<td><strong>' + it.durationMin + ' min</strong></td>' +
            '<td>' + it.sharePct + '%</td>' +
            '<td>' + it.cumPct + '%</td>' +
            '<td>' + it.mttrMin + ' min/次</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="8" style="text-align:center;padding:24px;color:#64748b;">暂无停机分类统计数据</td></tr>';

    var detailRows = filtered.length
      ? filtered.map(function (r) {
          return '<tr>' +
            '<td>' + esc(r.date) + '</td>' +
            '<td>' + esc(r.shift) + '</td>' +
            '<td>' + esc(r.lineName) + '</td>' +
            '<td>' + esc(r.stationName || '-') + '</td>' +
            '<td><span class="ie-badge primary">' + esc(r.category) + '</span></td>' +
            '<td>' + esc(r.reason) + '</td>' +
            '<td><strong>' + esc(r.durationMin) + ' min</strong></td>' +
            '<td>' + esc(r.ownerDept || '-') + '</td>' +
            '<td>' + esc(r.action || '-') + '</td>' +
            '<td><button type="button" class="btn sm" data-dt-edit="' + esc(r.id) + '">编辑</button> <button type="button" class="btn sm danger" data-dt-del="' + esc(r.id) + '">删</button></td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="10" style="text-align:center;padding:28px;color:#64748b;">暂无停机明细。可点击「+ 录入停机记录」或下载模板后导入 .xlsx。</td></tr>';

    view.innerHTML =
      '<div class="ie-panel" style="margin-bottom:14px;">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">生产停机分析（柏拉图与改善优先级）</h2>' +
            '<p class="ie-panel-sub">按停机大类与具体原因统计停机次数、停机时长、MTTR 与累计占比，依据 80/20 法则锁定 A 类关键少数改善项。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="dtAddBtn">+ 录入停机记录</button>' +
            '<button type="button" class="btn sm" id="dtTplBtn">下载导入模板</button>' +
            '<label class="btn sm" style="cursor:pointer;margin:0;">导入 .xlsx<input type="file" id="dtImportInput" accept=".xlsx" style="display:none"></label>' +
            '<button type="button" class="btn sm" id="dtExportXlsx">导出报表 .xlsx</button>' +
            '<button type="button" class="btn sm" id="dtExportPdf">打印 / PDF</button>' +
          '</div>' +
        '</div>' +
        (_showForm ? renderForm() : '') +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;">' +
          '<select id="dtFilterLine" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' + lineOpts + '</select>' +
          '<select id="dtFilterCat" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' + catOpts + '</select>' +
          '<input type="date" id="dtFilterFrom" value="' + esc(_filterFrom) + '" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' +
          '<span style="color:#64748b;font-size:12px;">至</span>' +
          '<input type="date" id="dtFilterTo" value="' + esc(_filterTo) + '" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' +
          '<button type="button" class="btn sm" id="dtClearFilter">重置筛选</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px;">' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">累计停机总时长</div><div class="ie-kpi-value" style="color:#dc2626;">' + analysis.totalDurationMin + ' <small style="font-size:12px;">min</small></div><div style="font-size:11px;color:#64748b;">折合 ' + analysis.totalDurationHours + ' 小时</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">停机频次 / MTTR</div><div class="ie-kpi-value">' + analysis.totalCount + ' <small style="font-size:12px;">次</small></div><div style="font-size:11px;color:#64748b;">平均修复 ' + analysis.mttrMin + ' min/次</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">Top-1 首要停机项</div><div class="ie-kpi-value" style="font-size:17px;">' + esc(analysis.topCategory ? analysis.topCategory.key : '—') + '</div><div style="font-size:11px;color:#64748b;">' + (analysis.topCategory ? ('占比 ' + analysis.topCategory.sharePct + '%（' + analysis.topCategory.durationMin + 'm）') : '暂无数据') + '</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">A类关键少数项</div><div class="ie-kpi-value">' + analysis.aClassCount + ' <small style="font-size:12px;">项</small></div><div style="font-size:11px;color:#64748b;">累计贡献 ≤80% 停机损失</div></div>' +
        '</div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:14px;margin-bottom:14px;">' +
        '<div class="ie-panel">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
            '<h3 style="margin:0;font-size:14px;">停机原因柏拉图 (Pareto)</h3>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn sm ' + (_paretoMode === 'category' ? 'primary' : '') + '" data-dt-mode="category">按停机大类</button>' +
              '<button type="button" class="btn sm ' + (_paretoMode === 'reason' ? 'primary' : '') + '" data-dt-mode="reason">按具体原因</button>' +
            '</div>' +
          '</div>' +
          renderParetoSvg(paretoItems) +
        '</div>' +
        '<div class="ie-panel"><h3 style="margin:0 0 8px;font-size:14px;">日停机时长趋势 (近14天)</h3>' + renderTrendSvg(analysis.byDate) + '</div>' +
      '</div>' +
      '<div class="ie-panel" style="margin-bottom:14px;">' +
        '<h3 style="margin:0 0 10px;font-size:14px;">改善优先级清单（ABC 分类）</h3>' +
        '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>排名</th><th>停机项</th><th>改善优先级</th><th>停机次数</th><th>总停机时长</th><th>占比</th><th>累计占比</th><th>MTTR</th></tr></thead><tbody>' + prioRows + '</tbody></table></div>' +
      '</div>' +
      '<div class="ie-panel">' +
        '<h3 style="margin:0 0 10px;font-size:14px;">停机明细台账（共 ' + filtered.length + ' 条）</h3>' +
        '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>日期</th><th>班次</th><th>产线</th><th>工位</th><th>大类</th><th>停机原因</th><th>时长</th><th>责任部门</th><th>处理措施</th><th>操作</th></tr></thead><tbody>' + detailRows + '</tbody></table></div>' +
      '</div>';

    bindEvents(view, filtered, analysis);
  }

  function renderForm() {
    var rec = _editingId ? _records.find(function (x) { return x.id === _editingId; }) : null;
    var today = new Date().toISOString().slice(0, 10);
    var catOpts = eng().DOWNTIME_CATEGORIES.map(function (c) {
      return '<option value="' + esc(c) + '"' + (rec && rec.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');

    return '<div style="margin-top:12px;padding:12px;border:1px solid #fca5a5;border-radius:10px;background:#fef2f2;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">' + (rec ? '编辑停机记录' : '录入停机记录') + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;font-size:12px;">' +
        '<label>日期*<input type="date" id="fDtDate" value="' + esc(rec ? rec.date : today) + '" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>班次<input type="text" id="fDtShift" value="' + esc(rec ? rec.shift : '白班') + '" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>产线*<input type="text" id="fDtLine" value="' + esc(rec ? rec.lineName : '') + '" placeholder="如 总装1线" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>工位/设备<input type="text" id="fDtStation" value="' + esc(rec ? rec.stationName : '') + '" placeholder="如 ST-03 锁附机" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>停机大类*<select id="fDtCat" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;">' + catOpts + '</select></label>' +
        '<label>停机时长(分)*<input type="number" step="0.5" min="0.5" id="fDtDur" value="' + esc(rec ? rec.durationMin : '') + '" placeholder="分钟" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>具体原因*<input type="text" id="fDtReason" value="' + esc(rec ? rec.reason : '') + '" placeholder="如 伺服电批滑牙报警" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>责任部门<input type="text" id="fDtDept" value="' + esc(rec ? rec.ownerDept : '') + '" placeholder="如 设备部/物料部" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label>处理措施<input type="text" id="fDtAction" value="' + esc(rec ? rec.action : '') + '" placeholder="临时恢复与防再发措施" style="width:100%;margin-top:3px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
      '</div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">' +
        '<button type="button" class="btn sm" id="fDtCancel">取消</button>' +
        '<button type="button" class="btn primary sm" id="fDtSave">保存记录</button>' +
      '</div>' +
    '</div>';
  }

  function bindEvents(view, filtered, analysis) {
    view.querySelector('#dtAddBtn').onclick = function () { _editingId = ''; _showForm = !_showForm; renderShell(view); };
    view.querySelector('#dtTplBtn').onclick = function () {
      ensureExcelJsLib().then(function (ExcelJS) {
        return eng().buildDowntimeTemplateBuffer(ExcelJS);
      }).then(function (buf) {
        downloadBlob('生产停机明细导入模板.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        notify('已下载停机明细导入模板');
      });
    };
    view.querySelector('#dtImportInput').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      ensureExcelJsLib().then(function (ExcelJS) {
        return f.arrayBuffer().then(function (buf) {
          return eng().parseDowntimeFromWorkbook(buf, ExcelJS);
        });
      }).then(function (res) {
        if (!res.records.length) {
          notify('未解析到有效停机记录' + (res.errors.length ? '：' + res.errors[0] : ''));
          return;
        }
        return Promise.all(res.records.map(function (r) { return root.IEDB.put('downtime_records', r); })).then(function () {
          notify('成功导入 ' + res.records.length + ' 条停机记录' + (res.errors.length ? '（跳过 ' + res.errors.length + ' 行异常）' : ''));
          renderView();
        });
      }).catch(function (err) {
        notify('导入失败：' + (err && err.message ? err.message : '未知错误'));
      });
    };
    view.querySelector('#dtExportXlsx').onclick = function () {
      if (!filtered.length) { notify('当前无记录可导出'); return; }
      ensureExcelJsLib().then(function (ExcelJS) {
        return eng().exportDowntimeReportWorkbook(filtered, analysis, ExcelJS);
      }).then(function (buf) {
        downloadBlob('生产停机柏拉图分析_' + new Date().toISOString().slice(0, 10) + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        notify('已导出停机分析 Excel 报表');
      });
    };
    view.querySelector('#dtExportPdf').onclick = function () {
      if (!filtered.length) { notify('当前无记录可打印'); return; }
      exportPdfReport(filtered, analysis);
    };

    view.querySelector('#dtFilterLine').onchange = function (e) { _filterLine = e.target.value; renderShell(view); };
    view.querySelector('#dtFilterCat').onchange = function (e) { _filterCat = e.target.value; renderShell(view); };
    view.querySelector('#dtFilterFrom').onchange = function (e) { _filterFrom = e.target.value; renderShell(view); };
    view.querySelector('#dtFilterTo').onchange = function (e) { _filterTo = e.target.value; renderShell(view); };
    view.querySelector('#dtClearFilter').onclick = function () { _filterLine = ''; _filterCat = ''; _filterFrom = ''; _filterTo = ''; renderShell(view); };

    view.querySelectorAll('[data-dt-mode]').forEach(function (btn) {
      btn.onclick = function () { _paretoMode = btn.getAttribute('data-dt-mode'); renderShell(view); };
    });

    if (_showForm) {
      view.querySelector('#fDtCancel').onclick = function () { _showForm = false; _editingId = ''; renderShell(view); };
      view.querySelector('#fDtSave').onclick = function () {
        var date = view.querySelector('#fDtDate').value;
        var lineName = view.querySelector('#fDtLine').value.trim();
        var dur = Number(view.querySelector('#fDtDur').value);
        var reason = view.querySelector('#fDtReason').value.trim();
        if (!date || !lineName || !Number.isFinite(dur) || dur <= 0 || !reason) {
          notify('请完整填写日期、产线、停机时长(>0)与具体原因');
          return;
        }
        var existing = _editingId ? _records.find(function (x) { return x.id === _editingId; }) : null;
        var now = new Date().toISOString();
        var rec = {
          id: existing ? existing.id : eng().uid('dt'),
          date: date,
          shift: view.querySelector('#fDtShift').value.trim() || '白班',
          lineName: lineName,
          stationName: view.querySelector('#fDtStation').value.trim(),
          category: view.querySelector('#fDtCat').value,
          reason: reason,
          durationMin: dur,
          ownerDept: view.querySelector('#fDtDept').value.trim(),
          action: view.querySelector('#fDtAction').value.trim(),
          createdAt: existing ? existing.createdAt : now,
          updatedAt: now
        };
        root.IEDB.put('downtime_records', rec).then(function () {
          _showForm = false;
          _editingId = '';
          notify('停机记录已保存');
          renderView();
        });
      };
    }

    view.querySelectorAll('[data-dt-edit]').forEach(function (btn) {
      btn.onclick = function () { _editingId = btn.getAttribute('data-dt-edit'); _showForm = true; renderShell(view); };
    });
    view.querySelectorAll('[data-dt-del]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-dt-del');
        if (!confirm('确认删除该条停机记录？')) return;
        root.IEDB.remove('downtime_records', id).then(function () {
          notify('已删除停机记录');
          renderView();
        });
      };
    });
  }

  function install() {
    if (root.renderers) {
      root.renderers['downtime-analysis'] = renderView;
    }
  }

  root.IEDowntimeModule = {
    install: install,
    render: renderView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
