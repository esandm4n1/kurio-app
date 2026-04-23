// ============================================================
// kurio-app config.js
// Supabase anon key をここに書く。
//
// anon key は「公開してOK」の鍵（RLSで守られる）。
// 万が一漏れてもRLS経由でオーナーのデータ以外は見えない設計。
// それでも公開リポジトリに置く場合は、GitHub Secrets 等の仕組みで
// デプロイ時注入にするのがベスト。本MVPは private repo 前提。
// ============================================================
window.__SUPABASE_ANON_KEY__ = 'sb_publishable_MyTp2McpMsnM0bPmrZbetQ_BliTIZoJ';
