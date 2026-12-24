import { containsChinese } from './cnki.js';

/**
 * 规范化 DOI：去前缀、去末尾句号/标点、转小写
 * @param {unknown} raw
 * @returns {string}
 */
export function cleanDoi(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  s = s.replace(/^doi:\s*/i, '');
  s = s.replace(/[.,;)\]]+$/g, '');
  return s.trim().toLowerCase();
}

const DOI_EXTRACT_RE = /\b(10\.\d{4,9}\/[^\s,;)\]]+)/i;
const YEAR_EXTRACT_RE = /\((\d{4})[a-z]?\)|\b((?:19|20)\d{2})\b/;
const VOL_ISSUE_PAGE_RE =
  /,\s*(\d{1,4})(?:\s*\(([^)]+)\))?\s*[,:]\s*(\d+\s*[-–—]\s*\d+|\d+)/;

/**
 * 从作者片段中提取第一作者姓氏（中文保留完整姓名）
 * @param {string} authorPart
 * @returns {string}
 */
export function extractFirstAuthorSurname(authorPart = '') {
  const s = String(authorPart || '').trim();
  if (!s) return '';
  if (containsChinese(s)) {
    return s.split(/[,，、;；]/)[0].trim();
  }
  // APA 格式通常为 "Surname, F. M., ..."
  const firstChunk = s.split(/\s*(?:&|,|\band\b|\bet\s+al\.?)/i)[0].trim();
  if (!firstChunk) return '';
  // 若是 "First Surname" 形式取最后一个词
  if (s.includes(',') && firstChunk === s.split(',')[0].trim()) {
    return firstChunk;
  }
  const tokens = firstChunk.split(/\s+/).filter(Boolean);
  return tokens[tokens.length - 1] || '';
}

/**
 * 解析用户输入：支持 DOI、整条引文（英文 APA 或中文）、题名、仅作者+年份
 * @param {string} rawInput
 */
export function parseCitationInput(rawInput = '') {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return {
      raw: '',
      doi: '',
      title: '',
      authors: '',
      firstAuthorSurname: '',
      year: '',
      journal: '',
      volume: '',
      issue: '',
      pages: '',
      isChinese: false,
      isDoiOnly: false,
      isAuthorYearOnly: false,
    };
  }

  let working = raw;
  let doi = '';

  // 提取 DOI（支持带 URL 或 bare DOI）
  const doiMatch = working.match(/https?:\/\/(?:dx\.)?doi\.org\/([^\s]+)|doi:\s*(10\.\d{4,9}\/[^\s]+)|\b(10\.\d{4,9}\/[^\s]+)\b/i);
  if (doiMatch) {
    doi = cleanDoi(doiMatch[1] || doiMatch[2] || doiMatch[3] || '');
    working = working.replace(doiMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  // 仅输入了 DOI
  const strippedCheck = working.replace(/[.,;()\s]/g, '');
  if (doi && !strippedCheck) {
    return {
      raw,
      doi,
      title: '',
      authors: '',
      firstAuthorSurname: '',
      year: '',
      journal: '',
      volume: '',
      issue: '',
      pages: '',
      isChinese: false,
      isDoiOnly: true,
      isAuthorYearOnly: false,
    };
  }

  const isChinese = containsChinese(working);
  let authors = '';
  let firstAuthorSurname = '';
  let year = '';
  let title = '';
  let journal = '';
  let volume = '';
  let issue = '';
  let pages = '';

  // 尝试按 "(年份)" 切分 APA 引文
  const parenYearMatch = working.match(/\((\d{4})[a-z]?\)\.?/);
  if (parenYearMatch && parenYearMatch.index !== undefined) {
    year = parenYearMatch[1];
    authors = working.slice(0, parenYearMatch.index).trim().replace(/[.,，。]+$/, '');
    firstAuthorSurname = extractFirstAuthorSurname(authors);

    const afterYear = working.slice(parenYearMatch.index + parenYearMatch[0].length).trim();
    if (!afterYear) {
      // 只有作者和年份，无题名
      return {
        raw,
        doi,
        title: '',
        authors,
        firstAuthorSurname,
        year,
        journal: '',
        volume: '',
        issue: '',
        pages: '',
        isChinese,
        isDoiOnly: false,
        isAuthorYearOnly: true,
      };
    }

    // 分离题名与刊名/卷/期/页
    const vipMatch = afterYear.match(VOL_ISSUE_PAGE_RE);
    let beforeVip = afterYear;
    if (vipMatch && vipMatch.index !== undefined) {
      volume = vipMatch[1] || '';
      issue = (vipMatch[2] || '').trim();
      pages = (vipMatch[3] || '').replace(/[–—]/g, '-').replace(/\s+/g, '');
      beforeVip = afterYear.slice(0, vipMatch.index).trim();
    }

    // 切分题名和刊名：找最后一个句号/英文句号
    const parts = beforeVip.split(/\s*[.。]\s*/).filter(Boolean);
    if (parts.length >= 2) {
      journal = parts.pop().trim();
      title = parts.join('. ').trim();
    } else if (parts.length === 1) {
      title = parts[0].trim();
    }
  } else {
    // 非 APA 括号年份格式：检查是否形如 "Bjork 2013"（只有作者和年份）
    const shortAuthorYear = working.match(/^([A-Za-z\u4e00-\u9fff'\-\s&,]{1,40})\s+((?:19|20)\d{2})$/);
    if (shortAuthorYear) {
      const candidateAuthors = shortAuthorYear[1].trim();
      const wordCount = candidateAuthors.split(/\s+/).filter(Boolean).length;
      if (wordCount <= 3) {
        return {
          raw,
          doi,
          title: '',
          authors: candidateAuthors,
          firstAuthorSurname: extractFirstAuthorSurname(candidateAuthors),
          year: shortAuthorYear[2],
          journal: '',
          volume: '',
          issue: '',
          pages: '',
          isChinese,
          isDoiOnly: false,
          isAuthorYearOnly: true,
        };
      }
    }

    // 否则当作题名处理
    title = working.replace(/[。.]$/, '').trim();
    const ym = working.match(YEAR_EXTRACT_RE);
    if (ym) {
      // 仅当末尾独立年份出现时记录，避免误抓题名中的年份
      if (/\b(?:19|20)\d{2}\b$/.test(working)) {
        year = ym[1] || ym[2] || '';
      }
    }
  }

  return {
    raw,
    doi,
    title,
    authors,
    firstAuthorSurname,
    year,
    journal,
    volume,
    issue,
    pages,
    isChinese,
    isDoiOnly: false,
    isAuthorYearOnly: false,
  };
}
