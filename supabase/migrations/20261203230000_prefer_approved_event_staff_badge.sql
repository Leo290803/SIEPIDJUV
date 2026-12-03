create or replace function siep_private.badge_rows(event_uuid uuid,school_uuid uuid,requested_role text,search text)
returns table(person_id uuid,school_id uuid,role text,role_label text,person_name text,school_name text,photo_id uuid,photo_bucket text,photo_path text)
language sql stable set search_path=pg_catalog as $$
 with approved as (
  select r.* from public.registrations r where r.event_id=event_uuid and r.status='approved' and (school_uuid is null or r.school_id=school_uuid)
 ), eligible as (
  select r.school_id,a.person_id,'athlete'::text as role from approved r join public.registration_athletes a on a.registration_id=r.id where a.active
  union select r.school_id,a.person_id,'staff'::text from approved r join public.registration_staff a on a.registration_id=r.id
  union select d.school_id,d.person_id,'staff'::text from public.staff_event_entries d
   where d.event_id=event_uuid and (school_uuid is null or d.school_id=school_uuid)
  union select r.school_id,sp.person_id,'responsible'::text from approved r join public.school_people sp on sp.school_id=r.school_id where sp.role='responsible' and sp.status='approved' and not sp.archived and sp.user_id is not null
 ), approved_staff as materialized (
  select e.school_id,e.person_id from eligible e
  join public.people p on p.id=e.person_id
  where e.role='staff' and not p.archived
   and exists(select 1 from public.school_people sp where sp.school_id=e.school_id and sp.person_id=e.person_id and sp.role='staff' and sp.status='approved' and not sp.archived)
   and (siep_private.staff_conference_row(p.institution_id,event_uuid,e.school_id,p.id)->>'status')='approved'
 )
 select p.id,s.id,e.role,case e.role when 'athlete' then 'Atleta' when 'staff' then coalesce(nullif(siep_private.badge_dynamic_data(event_uuid,s.id,p.id,e.role)->>'functions',''),'Comissão técnica') else 'Responsável escolar' end,p.full_name,s.name,f.id,f.bucket_id,f.object_path
 from eligible e join public.people p on p.id=e.person_id join public.schools s on s.id=e.school_id and s.institution_id=p.institution_id and not s.archived
 left join approved_staff staff on staff.school_id=s.id and staff.person_id=p.id
 left join public.person_photos f on f.person_id=p.id and f.is_current and f.status='uploaded'
 where not p.archived and (requested_role is null or e.role=requested_role) and exists(select 1 from public.school_people sp where sp.school_id=s.id and sp.person_id=p.id and sp.role=e.role and sp.status='approved' and not sp.archived)
 and case when e.role='staff' then staff.person_id is not null
          when e.role='responsible' then staff.person_id is null else true end
 and (coalesce(search,'')='' or strpos(siep_private.report_text(p.full_name||' '||s.name),siep_private.report_text(search))>0)
$$;

create or replace function public.siep_badge_readiness_page(
 p_event_id uuid,p_school_id uuid,p_role text default null,p_query text default '',
 p_offset integer default 0,p_limit integer default 25
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
 selected_event public.events;
 selected_school public.schools;
 result jsonb;
begin
 select * into selected_event from public.events where id=p_event_id;
 perform siep_private.require_staff(selected_event.institution_id);
 select * into selected_school from public.schools where id=p_school_id and institution_id=selected_event.institution_id;
 if not found then raise exception 'Selecione uma escola da instituição' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000
  or length(p_query)>200 or (p_role is not null and p_role not in ('athlete','staff','responsible')) then
  raise exception 'Consulta inválida' using errcode='22023';
 end if;
 with registrations as materialized (
  select id,status from public.registrations
  where institution_id=selected_event.institution_id and event_id=p_event_id and school_id=p_school_id
   and status in ('draft','submitted','correction_requested','approved')
 ), athletes as (
  select a.person_id,case
   when bool_or(r.status='approved') then 'approved'
   when bool_or(r.status='correction_requested') then 'correction_requested'
   when bool_or(r.status='submitted') then 'submitted'
   else 'draft' end as registration_status
  from registrations r join public.registration_athletes a on a.registration_id=r.id and a.active
  group by a.person_id
 ), candidates as (
  select person_id,'athlete'::text as role,registration_status from athletes
  union all
  select sp.person_id,sp.role,null
  from public.school_people sp
  where sp.institution_id=selected_event.institution_id and sp.school_id=p_school_id and sp.status='approved' and not sp.archived
   and (sp.role='staff' or (sp.role='responsible' and sp.user_id is not null and exists(select 1 from registrations)))
 ), eligible as materialized (
  select * from siep_private.badge_rows(p_event_id,p_school_id,null,p_query)
 ), matching as materialized (
  select c.*,p.full_name as person_name
  from candidates c join public.people p on p.id=c.person_id and p.institution_id=selected_event.institution_id and not p.archived
  where (p_role is null or c.role=p_role)
   and (c.role<>'responsible' or not exists(select 1 from eligible e where e.person_id=c.person_id and e.role='staff'))
   and (coalesce(p_query,'')='' or strpos(siep_private.report_text(p.full_name||' '||selected_school.name),siep_private.report_text(p_query))>0)
 ), page as (
  select * from matching order by person_name,role,person_id offset p_offset limit p_limit
 ), details as (
  select p.person_id,p.person_name,p.role,
   array_remove(array[
    case when selected_event.status='archived' then 'event_archived' when selected_school.archived then 'school_archived' end,
    case when e.person_id is not null then null
     when p.role='athlete' then case p.registration_status
      when 'draft' then 'registration_draft'
      when 'correction_requested' then 'registration_correction'
      when 'submitted' then 'registration_approval'
      else 'inactive_link' end
     when p.role='staff' then case staff.review->>'status'
      when 'approved' then 'registration_approval'
      when 'correction_requested' then 'staff_correction'
      when 'rejected' then 'staff_rejected'
      when 'pending' then case when staff.review->>'active'='false' then 'inactive_link' else 'staff_review' end
      else 'staff_not_submitted' end
     else 'registration_approval' end,
    case when not exists(select 1 from public.person_photos f where f.institution_id=selected_event.institution_id
      and f.person_id=p.person_id and f.is_current and f.status='uploaded') then 'photo' end
   ],null) as reasons
  from page p left join eligible e on e.person_id=p.person_id and e.role=p.role
  left join lateral (
   select case when p.role='staff' and e.person_id is null
     then siep_private.staff_conference_row(selected_event.institution_id,p_event_id,p_school_id,p.person_id) end as review
  ) staff on true
 )
 select jsonb_build_object('total',(select count(*) from matching),
  'rows',coalesce((select jsonb_agg(to_jsonb(d) order by person_name,role,person_id) from details d),'[]'))
 into result;
 return result;
end $$;

