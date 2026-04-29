// ============================================================
// kurio-app app.js
// Supabase 接続、認証、CRUD、UI イベントハンドリング
// ============================================================

// --- Supabase config（既存プロジェクト）---
const SUPABASE_URL = 'https://iojpixdyvwdmhxtutqhe.supabase.co';
const SUPABASE_ANON_KEY = window.__SUPABASE_ANON_KEY__ || '';
// ↑ anon キーは index.html の <script> ブロックで window.__SUPABASE_ANON_KEY__ に注入する
//   （ハードコードせず config.js で差し替え可能な構成）

let db = null;
let currentUser = null;
let currentCat = null;

// --- Init ---
document.addEventListener('DOMContentLoaded', async () => {
  if (!SUPABASE_ANON_KEY) {
    alert('Supabase anon key が設定されていません。config.js を確認してください。');
    return;
  }
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // セッション復元
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    currentUser = session.user;
    await loadApp();
  } else {
    showAuthModal();
  }

  // Auth state change
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN') {
      currentUser = session.user;
      hideAuthModal();
      loadApp();
    } else if (event === 'SIGNED_OUT') {
      currentUser = null; currentCat = null;
      showAuthModal();
    }
  });
});

// ============================================================
// Auth UI
// ============================================================
function showAuthModal(){ document.getElementById('auth-modal').classList.remove('hidden'); }
function hideAuthModal(){ document.getElementById('auth-modal').classList.add('hidden'); }

async function handleAuth(mode){
  const email = document.getElementById('auth-email').value.trim();
  const pass  = document.getElementById('auth-pass').value;
  const errEl = document.getElementById('auth-error');
  errEl.textContent = '';
  if (!email || !pass) { errEl.textContent = 'メールとパスワードを入力してください'; return; }

  let result;
  if (mode === 'signup') {
    result = await db.auth.signUp({ email, password: pass });
  } else {
    result = await db.auth.signInWithPassword({ email, password: pass });
  }
  if (result.error) {
    errEl.textContent = result.error.message;
    return;
  }
  if (mode === 'signup' && !result.data.session) {
    errEl.textContent = '登録完了。メール確認後にログインしてください。';
  }
}

async function handleLogout(){
  await db.auth.signOut();
}

// ============================================================
// App loading
// ============================================================
async function loadApp(){
  document.getElementById('app').classList.remove('hidden');
  // 自分の猫を取得
  const { data: cats, error } = await db
    .from('cats')
    .select('*')
    .eq('owner_id', currentUser.id)
    .order('created_at', { ascending: true });

  if (error) { toast('猫の取得に失敗: ' + error.message); return; }

  if (!cats || cats.length === 0) {
    showSetupPanel();
    return;
  }
  currentCat = cats[0]; // MVPでは1匹固定
  hideSetupPanel();
  renderCatHero();
  await refreshHome();
}

function showSetupPanel(){
  document.getElementById('setup-panel').classList.remove('hidden');
  document.getElementById('home-panel').classList.add('hidden');
}
function hideSetupPanel(){
  document.getElementById('setup-panel').classList.add('hidden');
  document.getElementById('home-panel').classList.remove('hidden');
}

async function handleSetupCat(){
  const name     = document.getElementById('setup-name').value.trim();
  const breed    = document.getElementById('setup-breed').value.trim();
  const sex      = document.getElementById('setup-sex').value;
  const neutered = document.getElementById('setup-neutered').checked;
  const birth    = document.getElementById('setup-birth').value || null;

  if (!name) { toast('名前を入力してください'); return; }

  const { data, error } = await db
    .from('cats')
    .insert({
      owner_id: currentUser.id,
      name, breed, sex, neutered,
      birth_date: birth
    })
    .select()
    .single();

  if (error) { toast('登録失敗: ' + error.message); return; }
  currentCat = data;
  toast(`${name}を登録しました`);
  hideSetupPanel();
  renderCatHero();
  await refreshHome();
}

// ============================================================
// Cat profile render
// ============================================================
function renderCatHero(){
  const el = document.getElementById('cat-hero');
  if (!currentCat) return;
  const ageStr = computeAgeString(currentCat.birth_date);
  const sexMark = currentCat.sex === 'male' ? '♂' : currentCat.sex === 'female' ? '♀' : '';
  const neut    = currentCat.neutered ? '（去勢済）' : '';
  el.innerHTML = `
    <div class="cat-avatar">${currentCat.photo_url ? `<img src="${currentCat.photo_url}" alt="${currentCat.name}">` : '🐈'}</div>
    <div class="cat-meta">
      <h1>${escapeHtml(currentCat.name)} <span class="text-sub">${sexMark}</span></h1>
      <div class="cat-info">${[currentCat.breed, ageStr, neut].filter(Boolean).join(' / ')}</div>
    </div>
  `;
}

function computeAgeString(birthDate){
  if (!birthDate) return '';
  const b = new Date(birthDate);
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months--;
  if (months < 0) return '';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m}ヶ月`;
  return `${y}歳${m}ヶ月`;
}

// ============================================================
// Home data refresh (並列でデータ取得 → アラート評価 → 描画)
// ============================================================
async function refreshHome(){
  if (!currentCat) return;
  const catId = currentCat.id;

  // 並列取得
  const [weightR, toiletR, mealR, photoR] = await Promise.all([
    db.from('weight_logs').select('*').eq('cat_id', catId).order('measured_at', { ascending: true }),
    db.from('toilet_logs').select('*').eq('cat_id', catId).order('logged_at',   { ascending: false }).limit(100),
    db.from('meal_logs'  ).select('*').eq('cat_id', catId).order('log_date',    { ascending: false }).limit(60),
    db.from('photos'     ).select('*').eq('cat_id', catId).order('taken_at',    { ascending: false }).limit(9)
  ]);

  const data = {
    weight_logs: weightR.data || [],
    toilet_logs: toiletR.data || [],
    meal_logs:   mealR.data   || [],
    photos:      photoR.data  || []
  };

  // アラート評価（食事はドライのみで判定。ウェットは水分量で、おやつは日次バラつきが大きいためノイズになる）
  const dryOnlyData = {
    ...data,
    meal_logs: (data.meal_logs || []).filter(l => l.food_type === 'dry')
  };
  const { results, allAlerts } = window.KurioAlerts.evaluateAll(dryOnlyData);

  renderAlerts(allAlerts);
  renderTapCounts(data.toilet_logs);
  renderWeightSummary(results.weight);
  renderMealSummary(results.meals, data.meal_logs);
  renderPhotos(data.photos);
}

function renderAlerts(alerts){
  const el = document.getElementById('alerts');
  if (!alerts || alerts.length === 0) {
    el.innerHTML = `<div class="alert-ok">✓ 今日も変わりなし。くりおちゃん元気です。</div>`;
    return;
  }
  el.innerHTML = alerts.map(a => `
    <div class="alert alert-${a.level}">
      <div class="alert-title">${iconForLevel(a.level)} ${escapeHtml(a.title)}</div>
      <div class="alert-msg">${escapeHtml(a.message)}</div>
    </div>
  `).join('');
}
function iconForLevel(lv){ return { danger: '⚠️', warn: '⚠', notice: 'ℹ️' }[lv] || ''; }

function renderTapCounts(toiletLogs){
  const now = new Date();
  const start = new Date(now); start.setHours(0,0,0,0);
  const urineToday = toiletLogs.filter(l => l.type === 'urine' && new Date(l.logged_at) >= start).length;
  const fecesToday = toiletLogs.filter(l => l.type === 'feces' && new Date(l.logged_at) >= start).length;
  document.getElementById('urine-count').textContent = `今日 ${urineToday}回`;
  document.getElementById('feces-count').textContent = `今日 ${fecesToday}回`;
}

function renderWeightSummary(weightResult){
  const el = document.getElementById('weight-summary');
  if (weightResult.state === 'no_data') {
    el.innerHTML = `<div class="text-sub">まだ記録がありません。最初の測定をしてみましょう。</div>`;
    return;
  }
  if (weightResult.state === 'baseline_learning') {
    el.innerHTML = `
      <div class="summary-item" style="grid-column: 1 / -1;">
        <div class="summary-label">ベースライン学習中</div>
        <div class="summary-value">${weightResult.latest} kg</div>
        <div class="summary-delta">${weightResult.message}</div>
      </div>`;
    return;
  }
  const diff = weightResult.latest - weightResult.cl;
  const diffPct = (diff / weightResult.cl * 100).toFixed(1);
  const deltaClass = diff > 0 ? 'up' : diff < 0 ? 'down' : '';
  el.innerHTML = `
    <div class="summary-item">
      <div class="summary-label">現在</div>
      <div class="summary-value">${weightResult.latest} kg</div>
      <div class="summary-delta ${deltaClass}">中心${diff>=0?'+':''}${diff.toFixed(2)}kg (${diffPct}%)</div>
    </div>
    <div class="summary-item">
      <div class="summary-label">管理範囲</div>
      <div class="summary-value">${weightResult.lcl10.toFixed(2)}-${weightResult.ucl10.toFixed(2)}</div>
      <div class="summary-delta">中心 ${weightResult.cl.toFixed(2)}kg</div>
    </div>
  `;
}

function renderMealSummary(mealResult, allMealLogs){
  const el = document.getElementById('meal-summary');
  // 今日の各タイプ合計
  const today = new Date().toISOString().slice(0,10);
  const todays = (allMealLogs || []).filter(l => l.log_date === today);
  const sumByType = { dry: 0, wet: 0, treat: 0 };
  todays.forEach(l => { sumByType[l.food_type] = (sumByType[l.food_type] || 0) + Number(l.amount_g); });

  const dryEl   = document.getElementById('today-dry');
  const wetEl   = document.getElementById('today-wet');
  const treatEl = document.getElementById('today-treat');
  if (dryEl)   dryEl.textContent   = `今日 ${sumByType.dry}g`;
  if (wetEl)   wetEl.textContent   = `今日 ${sumByType.wet}g`;
  if (treatEl) treatEl.textContent = `今日 ${sumByType.treat}g`;

  // ドライのアラート判定サマリ
  if (mealResult.state === 'no_data') {
    el.innerHTML = `<div class="text-sub">ドライフードの記録から学習を始めます。</div>`;
    return;
  }
  if (mealResult.state === 'baseline_learning') {
    el.innerHTML = `<div class="text-sub">${mealResult.message}（ドライ基準）</div>`;
    return;
  }
  el.innerHTML = `
    <div class="summary-item">
      <div class="summary-label">ドライ平均</div>
      <div class="summary-value">${mealResult.cl.toFixed(0)} g</div>
      <div class="summary-delta">±${mealResult.sd.toFixed(0)}g</div>
    </div>
    <div class="summary-item">
      <div class="summary-label">ドライ今日</div>
      <div class="summary-value">${mealResult.latest} g</div>
    </div>
  `;
}

function renderPhotos(photos){
  const el = document.getElementById('photo-grid');
  if (!photos || photos.length === 0) {
    el.innerHTML = `<div class="text-sub" style="grid-column: 1 / -1;">まだ写真がありません</div>`;
    return;
  }
  el.innerHTML = photos.map(p => `
    <div class="photo-item">
      <img src="${p.photo_url}" alt="${escapeHtml(p.caption||'')}" loading="lazy">
    </div>
  `).join('');
}

// ============================================================
// Actions (タップ、記録)
// ============================================================
async function tapToilet(type){
  if (!currentCat) return;
  const btn = document.getElementById(type === 'urine' ? 'tap-urine' : 'tap-feces');
  btn.classList.add('active');
  setTimeout(() => btn.classList.remove('active'), 300);

  const { error } = await db.from('toilet_logs').insert({
    cat_id: currentCat.id,
    type,
    logged_at: new Date().toISOString()
  });
  if (error) { toast('記録失敗: ' + error.message); return; }
  toast(type === 'urine' ? '💦 記録しました' : '💩 記録しました');
  await refreshHome();
}

async function saveWeight(){
  if (!currentCat) return;
  const input = document.getElementById('weight-input');
  const val = parseFloat(input.value);
  if (isNaN(val) || val <= 0 || val > 30) { toast('体重を正しく入力してください'); return; }

  const { error } = await db.from('weight_logs').insert({
    cat_id: currentCat.id,
    weight_kg: val,
    measured_at: new Date().toISOString(),
    condition: 'before_meal'
  });
  if (error) { toast('保存失敗: ' + error.message); return; }
  input.value = '';
  toast(`${val}kg を記録しました`);
  await refreshHome();
}

async function saveMeal(foodType){
  if (!currentCat) return;
  const inputId = { dry: 'meal-input-dry', wet: 'meal-input-wet', treat: 'meal-input-treat' }[foodType];
  const input = document.getElementById(inputId);
  if (!input) { toast('入力欄が見つかりません'); return; }
  const val = parseInt(input.value, 10);
  if (isNaN(val) || val < 0 || val >= 500) { toast('食事量を正しく入力してください'); return; }

  const today = new Date().toISOString().slice(0,10);
  // 今日の同タイプレコードが既にあれば更新、なければ新規
  const { data: existing } = await db
    .from('meal_logs')
    .select('*')
    .eq('cat_id', currentCat.id)
    .eq('log_date', today)
    .eq('food_type', foodType)
    .maybeSingle();

  let result;
  if (existing) {
    result = await db.from('meal_logs')
      .update({ amount_g: val })
      .eq('id', existing.id);
  } else {
    result = await db.from('meal_logs')
      .insert({ cat_id: currentCat.id, log_date: today, amount_g: val, food_type: foodType });
  }
  if (result.error) { toast('保存失敗: ' + result.error.message); return; }
  input.value = '';
  const labelMap = { dry: 'ドライ', wet: 'ウェット', treat: 'おやつ' };
  toast(`${labelMap[foodType]} ${val}g を記録しました`);
  await refreshHome();
}

async function uploadPhoto(file){
  if (!currentCat || !file) return;
  const ext = file.name.split('.').pop();
  const filename = `${currentCat.id}/${Date.now()}.${ext}`;

  // Supabase Storage へアップロード
  const { error: upErr } = await db.storage
    .from('kurio-photos')
    .upload(filename, file, { cacheControl: '3600' });
  if (upErr) { toast('アップロード失敗: ' + upErr.message); return; }

  const { data: urlData } = db.storage.from('kurio-photos').getPublicUrl(filename);

  const { error: insErr } = await db.from('photos').insert({
    cat_id: currentCat.id,
    photo_url: urlData.publicUrl,
    taken_at: new Date().toISOString()
  });
  if (insErr) { toast('記録失敗: ' + insErr.message); return; }
  toast('写真を保存しました');
  await refreshHome();
}

// ============================================================
// Utils
// ============================================================
function escapeHtml(s){
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => (
    { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]
  ));
}

let toastTimer = null;
function toast(msg){
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// Expose for inline handlers
window.kurio = {
  handleAuth, handleLogout, handleSetupCat,
  tapToilet, saveWeight, saveMeal, uploadPhoto
};
