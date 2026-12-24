/**
 * S8 引用护栏（纯函数，无界面依赖，供 node --test 直接测试）。
 * 只认已核实（verified === true）文献作为白名单。
 */

export const GUARD_WARNING_TEXT = '这条不在你核实过的文献里，别引用';

function normalizeDoi(raw = '') {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;。，；）)\]]+$/g, '')
    .toLowerCase();
}

function normalizeSurname(s = '') {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\u4e00-\u9fff]/g, '');
}

function extractSurnameFromRef(ref) {
  if (ref.firstAuthorSurname) return String(ref.firstAuthorSurname).trim();
  const a = String(ref.authors || '').trim();
  if (!a) return '';
  if (/[\u4e00-\u9fff]/.test(a)) {
    return a.split(/[,，、;；\s]/)[0].replace(/等$/, '').trim();
  }
  return a.split(/[,;\s]/)[0].trim();
}

/**
 * 构建已核实文献白名单（编号 [文1], [文2], ...）
 */
export function buildVerifiedRefWhitelist(refs = []) {
  const list = Array.isArray(refs) ? refs : [];
  const verified = list.filter((r) => r && r.verified === true);
  return verified.map((ref, idx) => ({
    code: `文${idx + 1}`,
    tag: `[文${idx + 1}]`,
    ref,
    normSurname: normalizeSurname(extractSurnameFromRef(ref)),
    year: String(ref.year || '').trim(),
    normDoi: normalizeDoi(ref.doi || ''),
  }));
}

/**
 * 扫描 AI 回复中的：
 * - 白名单编号（[文12]、R12）
 * - 陌生或未核实的 DOI
 * - 英文作者(年份) / 作者, 年份
 * - 中文姓名（年份）
 * 返回 { ok, flags: [{ text, reason, kind }], whitelist }
 */
export function guardAiReply(replyText = '', allRefs = []) {
  const text = String(replyText || '');
  const whitelist = buildVerifiedRefWhitelist(allRefs);
  const validCodes = new Set(whitelist.map((w) => w.code));
  const validDois = new Set(whitelist.map((w) => w.normDoi).filter(Boolean));
  const validAuthorYears = new Set(
    whitelist
      .filter((w) => w.normSurname && w.year)
      .map((w) => `${w.normSurname}|${w.year}`)
  );

  const flags = [];
  const seen = new Set();
  const pushFlag = (raw, kind, reason = GUARD_WARNING_TEXT) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = `${kind}:${clean}`;
    if (seen.has(key)) return;
    seen.add(key);
    flags.push({ text: clean, kind, reason });
  };

  // 1) 白名单编号检查：[文999]、R999
  const codeRe = /\[文(\d+)\]|\bR(\d+)\b/g;
  let cm;
  while ((cm = codeRe.exec(text)) !== null) {
    const num = cm[1] || cm[2];
    const code = `文${num}`;
    if (!validCodes.has(code)) {
      pushFlag(cm[0], 'code', GUARD_WARNING_TEXT);
    }
  }

  // 2) DOI 检查
  const doiRe = /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[^\s,;，；。！？）)"'\]>]+)/gi;
  let dm;
  while ((dm = doiRe.exec(text)) !== null) {
    const nd = normalizeDoi(dm[1]);
    if (nd && !validDois.has(nd)) {
      pushFlag(dm[0], 'doi', GUARD_WARNING_TEXT);
    }
  }

  // 3) 英文：Author (2020) / Author et al. (2020) / (Author, 2020) / (A & B, 2020)
  const enNarrRe = /\b([A-Z][A-Za-z'\-]+)(?:\s+et\s+al\.?|\s+(?:&|and)\s+[A-Z][A-Za-z'\-]+)?\s*[（(]\s*((?:19|20)\d{2})[a-z]?\s*[）)]/g;
  let em;
  while ((em = enNarrRe.exec(text)) !== null) {
    const ns = normalizeSurname(em[1]);
    const y = em[2];
    if (!validAuthorYears.has(`${ns}|${y}`)) {
      pushFlag(em[0], 'en_cite', GUARD_WARNING_TEXT);
    }
  }

  const enParenRe = /[（(]\s*([A-Z][A-Za-z'\-]+)(?:\s+et\s+al\.?|\s+(?:&|and)\s+[A-Z][A-Za-z'\-]+)?\s*[,，]\s*((?:19|20)\d{2})[a-z]?\s*[）)]/g;
  let pm;
  while ((pm = enParenRe.exec(text)) !== null) {
    const ns = normalizeSurname(pm[1]);
    const y = pm[2];
    if (!validAuthorYears.has(`${ns}|${y}`)) {
      pushFlag(pm[0], 'en_cite', GUARD_WARNING_TEXT);
    }
  }

  // 4) 中文：姓名（2023） / 姓名等(2023)
  const zhCiteRe = /([\u4e00-\u9fff]{2,6})(?:等|等人)?[（(]\s*((?:19|20)\d{2})[a-z]?\s*[）)]/g;
  let zm;
  while ((zm = zhCiteRe.exec(text)) !== null) {
    const ns = normalizeSurname(zm[1]);
    const y = zm[2];
    if (!validAuthorYears.has(`${ns}|${y}`)) {
      pushFlag(zm[0], 'zh_cite', GUARD_WARNING_TEXT);
    }
  }

  return {
    ok: flags.length === 0,
    flags,
    whitelist,
  };
}
