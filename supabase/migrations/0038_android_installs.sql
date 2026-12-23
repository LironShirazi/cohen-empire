-- ─────────────────────────────────────────────────────────────
-- התקנה באנדרואיד: לרשום גם בלי שנפתח מהאייקון
--
-- 0036 רושמת התקנה רק כשהאפליקציה **נפתחת** כמותקנת. באנדרואיד זה
-- מפספס הרבה: שם התראות עובדות גם מכרום בלי התקנה, ומי שהתקין ממשיך
-- לא פעם לפתוח מהדפדפן — ואז נראה במסך הסטטיסטיקות כמי שלא התקין.
--
-- באנדרואיד (בשונה מ-iOS) הדפדפן כן יודע: האירוע `appinstalled` נורה
-- ברגע ההתקנה, ו-`getInstalledRelatedApps()` עונה מתוך כרום אם כבר
-- מותקן. שני אלה נרשמים עכשיו עם `opened = false` — "הותקן, עוד לא
-- נפתח מהאייקון". פתיחה מהאייקון מעלה ל-`true` ולא יורדת ממנו.
--
-- שורות קיימות הן כולן מפתיחה אמיתית, ולכן ברירת המחדל `true`.
-- ─────────────────────────────────────────────────────────────

alter table public.app_installs
  add column if not exists opened boolean not null default true;

-- החתימה משתנה (פרמטר שלישי) — בלי drop היו שתי גרסאות, וקריאה עם
-- שני פרמטרים הייתה נכשלת על עמימות
drop function if exists public.mark_app_installed(uuid, text);

create or replace function public.mark_app_installed(
  p_visitor_id uuid,
  p_user_agent text default null,
  p_opened boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or p_visitor_id is null then
    return false;
  end if;

  insert into public.app_installs (user_id, visitor_id, user_agent, opened)
  values (v_user, p_visitor_id, left(p_user_agent, 300), coalesce(p_opened, true))
  on conflict (user_id, visitor_id) do update
    set last_seen = now(),
        user_agent = excluded.user_agent,
        -- "נפתח מהאייקון" לא יורד: זיהוי מהדפדפן אחרי פתיחה לא מוחק אותה
        opened = public.app_installs.opened or excluded.opened;

  return true;
end;
$$;

revoke execute on function public.mark_app_installed(uuid, text, boolean) from public, anon;
grant execute on function public.mark_app_installed(uuid, text, boolean) to authenticated;

-- אותו סיכום כמו 0036, ולכל התקנה גם `opened`
create or replace function public.get_device_adoption()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'Asia/Jerusalem';
begin
  if not public.is_owner() then
    raise exception 'רק מנהל-על רשאי לראות את המידע הזה';
  end if;

  return (
    select coalesce(jsonb_agg(t order by t.score desc, t.full_name nulls last), '[]'::jsonb)
    from (
      select
        p.id as user_id,
        p.full_name,
        p.is_owner,
        coalesce(i.devices, '[]'::jsonb) as installs,
        coalesce(s.devices, '[]'::jsonb) as push,
        (i.devices is not null)::int + (s.devices is not null)::int as score
      from public.profiles p
      left join lateral (
        select jsonb_agg(
          jsonb_build_object(
            'user_agent', a.user_agent,
            'opened', a.opened,
            'first_seen', a.first_seen at time zone v_tz,
            'last_seen', a.last_seen at time zone v_tz
          )
          order by a.last_seen desc
        ) as devices
        from public.app_installs a
        where a.user_id = p.id
      ) i on true
      left join lateral (
        select jsonb_agg(
          jsonb_build_object(
            'user_agent', ps.user_agent,
            'stories', ps.notify_stories,
            'mentions', ps.notify_mentions,
            'created_at', ps.created_at at time zone v_tz
          )
          order by ps.created_at desc
        ) as devices
        from public.push_subscriptions ps
        where ps.user_id = p.id
      ) s on true
    ) t
  );
end;
$$;

revoke execute on function public.get_device_adoption() from public, anon;
grant execute on function public.get_device_adoption() to authenticated;
