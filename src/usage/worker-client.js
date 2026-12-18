'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

function queryUsageInWorker(cookie, baseUrl, onProgress, executable = process.execPath) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    delete env.NODE_OPTIONS;
    delete env.VSCODE_INSPECTOR_OPTIONS;
    delete env.QWTP_COOKIE;
    delete env.QWTP_SEC_TOKEN;
    delete env.QWTP_ACS_TOKEN;
    const child = spawn(executable, [path.join(__dirname, 'usage-worker.js')], {
      env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
    });
    let stdout = '', stderr = '', done = false;
    const timeout = setTimeout(() => { child.kill(); finish(new Error('조회 프로세스의 응답 시간이 초과됐어요.')); }, 20000);
    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      if (error) reject(error); else resolve(result);
    }
    child.on('error', () => finish(new Error('조회 프로세스를 시작하지 못했어요.')));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 65536) { child.kill(); finish(new Error('조회 응답이 너무 커요.')); }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      stderr = (stderr + chunk).slice(-8192);
      const lines = stderr.split('\n');
      stderr = lines.pop();
      for (const line of lines) if (line && onProgress) onProgress(line);
    });
    child.on('close', () => {
      if (done) return;
      try {
        const response = JSON.parse(stdout);
        if (response.error) finish(new Error(response.error));
        else if (Array.isArray(response.result)) finish(null, response.result);
        else finish(new Error('조회 결과 형식이 올바르지 않아요.'));
      } catch { finish(new Error('조회 프로세스의 응답을 읽지 못했어요.')); }
    });
    child.stdin.end(JSON.stringify({ cookie, baseUrl }));
  });
}
module.exports = { queryUsageInWorker };
