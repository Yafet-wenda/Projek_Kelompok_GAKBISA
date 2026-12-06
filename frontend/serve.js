// 1. Impor modul bawaan Node.js untuk server HTTP, sistem berkas, dan manipulasi path
const http = require('http');
const fs = require('fs');
const path = require('path');

// 2. Konfigurasi port server (default 5500) dan direktori root frontend
const PORT = Number(process.env.GAKBISA_FRONTEND_PORT || 5500);
const DIR = __dirname;

// 3. Pemetaan ekstensi berkas ke header Content-Type (MIME type) agar browser merender aset dengan benar
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// 4. Inisialisasi HTTP server untuk melayani berkas statis berdasarkan URL permintaan
const server = http.createServer((req, res) => {
  // Ambil path tanpa query string dan decode karakter URL, lalu arahkan "/" ke "/index.html"
  let reqPath = decodeURIComponent(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.join(DIR, reqPath);

  // 5. Proteksi path traversal: tolak permintaan jika path keluar dari direktori frontend
  if (!filePath.startsWith(DIR)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  // 6. Cek apakah berkas ada dan valid, lalu kirim isinya sebagai stream ke browser
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.statusCode = 404;
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  });
});

// 7. Jalankan server pada semua interface jaringan (0.0.0.0) di port yang dikonfigurasi
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Frontend running at http://localhost:${PORT}`);
});
