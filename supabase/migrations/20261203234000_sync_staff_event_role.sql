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
    and (entry.person_id is null or coalesce(role.enabled and (e.status<>'open' or role.name=sp.position),false)),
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

create or replace function public.siep_save_connected_person(p_institution_id uuid,p_school_id uuid,p_role text,p_data jsonb,p_link_id uuid default null,p_create_id uuid default null,p_expected_version bigint default null,p_event_id uuid default null,p_category_ids uuid[] default null,p_additional_data jsonb default '{}',p_expected_person_updated_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare person public.people; link public.school_people; person_uuid uuid; profile jsonb; identity_changed boolean;
 changing_role boolean; affected record; current_review record; candidate jsonb;
 approved_events uuid[]; registration_uuid uuid;
begin
 perform siep_private.require_school(p_institution_id,p_school_id);
 if p_role is null or p_role not in ('athlete','staff','responsible') then raise exception 'Papel inválido' using errcode='23514'; end if;
 if p_role='staff'
  and translate(lower(btrim(p_data->>'position', E' \t\r\n')), 'éÉ', 'ee')='tecnico'
  and coalesce(p_data->>'professional_registration','') !~ '[^[:space:]]' then
  raise exception 'Informe o CREF para a função Técnico.' using errcode='23514';
 end if;
 if p_role='responsible' then perform siep_private.require_staff(p_institution_id); end if;
 if p_event_id is not null then
  perform 1 from public.events where id=p_event_id and institution_id=p_institution_id for update;
  if not found or p_role<>'athlete' then raise exception 'Evento indisponível' using errcode='23514'; end if;
 end if;
 if p_link_id is not null then
  select * into link from public.school_people where id=p_link_id and institution_id=p_institution_id and school_id=p_school_id and role=p_role;
  if not found then raise exception 'Vínculo indisponível; não altere a escola de um cadastro existente' using errcode='42501'; end if;
  if p_role='staff' and link.position is distinct from p_data->>'position' then
   perform 1 from public.events e where e.institution_id=p_institution_id and e.status='open'
    and (exists(select 1 from public.staff_event_entries d where d.event_id=e.id and d.school_id=p_school_id and d.person_id=link.person_id and d.withdrawn_at is null)
      or exists(select 1 from public.registration_staff rs join public.registrations r on r.id=rs.registration_id
        where rs.event_id=e.id and rs.school_id=p_school_id and rs.person_id=link.person_id and r.status not in ('cancelled','rejected')))
    order by e.id for update;
  end if;
  select * into strict person from public.people where id=link.person_id for update;
  select * into strict link from public.school_people where id=link.id for update;
  if p_expected_version is null or link.version<>p_expected_version then raise exception 'Cadastro alterado; recarregue' using errcode='40001'; end if;
 else
  select * into person from public.people where institution_id=p_institution_id and cpf=regexp_replace(p_data->>'cpf','[^0-9]','','g') for update;
  if found then
   if not siep_private.can_person(p_institution_id,person.id) then raise exception 'CPF já cadastrado; solicite revisão à secretaria' using errcode='23514'; end if;
   if (person.full_name,person.birth_date,person.gender) is distinct from (btrim(p_data->>'full_name'),(p_data->>'birth_date')::date,p_data->>'gender') then raise exception 'CPF existente com dados diferentes; edite a identidade já cadastrada' using errcode='23514'; end if;
   select * into link from public.school_people where institution_id=p_institution_id and school_id=p_school_id and person_id=person.id and role=p_role;
   if found then
    if p_create_id is null or p_create_id<>person.id then raise exception 'Já existe este cadastro nesta escola; abra Editar' using errcode='23505'; end if;
   elsif p_role='responsible' then
    insert into public.school_people(institution_id,school_id,person_id,role,status) values(p_institution_id,p_school_id,person.id,p_role,'pending') returning * into link;
   else
    perform public.siep_link_person(p_institution_id,p_school_id,person.id,p_role);
    select * into strict link from public.school_people where institution_id=p_institution_id and school_id=p_school_id and person_id=person.id and role=p_role;
   end if;
  else
   insert into public.people(id,institution_id,full_name,birth_date,cpf,gender,contact) values(coalesce(p_create_id,gen_random_uuid()),p_institution_id,btrim(p_data->>'full_name'),(p_data->>'birth_date')::date,regexp_replace(p_data->>'cpf','[^0-9]','','g'),p_data->>'gender',coalesce(p_data->'contact','{}')) returning * into person;
   insert into public.school_people(institution_id,school_id,person_id,role,status) values(p_institution_id,p_school_id,person.id,p_role,case when p_role='responsible' then 'pending' else 'approved' end) returning * into link;
  end if;
 end if;
 if p_role in ('athlete','staff') and link.status<>'approved' then raise exception 'Vínculo encerrado; solicite análise da secretaria antes de reativar' using errcode='23514'; end if;
 person_uuid:=person.id;
 identity_changed:=(person.full_name,person.birth_date,person.cpf,person.gender,person.contact) is distinct from (btrim(p_data->>'full_name'),(p_data->>'birth_date')::date,regexp_replace(p_data->>'cpf','[^0-9]','','g'),p_data->>'gender',coalesce(p_data->'contact','{}'));
 changing_role:=p_role='staff' and p_link_id is not null and link.position is distinct from p_data->>'position';
 if changing_role and not identity_changed then
  select array_agg(e.id) into approved_events
  from public.events e
  join public.staff_event_reviews rv on rv.event_id=e.id and rv.school_id=p_school_id and rv.person_id=person_uuid
  where e.institution_id=p_institution_id and e.status='open' and rv.status='approved'
   and (siep_private.staff_conference_row(p_institution_id,e.id,p_school_id,person_uuid)->>'status')='approved';
 end if;
 if identity_changed then
  if p_link_id is not null and person.updated_at is distinct from p_expected_person_updated_at then raise exception 'Identidade alterada; recarregue o cadastro' using errcode='40001'; end if;
  if exists(select 1 from public.registration_staff rs join public.registrations r on r.id=rs.registration_id where rs.person_id=person_uuid and r.status in ('submitted','approved')) then raise exception 'Profissional em inscrição enviada; solicite correção antes de editar' using errcode='23514'; end if;
  perform public.siep_save_person(p_institution_id,p_school_id,p_role,p_data||jsonb_build_object('archived',person.archived),person_uuid);
 end if;
 if coalesce((p_data->>'archived')::boolean,false) and (
  exists(select 1 from public.registration_athletes ra join public.registrations r on r.id=ra.registration_id where ra.person_id=person_uuid and r.school_id=p_school_id and r.status in ('submitted','approved')) or
  exists(select 1 from public.registration_staff rs join public.registrations r on r.id=rs.registration_id where rs.person_id=person_uuid and r.school_id=p_school_id and r.status in ('submitted','approved'))
 ) then raise exception 'Cadastro em inscrição enviada; solicite correção antes de arquivar' using errcode='23514'; end if;
 update public.school_people set position=p_data->>'position',professional_registration=p_data->>'professional_registration',archived=coalesce((p_data->>'archived')::boolean,false) where id=link.id returning * into link;
 if changing_role then
  for affected in
   select e.id,role.id as role_id from public.events e
   left join public.event_staff_roles role on role.event_id=e.id and role.enabled and role.name=link.position
   where e.institution_id=p_institution_id and e.status='open'
    and (exists(select 1 from public.staff_event_entries d where d.event_id=e.id and d.school_id=p_school_id and d.person_id=person_uuid and d.withdrawn_at is null)
      or exists(select 1 from public.registration_staff rs join public.registrations r on r.id=rs.registration_id
        where rs.event_id=e.id and rs.school_id=p_school_id and rs.person_id=person_uuid and r.status not in ('cancelled','rejected')))
   order by e.id
  loop
   if affected.role_id is null then
    raise exception 'A função escolhida precisa estar habilitada nos eventos abertos em que o profissional está inscrito.' using errcode='23514';
   end if;
   update public.staff_event_entries set staff_role_id=affected.role_id,submission_revision=submission_revision+1
    where event_id=affected.id and school_id=p_school_id and person_id=person_uuid
     and withdrawn_at is null and staff_role_id is distinct from affected.role_id;
   for registration_uuid in
    update public.registration_staff rs set staff_role_id=affected.role_id
    from public.registrations r where rs.registration_id=r.id and rs.event_id=affected.id
     and rs.school_id=p_school_id and rs.person_id=person_uuid and r.status not in ('cancelled','rejected')
     and rs.staff_role_id is distinct from affected.role_id
    returning rs.registration_id
   loop
    update public.registrations set revision=revision+1,updated_at=now(),updated_by=auth.uid() where id=registration_uuid;
    perform siep_private.record_registration(registration_uuid);
   end loop;
   if affected.id=any(approved_events) then
    candidate:=siep_private.staff_conference_candidate(p_institution_id,affected.id,p_school_id,person_uuid);
    if (candidate->>'active')::boolean then
     update public.staff_event_reviews set fingerprint=siep_private.staff_conference_fingerprint(candidate),revision=revision+1
      where event_id=affected.id and school_id=p_school_id and person_id=person_uuid and status='approved'
      returning id,revision into current_review;
     if found then
      insert into public.staff_event_review_history(review_id,institution_id,school_id,revision,status,reason,snapshot,actor_user_id)
      values(current_review.id,p_institution_id,p_school_id,current_review.revision,'approved',
       'Função atualizada no cadastro, com a conferência anterior mantida.',candidate,auth.uid());
     end if;
    end if;
   end if;
  end loop;
 end if;
 if p_event_id is not null then profile:=public.siep_save_participation(p_event_id,p_school_id,person_uuid,p_category_ids,p_additional_data,false); end if;
 return jsonb_build_object('person_id',person_uuid,'link_id',link.id,'version',link.version,'participation',profile);
end $$;
