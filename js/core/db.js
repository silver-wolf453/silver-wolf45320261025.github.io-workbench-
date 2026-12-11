/* IE Engineer Workbench - IndexedDB v2 分表事务引擎与全量备份恢复中心 (UMD) */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IEDB = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var DB_NAME = 'wb_ie_workbench_v2';
  var DB_VERSION = 1;
  var BACKUP_SCHEMA_VERSION = 2;
  var APP_NAME = 'IE Engineer Workbench';

  var STORE_DEFINITIONS = [
    { name: 'legacy_workspace', keyPath: 'id', indexes: [] },
    { name: 'master_products', keyPath: 'id', indexes: ['pn', 'category', 'lineName', 'legacyId'] },
    { name: 'master_stations', keyPath: 'id', indexes: ['code', 'workshop', 'lineName'] },
    { name: 'master_operations', keyPath: 'id', indexes: ['code', 'workshop', 'stationId'] },
    { name: 'std_times', keyPath: 'id', indexes: ['productId', 'version', 'status'] },
    { name: 'ecrs_projects', keyPath: 'id', indexes: ['productId', 'updatedAt'] },
    { name: 'pts_libraries', keyPath: 'id', indexes: ['systemType', 'code'] },
    { name: 'pts_analyses', keyPath: 'id', indexes: ['productId', 'schemeName'] },
    { name: 'sop_documents', keyPath: 'id', indexes: ['productId', 'version'] },
    { name: 'sop_blobs', keyPath: 'id', indexes: ['sopId'] },
    { name: 'line_balances', keyPath: 'id', indexes: ['productId', 'lineName'] },
    { name: 'production_logs', keyPath: 'id', indexes: ['date', 'lineName', 'shift'] },
    { name: 'downtime_records', keyPath: 'id', indexes: ['date', 'lineName', 'category'] },
    { name: 'video_studies', keyPath: 'id', indexes: ['productId', 'ecrsId'] },
    { name: 'system_meta', keyPath: 'key', indexes: [] }
  ];

  var DATA_STORE_NAMES = STORE_DEFINITIONS.map(function (s) { return s.name; });

  var _db = null;
  var _openPromise = null;
  var _memoryFallback = null;

  function isBrowserIdbAvailable() {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  }

  function ensureMemoryStore() {
    if (!_memoryFallback) {
      _memoryFallback = Object.create(null);
      DATA_STORE_NAMES.forEach(function (name) {
        _memoryFallback[name] = Object.create(null);
      });
    }
    return _memoryFallback;
  }

  function keyPathOf(storeName) {
    for (var i = 0; i < STORE_DEFINITIONS.length; i++) {
      if (STORE_DEFINITIONS[i].name === storeName) return STORE_DEFINITIONS[i].keyPath;
    }
    throw new Error('未知数据表: ' + storeName);
  }

  function deepClone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function open() {
    if (_db) return Promise.resolve(_db);
    if (_openPromise) return _openPromise;
    if (!isBrowserIdbAvailable()) {
      ensureMemoryStore();
      return Promise.resolve(null);
    }
    _openPromise = new Promise(function (resolve, reject) {
      var req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        _openPromise = null;
        reject(err);
        return;
      }
      req.onupgradeneeded = function () {
        var db = req.result;
        STORE_DEFINITIONS.forEach(function (def) {
          var store;
          if (!db.objectStoreNames.contains(def.name)) {
            store = db.createObjectStore(def.name, { keyPath: def.keyPath });
          } else {
            store = req.transaction.objectStore(def.name);
          }
          (def.indexes || []).forEach(function (idx) {
            if (!store.indexNames.contains(idx)) {
              store.createIndex(idx, idx, { unique: false });
            }
          });
        });
      };
      req.onsuccess = function () {
        _db = req.result;
        _db.onversionchange = function () {
          try { _db.close(); } catch (e) {}
          _db = null;
          _openPromise = null;
        };
        resolve(_db);
      };
      req.onerror = function () {
        _openPromise = null;
        reject(req.error || new Error('IndexedDB 打开失败'));
      };
      req.onblocked = function () {
        _openPromise = null;
        reject(new Error('IndexedDB 被其他标签页阻塞'));
      };
    });
    return _openPromise;
  }

  function runTx(storeName, mode, fn) {
    var kp = keyPathOf(storeName);
    return open().then(function (db) {
      if (!db) {
        var mem = ensureMemoryStore()[storeName];
        return Promise.resolve(fn(null, mem, kp));
      }
      return new Promise(function (resolve, reject) {
        var tx, result;
        try {
          tx = db.transaction(storeName, mode);
          var store = tx.objectStore(storeName);
          var req = fn(store, null, kp);
          if (req && typeof req.onsuccess !== 'undefined') {
            req.onsuccess = function () { result = req.result; };
          } else {
            result = req;
          }
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = tx.onabort = function () {
          reject(tx.error || new Error('数据库事务执行失败: ' + storeName));
        };
      });
    });
  }

  function getAll(storeName) {
    return runTx(storeName, 'readonly', function (store, mem) {
      if (!store) {
        return Object.keys(mem).map(function (k) { return deepClone(mem[k]); });
      }
      return store.getAll();
    }).then(function (rows) {
      return Array.isArray(rows) ? rows : [];
    });
  }

  function get(storeName, key) {
    return runTx(storeName, 'readonly', function (store, mem) {
      if (!store) return mem[key] !== undefined ? deepClone(mem[key]) : null;
      return store.get(key);
    }).then(function (val) {
      return val === undefined ? null : val;
    });
  }

  function put(storeName, record) {
    var kp = keyPathOf(storeName);
    if (!record || record[kp] === undefined || record[kp] === null || record[kp] === '') {
      return Promise.reject(new Error('写入失败：缺少主键 ' + kp));
    }
    var copy = deepClone(record);
    return runTx(storeName, 'readwrite', function (store, mem) {
      if (!store) {
        mem[copy[kp]] = copy;
        return copy[kp];
      }
      return store.put(copy);
    }).then(function () { return copy; });
  }

  function bulkPut(storeName, records) {
    var list = Array.isArray(records) ? records : [];
    if (!list.length) return Promise.resolve(0);
    var kp = keyPathOf(storeName);
    return open().then(function (db) {
      if (!db) {
        var mem = ensureMemoryStore()[storeName];
        list.forEach(function (item) {
          if (item && item[kp] != null && item[kp] !== '') mem[item[kp]] = deepClone(item);
        });
        return list.length;
      }
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        var store = tx.objectStore(storeName);
        var count = 0;
        list.forEach(function (item) {
          if (item && item[kp] != null && item[kp] !== '') {
            store.put(deepClone(item));
            count++;
          }
        });
        tx.oncomplete = function () { resolve(count); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('批量写入失败: ' + storeName)); };
      });
    });
  }

  function remove(storeName, key) {
    return runTx(storeName, 'readwrite', function (store, mem) {
      if (!store) {
        delete mem[key];
        return true;
      }
      return store.delete(key);
    }).then(function () { return true; });
  }

  function clear(storeName) {
    return runTx(storeName, 'readwrite', function (store, mem) {
      if (!store) {
        Object.keys(mem).forEach(function (k) { delete mem[k]; });
        return true;
      }
      return store.clear();
    }).then(function () { return true; });
  }

  function getMeta(key, fallback) {
    return get('system_meta', key).then(function (row) {
      return row && row.value !== undefined ? row.value : fallback;
    });
  }

  function setMeta(key, value) {
    return put('system_meta', { key: key, value: value, updatedAt: new Date().toISOString() });
  }

  function countAll() {
    var counts = {};
    return Promise.all(DATA_STORE_NAMES.map(function (name) {
      return getAll(name).then(function (rows) {
        counts[name] = rows.length;
      });
    })).then(function () { return counts; });
  }

  function estimateStorage() {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
      return navigator.storage.estimate().then(function (est) {
        return {
          usage: Number(est.usage) || 0,
          quota: Number(est.quota) || 0
        };
      }).catch(function () {
        return { usage: 0, quota: 0 };
      });
    }
    return Promise.resolve({ usage: 0, quota: 0 });
  }

  /* 将旧版 wb_full_state_v1 的 worktimeProducts 映射为 master_products 记录（纯函数，便于测试） */
  function mapLegacyWorktimeProducts(legacyState) {
    var list = legacyState && Array.isArray(legacyState.worktimeProducts) ? legacyState.worktimeProducts : [];
    var nowIso = new Date().toISOString();
    return list.filter(function (p) {
      return p && (p.pn || p.name);
    }).map(function (p) {
      var legacyId = String(p.id || p.pn || p.name);
      return {
        id: 'prod_legacy_' + legacyId.replace(/[^a-zA-Z0-9_-]/g, '_'),
        legacyId: legacyId,
        pn: String(p.pn || '').trim(),
        name: String(p.name || p.pn || '未命名产品').trim(),
        spec: String(p.spec || '').trim(),
        category: String(p.productCategory || p.projectCategory || '通用').trim(),
        lineName: String(p.workshop || '').trim(),
        standardWorkHours: Number(p.workHours) > 0 ? Number(p.workHours) : 8,
        status: String(p.productStatus || 'active'),
        version: String(p.version || 'V1.0'),
        notes: '从原标准工时模块自动同步',
        source: 'legacy_worktime',
        createdAt: p.createdAt || nowIso,
        updatedAt: p.updatedAt || nowIso
      };
    });
  }

  function migrateFromLegacyState(legacyState) {
    if (!legacyState || typeof legacyState !== 'object') {
      return Promise.resolve({ migratedProducts: 0, alreadyMigrated: false });
    }
    return getAll('master_products').then(function (existing) {
      var byLegacyId = Object.create(null);
      var byPn = Object.create(null);
      existing.forEach(function (item) {
        if (item.legacyId) byLegacyId[item.legacyId] = true;
        if (item.pn) byPn[item.pn.toLowerCase()] = true;
      });
      var candidates = mapLegacyWorktimeProducts(legacyState).filter(function (item) {
        if (byLegacyId[item.legacyId]) return false;
        if (item.pn && byPn[item.pn.toLowerCase()]) return false;
        return true;
      });
      return Promise.all([
        bulkPut('master_products', candidates),
        setMeta('legacy_migration_v1', {
          migratedAt: new Date().toISOString(),
          importedCount: candidates.length
        })
      ]).then(function () {
        return { migratedProducts: candidates.length, alreadyMigrated: candidates.length === 0 };
      });
    });
  }

  function computeChecksum(storesObj) {
    var str = JSON.stringify(storesObj || {});
    var hash = 2166136261;
    for (var i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    return 'fnv1a_' + hash.toString(16);
  }

  function exportBackup(legacyState) {
    var storesData = {};
    return Promise.all(DATA_STORE_NAMES.map(function (name) {
      return getAll(name).then(function (rows) {
        storesData[name] = rows;
      });
    })).then(function () {
      var exportedAt = new Date().toISOString();
      var payload = {
        appName: APP_NAME,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        dbName: DB_NAME,
        exportedAt: exportedAt,
        checksum: computeChecksum(storesData),
        stores: storesData,
        legacySnapshot: legacyState ? deepClone(legacyState) : null
      };
      return setMeta('lastBackupAt', exportedAt).then(function () {
        return payload;
      });
    });
  }

  function validateBackup(payload) {
    if (!payload || typeof payload !== 'object') {
      return { valid: false, error: '备份文件内容不是有效的 JSON 对象' };
    }
    if (payload.appName !== APP_NAME || typeof payload.schemaVersion !== 'number') {
      return { valid: false, error: '不是 IE Engineer Workbench 标准备份文件' };
    }
    if (!payload.stores || typeof payload.stores !== 'object') {
      return { valid: false, error: '备份文件缺少 stores 数据节点' };
    }
    if (payload.checksum && payload.checksum !== computeChecksum(payload.stores)) {
      return { valid: false, error: '备份文件校验和不匹配，文件可能已损坏或被手动篡改' };
    }
    var summary = {};
    var totalRecords = 0;
    for (var i = 0; i < DATA_STORE_NAMES.length; i++) {
      var name = DATA_STORE_NAMES[i];
      if (payload.stores[name] !== undefined && !Array.isArray(payload.stores[name])) {
        return { valid: false, error: '数据表 ' + name + ' 格式错误（应为数组）' };
      }
      var len = Array.isArray(payload.stores[name]) ? payload.stores[name].length : 0;
      summary[name] = len;
      totalRecords += len;
    }
    return {
      valid: true,
      exportedAt: payload.exportedAt || '',
      schemaVersion: payload.schemaVersion,
      totalRecords: totalRecords,
      hasLegacySnapshot: !!(payload.legacySnapshot && typeof payload.legacySnapshot === 'object'),
      summary: summary
    };
  }

  function importBackup(payload, mode) {
    var check = validateBackup(payload);
    if (!check.valid) return Promise.reject(new Error(check.error));
    var strategy = mode === 'merge' ? 'merge' : 'replace';
    var tasks = DATA_STORE_NAMES.map(function (name) {
      var rows = Array.isArray(payload.stores[name]) ? payload.stores[name] : [];
      if (strategy === 'replace') {
        return clear(name).then(function () {
          return bulkPut(name, rows);
        });
      }
      return bulkPut(name, rows);
    });
    return Promise.all(tasks).then(function () {
      return setMeta('lastRestoreAt', new Date().toISOString());
    }).then(function () {
      return {
        mode: strategy,
        restoredRecords: check.totalRecords,
        legacySnapshot: payload.legacySnapshot || null
      };
    });
  }

  function _resetForTests() {
    _db = null;
    _openPromise = null;
    _memoryFallback = null;
  }

  return {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    BACKUP_SCHEMA_VERSION: BACKUP_SCHEMA_VERSION,
    APP_NAME: APP_NAME,
    STORE_DEFINITIONS: STORE_DEFINITIONS,
    DATA_STORE_NAMES: DATA_STORE_NAMES,
    open: open,
    getAll: getAll,
    get: get,
    put: put,
    bulkPut: bulkPut,
    remove: remove,
    clear: clear,
    getMeta: getMeta,
    setMeta: setMeta,
    countAll: countAll,
    estimateStorage: estimateStorage,
    mapLegacyWorktimeProducts: mapLegacyWorktimeProducts,
    migrateFromLegacyState: migrateFromLegacyState,
    computeChecksum: computeChecksum,
    exportBackup: exportBackup,
    validateBackup: validateBackup,
    importBackup: importBackup,
    _resetForTests: _resetForTests
  };
});
