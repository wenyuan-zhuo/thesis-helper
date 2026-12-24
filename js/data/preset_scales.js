/**
 * S5 预置 7 张量表卡（只放题目要求中给出的事实与线索，不编造任何信效度数字或题目原文）。
 * 题目原文条数：0 条。
 * 核实状态全部先标“待核实”，由使用者逐条对源核验后改为“已核实”并附来源链接。
 */

function f(value, sourceUrl = '', status = '待核实') {
  return {
    value: String(value || '待核实'),
    status,
    sourceUrl: String(sourceUrl || ''),
  };
}

export const PRESET_SCALES = [
  {
    id: 'scale-dweck',
    name: '智力内隐观（Dweck 8 题）',
    category: '人格与观念',
    isPreset: true,
    items: [],
    fields: {
      measures: f('智力内隐观（对智力是否可改变的信念）'),
      originalSource: f(
        '待核实。相关原始文献线索：Dweck, Chiu & Hong (1995). Psychological Inquiry, 6(4), 267–285，DOI: 10.1207/s15327965pli0604_1（是否为引用版本待核实）。',
        'https://doi.org/10.1207/s15327965pli0604_1'
      ),
      chineseSource: f('待核实'),
      itemCountAndDims: f('开题写 8 题，维度划分待核实'),
      scoringAndReverse: f('6 点评分，含反向题（具体反向题号待核实）'),
      reliabilityValidity: f('待核实（以原文为准）'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；建议通过学校图书馆数据库、原文期刊或联系作者合法获取题目与使用许可。'),
      howToCite: f('待核实（需确认所引用的原版与中文修订版后确定引用写法）'),
      verifyStatus: f('待核实（原版与中文版出处均待对源核验）'),
    },
  },
  {
    id: 'scale-ails',
    name: 'AI 素养（AILS 12 题）',
    category: 'AI 使用与素养',
    isPreset: true,
    items: [],
    fields: {
      measures: f('AI 素养（意识、使用、评价、伦理四个方面）'),
      originalSource: f(
        'Wang, B., Rau, P.-L. P., & Yuan, T. (2023). Behaviour & Information Technology, 42(9), 1324–1337，DOI: 10.1080/0144929X.2022.2072768（注意：AILS-CCS 15 题是另一个量表）。',
        'https://doi.org/10.1080/0144929X.2022.2072768'
      ),
      chineseSource: f('待核实'),
      itemCountAndDims: f('12 题，意识／使用／评价／伦理四维各 3 题'),
      scoringAndReverse: f(
        '7 点评分。二手来源称有 3 题反向（题号待核实，需核对原文）。',
        'https://doi.org/10.1016/j.ijnsa.2026.100482'
      ),
      reliabilityValidity: f('待核实（以原文为准）'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；建议通过原文期刊页面或联系原作者合法获取完整题目与授权。'),
      howToCite: f('Wang, B., Rau, P.-L. P., & Yuan, T. (2023). Behaviour & Information Technology, 42(9), 1324–1337. https://doi.org/10.1080/0144929X.2022.2072768（格式按学院要求调整）'),
      verifyStatus: f('待核实（原版题录已实查一致，反向题号、中文版与信效度待核实）'),
    },
  },
  {
    id: 'scale-jol',
    name: '学习判断 JOL 测法',
    category: '元认知监测',
    isPreset: true,
    items: [],
    fields: {
      measures: f('学习判断（对随后测验表现的预测信心）'),
      originalSource: f(
        '经典文献：Nelson & Dunlosky (1991). Psychological Science, 2(4), 267–270，DOI: 10.1111/j.1467-9280.1991.tb00147.x（注：实查 Crossref 页码返回 267-271，与 267–270 有 1 页差异，待核对原文 PDF）。',
        'https://doi.org/10.1111/j.1467-9280.1991.tb00147.x'
      ),
      chineseSource: f('待核实'),
      itemCountAndDims: f('逐题 0–100 + 全局判断'),
      scoringAndReverse: f('0–100 评分，无反向题（具体校准指标公式待核实）'),
      reliabilityValidity: f('待核实（以原文为准）'),
      population: f('待核实'),
      licenseAndAccess: f('实验测法参考经典文献即可；具体指导语请结合研究材料编写并经导师审定。'),
      howToCite: f('Nelson, T. O., & Dunlosky, J. (1991). Psychological Science, 2(4), 267–270/271（页码待核对原文）. https://doi.org/10.1111/j.1467-9280.1991.tb00147.x'),
      verifyStatus: f('待核实（页码差异待对源核验）'),
    },
  },
  {
    id: 'scale-completeness',
    name: '完整度感知（3 题）',
    category: '操纵检查',
    isPreset: true,
    items: [],
    fields: {
      measures: f('完整度感知（操纵检查维度之一）'),
      originalSource: f('待核实（出处未定）'),
      chineseSource: f('待核实'),
      itemCountAndDims: f('3 题（操纵检查拆卡）'),
      scoringAndReverse: f('待核实'),
      reliabilityValidity: f('待核实'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；确认出处后按许可获取，若自编须写明“自编”并经导师审定。'),
      howToCite: f('待核实（确认来源或标明自编后定稿）'),
      verifyStatus: f('待核实'),
    },
  },
  {
    id: 'scale-credibility',
    name: '可信度（3 题）',
    category: '操纵检查',
    isPreset: true,
    items: [],
    fields: {
      measures: f('可信度（操纵检查维度之一）'),
      originalSource: f('待核实（出处未定）'),
      chineseSource: f('待核实'),
      itemCountAndDims: f('3 题（操纵检查拆卡）'),
      scoringAndReverse: f('待核实'),
      reliabilityValidity: f('待核实'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；确认出处后按许可获取，若自编须写明“自编”并经导师审定。'),
      howToCite: f('待核实（确认来源或标明自编后定稿）'),
      verifyStatus: f('待核实'),
    },
  },
  {
    id: 'scale-cognitive-load',
    name: '认知负荷（3 题）',
    category: '操纵检查',
    isPreset: true,
    items: [],
    fields: {
      measures: f('认知负荷（操纵检查维度之一）'),
      originalSource: f(
        '待核实（出处未定）。查找线索（非定论）：Leppink 等 (2013) DOI: 10.3758/s13428-013-0334-1；Paas (1992) DOI: 10.1037/0022-0663.84.4.429。',
        'https://doi.org/10.3758/s13428-013-0334-1'
      ),
      chineseSource: f('待核实'),
      itemCountAndDims: f('3 题（操纵检查拆卡）'),
      scoringAndReverse: f('待核实'),
      reliabilityValidity: f('待核实'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；建议对照 Leppink 等 (2013) 或 Paas (1992) 原文与学校数据库获取。'),
      howToCite: f('待核实（确认采用哪一出处后定稿）'),
      verifyStatus: f('待核实'),
    },
  },
  {
    id: 'scale-effort',
    name: '主观努力（1 题）',
    category: '操纵检查',
    isPreset: true,
    items: [],
    fields: {
      measures: f('主观努力（操纵检查维度之一）'),
      originalSource: f(
        '待核实（出处未定）。查找线索（非定论）：Paas (1992) DOI: 10.1037/0022-0663.84.4.429；Leppink 等 (2013) DOI: 10.3758/s13428-013-0334-1。',
        'https://doi.org/10.1037/0022-0663.84.4.429'
      ),
      chineseSource: f('待核实'),
      itemCountAndDims: f('1 题（操纵检查拆卡）'),
      scoringAndReverse: f('待核实'),
      reliabilityValidity: f('待核实'),
      population: f('待核实'),
      licenseAndAccess: f('待核实；建议对照 Paas (1992) 原文与学校数据库获取。'),
      howToCite: f('待核实（确认采用哪一出处后定稿）'),
      verifyStatus: f('待核实'),
    },
  },
];
