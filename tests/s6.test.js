import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RULE4_REPORT_ONLY_OPTION,
  createEmptyPilotDraft,
  evaluatePilot,
  tCritical95,
} from '../js/core/pilotcheck.js';

function makeGoodItems(count, correct = 5, total = 10) {
  return Array.from({ length: count }, () => ({ correct, total }));
}

function makeAllPassDraft() {
  const d = createEmptyPilotDraft();
  d.recruited = 200;
  d.day5Attended = 160; // 80% 边界
  d.learningItems = makeGoodItems(6, 5, 10);
  d.formAItems = makeGoodItems(10, 55, 100); // 55%
  d.formBItems = makeGoodItems(10, 45, 100); // 45% -> 差 10 个百分点边界
  d.completeness = {
    g1: { mean: 5.5, sd: 1.0, n: 100 },
    g2: { mean: 5.0, sd: 1.0, n: 100 }, // d = 0.5 边界
  };
  d.comprehension = {
    g1: { mean: 5.0, sd: 1.0, n: 200 },
    g2: { mean: 5.0, sd: 1.0, n: 200 }, // d=0, df=398, 90%CI ~ [-0.165, 0.165] in [-0.3, 0.3]
  };
  d.credibility = {
    g1: { mean: 5.0, sd: 1.0, n: 200 },
    g2: { mean: 5.0, sd: 1.0, n: 200 },
  };
  return d;
}

test('65. t(0.95, 28) = 1.7011 与 t(0.95, 398) = 1.6487 精度校验', () => {
  const t28 = tCritical95(28);
  const t398 = tCritical95(398);
  assert.ok(Math.abs(t28 - 1.7011) < 0.0005, `t(0.95,28)=${t28}`);
  assert.ok(Math.abs(t398 - 1.6487) < 0.0005, `t(0.95,398)=${t398}`);
});

test('66. 缺字段时五条全部显示还没填且总结论不放行', () => {
  const d = createEmptyPilotDraft();
  const res = evaluatePilot(d, []);
  for (const r of res.rules) {
    assert.equal(r.status, 'missing');
    assert.equal(r.message, '还没填');
  }
  assert.equal(res.originalPass, false);
});

test('67. 全边界值同时命中时五条全绿并显示可以进正式实验', () => {
  const d = makeAllPassDraft();
  const res = evaluatePilot(d, []);
  assert.equal(res.rules[0].status, 'green');
  assert.equal(res.rules[1].status, 'green'); // 55% vs 45% 必须绿
  assert.equal(res.rules[2].status, 'green'); // d = 0.5 必须绿
  assert.equal(res.rules[3].status, 'green');
  assert.equal(res.rules[4].status, 'green'); // 80% 必须绿
  assert.equal(res.originalPass, true);
  assert.equal(res.originalSummary, '可以进正式实验');
});

test('68. 第①条 40% 与 60% 边界通过，单题超出只给黄色提醒不判红', () => {
  const d = makeAllPassDraft();
  d.learningItems = [
    { correct: 2, total: 10 }, // 20%
    { correct: 8, total: 10 }, // 80%
    ...makeGoodItems(4, 5, 10),
  ]; // 整套 30/60 = 50%
  d.formAItems = makeGoodItems(10, 4, 10); // 40% 边界
  d.formBItems = makeGoodItems(10, 4, 10);
  const res = evaluatePilot(d, []);
  assert.equal(res.rules[0].status, 'green');
  assert.equal(res.rules[0].warnings.length, 2);
});

test('69. 第①条改为每一题口径后单题超出判红', () => {
  const d = makeAllPassDraft();
  d.rule1Mode = 'each';
  d.learningItems = [
    { correct: 2, total: 10 },
    { correct: 8, total: 10 },
    ...makeGoodItems(4, 5, 10),
  ];
  const res = evaluatePilot(d, []);
  assert.equal(res.rules[0].status, 'red');
});

test('70. 第②条 55% 对 45% 整数运算必绿，56% 对 45% 判红', () => {
  const d1 = makeAllPassDraft();
  d1.formAItems = makeGoodItems(10, 55, 100);
  d1.formBItems = makeGoodItems(10, 45, 100);
  assert.equal(evaluatePilot(d1, []).rules[1].status, 'green');

  const d2 = makeAllPassDraft();
  d2.formAItems = makeGoodItems(10, 56, 100);
  d2.formBItems = makeGoodItems(10, 45, 100);
  assert.equal(evaluatePilot(d2, []).rules[1].status, 'red');
});

test('71. 第③条 d 为负时判红并提示方向反了', () => {
  const d = makeAllPassDraft();
  d.completeness = {
    g1: { mean: 4.0, sd: 1.0, n: 20 },
    g2: { mean: 5.0, sd: 1.0, n: 20 },
  };
  const r3 = evaluatePilot(d, []).rules[2];
  assert.equal(r3.status, 'red');
  assert.ok(r3.message.includes('方向反了'));
});

test('72. 第④条小样本（每组 15 人）为黄且提示数据判不了', () => {
  const d = makeAllPassDraft();
  d.comprehension = {
    g1: { mean: 5.0, sd: 1.0, n: 15 },
    g2: { mean: 5.0, sd: 1.0, n: 15 },
  };
  d.credibility = {
    g1: { mean: 5.0, sd: 1.0, n: 15 },
    g2: { mean: 5.0, sd: 1.0, n: 15 },
  };
  const res = evaluatePilot(d, []);
  assert.equal(res.rules[3].status, 'yellow');
  assert.ok(res.rules[3].message.includes('数据判不了'));
  assert.equal(res.originalPass, false);
});

test('73. 第④条任一项红则整体红', () => {
  const d = makeAllPassDraft();
  d.comprehension = {
    g1: { mean: 5.0, sd: 1.0, n: 200 },
    g2: { mean: 5.0, sd: 1.0, n: 200 },
  };
  d.credibility = {
    g1: { mean: 6.0, sd: 1.0, n: 200 },
    g2: { mean: 5.0, sd: 1.0, n: 200 }, // d = 1.0 -> 全在区间外
  };
  const r4 = evaluatePilot(d, []).rules[3];
  assert.equal(r4.status, 'red');
});

test('74. 第⑤条留存率 79% 判红，80% 判绿', () => {
  const d1 = makeAllPassDraft();
  d1.recruited = 100;
  d1.day5Attended = 79;
  assert.equal(evaluatePilot(d1, []).rules[4].status, 'red');

  const d2 = makeAllPassDraft();
  d2.recruited = 100;
  d2.day5Attended = 80;
  assert.equal(evaluatePilot(d2, []).rules[4].status, 'green');
});

test('75. 第④条未记录导师同意前黄不放行；记录后其余全绿则按新口径放行', () => {
  const d = makeAllPassDraft();
  d.comprehension = {
    g1: { mean: 5.0, sd: 1.0, n: 15 },
    g2: { mean: 5.0, sd: 1.0, n: 15 },
  };
  d.credibility = {
    g1: { mean: 5.0, sd: 1.0, n: 15 },
    g2: { mean: 5.0, sd: 1.0, n: 15 },
  };

  // 未同意前
  const before = evaluatePilot(d, []);
  assert.equal(before.originalPass, false);
  assert.equal(before.effectivePass, false);

  // 已记录日期 + 同意人 + 只报告不拦
  const changes = [
    {
      id: 'rc-1',
      ruleId: 'rule4',
      date: '2027-01-15',
      oldRule: '等价检验 [-0.3, 0.3]',
      newRule: RULE4_REPORT_ONLY_OPTION,
      approvedBy: '导师',
    },
  ];
  const after = evaluatePilot(d, changes);
  assert.equal(after.originalPass, false); // 原判定保留不改
  assert.equal(after.effectivePass, true);
  assert.equal(after.effectiveSummary, '可以进正式实验（第④条按新口径只报告）');
});

test('76. 记录第④条只报告后，若第⑤条仍红则总结论依然不放行', () => {
  const d = makeAllPassDraft();
  d.day5Attended = 100; // 50% 红
  d.comprehension = {
    g1: { mean: 5.0, sd: 1.0, n: 15 },
    g2: { mean: 5.0, sd: 1.0, n: 15 },
  };
  const changes = [
    {
      id: 'rc-1',
      ruleId: 'rule4',
      date: '2027-01-15',
      oldRule: '等价检验 [-0.3, 0.3]',
      newRule: RULE4_REPORT_ONLY_OPTION,
      approvedBy: '导师',
    },
  ];
  const res = evaluatePilot(d, changes);
  assert.equal(res.effectivePass, false);
});
