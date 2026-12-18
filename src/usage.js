'use strict';

const ORIGIN = 'https://modelstudio.console.alibabacloud.com';
const API = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage';
const PATTERN = /^per(\d+)(Hour|Day|Week|Month)Percentage$/;

function requestOptions(cookie, baseUrl) {
  const csrfPart = cookie.split(';').map(p => p.trim()).find(p => /^(login_aliyunid_csrf|csrf)=/.test(p));
  const csrf = csrfPart ? csrfPart.slice(csrfPart.indexOf('=') + 1) : '';
  const params = { Api: API, V: '1.0', Data: { cornerstoneParam: {
    feTraceId: '00000000-0000-4000-8000-000000000001', feURL: `${ORIGIN}/ap-southeast-1/?tab=plan#/efm/subscription/token-plan/personal`,
    protocol: 'V2', console: 'ONE_CONSOLE', productCode: 'p_efm', switchUserType: 3,
    domain: 'modelstudio.console.alibabacloud.com', consoleSite: 'MODELSTUDIO_ALBABACLOUD',
    userNickName: '', userPrincipalName: '', xsp_lang: 'en-US'
  } } };
  const body = new URLSearchParams({ product: 'sfm_bailian', action: 'IntlBroadScopeAspnGateway', region: 'ap-southeast-1', language: 'en-US', params: JSON.stringify(params) });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json, text/plain, */*', Cookie: cookie,
    'X-Requested-With': 'XMLHttpRequest', Origin: ORIGIN, Referer: `${ORIGIN}/ap-southeast-1/subscription/token-plan/personal`,
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };
  if (csrf) { headers['x-xsrf-token'] = csrf; headers['x-csrf-token'] = csrf; }
  const url = new URL('/data/api.json', baseUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'modelstudio.console.alibabacloud.com') throw new Error('허용되지 않은 콘솔 주소예요.');
  url.search = new URLSearchParams({ action: 'IntlBroadScopeAspnGateway', product: 'sfm_bailian', api: API, _v: 'undefined' });
  return { url, options: { method: 'POST', headers, body: body.toString(), redirect: 'error', signal: AbortSignal.timeout(15000) } };
}

function findUsage(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 5) return null;
  if (Object.keys(node).some(key => PATTERN.test(key))) return node;
  for (const value of Object.values(node)) { const found = findUsage(value, depth + 1); if (found) return found; }
  return null;
}
function periodMs(n, unit, reset) {
  if (unit === 'Hour') return n * 3600000;
  if (unit === 'Day') return n * 86400000;
  if (unit === 'Week') return n * 7 * 86400000;
  const end = new Date(reset), start = new Date(reset), day = end.getDate();
  start.setDate(1); start.setMonth(start.getMonth() - n);
  start.setDate(Math.min(day, new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()));
  return end - start;
}
function parseUsage(root, now = Date.now()) {
  if (!root) throw new Error('응답 데이터가 없어요.');
  if (root.success === false) throw new Error(String(root.errorMsg || root.errorCode || '사용량 조회에 실패했어요.'));
  const usage = findUsage(root);
  if (!usage) throw new Error('사용량 데이터가 없어요.');
  const result = [];
  for (const [key, value] of Object.entries(usage)) {
    const match = key.match(PATTERN);
    if (!match || value === null || value === '' || !Number.isFinite(Number(value))) continue;
    const raw = Number(value), used = Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw));
    const reset = usage[`per${match[1]}${match[2]}ResetTime`];
    const duration = typeof reset === 'number' && reset > 0 ? periodMs(Number(match[1]), match[2], reset) : 0;
    const expected = duration > 0 ? Math.max(0, Math.min(100, (1 - (reset - now) / duration) * 100)) : null;
    result.push({ used, expected, reset: duration ? reset : null, period: `${match[1]}${match[2]}`, duration });
  }
  if (!result.length) throw new Error('사용량 기간 정보가 없어요.');
  return result.sort ( (a, b) => b.duration - a.duration );
}
function status(used, expected) {
  if (used >= 100) return '초과';
  if (expected === null) return '확인 필요';
  const diff = used - expected;
  return diff <= -10 ? '여유' : diff < 5 ? '적정' : '빠름';
}
function remaining(reset, now = Date.now()) {
  if (!reset) return '--';
  const diff = Math.max(0, reset - now);
  return diff >= 86400000 ? `${Math.floor(diff / 86400000)}d` : `${Math.floor(diff / 3600000)}h${Math.floor(diff % 3600000 / 60000)}m`;
}
function format(item, now = Date.now()) {
  return `QWTP ${item.used.toFixed(2)} / ${item.expected === null ? '--' : item.expected.toFixed(1)} | ${remaining(item.reset, now)} ${status(item.used, item.expected)}`;
}
module.exports = { requestOptions, parseUsage, status, remaining, format };
