'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUsage, status, remaining, format, requestOptions, fetchUsageResponse } = require('../src/usage');

test('extracts nested quota windows and calculates elapsed allowance', () => {
  const now = Date.UTC(2026, 0, 22), reset = Date.UTC(2026, 0, 31);
  const [month, day] = parseUsage({ data: { result: { per1MonthPercentage: 0.639, per1MonthResetTime: reset, per1DayPercentage: 20, per1DayResetTime: now + 3600000 } } }, now);
  assert.equal(month.used, 63.9);
  assert.ok(Math.abs(month.expected - 70.9677) < 0.001);
  assert.equal(day.used, 20);
  assert.equal(format(month, now), 'QWTP 63.90 /71.0 | 9d · 적정');
});
test('status boundaries and missing reset', () => {
  assert.equal(status(40, 50), '여유');
  assert.equal(status(40.1, 50), '적정');
  assert.equal(status(55, 50), '빠름');
  assert.equal(status(59.9, 50), '빠름');
  assert.equal(status(60, 50), '초과');
  assert.equal(status(100, 100), '적정');
  assert.equal(status(20, null), '확인 필요');
  assert.equal(remaining(null), '--');
  assert.equal(parseUsage({ per1DayPercentage: 0.5 })[0].expected, null);
});
test('rejects errors and limits credentials to the console host', () => {
  assert.throws(() => parseUsage({ success: false, errorMsg: 'failed' }), /failed/);
  assert.throws(() => requestOptions('csrf=secret', 'https://example.com'), /허용되지/);
  const { options } = requestOptions('a=b; csrf=secret', 'https://modelstudio.console.alibabacloud.com');
  assert.equal(options.headers['x-csrf-token'], 'secret');
  assert.equal(options.redirect, 'error');
});

test('reports page reload/token rejection clearly without exposing response secrets', async () => {
  await assert.rejects(fetchUsageResponse('session=fake', 'https://modelstudio.console.alibabacloud.com', async () => ({ ok: true, json: async () => ({ success: false, code: 'PostonlyOrTokenError', message: 'Please reload the page.' }) })), /PostonlyOrTokenError.*추가 요청 토큰/);
});
