/* IE Engineer Workbench - Phase 3: 标准工时管理增强模块
   支持：产品/工序/工位关联、多次测时（含内置秒表）、异常值自动识别（3σ/IQR/Grubbs）、
   评比系数、多口径宽放率（内乘法/外除法）、工时版本管理与变更日志、Excel/JSON/CSV 导入导出 */
(function (root) {
  var _activeSubTab = 'database'; // 'database' | 'legacy'
  var _records = [];
  var _search = '';
  var _filterProductId = '';
  var _stopwatch = { running: false, startedAt: 0, timer: null, laps: [] };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function uid() {
    return 'st_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function nextVersion(ver) {
    var m = /^V?(\d+)\.(\d+)$/i.exec(String(ver || 'V1.0').trim());
    if (!m) return 'V1.1';
    return 'V' + m[1] + '.' + (Number(m[2]) + 1);
  }

  function loadRecords() {
    return root.IEDB.getAll('std_times').then(function (list) {
      _records = list.sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      return _records;
    });
  }

  function formatDateTime(iso) {
    return iso ? String(iso).replace('T', ' ').slice(0, 16) : '-';
  }

  function getMasterMaps() {
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [], stations: [], operations: [] };
    var prodMap = {}, stMap = {}, opMap = {};
    snap.products.forEach(function (p) { prodMap[p.id] = p; });
    snap.stations.forEach(function (s) { stMap[s.id] = s; });
    snap.operations.forEach(function (o) { opMap[o.id] = o; });
    return { snap: snap, prodMap: prodMap, stMap: stMap, opMap: opMap };
  }

  /* ---------- 视图渲染 ---------- */
  function renderDatabasePanel(container) {
    var maps = getMasterMaps();
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var q = _search.trim().toLowerCase();

    var filtered = _records.filter(function (r) {
      if (_filterProductId && r.productId !== _filterProductId) return false;
      if (!q) return true;
      var prod = maps.prodMap[r.productId];
      var text = [
        r.operationName, r.stationName, r.version, r.status,
        prod ? (prod.pn + ' ' + prod.name) : r.productLabel
      ].join(' ').toLowerCase();
      return text.indexOf(q) >= 0;
    });

    var totalStdSec = filtered.reduce(function (acc, r) { return acc + (Number(r.standardTimeSec) || 0); }, 0);
    var avgStdSec = filtered.length ? (totalStdSec / filtered.length) : 0;
    var activeCount = filtered.filter(function (r) { return r.status === 'active'; }).length;

    var prodOpts = '<option value="">全部产品型号</option>' + maps.snap.products.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (_filterProductId === p.id ? ' selected' : '') + '>' + esc(p.pn + ' · ' + p.name) + '</option>';
    }).join('');

    var rowsHtml = filtered.length ? filtered.map(function (r) {
      var prod = maps.prodMap[r.productId];
      var prodText = prod ? (prod.pn + ' · ' + prod.name) : (r.productLabel || '-');
      var modeLabel = r.allowanceMode === 'outer' ? '外除法' : '内乘法';
      var statusBadge = r.status === 'active'
        ? '<span class="ie-badge ok">生效中</span>'
        : (r.status === 'draft' ? '<span class="ie-badge warn">草稿</span>' : '<span class="ie-badge">已归档</span>');
      return '<tr>' +
        '<td><strong>' + esc(prodText) + '</strong></td>' +
        '<td>' + esc(r.operationName) + (r.stationName ? '<br><span class="muted" style="font-size:11px;">' + esc(r.stationName) + '</span>' : '') + '</td>' +
        '<td class="num">' + esc(r.validCount) + '/' + esc(r.rawCount) + '</td>' +
        '<td class="num">' + esc(r.observedMeanSec) + ' s</td>' +
        '<td class="num">' + esc(r.ratingPct) + '%</td>' +
        '<td class="num">' + esc(r.allowancePct) + '% <span class="muted" style="font-size:11px;">(' + modeLabel + ')</span></td>' +
        '<td class="num">' + esc(r.normalTimeSec) + ' s</td>' +
        '<td class="num"><strong style="color:var(--ie-accent);">' + esc(r.standardTimeSec) + ' s</strong></td>' +
        '<td class="num">' + esc(r.theoreticalUph) + '</td>' +
        '<td><span class="ie-badge primary">' + esc(r.version || 'V1.0') + '</span> ' + statusBadge + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn sm" data-st-act="edit" data-id="' + esc(r.id) + '">测时/编辑</button> ' +
          '<button type="button" class="btn sm" data-st-act="history" data-id="' + esc(r.id) + '">变更记录</button> ' +
          '<button type="button" class="btn sm" data-st-act="delete" data-id="' + esc(r.id) + '">删除</button>' +
        '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="11" class="ie-empty">暂无标准工时测时记录。点击「＋ 新建标准工时测时」录入多次测时数据并自动剔除异常值计算标准工时。</td></tr>';

    container.innerHTML =
      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">标准工时测时与版本数据库</h2>' +
            '<p class="ie-panel-sub">支持多次测时、内置秒表计次、3σ/IQR/Grubbs 异常值识别、评比系数、内乘/外除宽放率配置与版本变更追溯。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="stNewBtn">＋ 新建标准工时测时</button>' +
            '<button type="button" class="btn sm" id="stExportExcelBtn">导出 Excel (.xlsx)</button>' +
            '<button type="button" class="btn sm" id="stExportJsonBtn">导出 JSON</button>' +
            '<button type="button" class="btn sm" id="stImportJsonBtn">导入 JSON</button>' +
            '<input type="file" id="stImportFile" accept="application/json,.json" hidden>' +
          '</div>' +
        '</div>' +
        '<div class="ie-kpi-grid">' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">标准工时记录数</span><span class="ie-kpi-val">' + filtered.length + '</span><span class="ie-kpi-meta">生效中 ' + activeCount + ' 条</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">当前筛选合计工时</span><span class="ie-kpi-val">' + root.IEFormulas.round(totalStdSec, 2) + ' s</span><span class="ie-kpi-meta">约 ' + root.IEFormulas.round(totalStdSec / 60, 2) + ' 分钟</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">单工序平均标准工时</span><span class="ie-kpi-val">' + root.IEFormulas.round(avgStdSec, 2) + ' s</span><span class="ie-kpi-meta">实时汇总计算</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">当前工作产品</span><span class="ie-kpi-val" style="font-size:15px;">' + (activeProd ? esc(activeProd.pn) : '未选定') + '</span><span class="ie-kpi-meta">' + (activeProd ? esc(activeProd.name) : '可在顶部状态栏切换') + '</span></div>' +
        '</div>' +
        '<div class="ie-toolbar">' +
          '<div class="ie-toolbar-group">' +
            '<select id="stProdFilter" class="ie-select">' + prodOpts + '</select>' +
            '<input type="search" id="stSearchInput" class="ie-input" style="min-width:220px;" placeholder="搜索产品、工序、工位或版本..." value="' + esc(_search) + '">' +
          '</div>' +
        '</div>' +
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th>产品型号</th><th>工序 / 工位</th><th class="num">有效/总测次</th><th class="num">平均实测</th>' +
          '<th class="num">评比系数</th><th class="num">宽放率 (口径)</th><th class="num">正常时间</th>' +
          '<th class="num">标准时间</th><th class="num">理论UPH</th><th>版本/状态</th><th>操作</th>' +
        '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
      '</div>';

    container.querySelector('#stNewBtn').onclick = function () { openStdTimeModal(null); };
    container.querySelector('#stExportExcelBtn').onclick = function () { exportStdTimesExcel(filtered); };
    container.querySelector('#stExportJsonBtn').onclick = function () { exportStdTimesJson(filtered); };
    var fileInput = container.querySelector('#stImportFile');
    container.querySelector('#stImportJsonBtn').onclick = function () { fileInput.click(); };
    fileInput.onchange = function () {
      var f = fileInput.files && fileInput.files[0];
      if (f) importStdTimesJson(f);
    };

    container.querySelector('#stProdFilter').onchange = function (e) {
      _filterProductId = e.target.value;
      renderDatabasePanel(container);
    };
    var searchEl = container.querySelector('#stSearchInput');
    searchEl.oninput = function () {
      _search = searchEl.value;
      renderDatabasePanel(container);
      var ref = document.getElementById('stSearchInput');
      if (ref) { ref.focus(); ref.setSelectionRange(ref.value.length, ref.value.length); }
    };

    container.querySelectorAll('[data-st-act]').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-st-act');
        var id = btn.getAttribute('data-id');
        var rec = _records.find(function (x) { return x.id === id; });
        if (!rec) return;
        if (act === 'edit') openStdTimeModal(rec);
        else if (act === 'history') openHistoryModal(rec);
        else if (act === 'delete') {
          if (confirm('确定删除工序「' + rec.operationName + '」的标准工时记录？')) {
            root.IEDB.remove('std_times', id).then(function () {
              return loadRecords();
            }).then(function () {
              notify('已删除标准工时记录');
              renderDatabasePanel(container);
            });
          }
        }
      };
    });
  }

  /* ---------- 测时录入与编辑模态弹窗（含实时秒表与异常值交互剔除） ---------- */
  function openStdTimeModal(existing) {
    stopStopwatch();
    var maps = getMasterMaps();
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var rec = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: '',
      productId: _filterProductId || (activeProd ? activeProd.id : ''),
      productLabel: activeProd ? (activeProd.pn + ' · ' + activeProd.name) : '',
      operationId: '',
      operationName: '',
      stationId: '',
      stationName: '',
      rawSamples: [],
      outlierMethod: 'three_sigma',
      manualExcludedIndices: [],
      ratingPct: 100,
      allowanceMode: 'inner',
      allowancePersonal: 5,
      allowanceFatigue: 5,
      allowanceDelay: 3,
      allowancePolicy: 2,
      version: 'V1.0',
      status: 'active',
      notes: '',
      changeLog: []
    };

    var prodOpts = '<option value="">-- 选择主数据产品（可不选） --</option>' + maps.snap.products.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === rec.productId ? ' selected' : '') + '>' + esc(p.pn + ' · ' + p.name) + '</option>';
    }).join('');
    var opOpts = '<option value="">-- 从标准工序库选择（可选） --</option>' + maps.snap.operations.map(function (o) {
      return '<option value="' + esc(o.id) + '"' + (o.id === rec.operationId ? ' selected' : '') + '>' + esc(o.code + ' · ' + o.name) + '</option>';
    }).join('');
    var stOpts = '<option value="">-- 选择工位（可选） --</option>' + maps.snap.stations.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (s.id === rec.stationId ? ' selected' : '') + '>' + esc(s.code + ' · ' + s.name) + '</option>';
    }).join('');

    root.openModal(
      '<div style="max-width:760px;">' +
        '<h2 style="margin:0 0 8px;">' + (existing ? '编辑标准工时测时（' + esc(rec.version) + '）' : '新建标准工时测时') + '</h2>' +
        '<form id="stEditForm">' +
          '<div class="ie-form-grid">' +
            '<div class="ie-form-field"><label>关联产品型号</label><select class="ie-select" id="stFieldProd">' + prodOpts + '</select></div>' +
            '<div class="ie-form-field"><label>关联标准工序库（快速填充）</label><select class="ie-select" id="stFieldOpRef">' + opOpts + '</select></div>' +
            '<div class="ie-form-field"><label>工序名称 *</label><input class="ie-input" id="stFieldOpName" required value="' + esc(rec.operationName) + '" placeholder="例如：主板锁附与检测"></div>' +
            '<div class="ie-form-field"><label>关联工位</label><select class="ie-select" id="stFieldStation">' + stOpts + '</select></div>' +
          '</div>' +

          '<div class="ie-inspector-section" style="margin:10px 0;">' +
            '<h4>1. 多次测时数据采集（秒）</h4>' +
            '<div class="ie-toolbar" style="margin-bottom:8px;">' +
              '<div class="ie-toolbar-group">' +
                '<button type="button" class="btn primary sm" id="stSwToggle">开始秒表计时</button>' +
                '<button type="button" class="btn sm" id="stSwLap" disabled>记一次 (Lap)</button>' +
                '<button type="button" class="btn sm" id="stSwReset">复位</button>' +
                '<strong id="stSwDisplay" style="font-variant-numeric:tabular-nums;font-size:16px;color:var(--ie-accent);margin-left:6px;">0.00 s</strong>' +
              '</div>' +
              '<div class="ie-toolbar-group">' +
                '<label style="font-size:12px;">异常值算法：</label>' +
                '<select class="ie-select" id="stOutlierMethod">' +
                  '<option value="three_sigma"' + (rec.outlierMethod === 'three_sigma' ? ' selected' : '') + '>3σ 三倍标准差法</option>' +
                  '<option value="iqr"' + (rec.outlierMethod === 'iqr' ? ' selected' : '') + '>IQR 四分位距法</option>' +
                  '<option value="grubbs"' + (rec.outlierMethod === 'grubbs' ? ' selected' : '') + '>Grubbs 格拉布斯检验 (α=0.05)</option>' +
                  '<option value="none"' + (rec.outlierMethod === 'none' ? ' selected' : '') + '>不自动剔除</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<textarea id="stRawSamples" class="ie-textarea" rows="2" style="width:100%;" placeholder="输入或粘贴多次测时数据（单位：秒），用空格或逗号分隔，例如：12.4, 12.1, 12.6, 12.3, 18.9, 12.2">' + esc((rec.rawSamples || []).join(', ')) + '</textarea>' +
            '<div id="stSampleChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;"></div>' +
          '</div>' +

          '<div class="ie-inspector-section" style="margin:10px 0;">' +
            '<h4>2. 评比系数与宽放率口径配置</h4>' +
            '<div class="ie-form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:6px 0;">' +
              '<div class="ie-form-field"><label>评比系数 (%)</label><input class="ie-input" type="number" step="1" min="50" max="150" id="stRating" value="' + esc(rec.ratingPct) + '"></div>' +
              '<div class="ie-form-field"><label>宽放计算口径</label><select class="ie-select" id="stAllowMode">' +
                '<option value="inner"' + (rec.allowanceMode !== 'outer' ? ' selected' : '') + '>内乘法：Tn × (1 + A)</option>' +
                '<option value="outer"' + (rec.allowanceMode === 'outer' ? ' selected' : '') + '>外除法：Tn / (1 - A)</option>' +
              '</select></div>' +
              '<div class="ie-form-field"><label>状态</label><select class="ie-select" id="stStatus">' +
                '<option value="active"' + (rec.status === 'active' ? ' selected' : '') + '>生效中</option>' +
                '<option value="draft"' + (rec.status === 'draft' ? ' selected' : '') + '>草稿</option>' +
                '<option value="archived"' + (rec.status === 'archived' ? ' selected' : '') + '>已归档</option>' +
              '</select></div>' +
            '</div>' +
            '<div class="ie-form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));margin:6px 0;">' +
              '<div class="ie-form-field"><label>生理宽放 (%)</label><input class="ie-input" type="number" step="0.5" min="0" id="stAllowP" value="' + esc(rec.allowancePersonal != null ? rec.allowancePersonal : 5) + '"></div>' +
              '<div class="ie-form-field"><label>疲劳宽放 (%)</label><input class="ie-input" type="number" step="0.5" min="0" id="stAllowF" value="' + esc(rec.allowanceFatigue != null ? rec.allowanceFatigue : 5) + '"></div>' +
              '<div class="ie-form-field"><label>延迟宽放 (%)</label><input class="ie-input" type="number" step="0.5" min="0" id="stAllowD" value="' + esc(rec.allowanceDelay != null ? rec.allowanceDelay : 3) + '"></div>' +
              '<div class="ie-form-field"><label>政策/其他 (%)</label><input class="ie-input" type="number" step="0.5" min="0" id="stAllowO" value="' + esc(rec.allowancePolicy != null ? rec.allowancePolicy : 2) + '"></div>' +
            '</div>' +
          '</div>' +

          '<div id="stLiveCalcBox" class="ie-inspector-section" style="margin:10px 0;background:var(--ie-accent-soft);border-color:#bfdbfe;"></div>' +

          '<div class="ie-form-grid">' +
            '<div class="ie-form-field"><label>版本号</label><input class="ie-input" id="stVersion" value="' + esc(rec.version || 'V1.0') + '"></div>' +
            '<div class="ie-form-field"><label>' + (existing ? '本次变更说明（记入版本历史）' : '备注') + '</label><input class="ie-input" id="stChangeReason" placeholder="例如：优化治具后重测 / 初始建立" value="' + esc(existing ? '' : (rec.notes || '')) + '"></div>' +
          '</div>' +
          (existing ? '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;"><input type="checkbox" id="stBumpVersion"> 保存时自动升级版本号（' + esc(rec.version) + ' → ' + esc(nextVersion(rec.version)) + '）</label>' : '') +

          '<div class="ie-form-actions">' +
            '<button type="button" class="btn" id="stCancelBtn">取消</button>' +
            '<button type="submit" class="btn primary">保存标准工时</button>' +
          '</div>' +
        '</form>' +
      '</div>'
    );

    var manualExcluded = new Set(Array.isArray(rec.manualExcludedIndices) ? rec.manualExcludedIndices : []);

    function computeCurrent() {
      var rawText = document.getElementById('stRawSamples').value;
      var method = document.getElementById('stOutlierMethod').value;
      var analysis = root.IEFormulas.analyzeTimeObservations(rawText, {
        method: method,
        manualExcludedIndices: Array.from(manualExcluded)
      });
      var rating = Number(document.getElementById('stRating').value) || 100;
      var allowP = Math.max(0, Number(document.getElementById('stAllowP').value) || 0);
      var allowF = Math.max(0, Number(document.getElementById('stAllowF').value) || 0);
      var allowD = Math.max(0, Number(document.getElementById('stAllowD').value) || 0);
      var allowO = Math.max(0, Number(document.getElementById('stAllowO').value) || 0);
      var totalAllow = root.IEFormulas.round(allowP + allowF + allowD + allowO, 2);
      var mode = document.getElementById('stAllowMode').value;
      var std = root.IEFormulas.calculateStandardTime(analysis.stats.mean, rating, totalAllow, mode);
      return {
        analysis: analysis,
        std: std,
        allowBreakdown: { personal: allowP, fatigue: allowF, delay: allowD, policy: allowO, total: totalAllow }
      };
    }

    function refreshLiveCalc() {
      var res;
      try {
        res = computeCurrent();
      } catch (err) {
        document.getElementById('stLiveCalcBox').innerHTML = '<strong style="color:var(--ie-danger);">' + esc(err.message) + '</strong>';
        return;
      }
      var chipsEl = document.getElementById('stSampleChips');
      if (res.analysis.items.length) {
        chipsEl.innerHTML = res.analysis.items.map(function (it) {
          var cls = it.excluded ? 'ie-badge warn' : 'ie-badge ok';
          var tag = it.autoOutlier ? ' [自动异常]' : (it.manualExcluded ? ' [人工剔除]' : '');
          var style = it.excluded ? 'text-decoration:line-through;cursor:pointer;' : 'cursor:pointer;';
          return '<span class="' + cls + '" style="' + style + '" data-sample-idx="' + it.index + '" title="点击切换人工剔除/保留">#' + (it.index + 1) + ' ' + it.value + 's' + tag + '</span>';
        }).join('');
        chipsEl.querySelectorAll('[data-sample-idx]').forEach(function (chip) {
          chip.onclick = function () {
            var idx = Number(chip.getAttribute('data-sample-idx'));
            if (manualExcluded.has(idx)) manualExcluded.delete(idx);
            else manualExcluded.add(idx);
            refreshLiveCalc();
          };
        });
      } else {
        chipsEl.innerHTML = '<span class="muted" style="font-size:12px;">尚未录入测时数据（可点击“开始秒表计时”实时采集或直接输入数字）。</span>';
      }

      var st = res.analysis.stats;
      var s = res.std;
      var sampleHint = st.count > 0 && st.count < st.requiredN
        ? '<span style="color:var(--ie-warn);">建议至少测时 ' + st.requiredN + ' 次（当前有效 ' + st.count + ' 次，95%置信度±5%误差）</span>'
        : (st.count > 0 ? '<span style="color:var(--ie-success);">样本量充分（推荐 ≥' + st.requiredN + ' 次）</span>' : '-');

      document.getElementById('stLiveCalcBox').innerHTML =
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;font-size:12px;">' +
          '<div><div class="muted">有效平均时间</div><strong>' + s.observedMeanSec + ' s</strong> (CV ' + st.cvPct + '%)</div>' +
          '<div><div class="muted">正常时间 (Tn)</div><strong>' + s.normalTimeSec + ' s</strong></div>' +
          '<div><div class="muted">总宽放率 (A)</div><strong>' + res.allowBreakdown.total + '%</strong> (' + (s.allowanceMode === 'outer' ? '外除' : '内乘') + ')</div>' +
          '<div><div class="muted">标准时间 (Ts)</div><strong style="font-size:15px;color:var(--ie-accent);">' + s.standardTimeSec + ' s</strong> (' + s.standardTimeMin + ' min)</div>' +
          '<div><div class="muted">理论单人 UPH</div><strong>' + s.theoreticalUph + ' 件/时</strong></div>' +
        '</div>' +
        '<div style="margin-top:6px;font-size:11px;">测时充分性校验：' + sampleHint + '</div>';
    }

    /* 绑定实时重算 */
    ['stRawSamples', 'stOutlierMethod', 'stRating', 'stAllowMode', 'stAllowP', 'stAllowF', 'stAllowD', 'stAllowO'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', refreshLiveCalc);
        el.addEventListener('change', refreshLiveCalc);
      }
    });

    /* 选择标准工序时自动填充工序名与默认工位 */
    document.getElementById('stFieldOpRef').onchange = function (e) {
      var op = maps.opMap[e.target.value];
      if (!op) return;
      document.getElementById('stFieldOpName').value = op.name;
      if (op.stationId) document.getElementById('stFieldStation').value = op.stationId;
    };

    /* 秒表控制 */
    var swToggle = document.getElementById('stSwToggle');
    var swLap = document.getElementById('stSwLap');
    var swReset = document.getElementById('stSwReset');
    var swDisp = document.getElementById('stSwDisplay');
    swToggle.onclick = function () {
      if (!_stopwatch.running) {
        _stopwatch.running = true;
        _stopwatch.startedAt = performance.now();
        swToggle.textContent = '停止秒表';
        swLap.disabled = false;
        _stopwatch.timer = setInterval(function () {
          swDisp.textContent = ((performance.now() - _stopwatch.startedAt) / 1000).toFixed(2) + ' s';
        }, 50);
      } else {
        stopStopwatch();
        swToggle.textContent = '开始秒表计时';
        swLap.disabled = true;
      }
    };
    swLap.onclick = function () {
      if (!_stopwatch.running) return;
      var elapsed = Number(((performance.now() - _stopwatch.startedAt) / 1000).toFixed(2));
      _stopwatch.startedAt = performance.now();
      var box = document.getElementById('stRawSamples');
      var cur = box.value.trim();
      box.value = cur ? (cur + ', ' + elapsed) : String(elapsed);
      refreshLiveCalc();
    };
    swReset.onclick = function () {
      stopStopwatch();
      swToggle.textContent = '开始秒表计时';
      swLap.disabled = true;
      swDisp.textContent = '0.00 s';
    };

    document.getElementById('stCancelBtn').onclick = function () {
      stopStopwatch();
      root.closeModal(true);
    };

    document.getElementById('stEditForm').onsubmit = function (ev) {
      ev.preventDefault();
      stopStopwatch();
      var opName = document.getElementById('stFieldOpName').value.trim();
      if (!opName) { notify('请输入工序名称'); return; }
      var calc;
      try { calc = computeCurrent(); } catch (err) { notify(err.message); return; }
      if (!calc.analysis.rawCount) { notify('请至少录入 1 次有效的测时数据（>0秒）'); return; }

      var prodId = document.getElementById('stFieldProd').value;
      var prod = maps.prodMap[prodId];
      var stationId = document.getElementById('stFieldStation').value;
      var station = maps.stMap[stationId];
      var bumpEl = document.getElementById('stBumpVersion');
      var version = document.getElementById('stVersion').value.trim() || 'V1.0';
      if (bumpEl && bumpEl.checked) version = nextVersion(rec.version);
      var reason = document.getElementById('stChangeReason').value.trim();
      var nowIso = new Date().toISOString();

      var logs = Array.isArray(rec.changeLog) ? rec.changeLog.slice() : [];
      logs.push({
        at: nowIso,
        version: version,
        prevStandardSec: existing ? existing.standardTimeSec : null,
        newStandardSec: calc.std.standardTimeSec,
        reason: reason || (existing ? '更新测时与参数' : '初始创建')
      });

      var savedRecord = {
        id: rec.id || uid(),
        productId: prodId,
        productLabel: prod ? (prod.pn + ' · ' + prod.name) : '',
        operationId: document.getElementById('stFieldOpRef').value,
        operationName: opName,
        stationId: stationId,
        stationName: station ? (station.code + ' · ' + station.name) : '',
        rawSamples: calc.analysis.items.map(function (i) { return i.value; }),
        rawCount: calc.analysis.rawCount,
        validCount: calc.analysis.validCount,
        outlierMethod: calc.analysis.method,
        manualExcludedIndices: Array.from(manualExcluded),
        observedMeanSec: calc.std.observedMeanSec,
        stdDevSec: calc.analysis.stats.stdDev,
        cvPct: calc.analysis.stats.cvPct,
        requiredN: calc.analysis.stats.requiredN,
        ratingPct: calc.std.ratingPct,
        allowanceMode: calc.std.allowanceMode,
        allowancePersonal: calc.allowBreakdown.personal,
        allowanceFatigue: calc.allowBreakdown.fatigue,
        allowanceDelay: calc.allowBreakdown.delay,
        allowancePolicy: calc.allowBreakdown.policy,
        allowancePct: calc.allowBreakdown.total,
        normalTimeSec: calc.std.normalTimeSec,
        standardTimeSec: calc.std.standardTimeSec,
        standardTimeMin: calc.std.standardTimeMin,
        theoreticalUph: calc.std.theoreticalUph,
        version: version,
        status: document.getElementById('stStatus').value,
        notes: existing ? (rec.notes || '') : reason,
        changeLog: logs,
        createdAt: rec.createdAt || nowIso,
        updatedAt: nowIso
      };

      root.IEDB.put('std_times', savedRecord).then(function () {
        return loadRecords();
      }).then(function () {
        root.closeModal(true);
        notify('标准工时已保存（' + savedRecord.version + ' · ' + savedRecord.standardTimeSec + 's）');
        var host = document.getElementById('ieStdTimeDbHost');
        if (host) renderDatabasePanel(host);
      }).catch(function (err) {
        notify('保存失败：' + err.message);
      });
    };

    refreshLiveCalc();
  }

  function stopStopwatch() {
    if (_stopwatch.timer) clearInterval(_stopwatch.timer);
    _stopwatch.timer = null;
    _stopwatch.running = false;
  }

  function openHistoryModal(rec) {
    var logs = Array.isArray(rec.changeLog) ? rec.changeLog.slice().reverse() : [];
    var rows = logs.length ? logs.map(function (l) {
      var prev = l.prevStandardSec != null ? (l.prevStandardSec + ' s → ') : '';
      return '<tr>' +
        '<td>' + esc(formatDateTime(l.at)) + '</td>' +
        '<td><span class="ie-badge primary">' + esc(l.version) + '</span></td>' +
        '<td class="num">' + esc(prev) + '<strong>' + esc(l.newStandardSec) + ' s</strong></td>' +
        '<td>' + esc(l.reason || '-') + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="4" class="ie-empty">暂无变更记录</td></tr>';

    root.openModal(
      '<div>' +
        '<h2 style="margin:0 0 8px;">工时变更记录 · ' + esc(rec.operationName) + '</h2>' +
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr><th>变更时间</th><th>版本</th><th class="num">标准工时变化</th><th>变更说明</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<div class="ie-form-actions"><button type="button" class="btn primary" onclick="closeModal(true)">关闭</button></div>' +
      '</div>'
    );
  }

  /* ---------- 真实 Excel (.xlsx) 与 JSON 导入导出 ---------- */
  function exportStdTimesExcel(list) {
    if (!list.length) { notify('当前没有可导出的标准工时记录'); return; }
    var loader = typeof root.ensureExcelJS === 'function' ? root.ensureExcelJS() : Promise.reject(new Error('ExcelJS 未就绪'));
    loader.then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook();
      wb.creator = 'IE Engineer Workbench';
      wb.created = new Date();
      var ws = wb.addWorksheet('标准工时台账');
      ws.columns = [
        { header: '序号', key: 'seq', width: 8 },
        { header: '产品型号', key: 'product', width: 24 },
        { header: '工序名称', key: 'op', width: 22 },
        { header: '工位', key: 'station', width: 18 },
        { header: '有效/总测次', key: 'cnt', width: 13 },
        { header: '平均观测(秒)', key: 'obs', width: 14 },
        { header: '评比(%)', key: 'rating', width: 11 },
        { header: '正常时间(秒)', key: 'normal', width: 14 },
        { header: '宽放率(%)', key: 'allow', width: 12 },
        { header: '宽放口径', key: 'mode', width: 12 },
        { header: '标准工时(秒)', key: 'std', width: 14 },
        { header: '理论UPH', key: 'uph', width: 12 },
        { header: '版本', key: 'ver', width: 10 },
        { header: '更新时间', key: 'updated', width: 18 }
      ];
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };

      list.forEach(function (r, idx) {
        var rowNum = idx + 2;
        ws.addRow({
          seq: idx + 1,
          product: r.productLabel || '-',
          op: r.operationName,
          station: r.stationName || '-',
          cnt: r.validCount + '/' + r.rawCount,
          obs: r.observedMeanSec,
          rating: r.ratingPct,
          normal: { formula: 'ROUND(F' + rowNum + '*G' + rowNum + '/100,3)', result: r.normalTimeSec },
          allow: r.allowancePct,
          mode: r.allowanceMode === 'outer' ? '外除法' : '内乘法',
          std: r.allowanceMode === 'outer'
            ? { formula: 'ROUND(H' + rowNum + '/(1-I' + rowNum + '/100),3)', result: r.standardTimeSec }
            : { formula: 'ROUND(H' + rowNum + '*(1+I' + rowNum + '/100),3)', result: r.standardTimeSec },
          uph: { formula: 'IF(K' + rowNum + '>0,ROUND(3600/K' + rowNum + ',2),0)', result: r.theoreticalUph },
          ver: r.version || 'V1.0',
          updated: formatDateTime(r.updatedAt)
        });
      });

      var sumRow = list.length + 2;
      ws.addRow({
        seq: '合计',
        std: { formula: 'SUM(K2:K' + (sumRow - 1) + ')' }
      });
      ws.getRow(sumRow).font = { bold: true };

      return wb.xlsx.writeBuffer();
    }).then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'IE_标准工时台账_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      notify('标准工时 Excel 台账已导出');
    }).catch(function (err) {
      notify('Excel 导出失败：' + (err.message || err));
    });
  }

  function exportStdTimesJson(list) {
    var payload = {
      type: 'ie_std_times_export',
      exportedAt: new Date().toISOString(),
      records: list
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'IE_标准工时数据库_' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    notify('已导出标准工时 JSON');
  }

  function importStdTimesJson(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(reader.result);
        var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.records) ? parsed.records : null);
        if (!list) throw new Error('文件格式不正确，缺少 records 数组');
        var valid = list.filter(function (x) { return x && x.id && x.operationName; });
        root.IEDB.bulkPut('std_times', valid).then(function (cnt) {
          return loadRecords().then(function () {
            var host = document.getElementById('ieStdTimeDbHost');
            if (host) renderDatabasePanel(host);
            notify('已成功导入 ' + cnt + ' 条标准工时记录');
          });
        });
      } catch (err) {
        notify('导入失败：' + err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------- 无损包装原有 #worktime 视图 ---------- */
  function install() {
    if (!root.renderers || typeof root.renderers.worktime !== 'function' || root.renderers.worktime.__ieStdWrapped) return;
    var origRenderWorktime = root.renderers.worktime;

    var wrapped = function () {
      var view = document.getElementById('view-worktime');
      if (!view) { origRenderWorktime(); return; }

      origRenderWorktime();
      var legacyNodes = Array.prototype.slice.call(view.childNodes);

      var switcher = document.createElement('div');
      switcher.className = 'ie-tabs';
      switcher.style.marginBottom = '14px';
      switcher.innerHTML =
        '<button type="button" class="ie-tab' + (_activeSubTab === 'database' ? ' active' : '') + '" data-wt-tab="database">标准工时测时与版本数据库</button>' +
        '<button type="button" class="ie-tab' + (_activeSubTab === 'legacy' ? ' active' : '') + '" data-wt-tab="legacy">产品工序工作簿（Univer / ExcelJS）</button>';

      var dbHost = document.createElement('div');
      dbHost.id = 'ieStdTimeDbHost';
      dbHost.hidden = _activeSubTab !== 'database';

      var legacyHost = document.createElement('div');
      legacyHost.id = 'ieLegacyWorktimeHost';
      legacyHost.hidden = _activeSubTab !== 'legacy';
      legacyNodes.forEach(function (n) { legacyHost.appendChild(n); });

      view.innerHTML = '';
      view.appendChild(switcher);
      view.appendChild(dbHost);
      view.appendChild(legacyHost);

      switcher.querySelectorAll('[data-wt-tab]').forEach(function (btn) {
        btn.onclick = function () {
          _activeSubTab = btn.getAttribute('data-wt-tab');
          switcher.querySelectorAll('[data-wt-tab]').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-wt-tab') === _activeSubTab);
          });
          dbHost.hidden = _activeSubTab !== 'database';
          legacyHost.hidden = _activeSubTab !== 'legacy';
          if (_activeSubTab === 'database') {
            loadRecords().then(function () { renderDatabasePanel(dbHost); });
          }
        };
      });

      if (_activeSubTab === 'database') {
        loadRecords().then(function () { renderDatabasePanel(dbHost); });
      }
    };
    wrapped.__ieStdWrapped = true;
    root.renderers.worktime = wrapped;

    if (root.IEEventBus) {
      root.IEEventBus.on('context:productChanged', function () {
        if ((location.hash || '').slice(1) === 'worktime' && _activeSubTab === 'database') {
          var host = document.getElementById('ieStdTimeDbHost');
          if (host) renderDatabasePanel(host);
        }
      });
    }
  }

  root.IEStdTimeModule = {
    install: install,
    loadRecords: loadRecords
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
