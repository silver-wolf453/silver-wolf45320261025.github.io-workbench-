/* IE Engineer Workbench - 统一主数据中心服务 (UMD)
   管理共享基础数据：产品型号、车间/工位、标准工序库与当前激活上下文 */
(function (root, factory) {
  var db = typeof module === 'object' && module.exports ? require('./db.js') : root.IEDB;
  var bus = typeof module === 'object' && module.exports ? require('./event-bus.js') : root.IEEventBus;
  var api = factory(db, bus);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IEMasterData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (IEDB, IEEventBus) {
  var _cache = {
    products: [],
    stations: [],
    operations: [],
    activeProductId: '',
    activeLine: ''
  };

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function trimText(val, maxLen) {
    var s = String(val == null ? '' : val).trim();
    return maxLen ? s.slice(0, maxLen) : s;
  }

  function positiveNum(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : (fallback || 0);
  }

  /* ---------- 数据规范化与校验 ---------- */
  function normalizeProduct(input) {
    var pn = trimText(input && input.pn, 80);
    var name = trimText(input && input.name, 120);
    if (!pn && !name) throw new Error('产品料号和产品名称不能同时为空');
    var nowIso = new Date().toISOString();
    return {
      id: trimText(input && input.id, 80) || uid('prod'),
      legacyId: trimText(input && input.legacyId, 80) || '',
      pn: pn || name,
      name: name || pn,
      spec: trimText(input && input.spec, 160),
      category: trimText(input && input.category, 60) || '通用',
      lineName: trimText(input && input.lineName, 80),
      standardWorkHours: positiveNum(input && input.standardWorkHours, 8) || 8,
      status: trimText(input && input.status, 30) || 'active',
      version: trimText(input && input.version, 30) || 'V1.0',
      notes: trimText(input && input.notes, 400),
      source: trimText(input && input.source, 40) || 'manual',
      createdAt: (input && input.createdAt) || nowIso,
      updatedAt: nowIso
    };
  }

  function normalizeStation(input) {
    var code = trimText(input && input.code, 60);
    var name = trimText(input && input.name, 120);
    if (!code) throw new Error('工位编号不能为空');
    if (!name) throw new Error('工位名称不能为空');
    var nowIso = new Date().toISOString();
    return {
      id: trimText(input && input.id, 80) || uid('st'),
      code: code,
      name: name,
      workshop: trimText(input && input.workshop, 80) || '默认车间',
      lineName: trimText(input && input.lineName, 80) || '默认产线',
      headcount: Math.max(0, Math.round(positiveNum(input && input.headcount, 1))),
      equipment: trimText(input && input.equipment, 160),
      targetTaktSec: positiveNum(input && input.targetTaktSec, 0),
      notes: trimText(input && input.notes, 400),
      createdAt: (input && input.createdAt) || nowIso,
      updatedAt: nowIso
    };
  }

  function normalizeOperation(input) {
    var code = trimText(input && input.code, 60);
    var name = trimText(input && input.name, 120);
    if (!name) throw new Error('工序名称不能为空');
    var nowIso = new Date().toISOString();
    return {
      id: trimText(input && input.id, 80) || uid('op'),
      code: code || ('OP-' + String(Date.now()).slice(-4)),
      name: name,
      workshop: trimText(input && input.workshop, 80),
      stationId: trimText(input && input.stationId, 80),
      opType: trimText(input && input.opType, 40) || '装配',
      refCtSec: positiveNum(input && input.refCtSec, 0),
      notes: trimText(input && input.notes, 400),
      createdAt: (input && input.createdAt) || nowIso,
      updatedAt: nowIso
    };
  }

  /* ---------- 加载与缓存 ---------- */
  function loadAll() {
    return Promise.all([
      IEDB.getAll('master_products'),
      IEDB.getAll('master_stations'),
      IEDB.getAll('master_operations'),
      IEDB.getMeta('activeProductId', ''),
      IEDB.getMeta('activeLine', '')
    ]).then(function (res) {
      _cache.products = res[0].sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      _cache.stations = res[1].sort(function (a, b) {
        return String(a.code || '').localeCompare(String(b.code || ''));
      });
      _cache.operations = res[2].sort(function (a, b) {
        return String(a.code || '').localeCompare(String(b.code || ''));
      });
      _cache.activeProductId = res[3] || (_cache.products[0] ? _cache.products[0].id : '');
      _cache.activeLine = res[4] || '';
      return getSnapshot();
    });
  }

  function getSnapshot() {
    return {
      products: _cache.products.slice(),
      stations: _cache.stations.slice(),
      operations: _cache.operations.slice(),
      activeProductId: _cache.activeProductId,
      activeLine: _cache.activeLine
    };
  }

  function getActiveProduct() {
    if (!_cache.activeProductId) return null;
    for (var i = 0; i < _cache.products.length; i++) {
      if (_cache.products[i].id === _cache.activeProductId) return _cache.products[i];
    }
    return null;
  }

  function setActiveProduct(productId) {
    _cache.activeProductId = productId || '';
    return IEDB.setMeta('activeProductId', _cache.activeProductId).then(function () {
      var prod = getActiveProduct();
      if (IEEventBus) IEEventBus.emit('context:productChanged', { productId: _cache.activeProductId, product: prod });
      return prod;
    });
  }

  /* ---------- CRUD ---------- */
  function saveProduct(input) {
    var record = normalizeProduct(input);
    var duplicate = _cache.products.find(function (p) {
      return p.id !== record.id && p.pn && record.pn && p.pn.toLowerCase() === record.pn.toLowerCase();
    });
    if (duplicate) {
      return Promise.reject(new Error('料号已存在：' + record.pn));
    }
    return IEDB.put('master_products', record).then(function (saved) {
      return loadAll().then(function () {
        if (!_cache.activeProductId) return setActiveProduct(saved.id).then(function () { return saved; });
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'products', record: saved });
        return saved;
      });
    });
  }

  function deleteProduct(id) {
    return IEDB.remove('master_products', id).then(function () {
      var wasActive = _cache.activeProductId === id;
      return loadAll().then(function () {
        if (wasActive) {
          return setActiveProduct(_cache.products[0] ? _cache.products[0].id : '');
        }
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'products', deletedId: id });
      });
    });
  }

  function saveStation(input) {
    var record = normalizeStation(input);
    var duplicate = _cache.stations.find(function (s) {
      return s.id !== record.id && s.code.toLowerCase() === record.code.toLowerCase();
    });
    if (duplicate) {
      return Promise.reject(new Error('工位编号已存在：' + record.code));
    }
    return IEDB.put('master_stations', record).then(function (saved) {
      return loadAll().then(function () {
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'stations', record: saved });
        return saved;
      });
    });
  }

  function deleteStation(id) {
    return IEDB.remove('master_stations', id).then(function () {
      return loadAll().then(function () {
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'stations', deletedId: id });
      });
    });
  }

  function saveOperation(input) {
    var record = normalizeOperation(input);
    return IEDB.put('master_operations', record).then(function (saved) {
      return loadAll().then(function () {
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'operations', record: saved });
        return saved;
      });
    });
  }

  function deleteOperation(id) {
    return IEDB.remove('master_operations', id).then(function () {
      return loadAll().then(function () {
        if (IEEventBus) IEEventBus.emit('master:changed', { entity: 'operations', deletedId: id });
      });
    });
  }

  /* ---------- CSV 导出工具 ---------- */
  function csvCell(val) {
    var s = String(val == null ? '' : val);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(headers, rows) {
    var lines = [headers.map(csvCell).join(',')];
    rows.forEach(function (row) {
      lines.push(row.map(csvCell).join(','));
    });
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    normalizeProduct: normalizeProduct,
    normalizeStation: normalizeStation,
    normalizeOperation: normalizeOperation,
    loadAll: loadAll,
    getSnapshot: getSnapshot,
    getActiveProduct: getActiveProduct,
    setActiveProduct: setActiveProduct,
    saveProduct: saveProduct,
    deleteProduct: deleteProduct,
    saveStation: saveStation,
    deleteStation: deleteStation,
    saveOperation: saveOperation,
    deleteOperation: deleteOperation,
    toCsv: toCsv
  };
});
