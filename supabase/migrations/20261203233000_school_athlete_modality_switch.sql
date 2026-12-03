create or replace function public.siep_save_person(p_institution_id uuid,p_school_id uuid,p_role text,p_data jsonb,p_person_id uuid default null) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare person_uuid uuid; old_person public.people;
begin
 perform siep_private.require_school(p_institution_id,p_school_id);
 if p_role is null or p_role not in ('athlete','staff','responsible') then raise exception 'Papel inválido' using errcode='23514'; end if;
 if p_role='responsible' then perform siep_private.require_staff(p_institution_id); end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Dados de pessoa inválidos' using errcode='23514'; end if;
 if p_person_id is null then
  -- Não retorna pessoa de outra escola ao descobrir CPF existente.
  insert into public.people(institution_id,full_name,birth_date,cpf,gender,contact) values(p_institution_id,p_data->>'full_name',(p_data->>'birth_date')::date,regexp_replace(p_data->>'cpf','[^0-9]','','g'),p_data->>'gender',coalesce(p_data->'contact','{}')) returning id into person_uuid;
 else
  select * into old_person from public.people where id=p_person_id and institution_id=p_institution_id for update;
  if not found or not siep_private.can_person(p_institution_id,p_person_id) or not exists(select 1 from public.school_people where institution_id=p_institution_id and school_id=p_school_id and person_id=p_person_id and role=p_role and (status='approved' or siep_private.is_staff(p_institution_id))) then raise exception 'Pessoa indisponível nesta escola' using errcode='42501'; end if;
  if (p_role<>'athlete' or coalesce((p_data->>'archived')::boolean,false)<>old_person.archived) and exists(select 1 from public.registration_athletes ra join public.registrations r on r.id=ra.registration_id where ra.person_id=p_person_id and r.status in ('submitted','approved')) then raise exception 'Identidade em inscrição enviada; solicite correção antes de editar' using errcode='23514'; end if;
  if not siep_private.is_staff(p_institution_id) and exists(select 1 from public.school_people where institution_id=p_institution_id and person_id=p_person_id and role='responsible' and user_id is not null and user_id<>auth.uid()) then raise exception 'Identidade de outro responsável exige revisão pela secretaria' using errcode='42501'; end if;
  -- Reutilização não permite a uma escola alterar identidade compartilhada com outra.
  if not siep_private.is_staff(p_institution_id) and exists(select 1 from public.school_people where institution_id=p_institution_id and person_id=p_person_id and school_id<>p_school_id and status='approved') then raise exception 'Identidade compartilhada: solicite revisão à secretaria' using errcode='42501'; end if;
  update public.people set full_name=p_data->>'full_name',birth_date=(p_data->>'birth_date')::date,cpf=regexp_replace(p_data->>'cpf','[^0-9]','','g'),gender=p_data->>'gender',contact=coalesce(p_data->'contact','{}'),updated_at=now(),archived=coalesce((p_data->>'archived')::boolean,false) where id=old_person.id returning id into person_uuid;
 end if;
 if p_person_id is null then
  insert into public.school_people(institution_id,school_id,person_id,role,status,position,professional_registration) values(p_institution_id,p_school_id,person_uuid,p_role,case when p_role='responsible' then 'pending' else 'approved' end,p_data->>'position',p_data->>'professional_registration');
 end if;
 if p_person_id is not null and p_role='staff' then update public.school_people set position=p_data->>'position',professional_registration=p_data->>'professional_registration' where institution_id=p_institution_id and school_id=p_school_id and person_id=person_uuid and role='staff'; end if;
 return person_uuid;
end $$;

create or replace function public.siep_save_participation(p_event_id uuid,p_school_id uuid,p_person_id uuid,p_category_ids uuid[],p_additional_data jsonb,p_complete boolean default false) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare e public.events; p public.event_participations; category uuid; issues jsonb;
 previous_categories uuid[]; previous_status text; affected record;
 old_status text; next_status text; reason text; athlete_gender text; previously_matched uuid[];
begin
 select * into e from public.events where id=p_event_id for update;
 if not found then raise exception 'Evento indisponível' using errcode='P0002'; end if;
 perform siep_private.require_school(e.institution_id,p_school_id);
 if e.status='archived' then raise exception 'Evento arquivado' using errcode='23514'; end if;
 perform 1 from public.people where id=p_person_id and institution_id=e.institution_id for share;
 if not exists(select 1 from public.school_people where institution_id=e.institution_id and school_id=p_school_id and person_id=p_person_id and role='athlete' and status='approved') then raise exception 'Atleta sem vínculo aprovado' using errcode='42501'; end if;
 select * into p from public.event_participations where event_id=e.id and person_id=p_person_id for update;
 if found then
  if p.school_id<>p_school_id then raise exception 'Participação já vinculada a outra escola; transferência exige análise' using errcode='23514'; end if;
  previous_status:=p.status;
  select coalesce(array_agg(pc.category_id order by pc.category_id),'{}') into previous_categories
  from public.participation_categories pc where pc.participation_id=p.id;
  select gender into athlete_gender from public.people where id=p_person_id;
  select array_agg(r.id) into previously_matched
  from public.registrations r
  join public.registration_athletes ra on ra.registration_id=r.id
  join public.event_categories c on c.id=r.category_id
  left join public.event_proofs pr on pr.id=r.proof_id
  where ra.participation_id=p.id and ra.active
   and siep_private.participation_matches_entry(p.id,c,pr,athlete_gender);
  update public.event_participations set additional_data=p_additional_data,updated_at=now() where id=p.id returning * into p;
  delete from public.participation_categories where participation_id=p.id
   and not (category_id=any(coalesce(p_category_ids,'{}')));

 else
  insert into public.event_participations(institution_id,event_id,school_id,person_id,additional_data) values(e.institution_id,e.id,p_school_id,p_person_id,p_additional_data) returning * into p;
 end if;
 foreach category in array coalesce(p_category_ids,array[]::uuid[]) loop
  insert into public.participation_categories(institution_id,event_id,participation_id,category_id) values(e.institution_id,e.id,p.id,category) on conflict do nothing;
 end loop;
 issues:=siep_private.participation_issues(p.id);
 if previous_categories is not null and previous_categories is distinct from
  array(select distinct value from unnest(coalesce(p_category_ids,'{}')) value order by value) then
  for affected in
   select r.id,r.status,r.correction_deadline from public.registrations r
   join public.registration_athletes ra on ra.registration_id=r.id
   join public.event_categories c on c.id=r.category_id
   left join public.event_proofs pr on pr.id=r.proof_id
   where r.id=any(previously_matched) and ra.participation_id=p.id and ra.active
    and not siep_private.participation_matches_entry(p.id,c,pr,athlete_gender)
   order by r.id
  loop
   if e.status<>'open' or (e.registration_start is not null and now()<e.registration_start)
     or (e.registration_end is not null and now()>e.registration_end) then
    raise exception 'A troca de modalidade em uma inscrição só pode ser feita dentro do prazo de inscrição.' using errcode='23514';
   end if;
   old_status:=affected.status;
   if not exists(select 1 from public.registration_athletes ra where ra.registration_id=affected.id and ra.participation_id<>p.id) then
    next_status:='cancelled';
   else
    delete from public.registration_athletes where registration_id=affected.id and participation_id=p.id;
    next_status:=case
     when old_status in ('submitted','approved') and siep_private.registration_issues(affected.id)<>'[]'::jsonb then 'correction_requested'
     else old_status end;
   end if;
   reason:='Atleta retirado pela escola ao alterar suas modalidades no cadastro.';
   update public.registrations set status=next_status,revision=revision+1,updated_at=now(),updated_by=auth.uid(),
    correction_deadline=case when next_status='correction_requested' and old_status<>next_status then e.registration_end else affected.correction_deadline end
    where id=affected.id;
   perform siep_private.record_registration(affected.id);
   insert into public.registration_decisions(institution_id,event_id,school_id,registration_id,revision,from_status,to_status,reason,actor_user_id)
   select institution_id,event_id,school_id,id,revision,old_status,next_status,reason,auth.uid()
   from public.registrations where id=affected.id;
  end loop;
 end if;

 if p_complete and issues<>'[]'::jsonb then
  raise exception 'Cadastro incompleto' using errcode='23514',detail=issues::text;
 end if;
 update public.event_participations
 set status=case when issues='[]'::jsonb and (p_complete or previous_status='complete') then 'complete' else 'draft' end,
  validated_configuration_version=case when issues='[]'::jsonb and (p_complete or previous_status='complete') then e.configuration_version end
 where id=p.id returning * into p;
 return jsonb_build_object('id',p.id,'status',p.status,'issues',issues);
end $$;
