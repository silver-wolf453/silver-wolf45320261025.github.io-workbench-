const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ExcelJS = require(path.resolve(__dirname, '../vendor/exceljs-4.4.0.min.js'));
const WorkbookImport = require(path.resolve(__dirname, '../workbook-import.js'));
const SOPEngine = require(path.resolve(__dirname, '../js/engines/sop-engine.js'));

// 最小合法 1x1 红色 PNG (base64)
const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_DATA_URL = 'data:image/png;base64,' + TINY_PNG_B64;

test('Phase 5: 创建空白标准 SOP 模板并通过格式质检 (100分)', () => {
  const snap = SOPEngine.createBlankSopSnapshot({
    title: '电控装配 SOP',
    docCode: 'SOP-EC-001',
    productPn: '500105-00469',
    productName: 'HO3内置冷板冲压下箱体',
    stationName: 'ST-01 压装工位',
    version: 'V1.0'
  });

  assert.equal(snap.sheetOrder.length, 2);
  assert.equal(snap.sheets.sheet_sop_main.name, '标准作业指导书');
  assert.equal(snap.sheets.sheet_sop_rev.name, '修订记录');
  assert.equal(snap.sheets.sheet_sop_main.cellData[14][4].f, '=SUM(E5:E14)');

  const audit = SOPEngine.auditWorkbookSnapshot(snap, []);
  assert.equal(audit.score, 100);
  assert.equal(audit.summary.total, 0);
});

test('Phase 5: 多工作表 .xlsx 完整往返导入导出（含公式、合并单元格、边框、行高列宽与图片）', async () => {
  const wb = new ExcelJS.Workbook();
  const ws1 = wb.addWorksheet('作业指导');
  ws1.getColumn(1).width = 12;
  ws1.getColumn(2).width = 30;
  ws1.getRow(1).height = 28;
  ws1.getCell('A1').value = '标准作业指导书';
  ws1.mergeCells('A1:E1');
  ws1.getCell('A1').border = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };
  ws1.getCell('A2').value = '工步序号';
  ws1.getCell('B2').value = '作业内容';
  ws1.getCell('C2').value = '质量要点';
  ws1.getCell('D2').value = '标准工时(s)';
  ws1.getCell('A3').value = 1;
  ws1.getCell('B3').value = '定位放入下箱体';
  ws1.getCell('C3').value = '确认销钉完全落位';
  ws1.getCell('D3').value = 12.5;
  ws1.getCell('A4').value = 2;
  ws1.getCell('B4').value = '紧固4颗M6螺栓';
  ws1.getCell('C4').value = '扭矩 8.5±0.5 N·m';
  ws1.getCell('D4').value = 18.0;
  ws1.getCell('A5').value = '合计';
  ws1.getCell('D5').value = { formula: 'SUM(D3:D4)', result: 30.5 };

  const imgId = wb.addImage({ base64: TINY_PNG_DATA_URL, extension: 'png' });
  ws1.addImage(imgId, { tl: { col: 4, row: 2 }, ext: { width: 140, height: 100 } });

  const ws2 = wb.addWorksheet('修订记录');
  ws2.getCell('A1').value = '版本';
  ws2.getCell('B1').value = '说明';
  ws2.getCell('A2').value = 'V1.0';
  ws2.getCell('B2').value = '首版发布';

  const inputBuf = await wb.xlsx.writeBuffer();
  const imported = await SOPEngine.importExcelBufferToSnapshot(inputBuf, ExcelJS, WorkbookImport);

  assert.equal(imported.snapshot.sheetOrder.length, 2);
  const s1 = imported.snapshot.sheets[imported.snapshot.sheetOrder[0]];
  assert.equal(s1.name, '作业指导');
  assert.equal(s1.mergeData.length, 1);
  assert.deepEqual(s1.mergeData[0], { startRow: 0, endRow: 0, startColumn: 0, endColumn: 4 });
  assert.equal(s1.cellData[4][3].f, '=SUM(D3:D4)');
  assert.equal(s1.cellData[4][3].v, 30.5);
  assert.equal(imported.images.length, 1);
  assert.ok(imported.images[0].dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(imported.images[0].cellRef, 'E3');

  // 工步提取验证
  const steps = SOPEngine.extractWorkSteps(imported.snapshot);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].stepNo, '1');
  assert.equal(steps[0].operation, '定位放入下箱体');
  assert.equal(steps[1].timeSec, 18);

  // 编辑后导出并重新用 ExcelJS 解析验证
  s1.cellData[2][1].v = '定位放入下箱体（已防错升级）';
  const outBuf = await SOPEngine.exportSnapshotToExcelBuffer(imported.snapshot, imported.images, ExcelJS);

  const wbOut = new ExcelJS.Workbook();
  await wbOut.xlsx.load(outBuf);
  assert.equal(wbOut.worksheets.length, 2);
  const outWs1 = wbOut.worksheets[0];
  assert.equal(outWs1.getCell('B3').value, '定位放入下箱体（已防错升级）');
  assert.equal(outWs1.getCell('D5').value.formula, 'SUM(D3:D4)');
  assert.equal(outWs1.model.merges.length, 1);
  assert.equal(outWs1.getImages().length, 1);
});

test('Phase 5: 格式自动质检引擎覆盖行高列宽、合并单元格与图片位置异常', () => {
  const snap = SOPEngine.createBlankSopSnapshot({ title: '质检测试' });
  const s = snap.sheets.sheet_sop_main;
  // 注入行高过窄与列宽过窄
  s.rowData[5] = { h: 8 };
  s.columnData[2] = { w: 16 };
  // 注入重叠合并区域与隐藏单元格值
  s.mergeData.push({ startRow: 4, endRow: 6, startColumn: 0, endColumn: 1 });
  s.mergeData.push({ startRow: 5, endRow: 7, startColumn: 1, endColumn: 2 });
  s.cellData[5][1] = { v: '被合并遮挡的隐藏值' };

  // 注入两张严重重叠的图片与一张越界图片
  const imgs = [
    { id: 'i1', sheetId: 'sheet_sop_main', sheetName: '标准作业指导书', caption: '图1', row: 4, column: 5, dx: 0, dy: 0, w: 180, h: 120, dataUrl: TINY_PNG_DATA_URL },
    { id: 'i2', sheetId: 'sheet_sop_main', sheetName: '标准作业指导书', caption: '图2', row: 4, column: 5, dx: 10, dy: 10, w: 180, h: 120, dataUrl: TINY_PNG_DATA_URL },
    { id: 'i3', sheetId: 'sheet_sop_main', sheetName: '标准作业指导书', caption: '越界图', row: 99, column: 5, dx: 0, dy: 0, w: 120, h: 90, dataUrl: TINY_PNG_DATA_URL }
  ];

  const audit = SOPEngine.auditWorkbookSnapshot(snap, imgs);
  assert.ok(audit.summary.byCategory.row_col >= 2, '应检出行高列宽异常');
  assert.ok(audit.summary.byCategory.merge >= 2, '应检出重叠合并与隐藏值异常');
  assert.ok(audit.summary.byCategory.image >= 2, '应检出越界图片与重叠图片异常');
  assert.ok(audit.score < 60, '存在多项异常时健康分应明显下降');
});

test('Phase 5: SOP 版本差异对比与 CSV 导出', () => {
  const v1Snap = SOPEngine.createBlankSopSnapshot({ title: '版本测试 SOP', version: 'V1.0' });
  v1Snap.sheets.sheet_sop_main.cellData[4][1].v = '人工涂胶';
  v1Snap.sheets.sheet_sop_main.cellData[4][4].v = 25;

  const v2Snap = SOPEngine.deepClone(v1Snap);
  v2Snap.sheets.sheet_sop_main.cellData[4][1].v = '自动点胶机涂胶, 双轨';
  v2Snap.sheets.sheet_sop_main.cellData[4][4].v = 12;
  v2Snap.sheets.sheet_sop_main.mergeData.push({ startRow: 10, endRow: 10, startColumn: 1, endColumn: 2 });

  const diff = SOPEngine.diffSopVersions(
    { version: 'V1.0', snapshot: v1Snap, images: [{ id: 'img1', sheetId: 'sheet_sop_main', sheetName: '标准作业指导书', row: 4, column: 5, caption: '涂胶图', stepNo: '1' }] },
    { version: 'V1.1', snapshot: v2Snap, images: [{ id: 'img1', sheetId: 'sheet_sop_main', sheetName: '标准作业指导书', row: 5, column: 5, caption: '涂胶图', stepNo: '1' }] }
  );

  assert.equal(diff.summary.cellChanges, 2);
  assert.equal(diff.summary.mergeChanges, 1);
  assert.equal(diff.summary.imageChanges, 1);
  assert.equal(diff.imageChanges[0].type, 'moved');
  assert.equal(diff.summary.stepChanges, 1);
  assert.equal(SOPEngine.bumpVersion('V1.0'), 'V1.1');

  const csv = SOPEngine.exportSheetToCsv(v2Snap, 'sheet_sop_main');
  assert.ok(csv.startsWith('\uFEFF'), 'CSV 应包含 UTF-8 BOM');
  assert.ok(csv.includes('"自动点胶机涂胶, 双轨"'), '含逗号单元格应正确转义');
});
