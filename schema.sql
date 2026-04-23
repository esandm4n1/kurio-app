-- ============================================================
-- kurio-app Supabase schema
-- 既存プロジェクト（ujpgjhbsafhtbubrktrm）に追加実行する
-- 実行場所: Supabase Dashboard > SQL Editor
-- ============================================================

-- =========================================
-- 1. cats（猫マスタ）
-- =========================================
CREATE TABLE IF NOT EXISTS public.cats (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  species      text DEFAULT 'cat',
  breed        text,
  sex          text CHECK (sex IN ('male','female','unknown')),
  neutered     boolean DEFAULT false,
  birth_date   date,
  photo_url    text,
  note         text,
  created_at   timestamptz DEFAULT now(),
  updated_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cats_owner ON public.cats(owner_id);

-- =========================================
-- 2. weight_logs（体重記録・週1）
-- =========================================
CREATE TABLE IF NOT EXISTS public.weight_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cat_id       uuid NOT NULL REFERENCES public.cats(id) ON DELETE CASCADE,
  measured_at  timestamptz NOT NULL DEFAULT now(),
  weight_kg    numeric(4,2) NOT NULL CHECK (weight_kg > 0 AND weight_kg < 30),
  condition    text DEFAULT 'unknown',
  note         text,
  created_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_weight_cat_time ON public.weight_logs(cat_id, measured_at DESC);

-- =========================================
-- 3. toilet_logs（トイレタップ・毎日）
-- =========================================
CREATE TABLE IF NOT EXISTS public.toilet_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cat_id       uuid NOT NULL REFERENCES public.cats(id) ON DELETE CASCADE,
  type         text NOT NULL CHECK (type IN ('urine','feces')),
  logged_at    timestamptz NOT NULL DEFAULT now(),
  condition    text DEFAULT 'normal',
  note         text,
  created_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_toilet_cat_time ON public.toilet_logs(cat_id, logged_at DESC);

-- =========================================
-- 4. meal_logs（食事量・日別サマリ）
-- =========================================
CREATE TABLE IF NOT EXISTS public.meal_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cat_id       uuid NOT NULL REFERENCES public.cats(id) ON DELETE CASCADE,
  log_date     date NOT NULL DEFAULT CURRENT_DATE,
  amount_g     integer NOT NULL CHECK (amount_g >= 0 AND amount_g < 500),
  food_type    text DEFAULT 'dry',
  note         text,
  created_at   timestamptz DEFAULT now(),
  UNIQUE (cat_id, log_date, food_type)
);
CREATE INDEX IF NOT EXISTS idx_meal_cat_date ON public.meal_logs(cat_id, log_date DESC);

-- =========================================
-- 5. photos（写真日記）
-- =========================================
CREATE TABLE IF NOT EXISTS public.photos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cat_id       uuid NOT NULL REFERENCES public.cats(id) ON DELETE CASCADE,
  taken_at     timestamptz NOT NULL DEFAULT now(),
  photo_url    text NOT NULL,
  caption      text,
  created_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photos_cat_time ON public.photos(cat_id, taken_at DESC);

-- =========================================
-- 6. events（ワクチン・通院等の任意記録）
-- =========================================
CREATE TABLE IF NOT EXISTS public.events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cat_id       uuid NOT NULL REFERENCES public.cats(id) ON DELETE CASCADE,
  event_type   text NOT NULL,
  event_date   date NOT NULL DEFAULT CURRENT_DATE,
  title        text NOT NULL,
  detail       text,
  created_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_cat_date ON public.events(cat_id, event_date DESC);

-- =========================================
-- Row Level Security（RLS）
-- cats.owner_id 経由で、ログインユーザーの猫のデータのみ可視
-- =========================================
ALTER TABLE public.cats        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weight_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.toilet_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_logs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photos      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events      ENABLE ROW LEVEL SECURITY;

-- cats: オーナーのみ全操作可
DROP POLICY IF EXISTS "cats_owner_all" ON public.cats;
CREATE POLICY "cats_owner_all" ON public.cats
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

-- 子テーブル共通ポリシー生成関数
-- 各子テーブルは cat_id が自分の cats に属する場合のみ可
DROP POLICY IF EXISTS "weight_owner_all" ON public.weight_logs;
CREATE POLICY "weight_owner_all" ON public.weight_logs
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = weight_logs.cat_id AND c.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = weight_logs.cat_id AND c.owner_id = auth.uid()));

DROP POLICY IF EXISTS "toilet_owner_all" ON public.toilet_logs;
CREATE POLICY "toilet_owner_all" ON public.toilet_logs
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = toilet_logs.cat_id AND c.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = toilet_logs.cat_id AND c.owner_id = auth.uid()));

DROP POLICY IF EXISTS "meal_owner_all" ON public.meal_logs;
CREATE POLICY "meal_owner_all" ON public.meal_logs
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = meal_logs.cat_id AND c.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = meal_logs.cat_id AND c.owner_id = auth.uid()));

DROP POLICY IF EXISTS "photos_owner_all" ON public.photos;
CREATE POLICY "photos_owner_all" ON public.photos
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = photos.cat_id AND c.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = photos.cat_id AND c.owner_id = auth.uid()));

DROP POLICY IF EXISTS "events_owner_all" ON public.events;
CREATE POLICY "events_owner_all" ON public.events
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = events.cat_id AND c.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.cats c WHERE c.id = events.cat_id AND c.owner_id = auth.uid()));

-- =========================================
-- Storage: kurio-photos バケット（手動でDashboardから作成推奨）
-- RLS: authenticated ユーザーのみアップロード/閲覧
-- =========================================
-- 下記は参考SQL（通常は Dashboard UI で "New bucket" → public=OFF で作成）
-- INSERT INTO storage.buckets (id, name, public) VALUES ('kurio-photos', 'kurio-photos', false)
-- ON CONFLICT (id) DO NOTHING;
