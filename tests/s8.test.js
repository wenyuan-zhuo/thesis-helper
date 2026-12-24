import test from 'node:test';
import assert from 'node:assert/strict';

import { GUARD_WARNING_TEXT, guardAiReply } from '../js/core/guard.js';
import {
  DEFAULT_DEEPSEEK_MODEL,
  SYSTEM_PROMPT,
  buildAiPayload,
  filterAllowedModels,
  isAllowedModel,
  mapDeepSeekError,
  parseFiveColumnReply,
} from '../js/core/ai_client.js';

const SAMPLE_REFS = [
  {
    id: 'r1',
    authors: 'Roediger, H. L., & Karpicke, J. D.',
    firstAuthorSurname: 'Roediger',
    year: '2006',
    title: 'Test-enhanced learning',
    doi: '10.1111/j.1467-9280.2006.01693.x',
    verified: true,
  },
  {
    id: 'r2',
    authors: 'Pending Author',
    firstAuthorSurname: 'PendingAuthor',
    year: '2024',
    title: 'Not yet verified paper',
    doi: '10.1000/pending.2024',
    verified: false,
  },
];

test('83. 护栏：虚构英文作者与年份标红拦截', () => {
  const res = guardAiReply('可以参考 Smith (2021) 以及 (Johnson et al., 2022) 的结论。', SAMPLE_REFS);
  assert.equal(res.ok, false);
  assert.ok(res.flags.some((f) => f.text.includes('Smith') && f.reason === GUARD_WARNING_TEXT));
  assert.ok(res.flags.some((f) => f.text.includes('Johnson') && f.reason === GUARD_WARNING_TEXT));
});

test('84. 护栏：虚构中文作者与年份标红拦截', () => {
  const res = guardAiReply('张虚构（2023）提出过相似观点。', SAMPLE_REFS);
  assert.equal(res.ok, false);
  assert.ok(res.flags.some((f) => f.text.includes('张虚构') && f.reason === GUARD_WARNING_TEXT));
});

test('85. 护栏：状态为待核实的真文献同样标红拦截', () => {
  const res = guardAiReply('根据 PendingAuthor (2024) 或 10.1000/pending.2024 的研究。', SAMPLE_REFS);
  assert.equal(res.ok, false);
  assert.ok(res.flags.some((f) => f.kind === 'en_cite'));
  assert.ok(res.flags.some((f) => f.kind === 'doi'));
});

test('86. 护栏：已核实的真文献（作者年份 / DOI / 编号）放行', () => {
  const res = guardAiReply('建议优先复习 [文1]，即 Roediger (2006)，编号 10.1111/j.1467-9280.2006.01693.x。', SAMPLE_REFS);
  assert.equal(res.ok, true);
  assert.equal(res.flags.length, 0);
});

test('87. 护栏：陌生 DOI 标红拦截', () => {
  const res = guardAiReply('详见 10.9999/fake.doi.1234。', SAMPLE_REFS);
  assert.equal(res.ok, false);
  assert.ok(res.flags.some((f) => f.kind === 'doi' && f.reason === GUARD_WARNING_TEXT));
});

test('88. 护栏：白名单拦截不存在编号 [文999] 与 R999', () => {
  const res = guardAiReply('请同时引用 [文999] 和 R999 支持假设。', SAMPLE_REFS);
  assert.equal(res.ok, false);
  assert.ok(res.flags.some((f) => f.text === '[文999]'));
  assert.ok(res.flags.some((f) => f.text === 'R999'));
});

test('89. 发送预览绝不包含钥匙，且未开导师意见时不含导师内容', () => {
  const secret = 'TEST_FAKE_KEY_9876543210';
  const snap = {
    stage: [{ id: 's1', name: '阶段1' }],
    item: [{ id: '1-1', stageId: 's1', title: '写题目', done: false }],
    blocker: [],
    note: [{ id: 'n1', kind: 'meeting', date: '2026-12-20', advisorSaid: '这是隐私导师意见内容', myDecision: '改设计' }],
    ref: SAMPLE_REFS,
  };
  const withoutNotes = buildAiPayload({
    snapshot: snap,
    todayStr: '2026-12-24',
    includeNotes: false,
    secretKey: secret,
  });
  assert.equal(withoutNotes.previewText.includes(secret), false);
  assert.equal(withoutNotes.previewText.includes('这是隐私导师意见内容'), false);
  assert.ok(withoutNotes.previewText.includes('[文1]'));
  assert.equal(withoutNotes.previewText.includes('Not yet verified paper'), false);

  const withNotes = buildAiPayload({
    snapshot: snap,
    todayStr: '2026-12-24',
    includeNotes: true,
    secretKey: secret,
  });
  assert.ok(withNotes.previewText.includes('这是隐私导师意见内容'));
  assert.equal(withNotes.previewText.includes(secret), false);
});

test('90. 禁止使用已停用型号 deepseek-chat / deepseek-reasoner', () => {
  assert.equal(DEFAULT_DEEPSEEK_MODEL, 'deepseek-flash');
  assert.equal(isAllowedModel('deepseek-chat'), false);
  assert.equal(isAllowedModel('deepseek-reasoner'), false);
  assert.equal(isAllowedModel('deepseek-flash'), true);
  assert.deepEqual(
    filterAllowedModels(['deepseek-chat', 'deepseek-flash', 'deepseek-reasoner', 'deepseek-v4-pro']),
    ['deepseek-flash', 'deepseek-v4-pro']
  );
});

test('91. 系统提示词明确拒绝代写正文且不编数据', () => {
  assert.ok(SYSTEM_PROMPT.includes('拒绝撰写论文任何章节的正文'));
  assert.ok(SYSTEM_PROMPT.includes('不得编造'));
  assert.ok(SYSTEM_PROMPT.includes('[文3]'));
});

test('92. 出错提示映射为大白话', () => {
  assert.ok(mapDeepSeekError(401).includes('钥匙不对'));
  assert.ok(mapDeepSeekError(402).includes('没钱'));
  assert.ok(mapDeepSeekError(429).includes('频繁'));
  assert.ok(mapDeepSeekError(503).includes('服务器忙'));
  assert.ok(mapDeepSeekError(0).includes('检查网络'));
});

test('93. 五栏回复解析：正常解析与格式失败回退', () => {
  const okText = [
    '主任务：完成材料初稿',
    '具体步骤：1. 列题；2. 核对',
    '完成标准：6 题齐全',
    '最大风险：时间紧',
    '要问导师的问题：口径怎么定',
  ].join('\n');
  const parsedOk = parseFiveColumnReply(okText);
  assert.equal(parsedOk.ok, true);
  assert.equal(parsedOk.columns.mainTask, '完成材料初稿');

  const parsedBad = parseFiveColumnReply('这是一段没有五栏结构的普通回复。');
  assert.equal(parsedBad.ok, false);
});
