alter table public.staff_event_entries add column withdrawn_at timestamptz;

create or replace function siep_private.staff_conference_candidate(tenant uuid,ev uuid,school uuid,person uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 with legacy as (
  select a.registration_id,sr.id,sr.name
  from public.registration_staff a join public.event_staff_roles sr on sr.id=a.staff_role_id
  where a.institution_id=tenant and a.event_id=ev and a.school_id=school and a.person_id=person
 )
 select jsonb_build_object(
  'event_id',ev,'school_id',school,'person_id',person,'event_name',e.name,'school_name',s.name,
  'person',to_jsonb(p),'link_id',sp.id,
  'active',not p.archived and not sp.archived and sp.status='approved' and not s.archived
    and (entry.person_id is null or coalesce(role.enabled and role.name=sp.position,false)),
  'photo',(select jsonb_build_object('id',f.id,'bucket',f.bucket_id,'objectPath',f.object_path,'name',f.original_name)
   from public.person_photos f where f.institution_id=tenant and f.person_id=person and f.is_current and f.status='uploaded'),
  'roles',case when entry.person_id is not null then jsonb_build_array(jsonb_build_object('id',role.id,'name',role.name))
   else (select coalesce(jsonb_agg(x order by x->>'name'),'[]') from
    (select distinct jsonb_build_object('id',id,'name',name) x from legacy) roles) end,
  'registration_count',(select count(distinct registration_id) from legacy)
 ) || case when entry.person_id is null then '{}'::jsonb
      else jsonb_build_object('direct_entry',true,'submission_revision',entry.submission_revision) end
 from public.people p
 join public.school_people sp on sp.institution_id=p.institution_id and sp.person_id=p.id and sp.role='staff' and sp.school_id=school
 join public.events e on e.institution_id=tenant and e.id=ev
 join public.schools s on s.institution_id=tenant and s.id=school
 left join public.staff_event_entries entry on entry.institution_id=tenant and entry.event_id=ev and entry.school_id=school and entry.person_id=person
 left join public.event_staff_roles role on role.id=entry.staff_role_id
 where p.institution_id=tenant and p.id=person and entry.withdrawn_at is null and (entry.person_id is not null or exists(select 1 from legacy));
$$;

create or replace function public.siep_submit_staff_event(p_institution_id uuid,p_event_id uuid,p_school_id uuid,p_person_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 role_id uuid;
 entry public.staff_event_entries;
 previous_status text;
begin
 perform siep_private.require_school(p_institution_id,p_school_id);
 perform pg_advisory_xact_lock(hashtextextended(p_institution_id::text||':'||p_event_id||':'||p_school_id||':'||p_person_id,0));
 perform 1 from public.events where institution_id=p_institution_id and id=p_event_id and status='open' for share;
 if not found then raise exception 'Selecione um evento com inscrições abertas' using errcode='23514';end if;
 select f.id into role_id from public.school_people sp
 join public.people p on p.institution_id=sp.institution_id and p.id=sp.person_id and not p.archived
 join public.schools s on s.institution_id=sp.institution_id and s.id=sp.school_id and not s.archived
 join public.event_staff_roles f on f.institution_id=sp.institution_id and f.event_id=p_event_id and f.enabled and f.name=sp.position
 where sp.institution_id=p_institution_id and sp.school_id=p_school_id and sp.person_id=p_person_id and sp.role='staff'
  and sp.status='approved' and not sp.archived
 for share of sp,p,s,f;
 if role_id is null then raise exception 'O profissional precisa estar ativo na escola e ter uma função habilitada no evento' using errcode='23514';end if;
 select * into entry from public.staff_event_entries where institution_id=p_institution_id and event_id=p_event_id
  and school_id=p_school_id and person_id=p_person_id;
 if found then
  previous_status:=siep_private.staff_conference_row(p_institution_id,p_event_id,p_school_id,p_person_id)->>'status';
  if entry.withdrawn_at is not null or entry.staff_role_id is distinct from role_id or previous_status in ('correction_requested','rejected') then
   update public.staff_event_entries set staff_role_id=role_id,submission_revision=submission_revision+1,
    submitted_by=auth.uid(),submitted_at=now(),withdrawn_at=null
   where institution_id=p_institution_id and event_id=p_event_id and school_id=p_school_id and person_id=p_person_id;
  end if;
 else
  insert into public.staff_event_entries(institution_id,event_id,school_id,person_id,staff_role_id,submitted_by)
  values(p_institution_id,p_event_id,p_school_id,p_person_id,role_id,auth.uid());
 end if;
 return jsonb_build_object('status',siep_private.staff_conference_row(p_institution_id,p_event_id,p_school_id,p_person_id)->>'status');
end $$;

create or replace function public.siep_staff_event_status(p_institution_id uuid,p_event_id uuid,p_school_id uuid,p_people uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 perform siep_private.require_school(p_institution_id,p_school_id);
 if cardinality(p_people)>100 then raise exception 'Consulta inválida' using errcode='22023';end if;
 return (select coalesce(jsonb_object_agg(person_id,siep_private.staff_conference_row(
   p_institution_id,p_event_id,p_school_id,person_id)->>'status'),'{}')
  from public.staff_event_entries where institution_id=p_institution_id and event_id=p_event_id
   and school_id=p_school_id and person_id=any(p_people) and withdrawn_at is null);
end $$;

create function public.siep_withdraw_staff_event(
 p_institution_id uuid,p_event_id uuid,p_school_id uuid,p_person_id uuid
) returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform siep_private.require_school(p_institution_id,p_school_id);
 perform pg_advisory_xact_lock(hashtextextended(p_institution_id::text||':'||p_event_id||':'||p_school_id||':'||p_person_id,0));
 perform 1 from public.events
 where institution_id=p_institution_id and id=p_event_id and status<>'archived' for update;
 if not found then raise exception 'Evento indisponível para retirada.' using errcode='23514';end if;

 update public.staff_event_entries set withdrawn_at=now()
 where institution_id=p_institution_id and event_id=p_event_id and school_id=p_school_id
   and person_id=p_person_id and withdrawn_at is null;
 if not found then
  if exists(select 1 from public.staff_event_entries where institution_id=p_institution_id
    and event_id=p_event_id and school_id=p_school_id and person_id=p_person_id) then return;end if;
  raise exception 'Inscrição da comissão técnica não encontrada.' using errcode='P0002';
 end if;

 update public.event_badges set is_current=false
 where institution_id=p_institution_id and event_id=p_event_id and school_id=p_school_id
   and person_id=p_person_id and role='staff' and is_current;
end $$;

revoke all on function public.siep_withdraw_staff_event(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.siep_withdraw_staff_event(uuid,uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
