do $$
declare tenant uuid:=gen_random_uuid();admin_user uuid:=gen_random_uuid();school_user uuid:=gen_random_uuid();school uuid:=gen_random_uuid();ev uuid:=gen_random_uuid();sport uuid:=gen_random_uuid();cat uuid:=gen_random_uuid();male uuid:=gen_random_uuid();mixed uuid:=gen_random_uuid();proof uuid:=gen_random_uuid();p1 uuid:=gen_random_uuid();p2 uuid:=gen_random_uuid();responsible uuid:=gen_random_uuid();part1 uuid;part2 uuid;request1 uuid:=gen_random_uuid();request2 uuid:=gen_random_uuid();r uuid;single uuid;new_sport uuid:=gen_random_uuid();new_category uuid:=gen_random_uuid();payload1 jsonb;payload2 jsonb;result jsonb;rev integer;
begin
 begin
 insert into auth.users(id) values(admin_user),(school_user);
 insert into public.institutions(id,name,slug) values(tenant,'Conclusão escolar','complete-'||tenant);
 insert into public.institution_memberships(institution_id,user_id,role,status) values(tenant,admin_user,'admin','approved');
 insert into public.schools(id,institution_id,name) values(school,tenant,'Escola');
 insert into public.events(id,institution_id,name,status) values(ev,tenant,'Evento','open');
 insert into public.event_modalities(id,institution_id,event_id,name,classification) values(sport,tenant,ev,'Atletismo','individual');
 insert into public.event_categories(id,institution_id,event_id,modality_id,name,participation,min_athletes,max_athletes,gender,birth_year_start,birth_year_end)
 values(cat,tenant,ev,sport,'15 a 17 · Feminino','individual',1,1,'Feminino',2009,2011),
       (male,tenant,ev,sport,'15 a 17 · Masculino','individual',1,1,'Masculino',2009,2011),
       (mixed,tenant,ev,sport,'15 a 17 · Misto','individual',1,1,null,2009,2011);
 insert into public.event_proofs(id,institution_id,event_id,category_id,name,kind,slots_per_school,min_athletes,min_female,min_male)
 values(proof,tenant,ev,mixed,'Revezamento','relay',2,2,1,1);
 insert into public.event_modalities(id,institution_id,event_id,name,classification)
 values(new_sport,tenant,ev,'Outra modalidade','individual');
 insert into public.event_categories(id,institution_id,event_id,modality_id,name,participation,min_athletes,max_athletes)
 values(new_category,tenant,ev,new_sport,'Outra categoria','individual',1,1);
 insert into public.event_rules(institution_id,event_id,kind,parameters) values(tenant,ev,'athleteCategories','{"max":1}');
 insert into public.people(id,institution_id,full_name,birth_date,cpf,gender) values(p1,tenant,'Atleta 1','2010-01-01','52998224725','Feminino'),(p2,tenant,'Atleta 2','2010-01-01','12345678909','Masculino'),(responsible,tenant,'Responsável','1990-01-01','11144477735','Feminino');
 insert into public.school_people(institution_id,school_id,person_id,role,status,user_id) values(tenant,school,p1,'athlete','approved',null),(tenant,school,p2,'athlete','approved',null),(tenant,school,responsible,'responsible','approved',school_user);
 perform set_config('request.jwt.claim.sub',school_user::text,true);execute 'set local role authenticated';
 result:=public.siep_save_participation(ev,school,p1,array[cat],'{}',true);part1:=(result->>'id')::uuid;
 result:=public.siep_save_participation(ev,school,p2,array[male],'{}',true);part2:=(result->>'id')::uuid;
 if (select count(*) from public.siep_eligible_athletes(ev,school,mixed,proof)) <> 2 then
  raise exception 'A prova mista deve listar atletas do feminino e do masculino';
 end if;
 -- Older athlete profiles selected the mixed category directly.
 perform public.siep_save_participation(ev,school,p1,array[mixed],'{}',true);
 if not exists(select 1 from public.siep_eligible_athletes(ev,school,cat) a where a.person_id=p1)
  or exists(select 1 from public.siep_eligible_athletes(ev,school,male) a where a.person_id=p1) then
  raise exception 'Cadastro misto antigo não respeitou a categoria do sexo do atleta';
 end if;
 payload1:=jsonb_build_array(jsonb_build_object('participation_id',part1,'slot_number',1));
 payload2:=payload1||jsonb_build_array(jsonb_build_object('participation_id',part2,'slot_number',2));
 result:=public.siep_complete_registration(gen_random_uuid(),ev,school,cat,null,payload1,'[]');
 if (result->>'submitted')::boolean is not true then
  raise exception 'Inscrição feminina válida recusada: %',result;
 end if;
 single:=(result->>'id')::uuid;
 result:=public.siep_complete_registration(request1,ev,school,mixed,proof,payload1,'[]');
 if not ((result->'issues') ? 'mixed_composition') or (result->>'submitted')::boolean then
  raise exception 'Composição incompleta aceita: %',result;
 end if;
 r:=(result->>'id')::uuid;
 rev:=(result->>'revision')::integer;
 result:=public.siep_complete_registration(request2,ev,school,mixed,proof,payload2,'[]',r,rev);
 if (result->>'submitted')::boolean is not true then raise exception 'Equipe mista válida recusada: %',result; end if;
 if not (public.siep_registration_openings(ev,school,mixed,proof)->>'blocked')::boolean then
  raise exception 'A escola conseguiu abrir uma segunda equipe no revezamento';
 end if;
 perform public.siep_save_person(tenant,school,'athlete',
  '{"full_name":"Nome corrigido","birth_date":"2010-01-01","cpf":"52998224725","gender":"Feminino"}',p1);
 perform public.siep_save_participation(ev,school,p1,array[new_category],'{}',true);
 execute 'reset role';
 if (select status from public.registrations where id=single)<>'cancelled'
  or (select status from public.registrations where id=r)<>'correction_requested'
  or exists(select 1 from public.registration_athletes where registration_id in (r,single) and person_id=p1 and active)
  or not exists(select 1 from public.registration_athletes where registration_id=r and person_id=p2 and active)
  or exists(select 1 from public.registrations where category_id=new_category) then
  raise exception 'Troca deve retirar somente o atleta da modalidade antiga e aguardar nova inscrição';
 end if;
 raise exception 'rollback_mixed_proof_enrollment' using errcode='ZX001';
 exception when sqlstate 'ZX001' then null;
 end;
end $$;
