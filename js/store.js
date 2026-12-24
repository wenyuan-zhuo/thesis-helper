import { BACKUP_STORES, DB_NAME, DB_VERSION, STORE_NAMES } from './core/schema.js';
import { countRecordsByStore } from './core/backup.js';
import { mergePackData } from './core/merge.js';
import { STRINGS } from './strings.js';

let dbPromise = null;

function makeStoreError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * 数据库版本升级入口：只建缺少的仓库，绝不删除现有数据。
 * @param {IDBDatabase} db
 * @param {number} oldVersion
 * @param {number} newVersion
 */
function upgradeDatabase(db, oldVersion, newVersion) {
  // 预留后续版本迁移分支（oldVersion < 2 等）
  void oldVersion;
  void newVersion;
  for (const name of STORE_NAMES) {
    if (!db.objectStoreNames.contains(name)) {
      db.createObjectStore(name, { keyPath: 'id' });
    }
  }
}

/**
 * 打开 IndexedDB。打不开时抛大白话错误，绝不静默清空。
 * @returns {Promise<IDBDatabase>}
 */
export function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(makeStoreError(STRINGS.errors.dbUnavailable, 'db_unavailable'));
      return;
    }

    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'db_open_failed'));
      return;
    }

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      upgradeDatabase(db, event.oldVersion, event.newVersion);
    };

    req.onblocked = () => {
      reject(makeStoreError(STRINGS.errors.dbBlocked, 'db_blocked'));
    };

    req.onerror = () => {
      reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'db_open_failed'));
    };

    req.onsuccess = (event) => {
      const db = event.target.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
  });

  dbPromise.catch(() => {
    dbPromise = null;
  });

  return dbPromise;
}

/**
 * 读取指定仓库的全部记录
 * @param {string} storeName
 * @returns {Promise<Array<object>>}
 */
export async function getAll(storeName) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
  });
}

/**
 * 读取全部业务仓库快照（不含 secret）
 * @returns {Promise<Record<string, Array<object>>>}
 */
export async function exportSnapshot() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BACKUP_STORES, 'readonly');
    const snapshot = {};
    let pending = BACKUP_STORES.length;

    for (const name of BACKUP_STORES) {
      const req = tx.objectStore(name).getAll();
      req.onsuccess = () => {
        snapshot[name] = Array.isArray(req.result) ? req.result : [];
        pending -= 1;
        if (pending === 0) resolve(snapshot);
      };
      req.onerror = () => {
        reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
      };
    }

    tx.onerror = () => reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
  });
}

/**
 * 获取各类数据条数（不含 secret）
 * @returns {Promise<Record<string, number>>}
 */
export async function getCounts() {
  const snapshot = await exportSnapshot();
  return countRecordsByStore(snapshot);
}

/**
 * 读取单条 meta 状态
 * @param {string} id
 * @returns {Promise<object | null>}
 */
export async function getMeta(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
  });
}

/**
 * 记录一次成功备份时间，清除“有未备份改动”标记
 * @param {Date} [at]
 */
export async function markBackupDone(at = new Date()) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    const getReq = store.get('app_state');
    getReq.onsuccess = () => {
      const prev = getReq.result || { id: 'app_state' };
      store.put({
        ...prev,
        id: 'app_state',
        lastBackupAt: at.toISOString(),
        hasChangesSinceBackup: false,
      });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });
}

/**
 * 使用备份整体覆盖业务仓库（不碰 secret）。
 * 整个过程在一个事务中完成，失败自动回滚。
 * @param {Record<string, Array<object>>} backupData
 */
export async function replaceWithBackup(backupData) {
  const db = await openDatabase();
  const nowIso = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BACKUP_STORES, 'readwrite');
    for (const name of BACKUP_STORES) {
      const store = tx.objectStore(name);
      store.clear();
      const list = Array.isArray(backupData[name]) ? backupData[name] : [];
      for (const record of list) {
        store.put(record);
      }
    }
    // 恢复备份后记录当前备份时间，避免刚恢复就弹出“超过 7 天没备份”
    tx.objectStore('meta').put({
      id: 'app_state',
      lastBackupAt: nowIso,
      lastModifiedAt: nowIso,
      hasChangesSinceBackup: false,
    });

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
    tx.onabort = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });
}

/**
 * 将资料包合入现有数据（只补缺少的，不覆盖已打勾/已核实记录）。
 * @param {Record<string, Array<object>>} packData
 */
export async function importPackMerge(packData) {
  const existing = await exportSnapshot();
  const result = mergePackData(existing, packData);

  if (result.totalAdded === 0) {
    return result;
  }

  const db = await openDatabase();
  const nowIso = new Date().toISOString();

  await new Promise((resolve, reject) => {
    const tx = db.transaction(BACKUP_STORES, 'readwrite');
    for (const name of BACKUP_STORES) {
      const store = tx.objectStore(name);
      const list = result.merged[name] || [];
      for (const record of list) {
        store.put(record);
      }
    }

    const metaStore = tx.objectStore('meta');
    const getReq = metaStore.get('app_state');
    getReq.onsuccess = () => {
      const prev = getReq.result || { id: 'app_state' };
      metaStore.put({
        ...prev,
        id: 'app_state',
        lastModifiedAt: nowIso,
        hasChangesSinceBackup: true,
      });
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
    tx.onabort = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });

  return result;
}
