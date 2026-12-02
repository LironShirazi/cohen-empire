-- ─────────────────────────────────────────────────────────────
-- מפת המנהל: מיקום לכל שחקן, לא רק לכל קבוצה
--
-- עד כאן `team_locations` (0008) שמרה שורה אחת לקבוצה, וכל דיווח
-- דרס את הקודם — שני הורים מאותה קבוצה שהתפצלו לשני רחובות נראו
-- כעיגול אחד שקופץ ביניהם. המנהל צריך לראות **כל שחקן**, ובלחיצה
-- לדעת מי הוא.
--
-- **עדיין לא שובל**: שורה אחת לכל (קבוצה, שחקן) — המיקום האחרון שלו.
-- `team_locations` נשארת ומתעדכנת כמו קודם (תאימות לאחור; היא גם
-- "המיקום האחרון של הקבוצה" אם מישהו ירצה אותו).
--
-- ⚠️ כמו 0008: **הטבלה לא משתתפת בשום החלטת משחק.** פתיחת משימה
-- נשענת רק על `arrive_at_station` (docs/02 §3.1).
-- ─────────────────────────────────────────────────────────────

create table if not exists public.member_locations (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy_m double precision,
  updated_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.member_locations enable row level security;

-- קריאה: המנהל התורן (ומנהל-על, דרך is_team_race_admin — 0018) בלבד.
-- אותו נימוק כמו 0008: משתתף שרואה איפה כולם הורג את המתח.
drop policy if exists member_locations_read_admin on public.member_locations;
create policy member_locations_read_admin on public.member_locations
  for select to authenticated
  using (public.is_team_race_admin(team_id));

-- אין מדיניות INSERT/UPDATE: הכתיבה רק דרך report_team_location,
-- כדי ש-user_id ו-updated_at יהיו אמינים.

-- מי שדיווח אחרון לפני המיגרציה — כדי שהמפה לא תתרוקן ברגע ההחלה
insert into public.member_locations (team_id, user_id, lat, lng, accuracy_m, updated_at)
select team_id, reported_by, lat, lng, accuracy_m, updated_at
from public.team_locations
where reported_by is not null
on conflict (team_id, user_id) do nothing;

create or replace function public.report_team_location(
  p_team_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not public.is_team_member(p_team_id) then
    raise exception 'אפשר לדווח מיקום רק לקבוצה שאתם חברים בה';
  end if;

  insert into public.team_locations (
    team_id, lat, lng, accuracy_m, reported_by, updated_at
  )
  values (p_team_id, p_lat, p_lng, p_accuracy_m, v_uid, now())
  on conflict (team_id) do update
    set lat = excluded.lat,
        lng = excluded.lng,
        accuracy_m = excluded.accuracy_m,
        reported_by = excluded.reported_by,
        updated_at = now();

  insert into public.member_locations (
    team_id, user_id, lat, lng, accuracy_m, updated_at
  )
  values (p_team_id, v_uid, p_lat, p_lng, p_accuracy_m, now())
  on conflict (team_id, user_id) do update
    set lat = excluded.lat,
        lng = excluded.lng,
        accuracy_m = excluded.accuracy_m,
        updated_at = now();
end;
$$;

revoke execute on function
  public.report_team_location(uuid, double precision, double precision, double precision)
  from public, anon;
grant execute on function
  public.report_team_location(uuid, double precision, double precision, double precision)
  to authenticated;
