import { normalizeSurname } from './match.js';
import { extractFirstAuthorSurname } from './parse_citation.js';

/**
 * 从正文中提取引用标记：
 * - (Author, Year) / (A & B, Year) / (A et al., Year) / 多条分号分隔
 * - 中文：作者（年） / 作者等（年）
 * - 数字：[1]、[2, 5]、[2-4]
 */
export function extractInTextCitations(bodyText = '') {
  const text = String(bodyText || '');
  const authorYears = [];
  const numericIndices = new Set();

  // 1) 括号英文引用：(Bjork, 2013; Roediger & Karpicke, 2006)
  const parenRe = /\(([^()]{3,160})\)/g;
  let pm;
  while ((pm = parenRe.exec(text)) !== null) {
    const inner = pm[1];
    if (!/(?:19|20)\d{2}/.test(inner)) continue;
    const segments = inner.split(/[;；]/);
    for (const seg of segments) {
      const m = seg.trim().match(/^([A-Za-z\u4e00-\u9fff][A-Za-z\u4e00-\u9fff'\-\s&.,]*?)[,，]?\s*((?:19|20)\d{2})[a-z]?$/);
      if (!m) continue;
      const rawAuthor = m[1].trim();
      const year = m[2];
      const surname = extractFirstAuthorSurname(rawAuthor);
      if (surname) {
        authorYears.push({
          raw: `(${seg.trim()})`,
          surname,
          normSurname: normalizeSurname(surname),
          year,
        });
      }
    }
  }

  // 2) 中文叙述式引用：张恩铭（2023） / 陈功香等（2004）
  const zhRe = /([\u4e00-\u9fff]{2,6})(?:等|等人)?[（(]\s*((?:19|20)\d{2})[a-z]?\s*[）)]/g;
  let zm;
  while ((zm = zhRe.exec(text)) !== null) {
    const surname = zm[1].trim();
    const year = zm[2];
    authorYears.push({
      raw: zm[0],
      surname,
      normSurname: normalizeSurname(surname),
      year,
    });
  }

  // 3) 英文叙述式引用：Bjork et al. (2013) / Bjork (2013)
  const enNarrRe = /\b([A-Z][A-Za-z'\-]+)(?:\s+et\s+al\.?|\s+(?:&|and)\s+[A-Z][A-Za-z'\-]+)?\s*\(((?:19|20)\d{2})[a-z]?\)/g;
  let em;
  while ((em = enNarrRe.exec(text)) !== null) {
    const surname = em[1].trim();
    const year = em[2];
    authorYears.push({
      raw: em[0],
      surname,
      normSurname: normalizeSurname(surname),
      year,
    });
  }

  // 4) 数字方括号：[1]、[2, 5]、[2-4]、[2–4]
  const numRe = /\[(\d+(?:\s*[-–—,，]\s*\d+)*)\]/g;
  let nm;
  while ((nm = numRe.exec(text)) !== null) {
    const parts = nm[1].split(/[,，]/);
    for (const part of parts) {
      const rangeMatch = part.trim().match(/^(\d+)\s*[-–—]\s*(\d+)$/);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const end = Number(rangeMatch[2]);
        if (start <= end && end - start <= 100) {
          for (let i = start; i <= end; i += 1) numericIndices.add(i);
        }
      } else if (/^\d+$/.test(part.trim())) {
        numericIndices.add(Number(part.trim()));
      }
    }
  }

  // 对 authorYears 去重
  const seen = new Set();
  const uniqueAuthorYears = [];
  for (const item of authorYears) {
    const k = `${item.normSurname}|${item.year}`;
    if (seen.has(k)) continue;
    seen.add(k);
    uniqueAuthorYears.push(item);
  }

  return {
    authorYears: uniqueAuthorYears,
    numericIndices: [...numericIndices].sort((a, b) => a - b),
  };
}

/**
 * 正文与参考文献表对账：
 * 输出：
 * - citedNotListed: 引了没列
 * - listedNotCited: 列了没引
 * - suspectedMismatch: 疑似对应但有出入（如同作者不同年）
 */
export function reconcileCitations(bodyText = '', refList = []) {
  const extracted = extractInTextCitations(bodyText);
  const refs = Array.isArray(refList) ? refList : [];

  const refMeta = refs.map((r, idx) => {
    const surname = r.firstAuthorSurname || extractFirstAuthorSurname(r.authors || '');
    return {
      index: idx + 1,
      ref: r,
      surname,
      normSurname: normalizeSurname(surname),
      year: String(r.year || '').trim(),
      label: r.title || r.authors || r.doi || r.id || `第 ${idx + 1} 条`,
    };
  });

  const matchedRefIndices = new Set();
  const citedNotListed = [];
  const suspectedMismatch = [];

  // 1) 数字引用对账
  for (const num of extracted.numericIndices) {
    if (num >= 1 && num <= refMeta.length) {
      matchedRefIndices.add(num);
    } else {
      citedNotListed.push({
        label: `[${num}]`,
        reason: `正文引了 [${num}]，但参考文献表只有 ${refMeta.length} 条`,
      });
    }
  }

  // 2) 作者-年份引用对账
  for (const cite of extracted.authorYears) {
    const exact = refMeta.find(
      (rm) => rm.normSurname && rm.normSurname === cite.normSurname && rm.year === cite.year
    );
    if (exact) {
      matchedRefIndices.add(exact.index);
      continue;
    }

    const sameAuthor = refMeta.find(
      (rm) => rm.normSurname && rm.normSurname === cite.normSurname
    );
    if (sameAuthor) {
      matchedRefIndices.add(sameAuthor.index);
      suspectedMismatch.push({
        cited: cite.raw,
        listed: `${sameAuthor.surname} (${sameAuthor.year}) ${sameAuthor.label}`,
        reason: `作者一致（${cite.surname}），但年份对不上（正文 ${cite.year}，文献表 ${sameAuthor.year || '空'}）`,
      });
      continue;
    }

    citedNotListed.push({
      label: cite.raw,
      reason: '正文引用了，参考文献表里没找到对应条目',
    });
  }

  const listedNotCited = refMeta
    .filter((rm) => !matchedRefIndices.has(rm.index))
    .map((rm) => ({
      index: rm.index,
      label: `${rm.surname ? `${rm.surname} (${rm.year || '?'}) ` : ''}${rm.label}`,
    }));

  return {
    citedNotListed,
    listedNotCited,
    suspectedMismatch,
    stats: {
      inTextCount: extracted.authorYears.length + extracted.numericIndices.length,
      refCount: refMeta.length,
    },
  };
}
