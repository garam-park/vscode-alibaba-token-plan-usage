'use strict';

const ORIGIN = 'https://modelstudio.console.alibabacloud.com';
const API = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage';
const PATTERN = /^per(\d+)(Hour|Day|Week|Month)Percentage$/;

function httpsFetch(url, options) {
  const https = require('node:https');
  const progress = options.onProgress || (() => {});
  return new Promise((resolve, reject) => {
    progress('서버 연결을 시작했어요.');
    const req = https.request(url, { method: options.method, headers: options.headers, signal: options.signal }, response => {
      progress(`서버가 응답했어요 (HTTP ${response.statusCode}).`);
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) { response.destroy(new Error('응답 크기가 너무 커요.')); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({
        ok: response.statusCode >= 200 && response.statusCode < 300,
        status: response.statusCode,
        json: async () => JSON.parse(Buffer.concat(chunks).toString('utf8'))
      }));
    });
    req.on('socket', socket => {
      progress('연결 준비 중이에요.');
      socket.once('lookup', err => progress(err ? '서버 주소 확인에 실패했어요.' : '서버 주소를 확인했어요.'));
      socket.once('connect', () => progress('서버와 연결했어요.'));
      socket.once('secureConnect', () => progress('보안 연결을 완료했어요.'));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

function requestOptions(cookie, baseUrl, timeoutMs = 15000, extra = {}) {
  const apiOrigin = extra.apiOrigin || 'https://bailian-singapore-cs.alibabacloud.com';
  const pageOrigin = extra.pageOrigin || ORIGIN;
  const switchAgent = extra.switchAgent || '';
  const acsToken = extra.acsToken || '';
  const csrfPart = cookie.split(';').map(p => p.trim()).find(p => /^(login_aliyunid_csrf|csrf)=/.test(p));
  const csrf = csrfPart ? csrfPart.slice(csrfPart.indexOf('=') + 1) : '';
  const params = { Api: API, V: '1.0', Data: { cornerstoneParam: {
    feTraceId: '00000000-0000-4000-8000-000000000001', feURL: `${pageOrigin}/ap-southeast-1/?tab=plan#/efm/subscription/token-plan/personal`,
    protocol: 'V2', console: 'ONE_CONSOLE', productCode: 'p_efm', switchUserType: 3,
    domain: 'modelstudio.console.alibabacloud.com', consoleSite: 'MODELSTUDIO_ALBABACLOUD',
    userNickName: '', userPrincipalName: '', xsp_lang: 'en-US',
    ...(switchAgent ? { switchAgent } : {})
  } } };
  const body = new URLSearchParams({ product: 'sfm_bailian', action: 'IntlBroadScopeAspnGateway', region: 'ap-southeast-1', language: 'en-US', params: JSON.stringify(params) });
  if (extra.secToken) body.set('sec_token', extra.secToken);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json, text/plain, */*', Cookie: cookie,
    'X-Requested-With': 'XMLHttpRequest', Origin: pageOrigin, Referer: `${pageOrigin}/`,
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };
  if (csrf) { headers['x-xsrf-token'] = csrf; headers['x-csrf-token'] = csrf; }
  if (acsToken) headers['x-acs-token'] = acsToken;
  const url = new URL('/data/api.json', baseUrl || apiOrigin);
  if (url.protocol !== 'https:' || !['modelstudio.console.alibabacloud.com', 'bailian-singapore-cs.alibabacloud.com'].includes(url.hostname)) throw new Error('허용되지 않은 콘솔 주소예요.');
  url.search = new URLSearchParams({ action: 'IntlBroadScopeAspnGateway', product: 'sfm_bailian', api: API, _v: 'undefined' });
  return { url, options: { method: 'POST', headers, body: body.toString(), redirect: 'error', signal: AbortSignal.timeout(timeoutMs), onProgress: extra.onProgress } };
}

async function fetchUsageResponse(cookie, baseUrl, fetchImpl = httpsFetch, timeoutMs = 15000, extra = {}) {
  const { url, options } = requestOptions(cookie, baseUrl, timeoutMs, extra);
  let response;
  try { response = await fetchImpl(url, options); }
  catch (error) {
    const code = error.code || (error.cause && error.cause.code);
    throw new Error(code ? `네트워크 연결 실패 (${code})` : `네트워크 연결 실패 (${error.name})`);
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error(`HTTP ${response.status}: JSON이 아닌 응답이에요.`); }
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${safeMessage(data)}`);
  if (data && data.success === false) throw new Error(`${data.code ? `[${data.code}] ` : ''}${safeMessage(data)}${data.code === 'PostonlyOrTokenError' ? ' — 브라우저 페이지에서 발급하는 추가 요청 토큰 또는 세션이 만료됐을 수 있어요. 페이지를 새로고침한 뒤 Cookie 헤더를 다시 복사해 주세요.' : ''}`);
  return data;
}

function safeMessage(data) {
  const message = data && (data.errorMsg || data.error || data.message || data.code || data.errorCode);
  return typeof message === 'string' || typeof message === 'number' ? String(message).slice(0, 300) : `응답 키: ${Object.keys(data || {}).join(', ') || '(없음)'}`;
}
function summarizeResponse(data) {
  const paths = [];
  function visit(node, path = '$', depth = 0) {
    if (!node || typeof node !== 'object' || depth > 8 || paths.length >= 12) return;
    for (const [key, value] of Object.entries(node)) {
      const next = `${path}.${key}`;
      if (PATTERN.test(key)) paths.push(next);
      else if (value && typeof value === 'object') visit(value, next, depth + 1);
    }
  }
  visit(data);
  const root = data && typeof data === 'object' ? data : {};
  return { topLevelKeys: Object.keys(root), success: root.success, errorCode: root.errorCode || root.code, errorMessage: safeMessage(root), successResponseKeys: root.successResponse && typeof root.successResponse === 'object' ? Object.keys(root.successResponse) : [], usageFieldPaths: paths };
}
async function fetchUsage(cookie, baseUrl, fetchImpl = httpsFetch, timeoutMs = 15000, extra = {}) {
  const data = await fetchUsageResponse(cookie, baseUrl, fetchImpl, timeoutMs, extra);
  return parseUsage(data);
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
  const usage = findUsage(root.data || root.successResponse || root);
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
  if (expected === null) return '확인 필요';
  const diff = used - expected;
  return diff <= -10 ? '여유' : diff < 5 ? '적정' : diff < 10 ? '빠름' : '초과';
}
function remaining(reset, now = Date.now()) {
  if (!reset) return '--';
  const diff = Math.max(0, reset - now);
  return diff >= 86400000 ? `${Math.floor(diff / 86400000)}d` : `${Math.floor(diff / 3600000)}h${Math.floor(diff % 3600000 / 60000)}m`;
}
function format(item, now = Date.now()) {
  return `QWTP ${item.used.toFixed(2)} /${item.expected === null ? '--' : item.expected.toFixed(1)} | ${remaining(item.reset, now)} · ${status(item.used, item.expected)}`;
}
module.exports = { requestOptions, fetchUsageResponse, fetchUsage, summarizeResponse, parseUsage, status, remaining, format };
