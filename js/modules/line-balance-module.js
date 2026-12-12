/* IE Engineer Workbench - Phase 4: 产线平衡分析模块 (Line Balancing)
   支持：工序 CT 录入、人员配置实时重分配、节拍反算、瓶颈识别、线平衡率/平滑指数计算、
   SVG 山积图 (Yamazumi Chart)、产能模拟、改善前后对比与真实 Excel 导出 */
(function (root) {
  var _plans = [];
  var _selectedId = '';
  var _comparePlanId = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function uid() {
    return 'lb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function loadPlans() {
    return root.IEDB.getAll('line_balances').then(function (list) {
      _plans = list.sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      if (_selectedId && !_plans.some(function (p) { return p.id === _selectedId; })) {
        _selectedId = _plans[0] ? _plans[0].id : '';
      } else if (!_selectedId && _plans.length) {
        _selectedId = _plans[0].id;
      }
      if (_comparePlanId === _selectedId || (_comparePlanId && !_plans.some(function (p) { return p.id === _comparePlanId; }))) {
        _comparePlanId = '';
      }
      return _plans;
    });
  }

  function currentPlan() {
    return _plans.find(function (p) { return p.id === _selectedId; }) || null;
  }

  function savePlan(plan) {
    plan.updatedAt = new Date().toISOString();
    return root.IEDB.put('line_balances', plan).then(loadPlans);
  }

  /* ---------- SVG 山积图 (Yamazumi Chart) ---------- */
  function buildYamazumiSvg(res) {
    var stations = res.stations || [];
    if (!stations.length) {
      return '<div class="ie-empty">录入工序 CT 与人员配置后自动生成山积图</div>';
    }
    var maxVal = Math.max(res.bottleneckSec, res.targetTaktSec || 0, 1) * 1.15;
    var chartW = Math.max(560, stations.length * 84 + 90);
    var chartH = 280;
    var padL = 52, padR = 28, padT = 30, padB = 64;
    var plotH = chartH - padT - padB;
    var plotW = chartW - padL - padR;
    var slotW = plotW / stations.length;
    var barW = Math.min(44, Math.max(20, slotW * 0.56));

    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var val = (maxVal * g) / 4;
      var y = padT + plotH - (plotH * g) / 4;
      grid += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (chartW - padR) + '" y2="' + y.toFixed(1) + '" stroke="#e2e8f0" stroke-dasharray="3,3"/>';
      grid += '<text x="' + (padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#64748b">' + root.IEFormulas.round(val, 1) + 's</text>';
    }

    var bars = stations.map(function (st, idx) {
      var cx = padL + idx * slotW + slotW / 2;
      var h = (st.effectivePitchSec / maxVal) * plotH;
      var y = padT + plotH - h;
      var fill = st.isBottleneck ? '#dc2626' : (st.exceedsTakt ? '#d97706' : '#1d4ed8');
      var shortName = st.operationName.length > 7 ? st.operationName.slice(0, 7) + '…' : st.operationName;
      return (
        '<g>' +
          '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="4" fill="' + fill + '">' +
            '<title>' + esc(st.stationNo + ' ' + st.operationName) + ' | CT: ' + st.cycleTimeSec + 's | 人力: ' + st.headcount + ' | 净节拍: ' + st.effectivePitchSec + 's | 负荷率: ' + st.utilizationPct + '%</title>' +
          '</rect>' +
          '<text x="' + cx.toFixed(1) + '" y="' + Math.max(14, y - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + fill + '">' + st.effectivePitchSec + 's</text>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 15) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="#0f172a">' + esc(st.stationNo) + '</text>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 30) + '" text-anchor="middle" font-size="10" fill="#475569">' + esc(shortName) + '</text>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 45) + '" text-anchor="middle" font-size="9.5" fill="#64748b">' + st.headcount + '人 · ' + st.utilizationPct + '%</text>' +
        '</g>'
      );
    }).join('');

    /* 瓶颈节拍线与目标客户节拍线 */
    var refLines = '';
    if (res.bottleneckSec > 0) {
      var yBn = padT + plotH - (res.bottleneckSec / maxVal) * plotH;
      refLines += '<line x1="' + padL + '" y1="' + yBn.toFixed(1) + '" x2="' + (chartW - padR) + '" y2="' + yBn.toFixed(1) + '" stroke="#dc2626" stroke-width="1.6" stroke-dasharray="6,4"/>';
      refLines += '<text x="' + (chartW - padR - 4) + '" y="' + Math.max(14, yBn - 5).toFixed(1) + '" text-anchor="end" font-size="10.5" font-weight="700" fill="#dc2626">瓶颈节拍: ' + res.bottleneckSec + 's</text>';
    }
    if (res.targetTaktSec > 0) {
      var yTk = padT + plotH - (res.targetTaktSec / maxVal) * plotH;
      refLines += '<line x1="' + padL + '" y1="' + yTk.toFixed(1) + '" x2="' + (chartW - padR) + '" y2="' + yTk.toFixed(1) + '" stroke="#059669" stroke-width="1.8" stroke-dasharray="4,3"/>';
      refLines += '<text x="' + (padL + 6) + '" y="' + Math.max(14, yTk - 5).toFixed(1) + '" text-anchor="start" font-size="10.5" font-weight="700" fill="#059669">目标节拍 Takt: ' + res.targetTaktSec + 's</text>';
    }

    return (
      '<div style="overflow-x:auto;">' +
        '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 ' + chartW + ' ' + chartH + '" style="min-width:500px;max-height:300px;display:block;">' +
          '<g transform="translate(' + padL + ',14)">' +
            '<rect width="10" height="10" rx="2" fill="#dc2626"/><text x="14" y="9" font-size="11" fill="#dc2626">瓶颈工位</text>' +
            '<rect x="76" width="10" height="10" rx="2" fill="#1d4ed8"/><text x="90" y="9" font-size="11" fill="#1d4ed8">正常工位</text>' +
            '<rect x="152" width="10" height="10" rx="2" fill="#d97706"/><text x="166" y="9" font-size="11" fill="#d97706">超目标节拍</text>' +
          '</g>' +
          grid +
          '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (chartW - padR) + '" y2="' + (padT + plotH) + '" stroke="#cbd5e1"/>' +
          bars +
          refLines +
        '</svg>' +
      '</div>'
    );
  }

  /* ---------- 主渲染 ---------- */
  function renderLineBalanceView() {
    var view = document.getElementById('view-line-balance');
    if (!view) return;

    loadPlans().then(function () {
      var plan = currentPlan();
      if (!plan) {
        view.innerHTML =
          '<div class="ie-panel">' +
            '<div class="ie-panel-head">' +
              '<div><h2 class="ie-panel-title">产线平衡分析中心 (Line Balancing)</h2><p class="ie-panel-sub">录入工序 CT 与人员配置，实时识别瓶颈、生成山积图、模拟人员重分配与产能变化。</p></div>' +
              '<button type="button" class="btn primary sm" id="lbNewPlanBtn">＋ 新建产线平衡方案</button>' +
            '</div>' +
            '<div class="ie-empty">暂无产线平衡方案。点击「＋ 新建产线平衡方案」开始建立产线工序负荷分析。</div>' +
          '</div>';
        view.querySelector('#lbNewPlanBtn').onclick = function () { openPlanModal(null); };
        return;
      }

      var res = root.IEFormulas.calculateLineBalance(plan.stations, {
        targetTaktSec: plan.targetTaktSec,
        workHoursPerDay: plan.workHoursPerDay,
        targetDailyOutput: plan.targetDailyOutput
      });

      var planOpts = _plans.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === _selectedId ? ' selected' : '') + '>' + esc(p.name + (p.lineName ? ' [' + p.lineName + ']' : '')) + '</option>';
      }).join('');

      var rowsHtml = res.stations.length ? res.stations.map(function (st, idx) {
        var statusTag = st.isBottleneck
          ? '<span class="ie-badge" style="background:#fef2f2;color:#dc2626;border-color:#fecaca;">瓶颈</span>'
          : (st.exceedsTakt ? '<span class="ie-badge warn">超节拍</span>' : '<span class="ie-badge ok">正常</span>');
        return '<tr>' +
          '<td class="num">' + st.seq + '</td>' +
          '<td><strong>' + esc(st.stationNo) + '</strong></td>' +
          '<td>' + esc(st.operationName) + '</td>' +
          '<td class="num"><input type="number" class="ie-input" style="width:76px;text-align:right;padding:4px 6px;" step="0.5" min="0" data-lb-ct="' + idx + '" value="' + st.cycleTimeSec + '"></td>' +
          '<td class="num" style="white-space:nowrap;">' +
            '<button type="button" class="btn sm" data-lb-hc-delta="-1" data-idx="' + idx + '">−</button> ' +
            '<strong style="display:inline-block;min-width:22px;text-align:center;">' + st.headcount + '</strong> ' +
            '<button type="button" class="btn sm" data-lb-hc-delta="1" data-idx="' + idx + '">＋</button>' +
          '</td>' +
          '<td class="num"><strong style="color:' + (st.isBottleneck ? 'var(--ie-danger)' : 'var(--ie-navy)') + ';">' + st.effectivePitchSec + ' s</strong></td>' +
          '<td class="num">' + st.utilizationPct + '%</td>' +
          '<td class="num">' + st.idleSecPerCycle + ' s</td>' +
          '<td>' + statusTag + '</td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="btn sm" data-lb-st-act="edit" data-idx="' + idx + '">编辑</button> ' +
            '<button type="button" class="btn sm" data-lb-st-act="del" data-idx="' + idx + '">删除</button>' +
          '</td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="10" class="ie-empty">尚未录入工序工位。点击「＋ 添加工位/工序」或「从标准工时库引入」快速构建山积图。</td></tr>';

      /* 改善前后对比区块 */
      var compareSectionHtml = buildPlanCompareHtml(plan, res);

      view.innerHTML =
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div>' +
              '<h2 class="ie-panel-title">产线平衡分析中心</h2>' +
              '<p class="ie-panel-sub">产品：' + esc(plan.productLabel || '未绑定') + ' ｜ 产线：' + esc(plan.lineName || '-') + ' ｜ 日有效工时：' + res.workHoursPerDay + 'h' + (res.targetTaktSec ? (' ｜ 目标节拍：' + res.targetTaktSec + 's') : '') + '</p>' +
            '</div>' +
            '<div class="ie-toolbar-group">' +
              '<select id="lbPlanSelect" class="ie-select" style="min-width:210px;">' + planOpts + '</select>' +
              '<button type="button" class="btn primary sm" id="lbNewPlanBtn">＋ 新建方案</button>' +
              '<button type="button" class="btn sm" id="lbClonePlanBtn">复制为改善方案</button>' +
              '<button type="button" class="btn sm" id="lbEditPlanBtn">节拍与产能参数</button>' +
              '<button type="button" class="btn sm" id="lbExportExcelBtn">导出 Excel</button>' +
              '<button type="button" class="btn sm" id="lbDelPlanBtn">删除</button>' +
            '</div>' +
          '</div>' +
          '<div class="ie-kpi-grid">' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">产线平衡率 (LOB)</span><span class="ie-kpi-val" style="color:' + (res.lobPct >= 85 ? 'var(--ie-success)' : (res.lobPct >= 75 ? 'var(--ie-accent)' : 'var(--ie-warn)')) + ';">' + res.lobPct + '%</span><span class="ie-kpi-meta">平衡损失率 ' + res.balanceLossPct + '% · SI ' + res.smoothnessIndex + '</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">瓶颈节拍 (Pitch)</span><span class="ie-kpi-val" style="color:var(--ie-danger);">' + res.bottleneckSec + ' s</span><span class="ie-kpi-meta">' + esc(res.bottlenecks.join(', ') || '-') + '</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">配置人力 / 总工序时间</span><span class="ie-kpi-val">' + res.totalHeadcount + ' 人</span><span class="ie-kpi-meta">总CT ' + res.totalCtSec + 's' + (res.minTheoreticalHeadcount ? (' · 理论最少 ' + res.minTheoreticalHeadcount + ' 人') : '') + '</span></div>' +
            '<div class="ie-kpi-card"><span class="ie-kpi-label">模拟产能 (UPH / 日产能)</span><span class="ie-kpi-val">' + res.uph + '</span><span class="ie-kpi-meta">日产 ' + res.dailyCapacity + ' 件 · 人均UPPH ' + res.upph + '</span></div>' +
          '</div>' +
        '</div>' +

        '<div class="ie-panel">' +
          '<h3 class="ie-panel-title" style="font-size:15px;margin-bottom:10px;">山积图 (Yamazumi Chart) 与节拍对照</h3>' +
          buildYamazumiSvg(res) +
        '</div>' +

        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<h3 class="ie-panel-title" style="font-size:15px;">工位负荷明细与人员重分配模拟（支持直接改 CT / 调人力）</h3>' +
            '<div class="ie-toolbar-group">' +
              '<button type="button" class="btn primary sm" id="lbAddStationBtn">＋ 添加工位/工序</button>' +
              '<button type="button" class="btn sm" id="lbImportStdBtn">从标准工时库引入</button>' +
            '</div>' +
          '</div>' +
          '<div class="ie-table-wrap"><table class="ie-table"><thead><tr>' +
            '<th class="num">#</th><th>工位号</th><th>工序名称</th><th class="num">工序CT(秒)</th><th class="num">人员配置</th>' +
            '<th class="num">工位净节拍</th><th class="num">负荷率</th><th class="num">单循环等待</th><th>状态</th><th>操作</th>' +
          '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
        '</div>' +
        compareSectionHtml;

      view.querySelector('#lbPlanSelect').onchange = function (e) { _selectedId = e.target.value; renderLineBalanceView(); };
      view.querySelector('#lbNewPlanBtn').onclick = function () { openPlanModal(null); };
      view.querySelector('#lbEditPlanBtn').onclick = function () { openPlanModal(plan); };
      view.querySelector('#lbClonePlanBtn').onclick = function () {
        var copy = JSON.parse(JSON.stringify(plan));
        copy.id = uid();
        copy.name = plan.name + ' - 改善模拟';
        copy.createdAt = new Date().toISOString();
        savePlan(copy).then(function () {
          _comparePlanId = plan.id;
          _selectedId = copy.id;
          notify('已复制为改善模拟方案，可直接调整人力与 CT 进行前后对比');
          renderLineBalanceView();
        });
      };
      view.querySelector('#lbExportExcelBtn').onclick = function () { exportLineBalanceExcel(plan, res); };
      view.querySelector('#lbDelPlanBtn').onclick = function () {
        if (confirm('确定删除产线平衡方案「' + plan.name + '」？')) {
          root.IEDB.remove('line_balances', plan.id).then(function () {
            _selectedId = '';
            notify('已删除方案');
            renderLineBalanceView();
          });
        }
      };
      view.querySelector('#lbAddStationBtn').onclick = function () { openStationItemModal(plan, -1); };
      view.querySelector('#lbImportStdBtn').onclick = function () { importStdTimesToPlan(plan); };

      /* 实时人员增减与 CT 编辑 */
      view.querySelectorAll('[data-lb-hc-delta]').forEach(function (btn) {
        btn.onclick = function () {
          var idx = Number(btn.getAttribute('data-idx'));
          var delta = Number(btn.getAttribute('data-lb-hc-delta'));
          var cur = Number(plan.stations[idx].headcount) || 1;
          plan.stations[idx].headcount = Math.max(1, cur + delta);
          savePlan(plan).then(renderLineBalanceView);
        };
      });
      view.querySelectorAll('[data-lb-ct]').forEach(function (inp) {
        inp.onchange = function () {
          var idx = Number(inp.getAttribute('data-lb-ct'));
          plan.stations[idx].cycleTimeSec = Math.max(0, Number(inp.value) || 0);
          savePlan(plan).then(renderLineBalanceView);
        };
      });
      view.querySelectorAll('[data-lb-st-act]').forEach(function (btn) {
        btn.onclick = function () {
          var act = btn.getAttribute('data-lb-st-act');
          var idx = Number(btn.getAttribute('data-idx'));
          if (act === 'edit') openStationItemModal(plan, idx);
          else if (act === 'del') {
            plan.stations.splice(idx, 1);
            savePlan(plan).then(renderLineBalanceView);
          }
        };
      });

      var cmpSel = view.querySelector('#lbCompareSelect');
      if (cmpSel) {
        cmpSel.onchange = function () {
          _comparePlanId = cmpSel.value;
          renderLineBalanceView();
        };
      }
    });
  }

  function buildPlanCompareHtml(current, curRes) {
    var others = _plans.filter(function (p) { return p.id !== current.id; });
    if (!others.length) {
      return '<div class="ie-panel"><h3 class="ie-panel-title" style="font-size:15px;">改善前后对比</h3><p class="ie-panel-sub">点击顶部「复制为改善方案」生成改善模拟版本后，即可在此自动对比改善前后的瓶颈、平衡率、人力与产能变化。</p></div>';
    }
    var opts = '<option value="">-- 选择基准方案进行对比 --</option>' + others.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === _comparePlanId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');

    var body = '';
    var basePlan = others.find(function (p) { return p.id === _comparePlanId; });
    if (basePlan) {
      var baseRes = root.IEFormulas.calculateLineBalance(basePlan.stations, {
        targetTaktSec: basePlan.targetTaktSec,
        workHoursPerDay: basePlan.workHoursPerDay,
        targetDailyOutput: basePlan.targetDailyOutput
      });
      var diff = root.IEFormulas.compareLineBalances(baseRes, curRes);
      body =
        '<div class="ie-table-wrap" style="margin-top:10px;"><table class="ie-table"><thead><tr>' +
          '<th>对比指标</th><th class="num">基准方案 (' + esc(basePlan.name) + ')</th><th class="num">当前方案 (' + esc(current.name) + ')</th><th class="num">改善变化</th>' +
        '</tr></thead><tbody>' +
          '<tr><td>产线平衡率 (LOB)</td><td class="num">' + baseRes.lobPct + '%</td><td class="num"><strong>' + curRes.lobPct + '%</strong></td><td class="num" style="color:' + (diff.lobGainPct >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';">' + (diff.lobGainPct >= 0 ? '+' : '') + diff.lobGainPct + ' 百分点</td></tr>' +
          '<tr><td>瓶颈节拍 (秒)</td><td class="num">' + baseRes.bottleneckSec + ' s</td><td class="num"><strong>' + curRes.bottleneckSec + ' s</strong></td><td class="num" style="color:' + (diff.bottleneckDiffSec >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';">' + (diff.bottleneckDiffSec >= 0 ? '缩短 ' : '增加 ') + Math.abs(diff.bottleneckDiffSec) + ' s</td></tr>' +
          '<tr><td>总配置人力</td><td class="num">' + baseRes.totalHeadcount + ' 人</td><td class="num"><strong>' + curRes.totalHeadcount + ' 人</strong></td><td class="num">' + (diff.headcountSaved >= 0 ? ('节省 ' + diff.headcountSaved + ' 人') : ('增加 ' + Math.abs(diff.headcountSaved) + ' 人')) + '</td></tr>' +
          '<tr><td>理论 UPH (件/时)</td><td class="num">' + baseRes.uph + '</td><td class="num"><strong>' + curRes.uph + '</strong></td><td class="num" style="color:' + (diff.uphGainPct >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';">' + (diff.uphGainPct >= 0 ? '+' : '') + diff.uphGainPct + '%</td></tr>' +
          '<tr><td>日模拟产能 (件/天)</td><td class="num">' + baseRes.dailyCapacity + '</td><td class="num"><strong>' + curRes.dailyCapacity + '</strong></td><td class="num">' + (diff.dailyOutputGain >= 0 ? '+' : '') + diff.dailyOutputGain + ' 件</td></tr>' +
          '<tr><td>人均效率 UPPH</td><td class="num">' + baseRes.upph + '</td><td class="num"><strong>' + curRes.upph + '</strong></td><td class="num" style="color:' + (diff.upphGainPct >= 0 ? 'var(--ie-success)' : 'var(--ie-danger)') + ';">' + (diff.upphGainPct >= 0 ? '+' : '') + diff.upphGainPct + '%</td></tr>' +
        '</tbody></table></div>';
    }

    return '<div class="ie-panel"><div class="ie-panel-head"><h3 class="ie-panel-title" style="font-size:15px;">改善前后方案对比</h3><select id="lbCompareSelect" class="ie-select">' + opts + '</select></div>' + body + '</div>';
  }

  /* ---------- 模态弹窗与导入导出 ---------- */
  function openPlanModal(existing) {
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [] };
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var p = existing || {
      name: '',
      productId: activeProd ? activeProd.id : '',
      productLabel: activeProd ? (activeProd.pn + ' · ' + activeProd.name) : '',
      lineName: activeProd ? (activeProd.lineName || '') : '',
      workHoursPerDay: 8,
      targetDailyOutput: 0,
      targetTaktSec: 0,
      stations: []
    };
    var prodOpts = '<option value="">-- 不绑定产品 --</option>' + snap.products.map(function (item) {
      return '<option value="' + esc(item.id) + '"' + (item.id === p.productId ? ' selected' : '') + '>' + esc(item.pn + ' · ' + item.name) + '</option>';
    }).join('');

    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (existing ? '编辑产线平衡方案参数' : '新建产线平衡方案') + '</h2>' +
      '<form id="lbPlanForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field full"><label>方案名称 *</label><input class="ie-input" name="name" required placeholder="例如：总装一线现状平衡分析" value="' + esc(p.name) + '"></div>' +
          '<div class="ie-form-field"><label>关联产品型号</label><select class="ie-select" name="productId">' + prodOpts + '</select></div>' +
          '<div class="ie-form-field"><label>产线名称</label><input class="ie-input" name="lineName" value="' + esc(p.lineName) + '"></div>' +
          '<div class="ie-form-field"><label>日有效工时 (小时)</label><input class="ie-input" type="number" step="0.5" min="0.5" name="workHoursPerDay" value="' + esc(p.workHoursPerDay) + '"></div>' +
          '<div class="ie-form-field"><label>目标日产量 (件/天，用于反算节拍)</label><input class="ie-input" type="number" step="10" min="0" name="targetDailyOutput" value="' + esc(p.targetDailyOutput) + '"></div>' +
          '<div class="ie-form-field full"><label>手动指定目标节拍 Takt (秒，填 0 则按日产量自动反算)</label><input class="ie-input" type="number" step="0.5" min="0" name="targetTaktSec" value="' + esc(p.targetTaktSec) + '"></div>' +
        '</div>' +
        '<div class="ie-form-actions"><button type="button" class="btn" onclick="closeModal(true)">取消</button><button type="submit" class="btn primary">保存方案</button></div>' +
      '</form>'
    );

    document.getElementById('lbPlanForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var prodId = fd.get('productId');
      var prod = snap.products.find(function (x) { return x.id === prodId; });
      var nowIso = new Date().toISOString();
      var record = Object.assign({}, p, {
        id: existing ? existing.id : uid(),
        name: String(fd.get('name') || '').trim(),
        productId: prodId,
        productLabel: prod ? (prod.pn + ' · ' + prod.name) : '',
        lineName: String(fd.get('lineName') || '').trim(),
        workHoursPerDay: Math.max(0.5, Number(fd.get('workHoursPerDay')) || 8),
        targetDailyOutput: Math.max(0, Number(fd.get('targetDailyOutput')) || 0),
        targetTaktSec: Math.max(0, Number(fd.get('targetTaktSec')) || 0),
        stations: Array.isArray(p.stations) ? p.stations : [],
        createdAt: p.createdAt || nowIso,
        updatedAt: nowIso
      });
      savePlan(record).then(function () {
        _selectedId = record.id;
        root.closeModal(true);
        notify('产线平衡方案已保存');
        renderLineBalanceView();
      });
    };
  }

  function openStationItemModal(plan, idx) {
    var st = idx >= 0 ? plan.stations[idx] : {
      stationNo: 'ST-' + String((plan.stations ? plan.stations.length : 0) + 1).padStart(2, '0'),
      operationName: '',
      cycleTimeSec: 0,
      headcount: 1,
      notes: ''
    };
    root.openModal(
      '<h2 style="margin:0 0 8px;">' + (idx >= 0 ? '编辑工位工序' : '添加工位工序') + '</h2>' +
      '<form id="lbStForm">' +
        '<div class="ie-form-grid">' +
          '<div class="ie-form-field"><label>工位编号 *</label><input class="ie-input" name="stationNo" required value="' + esc(st.stationNo) + '"></div>' +
          '<div class="ie-form-field"><label>工序名称 *</label><input class="ie-input" name="operationName" required value="' + esc(st.operationName) + '"></div>' +
          '<div class="ie-form-field"><label>单件工序 CT (秒) *</label><input class="ie-input" type="number" step="0.1" min="0" name="cycleTimeSec" required value="' + esc(st.cycleTimeSec) + '"></div>' +
          '<div class="ie-form-field"><label>配置人数 *</label><input class="ie-input" type="number" step="1" min="1" name="headcount" required value="' + esc(st.headcount) + '"></div>' +
          '<div class="ie-form-field full"><label>备注</label><input class="ie-input" name="notes" value="' + esc(st.notes) + '"></div>' +
        '</div>' +
        '<div class="ie-form-actions"><button type="button" class="btn" onclick="closeModal(true)">取消</button><button type="submit" class="btn primary">保存工位</button></div>' +
      '</form>'
    );
    document.getElementById('lbStForm').onsubmit = function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      var item = {
        stationNo: String(fd.get('stationNo') || '').trim(),
        operationName: String(fd.get('operationName') || '').trim(),
        cycleTimeSec: Math.max(0, Number(fd.get('cycleTimeSec')) || 0),
        headcount: Math.max(1, Math.round(Number(fd.get('headcount')) || 1)),
        notes: String(fd.get('notes') || '').trim()
      };
      if (!Array.isArray(plan.stations)) plan.stations = [];
      if (idx >= 0) plan.stations[idx] = item;
      else plan.stations.push(item);
      savePlan(plan).then(function () {
        root.closeModal(true);
        notify('工位工序已保存');
        renderLineBalanceView();
      });
    };
  }

  function importStdTimesToPlan(plan) {
    root.IEDB.getAll('std_times').then(function (list) {
      var matched = plan.productId
        ? list.filter(function (x) { return x.productId === plan.productId; })
        : list;
      if (!matched.length) {
        notify('标准工时数据库中暂无匹配工序，请先在「标准工时管理」中录入测时数据');
        return;
      }
      if (!Array.isArray(plan.stations)) plan.stations = [];
      var baseIdx = plan.stations.length;
      matched.forEach(function (st, i) {
        plan.stations.push({
          stationNo: st.stationName ? st.stationName.split('·')[0].trim() : ('ST-' + String(baseIdx + i + 1).padStart(2, '0')),
          operationName: st.operationName,
          cycleTimeSec: st.standardTimeSec,
          headcount: 1,
          notes: '源自标准工时 ' + (st.version || 'V1.0')
        });
      });
      return savePlan(plan).then(function () {
        notify('已从标准工时库导入 ' + matched.length + ' 道工序');
        renderLineBalanceView();
      });
    });
  }

  function exportLineBalanceExcel(plan, res) {
    var loader = typeof root.ensureExcelJS === 'function' ? root.ensureExcelJS() : Promise.reject(new Error('ExcelJS 未就绪'));
    loader.then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook();
      var ws = wb.addWorksheet('产线平衡分析');
      ws.columns = [
        { header: '序号', key: 'seq', width: 8 },
        { header: '工位号', key: 'st', width: 14 },
        { header: '工序名称', key: 'op', width: 24 },
        { header: '工序CT(秒)', key: 'ct', width: 13 },
        { header: '人员配置', key: 'hc', width: 11 },
        { header: '工位净节拍(秒)', key: 'pitch', width: 16 },
        { header: '负荷率(%)', key: 'util', width: 13 },
        { header: '状态', key: 'status', width: 12 }
      ];
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

      res.stations.forEach(function (st, i) {
        var r = i + 2;
        ws.addRow({
          seq: st.seq,
          st: st.stationNo,
          op: st.operationName,
          ct: st.cycleTimeSec,
          hc: st.headcount,
          pitch: { formula: 'ROUND(D' + r + '/E' + r + ',2)', result: st.effectivePitchSec },
          util: st.utilizationPct,
          status: st.isBottleneck ? '瓶颈' : (st.exceedsTakt ? '超节拍' : '正常')
        });
      });
      var sumRow = res.stations.length + 2;
      ws.addRow({
        seq: '汇总',
        ct: { formula: 'SUM(D2:D' + (sumRow - 1) + ')', result: res.totalCtSec },
        hc: { formula: 'SUM(E2:E' + (sumRow - 1) + ')', result: res.totalHeadcount },
        pitch: { formula: 'MAX(F2:F' + (sumRow - 1) + ')', result: res.bottleneckSec },
        util: res.lobPct,
        status: '平衡率 ' + res.lobPct + '%'
      });
      ws.getRow(sumRow).font = { bold: true };
      return wb.xlsx.writeBuffer();
    }).then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '产线平衡分析_' + (plan.name || '方案').replace(/[\\/:*?"<>|]/g, '_') + '.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      notify('产线平衡 Excel 已导出');
    }).catch(function (err) {
      notify('导出失败：' + (err.message || err));
    });
  }

  function install() {
    if (root.renderers) {
      root.renderers['line-balance'] = renderLineBalanceView;
    }
  }

  root.IELineBalanceModule = {
    install: install,
    renderLineBalanceView: renderLineBalanceView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
