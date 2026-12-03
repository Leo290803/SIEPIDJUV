alter table public.event_proofs
 add column min_female integer check (min_female >= 0),
 add column min_male integer check (min_male >= 0),
 add constraint mixed_proof_composition_capacity check (
  (min_female is null and min_male is null) or
  (gender is null and slots_per_school is not null and coalesce(min_female,0)+coalesce(min_male,0)<=slots_per_school)
 );

create function siep_private.participation_matches_entry(
 p_participation uuid, category public.event_categories, proof public.event_proofs, athlete_gender text
) returns boolean
language sql stable set search_path=pg_catalog as $$
 select exists (
  select 1 from public.participation_categories pc
  join public.event_categories selected on selected.id=pc.category_id
  where pc.participation_id=p_participation and (
   selected.id=category.id or (
    proof.id is not null and proof.gender is null and category.gender is null
    and selected.enabled and selected.gender=athlete_gender
    and selected.modality_id=category.modality_id
    and selected.birth_year_start is not distinct from category.birth_year_start
    and selected.birth_year_end is not distinct from category.birth_year_end
    and (category.birth_year_start is not null or
      regexp_replace(lower(selected.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$','') =
      regexp_replace(lower(category.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$',''))
   )
  )
 )
$$;
revoke all on function siep_private.participation_matches_entry(uuid,public.event_categories,public.event_proofs,text) from public,anon,authenticated;

create or replace function public.siep_eligible_athletes(p_event_id uuid,p_school_id uuid,p_category_id uuid,p_proof_id uuid default null,p_registration_id uuid default null) returns table(participation_id uuid,person_id uuid,full_name text,birth_date date,gender text)
language plpgsql stable security definer set search_path=pg_catalog as $$
declare e public.events; category public.event_categories; proof public.event_proofs;
begin
 select * into e from public.events where id=p_event_id;
 if not found then raise exception 'Evento indisponível' using errcode='P0002'; end if;
 perform siep_private.require_school(e.institution_id,p_school_id);
 select * into category from public.event_categories where id=p_category_id and event_id=e.id;
 if not found then raise exception 'Categoria indisponível' using errcode='P0002'; end if;
 if p_proof_id is not null then
  select * into proof from public.event_proofs where id=p_proof_id and category_id=category.id;
  if not found then raise exception 'Prova indisponível' using errcode='P0002'; end if;
 end if;
 if p_registration_id is not null and not exists(select 1 from public.registrations r where r.id=p_registration_id and r.event_id=e.id and r.school_id=p_school_id and r.category_id=category.id and r.proof_id is not distinct from p_proof_id) then raise exception 'Inscrição indisponível' using errcode='42501'; end if;
 return query select ep.id,p.id,p.full_name,p.birth_date,p.gender from public.event_participations ep join public.people p on p.id=ep.person_id where ep.event_id=e.id and ep.school_id=p_school_id and siep_private.participation_matches_entry(ep.id,category,proof,p.gender) and ep.status='complete' and category.enabled and (p_proof_id is null or proof.enabled) and siep_private.participation_issues(ep.id)='[]'::jsonb and (category.gender is null or category.gender=p.gender) and (proof.gender is null or proof.gender=p.gender) and siep_private.candidate_athlete_issues(e.id,p.id,category.id,p_proof_id,p_registration_id)='[]'::jsonb and not exists(select 1 from public.registration_athletes ra where ra.event_id=e.id and ra.proof_id=p_proof_id and ra.person_id=p.id and ra.active and (p_registration_id is null or ra.registration_id<>p_registration_id)) order by p.full_name,p.id;
 -- A prévia abaixo também verifica mínimos e comissão do conjunto candidato.
end $$;

create or replace function siep_private.registration_issues(registration uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare r public.registrations; c public.event_categories; pr public.event_proofs; rule public.event_rules; athlete record; professional record; issues jsonb:='[]'; n integer; ns integer; value integer; key text; count_value integer; birth date; reference_date date;
begin
 select * into r from public.registrations where id=registration;
 if not found then return jsonb_build_array('registration_not_found'); end if;
 select * into c from public.event_categories where id=r.category_id;
 select * into pr from public.event_proofs where id=r.proof_id;
 if not c.enabled or not exists(select 1 from public.event_modalities m where m.id=c.modality_id and m.enabled) then issues:=issues||jsonb_build_array('category_disabled'); end if;
 if r.proof_id is not null and pr.slots_per_school is null then issues:=issues||jsonb_build_array('proof_capacity_required'); end if;
 if r.proof_id is not null and not pr.enabled then issues:=issues||jsonb_build_array('proof_disabled'); end if;
 if r.proof_id is null and exists(select 1 from public.event_proofs where category_id=c.id) then issues:=issues||jsonb_build_array('proof_required'); end if;
 if exists(select 1 from public.schools where id=r.school_id and archived) then issues:=issues||jsonb_build_array('school_archived'); end if;
 select count(*) into n from public.registration_athletes where registration_id=r.id;
 select count(*) into ns from public.registration_staff where registration_id=r.id;
 if n=0 then issues:=issues||jsonb_build_array('athlete_required'); end if;
 if (coalesce(pr.kind,'individual')<>'relay' or c.participation='team') and ((c.min_athletes is not null and n<c.min_athletes) or (c.max_athletes is not null and n>c.max_athletes)) then issues:=issues||jsonb_build_array('category_roster'); end if;
 if r.proof_id is not null and pr.min_athletes is not null and n<pr.min_athletes then issues:=issues||jsonb_build_array('proof_minimum'); end if;
 if c.gender is null and pr.gender is null and (pr.min_female is not null or pr.min_male is not null) then
  if exists (
   select 1 from public.registration_athletes ra join public.people person on person.id=ra.person_id
   where ra.registration_id=r.id
   having count(*) filter (where person.gender='Feminino') < coalesce(pr.min_female,0)
       or count(*) filter (where person.gender='Masculino') < coalesce(pr.min_male,0)
  ) then issues:=issues||jsonb_build_array('mixed_composition'); end if;
 end if;
 for professional in select rs.*,p.archived,er.enabled from public.registration_staff rs join public.people p on p.id=rs.person_id join public.event_staff_roles er on er.id=rs.staff_role_id where rs.registration_id=r.id loop
  if professional.archived or not professional.enabled or not exists(select 1 from public.school_people sp where sp.institution_id=r.institution_id and sp.school_id=r.school_id and sp.person_id=professional.person_id and sp.role='staff' and sp.status='approved' and not sp.archived and btrim(coalesce(sp.position,''))<>'' and lower(btrim(sp.position))=lower(btrim((select name from public.event_staff_roles where id=professional.staff_role_id)))) then issues:=issues||jsonb_build_array('staff_ineligible:'||professional.person_id); end if;
 end loop;
 for athlete in select ra.*,ep.status as participation_status,p.birth_date,p.gender from public.registration_athletes ra join public.event_participations ep on ep.id=ra.participation_id join public.people p on p.id=ra.person_id where ra.registration_id=r.id loop
  if athlete.participation_status<>'complete' or siep_private.participation_issues(athlete.participation_id)<>'[]'::jsonb then issues:=issues||jsonb_build_array('participation_incomplete:'||athlete.person_id); end if;
  if not siep_private.participation_matches_entry(athlete.participation_id,c,pr,athlete.gender) then issues:=issues||jsonb_build_array('category_not_selected:'||athlete.person_id); end if;
  if c.birth_year_start is not null and extract(year from athlete.birth_date) not between c.birth_year_start and c.birth_year_end then issues:=issues||jsonb_build_array('birth_year:'||athlete.person_id); end if;
  if (c.gender is not null and c.gender<>athlete.gender) or (pr.gender is not null and pr.gender<>athlete.gender) then issues:=issues||jsonb_build_array('gender:'||athlete.person_id); end if;
  issues:=issues||siep_private.candidate_athlete_issues(r.event_id,athlete.person_id,r.category_id,r.proof_id,r.id);
 end loop;
 for rule in select * from public.event_rules where event_id=r.event_id and enabled and (category_id is null or category_id=r.category_id) and (proof_id is null or proof_id=r.proof_id) loop
  if rule.kind in ('roster','staffLimits') then
   count_value:=case when rule.kind='roster' then n else ns end;
   if ((rule.parameters->>'min')::integer is not null and count_value<(rule.parameters->>'min')::integer) or ((rule.parameters->>'max')::integer is not null and count_value>(rule.parameters->>'max')::integer) then issues:=issues||jsonb_build_array('rule:'||rule.id); end if;
  elsif rule.kind='schoolEntries' then
   select count(*) into count_value from public.registrations x where x.event_id=r.event_id and x.school_id=r.school_id and x.category_id=r.category_id and (rule.proof_id is null or x.proof_id=rule.proof_id) and x.status not in ('cancelled','rejected');
   if count_value>(rule.parameters->>'max')::integer then issues:=issues||jsonb_build_array('rule:'||rule.id); end if;
  end if;

 end loop;
 return (select coalesce(jsonb_agg(distinct v),'[]') from jsonb_array_elements(issues) v);
end $$;

create or replace function public.siep_save_event_configuration(p_event_id uuid,p_expected_version bigint,p_section text,p_payload jsonb) returns bigint
language plpgsql security definer set search_path=pg_catalog as $$
declare e public.events; row_data jsonb;
begin
 select * into e from public.events where id=p_event_id for update;
 if not found then raise exception 'Evento indisponível' using errcode='P0002'; end if;
 perform siep_private.require_staff(e.institution_id);
 if p_expected_version is null or p_expected_version<>e.configuration_version then raise exception 'Configuração alterada; recarregue o evento' using errcode='40001'; end if;
 if p_section is null or p_section not in ('sports','rules','requirements','functions') or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Seção inválida' using errcode='23514'; end if;
 if p_section='sports' then
  if jsonb_typeof(p_payload->'modalities') is distinct from 'array' then raise exception 'Lista modalities obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'modalities') loop
   update public.event_modalities set name=(row_data->>'name')::text,classification=(row_data->>'classification')::text,enabled=(row_data->>'enabled')::boolean where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_modalities(id,institution_id,event_id,name,classification,enabled) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'name')::text,(row_data->>'classification')::text,(row_data->>'enabled')::boolean); end if;
  end loop;
  update public.event_modalities t set enabled=false where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'modalities') x where (x->>'id')::uuid=t.id);
  if jsonb_typeof(p_payload->'categories') is distinct from 'array' then raise exception 'Lista categories obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'categories') loop
   update public.event_categories set modality_id=(row_data->>'modality_id')::uuid,name=(row_data->>'name')::text,participation=(row_data->>'participation')::text,birth_year_start=(row_data->>'birth_year_start')::integer,birth_year_end=(row_data->>'birth_year_end')::integer,gender=(row_data->>'gender')::text,min_athletes=(row_data->>'min_athletes')::integer,max_athletes=(row_data->>'max_athletes')::integer,enabled=(row_data->>'enabled')::boolean where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_categories(id,institution_id,event_id,modality_id,name,participation,birth_year_start,birth_year_end,gender,min_athletes,max_athletes,enabled) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'modality_id')::uuid,(row_data->>'name')::text,(row_data->>'participation')::text,(row_data->>'birth_year_start')::integer,(row_data->>'birth_year_end')::integer,(row_data->>'gender')::text,(row_data->>'min_athletes')::integer,(row_data->>'max_athletes')::integer,(row_data->>'enabled')::boolean); end if;
  end loop;
  update public.event_categories t set enabled=false where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'categories') x where (x->>'id')::uuid=t.id);
  if jsonb_typeof(p_payload->'proofs') is distinct from 'array' then raise exception 'Lista proofs obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'proofs') loop
   update public.event_proofs set min_female=(row_data->>'min_female')::integer,min_male=(row_data->>'min_male')::integer,category_id=(row_data->>'category_id')::uuid,name=(row_data->>'name')::text,kind=(row_data->>'kind')::text,slots_per_school=(row_data->>'slots_per_school')::integer,min_athletes=(row_data->>'min_athletes')::integer,gender=(row_data->>'gender')::text,enabled=(row_data->>'enabled')::boolean where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_proofs(id,institution_id,event_id,category_id,name,kind,slots_per_school,min_athletes,gender,enabled,min_female,min_male) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'category_id')::uuid,(row_data->>'name')::text,(row_data->>'kind')::text,(row_data->>'slots_per_school')::integer,(row_data->>'min_athletes')::integer,(row_data->>'gender')::text,(row_data->>'enabled')::boolean,(row_data->>'min_female')::integer,(row_data->>'min_male')::integer); end if;
  end loop;
  update public.event_proofs t set enabled=false where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'proofs') x where (x->>'id')::uuid=t.id);
 end if;
 if p_section='rules' then
  if jsonb_typeof(p_payload->'rules') is distinct from 'array' then raise exception 'Lista rules obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'rules') loop
   update public.event_rules set kind=(row_data->>'kind')::text,category_id=(row_data->>'category_id')::uuid,proof_id=(row_data->>'proof_id')::uuid,enabled=(row_data->>'enabled')::boolean,parameters=row_data->'parameters' where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_rules(id,institution_id,event_id,kind,category_id,proof_id,enabled,parameters) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'kind')::text,(row_data->>'category_id')::uuid,(row_data->>'proof_id')::uuid,(row_data->>'enabled')::boolean,row_data->'parameters'); end if;
  end loop;
  delete from public.event_rules t where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'rules') x where (x->>'id')::uuid=t.id);
 end if;
 if p_section='requirements' then
  if p_payload ? 'guardian' then update public.events set settings=settings||jsonb_build_object('guardian',p_payload->'guardian') where id=e.id;end if;
  if jsonb_typeof(p_payload->'fields') is distinct from 'array' then raise exception 'Lista fields obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'fields') loop
   update public.event_fields set field_key=(row_data->>'field_key')::text,requirement=(row_data->>'requirement')::text,configuration=row_data->'configuration' where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_fields(id,institution_id,event_id,field_key,requirement,configuration) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'field_key')::text,(row_data->>'requirement')::text,row_data->'configuration'); end if;
  end loop;
  update public.event_fields t set requirement='hidden' where event_id=e.id and field_key not in ('name','full_name','birth','birth_date','cpf','gender') and not exists(select 1 from jsonb_array_elements(p_payload->'fields') x where (x->>'id')::uuid=t.id);
  if jsonb_typeof(p_payload->'documents') is distinct from 'array' then raise exception 'Lista documents obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'documents') loop
   update public.document_requirements set name=(row_data->>'name')::text,required=(row_data->>'required')::boolean,image_only=(row_data->>'image_only')::boolean,max_bytes=(row_data->>'max_bytes')::integer,category_id=(row_data->>'category_id')::uuid,enabled=(row_data->>'enabled')::boolean where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.document_requirements(id,institution_id,event_id,name,required,image_only,max_bytes,category_id,enabled) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'name')::text,(row_data->>'required')::boolean,(row_data->>'image_only')::boolean,(row_data->>'max_bytes')::integer,(row_data->>'category_id')::uuid,(row_data->>'enabled')::boolean); end if;
  end loop;
  update public.document_requirements t set enabled=false where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'documents') x where (x->>'id')::uuid=t.id);
 end if;
 if p_section='functions' then
  if jsonb_typeof(p_payload->'roles') is distinct from 'array' then raise exception 'Lista roles obrigatória' using errcode='23514'; end if;
  for row_data in select value from jsonb_array_elements(p_payload->'roles') loop
   update public.event_staff_roles set name=(row_data->>'name')::text,enabled=(row_data->>'enabled')::boolean where id=(row_data->>'id')::uuid and institution_id=e.institution_id and event_id=e.id;
   if not found then insert into public.event_staff_roles(id,institution_id,event_id,name,enabled) values((row_data->>'id')::uuid,e.institution_id,e.id,(row_data->>'name')::text,(row_data->>'enabled')::boolean); end if;
  end loop;
  update public.event_staff_roles t set enabled=false where event_id=e.id and not exists(select 1 from jsonb_array_elements(p_payload->'roles') x where (x->>'id')::uuid=t.id);
 end if;
 return (select configuration_version from public.events where id=e.id);
end $$;

create or replace function public.siep_duplicate_event(p_source_event_id uuid,p_name text,p_edition text,p_registration_start timestamptz default null,p_registration_end timestamptz default null) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare source public.events; target uuid; modalities jsonb:='{}'; categories jsonb:='{}'; proofs jsonb:='{}'; row_record record; new_uuid uuid;
begin
 select * into source from public.events where id=p_source_event_id for update;
 if not found then raise exception 'Evento indisponível' using errcode='P0002'; end if;
 perform siep_private.require_staff(source.institution_id);
 insert into public.events(institution_id,name,edition,status,registration_start,registration_end,settings) values(source.institution_id,p_name,p_edition,'draft',p_registration_start,p_registration_end,case when source.settings ? 'guardian' then jsonb_set(source.settings,'{guardian}',(source.settings->'guardian')||'{"enabled":false,"referenceDate":""}'::jsonb) else source.settings end) returning id into target;
 for row_record in select * from public.event_modalities where event_id=source.id order by id loop
  new_uuid:=gen_random_uuid(); modalities:=modalities||jsonb_build_object(row_record.id::text,new_uuid);
  insert into public.event_modalities(id,institution_id,event_id,name,classification,enabled) values(new_uuid,source.institution_id,target,row_record.name,row_record.classification,row_record.enabled);
 end loop;
 for row_record in select * from public.event_categories where event_id=source.id order by id loop
  new_uuid:=gen_random_uuid(); categories:=categories||jsonb_build_object(row_record.id::text,new_uuid);
  insert into public.event_categories(id,institution_id,event_id,modality_id,name,participation,birth_year_start,birth_year_end,gender,min_athletes,max_athletes,enabled) values(new_uuid,source.institution_id,target,(modalities->>row_record.modality_id::text)::uuid,row_record.name,row_record.participation,row_record.birth_year_start,row_record.birth_year_end,row_record.gender,row_record.min_athletes,row_record.max_athletes,row_record.enabled);
 end loop;
 for row_record in select * from public.event_proofs where event_id=source.id order by id loop
  new_uuid:=gen_random_uuid(); proofs:=proofs||jsonb_build_object(row_record.id::text,new_uuid);
  insert into public.event_proofs(id,institution_id,event_id,category_id,name,kind,slots_per_school,min_athletes,gender,enabled,min_female,min_male) values(new_uuid,source.institution_id,target,(categories->>row_record.category_id::text)::uuid,row_record.name,row_record.kind,row_record.slots_per_school,row_record.min_athletes,row_record.gender,row_record.enabled,row_record.min_female,row_record.min_male);
 end loop;
 insert into public.event_rules(institution_id,event_id,kind,category_id,proof_id,enabled,parameters) select institution_id,target,kind,(categories->>category_id::text)::uuid,(proofs->>proof_id::text)::uuid,enabled,parameters from public.event_rules where event_id=source.id;
 insert into public.event_fields(institution_id,event_id,field_key,requirement,configuration) select institution_id,target,field_key,requirement,configuration from public.event_fields where event_id=source.id;
 insert into public.document_requirements(institution_id,event_id,name,required,image_only,max_bytes,category_id,enabled) select institution_id,target,name,required,image_only,max_bytes,(categories->>category_id::text)::uuid,enabled from public.document_requirements where event_id=source.id;
 insert into public.event_staff_roles(institution_id,event_id,name,enabled) select institution_id,target,name,enabled from public.event_staff_roles where event_id=source.id;
 return target;
end $$;

create or replace function siep_private.candidate_athlete_issues(event_uuid uuid,person_uuid uuid,category_uuid uuid,proof_uuid uuid,registration_uuid uuid default null) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare category public.event_categories; person public.people; rule public.event_rules; rows jsonb; issues jsonb:='[]'; key text; count_value integer; reference_date date;
begin
 select * into category from public.event_categories where id=category_uuid and event_id=event_uuid;
 if not found then return jsonb_build_array('category_unavailable');end if;
 select * into person from public.people where id=person_uuid and institution_id=category.institution_id;
 if not found then return jsonb_build_array('person_unavailable');end if;
 select coalesce(jsonb_agg(jsonb_build_object('category_id',x.category_id,'modality_id',c.modality_id,'classification',m.classification,'proof_id',x.proof_id,'proof_kind',p.kind)),'[]') into rows from public.registration_athletes ra join public.registrations x on x.id=ra.registration_id join public.event_categories c on c.id=x.category_id join public.event_modalities m on m.id=c.modality_id left join public.event_proofs p on p.id=x.proof_id where x.event_id=event_uuid and ra.person_id=person_uuid and x.status not in ('cancelled','rejected') and (registration_uuid is null or x.id<>registration_uuid);
 rows:=rows||jsonb_build_array(jsonb_build_object('category_id',category.id,'modality_id',category.modality_id,'classification',(select classification from public.event_modalities where id=category.modality_id),'proof_id',proof_uuid,'proof_kind',(select kind from public.event_proofs where id=proof_uuid)));
 for rule in select * from public.event_rules where event_id=event_uuid and enabled and (category_id is null or category_id=category.id) and (proof_id is null or proof_id=proof_uuid) loop
  if rule.kind='modalities' then
   foreach key in array array['total','individual','collective'] loop
    select count(distinct x->>'modality_id') into count_value from jsonb_array_elements(rows) x where key='total' or x->>'classification'=key;
    if count_value>(rule.parameters->>key)::integer then issues:=issues||jsonb_build_array('rule:'||rule.id||':'||person_uuid||':'||key); end if;
   end loop;
  elsif rule.kind='athleteCategories' then
   select count(distinct coalesce(normal.id, division.id)) into count_value
   from jsonb_array_elements(rows) x
   join public.event_categories division on division.id=(x->>'category_id')::uuid
   left join public.event_proofs mixed on mixed.id=(x->>'proof_id')::uuid and mixed.gender is null
   left join lateral (
    select selected.id from public.event_categories selected
    where division.gender is null and mixed.id is not null and selected.enabled
     and selected.modality_id=division.modality_id and selected.gender=person.gender
     and selected.birth_year_start is not distinct from division.birth_year_start
     and selected.birth_year_end is not distinct from division.birth_year_end
     and (division.birth_year_start is not null or
      regexp_replace(lower(selected.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$','') =
      regexp_replace(lower(division.name), '[[:space:]]*[·–-][[:space:]]*(feminino|masculino|misto)$',''))
    order by selected.id limit 1
   ) normal on true
   where division.modality_id=category.modality_id;
   if count_value>(rule.parameters->>'max')::integer then issues:=issues||jsonb_build_array('rule:'||rule.id||':'||person_uuid); end if;
  elsif rule.kind='proofs' then
   foreach key in array array['individual','relay'] loop
    select count(distinct x->>'proof_id') into count_value from jsonb_array_elements(rows) x where x->>'category_id'=category.id::text and x->>'proof_kind'=key;
    if count_value>(rule.parameters->>key)::integer then issues:=issues||jsonb_build_array('rule:'||rule.id||':'||person_uuid||':'||key); end if;
   end loop;
  elsif rule.kind='proofEntries' then
   select count(*) into count_value from jsonb_array_elements(rows) x where x->>'proof_id'=proof_uuid::text;
   if count_value>(rule.parameters->>'max')::integer then issues:=issues||jsonb_build_array('rule:'||rule.id||':'||person_uuid); end if;
  elsif rule.kind='age' then
   reference_date:=(rule.parameters->>'referenceDate')::date;
   count_value:=extract(year from age(reference_date,person.birth_date));
   if person.birth_date>reference_date or count_value<(rule.parameters->>'min')::integer or count_value>(rule.parameters->>'max')::integer then issues:=issues||jsonb_build_array('rule:'||rule.id||':'||person_uuid); end if;
  end if;
 end loop;
 return issues;
end $$;

create or replace function siep_private.registration_openings(ev uuid,school uuid,category uuid,proof uuid) returns jsonb
language sql stable set search_path=pg_catalog as $$
 with configured as (
  select proof_id, (parameters->>'max')::integer as capacity
  from public.event_rules
  where event_id=ev and category_id=category and enabled and kind='schoolEntries'
   and (proof_id is null or proof_id=proof)
   and parameters->>'max' is not null
 ), limits as (
  select proof_id,capacity from configured
  union all
  select proof,1 from public.event_categories
  where id=category and event_id=ev and (participation='team' or (gender is null and exists(
   select 1 from public.event_proofs p where p.id=proof and p.category_id=category and p.gender is null and p.kind='relay'
  ))) and not exists(select 1 from configured)
 ), blocked as (
  select l.proof_id
  from limits l
  where l.capacity <= (select count(*) from public.registrations r
   where r.event_id=ev and r.school_id=school and r.category_id=category
    and (l.proof_id is null or r.proof_id=l.proof_id) and r.status not in ('cancelled','rejected'))
 )
 select jsonb_build_object('blocked',exists(select 1 from blocked),'registrations',coalesce((
  select jsonb_agg(jsonb_build_object('id',r.id,'status',r.status,'created_at',r.created_at) order by r.created_at,r.id)
  from public.registrations r
  where r.event_id=ev and r.school_id=school and r.category_id=category and r.status not in ('cancelled','rejected')
   and exists(select 1 from blocked b where b.proof_id is null or b.proof_id=r.proof_id)
 ),'[]'::jsonb));
$$;

