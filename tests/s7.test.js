import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateWeeklyReport,
  getNaturalWeekRange,
  isDateInWeek,
} from '../js/core/weekly.js';

test('77. 自然周起止计算：周三、周一、周日均落在正确周一到周日区间', () => {
  // 2026-12-23 是周三
  assert.deepEqual(getNaturalWeekRange('2026-12-23'), {
    start: '2026-12-21',
    end: '2026-12-27',
  });
  // 周一
  assert.deepEqual(getNaturalWeekRange('2026-12-21'), {
    start: '2026-12-21',
    end: '2026-12-27',
  });
  // 周日
  assert.deepEqual(getNaturalWeekRange('2026-12-27'), {
    start: '2026-12-21',
    end: '2026-12-27',
  });
});

test('78. isDateInWeek 边界判定', () => {
  const r = { start: '2026-12-21', end: '2026-12-27' };
  assert.equal(isDateInWeek('2026-12-20', r), false);
  assert.equal(isDateInWeek('2026-12-21', r), true);
  assert.equal(isDateInWeek('2026-12-27', r), true);
  assert.equal(isDateInWeek('2026-12-28', r), false);
});

test('79. 空数据时四段固定标题均存在，空段写无，无星号井号方括号', () => {
  const rep = generateWeeklyReport({}, '2026-12-24');
  assert.ok(rep.text.includes('本周做了什么\n无'));
  assert.ok(rep.text.includes('卡在哪\n无'));
  assert.ok(rep.text.includes('下周计划\n无'));
  assert.ok(rep.text.includes('要问导师的问题\n无'));
  assert.equal(/[*#]|\[[^\]]*\]/.test(rep.text), false);
  assert.equal(rep.overLimit, false);
});

test('80. 周进展只纳入本周完成项、未解决卡点、未答复问题，且下周计划最多 3 条', () => {
  const snap = {
    stage: [{ id: 's1', order: 1, name: '阶段1' }],
    item: [
      { id: '1-1', stageId: 's1', order: 1, title: '上周任务', done: true, doneDate: '2026-12-18' },
      { id: '1-2', stageId: 's1', order: 2, title: '本周任务', done: true, doneDate: '2026-12-22' },
      { id: '1-3', stageId: 's1', order: 3, title: '当前主任务', done: false },
    ],
    blocker: [
      { id: 'b1', content: '已解决的卡点', resolved: true },
      { id: 'b2', content: '样本联系回复慢', resolved: false },
    ],
    question: [
      { id: 'q1', text: '已答复问题', answered: true, answer: '好的' },
      { id: 'q2', text: '未答复问题A', answered: false },
    ],
    note: [
      {
        id: 'n1',
        kind: 'meeting',
        date: '2026-12-21',
        todos: [
          { id: 't1', text: '本周做完的待办', done: true, doneDate: '2026-12-24' },
          { id: 't2', text: '下周待办1', done: false },
          { id: 't3', text: '下周待办2', done: false },
          { id: 't4', text: '下周待办3', done: false },
        ],
      },
    ],
  };

  const rep = generateWeeklyReport(snap, '2026-12-24');
  assert.ok(rep.text.includes('本周任务'));
  assert.ok(rep.text.includes('本周做完的待办'));
  assert.equal(rep.text.includes('上周任务'), false);
  assert.ok(rep.text.includes('样本联系回复慢'));
  assert.equal(rep.text.includes('已解决的卡点'), false);
  assert.equal(rep.sections.nextPlan.length, 3);
  assert.ok(rep.text.includes('未答复问题A'));
  assert.equal(rep.text.includes('已答复问题'), false);
});

test('81. 超过 600 字时触发 overLimit 提示', () => {
  const longText = '这是一条较长的本周记录内容用于测试超过六百字的提示效果。'.repeat(25);
  const snap = {
    note: [{ id: 'log1', kind: 'activity', date: '2026-12-24', text: longText }],
  };
  const rep = generateWeeklyReport(snap, '2026-12-24');
  assert.equal(rep.charCount > 600, true);
  assert.equal(rep.overLimit, true);
});

test('82. 含特殊符号的内容被清洗为纯文字（去 * / # / []）', () => {
  const snap = {
    blocker: [{ id: 'b1', content: '## **卡点** [ ] 检查项', resolved: false }],
  };
  const rep = generateWeeklyReport(snap, '2026-12-24');
  assert.equal(/[*#]|\[[^\]]*\]/.test(rep.text), false);
});
