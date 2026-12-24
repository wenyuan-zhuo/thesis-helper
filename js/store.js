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
 */
function upgradeDatabase(db, oldVersion, newVersion) {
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

export async function getAll(storeName) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
  });
}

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

export async function getCounts() {
  const snapshot = await exportSnapshot();
  return countRecordsByStore(snapshot);
}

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
 * 写入或更新单条业务记录，并同时标记“有未备份改动”。
 */
export async function putRecord(storeName, record) {
  if (storeName === 'secret' || !BACKUP_STORES.includes(storeName)) {
    throw makeStoreError(STRINGS.errors.saveFailed, 'invalid_store');
  }
  const db = await openDatabase();
  const nowIso = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const stores = storeName === 'meta' ? ['meta'] : [storeName, 'meta'];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(storeName).put(record);

    if (storeName !== 'meta' || record.id !== 'app_state') {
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
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
    tx.onabort = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });
}

/**
 * 删除单条业务记录，并标记“有未备份改动”。
 */
export async function deleteRecord(storeName, id) {
  if (storeName === 'secret' || !BACKUP_STORES.includes(storeName)) {
    throw makeStoreError(STRINGS.errors.saveFailed, 'invalid_store');
  }
  const db = await openDatabase();
  const nowIso = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const stores = storeName === 'meta' ? ['meta'] : [storeName, 'meta'];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(storeName).delete(id);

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
}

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

/**
 * 读取单独保存的钥匙（不进备份）
 */
export async function getSecret(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('secret', 'readonly');
    const req = tx.objectStore('secret').get(id);
    req.onsuccess = () => resolve(req.result ? req.result.value || '' : '');
    req.onerror = () => reject(makeStoreError(STRINGS.errors.dbOpenFailed, 'read_failed'));
  });
}

/**
 * 保存单独的钥匙（不进备份，也不触发“未备份改动”提醒）
 */
export async function putSecret(id, value) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('secret', 'readwrite');
    tx.objectStore('secret').put({
      id,
      value: String(value || '').trim(),
      updatedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });
}

/**
 * 清除单独保存的钥匙
 */
export async function deleteSecret(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('secret', 'readwrite');
    tx.objectStore('secret').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(makeStoreError(STRINGS.errors.saveFailed, 'save_failed'));
  });
}
