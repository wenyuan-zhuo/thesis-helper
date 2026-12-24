import test from 'node:test';
import assert from 'node:assert/strict';

import { PRESET_SCALES } from '../js/data/preset_scales.js';
import {
  SCALE_FIELD_KEYS,
  addScaleItem,
  createCustomScaleFromSearch,
  makeScaleField,
  mergePresetScales,
  removeScaleItem,
  summarizeScaleVerification,
  validateScaleCard,
} from '../js/core/scales.js';

test('57. 量表库预置 7 张卡且操纵检查拆为 4 张独立卡', () => {
  assert.equal(PRESET_SCALES.length, 7);
  const names = PRESET_SCALES.map((c) => c.name);
  assert.ok(names.some((n) => n.includes('智力内隐观')));
  assert.ok(names.some((n) => n.includes('AILS')));
  assert.ok(names.some((n) => n.includes('JOL')));
  assert.ok(names.some((n) => n.includes('完整度感知')));
  assert.ok(names.some((n) => n.includes('可信度')));
  assert.ok(names.some((n) => n.includes('认知负荷')));
  assert.ok(names.some((n) => n.includes('主观努力')));
});

test('58. 7 张预置卡 × 10 个字段齐全且无空字段', () => {
  assert.equal(SCALE_FIELD_KEYS.length, 10);
  for (const card of PRESET_SCALES) {
    const check = validateScaleCard(card);
    assert.equal(check.valid, true, `${card.name} 校验失败: ${check.issues.join(', ')}`);
  }
});

test('59. 预置题目原文为 0 条，且预置字段全部为待核实', () => {
  let totalItems = 0;
  for (const card of PRESET_SCALES) {
    totalItems += Array.isArray(card.items) ? card.items.length : 0;
    const stats = summarizeScaleVerification(card);
    assert.equal(stats.verifiedCount, 0);
    assert.equal(stats.pendingCount, 10);
  }
  assert.equal(totalItems, 0);
});

test('60. 关键预设事实与防混淆提示准确无误', () => {
  const ails = PRESET_SCALES.find((c) => c.id === 'scale-ails');
  assert.ok(ails.fields.originalSource.value.includes('10.1080/0144929X.2022.2072768'));
  assert.ok(ails.fields.originalSource.value.includes('AILS-CCS'));
  assert.ok(ails.fields.itemCountAndDims.value.includes('12'));
  assert.ok(ails.fields.scoringAndReverse.value.includes('7 点'));
  assert.ok(ails.fields.scoringAndReverse.sourceUrl.includes('10.1016/j.ijnsa.2026.100482'));

  const jol = PRESET_SCALES.find((c) => c.id === 'scale-jol');
  assert.ok(jol.fields.originalSource.value.includes('10.1111/j.1467-9280.1991.tb00147.x'));
  assert.ok(jol.fields.originalSource.value.includes('267-271'));
});

test('61. 标为已核实必须带来源链接，否则校验拒绝并降回待核实', () => {
  const fNoUrl = makeScaleField('某些内容', '已核实', '');
  assert.equal(fNoUrl.status, '待核实');

  const fWithUrl = makeScaleField('某些内容', '已核实', 'https://doi.org/10.1000/test');
  assert.equal(fWithUrl.status, '已核实');

  const badCard = JSON.parse(JSON.stringify(PRESET_SCALES[0]));
  badCard.fields.chineseSource = { value: '某中文版', status: '已核实', sourceUrl: '' };
  const check = validateScaleCard(badCard);
  assert.equal(check.valid, false);
  assert.ok(check.issues.some((i) => i.includes('缺来源链接')));
});

test('62. mergePresetScales 保留用户修改与已录入题目不覆盖', () => {
  const userEdited = JSON.parse(JSON.stringify(PRESET_SCALES[0]));
  userEdited.fields.chineseSource = {
    value: '用户补充的中文出处',
    status: '已核实',
    sourceUrl: 'https://example.org/cn',
  };
  userEdited.items = [{ id: 'it-1', text: '测试自录题目', createdAt: '2026-12-24' }];

  const merged = mergePresetScales([userEdited], PRESET_SCALES);
  assert.equal(merged.length, 7);
  const kept = merged.find((c) => c.id === userEdited.id);
  assert.equal(kept.fields.chineseSource.value, '用户补充的中文出处');
  assert.equal(kept.items.length, 1);
});

test('63. 查新量表生成的新卡全部 10 字段待核实且题目为空', () => {
  const card = createCustomScaleFromSearch('元认知监控量表', {
    title: 'Sample Metacognitive Scale',
    authors: 'Doe, J.',
    year: '2022',
    journal: 'Example Journal',
    doi: '10.1000/meta.2022',
  }, 'scale-test-new');

  assert.equal(card.isPreset, false);
  assert.equal(card.items.length, 0);
  const check = validateScaleCard(card);
  assert.equal(check.valid, true);
  const stats = summarizeScaleVerification(card);
  assert.equal(stats.verifiedCount, 0);
  assert.equal(stats.pendingCount, 10);
});

test('64. 题目区支持合法自录题目的添加与删除', () => {
  const card = JSON.parse(JSON.stringify(PRESET_SCALES[1]));
  const c1 = addScaleItem(card, '自录示例题目 1', 'i1');
  const c2 = addScaleItem(c1, '自录示例题目 2', 'i2');
  assert.equal(c2.items.length, 2);

  const c3 = removeScaleItem(c2, 'i1');
  assert.equal(c3.items.length, 1);
  assert.equal(c3.items[0].text, '自录示例题目 2');
});
