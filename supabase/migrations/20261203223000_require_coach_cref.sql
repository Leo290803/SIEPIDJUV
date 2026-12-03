create or replace function public.siep_save_connected_person(p_institution_id uuid,p_school_id uuid,p_role text,p_data jsonb,p_link_id uuid default null,p_create_id uuid default null,p_expected_version bigint default null,p_event_id uuid default null,p_category_ids uuid[] default null,p_additional_data jsonb default '{}',p_expected_person_updated_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare person public.people; link public.school_people; person_uuid uuid; profile jsonb; identity_changed boolean;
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
 if p_event_id is not null then profile:=public.siep_save_participation(p_event_id,p_school_id,person_uuid,p_category_ids,p_additional_data,false); end if;
 return jsonb_build_object('person_id',person_uuid,'link_id',link.id,'version',link.version,'participation',profile);
end $$;
