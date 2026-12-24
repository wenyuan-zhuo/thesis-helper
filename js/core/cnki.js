// 知网链接模板集中管理（执行时确认：按题名 korder=TI、按作者 korder=AU；移动端若不认参数，提供复制题名 + 打开首页兜底）

export const CNKI_HOME_URL = 'https://www.cnki.net/';
export const CNKI_TITLE_URL_TEMPLATE =
  'https://kns.cnki.net/kns8s/defaultresult/index?kw={kw}&korder=TI';
export const CNKI_AUTHOR_URL_TEMPLATE =
  'https://kns.cnki.net/kns8s/defaultresult/index?kw={kw}&korder=AU';

/**
 * 判断文本是否包含中文字符（用于中文题名分流：不自动判没查到/对不上）
 * @param {unknown} text
 * @returns {boolean}
 */
export function containsChinese(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

/**
 * 构造知网题名检索链接
 * @param {string} title
 * @returns {string}
 */
export function buildCnkiTitleUrl(title = '') {
  const kw = String(title || '').trim();
  if (!kw) return CNKI_HOME_URL;
  return CNKI_TITLE_URL_TEMPLATE.replace('{kw}', encodeURIComponent(kw));
}

/**
 * 构造知网作者检索链接
 * @param {string} author
 * @returns {string}
 */
export function buildCnkiAuthorUrl(author = '') {
  const kw = String(author || '').trim();
  if (!kw) return CNKI_HOME_URL;
  return CNKI_AUTHOR_URL_TEMPLATE.replace('{kw}', encodeURIComponent(kw));
}
