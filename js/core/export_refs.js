import { containsChinese } from './cnki.js';
import { cleanDoi } from './parse_citation.js';

function titleCaseWord(w = '') {
  const s = String(w || '').trim();
  if (!s) return '';
  return s
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join('-');
}

function splitAuthors(authorsStr = '') {
  const s = String(authorsStr || '').trim();
  if (!s) return [];
  // 先去掉末尾的 et al. / 等 标记，以便自己判断
  const hadEtAl = /\bet\s+al\.?|等\s*$/i.test(s);
  const cleaned = s.replace(/[,，\s]*(?:et\s+al\.?|等)\s*$/i, '').trim();
  const isZh = containsChinese(cleaned);

  if (isZh) {
    const arr = cleaned.split(/[,，、;；]+/).map((x) => x.trim()).filter(Boolean);
    return hadEtAl ? [...arr, '__ETAL__'] : arr;
  }

  // 分号优先（我们入库 Crossref 时用 '; ' 连接）
  if (cleaned.includes(';')) {
    const arr = cleaned.split(';').map((x) => x.trim()).filter(Boolean);
    return hadEtAl ? [...arr, '__ETAL__'] : arr;
  }

  // APA 格式 "Surname, F. M., & Surname2, G." -> 按 ", &" 或 ")," 等切片
  const parts = cleaned
    .replace(/,\s*&\s*/g, ', ')
    .replace(/\s*&\s*/g, ', ')
    .split(/,\s+/)
    .map((x) => x.replace(/[,，]+$/g, '').trim())
    .filter(Boolean);

  const grouped = [];
  for (let i = 0; i < parts.length; i += 1) {
    const cur = parts[i];
    const next = parts[i + 1];
    // 如果 next 看起来是名字缩写（如 "R. A." / "P.-L. P." / "J."）则和 cur 合并
    if (next && /^[A-Z]\.(?:[-\s]*[A-Z]\.)*$/.test(next)) {
      grouped.push(`${cur}, ${next}`);
      i += 1;
    } else {
      grouped.push(cur);
    }
  }
  return hadEtAl ? [...grouped, '__ETAL__'] : grouped;
}

function formatSingleWesternAuthor(author, uppercaseSurname) {
  if (author === '__ETAL__') return 'et al';
  let surname = '';
  let given = '';
  if (author.includes(',')) {
    const [s, g] = author.split(',');
    surname = (s || '').trim();
    given = (g || '').trim();
  } else {
    const toks = author.split(/\s+/).filter(Boolean);
    surname = toks[0] || '';
    given = toks.slice(1).join(' ');
  }

  const formattedSurname = uppercaseSurname
    ? surname.toUpperCase()
    : titleCaseWord(surname);

  // 名缩写为大写首字母（不加点，空格分隔）
  const initials = given
    .replace(/\./g, ' ')
    .split(/[\s\-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase())
    .join(' ');

  return initials ? `${formattedSurname} ${initials}` : formattedSurname;
}

function formatAuthorsForGbt(ref, uppercaseSurname) {
  const isZh = containsChinese(`${ref.authors || ''} ${ref.title || ''}`);
  const list = splitAuthors(ref.authors || '');
  if (list.length === 0) return '';

  const hadEtAl = list[list.length - 1] === '__ETAL__';
  const realAuthors = list.filter((a) => a !== '__ETAL__');

  if (isZh) {
    const shown = realAuthors.slice(0, 3);
    const needEtAl = hadEtAl || realAuthors.length > 3;
    return needEtAl ? `${shown.join(', ')}, 等` : shown.join(', ');
  }

  const shown = realAuthors
    .slice(0, 3)
    .map((a) => formatSingleWesternAuthor(a, uppercaseSurname));
  const needEtAl = hadEtAl || realAuthors.length > 3;
  return needEtAl ? `${shown.join(', ')}, et al` : shown.join(', ');
}

function getTypeCode(ref) {
  if (ref.refType === 'C' || ref.refType === 'EB/OL' || ref.refType === 'J') {
    return ref.refType;
  }
  const text = `${ref.journal || ''} ${ref.doi || ''} ${ref.title || ''}`;
  if (/proceedings|\bCHI\s+\d{4}\b|conference/i.test(text)) return 'C';
  if (/arxiv|preprint/i.test(text)) return 'EB/OL';
  return 'J';
}

function formatOneGbt(ref, index, uppercaseSurname, includeUnverified) {
  const authors = formatAuthorsForGbt(ref, uppercaseSurname);
  const title = String(ref.title || '').trim();
  const typeCode = getTypeCode(ref);
  const journal = String(ref.journal || '').trim();
  const year = String(ref.year || '').trim();
  const vol = String(ref.volume || '').trim();
  const issue = String(ref.issue || '').trim();
  const pages = String(ref.pages || '').replace(/[–—]/g, '-').trim();
  const doi = cleanDoi(ref.doi || '');

  let body = `${authors ? `${authors}. ` : ''}${title}[${typeCode}]`;
  if (typeCode === 'C') {
    body += journal ? `//${journal}` : '.';
    if (year) body += `, ${year}`;
    if (pages) body += `: ${pages}`;
    body += '.';
  } else {
    body += '.';
    if (journal) body += ` ${journal}`;
    if (year) body += `, ${year}`;
    if (vol) body += `, ${vol}`;
    if (issue) body += `(${issue})`;
    if (pages) body += `: ${pages}`;
    body += '.';
  }
  if (doi) {
    body += ` https://doi.org/${doi}.`;
  }

  const unverifiedMark = includeUnverified && !ref.verified ? ' 【未核实】' : '';
  return `[${index + 1}] ${body}${unverifiedMark}`;
}

function formatOneBibTeX(ref, index, includeUnverified) {
  const typeCode = getTypeCode(ref);
  const bibType = typeCode === 'C' ? 'inproceedings' : typeCode === 'EB/OL' ? 'misc' : 'article';
  const rawAuthor = String(ref.authors || 'ref').split(/[,;]/)[0].trim().replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'ref';
  const key = `${rawAuthor}${ref.year || 'nd'}_${index + 1}`;
  const lines = [];
  if (includeUnverified && !ref.verified) {
    lines.push('% 【未核实】');
  }
  lines.push(`@${bibType}{${key},`);
  if (ref.authors) lines.push(`  author = {${ref.authors}},`);
  if (ref.title) lines.push(`  title = {${ref.title}},`);
  if (ref.journal) {
    lines.push(typeCode === 'C' ? `  booktitle = {${ref.journal}},` : `  journal = {${ref.journal}},`);
  }
  if (ref.year) lines.push(`  year = {${ref.year}},`);
  if (ref.volume) lines.push(`  volume = {${ref.volume}},`);
  if (ref.issue) lines.push(`  number = {${ref.issue}},`);
  if (ref.pages) lines.push(`  pages = {${String(ref.pages).replace(/[–—]/g, '-')}},`);
  if (ref.doi) lines.push(`  doi = {${cleanDoi(ref.doi)}},`);
  lines.push('}');
  return lines.join('\n');
}

/**
 * 导出参考文献：
 * @param {Array<object>} refs
 * @param {'gbt2025' | 'gbt2015' | 'bibtex'} format
 * @param {{ includeUnverified?: boolean }} [options]
 */
export function exportReferences(refs = [], format = 'gbt2025', options = {}) {
  const includeUnverified = Boolean(options.includeUnverified);
  const list = Array.isArray(refs) ? refs : [];
  const filtered = includeUnverified ? list : list.filter((r) => Boolean(r && r.verified));

  if (filtered.length === 0) {
    return { text: '', count: 0, unverifiedCount: 0 };
  }

  const unverifiedCount = filtered.filter((r) => !r.verified).length;
  let text = '';
  if (format === 'bibtex') {
    text = filtered.map((r, i) => formatOneBibTeX(r, i, includeUnverified)).join('\n\n');
  } else if (format === 'gbt2015') {
    text = filtered.map((r, i) => formatOneGbt(r, i, true, includeUnverified)).join('\n');
  } else {
    text = filtered.map((r, i) => formatOneGbt(r, i, false, includeUnverified)).join('\n');
  }

  return { text, count: filtered.length, unverifiedCount };
}
