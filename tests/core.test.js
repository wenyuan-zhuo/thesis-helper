import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatBackupFilename,
  parseImportText,
  serializeBackup,
} from '../js/core/backup.js';
import {
  isDatasetEmpty,
  mergePackData,
  normalizeDoi,
  normalizeTitle,
  shouldRemindBackup,
} from '../js/core/merge.js';
import {
  isReachableStatus,
  isWeChatBrowser,
} from '../js/core/env.js';
import {
  FILE_KIND_BACKUP,
  FILE_KIND_PACK,
  SCHEMA_VERSION,
  STORE_NAMES,
} from '../js/core/schema.js';

function makeSampleSnapshot() {
  return {
    meta: [{ id: 'app_state', hasChangesSinceBackup: true }],
    stage: [{ id: 'stage-1', name: '阶段一' }],
    item: [
      { id: 'item-1', title: '清单 1', done: true },
      { id: 'item-2', title: '清单 2', done: false },
    ],
    blocker: [],
    question: [{ id: 'q-1', text: '测试问题' }],
    recruit: [],
    ref: [
      {
        id: 'ref-1',
        title: '示例文献 A',
        doi: '10.0000/fake-a',
        verified: true,
      },
    ],
    scale: [],
    material: [],
    pilot: [],
    note: [{ id: 'note-1', text: '记录内容' }],
    aiLog: [],
    // 故意混入 secret，验证导出备份时必须排除
    secret: [{ id: 'deepseek_key', value: 'FAKE-TEST-VALUE-DO-NOT-EXPORT' }],
  };
}

test('1. 仓库列表包含全部要求的 13 个分仓库', () => {
  assert.deepEqual(STORE_NAMES, [
    'meta',
    'stage',
    'item',
    'blocker',
    'question',
    'recruit',
    'ref',
    'scale',
    'material',
    'pilot',
    'note',
    'aiLog',
    'secret',
  ]);
});

test('2. 备份文件名包含年-月-日且补零正确', () => {
  const name = formatBackupFilename(new Date(2026, 0, 5));
  assert.equal(name, '论文助手备份-2026-01-05.txt');

  const name2 = formatBackupFilename(new Date(2026, 11, 24));
  assert.equal(name2, '论文助手备份-2026-12-24.txt');
});

test('3. 备份导出后重新解析往返一致，且识别为 backup', () => {
  const snapshot = makeSampleSnapshot();
  const text = serializeBackup(snapshot, new Date('2026-12-24T12:00:00.000Z'));
  const parsed = parseImportText(text);

  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, FILE_KIND_BACKUP);
  assert.equal(parsed.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(parsed.data.item, snapshot.item);
  assert.deepEqual(parsed.data.ref, snapshot.ref);
  assert.deepEqual(parsed.data.note, snapshot.note);
  assert.equal(parsed.counts.item, 2);
  assert.equal(parsed.counts.ref, 1);
});

test('4. 钥匙（secret）绝不进入备份文件', () => {
  const snapshot = makeSampleSnapshot();
  const text = serializeBackup(snapshot, new Date('2026-12-24T12:00:00.000Z'));
  assert.equal(text.includes('secret'), false);
  assert.equal(text.includes('FAKE-TEST-VALUE-DO-NOT-EXPORT'), false);
  assert.equal(text.includes('deepseek_key'), false);

  const parsed = parseImportText(text);
  assert.equal(parsed.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.data, 'secret'), false);
});

test('5. 版本校验：不支持的 schemaVersion 被拒绝', () => {
  const badVersion = JSON.stringify({
    kind: FILE_KIND_BACKUP,
    schemaVersion: SCHEMA_VERSION + 99,
    data: { item: [] },
  });
  const res = parseImportText(badVersion);
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'unsupported_version');
});

test('6. 坏文件与含 secret 的非法导入被整体拒绝', () => {
  assert.deepEqual(parseImportText(''), { ok: false, errorCode: 'invalid_format' });
  assert.deepEqual(parseImportText('不是合法内容{'), { ok: false, errorCode: 'invalid_format' });
  assert.deepEqual(
    parseImportText(JSON.stringify({ kind: 'unknown', schemaVersion: 1, data: {} })),
    { ok: false, errorCode: 'invalid_format' }
  );
  assert.deepEqual(
    parseImportText(
      JSON.stringify({
        kind: FILE_KIND_BACKUP,
        schemaVersion: 1,
        data: { item: [{ title: '缺 id' }] },
      })
    ),
    { ok: false, errorCode: 'invalid_format' }
  );
  assert.deepEqual(
    parseImportText(
      JSON.stringify({
        kind: FILE_KIND_BACKUP,
        schemaVersion: 1,
        data: { secret: [{ id: 'x', value: 'y' }] },
      })
    ),
    { ok: false, errorCode: 'invalid_format' }
  );
});

test('7. 自动分辨资料包与备份', () => {
  const packText = JSON.stringify({
    kind: FILE_KIND_PACK,
    schemaVersion: SCHEMA_VERSION,
    data: {
      item: [{ id: 'item-100', title: '新事项', done: false }],
    },
  });
  const parsed = parseImportText(packText);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, FILE_KIND_PACK);
  assert.equal(parsed.counts.item, 1);
});

test('8. 资料包合并不覆盖已打勾项与已核实文献，并按 DOI 或题名判重', () => {
  const existing = {
    item: [{ id: 'item-1', title: '原事项', done: true }],
    ref: [
      { id: 'ref-1', title: '示例文献 甲', doi: 'https://doi.org/10.0000/FAKE-1', verified: true },
      { id: 'ref-2', title: '重复题名测试！', doi: '', verified: true },
    ],
  };

  const incoming = {
    item: [
      { id: 'item-1', title: '不应覆盖', done: false },
      { id: 'item-2', title: '应该新增', done: false },
    ],
    ref: [
      { id: 'ref-new-dup-doi', title: '不同标题但同DOI', doi: 'doi:10.0000/fake-1', verified: false },
      { id: 'ref-new-dup-title', title: '重复题名测试', doi: '10.0000/other', verified: false },
      { id: 'ref-3', title: '全新文献', doi: '10.0000/fake-3', verified: false },
    ],
  };

  const result = mergePackData(existing, incoming);
  assert.equal(result.addedCounts.item, 1);
  assert.equal(result.skippedCounts.item, 1);
  assert.equal(result.merged.item.find((x) => x.id === 'item-1').done, true);
  assert.equal(result.merged.item.find((x) => x.id === 'item-1').title, '原事项');

  assert.equal(result.addedCounts.ref, 1);
  assert.equal(result.skippedCounts.ref, 2);
  assert.equal(result.merged.ref.find((x) => x.id === 'ref-1').verified, true);
  assert.equal(result.merged.ref.find((x) => x.id === 'ref-2').verified, true);
  assert.equal(result.merged.ref.some((x) => x.id === 'ref-3'), true);
});

test('9. 规范化 DOI 与题名判重辅助函数', () => {
  assert.equal(normalizeDoi('https://dx.doi.org/10.1234/ABC'), '10.1234/abc');
  assert.equal(normalizeDoi('DOI: 10.1234/ABC '), '10.1234/abc');
  assert.equal(normalizeTitle('中文，题名（测试）！'), '中文题名测试');
});

test('10. 空数据判断、7 天未备份提醒与环境检测', () => {
  assert.equal(isDatasetEmpty({ meta: 1, item: 0, ref: 0 }), true);
  assert.equal(isDatasetEmpty({ meta: 1, item: 1, ref: 0 }), false);

  const now = Date.parse('2026-12-24T12:00:00.000Z');
  assert.equal(
    shouldRemindBackup({ lastBackupAt: '2026-12-16T00:00:00.000Z', hasChangesSinceBackup: true }, now),
    true
  );
  assert.equal(
    shouldRemindBackup({ lastBackupAt: '2026-12-16T00:00:00.000Z', hasChangesSinceBackup: false }, now),
    false
  );
  assert.equal(
    shouldRemindBackup({ lastBackupAt: '2026-12-20T00:00:00.000Z', hasChangesSinceBackup: true }, now),
    false
  );

  assert.equal(isWeChatBrowser('Mozilla/5.0 MicroMessenger/8.0.50'), true);
  assert.equal(isWeChatBrowser('Mozilla/5.0 Safari/604.1'), false);

  assert.equal(isReachableStatus(200, false), true);
  assert.equal(isReachableStatus(401, false), false);
  assert.equal(isReachableStatus(401, true), true);
  assert.equal(isReachableStatus(403, true), true);
  assert.equal(isReachableStatus(500, true), false);
});
