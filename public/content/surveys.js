/* Research survey and consent content (PRD Addendum B §B4–B5). Edit text here without touching code.
 *
 * STATUS: DRAFT. Before any research session:
 *   1. Replace every item marked draft:true with the exact validated item from the source named in `source`,
 *      and its validated Bahasa Indonesia version (or a back-translated one, §B5).
 *   2. Replace the consent text with the wording approved by the ethics committee.
 *   3. Set status to 'final' and give `version` a new value. Every answer is stored with this version.
 * Item ids are stable across languages and versions: never reuse an id for a different question.
 * The concept-quiz answer key is in server/survey-keys.js, not here, so players cannot read it from the page.
 */
(function (root) {
  const L7 = 'likert7';
  const S = {
    version: 'draft-2026-12-12',
    status: 'draft',
    expectRoundsDefault: [1, 4, 7],

    consent: {
      version: 'draft-2026-12-12',
      title: { en: 'Research participation', id: 'Partisipasi dalam penelitian' },
      body: {
        en: [
          'This session is also part of a doctoral study at SBM ITB on how people decide when they adopt and scale new technologies and businesses. The researcher is Mohammad Arief Dharmawan, supervised by Prof. Wawan Dhewanto and Dr. Eko Agus Prasetio.',
          'If you agree, the study uses: short surveys before and after the game, two questions at the start of some years, your team’s decisions and results, how you use the game screens (for example which tabs you open and when), and your team’s reflections.',
          'Your name and email are kept apart from the research data and are never part of it. Your instructor will not see whether you agreed. Your answer has no effect on your grade or on the game.',
          'Team decisions are used for research only if every member of your team agrees.',
          'You can change your answer at any time from the menu. If you withdraw, your research data is deleted.',
          'The data is stored on the game’s servers in Singapore and used only for research. Results are published only in a form that does not identify anyone.',
        ],
        id: [
          'Sesi ini juga merupakan bagian dari penelitian doktoral di SBM ITB tentang cara orang mengambil keputusan ketika mengadopsi dan menskalakan teknologi dan usaha baru. Peneliti: Mohammad Arief Dharmawan, dibimbing oleh Prof. Wawan Dhewanto dan Dr. Eko Agus Prasetio.',
          'Jika Anda setuju, penelitian ini menggunakan: survei singkat sebelum dan sesudah permainan, dua pertanyaan di awal beberapa tahun permainan, keputusan dan hasil tim Anda, cara Anda menggunakan layar permainan (misalnya tab mana yang Anda buka dan kapan), serta refleksi tim Anda.',
          'Nama dan email Anda disimpan terpisah dari data penelitian dan tidak pernah menjadi bagian darinya. Instruktur Anda tidak dapat melihat apakah Anda setuju. Jawaban Anda tidak memengaruhi nilai maupun permainan Anda.',
          'Keputusan tim hanya digunakan untuk penelitian jika semua anggota tim Anda setuju.',
          'Anda dapat mengubah jawaban kapan saja melalui menu. Jika Anda mengundurkan diri, data penelitian Anda dihapus.',
          'Data disimpan di server permainan di Singapura dan hanya digunakan untuk penelitian. Hasil hanya dipublikasikan dalam bentuk yang tidak mengidentifikasi siapa pun.',
        ],
      },
    },

    instruments: [
      {
        id: 'profile', phase: 'pre',
        title: { en: 'About you', id: 'Tentang Anda' },
        items: [
          { id: 'profile_group', type: 'choice', text: { en: 'Which describes you best?', id: 'Mana yang paling menggambarkan Anda?' },
            options: { en: ['MBA or master’s student', 'Working professional', 'Business owner (UMKM)', 'Other'], id: ['Mahasiswa MBA atau magister', 'Profesional yang bekerja', 'Pemilik usaha (UMKM)', 'Lainnya'] } },
          { id: 'profile_sector', type: 'choice', text: { en: 'Which sector do you work in (or plan to)?', id: 'Di sektor apa Anda bekerja (atau berencana bekerja)?' },
            options: { en: ['Oil, gas and energy', 'Technology and digital', 'Manufacturing', 'Financial services', 'Food, retail and consumer', 'Education and government', 'Other'],
              id: ['Minyak, gas, dan energi', 'Teknologi dan digital', 'Manufaktur', 'Jasa keuangan', 'Makanan, ritel, dan konsumen', 'Pendidikan dan pemerintahan', 'Lainnya'] } },
          { id: 'profile_role', type: 'choice', text: { en: 'Your current role', id: 'Peran Anda saat ini' },
            options: { en: ['Student with no full-time work experience', 'Staff or individual contributor', 'Manager', 'Director or above', 'Business owner', 'Other'],
              id: ['Mahasiswa tanpa pengalaman kerja penuh waktu', 'Staf atau kontributor individu', 'Manajer', 'Direktur atau lebih tinggi', 'Pemilik usaha', 'Lainnya'] } },
          { id: 'profile_experience', type: 'number', min: 0, max: 60, text: { en: 'Years of work experience', id: 'Lama pengalaman kerja (tahun)' } },
          { id: 'profile_education', type: 'choice', text: { en: 'Highest education completed', id: 'Pendidikan tertinggi yang telah diselesaikan' },
            options: { en: ['High school', 'Diploma', 'Bachelor’s', 'Master’s', 'Doctorate'], id: ['SMA/SMK', 'Diploma', 'Sarjana (S1)', 'Magister (S2)', 'Doktor (S3)'] } },
          { id: 'profile_prior', type: 'choice', text: { en: 'Have you been involved in launching or scaling a technology, product or business?', id: 'Pernahkah Anda terlibat dalam meluncurkan atau menskalakan teknologi, produk, atau usaha?' },
            options: { en: ['No', 'Yes, as a team member', 'Yes, I led it'], id: ['Tidak', 'Ya, sebagai anggota tim', 'Ya, saya memimpinnya'] } },
        ],
      },
      {
        id: 'pie', phase: 'pre', type: L7, draft: true, source: 'Agarwal and Prasad (1998), Personal Innovativeness in IT',
        title: { en: 'New technology', id: 'Teknologi baru' },
        items: [
          { id: 'pie_1', text: { en: 'When I hear about a new technology, I look for ways to try it.', id: 'Ketika mendengar tentang teknologi baru, saya mencari cara untuk mencobanya.' } },
          { id: 'pie_2', text: { en: 'Among the people I know, I am usually one of the first to try a new technology.', id: 'Di antara orang yang saya kenal, saya biasanya termasuk yang pertama mencoba teknologi baru.' } },
          { id: 'pie_3', reverse: true, text: { en: 'In general, I hesitate to try new technologies.', id: 'Secara umum, saya ragu untuk mencoba teknologi baru.' } },
          { id: 'pie_4', text: { en: 'I like to experiment with new technologies.', id: 'Saya suka bereksperimen dengan teknologi baru.' } },
        ],
      },
      {
        id: 'ese', phase: 'pre', type: L7, draft: true, source: 'Zhao, Seibert and Hills (2005), entrepreneurial self-efficacy',
        title: { en: 'Your confidence', id: 'Keyakinan Anda' },
        items: [
          { id: 'ese_1', text: { en: 'I am confident I can spot new business opportunities.', id: 'Saya yakin dapat menemukan peluang usaha baru.' } },
          { id: 'ese_2', text: { en: 'I am confident I can create a new product or service.', id: 'Saya yakin dapat menciptakan produk atau layanan baru.' } },
          { id: 'ese_3', text: { en: 'I am confident I can think creatively about how to solve problems.', id: 'Saya yakin dapat berpikir kreatif untuk memecahkan masalah.' } },
          { id: 'ese_4', text: { en: 'I am confident I can turn an idea into a business.', id: 'Saya yakin dapat mengubah sebuah ide menjadi usaha.' } },
        ],
      },
      {
        id: 'ieo', phase: 'pre', type: L7, draft: true, source: 'Bolton and Lane (2012), individual entrepreneurial orientation; match the published item count',
        title: { en: 'How you approach things', id: 'Cara Anda menghadapi sesuatu' },
        items: [
          { id: 'ieo_risk_1', text: { en: 'I am willing to act boldly when the outcome is uncertain.', id: 'Saya bersedia bertindak berani ketika hasilnya belum pasti.' } },
          { id: 'ieo_risk_2', text: { en: 'I would commit a lot of time or money to something with a high possible return, even if it might fail.', id: 'Saya mau mencurahkan banyak waktu atau uang untuk sesuatu yang berpotensi memberi hasil tinggi, meskipun bisa gagal.' } },
          { id: 'ieo_risk_3', text: { en: 'I prefer to try new things even when I might fail.', id: 'Saya lebih suka mencoba hal baru meskipun mungkin gagal.' } },
          { id: 'ieo_inn_1', text: { en: 'I often look for new ways of doing things.', id: 'Saya sering mencari cara baru dalam melakukan sesuatu.' } },
          { id: 'ieo_inn_2', text: { en: 'In my studies or work, I prefer approaches that are new to me over ones I already know.', id: 'Dalam studi atau pekerjaan, saya lebih menyukai pendekatan yang baru bagi saya daripada yang sudah saya kuasai.' } },
          { id: 'ieo_inn_3', text: { en: 'I enjoy trying out ideas that are not yet proven.', id: 'Saya senang mencoba gagasan yang belum terbukti.' } },
          { id: 'ieo_pro_1', text: { en: 'I usually act ahead of future problems, needs or changes.', id: 'Saya biasanya bertindak lebih dulu sebelum masalah, kebutuhan, atau perubahan datang.' } },
          { id: 'ieo_pro_2', text: { en: 'I tend to plan projects well in advance.', id: 'Saya cenderung merencanakan proyek jauh-jauh hari.' } },
          { id: 'ieo_pro_3', text: { en: 'I prefer to start projects myself rather than wait for someone else to.', id: 'Saya lebih suka memulai proyek sendiri daripada menunggu orang lain memulainya.' } },
        ],
      },
      {
        id: 'eff', phase: 'pre', type: L7, draft: true, source: 'Chandler, DeTienne, McKelvie and Mumford (2011), effectuation and causation, reworded as general decision style',
        title: { en: 'How you decide', id: 'Cara Anda memutuskan' },
        intro: { en: 'Think about how you usually start something new: a project, a product or a business.', id: 'Pikirkan cara Anda biasanya memulai sesuatu yang baru: proyek, produk, atau usaha.' },
        items: [
          { id: 'eff_caus_1', text: { en: 'I first analyse the long-term opportunities and choose the one that looks best.', id: 'Saya terlebih dahulu menganalisis peluang jangka panjang dan memilih yang tampak paling baik.' } },
          { id: 'eff_caus_2', text: { en: 'I write a plan and then work to carry it out.', id: 'Saya menyusun rencana lalu berupaya menjalankannya.' } },
          { id: 'eff_caus_3', text: { en: 'I research and choose target markets before I act.', id: 'Saya meneliti dan memilih pasar sasaran sebelum bertindak.' } },
          { id: 'eff_exp_1', text: { en: 'I try several approaches before I settle on one.', id: 'Saya mencoba beberapa pendekatan sebelum memilih satu.' } },
          { id: 'eff_exp_2', text: { en: 'What I end up doing is often quite different from what I first imagined.', id: 'Apa yang akhirnya saya lakukan sering cukup berbeda dari yang saya bayangkan semula.' } },
          { id: 'eff_al_1', text: { en: 'I commit only as much as I can afford to lose.', id: 'Saya hanya mempertaruhkan sebanyak yang sanggup saya tanggung jika hilang.' } },
          { id: 'eff_al_2', text: { en: 'I avoid committing more resources than I could lose without serious harm.', id: 'Saya menghindari mempertaruhkan sumber daya melebihi yang bisa hilang tanpa kerugian serius.' } },
          { id: 'eff_al_3', text: { en: 'I am careful not to risk more money or time than I can afford.', id: 'Saya berhati-hati agar tidak mempertaruhkan uang atau waktu melebihi kemampuan saya.' } },
          { id: 'eff_flex_1', text: { en: 'I adapt what I am doing to the resources I have.', id: 'Saya menyesuaikan apa yang saya kerjakan dengan sumber daya yang saya miliki.' } },
          { id: 'eff_flex_2', text: { en: 'I treat unexpected events as opportunities.', id: 'Saya memandang kejadian tak terduga sebagai peluang.' } },
          { id: 'eff_pc_1', text: { en: 'I work with partners and customers early to reduce uncertainty.', id: 'Saya bekerja sama dengan mitra dan pelanggan sejak awal untuk mengurangi ketidakpastian.' } },
          { id: 'eff_pc_2', text: { en: 'I use agreements with partners or customers to share the risk.', id: 'Saya menggunakan kesepakatan dengan mitra atau pelanggan untuk berbagi risiko.' } },
        ],
      },
      {
        id: 'quiz', phase: 'both', type: 'choice', source: 'Chasm & Curve concept quiz (Instructor Guide, 8 core items)',
        title: { en: 'Eight quick questions', id: 'Delapan pertanyaan singkat' },
        intro: { en: 'Answer from what you know now, without looking anything up. This is not graded.', id: 'Jawab berdasarkan apa yang Anda ketahui sekarang, tanpa mencari informasi. Ini tidak dinilai.' },
        items: [
          { id: 'quiz_1', text: { en: 'In Rogers’ model, what share of adopters is the early majority?', id: 'Dalam model Rogers, berapa porsi pengadopsi yang termasuk mayoritas awal?' },
            options: { en: ['13.5%', '16%', '34%', '50%'], id: ['13,5%', '16%', '34%', '50%'] } },
          { id: 'quiz_2', text: { en: 'A free trial program mainly improves which perceived attribute?', id: 'Program uji coba gratis terutama meningkatkan atribut yang dipersepsikan mana?' },
            options: { en: ['Compatibility', 'Trialability', 'Observability', 'Relative advantage'], id: ['Kompatibilitas', 'Kemudahan dicoba (trialability)', 'Keterlihatan (observability)', 'Keunggulan relatif'] } },
          { id: 'quiz_3', text: { en: 'In the Bass model, the coefficient q captures adoption driven by:', id: 'Dalam model Bass, koefisien q menangkap adopsi yang didorong oleh:' },
            options: { en: ['Advertising', 'Price cuts', 'Imitation of existing adopters', 'Product quality'], id: ['Iklan', 'Penurunan harga', 'Peniruan terhadap pengadopsi yang sudah ada', 'Kualitas produk'] } },
          { id: 'quiz_4', text: { en: 'Why does raising q have little effect in the first round of a launch?', id: 'Mengapa menaikkan q hanya berpengaruh kecil pada putaran pertama peluncuran?' },
            options: { en: ['q is capped', 'Almost nobody has adopted yet, so there is little to imitate', 'q only affects laggards', 'q falls over time'],
              id: ['q dibatasi', 'Hampir belum ada yang mengadopsi, jadi hanya sedikit yang bisa ditiru', 'q hanya memengaruhi kelompok tertinggal', 'q menurun seiring waktu'] } },
          { id: 'quiz_5', text: { en: 'Moore’s chasm lies between:', id: 'Jurang (chasm) Moore terletak di antara:' },
            options: { en: ['Innovators and early adopters', 'Early adopters and the early majority', 'The early and late majority', 'The late majority and laggards'],
              id: ['Inovator dan pengadopsi awal', 'Pengadopsi awal dan mayoritas awal', 'Mayoritas awal dan mayoritas akhir', 'Mayoritas akhir dan kelompok tertinggal'] } },
          { id: 'quiz_6', text: { en: 'Moore’s main prescription for crossing the chasm is to:', id: 'Resep utama Moore untuk menyeberangi jurang (chasm) adalah:' },
            options: { en: ['Cut price below rivals', 'Advertise to every segment at once', 'Dominate one niche with a whole product', 'Add features for visionaries'],
              id: ['Menurunkan harga di bawah pesaing', 'Beriklan ke semua segmen sekaligus', 'Menguasai satu ceruk dengan produk utuh (whole product)', 'Menambah fitur untuk para visioner'] } },
          { id: 'quiz_7', text: { en: 'On an 85% learning curve, unit cost after three doublings of cumulative output is about:', id: 'Pada kurva pembelajaran 85%, biaya per unit setelah tiga kali penggandaan output kumulatif kira-kira:' },
            options: { en: ['85% of the starting cost', '72% of the starting cost', '61% of the starting cost', '45% of the starting cost'],
              id: ['85% dari biaya awal', '72% dari biaya awal', '61% dari biaya awal', '45% dari biaya awal'] } },
          { id: 'quiz_8', text: { en: 'Which partner type is most likely to lower a firm’s pricing power?', id: 'Jenis mitra mana yang paling mungkin menurunkan daya tawar harga perusahaan?' },
            options: { en: ['Universities', 'A user community', 'An open-source developer community', 'Technology partners'],
              id: ['Universitas', 'Komunitas pengguna', 'Komunitas pengembang sumber terbuka (open source)', 'Mitra teknologi'] } },
        ],
      },
      {
        id: 'expect', phase: 'round',
        title: { en: 'Before you decide this year', id: 'Sebelum Anda memutuskan tahun ini' },
        intro: { en: 'Two quick questions for the study. There is no right answer.', id: 'Dua pertanyaan singkat untuk penelitian. Tidak ada jawaban benar atau salah.' },
        items: [
          { id: 'expect_sites', type: 'number', min: 0, max: 2000000, text: { en: 'How many active sites do you expect your team to have at the end of this year?', id: 'Berapa banyak lokasi aktif yang Anda perkirakan dimiliki tim Anda pada akhir tahun ini?' } },
          { id: 'expect_risk', type: 'choice', text: { en: 'What is your team’s biggest risk right now?', id: 'Apa risiko terbesar tim Anda saat ini?' },
            options: { en: ['Not enough customers want it yet', 'Competitors', 'Running out of cash', 'Not enough capacity to deliver', 'Product failures', 'Something else'],
              id: ['Belum cukup pelanggan yang menginginkannya', 'Pesaing', 'Kehabisan kas', 'Kapasitas tidak cukup untuk memenuhi permintaan', 'Kegagalan produk', 'Hal lain'] } },
        ],
      },
      {
        id: 'reaction', phase: 'post', type: L7, source: 'Study-specific items (pilot and check reliability before use)',
        title: { en: 'Your view of the game', id: 'Pandangan Anda tentang permainan' },
        items: [
          { id: 'react_learn_1', text: { en: 'The game helped me understand why many new technologies stall before they reach the mainstream.', id: 'Permainan ini membantu saya memahami mengapa banyak teknologi baru macet sebelum mencapai pasar arus utama.' } },
          { id: 'react_learn_2', text: { en: 'The game helped me understand the trade-off between growing adoption and scaling the company.', id: 'Permainan ini membantu saya memahami pertukaran antara menumbuhkan adopsi dan menskalakan perusahaan.' } },
          { id: 'react_real_1', text: { en: 'The decisions in the game felt realistic.', id: 'Keputusan dalam permainan ini terasa realistis.' } },
          { id: 'react_real_2', text: { en: 'I could understand why my decisions led to the results I got.', id: 'Saya dapat memahami mengapa keputusan saya menghasilkan hasil yang saya peroleh.' } },
          { id: 'react_apply_1', text: { en: 'I intend to use what I learned in my work or business.', id: 'Saya berniat menggunakan apa yang saya pelajari dalam pekerjaan atau usaha saya.' } },
          { id: 'react_effort_1', text: { en: 'I tried hard to do well in the game.', id: 'Saya berusaha keras untuk berhasil dalam permainan ini.' } },
        ],
      },
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.SURVEYS = S;
})(typeof window !== 'undefined' ? window : globalThis);
