#!/usr/bin/env node
'use strict';

const { fetchUsageResponse, parseUsage, summarizeResponse, format } = require('../src/usage');

function loadDotEnv() {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '').trim();
    process.env[match[1]] = value;
  }
}

function readCookie() {
  if (process.env.QWTP_COOKIE) return Promise.resolve(process.env.QWTP_COOKIE);
  if (!process.stdin.isTTY) return Promise.reject(new Error('QWTP_COOKIE 환경변수 또는 대화형 터미널 입력이 필요해요.'));
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write('Alibaba Cloud Cookie 헤더 전체를 입력하세요 (입력은 화면에 표시되지 않아요): ');
    stdin.setRawMode(true);
    let value = '';
    const onData = chunk => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); reject(new Error('입력을 취소했어요.')); return; }
        if (byte === 13 || byte === 10) { cleanup(); stdout.write('\n'); resolve(value); return; }
        if (byte === 127 || byte === 8) value = value.slice(0, -1);
        else value += String.fromCharCode(byte);
      }
    };
    function cleanup() { stdin.off('data', onData); stdin.setRawMode(false); stdin.pause(); }
    stdin.on('data', onData);
    stdin.resume();
  });
}

async function main() {
  loadDotEnv();
  const cookie = (await readCookie()).trim();
  if (!cookie || /[\r\n]/.test(cookie)) throw new Error('Cookie 값을 확인해 주세요. 한 줄의 Cookie 헤더 전체를 입력해야 해요.');
  const baseUrl = process.env.QWTP_BASE_URL || process.env.QWTP_API_ORIGIN;
  process.stdout.write('QWTP 사용량 API 조회 중…\n');
  const requestContext = {
    apiOrigin: process.env.QWTP_API_ORIGIN,
    pageOrigin: process.env.QWTP_PAGE_ORIGIN,
    switchAgent: process.env.QWTP_SWITCH_AGENT,
    acsToken: process.env.QWTP_ACS_TOKEN,
    secToken: process.env.QWTP_SEC_TOKEN
  };
  const response = await fetchUsageResponse(cookie, baseUrl, undefined, 15000, requestContext);
  let usages;
  try { usages = parseUsage(response); }
  catch (error) {
    process.stderr.write(`응답 구조 진단(쿠키/토큰 값은 표시하지 않아요): ${JSON.stringify(summarizeResponse(response))}\n`);
    throw error;
  }
  for (const usage of usages) process.stdout.write(`${format(usage)} (${usage.period})\n`);
  process.stdout.write('조회 성공: 인증, API 응답, 사용량 파싱이 정상이에요.\n');
}

main().catch(error => {
  process.stderr.write(`조회 실패: ${error.message}\n`);
  process.exitCode = 1;
});
