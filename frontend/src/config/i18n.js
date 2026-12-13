import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  id: {
    translation: {
      phase_initialize: "Phase 01 — Initialize",
      craving_title: "Lagi mau makan apa?",
      craving_subtitle: "Jelaskan makanan ideal Anda secara alami",
      sustenance_vector: "Sustenance Vector",
      sustenance_desc: "Semakin detail keinginan Anda, semakin pintar pencocokan AI",
      craving_placeholder: "Lagi mau makan apa? Ketik sedetail mungkin...\nContoh: 'bakso murah porsi banyak buat anak kos yang lagi kelaparan setelah coding'",
      search_radius: "Radius Pencarian",
      radius_desc: "Jarak maksimal",
      max_distance: "Maks {{distance}}km",
      budget_target: "Target Anggaran",
      budget_desc: "Tingkat harga target",
      budget_murah: "Murah",
      budget_sedang: "Sedang",
      budget_mewah: "Mewah",
      all_prices: "Semua Harga",
      selected_prices: "{{count}} Terpilih",
      reset: "Reset",
      locating: "Mencari lokasi Anda...",
      dine_solo: "Makan Sendiri",
      vibe_room: "Buka Vibe Room Bersama Teman",
      have_room_code: "Punya kode room? Gabung di sini",
      hide: "Sembunyikan",
      enter_room_code: "Masukkan kode room (6 karakter)",
      enter_room_code_error: "Masukkan kode room",
      join: "Gabung",
      unlock_message: "Jelaskan keinginan makan Anda untuk membuka opsi di atas",
      loading_title: "Mencari hidangan terbaik...",
      loading_desc: "Sedang menganalisis craving-mu dan menyortir restoran terdekat",
      error_fetching: "Gagal memuat rekomendasi makanan. Pastikan server aktif dan coba lagi.",
      error_creating_room: "Gagal membuat Vibe Room. Pastikan Anda sudah login dan server aktif.",
      error_joining_room: "Gagal bergabung ke Vibe Room: {{message}}",
      
      phase_decide: "Phase 02 — Decide",
      swipe_arena: "Swipe Arena",
      vibe_room_banner: "Vibe Room: {{roomId}}",
      vibe_room_desc: "Swipe bersama teman — match otomatis jika semua setuju!",
      vibe_room_waiting: "{{count}}/2 bergabung · Menunggu teman untuk match",
      vibe_room_ready: "{{count}} bergabung · Swipe bersama teman",
      copy_code: "Salin Kode",
      copied: "Tersalin!",
      savored: "✓ Savored!",
      rejected: "✗ Rejected",
      saved_count: "{{count}} disimpan",
      processing_verdict: "Memproses keputusan...",
      reject_hint: "← Tolak",
      savor_hint: "Suka →",
      drag_hint: "Geser untuk memilih",
      
      phase_execute: "Phase 03 — Execute",
      protocol_failed: "Protokol Gagal",
      verdict: "Keputusan Akhir",
      optimal_destination: "Tujuan optimal Anda",
      optimal_destinations: "Tujuan-tujuan optimal Anda",
      top_pick: "Pilihan Utama",
      execute_route: "Jalankan Rute",
      navigate: "Navigasi",
      restart_protocol: "Restart Protokol",
      
      protocol_failure: "⚠ KEGAGALAN PROTOKOL",
      decision_paralysis: "Paralisis Keputusan Terdeteksi",
      desperation_desc: "Anda menolak semua pilihan yang ada. Beralih ke minimarket terdekat untuk membeli mi instan.",
      find_nearest_minimarket: "Cari Indomaret Terdekat",
      
      taste_timeline: "Lini Masa Rasa",
      community_feed: "Komunitas",
      community_desc: "Bagikan ulasan, tandai tempat makan, dan diskusikan keinginan kuliner Anda",
      ai_insights: "AI Insights",
      local_trends: "Tren Kuliner Lokal",
      loading_trends: "Menghitung tren rasa terbaru...",
      write_review: "Tulis Ulasan Makanan",
      review_placeholder: "Bagikan ulasan kuliner barumu... (e.g., 'Baksonya mantul, kuah kaldu sapi pekat banget, recommended!')",
      pseudonym: "Nama Samaran / Handle",
      tag_location: "Tag Lokasi (Baru di-LIKE)",
      select_place: "-- Pilih Tempat (Opsional) --",
      share_post: "Bagikan Postingan",
      form_error_required: "Nama Samaran dan Teks Ulasan wajib diisi.",
      recent_timeline: "Timeline Terbaru",
      loading_feed: "Memuat postingan feed...",
      no_feed_posts: "Belum ada postingan ulasan.",
      no_feed_posts_desc: "Jadilah orang pertama yang membagikan rekomendasi makanan di sini!",
      discussion: "Diskusi ({{count}})",
      discussion_room: "Ruang Diskusi",
      loading_comments: "Memuat ulasan diskusi...",
      no_comments: "Belum ada diskusi. Mulai ketik di bawah untuk meramaikan!",
      comment_placeholder: "Tulis balasan diskusimu...",
      comment_pseudonym: "Nama Samaran",
      reply: "Balas",
      comment_error_required: "Nama Samaran dan Teks Komentar wajib diisi.",
      just_now: "Baru saja",
      minutes_ago: "{{count}} menit lalu",
      hours_ago: "{{count}} jam lalu",
      
      match_title: "IT'S A MATCH!",
      match_desc: "Kelompok Anda sepakat makan di",
      open_google_maps: "Buka di Google Maps →",
      start_new_search: "Mulai Pencarian Baru"
    }
  },
  en: {
    translation: {
      phase_initialize: "Phase 01 — Initialize",
      craving_title: "What's your craving today?",
      craving_subtitle: "Describe your ideal meal as naturally as possible",
      sustenance_vector: "Sustenance Vector",
      sustenance_desc: "The more detail, the smarter the AI matches",
      craving_placeholder: "What do you want to eat? Type as detailed as possible...\nExample: 'warm noodles with rich broth and cheap budget for a hungry programmer'",
      search_radius: "Search Radius",
      radius_desc: "Maximum distance",
      max_distance: "Max {{distance}}km",
      budget_target: "Budget Target",
      budget_desc: "Target price levels",
      budget_murah: "Inexpensive",
      budget_sedang: "Moderate",
      budget_mewah: "Expensive",
      all_prices: "All Prices",
      selected_prices: "{{count}} Selected",
      reset: "Reset",
      locating: "Locating you...",
      dine_solo: "Dine Solo",
      vibe_room: "Start Vibe Room with Friends",
      have_room_code: "Have room code? Join here",
      hide: "Hide",
      enter_room_code: "Enter room code (6 characters)",
      enter_room_code_error: "Enter room code",
      join: "Join",
      unlock_message: "Describe your craving to unlock the options above",
      loading_title: "Finding the best dish...",
      loading_desc: "Analyzing your craving and sorting nearby restaurants",
      error_fetching: "Failed to fetch food recommendations. Please ensure the server is running and try again.",
      error_creating_room: "Failed to create Vibe Room. Please make sure you are logged in and the server is running.",
      error_joining_room: "Failed to join Vibe Room: {{message}}",
      
      phase_decide: "Phase 02 — Decide",
      swipe_arena: "Swipe Arena",
      vibe_room_banner: "Vibe Room: {{roomId}}",
      vibe_room_desc: "Swipe with friends — auto-match if everyone agrees!",
      vibe_room_waiting: "{{count}}/2 joined · Waiting for friend to match",
      vibe_room_ready: "{{count}} joined · Swiping together",
      copy_code: "Copy Code",
      copied: "Copied!",
      savored: "✓ Savored!",
      rejected: "✗ Rejected",
      saved_count: "{{count}} saved",
      processing_verdict: "Processing verdict...",
      reject_hint: "← Reject",
      savor_hint: "Savor →",
      drag_hint: "Drag to decide",
      
      phase_execute: "Phase 03 — Execute",
      protocol_failed: "Protocol Failed",
      verdict: "The Verdict",
      optimal_destination: "Your optimal destination",
      optimal_destinations: "Your optimal destinations",
      top_pick: "Top Pick",
      execute_route: "Execute Route",
      navigate: "Navigate",
      restart_protocol: "Restart Protocol",
      
      protocol_failure: "⚠ PROTOCOL FAILURE",
      decision_paralysis: "Decision Paralysis Detected",
      desperation_desc: "You rejected every single option. Defaulting to nearest minimarket for instant noodles.",
      find_nearest_minimarket: "Find Nearest Indomaret",
      
      taste_timeline: "Taste Timeline",
      community_feed: "Community Feed",
      community_desc: "Share reviews, tag places, and discuss food cravings",
      ai_insights: "AI Insights",
      local_trends: "Culinary Insights",
      loading_trends: "Analyzing recent flavor trends...",
      write_review: "Write Food Review",
      review_placeholder: "Share your new culinary review... (e.g., 'The meatballs are amazing, very rich beef broth, highly recommended!')",
      pseudonym: "Pseudonym / Handle",
      tag_location: "Tag Location (Recently Liked)",
      select_place: "-- Select Place (Optional) --",
      share_post: "Share Post",
      form_error_required: "Pseudonym and Review text are required.",
      recent_timeline: "Recent Timeline",
      loading_feed: "Loading feed posts...",
      no_feed_posts: "No review posts yet.",
      no_feed_posts_desc: "Be the first to share a food recommendation here!",
      discussion: "Discussion ({{count}})",
      discussion_room: "Discussion Room",
      loading_comments: "Loading discussion posts...",
      no_comments: "No discussions yet. Type below to join in!",
      comment_placeholder: "Write your reply...",
      comment_pseudonym: "Pseudonym",
      reply: "Reply",
      comment_error_required: "Pseudonym and Comment text are required.",
      just_now: "Just now",
      minutes_ago: "{{count}} minutes ago",
      hours_ago: "{{count}} hours ago",
      
      match_title: "IT'S A MATCH!",
      match_desc: "Your group agreed to dine at",
      open_google_maps: "Open in Google Maps →",
      start_new_search: "Start New Search"
    }
  }
};

export const syncDocumentLang = (lang) => {
  if (typeof document !== 'undefined' && document.documentElement && lang) {
    document.documentElement.lang = lang;
  }
};

const savedLang = (typeof localStorage !== 'undefined' && localStorage.getItem('makansini_lang')) || 'id';

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: savedLang,
    fallbackLng: 'id',
    interpolation: {
      escapeValue: false
    }
  });

syncDocumentLang(i18n.language || savedLang);
i18n.on('languageChanged', syncDocumentLang);

export default i18n;
