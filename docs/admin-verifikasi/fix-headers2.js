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

  // drop italic accents inside page-head h1
  s = s.replace(/(<h1 class="display"[^>]*>)([\s\S]*?)(<\/h1>)/g,
    (m, a, text, c) => a + text.replace(/<\/?em>/g, '') + c);

  // drop trailing period on page title (sentence case, app-style)
  s = s.replace(/(<h1 class="display"[^>]*>)([\s\S]*?)(<\/h1>)/g, (m, a, text, c) => {
    if (!text.includes('th:text')) text = text.replace(/\.\s*$/, '');
    return a + text + c;
  });

  // fix indentation of children when <div> and first child share indent
  const lines = s.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*<div>\s*$/.test(lines[i])) continue;
    const inHeader = lines.slice(Math.max(0, i - 4), i).some(l => l.includes('<header class="page-head'));
    if (!inHeader) continue;
    const divIndent = lines[i].match(/^(\s*)/)[1];
    if (i + 1 >= lines.length) continue;
    const nextIndent = lines[i + 1].match(/^(\s*)/)[1];
    if (nextIndent !== divIndent) continue;
    let j = i + 1;
    while (j < lines.length && !/^\s*<\/div>\s*$/.test(lines[j])) {
      if (lines[j].trim()) lines[j] = '    ' + lines[j];
      j++;
    }
  }

  fs.writeFileSync(p, lines.join('\n'));
  console.log(rel, 'done');
}
