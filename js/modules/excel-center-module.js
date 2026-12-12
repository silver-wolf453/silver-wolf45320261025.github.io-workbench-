/* IE Engineer Workbench - Phase 5 Excel 数据处理中心 (#excel-center)
 * 功能：任意 .xlsx 工作簿深度解析、结构统计（工作表/公式/合并/图片）、格式体检、
 * 实时数据预览、单表 UTF-8 CSV 导出、规范化 .xlsx 重导出、一键转入 SOP 管理中心。
 */
(function (root) {
  var _state = {
    filename: '',
    fileSize: 0,
    snapshot: null,
    images: [],
    audit: null,
    activeSheetId: '',
    tab: 'preview' // preview | audit | images
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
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

  function computeWorkbookStats(snapshot, images) {
    var sheets = (snapshot && snapshot.sheets) || {};
    var order = (snapshot && snapshot.sheetOrder) || Object.keys(sheets);
    var cells = 0, formulas = 0, merges = 0;
    order.forEach(function (sid) {
      var s = sheets[sid];
      if (!s) return;
      merges += Array.isArray(s.mergeData) ? s.mergeData.length : 0;
      var cd = s.cellData || {};
      Object.keys(cd).forEach(function (rk) {
        Object.keys(cd[rk] || {}).forEach(function (ck) {
          var c = cd[rk][ck];
          if (!c) return;
          if (c.v != null && String(c.v) !== '') cells++;
          if (c.f) formulas++;
        });
      });
    });
    return {
      sheets: order.length,
      cells: cells,
      formulas: formulas,
      merges: merges,
      images: (images || []).length
    };
  }

  function handleFileUpload(file) {
    var eng = root.SOPEngine;
    if (!eng) { notify('SOP/Excel 引擎未就绪'); return; }
    ensureExcelJsLib().then(function (ExcelJS) {
      return file.arrayBuffer().then(function (buf) {
        return eng.importExcelBufferToSnapshot(buf, ExcelJS, root.WorkbookImport);
      });
    }).then(function (res) {
      _state.filename = file.name;
      _state.fileSize = file.size || 0;
      _state.snapshot = res.snapshot;
      _state.images = res.images || [];
      _state.audit = eng.auditWorkbookSnapshot(res.snapshot, _state.images);
      _state.activeSheetId = (res.snapshot.sheetOrder && res.snapshot.sheetOrder[0]) || '';
      _state.tab = 'preview';
      notify('已解析工作簿：' + file.name);
      renderView();
    }).catch(function (err) {
      notify('Excel 解析失败：' + (err && err.message ? err.message : '请确认文件为有效 .xlsx'));
    });
  }

  function renderPreviewTable(sheet) {
    if (!sheet) return '<div style="padding:20px;color:#64748b;">无工作表数据</div>';
    var cd = sheet.cellData || {};
    var maxR = 0, maxC = 0;
    Object.keys(cd).forEach(function (rk) {
      var r = Number(rk);
      if (r > maxR) maxR = r;
      Object.keys(cd[rk] || {}).forEach(function (ck) {
        var c = Number(ck);
        if (c > maxC) maxC = c;
      });
    });
    var showR = Math.min(maxR, 49);
    var showC = Math.min(maxC, 14);
    var eng = root.SOPEngine;

    var head = '<tr><th style="width:42px;text-align:center;">#</th>';
    for (var c = 0; c <= showC; c++) {
      head += '<th>' + eng.colIndexToLetter(c) + '</th>';
    }
    head += '</tr>';

    var body = '';
    for (var r = 0; r <= showR; r++) {
      body += '<tr><td style="text-align:center;color:#64748b;background:#f8fafc;">' + (r + 1) + '</td>';
      for (var c2 = 0; c2 <= showC; c2++) {
        var cell = cd[r] && cd[r][c2];
        var txt = cell ? (cell.v != null ? String(cell.v) : (cell.f || '')) : '';
        var title = cell && cell.f ? ('公式: ' + cell.f) : '';
        body += '<td title="' + esc(title) + '">' + esc(txt) + (cell && cell.f ? ' <span style="font-size:10px;color:#2563eb;">fx</span>' : '') + '</td>';
      }
      body += '</tr>';
    }

    var note = (maxR > showR || maxC > showC)
      ? '<div style="font-size:12px;color:#64748b;margin-top:6px;">预览区展示前 ' + (showR + 1) + ' 行 × ' + (showC + 1) + ' 列（原表共 ' + (maxR + 1) + ' 行 × ' + (maxC + 1) + ' 列），导出 CSV / .xlsx 或转入 SOP 管理中心可处理全部数据。</div>'
      : '';

    return '<div style="overflow:auto;max-height:480px;"><table class="ie-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' + note;
  }

  function renderAuditTable(audit) {
    if (!audit) return '';
    var catLabel = { row_col: '行高/列宽', merge: '合并单元格', image: '图片位置' };
    var rows = audit.issues.length
      ? audit.issues.map(function (it) {
          var badge = it.severity === 'error'
            ? '<span class="ie-badge" style="background:#fee2e2;color:#b91c1c;">严重</span>'
            : '<span class="ie-badge" style="background:#fef3c7;color:#92400e;">警告</span>';
          return '<tr><td>' + badge + '</td><td>' + esc(catLabel[it.category] || it.category) + '</td><td>' + esc(it.sheetName) + '</td><td><code>' + esc(it.location) + '</code></td><td>' + esc(it.message) + '</td><td style="color:#475569;">' + esc(it.suggestion) + '</td></tr>';
        }).join('')
      : '<tr><td colspan="6" style="text-align:center;padding:24px;color:#16a34a;font-weight:600;">未检出任何格式异常，工作簿结构健康。</td></tr>';

    return '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>级别</th><th>分类</th><th>工作表</th><th>位置</th><th>问题描述</th><th>改善建议</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderImagesGallery(images) {
    if (!images || !images.length) {
      return '<div style="padding:24px;text-align:center;color:#64748b;">该工作簿未包含嵌入式图片。</div>';
    }
    return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;">' +
      images.map(function (im) {
        return '<div style="border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;padding:10px;background:#fff;">' +
          '<div style="height:130px;display:flex;align-items:center;justify-content:center;background:#f8fafc;border-radius:6px;margin-bottom:6px;overflow:hidden;">' +
            '<img src="' + im.dataUrl + '" alt="' + esc(im.caption) + '" style="max-width:100%;max-height:100%;object-fit:contain;">' +
          '</div>' +
          '<div style="font-size:12px;font-weight:600;">' + esc(im.caption) + '</div>' +
          '<div style="font-size:11px;color:#64748b;">工作表：' + esc(im.sheetName) + ' · 锚点：' + esc(im.cellRef) + ' · ' + esc(im.w) + '×' + esc(im.h) + 'px</div>' +
        '</div>';
      }).join('') + '</div>';
  }

  function renderView() {
    var view = document.getElementById('view-excel-center');
    if (!view) return;

    if (!_state.snapshot) {
      view.innerHTML =
        '<div class="ie-panel">' +
          '<div class="ie-panel-head">' +
            '<div>' +
              '<h2 class="ie-panel-title">Excel 数据处理中心</h2>' +
              '<p class="ie-panel-sub">基于本地 ExcelJS 4.4.0 引擎，支持 .xlsx 多工作表解析、格式质检（行高列宽/合并单元格/图片锚点）、CSV 拆分导出、规范化重导出及一键转入 SOP 管理中心。</p>' +
            '</div>' +
            '<label class="btn primary sm" style="cursor:pointer;margin:0;">选择 .xlsx 文件<input type="file" id="excelCenterUpload" accept=".xlsx" style="display:none"></label>' +
          '</div>' +
          '<div style="margin-top:16px;padding:42px 20px;border:2px dashed #cbd5e1;border-radius:12px;text-align:center;background:#f8fafc;">' +
            '<div style="font-size:15px;font-weight:600;color:#0f172a;margin-bottom:6px;">上传任意 IE 台账、工时表或 SOP 工作簿 (.xlsx)</div>' +
            '<div style="font-size:13px;color:#64748b;margin-bottom:14px;">所有解析、质检与转换均在浏览器本地完成，数据不上传外部服务器。</div>' +
            '<label class="btn primary" style="cursor:pointer;">浏览本地 .xlsx 文件<input type="file" id="excelCenterUploadDrop" accept=".xlsx" style="display:none"></label>' +
          '</div>' +
        '</div>';

      ['excelCenterUpload', 'excelCenterUploadDrop'].forEach(function (id) {
        var el = view.querySelector('#' + id);
        if (el) {
          el.onchange = function () {
            if (el.files && el.files[0]) handleFileUpload(el.files[0]);
          };
        }
      });
      return;
    }

    var stats = computeWorkbookStats(_state.snapshot, _state.images);
    var audit = _state.audit;
    var scoreColor = audit.score >= 90 ? '#16a34a' : (audit.score >= 70 ? '#d97706' : '#dc2626');
    var order = _state.snapshot.sheetOrder || [];
    var activeSheet = _state.snapshot.sheets[_state.activeSheetId] || _state.snapshot.sheets[order[0]];

    var sheetTabs = order.map(function (sid) {
      var s = _state.snapshot.sheets[sid];
      return '<button type="button" class="btn sm ' + (sid === _state.activeSheetId ? 'primary' : '') + '" data-ec-sheet="' + esc(sid) + '">' + esc(s ? s.name : sid) + '</button>';
    }).join('');

    var bodyHtml = '';
    if (_state.tab === 'preview') {
      bodyHtml = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">' + sheetTabs + '</div>' + renderPreviewTable(activeSheet);
    } else if (_state.tab === 'audit') {
      bodyHtml = renderAuditTable(audit);
    } else {
      bodyHtml = renderImagesGallery(_state.images);
    }

    view.innerHTML =
      '<div class="ie-panel" style="margin-bottom:14px;">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">Excel 数据处理中心 · ' + esc(_state.filename) + '</h2>' +
            '<p class="ie-panel-sub">文件大小：' + ((_state.fileSize / 1024).toFixed(1)) + ' KB ｜ 检出异常：' + audit.summary.total + ' 项（严重 ' + audit.summary.errors + ' / 警告 ' + audit.summary.warnings + '）</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<label class="btn sm" style="cursor:pointer;margin:0;">更换 .xlsx<input type="file" id="excelCenterUpload" accept=".xlsx" style="display:none"></label>' +
            '<button type="button" class="btn sm" id="ecExportCsvBtn">导出当前表 CSV</button>' +
            '<button type="button" class="btn sm" id="ecExportXlsxBtn">规范化导出 .xlsx</button>' +
            '<button type="button" class="btn primary sm" id="ecSendToSopBtn">一键转入 SOP 中心</button>' +
            '<button type="button" class="btn sm danger" id="ecClearBtn">清空</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-top:12px;">' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">工作表数</div><div class="ie-kpi-value">' + stats.sheets + '</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">有效单元格 / 公式</div><div class="ie-kpi-value">' + stats.cells + ' / ' + stats.formulas + '</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">合并区域 / 图片</div><div class="ie-kpi-value">' + stats.merges + ' / ' + stats.images + '</div></div>' +
          '<div class="ie-kpi-card"><div class="ie-kpi-label">格式体检评分</div><div class="ie-kpi-value" style="color:' + scoreColor + ';">' + audit.score + '</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="ie-panel">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">' +
          '<button type="button" class="btn sm ' + (_state.tab === 'preview' ? 'primary' : '') + '" data-ec-tab="preview">工作表预览</button>' +
          '<button type="button" class="btn sm ' + (_state.tab === 'audit' ? 'primary' : '') + '" data-ec-tab="audit">格式体检报告 (' + audit.summary.total + ')</button>' +
          '<button type="button" class="btn sm ' + (_state.tab === 'images' ? 'primary' : '') + '" data-ec-tab="images">提取图片 (' + _state.images.length + ')</button>' +
        '</div>' +
        bodyHtml +
      '</div>';

    var up = view.querySelector('#excelCenterUpload');
    if (up) up.onchange = function () { if (up.files && up.files[0]) handleFileUpload(up.files[0]); };

    view.querySelectorAll('[data-ec-tab]').forEach(function (btn) {
      btn.onclick = function () {
        _state.tab = btn.getAttribute('data-ec-tab');
        renderView();
      };
    });

    view.querySelectorAll('[data-ec-sheet]').forEach(function (btn) {
      btn.onclick = function () {
        _state.activeSheetId = btn.getAttribute('data-ec-sheet');
        renderView();
      };
    });

    view.querySelector('#ecExportCsvBtn').onclick = function () {
      var csv = root.SOPEngine.exportSheetToCsv(_state.snapshot, _state.activeSheetId);
      var sName = (activeSheet && activeSheet.name) || 'sheet';
      downloadBlob((sName + '.csv').replace(/[\\/:*?"<>|]/g, '_'), new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      notify('已导出 CSV：' + sName + '.csv');
    };

    view.querySelector('#ecExportXlsxBtn').onclick = function () {
      ensureExcelJsLib().then(function (ExcelJS) {
        return root.SOPEngine.exportSnapshotToExcelBuffer(_state.snapshot, _state.images, ExcelJS);
      }).then(function (buf) {
        var outName = _state.filename.replace(/\.xlsx$/i, '') + '_normalized.xlsx';
        downloadBlob(outName, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        notify('已导出规范化工作簿：' + outName);
      }).catch(function (err) {
        notify('导出失败：' + (err && err.message ? err.message : '未知错误'));
      });
    };

    view.querySelector('#ecSendToSopBtn').onclick = function () {
      if (!root.IESopCenterModule || typeof root.IESopCenterModule.createSopFromExternal !== 'function') {
        notify('SOP 管理中心尚未加载');
        return;
      }
      var title = _state.filename.replace(/\.xlsx$/i, '') || '导入 SOP';
      root.IESopCenterModule.createSopFromExternal(title, _state.snapshot, _state.images).then(function () {
        notify('已转入 SOP 管理中心：' + title);
        location.hash = 'sop-center';
      });
    };

    view.querySelector('#ecClearBtn').onclick = function () {
      _state.filename = '';
      _state.fileSize = 0;
      _state.snapshot = null;
      _state.images = [];
      _state.audit = null;
      _state.activeSheetId = '';
      renderView();
    };
  }

  function install() {
    if (root.renderers) {
      root.renderers['excel-center'] = renderView;
    }
  }

  root.IEExcelCenterModule = {
    install: install,
    render: renderView
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
