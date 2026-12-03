-- ─────────────────────────────────────────────────────────────
-- העברה לתחנה הבאה + סיבת דחייה
--
-- ⚠️ לא הורץ על הפרודקשן, ולא נוגע בנתוני מירוץ 2027.
--
-- «העבר לתחנה הבאה» סוגר את התחנה הנוכחית של קבוצה גם בלי הגעה,
-- קוד, תמונה או בקשת אישור. רק מנהל תורן (או מנהל-על), ורק
-- במירוץ live. לחיצה כפולה על אותה תחנה לא מדלגת על הבאה.
--
-- «עוד לא» שומר הערה אופציונלית. NULL = לא נדחתה, '' = נדחתה בלי
-- הערה, טקסט = מה שהמנהל כתב. נמחקת בבקשה הבאה, באישור ובדילוג.
-- ─────────────────────────────────────────────────────────────

alter table public.team_progress
  add column if not exists rejection_reason text;

comment on column public.team_progress.rejection_reason is
  'NULL = לא נדחתה. מחרוזת ריקה = המנהל ביקש לנסות שוב בלי הערה. אחרת ההערה.';

-- ─────────────────────────────────────────────────────────────
-- admin_decide_station — ארגומנט רשות להערה בדחייה.
-- החתימה הישנה (בלי ההערה) יורדת כדי ש-PostgREST לא יתבלבל
-- בין שתי העמסות.
-- ─────────────────────────────────────────────────────────────

drop function if exists public.admin_decide_station(uuid, uuid, boolean);

create or replace function public.admin_decide_station(
  p_team_id uuid,
  p_station_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team_race_admin(p_team_id) then
    raise exception 'אין הרשאה לאשר משימות לקבוצה זו';
  end if;

  if p_approve then
    update public.team_progress
    set completed_at = now(),
        approved_by = (select auth.uid()),
        approval_requested_at = null,
        rejection_reason = null
    where team_id = p_team_id
      and station_id = p_station_id
      and completed_at is null;
  else
    update public.team_progress
    set approval_requested_at = null,
        rejection_reason = coalesce(left(nullif(btrim(p_reason), ''), 200), '')
    where team_id = p_team_id
      and station_id = p_station_id
      and completed_at is null;
  end if;
end;
$$;

revoke execute on function public.admin_decide_station(uuid, uuid, boolean, text)
  from public, anon;
grant execute on function public.admin_decide_station(uuid, uuid, boolean, text)
  to authenticated;

-- ─────────────────────────────────────────────────────────────
-- complete_station — כמו 0003, ובקשת אישור חדשה מוחקת דחייה קודמת.
-- ─────────────────────────────────────────────────────────────

create or replace function public.complete_station(
  p_team_id uuid,
  p_secret_code text default null,
  p_proof_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_station public.stations;
  v_progress public.team_progress;
begin
  if not public.is_team_member(p_team_id) then
    raise exception 'אין הרשאה — לא חבר בקבוצה זו';
  end if;

  if not exists (
    select 1 from public.teams t
    join public.races r on r.id = t.race_id
    where t.id = p_team_id and r.status = 'live'
  ) then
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

  select * into v_progress from public.team_progress
  where team_id = p_team_id and station_id = v_station.id;

  if v_progress.arrived_at is null then
    raise exception 'עוד לא הגעתם לתחנה';
  end if;

  case v_station.completion_type
    when 'auto' then
      update public.team_progress set completed_at = now()
      where team_id = p_team_id and station_id = v_station.id;

    when 'secret_code' then
      if v_station.secret_code is null
         or upper(btrim(coalesce(p_secret_code, ''))) <> upper(btrim(v_station.secret_code)) then
        return jsonb_build_object('ok', false, 'error', 'הקוד לא נכון');
      end if;
      update public.team_progress set completed_at = now()
      where team_id = p_team_id and station_id = v_station.id;

    when 'photo_upload' then
      if coalesce(btrim(p_proof_url), '') = '' then
        return jsonb_build_object('ok', false, 'error', 'צריך להעלות תמונה');
      end if;
      update public.team_progress set completed_at = now(), proof_url = p_proof_url
      where team_id = p_team_id and station_id = v_station.id;

    when 'admin_approve' then
      update public.team_progress
      set approval_requested_at = now(),
          proof_url = coalesce(p_proof_url, proof_url),
          rejection_reason = null
      where team_id = p_team_id and station_id = v_station.id;
      return jsonb_build_object('ok', true, 'awaiting_approval', true);
    else
      raise exception 'סוג השלמה לא מוכר: %', v_station.completion_type;
  end case;

  return jsonb_build_object('ok', true, 'awaiting_approval', false);
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- admin_skip_station — סגירת התחנה הנוכחית בלי תנאי השלמה.
-- ─────────────────────────────────────────────────────────────

create or replace function public.admin_skip_station(
  p_team_id uuid,
  p_station_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current uuid;
  v_completed timestamptz;
begin
  if not public.is_team_race_admin(p_team_id) then
    raise exception 'אין הרשאה להעביר תחנה לקבוצה זו';
  end if;

  if not exists (
    select 1 from public.teams t
    join public.races r on r.id = t.race_id
    where t.id = p_team_id and r.status = 'live'
  ) then
    raise exception 'המירוץ לא פעיל';
  end if;

  if not exists (
    select 1 from public.team_stations
    where team_id = p_team_id and station_id = p_station_id
  ) then
    raise exception 'התחנה לא במסלול של הקבוצה';
  end if;

  select completed_at into v_completed
  from public.team_progress
  where team_id = p_team_id and station_id = p_station_id;

  -- לחיצה שנייה על אותה תחנה: כבר נסגרה, לא נוגעים באה.
  if v_completed is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select ts.station_id into v_current
  from public.team_stations ts
  left join public.team_progress tp
    on tp.team_id = ts.team_id and tp.station_id = ts.station_id
  where ts.team_id = p_team_id and tp.completed_at is null
  order by ts.position
  limit 1;

  if v_current is distinct from p_station_id then
    raise exception 'זו לא התחנה הנוכחית של הקבוצה';
  end if;

  insert into public.team_progress (
    team_id, station_id, arrived_at, completed_at, approved_by,
    approval_requested_at, rejection_reason
  ) values (
    p_team_id, p_station_id, now(), now(), (select auth.uid()), null, null
  )
  on conflict (team_id, station_id) do update
    set arrived_at = coalesce(public.team_progress.arrived_at, now()),
        completed_at = coalesce(public.team_progress.completed_at, now()),
        approved_by = coalesce(public.team_progress.approved_by, (select auth.uid())),
        approval_requested_at = null,
        rejection_reason = null;

  return jsonb_build_object('ok', true, 'already', false);
end;
$$;

revoke execute on function public.admin_skip_station(uuid, uuid) from public, anon;
grant execute on function public.admin_skip_station(uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- get_team_state — כמו 0033, ומוסיף rejection_reason לתחנה הנוכחית.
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

  v_show_distance := v_race.show_distance or v_is_admin;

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
    'proof_url', v_progress.proof_url,
    'rejection_reason', v_progress.rejection_reason
  );
end;
$$;

notify pgrst, 'reload schema';
