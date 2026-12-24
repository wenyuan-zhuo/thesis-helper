/**
 * 量表库纯逻辑（无界面依赖，供 node --test 直接测试）。
 */

export const SCALE_FIELD_KEYS = [
  'measures',
  'originalSource',
  'chineseSource',
  'itemCountAndDims',
  'scoringAndReverse',
  'reliabilityValidity',
  'population',
  'licenseAndAccess',
  'howToCite',
  'verifyStatus',
];

export const SCALE_FIELD_LABELS = {
  measures: '测什么',
  originalSource: '原版出处（期刊/年/DOI）',
  chineseSource: '中文版出处',
  itemCountAndDims: '题数与维度',
  scoringAndReverse: '计分与反向题',
  reliabilityValidity: '原文报告的信效度',
  population: '适用人群',
  licenseAndAccess: '授权与全文获取路径',
  howToCite: '论文里怎么引用',
  verifyStatus: '核实状态',
};

export function makeScaleField(value = '待核实', status = '待核实', sourceUrl = '') {
  return {
    value: String(value || '').trim() || '待核实',
    status: status === '已核实' && String(sourceUrl || '').trim() ? '已核实' : '待核实',
    sourceUrl: String(sourceUrl || '').trim(),
  };
}

/**
 * 校验一张量表卡：
 * - 10 个字段齐全且均非空
 * - 若某字段标为“已核实”，必须附带非空来源链接
 */
export function validateScaleCard(card) {
  const issues = [];
  if (!card || typeof card !== 'object') {
    return { valid: false, issues: ['量表卡数据无效'] };
  }
  if (!card.fields || typeof card.fields !== 'object') {
    return { valid: false, issues: ['缺少字段内容'] };
  }
  for (const key of SCALE_FIELD_KEYS) {
    const field = card.fields[key];
    if (!field || typeof field !== 'object') {
      issues.push(`缺少字段：${SCALE_FIELD_LABELS[key]}`);
      continue;
    }
    if (!String(field.value || '').trim()) {
      issues.push(`空字段：${SCALE_FIELD_LABELS[key]}`);
    }
    if (field.status === '已核实' && !String(field.sourceUrl || '').trim()) {
      issues.push(`已核实但缺来源链接：${SCALE_FIELD_LABELS[key]}`);
    }
  }
  return { valid: issues.length === 0, issues };
}

/**
 * 合并预置卡与本机已保存的量表卡：
 * 已有同 id 卡片时保留用户修改与自己录入的题目，不覆盖。
 */
export function mergePresetScales(existingScales = [], presetScales = []) {
  const existing = Array.isArray(existingScales) ? existingScales : [];
  const presets = Array.isArray(presetScales) ? presetScales : [];
  const byId = new Map();
  const out = [];

  for (const card of existing) {
    if (!card || !card.id) continue;
    byId.set(card.id, card);
    out.push(card);
  }

  for (const preset of presets) {
    if (!preset || !preset.id || byId.has(preset.id)) continue;
    out.push(structuredClone ? structuredClone(preset) : JSON.parse(JSON.stringify(preset)));
  }

  return out;
}

/**
 * 统计一张量表卡各字段核实情况
 */
export function summarizeScaleVerification(card) {
  let verifiedCount = 0;
  let pendingCount = 0;
  const fields = (card && card.fields) || {};
  for (const key of SCALE_FIELD_KEYS) {
    const f = fields[key];
    if (f && f.status === '已核实' && String(f.sourceUrl || '').trim()) {
      verifiedCount += 1;
    } else {
      pendingCount += 1;
    }
  }
  return {
    total: SCALE_FIELD_KEYS.length,
    verifiedCount,
    pendingCount,
  };
}

/**
 * 由“查新量表”结果生成新卡（全部 10 字段标“待核实”，题目区为空）。
 */
export function createCustomScaleFromSearch(query = '', record = null, id = '') {
  const recTitle = (record && record.title) || String(query || '').trim() || '未命名量表';
  const recAuthors = (record && record.authors) || '';
  const recYear = (record && record.year) || '';
  const recJournal = (record && record.journal) || '';
  const recDoi = (record && record.doi) || '';
  const recUrl = (record && record.url) || (recDoi ? `https://doi.org/${recDoi}` : '');

  const sourceSummaryParts = [recAuthors, recYear ? `(${recYear})` : '', recJournal, recDoi ? `DOI: ${recDoi}` : '']
    .filter(Boolean)
    .join(' ');
  const sourceText = sourceSummaryParts ? `${sourceSummaryParts}（待核实）` : '待核实';

  return {
    id: id || `scale-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: recTitle,
    category: '查新加入',
    isPreset: false,
    items: [],
    fields: {
      measures: makeScaleField(String(query || '').trim() || '待核实'),
      originalSource: makeScaleField(sourceText, '待核实', recUrl),
      chineseSource: makeScaleField('待核实'),
      itemCountAndDims: makeScaleField('待核实'),
      scoringAndReverse: makeScaleField('待核实'),
      reliabilityValidity: makeScaleField('待核实'),
      population: makeScaleField('待核实'),
      licenseAndAccess: makeScaleField('待核实；请通过原文期刊或联系作者合法获取题目与授权。'),
      howToCite: makeScaleField('待核实'),
      verifyStatus: makeScaleField('待核实（新加入卡片，全部字段待对源核验）'),
    },
  };
}

/**
 * 在量表卡里追加一条用户自行录入的合法题目（只存本机、随备份走）。
 */
export function addScaleItem(card, text, id = '') {
  const trimmed = String(text || '').trim();
  if (!trimmed) return card;
  const items = Array.isArray(card.items) ? [...card.items] : [];
  items.push({
    id: id || `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: trimmed,
    createdAt: new Date().toISOString().slice(0, 10),
  });
  return { ...card, items };
}

/**
 * 删除一条用户自行录入的题目。
 */
export function removeScaleItem(card, itemId) {
  const items = Array.isArray(card.items) ? card.items.filter((it) => it && it.id !== itemId) : [];
  return { ...card, items };
}
