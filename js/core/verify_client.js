import {
  compareReference,
  extractCrossrefRecord,
  extractDataciteRecord,
  extractOpenAlexRecord,
  titleSimilarity,
  VERDICT_LABELS,
} from './match.js';
import { containsChinese, buildCnkiAuthorUrl, buildCnkiTitleUrl } from './cnki.js';
import { parseCitationInput } from './parse_citation.js';

const REQUEST_TIMEOUT_MS = 10000;
const SEARCH_INTERVAL_MS = 1100;
const RATE_LIMIT_WAIT_MS = 1500;

let lastSearchAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, { isSearch = false, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  if (isSearch) {
    const elapsed = Date.now() - lastSearchAt;
    if (elapsed < SEARCH_INTERVAL_MS) {
      await sleep(SEARCH_INTERVAL_MS - elapsed);
    }
    lastSearchAt = Date.now();
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (res.status === 429 && attempt === 0) {
        clearTimeout(timer);
        await sleep(RATE_LIMIT_WAIT_MS);
        continue;
      }

      if (res.status === 404) {
        return { ok: true, notFound: true, status: 404, data: null };
      }

      if (res.status === 429) {
        return { ok: false, rateLimited: true, status: 429, data: null };
      }

      if (!res.ok) {
        return { ok: false, status: res.status, data: null };
      }

      const data = await res.json();
      return { ok: true, notFound: false, status: res.status, data };
    } catch {
      if (attempt === 0) {
        // 网络抖动时再试 1 次？按要求仅限流重试 1 次，超时/断网直接报错
      }
      return { ok: false, status: 0, networkError: true, data: null };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: 0, data: null };
}

function appendOpenAlexKey(url, openAlexKey) {
  const k = String(openAlexKey || '').trim();
  if (!k) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}api_key=${encodeURIComponent(k)}`;
}

/**
 * 串行核验一条文献输入：
 * 1) 中文 -> 不自动判，返回知网链接与人工章选项
 * 2) 仅作者和年份 -> 提示“信息太少，请补题名”
 * 3) 有 DOI -> Crossref -> 404 时走 OpenAlex / DataCite -> 若仍无则按题名搜索确认是否 DOI 写错
 * 4) 无 DOI -> Crossref 按题名/引文搜索 -> 无匹配再走 OpenAlex
 */
export async function verifySingleReference(rawInput, options = {}) {
  const parsed = parseCitationInput(rawInput);
  const openAlexKey = options.openAlexKey || '';

  if (!parsed.raw) {
    return {
      parsed,
      found: null,
      comparison: {
        verdict: 'insufficient',
        verdictLabel: VERDICT_LABELS.insufficient,
        tags: [],
        fieldRows: [],
        mismatchFields: [],
        note: '请先输入题名、DOI 或整条引文。',
      },
    };
  }

  // 中文题名分流：绝不自动判“没查到／对不上”
  if (parsed.isChinese || containsChinese(parsed.title || parsed.raw)) {
    const queryTitle = parsed.title || parsed.raw;
    return {
      parsed,
      found: null,
      cnkiLinks: {
        titleUrl: buildCnkiTitleUrl(queryTitle),
        authorUrl: parsed.firstAuthorSurname ? buildCnkiAuthorUrl(parsed.firstAuthorSurname) : '',
      },
      comparison: {
        verdict: 'manual_zh',
        verdictLabel: VERDICT_LABELS.manual_zh,
        tags: [],
        fieldRows: [
          { label: '题名', given: parsed.title || parsed.raw, found: '请点击下方链接到知网核对', status: 'info' },
          ...(parsed.firstAuthorSurname
            ? [{ label: '第一作者', given: parsed.firstAuthorSurname, found: '可点作者链接检索', status: 'info' }]
            : []),
          ...(parsed.year ? [{ label: '年份', given: parsed.year, found: '待人工核对', status: 'info' }] : []),
        ],
        mismatchFields: [],
        note: '中文文献不自动判对错，请到知网查验后选择人工印章。',
      },
    };
  }

  // 仅作者+年份
  if (parsed.isAuthorYearOnly) {
    return {
      parsed,
      found: null,
      comparison: {
        verdict: 'insufficient',
        verdictLabel: VERDICT_LABELS.insufficient,
        tags: [],
        fieldRows: [],
        mismatchFields: [],
        note: '只有作者和年份，请补上题名再查。',
      },
    };
  }

  let quotaWarning = '';
  let hadNetworkError = false;
  let foundRecord = null;
  let doiLookupFailedFoundByTitle = false;

  // 第一步：若有 DOI，先按 DOI 精准查
  if (parsed.doi) {
    const crUrl = `https://api.crossref.org/works/${encodeURIComponent(parsed.doi)}`;
    const crRes = await fetchJsonWithRetry(crUrl);
    if (!crRes.ok) {
      hadNetworkError = true;
    } else if (!crRes.notFound && crRes.data && crRes.data.message) {
      foundRecord = extractCrossrefRecord(crRes.data.message);
    }

    // Crossref 查不到（例如 arXiv DOI）：尝试 OpenAlex，再尝试 DataCite
    if (!foundRecord) {
      const oaUrl = appendOpenAlexKey(
        `https://api.openalex.org/works/doi:${encodeURIComponent(parsed.doi)}`,
        openAlexKey
      );
      const oaRes = await fetchJsonWithRetry(oaUrl);
      if (oaRes.rateLimited) {
        quotaWarning = 'OpenAlex 今日免费额度可能已用完，可在设置页选填钥匙。';
      } else if (!oaRes.ok) {
        hadNetworkError = true;
      } else if (!oaRes.notFound && oaRes.data && oaRes.data.id) {
        foundRecord = extractOpenAlexRecord(oaRes.data);
      }
    }

    if (!foundRecord && /arxiv/i.test(parsed.doi)) {
      const dcUrl = `https://api.datacite.org/dois/${encodeURIComponent(parsed.doi)}`;
      const dcRes = await fetchJsonWithRetry(dcUrl);
      if (!dcRes.ok) {
        hadNetworkError = true;
      } else if (!dcRes.notFound && dcRes.data && dcRes.data.data) {
        foundRecord = extractDataciteRecord(dcRes.data.data);
      }
    }

    // 用 Crossref 查不到 DOI 时，如果记录有题名，再补一次 OpenAlex 查撤稿? 已经走过
    // 若 DOI 查不到且用户同时给了题名，改按题名搜索看是否 DOI 抄错
    if (!foundRecord && parsed.title) {
      const q = encodeURIComponent(
        [parsed.firstAuthorSurname, parsed.year, parsed.title].filter(Boolean).join(' ')
      );
      const sUrl = `https://api.crossref.org/works?query.bibliographic=${q}&rows=3`;
      const sRes = await fetchJsonWithRetry(sUrl, { isSearch: true });
      if (!sRes.ok) {
        hadNetworkError = true;
      } else if (sRes.data && sRes.data.message && Array.isArray(sRes.data.message.items)) {
        for (const it of sRes.data.message.items) {
          const rec = extractCrossrefRecord(it);
          if (rec && titleSimilarity(parsed.title, rec.title) >= 0.85) {
            foundRecord = rec;
            doiLookupFailedFoundByTitle = true;
            break;
          }
        }
      }
    }
  } else if (parsed.title) {
    // 无 DOI：先 Crossref 搜索，再 OpenAlex 补充
    const q = encodeURIComponent(
      [parsed.firstAuthorSurname, parsed.year, parsed.title, parsed.journal].filter(Boolean).join(' ')
    );
    const crUrl = `https://api.crossref.org/works?query.bibliographic=${q}&rows=3`;
    const crRes = await fetchJsonWithRetry(crUrl, { isSearch: true });
    if (!crRes.ok) {
      hadNetworkError = true;
    } else if (crRes.data && crRes.data.message && Array.isArray(crRes.data.message.items)) {
      let best = null;
      let bestSim = 0;
      for (const it of crRes.data.message.items) {
        const rec = extractCrossrefRecord(it);
        if (!rec) continue;
        const sim = titleSimilarity(parsed.title, rec.title);
        if (sim > bestSim) {
          bestSim = sim;
          best = rec;
        }
      }
      if (best && bestSim >= 0.72) {
        foundRecord = best;
      }
    }

    if (!foundRecord) {
      const oaUrl = appendOpenAlexKey(
        `https://api.openalex.org/works?search=${encodeURIComponent(parsed.title)}&per-page=3`,
        openAlexKey
      );
      const oaRes = await fetchJsonWithRetry(oaUrl, { isSearch: true });
      if (oaRes.rateLimited) {
        quotaWarning = 'OpenAlex 今日免费额度可能已用完，可在设置页选填钥匙。';
      } else if (!oaRes.ok) {
        hadNetworkError = true;
      } else if (oaRes.data && Array.isArray(oaRes.data.results)) {
        let best = null;
        let bestSim = 0;
        for (const w of oaRes.data.results) {
          const rec = extractOpenAlexRecord(w);
          if (!rec) continue;
          const sim = titleSimilarity(parsed.title, rec.title);
          if (sim > bestSim) {
            bestSim = sim;
            best = rec;
          }
        }
        if (best && bestSim >= 0.72) {
          foundRecord = best;
        }
      }
    }
  }

  // 若没查到且发生网络错误，不下结论，原状态不变
  if (!foundRecord && hadNetworkError) {
    return {
      parsed,
      found: null,
      quotaWarning,
      comparison: {
        verdict: 'service_error',
        verdictLabel: VERDICT_LABELS.service_error,
        tags: [],
        fieldRows: [],
        mismatchFields: [],
        note: quotaWarning || '查询服务暂时连不上或超时，先保留原状态，稍后再试。',
      },
    };
  }

  // 若 Crossref 查到了记录但没查到撤稿标记，有 DOI 时顺手用 OpenAlex 补充查一次撤稿状态（非搜索类）
  if (foundRecord && foundRecord.source === 'Crossref' && !foundRecord.isRetracted && foundRecord.doi) {
    const oaCheckUrl = appendOpenAlexKey(
      `https://api.openalex.org/works/doi:${encodeURIComponent(foundRecord.doi)}`,
      openAlexKey
    );
    const oaCheck = await fetchJsonWithRetry(oaCheckUrl);
    if (oaCheck.rateLimited) {
      quotaWarning = 'OpenAlex 今日免费额度可能已用完，可在设置页选填钥匙。';
    } else if (oaCheck.ok && oaCheck.data && oaCheck.data.is_retracted) {
      foundRecord.isRetracted = true;
    }
  }

  const comparison = compareReference(parsed, foundRecord, {
    doiLookupFailedFoundByTitle,
  });

  return {
    parsed,
    found: foundRecord,
    quotaWarning,
    comparison,
  };
}
