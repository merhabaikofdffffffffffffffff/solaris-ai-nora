import { WebContainer } from '@webcontainer/api';

const MAX_OUTPUT_CHARS = 16 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const PROCESS_TIMEOUT_MS = 15_000;
const PACKAGE_COMMAND_TIMEOUT_MS = 90_000;
const ALLOWED_EXECUTABLES = new Set(['node', 'npm', 'npx']);
const BLOCKED_OPERATOR_TOKENS = new Set(['&&', '||', ';', '|', '>', '<', '`', '$(']);

export function parseCommand(input) {
  const args = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let started = false;
  const text = String(input || '');

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '\\' && !inSingle) {
      const next = text[i + 1];
      if (next === '"' || next === "'" || next === '\\' || (next && /\s/.test(next))) {
        current += next;
        started = true;
        i += 1;
      } else {
        current += char;
        started = true;
      }
      continue;
    }
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      started = true;
      continue;
    }
    if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      started = true;
      continue;
    }
    if (/\s/.test(char) && !inSingle && !inDouble) {
      if (started) {
        args.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += char;
    started = true;
  }

  if (inSingle || inDouble) throw new Error('Komuttaki tırnak eşleşmiyor.');
  if (started) args.push(current);
  return args;
}

export function resolveWorkspacePath(cwd, requestedPath = '.') {
  const raw = String(requestedPath || '.').replace(/\\/g, '/');
  if (/^[a-z]:/i.test(raw) || raw.startsWith('//')) {
    throw new Error('Yalnızca tarayıcı çalışma alanının içindeki göreli yollar kullanılabilir.');
  }
  const parts = raw.startsWith('/') ? [] : String(cwd || '').split('/').filter(Boolean);
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw new Error('Yol çalışma alanının dışına çıkamaz.');
      parts.pop();
      continue;
    }
    if (part.includes('\0')) throw new Error('Dosya yolu geçersiz.');
    parts.push(part);
  }
  return parts.join('/');
}

function clipOutput(text) {
  const output = String(text || '');
  return output.length > MAX_OUTPUT_CHARS
    ? { output: output.slice(0, MAX_OUTPUT_CHARS), truncated: true }
    : { output, truncated: false };
}

function readBrowserEnvironment() {
  if (typeof window === 'undefined') return { secure: false, isolated: false, sharedArrayBuffer: false };
  return {
    secure: Boolean(window.isSecureContext),
    isolated: Boolean(window.crossOriginIsolated),
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
  };
}

export function createBrowserRuntime({ boot = (options) => WebContainer.boot(options), getEnvironment = readBrowserEnvironment } = {}) {
  let instancePromise = null;
  let cwd = '';

  function isSupported() {
    const environment = getEnvironment();
    return Boolean(environment.secure && environment.isolated && environment.sharedArrayBuffer);
  }

  async function ensure() {
    if (!isSupported()) {
      throw new Error('Tarayıcı içi Node.js için HTTPS ve COOP/COEP cross-origin isolation başlıkları gerekiyor. Masaüstü Chromium tabanlı tarayıcıda doğrudan site adresini açıp yeniden deneyin.');
    }
    if (!instancePromise) {
      instancePromise = Promise.resolve().then(() => boot({ coep: 'credentialless', workdirName: 'solaris-workspace' }));
      instancePromise.catch(() => { instancePromise = null; });
    }
    return instancePromise;
  }

  function absolutePath(instance, relativePath) {
    const root = String(instance.workdir || '').replace(/\/$/, '');
    if (!root.startsWith('/')) throw new Error('Tarayıcı çalışma alanı başlatılamadı.');
    return relativePath ? `${root}/${relativePath}` : root;
  }

  async function runProcess(instance, executable, args, signal) {
    if (signal?.aborted) throw signal.reason || new DOMException('İstek durduruldu.', 'AbortError');
    const process = await instance.spawn(executable, args, { cwd: cwd || undefined, terminal: { cols: 100, rows: 30 } });
    const timeoutMs = executable === 'npm' || executable === 'npx' ? PACKAGE_COMMAND_TIMEOUT_MS : PROCESS_TIMEOUT_MS;
    let output = '';
    let truncated = false;
    let killedForOutput = false;
    const reader = process.output.getReader();
    const readOutput = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (output.length < MAX_OUTPUT_CHARS) output += String(value).slice(0, MAX_OUTPUT_CHARS - output.length);
          if (output.length >= MAX_OUTPUT_CHARS) {
            truncated = true;
            if (!killedForOutput) {
              killedForOutput = true;
              process.kill();
            }
          }
        }
      } catch {
        // Process termination closes the stream; collected output remains useful.
      }
    })();

    let timer;
    let abortHandler;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        process.kill();
        resolve({ timedOut: true, exitCode: null });
      }, timeoutMs);
    });
    const aborted = new Promise((_, reject) => {
      if (!signal) return;
      abortHandler = () => {
        process.kill();
        reject(signal.reason || new DOMException('İstek durduruldu.', 'AbortError'));
      };
      if (signal.aborted) abortHandler();
      else signal.addEventListener('abort', abortHandler, { once: true });
    });

    try {
      const result = await Promise.race([
        process.exit.then((exitCode) => ({ timedOut: false, exitCode })),
        timeout,
        aborted,
      ]);
      await Promise.race([readOutput, new Promise((resolve) => setTimeout(resolve, 500))]);
      return {
        output: output || '(çıktı yok)',
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        truncated,
      };
    } catch (error) {
      process.kill();
      throw error;
    } finally {
      clearTimeout(timer);
      if (abortHandler) signal.removeEventListener('abort', abortHandler);
      try { reader.releaseLock(); } catch {}
    }
  }

  async function executeCommand(command, { signal } = {}) {
    const parsed = parseCommand(command);
    if (!parsed.length) throw new Error('Komut boş olamaz.');
    if (String(command).length > 5_000) throw new Error('Komut 5.000 karakteri aşamaz.');
    const [executable, ...args] = parsed;
    if (args.some((arg) => BLOCKED_OPERATOR_TOKENS.has(arg))) {
      throw new Error('Komut zincirleme ve shell yönlendirme işaretleri kabul edilmiyor. Her komutu ayrı çalıştır.');
    }

    const instance = await ensure();
    if (executable === 'cd') {
      if (args.length > 1) throw new Error('cd tek bir klasör yolu kabul eder.');
      cwd = resolveWorkspacePath(cwd, args[0] || '/');
      return { output: `Çalışma klasörü: ${instance.workdir}${cwd ? `/${cwd}` : ''}`, exitCode: 0, timedOut: false, truncated: false };
    }
    if (executable === 'pwd') {
      return { output: `${instance.workdir}${cwd ? `/${cwd}` : ''}`, exitCode: 0, timedOut: false, truncated: false };
    }
    if (executable === 'clear' || executable === 'cls') {
      return { output: 'Çalışma alanı temiz; Solaris sohbeti ve dosyalar değişmedi.', exitCode: 0, timedOut: false, truncated: false };
    }
    if (executable === 'ls' || executable === 'dir') {
      if (args.length > 1) throw new Error('ls/dir tek bir klasör yolu kabul eder.');
      const path = resolveWorkspacePath(cwd, args[0] || '.');
      const entries = await instance.fs.readdir(absolutePath(instance, path));
      const result = clipOutput(entries.join('\n') || '(boş klasör)');
      return { ...result, exitCode: 0, timedOut: false };
    }
    if (executable === 'cat' || executable === 'type') {
      if (!args.length) throw new Error('Okunacak dosya yolunu belirt.');
      const files = [];
      for (const file of args) {
        const path = resolveWorkspacePath(cwd, file);
        files.push(String(await instance.fs.readFile(absolutePath(instance, path), 'utf8')));
      }
      return { ...clipOutput(files.join('\n')), exitCode: 0, timedOut: false };
    }
    if (executable === 'mkdir') {
      if (!args.length) throw new Error('Oluşturulacak klasör adını belirt.');
      for (const folder of args) {
        const path = resolveWorkspacePath(cwd, folder);
        await instance.fs.mkdir(absolutePath(instance, path), { recursive: true });
      }
      return { output: 'Klasör oluşturuldu.', exitCode: 0, timedOut: false, truncated: false };
    }
    if (!ALLOWED_EXECUTABLES.has(executable)) {
      throw new Error(`'${executable}' bu tarayıcı ortamında izinli değil. Kullanılabilir programlar: node, npm, npx; temel çalışma alanı komutları: cd, pwd, ls, cat, mkdir.`);
    }
    return runProcess(instance, executable, args, signal);
  }

  async function runNode(code, { signal } = {}) {
    const source = String(code || '');
    if (!source.trim()) throw new Error('Node.js kodu boş olamaz.');
    if (source.length > 20_000) throw new Error('Node.js kodu 20.000 karakteri aşamaz.');
    const instance = await ensure();
    return runProcess(instance, 'node', ['-e', source], signal);
  }

  async function readFile(filePath) {
    const instance = await ensure();
    const relative = resolveWorkspacePath(cwd, filePath);
    const content = String(await instance.fs.readFile(absolutePath(instance, relative), 'utf8'));
    if (new TextEncoder().encode(content).byteLength > MAX_FILE_BYTES) throw new Error('Dosya 2 MB sınırını aşıyor.');
    return clipOutput(content).output;
  }

  async function writeFile(filePath, content) {
    const body = String(content ?? '');
    if (new TextEncoder().encode(body).byteLength > MAX_FILE_BYTES) throw new Error('Dosya 2 MB sınırını aşıyor.');
    const instance = await ensure();
    const relative = resolveWorkspacePath(cwd, filePath);
    if (!relative) throw new Error('Çalışma alanının kökü dosya olarak değiştirilemez.');
    const parent = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
    if (parent) await instance.fs.mkdir(absolutePath(instance, parent), { recursive: true });
    await instance.fs.writeFile(absolutePath(instance, relative), body);
    return { path: relative, bytes: new TextEncoder().encode(body).byteLength };
  }

  async function listFiles(directory = '.') {
    const instance = await ensure();
    const relative = resolveWorkspacePath(cwd, directory);
    const entries = await instance.fs.readdir(absolutePath(instance, relative));
    return { path: relative || '.', entries: entries.slice(0, 500) };
  }

  async function executeTool(name, args = {}, { signal } = {}) {
    if (name === 'run_cmd') return executeCommand(String(args.command || ''), { signal });
    if (name === 'run_node') return runNode(String(args.code || ''), { signal });
    if (name === 'read_file') return { output: await readFile(String(args.path || '')) };
    if (name === 'write_file') return writeFile(String(args.path || ''), String(args.content ?? ''));
    if (name === 'list_files') return listFiles(String(args.path || '.'));
    throw new Error(`Bilinmeyen Solaris çalışma aracı: ${name}`);
  }

  return { isSupported, ensure, executeCommand, runNode, readFile, writeFile, listFiles, executeTool };
}

if (typeof window !== 'undefined') {
  window.SolarisBrowserRuntime = createBrowserRuntime();
}
