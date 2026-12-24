/**
 * S6 试做检查纯计算逻辑（无界面依赖，供 node --test 直接测试）。
 */

export const RULE4_REPORT_ONLY_OPTION = '预实验只报告不拦、等价检验放正式实验';

// Lanczos approximation for ln(Gamma(z))
function logGamma(z) {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  let x = p[0];
  const zm = z - 1;
  for (let i = 1; i < p.length; i += 1) {
    x += p[i] / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

// Lentz continued fraction for regularized incomplete beta I_x(a, b)
function betaCF(x, a, b) {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function betaInc(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaCF(x, a, b)) / a;
  }
  return 1 - (bt * betaCF(1 - x, b, a)) / b;
}

// Student-t CDF for t >= 0
function studentTCdf(t, df) {
  if (t === 0) return 0.5;
  const x = df / (df + t * t);
  const ib = betaInc(x, df / 2, 0.5);
  return t > 0 ? 1 - 0.5 * ib : 0.5 * ib;
}

/**
 * 单侧 0.95 分位点 t(0.95, df)（即双侧 90% 置信区间用临界值）。
 * 校验基准：t(0.95, 28) = 1.7011，t(0.95, 398) = 1.6487。
 */
export function tCritical95(df) {
  const v = Number(df);
  if (!Number.isFinite(v) || v < 1) return null;
  let lo = 0;
  let hi = 20;
  if (v === 1) hi = 20;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, v) < 0.95) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function toPosInt(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return null;
  return n;
}

function toNum(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return n;
}

export function createEmptyPilotDraft() {
  const makeItems = (n) => Array.from({ length: n }, () => ({ correct: '', total: '' }));
  const makeGroup = () => ({ mean: '', sd: '', n: '' });
  return {
    id: 'pilot_draft',
    kind: 'draft',
    recruited: '',
    day5Attended: '',
    durationMin: '',
    rule1Mode: 'overall', // 'overall' | 'each'
    learningItems: makeItems(6),
    formAItems: makeItems(10),
    formBItems: makeItems(10),
    completeness: { g1: makeGroup(), g2: makeGroup() },
    comprehension: { g1: makeGroup(), g2: makeGroup() },
    credibility: { g1: makeGroup(), g2: makeGroup() },
    updatedAt: '',
  };
}

function sumItemSet(items) {
  if (!Array.isArray(items) || items.length === 0) return { missing: true, correct: 0, total: 0, outOfRange: [] };
  let correct = 0;
  let total = 0;
  const outOfRange = [];
  let hasMissing = false;

  items.forEach((it, idx) => {
    const c = toPosInt(it && it.correct);
    const t = toPosInt(it && it.total);
    if (c === null || t === null || t <= 0 || c > t) {
      hasMissing = true;
      return;
    }
    correct += c;
    total += t;
    // 整数运算判定 40% <= c/t <= 60%
    if (c * 100 < 40 * t || c * 100 > 60 * t) {
      outOfRange.push({ index: idx + 1, correct: c, total: t, rate: (c / t) * 100 });
    }
  });

  if (hasMissing || total <= 0) {
    return { missing: true, correct, total, outOfRange };
  }
  return { missing: false, correct, total, rate: (correct / total) * 100, outOfRange };
}

function computeCohenD(groupStats) {
  if (!groupStats || !groupStats.g1 || !groupStats.g2) return { missing: true };
  const m1 = toNum(groupStats.g1.mean);
  const s1 = toNum(groupStats.g1.sd);
  const n1 = toPosInt(groupStats.g1.n);
  const m2 = toNum(groupStats.g2.mean);
  const s2 = toNum(groupStats.g2.sd);
  const n2 = toPosInt(groupStats.g2.n);
  if (
    m1 === null || s1 === null || n1 === null ||
    m2 === null || s2 === null || n2 === null ||
    n1 < 2 || n2 < 2 || s1 < 0 || s2 < 0
  ) {
    return { missing: true };
  }
  const df = n1 + n2 - 2;
  const pooledVar = ((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df;
  const pooledSd = Math.sqrt(pooledVar);
  if (pooledSd <= 0) return { missing: true, reason: '合并标准差为 0，无法计算效应量' };
  const d = (m1 - m2) / pooledSd;
  return { missing: false, d, pooledSd, df, n1, n2 };
}

function evalEquivalence(label, stats) {
  const res = computeCohenD(stats);
  if (res.missing) {
    return { label, status: 'missing', message: '还没填' };
  }
  const tCrit = tCritical95(res.df);
  const se = Math.sqrt(1 / res.n1 + 1 / res.n2);
  const low = res.d - tCrit * se;
  const high = res.d + tCrit * se;
  let status = 'yellow';
  let note = '数据判不了';
  if (low >= -0.3 && high <= 0.3) {
    status = 'green';
    note = '区间全在 [−0.3, 0.3] 内';
  } else if (low > 0.3 || high < -0.3) {
    status = 'red';
    note = '区间全在 [−0.3, 0.3] 外';
  }
  return {
    label,
    status,
    d: res.d,
    low,
    high,
    tCrit,
    df: res.df,
    note,
  };
}

/**
 * 判断是否已记录针对第④条的有效口径变更（须有日期与同意人）。
 */
export function hasApprovedRule4Change(ruleChanges = []) {
  if (!Array.isArray(ruleChanges)) return false;
  return ruleChanges.some(
    (c) =>
      c &&
      c.ruleId === 'rule4' &&
      c.newRule === RULE4_REPORT_ONLY_OPTION &&
      String(c.date || '').trim() &&
      String(c.approvedBy || '').trim()
  );
}

/**
 * 计算五条试做判定及总结论（同时输出原判定与新口径结论）。
 */
export function evaluatePilot(draft = {}, ruleChanges = []) {
  const learn = sumItemSet(draft.learningItems);
  const formA = sumItemSet(draft.formAItems);
  const formB = sumItemSet(draft.formBItems);
  const rule1Mode = draft.rule1Mode === 'each' ? 'each' : 'overall';

  // ① 正确率 40%–60%
  let r1;
  if (learn.missing || formA.missing || formB.missing) {
    r1 = { id: 'rule1', title: '① 难度范围（40%–60%）', status: 'missing', message: '还没填', warnings: [] };
  } else {
    const sets = [
      { name: '学习题', data: learn },
      { name: 'A 卷', data: formA },
      { name: 'B 卷', data: formB },
    ];
    const warnings = [];
    let failed = false;
    for (const s of sets) {
      const okOverall = s.data.correct * 100 >= 40 * s.data.total && s.data.correct * 100 <= 60 * s.data.total;
      if (!okOverall) failed = true;
      for (const bad of s.data.outOfRange) {
        warnings.push(`${s.name}第 ${bad.index} 题：${bad.rate.toFixed(1)}%`);
        if (rule1Mode === 'each') failed = true;
      }
    }
    r1 = {
      id: 'rule1',
      title: '① 难度范围（40%–60%）',
      status: failed ? 'red' : 'green',
      message: `学习题 ${learn.rate.toFixed(1)}%｜A 卷 ${formA.rate.toFixed(1)}%｜B 卷 ${formB.rate.toFixed(1)}%`,
      warnings,
      action: failed ? '改材料：调整过易或过难的题目' : '',
    };
  }

  // ② |A 卷 - B 卷| <= 10 个百分点（整数交叉相乘比较）
  let r2;
  if (formA.missing || formB.missing) {
    r2 = { id: 'rule2', title: '② A/B 卷等值（差 ≤ 10%）', status: 'missing', message: '还没填' };
  } else {
    const diffInt = Math.abs(formA.correct * formB.total - formB.correct * formA.total) * 100;
    const limitInt = 10 * formA.total * formB.total;
    const diffPp = Math.abs(formA.rate - formB.rate);
    const pass = diffInt <= limitInt;
    r2 = {
      id: 'rule2',
      title: '② A/B 卷等值（差 ≤ 10%）',
      status: pass ? 'green' : 'red',
      message: `A 卷 ${formA.rate.toFixed(1)}%｜B 卷 ${formB.rate.toFixed(1)}%｜相差 ${diffPp.toFixed(1)} 个百分点`,
      action: pass ? '' : '改材料：重调 A、B 两套题目难度使其接近',
    };
  }

  // ③ 完整度感知 d >= 0.5
  let r3;
  const compD = computeCohenD(draft.completeness);
  if (compD.missing) {
    r3 = { id: 'rule3', title: '③ 完整度感知（d ≥ 0.5）', status: 'missing', message: '还没填' };
  } else {
    const pass = compD.d >= 0.5;
    const reversed = compD.d < 0;
    r3 = {
      id: 'rule3',
      title: '③ 完整度感知（d ≥ 0.5）',
      status: pass ? 'green' : 'red',
      d: compD.d,
      message: `d = ${compD.d.toFixed(3)}${reversed ? '（方向反了）' : ''}`,
      action: pass ? '' : reversed ? '改材料：方向反了，检查两版解析或组别录入顺序' : '改材料：拉大两版解析在完整度上的区分度',
    };
  }

  // ④ 内容理解与可信度 90% CI in [-0.3, 0.3]
  const eqComp = evalEquivalence('内容理解', draft.comprehension);
  const eqCred = evalEquivalence('可信度', draft.credibility);
  let r4;
  if (eqComp.status === 'missing' || eqCred.status === 'missing') {
    r4 = {
      id: 'rule4',
      title: '④ 内容理解与可信度等价检验',
      status: 'missing',
      message: '还没填',
      sub: [eqComp, eqCred],
    };
  } else {
    let status = 'yellow';
    if (eqComp.status === 'red' || eqCred.status === 'red') status = 'red';
    else if (eqComp.status === 'green' && eqCred.status === 'green') status = 'green';
    const msgParts = [eqComp, eqCred].map(
      (s) => `${s.label} d=${s.d.toFixed(3)}，90%CI [${s.low.toFixed(3)}, ${s.high.toFixed(3)}]（${s.note}）`
    );
    r4 = {
      id: 'rule4',
      title: '④ 内容理解与可信度等价检验',
      status,
      message: msgParts.join('；'),
      sub: [eqComp, eqCred],
      action:
        status === 'red'
          ? '改材料：控制两版在内容理解或可信度上的差异'
          : status === 'yellow'
          ? '找导师定口径：样本量小时常见“数据判不了”，需确认是否改用只报告不拦'
          : '',
    };
  }

  // ⑤ 留存率 >= 80%（整数比较）
  let r5;
  const recruited = toPosInt(draft.recruited);
  const day5 = toPosInt(draft.day5Attended);
  if (recruited === null || day5 === null || recruited <= 0 || day5 > recruited) {
    r5 = { id: 'rule5', title: '⑤ 第 5 天到场率（≥ 80%）', status: 'missing', message: '还没填' };
  } else {
    const pass = day5 * 100 >= 80 * recruited;
    const rate = (day5 / recruited) * 100;
    r5 = {
      id: 'rule5',
      title: '⑤ 第 5 天到场率（≥ 80%）',
      status: pass ? 'green' : 'red',
      message: `${day5} / ${recruited} = ${rate.toFixed(1)}%`,
      action: pass ? '' : '改安排：加强提前提醒与第二次预约绑定，或缩短实验时长',
    };
  }

  const rules = [r1, r2, r3, r4, r5];
  const allGreenOriginal = rules.every((r) => r.status === 'green');
  const nextActionsOriginal = rules
    .filter((r) => r.status !== 'green')
    .map((r) => (r.status === 'missing' ? `${r.title}：还没填` : `${r.title}：${r.action || '待处理'}`));

  const originalSummary = allGreenOriginal
    ? '可以进正式实验'
    : '暂不能进正式实验，先处理下列项目';

  const rule4ReportOnly = hasApprovedRule4Change(ruleChanges);
  let effectiveSummary = originalSummary;
  let effectivePass = allGreenOriginal;

  if (rule4ReportOnly) {
    const otherFourGreen = [r1, r2, r3, r5].every((r) => r.status === 'green');
    if (otherFourGreen && r4.status === 'yellow') {
      effectivePass = true;
      effectiveSummary = '可以进正式实验（第④条按新口径只报告）';
    } else if (otherFourGreen && r4.status === 'green') {
      effectivePass = true;
      effectiveSummary = '可以进正式实验';
    } else {
      effectivePass = false;
      effectiveSummary = '暂不能进正式实验，先处理下列项目';
    }
  }

  return {
    rules,
    originalPass: allGreenOriginal,
    originalSummary,
    nextActionsOriginal,
    rule4ReportOnly,
    effectivePass,
    effectiveSummary,
  };
}
