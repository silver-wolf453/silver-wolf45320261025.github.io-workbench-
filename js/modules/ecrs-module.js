/* IE Engineer Workbench - Phase 3: ECRS 改善分析模块
   支持：改善项目创建与管理、工序动作前后流程与时间录入、ECRS 分类、工时/人力/经济收益计算、
   SVG 矢量改善前后对比图、真实 Excel (.xlsx) 与 PDF 专业工程报告导出 */
(function (root) {
  var _projects = [];
  var _selectedId = '';

  var ECRS_META = {
    E: { label: 'E · 取消 (Eliminate)', short: 'E 取消', color: '#dc2626', bg: '#fef2f2' },
    C: { label: 'C · 合并 (Combine)', short: 'C 合并', color: '#2563eb', bg: '#eff6ff' },
    R: { label: 'R · 重排 (Rearrange)', short: 'R 重排', color: '#d97706', bg: '#fffbeb' },
    S: { label: 'S · 简化 (Simplify)', short: 'S 简化', color: '#059669', bg: '#ecfdf5' },
    K: { label: 'K · 保持 (Keep)', short: '保持', color: '#64748b', bg: '#f1f5f9' }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function uid(prefix) {
    return (prefix || 'ecrs') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function loadProjects() {
    return root.IEDB.getAll('ecrs_projects').then(function (list) {
      _projects = list.sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      if (_selectedId && !_projects.some(function (p) { return p.id === _selectedId; })) {
        _selectedId = _projects[0] ? _projects[0].id : '';
      } else if (!_selectedId && _projects.length) {
        _selectedId = _projects[0].id;
      }
      return _projects;
    });
  }

  function currentProject() {
    return _projects.find(function (p) { return p.id === _selectedId; }) || null;
  }

  function saveProject(proj) {
    proj.updatedAt = new Date().toISOString();
    return root.IEDB.put('ecrs_projects', proj).then(function () {
      return loadProjects();
    });
  }

  /* ---------- SVG 改善前后对比图与 ECRS 贡献图 ---------- */
  function buildComparisonSvg(metrics) {
    var steps = metrics.steps || [];
    if (!steps.length) {
      return '<div class="ie-empty">录入改善工序步骤后自动生成改善前后对比图</div>';
    }
    var maxVal = Math.max.apply(null, steps.map(function (s) { return Math.max(s.beforeSec, s.afterSec); }).concat([1]));
    var chartW = Math.max(540, steps.length * 88 + 90);
    var chartH = 250;
    var padL = 48, padR = 24, padT = 26, padB = 56;
    var plotH = chartH - padT - padB;
    var plotW = chartW - padL - padR;
    var groupW = plotW / steps.length;
    var barW = Math.min(26, Math.max(12, groupW * 0.3));

    var gridLines = '';
    for (var g = 0; g <= 4; g++) {
      var val = (maxVal * g) / 4;
      var y = padT + plotH - (plotH * g) / 4;
      gridLines += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (chartW - padR) + '" y2="' + y.toFixed(1) + '" stroke="#e2e8f0" stroke-dasharray="3,3"/>';
      gridLines += '<text x="' + (padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#64748b">' + root.IEFormulas.round(val, 1) + 's</text>';
    }

    var bars = steps.map(function (st, idx) {
      var cx = padL + idx * groupW + groupW / 2;
      var hB = (st.beforeSec / maxVal) * plotH;
      var hA = (st.afterSec / maxVal) * plotH;
      var yB = padT + plotH - hB;
      var yA = padT + plotH - hA;
      var label = st.stepName.length > 7 ? st.stepName.slice(0, 7) + '…' : st.stepName;
      var catMeta = ECRS_META[st.ecrsType] || ECRS_META.K;
      return (
        '<g>' +
          '<rect x="' + (cx - barW - 2).toFixed(1) + '" y="' + yB.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + hB.toFixed(1) + '" rx="3" fill="#94a3b8"><title>' + esc(st.stepName) + ' 改善前: ' + st.beforeSec + 's</title></rect>' +
          '<text x="' + (cx - barW / 2 - 2).toFixed(1) + '" y="' + Math.max(12, yB - 4).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="#475569">' + st.beforeSec + '</text>' +
          '<rect x="' + (cx + 2).toFixed(1) + '" y="' + yA.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + hA.toFixed(1) + '" rx="3" fill="#1d4ed8"><title>' + esc(st.stepName) + ' 改善后: ' + st.afterSec + 's (节省 ' + st.savedSec + 's)</title></rect>' +
          '<text x="' + (cx + barW / 2 + 2).toFixed(1) + '" y="' + Math.max(12, yA - 4).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="#1d4ed8" font-weight="600">' + st.afterSec + '</text>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 16) + '" text-anchor="middle" font-size="10.5" fill="#1e293b">' + esc(label) + '</text>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 31) + '" text-anchor="middle" font-size="10" font-weight="700" fill="' + catMeta.color + '">' + esc(catMeta.short) + '</text>' +
        '</g>'
      );
    }).join('');

    return (
      '<div style="overflow-x:auto;">' +
        '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 ' + chartW + ' ' + chartH + '" style="min-width:480px;max-height:270px;display:block;">' +
          '<g transform="translate(' + padL + ',12)">' +
            '<rect width="10" height="10" rx="2" fill="#94a3b8"/><text x="14" y="9" font-size="11" fill="#475569">改善前 (秒)</text>' +
            '<rect x="92" width="10" height="10" rx="2" fill="#1d4ed8"/><text x="106" y="9" font-size="11" fill="#1d4ed8">改善后 (秒)</text>' +
          '</g>' +
          gridLines +
          '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (chartW - padR) + '" y2="' + (padT + plotH) + '" stroke="#cbd5e1"/>' +
          bars +
        '</svg>' +
      '</div>'
    );
  }

  function buildCategoryBreakdownHtml(metrics) {
    var totalSaved = Math.max(0.001, metrics.savedSec);
    return ['E', 'C', 'R', 'S'].map(function (key) {
      var item = metrics.byCategory[key];
      var meta = ECRS_META[key];
      var pct = metrics.savedSec > 0 ? Math.max(0, Math.min(100, root.IEFormulas.round((item.savedSec / totalSaved) * 100, 1))) : 0;
      return (
        '<div style="margin-bottom:8px;">' +
          '<div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">' +
            '<strong style="color:' + meta.color + ';">' + esc(meta.label) + '（' + item.count + ' 项）</strong>' +
            '<span>节省 <strong>' + item.savedSec + ' s</strong>（' + pct + '%）</span>' +
          '</div>' +
          '<div style="height:8px;background:#e2e8f0;border-radius:999px;overflow:hidden;">' +
            '<div style="width:' + pct + '%;height:100%;background:' + meta.color + ';border-radius:999px;"></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  /* ---------- 主视图渲染 ---------- */
  function renderEcrsView() {
    var view = document.getElementById('view-ecrs-analysis');
    if (!view) return;

    loadProjects().then(function () {
      var proj = currentProject();
      var projOptions = _projects.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === _selectedId ? ' selected' : '') + '>' + esc(p.title + (p.productLabel ? ' [' + p.productLabel + ']' : '')) + '</option>';
      }).join('');

      if (!proj) {
        view.innerHTML =
          '<div class="ie-panel">' +
            '<div class="ie-panel-head">' +
              '<div><h2 class="ie-panel-title">ECRS 改善分析中心</h2><p class="ie-panel-sub">建立专业 ECRS 改善数据库，核算工时节省、人力节省与投资回报，并导出 Excel / PDF 工程报告。</p></div>' +
              '<button type="button" class="btn primary sm" id="ecrsNewProjBtn">＋ 新建 ECRS 改善项目</button>' +
            '</div>' +
            '<div class="ie-empty">暂无 ECRS 改善项目。点击右上角「＋ 新建 ECRS 改善项目」开始建立首个真实改善分析。</div>' +
          '</div>';
        view.querySelector('#ecrsNewProjBtn').onclick = function () { openProjectModal(null); };
        return;
      }

      var m = root.IEFormulas.calculateEcrsMetrics(proj);
      var stepsRows = m.steps.length ? m.steps.map(function (st, idx) {
        var meta = ECRS_META[st.ecrsType] || ECRS_META.K;
        return '<tr>' +
          '<td class="num">' + st.seq + '</td>' +
          '<td><strong>' + esc(st.stepName) + '</strong></td>' +
          '<td>' + esc(st.beforeProcess || '-') + '</td>' +
          '<td class="num">' + st.beforeSec + '</td>' +
          '<td><span class="ie-badge" style="background:' + meta.bg + ';color:' + meta.color + ';border-color:' + meta.color + '44;">' + esc(meta.short) + '</span></td>' +
          '<td>' + esc(st.measure || '-') + '</td>' +
          '<td>' + esc(st.afterProcess || '-') + '</td>' +
          '<td class="num">' + st.afterSec + '</td>' +
          '<td class="num" style="color:' + (st.savedSec >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';font-weight:700;">' + (st.savedSec >= 0 ? '+' : '') + st.savedSec + ' s</td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="btn sm" data-step-act="edit" data-idx="' + idx + '">编辑</button> ' +
            '<button type="button" class="btn sm" data-step-act="del" data-idx="' + idx + '">删除</button>' +
          '</td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="10" class="ie-empty">尚未录入工序与动作步骤。点击「＋ 添加改善动作步骤」录入改善前后流程与时间。</td></tr>';

      view.innerHTML =
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div>' +
              '<h2 class="ie-panel-title">ECRS 改善分析中心</h2>' +
              '<p class="ie-panel-sub">关联产品：' + esc(proj.productLabel || '未绑定') + ' ｜ 车间/产线：' + esc(proj.lineName || '-') + ' ｜ 负责人：' + esc(proj.owner || '-') + '</p>' +
            '</div>' +
            '<div class="ie-toolbar-group">' +
              '<select id="ecrsProjSelect" class="ie-select" style="min-width:220px;">' + projOptions + '</select>' +
              '<button type="button" class="btn primary sm" id="ecrsNewProjBtn">＋ 新建项目</button>' +
              '<button type="button" class="btn sm" id="ecrsEditProjBtn">项目参数</button>' +
              '<button type="button" class="btn sm" id="ecrsExportExcelBtn">导出 Excel</button>' +
              '<button type="button" class="btn sm" id="ecrsExportPdfBtn">导出 PDF 报告</button>' +
              '<button type="button" class="btn sm" id="ecrsDelProjBtn">删除项目</button>' +
            '</div>' +
          '</div>' +

          '<div class="ie-kpi-grid">' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">改善前 / 改善后总工时</span><span class="ie-kpi-val" style="font-size:20px;">' + m.totalBeforeSec + 's → ' + m.totalAfterSec + 's</span><span class="ie-kpi-meta">UPH: ' + m.uphBefore + ' → ' + m.uphAfter + ' (+' + m.uphGainPct + '%)</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">单件工时节省</span><span class="ie-kpi-val" style="color:var(--ie-success);">' + m.savedSec + ' s</span><span class="ie-kpi-meta">工时改善率：' + m.improvePct + '%</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">人力节省分析</span><span class="ie-kpi-val">' + m.effectiveHeadcountSaved + ' 人</span><span class="ie-kpi-meta">年节省工时：' + m.annualSavedHours + ' h</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">年化经济收益</span><span class="ie-kpi-val" style="font-size:20px;color:var(--ie-accent);">¥ ' + m.annualSavingsCost.toLocaleString('zh-CN') + '</span><span class="ie-kpi-meta">投入 ¥' + m.investCost.toLocaleString('zh-CN') + (m.paybackMonths > 0 ? (' · 回收期 ' + m.paybackMonths + ' 月') : '') + '</span></div>' +
          '</div>' +
        '</div>' +

        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<h3 class="ie-panel-title" style="font-size:15px;">工序与动作 ECRS 改善明细表（共 ' + m.stepCount + ' 步）</h3>' +
            '<div class="ie-toolbar-group">' +
              '<button type="button" class="btn primary sm" id="ecrsAddStepBtn">＋ 添加改善动作步骤</button>' +
              '<button type="button" class="btn sm" id="ecrsImportStdBtn">从标准工时库引入</button>' +
            '</div>' +
          '</div>' +
          '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
            '<th class="num">#</th><th>工序/动作名称</th><th>改善前流程</th><th class="num">改善前(s)</th>' +
            '<th>ECRS分类</th><th>改善措施</th><th>改善后流程</th><th class="num">改善后(s)</th><th class="num">工时节省</th><th>操作</th>' +
          '</tr></thead><tbody>' + stepsRows + '</tbody></table></div>' +
        '</div>' +

        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;">' +
          '<div class="ie-panel">' +
            '<h3 class="ie-panel-title" style="font-size:15px;margin-bottom:10px;">改善前后工时对比图</h3>' +
            buildComparisonSvg(m) +
          '</div>' +
          '<div class="ie-panel">' +
            '<h3 class="ie-panel-title" style="font-size:15px;margin-bottom:12px;">ECRS 四类改善贡献占比</h3>' +
            buildCategoryBreakdownHtml(m) +
          '</div>' +
        '</div>';

      view.querySelector('#ecrsProjSelect').onchange = function (e) {
        _selectedId = e.target.value;
        renderEcrsView();
      };
      view.querySelector('#ecrsNewProjBtn').onclick = function () { openProjectModal(null); };
      view.querySelector('#ecrsEditProjBtn').onclick = function () { openProjectModal(proj); };
      view.querySelector('#ecrsExportExcelBtn').onclick = function () { exportEcrsExcel(proj, m); };
      view.querySelector('#ecrsExportPdfBtn').onclick = function () { exportEcrsPdf(proj, m); };
      view.querySelector('#ecrsDelProjBtn').onclick = function () {
        if (confirm('确定删除 ECRS 改善项目「' + proj.title + '」？')) {
          root.IEDB.remove('ecrs_projects', proj.id).then(function () {
            _selectedId = '';
            notify('已删除 ECRS 项目');
            renderEcrsView();
          });
        }
      };
      view.querySelector('#ecrsAddStepBtn').onclick = function () { openStepModal(proj, -1); };
      view.querySelector('#ecrsImportStdBtn').onclick = function () { importFromStdTimes(proj); };

      view.querySelectorAll('[data-step-act]').forEach(function (btn) {
        btn.onclick = function () {
          var act = btn.getAttribute('data-step-act');
          var idx = Number(btn.getAttribute('data-idx'));
          if (act === 'edit') openStepModal(proj, idx);
          else if (act === 'del') {
            if (confirm('确定删除该改善步骤？')) {
              proj.steps.splice(idx, 1);
              saveProject(proj).then(renderEcrsView);
            }
          }
        };
      });
    });
  }

  /* ---------- 项目与步骤弹窗 ---------- */
  function openProjectModal(existing) {
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [] };
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var p = existing || {
      title: '',
      productId: activeProd ? activeProd.id : '',
      productLabel: activeProd ? (activeProd.pn + ' · ' + activeProd.name) : '',
      lineName: activeProd ? (activeProd.lineName || '') : '',
      owner: '',
      annualVolume: 50000,
      workHoursPerDay: 8,
      workDaysPerYear: 250,
      hourlyWage: 35,
      investCost: 0,
      headcountBefore: 0,
      headcountAfter: 0,
      status: 'analyzing',
      steps: []
    };

    var prodOpts = '<option value="">-- 不绑定特定产品 --</option>' + snap.products.map(function (item) {
      return '<option value="' + esc(item.id) + '"' + (item.id === p.productId ? ' selected' : '') + '>' + esc(item.pn + ' · ' + item.name) + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (existing ? '编辑 ECRS 改善项目参数' : '新建 ECRS 改善项目') + '</h2>' +
      '<form id="ecrsProjForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field full"><label>改善项目名称 *</label><input class="ie-input" name="title" required placeholder="例如：控制器总装线动作简化改善" value="' + esc(p.title) + '"></div>' +
          '<div class="ie-form-field"><label>关联产品型号</label><select class="ie-select" name="productId">' + prodOpts + '</select></div>' +
          '<div class="ie-form-field"><label>车间 / 产线</label><input class="ie-input" name="lineName" value="' + esc(p.lineName) + '"></div>' +
          '<div class="ie-form-field"><label>IE 负责人</label><input class="ie-input" name="owner" value="' + esc(p.owner) + '"></div>' +
          '<div class="ie-form-field"><label>年需求产量 (件/年)</label><input class="ie-input" type="number" min="0" step="100" name="annualVolume" value="' + esc(p.annualVolume) + '"></div>' +
          '<div class="ie-form-field"><label>小时人工费率 (元/时)</label><input class="ie-input" type="number" min="0" step="1" name="hourlyWage" value="' + esc(p.hourlyWage) + '"></div>' +
          '<div class="ie-form-field"><label>改善投入成本 (元)</label><input class="ie-input" type="number" min="0" step="100" name="investCost" value="' + esc(p.investCost) + '"></div>' +
          '<div class="ie-form-field"><label>日有效工时 (小时)</label><input class="ie-input" type="number" min="1" step="0.5" name="workHoursPerDay" value="' + esc(p.workHoursPerDay) + '"></div>' +
          '<div class="ie-form-field"><label>年工作日 (天)</label><input class="ie-input" type="number" min="1" step="1" name="workDaysPerYear" value="' + esc(p.workDaysPerYear) + '"></div>' +
          '<div class="ie-form-field"><label>改善前配置人力 (可选)</label><input class="ie-input" type="number" min="0" step="1" name="headcountBefore" value="' + esc(p.headcountBefore) + '"></div>' +
          '<div class="ie-form-field"><label>改善后配置人力 (可选)</label><input class="ie-input" type="number" min="0" step="1" name="headcountAfter" value="' + esc(p.headcountAfter) + '"></div>' +
        '</div>' +
        '<div class="ie-form-actions">' +
          '<button type="button" class="btn" onclick="closeModal(true)">取消</button>' +
          '<button type="submit" class="btn primary">保存项目</button>' +
        '</div>' +
      '</form>'
    );

    document.getElementById('ecrsProjForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var prodId = fd.get('productId');
      var prod = snap.products.find(function (x) { return x.id === prodId; });
      var nowIso = new Date().toISOString();
      var record = Object.assign({}, p, {
        id: existing ? existing.id : uid('ecrs'),
        title: String(fd.get('title') || '').trim(),
        productId: prodId,
        productLabel: prod ? (prod.pn + ' · ' + prod.name) : '',
        lineName: String(fd.get('lineName') || '').trim(),
        owner: String(fd.get('owner') || '').trim(),
        annualVolume: Number(fd.get('annualVolume')) || 0,
        hourlyWage: Number(fd.get('hourlyWage')) || 0,
        investCost: Number(fd.get('investCost')) || 0,
        workHoursPerDay: Number(fd.get('workHoursPerDay')) || 8,
        workDaysPerYear: Number(fd.get('workDaysPerYear')) || 250,
        headcountBefore: Number(fd.get('headcountBefore')) || 0,
        headcountAfter: Number(fd.get('headcountAfter')) || 0,
        steps: Array.isArray(p.steps) ? p.steps : [],
        createdAt: p.createdAt || nowIso,
        updatedAt: nowIso
      });
      saveProject(record).then(function () {
        _selectedId = record.id;
        root.closeModal(true);
        notify('ECRS 项目已保存');
        renderEcrsView();
      });
    };
  }

  function openStepModal(proj, idx) {
    var st = idx >= 0 ? proj.steps[idx] : {
      stepName: '',
      beforeProcess: '',
      beforeSec: 0,
      ecrsType: 'S',
      measure: '',
      afterProcess: '',
      afterSec: 0
    };

    var catOpts = Object.keys(ECRS_META).map(function (k) {
      return '<option value="' + k + '"' + (st.ecrsType === k ? ' selected' : '') + '>' + esc(ECRS_META[k].label) + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (idx >= 0 ? '编辑 ECRS 改善步骤' : '添加 ECRS 改善步骤') + '</h2>' +
      '<form id="ecrsStepForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>工序 / 动作名称 *</label><input class="ie-input" name="stepName" required value="' + esc(st.stepName) + '"></div>' +
          '<div class="ie-form-field"><label>ECRS 分类</label><select class="ie-select" id="ecrsStepType" name="ecrsType">' + catOpts + '</select></div>' +
          '<div class="ie-form-field full"><label>改善前作业流程</label><input class="ie-input" name="beforeProcess" value="' + esc(st.beforeProcess) + '" placeholder="描述原作业步骤、工具与动作要点"></div>' +
          '<div class="ie-form-field"><label>改善前动作时间 (秒) *</label><input class="ie-input" type="number" step="0.1" min="0" name="beforeSec" required value="' + esc(st.beforeSec) + '"></div>' +
          '<div class="ie-form-field"><label>改善后动作时间 (秒) *</label><input class="ie-input" id="ecrsStepAfterSec" type="number" step="0.1" min="0" name="afterSec" required value="' + esc(st.afterSec) + '"></div>' +
          '<div class="ie-form-field full"><label>改善措施 (IE 方案)</label><textarea class="ie-textarea" rows="2" name="measure" placeholder="例如：导入双轴电批同时锁附、防呆治具免二次定位">' + esc(st.measure) + '</textarea></div>' +
          '<div class="ie-form-field full"><label>改善后作业流程</label><input class="ie-input" name="afterProcess" value="' + esc(st.afterProcess) + '" placeholder="描述改善后的新标准动作流程"></div>' +
        '</div>' +
        '<div class="ie-form-actions">' +
          '<button type="button" class="btn" onclick="closeModal(true)">取消</button>' +
          '<button type="submit" class="btn primary">保存步骤</button>' +
        '</div>' +
      '</form>'
    );

    var typeEl = document.getElementById('ecrsStepType');
    var afterEl = document.getElementById('ecrsStepAfterSec');
    typeEl.onchange = function () {
      if (typeEl.value === 'E') afterEl.value = '0';
    };

    document.getElementById('ecrsStepForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var ecrsType = fd.get('ecrsType');
      var entry = {
        stepName: String(fd.get('stepName') || '').trim(),
        beforeProcess: String(fd.get('beforeProcess') || '').trim(),
        beforeSec: Math.max(0, Number(fd.get('beforeSec')) || 0),
        ecrsType: ecrsType,
        measure: String(fd.get('measure') || '').trim(),
        afterProcess: String(fd.get('afterProcess') || '').trim(),
        afterSec: ecrsType === 'E' ? 0 : Math.max(0, Number(fd.get('afterSec')) || 0)
      };
      if (!Array.isArray(proj.steps)) proj.steps = [];
      if (idx >= 0) proj.steps[idx] = entry;
      else proj.steps.push(entry);

      saveProject(proj).then(function () {
        root.closeModal(true);
        notify('改善步骤已保存');
        renderEcrsView();
      });
    };
  }

  function importFromStdTimes(proj) {
    root.IEDB.getAll('std_times').then(function (list) {
      var candidates = proj.productId
        ? list.filter(function (x) { return x.productId === proj.productId; })
        : list;
      if (!candidates.length) {
        notify('标准工时数据库中暂无匹配工序，请先在「标准工时管理」中录入测时记录');
        return;
      }
      if (!Array.isArray(proj.steps)) proj.steps = [];
      candidates.forEach(function (st) {
        proj.steps.push({
          stepName: st.operationName,
          beforeProcess: '源自标准工时 ' + (st.version || 'V1.0') + (st.stationName ? (' (' + st.stationName + ')') : ''),
          beforeSec: st.standardTimeSec,
          ecrsType: 'K',
          measure: '',
          afterProcess: '',
          afterSec: st.standardTimeSec
        });
      });
      return saveProject(proj).then(function () {
        notify('已从标准工时库引入 ' + candidates.length + ' 条工序作为改善前基准');
        renderEcrsView();
      });
    });
  }

  /* ---------- Excel (.xlsx) 与 PDF 专业工程报告导出 ---------- */
  function exportEcrsExcel(proj, m) {
    var loader = typeof root.ensureExcelJS === 'function' ? root.ensureExcelJS() : Promise.reject(new Error('ExcelJS 未就绪'));
    loader.then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook();
      wb.creator = 'IE Engineer Workbench';
      wb.created = new Date();

      var ws1 = wb.addWorksheet('改善总览与收益');
      ws1.columns = [{ width: 22 }, { width: 28 }, { width: 22 }, { width: 24 }];
      ws1.addRow(['IE Engineer Workbench · ECRS 改善分析报告']).font = { bold: true, size: 14 };
      ws1.addRow([]);
      ws1.addRow(['改善项目名称', proj.title, '关联产品型号', proj.productLabel || '-']);
      ws1.addRow(['车间 / 产线', proj.lineName || '-', 'IE 负责人', proj.owner || '-']);
      ws1.addRow(['改善前总工时 (秒)', m.totalBeforeSec, '改善后总工时 (秒)', m.totalAfterSec]);
      ws1.addRow(['单件工时节省 (秒)', m.savedSec, '工时改善率 (%)', m.improvePct]);
      ws1.addRow(['改善前 UPH', m.uphBefore, '改善后 UPH', m.uphAfter]);
      ws1.addRow(['节省人力 (人)', m.effectiveHeadcountSaved, '年节省工时 (小时)', m.annualSavedHours]);
      ws1.addRow(['年化经济收益 (元)', m.annualSavingsCost, '改善投入成本 (元)', m.investCost]);
      ws1.addRow(['净收益 (元)', m.netAnnualBenefit, '投资回收期 (月)', m.paybackMonths]);

      var ws2 = wb.addWorksheet('ECRS动作改善明细');
      ws2.columns = [
        { header: '序号', key: 'seq', width: 8 },
        { header: '工序/动作名称', key: 'name', width: 22 },
        { header: '改善前作业流程', key: 'bp', width: 28 },
        { header: '改善前时间(秒)', key: 'bs', width: 15 },
        { header: 'ECRS分类', key: 'cat', width: 12 },
        { header: '改善措施', key: 'ms', width: 28 },
        { header: '改善后作业流程', key: 'ap', width: 28 },
        { header: '改善后时间(秒)', key: 'as', width: 15 },
        { header: '工时节省(秒)', key: 'sv', width: 15 }
      ];
      ws2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

      m.steps.forEach(function (st, i) {
        var r = i + 2;
        ws2.addRow({
          seq: st.seq,
          name: st.stepName,
          bp: st.beforeProcess,
          bs: st.beforeSec,
          cat: (ECRS_META[st.ecrsType] || ECRS_META.K).short,
          ms: st.measure,
          ap: st.afterProcess,
          as: st.afterSec,
          sv: { formula: 'D' + r + '-H' + r, result: st.savedSec }
        });
      });

      var totalRow = m.steps.length + 2;
      ws2.addRow({
        seq: '合计',
        bs: { formula: 'SUM(D2:D' + (totalRow - 1) + ')', result: m.totalBeforeSec },
        as: { formula: 'SUM(H2:H' + (totalRow - 1) + ')', result: m.totalAfterSec },
        sv: { formula: 'SUM(I2:I' + (totalRow - 1) + ')', result: m.savedSec }
      });
      ws2.getRow(totalRow).font = { bold: true };

      return wb.xlsx.writeBuffer();
    }).then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'ECRS改善报告_' + (proj.title || '项目').replace(/[\\/:*?"<>|]/g, '_') + '.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      notify('ECRS 改善报告 Excel 已导出');
    }).catch(function (err) {
      notify('Excel 导出失败：' + (err.message || err));
    });
  }

  function exportEcrsPdf(proj, m) {
    var win = window.open('', '_blank', 'width=1024,height=780');
    if (!win) { notify('浏览器拦截了打印窗口，请允许弹窗后重试'); return; }
    var rows = m.steps.map(function (st) {
      return '<tr><td>' + st.seq + '</td><td>' + esc(st.stepName) + '</td><td>' + esc(st.beforeProcess) + '</td><td style="text-align:right;">' + st.beforeSec + '</td><td>' + esc((ECRS_META[st.ecrsType] || ECRS_META.K).short) + '</td><td>' + esc(st.measure) + '</td><td>' + esc(st.afterProcess) + '</td><td style="text-align:right;">' + st.afterSec + '</td><td style="text-align:right;font-weight:700;">' + st.savedSec + '</td></tr>';
    }).join('');
    win.document.write(
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>ECRS 改善分析报告 - ' + esc(proj.title) + '</title>' +
      '<style>@page{size:A4 landscape;margin:12mm}body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#0f172a;margin:0;padding:16px}h1{font-size:18px;margin:0 0 4px}.meta{font-size:12px;color:#475569;margin-bottom:12px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}.kpi{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px}.kpi small{display:block;color:#64748b;font-size:11px}.kpi strong{font-size:16px}table{width:100%;border-collapse:collapse;font-size:11.5px;margin-top:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body>' +
      '<h1>ECRS 工业工程改善分析报告 · ' + esc(proj.title) + '</h1>' +
      '<div class="meta">关联产品：' + esc(proj.productLabel || '-') + ' ｜ 车间/产线：' + esc(proj.lineName || '-') + ' ｜ 负责人：' + esc(proj.owner || '-') + ' ｜ 生成日期：' + new Date().toISOString().slice(0, 10) + '</div>' +
      '<div class="kpis">' +
        '<div class="kpi"><small>改善前 → 改善后总工时</small><strong>' + m.totalBeforeSec + 's → ' + m.totalAfterSec + 's</strong></div>' +
        '<div class="kpi"><small>单件工时节省 / 改善率</small><strong>' + m.savedSec + 's (' + m.improvePct + '%)</strong></div>' +
        '<div class="kpi"><small>人力节省 / 年省工时</small><strong>' + m.effectiveHeadcountSaved + ' 人 / ' + m.annualSavedHours + ' h</strong></div>' +
        '<div class="kpi"><small>年化经济收益</small><strong>¥ ' + m.annualSavingsCost.toLocaleString('zh-CN') + '</strong></div>' +
      '</div>' +
      buildComparisonSvg(m) +
      '<table><thead><tr><th>#</th><th>工序/动作</th><th>改善前流程</th><th>改善前(s)</th><th>ECRS</th><th>改善措施</th><th>改善后流程</th><th>改善后(s)</th><th>节省(s)</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<script>window.onload=function(){window.print();};</script></body></html>'
    );
    win.document.close();
  }

  function install() {
    if (root.renderers) {
      root.renderers['ecrs-analysis'] = renderEcrsView;
    }
  }

  root.IEEcrsModule = {
    install: install,
    renderEcrsView: renderEcrsView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
