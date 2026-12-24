// S2 进度与下一步纯逻辑（不含任何个人题目、日期或阈值，全部从导入的数据中读取）

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 解析 YYYY-MM-DD 为 UTC 当日零点毫秒数；无效返回 null
 * @param {unknown} str
 * @returns {number | null}
 */
export function parseIsoDate(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  if (!ISO_DATE_RE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime();
}

/**
 * 格式化本地日期为 YYYY-MM-DD
 * @param {Date} [date]
 * @returns {string}
 */
export function formatDateLocal(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 计算两个 YYYY-MM-DD 日期之间的天数差（to - from）
 * @param {string} fromStr
 * @param {string} toStr
 * @returns {number | null}
 */
export function diffDays(fromStr, toStr) {
  const a = parseIsoDate(fromStr);
  const b = parseIsoDate(toStr);
  if (a === null || b === null) return null;
  return Math.round((b - a) / DAY_MS);
}

/**
 * 解析网址参数 ?today=YYYY-MM-DD
 * @param {string} searchStr
 * @param {Date} [now]
 * @returns {{ todayStr: string, isOverride: boolean }}
 */
export function resolveToday(searchStr = '', now = new Date()) {
  try {
    const params = new URLSearchParams(searchStr || '');
    const candidate = params.get('today');
    if (candidate && parseIsoDate(candidate) !== null) {
      return { todayStr: candidate.trim(), isOverride: true };
    }
  } catch {
    // 忽略异常查询串
  }
  return { todayStr: formatDateLocal(now), isOverride: false };
}

/**
 * 计算距离上次备份的天数；从未备份返回 null
 * @param {{ lastBackupAt?: string | null } | null} metaState
 * @param {string} todayStr
 * @returns {number | null}
 */
export function daysSinceBackup(metaState, todayStr) {
  if (!metaState || !metaState.lastBackupAt) return null;
  const dt = new Date(metaState.lastBackupAt);
  if (Number.isNaN(dt.getTime())) return null;
  const backupDateStr = formatDateLocal(dt);
  const diff = diffDays(backupDateStr, todayStr);
  return diff !== null && diff >= 0 ? diff : 0;
}

/**
 * 计算距离答辩日还有多少天（负值表示已过）
 * @param {string | null | undefined} defenseDateStr
 * @param {string} todayStr
 * @returns {number | null}
 */
export function daysUntilDefense(defenseDateStr, todayStr) {
  if (!defenseDateStr) return null;
  return diffDays(todayStr, defenseDateStr);
}

/**
 * 统计待核实文献数量
 * @param {Array<object>} refs
 * @returns {number}
 */
export function countPendingRefs(refs = []) {
  if (!Array.isArray(refs)) return 0;
  return refs.filter((r) => r && !r.verified).length;
}

/**
 * 比较阶段排序值
 */
function sortByOrderAndId(a, b) {
  const oa = typeof a.order === 'number' ? a.order : 9999;
  const ob = typeof b.order === 'number' ? b.order : 9999;
  if (oa !== ob) return oa - ob;
  return String(a.id || '').localeCompare(String(b.id || ''), 'zh-CN', { numeric: true });
}

/**
 * 判断某阶段是否已完成（本阶段有清单项且全部已打勾）
 * @param {string} stageId
 * @param {Array<object>} items
 * @returns {boolean}
 */
export function isStageComplete(stageId, items = []) {
  const list = Array.isArray(items) ? items.filter((it) => it && it.stageId === stageId) : [];
  if (list.length === 0) return false;
  return list.every((it) => Boolean(it.done));
}

/**
 * 检查招募检查点：
 * - 若今天 >= fromDate 且 第一次到场人数 < minFirstAttended 则命中
 * - 多条同时命中时取后者（按 fromDate 升序排列后取最后一条）
 * @param {Array<{ fromDate: string, minFirstAttended: number, message: string }>} checkpoints
 * @param {number} firstAttended
 * @param {string} todayStr
 * @returns {{ fromDate: string, minFirstAttended: number, message: string } | null}
 */
export function checkRecruitCheckpoints(checkpoints = [], firstAttended = 0, todayStr) {
  if (!Array.isArray(checkpoints) || checkpoints.length === 0) return null;
  const todayMs = parseIsoDate(todayStr);
  if (todayMs === null) return null;
  const count = Number.isFinite(Number(firstAttended)) ? Number(firstAttended) : 0;

  const sorted = [...checkpoints].sort((a, b) => {
    const am = parseIsoDate(a.fromDate) ?? 0;
    const bm = parseIsoDate(b.fromDate) ?? 0;
    return am - bm;
  });

  let matched = null;
  for (const cp of sorted) {
    const cpMs = parseIsoDate(cp.fromDate);
    if (cpMs === null) continue;
    if (todayMs >= cpMs && count < Number(cp.minFirstAttended)) {
      matched = cp;
    }
  }
  return matched;
}

/**
 * 从 meta 数组里按 id 查记录
 */
function findMeta(metaList, id) {
  if (!Array.isArray(metaList)) return null;
  return metaList.find((m) => m && m.id === id) || null;
}

/**
 * 从 recruit 数组中读取第一次到场人数
 */
export function getFirstAttendedCount(recruitList = []) {
  if (!Array.isArray(recruitList)) return 0;
  const stats = recruitList.find((r) => r && r.id === 'recruit_stats');
  if (!stats) return 0;
  const n = Number(stats.firstAttended);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/**
 * 计算“下一步”五栏结果：主任务｜具体步骤｜完成标准｜最大风险｜要问导师的问题
 * @param {Record<string, Array<object>>} data
 * @param {string} todayStr
 */
export function nextStep(data, todayStr) {
  const stages = Array.isArray(data && data.stage) ? [...data.stage].sort(sortByOrderAndId) : [];
  const stageMap = new Map(stages.map((s) => [s.id, s]));
  const items = Array.isArray(data && data.item) ? [...data.item] : [];
  const blockers = Array.isArray(data && data.blocker) ? data.blocker : [];
  const questions = Array.isArray(data && data.question) ? data.question : [];
  const recruit = Array.isArray(data && data.recruit) ? data.recruit : [];
  const rulesConfig = findMeta(data && data.meta, 'rules_config') || {};

  // 按阶段顺序和编号顺序排列所有清单项
  const sortedItems = items.sort((a, b) => {
    const sa = stageMap.get(a.stageId);
    const sb = stageMap.get(b.stageId);
    const oa = sa && typeof sa.order === 'number' ? sa.order : 9999;
    const ob = sb && typeof sb.order === 'number' ? sb.order : 9999;
    if (oa !== ob) return oa - ob;
    return sortByOrderAndId(a, b);
  });

  // 默认主任务：第一个未打勾项
  let mainTask = sortedItems.find((it) => it && !it.done) || null;
  let isPriorityOverride = false;

  // 例外规则：今天 >= priorityFromDate 且 priorityItemId 未打勾 -> 主任务切为该项
  const priorityItemId = rulesConfig.priorityItemId;
  const priorityFromDate = rulesConfig.priorityFromDate;
  const priorityItem = priorityItemId
    ? sortedItems.find((it) => it && it.id === priorityItemId) || null
    : null;

  if (priorityItem && !priorityItem.done && priorityFromDate) {
    const diff = diffDays(priorityFromDate, todayStr);
    if (diff !== null && diff >= 0) {
      mainTask = priorityItem;
      isPriorityOverride = true;
    }
  }

  // 所有未答复的通用问题
  const unansweredQuestions = questions
    .filter((q) => q && !q.answered && typeof q.text === 'string' && q.text.trim() !== '')
    .map((q) => ({ id: q.id, text: q.text }));

  if (!mainTask) {
    return {
      mainTask: null,
      stageTitle: '',
      steps: [],
      doneCriteria: '',
      topRisk: '',
      advisorQuestions: unansweredQuestions,
      hasBlockingBlocker: false,
      isPriorityOverride: false,
      overdueDays: 0,
      allDone: sortedItems.length > 0,
    };
  }

  // 未解决且卡住主任务的卡点
  const blockingBlockers = blockers.filter(
    (b) => b && !b.resolved && Boolean(b.blocksMain) && typeof b.text === 'string' && b.text.trim() !== ''
  );

  const rawSteps = Array.isArray(mainTask.steps) ? mainTask.steps.filter(Boolean) : [];
  const steps = [
    ...blockingBlockers.map((b) => `先解决：${b.text.trim()}`),
    ...rawSteps,
  ];

  // 计算最大风险（严格按 a -> b -> c -> d 顺序取第一条命中的）
  const firstAttended = getFirstAttendedCount(recruit);
  const cpHit = checkRecruitCheckpoints(rulesConfig.checkpoints, firstAttended, todayStr);
  const overdueRaw = mainTask.dueDate ? diffDays(mainTask.dueDate, todayStr) : null;
  const overdueDays = overdueRaw !== null && overdueRaw > 0 ? overdueRaw : 0;

  let topRisk = '';
  let riskSource = 'none';

  if (cpHit && cpHit.message) {
    topRisk = cpHit.message;
    riskSource = 'checkpoint';
  } else if (overdueDays > 0) {
    topRisk = `进度落后 ${overdueDays} 天`;
    riskSource = 'overdue';
  } else if (priorityItem && !priorityItem.done && rulesConfig.priorityRiskMessage) {
    topRisk = rulesConfig.priorityRiskMessage;
    riskSource = 'priority';
  } else if (mainTask.risk) {
    topRisk = mainTask.risk;
    riskSource = 'item';
  }

  // 问导师：该项自带问题 + 所有未答复问题（去重）
  const taskQuestions = Array.isArray(mainTask.questions) ? mainTask.questions : [];
  const seenText = new Set();
  const advisorQuestions = [];
  for (const tq of taskQuestions) {
    const txt = typeof tq === 'string' ? tq.trim() : (tq && tq.text ? String(tq.text).trim() : '');
    if (txt && !seenText.has(txt)) {
      seenText.add(txt);
      advisorQuestions.push({ id: `task-${advisorQuestions.length}`, text: txt });
    }
  }
  for (const uq of unansweredQuestions) {
    const txt = uq.text.trim();
    if (txt && !seenText.has(txt)) {
      seenText.add(txt);
      advisorQuestions.push({ id: uq.id, text: txt });
    }
  }

  const stageObj = stageMap.get(mainTask.stageId);

  return {
    mainTask,
    stageTitle: stageObj ? stageObj.name : '',
    steps,
    doneCriteria: mainTask.doneCriteria || '',
    topRisk,
    riskSource,
    advisorQuestions,
    hasBlockingBlocker: blockingBlockers.length > 0,
    isPriorityOverride,
    overdueDays,
    allDone: false,
  };
}
