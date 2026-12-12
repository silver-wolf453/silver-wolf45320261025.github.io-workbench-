/* IE Engineer Workbench - Phase 4: MTM / PTS 动作分析模块
   严格合规：不预置伪造的 MTM 官方动作代码或 TMU 数据，支持用户导入合法获得的
   MTM-1 / MTM-2 / MTM-UAS / MOST 或自定义标准数据，自动汇总 TMU、换算秒数及多方案对比 */
(function (root) {
  var _subTab = 'analysis'; // 'analysis' | 'library'
  var _analyses = [];
  var _libraries = [];
  var _selectedId = '';
  var _compareIds = new Set();
  var _libSystemFilter = '';
  var _libSearch = '';

  var SYSTEMS = ['MTM-1', 'MTM-2', 'MTM-UAS', 'MOST', 'CUSTOM'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function uid(prefix) {
    return (prefix || 'pts') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function loadAll() {
    return Promise.all([
      root.IEDB.getAll('pts_analyses'),
      root.IEDB.getAll('pts_libraries')
    ]).then(function (res) {
      _analyses = res[0].sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      _libraries = res[1].sort(function (a, b) {
        return String(a.code || '').localeCompare(String(b.code || ''));
      });
      if (_selectedId && !_analyses.some(function (x) { return x.id === _selectedId; })) {
        _selectedId = _analyses[0] ? _analyses[0].id : '';
      } else if (!_selectedId && _analyses.length) {
        _selectedId = _analyses[0].id;
      }
    });
  }

  function currentScheme() {
    return _analyses.find(function (x) { return x.id === _selectedId; }) || null;
  }

  function saveScheme(scheme) {
    scheme.updatedAt = new Date().toISOString();
    return root.IEDB.put('pts_analyses', scheme).then(loadAll);
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ---------- 主渲染 ---------- */
  function renderMtmPtsView() {
    var view = document.getElementById('view-mtm-pts');
    if (!view) return;
    loadAll().then(function () {
      var tabsHtml =
        '<div class="ie-tabs">' +
          '<button type="button" class="ie-tab' + (_subTab === 'analysis' ? ' active' : '') + '" data-pts-tab="analysis">动作单元分析与多方案对比 (' + _analyses.length + ')</button>' +
          '<button type="button" class="ie-tab' + (_subTab === 'library' ? ' active' : '') + '" data-pts-tab="library">PTS 标准数据库管理 (' + _libraries.length + ')</button>' +
        '</div>';

      view.innerHTML = tabsHtml + '<div id="iePtsTabBody"></div>';
      view.querySelectorAll('[data-pts-tab]').forEach(function (btn) {
        btn.onclick = function () {
          _subTab = btn.getAttribute('data-pts-tab');
          renderMtmPtsView();
        };
      });

      var body = document.getElementById('iePtsTabBody');
      if (_subTab === 'analysis') renderAnalysisTab(body);
      else renderLibraryTab(body);
    });
  }

  /* ---------- 页签 1：动作分析与多方案对比 ---------- */
  function renderAnalysisTab(container) {
    var scheme = currentScheme();
    if (!scheme) {
      container.innerHTML =
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div><h2 class="ie-panel-title">MTM / PTS 动作分析系统</h2><p class="ie-panel-sub">支持 MTM-1 / MTM-2 / MTM-UAS / MOST 架构扩展（1 TMU = 0.036 秒）。请先在“PTS 标准数据库”导入您合法获得的标准数据，或直接新建分析方案录入 TMU。</p></div>' +
            '<div class="ie-toolbar-group">' +
              '<button type="button" class="btn primary sm" id="ptsNewSchemeBtn">＋ 新建动作分析方案</button>' +
              '<button type="button" class="btn sm" id="ptsGoLibBtn">管理 PTS 标准库</button>' +
            '</div>' +
          '</div>' +
          '<div class="ie-empty">暂无动作分析方案。点击「＋ 新建动作分析方案」开始拆解动作单元。</div>' +
        '</div>';
      container.querySelector('#ptsNewSchemeBtn').onclick = function () { openSchemeModal(null); };
      container.querySelector('#ptsGoLibBtn').onclick = function () { _subTab = 'library'; renderMtmPtsView(); };
      return;
    }

    var calc = root.IEFormulas.calculatePtsScheme(scheme.elements, {
      allowancePct: scheme.allowancePct,
      allowanceMode: scheme.allowanceMode
    });

    var schemeOpts = _analyses.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (s.id === _selectedId ? ' selected' : '') + '>' +
        esc(s.schemeName + ' [' + (s.systemType || 'CUSTOM') + ']' + (s.productLabel ? ' · ' + s.productLabel : '')) + '</option>';
    }).join('');

    var rowsHtml = calc.elements.length ? calc.elements.map(function (el, idx) {
      return '<tr>' +
        '<td class="num">' + el.seq + '</td>' +
        '<td><strong>' + esc(el.description) + '</strong></td>' +
        '<td><span class="ie-badge primary">' + esc(el.code || '-') + '</span></td>' +
        '<td>' + esc(el.condition || '-') + '</td>' +
        '<td class="num">' + (el.distanceCm ? esc(el.distanceCm) + ' cm' : '-') + '</td>' +
        '<td class="num">' + esc(el.tmuPerUnit) + '</td>' +
        '<td class="num">' + esc(el.frequency) + '</td>' +
        '<td>' + (el.simultaneous ? '<span class="ie-badge warn">同步(内限0)</span>' : '<span class="ie-badge ok">独立计入</span>') + '</td>' +
        '<td class="num"><strong>' + esc(el.effectiveTmu) + '</strong></td>' +
        '<td class="num">' + esc(el.effectiveSec) + ' s</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn sm" data-el-act="edit" data-idx="' + idx + '">编辑</button> ' +
          '<button type="button" class="btn sm" data-el-act="del" data-idx="' + idx + '">删除</button>' +
        '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="11" class="ie-empty">尚未拆解动作单元。点击「＋ 添加动作单元」录入动作代码、条件、距离与 TMU。</td></tr>';

    /* 多方案对比区块 */
    var compareHtml = buildCompareSection();

    container.innerHTML =
      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">MTM / PTS 动作分析工作台</h2>' +
            '<p class="ie-panel-sub">体系：' + esc(scheme.systemType) + ' ｜ 产品：' + esc(scheme.productLabel || '未绑定') + ' ｜ 工序：' + esc(scheme.operationName || '-') + '</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<select id="ptsSchemeSelect" class="ie-select" style="min-width:220px;">' + schemeOpts + '</select>' +
            '<button type="button" class="btn primary sm" id="ptsNewSchemeBtn">＋ 新建方案</button>' +
            '<button type="button" class="btn sm" id="ptsEditSchemeBtn">方案参数</button>' +
            '<button type="button" class="btn sm" id="ptsPushStdBtn">推送至标准工时库</button>' +
            '<button type="button" class="btn sm" id="ptsExportExcelBtn">导出 Excel</button>' +
            '<button type="button" class="btn sm" id="ptsDelSchemeBtn">删除方案</button>' +
          '</div>' +
        '</div>' +
        '<div class="ie-kpi-grid">' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">总 TMU 汇总</span><span class="ie-kpi-val">' + calc.totalTmu + '</span><span class="ie-kpi-meta">动作单元：' + calc.elementCount + ' 项</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">正常时间 (1 TMU = 0.036s)</span><span class="ie-kpi-val">' + calc.normalTimeSec + ' s</span><span class="ie-kpi-meta">' + calc.normalTimeMin + ' 分钟</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">标准时间 (含宽放 ' + calc.allowancePct + '%)</span><span class="ie-kpi-val" style="color:var(--ie-accent);">' + calc.standardTimeSec + ' s</span><span class="ie-kpi-meta">' + (calc.allowanceMode === 'outer' ? '外除法' : '内乘法') + ' · ' + calc.standardTimeMin + ' min</span></div>' +
          '<div class="ie-kpi-card"><span class="ie-kpi-label">理论单人 UPH</span><span class="ie-kpi-val">' + calc.theoreticalUph + '</span><span class="ie-kpi-meta">件 / 小时</span></div>' +
        '</div>' +
      '</div>' +

      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<h3 class="ie-panel-title" style="font-size:15px;">动作单元拆解明细</h3>' +
          '<button type="button" class="btn primary sm" id="ptsAddElBtn">＋ 添加动作单元</button>' +
        '</div>' +
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th class="num">#</th><th>动作单元描述</th><th>动作代码</th><th>动作条件</th><th class="num">距离</th>' +
          '<th class="num">单次TMU</th><th class="num">频次</th><th>同步标记</th><th class="num">有效TMU</th><th class="num">耗时(秒)</th><th>操作</th>' +
        '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
      '</div>' +
      compareHtml;

    container.querySelector('#ptsSchemeSelect').onchange = function (e) {
      _selectedId = e.target.value;
      renderMtmPtsView();
    };
    container.querySelector('#ptsNewSchemeBtn').onclick = function () { openSchemeModal(null); };
    container.querySelector('#ptsEditSchemeBtn').onclick = function () { openSchemeModal(scheme); };
    container.querySelector('#ptsPushStdBtn').onclick = function () { pushPtsToStdTime(scheme, calc); };
    container.querySelector('#ptsExportExcelBtn').onclick = function () { exportPtsExcel(scheme, calc); };
    container.querySelector('#ptsDelSchemeBtn').onclick = function () {
      if (confirm('确定删除动作分析方案「' + scheme.schemeName + '」？')) {
        root.IEDB.remove('pts_analyses', scheme.id).then(function () {
          _compareIds.delete(scheme.id);
          _selectedId = '';
          notify('已删除动作分析方案');
          renderMtmPtsView();
        });
      }
    };
    container.querySelector('#ptsAddElBtn').onclick = function () { openElementModal(scheme, -1); };

    container.querySelectorAll('[data-el-act]').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-el-act');
        var idx = Number(btn.getAttribute('data-idx'));
        if (act === 'edit') openElementModal(scheme, idx);
        else if (act === 'del') {
          scheme.elements.splice(idx, 1);
          saveScheme(scheme).then(renderMtmPtsView);
        }
      };
    });

    container.querySelectorAll('[data-cmp-id]').forEach(function (cb) {
      cb.onchange = function () {
        var id = cb.getAttribute('data-cmp-id');
        if (cb.checked) _compareIds.add(id);
        else _compareIds.delete(id);
        renderMtmPtsView();
      };
    });
  }

  function buildCompareSection() {
    if (_analyses.length < 2) {
      return '<div class="ie-panel"><h3 class="ie-panel-title" style="font-size:15px;">多方案对比</h3><p class="ie-panel-sub">创建 2 个及以上动作分析方案后，可在此勾选进行多方案 TMU 与工时对比。</p></div>';
    }
    var checks = _analyses.map(function (s) {
      return '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;margin-right:12px;cursor:pointer;">' +
        '<input type="checkbox" data-cmp-id="' + esc(s.id) + '"' + (_compareIds.has(s.id) ? ' checked' : '') + '> ' + esc(s.schemeName) + '</label>';
    }).join('');

    var selectedList = _analyses.filter(function (s) { return _compareIds.has(s.id); });
    var bodyHtml = '';
    if (selectedList.length >= 2) {
      var cmp = root.IEFormulas.comparePtsSchemes(selectedList);
      var rows = cmp.rows.map(function (r) {
        return '<tr>' +
          '<td><strong>' + esc(r.schemeName) + '</strong>' + (r.isBest ? ' <span class="ie-badge ok">最优方案</span>' : '') + '</td>' +
          '<td>' + esc(r.systemType) + '</td>' +
          '<td class="num">' + r.totalTmu + '</td>' +
          '<td class="num">' + r.normalTimeSec + ' s</td>' +
          '<td class="num"><strong>' + r.standardTimeSec + ' s</strong></td>' +
          '<td class="num">' + r.theoreticalUph + '</td>' +
          '<td class="num" style="color:' + (r.deltaTmuFromBase >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';">' +
            (r.deltaTmuFromBase >= 0 ? '-' : '+') + Math.abs(r.deltaTmuFromBase) + ' TMU (' + r.improvePctFromBase + '%)</td>' +
        '</tr>';
      }).join('');
      bodyHtml = '<div class="ie-table-wrap" style="margin-top:10px;"><table class="ie-table"><thead><tr>' +
        '<th>方案名称</th><th>PTS体系</th><th class="num">总TMU</th><th class="num">正常时间</th><th class="num">标准时间</th><th class="num">理论UPH</th><th class="num">较基准方案变化</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    } else {
      bodyHtml = '<p class="muted" style="font-size:12px;margin-top:8px;">请至少勾选 2 个方案以生成对比表。</p>';
    }

    return '<div class="ie-panel"><h3 class="ie-panel-title" style="font-size:15px;margin-bottom:8px;">多方案对比分析</h3><div>' + checks + '</div>' + bodyHtml + '</div>';
  }

  /* ---------- 页签 2：PTS 标准数据库（用户合法数据导入） ---------- */
  function renderLibraryTab(container) {
    var q = _libSearch.trim().toLowerCase();
    var filtered = _libraries.filter(function (item) {
      if (_libSystemFilter && item.systemType !== _libSystemFilter) return false;
      if (!q) return true;
      return (item.code + ' ' + item.category + ' ' + item.condition + ' ' + item.description).toLowerCase().indexOf(q) >= 0;
    });

    var sysOpts = '<option value="">全部体系</option>' + SYSTEMS.map(function (s) {
      return '<option value="' + s + '"' + (_libSystemFilter === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('');

    var rows = filtered.length ? filtered.map(function (it) {
      return '<tr>' +
        '<td><span class="ie-badge">' + esc(it.systemType) + '</span></td>' +
        '<td><strong>' + esc(it.code) + '</strong></td>' +
        '<td>' + esc(it.category || '-') + '</td>' +
        '<td>' + esc(it.condition || '-') + '</td>' +
        '<td class="num">' + (it.distanceCm ? esc(it.distanceCm) + ' cm' : '-') + '</td>' +
        '<td class="num"><strong>' + esc(it.tmu) + '</strong></td>' +
        '<td class="num">' + root.IEFormulas.round(it.tmu * 0.036, 4) + ' s</td>' +
        '<td>' + esc(it.description || '-') + '</td>' +
        '<td><button type="button" class="btn sm" data-lib-del="' + esc(it.id) + '">删除</button></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="9" class="ie-empty">当前 PTS 标准库为空。本系统遵循合规要求不内置伪造的 MTM 官方时间表，请点击「下载 CSV 导入模板」并导入您企业合法获得的标准 TMU 数据，或手动新增自定义动作代码。</td></tr>';

    container.innerHTML =
      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">PTS 标准数据库（用户合法数据导入）</h2>' +
            '<p class="ie-panel-sub">支持导入 MTM-1、MTM-2、MTM-UAS、MOST 及企业自定义标准动作代码；录入动作单元时输入代码将自动匹配 TMU。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="ptsLibAddBtn">＋ 手动新增代码</button>' +
            '<button type="button" class="btn sm" id="ptsLibImportCsvBtn">导入 CSV 标准库</button>' +
            '<button type="button" class="btn sm" id="ptsLibTemplateBtn">下载 CSV 导入模板</button>' +
            '<input type="file" id="ptsLibCsvFile" accept=".csv,text/csv" hidden>' +
          '</div>' +
        '</div>' +
        '<div class="ie-toolbar">' +
          '<div class="ie-toolbar-group">' +
            '<select id="ptsLibSysFilter" class="ie-select">' + sysOpts + '</select>' +
            '<input type="search" id="ptsLibSearch" class="ie-input" style="min-width:220px;" placeholder="搜索动作代码、类别或说明..." value="' + esc(_libSearch) + '">' +
          '</div>' +
        '</div>' +
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th>体系</th><th>动作代码</th><th>类别</th><th>条件</th><th class="num">距离</th><th class="num">TMU</th><th class="num">秒 (×0.036)</th><th>说明</th><th>操作</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '</div>';

    container.querySelector('#ptsLibAddBtn').onclick = openLibraryItemModal;
    container.querySelector('#ptsLibTemplateBtn').onclick = function () {
      var header = '\uFEFFsystemType,code,category,condition,distanceCm,tmu,description\r\n';
      downloadFile('PTS_标准动作库导入模板.csv', header, 'text/csv;charset=utf-8');
      notify('已下载空白 CSV 模板（请填入企业合法授权的标准 TMU 数据）');
    };
    var fileEl = container.querySelector('#ptsLibCsvFile');
    container.querySelector('#ptsLibImportCsvBtn').onclick = function () { fileEl.click(); };
    fileEl.onchange = function () {
      var f = fileEl.files && fileEl.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var parsed = root.IEFormulas.parsePtsLibraryCsv(reader.result);
        if (!parsed.records.length) {
          notify('导入失败：' + (parsed.errors[0] || '无有效数据行'));
          return;
        }
        root.IEDB.bulkPut('pts_libraries', parsed.records).then(function (cnt) {
          notify('已成功导入 ' + cnt + ' 条 PTS 动作代码' + (parsed.errors.length ? ('（跳过 ' + parsed.errors.length + ' 行无效数据）') : ''));
          renderMtmPtsView();
        });
      };
      reader.readAsText(f, 'utf-8');
    };

    container.querySelector('#ptsLibSysFilter').onchange = function (e) {
      _libSystemFilter = e.target.value;
      renderMtmPtsView();
    };
    var searchEl = container.querySelector('#ptsLibSearch');
    searchEl.oninput = function () {
      _libSearch = searchEl.value;
      renderMtmPtsView();
      var ref = document.getElementById('ptsLibSearch');
      if (ref) { ref.focus(); ref.setSelectionRange(ref.value.length, ref.value.length); }
    };

    container.querySelectorAll('[data-lib-del]').forEach(function (btn) {
      btn.onclick = function () {
        root.IEDB.remove('pts_libraries', btn.getAttribute('data-lib-del')).then(function () {
          notify('已删除该动作代码');
          renderMtmPtsView();
        });
      };
    });
  }

  /* ---------- 模态弹窗 ---------- */
  function openSchemeModal(existing) {
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [] };
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var s = existing || {
      schemeName: '',
      systemType: 'MTM-UAS',
      productId: activeProd ? activeProd.id : '',
      productLabel: activeProd ? (activeProd.pn + ' · ' + activeProd.name) : '',
      operationName: '',
      allowancePct: 15,
      allowanceMode: 'inner',
      elements: []
    };
    var prodOpts = '<option value="">-- 不绑定产品 --</option>' + snap.products.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === s.productId ? ' selected' : '') + '>' + esc(p.pn + ' · ' + p.name) + '</option>';
    }).join('');
    var sysOpts = SYSTEMS.map(function (sys) {
      return '<option value="' + sys + '"' + (sys === s.systemType ? ' selected' : '') + '>' + sys + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (existing ? '编辑动作分析方案' : '新建动作分析方案') + '</h2>' +
      '<form id="ptsSchemeForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field full"><label>方案名称 *</label><input class="ie-input" name="schemeName" required placeholder="例如：方案A - 单手装配法" value="' + esc(s.schemeName) + '"></div>' +
          '<div class="ie-form-field"><label>PTS 体系</label><select class="ie-select" name="systemType">' + sysOpts + '</select></div>' +
          '<div class="ie-form-field"><label>关联产品型号</label><select class="ie-select" name="productId">' + prodOpts + '</select></div>' +
          '<div class="ie-form-field"><label>工序名称</label><input class="ie-input" name="operationName" value="' + esc(s.operationName) + '"></div>' +
          '<div class="ie-form-field"><label>宽放率 (%)</label><input class="ie-input" type="number" step="0.5" min="0" name="allowancePct" value="' + esc(s.allowancePct) + '"></div>' +
          '<div class="ie-form-field full"><label>宽放计算口径</label><select class="ie-select" name="allowanceMode">' +
            '<option value="inner"' + (s.allowanceMode !== 'outer' ? ' selected' : '') + '>内乘法：Tn × (1 + A)</option>' +
            '<option value="outer"' + (s.allowanceMode === 'outer' ? ' selected' : '') + '>外除法：Tn / (1 - A)</option>' +
          '</select></div>' +
        '</div>' +
        '<div class="ie-form-actions"><button type="button" class="btn" onclick="closeModal(true)">取消</button><button type="submit" class="btn primary">保存方案</button></div>' +
      '</form>'
    );

    document.getElementById('ptsSchemeForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var prodId = fd.get('productId');
      var prod = snap.products.find(function (x) { return x.id === prodId; });
      var nowIso = new Date().toISOString();
      var record = Object.assign({}, s, {
        id: existing ? existing.id : uid('pts'),
        schemeName: String(fd.get('schemeName') || '').trim(),
        systemType: fd.get('systemType'),
        productId: prodId,
        productLabel: prod ? (prod.pn + ' · ' + prod.name) : '',
        operationName: String(fd.get('operationName') || '').trim(),
        allowancePct: Math.max(0, Number(fd.get('allowancePct')) || 0),
        allowanceMode: fd.get('allowanceMode'),
        elements: Array.isArray(s.elements) ? s.elements : [],
        createdAt: s.createdAt || nowIso,
        updatedAt: nowIso
      });
      saveScheme(record).then(function () {
        _selectedId = record.id;
        root.closeModal(true);
        notify('动作分析方案已保存');
        renderMtmPtsView();
      });
    };
  }

  function openElementModal(scheme, idx) {
    var el = idx >= 0 ? scheme.elements[idx] : {
      description: '', systemType: scheme.systemType || 'CUSTOM', code: '', condition: '', distanceCm: 0, tmuPerUnit: 0, frequency: 1, simultaneous: false
    };
    var libOpts = '<option value="">-- 从已导入的 PTS 库快速选码（可选） --</option>' + _libraries.map(function (l) {
      return '<option value="' + esc(l.id) + '">' + esc('[' + l.systemType + '] ' + l.code + ' · ' + l.tmu + ' TMU · ' + l.description) + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (idx >= 0 ? '编辑动作单元' : '添加动作单元') + '</h2>' +
      '<form id="ptsElForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field full"><label>从已导入 PTS 库联想填入</label><select class="ie-select" id="ptsElLibPick">' + libOpts + '</select></div>' +
          '<div class="ie-form-field full"><label>动作单元描述 *</label><input class="ie-input" id="ptsElDesc" name="description" required value="' + esc(el.description) + '" placeholder="例如：左手伸手抓取外壳并移至治具"></div>' +
          '<div class="ie-form-field"><label>动作代码</label><input class="ie-input" id="ptsElCode" name="code" value="' + esc(el.code) + '"></div>' +
          '<div class="ie-form-field"><label>动作条件</label><input class="ie-input" id="ptsElCond" name="condition" value="' + esc(el.condition) + '"></div>' +
          '<div class="ie-form-field"><label>动作距离 (cm)</label><input class="ie-input" id="ptsElDist" type="number" step="1" min="0" name="distanceCm" value="' + esc(el.distanceCm) + '"></div>' +
          '<div class="ie-form-field"><label>单次 TMU *</label><input class="ie-input" id="ptsElTmu" type="number" step="0.1" min="0" name="tmuPerUnit" required value="' + esc(el.tmuPerUnit) + '"></div>' +
          '<div class="ie-form-field"><label>频次</label><input class="ie-input" type="number" step="0.5" min="0" name="frequency" value="' + esc(el.frequency) + '"></div>' +
          '<div class="ie-form-field" style="justify-content:center;"><label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:16px;"><input type="checkbox" name="simultaneous"' + (el.simultaneous ? ' checked' : '') + '> 同步内限动作（计 0 TMU）</label></div>' +
        '</div>' +
        '<div class="ie-form-actions"><button type="button" class="btn" onclick="closeModal(true)">取消</button><button type="submit" class="btn primary">保存动作单元</button></div>' +
      '</form>'
    );

    document.getElementById('ptsElLibPick').onchange = function (e) {
      var found = _libraries.find(function (l) { return l.id === e.target.value; });
      if (!found) return;
      document.getElementById('ptsElCode').value = found.code;
      document.getElementById('ptsElCond').value = found.condition || '';
      document.getElementById('ptsElDist').value = found.distanceCm || 0;
      document.getElementById('ptsElTmu').value = found.tmu;
      if (!document.getElementById('ptsElDesc').value && found.description) {
        document.getElementById('ptsElDesc').value = found.description;
      }
    };

    document.getElementById('ptsElForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var item = {
        description: String(fd.get('description') || '').trim(),
        systemType: scheme.systemType || 'CUSTOM',
        code: String(fd.get('code') || '').trim(),
        condition: String(fd.get('condition') || '').trim(),
        distanceCm: Math.max(0, Number(fd.get('distanceCm')) || 0),
        tmuPerUnit: Math.max(0, Number(fd.get('tmuPerUnit')) || 0),
        frequency: Math.max(0, Number(fd.get('frequency')) || 1),
        simultaneous: fd.get('simultaneous') === 'on'
      };
      if (!Array.isArray(scheme.elements)) scheme.elements = [];
      if (idx >= 0) scheme.elements[idx] = item;
      else scheme.elements.push(item);
      saveScheme(scheme).then(function () {
        root.closeModal(true);
        notify('动作单元已保存');
        renderMtmPtsView();
      });
    };
  }

  function openLibraryItemModal() {
    var sysOpts = SYSTEMS.map(function (s) { return '<option value="' + s + '">' + s + '</option>'; }).join('');
    root.openModal(
      '<h2 style="margin:0 0 8px;">新增 PTS 标准动作代码</h2>' +
      '<form id="ptsLibItemForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>PTS 体系</label><select class="ie-select" name="systemType">' + sysOpts + '</select></div>' +
          '<div class="ie-form-field"><label>动作代码 *</label><input class="ie-input" name="code" required></div>' +
          '<div class="ie-form-field"><label>类别</label><input class="ie-input" name="category" placeholder="如：抓取与放置 / 工具使用"></div>' +
          '<div class="ie-form-field"><label>条件</label><input class="ie-input" name="condition"></div>' +
          '<div class="ie-form-field"><label>距离 (cm)</label><input class="ie-input" type="number" step="1" min="0" name="distanceCm" value="0"></div>' +
          '<div class="ie-form-field"><label>TMU 值 *</label><input class="ie-input" type="number" step="0.1" min="0" name="tmu" required></div>' +
          '<div class="ie-form-field full"><label>说明</label><input class="ie-input" name="description"></div>' +
        '</div>' +
        '<div class="ie-form-actions"><button type="button" class="btn" onclick="closeModal(true)">取消</button><button type="submit" class="btn primary">保存代码</button></div>' +
      '</form>'
    );
    document.getElementById('ptsLibItemForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var rec = {
        id: uid('ptslib'),
        systemType: fd.get('systemType'),
        code: String(fd.get('code') || '').trim(),
        category: String(fd.get('category') || '').trim(),
        condition: String(fd.get('condition') || '').trim(),
        distanceCm: Math.max(0, Number(fd.get('distanceCm')) || 0),
        tmu: Math.max(0, Number(fd.get('tmu')) || 0),
        description: String(fd.get('description') || '').trim(),
        importedAt: new Date().toISOString()
      };
      root.IEDB.put('pts_libraries', rec).then(function () {
        root.closeModal(true);
        notify('已添加 PTS 动作代码');
        renderMtmPtsView();
      });
    };
  }

  function pushPtsToStdTime(scheme, calc) {
    if (!calc.totalTmu) { notify('当前方案总 TMU 为 0，无法推送'); return; }
    var nowIso = new Date().toISOString();
    var rec = {
      id: uid('st_pts'),
      productId: scheme.productId || '',
      productLabel: scheme.productLabel || '',
      operationId: '',
      operationName: (scheme.operationName || scheme.schemeName) + ' [PTS]',
      stationId: '',
      stationName: '',
      rawSamples: [calc.normalTimeSec],
      rawCount: 1,
      validCount: 1,
      outlierMethod: 'none',
      manualExcludedIndices: [],
      observedMeanSec: calc.normalTimeSec,
      stdDevSec: 0,
      cvPct: 0,
      requiredN: 1,
      ratingPct: 100,
      allowanceMode: calc.allowanceMode,
      allowancePct: calc.allowancePct,
      normalTimeSec: calc.normalTimeSec,
      standardTimeSec: calc.standardTimeSec,
      standardTimeMin: calc.standardTimeMin,
      theoreticalUph: calc.theoreticalUph,
      version: 'V1.0',
      status: 'active',
      notes: '由 PTS 方案「' + scheme.schemeName + '」(' + calc.totalTmu + ' TMU) 推送',
      changeLog: [{ at: nowIso, version: 'V1.0', prevStandardSec: null, newStandardSec: calc.standardTimeSec, reason: '由 PTS 动作分析生成' }],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    root.IEDB.put('std_times', rec).then(function () {
      notify('已推送至标准工时数据库（' + rec.standardTimeSec + ' s）');
    });
  }

  function exportPtsExcel(scheme, calc) {
    var loader = typeof root.ensureExcelJS === 'function' ? root.ensureExcelJS() : Promise.reject(new Error('ExcelJS 未就绪'));
    loader.then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook();
      var ws = wb.addWorksheet('PTS动作分析');
      ws.columns = [
        { header: '序号', key: 'seq', width: 8 },
        { header: '动作描述', key: 'desc', width: 28 },
        { header: '动作代码', key: 'code', width: 14 },
        { header: '条件', key: 'cond', width: 16 },
        { header: '距离(cm)', key: 'dist', width: 11 },
        { header: '单次TMU', key: 'tmu', width: 12 },
        { header: '频次', key: 'freq', width: 10 },
        { header: '有效TMU', key: 'eff', width: 12 },
        { header: '耗时(秒)', key: 'sec', width: 13 }
      ];
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };

      calc.elements.forEach(function (el, i) {
        var r = i + 2;
        ws.addRow({
          seq: el.seq,
          desc: el.description,
          code: el.code,
          cond: el.condition,
          dist: el.distanceCm,
          tmu: el.tmuPerUnit,
          freq: el.frequency,
          eff: el.simultaneous ? 0 : { formula: 'F' + r + '*G' + r, result: el.effectiveTmu },
          sec: { formula: 'ROUND(H' + r + '*0.036,4)', result: el.effectiveSec }
        });
      });
      var sumRow = calc.elements.length + 2;
      ws.addRow({
        seq: '合计',
        eff: { formula: 'SUM(H2:H' + (sumRow - 1) + ')', result: calc.totalTmu },
        sec: { formula: 'SUM(I2:I' + (sumRow - 1) + ')', result: calc.normalTimeSec }
      });
      ws.getRow(sumRow).font = { bold: true };
      return wb.xlsx.writeBuffer();
    }).then(function (buf) {
      downloadFile('PTS动作分析_' + (scheme.schemeName || '方案').replace(/[\\/:*?"<>|]/g, '_') + '.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      notify('PTS 动作分析 Excel 已导出');
    }).catch(function (err) {
      notify('导出失败：' + (err.message || err));
    });
  }

  function install() {
    if (root.renderers) {
      root.renderers['mtm-pts'] = renderMtmPtsView;
    }
  }

  root.IEMtmPtsModule = {
    install: install,
    renderMtmPtsView: renderMtmPtsView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
