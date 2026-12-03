-- ─────────────────────────────────────────────────────────────
-- רמז לא נפתח לפני שהמירוץ live
--
-- באג: ברגע ששובצו שורות ב-team_stations, get_team_state (0031)
-- החזירה את רמז תחנה 1 גם כש-races.status הוא open. קבוצה שכבר
-- אושרה ראתה את הרמז ב-/team/play לפני «יוצאים לדרך!».
--
-- ⚠️ **ההסתרה בשרת, לא במסך.** הטבלה stations סגורה למשתתפים,
-- אז ה-RPC הזה הוא הערוץ היחיד לרמז. אם הוא ממשיך להחזיר את
-- הטקסט והקליינט רק לא מצייר אותו — הרמז יושב בתשובת הרשת.
--
-- draft / open → state = 'not_started', station = null.
-- finished / archived → אותו מצב התקדמות (finished / clue / …)
-- אבל בלי תוכן תחנה, כדי שמסכי «סיימתם» ו«המירוץ נסגר» ימשיכו
-- לעבוד. live נשאר בדיוק כמו 0031: רמז עכשיו, משימה רק אחרי הגעה.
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
  v_team_json jsonb;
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

  v_team_json := jsonb_build_object(
    'id', v_team.id,
    'name', v_team.name,
    'color', v_team.color,
    'animal', v_team.animal
  );

  -- לפני היציאה לדרך אין רמז, גם אם הסדר כבר שובץ.
  if v_race.status in ('draft', 'open') then
    return jsonb_build_object(
      'team', v_team_json,
      'race', v_race_json,
      'state', 'not_started',
      'station', null
    );
  end if;

  select ts.station_id, ts.position into v_station_id, v_position
  from public.team_stations ts
  left join public.team_progress tp
    on tp.team_id = ts.team_id and tp.station_id = ts.station_id
  where ts.team_id = p_team_id and tp.completed_at is null
  order by ts.position
  limit 1;

  if v_station_id is null then
    return jsonb_build_object(
      'team', v_team_json,
      'race', v_race_json,
      'state', case when exists (select 1 from public.team_stations where team_id = p_team_id)
                    then 'finished' else 'no_stations' end,
      'station', null
    );
  end if;

  select * into v_progress from public.team_progress
  where team_id = p_team_id and station_id = v_station_id;

  v_arrived := v_progress.arrived_at is not null;
  v_state := case
    when not v_arrived then 'clue'
    when v_progress.approval_requested_at is not null then 'awaiting_approval'
    else 'task'
  end;

  -- finished / archived (וכל סטטוס שאינו live): מצב ההתקדמות בלי
  -- רמז, שם, משימה או קואורדינטות.
  if v_race.status is distinct from 'live' then
    return jsonb_build_object(
      'team', v_team_json,
      'race', v_race_json,
      'state', v_state,
      'station', null
    );
  end if;

  select * into v_station from public.stations where id = v_station_id;

  return jsonb_build_object(
    'team', v_team_json,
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

notify pgrst, 'reload schema';
