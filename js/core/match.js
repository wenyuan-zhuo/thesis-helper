import { cleanDoi } from './parse_citation.js';

export const VERDICT_LABELS = {
  retracted: '撤稿提醒',
  mismatch: '信息对不上',
  preprint: '预印本提醒',
  verified: '已核实',
  not_found: '没查到',
  insufficient: '信息太少，请补题名',
  doi_confirm: '请确认是否就是这篇',
  manual_zh: '请去知网手动核对',
  service_error: '暂时没连上',
};

const JOURNAL_ABBR_GROUPS = [
  ['annual review of psychology', 'annu rev psychol', 'ann rev psychol'],
  ['psychological science', 'psychol sci'],
  ['behaviour information technology', 'behavior information technology', 'behav inf technol'],
  ['cognitive science', 'cogn sci'],
  ['proceedings of the national academy of sciences', 'proceedings of the national academy of sciences of the united states of america', 'pnas', 'proc natl acad sci', 'proc natl acad sci usa'],
  ['journal of educational psychology', 'j educ psychol'],
  ['metacognition and learning', 'metacogn learn'],
];

/**
 * 解码常见 HTML 实体（只作纯文字显示与比对）
 */
export function decodeBasicEntities(str = '') {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

/**
 * 规范化题名：先去 "RETRACTED:" 类前缀，全半角归一、小写、去标点、折叠空格
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeTitleForMatch(raw) {
  let s = decodeBasicEntities(raw);
  // 全半角归一
  if (typeof s.normalize === 'function') {
    s = s.normalize('NFKC');
  }
  s = s.trim();
  // 去掉 RETRACTED: / WITHDRAWN: 类前缀
  s = s.replace(/^(?:\[?\s*(?:retracted|withdrawn|retraction)\s*(?:article|paper)?\s*\]?\s*[:：\-—]\s*)+/i, '');
  s = s.toLowerCase();
  s = s.replace(/[\s\u3000]+/g, ' ');
  s = s.replace(/[.,;:!?'"“”‘’()（）[\]{}<>《》〈〉、，。；：！？\-–—_/\\|&]/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * 计算编辑距离（Levenshtein distance）
 */
export function levenshteinDistance(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const sc = s.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = sc === t.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/**
 * 题名相似度：1 - 编辑距离 / 较长长度
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function titleSimilarity(a, b) {
  const na = normalizeTitleForMatch(a);
  const nb = normalizeTitleForMatch(b);
  if (!na && !nb) return 1;
  if (!na || !nb) return 0;
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(na, nb) / maxLen;
}

/**
 * 判断输入是否只写了主标题、漏掉了副标题
 * @param {string} inputTitle
 * @param {string} foundTitle
 * @returns {boolean}
 */
export function isSubtitleOmitted(inputTitle, foundTitle) {
  const rawFound = decodeBasicEntities(foundTitle).trim();
  const cleanFound = rawFound.replace(/^(?:retracted|withdrawn)\s*[:：]\s*/i, '');
  const parts = cleanFound.split(/\s*[:：]\s*/);
  if (parts.length < 2) return false;
  const mainOnly = parts[0];
  const inputSimToFull = titleSimilarity(inputTitle, cleanFound);
  const inputSimToMain = titleSimilarity(inputTitle, mainOnly);
  return inputSimToMain >= 0.92 && inputSimToFull < 0.92;
}

/**
 * 规范化第一作者姓氏：忽略重音符号、小写、去标点
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeSurname(name) {
  let s = String(name || '').trim();
  if (typeof s.normalize === 'function') {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  return s.toLowerCase().replace(/[^a-z\u4e00-\u9fff]/g, '');
}

/**
 * 规范化刊名，并支持常见缩写匹配
 */
export function normalizeJournalName(name) {
  let s = decodeBasicEntities(name);
  if (typeof s.normalize === 'function') s = s.normalize('NFKC');
  return s
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/\b(?:the|of)\b/g, (m) => m)
    .replace(/[.,;:()\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function journalsMatch(a, b) {
  const na = normalizeJournalName(a);
  const nb = normalizeJournalName(b);
  if (!na || !nb) return null;
  if (na === nb) return true;

  for (const group of JOURNAL_ABBR_GROUPS) {
    const inA = group.includes(na);
    const inB = group.includes(nb);
    if (inA && inB) return true;
  }
  return titleSimilarity(na, nb) >= 0.88;
}

export function normalizePages(pages) {
  if (!pages) return '';
  return String(pages)
    .trim()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '');
}

function extractYearFromDateParts(obj) {
  if (obj && Array.isArray(obj['date-parts']) && Array.isArray(obj['date-parts'][0])) {
    const y = obj['date-parts'][0][0];
    if (y) return String(y);
  }
  return '';
}

/**
 * 把 Crossref 单条 work 标准化
 */
export function extractCrossrefRecord(item) {
  if (!item || typeof item !== 'object') return null;
  const mainTitle = Array.isArray(item.title) && item.title[0] ? decodeBasicEntities(item.title[0]) : '';
  const subTitle = Array.isArray(item.subtitle) && item.subtitle[0] ? decodeBasicEntities(item.subtitle[0]) : '';
  const fullTitle =
    mainTitle && subTitle && !mainTitle.toLowerCase().includes(subTitle.toLowerCase())
      ? `${mainTitle}: ${subTitle}`
      : mainTitle;

  const firstAuthor = Array.isArray(item.author) && item.author[0] ? item.author[0] : null;
  const firstAuthorSurname = firstAuthor ? String(firstAuthor.family || '').trim() : '';
  const authorsDisplay = Array.isArray(item.author)
    ? item.author
        .slice(0, 5)
        .map((a) => [a.family, a.given].filter(Boolean).join(', '))
        .filter(Boolean)
        .join('; ')
    : '';

  const onlineYear = extractYearFromDateParts(item['published-online']);
  const printYear = extractYearFromDateParts(item['published-print']);
  const issuedYear = extractYearFromDateParts(item.issued) || extractYearFromDateParts(item.published);

  const updatedBy = Array.isArray(item['updated-by']) ? item['updated-by'] : [];
  const isRetracted = updatedBy.some(
    (u) =>
      u &&
      /retract/i.test(`${u.type || ''} ${u.label || ''}`)
  );

  const type = String(item.type || '').toLowerCase();
  const isPreprint =
    type === 'posted-content' ||
    type === 'preprint' ||
    /arxiv|biorxiv|medrxiv|ssrn|osf/i.test(String(item.DOI || ''));

  const journal =
    Array.isArray(item['container-title']) && item['container-title'][0]
      ? decodeBasicEntities(item['container-title'][0])
      : '';

  const doi = cleanDoi(item.DOI || '');

  return {
    source: 'Crossref',
    title: fullTitle,
    doi,
    url: item.URL || (doi ? `https://doi.org/${doi}` : ''),
    authorsDisplay,
    firstAuthorSurname,
    onlineYear,
    printYear,
    issuedYear: printYear || onlineYear || issuedYear,
    journal,
    volume: item.volume ? String(item.volume).trim() : '',
    issue: item.issue ? String(item.issue).trim() : '',
    pages: normalizePages(item.page || ''),
    isRetracted,
    isPreprint,
    type,
  };
}

/**
 * 把 OpenAlex 单条 work 标准化
 */
export function extractOpenAlexRecord(work) {
  if (!work || typeof work !== 'object') return null;
  const title = decodeBasicEntities(work.title || work.display_name || '');
  const doi = cleanDoi(work.doi || '');
  const authorships = Array.isArray(work.authorships) ? work.authorships : [];
  const firstName =
    authorships[0] && authorships[0].author && authorships[0].author.display_name
      ? String(authorships[0].author.display_name).trim()
      : '';
  const firstTokens = firstName.split(/\s+/).filter(Boolean);
  const firstAuthorSurname = firstTokens.length > 0 ? firstTokens[firstTokens.length - 1] : '';

  const authorsDisplay = authorships
    .slice(0, 5)
    .map((a) => (a && a.author && a.author.display_name) || '')
    .filter(Boolean)
    .join('; ');

  const srcName =
    work.primary_location &&
    work.primary_location.source &&
    work.primary_location.source.display_name
      ? decodeBasicEntities(work.primary_location.source.display_name)
      : '';

  const type = String(work.type || '').toLowerCase();
  const isPreprint =
    type === 'preprint' ||
    /arxiv|biorxiv|medrxiv|ssrn|preprint/i.test(`${srcName} ${doi}`);

  const biblio = work.biblio || {};
  const pages =
    biblio.first_page && biblio.last_page
      ? `${biblio.first_page}-${biblio.last_page}`
      : biblio.first_page || '';

  return {
    source: 'OpenAlex',
    title,
    doi,
    url: work.id || (doi ? `https://doi.org/${doi}` : ''),
    authorsDisplay,
    firstAuthorSurname,
    onlineYear: '',
    printYear: work.publication_year ? String(work.publication_year) : '',
    issuedYear: work.publication_year ? String(work.publication_year) : '',
    journal: srcName,
    volume: biblio.volume ? String(biblio.volume).trim() : '',
    issue: biblio.issue ? String(biblio.issue).trim() : '',
    pages: normalizePages(pages),
    isRetracted: Boolean(work.is_retracted),
    isPreprint,
    type,
  };
}

/**
 * 把 DataCite 单条 data 标准化
 */
export function extractDataciteRecord(data) {
  if (!data || typeof data !== 'object') return null;
  const attr = data.attributes || data;
  const title =
    Array.isArray(attr.titles) && attr.titles[0] && attr.titles[0].title
      ? decodeBasicEntities(attr.titles[0].title)
      : '';
  const doi = cleanDoi(attr.doi || data.id || '');
  const creators = Array.isArray(attr.creators) ? attr.creators : [];
  const c0 = creators[0] || {};
  const firstAuthorSurname = c0.familyName
    ? String(c0.familyName).trim()
    : c0.name
    ? String(c0.name).split(',')[0].trim()
    : '';

  const authorsDisplay = creators
    .slice(0, 5)
    .map((c) => c.name || [c.familyName, c.givenName].filter(Boolean).join(', '))
    .filter(Boolean)
    .join('; ');

  const generalType =
    attr.types && attr.types.resourceTypeGeneral
      ? String(attr.types.resourceTypeGeneral).toLowerCase()
      : '';
  const publisher = attr.publisher ? String(attr.publisher).trim() : '';
  const isPreprint =
    generalType === 'preprint' || /arxiv|preprint/i.test(`${publisher} ${doi}`);

  return {
    source: 'DataCite',
    title,
    doi,
    url: attr.url || (doi ? `https://doi.org/${doi}` : ''),
    authorsDisplay,
    firstAuthorSurname,
    onlineYear: '',
    printYear: attr.publicationYear ? String(attr.publicationYear) : '',
    issuedYear: attr.publicationYear ? String(attr.publicationYear) : '',
    journal: publisher,
    volume: '',
    issue: '',
    pages: '',
    isRetracted: false,
    isPreprint,
    type: generalType,
  };
}

/**
 * 核心比对函数：按 "撤稿提醒 > 信息对不上 > 预印本提醒 > 已核实" 取最严重结论，其余作标签。
 * @param {object} parsedInput - parseCitationInput 输出
 * @param {object | null} foundRecord - 标准化后的查到记录
 * @param {{ doiLookupFailedFoundByTitle?: boolean }} [options]
 */
export function compareReference(parsedInput, foundRecord, options = {}) {
  if (!parsedInput || !foundRecord) {
    return {
      verdict: 'not_found',
      verdictLabel: VERDICT_LABELS.not_found,
      tags: [],
      fieldRows: [],
      mismatchFields: [],
      note: '',
      isRetracted: false,
      isPreprint: false,
      retractionNote: '没查到撤稿记录',
    };
  }

  // 仅 DOI 时不下结论，让用户点“就是这篇”确认
  if (parsedInput.isDoiOnly) {
    return {
      verdict: 'doi_confirm',
      verdictLabel: VERDICT_LABELS.doi_confirm,
      tags: foundRecord.isRetracted
        ? [VERDICT_LABELS.retracted]
        : foundRecord.isPreprint
        ? [VERDICT_LABELS.preprint]
        : [],
      fieldRows: [
        { label: '题名', given: '—', found: foundRecord.title || '—', status: 'info' },
        { label: '第一作者', given: '—', found: foundRecord.firstAuthorSurname || '—', status: 'info' },
        { label: '年份', given: '—', found: foundRecord.issuedYear || '—', status: 'info' },
        { label: '刊物/来源', given: '—', found: foundRecord.journal || '—', status: 'info' },
        { label: 'DOI', given: parsedInput.doi || '—', found: foundRecord.doi || '—', status: 'ok' },
      ],
      mismatchFields: [],
      note: '你只填了 DOI，请核对上面信息后点“就是这篇”。',
      isRetracted: Boolean(foundRecord.isRetracted),
      isPreprint: Boolean(foundRecord.isPreprint),
      retractionNote: foundRecord.isRetracted ? '查到撤稿记录' : '没查到撤稿记录',
    };
  }

  const fieldRows = [];
  const mismatchFields = [];
  const notes = [];
  let doiPointsToAnotherPaper = false;

  // 1. 题名
  if (parsedInput.title) {
    const sim = titleSimilarity(parsedInput.title, foundRecord.title);
    const subOmitted = isSubtitleOmitted(parsedInput.title, foundRecord.title);
    if (sim >= 0.92) {
      fieldRows.push({ label: '题名', given: parsedInput.title, found: foundRecord.title, status: 'ok' });
    } else if (subOmitted) {
      fieldRows.push({ label: '题名', given: parsedInput.title, found: foundRecord.title, status: 'warn' });
      notes.push('题名不完整：只写了主标题，漏了副标题');
      mismatchFields.push('题名不完整');
    } else if (sim >= 0.75) {
      fieldRows.push({ label: '题名', given: parsedInput.title, found: foundRecord.title, status: 'warn' });
      mismatchFields.push('题名有出入');
    } else {
      fieldRows.push({ label: '题名', given: parsedInput.title, found: foundRecord.title, status: 'mismatch' });
      if (parsedInput.doi && sim < 0.5) {
        doiPointsToAnotherPaper = true;
        mismatchFields.push('DOI 指向另一篇');
      } else {
        mismatchFields.push('题名');
      }
    }
  } else {
    fieldRows.push({ label: '题名', given: '—', found: foundRecord.title || '—', status: 'info' });
  }

  // 2. 第一作者姓
  if (parsedInput.firstAuthorSurname && foundRecord.firstAuthorSurname) {
    const sa = normalizeSurname(parsedInput.firstAuthorSurname);
    const sb = normalizeSurname(foundRecord.firstAuthorSurname);
    if (sa && sb && sa === sb) {
      fieldRows.push({
        label: '第一作者',
        given: parsedInput.firstAuthorSurname,
        found: foundRecord.firstAuthorSurname,
        status: 'ok',
      });
    } else {
      fieldRows.push({
        label: '第一作者',
        given: parsedInput.firstAuthorSurname,
        found: foundRecord.firstAuthorSurname,
        status: 'mismatch',
      });
      mismatchFields.push('第一作者');
    }
  }

  // 3. 年份（等于网络首发年或纸刊年即一致；与纸刊年不同加提示）
  if (parsedInput.year) {
    const validYears = new Set(
      [foundRecord.onlineYear, foundRecord.printYear, foundRecord.issuedYear].filter(Boolean)
    );
    const matched = validYears.has(parsedInput.year);
    const foundYearDisplay =
      foundRecord.printYear && foundRecord.onlineYear && foundRecord.printYear !== foundRecord.onlineYear
        ? `${foundRecord.printYear}（网络首发 ${foundRecord.onlineYear}）`
        : foundRecord.issuedYear || '—';

    if (matched) {
      fieldRows.push({ label: '年份', given: parsedInput.year, found: foundYearDisplay, status: 'ok' });
      if (foundRecord.printYear && parsedInput.year !== foundRecord.printYear) {
        notes.push(`你填的是网络首发年，纸刊年份为 ${foundRecord.printYear}`);
      }
    } else {
      fieldRows.push({ label: '年份', given: parsedInput.year, found: foundYearDisplay, status: 'mismatch' });
      mismatchFields.push('年份');
    }
  }

  // 4. 刊名（两边都有才比）
  if (parsedInput.journal && foundRecord.journal) {
    const jm = journalsMatch(parsedInput.journal, foundRecord.journal);
    if (jm === true) {
      fieldRows.push({ label: '刊名', given: parsedInput.journal, found: foundRecord.journal, status: 'ok' });
    } else if (jm === false) {
      fieldRows.push({ label: '刊名', given: parsedInput.journal, found: foundRecord.journal, status: 'mismatch' });
      mismatchFields.push('刊名');
    }
  }

  // 5. 卷（两边都有才比）
  if (parsedInput.volume && foundRecord.volume) {
    const ok = String(parsedInput.volume).trim() === String(foundRecord.volume).trim();
    fieldRows.push({
      label: '卷',
      given: parsedInput.volume,
      found: foundRecord.volume,
      status: ok ? 'ok' : 'mismatch',
    });
    if (!ok) mismatchFields.push('卷');
  }

  // 6. 期（两边都有才比）
  if (parsedInput.issue && foundRecord.issue) {
    const ok = String(parsedInput.issue).trim() === String(foundRecord.issue).trim();
    fieldRows.push({
      label: '期',
      given: parsedInput.issue,
      found: foundRecord.issue,
      status: ok ? 'ok' : 'mismatch',
    });
    if (!ok) mismatchFields.push('期');
  }

  // 7. 页码（两边都有才比）
  if (parsedInput.pages && foundRecord.pages) {
    const ok = normalizePages(parsedInput.pages) === normalizePages(foundRecord.pages);
    fieldRows.push({
      label: '页码',
      given: parsedInput.pages,
      found: foundRecord.pages,
      status: ok ? 'ok' : 'mismatch',
    });
    if (!ok) mismatchFields.push('页码');
  }

  // 8. DOI 核对（若 DOI 查不到但按题名找到了同一篇 -> 对不上，给出正确 DOI）
  if (options.doiLookupFailedFoundByTitle && parsedInput.doi && foundRecord.doi && parsedInput.doi !== foundRecord.doi) {
    fieldRows.push({
      label: 'DOI',
      given: parsedInput.doi,
      found: foundRecord.doi,
      status: 'mismatch',
    });
    mismatchFields.push('DOI');
    notes.push(`原 DOI 没查到，按题名找到同篇，正确 DOI 为：${foundRecord.doi}`);
  } else if (parsedInput.doi || foundRecord.doi) {
    const ok = !parsedInput.doi || !foundRecord.doi || parsedInput.doi === foundRecord.doi;
    fieldRows.push({
      label: 'DOI',
      given: parsedInput.doi || '—',
      found: foundRecord.doi || '—',
      status: ok ? 'ok' : 'mismatch',
    });
    if (!ok) mismatchFields.push('DOI');
  }

  // 严格按 "撤稿提醒 > 信息对不上 > 预印本提醒 > 已核实" 取最严重结论，其余作标签
  const candidates = [];
  if (foundRecord.isRetracted) candidates.push('retracted');
  if (mismatchFields.length > 0 || doiPointsToAnotherPaper) candidates.push('mismatch');
  if (foundRecord.isPreprint) candidates.push('preprint');
  if (candidates.length === 0) candidates.push('verified');

  const verdict = candidates[0];
  const tags = candidates.slice(1).map((v) => VERDICT_LABELS[v]);

  const verdictLabel =
    verdict === 'mismatch' && mismatchFields.length > 0
      ? `${VERDICT_LABELS.mismatch}：${mismatchFields.join('、')}`
      : VERDICT_LABELS[verdict];

  return {
    verdict,
    verdictLabel,
    tags,
    fieldRows,
    mismatchFields,
    note: notes.join('；'),
    isRetracted: Boolean(foundRecord.isRetracted),
    isPreprint: Boolean(foundRecord.isPreprint),
    doiPointsToAnotherPaper,
    correctDoi: options.doiLookupFailedFoundByTitle ? foundRecord.doi : '',
    retractionNote: foundRecord.isRetracted ? '查到撤稿记录' : '没查到撤稿记录',
  };
}
