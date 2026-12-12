/* IE Engineer Workbench - Phase 5 SOP 管理中心 (#sop-center)
 * 功能：多工作表 SOP 建档/导入、Univer 1.4.0 在线编辑、图片与工步关联管理 (sop_blobs)、
 * 自动化格式质检（行高列宽/合并单元格/图片锚点）、版本发布与差异对比、Excel (.xlsx) 与 A4 PDF 导出。
 */
(function (root) {
  var _docs = [];
  var _selectedId = '';
  var _selectedImages = [];
  var _activeTab = 'editor'; // editor | images | audit | versions
  var _filterScope = 'all'; // all | activeProduct
  var _searchText = '';
  var _diffFrom = '';
  var _diffTo = '__current__';
  var _diffResult = null;
  var _univerEngine = null;
  var _univerSerial = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function fmtDate(iso) {
    return iso ? String(iso).replace('T', ' ').slice(0, 16) : '-';
  }

  function getEngine() {
    return root.SOPEngine;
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

  function loadDocs() {
    if (!root.IEDB) return Promise.resolve([]);
    return root.IEDB.getAll('sop_documents').then(function (list) {
      _docs = (list || []).sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      if (_selectedId && !_docs.some(function (d) { return d.id === _selectedId; })) {
        _selectedId = _docs.length ? _docs[0].id : '';
      } else if (!_selectedId && _docs.length) {
        _selectedId = _docs[0].id;
      }
      return _docs;
    });
  }

  function loadImagesForSop(sopId) {
    if (!root.IEDB || !sopId) {
      _selectedImages = [];
      return Promise.resolve([]);
    }
    return root.IEDB.getAll('sop_blobs').then(function (all) {
      _selectedImages = (all || []).filter(function (b) { return b.sopId === sopId; });
      return _selectedImages;
    });
  }

  function getSelectedDoc() {
    for (var i = 0; i < _docs.length; i++) {
      if (_docs[i].id === _selectedId) return _docs[i];
    }
    return null;
  }

  function disposeUniver() {
    if (!_univerEngine) return;
    var eng = _univerEngine;
    _univerEngine = null;
    eng.disposed = true;
    try { if (eng.univer) eng.univer.dispose(); } catch (ignore) {}
    try { if (eng.iframe && eng.iframe.parentNode) eng.iframe.parentNode.removeChild(eng.iframe); } catch (ignore) {}
  }

  function captureLiveSnapshot() {
    if (_univerEngine && _univerEngine.ready && _univerEngine.workbook && typeof _univerEngine.workbook.save === 'function') {
      try {
        return _univerEngine.workbook.save();
      } catch (err) {
        console.warn('[SOP] 读取 Univer 快照失败:', err);
      }
    }
    var doc = getSelectedDoc();
    return doc ? doc.snapshot : null;
  }

  function mountUniverEditor(container, doc) {
    disposeUniver();
    if (!container || !doc || !doc.snapshot) return;
    var scriptUrl = new URL('vendor/univer-1.4.0.js?v=e226afc5378d', location.href).href;
    var styleUrl = new URL('vendor/univer-1.4.0.css?v=e69863d9b27f', location.href).href;

    var statusEl = document.getElementById('sopUniverStatus');
    if (statusEl) statusEl.textContent = '正在加载 Univer 表格内核…';

    var iframe = document.createElement('iframe');
    iframe.title = 'SOP 在线电子表格编辑器';
    iframe.style.cssText = 'display:block;width:100%;height:560px;border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;background:#fff;color-scheme:light;';
    var serial = ++_univerSerial;
    var eng = { iframe: iframe, serial: serial, ready: false, disposed: false, univer: null, univerAPI: null, workbook: null };
    _univerEngine = eng;
    container.innerHTML = '';
    container.appendChild(iframe);

    iframe.onload = function () {
      if (eng.disposed || _univerEngine !== eng) return;
      try {
        var win = iframe.contentWindow;
        var runtime = win && win.WorkbenchUniver;
        if (!runtime || typeof runtime.create !== 'function') {
          if (statusEl) statusEl.textContent = 'Univer 内核加载失败，请刷新重试';
          return;
        }
        var created = runtime.create('sopUniverRoot');
        eng.univer = created.univer;
        eng.univerAPI = created.univerAPI;
        var snapClone = getEngine().deepClone(doc.snapshot);
        eng.workbook = eng.univerAPI.createWorkbook(snapClone);
        eng.ready = true;
        if (statusEl) statusEl.textContent = 'Univer 已就绪 · 编辑后请点击「保存当前内容」';
      } catch (err) {
        if (statusEl) statusEl.textContent = '表格初始化异常：' + (err && err.message ? err.message : '未知错误');
      }
    };

    iframe.srcdoc =
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<link rel="stylesheet" href="' + esc(styleUrl) + '">' +
      '<style>html,body,#sopUniverRoot{width:100%;height:100%;margin:0;overflow:hidden;background:#fff}body{font-family:Microsoft YaHei,Arial,sans-serif}</style>' +
      '</head><body><div id="sopUniverRoot"></div>' +
      '<script src="' + esc(scriptUrl) + '"><\/script></body></html>';
  }

  function saveCurrentDoc(extraPatch) {
    var doc = getSelectedDoc();
    if (!doc) return Promise.resolve(null);
    var liveSnap = captureLiveSnapshot();
    if (liveSnap) doc.snapshot = liveSnap;
    if (extraPatch) {
      Object.keys(extraPatch).forEach(function (k) { doc[k] = extraPatch[k]; });
    }
    doc.updatedAt = nowIso();
    return root.IEDB.put('sop_documents', doc).then(function () {
      if (root.IEEventBus) root.IEEventBus.emit('sop:changed', { id: doc.id });
      return doc;
    });
  }

  function createNewSopDoc(formVals) {
    var eng = getEngine();
    var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [], stations: [] };
    var prod = (snap.products || []).find(function (p) { return p.id === formVals.productId; });
    var sta = (snap.stations || []).find(function (s) { return s.id === formVals.stationId; });
    var id = eng.uid('sop');
    var version = formVals.version || 'V1.0';
    var snapshot = eng.createBlankSopSnapshot({
      id: 'wb_' + id,
      title: formVals.title || '标准作业指导书',
      docCode: formVals.docCode || '',
      productPn: prod ? prod.pn : '',
      productName: prod ? prod.name : '',
      stationName: sta ? (sta.code + ' ' + sta.name) : (formVals.stationName || ''),
      version: version,
      author: formVals.author || ''
    });
    var now = nowIso();
    var doc = {
      id: id,
      docCode: formVals.docCode || '',
      title: formVals.title || '标准作业指导书',
      productId: prod ? prod.id : '',
      productPn: prod ? prod.pn : '',
      productName: prod ? prod.name : '',
      stationId: sta ? sta.id : '',
      stationName: sta ? (sta.code + ' ' + sta.name) : (formVals.stationName || ''),
      version: version,
      status: 'draft',
      author: formVals.author || '',
      snapshot: snapshot,
      versions: [
        {
          version: version,
          createdAt: now,
          author: formVals.author || '',
          note: '初始建档',
          snapshot: eng.deepClone(snapshot),
          images: []
        }
      ],
      createdAt: now,
      updatedAt: now
    };
    return root.IEDB.put('sop_documents', doc).then(function () {
      _selectedId = doc.id;
      _activeTab = 'editor';
      _diffResult = null;
      return loadDocs().then(function () { return loadImagesForSop(doc.id); });
    });
  }

  function importExcelAsSop(file, overwriteDoc) {
    var eng = getEngine();
    return ensureExcelJsLib().then(function (ExcelJS) {
      return file.arrayBuffer().then(function (buf) {
        return eng.importExcelBufferToSnapshot(buf, ExcelJS, root.WorkbookImport);
      });
    }).then(function (res) {
      var now = nowIso();
      var baseName = file.name.replace(/\.xlsx$/i, '');
      var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;

      if (overwriteDoc) {
        overwriteDoc.snapshot = res.snapshot;
        overwriteDoc.updatedAt = now;
        var delPromises = _selectedImages.map(function (im) {
          return root.IEDB.remove('sop_blobs', im.id);
        });
        return Promise.all(delPromises).then(function () {
          var putImgs = res.images.map(function (im) {
            im.sopId = overwriteDoc.id;
            return root.IEDB.put('sop_blobs', im);
          });
          return Promise.all(putImgs);
        }).then(function () {
          return root.IEDB.put('sop_documents', overwriteDoc);
        }).then(function () {
          return loadDocs().then(function () { return loadImagesForSop(overwriteDoc.id); });
        }).then(function () {
          notify('已导入 ' + file.name + '（' + res.snapshot.sheetOrder.length + ' 个工作表，' + res.images.length + ' 张图片）');
        });
      }

      var id = eng.uid('sop');
      var doc = {
        id: id,
        docCode: '',
        title: baseName,
        productId: activeProd ? activeProd.id : '',
        productPn: activeProd ? activeProd.pn : '',
        productName: activeProd ? activeProd.name : '',
        stationId: '',
        stationName: '',
        version: 'V1.0',
        status: 'draft',
        author: '',
        snapshot: res.snapshot,
        versions: [
          {
            version: 'V1.0',
            createdAt: now,
            author: '',
            note: '从 Excel 文件导入：' + file.name,
            snapshot: eng.deepClone(res.snapshot),
            images: res.images.map(stripImageDataUrl)
          }
        ],
        createdAt: now,
        updatedAt: now
      };
      var putBlobs = res.images.map(function (im) {
        im.sopId = id;
        return root.IEDB.put('sop_blobs', im);
      });
      return Promise.all(putBlobs).then(function () {
        return root.IEDB.put('sop_documents', doc);
      }).then(function () {
        _selectedId = id;
        _activeTab = 'editor';
        _diffResult = null;
        return loadDocs().then(function () { return loadImagesForSop(id); });
      }).then(function () {
        notify('已新建 SOP「' + baseName + '」（' + res.snapshot.sheetOrder.length + ' 个工作表，' + res.images.length + ' 张图片）');
      });
    });
  }

  function stripImageDataUrl(im) {
    return {
      id: im.id,
      sheetId: im.sheetId,
      sheetName: im.sheetName,
      stepNo: im.stepNo || '',
      caption: im.caption || '',
      cellRef: im.cellRef || '',
      row: im.row,
      column: im.column,
      w: im.w,
      h: im.h
    };
  }

  function createSopFromExternal(title, snapshot, images) {
    var eng = getEngine();
    var now = nowIso();
    var id = eng.uid('sop');
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var clonedSnap = eng.deepClone(snapshot);
    var clonedImgs = (images || []).map(function (im) {
      var copy = eng.deepClone(im);
      copy.id = eng.uid('img');
      copy.sopId = id;
      return copy;
    });
    var doc = {
      id: id,
      docCode: '',
      title: title || '导入 SOP 文档',
      productId: activeProd ? activeProd.id : '',
      productPn: activeProd ? activeProd.pn : '',
      productName: activeProd ? activeProd.name : '',
      stationId: '',
      stationName: '',
      version: 'V1.0',
      status: 'draft',
      author: '',
      snapshot: clonedSnap,
      versions: [
        {
          version: 'V1.0',
          createdAt: now,
          author: '',
          note: '从 Excel 处理中心转入',
          snapshot: eng.deepClone(clonedSnap),
          images: clonedImgs.map(stripImageDataUrl)
        }
      ],
      createdAt: now,
      updatedAt: now
    };
    return Promise.all(clonedImgs.map(function (im) {
      return root.IEDB.put('sop_blobs', im);
    })).then(function () {
      return root.IEDB.put('sop_documents', doc);
    }).then(function () {
      _selectedId = id;
      _activeTab = 'editor';
      return loadDocs().then(function () { return loadImagesForSop(id); });
    });
  }

  function exportCurrentSopExcel() {
    var doc = getSelectedDoc();
    if (!doc) return;
    var snap = captureLiveSnapshot() || doc.snapshot;
    ensureExcelJsLib().then(function (ExcelJS) {
      return getEngine().exportSnapshotToExcelBuffer(snap, _selectedImages, ExcelJS);
    }).then(function (buf) {
      var filename = (doc.docCode ? doc.docCode + '_' : '') + doc.title + '_' + doc.version + '.xlsx';
      downloadBlob(filename.replace(/[\\/:*?"<>|]/g, '_'), new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      notify('已导出 SOP Excel：' + filename);
    }).catch(function (err) {
      notify('Excel 导出失败：' + (err && err.message ? err.message : '未知错误'));
    });
  }

  function exportCurrentSopPdf() {
    var doc = getSelectedDoc();
    if (!doc) return;
    var snap = captureLiveSnapshot() || doc.snapshot;
    var order = (snap && snap.sheetOrder) || Object.keys((snap && snap.sheets) || {});
    var sheetsHtml = order.map(function (sid) {
      var sheet = snap.sheets && snap.sheets[sid];
      if (!sheet) return '';
      var cellData = sheet.cellData || {};
      var merges = sheet.mergeData || [];
      var maxR = 0, maxC = 0;
      Object.keys(cellData).forEach(function (rk) {
        var r = Number(rk);
        if (r > maxR) maxR = r;
        Object.keys(cellData[rk] || {}).forEach(function (ck) {
          var c = Number(ck);
          if (c > maxC) maxC = c;
        });
      });
      var skip = {};
      var spanMap = {};
      merges.forEach(function (m) {
        if (!m) return;
        spanMap[m.startRow + ':' + m.startColumn] = {
          rs: m.endRow - m.startRow + 1,
          cs: m.endColumn - m.startColumn + 1
        };
        for (var r = m.startRow; r <= m.endRow; r++) {
          for (var c = m.startColumn; c <= m.endColumn; c++) {
            if (r !== m.startRow || c !== m.startColumn) skip[r + ':' + c] = true;
          }
        }
      });

      var rowsHtml = '';
      for (var r = 0; r <= Math.min(maxR, 80); r++) {
        rowsHtml += '<tr>';
        for (var c = 0; c <= Math.min(maxC, 20); c++) {
          var key = r + ':' + c;
          if (skip[key]) continue;
          var cell = cellData[r] && cellData[r][c];
          var sp = spanMap[key];
          var attrs = '';
          if (sp) {
            if (sp.rs > 1) attrs += ' rowspan="' + sp.rs + '"';
            if (sp.cs > 1) attrs += ' colspan="' + sp.cs + '"';
          }
          var styleStr = '';
          if (cell && cell.s && typeof cell.s === 'object') {
            if (cell.s.bg && cell.s.bg.rgb) styleStr += 'background:' + cell.s.bg.rgb + ';';
            if (cell.s.cl && cell.s.cl.rgb) styleStr += 'color:' + cell.s.cl.rgb + ';';
            if (cell.s.bl === 1) styleStr += 'font-weight:700;';
            if (cell.s.ht === 2) styleStr += 'text-align:center;';
            else if (cell.s.ht === 3) styleStr += 'text-align:right;';
          }
          var text = cell ? (cell.v != null ? cell.v : (cell.f || '')) : '';
          rowsHtml += '<td' + attrs + (styleStr ? ' style="' + styleStr + '"' : '') + '>' + esc(text) + '</td>';
        }
        rowsHtml += '</tr>';
      }

      var sheetImgs = _selectedImages.filter(function (im) {
        return im.sheetId === sid || im.sheetName === sheet.name;
      });
      var imgHtml = sheetImgs.length
        ? '<div class="img-grid">' + sheetImgs.map(function (im) {
            return '<figure class="img-card"><img src="' + im.dataUrl + '" alt="' + esc(im.caption) + '"><figcaption>' +
              (im.stepNo ? '工步 ' + esc(im.stepNo) + ' · ' : '') + esc(im.caption || im.cellRef) + '（锚点 ' + esc(im.cellRef) + '）</figcaption></figure>';
          }).join('') + '</div>'
        : '';

      return '<section class="sheet-block"><h2>工作表：' + esc(sheet.name) + '</h2><table>' + rowsHtml + '</table>' + imgHtml + '</section>';
    }).join('');

    var html =
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>' + esc(doc.title + ' ' + doc.version) + '</title>' +
      '<style>@page{size:A4 landscape;margin:10mm}body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#0f172a;margin:0;padding:12px;font-size:11px}' +
      '.head{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:12px}' +
      '.head h1{margin:0;font-size:16px}.meta{color:#475569;font-size:11px}' +
      '.sheet-block{margin-bottom:18px;page-break-inside:avoid}h2{font-size:13px;margin:0 0 6px;color:#1e293b}' +
      'table{width:100%;border-collapse:collapse;table-layout:auto}td{border:1px solid #94a3b8;padding:4px 6px;vertical-align:middle;word-break:break-word}' +
      '.img-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}' +
      '.img-card{border:1px solid #cbd5e1;border-radius:6px;padding:6px;margin:0;text-align:center}' +
      '.img-card img{max-width:100%;max-height:160px;object-fit:contain;display:block;margin:0 auto 4px}' +
      '.img-card figcaption{font-size:10px;color:#334155}</style></head><body>' +
      '<div class="head"><h1>' + esc(doc.title) + '（' + esc(doc.version) + '）</h1>' +
      '<div class="meta">料号：' + esc(doc.productPn || '-') + ' ｜ 工位：' + esc(doc.stationName || '-') + ' ｜ 导出日期：' + new Date().toISOString().slice(0, 10) + '</div></div>' +
      sheetsHtml + '<script>window.onload=function(){window.print();};<\/script></body></html>';

    var win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      notify('浏览器拦截了打印弹窗，请允许本站弹窗后重试');
    }
  }

  function renderView() {
    var view = document.getElementById('view-sop-center');
    if (!view) return;
    loadDocs().then(function () {
      return loadImagesForSop(_selectedId);
    }).then(function () {
      renderShell(view);
    });
  }

  function renderShell(view) {
    var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
    var filtered = _docs.filter(function (d) {
      if (_filterScope === 'activeProduct' && activeProd && d.productId !== activeProd.id) return false;
      if (_searchText) {
        var q = _searchText.toLowerCase();
        var hay = [d.title, d.docCode, d.productPn, d.productName, d.stationName, d.version].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    var doc = getSelectedDoc();
    var listHtml = filtered.length
      ? filtered.map(function (d) {
          var isSel = d.id === _selectedId;
          return '<div class="ie-sop-item' + (isSel ? ' active' : '') + '" data-sop-id="' + esc(d.id) + '" style="padding:10px 12px;border:1px solid ' + (isSel ? '#2563eb' : 'var(--ie-border,#e2e8f0)') + ';border-radius:10px;margin-bottom:8px;cursor:pointer;background:' + (isSel ? 'rgba(37,99,235,0.06)' : '#fff') + ';">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
              '<strong style="font-size:13px;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(d.title) + '</strong>' +
              '<span class="ie-badge primary">' + esc(d.version || 'V1.0') + '</span>' +
            '</div>' +
            '<div style="font-size:11px;color:#64748b;margin-top:4px;">' +
              (d.productPn ? esc(d.productPn) + ' · ' : '') + esc(d.stationName || '未指定工位') +
            '</div>' +
            '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">更新：' + fmtDate(d.updatedAt) + '</div>' +
          '</div>';
        }).join('')
      : '<div style="padding:20px 10px;text-align:center;color:#64748b;font-size:13px;">暂无 SOP 文档，请点击上方「新建 SOP」或「导入 .xlsx」。</div>';

    view.innerHTML =
      '<div class="ie-panel" style="margin-bottom:14px;">' +
        '<div class="ie-panel-head">' +
          '<div>' +
            '<h2 class="ie-panel-title">SOP 管理中心</h2>' +
            '<p class="ie-panel-sub">多工作表标准作业指导书在线编辑（Univer 1.4.0）、工步图示关联、格式质检、版本对比与 Excel/PDF 导出。</p>' +
          '</div>' +
          '<div class="ie-toolbar-group">' +
            '<button type="button" class="btn primary sm" id="sopNewBtn">+ 新建 SOP</button>' +
            '<label class="btn sm" style="cursor:pointer;margin:0;">导入 .xlsx<input type="file" id="sopImportInput" accept=".xlsx" style="display:none"></label>' +
          '</div>' +
        '</div>' +
        '<div id="sopCreateBox" style="display:none;margin-top:12px;padding:12px;border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;background:#f8fafc;"></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:270px minmax(0,1fr);gap:14px;align-items:start;">' +
        '<div class="ie-panel" style="padding:12px;">' +
          '<div style="display:flex;gap:6px;margin-bottom:8px;">' +
            '<input type="text" id="sopSearchInput" value="' + esc(_searchText) + '" placeholder="搜索标题、料号、工位..." style="flex:1;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;">' +
          '</div>' +
          '<div style="display:flex;gap:6px;margin-bottom:10px;">' +
            '<button type="button" class="btn sm ' + (_filterScope === 'all' ? 'primary' : '') + '" data-sop-scope="all" style="flex:1;">全部 (' + _docs.length + ')</button>' +
            '<button type="button" class="btn sm ' + (_filterScope === 'activeProduct' ? 'primary' : '') + '" data-sop-scope="activeProduct" style="flex:1;">当前产品</button>' +
          '</div>' +
          '<div id="sopDocList" style="max-height:600px;overflow:auto;">' + listHtml + '</div>' +
        '</div>' +
        '<div class="ie-panel" id="sopWorkspace" style="min-height:640px;">' +
          (doc ? renderWorkspaceHtml(doc) : '<div style="padding:48px 20px;text-align:center;color:#64748b;">请在左侧选择一份 SOP 文档，或点击「新建 SOP」/「导入 .xlsx」开始工作。</div>') +
        '</div>' +
      '</div>';

    bindShellEvents(view, doc);
    if (doc && _activeTab === 'editor') {
      var mountEl = document.getElementById('sopUniverMount');
      if (mountEl) mountUniverEditor(mountEl, doc);
    } else {
      disposeUniver();
    }
  }

  function renderWorkspaceHtml(doc) {
    var sheetCount = (doc.snapshot && doc.snapshot.sheetOrder) ? doc.snapshot.sheetOrder.length : 0;
    var verCount = Array.isArray(doc.versions) ? doc.versions.length : 0;

    var tabs = [
      { id: 'editor', label: '在线编辑 (' + sheetCount + '表)' },
      { id: 'images', label: '图示与工步 (' + _selectedImages.length + '图)' },
      { id: 'audit', label: '格式质检' },
      { id: 'versions', label: '版本与差异 (' + verCount + ')' }
    ];

    var tabBar = '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--ie-border,#e2e8f0);padding-bottom:10px;margin-bottom:12px;">' +
      '<div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<h3 style="margin:0;font-size:16px;">' + esc(doc.title) + '</h3>' +
          '<span class="ie-badge primary">' + esc(doc.version) + '</span>' +
          (doc.docCode ? '<span class="ie-badge">' + esc(doc.docCode) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:12px;color:#64748b;margin-top:3px;">关联产品：' + esc(doc.productPn ? (doc.productPn + ' ' + doc.productName) : '未绑定') + ' ｜ 工位：' + esc(doc.stationName || '未指定') + '</div>' +
      '</div>' +
      '<div class="ie-toolbar-group">' +
        '<button type="button" class="btn primary sm" id="sopSaveBtn">保存当前内容</button>' +
        '<button type="button" class="btn sm" id="sopExportXlsxBtn">导出 .xlsx</button>' +
        '<button type="button" class="btn sm" id="sopExportPdfBtn">打印 / PDF</button>' +
        '<button type="button" class="btn sm danger" id="sopDeleteBtn">删除</button>' +
      '</div>' +
    '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">' +
      tabs.map(function (t) {
        return '<button type="button" class="btn sm ' + (_activeTab === t.id ? 'primary' : '') + '" data-sop-tab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('') +
    '</div>';

    if (_activeTab === 'editor') {
      return tabBar +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">' +
          '<span id="sopUniverStatus" style="font-size:12px;color:#475569;">正在准备 Univer 表格…</span>' +
          '<label class="btn sm" style="cursor:pointer;margin:0;">重新导入 .xlsx 覆盖此文档<input type="file" id="sopOverwriteInput" accept=".xlsx" style="display:none"></label>' +
        '</div>' +
        '<div id="sopUniverMount" style="width:100%;min-height:560px;"></div>';
    }

    if (_activeTab === 'images') {
      return tabBar + renderImagesTab(doc);
    }

    if (_activeTab === 'audit') {
      return tabBar + renderAuditTab(doc);
    }

    return tabBar + renderVersionsTab(doc);
  }

  function renderImagesTab(doc) {
    var eng = getEngine();
    var steps = eng.extractWorkSteps(doc.snapshot);
    var order = (doc.snapshot && doc.snapshot.sheetOrder) || [];
    var sheetOpts = order.map(function (sid) {
      var s = doc.snapshot.sheets[sid];
      return '<option value="' + esc(sid) + '">' + esc(s ? s.name : sid) + '</option>';
    }).join('');
    var stepOpts = '<option value="">-- 不绑定特定工步 --</option>' + steps.map(function (st) {
      return '<option value="' + esc(st.stepNo) + '">工步 ' + esc(st.stepNo) + '：' + esc(st.operation.slice(0, 24)) + '</option>';
    }).join('');

    var cards = _selectedImages.length
      ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin-top:12px;">' +
        _selectedImages.map(function (im) {
          return '<div style="border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;padding:10px;background:#fff;">' +
            '<div style="height:140px;display:flex;align-items:center;justify-content:center;background:#f8fafc;border-radius:6px;overflow:hidden;margin-bottom:8px;">' +
              '<img src="' + im.dataUrl + '" alt="' + esc(im.caption) + '" style="max-width:100%;max-height:100%;object-fit:contain;">' +
            '</div>' +
            '<div style="font-size:12px;display:grid;gap:6px;">' +
              '<div style="display:flex;justify-content:space-between;color:#475569;"><span>工作表：<strong>' + esc(im.sheetName || im.sheetId) + '</strong></span><span>尺寸：' + esc(im.w) + '×' + esc(im.h) + 'px</span></div>' +
              '<label style="display:flex;align-items:center;gap:6px;"><span>说明</span><input type="text" class="sop-img-caption" data-img-id="' + esc(im.id) + '" value="' + esc(im.caption || '') + '" style="flex:1;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;"></label>' +
              '<div style="display:flex;gap:6px;">' +
                '<label style="flex:1;display:flex;align-items:center;gap:4px;"><span>工步</span><input type="text" class="sop-img-step" data-img-id="' + esc(im.id) + '" value="' + esc(im.stepNo || '') + '" placeholder="如 1" style="width:100%;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;"></label>' +
                '<label style="flex:1;display:flex;align-items:center;gap:4px;"><span>锚点</span><input type="text" class="sop-img-ref" data-img-id="' + esc(im.id) + '" value="' + esc(im.cellRef || eng.formatCellRef(im.row, im.column)) + '" placeholder="如 F5" style="width:100%;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;"></label>' +
              '</div>' +
              '<div style="display:flex;gap:6px;justify-content:flex-end;margin-top:4px;">' +
                '<button type="button" class="btn sm primary" data-img-save="' + esc(im.id) + '">保存绑定</button>' +
                '<button type="button" class="btn sm danger" data-img-del="' + esc(im.id) + '">删除</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>'
      : '<div style="padding:28px;text-align:center;color:#64748b;font-size:13px;">当前 SOP 尚未关联作业图片。可在上方上传现场照片或示意图并绑定至指定工步与单元格锚点，导出 .xlsx 与 PDF 时将自动写入。</div>';

    return '<div style="padding:12px;border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;background:#f8fafc;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">上传并绑定新图示（已识别工步：' + steps.length + ' 条）</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;align-items:end;">' +
        '<label style="font-size:12px;">目标工作表<select id="sopImgSheet" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' + sheetOpts + '</select></label>' +
        '<label style="font-size:12px;">关联工步<select id="sopImgStepSelect" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' + stepOpts + '</select></label>' +
        '<label style="font-size:12px;">单元格锚点<input type="text" id="sopImgCellRef" value="F5" placeholder="如 F5" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label style="font-size:12px;">图示说明<input type="text" id="sopImgCaption" placeholder="如 端子插接到位示意" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label class="btn primary sm" style="cursor:pointer;text-align:center;margin:0;">选择图片上传<input type="file" id="sopImgUploadInput" accept="image/png,image/jpeg,image/gif" style="display:none"></label>' +
      '</div>' +
    '</div>' + cards;
  }

  function renderAuditTab(doc) {
    var audit = getEngine().auditWorkbookSnapshot(doc.snapshot, _selectedImages);
    var catLabel = { row_col: '行高/列宽', merge: '合并单元格', image: '图片位置' };
    var scoreColor = audit.score >= 90 ? '#16a34a' : (audit.score >= 70 ? '#d97706' : '#dc2626');

    var rows = audit.issues.length
      ? audit.issues.map(function (it) {
          var badge = it.severity === 'error'
            ? '<span class="ie-badge" style="background:#fee2e2;color:#b91c1c;">严重</span>'
            : '<span class="ie-badge" style="background:#fef3c7;color:#92400e;">警告</span>';
          return '<tr>' +
            '<td>' + badge + '</td>' +
            '<td>' + esc(catLabel[it.category] || it.category) + '</td>' +
            '<td>' + esc(it.sheetName) + '</td>' +
            '<td><code>' + esc(it.location) + '</code></td>' +
            '<td>' + esc(it.message) + '</td>' +
            '<td style="color:#475569;">' + esc(it.suggestion) + '</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="6" style="text-align:center;padding:24px;color:#16a34a;font-weight:600;">恭喜！未检出行高列宽、合并单元格或图片锚点异常，可直接发布或导出。</td></tr>';

    return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px;">' +
      '<div class="ie-kpi-card"><div class="ie-kpi-label">格式健康度评分</div><div class="ie-kpi-value" style="color:' + scoreColor + ';">' + audit.score + '<small style="font-size:13px;"> / 100</small></div></div>' +
      '<div class="ie-kpi-card"><div class="ie-kpi-label">严重异常 / 警告</div><div class="ie-kpi-value">' + audit.summary.errors + ' / ' + audit.summary.warnings + '</div></div>' +
      '<div class="ie-kpi-card"><div class="ie-kpi-label">行高列宽异常</div><div class="ie-kpi-value">' + audit.summary.byCategory.row_col + '</div></div>' +
      '<div class="ie-kpi-card"><div class="ie-kpi-label">合并 / 图片异常</div><div class="ie-kpi-value">' + audit.summary.byCategory.merge + ' / ' + audit.summary.byCategory.image + '</div></div>' +
    '</div>' +
    '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>级别</th><th>分类</th><th>工作表</th><th>位置</th><th>问题描述</th><th>改善建议</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderVersionsTab(doc) {
    var versions = Array.isArray(doc.versions) ? doc.versions : [];
    var nextVer = getEngine().bumpVersion(doc.version);
    if (!_diffFrom && versions.length) _diffFrom = versions[versions.length - 1].version;

    var fromOpts = versions.map(function (v) {
      return '<option value="' + esc(v.version) + '"' + (_diffFrom === v.version ? ' selected' : '') + '>' + esc(v.version + ' (' + fmtDate(v.createdAt) + ')') + '</option>';
    }).join('');
    var toOpts = '<option value="__current__"' + (_diffTo === '__current__' ? ' selected' : '') + '>当前工作草稿 (' + esc(doc.version) + ')</option>' +
      versions.map(function (v) {
        return '<option value="' + esc(v.version) + '"' + (_diffTo === v.version ? ' selected' : '') + '>' + esc(v.version + ' (' + fmtDate(v.createdAt) + ')') + '</option>';
      }).join('');

    var verRows = versions.slice().reverse().map(function (v) {
      return '<tr>' +
        '<td><strong>' + esc(v.version) + '</strong></td>' +
        '<td>' + fmtDate(v.createdAt) + '</td>' +
        '<td>' + esc(v.author || '-') + '</td>' +
        '<td>' + esc(v.note || '-') + '</td>' +
        '<td><button type="button" class="btn sm" data-ver-restore="' + esc(v.version) + '">恢复此版本到草稿</button></td>' +
      '</tr>';
    }).join('');

    var diffHtml = '';
    if (_diffResult) {
      var d = _diffResult;
      diffHtml = '<div style="margin-top:14px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;">' +
        '<div style="font-weight:600;margin-bottom:8px;">对比结果：' + esc(d.fromVersion) + ' → ' + esc(d.toVersion) +
        '（共 ' + d.summary.totalChanges + ' 处变更：单元格 ' + d.summary.cellChanges + '，合并 ' + d.summary.mergeChanges + '，图片 ' + d.summary.imageChanges + '，工步 ' + d.summary.stepChanges + '）</div>' +
        (d.sheetsAdded.length ? '<div style="font-size:12px;color:#15803d;margin-bottom:4px;">新增工作表：' + d.sheetsAdded.map(esc).join('、') + '</div>' : '') +
        (d.sheetsRemoved.length ? '<div style="font-size:12px;color:#b91c1c;margin-bottom:4px;">删除工作表：' + d.sheetsRemoved.map(esc).join('、') + '</div>' : '') +
        (d.cellChanges.length
          ? '<div style="overflow:auto;max-height:260px;margin-top:6px;"><table class="ie-table"><thead><tr><th>工作表</th><th>单元格</th><th>类型</th><th>旧值 / 公式</th><th>新值 / 公式</th></tr></thead><tbody>' +
            d.cellChanges.slice(0, 120).map(function (c) {
              return '<tr><td>' + esc(c.sheetName) + '</td><td><code>' + esc(c.cellRef) + '</code></td><td>' + esc(c.type) + '</td>' +
                '<td style="color:#b91c1c;">' + esc(c.oldVal || c.oldFormula || '—') + '</td>' +
                '<td style="color:#15803d;">' + esc(c.newVal || c.newFormula || '—') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div style="font-size:12px;color:#64748b;">两个版本之间无单元格内容变更。</div>') +
        (d.imageChanges.length
          ? '<div style="margin-top:8px;font-size:12px;"><strong>图片变更：</strong>' + d.imageChanges.map(function (im) {
              return '[' + esc(im.type) + '] ' + esc(im.sheetName) + ' ' + esc(im.cellRef) + ' ' + esc(im.caption);
            }).join('；') + '</div>'
          : '') +
      '</div>';
    }

    return '<div style="padding:12px;border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;background:#f8fafc;margin-bottom:14px;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">发布新版本快照</div>' +
      '<div style="display:grid;grid-template-columns:120px 140px 1fr auto;gap:8px;align-items:end;">' +
        '<label style="font-size:12px;">新版本号<input type="text" id="sopNewVerInput" value="' + esc(nextVer) + '" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label style="font-size:12px;">修订人<input type="text" id="sopNewVerAuthor" value="' + esc(doc.author || '') + '" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<label style="font-size:12px;">修订说明<input type="text" id="sopNewVerNote" placeholder="说明本次修订的工步、工时或防错要点" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
        '<button type="button" class="btn primary sm" id="sopPublishVerBtn">发布新版本</button>' +
      '</div>' +
    '</div>' +
    '<div style="padding:12px;border:1px solid var(--ie-border,#e2e8f0);border-radius:10px;background:#fff;margin-bottom:14px;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:8px;">版本差异对比</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
        '<select id="sopDiffFrom" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">' + fromOpts + '</select>' +
        '<span style="color:#64748b;">对比</span>' +
        '<select id="sopDiffTo" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">' + toOpts + '</select>' +
        '<button type="button" class="btn primary sm" id="sopRunDiffBtn">执行差异对比</button>' +
      '</div>' + diffHtml +
    '</div>' +
    '<div style="overflow:auto;"><table class="ie-table"><thead><tr><th>版本</th><th>发布时间</th><th>修订人</th><th>修订说明</th><th>操作</th></tr></thead><tbody>' + verRows + '</tbody></table></div>';
  }

  function bindShellEvents(view, doc) {
    var searchEl = view.querySelector('#sopSearchInput');
    if (searchEl) {
      searchEl.oninput = function () {
        _searchText = searchEl.value;
        renderShell(view);
      };
    }

    view.querySelectorAll('[data-sop-scope]').forEach(function (btn) {
      btn.onclick = function () {
        _filterScope = btn.getAttribute('data-sop-scope');
        renderShell(view);
      };
    });

    view.querySelectorAll('[data-sop-id]').forEach(function (el) {
      el.onclick = function () {
        var nextId = el.getAttribute('data-sop-id');
        if (nextId === _selectedId) return;
        saveCurrentDoc().then(function () {
          _selectedId = nextId;
          _diffResult = null;
          _diffFrom = '';
          _diffTo = '__current__';
          return loadImagesForSop(nextId);
        }).then(function () {
          renderShell(view);
        });
      };
    });

    var newBtn = view.querySelector('#sopNewBtn');
    var createBox = view.querySelector('#sopCreateBox');
    if (newBtn && createBox) {
      newBtn.onclick = function () {
        if (createBox.style.display === 'block') {
          createBox.style.display = 'none';
          return;
        }
        var snap = root.IEMasterData ? root.IEMasterData.getSnapshot() : { products: [], stations: [] };
        var activeProd = root.IEMasterData ? root.IEMasterData.getActiveProduct() : null;
        var prodOpts = '<option value="">-- 不绑定产品 --</option>' + (snap.products || []).map(function (p) {
          return '<option value="' + esc(p.id) + '"' + (activeProd && activeProd.id === p.id ? ' selected' : '') + '>' + esc(p.pn + ' · ' + p.name) + '</option>';
        }).join('');
        var staOpts = '<option value="">-- 不绑定工位 --</option>' + (snap.stations || []).map(function (s) {
          return '<option value="' + esc(s.id) + '">' + esc((s.code || '') + ' ' + s.name) + '</option>';
        }).join('');

        createBox.style.display = 'block';
        createBox.innerHTML =
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;">' +
            '<label style="font-size:12px;">SOP 标题*<input type="text" id="newSopTitle" placeholder="如 装配工位标准作业指导书" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
            '<label style="font-size:12px;">文件编号<input type="text" id="newSopCode" placeholder="如 SOP-ASM-001" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
            '<label style="font-size:12px;">关联产品<select id="newSopProd" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' + prodOpts + '</select></label>' +
            '<label style="font-size:12px;">关联工位<select id="newSopStation" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;">' + staOpts + '</select></label>' +
            '<label style="font-size:12px;">编制人<input type="text" id="newSopAuthor" placeholder="IE 工程师姓名" style="width:100%;margin-top:4px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></label>' +
          '</div>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;">' +
            '<button type="button" class="btn sm" id="newSopCancel">取消</button>' +
            '<button type="button" class="btn primary sm" id="newSopConfirm">创建并打开编辑器</button>' +
          '</div>';

        createBox.querySelector('#newSopCancel').onclick = function () { createBox.style.display = 'none'; };
        createBox.querySelector('#newSopConfirm').onclick = function () {
          var title = (createBox.querySelector('#newSopTitle').value || '').trim();
          if (!title) { notify('请输入 SOP 标题'); return; }
          createNewSopDoc({
            title: title,
            docCode: createBox.querySelector('#newSopCode').value.trim(),
            productId: createBox.querySelector('#newSopProd').value,
            stationId: createBox.querySelector('#newSopStation').value,
            author: createBox.querySelector('#newSopAuthor').value.trim()
          }).then(function () {
            notify('已新建 SOP 文档：' + title);
            renderShell(view);
          });
        };
      };
    }

    var importInput = view.querySelector('#sopImportInput');
    if (importInput) {
      importInput.onchange = function () {
        var f = importInput.files && importInput.files[0];
        if (!f) return;
        importExcelAsSop(f, null).then(function () {
          renderShell(view);
        }).catch(function (err) {
          notify('导入失败：' + (err && err.message ? err.message : '请确认文件为有效 .xlsx'));
        });
      };
    }

    if (!doc) return;

    view.querySelectorAll('[data-sop-tab]').forEach(function (btn) {
      btn.onclick = function () {
        var target = btn.getAttribute('data-sop-tab');
        if (target === _activeTab) return;
        saveCurrentDoc().then(function () {
          _activeTab = target;
          renderShell(view);
        });
      };
    });

    var saveBtn = view.querySelector('#sopSaveBtn');
    if (saveBtn) {
      saveBtn.onclick = function () {
        saveCurrentDoc().then(function () {
          notify('SOP 已保存至本地数据库');
        });
      };
    }

    var expXlsxBtn = view.querySelector('#sopExportXlsxBtn');
    if (expXlsxBtn) expXlsxBtn.onclick = exportCurrentSopExcel;

    var expPdfBtn = view.querySelector('#sopExportPdfBtn');
    if (expPdfBtn) expPdfBtn.onclick = exportCurrentSopPdf;

    var delBtn = view.querySelector('#sopDeleteBtn');
    if (delBtn) {
      delBtn.onclick = function () {
        if (!confirm('确认删除 SOP「' + doc.title + '」及其所有关联图示？此操作不可撤销。')) return;
        disposeUniver();
        var delBlobs = _selectedImages.map(function (im) { return root.IEDB.remove('sop_blobs', im.id); });
        Promise.all(delBlobs).then(function () {
          return root.IEDB.remove('sop_documents', doc.id);
        }).then(function () {
          _selectedId = '';
          _selectedImages = [];
          notify('已删除 SOP：' + doc.title);
          return loadDocs().then(function () { return loadImagesForSop(_selectedId); });
        }).then(function () {
          renderShell(view);
        });
      };
    }

    var overwriteInput = view.querySelector('#sopOverwriteInput');
    if (overwriteInput) {
      overwriteInput.onchange = function () {
        var f = overwriteInput.files && overwriteInput.files[0];
        if (!f) return;
        importExcelAsSop(f, doc).then(function () {
          renderShell(view);
        }).catch(function (err) {
          notify('覆盖导入失败：' + (err && err.message ? err.message : '未知错误'));
        });
      };
    }

    // 图示上传与编辑
    var imgUpload = view.querySelector('#sopImgUploadInput');
    if (imgUpload) {
      imgUpload.onchange = function () {
        var f = imgUpload.files && imgUpload.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          var dataUrl = String(reader.result || '');
          var sheetId = view.querySelector('#sopImgSheet').value;
          var sheetObj = doc.snapshot && doc.snapshot.sheets && doc.snapshot.sheets[sheetId];
          var stepNo = view.querySelector('#sopImgStepSelect').value;
          var cellRef = (view.querySelector('#sopImgCellRef').value || 'F5').trim().toUpperCase();
          var parsed = getEngine().parseCellRef(cellRef) || { row: 4, col: 5 };
          var caption = (view.querySelector('#sopImgCaption').value || f.name.replace(/\.[^.]+$/, '')).trim();
          var imgObj = {
            id: getEngine().uid('img'),
            sopId: doc.id,
            sheetId: sheetId,
            sheetName: sheetObj ? sheetObj.name : sheetId,
            stepNo: stepNo,
            caption: caption,
            cellRef: getEngine().formatCellRef(parsed.row, parsed.col),
            row: parsed.row,
            column: parsed.col,
            dx: 0,
            dy: 0,
            w: 200,
            h: 140,
            mime: f.type || 'image/png',
            dataUrl: dataUrl
          };
          root.IEDB.put('sop_blobs', imgObj).then(function () {
            return loadImagesForSop(doc.id);
          }).then(function () {
            notify('已上传并绑定图示：' + caption);
            renderShell(view);
          });
        };
        reader.readAsDataURL(f);
      };
    }

    view.querySelectorAll('[data-img-save]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-img-save');
        var im = _selectedImages.find(function (x) { return x.id === id; });
        if (!im) return;
        var capEl = view.querySelector('.sop-img-caption[data-img-id="' + id + '"]');
        var stepEl = view.querySelector('.sop-img-step[data-img-id="' + id + '"]');
        var refEl = view.querySelector('.sop-img-ref[data-img-id="' + id + '"]');
        var parsed = getEngine().parseCellRef(refEl ? refEl.value : im.cellRef);
        if (!parsed) { notify('单元格锚点格式无效（例如 F5）'); return; }
        im.caption = capEl ? capEl.value.trim() : im.caption;
        im.stepNo = stepEl ? stepEl.value.trim() : im.stepNo;
        im.row = parsed.row;
        im.column = parsed.col;
        im.cellRef = getEngine().formatCellRef(parsed.row, parsed.col);
        root.IEDB.put('sop_blobs', im).then(function () {
          notify('图示绑定已更新');
          renderShell(view);
        });
      };
    });

    view.querySelectorAll('[data-img-del]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-img-del');
        root.IEDB.remove('sop_blobs', id).then(function () {
          return loadImagesForSop(doc.id);
        }).then(function () {
          notify('已删除图示');
          renderShell(view);
        });
      };
    });

    // 版本发布与差异对比
    var pubBtn = view.querySelector('#sopPublishVerBtn');
    if (pubBtn) {
      pubBtn.onclick = function () {
        var newVer = (view.querySelector('#sopNewVerInput').value || '').trim();
        var author = (view.querySelector('#sopNewVerAuthor').value || '').trim();
        var note = (view.querySelector('#sopNewVerNote').value || '').trim();
        if (!newVer) { notify('请输入新版本号'); return; }
        var snap = getEngine().deepClone(doc.snapshot);
        doc.version = newVer;
        doc.author = author || doc.author;
        doc.versions = Array.isArray(doc.versions) ? doc.versions : [];
        doc.versions.push({
          version: newVer,
          createdAt: nowIso(),
          author: author,
          note: note || '版本发布',
          snapshot: snap,
          images: _selectedImages.map(stripImageDataUrl)
        });
        doc.updatedAt = nowIso();
        root.IEDB.put('sop_documents', doc).then(function () {
          notify('已发布 SOP 新版本：' + newVer);
          renderShell(view);
        });
      };
    }

    var diffBtn = view.querySelector('#sopRunDiffBtn');
    if (diffBtn) {
      diffBtn.onclick = function () {
        _diffFrom = view.querySelector('#sopDiffFrom').value;
        _diffTo = view.querySelector('#sopDiffTo').value;
        var versions = doc.versions || [];
        var oldV = versions.find(function (v) { return v.version === _diffFrom; });
        var newV = _diffTo === '__current__'
          ? { version: '当前草稿 (' + doc.version + ')', snapshot: doc.snapshot, images: _selectedImages.map(stripImageDataUrl) }
          : versions.find(function (v) { return v.version === _diffTo; });
        if (!oldV || !newV) { notify('请选择有效的对比版本'); return; }
        _diffResult = getEngine().diffSopVersions(oldV, newV);
        renderShell(view);
      };
    }

    view.querySelectorAll('[data-ver-restore]').forEach(function (btn) {
      btn.onclick = function () {
        var vName = btn.getAttribute('data-ver-restore');
        var target = (doc.versions || []).find(function (v) { return v.version === vName; });
        if (!target) return;
        if (!confirm('确认将草稿回退至历史版本 ' + vName + ' 的表格快照？')) return;
        doc.snapshot = getEngine().deepClone(target.snapshot);
        doc.updatedAt = nowIso();
        root.IEDB.put('sop_documents', doc).then(function () {
          notify('已恢复至 ' + vName + ' 快照');
          _activeTab = 'editor';
          renderShell(view);
        });
      };
    });
  }

  function install() {
    if (root.renderers) {
      root.renderers['sop-center'] = renderView;
    }
    if (root.IEEventBus) {
      root.IEEventBus.on('context:productChanged', function () {
        if ((location.hash || '').slice(1) === 'sop-center') renderView();
      });
    }
    window.addEventListener('hashchange', function () {
      if ((location.hash || '').slice(1) !== 'sop-center') disposeUniver();
    });
  }

  root.IESopCenterModule = {
    install: install,
    render: renderView,
    createSopFromExternal: createSopFromExternal
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
