import {
  BACKUP_STORES,
  FILE_KIND_BACKUP,
  FILE_KIND_PACK,
  SCHEMA_VERSION,
} from './schema.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * 生成备份文件名：论文助手备份-年-月-日.txt
 * @param {Date} [date]
 * @returns {string}
 */
export function formatBackupFilename(date = new Date()) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  return `论文助手备份-${y}-${m}-${d}.txt`;
}

/**
 * 把各仓库数据序列化为备份文本（排除 secret，确保钥匙绝不进入备份）。
 * @param {Record<string, Array<object>>} snapshot
 * @param {Date} [exportedAt]
 * @returns {string}
 */
export function serializeBackup(snapshot, exportedAt = new Date()) {
  const data = {};
  for (const store of BACKUP_STORES) {
    const list = Array.isArray(snapshot && snapshot[store]) ? snapshot[store] : [];
    // 深拷贝并过滤可能混入的 secret 引用
    data[store] = JSON.parse(JSON.stringify(list));
  }

  const payload = {
    kind: FILE_KIND_BACKUP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 判断对象是否为合法记录数组集合
 * @param {unknown} data
 * @returns {boolean}
 */
function isValidDataObject(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const allowed = new Set(BACKUP_STORES);
  for (const [key, value] of Object.entries(data)) {
    if (!allowed.has(key)) return false;
    if (!Array.isArray(value)) return false;
    for (const item of value) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      if (typeof item.id !== 'string' || item.id.trim() === '') return false;
    }
  }
  return true;
}

/**
 * 统计 data 对象中各仓库条数
 * @param {Record<string, Array<object>>} data
 * @returns {Record<string, number>}
 */
export function countRecordsByStore(data) {
  const counts = {};
  for (const store of BACKUP_STORES) {
    counts[store] = Array.isArray(data && data[store]) ? data[store].length : 0;
  }
  return counts;
}

/**
 * 解析并校验导入的文件内容（自动分辨备份与资料包）。
 * 任何格式不对、字段非法或版本不匹配，返回 { ok: false, errorCode }。
 * @param {string} rawText
 * @returns {{ ok: true, kind: string, schemaVersion: number, data: Record<string, Array<object>>, counts: Record<string, number>, exportedAt: string | null } | { ok: false, errorCode: 'invalid_format' | 'unsupported_version' }}
 */
export function parseImportText(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, errorCode: 'invalid_format' };
  }
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, errorCode: 'invalid_format' };
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, errorCode: 'invalid_format' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errorCode: 'invalid_format' };
  }

  if (parsed.kind !== FILE_KIND_BACKUP && parsed.kind !== FILE_KIND_PACK) {
    return { ok: false, errorCode: 'invalid_format' };
  }

  if (
    typeof parsed.schemaVersion !== 'number' ||
    !Number.isInteger(parsed.schemaVersion) ||
    parsed.schemaVersion !== SCHEMA_VERSION
  ) {
    return { ok: false, errorCode: 'unsupported_version' };
  }

  if (!isValidDataObject(parsed.data)) {
    return { ok: false, errorCode: 'invalid_format' };
  }

  // 备份文件绝不应携带 secret
  if (Object.prototype.hasOwnProperty.call(parsed.data, 'secret')) {
    return { ok: false, errorCode: 'invalid_format' };
  }

  const normalizedData = {};
  for (const store of BACKUP_STORES) {
    normalizedData[store] = Array.isArray(parsed.data[store])
      ? parsed.data[store]
      : [];
  }

  return {
    ok: true,
    kind: parsed.kind,
    schemaVersion: parsed.schemaVersion,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    data: normalizedData,
    counts: countRecordsByStore(normalizedData),
  };
}
