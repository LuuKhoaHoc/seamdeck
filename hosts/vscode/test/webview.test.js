'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

test('the sidebar allows only data frames for sandboxed HTML diagrams', async t => {
  let provider;
  const vscode = {
    env: { appName: 'Visual Studio Code' },
    Uri: { joinPath: (...parts) => parts.join('/') },
    workspace: { isTrusted: false, onDidChangeWorkspaceFolders() {} },
    window: {
      registerWebviewViewProvider(_id, view) { provider = view; },
      onDidChangeActiveTextEditor() {},
    },
    commands: { registerCommand() {} },
  };
  const load = Module._load;
  t.mock.method(Module, '_load', function (name, ...rest) {
    return name === 'vscode' ? vscode : load.call(this, name, ...rest);
  });
  const { activate } = require('../extension');
  const context = { extensionUri: '/extension', subscriptions: [] };
  activate(context);
  assert.equal(provider, undefined);
  vscode.workspace.isTrusted = true;
  activate(context);
  const webview = {
    cspSource: 'vscode-webview://test',
    asWebviewUri: uri => uri,
    onDidReceiveMessage() {},
  };
  await provider.resolveWebviewView({ webview, onDidDispose() {}, onDidChangeVisibility() {} });
  const [, policy] = webview.html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  const directives = policy.split(';').map(item => item.trim());
  assert.ok(directives.includes('frame-src data:'));
  assert.ok(directives.includes("default-src 'none'"));
  assert.ok(directives.includes("connect-src 'none'"));
  const [, nonce] = webview.html.match(/<script nonce="([^"]+)"/);
  assert.ok(directives.includes(`script-src 'nonce-${nonce}' ${webview.cspSource}`));
});
