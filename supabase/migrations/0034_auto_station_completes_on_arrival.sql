-- ─────────────────────────────────────────────────────────────
-- תחנת auto נסגרת ברגע ההגעה
--
-- «מספיק להגיע לתחנה» השאיר את הקבוצה על מסך משימה ריק עם
-- «סיימנו את המשימה». ההגעה וההשלמה חייבות להיות אותה כתיבה:
-- אחרת רענון באמצע משאיר אותן תקועות על תחנה בלי תוכן.
--
-- ⚠️ לא הורץ על הפרודקשן. arrive_at_station הוא גוף 0031
-- (ויתור GPS למירוץ בדיקה) ועוד completed_at כש-completion_type
-- הוא auto. admin_approve, secret_code ו-photo_upload לא משתנים.
-- «פתח ידנית» הוא אותה הגעה בלי GPS — גם שם auto נסגר, כדי
-- שפתיחה ידנית לא תשאיר את המסך הריק.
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
  v_auto boolean;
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

  v_auto := v_station.completion_type = 'auto';

  insert into public.team_progress (team_id, station_id, arrived_at, completed_at)
  values (
    p_team_id,
    v_station.id,
    now(),
    case when v_auto then now() else null end
  )
  on conflict (team_id, station_id) do update
    set arrived_at = coalesce(team_progress.arrived_at, now()),
        completed_at = case
          when v_auto then coalesce(team_progress.completed_at, now())
          else team_progress.completed_at
        end;

  return jsonb_build_object(
    'arrived', true,
    'distance_m', round(v_distance)::int,
    'completed', v_auto
  );
end;
$$;

-- פתיחה ידנית = הגעה בלי GPS. ב-auto גם היא סוגרת את התחנה.
create or replace function public.admin_open_station(p_team_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team_race_admin(p_team_id) then
    raise exception 'אין הרשאה לפתוח משימה לקבוצה זו';
  end if;

  insert into public.team_progress (team_id, station_id, arrived_at)
  values (p_team_id, p_station_id, now())
  on conflict (team_id, station_id) do update
    set arrived_at = coalesce(team_progress.arrived_at, now());

  update public.team_progress tp
     set completed_at = coalesce(tp.completed_at, now())
   where tp.team_id = p_team_id
     and tp.station_id = p_station_id
     and tp.completed_at is null
     and exists (
       select 1 from public.stations s
       where s.id = p_station_id and s.completion_type = 'auto'
     );
end;
$$;

notify pgrst, 'reload schema';
