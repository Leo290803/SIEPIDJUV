create or replace function siep_private.check_guardian_settings() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare policy jsonb:=new.settings->'guardian';item record;ref date;
begin
 if policy is null then return new;end if;
 if jsonb_typeof(policy)<>'object' or jsonb_typeof(policy->'enabled') is distinct from 'boolean' or jsonb_typeof(policy->'fields') is distinct from 'object' then raise exception 'Configuração do responsável legal inválida' using errcode='23514';end if;
 if exists(select 1 from jsonb_object_keys(policy) k where k not in ('enabled','referenceDate','fields')) then raise exception 'Opção desconhecida do responsável' using errcode='23514';end if;
 if jsonb_typeof(policy->'referenceDate') is distinct from 'string' then raise exception 'Data de início do evento inválida' using errcode='23514';end if;
 if coalesce(policy->>'referenceDate','')<>'' then
  if policy->>'referenceDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Data de início do evento inválida' using errcode='23514';end if;
  begin ref:=(policy->>'referenceDate')::date;exception when others then raise exception 'Data de início do evento inválida' using errcode='23514';end;
  if ref<date '1900-01-01' or ref>date '9999-12-31' then raise exception 'Data de início do evento inválida' using errcode='23514';end if;
 elsif (policy->>'enabled')::boolean then raise exception 'Informe a data de início do evento para calcular a idade' using errcode='23514';end if;
 for item in select key,value from jsonb_each(policy->'fields') loop
  if item.key not in ('guardian_name','guardian_cpf','guardian_relationship','guardian_phone','guardian_email','guardian_address','guardian_mobile') or item.value not in ('"hidden"'::jsonb,'"optional"'::jsonb,'"required"'::jsonb) then raise exception 'Exigência do responsável inválida' using errcode='23514';end if;
 end loop;
 if not (policy->'fields' ?& array['guardian_name','guardian_cpf','guardian_relationship','guardian_phone','guardian_email']) then raise exception 'Confira os campos do responsável' using errcode='23514';end if;
 if (policy->>'enabled')::boolean and not exists(select 1 from jsonb_each_text(policy->'fields') where value<>'hidden') then raise exception 'Selecione ao menos um dado do responsável' using errcode='23514';end if;
 return new;
end $$;
create or replace function siep_private.guardian_issues(event_uuid uuid,person_uuid uuid,additional jsonb) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare e public.events;p public.people;policy jsonb;ref date;key text;value text;cpf text;issues jsonb:='[]';
begin
 select * into e from public.events where id=event_uuid;
 policy:=e.settings->'guardian';
 if coalesce((policy->>'enabled')::boolean,false)=false then return issues;end if;
 ref:=(policy->>'referenceDate')::date;
 select * into p from public.people where id=person_uuid and institution_id=e.institution_id;
 if not found then return '["guardian_person_unavailable"]';end if;
 if p.birth_date>ref then return '["guardian_birth_after_event"]';end if;
 -- Intervalo de anos trata 29/02 como 28/02 quando o aniversário não é bissexto.
 if (p.birth_date+interval '18 years')::date<=ref then return issues;end if;
 foreach key in array array['guardian_name','guardian_cpf','guardian_relationship','guardian_phone','guardian_email','guardian_address','guardian_mobile'] loop
  if coalesce(policy->'fields'->>key,'hidden')='hidden' then continue;end if;
  value:=btrim(coalesce(additional->>key,''));
  if policy->'fields'->>key='required' and value='' then issues:=issues||jsonb_build_array('field_required:'||key);continue;end if;
  if value='' then continue;end if;
  if jsonb_typeof(additional->key)<>'string' then issues:=issues||jsonb_build_array('guardian_invalid:'||key);continue;end if;
  if key='guardian_name' and length(value) not between 2 and 150 then issues:=issues||jsonb_build_array('guardian_invalid:'||key);
  elsif key='guardian_cpf' then
   cpf:=regexp_replace(value,'[^0-9]','','g');
   if not siep_private.valid_cpf(cpf) or cpf=p.cpf then issues:=issues||jsonb_build_array('guardian_invalid:'||key);end if;
  elsif key='guardian_relationship' and value not in ('Mãe','Pai','Tutor(a) legal','Outro responsável legal') then issues:=issues||jsonb_build_array('guardian_invalid:'||key);
  elsif key in ('guardian_phone','guardian_mobile') and regexp_replace(value,'[^0-9]','','g') !~ '^[0-9]{10,15}$' then issues:=issues||jsonb_build_array('guardian_invalid:'||key);
  elsif key='guardian_address' and length(value)>200 then issues:=issues||jsonb_build_array('guardian_invalid:'||key);
  elsif key='guardian_email' and (value !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(value)>200) then issues:=issues||jsonb_build_array('guardian_invalid:'||key);
  end if;
 end loop;
 return issues;
end $$;
