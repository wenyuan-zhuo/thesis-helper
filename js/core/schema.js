// 数据结构常量（纯逻辑，浏览器与 node --test 共用）

export const DB_NAME = 'thesis_helper_db';
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 1;

export const FILE_KIND_BACKUP = 'thesis_helper_backup';
export const FILE_KIND_PACK = 'thesis_helper_pack';

// 全部 13 个分仓库（与任务要求严格一致）
export const STORE_NAMES = [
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
];

// 导出备份与数据概况中使用的仓库（不含 secret）
export const BACKUP_STORES = STORE_NAMES.filter((name) => name !== 'secret');

// 用于判断“是否还没有导入任何业务数据”的仓库（不含 meta 与 secret）
export const CONTENT_STORES = STORE_NAMES.filter(
  (name) => name !== 'meta' && name !== 'secret'
);

export const BACKUP_REMIND_DAYS = 7;
export const BACKUP_REMIND_MS = BACKUP_REMIND_DAYS * 24 * 60 * 60 * 1000;
