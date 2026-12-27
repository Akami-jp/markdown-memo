'use strict';

// MDメモ v0.3: 単一メモの試作版。本文はこの端末のlocalStorageに保存します。
const STORAGE_KEY = 'md-memo-draft-v01';
const editor = document.getElementById('editor');
const app = document.getElementById('app');
const editorScreen = document.getElementById('editorScreen');
const previewScreen = document.getElementById('previewScreen');
const previewContent = document.getElementById('previewContent');
const modeButton = document.getElementById('modeButton');
const modeIcon = document.getElementById('modeIcon');
const modeLabel = document.getElementById('modeLabel');
const saveStatus = document.getElementById('saveStatus');
const counter = document.getElementById('counter');
const fileInput = document.getElementById('fileInput');
const shortcutRow = document.getElementById('shortcutRow');
let showingPreview = false;
let saveTimer = null;
let savedSelection = { start: 0, end: 0 };

const lineInfo = document.getElementById('lineInfo');
const lineInput = document.getElementById('lineInput');
const lineNumbers = document.getElementById('lineNumbers');
const lineMirror = document.getElementById('lineMirror');
const editorLayout = document.getElementById('editorLayout');
let lineStarts = [0], indexedText = null, currentLine = 0, lineOffsets = [];
let layoutFrame = 0, layoutDirty = true, highlightedNumber = null;
function indexLines() {
  const text = editor.value;
  if (indexedText === text) return;
  indexedText = text;
  lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  editorLayout.style.setProperty('--line-digits', Math.max(2, String(lineStarts.length).length));
  lineInput.setCustomValidity('');
  queueLineLayout();
}
function updateLineInfo() {
  indexLines();
  const position = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd;
  let lo = 0, hi = lineStarts.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (lineStarts[mid] <= position) lo = mid; else hi = mid;
  }
  currentLine = lo;
  lineInfo.textContent = `${(lo + 1).toLocaleString('ja-JP')} / ${lineStarts.length.toLocaleString('ja-JP')} 行`;
  highlightCurrentLine();
}
function highlightCurrentLine() {
  const next = layoutDirty ? null : lineNumbers.children[currentLine];
  if (highlightedNumber === next) return;
  highlightedNumber?.classList.remove('current');
  next?.classList.add('current');
  highlightedNumber = next;
}
function syncLineScroll() {
  lineNumbers.style.transform = `translateY(${-editor.scrollTop}px)`;
}
function queueLineLayout() {
  layoutDirty = true;
  if (!layoutFrame) layoutFrame = requestAnimationFrame(() => { layoutFrame = 0; measureLines(); });
}
function measureLines() {
  if (editorScreen.hidden || !editor.clientWidth) return;
  const style = getComputedStyle(editor);
  const px = name => parseFloat(style[name]) || 0;
  const top = px('paddingTop');
  const width = Math.max(1, editor.clientWidth - px('paddingLeft') - px('paddingRight'));
  const height = px('lineHeight') || 29.6;
  for (const property of ['fontFamily','fontSize','fontWeight','fontStyle','fontVariant','fontStretch','lineHeight','letterSpacing','wordSpacing','whiteSpace','overflowWrap','wordBreak','tabSize','direction','textIndent','textTransform','fontKerning','fontFeatureSettings','fontVariationSettings','lineBreak','hyphens']) {
    lineMirror.style[property] = style[property];
  }
  lineMirror.style.width = `${width}px`;
  const fragments = document.createDocumentFragment();
  for (const line of indexedText.split('\n')) {
    const row = document.createElement('div');
    row.style.minHeight = `${height}px`;
    row.textContent = line || '\u200b';
    fragments.append(row);
  }
  lineMirror.replaceChildren(fragments);
  const base = lineMirror.getBoundingClientRect().top;
  lineOffsets = Array.from(lineMirror.children, row => row.getBoundingClientRect().top - base + top);
  const numbers = document.createDocumentFragment();
  lineOffsets.forEach((offset, i) => {
    const number = document.createElement('div');
    number.className = 'line-number';
    number.style.top = `${offset}px`;
    number.style.lineHeight = `${height}px`;
    number.textContent = String(i + 1);
    numbers.append(number);
  });
  lineNumbers.replaceChildren(numbers);
  highlightedNumber = null;
  layoutDirty = false;
  highlightCurrentLine();
  syncLineScroll();
}
editor.addEventListener('scroll', syncLineScroll, { passive: true });
if ('ResizeObserver' in window) new ResizeObserver(queueLineLayout).observe(editor);
window.addEventListener('resize', queueLineLayout);
document.fonts?.ready.then(queueLineLayout);
lineInput.addEventListener('input', () => lineInput.setCustomValidity(''));
document.getElementById('lineJump').addEventListener('submit', event => {
  event.preventDefault();
  indexLines();
  const raw = lineInput.value.trim();
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 1 || n > lineStarts.length) {
    lineInput.setCustomValidity(`1〜${lineStarts.length}の整数を入力してください。`);
    lineInput.reportValidity();
    return;
  }
  lineInput.setCustomValidity('');
  editor.focus({ preventScroll: true });
  const position = lineStarts[n - 1];
  editor.setSelectionRange(position, position);
  updateSelection();
  measureLines();
  editor.scrollTop = Math.max(0, lineOffsets[n - 1] - editor.clientHeight / 3);
  syncLineScroll();
  lineInput.value = '';
});

function updateSelection() {
  savedSelection = { start: editor.selectionStart, end: editor.selectionEnd };
  updateLineInfo();
}
['click', 'keyup', 'select', 'selectionchange', 'touchend', 'mouseup', 'focus'].forEach(type => {
  editor.addEventListener(type, updateSelection);
});
editor.addEventListener('input', () => {
  updateSelection();
  updateCounter();
  saveStatus.textContent = '編集中…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 350);
});
function updateCounter() { counter.textContent = `${[...editor.value].length.toLocaleString('ja-JP')}文字`; updateLineInfo(); }
function saveDraft() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(STORAGE_KEY, editor.value);
    saveStatus.textContent = 'この端末に保存済み';
  } catch (error) {
    console.error('保存できませんでした', error);
    saveStatus.textContent = '保存できません（.mdで書き出してください）';
  }
}
function insertText(from, to, replacement, caretStart, caretEnd = caretStart) {
  editor.focus({ preventScroll: true });
  // setRangeTextなら選択範囲に置換でき、iPhoneでもカーソルを移動できます。
  editor.setRangeText(replacement, from, to, 'end');
  editor.setSelectionRange(caretStart, caretEnd);
  updateSelection();
  updateCounter();
  saveStatus.textContent = '編集中…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 350);
}
function wrapSelection(open, close = open, placeholder = '') {
  const { start, end } = savedSelection;
  const selected = editor.value.slice(start, end);
  const inside = selected || placeholder;
  const replacement = open + inside + close;
  const insideStart = start + open.length;
  const insideEnd = insideStart + inside.length;
  // 空の選択範囲では囲み記号の内側へ。プレースホルダーがあれば選択状態にします。
  insertText(start, end, replacement, insideStart, insideEnd);
}
function insertRaw(text) {
  const { start, end } = savedSelection;
  insertText(start, end, text, start + text.length);
}
function prefixLines(prefix, pattern = null) {
  const value = editor.value;
  const { start, end } = savedSelection;
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lastIncludedIndex = end > start && value[end - 1] === '\n' ? end - 1 : end;
  let lineEnd = value.indexOf('\n', lastIncludedIndex);
  if (lineEnd < 0) lineEnd = value.length;
  const oldText = value.slice(lineStart, lineEnd);
  const lines = oldText.split('\n');
  const changed = lines.map((line, idx) => {
    // 空行ではプレフィックスのみ挿入し、すでに同じものがあれば解除します。
    const current = typeof prefix === 'function' ? prefix(idx) : prefix;
    if (pattern && pattern.test(line)) return line.replace(pattern, '');
    return current + line;
  }).join('\n');
  const difference = changed.length - oldText.length;
  const newEnd = end > start ? Math.max(lineStart, end + difference) : lineStart + changed.length;
  insertText(lineStart, lineEnd, changed, end > start ? lineStart : newEnd, end > start ? newEnd : newEnd);
}
function heading(level) {
  // 見出しボタンは対象行の既存の # を置き換えます。
  const { start, end } = savedSelection;
  const value = editor.value;
  const from = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const endIndex = end > start && value[end - 1] === '\n' ? end - 1 : end;
  let to = value.indexOf('\n', endIndex);
  if (to === -1) to = value.length;
  const oldText = value.slice(from, to);
  const newText = oldText.split('\n').map(line => `${'#'.repeat(level)} ${line.replace(/^#{1,6}\s+/, '')}`).join('\n');
  insertText(from, to, newText, from + newText.length);
}
function action(name) {
  if (showingPreview) togglePreview(false);
  switch (name) {
    case 'bold': wrapSelection('**'); break;
    case 'italic': wrapSelection('*'); break;
    case 'strike': wrapSelection('~~'); break;
    case 'inlineCode': wrapSelection('`'); break;
    case 'heading1': heading(1); break;
    case 'heading2': heading(2); break;
    case 'heading3': heading(3); break;
    case 'bullet': prefixLines('- ', /^- (?!\[[ xX]\] )/); break;
    case 'number': prefixLines(i => `${i + 1}. `, /^\d+\. /); break;
    case 'task': prefixLines('- [ ] ', /^- \[[ xX]\] /); break;
    case 'quote': prefixLines('> ', /^> /); break;
    case 'link': {
      const { start, end } = savedSelection;
      const selected = editor.value.slice(start, end);
      const label = selected || 'リンク名';
      const snippet = `[${label}](https://)`;
      const urlStart = start + label.length + 3;
      insertText(start, end, snippet, urlStart + 8);
      break;
    }
    case 'codeBlock': {
      const { start, end } = savedSelection;
      const selected = editor.value.slice(start, end);
      const snippet = `\n\`\`\`\n${selected}\n\`\`\`\n`;
      const cursor = start + 5 + selected.length;
      insertText(start, end, snippet, cursor);
      break;
    }
    case 'rule': insertRaw('\n---\n'); break;
    case 'rawHash': insertRaw('#'); break;
    case 'rawStar': insertRaw('*'); break;
    case 'rawDash': insertRaw('-'); break;
    case 'rawBacktick': insertRaw('`'); break;
    case 'rawBracketL': insertRaw('['); break;
    case 'rawBracketR': insertRaw(']'); break;
    case 'rawParenL': insertRaw('('); break;
    case 'rawParenR': insertRaw(')'); break;
  }
}
// タップでtextareaのフォーカスを失う前に選択範囲を保持します。
shortcutRow.addEventListener('pointerdown', () => updateSelection(), { passive: true });
shortcutRow.addEventListener('mousedown', event => {
  if (event.target.closest('button')) event.preventDefault();
});
shortcutRow.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (button) action(button.dataset.action);
});

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function renderInline(source) {
  const tokens = [];
  const token = html => {
    const key = `MDTOKENPLACEHOLDER${tokens.length}END`;
    tokens.push([key, html]);
    return key;
  };
  let result = escapeHtml(source);
  // コード中のMarkdown記法は解釈せず保護します。
  result = result.replace(/`([^`\n]+)`/g, (_, code) => token(`<code>${code}</code>`));
  result = result.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_, label, url) => token(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`));
  result = result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(/__(.+?)__/g, '<strong>$1</strong>');
  result = result.replace(/~~(.+?)~~/g, '<del>$1</del>');
  result = result.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  result = result.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
  for (const [key, html] of tokens) result = result.replace(key, html);
  return result;
}
// パイプ区切りのセルを取得。先頭・末尾のパイプは省略可能。
// エスケープされたパイプ（\|）はセル内の文字として扱う。
function splitTableRow(source) {
  const text = source.trim();
  const cells = [];
  let cell = '', hasPipe = false, startsWithPipe = false, endsWithPipe = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length && (text[i + 1] === '|' || text[i + 1] === '\\')) {
      const next = text[++i];
      cell += next === '|' ? '|' : '\\\\';
    } else if (ch === '|') {
      hasPipe = true;
      if (i === 0) startsWithPipe = true;
      if (i === text.length - 1) endsWithPipe = true;
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (!hasPipe) return null;
  cells.push(cell.trim());
  if (startsWithPipe) cells.shift();
  if (endsWithPipe) cells.pop();
  return cells.length ? cells : null;
}
function getTableHeader(headerLine, separatorLine) {
  if (separatorLine === undefined) return null;
  const headers = splitTableRow(headerLine);
  const separators = splitTableRow(separatorLine);
  if (!headers || !separators || headers.length !== separators.length ||
      !separators.every(cell => /^:?-+:?$/.test(cell))) return null;
  const alignments = separators.map(cell => {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    return cell.endsWith(':') ? 'right' : 'left';
  });
  return { headers, alignments };
}
function isTableBodyBlock(line) {
  return /^\s*(?:#{1,6}\s|>|\x60\x60\x60|[-*+]\s|\d+\.\s)/.test(line);
}
function renderTable(headers, alignments, rows) {
  const header = headers.map((cell, i) =>
    `<th scope="col" class="table-align-${alignments[i]}">${renderInline(cell)}</th>`).join('');
  const body = rows.map(row => '<tr>' + headers.map((_, i) =>
    `<td class="table-align-${alignments[i]}">${renderInline(row[i] ?? '')}</td>`).join('') + '</tr>').join('');
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="表（横にスクロール可能）"><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function renderMarkdown(source) {
  // デモ用軽量レンダラー：見出し、段落、強調、リスト、チェックリスト、引用、リンク、コード、パイプ区切りの表に対応。
  // 生HTMLはエスケープします。完全なCommonMark互換ではありません。
  if (!source.trim()) return '<p class="empty">プレビューする文章がありません。</p>';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let listType = null;
  let inCode = false;
  let codeLines = [];
  let inQuote = false;
  let paragraph = [];
  function flushParagraph() {
    if (paragraph.length) { out.push(`<p>${paragraph.map(renderInline).join('<br>')}</p>`); paragraph = []; }
  }
  function closeList() { if (listType) { out.push(`</${listType}>`); listType = null; } }
  function closeQuote() { if (inQuote) { out.push('</blockquote>'); inQuote = false; } }
  function openList(type) {
    if (listType !== type) { closeList(); out.push(`<${type}>`); listType = type; }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flushParagraph(); closeList(); closeQuote();
      if (inCode) { out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`); codeLines = []; inCode = false; }
      else inCode = true;
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }
    if (!line.trim()) { flushParagraph(); closeList(); closeQuote(); continue; }
    let match;
    if ((match = line.match(/^(#{1,6})\s+(.+)$/))) {
      flushParagraph(); closeList(); closeQuote();
      const level = match[1].length;
      out.push(`<h${level}>${renderInline(match[2])}</h${level}>`);
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushParagraph(); closeList(); closeQuote(); out.push('<hr>'); continue;
    }
    if ((match = line.match(/^>\s?(.*)$/))) {
      flushParagraph(); closeList();
      if (!inQuote) { out.push('<blockquote>'); inQuote = true; }
      out.push(`<p>${renderInline(match[1])}</p>`);
      continue;
    }
    closeQuote();
    if ((match = line.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/))) {
      flushParagraph(); openList('ul');
      const checked = match[1].toLowerCase() === 'x' ? ' checked' : '';
      out.push(`<li class="task"><input type="checkbox" disabled${checked}>${renderInline(match[2])}</li>`);
      continue;
    }
    if ((match = line.match(/^\s*[-*+]\s+(.+)$/))) {
      flushParagraph(); openList('ul'); out.push(`<li>${renderInline(match[1])}</li>`); continue;
    }
    if ((match = line.match(/^\s*\d+\.\s+(.+)$/))) {
      flushParagraph(); openList('ol'); out.push(`<li>${renderInline(match[1])}</li>`); continue;
    }
    closeList();
    const table = getTableHeader(line, lines[i + 1]);
    if (table) {
      flushParagraph(); closeQuote();
      const rows = [];
      i++; // 区切り行を消費する。
      while (i + 1 < lines.length && lines[i + 1].trim() && !isTableBodyBlock(lines[i + 1])) {
        const row = splitTableRow(lines[i + 1]);
        if (!row) break;
        // 列数が足りない場合は空欄、余分な列は表示しない。
        rows.push(row);
        i++;
      }
      out.push(renderTable(table.headers, table.alignments, rows));
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph(); closeList(); closeQuote();
  if (inCode) out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  return out.join('\n');
}
function togglePreview(force) {
  showingPreview = typeof force === 'boolean' ? force : !showingPreview;
  if (showingPreview) previewContent.innerHTML = renderMarkdown(editor.value);
  editorScreen.hidden = showingPreview;
  previewScreen.hidden = !showingPreview;
  document.getElementById('shortcuts').hidden = showingPreview;
  modeButton.setAttribute('aria-pressed', String(showingPreview));
  modeIcon.textContent = showingPreview ? '✎' : '◉';
  modeLabel.textContent = showingPreview ? '編集に戻る' : 'プレビュー';
  if (!showingPreview) { updateLineInfo(); queueLineLayout(); }
}
modeButton.addEventListener('click', () => togglePreview());

document.getElementById('newButton').addEventListener('click', () => {
  if (editor.value.trim() && !confirm('現在のメモを消去しますか？ 必要な場合は先に .md ファイルに保存してください。')) return;
  editor.value = '';
  savedSelection = { start: 0, end: 0 };
  saveDraft(); updateCounter(); togglePreview(false);
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(0, 0); editor.scrollTop = 0; updateSelection();
});
document.getElementById('importButton').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  if (editor.value.trim() && !confirm('現在のメモを読み込んだファイルの内容で置き換えますか？')) { fileInput.value = ''; return; }
  try {
    editor.value = await file.text();
    savedSelection = { start: 0, end: 0 };
    saveDraft(); updateCounter(); togglePreview(false);
    editor.setSelectionRange(0, 0); editor.scrollTop = 0; updateSelection();
  } catch (e) { alert('ファイルを読み込めませんでした。'); }
  finally { fileInput.value = ''; }
});
document.getElementById('exportButton').addEventListener('click', () => {
  const title = (editor.value.match(/^#\s+(.+)$/m)?.[1] || 'memo')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 50).trim() || 'memo';
  const blob = new Blob([editor.value], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${title}.md`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function adaptToKeyboard() {
  // iOS Safariの表示領域(visualViewport)に画面を合わせ、ツールバーをキーボードの直上に配置。
  const viewport = window.visualViewport;
  if (!viewport) return;
  const height = viewport.height;
  const top = viewport.offsetTop;
  app.style.height = `${height}px`;
  app.style.top = `${top}px`;
  const keyboardOpen = (window.innerHeight - height - top) > 125;
  document.body.classList.toggle('keyboard-open', keyboardOpen);
}
window.visualViewport?.addEventListener('resize', adaptToKeyboard);
window.visualViewport?.addEventListener('scroll', adaptToKeyboard);
window.addEventListener('resize', adaptToKeyboard);

try { editor.value = localStorage.getItem(STORAGE_KEY) || ''; }
catch (e) { saveStatus.textContent = '保存が利用できません'; }
updateSelection(); updateCounter(); adaptToKeyboard();
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
}
