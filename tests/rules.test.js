import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkRecruitCheckpoints,
  countPendingRefs,
  daysSinceBackup,
  daysUntilDefense,
  diffDays,
  isStageComplete,
  nextStep,
  parseIsoDate,
  resolveToday,
} from '../js/core/rules.js';

function makeFakeDataset() {
  return {
    meta: [
      {
        id: 'rules_config',
        priorityItemId: '3-2',
        priorityFromDate: '2027-02-28',
        priorityRiskMessage: '假数据风险：渠道还没铺开，需要提前准备',
        checkpoints: [
          {
            id: 'cp-1',
            fromDate: '2027-03-22',
            minFirstAttended: 55,
            message: '假数据检查点1：中档目标有危险',
          },
          {
            id: 'cp-2',
            fromDate: '2027-03-29',
            minFirstAttended: 75,
            message: '假数据检查点2：底线目标都危险',
          },
        ],
      },
      {
        id: 'dates',
        defenseDate: '2027-05-17',
        defenseDateStatus: '待确认',
      },
    ],
    stage: [
      { id: 's1', order: 1, name: '假阶段一' },
      { id: 's2', order: 2, name: '假阶段二' },
      { id: 's3', order: 3, name: '假阶段三' },
    ],
    item: [
      {
        id: '1-1',
        stageId: 's1',
        order: 1,
        title: '假事项 1-1',
        dueDate: '2027-01-10',
        doneCriteria: '假标准 1-1',
        steps: ['步骤甲', '步骤乙'],
        risk: '自带风险 1-1',
        questions: ['事项自带问题 A'],
        done: false,
      },
      {
        id: '1-2',
        stageId: 's1',
        order: 2,
        title: '假事项 1-2',
        dueDate: '2027-01-31',
        doneCriteria: '假标准 1-2',
        steps: ['步骤丙'],
        risk: '自带风险 1-2',
        done: false,
      },
      {
        id: '3-2',
        stageId: 's3',
        order: 2,
        title: '假事项 3-2',
        dueDate: '2027-02-28',
        doneCriteria: '假标准 3-2',
        steps: ['渠道步骤 1', '渠道步骤 2'],
        risk: '自带风险 3-2',
        done: false,
      },
    ],
    blocker: [],
    question: [
      { id: 'Q1', text: '假问题 1', answered: false },
      { id: 'Q2', text: '假问题 2', answered: true },
      { id: 'Q3', text: '假问题 3', answered: false },
    ],
    recruit: [
      { id: 'recruit_stats', signedUp: 0, firstAttended: 0, completedTwice: 0 },
    ],
    ref: [
      { id: 'r1', verified: true },
      { id: 'r2', verified: false },
      { id: 'r3', verified: false },
    ],
  };
}

test('11. parseIsoDate 与 diffDays 边界校验', () => {
  assert.notEqual(parseIsoDate('2027-02-28'), null);
  assert.equal(parseIsoDate('2027-02-29'), null);
  assert.equal(parseIsoDate('not-a-date'), null);
  assert.equal(diffDays('2027-01-10', '2027-01-15'), 5);
  assert.equal(diffDays('2027-01-15', '2027-01-10'), -5);
});

test('12. resolveToday 正确解析 ?today= 且非法参数回退', () => {
  const fixedNow = new Date(2026, 11, 24);
  assert.deepEqual(resolveToday('?today=2027-03-22', fixedNow), {
    todayStr: '2027-03-22',
    isOverride: true,
  });
  assert.deepEqual(resolveToday('?today=2027-99-99', fixedNow), {
    todayStr: '2026-12-24',
    isOverride: false,
  });
  assert.deepEqual(resolveToday('', fixedNow), {
    todayStr: '2026-12-24',
    isOverride: false,
  });
});

test('13. 提醒指标：备份天数、待核实文献数、距答辩天数', () => {
  assert.equal(
    daysSinceBackup({ lastBackupAt: '2026-12-14T10:00:00.000Z' }, '2026-12-24'),
    10
  );
  assert.equal(daysSinceBackup(null, '2026-12-24'), null);
  assert.equal(countPendingRefs(makeFakeDataset().ref), 2);
  assert.equal(daysUntilDefense('2027-05-17', '2027-05-07'), 10);
});

test('14. 阶段完成判定：全部打勾才算完成', () => {
  const items = [
    { id: '1-1', stageId: 's1', done: true },
    { id: '1-2', stageId: 's1', done: false },
  ];
  assert.equal(isStageComplete('s1', items), false);
  items[1].done = true;
  assert.equal(isStageComplete('s1', items), true);
  assert.equal(isStageComplete('empty-stage', items), false);
});

test('15. nextStep 主任务默认取按阶段编号第一个未打勾项', () => {
  const ds = makeFakeDataset();
  const res = nextStep(ds, '2027-01-05');
  assert.equal(res.mainTask.id, '1-1');
  assert.equal(res.isPriorityOverride, false);
  assert.deepEqual(res.steps, ['步骤甲', '步骤乙']);
  assert.equal(res.doneCriteria, '假标准 1-1');
});

test('16. nextStep 例外：今天 >= 2027-02-28 且 3-2 未打勾时切换主任务为 3-2', () => {
  const ds = makeFakeDataset();
  const res = nextStep(ds, '2027-02-28');
  assert.equal(res.mainTask.id, '3-2');
  assert.equal(res.isPriorityOverride, true);
});

test('17. nextStep 有卡住主任务的未解决卡点时步骤第一条前置"先解决：..."', () => {
  const ds = makeFakeDataset();
  ds.blocker = [
    { id: 'b1', text: '普通卡点', blocksMain: false, resolved: false },
    { id: 'b2', text: '已经解决的卡点', blocksMain: true, resolved: true },
    { id: 'b3', text: '联系不上审核老师', blocksMain: true, resolved: false },
  ];
  const res = nextStep(ds, '2027-01-05');
  assert.equal(res.hasBlockingBlocker, true);
  assert.equal(res.steps[0], '先解决：联系不上审核老师');
  assert.equal(res.steps[1], '步骤甲');
});

test('18. 最大风险优先级：a.招募检查点 > b.逾期 > c.3-2未打勾 > d.自带风险', () => {
  // d. 自带风险（3-2 已打勾、未逾期、未命中检查点）
  const d1 = makeFakeDataset();
  d1.item.find((i) => i.id === '3-2').done = true;
  assert.equal(nextStep(d1, '2027-01-05').topRisk, '自带风险 1-1');

  // c. 3-2 未打勾（未逾期、未命中检查点）
  const d2 = makeFakeDataset();
  assert.equal(nextStep(d2, '2027-01-05').topRisk, '假数据风险：渠道还没铺开，需要提前准备');

  // b. 超过截止日（未命中检查点）
  const d3 = makeFakeDataset();
  assert.equal(nextStep(d3, '2027-01-13').topRisk, '进度落后 3 天');

  // a. 检查点命中时覆盖逾期
  const d4 = makeFakeDataset();
  d4.recruit[0].firstAttended = 40;
  assert.equal(nextStep(d4, '2027-03-22').topRisk, '假数据检查点1：中档目标有危险');
});

test('19. 招募检查点两条同时命中时取后者', () => {
  const ds = makeFakeDataset();
  const cps = ds.meta[0].checkpoints;

  assert.equal(checkRecruitCheckpoints(cps, 54, '2027-03-22').id, 'cp-1');
  assert.equal(checkRecruitCheckpoints(cps, 55, '2027-03-22'), null);
  assert.equal(checkRecruitCheckpoints(cps, 50, '2027-03-29').id, 'cp-2');
  assert.equal(checkRecruitCheckpoints(cps, 74, '2027-03-29').id, 'cp-2');
  assert.equal(checkRecruitCheckpoints(cps, 75, '2027-03-29'), null);
});

test('20. 要问导师的问题 = 该项自带问题 + 所有未答复问题', () => {
  const ds = makeFakeDataset();
  const res = nextStep(ds, '2027-01-05');
  assert.deepEqual(
    res.advisorQuestions.map((q) => q.text),
    ['事项自带问题 A', '假问题 1', '假问题 3']
  );
});
