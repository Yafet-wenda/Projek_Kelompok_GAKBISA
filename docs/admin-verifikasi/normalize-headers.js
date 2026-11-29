const fs = require('fs');
const path = require('path');

const ROOT = 'E:/Projek GAKBISA/backend/src/main/resources/templates';
const files = [
  'admin/categories.html', 'admin/dashboard.html', 'admin/reports.html', 'admin/users.html',
  'barter/detail.html', 'barter/list.html', 'barter/request.html',
  'catalog.html', 'notification/list.html',
  'portfolio/edit.html', 'portfolio/gallery.html', 'portfolio/upload.html',
  'profile/edit.html', 'profile/skills.html',
  'session/detail.html', 'session/list.html',
];

for (const rel of files) {
  const p = path.join(ROOT, rel);
  let s = fs.readFileSync(p, 'utf8');
  const before = s;

  // 1. eyebrow: drop the decorative dot
  s = s.replace(/(<span class="eyebrow">[^<]+) <span>&#9679;<\/span><\/span>/g, '$1</span>');

  // 2+3. per header block
  s = s.replace(/([ \t]*)(<header class="page-head(?:--split)?"[^>]*>)([\s\S]*?)(<\/header>)/g,
    (m, outerIndent, openTag, inner, closeTag) => {
      // drop italic em inside the h1
      inner = inner.replace(/(<h1 class="display"[^>]*>)([\s\S]*?)(<\/h1>)/g,
        (mm, a, text, c) => a + text.replace(/<\/?em>/g, '') + c);

      const trimmed = inner.replace(/^\r?\n/, '');
      if (/^[ \t]*<span class="eyebrow">/.test(trimmed)) {
        const childIndent = (trimmed.match(/^([ \t]*)/) || ['', ''])[1];
        return outerIndent + openTag + '\n' + childIndent + '<div>' + inner.replace(/[ \t]+$/, '') + childIndent + '</div>\n' + outerIndent + closeTag;
      }
      return outerIndent + openTag + inner + closeTag;
    });

  fs.writeFileSync(p, s);
  console.log(rel, before === s ? 'unchanged' : 'updated');
}
