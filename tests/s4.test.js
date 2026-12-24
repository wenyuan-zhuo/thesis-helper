import test from 'node:test';
import assert from 'node:assert/strict';

import { parseBatchInput } from '../js/core/batch_parse.js';
import { extractInTextCitations, reconcileCitations } from '../js/core/reconcile.js';
import { exportReferences } from '../js/core/export_refs.js';
import { filterReferences, findDuplicateGroups, mergeDuplicateRefs } from '../js/core/ref_filter.js';

test('43. 批量解析：编号列表与 [1] 样式', () => {
  const input = [
    '1. Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 17(3), 249-255. DOI: 10.1111/j.1467-9280.2006.01693.x',
    '[2] Smith, A. B. (2020). Sample study on reasoning. Journal of Testing, 12(1), 10-25. https://doi.org/10.1000/sample.2020',
  ].join('\n');

  const items = parseBatchInput(input);
  assert.equal(items.length, 2);
  assert.equal(items[0].doi, '10.1111/j.1467-9280.2006.01693.x');
  assert.equal(items[0].year, '2006');
  assert.equal(items[0].needsManual, false);
  assert.equal(items[1].doi, '10.1000/sample.2020');
  assert.equal(items[1].year, '2020');
});

test('44. 批量解析：GB/T 7714 行（[J]/[C]/[EB/OL]）', () => {
  const input = [
    'Alpha A, Beta B. Learning transfer under feedback[J]. Cognitive Review, 2022, 15(3): 100-120. https://doi.org/10.1000/gbt.1',
    'Gamma C. Prompting effects in education[C]. Proceedings of EduConf, 2024: 1-12. https://doi.org/10.1000/gbt.2',
    'Delta D. Preprint draft on study habits[EB/OL]. arXiv, 2025. https://doi.org/10.48550/arXiv.2501.00001',
  ].join('\n');

  const items = parseBatchInput(input);
  assert.equal(items.length, 3);
  assert.equal(items[0].refType, 'J');
  assert.equal(items[0].volume, '15');
  assert.equal(items[0].issue, '3');
  assert.equal(items[0].pages, '100-120');
  assert.equal(items[1].refType, 'C');
  assert.equal(items[2].refType, 'EB/OL');
});

test('45. 批量解析：Markdown 表格与制表符表格', () => {
  const md = [
    '| 题名 | 作者 | 年份 | 期刊 | DOI |',
    '| --- | --- | --- | --- | --- |',
    '| Memory cues in practice | Doe, J. | 2021 | Memory Journal | 10.1000/md.1 |',
    '| Feedback timing effects | Roe, M. | 2023 | Learning Letters | 10.1000/md.2 |',
  ].join('\n');
  const mdItems = parseBatchInput(md);
  assert.equal(mdItems.length, 2);
  assert.equal(mdItems[0].title, 'Memory cues in practice');
  assert.equal(mdItems[1].doi, '10.1000/md.2');

  const tsv = [
    'title\tauthor\tyear\tdoi',
    'Visual fluency and trust\tLin, X.\t2020\t10.1000/tsv.1',
    'Reasoning with hints\tWu, Y.\t2024\t10.1000/tsv.2',
  ].join('\n');
  const tsvItems = parseBatchInput(tsv);
  assert.equal(tsvItems.length, 2);
  assert.equal(tsvItems[0].year, '2020');
  assert.equal(tsvItems[1].title, 'Reasoning with hints');
});

test('46. 批量解析：BibTeX 多条目解析', () => {
  const bib = `
@article{doe2022_1,
  author = {John Doe and Jane Roe},
  title = {Testing Effects in Reasoning},
  journal = {Journal of Experimental Examples},
  year = {2022},
  volume = {18},
  number = {4},
  pages = {201--219},
  doi = {10.1000/bib.2022}
}

@inproceedings{lee2024_2,
  author = {Chris Lee},
  title = {Interactive Study Aids},
  booktitle = {Proceedings of CHI Example},
  year = {2024},
  pages = {1--10}
}
`;
  const items = parseBatchInput(bib);
  assert.equal(items.length, 2);
  assert.equal(items[0].refType, 'J');
  assert.equal(items[0].journal, 'Journal of Experimental Examples');
  assert.equal(items[0].volume, '18');
  assert.equal(items[0].issue, '4');
  assert.equal(items[1].refType, 'C');
});

test('47. 批量解析：整段 AI 回答抽取 DOI、书名号/引号题名、作者+年份', () => {
  const prose = '根据相关综述（陈示例，2021）以及经典研究 (Miller et al., 2019) 的观点，测试效应显著提升长期记忆。另可参考《错误学习的机制研究》以及 "Spacing Effects in Practice"，其编号为 10.1000/ai.prose.1。';
  const items = parseBatchInput(prose);
  assert.ok(items.some((i) => i.doi === '10.1000/ai.prose.1'));
  assert.ok(items.some((i) => i.title === '错误学习的机制研究'));
  assert.ok(items.some((i) => i.title === 'Spacing Effects in Practice'));
  assert.ok(items.some((i) => i.authors.includes('Miller') && i.year === '2019'));
  assert.ok(items.some((i) => i.authors.includes('陈示例') && i.year === '2021'));
});

test('48. 批量解析：读不懂的行原样保留并标 needsManual', () => {
  const input = [
    '1. Doe, J. (2022). Clear title here. Example Journal, 10(2), 1-10. DOI: 10.1000/ok.1',
    '？？？没记全的那篇蓝皮书',
    'Smith (2021)',
  ].join('\n');
  const items = parseBatchInput(input);
  assert.equal(items.length, 3);
  assert.equal(items[0].needsManual, false);
  assert.equal(items[1].needsManual, true);
  assert.equal(items[1].raw, '？？？没记全的那篇蓝皮书');
  assert.equal(items[2].needsManual, true);
});

test('49. 批量解析：15 条混合测试输入整段粘贴得到 15 条', () => {
  const cases = [
    '1. Alpha, A. (2013). First sample paper title. Journal A, 64, 417-444. DOI: 10.1000/c1',
    '2. Beta, B., & Gamma, C. (2006). Second sample paper: A subtitle. Journal B, 17(3), 249-255. DOI: 10.1000/c2',
    '3. Delta, D., Epsilon, E., & Zeta, F. (2023). Third sample paper title. Journal C, 42(9), 1324-1337. DOI: 10.1000/c3',
    '4. Eta, E., & Theta, T. (2002). Fourth sample paper without doi. Journal D, 26(5), 521-562.',
    '5. Iota, I. (2018). Fifth sample year mismatch. Journal E, 10(1), 1-10. DOI: 10.1000/c5',
    '6. Kappa, K. (2019). Sixth sample volume mismatch. Journal F, 11(2), 20-30. DOI: 10.1000/c6',
    '7. Lambda, L. (2020). Seventh sample page mismatch. Journal G, 12(3), 40-50. DOI: 10.1000/c7',
    '8. Mu, M. (2021). Eighth sample wrong doi title. Journal H, 13(4), 60-70. DOI: 10.1000/c8',
    '9. Nu, N. (1998). Ninth sample retracted paper. Journal I, 351(9103), 637-641. DOI: 10.1000/c9',
    '10. Xi, X. (2024). Tenth sample preprint note. arXiv. DOI: 10.48550/arXiv.2401.00010',
    '11. Omicron, O. (2022). Eleventh sample missing record. Unknown Journal, 1(1), 1-5.',
    '12. Pi, P. (2015). Twelfth sample wrong doi found by title. Journal J, 5(2), 11-22. DOI: 10.1000/bad12',
    '13. 10.1000/onlydoi13',
    '14. Rho (2021)',
    '15. 张示例 (2023). 中文样本题名测试. 示例教育研究, 29(4), 49-64.',
  ].join('\n');

  const items = parseBatchInput(cases);
  assert.equal(items.length, 15);
  assert.equal(items[12].doi, '10.1000/onlydoi13');
  assert.equal(items[13].needsManual, true);
  assert.equal(items[14].isChinese, true);
});

test('50. 引文提取：支持括号英文、&、et al.、中文作者（年）、[1]、[2-4]', () => {
  const body = '研究表明 (Smith, 2020; Brown & Davis, 2019; Miller et al., 2021) 存在显著差异，张示例（2023）也报告了类似发现。详见 [1] 以及 [2-4]。';
  const res = extractInTextCitations(body);
  assert.ok(res.authorYears.some((x) => x.normSurname === 'smith' && x.year === '2020'));
  assert.ok(res.authorYears.some((x) => x.normSurname === 'brown' && x.year === '2019'));
  assert.ok(res.authorYears.some((x) => x.normSurname === 'miller' && x.year === '2021'));
  assert.ok(res.authorYears.some((x) => x.surname === '张示例' && x.year === '2023'));
  assert.deepEqual(res.numericIndices, [1, 2, 3, 4]);
});

test('51. 对账：输出引了没列、列了没引、疑似对应但有出入', () => {
  const body = '正文引用了 (Alpha, 2020)、(Beta, 2019) 和 (Ghost, 2022)。';
  const refs = [
    { id: 'r1', authors: 'Alpha, A.', firstAuthorSurname: 'Alpha', year: '2020', title: 'Matched Ref' },
    { id: 'r2', authors: 'Beta, B.', firstAuthorSurname: 'Beta', year: '2021', title: 'Year Diff Ref' },
    { id: 'r3', authors: 'Unused, U.', firstAuthorSurname: 'Unused', year: '2018', title: 'Never Cited' },
  ];
  const report = reconcileCitations(body, refs);
  assert.equal(report.citedNotListed.length, 1);
  assert.ok(report.citedNotListed[0].label.includes('Ghost'));
  assert.equal(report.suspectedMismatch.length, 1);
  assert.ok(report.suspectedMismatch[0].reason.includes('年份对不上'));
  assert.equal(report.listedNotCited.length, 1);
  assert.ok(report.listedNotCited[0].label.includes('Never Cited'));
});

test('52. 对账：数字引用越界归入引了没列', () => {
  const body = '参考前人结果 [1] 与 [2-3]。';
  const refs = [
    { id: 'r1', authors: 'Alpha, A.', year: '2020', title: 'Only One' },
  ];
  const report = reconcileCitations(body, refs);
  assert.deepEqual(
    report.citedNotListed.map((x) => x.label),
    ['[2]', '[3]']
  );
  assert.equal(report.listedNotCited.length, 0);
});

test('53. 导出：GB/T 7714—2025 姓首字母大写 vs 2015 姓全大写', () => {
  const refs = [
    {
      id: '1',
      authors: 'Roediger, H. L., & Karpicke, J. D.',
      title: 'Test-enhanced learning',
      journal: 'Psychological Science',
      year: '2006',
      volume: '17',
      issue: '3',
      pages: '249-255',
      doi: '10.1111/j.1467-9280.2006.01693.x',
      verified: true,
    },
  ];
  const v2025 = exportReferences(refs, 'gbt2025');
  assert.ok(v2025.text.includes('Roediger H L, Karpicke J D.'));
  assert.ok(v2025.text.includes('[J]'));

  const v2015 = exportReferences(refs, 'gbt2015');
  assert.ok(v2015.text.includes('ROEDIGER H L, KARPICKE J D.'));
});

test('54. 导出：超过 3 位作者加 et al / 等，未核实默认排除、勾选后逐条标注', () => {
  const refs = [
    {
      id: '1',
      authors: 'Alpha, A.; Beta, B.; Gamma, C.; Delta, D.',
      title: 'Four author study',
      journal: 'Test Journal',
      year: '2024',
      verified: true,
      refType: 'J',
    },
    {
      id: '2',
      authors: '甲一, 乙二, 丙三, 丁四',
      title: '中文多作者示例',
      journal: '测试期刊',
      year: '2025',
      verified: false,
      refType: 'J',
    },
  ];
  const defaultOut = exportReferences(refs, 'gbt2025');
  assert.equal(defaultOut.count, 1);
  assert.ok(defaultOut.text.includes('Alpha A, Beta B, Gamma C, et al.'));

  const allOut = exportReferences(refs, 'gbt2025', { includeUnverified: true });
  assert.equal(allOut.count, 2);
  assert.equal(allOut.unverifiedCount, 1);
  assert.ok(allOut.text.includes('甲一, 乙二, 丙三, 等.'));
  assert.ok(allOut.text.includes('【未核实】'));

  const bibOut = exportReferences(refs, 'bibtex', { includeUnverified: true });
  assert.ok(bibOut.text.includes('@article{'));
  assert.ok(bibOut.text.includes('% 【未核实】'));
});

test('55. 导出：会议 [C] 与预印本 [EB/OL] 类型标识', () => {
  const refs = [
    { id: 'c1', authors: 'Lee, C.', title: 'Conference paper', journal: 'Proceedings of CHI 2025', year: '2025', pages: '1-22', verified: true },
    { id: 'e1', authors: 'Neo, N.', title: 'Preprint note', journal: 'arXiv', year: '2025', doi: '10.48550/arXiv.2501.12345', verified: true },
  ];
  const out = exportReferences(refs, 'gbt2025');
  assert.ok(out.text.includes('[C]//Proceedings of CHI 2025'));
  assert.ok(out.text.includes('[EB/OL]. arXiv'));
});

test('56. 文献库筛选与重复合并', () => {
  const refs = [
    {
      id: 'r1',
      title: 'Shared Study Title',
      authors: 'Smith, J.',
      year: '2022',
      doi: '10.1000/dup.1',
      verified: false,
      sourceTag: '开题',
      bindings: [{ purpose: '引言', quote: '原句 A', page: '12' }],
    },
    {
      id: 'r2',
      title: 'Shared Study Title',
      authors: 'Smith, J.',
      year: '2022',
      journal: 'Filled Journal',
      doi: 'https://doi.org/10.1000/DUP.1',
      verified: true,
      verdict: '已核实',
      sourceTag: '手动',
      bindings: [{ purpose: '假设H1', quote: '原句 B', page: '15' }],
    },
    {
      id: 'r3',
      title: '中文示例文献',
      authors: '张示例',
      year: '2023',
      verified: true,
      sourceTag: '开题',
      bindings: [],
    },
  ];

  assert.equal(filterReferences(refs, { status: 'verified' }).length, 2);
  assert.equal(filterReferences(refs, { lang: 'zh' }).length, 1);
  assert.equal(filterReferences(refs, { source: '开题' }).length, 2);
  assert.equal(filterReferences(refs, { purpose: '引言' }).length, 1);

  const dupGroups = findDuplicateGroups(refs);
  assert.equal(dupGroups.length, 1);
  assert.equal(dupGroups[0].length, 2);

  const merged = mergeDuplicateRefs(dupGroups[0][0], dupGroups[0][1]);
  assert.equal(merged.verified, true);
  assert.equal(merged.journal, 'Filled Journal');
  assert.equal(merged.bindings.length, 2);
});
