'use strict';

const vscode = require('vscode');
const crypto = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { callCore, hostId, safeUrl, safeWorkspaceFile } = require('./server');
const connectionHint = process.platform === 'win32'
  ? 'Cannot start the bundled Seamdeck executable. Install the Windows x64 VSIX and retry Diagnostics.'
  : 'Cannot reach Seamdeck serve. Start it with `seamdeck serve`.';

const VIEW_ID = 'seamdeck.view';
const WORK_ROUTE = '#/';
const INSIGHT_ROUTE = '#/insight';

class Seamdeck {
  constructor(context) {
    this.context = context;
    this.host = hostId(vscode.env.appName);
    this.workspace = this.activeWorkspace();
    this.hash = WORK_ROUTE;
    this.panel = null;
    this.sidebar = null;
    this.disposables = [];
    this.disposables.push(vscode.window.registerWebviewViewProvider(VIEW_ID, this, {
      webviewOptions: { retainContextWhenHidden: true },
    }));
    this.registerCommands();
    this.disposables.push(vscode.workspace.onDidChangeWorkspaceFolders(() => this.refreshWorkspace()));
    this.disposables.push(vscode.window.onDidChangeActiveTextEditor(() => this.refreshActiveWorkspace()));
  }

  activeWorkspace() {
    const folders = (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file');
    const editor = vscode.window.activeTextEditor;
    const folder = editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
    return folder?.uri.scheme === 'file' ? folder : folders[0] || null;
  }

  refreshActiveWorkspace() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const next = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!next || next.uri.scheme !== 'file') return;
    if (!this.workspace || this.workspace.uri.toString() !== next.uri.toString()) {
      this.workspace = next;
      this.post({ type: 'project', project: next.uri.fsPath });
    }
  }

  refreshWorkspace() {
    if (!this.workspace || !vscode.workspace.workspaceFolders?.some(folder => folder.uri.toString() === this.workspace.uri.toString())) {
      this.workspace = this.activeWorkspace();
      this.post({ type: 'project', project: this.workspace?.uri.fsPath || null });
    }
  }

  registerCommands() {
    const register = (name, fn) => this.disposables.push(vscode.commands.registerCommand(name, fn));
    register('seamdeck.open', () => this.showSidebar());
    register('seamdeck.openInEditor', () => this.openPanel());
    register('seamdeck.openWork', () => this.navigate(WORK_ROUTE));
    register('seamdeck.openInsight', () => this.navigate(INSIGHT_ROUTE));
    register('seamdeck.switchProject', () => this.switchProject());
    register('seamdeck.diagnostics', () => this.diagnostics());
  }

  async resolveWebviewView(view) {
    this.sidebar = view;
    view.webview.options = this.webviewOptions();
    view.webview.onDidReceiveMessage(message => this.onMessage(message, view.webview));
    view.onDidDispose(() => { if (this.sidebar === view) this.sidebar = null; });
    view.onDidChangeVisibility(() => { if (view.visible) this.sync(view.webview); });
    view.webview.html = this.html(view.webview);
  }

  sync(webview) {
    webview.postMessage({ type: 'project', project: this.workspace?.uri.fsPath || null });
    webview.postMessage({ type: 'navigate', hash: this.hash });
  }

  async showSidebar() {
    if (!this.sidebar) await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    else {
      this.sidebar.show(false);
      this.sync(this.sidebar.webview);
    }
  }

  webviewOptions() {
    return { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')] };
  }

  html(webview) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'seamdeck.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'seamdeck.css'));
    const icon = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icon.svg'));
    return `<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}' ${webview.cspSource}; font-src ${webview.cspSource}; frame-src data:; connect-src 'none';"><link rel="icon" href="${icon}"><link rel="stylesheet" href="${style}"></head><body><div id="root"></div><script nonce="${nonce}" src="${script}"></script></body></html>`;
  }

  async openPanel() {
    if (this.panel) {
      this.panel.reveal();
      this.sync(this.panel.webview);
      return;
    }
    const panel = vscode.window.createWebviewPanel('seamdeck.editor', 'Seamdeck', vscode.ViewColumn.One, {
      ...this.webviewOptions(), retainContextWhenHidden: true,
    });
    this.panel = panel;
    panel.webview.onDidReceiveMessage(message => this.onMessage(message, panel.webview));
    panel.onDidDispose(() => { if (this.panel === panel) this.panel = null; });
    panel.onDidChangeViewState(() => { if (panel.active) this.sync(panel.webview); });
    panel.webview.html = this.html(panel.webview);
  }

  async switchProject() {
    const folders = (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file');
    if (!folders.length) {
      vscode.window.showWarningMessage('Open a workspace folder before using Seamdeck.');
      return null;
    }
    const picked = folders.length === 1 ? folders[0] : await vscode.window.showQuickPick(
      folders.map(folder => ({ label: folder.name, description: folder.uri.fsPath, folder })),
      { placeHolder: 'Choose the workspace Seamdeck may access' },
    );
    if (!picked) return null;
    const selected = picked.folder || picked;
    if (!vscode.workspace.workspaceFolders?.some(f => f.uri.toString() === selected.uri.toString())) return null;
    this.workspace = selected;
    this.post({ type: 'project', project: this.workspace.uri.fsPath });
    return this.workspace;
  }

  async navigate(hash) {
    this.hash = hash;
    if (this.panel?.active) this.sync(this.panel.webview);
    else await this.showSidebar();
  }

  post(message) {
    for (const webview of [this.sidebar?.webview, this.panel?.webview]) webview?.postMessage(message);
  }

  sendInit(webview, mode) {
    webview.postMessage({
      type: 'init', host: this.host, project: this.workspace?.uri.fsPath || null,
      locale: vscode.env.language || 'en', mode, hash: this.hash,
    });
  }

  async onMessage(message, webview) {
    if (!vscode.workspace.isTrusted || !message || typeof message !== 'object') return;
    switch (message.type) {
      case 'ready':
        this.sendInit(webview, webview === this.panel?.webview ? 'page' : 'panel');
        break;
      case 'route':
      case 'toggle':
        if (typeof message.hash === 'string' && message.hash.startsWith('#/') && !/[\u0000-\u001f]/.test(message.hash)) this.hash = message.hash;
        if (message.type === 'toggle') {
          if (webview === this.panel?.webview) {
            await this.showSidebar();
            this.panel?.dispose();
          } else await this.openPanel();
        }
        break;
      case 'rpc':
        await this.rpc(message, webview);
        break;
      case 'openUrl': {
        const url = safeUrl(message.url);
        if (url) await vscode.env.openExternal(vscode.Uri.parse(url));
        break;
      }
      case 'openFile':
        await this.openFile(message);
        break;
    }
  }

  async rpc(message, webview) {
    if (!Number.isSafeInteger(message.id) || message.id < 0) return;
    const workspace = this.workspace;
    if (!workspace) {
      webview.postMessage({ type: 'reply', id: message.id, error: { code: -32000, message: 'Open a workspace folder to use Seamdeck.' } });
      return;
    }
    try {
      const root = workspace.uri.fsPath;
      const response = message.method === 'insight.projects'
        ? { result: { projects: [{ path: root, name: workspace.name }] } }
        : await callCore({ method: message.method, params: message.params, host: this.host, projectRoot: root });
      if (this.workspace !== workspace) throw new Error('Workspace changed');
      webview.postMessage({ type: 'reply', id: message.id, ...response });
    } catch (error) {
      webview.postMessage({ type: 'reply', id: message.id, error: {
        code: Number.isInteger(error.code) ? error.code : -32000,
        message: workspace !== this.workspace ? 'Workspace changed. Retry in the active project.' : Number.isInteger(error.code) ? error.message : connectionHint,
        data: { kind: error.code === -32601 ? 'MethodNotFound' : 'Bridge' },
      } });
    }
  }

  async openFile(message) {
    if (!this.workspace) return;
    const uri = await safeWorkspaceFile(this.workspace.uri.fsPath, message.path);
    if (!uri) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(fileURLToPath(uri)));
    const line = Number.isInteger(message.line) && message.line > 0 ? message.line - 1 : 0;
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(line, 0, line, 0) });
  }

  async diagnostics() {
    const result = await callCore({ method: 'ping', params: {}, host: this.host })
      .catch(() => ({ error: { message: connectionHint } }));
    if (result.error) {
      vscode.window.showErrorMessage(`Seamdeck diagnostics: ${result.error.message}`);
      return;
    }
    vscode.window.showInformationMessage(`Seamdeck ${result.result.seamdeck} · API ${result.result.version} · ${this.host}`);
  }

  dispose() {
    for (const disposable of this.disposables) disposable.dispose();
    this.panel?.dispose();
  }
}

function activate(context) {
  if (!vscode.workspace.isTrusted) return;
  const extension = new Seamdeck(context);
  context.subscriptions.push(extension);
}

function deactivate() {}

module.exports = { activate, deactivate };
