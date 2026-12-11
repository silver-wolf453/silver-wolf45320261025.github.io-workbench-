const test = require('node:test');
const assert = require('node:assert/strict');

const IEFormulas = require('../js/engines/ie-formulas.js');
const IEDB = require('../js/core/db.js');

test('IEFormulas: 多次测时解析与 IQR / 3σ / Grubbs 异常值识别', () => {
  // 含明显极端异常值 85.0
  const samples = [12.1, 12.3, 12.0, 12.4, 12.2, 12.5, 12.1, 12.3, 12.2, 12.4, 85.0];

  const iqrRes = IEFormulas.analyzeTimeObservations(samples, { method: 'iqr' });
  assert.equal(iqrRes.rawCount, 11);
  assert.equal(iqrRes.validCount, 10);
  assert.equal(iqrRes.outliers.length, 1);
  assert.equal(iqrRes.outliers[0].value, 85);
  assert.ok(iqrRes.stats.mean > 12.0 && iqrRes.stats.mean < 12.5);

  const grubbsRes = IEFormulas.analyzeTimeObservations(samples, { method: 'grubbs' });
  assert.equal(grubbsRes.outliers.length, 1);
  assert.equal(grubbsRes.outliers[0].value, 85);

  // 样本量足够多时 3σ 也能准确剔除极端异常值
  const bigSamples = Array(15).fill(10.0).concat([10.2, 9.8, 10.1, 9.9, 60.0]);
  const sigmaRes = IEFormulas.analyzeTimeObservations(bigSamples, { method: 'three_sigma' });
  assert.equal(sigmaRes.outliers.length, 1);
  assert.equal(sigmaRes.outliers[0].value, 60);

  // 人工剔除索引测试
  const manualRes = IEFormulas.analyzeTimeObservations('10, 12, 14', {
    method: 'none',
    manualExcludedIndices: [2]
  });
  assert.equal(manualRes.validCount, 2);
  assert.equal(manualRes.stats.mean, 11);
});

test('IEFormulas: 标准工时内乘法与外除法宽放口径及 UPH 计算', () => {
  // 观测平均 20s，评比 110% -> 正常时间 22s
  // 内乘法 15% 宽放 -> 22 * 1.15 = 25.3s
  const inner = IEFormulas.calculateStandardTime(20, 110, 15, 'inner');
  assert.equal(inner.normalTimeSec, 22);
  assert.equal(inner.standardTimeSec, 25.3);
  assert.equal(inner.theoreticalUph, IEFormulas.round(3600 / 25.3, 2));

  // 外除法 20% 宽放 -> 22 / (1 - 0.2) = 27.5s
  const outer = IEFormulas.calculateStandardTime(20, 110, 20, 'outer');
  assert.equal(outer.normalTimeSec, 22);
  assert.equal(outer.standardTimeSec, 27.5);
  assert.equal(outer.theoreticalUph, IEFormulas.round(3600 / 27.5, 2));

  // 外除法宽放 >= 99% 必须报错
  assert.throws(() => IEFormulas.calculateStandardTime(20, 100, 100, 'outer'), /必须小于/);
});

test('IEFormulas: ECRS 改善工时节省、分类统计、人力节省与经济收益核算', () => {
  const proj = {
    title: '电控总装 ECRS 改善',
    annualVolume: 100000,
    workHoursPerDay: 8,
    workDaysPerYear: 250,
    hourlyWage: 40,
    investCost: 12000,
    steps: [
      { stepName: '去除多余撕膜', beforeSec: 12, ecrsType: 'E', afterSec: 5 }, // E 类强制归 0
      { stepName: '双轴电批合并锁附', beforeSec: 28, ecrsType: 'C', afterSec: 16 },
      { stepName: '防呆治具简化定位', beforeSec: 20, ecrsType: 'S', afterSec: 14 },
      { stepName: '终检保持', beforeSec: 10, ecrsType: 'K', afterSec: 10 }
    ]
  };

  const m = IEFormulas.calculateEcrsMetrics(proj);
  assert.equal(m.totalBeforeSec, 70);
  assert.equal(m.totalAfterSec, 40);
  assert.equal(m.savedSec, 30);
  assert.equal(m.improvePct, 42.86);
  assert.equal(m.byCategory.E.savedSec, 12);
  assert.equal(m.byCategory.C.savedSec, 12);
  assert.equal(m.byCategory.S.savedSec, 6);
  assert.equal(m.byCategory.K.savedSec, 0);

  // 年节省工时 = 30s * 100000 / 3600 = 833.33 小时
  assert.equal(m.annualSavedHours, 833.33);
  // 年化收益 = 833.3333... * 40 = 33333.33 元
  assert.equal(m.annualSavingsCost, 33333.33);
  // 净收益 = 33333.33 - 12000 = 21333.33 元
  assert.equal(m.netAnnualBenefit, 21333.33);
  // 投资回收期 = 12000 / (33333.33 / 12) = 4.32 月
  assert.equal(m.paybackMonths, 4.32);
});

test('IEDB: Phase 3 标准工时与 ECRS 分表持久化及全量备份恢复', async () => {
  IEDB._resetForTests();
  await IEDB.put('std_times', {
    id: 'st_test_1',
    operationName: '主板锁附',
    standardTimeSec: 25.3,
    version: 'V1.0'
  });
  await IEDB.put('ecrs_projects', {
    id: 'ecrs_test_1',
    title: '主板装配 ECRS',
    steps: [{ stepName: '去撕膜', beforeSec: 10, ecrsType: 'E', afterSec: 0 }]
  });

  const backup = await IEDB.exportBackup(null);
  const check = IEDB.validateBackup(backup);
  assert.equal(check.valid, true);
  assert.equal(check.summary.std_times, 1);
  assert.equal(check.summary.ecrs_projects, 1);

  await IEDB.clear('std_times');
  await IEDB.clear('ecrs_projects');
  await IEDB.importBackup(backup, 'replace');

  assert.equal((await IEDB.getAll('std_times')).length, 1);
  assert.equal((await IEDB.getAll('ecrs_projects')).length, 1);
});
