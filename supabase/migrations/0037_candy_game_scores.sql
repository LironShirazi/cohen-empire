-- ─────────────────────────────────────────────────────────────
-- «בואו לזרוק סוכריות עם סבא» — לוח השיאים של המשחק (docs/candy-game.md)
--
-- משחק תלת-ממדי קטן שפתוח לכל המשפחה (/candy). כל אחד יכול לשחק,
-- גם בלי התחברות; **שמירת תוצאה דורשת התחברות**, כי לוח שיאים בלי
-- זהות הוא לוח של כינויים מומצאים — והשם שמוצג צריך להיות השם של
-- בן המשפחה מהאפליקציה, לא מה שהקליינט טוען.
--
-- עקרונות:
--   • קריאה לכולם (גם anon) — הלוח מוצג במשחק גם למי שלא מחובר.
--   • INSERT רק של השורה של עצמך (`user_id = auth.uid()`), ורק לעמודות
--     המשחק. `player_name` ו-`created_at` נקבעים בטריגר — הקליינט לא
--     יכול להתחזות לסבתא.
--   • אין UPDATE ואין DELETE מהקליינט. תוצאה שנשמרה נשארת.
--   • אנטי-צ'יט זול: תקרות CHECK (ניקוד, משך, ניקוד לשנייה) והגבלת
--     קצב בטריגר. זה לא מונע רמאות נחושה (הניקוד מחושב בדפדפן) — זה
--     מונע מספרים אבסורדיים ולחיצות-שמירה בלולאה. מספיק למשחק משפחתי.
--
-- ⚠️ לא נוגעת בשום טבלת מירוץ. הטבלה עצמאית לגמרי.
-- ─────────────────────────────────────────────────────────────

create table if not exists public.candy_scores (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  -- צילום של השם ברגע השמירה. `profiles` קריאה רק ל-authenticated
  -- (0001), והלוח מוצג גם לאורחים — לכן השם נשמר כאן ולא ב-join.
  player_name text not null default 'בן משפחה',
  score integer not null,
  caught integer not null default 0,
  duration_ms integer not null,
  created_at timestamptz not null default now(),

  constraint candy_scores_score_range check (score between 0 and 100000),
  constraint candy_scores_caught_range check (caught between 0 and 100000),
  -- משחק של פחות משלוש שניות הוא לא משחק; יותר משעה — חשוד
  constraint candy_scores_duration_range check (duration_ms between 3000 and 3600000),
  -- תקרת קצב: בקצב הזריקה המקסימלי (≈3 סוכריות בשנייה, זהב = 3 נק')
  -- גם שחקן מושלם לא מגיע ל-8 נקודות בשנייה. +20 לפתיחה.
  constraint candy_scores_rate check (score <= (duration_ms / 1000) * 8 + 20),
  constraint candy_scores_caught_vs_score check (caught <= score)
);

create index if not exists candy_scores_score_idx
  on public.candy_scores (score desc, created_at);
create index if not exists candy_scores_user_idx
  on public.candy_scores (user_id, created_at desc);

alter table public.candy_scores enable row level security;

-- הרשאות ברמת העמודה (כמו בגלריה, CLAUDE.md §10): RLS מחליט על
-- *שורות*, לא על *עמודות*. בלי זה הקליינט היה שולח `player_name`.
revoke all on public.candy_scores from anon, authenticated;
grant select on public.candy_scores to anon, authenticated;
grant insert (user_id, score, caught, duration_ms) on public.candy_scores to authenticated;

drop policy if exists candy_scores_read on public.candy_scores;
create policy candy_scores_read on public.candy_scores
  for select to anon, authenticated using (true);

drop policy if exists candy_scores_insert_own on public.candy_scores;
create policy candy_scores_insert_own on public.candy_scores
  for insert to authenticated
  with check (user_id = (select auth.uid()));

-- אין מדיניות UPDATE/DELETE — ולכן אין עדכון ואין מחיקה מהקליינט.

-- ── טריגר: שם מהפרופיל, שעה מהשרת, הגבלת קצב ───────────────────
create or replace function public.candy_scores_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  -- השם תמיד מהפרופיל — לא ממה שנשלח
  select nullif(btrim(p.full_name), '')
    into v_name
    from public.profiles p
   where p.id = new.user_id;
  new.player_name := left(coalesce(v_name, 'בן משפחה'), 60);
  new.created_at := now();

  -- תוצאה אחת לכל היותר כל 5 שניות למשתמש. משחק אמיתי ארוך מזה,
  -- ולולאת שמירה נעצרת כאן.
  if exists (
    select 1 from public.candy_scores s
     where s.user_id = new.user_id
       and s.created_at > now() - interval '5 seconds'
  ) then
    raise exception 'candy_scores: too many submissions'
      using errcode = 'P0001';
  end if;

  -- משחק לא יכול להיות ארוך מהזמן שעבר מאז התוצאה הקודמת. 3 שניות
  -- מרווח: "שוב!" מיידי יכול להתחיל משחק לפני שהשמירה הקודמת הגיעה.
  if exists (
    select 1 from public.candy_scores s
     where s.user_id = new.user_id
       and s.created_at > now() - make_interval(
             secs => greatest(new.duration_ms / 1000.0 - 3, 0))
  ) then
    raise exception 'candy_scores: overlapping game'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.candy_scores_before_insert() from public, anon, authenticated;

drop trigger if exists candy_scores_before_insert on public.candy_scores;
create trigger candy_scores_before_insert
  before insert on public.candy_scores
  for each row execute function public.candy_scores_before_insert();

-- ── הלוח: התוצאה הטובה ביותר של כל שחקן ─────────────────────────
-- בלי זה שחקן אחד שמשחק עשרים פעם תופס את כל הלוח. security invoker:
-- קורא דרך ה-RLS של הטבלה (שפתוחה לקריאה ממילא).
create or replace function public.get_candy_leaderboard(p_limit integer default 10)
returns table (
  user_id uuid,
  player_name text,
  score integer,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.user_id, b.player_name, b.score, b.created_at
    from (
      select distinct on (s.user_id)
             s.user_id, s.player_name, s.score, s.created_at
        from public.candy_scores s
       order by s.user_id, s.score desc, s.created_at asc
    ) b
   order by b.score desc, b.created_at asc
   limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

grant execute on function public.get_candy_leaderboard(integer) to anon, authenticated;
