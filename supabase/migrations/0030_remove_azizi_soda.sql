-- ─────────────────────────────────────────────────────────────
-- הסרת שני עלים מצמרת העץ: "עזיזי" ו"סודה".
--
-- הם נוספו מהאפליקציה ולא מה-seed של 0010, ולכן מזוהים לפי שם.
-- ההורות היא `on delete restrict` (0010), ולכן עלה בצמרת עם ילדים
-- לא נמחק מהממשק. כאן מנתקים קודם את הילדים (father_id/mother_id),
-- ובני זוג מתנתקים לבד (`partner_id` הוא `set null`).
--
-- בטוח להרצה: אם יש יותר מעלה אחד שמתאים לשם — עוצרים בלי לגעת
-- בכלום, כדי לא למחוק בטעות בן משפחה אחר.
-- ─────────────────────────────────────────────────────────────
do $$
declare
  v_ids uuid[];
  v_name text;
  v_match uuid[];
begin
  foreach v_name in array array['עזיזי', 'סודה'] loop
    select coalesce(array_agg(id), '{}') into v_match
      from public.family_members
      where name like '%' || v_name || '%';

    if cardinality(v_match) > 1 then
      raise exception 'נמצאו % עלים עם השם "%" — לא נמחק כלום', cardinality(v_match), v_name;
    end if;

    if cardinality(v_match) = 0 then
      raise notice 'לא נמצא עלה עם השם "%" — מדלגים', v_name;
    end if;

    v_ids := coalesce(v_ids, '{}') || v_match;
  end loop;

  if cardinality(v_ids) = 0 then
    return;
  end if;

  update public.family_members set father_id = null where father_id = any (v_ids);
  update public.family_members set mother_id = null where mother_id = any (v_ids);
  delete from public.family_members where id = any (v_ids);
end $$;
