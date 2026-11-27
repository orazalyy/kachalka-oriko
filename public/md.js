export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KW = new Set('alignas alignof auto break case catch class concept const consteval constexpr constinit const_cast continue decltype default delete do dynamic_cast else enum explicit export extern final for friend goto if inline mutable namespace new noexcept nullptr operator override private protected public register reinterpret_cast requires restrict return sizeof static static_assert static_cast struct switch template this thread_local throw try typedef typeid typename union using virtual volatile while _Alignas _Alignof true false NULL'.split(' '));
const TY = new Set('void bool char short int long float double signed unsigned size_t ptrdiff_t uintptr_t intptr_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t max_align_t FILE std string vector'.split(' '));
const RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(^[ \t]*#[^\n]*)|(\b(?:0x[\da-fA-F]+|\d[\d.]*)[uUlLfF]*\b)|([A-Za-z_]\w*)(?=(\s*\()?)/gm;
export function hl(src, spoil = false) {
  let out = '', last = 0;
  for (const m of src.matchAll(RE)) {
    out += esc(src.slice(last, m.index)); last = m.index + m[0].length;
    const t = m[0], w = c => `<span class="t-${c}">${esc(t)}</span>`;
    if (m[1]) out += spoil && t.startsWith('//>') ? `<span class="t-co">// → </span><span class="exp" title="Show the answer">${esc(t.slice(3).trim()) || ' '}</span>` : w('co');
    else if (m[2]) out += w('st'); else if (m[3]) out += w('pp'); else if (m[4]) out += w('nu');
    else out += KW.has(t) ? w('kw') : TY.has(t) ? w('ty') : m[6] !== undefined ? w('fn') : esc(t);
  }
  return out + esc(src.slice(last));
}
export function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0001${codes.push(c) - 1}\u0001`);
  s = esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}
const LANG = { c: 'C', cpp: 'C++' }, TAG = { ub: 'Undefined behavior', note: 'Remember', c: 'Specific to C', cpp: 'Specific to C++' };
export const slug = s => 's-' + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');
export function md(src, { runnable = false } = {}) {
  const L = src.replace(/\r/g, '').split('\n'); let h = '', i = 0;
  const isBlock = l => /^(#{1,4} |```|> |\||- |\d+\. |---$)/.test(l);
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^```(.*)$/))) {
      const b = []; i++; while (i < L.length && !L[i].startsWith('```')) b.push(L[i++]); i++;
      const [lang, kind, ub] = m[1].trim().split(' '); const code = b.join('\n');
      if (lang === 'mem') h += `<div class="mem"><table>${b.map(r => `<tr>${r.split('|').map(c => `<td>${esc(c.trim()).replace(/-&gt;/g, '→')}</td>`).join('')}</tr>`).join('')}</table></div>`;
      else if (LANG[lang]) {
        const run = runnable && kind === 'run', label = kind === 'bad' ? `${LANG[lang]}, does not compile` : ub ? `${LANG[lang]}, contains a bug` : LANG[lang];
        h += `<div class="snip" data-lang="${lang}"${runnable && kind ? ` data-code="${esc(code)}"` : ''}><div class="snip-bar"><span>${label}</span>${runnable && kind ? '<button class="quiet" data-act="edit" type="button">Edit</button><button class="second" data-act="run" type="button">Run</button>' : ''}</div><pre><code>${hl(code, run)}</code></pre></div>`;
      } else h += `<div class="snip"><pre><code>${esc(code)}</code></pre></div>`;
    } else if ((m = l.match(/^(#{1,4}) (.+)$/))) { const n = Math.min(m[1].length, 3); h += `<h${n} id="${slug(m[2])}">${inline(m[2])}</h${n}>`; i++; }
    else if (l.startsWith('> ')) {
      const b = []; while (i < L.length && L[i].startsWith('>')) b.push(L[i++].replace(/^> ?/, ''));
      const t = b.join(' '), k = t.match(/^\[(ub|note|c|cpp)\] /);
      h += k ? `<div class="call ${k[1]}"><b class="tag">${TAG[k[1]]}</b>${inline(t.slice(k[0].length))}</div>` : `<div class="call">${inline(t)}</div>`;
    } else if (l.startsWith('|')) {
      const b = []; while (i < L.length && L[i].startsWith('|')) b.push(L[i++]);
      const cells = r => { const o = []; let cur = '', inC = false; for (const ch of r.trim().replace(/^\||\|$/g, '').replaceAll('\\|', '\u0002')) { if (ch === '`') inC = !inC; if (ch === '|' && !inC) { o.push(cur); cur = ''; } else cur += ch === '\u0002' ? '|' : ch; } o.push(cur); return o.map(c => inline(c.trim())); };
      h += `<div class="tbl"><table><thead><tr>${cells(b[0]).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${b.slice(2).map(r => `<tr>${cells(r).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    } else if ((m = l.match(/^(- |\d+\. )/))) {
      const tag = m[1] === '- ' ? 'ul' : 'ol', re = tag === 'ul' ? /^- / : /^\d+\. /, items = [];
      while (i < L.length && (re.test(L[i]) || (/^ {2,}\S/.test(L[i]) && items.length))) { if (re.test(L[i])) items.push(L[i].replace(re, '')); else items[items.length - 1] += ' ' + L[i].trim(); i++; }
      h += `<${tag}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${tag}>`;
    } else if (l === '---') { h += '<hr>'; i++; }
    else { const b = [l]; i++; while (i < L.length && L[i].trim() && !isBlock(L[i])) b.push(L[i++]); h += `<p>${inline(b.join(' '))}</p>`; }
  }
  return h;
}
