import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, resolveWorkspacePath, createBrowserRuntime } from '../src/browser-runtime.mjs';

test('command parser preserves quoted arguments and paths with spaces', () => {
  assert.deepEqual(parseCommand('node -e "console.log(\'hello world\')"'), ['node', '-e', "console.log('hello world')"]);
  assert.deepEqual(parseCommand('npm run test'), ['npm', 'run', 'test']);
  assert.deepEqual(parseCommand('cat "src/a file.js"'), ['cat', 'src/a file.js']);
});

test('command parser rejects mismatched quotes', () => {
  assert.throws(() => parseCommand('node -e "unfinished'), /tırnak eşleşmiyor/);
});

test('workspace path normalization stays under the virtual workspace', () => {
  assert.equal(resolveWorkspacePath('', 'src/main.js'), 'src/main.js');
  assert.equal(resolveWorkspacePath('src/lib', '../main.js'), 'src/main.js');
  assert.equal(resolveWorkspacePath('src/lib', '/index.js'), 'index.js');
  assert.throws(() => resolveWorkspacePath('', '../outside.txt'), /dışına çıkamaz/);
  assert.throws(() => resolveWorkspacePath('', 'C:\\Users\\me\\file.txt'), /göreli yollar/);
});

test('runtime boots only once after cross-origin isolation is available', async () => {
  let bootCount = 0;
  let environment = { secure: false, isolated: false, sharedArrayBuffer: false };
  const runtime = createBrowserRuntime({
    getEnvironment: () => environment,
    boot: async () => { bootCount += 1; return { workdir: '/solaris-workspace' }; },
  });
  assert.equal(runtime.isSupported(), false);
  await assert.rejects(runtime.ensure(), /HTTPS ve COOP\/COEP/);
  environment = { secure: true, isolated: true, sharedArrayBuffer: true };
  assert.equal(runtime.isSupported(), true);
  await Promise.all([runtime.ensure(), runtime.ensure()]);
  assert.equal(bootCount, 1);
});
