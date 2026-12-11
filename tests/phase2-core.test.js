const test = require('node:test');
const assert = require('node:assert/strict');

const IEEventBus = require('../js/core/event-bus.js');
const IEDB = require('../js/core/db.js');
const IEMasterData = require('../js/core/master-data.js');

test('IEEventBus: 订阅、发布、一次性监听与取消订阅', () => {
  IEEventBus.clear();
  const received = [];
  const off = IEEventBus.on('test:evt', (p) => received.push(p));
  IEEventBus.once('test:evt', (p) => received.push('once:' + p));

  assert.equal(IEEventBus.emit('test:evt', 'A'), 2);
  assert.equal(IEEventBus.emit('test:evt', 'B'), 1);
  off();
  assert.equal(IEEventBus.emit('test:evt', 'C'), 0);
  assert.deepEqual(received, ['A', 'once:A', 'B']);
});

test('IEDB: 15张分表定义与旧版 worktimeProducts 无损迁移及幂等去重', async () => {
  IEDB._resetForTests();
  assert.equal(IEDB.DATA_STORE_NAMES.length, 15);
  assert.ok(IEDB.DATA_STORE_NAMES.includes('master_products'));
  assert.ok(IEDB.DATA_STORE_NAMES.includes('sop_blobs'));

  const legacyState = {
    tasks: [{ id: 't1', title: '保留任务' }],
    worktimeProducts: [
      { id: 'wt-1', pn: 'PN-1001', name: '控制器总成', spec: '24V', workHours: 10, version: 'V1.2' },
      { id: 'wt-2', pn: 'PN-1002', name: '线束组件', spec: '2m', workHours: 8 }
    ]
  };

  const first = await IEDB.migrateFromLegacyState(legacyState);
  assert.equal(first.migratedProducts, 2);

  // 再次迁移应幂等去重，不产生重复记录
  const second = await IEDB.migrateFromLegacyState(legacyState);
  assert.equal(second.migratedProducts, 0);

  const products = await IEDB.getAll('master_products');
  assert.equal(products.length, 2);
  assert.equal(products.find((p) => p.pn === 'PN-1001').standardWorkHours, 10);
});

test('IEMasterData: 产品、工位、标准工序 CRUD、唯一性校验与 CSV 导出', async () => {
  IEDB._resetForTests();
  await IEMasterData.loadAll();

  const prod = await IEMasterData.saveProduct({
    pn: 'MTR-2026',
    name: '伺服驱动器,标准版',
    spec: '400W',
    category: '电控',
    lineName: '总装一线',
    standardWorkHours: 8.5
  });
  assert.equal(prod.pn, 'MTR-2026');
  assert.equal(IEMasterData.getActiveProduct().id, prod.id);

  // 料号重复应拒绝
  await assert.rejects(
    () => IEMasterData.saveProduct({ pn: 'mtr-2026', name: '重复料号' }),
    /料号已存在/
  );

  const station = await IEMasterData.saveStation({
    code: 'ST-01',
    name: '主板装配工位',
    workshop: '装配一车间',
    lineName: '总装一线',
    headcount: 2,
    targetTaktSec: 45
  });
  assert.equal(station.code, 'ST-01');

  const op = await IEMasterData.saveOperation({
    code: 'OP-010',
    name: '主板锁附',
    workshop: '装配一车间',
    stationId: station.id,
    opType: '装配',
    refCtSec: 38.5
  });
  assert.equal(op.stationId, station.id);

  const csv = IEMasterData.toCsv(['料号', '名称'], [[prod.pn, prod.name]]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"伺服驱动器,标准版"'));
});

test('IEDB: 全量 JSON 备份导出、FNV-1a 校验和防篡改及覆盖/合并恢复', async () => {
  IEDB._resetForTests();
  await IEMasterData.loadAll();
  await IEMasterData.saveProduct({ pn: 'BKP-01', name: '备份测试产品' });
  await IEMasterData.saveStation({ code: 'ST-B1', name: '测试工位' });

  const backup = await IEDB.exportBackup({ tasks: [{ id: 't1' }], projects: [] });
  const validCheck = IEDB.validateBackup(backup);
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.hasLegacySnapshot, true);
  assert.equal(validCheck.summary.master_products, 1);
  assert.equal(validCheck.summary.master_stations, 1);

  // 篡改内容后校验和必须报错
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.stores.master_products[0].name = '被篡改';
  const badCheck = IEDB.validateBackup(tampered);
  assert.equal(badCheck.valid, false);
  assert.match(badCheck.error, /校验和不匹配/);

  // 清空后覆盖恢复
  await IEDB.clear('master_products');
  await IEDB.clear('master_stations');
  assert.equal((await IEDB.getAll('master_products')).length, 0);

  const restored = await IEDB.importBackup(backup, 'replace');
  assert.equal(restored.mode, 'replace');
  assert.equal((await IEDB.getAll('master_products')).length, 1);
  assert.equal((await IEDB.getAll('master_stations')).length, 1);
});
