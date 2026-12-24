import test from 'node:test';
import assert from 'node:assert/strict';

import { DEV_SAMPLES } from '../js/data/dev_samples.js';
import {
  buildCnkiAuthorUrl,
  buildCnkiTitleUrl,
  containsChinese,
} from '../js/core/cnki.js';
import { cleanDoi, parseCitationInput } from '../js/core/parse_citation.js';
import {
  compareReference,
  extractCrossrefRecord,
  extractDataciteRecord,
  extractOpenAlexRecord,
  isSubtitleOmitted,
  journalsMatch,
  normalizeSurname,
  titleSimilarity,
} from '../js/core/match.js';

const CASES = {
  T1: 'Bjork, R. A., Dunlosky, J., & Kornell, N. (2013). Self-regulated learning: Beliefs, techniques, and illusions. Annual Review of Psychology, 64, 417–444. https://doi.org/10.1146/annurev-psych-113011-143823',
  T2: 'Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 17(3), 249–255. https://doi.org/10.1111/j.1467-9280.2006.01693.x',
  T3: 'Wang, B., Rau, P.-L. P., & Yuan, T. (2023). Measuring user competence in using artificial intelligence: Validity and reliability of artificial intelligence literacy scale. Behaviour & Information Technology, 42(9), 1324–1337. https://doi.org/10.1080/0144929X.2022.2072768',
  T4: 'Rozenblit, L., & Keil, F. (2002). The misunderstood limits of folk science: An illusion of explanatory depth. Cognitive Science, 26(5), 521–562.',
  M1: 'Bjork, R. A., Dunlosky, J., & Kornell, N. (2010). Self-regulated learning: Beliefs, techniques, and illusions. Annual Review of Psychology, 64, 417–444. https://doi.org/10.1146/annurev-psych-113011-143823',
  M2: 'Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 18(3), 249–255. https://doi.org/10.1111/j.1467-9280.2006.01693.x',
  M3: 'Wang, B., Rau, P.-L. P., & Yuan, T. (2023). Measuring user competence in using artificial intelligence: Validity and reliability of artificial intelligence literacy scale. Behaviour & Information Technology, 42(9), 1224–1237. https://doi.org/10.1080/0144929X.2022.2072768',
  M4: 'Bjork, R. A., Dunlosky, J., & Kornell, N. (2013). Fluency illusions in AI-assisted learning environments. Annual Review of Psychology, 64, 417–444. https://doi.org/10.1146/annurev-psych-113011-143823',
  S1: 'Shu, L. L., Mazar, N., Gino, F., Ariely, D., & Bazerman, M. H. (2012). Signing at the beginning makes ethics salient and decreases dishonest self-reports in comparison to signing at the end. Proceedings of the National Academy of Sciences, 109(38), 15197–15200. https://doi.org/10.1073/pnas.1209746109',
  S2: 'Kosmyna, N., et al. (2025). Your brain on ChatGPT: Accumulation of cognitive debt when using an AI assistant for essay writing task. arXiv. https://doi.org/10.48550/arXiv.2506.08872',
  C1: '陈功香, 傅小兰. (2004). 学习判断及其准确性. 心理科学进展, 12(2), 176–184.',
};

test('21. DOI 清洗：去前缀、去末尾句号、转小写', () => {
  assert.equal(cleanDoi('https://doi.org/10.1146/ANNUREV.2013.'), '10.1146/annurev.2013');
  assert.equal(cleanDoi('http://dx.doi.org/10.1000/XYZ;'), '10.1000/xyz');
  assert.equal(cleanDoi('DOI: 10.1000/AbC.'), '10.1000/abc');
});

test('22. 题名规范化去掉 RETRACTED: 前缀并算相似度', () => {
  const sim = titleSimilarity(
    'Signing at the beginning makes ethics salient and decreases dishonest self-reports in comparison to signing at the end',
    'RETRACTED: Signing at the beginning makes ethics salient and decreases dishonest                    self-reports in comparison to signing at the end'
  );
  assert.ok(sim >= 0.99);
});

test('23. 只写主标题漏掉副标题判定为题名不完整', () => {
  assert.equal(
    isSubtitleOmitted(
      'Test-enhanced learning',
      'Test-Enhanced Learning: Taking Memory Tests Improves Long-Term Retention'
    ),
    true
  );
  assert.equal(
    isSubtitleOmitted(
      'Test-enhanced learning: Taking memory tests improves long-term retention',
      'Test-Enhanced Learning: Taking Memory Tests Improves Long-Term Retention'
    ),
    false
  );
});

test('24. 第一作者姓氏忽略重音符号', () => {
  assert.equal(normalizeSurname('Müller'), 'muller');
  assert.equal(normalizeSurname('José'), 'jose');
});

test('25. 刊名常见缩写匹配', () => {
  assert.equal(journalsMatch('PNAS', 'Proceedings of the National Academy of Sciences'), true);
  assert.equal(journalsMatch('Psychol. Sci.', 'Psychological Science'), true);
  assert.equal(journalsMatch('Cognitive Science', 'Psychological Science'), false);
});

test('26. 离线真实样本 T1 → 已核实', () => {
  const res = compareReference(parseCitationInput(CASES.T1), extractCrossrefRecord(DEV_SAMPLES.crossref.T1));
  assert.equal(res.verdict, 'verified');
  assert.equal(res.retractionNote, '没查到撤稿记录');
});

test('27. 离线真实样本 T2 → 已核实（正确拼接 Crossref title + subtitle）', () => {
  const rec = extractCrossrefRecord(DEV_SAMPLES.crossref.T2);
  assert.ok(rec.title.includes('Taking Memory Tests Improves Long-Term Retention'));
  const res = compareReference(parseCitationInput(CASES.T2), rec);
  assert.equal(res.verdict, 'verified');
});

test('28. 离线真实样本 T3 → 已核实（解码 &amp; 且接受纸刊年 2023）', () => {
  const rec = extractCrossrefRecord(DEV_SAMPLES.crossref.T3);
  assert.equal(rec.journal, 'Behaviour & Information Technology');
  const res = compareReference(parseCitationInput(CASES.T3), rec);
  assert.equal(res.verdict, 'verified');
});

test('29. T3 若填写网络首发年 2022 仍算一致并加提示', () => {
  const rec = extractCrossrefRecord(DEV_SAMPLES.crossref.T3);
  const input2022 = CASES.T3.replace('(2023)', '(2022)');
  const res = compareReference(parseCitationInput(input2022), rec);
  assert.equal(res.verdict, 'verified');
  assert.ok(res.note.includes('2023'));
});

test('30. 离线真实样本 T4（无 DOI）→ 已核实', () => {
  const res = compareReference(parseCitationInput(CASES.T4), extractCrossrefRecord(DEV_SAMPLES.crossref.T4));
  assert.equal(res.verdict, 'verified');
});

test('31. 离线真实样本 M1 → 对不上：年份', () => {
  const res = compareReference(parseCitationInput(CASES.M1), extractCrossrefRecord(DEV_SAMPLES.crossref.T1));
  assert.equal(res.verdict, 'mismatch');
  assert.ok(res.mismatchFields.includes('年份'));
});

test('32. 离线真实样本 M2 → 对不上：卷', () => {
  const res = compareReference(parseCitationInput(CASES.M2), extractCrossrefRecord(DEV_SAMPLES.crossref.T2));
  assert.equal(res.verdict, 'mismatch');
  assert.ok(res.mismatchFields.includes('卷'));
});

test('33. 离线真实样本 M3 → 对不上：页码', () => {
  const res = compareReference(parseCitationInput(CASES.M3), extractCrossrefRecord(DEV_SAMPLES.crossref.T3));
  assert.equal(res.verdict, 'mismatch');
  assert.ok(res.mismatchFields.includes('页码'));
});

test('34. 离线真实样本 M4 → 对不上：DOI 指向另一篇', () => {
  const res = compareReference(parseCitationInput(CASES.M4), extractCrossrefRecord(DEV_SAMPLES.crossref.T1));
  assert.equal(res.verdict, 'mismatch');
  assert.equal(res.doiPointsToAnotherPaper, true);
  assert.ok(res.mismatchFields.includes('DOI 指向另一篇'));
});

test('35. 离线真实样本 S1（Crossref 与 OpenAlex）→ 撤稿提醒', () => {
  const rCr = compareReference(parseCitationInput(CASES.S1), extractCrossrefRecord(DEV_SAMPLES.crossref.S1));
  assert.equal(rCr.verdict, 'retracted');
  assert.equal(rCr.isRetracted, true);

  const rOa = compareReference(parseCitationInput(CASES.S1), extractOpenAlexRecord(DEV_SAMPLES.openalex.S1));
  assert.equal(rOa.verdict, 'retracted');
  assert.equal(rOa.isRetracted, true);
});

test('36. 离线真实样本 S2（OpenAlex 与 DataCite）→ 预印本提醒', () => {
  const rOa = compareReference(parseCitationInput(CASES.S2), extractOpenAlexRecord(DEV_SAMPLES.openalex.S2));
  assert.equal(rOa.verdict, 'preprint');
  assert.equal(rOa.isPreprint, true);

  const rDc = compareReference(parseCitationInput(CASES.S2), extractDataciteRecord(DEV_SAMPLES.datacite.S2));
  assert.equal(rDc.verdict, 'preprint');
  assert.equal(rDc.isPreprint, true);
});

test('37. 结论优先级：撤稿提醒 > 信息对不上 > 预印本提醒 > 已核实', () => {
  const rec = { ...extractCrossrefRecord(DEV_SAMPLES.crossref.S1), isPreprint: true };
  const wrongYear = CASES.S1.replace('(2012)', '(2019)');
  const res = compareReference(parseCitationInput(wrongYear), rec);
  assert.equal(res.verdict, 'retracted');
  assert.ok(res.tags.includes('信息对不上'));
  assert.ok(res.tags.includes('预印本提醒'));
});

test('38. 查无此文 → 没查到', () => {
  const res = compareReference(parseCitationInput(CASES.T1), null);
  assert.equal(res.verdict, 'not_found');
});

test('39. DOI 查不到但按题名找到同篇 → 对不上并给出正确 DOI', () => {
  const parsed = parseCitationInput(CASES.T1.replace('10.1146/annurev-psych-113011-143823', '10.1146/wrong-doi'));
  const res = compareReference(parsed, extractCrossrefRecord(DEV_SAMPLES.crossref.T1), {
    doiLookupFailedFoundByTitle: true,
  });
  assert.equal(res.verdict, 'mismatch');
  assert.equal(res.correctDoi, '10.1146/annurev-psych-113011-143823');
});

test('40. 只有 DOI → doi_confirm，不下自动已核实结论', () => {
  const parsed = parseCitationInput('10.1146/annurev-psych-113011-143823');
  assert.equal(parsed.isDoiOnly, true);
  const res = compareReference(parsed, extractCrossrefRecord(DEV_SAMPLES.crossref.T1));
  assert.equal(res.verdict, 'doi_confirm');
});

test('41. 只有作者和年份 → 识别为 isAuthorYearOnly', () => {
  assert.equal(parseCitationInput('Bjork 2013').isAuthorYearOnly, true);
  assert.equal(parseCitationInput('Bjork, R. A. (2013).').isAuthorYearOnly, true);
  assert.equal(parseCitationInput('Bjork, R. A. (2013). Self-regulated learning.').isAuthorYearOnly, false);
});

test('42. 中文识别与知网链接模板', () => {
  assert.equal(containsChinese(CASES.C1), true);
  const parsed = parseCitationInput(CASES.C1);
  assert.equal(parsed.isChinese, true);
  assert.equal(parsed.firstAuthorSurname, '陈功香');
  assert.equal(
    buildCnkiTitleUrl('学习判断及其准确性'),
    'https://kns.cnki.net/kns8s/defaultresult/index?kw=' + encodeURIComponent('学习判断及其准确性') + '&korder=TI'
  );
  assert.equal(
    buildCnkiAuthorUrl('陈功香'),
    'https://kns.cnki.net/kns8s/defaultresult/index?kw=' + encodeURIComponent('陈功香') + '&korder=AU'
  );
});
