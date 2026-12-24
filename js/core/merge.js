import { BACKUP_STORES, BACKUP_REMIND_MS, CONTENT_STORES } from './schema.js';

/**
 * 规范化 DOI，便于判重（去前缀、转小写、去首尾空格）
 * @param {unknown} doi
 * @returns {string}
 */
export function normalizeDoi(doi) {
  if (typeof doi !== 'string') return '';
  return doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/, '')
    .trim();
}

/**
 * 规范化题名，便于判重（转小写、折叠空白、去掉常见标点差异）
 * @param {unknown} title
 * @returns {string}
 */
export function normalizeTitle(title) {
  if (typeof title !== 'string') return '';
  return title
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[，。！？、；：“”‘’（）()《》〈〉,.!?;:"'[\]{}\-—_]/g, '')
    .trim();
}

/**
 * 将资料包合入现有数据：
 * - 只补进缺少的内容
 * - 清单项（item）按 id 判重，已存在（尤其已打勾 done/checked）的一律不覆盖
 * - 文献（ref）按 DOI 或题名判重（同时兼容 id 判重），已存在（尤其已核实 verified）的一律不覆盖
 * - 其他仓库按 id 判重，已存在的不覆盖
 * @param {Record<string, Array<object>>} existing
 * @param {Record<string, Array<object>>} packData
 * @returns {{ merged: Record<string, Array<object>>, addedCounts: Record<string, number>, skippedCounts: Record<string, number>, totalAdded: number, totalSkipped: number }}
 */
export function mergePackData(existing, packData) {
  const merged = {};
  const addedCounts = {};
  const skippedCounts = {};
  let totalAdded = 0;
  let totalSkipped = 0;

  for (const store of BACKUP_STORES) {
    const currentList = Array.isArray(existing && existing[store])
      ? existing[store].map((r) => ({ ...r }))
      : [];
    const incomingList = Array.isArray(packData && packData[store])
      ? packData[store]
      : [];

    const existingIds = new Set(currentList.map((r) => r.id));
    const existingDois = new Set();
    const existingTitles = new Set();

    if (store === 'ref') {
      for (const r of currentList) {
        const d = normalizeDoi(r.doi);
        if (d) existingDois.add(d);
        const t = normalizeTitle(r.title);
        if (t) existingTitles.add(t);
      }
    }

    let added = 0;
    let skipped = 0;

    for (const incoming of incomingList) {
      if (!incoming || typeof incoming !== 'object' || !incoming.id) {
        skipped += 1;
        continue;
      }

      if (store === 'ref') {
        const d = normalizeDoi(incoming.doi);
        const t = normalizeTitle(incoming.title);
        const isDup =
          existingIds.has(incoming.id) ||
          (d !== '' && existingDois.has(d)) ||
          (t !== '' && existingTitles.has(t));
        if (isDup) {
          skipped += 1;
          continue;
        }
        currentList.push({ ...incoming });
        existingIds.add(incoming.id);
        if (d) existingDois.add(d);
        if (t) existingTitles.add(t);
        added += 1;
      } else {
        if (existingIds.has(incoming.id)) {
          skipped += 1;
          continue;
        }
        currentList.push({ ...incoming });
        existingIds.add(incoming.id);
        added += 1;
      }
    }

    merged[store] = currentList;
    addedCounts[store] = added;
    skippedCounts[store] = skipped;
    totalAdded += added;
    totalSkipped += skipped;
  }

  return { merged, addedCounts, skippedCounts, totalAdded, totalSkipped };
}

/**
 * 判断当前是否还没有任何业务数据
 * @param {Record<string, number>} counts
 * @returns {boolean}
 */
export function isDatasetEmpty(counts) {
  if (!counts || typeof counts !== 'object') return true;
  return CONTENT_STORES.every((store) => (counts[store] || 0) === 0);
}

/**
 * 判断是否需要提醒备份：超过 7 天没备份，且有未备份的改动
 * @param {{ lastBackupAt?: string | null, lastModifiedAt?: string | null, hasChangesSinceBackup?: boolean }} metaState
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function shouldRemindBackup(metaState, nowMs = Date.now()) {
  if (!metaState) return false;
  const hasChanges = Boolean(metaState.hasChangesSinceBackup);
  if (!hasChanges) return false;

  const lastBackupStr = metaState.lastBackupAt;
  if (!lastBackupStr) {
    const firstModStr = metaState.lastModifiedAt;
    if (!firstModStr) return false;
    const firstModMs = Date.parse(firstModStr);
    if (Number.isNaN(firstModMs)) return false;
    return nowMs - firstModMs > BACKUP_REMIND_MS;
  }

  const lastBackupMs = Date.parse(lastBackupStr);
  if (Number.isNaN(lastBackupMs)) return false;
  return nowMs - lastBackupMs > BACKUP_REMIND_MS;
}
