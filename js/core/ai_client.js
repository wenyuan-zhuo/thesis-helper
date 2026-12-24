/**
 * S8 DeepSeek 客户端与提示词构建模块（浏览器直连 https://api.deepseek.com，无中转）。
 */
import { buildVerifiedRefWhitelist } from './guard.js';

export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';
export const FORBIDDEN_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);

export const SYSTEM_PROMPT = [
  '你是本科毕业论文进度助手，只负责规划、核验和整理。',
  '拒绝撰写论文任何章节的正文（如引言、综述、方法、结果、讨论、摘要）；如果用户要求代写正文，只提供提纲要点和检查清单。',
  '不得编造任何数据、统计结果、文献或 DOI。',
  '如需提到文献，只能使用我提供的已核实文献编号（例如 [文1]、[文3]），不得使用列表之外的作者、年份或编号。',
  '回答请严格按以下五栏格式返回：',
  '主任务：...',
  '具体步骤：...',
  '完成标准：...',
  '最大风险：...',
  '要问导师的问题：...',
].join('\n');

export function isAllowedModel(modelId) {
  const m = String(modelId || '').trim();
  return Boolean(m) && !FORBIDDEN_MODELS.has(m);
}

export function filterAllowedModels(models = []) {
  return (Array.isArray(models) ? models : [])
    .map((m) => (typeof m === 'string' ? m : m && m.id ? String(m.id) : ''))
    .filter((id) => isAllowedModel(id));
}

export function mapDeepSeekError(status) {
  if (status === 401) return '钥匙不对，请检查是否复制完整。';
  if (status === 402) return '账户没钱，请先在 DeepSeek 平台充少量钱。';
  if (status === 429) return '请求太频繁，请稍后再试。';
  if (status >= 500 && status <= 599) return '对方服务器忙，请稍后再试。';
  return '连不上，请检查网络后再试。';
}

function stripKeyStrings(text = '', secretKey = '') {
  let out = String(text || '');
  if (secretKey && String(secretKey).trim()) {
    out = out.split(String(secretKey).trim()).join('[已隐藏]');
  }
  out = out.replace(/\bsk-[A-Za-z0-9_\-]{6,}/g, '[已隐藏]');
  return out;
}

/**
 * 构建即将发给 AI 的纯文字预览内容。
 * - 默认不含导师意见（includeNotes = false）
 * - 永远不包含钥匙
 */
export function buildAiPayload({
  snapshot = {},
  ruleResult = null,
  todayStr = '',
  includeNotes = false,
  secretKey = '',
} = {}) {
  const stages = Array.isArray(snapshot.stage) ? snapshot.stage : [];
  const items = Array.isArray(snapshot.item) ? snapshot.item : [];
  const blockers = Array.isArray(snapshot.blocker) ? snapshot.blocker : [];
  const notes = Array.isArray(snapshot.note) ? snapshot.note : [];
  const refs = Array.isArray(snapshot.ref) ? snapshot.ref : [];

  const whitelist = buildVerifiedRefWhitelist(refs);

  const stageLines = stages.map((st) => {
    const stItems = items.filter((it) => it && it.stageId === st.id);
    const doneCount = stItems.filter((it) => it.done).length;
    return `${st.name}：${doneCount}/${stItems.length}`;
  });

  const openBlockers = blockers
    .filter((b) => b && !b.resolved)
    .map((b) => `- ${b.content || ''}（${b.blocksMain ? '卡住主任务' : '一般'}）`);

  const refLines = whitelist.map((w) => {
    const r = w.ref;
    return `${w.tag} ${r.authors || ''} (${r.year || ''}) ${r.title || ''}`.trim();
  });

  const parts = [
    `当前日期：${todayStr || '未指定'}`,
    '',
    '阶段与进度：',
    stageLines.length ? stageLines.join('\n') : '无',
    '',
    '未解决卡点：',
    openBlockers.length ? openBlockers.join('\n') : '无',
    '',
    '规则版五栏结果：',
    ruleResult
      ? [
          `主任务：${ruleResult.mainTask || ''}`,
          `具体步骤：${Array.isArray(ruleResult.steps) ? ruleResult.steps.join('；') : ''}`,
          `完成标准：${ruleResult.doneCriteria || ''}`,
          `最大风险：${ruleResult.topRisk || ''}`,
          `要问导师的问题：${Array.isArray(ruleResult.questions) ? ruleResult.questions.join('；') : ''}`,
        ].join('\n')
      : '无',
    '',
    '已核实文献白名单（仅可引用这些编号）：',
    refLines.length ? refLines.join('\n') : '无',
  ];

  if (includeNotes) {
    const meetingNotes = notes
      .filter((n) => n && n.kind !== 'activity')
      .slice(0, 5)
      .map((n) => `- ${n.date || ''} 导师说：${n.advisorSaid || ''}；我决定：${n.myDecision || ''}`);
    parts.push('', '导师意见记录：', meetingNotes.length ? meetingNotes.join('\n') : '无');
  }

  const previewText = stripKeyStrings(parts.join('\n'), secretKey);
  return {
    systemPrompt: SYSTEM_PROMPT,
    userMessage: previewText,
    previewText: `【系统要求】\n${SYSTEM_PROMPT}\n\n【发送内容】\n${previewText}`,
    whitelist,
  };
}

/**
 * 解析 AI 返回的五栏内容；解析失败时返回 ok: false 以便回退到规则版。
 */
export function parseFiveColumnReply(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return { ok: false, reason: '回复为空' };

  const extract = (label) => {
    const re = new RegExp(`${label}\\s*[：:]\\s*([\\s\\S]*?)(?=\\n(?:主任务|具体步骤|完成标准|最大风险|要问导师的问题)\\s*[：:]|$)`);
    const m = text.match(re);
    return m ? m[1].trim() : '';
  };

  const mainTask = extract('主任务');
  const steps = extract('具体步骤');
  const doneCriteria = extract('完成标准');
  const topRisk = extract('最大风险');
  const questions = extract('要问导师的问题');

  if (!mainTask || !steps || !doneCriteria || !topRisk || !questions) {
    return {
      ok: false,
      reason: 'AI 回复没按五栏格式返回，已回退显示规则版结果。',
      rawText: text,
    };
  }

  return {
    ok: true,
    columns: {
      mainTask,
      steps: steps.split('\n').map((s) => s.trim()).filter(Boolean),
      doneCriteria,
      topRisk,
      questions: questions.split('\n').map((s) => s.trim()).filter(Boolean),
    },
    rawText: text,
  };
}

export async function fetchDeepSeekModels(apiKey) {
  try {
    const res = await fetch(`${DEEPSEEK_BASE_URL}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: mapDeepSeekError(res.status) };
    }
    const data = await res.json();
    const models = filterAllowedModels(data && data.data ? data.data : []);
    return { ok: true, models };
  } catch {
    return { ok: false, status: 0, error: mapDeepSeekError(0) };
  }
}

export async function fetchDeepSeekBalance(apiKey) {
  try {
    const res = await fetch(`${DEEPSEEK_BASE_URL}/user/balance`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: mapDeepSeekError(res.status) };
    }
    const data = await res.json();
    const infos = Array.isArray(data && data.balance_infos) ? data.balance_infos : [];
    const summary = infos.length
      ? infos.map((b) => `${b.currency || ''} ${b.total_balance || '0'}`.trim()).join(' / ')
      : '暂无余额信息';
    return { ok: true, summary, isAvailable: Boolean(data && data.is_available) };
  } catch {
    return { ok: false, status: 0, error: mapDeepSeekError(0) };
  }
}

/**
 * 发送对话请求（关闭思考模式 thinking: { type: 'disabled' }，减少耗时与费用并保持五栏简洁）。
 */
export async function requestDeepSeekChat({
  apiKey,
  model = DEFAULT_DEEPSEEK_MODEL,
  messages = [],
} = {}) {
  if (!isAllowedModel(model)) {
    return { ok: false, status: 0, error: `不能使用已停用的型号：${model}` };
  }
  try {
    const res = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        thinking: { type: 'disabled' },
      }),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: mapDeepSeekError(res.status) };
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    return { ok: true, content, model };
  } catch {
    return { ok: false, status: 0, error: mapDeepSeekError(0) };
  }
}
