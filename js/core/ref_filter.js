import { containsChinese } from './cnki.js';
import { normalizeDoi, normalizeTitle } from './merge.js';

/**
 * 筛选文献库
 */
export function filterReferences(refs = [], filters = {}) {
  const list = Array.isArray(refs) ? refs : [];
  const status = filters.status || 'all';
  const purpose = filters.purpose || 'all';
  const lang = filters.lang || 'all';
  const source = filters.source || 'all';

  return list.filter((r) => {
    if (!r) return false;
    if (status === 'verified' && !r.verified) return false;
    if (status === 'pending' && r.verified) return false;

    if (purpose !== 'all') {
      const bindings = Array.isArray(r.bindings) ? r.bindings : [];
      if (!bindings.some((b) => b && b.purpose === purpose)) return false;
    }

    const isZh = containsChinese(`${r.title || ''} ${r.authors || ''}`);
    if (lang === 'zh' && !isZh) return false;
    if (lang === 'en' && isZh) return false;

    if (source !== 'all' && (r.sourceTag || '') !== source) return false;

    return true;
  });
}

/**
 * 查找重复条目（按规范化 DOI 或题名分组），用于合并提示
 */
export function findDuplicateGroups(refs = []) {
  const list = Array.isArray(refs) ? refs : [];
  const byKey = new Map();

  for (const r of list) {
    if (!r) continue;
    const d = normalizeDoi(r.doi);
    const t = normalizeTitle(r.title);
    const key = d ? `doi:${d}` : t ? `title:${t}` : '';
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  }

  return [...byKey.values()].filter((group) => group.length > 1);
}

/**
 * 合并两条重复文献：保留已核实状态，补齐空字段，合并用途绑定
 */
export function mergeDuplicateRefs(keepRef, dropRef) {
  const bindingsA = Array.isArray(keepRef.bindings) ? keepRef.bindings : [];
  const bindingsB = Array.isArray(dropRef.bindings) ? dropRef.bindings : [];
  return {
    ...dropRef,
    ...keepRef,
    id: keepRef.id,
    title: keepRef.title || dropRef.title || '',
    authors: keepRef.authors || dropRef.authors || '',
    year: keepRef.year || dropRef.year || '',
    journal: keepRef.journal || dropRef.journal || '',
    volume: keepRef.volume || dropRef.volume || '',
    issue: keepRef.issue || dropRef.issue || '',
    pages: keepRef.pages || dropRef.pages || '',
    doi: keepRef.doi || dropRef.doi || '',
    url: keepRef.url || dropRef.url || '',
    verified: Boolean(keepRef.verified || dropRef.verified),
    verdict: keepRef.verified ? keepRef.verdict : dropRef.verdict || keepRef.verdict,
    bindings: [...bindingsA, ...bindingsB],
  };
}
