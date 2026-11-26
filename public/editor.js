import { hl } from './md.js';
// A light editor: a transparent textarea over highlighted code. Undo (Ctrl+Z) works natively.
export function editor(value, { onChange, onSubmit, label = 'Solution code' } = {}) {
  const el = document.createElement('div');
  el.className = 'ed';
  el.innerHTML = '<div class="ln" aria-hidden="true"></div><div class="layer"><pre aria-hidden="true"><code></code></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea></div>';
  const ta = el.querySelector('textarea'), code = el.querySelector('code'), ln = el.querySelector('.ln');
  ta.setAttribute('aria-label', label);
  const draw = () => { code.innerHTML = hl(ta.value) + '\n'; ln.textContent = Array.from({ length: ta.value.split('\n').length }, (_, i) => i + 1).join('\n'); };
  const ins = t => document.execCommand('insertText', false, t);
  ta.addEventListener('input', () => { draw(); onChange?.(ta.value); });
  ta.addEventListener('keydown', e => {
    const { selectionStart: a, selectionEnd: b, value: v } = ta, ls = v.lastIndexOf('\n', a - 1) + 1;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit?.(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      if (a === b && !e.shiftKey) return ins('    ');
      const end = b > a && v[b - 1] === '\n' ? b - 1 : b, block = v.slice(ls, end);
      const next = block.split('\n').map(l => e.shiftKey ? l.replace(/^( {1,4}|\t)/, '') : l ? '    ' + l : l).join('\n');
      ta.setSelectionRange(ls, end); ins(next); ta.setSelectionRange(a === b ? Math.max(ls, a - (block.length - next.length)) : ls, a === b ? Math.max(ls, a - (block.length - next.length)) : ls + next.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const ind = v.slice(ls, a).match(/^[ \t]*/)[0], open = v[a - 1] === '{';
      ins('\n' + ind + (open ? '    ' : ''));
      if (open && v[b] === '}') { const p = ta.selectionStart; ins('\n' + ind); ta.setSelectionRange(p, p); }
    } else if ('({["'.includes(e.key) && a === b && /^[\s)}\];,]?$/.test(v[a] ?? '') && !(e.key === '"' && /[\w"\\]/.test(v[a - 1] ?? ''))) {
      e.preventDefault(); ins(e.key + { '(': ')', '{': '}', '[': ']', '"': '"' }[e.key]); ta.setSelectionRange(a + 1, a + 1);
    } else if (')}]"'.includes(e.key) && a === b && v[a] === e.key) { e.preventDefault(); ta.setSelectionRange(a + 1, a + 1); }
    else if (e.key === '}' && a === b && /^ +$/.test(v.slice(ls, a))) { e.preventDefault(); ta.setSelectionRange(Math.max(ls, a - 4), a); ins('}'); }
    else if (e.key === 'Backspace' && a === b && a && { '(': ')', '{': '}', '[': ']', '"': '"' }[v[a - 1]] === v[a] && v[a]) { e.preventDefault(); ta.setSelectionRange(a - 1, a + 1); ins(''); document.execCommand('delete'); }
  });
  el.get = () => ta.value;
  el.set = v => { ta.value = v; draw(); };
  el.focusEnd = () => ta.focus();
  el.set(value);
  return el;
}
