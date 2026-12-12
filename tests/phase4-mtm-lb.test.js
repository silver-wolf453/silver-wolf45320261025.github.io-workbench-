const test = require('node:test');
const assert = require('node:assert/strict');

const IEFormulas = require('../js/engines/ie-formulas.js');
const IEDB = require('../js/core/db.js');

test('IEFormulas: MTM/PTS 动作单元 TMU 汇总、同步动作归零与秒数换算', () => {
  const res = IEFormulas.calculatePtsScheme([
    { description: '抓取螺钉', code: 'USER-G1', tmuPerUnit: 20, frequency: 2, simultaneous: false },
    { description: '左手同步扶壳(内限)', code: 'USER-H1', tmuPerUnit: 15, frequency: 1, simultaneous: true },
    { description: '锁附', code: 'USER-F1', tmuPerUnit: 60, frequency: 1, simultaneous: false }
  ], { allowancePct: 15, allowanceMode: 'inner' });

  // 有效 TMU = 20*2 + 0 + 60*1 = 100 TMU
  assert.equal(res.totalTmu, 100);
  // 正常时间 = 100 * 0.036 = 3.6 秒
  assert.equal(res.normalTimeSec, 3.6);
  // 标准时间 = 3.6 * 1.15 = 4.14 秒
  assert.equal(res.standardTimeSec, 4.14);
  assert.equal(res.theoreticalUph, IEFormulas.round(3600 / 4.14, 2));
});

test('IEFormulas: PTS 多方案对比与合法 CSV 标准库导入解析', () => {
  const cmp = IEFormulas.comparePtsSchemes([
    { id: 's1', schemeName: '方案A(现状)', systemType: 'CUSTOM', allowancePct: 10, elements: [{ tmuPerUnit: 200, frequency: 1 }] },
    { id: 's2', schemeName: '方案B(改善)', systemType: 'CUSTOM', allowancePct: 10, elements: [{ tmuPerUnit: 150, frequency: 1 }] }
  ]);
  assert.equal(cmp.best.id, 's2');
  assert.equal(cmp.rows[1].deltaTmuFromBase, 50);
  assert.equal(cmp.rows[1].improvePctFromBase, 25);

  const csv = [
    'systemType,code,category,condition,distanceCm,tmu,description',
    'MTM-UAS,CUSTOM-A1,取放,简单抓取,20,25.5,企业自建标准示例',
    'MTM-UAS,,无效行,,0,-5,应被拦截'
  ].join('\n');
  const parsed = IEFormulas.parsePtsLibraryCsv(csv);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.records[0].code, 'CUSTOM-A1');
  assert.equal(parsed.records[0].tmu, 25.5);
});

test('IEFormulas: 产线平衡率(含多人混合工位)、瓶颈识别、产能模拟与改善对比', () => {
  const before = IEFormulas.calculateLineBalance([
    { stationNo: 'ST-01', operationName: '备料', cycleTimeSec: 30, headcount: 1 },
    { stationNo: 'ST-02', operationName: '主装配', cycleTimeSec: 50, headcount: 1 },
    { stationNo: 'ST-03', operationName: '测试', cycleTimeSec: 40, headcount: 1 }
  ], { workHoursPerDay: 8, targetDailyOutput: 720 }); // Takt = 28800/720 = 40s

  assert.equal(before.targetTaktSec, 40);
  assert.equal(before.bottleneckSec, 50);
  assert.equal(before.meetsTakt, false);
  assert.equal(before.totalHeadcount, 3);
  assert.equal(before.totalCtSec, 120);
  // LOB = 120 / (3 * 50) = 80%
  assert.equal(before.lobPct, 80);
  assert.equal(before.balanceLossPct, 20);
  assert.equal(before.uph, 72);
  assert.equal(before.dailyCapacity, 576);

  // 改善方案：ST-02 增加至 2 人（净节拍降为 25s），ST-03 成为新瓶颈 40s（满足 Takt 40s）
  const after = IEFormulas.calculateLineBalance([
    { stationNo: 'ST-01', operationName: '备料', cycleTimeSec: 30, headcount: 1 },
    { stationNo: 'ST-02', operationName: '主装配', cycleTimeSec: 50, headcount: 2 },
    { stationNo: 'ST-03', operationName: '测试', cycleTimeSec: 40, headcount: 1 }
  ], { workHoursPerDay: 8, targetDailyOutput: 720 });

  assert.equal(after.bottleneckSec, 40);
  assert.equal(after.meetsTakt, true);
  assert.equal(after.totalHeadcount, 4);
  // LOB = 120 / (4 * 40) = 75%
  assert.equal(after.lobPct, 75);
  assert.equal(after.uph, 90);
  assert.equal(after.dailyCapacity, 720);

  const cmp = IEFormulas.compareLineBalances(before, after);
  assert.equal(cmp.bottleneckDiffSec, 10);
  assert.equal(cmp.uphGainPct, 25);
  assert.equal(cmp.dailyOutputGain, 144);
});

test('IEDB: Phase 4 PTS 与产线平衡分表持久化与备份校验', async () => {
  IEDB._resetForTests();
  await IEDB.put('pts_libraries', { id: 'lib1', systemType: 'CUSTOM', code: 'C1', tmu: 18 });
  await IEDB.put('pts_analyses', { id: 'pa1', schemeName: '方案1', elements: [] });
  await IEDB.put('line_balances', { id: 'lb1', name: '总装一线', stations: [] });

  const backup = await IEDB.exportBackup(null);
  const check = IEDB.validateBackup(backup);
  assert.equal(check.valid, true);
  assert.equal(check.summary.pts_libraries, 1);
  assert.equal(check.summary.pts_analyses, 1);
  assert.equal(check.summary.line_balances, 1);
});
