-- Merangkum ~80 kategori menjadi beberapa grup besar (IT, Desain, dst.) dan menambah
-- keahlian sehari-hari (memasak, menjahit, kerajinan tangan, dll.).
-- Tidak ada data yang dihapus atau dipindah: kategori tetap ada, hanya diberi nama grup.

ALTER TABLE skill_categories
    ADD COLUMN IF NOT EXISTS group_name  VARCHAR(60) NOT NULL DEFAULT 'Lainnya',
    ADD COLUMN IF NOT EXISTS group_order INT         NOT NULL DEFAULT 99;

-- 1. Kategori baru untuk keterampilan sehari-hari (dilewati bila sudah ada).
INSERT INTO skill_categories (name, description) VALUES
    ('Kuliner dan Tata Boga',            'Memasak, baking, dan olahan makanan'),
    ('Tata Busana dan Menjahit',         'Menjahit, vermak, dan merajut'),
    ('Kerajinan Tangan dan Seni Kriya',  'Kerajinan tangan, DIY, dan seni kriya'),
    ('Kecantikan dan Perawatan Diri',    'Makeup, perawatan kulit, dan penampilan'),
    ('Perawatan Rumah dan DIY',          'Perbaikan ringan, merapikan rumah, dan merawat tanaman atau hewan'),
    ('Keuangan Pribadi',                 'Mengatur uang saku, menabung, dan hemat')
ON CONFLICT (name) DO NOTHING;

-- 2. Pengelompokan kategori ke grup.
UPDATE skill_categories c
SET group_name = g.group_name, group_order = g.group_order
FROM (VALUES
    -- Teknologi & IT
    ('Teknologi & IT', 1, 'Pemrograman'),
    ('Teknologi & IT', 1, 'Data'),
    ('Teknologi & IT', 1, 'Teknologi Informasi dan Komputer'),
    ('Teknologi & IT', 1, 'Pemrograman dan Pengembangan Perangkat Lunak'),
    ('Teknologi & IT', 1, 'Database dan Data Management'),
    ('Teknologi & IT', 1, 'Jaringan Komputer dan Infrastruktur'),
    ('Teknologi & IT', 1, 'Cybersecurity dan Keamanan Informasi'),
    ('Teknologi & IT', 1, 'Artificial Intelligence dan Data Science'),
    ('Teknologi & IT', 1, 'Robotika dan Internet of Things'),
    ('Teknologi & IT', 1, 'Microsoft Office dan Aplikasi Perkantoran'),
    -- Desain & Multimedia
    ('Desain & Multimedia', 2, 'Desain'),
    ('Desain & Multimedia', 2, 'Desain Grafis dan Ilustrasi'),
    ('Desain & Multimedia', 2, 'UI/UX dan Desain Produk Digital'),
    ('Desain & Multimedia', 2, 'Fotografi dan Videografi'),
    ('Desain & Multimedia', 2, 'Editing Video dan Audio'),
    ('Desain & Multimedia', 2, 'Animasi dan 3D Modeling'),
    ('Desain & Multimedia', 2, 'Game dan E-Sports'),
    -- Bahasa & Komunikasi
    ('Bahasa & Komunikasi', 3, 'Bahasa'),
    ('Bahasa & Komunikasi', 3, 'Bahasa dan Penerjemahan'),
    ('Bahasa & Komunikasi', 3, 'Penulisan dan Literasi'),
    ('Bahasa & Komunikasi', 3, 'Komunikasi'),
    -- Bisnis & Manajemen
    ('Bisnis & Manajemen', 4, 'Bisnis dan Kewirausahaan'),
    ('Bisnis & Manajemen', 4, 'Pemasaran dan Digital Marketing'),
    ('Bisnis & Manajemen', 4, 'Akuntansi dan Keuangan'),
    ('Bisnis & Manajemen', 4, 'Manajemen Sumber Daya Manusia'),
    ('Bisnis & Manajemen', 4, 'Administrasi dan Kesekretariatan'),
    ('Bisnis & Manajemen', 4, 'Hukum dan Legalitas'),
    ('Bisnis & Manajemen', 4, 'Pariwisata dan Perhotelan'),
    ('Bisnis & Manajemen', 4, 'Transportasi dan Logistik'),
    -- Teknik & Industri
    ('Teknik & Industri', 5, 'Teknik Elektro dan Elektronika'),
    ('Teknik & Industri', 5, 'Teknik Mesin dan Otomotif'),
    ('Teknik & Industri', 5, 'Konstruksi dan Bangunan'),
    ('Teknik & Industri', 5, 'Pertambangan dan Energi'),
    -- Pertanian & Lingkungan
    ('Pertanian & Lingkungan', 6, 'Pertanian dan Agrikultur'),
    ('Pertanian & Lingkungan', 6, 'Perkebunan dan Hortikultura'),
    ('Pertanian & Lingkungan', 6, 'Peternakan dan Kesehatan Hewan'),
    ('Pertanian & Lingkungan', 6, 'Perikanan dan Akuakultur'),
    ('Pertanian & Lingkungan', 6, 'Kehutanan dan Konservasi'),
    ('Pertanian & Lingkungan', 6, 'Lingkungan dan Pengelolaan Limbah'),
    -- Keterampilan Hidup (sehari-hari)
    ('Keterampilan Hidup', 7, 'Kuliner dan Tata Boga'),
    ('Keterampilan Hidup', 7, 'Tata Busana dan Menjahit'),
    ('Keterampilan Hidup', 7, 'Kerajinan Tangan dan Seni Kriya'),
    ('Keterampilan Hidup', 7, 'Kecantikan dan Perawatan Diri'),
    ('Keterampilan Hidup', 7, 'Perawatan Rumah dan DIY'),
    ('Keterampilan Hidup', 7, 'Keuangan Pribadi'),
    -- Seni, Musik & Olahraga
    ('Seni, Musik & Olahraga', 8, 'Seni Rupa dan Lukis'),
    ('Seni, Musik & Olahraga', 8, 'Musik dan Instrumen'),
    ('Seni, Musik & Olahraga', 8, 'Olahraga dan Kebugaran'),
    -- Pendidikan, Sains & Kesehatan
    ('Pendidikan, Sains & Kesehatan', 9, 'Pendidikan dan Pengajaran'),
    ('Pendidikan, Sains & Kesehatan', 9, 'Penelitian dan Pengembangan'),
    ('Pendidikan, Sains & Kesehatan', 9, 'Kesehatan dan Pertolongan Pertama'),
    -- Soft Skill: Interpersonal
    ('Soft Skill: Interpersonal', 10, 'Kepemimpinan'),
    ('Soft Skill: Interpersonal', 10, 'Kerja Sama Tim'),
    ('Soft Skill: Interpersonal', 10, 'Negosiasi dan Persuasi'),
    ('Soft Skill: Interpersonal', 10, 'Manajemen Konflik'),
    ('Soft Skill: Interpersonal', 10, 'Empati dan Kepedulian Sosial'),
    ('Soft Skill: Interpersonal', 10, 'Kecerdasan Emosional'),
    ('Soft Skill: Interpersonal', 10, 'Networking dan Relasi Sosial'),
    ('Soft Skill: Interpersonal', 10, 'Kemampuan Berorganisasi'),
    ('Soft Skill: Interpersonal', 10, 'Orientasi Pelayanan'),
    ('Soft Skill: Interpersonal', 10, 'Etika dan Profesionalisme'),
    -- Soft Skill: Diri & Berpikir
    ('Soft Skill: Diri & Berpikir', 11, 'Pemecahan Masalah'),
    ('Soft Skill: Diri & Berpikir', 11, 'Berpikir Kritis'),
    ('Soft Skill: Diri & Berpikir', 11, 'Berpikir Analitis'),
    ('Soft Skill: Diri & Berpikir', 11, 'Pengambilan Keputusan'),
    ('Soft Skill: Diri & Berpikir', 11, 'Kreativitas dan Inovasi'),
    ('Soft Skill: Diri & Berpikir', 11, 'Manajemen Waktu'),
    ('Soft Skill: Diri & Berpikir', 11, 'Manajemen Diri'),
    ('Soft Skill: Diri & Berpikir', 11, 'Manajemen Stres'),
    ('Soft Skill: Diri & Berpikir', 11, 'Adaptabilitas'),
    ('Soft Skill: Diri & Berpikir', 11, 'Kepercayaan Diri'),
    ('Soft Skill: Diri & Berpikir', 11, 'Ketelitian dan Fokus'),
    ('Soft Skill: Diri & Berpikir', 11, 'Inisiatif dan Proaktivitas'),
    ('Soft Skill: Diri & Berpikir', 11, 'Tanggung Jawab dan Disiplin'),
    ('Soft Skill: Diri & Berpikir', 11, 'Kemampuan Belajar Mandiri')
) AS g(group_name, group_order, category_name)
WHERE lower(c.name) = lower(g.category_name);

-- 3. Keahlian sehari-hari. Nama yang sudah ada di katalog dilewati.
INSERT INTO skills (category_id, name, description)
SELECT c.id, v.name, v.description
FROM (VALUES
    -- Kuliner
    ('Kuliner dan Tata Boga', 'Memasak Masakan Rumahan',      'Menu harian: tumisan, sayur, lauk, dan sambal'),
    ('Kuliner dan Tata Boga', 'Masakan Nusantara',            'Resep tradisional dari berbagai daerah'),
    ('Kuliner dan Tata Boga', 'Baking dan Membuat Kue',       'Kue kering, bolu, brownies, dan cupcake'),
    ('Kuliner dan Tata Boga', 'Membuat Roti',                 'Adonan, fermentasi, dan memanggang roti'),
    ('Kuliner dan Tata Boga', 'Masak Hemat untuk Anak Kos',   'Menu murah dan praktis dengan alat seadanya'),
    ('Kuliner dan Tata Boga', 'Meal Prep dan Menu Sehat',     'Menyiapkan bekal dan menu seimbang untuk sepekan'),
    ('Kuliner dan Tata Boga', 'Barista dan Membuat Minuman',  'Kopi, teh, dan minuman kekinian'),
    ('Kuliner dan Tata Boga', 'Membuat Jajanan dan Camilan',  'Gorengan, kue basah, dan camilan untuk dijual'),
    -- Menjahit
    ('Tata Busana dan Menjahit', 'Menjahit Dasar',               'Jahit tangan, jahit tusuk, dan memasang kancing'),
    ('Tata Busana dan Menjahit', 'Menjahit dengan Mesin Jahit',  'Mengoperasikan dan merawat mesin jahit'),
    ('Tata Busana dan Menjahit', 'Membuat Pola Pakaian',         'Mengukur badan dan membuat pola'),
    ('Tata Busana dan Menjahit', 'Vermak dan Memperbaiki Pakaian','Mengecilkan, memendekkan, dan menambal pakaian'),
    ('Tata Busana dan Menjahit', 'Merajut dan Crochet',          'Membuat syal, topi, dan amigurumi'),
    ('Tata Busana dan Menjahit', 'Menyulam dan Bordir',          'Sulam tangan dan bordir dasar'),
    ('Tata Busana dan Menjahit', 'Mix and Match Outfit',         'Memadukan pakaian sesuai acara dan gaya'),
    -- Kerajinan tangan
    ('Kerajinan Tangan dan Seni Kriya', 'Kerajinan dari Barang Bekas', 'Daur ulang botol, kardus, dan kain perca'),
    ('Kerajinan Tangan dan Seni Kriya', 'Macrame dan Anyaman',         'Simpul macrame dan anyaman sederhana'),
    ('Kerajinan Tangan dan Seni Kriya', 'Membuat Aksesori Handmade',   'Gelang, kalung, dan anting dari manik'),
    ('Kerajinan Tangan dan Seni Kriya', 'Resin Art',                   'Membuat gantungan kunci dan hiasan dari resin'),
    ('Kerajinan Tangan dan Seni Kriya', 'Lilin dan Sabun Handmade',    'Membuat lilin aromaterapi dan sabun'),
    ('Kerajinan Tangan dan Seni Kriya', 'Origami dan Paper Craft',     'Melipat dan membuat kerajinan dari kertas'),
    ('Kerajinan Tangan dan Seni Kriya', 'Buket dan Hampers',           'Merangkai buket dan mengemas hampers'),
    ('Kerajinan Tangan dan Seni Kriya', 'Hand Lettering dan Kaligrafi','Menulis indah dengan pena dan kuas'),
    ('Kerajinan Tangan dan Seni Kriya', 'Scrapbook dan Bullet Journal','Mendekorasi jurnal dan album'),
    ('Kerajinan Tangan dan Seni Kriya', 'Keramik dan Tanah Liat',      'Membentuk dan mewarnai tembikar sederhana'),
    -- Kecantikan
    ('Kecantikan dan Perawatan Diri', 'Makeup Dasar',                 'Makeup harian dan untuk acara'),
    ('Kecantikan dan Perawatan Diri', 'Perawatan Kulit Wajah',        'Rutinitas skincare sesuai jenis kulit'),
    ('Kecantikan dan Perawatan Diri', 'Menata Rambut dan Hijab Style','Tutorial tata rambut dan gaya hijab'),
    -- Rumah & DIY
    ('Perawatan Rumah dan DIY', 'Perbaikan Rumah Tangga Dasar',  'Memperbaiki engsel, pipa bocor, dan perabot'),
    ('Perawatan Rumah dan DIY', 'Mengecat dan Dekorasi Ruangan', 'Mengecat dinding dan menata dekorasi kamar'),
    ('Perawatan Rumah dan DIY', 'Merapikan dan Menata Ruangan',  'Decluttering dan menata kamar atau kos'),
    ('Perawatan Rumah dan DIY', 'Mencuci dan Merawat Pakaian',   'Menghilangkan noda dan menyetrika dengan benar'),
    ('Perawatan Rumah dan DIY', 'Merawat Tanaman Hias',          'Menyiram, memupuk, dan memperbanyak tanaman'),
    ('Perawatan Rumah dan DIY', 'Merawat Hewan Peliharaan',      'Kebutuhan dasar kucing dan anjing'),
    -- Keuangan pribadi
    ('Keuangan Pribadi', 'Mengatur Keuangan Pribadi',         'Mencatat pemasukan dan pengeluaran bulanan'),
    ('Keuangan Pribadi', 'Budgeting Anak Kos',                'Mengatur uang saku agar cukup sampai akhir bulan'),
    ('Keuangan Pribadi', 'Dasar Investasi untuk Pemula',      'Menabung, reksa dana, dan memahami risiko')
) AS v(category_name, name, description)
JOIN skill_categories c ON lower(c.name) = lower(v.category_name)
WHERE NOT EXISTS (SELECT 1 FROM skills s WHERE lower(s.name) = lower(v.name));
