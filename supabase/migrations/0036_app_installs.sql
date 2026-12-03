-- ─────────────────────────────────────────────────────────────
-- מי הוסיף את האפליקציה למסך הבית, ולמי פועלות התראות
--
-- התראות כבר ידועות לשרת (`push_subscriptions`, 0028/0029), אבל
-- התקנה למסך הבית לא נרשמה בשום מקום: לדפדפן אין אירוע "הותקן" אמין
-- (`appinstalled` לא קיים ב-iOS בכלל). מה שכן אפשר לדעת הוא שהאפליקציה
-- **רצה עכשיו כאפליקציה מותקנת** (`display-mode: standalone`). לכן
-- `app_installs` נכתבת מתוך האפליקציה המותקנת עצמה, בכל פתיחה —
-- וזה גם אומר שמי שהתקין לפני המיגרציה יופיע רק אחרי שיפתח אותה שוב.
--
-- שורה = (משתמש, מכשיר). ב-iOS ל-PWA יש אחסון נפרד מספארי, ולכן
-- ה-`visitor_id` שם שונה מזה של ספארי באותו טלפון — זה בסדר: השורה
-- מתארת את האפליקציה המותקנת, לא את הטלפון.
--
-- ⚠️ כמו `page_views` (0020): אין מדיניות ואין grant. כתיבה רק דרך
-- `mark_app_installed` (המשתמש מהסשן), קריאה רק דרך
-- `get_device_adoption` — מנהל-על בלבד.
-- ─────────────────────────────────────────────────────────────

create table if not exists public.app_installs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  visitor_id uuid not null,
  user_agent text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, visitor_id)
);

alter table public.app_installs enable row level security;
revoke all on public.app_installs from anon, authenticated;

-- מחזירה true כשנרשם (יש משתמש מחובר), כדי שהקליינט ידע שאין צורך
-- לנסות שוב באותו סשן. בלי משתמש — false ולא שגיאה: PWA ב-iOS נפתח
-- בפעם הראשונה לא מחובר, וזה לא כשל.
create or replace function public.mark_app_installed(
  p_visitor_id uuid,
  p_user_agent text default null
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

  insert into public.app_installs (user_id, visitor_id, user_agent)
  values (v_user, p_visitor_id, left(p_user_agent, 300))
  on conflict (user_id, visitor_id) do update
    set last_seen = now(),
        user_agent = excluded.user_agent;

  return true;
end;
$$;

revoke execute on function public.mark_app_installed(uuid, text) from public, anon;
grant execute on function public.mark_app_installed(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- הסיכום למנהל-על: כל בן משפחה שאי פעם התחבר, ולכל אחד המכשירים
-- שבהם האפליקציה מותקנת והמכשירים שבהם פועלות התראות (עם שני
-- המתגים של 0029). ה-`endpoint` וה-מפתחות לא יוצאים מכאן — רק
-- ה-user agent, שממנו המסך גוזר "אייפון / אנדרואיד / מחשב".
--
-- הזמנים חוזרים בשעון ירושלים **בלי אזור זמן**, כמו `get_app_stats`.
-- ─────────────────────────────────────────────────────────────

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
