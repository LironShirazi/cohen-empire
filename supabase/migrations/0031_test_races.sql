-- ─────────────────────────────────────────────────────────────
-- 0031 — מירוץ בדיקה, מנותק מהמירוץ האמיתי
--
-- מירוץ רגיל שנוצר "רק לבדוק" דורס את דף הבית: getFeaturedRace
-- ו-getActiveRace בוחרים את ה-open/live המוקדם, ו-declare_winner
-- כותב להיכל התהילה לפי שנה (ייחודי). ראו docs/02 §3.16.
--
-- הבידוד נאכף בבסיס, לא רק במסך:
--   • is_test לא ניתן להפיכה אחרי יצירה
--   • שנה 9000–9099 שמורה לבדיקה, ושנה אמיתית לא יכולה להיות בדיקה
--   • public_races (דף הבית, גם לאנונימי) לא כולל בדיקה
--   • היכל התהילה דוחה שנה 9000+, ו-declare_winner לא כותב אליו
--   • arrive_at_station מוותר על ה-GPS רק כשהמירוץ הוא בדיקה
--     *וגם* השנה שלו בטווח הבדיקה
--
-- על מירוץ אמיתי (is_test = false) שלוש הפונקציות שהוחלפו כאן
-- מתנהגות כמו קודם.
-- ─────────────────────────────────────────────────────────────

alter table public.races
  add column if not exists is_test boolean not null default false;

comment on column public.races.is_test is
  'מירוץ בדיקה. לא בדף הבית, לא בהיכל התהילה, ובלי אימות GPS.';

alter table public.races
  drop constraint if exists races_test_year_chk;

alter table public.races
  add constraint races_test_year_chk
  check (
    (is_test and year between 9000 and 9099)
    or (not is_test and year < 9000)
  );

-- אי אפשר "להפוך" מירוץ בדיקה לאמיתי (או להפך) כדי לעקוף את הטווח.
create or replace function public.races_lock_is_test()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_test is distinct from old.is_test then
    raise exception 'אי אפשר להפוך מירוץ בדיקה למירוץ אמיתי, או להפך';
  end if;
  return new;
end;
$$;

drop trigger if exists races_lock_is_test on public.races;
create trigger races_lock_is_test
  before update on public.races
  for each row
  execute function public.races_lock_is_test();

-- גם אם מישהו יכתוב להיכל ישירות, שנת בדיקה לא נכנסת.
alter table public.hall_of_fame
  drop constraint if exists hall_of_fame_real_year_chk;

alter table public.hall_of_fame
  add constraint hall_of_fame_real_year_chk
  check (year < 9000);

-- דף הבית. אותן עמודות; נוספה רק ההחרגה.
create or replace view public.public_races as
  select r.id, r.year, r.name, r.starts_at, r.status
  from public.races r
  where r.status <> 'draft'
    and not r.is_test;

-- מנהל מחובר לא יכול להפוך את הדגל בעדכון עמודה, גם אם תחזור
-- מדיניות UPDATE על races. create_race הוא security definer ולכן
-- עדיין קובע את הדגל ב-INSERT.
revoke update (is_test) on table public.races from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- create_race — ארגומנט חדש בסוף, עם ברירת מחדל false, כדי שקריאה
-- ישנה (בלי p_is_test) תמשיך ליצור מירוץ אמיתי.
-- חתימה שונה = פונקציה חדשה; הישנה נמחקת כדי שלא יישארו שתי
-- העמסות ו-PostgREST יחזיר PGRST203.
-- ─────────────────────────────────────────────────────────────

create or replace function public.create_race(
  p_year int,
  p_name text,
  p_starts_at timestamptz,
  p_start_lat double precision default null,
  p_start_lng double precision default null,
  p_is_test boolean default false
)
returns public.races
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_race public.races;
  v_year int;
  v_is_test boolean := coalesce(p_is_test, false);
begin
  if v_uid is null then
    raise exception 'לא מחובר';
  end if;
  if not public.is_owner() then
    raise exception 'רק מנהל-על יכול ליצור מירוץ';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'צריך שם למירוץ';
  end if;

  if v_is_test then
    -- השנה נקבעת כאן ולא לפי מה שהמסך שלח, כדי שמירוץ בדיקה
    -- לא יוכל לתפוס את השנה של המירוץ האמיתי.
    select coalesce(max(year) + 1, 9000) into v_year
    from public.races
    where year >= 9000;
    if v_year > 9099 then
      raise exception 'יש כבר יותר מדי מירוצי בדיקה';
    end if;
  else
    v_year := p_year;
    if v_year >= 9000 then
      raise exception 'שנה 9000 ומעלה שמורה למירוץ בדיקה';
    end if;
  end if;

  insert into public.races (
    year, name, starts_at, game_code, status, start_lat, start_lng, is_test
  )
  values (
    v_year, btrim(p_name), p_starts_at, public.generate_game_code(),
    'draft', p_start_lat, p_start_lng, v_is_test
  )
  returning * into v_race;

  insert into public.race_admins (race_id, user_id) values (v_race.id, v_uid);

  return v_race;
end;
$$;

drop function if exists public.create_race(int, text, timestamptz, double precision, double precision);

revoke execute on function
  public.create_race(int, text, timestamptz, double precision, double precision, boolean)
from public, anon;

grant execute on function
  public.create_race(int, text, timestamptz, double precision, double precision, boolean)
to authenticated;

-- ─────────────────────────────────────────────────────────────
-- arrive_at_station — אותו גוף כמו 0002, עם ויתור GPS אחד.
-- הוויתור דורש גם is_test וגם שנה בטווח הבדיקה: אילוץ השנה
-- לבדו לא מספיק אם מישהו יקרא לפונקציה אחרי שינוי עתידי.
-- ─────────────────────────────────────────────────────────────

create or replace function public.arrive_at_station(
  p_team_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_station public.stations;
  v_distance double precision;
  v_allowed double precision;
  v_is_test boolean;
  v_year int;
begin
  if not public.is_team_member(p_team_id) then
    raise exception 'אין הרשאה — לא חבר בקבוצה זו';
  end if;

  select r.is_test, r.year into v_is_test, v_year
  from public.teams t
  join public.races r on r.id = t.race_id
  where t.id = p_team_id and r.status = 'live';

  if not found then
    raise exception 'המירוץ לא פעיל';
  end if;

  select s.* into v_station
  from public.team_stations ts
  join public.stations s on s.id = ts.station_id
  left join public.team_progress tp
    on tp.team_id = ts.team_id and tp.station_id = ts.station_id
  where ts.team_id = p_team_id and tp.completed_at is null
  order by ts.position
  limit 1;

  if v_station.id is null then
    raise exception 'אין תחנה פעילה';
  end if;

  if v_is_test and v_year >= 9000 then
    v_distance := 0;
  else
    v_distance := public.haversine_m(p_lat, p_lng, v_station.lat, v_station.lng);
    v_allowed := v_station.radius_m + least(coalesce(p_accuracy_m, 0), 100);

    if v_distance > v_allowed then
      return jsonb_build_object('arrived', false, 'distance_m', round(v_distance)::int);
    end if;
  end if;

  insert into public.team_progress (team_id, station_id, arrived_at)
  values (p_team_id, v_station.id, now())
  on conflict (team_id, station_id) do update
    set arrived_at = coalesce(team_progress.arrived_at, now());

  return jsonb_build_object('arrived', true, 'distance_m', round(v_distance)::int);
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- get_team_state — כמו 0016, ועוד is_test כדי שהמסך יראה
-- כפתור הגעה בלי GPS רק במירוץ בדיקה.
-- ─────────────────────────────────────────────────────────────

create or replace function public.get_team_state(p_team_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_is_admin boolean := public.is_team_race_admin(p_team_id);
  v_team public.teams;
  v_race public.races;
  v_station public.stations;
  v_station_id uuid;
  v_position int;
  v_progress public.team_progress;
  v_arrived boolean;
  v_state text;
  v_race_json jsonb;
  v_show_distance boolean;
begin
  if not (public.is_team_member(p_team_id) or v_is_admin) then
    raise exception 'אין הרשאה לצפות בקבוצה זו';
  end if;

  select * into v_team from public.teams where id = p_team_id;
  select * into v_race from public.races where id = v_team.race_id;

  -- המנהל התורן רואה תמיד את הקואורדינטות: הוא זה שפותח משימה
  -- ידנית כשה-GPS מתעקש, ובלי המיקום הוא לא יכול לעשות את זה.
  v_show_distance := v_race.show_distance or v_is_admin;

  -- ⚠️ `winner_declared` מסונן כמו ב-0016: קבוצה שעדיין בשטח מקבלת
  -- false גם כשכבר יש אלופים.
  v_race_json := jsonb_build_object(
    'id', v_race.id,
    'name', v_race.name,
    'status', v_race.status,
    'show_distance', v_show_distance,
    'is_test', v_race.is_test,
    'winner_declared',
      v_race.winner_declared_at is not null
      and (v_race.status <> 'live' or public.has_finished_route(p_team_id))
  );

  select ts.station_id, ts.position into v_station_id, v_position
  from public.team_stations ts
  left join public.team_progress tp
    on tp.team_id = ts.team_id and tp.station_id = ts.station_id
  where ts.team_id = p_team_id and tp.completed_at is null
  order by ts.position
  limit 1;

  if v_station_id is null then
    return jsonb_build_object(
      'team', jsonb_build_object('id', v_team.id, 'name', v_team.name,
                                 'color', v_team.color, 'animal', v_team.animal),
      'race', v_race_json,
      'state', case when exists (select 1 from public.team_stations where team_id = p_team_id)
                    then 'finished' else 'no_stations' end,
      'station', null
    );
  end if;

  select * into v_station from public.stations where id = v_station_id;

  select * into v_progress from public.team_progress
  where team_id = p_team_id and station_id = v_station_id;

  v_arrived := v_progress.arrived_at is not null;
  v_state := case
    when not v_arrived then 'clue'
    when v_progress.approval_requested_at is not null then 'awaiting_approval'
    else 'task'
  end;

  return jsonb_build_object(
    'team', jsonb_build_object('id', v_team.id, 'name', v_team.name,
                               'color', v_team.color, 'animal', v_team.animal),
    'race', v_race_json,
    'state', v_state,
    'station', jsonb_build_object(
      'id', v_station.id,
      'position', v_position,
      'clue', v_station.clue,
      'lat', case when v_show_distance or v_arrived then v_station.lat end,
      'lng', case when v_show_distance or v_arrived then v_station.lng end,
      'radius_m', case when v_show_distance or v_arrived then v_station.radius_m end,
      'completion_type', v_station.completion_type,
      'name', case when v_arrived then v_station.name end,
      'backstory', case when v_arrived then v_station.backstory end,
      'task_content', case when v_arrived then v_station.task_content end
    ),
    'proof_url', v_progress.proof_url
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- declare_winner — כמו 0017, בלי כתיבה להיכל כשזה מירוץ בדיקה.
-- finish_race קורא לכאן, אז גם סגירה לא כותבת שורת זוכים.
-- ─────────────────────────────────────────────────────────────

create or replace function public.declare_winner(p_race_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_race public.races;
  v_team public.teams;
  v_members jsonb;
begin
  if not public.is_race_admin(p_race_id) then
    raise exception 'אין הרשאה להכריז על זוכים במירוץ זה';
  end if;

  select * into v_race from public.races where id = p_race_id;
  if v_race.id is null then
    raise exception 'מירוץ לא נמצא';
  end if;

  if v_race.winner_team_id is not null then
    select * into v_team from public.teams where id = v_race.winner_team_id;
  else
    if not exists (
      select 1 from public.teams t
      where t.race_id = p_race_id
        and exists (select 1 from public.team_stations where team_id = t.id)
        and not exists (
          select 1
          from public.team_stations ts
          left join public.team_progress tp
            on tp.team_id = ts.team_id and tp.station_id = ts.station_id
          where ts.team_id = t.id and tp.completed_at is null
        )
    ) then
      raise exception 'עוד לא סיימה אף קבוצה את המסלול — אין על מי להכריז';
    end if;

    select t.* into v_team
    from public.teams t
    join public.get_leaderboard(p_race_id) lb on lb.team_id = t.id
    where lb.rank = 1;

    if v_team.id is null then
      return jsonb_build_object('winner', null);
    end if;

    update public.races
       set winner_team_id = v_team.id,
           winner_declared_at = now()
     where id = p_race_id;
  end if;

  select coalesce(jsonb_agg(tm.display_name order by tm.display_name), '[]'::jsonb)
    into v_members
  from public.team_members tm where tm.team_id = v_team.id;

  if not v_race.is_test then
    insert into public.hall_of_fame (year, race_id, team_name, team_color, members)
    values (v_race.year, v_race.id, v_team.name, v_team.color, v_members)
    on conflict (year) do update
      set race_id = excluded.race_id,
          team_name = excluded.team_name,
          team_color = excluded.team_color,
          members = excluded.members;
  end if;

  return jsonb_build_object(
    'winner', jsonb_build_object(
      'team_id', v_team.id,
      'name', v_team.name,
      'color', v_team.color,
      'animal', v_team.animal,
      'members', v_members
    )
  );
end;
$$;

notify pgrst, 'reload schema';
