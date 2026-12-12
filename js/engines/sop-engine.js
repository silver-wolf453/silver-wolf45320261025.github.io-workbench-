/* IE Engineer Workbench - Phase 5 SOP 与 Excel 引擎 (UMD)
 * 功能：多工作表 .xlsx 完整导入/导出（保留公式、样式、边框、合并单元格、行高列宽、图片）、
 * 自动化格式质检（行高列宽、合并单元格、图片锚点重叠）、工步提取、版本差异对比与 CSV 导出。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SOPEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var BORDER_NAMES = [
    'none', 'thin', 'hair', 'dotted', 'dashed', 'dashDot', 'dashDotDot',
    'double', 'medium', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot',
    'slantDashDot', 'thick'
  ];

  function uid(prefix) {
    return (prefix || 'sop') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function colIndexToLetter(col) {
    var n = Math.max(0, Number(col) || 0) + 1;
    var s = '';
    while (n > 0) {
      var r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function letterToColIndex(letters) {
    var s = String(letters || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (!s) return -1;
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      n = n * 26 + (s.charCodeAt(i) - 64);
    }
    return n - 1;
  }

  function formatCellRef(row, col) {
    return colIndexToLetter(col) + (Math.max(0, Number(row) || 0) + 1);
  }

  function parseCellRef(ref) {
    var m = /^\s*([A-Za-z]{1,3})(\d{1,5})\s*$/.exec(String(ref || ''));
    if (!m) return null;
    var col = letterToColIndex(m[1]);
    var row = parseInt(m[2], 10) - 1;
    if (col < 0 || row < 0) return null;
    return { row: row, col: col };
  }

  function formatRangeRef(r) {
    return formatCellRef(r.startRow, r.startColumn) + ':' + formatCellRef(r.endRow, r.endColumn);
  }

  function bumpVersion(ver) {
    var m = /^V?(\d+)\.(\d+)$/i.exec(String(ver || '').trim());
    if (!m) return 'V1.1';
    var major = parseInt(m[1], 10);
    var minor = parseInt(m[2], 10) + 1;
    return 'V' + major + '.' + minor;
  }

  function deepClone(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }

  function colPx(sheet, c) {
    var info = sheet && sheet.columnData && sheet.columnData[c];
    if (info && typeof info.w === 'number' && info.w > 0) return info.w;
    return (sheet && sheet.defaultColumnWidth) || 84;
  }

  function rowPx(sheet, r) {
    var info = sheet && sheet.rowData && sheet.rowData[r];
    if (info && typeof info.h === 'number' && info.h > 0) return info.h;
    return (sheet && sheet.defaultRowHeight) || 24;
  }

  function colOffsetPx(sheet, col) {
    var x = 0;
    for (var c = 0; c < col; c++) x += colPx(sheet, c);
    return x;
  }

  function rowOffsetPx(sheet, row) {
    var y = 0;
    for (var r = 0; r < row; r++) y += rowPx(sheet, r);
    return y;
  }

  function thinBorder(color) {
    var side = { s: 1, cl: { rgb: color || '#CBD5E1' } };
    return { t: side, b: side, l: side, r: side };
  }

  /* ---------- 1. 创建标准工业 SOP 空白模板快照 ---------- */
  function createBlankSopSnapshot(meta) {
    meta = meta || {};
    var docId = meta.id || uid('wb_sop');
    var title = meta.title || '标准作业指导书 (SOP)';
    var pn = meta.productPn || '';
    var productName = meta.productName || '';
    var stationName = meta.stationName || '';
    var version = meta.version || 'V1.0';
    var today = new Date().toISOString().slice(0, 10);

    var headerStyle = { bl: 1, fs: 14, ht: 2, vt: 2, bg: { rgb: '#1E293B' }, cl: { rgb: '#FFFFFF' }, bd: thinBorder('#334155') };
    var labelStyle = { bl: 1, fs: 10, ht: 2, vt: 2, bg: { rgb: '#F1F5F9' }, cl: { rgb: '#0F172A' }, bd: thinBorder('#CBD5E1') };
    var valStyle = { fs: 10, ht: 1, vt: 2, tb: 3, bd: thinBorder('#CBD5E1') };
    var thStyle = { bl: 1, fs: 10, ht: 2, vt: 2, bg: { rgb: '#E2E8F0' }, cl: { rgb: '#0F172A' }, bd: thinBorder('#94A3B8') };
    var cellStyle = { fs: 10, ht: 1, vt: 2, tb: 3, bd: thinBorder('#CBD5E1') };
    var centerCell = { fs: 10, ht: 2, vt: 2, tb: 3, bd: thinBorder('#CBD5E1') };

    var sopCellData = {
      0: { 0: { v: title, s: headerStyle } },
      1: {
        0: { v: '产品料号', s: labelStyle },
        1: { v: pn, s: valStyle },
        2: { v: '产品名称', s: labelStyle },
        3: { v: productName, s: valStyle },
        4: { v: '适用工位', s: labelStyle },
        5: { v: stationName, s: valStyle }
      },
      2: {
        0: { v: '文件编号', s: labelStyle },
        1: { v: meta.docCode || '', s: valStyle },
        2: { v: '当前版本', s: labelStyle },
        3: { v: version, s: valStyle },
        4: { v: '生效日期', s: labelStyle },
        5: { v: today, s: valStyle }
      },
      3: {
        0: { v: '工步序号', s: thStyle },
        1: { v: '作业内容与操作步骤', s: thStyle },
        2: { v: '质量要点与防错提示', s: thStyle },
        3: { v: '工具/治具/物料', s: thStyle },
        4: { v: '标准工时(s)', s: thStyle },
        5: { v: '图示/备注区', s: thStyle }
      }
    };

    var sopRowData = { 0: { h: 38 }, 1: { h: 26 }, 2: { h: 26 }, 3: { h: 28 } };
    for (var r = 4; r <= 13; r++) {
      sopRowData[r] = { h: 42 };
      sopCellData[r] = {
        0: { v: r - 3, s: centerCell },
        1: { v: '', s: cellStyle },
        2: { v: '', s: cellStyle },
        3: { v: '', s: cellStyle },
        4: { v: '', s: centerCell },
        5: { v: '', s: cellStyle }
      };
    }
    sopRowData[14] = { h: 28 };
    sopCellData[14] = {
      0: { v: '合计', s: labelStyle },
      1: { v: '', s: labelStyle },
      2: { v: '', s: labelStyle },
      3: { v: '总标准工时(s)', s: labelStyle },
      4: { f: '=SUM(E5:E14)', v: 0, s: labelStyle },
      5: { v: '', s: labelStyle }
    };

    var revCellData = {
      0: {
        0: { v: '版本号', s: thStyle },
        1: { v: '修订日期', s: thStyle },
        2: { v: '修订内容说明', s: thStyle },
        3: { v: '编制/修订人', s: thStyle },
        4: { v: '审核状态', s: thStyle }
      },
      1: {
        0: { v: version, s: centerCell },
        1: { v: today, s: centerCell },
        2: { v: '初始建档', s: cellStyle },
        3: { v: meta.author || '', s: centerCell },
        4: { v: '草稿', s: centerCell }
      }
    };

    return {
      id: docId,
      name: title,
      appVersion: '0.1.0',
      locale: 'zhCN',
      styles: {},
      sheetOrder: ['sheet_sop_main', 'sheet_sop_rev'],
      sheets: {
        sheet_sop_main: {
          id: 'sheet_sop_main',
          name: '标准作业指导书',
          rowCount: 30,
          columnCount: 10,
          defaultRowHeight: 26,
          defaultColumnWidth: 100,
          rowData: sopRowData,
          columnData: {
            0: { w: 72 },
            1: { w: 240 },
            2: { w: 220 },
            3: { w: 150 },
            4: { w: 96 },
            5: { w: 190 }
          },
          mergeData: [
            { startRow: 0, endRow: 0, startColumn: 0, endColumn: 5 }
          ],
          cellData: sopCellData
        },
        sheet_sop_rev: {
          id: 'sheet_sop_rev',
          name: '修订记录',
          rowCount: 20,
          columnCount: 8,
          defaultRowHeight: 26,
          defaultColumnWidth: 110,
          rowData: { 0: { h: 28 }, 1: { h: 26 } },
          columnData: {
            0: { w: 90 },
            1: { w: 120 },
            2: { w: 320 },
            3: { w: 120 },
            4: { w: 100 }
          },
          mergeData: [],
          cellData: revCellData
        }
      }
    };
  }

  /* ---------- 2. ExcelJS <-> Univer Snapshot 双向转换 ---------- */
  function readCellScalar(rawVal) {
    if (rawVal == null) return { v: null, f: null };
    if (typeof rawVal === 'object') {
      if (rawVal.formula != null) {
        var res = rawVal.result;
        if (res && typeof res === 'object' && res.error) res = res.error;
        return { v: res != null ? res : null, f: '=' + String(rawVal.formula).replace(/^=/, '') };
      }
      if (rawVal.sharedFormula != null) {
        return { v: rawVal.result != null ? rawVal.result : null, f: null };
      }
      if (Array.isArray(rawVal.richText)) {
        return { v: rawVal.richText.map(function (t) { return t.text || ''; }).join(''), f: null };
      }
      if (rawVal.text != null) return { v: String(rawVal.text), f: null };
      if (rawVal instanceof Date) return { v: rawVal.toISOString().slice(0, 10), f: null };
      if (rawVal.error != null) return { v: String(rawVal.error), f: null };
      return { v: String(rawVal), f: null };
    }
    return { v: rawVal, f: null };
  }

  function convertExcelStyleToUniver(cell, wbImport) {
    var s = {};
    var font = cell.font;
    if (font) {
      if (font.name) s.ff = font.name;
      if (font.size) s.fs = font.size;
      if (font.bold) s.bl = 1;
      if (font.italic) s.it = 1;
      if (font.underline) s.ul = { s: 1 };
      if (font.strike) s.st = { s: 1 };
      var fc = wbImport ? wbImport.excelColor(font.color) : null;
      if (fc) s.cl = fc;
    }
    var fill = cell.fill;
    if (fill && fill.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
      var bg = wbImport ? wbImport.excelColor(fill.fgColor) : null;
      if (bg) s.bg = bg;
    }
    var align = cell.alignment;
    if (align) {
      if (align.horizontal === 'left') s.ht = 1;
      else if (align.horizontal === 'center') s.ht = 2;
      else if (align.horizontal === 'right') s.ht = 3;
      if (align.vertical === 'top') s.vt = 1;
      else if (align.vertical === 'middle') s.vt = 2;
      else if (align.vertical === 'bottom') s.vt = 3;
      if (align.wrapText) s.tb = 3;
    }
    var border = cell.border;
    if (border && wbImport) {
      var bd = {};
      var t = wbImport.borderSide(border.top);
      var b = wbImport.borderSide(border.bottom);
      var l = wbImport.borderSide(border.left);
      var r = wbImport.borderSide(border.right);
      if (t) bd.t = t;
      if (b) bd.b = b;
      if (l) bd.l = l;
      if (r) bd.r = r;
      if (Object.keys(bd).length) s.bd = bd;
    }
    return Object.keys(s).length ? s : null;
  }

  function parseMergeRange(rangeStr) {
    var parts = String(rangeStr || '').split(':');
    if (parts.length !== 2) return null;
    var a = parseCellRef(parts[0]);
    var b = parseCellRef(parts[1]);
    if (!a || !b) return null;
    return {
      startRow: Math.min(a.row, b.row),
      endRow: Math.max(a.row, b.row),
      startColumn: Math.min(a.col, b.col),
      endColumn: Math.max(a.col, b.col)
    };
  }

  function importExcelBufferToSnapshot(arrayBuffer, ExcelJS, WorkbookImport) {
    if (!ExcelJS || !ExcelJS.Workbook) {
      return Promise.reject(new Error('ExcelJS 组件未加载'));
    }
    var wb = new ExcelJS.Workbook();
    return wb.xlsx.load(arrayBuffer).then(function () {
      var sheetOrder = [];
      var sheets = {};
      var allImages = [];

      wb.worksheets.forEach(function (ws, idx) {
        var sheetId = 'sheet_' + (idx + 1);
        sheetOrder.push(sheetId);
        var maxRow = Math.max(ws.rowCount || 0, 20);
        var maxCol = Math.max(ws.columnCount || 0, 10);
        var rowData = {};
        var columnData = {};
        var cellData = {};
        var mergeData = [];

        if (Array.isArray(ws.columns)) {
          ws.columns.forEach(function (col, cIdx) {
            if (col && typeof col.width === 'number' && col.width > 0) {
              columnData[cIdx] = { w: Math.round(col.width * 7.5 + 5) };
            }
          });
        }

        ws.eachRow({ includeEmpty: false }, function (row, rowNumber) {
          var rIdx = rowNumber - 1;
          if (typeof row.height === 'number' && row.height > 0) {
            rowData[rIdx] = { h: Math.round(row.height * 1.333) };
          }
          if (rowNumber > maxRow) maxRow = rowNumber;
          row.eachCell({ includeEmpty: false }, function (cell, colNumber) {
            var cIdx = colNumber - 1;
            if (colNumber > maxCol) maxCol = colNumber;
            if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
              return;
            }
            var parsed = readCellScalar(cell.value);
            var style = convertExcelStyleToUniver(cell, WorkbookImport);
            if (parsed.v == null && !parsed.f && !style) return;
            if (!cellData[rIdx]) cellData[rIdx] = {};
            var entry = {};
            if (parsed.v != null) entry.v = parsed.v;
            if (parsed.f) entry.f = parsed.f;
            if (style) entry.s = style;
            cellData[rIdx][cIdx] = entry;
          });
        });

        var rawMerges = (ws.model && Array.isArray(ws.model.merges)) ? ws.model.merges : [];
        rawMerges.forEach(function (mStr) {
          var mr = parseMergeRange(mStr);
          if (mr) mergeData.push(mr);
        });

        var sheetObj = {
          id: sheetId,
          name: ws.name || ('Sheet' + (idx + 1)),
          rowCount: maxRow + 10,
          columnCount: maxCol + 4,
          defaultRowHeight: 24,
          defaultColumnWidth: 84,
          rowData: rowData,
          columnData: columnData,
          mergeData: mergeData,
          cellData: cellData
        };

        if (WorkbookImport && typeof WorkbookImport.applyMergeBorders === 'function') {
          WorkbookImport.applyMergeBorders(ws, sheetObj);
        }

        sheets[sheetId] = sheetObj;

        if (WorkbookImport && typeof WorkbookImport.readWorksheetImages === 'function') {
          var wsImages = WorkbookImport.readWorksheetImages(ws, sheetObj);
          wsImages.forEach(function (img, imgIdx) {
            allImages.push({
              id: uid('img'),
              sheetId: sheetId,
              sheetName: sheetObj.name,
              stepNo: '',
              caption: sheetObj.name + ' 图' + (imgIdx + 1),
              cellRef: formatCellRef(img.row, img.column),
              row: img.row,
              column: img.column,
              dx: img.dx || 0,
              dy: img.dy || 0,
              w: img.w || 160,
              h: img.h || 120,
              mime: img.mime,
              dataUrl: img.dataUrl
            });
          });
        }
      });

      var snapshot = {
        id: uid('wb_import'),
        name: '导入工作簿',
        appVersion: '0.1.0',
        locale: 'zhCN',
        styles: {},
        sheetOrder: sheetOrder,
        sheets: sheets
      };

      return { snapshot: snapshot, images: allImages };
    });
  }

  function hexToArgb(rgb) {
    var clean = String(rgb || '').replace('#', '').toUpperCase();
    if (clean.length === 6) return 'FF' + clean;
    if (clean.length === 8) return clean;
    return 'FF000000';
  }

  function applyUniverStyleToExcelCell(cell, styleObj, globalStyles) {
    if (!styleObj) return;
    var s = typeof styleObj === 'string' ? (globalStyles && globalStyles[styleObj]) : styleObj;
    if (!s || typeof s !== 'object') return;

    var font = {};
    if (s.ff) font.name = s.ff;
    if (s.fs) font.size = Number(s.fs);
    if (s.bl === 1) font.bold = true;
    if (s.it === 1) font.italic = true;
    if (s.ul && s.ul.s === 1) font.underline = true;
    if (s.st && s.st.s === 1) font.strike = true;
    if (s.cl && s.cl.rgb) font.color = { argb: hexToArgb(s.cl.rgb) };
    if (Object.keys(font).length) cell.font = font;

    if (s.bg && s.bg.rgb) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: hexToArgb(s.bg.rgb) }
      };
    }

    var align = {};
    if (s.ht === 1) align.horizontal = 'left';
    else if (s.ht === 2) align.horizontal = 'center';
    else if (s.ht === 3) align.horizontal = 'right';
    if (s.vt === 1) align.vertical = 'top';
    else if (s.vt === 2) align.vertical = 'middle';
    else if (s.vt === 3) align.vertical = 'bottom';
    if (s.tb === 3) align.wrapText = true;
    if (Object.keys(align).length) cell.alignment = align;

    if (s.bd && typeof s.bd === 'object') {
      var border = {};
      var map = { t: 'top', b: 'bottom', l: 'left', r: 'right' };
      Object.keys(map).forEach(function (k) {
        var side = s.bd[k];
        if (!side || !side.s) return;
        var name = BORDER_NAMES[side.s] || 'thin';
        if (name === 'none') return;
        border[map[k]] = {
          style: name,
          color: { argb: hexToArgb(side.cl && side.cl.rgb ? side.cl.rgb : '#000000') }
        };
      });
      if (Object.keys(border).length) cell.border = border;
    }
  }

  function exportSnapshotToExcelBuffer(snapshot, images, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) {
      return Promise.reject(new Error('ExcelJS 组件未加载'));
    }
    var wb = new ExcelJS.Workbook();
    wb.creator = 'IE Engineer Workbench';
    wb.created = new Date();

    var order = (snapshot && Array.isArray(snapshot.sheetOrder) && snapshot.sheetOrder.length)
      ? snapshot.sheetOrder
      : Object.keys((snapshot && snapshot.sheets) || {});
    var globalStyles = (snapshot && snapshot.styles) || {};

    order.forEach(function (sheetId, idx) {
      var sheet = snapshot.sheets && snapshot.sheets[sheetId];
      if (!sheet) return;
      var safeName = String(sheet.name || ('Sheet' + (idx + 1))).replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || ('Sheet' + (idx + 1));
      var ws = wb.addWorksheet(safeName);

      var colData = sheet.columnData || {};
      Object.keys(colData).forEach(function (cKey) {
        var cIdx = Number(cKey);
        var info = colData[cKey];
        if (Number.isInteger(cIdx) && cIdx >= 0 && info && typeof info.w === 'number' && info.w > 0) {
          ws.getColumn(cIdx + 1).width = Math.max(4, Number(((info.w - 5) / 7.5).toFixed(2)));
        }
      });

      var rowData = sheet.rowData || {};
      Object.keys(rowData).forEach(function (rKey) {
        var rIdx = Number(rKey);
        var info = rowData[rKey];
        if (Number.isInteger(rIdx) && rIdx >= 0 && info && typeof info.h === 'number' && info.h > 0) {
          ws.getRow(rIdx + 1).height = Math.max(10, Number((info.h / 1.333).toFixed(2)));
        }
      });

      var cellData = sheet.cellData || {};
      Object.keys(cellData).forEach(function (rKey) {
        var rIdx = Number(rKey);
        var rowObj = cellData[rKey] || {};
        Object.keys(rowObj).forEach(function (cKey) {
          var cIdx = Number(cKey);
          var cellObj = rowObj[cKey];
          if (!cellObj) return;
          var cell = ws.getCell(rIdx + 1, cIdx + 1);
          if (cellObj.f) {
            var fStr = String(cellObj.f).replace(/^=/, '');
            cell.value = cellObj.v !== undefined && cellObj.v !== null
              ? { formula: fStr, result: cellObj.v }
              : { formula: fStr };
          } else if (cellObj.v !== undefined && cellObj.v !== null) {
            cell.value = cellObj.v;
          }
          if (cellObj.s) {
            applyUniverStyleToExcelCell(cell, cellObj.s, globalStyles);
          }
        });
      });

      (sheet.mergeData || []).forEach(function (mr) {
        if (!mr || mr.endRow < mr.startRow || mr.endColumn < mr.startColumn) return;
        if (mr.startRow === mr.endRow && mr.startColumn === mr.endColumn) return;
        try {
          ws.mergeCells(mr.startRow + 1, mr.startColumn + 1, mr.endRow + 1, mr.endColumn + 1);
        } catch (ignore) {}
      });

      (images || []).forEach(function (img) {
        if (!img || !img.dataUrl) return;
        if (img.sheetId && img.sheetId !== sheetId && img.sheetName !== sheet.name) return;
        var m = /^data:image\/(png|jpeg|jpg|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(img.dataUrl);
        if (!m) return;
        var ext = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
        var imgId = wb.addImage({ base64: img.dataUrl, extension: ext });
        var col = Math.max(0, Number(img.column) || 0) + ((Number(img.dx) || 0) / Math.max(1, colPx(sheet, Number(img.column) || 0)));
        var row = Math.max(0, Number(img.row) || 0) + ((Number(img.dy) || 0) / Math.max(1, rowPx(sheet, Number(img.row) || 0)));
        ws.addImage(imgId, {
          tl: { col: col, row: row },
          ext: { width: Math.max(24, Number(img.w) || 160), height: Math.max(24, Number(img.h) || 120) }
        });
      });
    });

    return wb.xlsx.writeBuffer();
  }

  /* ---------- 3. CSV 导出 ---------- */
  function csvEscape(val) {
    var s = val == null ? '' : String(val);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportSheetToCsv(snapshot, sheetId) {
    var sheets = (snapshot && snapshot.sheets) || {};
    var targetId = sheetId || (snapshot && snapshot.sheetOrder && snapshot.sheetOrder[0]) || Object.keys(sheets)[0];
    var sheet = sheets[targetId];
    if (!sheet) return '';
    var cellData = sheet.cellData || {};
    var maxR = -1, maxC = -1;
    Object.keys(cellData).forEach(function (rk) {
      var r = Number(rk);
      if (r > maxR) maxR = r;
      Object.keys(cellData[rk] || {}).forEach(function (ck) {
        var c = Number(ck);
        if (c > maxC) maxC = c;
      });
    });
    if (maxR < 0 || maxC < 0) return '';
    var lines = [];
    for (var r = 0; r <= maxR; r++) {
      var rowVals = [];
      for (var c = 0; c <= maxC; c++) {
        var cell = cellData[r] && cellData[r][c];
        rowVals.push(csvEscape(cell ? (cell.v != null ? cell.v : (cell.f || '')) : ''));
      }
      lines.push(rowVals.join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  /* ---------- 4. 工作簿格式自动质检引擎 ---------- */
  function auditWorkbookSnapshot(snapshot, images) {
    var issues = [];
    var sheets = (snapshot && snapshot.sheets) || {};
    var order = (snapshot && Array.isArray(snapshot.sheetOrder) && snapshot.sheetOrder.length)
      ? snapshot.sheetOrder
      : Object.keys(sheets);

    function addIssue(severity, category, sheetName, location, message, suggestion) {
      issues.push({
        severity: severity, // 'error' | 'warning'
        category: category, // 'row_col' | 'merge' | 'image'
        sheetName: sheetName || '-',
        location: location || '-',
        message: message,
        suggestion: suggestion || ''
      });
    }

    order.forEach(function (sheetId) {
      var sheet = sheets[sheetId];
      if (!sheet) return;
      var sName = sheet.name || sheetId;
      var rowCount = Number(sheet.rowCount) || 50;
      var colCount = Number(sheet.columnCount) || 20;

      // 4.1 行高与列宽检查
      var rowData = sheet.rowData || {};
      Object.keys(rowData).forEach(function (rk) {
        var rIdx = Number(rk);
        var info = rowData[rk];
        if (!info || info.hd === 1) return;
        if (typeof info.h === 'number') {
          if (info.h < 14) {
            addIssue('warning', 'row_col', sName, '第 ' + (rIdx + 1) + ' 行', '行高过窄 (' + info.h + 'px)，可能导致文字被裁切或打印不清', '建议将行高调整至 20px–48px');
          } else if (info.h > 420) {
            addIssue('warning', 'row_col', sName, '第 ' + (rIdx + 1) + ' 行', '行高异常偏大 (' + info.h + 'px)，可能影响 A4 跨页打印排版', '建议拆分为多行或控制在 300px 以内');
          }
        }
      });

      var colData = sheet.columnData || {};
      Object.keys(colData).forEach(function (ck) {
        var cIdx = Number(ck);
        var info = colData[ck];
        if (!info || info.hd === 1) return;
        if (typeof info.w === 'number') {
          if (info.w < 24) {
            addIssue('warning', 'row_col', sName, colIndexToLetter(cIdx) + ' 列', '列宽过窄 (' + info.w + 'px)，数字或汉字可能显示为 ###', '建议列宽不少于 48px');
          } else if (info.w > 600) {
            addIssue('warning', 'row_col', sName, colIndexToLetter(cIdx) + ' 列', '列宽过宽 (' + info.w + 'px)，可能导致横向分页溢出', '建议启用自动换行并收窄列宽');
          }
        }
      });

      // 4.2 合并单元格检查
      var merges = Array.isArray(sheet.mergeData) ? sheet.mergeData : [];
      var cellData = sheet.cellData || {};
      for (var i = 0; i < merges.length; i++) {
        var m = merges[i];
        if (!m) continue;
        var loc = formatRangeRef(m);
        if (m.startRow < 0 || m.startColumn < 0 || m.endRow < m.startRow || m.endColumn < m.startColumn) {
          addIssue('error', 'merge', sName, loc, '合并单元格坐标非法（起止行列倒置或为负）', '移除该损坏合并区域并重新合并');
          continue;
        }
        if (m.endRow >= rowCount || m.endColumn >= colCount) {
          addIssue('error', 'merge', sName, loc, '合并单元格超出工作表行列边界', '扩大工作表行列数或收缩合并区域');
        }
        // 检查合并区域内非左上角是否存在被隐藏的数据
        var hiddenCells = [];
        for (var r = m.startRow; r <= m.endRow; r++) {
          for (var c = m.startColumn; c <= m.endColumn; c++) {
            if (r === m.startRow && c === m.startColumn) continue;
            var cell = cellData[r] && cellData[r][c];
            if (cell && ((cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== '') || cell.f)) {
              hiddenCells.push(formatCellRef(r, c));
            }
          }
        }
        if (hiddenCells.length) {
          addIssue('warning', 'merge', sName, loc, '合并区域内存在被覆盖的隐藏值：' + hiddenCells.slice(0, 5).join(', '), '清理非左上角单元格内容，避免公式引用偏差');
        }
        // 检查合并区域两两重叠
        for (var j = i + 1; j < merges.length; j++) {
          var m2 = merges[j];
          if (!m2) continue;
          var overlap = !(m.endRow < m2.startRow || m2.endRow < m.startRow || m.endColumn < m2.startColumn || m2.endColumn < m.startColumn);
          if (overlap) {
            addIssue('error', 'merge', sName, loc + ' ∩ ' + formatRangeRef(m2), '检测到重叠的合并单元格区域，导出 Excel 时可能触发文件修复警告', '取消冲突区域合并后重新排版');
          }
        }
      }
    });

    // 4.3 图片位置与重叠检查
    var imgBySheet = {};
    (images || []).forEach(function (img, idx) {
      if (!img) return;
      var label = img.caption || ('图片 #' + (idx + 1));
      var targetSheet = img.sheetId ? sheets[img.sheetId] : null;
      if (!targetSheet && img.sheetName) {
        order.forEach(function (sid) {
          if (sheets[sid] && sheets[sid].name === img.sheetName) targetSheet = sheets[sid];
        });
      }
      if (!targetSheet) {
        addIssue('error', 'image', img.sheetName || '未知工作表', label, '图片绑定的工作表不存在', '请重新指定图片所属工作表或移除失效图片');
        return;
      }
      var sName = targetSheet.name || targetSheet.id;
      var r = Number(img.row);
      var c = Number(img.column);
      var w = Number(img.w);
      var h = Number(img.h);
      if (!Number.isFinite(r) || !Number.isFinite(c) || r < 0 || c < 0 || r >= (targetSheet.rowCount || 100) || c >= (targetSheet.columnCount || 30)) {
        addIssue('error', 'image', sName, label + ' (' + formatCellRef(Math.max(0, r || 0), Math.max(0, c || 0)) + ')', '图片锚点超出工作表有效行列范围', '调整图片定位单元格至工作表可见区域内');
      }
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 16 || h < 16 || w > 2000 || h > 2000) {
        addIssue('warning', 'image', sName, label, '图片尺寸异常 (' + w + '×' + h + 'px)', '建议将 SOP 作业图示控制在 120×90px 至 480×360px');
      }
      var box = {
        label: label,
        x1: colOffsetPx(targetSheet, Math.max(0, Math.floor(c || 0))) + (Number(img.dx) || 0),
        y1: rowOffsetPx(targetSheet, Math.max(0, Math.floor(r || 0))) + (Number(img.dy) || 0),
        w: Math.max(16, w || 120),
        h: Math.max(16, h || 90)
      };
      box.x2 = box.x1 + box.w;
      box.y2 = box.y1 + box.h;
      if (!imgBySheet[targetSheet.id]) imgBySheet[targetSheet.id] = { sheetName: sName, boxes: [] };
      imgBySheet[targetSheet.id].boxes.push(box);
    });

    Object.keys(imgBySheet).forEach(function (sid) {
      var group = imgBySheet[sid];
      var boxes = group.boxes;
      for (var a = 0; a < boxes.length; a++) {
        for (var b = a + 1; b < boxes.length; b++) {
          var ba = boxes[a], bb = boxes[b];
          var ox = Math.max(0, Math.min(ba.x2, bb.x2) - Math.max(ba.x1, bb.x1));
          var oy = Math.max(0, Math.min(ba.y2, bb.y2) - Math.max(ba.y1, bb.y1));
          var inter = ox * oy;
          if (inter > 0) {
            var minArea = Math.min(ba.w * ba.h, bb.w * bb.h);
            var ratio = minArea > 0 ? inter / minArea : 0;
            if (ratio > 0.25) {
              addIssue('warning', 'image', group.sheetName, ba.label + ' / ' + bb.label, '两张图片区域重叠约 ' + Math.round(ratio * 100) + '%，可能导致图示遮挡', '错开两张图片的锚点行号或列号');
            }
          }
        }
      }
    });

    var errors = issues.filter(function (x) { return x.severity === 'error'; }).length;
    var warnings = issues.filter(function (x) { return x.severity === 'warning'; }).length;
    var byCategory = { row_col: 0, merge: 0, image: 0 };
    issues.forEach(function (x) { if (byCategory[x.category] != null) byCategory[x.category]++; });
    var score = Math.max(0, 100 - errors * 15 - warnings * 5);

    return {
      score: score,
      summary: { total: issues.length, errors: errors, warnings: warnings, byCategory: byCategory },
      issues: issues
    };
  }

  /* ---------- 5. SOP 工步自动提取 ---------- */
  function extractWorkSteps(snapshot) {
    var steps = [];
    var sheets = (snapshot && snapshot.sheets) || {};
    var order = (snapshot && Array.isArray(snapshot.sheetOrder) && snapshot.sheetOrder.length)
      ? snapshot.sheetOrder
      : Object.keys(sheets);

    order.forEach(function (sid) {
      var sheet = sheets[sid];
      if (!sheet || !sheet.cellData) return;
      var cellData = sheet.cellData;
      var rowKeys = Object.keys(cellData).map(Number).sort(function (a, b) { return a - b; });
      var headerRow = -1;
      var cols = { step: -1, op: -1, key: -1, time: -1 };

      for (var i = 0; i < rowKeys.length && i < 15; i++) {
        var r = rowKeys[i];
        var rowObj = cellData[r] || {};
        var found = { step: -1, op: -1, key: -1, time: -1 };
        Object.keys(rowObj).forEach(function (ck) {
          var c = Number(ck);
          var txt = String(rowObj[ck] && rowObj[ck].v != null ? rowObj[ck].v : '').trim();
          if (!txt) return;
          if (found.step < 0 && /(工步|序号|步骤|Step|No\.?)/i.test(txt)) found.step = c;
          else if (found.op < 0 && /(作业内容|操作步骤|工序|作业说明|Operation|Action)/i.test(txt)) found.op = c;
          else if (found.key < 0 && /(要点|关键|质量|防错|Key|Quality)/i.test(txt)) found.key = c;
          else if (found.time < 0 && /(工时|时间|CT|秒|Time)/i.test(txt)) found.time = c;
        });
        if (found.step >= 0 && found.op >= 0) {
          headerRow = r;
          cols = found;
          break;
        }
      }

      if (headerRow < 0) return;
      rowKeys.forEach(function (r) {
        if (r <= headerRow) return;
        var rowObj = cellData[r] || {};
        var stepVal = rowObj[cols.step] && rowObj[cols.step].v != null ? String(rowObj[cols.step].v).trim() : '';
        var opVal = rowObj[cols.op] && rowObj[cols.op].v != null ? String(rowObj[cols.op].v).trim() : '';
        if (!stepVal || /^(合计|总计|Total)/i.test(stepVal)) return;
        if (!opVal && !/^\d+$/.test(stepVal)) return;
        if (!opVal) return;
        var keyVal = cols.key >= 0 && rowObj[cols.key] && rowObj[cols.key].v != null ? String(rowObj[cols.key].v).trim() : '';
        var timeRaw = cols.time >= 0 && rowObj[cols.time] && rowObj[cols.time].v != null ? Number(rowObj[cols.time].v) : NaN;
        steps.push({
          sheetId: sid,
          sheetName: sheet.name || sid,
          row: r,
          stepNo: stepVal,
          operation: opVal,
          keyPoint: keyVal,
          timeSec: Number.isFinite(timeRaw) ? timeRaw : null
        });
      });
    });

    return steps;
  }

  /* ---------- 6. SOP 版本差异对比 ---------- */
  function indexSheetsByName(snapshot) {
    var map = {};
    var sheets = (snapshot && snapshot.sheets) || {};
    Object.keys(sheets).forEach(function (id) {
      var s = sheets[id];
      if (s) map[s.name || id] = s;
    });
    return map;
  }

  function cellText(cell) {
    if (!cell) return '';
    if (cell.v !== undefined && cell.v !== null) return String(cell.v);
    return '';
  }

  function diffSopVersions(oldVer, newVer) {
    var oldSnap = (oldVer && oldVer.snapshot) || { sheets: {} };
    var newSnap = (newVer && newVer.snapshot) || { sheets: {} };
    var oldMap = indexSheetsByName(oldSnap);
    var newMap = indexSheetsByName(newSnap);

    var sheetsAdded = [];
    var sheetsRemoved = [];
    var cellChanges = [];
    var mergeChanges = [];

    Object.keys(newMap).forEach(function (name) {
      if (!oldMap[name]) sheetsAdded.push(name);
    });
    Object.keys(oldMap).forEach(function (name) {
      if (!newMap[name]) sheetsRemoved.push(name);
    });

    Object.keys(newMap).forEach(function (name) {
      if (!oldMap[name]) return;
      var sOld = oldMap[name];
      var sNew = newMap[name];
      var oldCells = sOld.cellData || {};
      var newCells = sNew.cellData || {};
      var coords = Object.create(null);

      [oldCells, newCells].forEach(function (cd) {
        Object.keys(cd).forEach(function (rk) {
          Object.keys(cd[rk] || {}).forEach(function (ck) {
            coords[rk + ':' + ck] = [Number(rk), Number(ck)];
          });
        });
      });

      Object.keys(coords).sort(function (a, b) {
        var pa = coords[a], pb = coords[b];
        return pa[0] !== pb[0] ? pa[0] - pb[0] : pa[1] - pb[1];
      }).forEach(function (k) {
        var r = coords[k][0], c = coords[k][1];
        var co = oldCells[r] && oldCells[r][c];
        var cn = newCells[r] && newCells[r][c];
        var vo = cellText(co), vn = cellText(cn);
        var fo = (co && co.f) ? String(co.f) : '';
        var fn = (cn && cn.f) ? String(cn.f) : '';
        if (vo === vn && fo === fn) return;
        var type = (!vo && !fo) ? 'added' : ((!vn && !fn) ? 'removed' : 'modified');
        cellChanges.push({
          sheetName: name,
          cellRef: formatCellRef(r, c),
          oldVal: vo,
          newVal: vn,
          oldFormula: fo,
          newFormula: fn,
          type: type
        });
      });

      var oldMerges = {};
      (sOld.mergeData || []).forEach(function (m) { oldMerges[formatRangeRef(m)] = true; });
      var newMerges = {};
      (sNew.mergeData || []).forEach(function (m) { newMerges[formatRangeRef(m)] = true; });
      Object.keys(newMerges).forEach(function (ref) {
        if (!oldMerges[ref]) mergeChanges.push({ sheetName: name, rangeRef: ref, type: 'added' });
      });
      Object.keys(oldMerges).forEach(function (ref) {
        if (!newMerges[ref]) mergeChanges.push({ sheetName: name, rangeRef: ref, type: 'removed' });
      });
    });

    // 图片差异
    var oldImgs = (oldVer && Array.isArray(oldVer.images)) ? oldVer.images : [];
    var newImgs = (newVer && Array.isArray(newVer.images)) ? newVer.images : [];
    var oldImgMap = {};
    var newImgMap = {};
    oldImgs.forEach(function (im, i) { oldImgMap[im.id || ('idx_' + i)] = im; });
    newImgs.forEach(function (im, i) { newImgMap[im.id || ('idx_' + i)] = im; });
    var imageChanges = [];

    Object.keys(newImgMap).forEach(function (id) {
      var ni = newImgMap[id];
      var oi = oldImgMap[id];
      if (!oi) {
        imageChanges.push({ sheetName: ni.sheetName || '-', cellRef: ni.cellRef || formatCellRef(ni.row, ni.column), stepNo: ni.stepNo || '', caption: ni.caption || '', type: 'added' });
      } else if (oi.row !== ni.row || oi.column !== ni.column || oi.sheetId !== ni.sheetId) {
        imageChanges.push({ sheetName: ni.sheetName || '-', cellRef: formatCellRef(oi.row, oi.column) + ' → ' + formatCellRef(ni.row, ni.column), stepNo: ni.stepNo || '', caption: ni.caption || '', type: 'moved' });
      } else if (oi.stepNo !== ni.stepNo || oi.caption !== ni.caption || oi.w !== ni.w || oi.h !== ni.h) {
        imageChanges.push({ sheetName: ni.sheetName || '-', cellRef: ni.cellRef || formatCellRef(ni.row, ni.column), stepNo: ni.stepNo || '', caption: ni.caption || '', type: 'updated' });
      }
    });
    Object.keys(oldImgMap).forEach(function (id) {
      if (!newImgMap[id]) {
        var oi = oldImgMap[id];
        imageChanges.push({ sheetName: oi.sheetName || '-', cellRef: oi.cellRef || formatCellRef(oi.row, oi.column), stepNo: oi.stepNo || '', caption: oi.caption || '', type: 'removed' });
      }
    });

    // 工步差异
    var oldSteps = extractWorkSteps(oldSnap);
    var newSteps = extractWorkSteps(newSnap);
    var oldStepMap = {};
    var newStepMap = {};
    oldSteps.forEach(function (s) { oldStepMap[s.sheetName + '#' + s.stepNo] = s; });
    newSteps.forEach(function (s) { newStepMap[s.sheetName + '#' + s.stepNo] = s; });
    var stepChanges = [];
    Object.keys(newStepMap).forEach(function (k) {
      var ns = newStepMap[k], os = oldStepMap[k];
      if (!os) stepChanges.push({ stepNo: ns.stepNo, sheetName: ns.sheetName, oldOp: '', newOp: ns.operation, type: 'added' });
      else if (os.operation !== ns.operation || os.keyPoint !== ns.keyPoint || os.timeSec !== ns.timeSec) {
        stepChanges.push({ stepNo: ns.stepNo, sheetName: ns.sheetName, oldOp: os.operation, newOp: ns.operation, type: 'modified' });
      }
    });
    Object.keys(oldStepMap).forEach(function (k) {
      if (!newStepMap[k]) {
        var os = oldStepMap[k];
        stepChanges.push({ stepNo: os.stepNo, sheetName: os.sheetName, oldOp: os.operation, newOp: '', type: 'removed' });
      }
    });

    return {
      fromVersion: (oldVer && oldVer.version) || '旧版本',
      toVersion: (newVer && newVer.version) || '新版本',
      sheetsAdded: sheetsAdded,
      sheetsRemoved: sheetsRemoved,
      cellChanges: cellChanges,
      mergeChanges: mergeChanges,
      imageChanges: imageChanges,
      stepChanges: stepChanges,
      summary: {
        sheetsAdded: sheetsAdded.length,
        sheetsRemoved: sheetsRemoved.length,
        cellChanges: cellChanges.length,
        mergeChanges: mergeChanges.length,
        imageChanges: imageChanges.length,
        stepChanges: stepChanges.length,
        totalChanges: sheetsAdded.length + sheetsRemoved.length + cellChanges.length + mergeChanges.length + imageChanges.length + stepChanges.length
      }
    };
  }

  return {
    uid: uid,
    colIndexToLetter: colIndexToLetter,
    letterToColIndex: letterToColIndex,
    formatCellRef: formatCellRef,
    parseCellRef: parseCellRef,
    formatRangeRef: formatRangeRef,
    bumpVersion: bumpVersion,
    deepClone: deepClone,
    createBlankSopSnapshot: createBlankSopSnapshot,
    importExcelBufferToSnapshot: importExcelBufferToSnapshot,
    exportSnapshotToExcelBuffer: exportSnapshotToExcelBuffer,
    exportSheetToCsv: exportSheetToCsv,
    auditWorkbookSnapshot: auditWorkbookSnapshot,
    extractWorkSteps: extractWorkSteps,
    diffSopVersions: diffSopVersions
  };
});
