'use strict';
const vscode = require('vscode');
const { format, status, remaining } = require('./usage');
const { queryUsageInWorker } = require('./usage/worker-client');
const SECRET = 'qctp.cookie';

async function withTimeout(operation, milliseconds, message) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.name = 'Qwen Token Plan Usage';
  item.command = 'qctp.refresh';
  const output = vscode.window.createOutputChannel('QWTP');
  let timer, requestId = 0;
  function refreshMinutes() {
    return Math.max(1, Number(vscode.workspace.getConfiguration('qctp').get('refreshMinutes')) || 5);
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(refresh, refreshMinutes() * 60000);
  }
  function usageTooltip(usages, updatedAt) {
    const tooltip = new vscode.MarkdownString();
    tooltip.appendMarkdown('**Qwen Token Plan 사용량**\n\n');
    for (const usage of usages) {
      const period = usage.period.replace(/^(\d+)(Hour|Day|Week|Month)$/, (_, n, unit) => `${n}${{ Hour: '시간', Day: '일', Week: '주', Month: '개월' }[unit]}`);
      tooltip.appendMarkdown(`**${period} 한도**\n\n`);
      tooltip.appendMarkdown(`- 사용률: ${usage.used.toFixed(2)}%\n`);
      tooltip.appendMarkdown(`- 경과 시간 기준 사용률: ${usage.expected === null ? '확인 불가' : `${usage.expected.toFixed(1)}%`}\n`);
      tooltip.appendMarkdown(`- 상태: ${status(usage.used, usage.expected)}\n`);
      tooltip.appendMarkdown(`- 초기화까지: ${usage.reset ? `${remaining(usage.reset, updatedAt)} (${new Date(usage.reset).toLocaleString()})` : '확인 불가'}\n\n`);
    }
    tooltip.appendMarkdown(`마지막 조회: ${new Date(updatedAt).toLocaleString()}  \n자동 새로고침: ${refreshMinutes()}분마다  \n클릭하면 새로고침해요.`);
    return tooltip;
  }
  async function refresh() {
    const id = ++requestId;
    item.text = '$(sync~spin) QWTP 조회 중';
    item.color = undefined;
    item.tooltip = '저장된 로그인 쿠키를 읽고 있어요.';
    item.show();
    let stage = '쿠키 읽기';
    try {
      const cookie = await withTimeout(context.secrets.get(SECRET), 10000, '쿠키 읽기가 지연되고 있어요. macOS 키체인 접근 요청이 있는지 확인해 주세요.');
      if (id !== requestId) return;
      if (!cookie) { item.text = 'QWTP 로그인 필요'; item.tooltip = '명령 팔레트에서 QWTP: 로그인 쿠키 설정을 실행하세요.'; item.command = 'qctp.setCookie'; return; }
      item.command = 'qctp.refresh';
      const baseUrl = vscode.workspace.getConfiguration('qctp').get('baseUrl');
      output.appendLine(`조회 시작: ${new Date().toISOString()}, 대상 호스트: ${new URL(baseUrl).hostname}`);
      const onProgress = message => {
        stage = message;
        output.appendLine(`${new Date().toISOString()} ${message}`);
        if (id === requestId) item.tooltip = message;
      };
      const usages = await queryUsageInWorker(cookie, baseUrl, onProgress);
      if (id !== requestId) return;
      item.text = format(usages[0]);
      output.appendLine(`${new Date().toISOString()} 조회 성공`);
      const colorId = { '여유': 'testing.iconPassed', '빠름': 'editorWarning.foreground', '초과': 'editorError.foreground' }[status(usages[0].used, usages[0].expected)];
      item.color = colorId ? new vscode.ThemeColor(colorId) : undefined;
      item.tooltip = usageTooltip(usages, Date.now());
    } catch (error) {
      if (id !== requestId) return;
      item.text = 'QWTP 조회 실패';
      item.tooltip = `사용량을 불러오지 못했어요: ${error.message}\n마지막 단계: ${stage}\n출력 패널에서 QWTP를 선택해 자세히 확인하세요.`;
      output.appendLine(`${new Date().toISOString()} 조회 실패: ${error.message} (마지막 단계: ${stage})`);
    }
    item.show();
  }
  context.subscriptions.push(item, output, { dispose() { clearInterval(timer); requestId++; } },
    vscode.commands.registerCommand('qctp.refresh', refresh),
    vscode.commands.registerCommand('qctp.setRefreshInterval', async () => {
      const value = await vscode.window.showInputBox({
        title: 'QWTP 새로고침 간격 설정',
        prompt: '자동 새로고침 간격을 분 단위로 입력하세요. (최소 1분)',
        value: String(refreshMinutes()),
        validateInput: input => {
          const minutes = Number(input);
          return !input.trim() || !Number.isFinite(minutes) || minutes < 1 ? '1 이상의 숫자를 입력해 주세요.' : undefined;
        }
      });
      if (value === undefined) return;
      const minutes = Number(value);
      if (!value.trim() || !Number.isFinite(minutes) || minutes < 1) return;
      const config = vscode.workspace.getConfiguration('qctp');
      const target = config.inspect('refreshMinutes')?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
      await config.update('refreshMinutes', minutes, target);
      vscode.window.showInformationMessage(`QWTP 자동 새로고침 간격을 ${minutes}분으로 설정했어요.`);
    }),
    vscode.commands.registerCommand('qctp.setCookie', async () => {
      const cookie = await vscode.window.showInputBox({ prompt: 'Alibaba Cloud Model Studio 로그인 쿠키 전체를 입력하세요.', password: true, ignoreFocusOut: true });
      if (cookie === undefined) return;
      if (!cookie.trim() || /[\r\n]/.test(cookie)) { vscode.window.showErrorMessage('한 줄로 된 로그인 쿠키를 입력하세요.'); return; }
      try {
        item.text = '$(sync~spin) QWTP 쿠키 저장 중';
        item.color = undefined;
        item.tooltip = '쿠키를 안전하게 저장하고 있어요. 시스템의 키체인 접근 요청이 나타나면 확인해 주세요.';
        await withTimeout(context.secrets.store(SECRET, cookie.trim()), 10000, '쿠키 저장이 지연되고 있어요. macOS 키체인 접근 요청이 있는지 확인해 주세요.');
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
