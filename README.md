# kurio-app 🐈

くりおちゃんの健康を、管理図で見守るアプリ。

> 猫は喋らない。データに喋らせる。
> 製造業の品質管理（QC）で使う「管理図」を、家猫の健康管理に。

## コンセプト

- **しんどくないアプリ** - 開いて10秒、3タップで入力完了
- **変化点を検知** - ネルソン法則で体重・食事・トイレの異常を静かに通知
- **長期トラッキング** - 成猫期（1〜7歳）のベースラインをシニア期に活かす

## 技術スタック

- 素の HTML / CSS / JavaScript（ビルドツール無し）
- Supabase（Auth + Database + Storage）
- GitHub Pages（Private repo + 個人アクセスでホスティング）
- 既存 Supabase プロジェクト `ujpgjhbsafhtbubrktrm` に相乗り

## ファイル構成

```
kurio-app/
├── index.html        # メイン画面
├── style.css         # キジトラアースカラー
├── app.js            # Supabase接続、UI制御
├── alerts.js         # 管理図ロジック（ネルソン法則）
├── config.js         # anon key（デプロイ時に差し替え）
├── schema.sql        # Supabase テーブル定義
├── test_alerts.js    # アラートロジックのユニットテスト
└── README.md
```

## セットアップ手順

### 1. Supabase テーブル作成

1. https://supabase.com/dashboard/project/ujpgjhbsafhtbubrktrm にアクセス
2. 左メニュー `SQL Editor` → `New query`
3. `schema.sql` の中身を全コピー → ペースト → `Run`
4. エラーなく完了すれば `cats` / `weight_logs` / `toilet_logs` / `meal_logs` / `photos` / `events` の6テーブルが作成される
5. RLS ポリシーも同時に適用される

### 2. Storage バケット作成（写真用）

1. 左メニュー `Storage` → `New bucket`
2. Name: `kurio-photos`
3. Public bucket: **OFF**（非公開）
4. `Create bucket`
5. 作成後、バケット詳細 → `Policies` タブ → 以下2つのポリシーを追加：

**アップロード許可（認証ユーザーのみ）**
```sql
-- Name: "Auth users can upload"
-- Allowed operation: INSERT
-- Target role: authenticated
-- USING expression: (bucket_id = 'kurio-photos')
-- WITH CHECK: (bucket_id = 'kurio-photos')
```

**読み取り許可（認証ユーザーのみ）**
```sql
-- Name: "Auth users can read"
-- Allowed operation: SELECT
-- Target role: authenticated
-- USING expression: (bucket_id = 'kurio-photos')
```

### 3. Anon key を config.js に設定

1. Supabase Dashboard → `Project Settings` → `API`
2. `Project URL` と `anon public` key をコピー
3. `config.js` を編集：
   ```js
   window.__SUPABASE_ANON_KEY__ = 'eyJhbGc...（anon key）';
   ```

### 4. GitHub リポジトリ作成

1. https://github.com/new で新規リポジトリ作成
2. Repository name: `kurio-app`
3. Visibility: **Private**
4. Create repository

### 5. ファイルをアップロード

`config.js` を含む全ファイルをGitHubリポジトリの `main` ブランチにpush。

### 6. GitHub Pages 有効化

1. Settings → Pages
2. Source: `Deploy from a branch`
3. Branch: `main` / `(root)`
4. Save
5. 数分後、`https://esandm4n1.github.io/kurio-app/` で公開

⚠️ **Private repo での GitHub Pages は GitHub Pro 以上が必要。もし Free プランなら：**
- Public repo にする（config.js は `.gitignore` で除外し、GitHub Actions で差し込む）
- または Netlify/Vercel にデプロイ（Private でも無料）

### 7. 初回ログインとセットアップ

1. デプロイ後、サイトを開く
2. 「新規登録」でメール＆パスワードでアカウント作成
3. メール認証（届いたリンクをクリック）
4. 再度サイトを開いてログイン
5. 最初の猫の登録フォームが出る → くりおの情報を入力
6. ホーム画面が表示されたら完了

## アラートロジック

### 体重（週1測定前提、8点でベースライン確立）
- **絶対値**：中心線±5%（注意）／±10%（警告）／±15%（危険）
- **NELSON R1**：3σ超え → 即警告
- **NELSON R2**：9点連続で中心線の片側
- **NELSON R3**：6点連続で増加 or 減少

### トイレ（💦=尿、💩=便）
- **URINE_ZERO**：当日20時以降に💦がゼロ → 危険アラート（オス猫の尿閉は24時間で命に関わる）
- **FECES_2DAY_ZERO**：2日連続で💩ゼロ → 注意

### 食事（毎日記録、14日でベースライン）
- **NELSON R3**：6日連続で減少 → 警告（猫の食欲不振は肝リピドーシス警戒）
- **MEAL_2SIGMA_DOWN**：今日の値が平均-2σ以下 → 警告

## テスト

```bash
cd kurio-app
node test_alerts.js
```

期待：全テストPASSで終了。

## Phase 計画

- **Phase 1（〜3ヶ月）**：くりおで実運用、ベースライン確立、「アプリが先に気づいた」エピソード収集
- **Phase 2（〜半年）**：知人10〜20人に配布、多頭飼い対応、月次PDFレポート
- **Phase 3（要判断）**：獣医監修、B2B展開（動物病院経由配布）、マネタイズ

## 作者

羽根大揮 / Hane Daiki
