(function () {
  'use strict';

  const MAX_FILES = 64;
  const MAX_FILE_CHARS = 200000;
  const files = new Map();
  let selectedPath = '';
  let editorTimer = 0;
  let zipModulePromise = null;
  let initialized = false;

  function normalizePath(path) {
    if (typeof window.SolarisAI?.normalizeProjectPath !== 'function') {
      throw new TypeError('Proje dosyası doğrulayıcısı yüklenemedi.');
    }
    return window.SolarisAI.normalizeProjectPath(path);
  }

  function getFilesSnapshot() {
    return [...files].map(([path, content]) => ({ path, content }));
  }

  function showError(message) {
    if (typeof window.toast === 'function') window.toast(message, true);
    window.SolarisLiveView?.setStatus(message, true);
  }

  function showStatus(message) {
    window.SolarisLiveView?.setStatus(message);
  }

  function createFileTree(tree, path, content) {
    const segments = path.split('/');
    let node = tree;
    for (const segment of segments.slice(0, -1)) {
      if (!node.folders.has(segment)) node.folders.set(segment, { files: [], folders: new Map() });
      node = node.folders.get(segment);
    }
    node.files.push({ name: segments.at(-1), path, content });
  }

  function renderTreeNode(node, container) {
    for (const entry of node.files.sort((first, second) => first.name.localeCompare(second.name))) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'live-file-item';
      button.textContent = entry.name;
      button.title = entry.path;
      button.setAttribute('role', 'treeitem');
      button.setAttribute('aria-selected', String(entry.path === selectedPath));
      button.addEventListener('click', () => selectFile(entry.path));
      container.append(button);
    }
    for (const [name, folder] of [...node.folders].sort(([first], [second]) => first.localeCompare(second))) {
      const details = document.createElement('details');
      details.className = 'live-file-folder';
      details.open = true;
      const summary = document.createElement('summary');
      summary.textContent = name;
      const children = document.createElement('div');
      children.className = 'live-file-children';
      details.append(summary, children);
      container.append(details);
      renderTreeNode(folder, children);
    }
  }

  function renderFileTree() {
    const treeElement = document.querySelector('#live-file-tree');
    if (!treeElement) return;
    treeElement.textContent = '';
    if (!files.size) {
      const empty = document.createElement('p');
      empty.className = 'live-file-empty';
      empty.textContent = 'Henüz proje dosyası yok.';
      treeElement.append(empty);
      return;
    }
    const tree = { files: [], folders: new Map() };
    for (const [path, content] of files) createFileTree(tree, path, content);
    renderTreeNode(tree, treeElement);
  }

  function selectFile(path) {
    if (!files.has(path)) return;
    selectedPath = path;
    const editor = document.querySelector('#live-code-editor');
    const title = document.querySelector('#live-editor-title');
    if (editor) {
      editor.value = files.get(path);
      editor.disabled = false;
      editor.focus({ preventScroll: true });
    }
    if (title) title.textContent = path;
    renderFileTree();
  }

  function rootHtmlPath() {
    return [...files.keys()].find((path) => path.toLowerCase() === 'index.html')
      || [...files.keys()].find((path) => /\.html?$/i.test(path))
      || '';
  }

  function removeLocalAssetReferences(html) {
    const isExternal = (tag, attribute) => {
      const match = new RegExp(String.raw`\b${attribute}\s*=\s*(["'])(.*?)\1`, 'i').exec(tag);
      return match && /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(match[2]);
    };
    return html
      .replace(/<link\b[^>]*\brel\s*=\s*(["'])[^"']*stylesheet[^"']*\1[^>]*>/gi, (tag) => (
        isExternal(tag, 'href') ? tag : ''
      ))
      .replace(/<script\b[^>]*\bsrc\s*=\s*(["'])[^"']+\1[^>]*>[\s\S]*?<\/script\s*>/gi, (tag) => (
        isExternal(tag, 'src') ? tag : ''
      ));
  }

  function orderedAssets(extension, html) {
    const referenced = [];
    const attribute = extension === '.css' ? 'href' : 'src';
    const tagPattern = extension === '.css' ? /<link\b[^>]*>/gi : /<script\b[^>]*\bsrc\s*=\s*(["'])[^"']+\1[^>]*>[\s\S]*?<\/script\s*>/gi;
    for (const tag of String(html || '').matchAll(tagPattern)) {
      const source = new RegExp(String.raw`\b${attribute}\s*=\s*(["'])(.*?)\1`, 'i').exec(tag[0])?.[2];
      if (!source || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(source)) continue;
      let path;
      try {
        path = normalizePath(source.split(/[?#]/, 1)[0].replace(/^\/+/, '').replace(/^\.\//, ''));
      } catch {
        continue;
      }
      if (files.has(path) && path.toLowerCase().endsWith(extension) && !referenced.includes(path)) referenced.push(path);
    }
    const remaining = [...files.keys()]
      .filter((path) => path.toLowerCase().endsWith(extension) && !referenced.includes(path))
      .sort((first, second) => first.localeCompare(second));
    return [...referenced, ...remaining].map((path) => files.get(path)).filter(Boolean);
  }

  function buildProjectDocument() {
    const liveView = window.SolarisLiveView;
    if (typeof liveView?.buildProjectDocument !== 'function') {
      throw new TypeError('Canlı önizleme motoru yüklenemedi.');
    }
    const htmlPath = rootHtmlPath();
    const html = htmlPath ? files.get(htmlPath) : '<!doctype html><html><head><meta charset="utf-8"><title>Solaris AI Projesi</title></head><body><main id="app"></main></body></html>';
    const css = orderedAssets('.css', html).join('\n\n');
    const js = orderedAssets('.js', html).join('\n\n');
    return liveView.buildProjectDocument(removeLocalAssetReferences(html), css, js);
  }

  function renderProject() {
    if (!files.size) return false;
    const liveView = window.SolarisLiveView;
    if (typeof liveView?.renderDocument !== 'function') throw new Error('Canlı önizleme motoru yüklenemedi.');
    const documentText = buildProjectDocument();
    const source = [...files].map(([path, content]) => `---FILE: ${path}---\n${content}`).join('\n\n');
    const rendered = liveView.renderDocument(documentText, source);
    if (rendered) liveView.progress?.({ type: 'studio-step', step: 'preview', status: 'completed', message: 'Canlı önizleme derlendi ve açıldı.' });
    return rendered;
  }

  function applyFiles(projectFiles, { replace = false } = {}) {
    if (!Array.isArray(projectFiles) || !projectFiles.length) throw new TypeError('Aktarılacak proje dosyası bulunamadı.');
    if (projectFiles.length > MAX_FILES) throw new Error(`Bir projede en fazla ${MAX_FILES} dosya bulunabilir.`);
    const incoming = new Map();
    let incomingChars = 0;
    for (const file of projectFiles) {
      const path = normalizePath(file?.path);
      const content = String(file?.content ?? '');
      if (content.length > MAX_FILE_CHARS) throw new Error(`Proje dosyası boyut sınırını aşıyor: ${path}`);
      if (incoming.has(path)) throw new Error(`Aynı proje dosyası birden fazla kez geldi: ${path}`);
      incomingChars += content.length;
      incoming.set(path, content);
    }
    const retainedChars = replace
      ? 0
      : [...files].reduce((total, [path, content]) => total + (incoming.has(path) ? 0 : content.length), 0);
    if (retainedChars + incomingChars > 1000000) throw new Error('Sanal projenin toplam dosya boyutu sınırı aşıldı.');
    const projectedCount = replace ? incoming.size : new Set([...files.keys(), ...incoming.keys()]).size;
    if (projectedCount > MAX_FILES) throw new Error(`Bir projede en fazla ${MAX_FILES} dosya bulunabilir.`);
    if (replace) files.clear();
    for (const [path, content] of incoming) files.set(path, content);
    if (!files.has(selectedPath)) selectedPath = rootHtmlPath() || files.keys().next().value || '';
    renderFileTree();
    if (selectedPath) selectFile(selectedPath);
    renderProject();
    showStatus(`${files.size} proje dosyası hazır.`);
    return getFilesSnapshot();
  }

  function addFile(path) {
    const normalized = normalizePath(path);
    if (files.has(normalized)) throw new Error(`Bu dosya zaten var: ${normalized}`);
    if (files.size >= MAX_FILES) throw new Error(`Bir projede en fazla ${MAX_FILES} dosya bulunabilir.`);
    files.set(normalized, '');
    selectedPath = normalized;
    renderFileTree();
    selectFile(normalized);
    renderProject();
    return normalized;
  }

  function updateSelectedFile() {
    const editor = document.querySelector('#live-code-editor');
    if (!editor || !selectedPath) return;
    const previous = files.get(selectedPath) || '';
    const content = editor.value;
    const total = [...files].reduce((size, [path, value]) => size + (path === selectedPath ? 0 : value.length), content.length);
    if (content.length > MAX_FILE_CHARS || total > 1000000) {
      editor.value = previous;
      showError(content.length > MAX_FILE_CHARS
        ? `Dosya ${MAX_FILE_CHARS} karakter sınırını aşıyor.`
        : 'Sanal projenin toplam dosya boyutu 1 MB sınırını aşıyor.');
      return;
    }
    files.set(selectedPath, content);
    renderFileTree();
    window.clearTimeout(editorTimer);
    editorTimer = window.setTimeout(() => {
      try {
        renderProject();
        showStatus(`Önizleme güncellendi: ${selectedPath}`);
      } catch (error) {
        showError(error.message || 'Önizleme güncellenemedi.');
      }
    }, 120);
  }

  async function loadJSZip() {
    if (!zipModulePromise) {
      zipModulePromise = import('https://esm.sh/jszip@3.10.1').then((module) => {
        const JSZip = module.default || module.JSZip;
        if (typeof JSZip !== 'function') throw new Error('JSZip paketi beklenen arayüzü sunmuyor.');
        return JSZip;
      }).catch((error) => {
        zipModulePromise = null;
        throw error;
      });
    }
    return zipModulePromise;
  }

  function addFilesToZip(zip) {
    for (const [path, content] of files) zip.file(path, content);
    return zip;
  }

  async function downloadProject() {
    if (!files.size) throw new Error('İndirilecek proje dosyası yok.');
    const JSZip = await loadJSZip();
    const zip = new JSZip();
    addFilesToZip(zip);
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'solaris-project.zip';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus('Proje ZIP dosyası indirildi.');
  }

  function initialize() {
    if (initialized) return;
    const panel = document.querySelector('#live-view-panel');
    const editor = panel?.querySelector('#live-code-editor');
    const newFileButton = panel?.querySelector('#live-new-file');
    const downloadButton = panel?.querySelector('#live-download-project');
    if (!panel || !editor || !newFileButton || !downloadButton) return;
    initialized = true;
    editor.disabled = true;
    editor.addEventListener('input', updateSelectedFile);
    editor.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || editor.disabled) return;
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.setRangeText('  ', start, end, 'end');
      updateSelectedFile();
    });
    newFileButton.addEventListener('click', () => {
      const path = window.prompt('Yeni dosya yolu (ör. css/style.css):');
      if (!path) return;
      try {
        addFile(path);
      } catch (error) {
        showError(error.message || 'Yeni dosya oluşturulamadı.');
      }
    });
    downloadButton.addEventListener('click', async () => {
      downloadButton.disabled = true;
      try {
        await downloadProject();
      } catch (error) {
        showError(error.message || 'ZIP dosyası oluşturulamadı.');
      } finally {
        downloadButton.disabled = false;
      }
    });
    renderFileTree();
  }

  window.SolarisStudio = {
    applyFiles,
    addFile,
    addFilesToZip,
    buildProjectDocument,
    downloadProject,
    getFilesSnapshot,
    renderProject,
  };
  document.addEventListener('DOMContentLoaded', initialize, { once: true });
  if (document.readyState !== 'loading') initialize();
})();
