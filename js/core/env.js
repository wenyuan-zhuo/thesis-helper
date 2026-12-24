// 浏览器环境判断纯函数

/**
 * 检测是否在微信内置浏览器中打开
 * @param {string} userAgent
 * @returns {boolean}
 */
export function isWeChatBrowser(userAgent = '') {
  return /MicroMessenger/i.test(String(userAgent));
}

/**
 * 检测是否为苹果手机/平板浏览器
 * @param {string} userAgent
 * @returns {boolean}
 */
export function isIOSDevice(userAgent = '') {
  return /iPhone|iPad|iPod/i.test(String(userAgent));
}

/**
 * 检测是否已从主屏幕图标独立打开
 * @param {boolean} navStandalone
 * @param {boolean} matchDisplayStandalone
 * @returns {boolean}
 */
export function isStandaloneMode(navStandalone = false, matchDisplayStandalone = false) {
  return Boolean(navStandalone || matchDisplayStandalone);
}

/**
 * 判断网络自检 HTTP 状态码是否算“连得上”
 * DeepSeek 不带钥匙时返回 401/403，按规则仍算连得上。
 * @param {number} status
 * @param {boolean} allowAuthError
 * @returns {boolean}
 */
export function isReachableStatus(status, allowAuthError = false) {
  if (typeof status !== 'number') return false;
  if (status >= 200 && status < 400) return true;
  if (allowAuthError && (status === 401 || status === 403)) return true;
  return false;
}
