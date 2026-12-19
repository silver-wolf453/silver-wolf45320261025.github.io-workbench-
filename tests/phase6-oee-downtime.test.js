const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ExcelJS = require(path.resolve(__dirname, '../vendor/exceljs-4.4.0.min.js'));
const Engine = require(path.resolve(__dirname, '../js/engines/oee-downtime-engine.js'));
const IEDB = require(path.resolve(__dirname, '../js/core/db.js'));

test('Phase 6: OEE / DLE / UPH 单条核算与企业自定义口径切换', () => {
  const rec = {
    date: '2026-12-18',
    shift: '白班',
    lineName: '总装1线',
    plannedTimeMin: 480,
    plannedStopMin: 30,
    downtimeMin: 45,
    idealCtSec: 30,
    stdTimeSec: 120,
    totalOutput: 750,
    goodOutput: 735,
    operators: 4,
    attendanceHours: 8,
    lossHours: 2
  };

  // 默认口径：负荷时间(450m), 运行405m -> A=90%, 净运行=375m -> P=92.59%, Q=98%, OEE=81.67%
  // DLE 净人时=30h, 产出工时=735*120/3600=24.5h -> DLE=81.67%, UPH=735/6.75=108.89, UPPH=735/30=24.5
  const m1 = Engine.calculateRecordMetrics(rec);
  assert.equal(m1.loadingTimeMin, 450);
  assert.equal(m1.operatingTimeMin, 405);
  assert.equal(m1.availabilityPct, 90);
  assert.equal(m1.performancePct, 92.59);
  assert.equal(m1.qualityPct, 98);
  assert.equal(m1.oeePct, 81.67);
  assert.equal(m1.dlePct, 81.67);
  assert.equal(m1.uph, 108.89);
  assert.equal(m1.upph, 24.5);

  // 切换口径：计划总时间(480m) + DLE总出勤人时(32h) + DLE计总产量(750)
  const m2 = Engine.calculateRecordMetrics(rec, {
    plannedBase: 'calendar',
    dleBase: 'gross',
    dleOutputBasis: 'total'
  });
  assert.equal(m2.loadingTimeMin, 480);
  assert.equal(m2.operatingTimeMin, 435);
  assert.equal(m2.availabilityPct, 90.63);
  assert.equal(m2.inputHours, 32);
  assert.equal(m2.earnedHours, 25);
  assert.equal(m2.dlePct, 78.13);
});

test('Phase 6: 多条生产记录加权汇总（验证严格加权而非百分比算术平均）', () => {
  const logs = [
    { date: '2026-12-17', lineName: 'L1', plannedTimeMin: 480, plannedStopMin: 0, downtimeMin: 0, idealCtSec: 60, stdTimeSec: 60, totalOutput: 480, goodOutput: 480, operators: 1, attendanceHours: 8, lossHours: 0 },
    { date: '2026-12-18', lineName: 'L1', plannedTimeMin: 120, plannedStopMin: 0, downtimeMin: 60, idealCtSec: 60, stdTimeSec: 60, totalOutput: 60, goodOutput: 30, operators: 1, attendanceHours: 2, lossHours: 0 }
  ];
  const agg = Engine.aggregateOeeLogs(logs);
  // 算术平均 OEE 会是 (100+25)/2 = 62.5%，但加权总计：总负荷600m，总运行540m (A=90%)，净运行540m (P=100%)，良率510/540=94.44% -> OEE=85%
  assert.equal(agg.overall.oeePct, 85);
  assert.equal(agg.overall.dlePct, 85);
  assert.equal(agg.byDate.length, 2);
  assert.equal(agg.byLine.length, 1);
});

test('Phase 6: 停机原因柏拉图、ABC 80/20 分类、MTTR 与 MTBF 核算', () => {
  const records = [
    { date: '2026-12-17', lineName: 'L1', category: '设备故障', reason: '电批报警', durationMin: 90 },
    { date: '2026-12-17', lineName: 'L1', category: '设备故障', reason: '视觉相机误判', durationMin: 60 },
    { date: '2026-12-18', lineName: 'L1', category: '换型调机', reason: '治具更换', durationMin: 40 },
    { date: '2026-12-18', lineName: 'L1', category: '缺料待料', reason: '螺钉缺料', durationMin: 10 }
  ];
  const res = Engine.analyzeDowntimeRecords(records, { totalOperatingMin: 1000 });
  assert.equal(res.totalDurationMin, 200);
  assert.equal(res.totalCount, 4);
  assert.equal(res.mttrMin, 50);
  assert.equal(res.mtbfMin, 250);
  assert.equal(res.topCategory.key, '设备故障');
  assert.equal(res.topCategory.sharePct, 75);
  assert.equal(res.topCategory.abcClass, 'A');
  assert.equal(res.byCategory[1].key, '换型调机');
  assert.equal(res.byCategory[1].cumPct, 95);
  assert.equal(res.byCategory[1].abcClass, 'A');
  assert.equal(res.byCategory[2].abcClass, 'C');
});

test('Phase 6: Excel 生产台账与停机明细模板生成、导入解析与分析报表导出往返验证', async () => {
  // 1. 生产台账往返
  const tplBuf = await Engine.buildProductionTemplateBuffer(ExcelJS);
  const wb1 = new ExcelJS.Workbook();
  await wb1.xlsx.load(tplBuf);
  wb1.worksheets[0].addRow(['2026-12-18', '白班', '总装1线', 'PN-001', '控制器', 480, 30, 30, 30, 90, 800, 784, 3, 8, 1]);
  const filledBuf1 = await wb1.xlsx.writeBuffer();
  const parsed1 = await Engine.parseProductionLogsFromWorkbook(filledBuf1, ExcelJS);
  assert.equal(parsed1.records.length, 1);
  assert.equal(parsed1.records[0].goodOutput, 784);
  const agg = Engine.aggregateOeeLogs(parsed1.records);
  const repBuf1 = await Engine.exportOeeReportWorkbook(parsed1.records, agg, null, ExcelJS);
  const wbRep1 = new ExcelJS.Workbook();
  await wbRep1.xlsx.load(repBuf1);
  assert.equal(wbRep1.worksheets.length, 2);

  // 2. 停机明细往返
  const dtTplBuf = await Engine.buildDowntimeTemplateBuffer(ExcelJS);
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(dtTplBuf);
  wb2.worksheets[0].addRow(['2026-12-18', '白班', '总装1线', 'ST-02', '设备故障', '点胶阀堵塞', 35, '设备部', '清洗胶阀']);
  const filledBuf2 = await wb2.xlsx.writeBuffer();
  const parsed2 = await Engine.parseDowntimeFromWorkbook(filledBuf2, ExcelJS);
  assert.equal(parsed2.records.length, 1);
  assert.equal(parsed2.records[0].durationMin, 35);
  const dtAnalysis = Engine.analyzeDowntimeRecords(parsed2.records);
  const repBuf2 = await Engine.exportDowntimeReportWorkbook(parsed2.records, dtAnalysis, ExcelJS);
  const wbRep2 = new ExcelJS.Workbook();
  await wbRep2.xlsx.load(repBuf2);
  assert.equal(wbRep2.worksheets.length, 2);

  // 3. IndexedDB 分表持久化验证
  await IEDB.open();
  await IEDB.put('production_logs', parsed1.records[0]);
  await IEDB.put('downtime_records', parsed2.records[0]);
  await IEDB.setMeta('oee_calc_config', Engine.mergeConfig({ targetOee: 88 }));
  const savedLogs = await IEDB.getAll('production_logs');
  const savedDt = await IEDB.getAll('downtime_records');
  const savedCfg = await IEDB.getMeta('oee_calc_config', null);
  assert.ok(savedLogs.some((x) => x.id === parsed1.records[0].id));
  assert.ok(savedDt.some((x) => x.id === parsed2.records[0].id));
  assert.equal(savedCfg.targetOee, 88);
});
