import { containsChinese } from './cnki.js';
import { cleanDoi, extractFirstAuthorSurname, parseCitationInput } from './parse_citation.js';

function makeEntry(raw, fields = {}, needsManual = false) {
  const title = String(fields.title || '').trim();
  const doi = cleanDoi(fields.doi || '');
  const authors = String(fields.authors || '').trim();
  const year = String(fields.year || '').trim();
  const journal = String(fields.journal || '').trim();
  const volume = String(fields.volume || '').trim();
  const issue = String(fields.issue || '').trim();
  const pages = String(fields.pages || '').replace(/[–—]/g, '-').trim();
  const isChinese = containsChinese(`${title} ${authors} ${raw}`);
  const firstAuthorSurname = fields.firstAuthorSurname || extractFirstAuthorSurname(authors);

  return {
    raw: String(raw || '').trim(),
    title,
    authors,
    firstAuthorSurname,
    year,
    journal,
    volume,
    issue,
    pages,
    doi,
    isChinese,
    refType: fields.refType || guessRefType(raw, journal, doi),
    needsManual: Boolean(needsManual || (!title && !doi)),
  };
}

function guessRefType(raw = '', journal = '', doi = '') {
  const text = `${raw} ${journal} ${doi}`;
  if (/\[C\]|@inproceedings|proceedings|\bCHI\s+\d{4}\b|conference/i.test(text)) return 'C';
  if (/\[EB\/OL\]|preprint|arxiv|https?:\/\//i.test(text) && !/\[J\]/i.test(text)) {
    if (/arxiv|preprint/i.test(text)) return 'EB/OL';
  }
  return 'J';
}

function parseBibTeXEntries(text) {
  const results = [];
  const entryRe = /@([a-zA-Z]+)\s*\{\s*([^,]+),([\s\S]*?)\n\s*\}/g;
  let m;
  while ((m = entryRe.exec(text)) !== null) {
    const entryType = m[1].toLowerCase();
    const body = m[3];
    const fields = {};
    const fieldRe = /(\w+)\s*=\s*(?:\{([^}]*)\}|"([^"]*)"|([^\s,}]+))/g;
    let fm;
    while ((fm = fieldRe.exec(body)) !== null) {
      fields[fm[1].toLowerCase()] = (fm[2] ?? fm[3] ?? fm[4] ?? '').trim();
    }
    const refType =
      entryType === 'inproceedings' || entryType === 'conference'
        ? 'C'
        : entryType === 'misc' || entryType === 'online'
        ? 'EB/OL'
        : 'J';
    results.push(
      makeEntry(m[0], {
        title: fields.title || '',
        authors: (fields.author || '').replace(/\s+and\s+/gi, ', '),
        year: fields.year || '',
        journal: fields.journal || fields.booktitle || '',
        volume: fields.volume || '',
        issue: fields.number || '',
        pages: fields.pages || '',
        doi: fields.doi || '',
        refType,
      })
    );
  }
  return results;
}

function parseMarkdownTable(lines) {
  const rows = lines
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && l.endsWith('|'));
  if (rows.length < 2) return null;

  const splitRow = (r) =>
    r
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());

  const headers = splitRow(rows[0]).map((h) => h.toLowerCase());
  const dataRows = rows.slice(1).filter((r) => !/^\|[\s\-:|]+\|$/.test(r));
  if (dataRows.length === 0) return null;

  const colIdx = (names) => headers.findIndex((h) => names.some((n) => h.includes(n)));
  const iTitle = colIdx(['题名', '标题', 'title']);
  const iAuthor = colIdx(['作者', 'author']);
  const iYear = colIdx(['年', 'year']);
  const iJournal = colIdx(['刊', '来源', 'journal', 'venue']);
  const iDoi = colIdx(['doi']);

  if (iTitle === -1 && iDoi === -1) return null;

  return dataRows.map((r) => {
    const cells = splitRow(r);
    return makeEntry(r, {
      title: iTitle >= 0 ? cells[iTitle] : '',
      authors: iAuthor >= 0 ? cells[iAuthor] : '',
      year: iYear >= 0 ? cells[iYear] : '',
      journal: iJournal >= 0 ? cells[iJournal] : '',
      doi: iDoi >= 0 ? cells[iDoi] : '',
    });
  });
}

function parseTsvTable(lines) {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length === 0 || !nonEmpty.every((l) => l.includes('\t'))) return null;

  const firstCells = nonEmpty[0].split('\t').map((c) => c.trim().toLowerCase());
  const hasHeader = firstCells.some((h) =>
    ['题名', '标题', 'title', '作者', 'author', 'doi', 'year', '年'].some((k) => h.includes(k))
  );

  if (hasHeader && nonEmpty.length >= 2) {
    const colIdx = (names) => firstCells.findIndex((h) => names.some((n) => h.includes(n)));
    const iTitle = colIdx(['题名', '标题', 'title']);
    const iAuthor = colIdx(['作者', 'author']);
    const iYear = colIdx(['年', 'year']);
    const iJournal = colIdx(['刊', '来源', 'journal', 'venue']);
    const iDoi = colIdx(['doi']);
    return nonEmpty.slice(1).map((line) => {
      const cells = line.split('\t').map((c) => c.trim());
      return makeEntry(line, {
        title: iTitle >= 0 ? cells[iTitle] : '',
        authors: iAuthor >= 0 ? cells[iAuthor] : '',
        year: iYear >= 0 ? cells[iYear] : '',
        journal: iJournal >= 0 ? cells[iJournal] : '',
        doi: iDoi >= 0 ? cells[iDoi] : '',
      });
    });
  }

  return nonEmpty.map((line) => {
    const cells = line.split('\t').map((c) => c.trim());
    const doiCell = cells.find((c) => /10\.\d{4,9}\//.test(c)) || '';
    const yearCell = cells.find((c) => /^(?:19|20)\d{2}$/.test(c)) || '';
    const textCells = cells.filter((c) => c && c !== doiCell && c !== yearCell);
    return makeEntry(line, {
      title: textCells[0] || '',
      authors: textCells[1] || '',
      year: yearCell,
      doi: doiCell,
    });
  });
}

function parseGbtLine(line) {
  // 例：Zhang E, Ye Y, Ni S. Title here[J]. Journal Name, 2025, 34(5): 1689-1699. https://doi.org/...
  const typeMatch = line.match(/\[(J|C|M|D|R|S|P|N|EB\/OL)(?:\/OL)?\]/);
  if (!typeMatch || typeMatch.index === undefined) return null;

  const refType = typeMatch[1] === 'C' ? 'C' : typeMatch[1] === 'EB/OL' ? 'EB/OL' : 'J';
  let doi = '';
  const dm = line.match(/https?:\/\/(?:dx\.)?doi\.org\/([^\s]+)|doi:\s*(10\.\d{4,9}\/[^\s]+)|\b(10\.\d{4,9}\/[^\s]+)\b/i);
  if (dm) doi = cleanDoi(dm[1] || dm[2] || dm[3] || '');

  const beforeType = line.slice(0, typeMatch.index).trim();
  const afterType = line.slice(typeMatch.index + typeMatch[0].length).replace(/^[.\s/]+/, '').trim();

  let authors = '';
  let title = '';
  const dotIdx = beforeType.indexOf('.');
  if (dotIdx > 0) {
    authors = beforeType.slice(0, dotIdx).trim();
    title = beforeType.slice(dotIdx + 1).trim();
  } else {
    title = beforeType;
  }

  let journal = '';
  let year = '';
  let volume = '';
  let issue = '';
  let pages = '';

  const jMatch = afterType.match(/^([^,，]+?)[,，]\s*((?:19|20)\d{2})(?:\s*[,，]\s*(\d+))?(?:\s*\(([^)]+)\))?(?:\s*[:：]\s*(\d+\s*[-–—]\s*\d+|\w+))?/);
  if (jMatch) {
    journal = jMatch[1].trim();
    year = jMatch[2] || '';
    volume = jMatch[3] || '';
    issue = (jMatch[4] || '').trim();
    pages = (jMatch[5] || '').replace(/[–—]/g, '-').trim();
  } else {
    const ym = afterType.match(/\b((?:19|20)\d{2})\b/);
    if (ym) year = ym[1];
  }

  return makeEntry(line, { authors, title, year, journal, volume, issue, pages, doi, refType });
}

function parseAiProse(text) {
  const results = [];
  const seen = new Set();

  const pushUnique = (entry) => {
    const key = `${entry.doi}|${entry.title.toLowerCase()}|${entry.firstAuthorSurname.toLowerCase()}|${entry.year}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(entry);
  };

  // 1) 提取文中 DOI
  const doiRe = /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[^\s,;，；。！？）)”"']+)/gi;
  let dm;
  while ((dm = doiRe.exec(text)) !== null) {
    const d = cleanDoi(dm[1]);
    if (d) pushUnique(makeEntry(dm[0], { doi: d }));
  }

  // 2) 提取书名号 / 引号里的题名
  const titleRe = /《([^》]{3,120})》|“([^”]{6,160})”|"([^"]{6,160})"/g;
  let tm;
  while ((tm = titleRe.exec(text)) !== null) {
    const t = (tm[1] || tm[2] || tm[3] || '').trim();
    if (t) pushUnique(makeEntry(tm[0], { title: t }));
  }

  // 3) 提取括号里的作者+年份：(Author, 2020) / (A et al., 2021) / 作者（2023）
  const enParenRe = /\(([A-Z][A-Za-z'\-\s&.,]+?(?:et\s+al\.)?),?\s*((?:19|20)\d{2}[a-z]?)\)/g;
  let em;
  while ((em = enParenRe.exec(text)) !== null) {
    pushUnique(
      makeEntry(em[0], {
        authors: em[1].trim(),
        year: em[2].replace(/[a-z]$/i, ''),
      }, true)
    );
  }

  const zhCiteRe = /(?:([\u4e00-\u9fff]{2,6}(?:等)?)[（(]\s*((?:19|20)\d{2})\s*[）)]|[（(]\s*([\u4e00-\u9fff]{2,6}(?:等)?)[,，]\s*((?:19|20)\d{2})\s*[）)])/g;
  let zm;
  while ((zm = zhCiteRe.exec(text)) !== null) {
    pushUnique(
      makeEntry(zm[0], {
        authors: (zm[1] || zm[3] || '').trim(),
        year: zm[2] || zm[4] || '',
      }, true)
    );
  }

  return results;
}

/**
 * 批量粘贴解析入口：
 * 自动识别 BibTeX、Markdown 表格、制表符表格、编号/[1] 列表、GB/T 7714 行、APA 行、整段 AI 回答。
 * 读不懂的行原样保留并标 needsManual: true，不猜字段。
 * @param {string} rawText
 * @returns {Array<object>}
 */
export function parseBatchInput(rawText = '') {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  // 1. BibTeX
  if (/@[a-zA-Z]+\s*\{/.test(text)) {
    const bib = parseBibTeXEntries(text);
    if (bib.length > 0) return bib;
  }

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 2. Markdown 表格
  if (lines.length >= 2 && lines[0].startsWith('|') && lines[0].endsWith('|')) {
    const md = parseMarkdownTable(lines);
    if (md && md.length > 0) return md;
  }

  // 3. 制表符表格
  if (lines.length >= 1 && lines.every((l) => l.includes('\t'))) {
    const tsv = parseTsvTable(lines);
    if (tsv && tsv.length > 0) return tsv;
  }

  // 4. 逐行判断是否为引文列表（编号列表、[1] 样式、GB/T 7714、APA）
  const looksLikeList =
    lines.length >= 1 &&
    lines.some(
      (l) =>
        /^(?:\[\d+\]|\d+[.)、])\s+/.test(l) ||
        /\(\d{4}[a-z]?\)/.test(l) ||
        /\[(J|C|EB\/OL|M|D|R)(?:\/OL)?\]/.test(l) ||
        /10\.\d{4,9}\//.test(l)
    );

  // 判断是否为“整段 AI 回答”（单段中文/英文叙述，含多个句号或书名号/引号，无列表前缀）
  const isAiProseParagraph =
    !looksLikeList ||
    (lines.length === 1 &&
      !/^(?:\[\d+\]|\d+[.)、])\s+/.test(text) &&
      !/\[(J|C|EB\/OL|M|D|R)(?:\/OL)?\]/.test(text) &&
      (text.match(/[。！？]/g) || []).length >= 2);

  if (isAiProseParagraph && lines.length <= 3 && (!lines.every((l) => /\(\d{4}[a-z]?\)/.test(l)) || (text.match(/[。！？]/g) || []).length >= 2)) {
    const extracted = parseAiProse(text);
    if (extracted.length > 0) return extracted;
  }

  // 5. 逐行解析列表
  const out = [];
  for (const rawLine of lines) {
    // 去掉行首编号："1. " / "[1] " / "1) "
    const stripped = rawLine.replace(/^(?:\[\d+\]|\d+[.)、])\s+/, '').trim();
    if (!stripped) continue;

    // 优先 GB/T 7714
    const gbt = parseGbtLine(stripped);
    if (gbt) {
      out.push(gbt);
      continue;
    }

    // 否则走 S3 parseCitationInput（支持 APA、DOI、题名）
    const p = parseCitationInput(stripped);
    if (p.isAuthorYearOnly) {
      out.push(makeEntry(rawLine, { authors: p.authors, year: p.year }, true));
      continue;
    }

    const parsedLooksStructured = Boolean(p.doi || p.year || p.authors || p.journal);
    if (!parsedLooksStructured || (p.title && p.title.length < 4 && !p.doi)) {
      out.push(makeEntry(rawLine, {}, true));
      continue;
    }

    out.push(
      makeEntry(
        rawLine,
        {
          title: p.title,
          authors: p.authors,
          firstAuthorSurname: p.firstAuthorSurname,
          year: p.year,
          journal: p.journal,
          volume: p.volume,
          issue: p.issue,
          pages: p.pages,
          doi: p.doi,
        },
        false
      )
    );
  }

  return out;
}
