/**
 * S7 导师记录与周进展纯逻辑模块（无界面依赖，供 node --test 直接测试）。
 */
import { nextStep } from './rules.js';

function parseIsoUtc(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function formatIsoUtc(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 计算给定日期所在的自然周（周一到周日）。
 */
export function getNaturalWeekRange(todayStr) {
  const dt = parseIsoUtc(todayStr) || parseIsoUtc(new Date().toISOString().slice(0, 10));
  // getUTCDay(): 0=周日, 1=周一, ..., 6=周六
  const day = dt.getUTCDay();
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getTime() + offsetToMonday * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  return {
    start: formatIsoUtc(monday),
    end: formatIsoUtc(sunday),
  };
}

export function isDateInWeek(dateStr, range) {
  if (!dateStr || !range || !range.start || !range.end) return false;
  const iso = String(dateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return iso >= range.start && iso <= range.end;
}

function stripMarkdownChars(str) {
  return String(str || '')
    .replace(/[*#]/g, '')
    .replace(/\[\s*[xX ]?\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 生成纯文字周进展（四段固定标题，不带 * / # / [] 勾选框，空段写“无”，超 600 字提示删减）。
 */
export function generateWeeklyReport(snapshot = {}, todayStr = '') {
  const range = getNaturalWeekRange(todayStr);
  const items = Array.isArray(snapshot.item) ? snapshot.item : [];
  const blockers = Array.isArray(snapshot.blocker) ? snapshot.blocker : [];
  const questions = Array.isArray(snapshot.question) ? snapshot.question : [];
  const notes = Array.isArray(snapshot.note) ? snapshot.note : [];

  // 1) 本周做了什么：本周打勾的清单项 + 本周打勾的导师记录待办（优先取 doneDate / doneAt）
  const doneLines = [];
  const seenKeys = new Set();

  for (const it of items) {
    if (!it || !it.done) continue;
    const d = it.doneDate || (it.doneAt ? String(it.doneAt).slice(0, 10) : '');
    if (isDateInWeek(d, range)) {
      const label = stripMarkdownChars(`完成清单 ${it.id} ${it.title || ''}`);
      if (!seenKeys.has(label)) {
        seenKeys.add(label);
        doneLines.push(label);
      }
    }
  }

  for (const n of notes) {
    if (!n || n.kind === 'activity') continue;
    const todos = Array.isArray(n.todos) ? n.todos : [];
    for (const td of todos) {
      if (!td || !td.done) continue;
      if (isDateInWeek(td.doneDate, range)) {
        const label = stripMarkdownChars(`完成待办 ${td.text || ''}`);
        if (label && !seenKeys.has(label)) {
          seenKeys.add(label);
          doneLines.push(label);
        }
      }
    }
  }

  // 兼容直接写在活动日志里的记录（去重）
  for (const log of notes) {
    if (!log || log.kind !== 'activity') continue;
    if (isDateInWeek(log.date, range)) {
      const label = stripMarkdownChars(log.text || '');
      if (label && !seenKeys.has(label)) {
        seenKeys.add(label);
        doneLines.push(label);
      }
    }
  }

  // 2) 卡在哪：未解决卡点
  const blockerLines = blockers
    .filter((b) => b && !b.resolved && String(b.content || '').trim())
    .map((b) => stripMarkdownChars(b.content));

  // 3) 下周计划：当前主任务 + 未完成待办，最多 3 条
  const nextPlan = [];
  try {
    const ns = nextStep(snapshot, todayStr || range.end);
    if (ns && ns.mainTask && String(ns.mainTask).trim()) {
      const cleanMain = stripMarkdownChars(ns.mainTask);
      if (cleanMain && cleanMain !== '已完成' && !cleanMain.includes('全部完成')) {
        nextPlan.push(`推进主任务：${cleanMain}`);
      }
    }
  } catch {
    // 若数据不全则跳过主任务，仅列待办
  }

  for (const n of notes) {
    if (!n || n.kind === 'activity') continue;
    const todos = Array.isArray(n.todos) ? n.todos : [];
    for (const td of todos) {
      if (nextPlan.length >= 3) break;
      if (!td || td.done) continue;
      const t = stripMarkdownChars(td.text || '');
      if (t) nextPlan.push(t);
    }
    if (nextPlan.length >= 3) break;
  }

  const nextPlanCapped = nextPlan.slice(0, 3);

  // 4) 要问导师的问题：未答复问题
  const questionLines = questions
    .filter((q) => q && !q.answered && String(q.text || '').trim())
    .map((q) => stripMarkdownChars(q.text));

  const formatSection = (title, lines) => {
    if (!lines || lines.length === 0) return `${title}\n无`;
    return `${title}\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`;
  };

  const text = [
    formatSection('本周做了什么', doneLines),
    formatSection('卡在哪', blockerLines),
    formatSection('下周计划', nextPlanCapped),
    formatSection('要问导师的问题', questionLines),
  ].join('\n\n');

  const charCount = text.length;
  return {
    weekStart: range.start,
    weekEnd: range.end,
    text,
    charCount,
    overLimit: charCount > 600,
    sections: {
      done: doneLines,
      blockers: blockerLines,
      nextPlan: nextPlanCapped,
      questions: questionLines,
    },
  };
}
