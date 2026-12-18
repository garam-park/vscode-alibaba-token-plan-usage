'use strict';
const vscode = require('vscode');
const { fetchUsage, format } = require('./usage');
const SECRET = 'qctp.cookie';

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.name = 'Qwen Token Plan Usage';
  item.command = 'qctp.refresh';
  let timer, requestId = 0;
  function schedule() {
    clearInterval(timer);
    const minutes = Math.max(1, Number(vscode.workspace.getConfiguration('qctp').get('refreshMinutes')) || 5);
    timer = setInterval(refresh, minutes * 60000);
  }
  async function refresh() {
    const id = ++requestId;
    item.text = '$(sync~spin) QWTP 조회 중';
    item.tooltip = '사용량을 조회하고 있어요.';
    item.show();
    try {
      const cookie = await context.secrets.get(SECRET);
      if (id !== requestId) return;
      if (!cookie) { item.text = 'QWTP 로그인 필요'; item.tooltip = '명령 팔레트에서 QWTP: 로그인 쿠키 설정을 실행하세요.'; item.command = 'qctp.setCookie'; return; }
      item.command = 'qctp.refresh';
      const usages = await fetchUsage(cookie, vscode.workspace.getConfiguration('qctp').get('baseUrl'));
      if (id !== requestId) return;
      item.text = format(usages[0]);
      item.tooltip = `Qwen Token Plan\n${usages.map(u => `${u.period}: ${format(u)}`).join('\n')}\n클릭하여 새로고침`;
    } catch (error) {
      if (id !== requestId) return;
      item.text = 'QWTP 조회 실패';
      item.tooltip = `사용량을 불러오지 못했어요: ${error.message}\n쿠키를 확인하거나 클릭하여 다시 시도하세요.`;
    }
    item.show();
  }
  context.subscriptions.push(item, { dispose() { clearInterval(timer); requestId++; } },
    vscode.commands.registerCommand('qctp.refresh', refresh),
    vscode.commands.registerCommand('qctp.setCookie', async () => {
      const cookie = await vscode.window.showInputBox({ prompt: 'Alibaba Cloud Model Studio 로그인 쿠키 전체를 입력하세요.', password: true, ignoreFocusOut: true });
      if (cookie === undefined) return;
      if (!cookie.trim() || /[\r\n]/.test(cookie)) { vscode.window.showErrorMessage('한 줄로 된 로그인 쿠키를 입력하세요.'); return; }
      try {
        item.text = '$(sync~spin) QWTP 쿠키 저장 중';
        item.tooltip = '쿠키를 안전하게 저장하고 있어요. 시스템의 키체인 접근 요청이 나타나면 확인해 주세요.';
        await context.secrets.store(SECRET, cookie.trim());
        await refresh();
      } catch (error) {
        item.text = 'QWTP 쿠키 저장 실패';
        item.tooltip = `쿠키를 저장하지 못했어요: ${error.message}`;
        vscode.window.showErrorMessage('QWTP 쿠키를 저장하지 못했어요. 상태바에 마우스를 올려 원인을 확인해 주세요.');
      }
    }),
    vscode.commands.registerCommand('qctp.clearCookie', async () => { await context.secrets.delete(SECRET); await refresh(); }),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('qctp')) { schedule(); refresh(); } }));
  schedule(); refresh();
}
module.exports = { activate };
