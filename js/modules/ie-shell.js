/* IE Engineer Workbench - Phase 2 工作台基础框架、四区布局、主数据中心与系统备份UI */
(function (root) {
  var _masterTab = 'products';
  var _searchText = '';
  var _pendingBackup = null;
  var _countsCache = {};
  var _lastBackupAt = '';
  var _storageEst = { usage: 0, quota: 0 };

  var IE_ICONS = {
    home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1z"/>',
    ecrs: '<circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/>',
    mtm: '<path d="M4 19h16M6 15l4-6 4 3 4-7"/>',
    worktime: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
    sop: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/>',
    balance: '<path d="M4 19h16M6 19V9h3v10M11 19V5h3v14M16 19v-7h3v7"/>',
    oee: '<path d="M4 19h16M5 15l4-4 4 2 6-7"/>',
    downtime: '<path d="M12 3L2 20h20L12 3z"/><path d="M12 9v5M12 17h.01"/>',
    video: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="M17 10l4-2v8l-4-2z"/>',
    excel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 4v16"/>',
    master: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    projects: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/>'
  };

  var IE_NAV_GROUPS = [
    {
      label: '工作台与主数据',
      items: [
        { id: 'home', name: '工作台首页', icon: 'home' },
        { id: 'master-data', name: '主数据中心', icon: 'master' }
      ]
    },
    {
      label: 'IE 方法与工时工程',
      items: [
        { id: 'ecrs-analysis', name: 'ECRS 改善分析', icon: 'ecrs' },
        { id: 'mtm-pts', name: 'MTM/PTS 动作', icon: 'mtm' },
        { id: 'worktime', name: '标准工时管理', icon: 'worktime' },
        { id: 'worktime-retest', name: '工时复测管理', icon: 'worktime' },
        { id: 'sop-center', name: 'SOP 管理中心', icon: 'sop' },
        { id: 'line-balance', name: '产线平衡分析', icon: 'balance' }
      ]
    },
    {
      label: '生产效率与视频研究',
      items: [
        { id: 'oee-analysis', name: 'OEE/DLE/UPH', icon: 'oee' },
        { id: 'downtime-analysis', name: '生产停机分析', icon: 'downtime' },
        { id: 'ecrs', name: '视频动作研究', icon: 'video' },
        { id: 'excel-center', name: 'Excel 处理中心', icon: 'excel' }
      ]
    },
    {
      label: '项目管理与系统',
      items: [
        { id: 'projects', name: '项目管理', icon: 'projects' },
        { id: 'tasks', name: '任务 Inbox', icon: 'ecrs' },
        { id: 'risks', name: '风险避雷', icon: 'downtime' },
        { id: 'review', name: '工作复盘', icon: 'oee' },
        { id: 'system-settings', name: '系统设置与备份', icon: 'settings' }
      ]
    }
  ];

  var EXTRA_TITLES = {
    'master-data': '主数据中心',
    'ecrs-analysis': 'ECRS 改善分析',
    'mtm-pts': 'MTM / PTS 动作分析',
    'sop-center': 'SOP 管理中心',
    'line-balance': '产线平衡分析',
    'oee-analysis': 'OEE / DLE / UPH 数据分析',
    'downtime-analysis': '生产停机分析',
    'excel-center': 'Excel 数据处理中心',
    'system-settings': '系统设置及数据备份'
  };

  var ROADMAP_MODULES = {
    'ecrs-analysis': {
      phase: '第三阶段交付',
      desc: '建立专业的 ECRS 改善项目数据库，计算改善前后动作时间、工时节省、人力节省与年度收益，并生成改善前后对比图及 Excel/PDF 报告。',
      deps: ['主数据中心（产品型号、工序）', '视频动作研究（动作时间导入）', '标准工时管理（基准工时参照）'],
      quickLinks: [
        { label: '管理产品与工序主数据', hash: '#master-data' },
        { label: '打开视频动作研究', hash: '#ecrs' }
      ]
    },
    'mtm-pts': {
      phase: '第四阶段交付',
      desc: '支持用户合法导入 MTM-1 / MTM-2 / MTM-UAS / MOST 标准 TMU 数据库（不预置伪造官方数据），自动计算动作时间、TMU 转秒（1 TMU = 0.036s）与多方案对比。',
      deps: ['主数据中心（产品型号、工序）', 'IndexedDB pts_libraries / pts_analyses 分表已就绪'],
      quickLinks: [
        { label: '维护主数据', hash: '#master-data' },
        { label: '打开标准工时管理', hash: '#worktime' }
      ]
    },
    'sop-center': {
      phase: '第五阶段交付',
      desc: '基于现有 Univer 1.4.0 与 ExcelJS 4.4.0 内核扩展，实现多工作表 SOP 在线编辑、图片与工步关联、行高列宽/合并单元格/图片锚点质检、版本差异对比与 Excel/PDF 导出。',
      deps: ['主数据中心（产品型号、工位）', 'Univer 1.4.0 + ExcelJS 4.4.0 本地引擎已就绪'],
      quickLinks: [
        { label: '在标准工时中体验 Univer 表格', hash: '#worktime' },
        { label: '查看系统数据分表状态', hash: '#system-settings' }
      ]
    },
    'line-balance': {
      phase: '第四阶段交付',
      desc: '基于工序 CT 与人员配置自动计算产线节拍、识别瓶颈工位、核算线平衡率与损失率，提供交互式山积图、人员重分配模拟与产能测算。',
      deps: ['主数据中心（产线、工位、标准工序）', '标准工时管理（工序 CT 基准）'],
      quickLinks: [
        { label: '维护工位与工序主数据', hash: '#master-data' },
        { label: '打开标准工时管理', hash: '#worktime' }
      ]
    },
    'oee-analysis': {
      phase: '第六阶段交付',
      desc: '支持生产台账 Excel 导入与企业计算口径自定义配置，自动核算 OEE、DLE、UPH 指标并输出停机柏拉图、趋势图与自动化分析报表。',
      deps: ['主数据中心（产品标准工时与目标节拍）', 'IndexedDB production_logs 分表已就绪'],
      quickLinks: [
        { label: '维护产线与工位基准', hash: '#master-data' },
        { label: '数据备份与设置', hash: '#system-settings' }
      ]
    },
    'downtime-analysis': {
      phase: '第六阶段交付',
      desc: '导入停机明细 Excel，按原因分类统计停机次数、停机时长与占比，自动生成原因柏拉图、停机趋势图与改善优先级清单。',
      deps: ['主数据中心（车间、产线、工位）', 'IndexedDB downtime_records 分表已就绪'],
      quickLinks: [
        { label: '维护车间与工位主数据', hash: '#master-data' }
      ]
    },
    'excel-center': {
      phase: '第五阶段交付',
      desc: '复用本地 ExcelJS 4.4.0 与 Univer 1.4.0 引擎，提供 IE 常用模板批量导入校验、工作簿格式体检、多表合并与结构化导出中心。',
      deps: ['vendor/univer-1.4.0.js 与 vendor/exceljs-4.4.0.min.js 已就绪'],
      quickLinks: [
        { label: '打开标准工时工作簿', hash: '#worktime' },
        { label: '导出主数据 CSV', hash: '#master-data' }
      ]
    }
  };

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function svgIcon(name, size) {
    var body = IE_ICONS[name] || IE_ICONS.home;
    var px = size || 17;
    return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function daysSince(iso) {
    if (!iso) return Infinity;
    var diff = Date.now() - Date.parse(iso);
    return Number.isFinite(diff) ? Math.floor(diff / 86400000) : Infinity;
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function downloadTextFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- 1. 升级侧边栏、品牌与顶部上下文状态栏 ---------- */
  function upgradeBrandAndNav() {
    var logo = document.querySelector('.sidebar .logo');
    if (logo) {
      logo.innerHTML =
        '<span class="mark"><svg width="16" height="16" viewBox="0 0 24 24" fill="none">' +
        '<path d="M5 17V7l5 5 5-5v10M19 7v10" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' +
        '<span>IE Workbench<span class="ie-brand-sub">工业工程数字化工作台</span></span>';
    }
    var sideNav = document.getElementById('sideNav');
    if (sideNav) {
      var html = '';
      IE_NAV_GROUPS.forEach(function (group) {
        html += '<div class="ie-nav-group-label">' + escHtml(group.label) + '</div>';
        group.items.forEach(function (item) {
          var badge = item.badge ? '<span class="ie-nav-badge">' + escHtml(item.badge) + '</span>' : '';
          html += '<button class="nav-item" type="button" data-r="' + escHtml(item.id) + '">' +
            svgIcon(item.icon, 17) + '<span>' + escHtml(item.name) + '</span>' + badge + '</button>';
        });
      });
      sideNav.innerHTML = html;
      sideNav.querySelectorAll('[data-r]').forEach(function (el) {
        el.addEventListener('click', function () {
          location.hash = el.getAttribute('data-r');
        });
      });
    }
    var tabbar = document.getElementById('tabbar');
    if (tabbar) {
      var mobileTabs = [
        { id: 'home', name: '首页', icon: 'home' },
        { id: 'master-data', name: '主数据', icon: 'master' },
        { id: 'worktime', name: '工时', icon: 'worktime' },
        { id: 'projects', name: '项目', icon: 'projects' },
        { id: 'system-settings', name: '备份', icon: 'settings' }
      ];
      tabbar.innerHTML = mobileTabs.map(function (t) {
        return '<button class="tab" type="button" data-r="' + t.id + '">' + svgIcon(t.icon, 20) + '<span>' + t.name + '</span></button>';
      }).join('');
      tabbar.querySelectorAll('[data-r]').forEach(function (el) {
        el.addEventListener('click', function () {
          location.hash = el.getAttribute('data-r');
        });
      });
    }
  }

  function ensureContextBarAndInspector() {
    var wrap = document.querySelector('.main .wrap');
    var topbar = wrap && wrap.querySelector('.topbar');
    if (wrap && topbar && !document.getElementById('ieContextBar')) {
      var bar = document.createElement('div');
      bar.id = 'ieContextBar';
      bar.className = 'ie-context-bar';
      topbar.insertAdjacentElement('afterend', bar);
    }
    if (!document.getElementById('ieInspector')) {
      var aside = document.createElement('aside');
      aside.id = 'ieInspector';
      aside.className = 'ie-inspector';
      aside.setAttribute('aria-label', '属性与分析面板');
      document.body.appendChild(aside);
    }
  }

  function renderContextBar() {
    var bar = document.getElementById('ieContextBar');
    if (!bar) return;
    var snap = root.IEMasterData.getSnapshot();
    var active = root.IEMasterData.getActiveProduct();
    var backupDays = daysSince(_lastBackupAt);
    var backupClass = backupDays <= 7 ? 'ok' : 'warn';
    var backupText = _lastBackupAt
      ? ('最近备份：' + _lastBackupAt.replace('T', ' ').slice(0, 16))
      : '尚未执行全量备份';

    var options = '<option value="">-- 未选择当前产品 --</option>' + snap.products.map(function (p) {
      var sel = p.id === snap.activeProductId ? ' selected' : '';
      return '<option value="' + escHtml(p.id) + '"' + sel + '>' + escHtml(p.pn + ' · ' + p.name) + '</option>';
    }).join('');

    bar.innerHTML =
      '<div class="ie-ctx-left">' +
        '<span class="ie-ctx-label">当前工作产品</span>' +
        '<select id="ieActiveProductSelect" class="ie-ctx-select" aria-label="切换当前工作产品">' + options + '</select>' +
        '<button type="button" class="btn sm" id="ieQuickMasterBtn">主数据 (' + snap.products.length + ')</button>' +
      '</div>' +
      '<div class="ie-ctx-right">' +
        '<span class="ie-ctx-pill ' + backupClass + '" title="IndexedDB v2 本地数据中心"><span class="ie-dot"></span>' + escHtml(backupText) + '</span>' +
        '<button type="button" class="btn sm" id="ieToggleInspectorBtn">属性与分析面板</button>' +
      '</div>';

    var selEl = document.getElementById('ieActiveProductSelect');
    if (selEl) {
      selEl.onchange = function () {
        root.IEMasterData.setActiveProduct(selEl.value).then(function () {
          notify(selEl.value ? '已切换当前工作产品上下文' : '已清除当前产品上下文');
        });
      };
    }
    var masterBtn = document.getElementById('ieQuickMasterBtn');
    if (masterBtn) masterBtn.onclick = function () { location.hash = 'master-data'; };
    var inspBtn = document.getElementById('ieToggleInspectorBtn');
    if (inspBtn) inspBtn.onclick = toggleInspector;

    if (active) {
      bar.setAttribute('data-active-pn', active.pn);
    } else {
      bar.removeAttribute('data-active-pn');
    }
  }

  function toggleInspector(forceState) {
    var el = document.getElementById('ieInspector');
    if (!el) return;
    var next = typeof forceState === 'boolean' ? forceState : !el.classList.contains('open');
    el.classList.toggle('open', next);
    if (next) renderInspector();
  }

  function renderInspector() {
    var el = document.getElementById('ieInspector');
    if (!el) return;
    var snap = root.IEMasterData.getSnapshot();
    var active = root.IEMasterData.getActiveProduct();
    var legacyProducts = (root.state && Array.isArray(root.state.worktimeProducts)) ? root.state.worktimeProducts.length : 0;

    var productHtml = active
      ? '<dl class="ie-kv-list">' +
          '<dt>产品料号</dt><dd>' + escHtml(active.pn) + '</dd>' +
          '<dt>产品名称</dt><dd>' + escHtml(active.name) + '</dd>' +
          '<dt>规格型号</dt><dd>' + escHtml(active.spec || '-') + '</dd>' +
          '<dt>产品分类</dt><dd>' + escHtml(active.category || '-') + '</dd>' +
          '<dt>所属产线</dt><dd>' + escHtml(active.lineName || '-') + '</dd>' +
          '<dt>标准日工时</dt><dd>' + escHtml(active.standardWorkHours) + ' 小时</dd>' +
          '<dt>当前版本</dt><dd>' + escHtml(active.version || 'V1.0') + '</dd>' +
        '</dl>'
      : '<p class="muted" style="margin:0;font-size:12px;">尚未选定产品。请在「主数据中心」新建产品或从旧版工时同步。</p>';

    el.innerHTML =
      '<div class="ie-inspector-head">' +
        '<h3>属性与分析面板</h3>' +
        '<button type="button" class="btn sm" id="ieCloseInspectorBtn">关闭</button>' +
      '</div>' +
      '<div class="ie-inspector-body">' +
        '<div class="ie-inspector-section">' +
          '<h4>当前激活产品</h4>' +
          productHtml +
        '</div>' +
        '<div class="ie-inspector-section">' +
          '<h4>数据中心就绪状态 (IndexedDB v2)</h4>' +
          '<dl class="ie-kv-list">' +
            '<dt>产品主数据</dt><dd>' + snap.products.length + ' 条</dd>' +
            '<dt>车间与工位</dt><dd>' + snap.stations.length + ' 个</dd>' +
            '<dt>标准工序库</dt><dd>' + snap.operations.length + ' 条</dd>' +
            '<dt>原标准工时产品</dt><dd>' + legacyProducts + ' 条</dd>' +
            '<dt>本地存储已用</dt><dd>' + formatBytes(_storageEst.usage) + '</dd>' +
          '</dl>' +
        '</div>' +
        '<div class="ie-inspector-section">' +
          '<h4>快捷操作</h4>' +
          '<div style="display:flex;flex-direction:column;gap:8px;">' +
            '<button type="button" class="btn primary" id="ieInspBackupBtn">一键导出全量 JSON 备份</button>' +
            '<button type="button" class="btn" id="ieInspMasterBtn">打开主数据中心</button>' +
            '<button type="button" class="btn" id="ieInspSettingsBtn">系统设置与数据恢复</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    el.querySelector('#ieCloseInspectorBtn').onclick = function () { toggleInspector(false); };
    el.querySelector('#ieInspBackupBtn').onclick = triggerFullBackupExport;
    el.querySelector('#ieInspMasterBtn').onclick = function () { toggleInspector(false); location.hash = 'master-data'; };
    el.querySelector('#ieInspSettingsBtn').onclick = function () { toggleInspector(false); location.hash = 'system-settings'; };
  }

  /* ---------- 2. 首页增强：融合 IE 数字化总览 + 原今日工作台 ---------- */
  function injectHomeOverview() {
    var homeView = document.getElementById('view-home');
    if (!homeView) return;
    var old = document.getElementById('ieHomeOverview');
    if (old) old.remove();

    var snap = root.IEMasterData.getSnapshot();
    var active = root.IEMasterData.getActiveProduct();
    var legacyProducts = (root.state && Array.isArray(root.state.worktimeProducts)) ? root.state.worktimeProducts.length : 0;
    var backupWarn = daysSince(_lastBackupAt) > 7;

    var box = document.createElement('div');
    box.id = 'ieHomeOverview';
    box.className = 'ie-panel';
    box.innerHTML =
      '<div class="ie-panel-head">' +
        '<div>' +
          '<h2 class="ie-panel-title">IE 数字化工作台总览</h2>' +
          '<p class="ie-panel-sub">' + (active ? ('当前聚焦产品：' + escHtml(active.pn + ' · ' + active.name)) : '请在主数据中心建立或选择产品型号，作为各 IE 分析模块的统一基础数据') + '</p>' +
        '</div>' +
        '<div class="ie-toolbar-group">' +
          '<button type="button" class="btn primary sm" id="ieHomeGoMaster">主数据中心</button>' +
          '<button type="button" class="btn sm" id="ieHomeGoWorktime">标准工时</button>' +
          '<button type="button" class="btn sm" id="ieHomeGoVideo">视频动作研究</button>' +
          '<button type="button" class="btn sm" id="ieHomeGoBackup">' + (backupWarn ? '建议备份数据' : '数据备份') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="ie-kpi-grid">' +
        '<div class="ie-kpi-card" data-jump="master-data"><span class="ie-kpi-label">产品型号主数据</span><span class="ie-kpi-val">' + snap.products.length + '</span><span class="ie-kpi-meta">统一料号/版本基准</span></div>' +
        '<div class="ie-kpi-card" data-jump="master-data"><span class="ie-kpi-label">车间与工位台账</span><span class="ie-kpi-val">' + snap.stations.length + '</span><span class="ie-kpi-meta">产线/设备/目标节拍</span></div>' +
        '<div class="ie-kpi-card" data-jump="master-data"><span class="ie-kpi-label">标准工序库</span><span class="ie-kpi-val">' + snap.operations.length + '</span><span class="ie-kpi-meta">跨模块复用工序定义</span></div>' +
        '<div class="ie-kpi-card" data-jump="worktime"><span class="ie-kpi-label">标准工时工作簿</span><span class="ie-kpi-val">' + legacyProducts + '</span><span class="ie-kpi-meta">Univer + ExcelJS 引擎</span></div>' +
      '</div>';

    homeView.insertBefore(box, homeView.firstChild);
    box.querySelector('#ieHomeGoMaster').onclick = function () { location.hash = 'master-data'; };
    box.querySelector('#ieHomeGoWorktime').onclick = function () { location.hash = 'worktime'; };
    box.querySelector('#ieHomeGoVideo').onclick = function () { location.hash = 'ecrs'; };
    box.querySelector('#ieHomeGoBackup').onclick = function () { location.hash = 'system-settings'; };
    box.querySelectorAll('[data-jump]').forEach(function (card) {
      card.onclick = function () { location.hash = card.getAttribute('data-jump'); };
    });
  }

  /* ---------- 3. 主数据中心（产品型号 / 车间工位 / 标准工序） ---------- */
  function renderMasterDataView() {
    var view = document.getElementById('view-master-data');
    if (!view) return;
    var snap = root.IEMasterData.getSnapshot();
    var q = _searchText.trim().toLowerCase();

    var tabButtons = [
      { id: 'products', label: '产品型号 (' + snap.products.length + ')' },
      { id: 'stations', label: '车间与工位 (' + snap.stations.length + ')' },
      { id: 'operations', label: '标准工序库 (' + snap.operations.length + ')' }
    ].map(function (t) {
      return '<button type="button" class="ie-tab' + (_masterTab === t.id ? ' active' : '') + '" data-mtab="' + t.id + '">' + t.label + '</button>';
    }).join('');

    var tableHtml = '';
    if (_masterTab === 'products') {
      var products = snap.products.filter(function (p) {
        if (!q) return true;
        return (p.pn + ' ' + p.name + ' ' + p.spec + ' ' + p.category + ' ' + p.lineName).toLowerCase().indexOf(q) >= 0;
      });
      tableHtml =
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th>料号 (PN)</th><th>产品名称</th><th>规格型号</th><th>分类</th><th>所属产线</th><th class="num">标准日工时(h)</th><th>版本</th><th>操作</th>' +
        '</tr></thead><tbody>' +
        (products.length ? products.map(function (p) {
          var isActive = p.id === snap.activeProductId;
          return '<tr>' +
            '<td><strong>' + escHtml(p.pn) + '</strong>' + (isActive ? ' <span class="ie-badge primary">当前</span>' : '') + '</td>' +
            '<td>' + escHtml(p.name) + '</td>' +
            '<td>' + escHtml(p.spec || '-') + '</td>' +
            '<td><span class="ie-badge">' + escHtml(p.category || '通用') + '</span></td>' +
            '<td>' + escHtml(p.lineName || '-') + '</td>' +
            '<td class="num">' + escHtml(p.standardWorkHours) + '</td>' +
            '<td>' + escHtml(p.version || 'V1.0') + '</td>' +
            '<td style="white-space:nowrap;">' +
              (isActive ? '' : '<button type="button" class="btn sm" data-act="set-active" data-id="' + escHtml(p.id) + '">设为当前</button> ') +
              '<button type="button" class="btn sm" data-act="edit-prod" data-id="' + escHtml(p.id) + '">编辑</button> ' +
              '<button type="button" class="btn sm" data-act="del-prod" data-id="' + escHtml(p.id) + '">删除</button>' +
            '</td></tr>';
        }).join('') : '<tr><td colspan="8" class="ie-empty">暂无产品型号主数据。点击「新增产品」或「从旧版工时同步」建立统一产品档案。</td></tr>') +
        '</tbody></table></div>';
    } else if (_masterTab === 'stations') {
      var stations = snap.stations.filter(function (s) {
        if (!q) return true;
        return (s.code + ' ' + s.name + ' ' + s.workshop + ' ' + s.lineName + ' ' + s.equipment).toLowerCase().indexOf(q) >= 0;
      });
      tableHtml =
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th>工位编号</th><th>工位名称</th><th>所属车间</th><th>产线名称</th><th class="num">标准人力</th><th class="num">目标节拍(秒)</th><th>主要设备</th><th>操作</th>' +
        '</tr></thead><tbody>' +
        (stations.length ? stations.map(function (s) {
          return '<tr>' +
            '<td><strong>' + escHtml(s.code) + '</strong></td>' +
            '<td>' + escHtml(s.name) + '</td>' +
            '<td>' + escHtml(s.workshop) + '</td>' +
            '<td>' + escHtml(s.lineName) + '</td>' +
            '<td class="num">' + escHtml(s.headcount) + '</td>' +
            '<td class="num">' + (s.targetTaktSec ? escHtml(s.targetTaktSec) : '-') + '</td>' +
            '<td>' + escHtml(s.equipment || '-') + '</td>' +
            '<td style="white-space:nowrap;">' +
              '<button type="button" class="btn sm" data-act="edit-station" data-id="' + escHtml(s.id) + '">编辑</button> ' +
              '<button type="button" class="btn sm" data-act="del-station" data-id="' + escHtml(s.id) + '">删除</button>' +
            '</td></tr>';
        }).join('') : '<tr><td colspan="8" class="ie-empty">暂无车间与工位主数据。点击「新增工位」录入产线工位台账。</td></tr>') +
        '</tbody></table></div>';
    } else {
      var stationMap = {};
      snap.stations.forEach(function (s) { stationMap[s.id] = s.code + ' ' + s.name; });
      var ops = snap.operations.filter(function (o) {
        if (!q) return true;
        return (o.code + ' ' + o.name + ' ' + o.workshop + ' ' + o.opType).toLowerCase().indexOf(q) >= 0;
      });
      tableHtml =
        '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
          '<th>工序编号</th><th>工序名称</th><th>工序类型</th><th>所属车间</th><th>默认工位</th><th class="num">参考 CT (秒)</th><th>操作</th>' +
        '</tr></thead><tbody>' +
        (ops.length ? ops.map(function (o) {
          return '<tr>' +
            '<td><strong>' + escHtml(o.code) + '</strong></td>' +
            '<td>' + escHtml(o.name) + '</td>' +
            '<td><span class="ie-badge">' + escHtml(o.opType) + '</span></td>' +
            '<td>' + escHtml(o.workshop || '-') + '</td>' +
            '<td>' + escHtml(stationMap[o.stationId] || '-') + '</td>' +
            '<td class="num">' + (o.refCtSec ? escHtml(o.refCtSec) : '-') + '</td>' +
            '<td style="white-space:nowrap;">' +
              '<button type="button" class="btn sm" data-act="edit-op" data-id="' + escHtml(o.id) + '">编辑</button> ' +
              '<button type="button" class="btn sm" data-act="del-op" data-id="' + escHtml(o.id) + '">删除</button>' +
            '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="ie-empty">暂无标准工序库数据。点击「新增工序」建立共享标准工序。</td></tr>') +
        '</tbody></table></div>';
    }

    var addLabel = _masterTab === 'products' ? '＋ 新增产品' : (_masterTab === 'stations' ? '＋ 新增工位' : '＋ 新增工序');
    view.innerHTML =
      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">统一主数据中心</h2>' +
            '<p class="ie-panel-sub">跨模块共享的基础数据底座，避免在 ECRS、标准工时、SOP、产线平衡与 OEE 模块中重复录入。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="ieMasterAddBtn">' + addLabel + '</button>' +
            (_masterTab === 'products' ? '<button type="button" class="btn sm" id="ieMasterSyncLegacyBtn">从旧版工时同步</button>' : '') +
            '<button type="button" class="btn sm" id="ieMasterExportCsvBtn">导出 CSV</button>' +
          '</div>' +
        '</div>' +
        '<div class="ie-tabs">' + tabButtons + '</div>' +
        '<div class="ie-toolbar">' +
          '<input type="search" id="ieMasterSearch" class="ie-input" style="min-width:240px;" placeholder="搜索编码、名称、车间或产线..." value="' + escHtml(_searchText) + '">' +
        '</div>' +
        tableHtml +
      '</div>';

    view.querySelectorAll('[data-mtab]').forEach(function (btn) {
      btn.onclick = function () {
        _masterTab = btn.getAttribute('data-mtab');
        _searchText = '';
        renderMasterDataView();
      };
    });
    var searchEl = view.querySelector('#ieMasterSearch');
    if (searchEl) {
      searchEl.oninput = function () {
        _searchText = searchEl.value;
        renderMasterDataView();
        var ref = document.getElementById('ieMasterSearch');
        if (ref) { ref.focus(); ref.setSelectionRange(ref.value.length, ref.value.length); }
      };
    }
    view.querySelector('#ieMasterAddBtn').onclick = function () {
      if (_masterTab === 'products') openProductModal(null);
      else if (_masterTab === 'stations') openStationModal(null);
      else openOperationModal(null);
    };
    var syncBtn = view.querySelector('#ieMasterSyncLegacyBtn');
    if (syncBtn) {
      syncBtn.onclick = function () {
        root.IEDB.migrateFromLegacyState(root.state || {}).then(function (res) {
          return root.IEMasterData.loadAll().then(function () {
            renderContextBar();
            renderMasterDataView();
            notify(res.migratedProducts > 0 ? ('已同步 ' + res.migratedProducts + ' 条旧版标准工时产品') : '所有旧版产品已在主数据中心，无需重复同步');
          });
        }).catch(function (err) { notify('同步失败：' + err.message); });
      };
    }
    view.querySelector('#ieMasterExportCsvBtn').onclick = exportCurrentMasterCsv;

    view.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-act');
        var id = btn.getAttribute('data-id');
        if (act === 'set-active') {
          root.IEMasterData.setActiveProduct(id).then(function () {
            notify('已设为当前工作产品');
            renderMasterDataView();
          });
        } else if (act === 'edit-prod') {
          openProductModal(snap.products.find(function (x) { return x.id === id; }));
        } else if (act === 'del-prod') {
          if (confirm('确定删除该产品主数据？不会删除原标准工时工作簿。')) {
            root.IEMasterData.deleteProduct(id).then(function () {
              notify('已删除产品');
              renderMasterDataView();
            });
          }
        } else if (act === 'edit-station') {
          openStationModal(snap.stations.find(function (x) { return x.id === id; }));
        } else if (act === 'del-station') {
          if (confirm('确定删除该工位主数据？')) {
            root.IEMasterData.deleteStation(id).then(function () {
              notify('已删除工位');
              renderMasterDataView();
            });
          }
        } else if (act === 'edit-op') {
          openOperationModal(snap.operations.find(function (x) { return x.id === id; }));
        } else if (act === 'del-op') {
          if (confirm('确定删除该标准工序？')) {
            root.IEMasterData.deleteOperation(id).then(function () {
              notify('已删除工序');
              renderMasterDataView();
            });
          }
        }
      };
    });
  }

  function exportCurrentMasterCsv() {
    var snap = root.IEMasterData.getSnapshot();
    var csv = '';
    var name = '';
    if (_masterTab === 'products') {
      name = 'IE_产品主数据_' + new Date().toISOString().slice(0, 10) + '.csv';
      csv = root.IEMasterData.toCsv(
        ['料号', '产品名称', '规格型号', '分类', '所属产线', '标准日工时(h)', '版本', '备注'],
        snap.products.map(function (p) { return [p.pn, p.name, p.spec, p.category, p.lineName, p.standardWorkHours, p.version, p.notes]; })
      );
    } else if (_masterTab === 'stations') {
      name = 'IE_车间工位主数据_' + new Date().toISOString().slice(0, 10) + '.csv';
      csv = root.IEMasterData.toCsv(
        ['工位编号', '工位名称', '所属车间', '产线名称', '标准人力', '目标节拍(秒)', '主要设备', '备注'],
        snap.stations.map(function (s) { return [s.code, s.name, s.workshop, s.lineName, s.headcount, s.targetTaktSec, s.equipment, s.notes]; })
      );
    } else {
      name = 'IE_标准工序库_' + new Date().toISOString().slice(0, 10) + '.csv';
      csv = root.IEMasterData.toCsv(
        ['工序编号', '工序名称', '工序类型', '所属车间', '参考CT(秒)', '备注'],
        snap.operations.map(function (o) { return [o.code, o.name, o.opType, o.workshop, o.refCtSec, o.notes]; })
      );
    }
    downloadTextFile(name, csv, 'text/csv;charset=utf-8');
    notify('已导出 ' + name);
  }

  function openProductModal(prod) {
    var p = prod || { pn: '', name: '', spec: '', category: '通用', lineName: '', standardWorkHours: 8, version: 'V1.0', notes: '' };
    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (prod ? '编辑产品型号' : '新增产品型号') + '</h2>' +
      '<form id="ieProdForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>产品料号 (PN) *</label><input class="ie-input" name="pn" required value="' + escHtml(p.pn) + '"></div>' +
          '<div class="ie-form-field"><label>产品名称 *</label><input class="ie-input" name="name" required value="' + escHtml(p.name) + '"></div>' +
          '<div class="ie-form-field"><label>规格型号</label><input class="ie-input" name="spec" value="' + escHtml(p.spec) + '"></div>' +
          '<div class="ie-form-field"><label>产品分类</label><input class="ie-input" name="category" value="' + escHtml(p.category) + '"></div>' +
          '<div class="ie-form-field"><label>所属产线 / 车间</label><input class="ie-input" name="lineName" value="' + escHtml(p.lineName) + '"></div>' +
          '<div class="ie-form-field"><label>标准日工时 (小时)</label><input class="ie-input" type="number" step="0.5" min="0.5" name="standardWorkHours" value="' + escHtml(p.standardWorkHours) + '"></div>' +
          '<div class="ie-form-field"><label>当前版本</label><input class="ie-input" name="version" value="' + escHtml(p.version) + '"></div>' +
          '<div class="ie-form-field full"><label>备注</label><textarea class="ie-textarea" rows="2" name="notes">' + escHtml(p.notes) + '</textarea></div>' +
        '</div>' +
        '<div class="ie-form-actions">' +
          '<button type="button" class="btn" onclick="closeModal()">取消</button>' +
          '<button type="submit" class="btn primary">保存产品</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('ieProdForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var payload = Object.assign({}, prod || {}, {
        pn: fd.get('pn'),
        name: fd.get('name'),
        spec: fd.get('spec'),
        category: fd.get('category'),
        lineName: fd.get('lineName'),
        standardWorkHours: Number(fd.get('standardWorkHours')) || 8,
        version: fd.get('version'),
        notes: fd.get('notes')
      });
      root.IEMasterData.saveProduct(payload).then(function () {
        root.closeModal(true);
        notify('产品主数据已保存');
        renderContextBar();
        renderMasterDataView();
      }).catch(function (err) { notify(err.message || '保存失败'); });
    };
  }

  function openStationModal(station) {
    var s = station || { code: '', name: '', workshop: '', lineName: '', headcount: 1, targetTaktSec: 0, equipment: '', notes: '' };
    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (station ? '编辑工位资料' : '新增车间与工位') + '</h2>' +
      '<form id="ieStationForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>工位编号 *</label><input class="ie-input" name="code" required placeholder="例如 ST-01" value="' + escHtml(s.code) + '"></div>' +
          '<div class="ie-form-field"><label>工位名称 *</label><input class="ie-input" name="name" required placeholder="例如 外壳锁附工位" value="' + escHtml(s.name) + '"></div>' +
          '<div class="ie-form-field"><label>所属车间</label><input class="ie-input" name="workshop" value="' + escHtml(s.workshop) + '"></div>' +
          '<div class="ie-form-field"><label>产线名称</label><input class="ie-input" name="lineName" value="' + escHtml(s.lineName) + '"></div>' +
          '<div class="ie-form-field"><label>标准人力 (人)</label><input class="ie-input" type="number" min="0" step="1" name="headcount" value="' + escHtml(s.headcount) + '"></div>' +
          '<div class="ie-form-field"><label>目标节拍 (秒)</label><input class="ie-input" type="number" min="0" step="0.1" name="targetTaktSec" value="' + escHtml(s.targetTaktSec) + '"></div>' +
          '<div class="ie-form-field full"><label>主要设备 / 治具</label><input class="ie-input" name="equipment" value="' + escHtml(s.equipment) + '"></div>' +
          '<div class="ie-form-field full"><label>备注</label><textarea class="ie-textarea" rows="2" name="notes">' + escHtml(s.notes) + '</textarea></div>' +
        '</div>' +
        '<div class="ie-form-actions">' +
          '<button type="button" class="btn" onclick="closeModal()">取消</button>' +
          '<button type="submit" class="btn primary">保存工位</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('ieStationForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var payload = Object.assign({}, station || {}, {
        code: fd.get('code'),
        name: fd.get('name'),
        workshop: fd.get('workshop'),
        lineName: fd.get('lineName'),
        headcount: Number(fd.get('headcount')) || 0,
        targetTaktSec: Number(fd.get('targetTaktSec')) || 0,
        equipment: fd.get('equipment'),
        notes: fd.get('notes')
      });
      root.IEMasterData.saveStation(payload).then(function () {
        root.closeModal(true);
        notify('工位资料已保存');
        renderMasterDataView();
      }).catch(function (err) { notify(err.message || '保存失败'); });
    };
  }

  function openOperationModal(op) {
    var o = op || { code: '', name: '', workshop: '', stationId: '', opType: '装配', refCtSec: 0, notes: '' };
    var stations = root.IEMasterData.getSnapshot().stations;
    var stOpts = '<option value="">-- 不指定默认工位 --</option>' + stations.map(function (s) {
      return '<option value="' + escHtml(s.id) + '"' + (s.id === o.stationId ? ' selected' : '') + '>' + escHtml(s.code + ' · ' + s.name) + '</option>';
    }).join('');
    var types = ['装配', '加工', '检测', '测试', '包装', '搬运', '仓储'];
    var typeOpts = types.map(function (t) {
      return '<option value="' + t + '"' + (t === o.opType ? ' selected' : '') + '>' + t + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (op ? '编辑标准工序' : '新增标准工序') + '</h2>' +
      '<form id="ieOpForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>工序编号</label><input class="ie-input" name="code" placeholder="留空自动生成" value="' + escHtml(o.code) + '"></div>' +
          '<div class="ie-form-field"><label>工序名称 *</label><input class="ie-input" name="name" required value="' + escHtml(o.name) + '"></div>' +
          '<div class="ie-form-field"><label>工序类型</label><select class="ie-select" name="opType">' + typeOpts + '</select></div>' +
          '<div class="ie-form-field"><label>所属车间</label><input class="ie-input" name="workshop" value="' + escHtml(o.workshop) + '"></div>' +
          '<div class="ie-form-field"><label>默认工位</label><select class="ie-select" name="stationId">' + stOpts + '</select></div>' +
          '<div class="ie-form-field"><label>参考 CT (秒)</label><input class="ie-input" type="number" min="0" step="0.1" name="refCtSec" value="' + escHtml(o.refCtSec) + '"></div>' +
          '<div class="ie-form-field full"><label>作业说明 / 备注</label><textarea class="ie-textarea" rows="2" name="notes">' + escHtml(o.notes) + '</textarea></div>' +
        '</div>' +
        '<div class="ie-form-actions">' +
          '<button type="button" class="btn" onclick="closeModal()">取消</button>' +
          '<button type="submit" class="btn primary">保存工序</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('ieOpForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var payload = Object.assign({}, op || {}, {
        code: fd.get('code'),
        name: fd.get('name'),
        opType: fd.get('opType'),
        workshop: fd.get('workshop'),
        stationId: fd.get('stationId'),
        refCtSec: Number(fd.get('refCtSec')) || 0,
        notes: fd.get('notes')
      });
      root.IEMasterData.saveOperation(payload).then(function () {
        root.closeModal(true);
        notify('标准工序已保存');
        renderMasterDataView();
      }).catch(function (err) { notify(err.message || '保存失败'); });
    };
  }

  /* ---------- 4. 系统设置及全量 JSON 备份恢复中心 ---------- */
  function triggerFullBackupExport() {
    root.IEDB.exportBackup(root.state || null).then(function (payload) {
      _lastBackupAt = payload.exportedAt;
      var filename = 'IE_Workbench_FullBackup_' + payload.exportedAt.slice(0, 10) + '.json';
      downloadTextFile(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
      renderContextBar();
      if (location.hash === '#system-settings') renderSystemSettingsView();
      notify('全量 JSON 备份已导出：' + filename);
    }).catch(function (err) {
      notify('备份导出失败：' + (err.message || err));
    });
  }

  function renderSystemSettingsView() {
    var view = document.getElementById('view-system-settings');
    if (!view) return;
    Promise.all([
      root.IEDB.countAll(),
      root.IEDB.estimateStorage(),
      root.IEDB.getMeta('lastBackupAt', ''),
      root.IEDB.getMeta('lastRestoreAt', '')
    ]).then(function (res) {
      _countsCache = res[0];
      _storageEst = res[1];
      _lastBackupAt = res[2];
      var lastRestoreAt = res[3];
      renderContextBar();

      var storeRows = root.IEDB.DATA_STORE_NAMES.map(function (name) {
        return '<tr><td><code>' + escHtml(name) + '</code></td><td class="num"><strong>' + (_countsCache[name] || 0) + '</strong> 条</td></tr>';
      }).join('');

      var previewHtml = '';
      if (_pendingBackup) {
        previewHtml =
          '<div class="ie-inspector-section" style="margin-top:12px;">' +
            '<h4>待导入备份文件校验通过</h4>' +
            '<p style="margin:0 0 8px;font-size:12px;">导出时间：' + escHtml(_pendingBackup.check.exportedAt || '-') +
            ' ｜ 总记录数：<strong>' + _pendingBackup.check.totalRecords + '</strong> 条 ｜ 包含旧版工作台快照：' + (_pendingBackup.check.hasLegacySnapshot ? '是' : '否') + '</p>' +
            '<div class="ie-toolbar-group">' +
              '<button type="button" class="btn primary sm" id="ieRestoreMergeBtn">合并导入（保留现有并补充）</button>' +
              '<button type="button" class="btn sm" id="ieRestoreReplaceBtn">覆盖恢复（清空后全量还原）</button>' +
              '<button type="button" class="btn sm" id="ieRestoreCancelBtn">取消</button>' +
            '</div>' +
          '</div>';
      }

      view.innerHTML =
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div>' +
              '<h2 class="ie-panel-title">IndexedDB v2 本地数据中心与全量备份</h2>' +
              '<p class="ie-panel-sub">GitHub Pages 为纯静态托管，重要工程数据均持久化于浏览器 IndexedDB。建议每周至少导出一次 JSON 全量备份。</p>' +
            '</div>' +
            '<div class="ie-toolbar-group">' +
              '<button type="button" class="btn primary sm" id="ieExportFullBackupBtn">导出全量 JSON 备份</button>' +
              '<button type="button" class="btn sm" id="ieImportBackupBtn">导入 JSON 备份恢复</button>' +
              '<input type="file" id="ieBackupFileInput" accept="application/json,.json" hidden>' +
            '</div>' +
          '</div>' +
          '<div class="ie-kpi-grid">' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">数据库引擎</span><span class="ie-kpi-val" style="font-size:18px;">IndexedDB v2</span><span class="ie-kpi-meta">' + escHtml(root.IEDB.DB_NAME) + '</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">本地空间占用</span><span class="ie-kpi-val" style="font-size:18px;">' + formatBytes(_storageEst.usage) + '</span><span class="ie-kpi-meta">配额：' + (_storageEst.quota ? formatBytes(_storageEst.quota) : '浏览器自适应') + '</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">最近全量备份</span><span class="ie-kpi-val" style="font-size:16px;">' + (_lastBackupAt ? escHtml(_lastBackupAt.replace('T', ' ').slice(0, 16)) : '未备份') + '</span><span class="ie-kpi-meta">FNV-1a 校验和防篡改</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">最近数据恢复</span><span class="ie-kpi-val" style="font-size:16px;">' + (lastRestoreAt ? escHtml(lastRestoreAt.replace('T', ' ').slice(0, 16)) : '无记录') + '</span><span class="ie-kpi-meta">支持合并 / 覆盖模式</span></div>' +
          '</div>' +
          previewHtml +
          '<h3 style="margin:14px 0 8px;font-size:14px;">分表记录统计（15 张业务表）</h3>' +
          '<div class="ie-table-wrap"><table class="ie-table"><thead><tr><th>Object Store 名称</th><th class="num">记录数</th></tr></thead><tbody>' + storeRows + '</tbody></table></div>' +
        '</div>' +
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div><h2 class="ie-panel-title">原有工作台配置入口（100% 兼容保留）</h2><p class="ie-panel-sub">密码锁、GitHub Gist 云同步、操作日志与界面壁纸设置均完整保留。</p></div>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn" onclick="location.hash=\'data\'">原数据管理（密码锁 / Gist 云同步 / 日志）</button>' +
            '<button type="button" class="btn" onclick="location.hash=\'appearance\'">界面外观与壁纸设置</button>' +
            '<button type="button" class="btn" onclick="location.hash=\'mail\'">邮件中心</button>' +
            '<button type="button" class="btn" onclick="location.hash=\'info\'">信息中心</button>' +
          '</div>' +
        '</div>';

      view.querySelector('#ieExportFullBackupBtn').onclick = triggerFullBackupExport;
      var fileInput = view.querySelector('#ieBackupFileInput');
      view.querySelector('#ieImportBackupBtn').onclick = function () { fileInput.click(); };
      fileInput.onchange = function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(reader.result);
            var check = root.IEDB.validateBackup(parsed);
            if (!check.valid) {
              notify('备份校验失败：' + check.error);
              return;
            }
            _pendingBackup = { payload: parsed, check: check };
            renderSystemSettingsView();
          } catch (err) {
            notify('JSON 解析失败：' + err.message);
          }
        };
        reader.readAsText(file, 'utf-8');
      };

      if (_pendingBackup) {
        var doRestore = function (mode) {
          if (mode === 'replace' && !confirm('覆盖恢复将清空当前所有 IE 分表数据并还原为备份内容，确认继续？')) return;
          root.IEDB.importBackup(_pendingBackup.payload, mode).then(function (res) {
            if (res.legacySnapshot && typeof root.migrate === 'function' && typeof root.persistWorkbenchState === 'function') {
              root.state = root.migrate(res.legacySnapshot);
              root.persistWorkbenchState(root.state);
            }
            _pendingBackup = null;
            return root.IEMasterData.loadAll();
          }).then(function () {
            notify('数据恢复成功（模式：' + (mode === 'merge' ? '合并导入' : '覆盖恢复') + '）');
            renderContextBar();
            renderSystemSettingsView();
          }).catch(function (err) {
            notify('数据恢复失败：' + err.message);
          });
        };
        view.querySelector('#ieRestoreMergeBtn').onclick = function () { doRestore('merge'); };
        view.querySelector('#ieRestoreReplaceBtn').onclick = function () { doRestore('replace'); };
        view.querySelector('#ieRestoreCancelBtn').onclick = function () { _pendingBackup = null; renderSystemSettingsView(); };
      }
    });
  }

  /* ---------- 5. 后续阶段规范模块视图（无虚假数据，绑定真实上下文） ---------- */
  function renderRoadmapView(routeId) {
    var view = document.getElementById('view-' + routeId);
    var spec = ROADMAP_MODULES[routeId];
    if (!view || !spec) return;
    var active = root.IEMasterData.getActiveProduct();
    var snap = root.IEMasterData.getSnapshot();

    var links = (spec.quickLinks || []).map(function (l) {
      return '<button type="button" class="btn sm" onclick="location.hash=\'' + l.hash.slice(1) + '\'">' + escHtml(l.label) + '</button>';
    }).join(' ');

    view.innerHTML =
      '<div class="ie-panel">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">' + escHtml(EXTRA_TITLES[routeId] || routeId) + ' <span class="ie-badge primary">' + escHtml(spec.phase) + '</span></h2>' +
            '<p class="ie-panel-sub">' + escHtml(spec.desc) + '</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' + links + '</div>' +
        '</div>' +
        '<div class="ie-roadmap-grid">' +
          '<div class="ie-roadmap-card">' +
            '<h4>当前关联产品上下文</h4>' +
            '<p>' + (active ? ('已绑定产品：<strong>' + escHtml(active.pn + ' · ' + active.name) + '</strong>（标准日工时 ' + escHtml(active.standardWorkHours) + 'h）') : '尚未在顶部栏选定产品。请先在「主数据中心」维护并选择产品。') + '</p>' +
          '</div>' +
          '<div class="ie-roadmap-card">' +
            '<h4>已就绪的共享数据底座</h4>' +
            '<p>产品主数据：' + snap.products.length + ' 条 ｜ 工位台账：' + snap.stations.length + ' 个 ｜ 标准工序：' + snap.operations.length + ' 条。本模块正式上线后将直接复用上述真实数据，不生成虚假演示数据。</p>' +
          '</div>' +
          '<div class="ie-roadmap-card">' +
            '<h4>模块数据依赖</h4>' +
            '<p>' + spec.deps.map(escHtml).join('<br>') + '</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ---------- 6. 启动钩子与路由注册 ---------- */
  function registerRoutesAndRenderers() {
    if (root.TITLES) {
      Object.keys(EXTRA_TITLES).forEach(function (k) {
        root.TITLES[k] = EXTRA_TITLES[k];
      });
      root.TITLES.home = 'IE 数字化工作台首页';
      root.TITLES.ecrs = '视频动作研究 (ECRS)';
    }
    if (root.renderers) {
      root.renderers['master-data'] = renderMasterDataView;
      root.renderers['system-settings'] = renderSystemSettingsView;
      Object.keys(ROADMAP_MODULES).forEach(function (routeId) {
        root.renderers[routeId] = function () { renderRoadmapView(routeId); };
      });
      var origHome = root.renderers.home;
      if (typeof origHome === 'function' && !origHome.__ieWrapped) {
        var wrappedHome = function () {
          origHome();
          injectHomeOverview();
        };
        wrappedHome.__ieWrapped = true;
        root.renderers.home = wrappedHome;
      }
    }
  }

  function boot() {
    registerRoutesAndRenderers();
    upgradeBrandAndNav();
    ensureContextBarAndInspector();

    return root.IEDB.open()
      .then(function () { return root.IEDB.migrateFromLegacyState(root.state || {}); })
      .then(function () { return root.IEMasterData.loadAll(); })
      .then(function () {
        return Promise.all([
          root.IEDB.getMeta('lastBackupAt', ''),
          root.IEDB.estimateStorage()
        ]);
      })
      .then(function (meta) {
        _lastBackupAt = meta[0];
        _storageEst = meta[1];
        renderContextBar();
        if (root.IEEventBus) {
          root.IEEventBus.on('context:productChanged', function () {
            renderContextBar();
            if (document.getElementById('ieInspector').classList.contains('open')) renderInspector();
            var h = (location.hash || '#home').slice(1);
            if (h === 'home') injectHomeOverview();
            
          });
          root.IEEventBus.on('master:changed', function () {
            renderContextBar();
            if (document.getElementById('ieInspector').classList.contains('open')) renderInspector();
          });
        }
        if (root.IEStdTimeModule && typeof root.IEStdTimeModule.install === 'function') root.IEStdTimeModule.install();
        if (root.IEEcrsModule && typeof root.IEEcrsModule.install === 'function') root.IEEcrsModule.install();
        if (root.IEMtmPtsModule && typeof root.IEMtmPtsModule.install === 'function') root.IEMtmPtsModule.install();
        if (root.IELineBalanceModule && typeof root.IELineBalanceModule.install === 'function') root.IELineBalanceModule.install();
        if (root.IESopCenterModule && typeof root.IESopCenterModule.install === 'function') root.IESopCenterModule.install();
        if (root.IEExcelCenterModule && typeof root.IEExcelCenterModule.install === 'function') root.IEExcelCenterModule.install();
        if (root.IEOeeModule && typeof root.IEOeeModule.install === 'function') root.IEOeeModule.install();
        if (root.IEDowntimeModule && typeof root.IEDowntimeModule.install === 'function') root.IEDowntimeModule.install();
        if (typeof root.route === 'function') root.route();
      })
      .catch(function (err) {
        console.error('[IEShell] 初始化失败:', err);
        notify('IE 数据中心初始化异常：' + (err && err.message ? err.message : '请检查浏览器存储权限'));
      });
  }

  root.IEShell = {
    boot: boot,
    renderContextBar: renderContextBar,
    toggleInspector: toggleInspector,
    triggerFullBackupExport: triggerFullBackupExport
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
