import { modalityGroups } from "./modalityGroups.js";
import { modalityKey } from "./participationRules.js";

export const headers = ["Modalidade", "Classificação", "Modalidade disponível", "Categoria",
  "Participação", "Sexo da categoria", "Ano inicial", "Ano final", "Mínimo", "Máximo",
  "Categoria disponível", "Prova", "Tipo da prova", "Sexo da prova", "Vagas por escola",
  "Mínimo da prova", "Prova disponível", "Mínimo do feminino", "Mínimo do masculino"];

const legacyHeaderLength = headers.length - 2;
const yesNo = enabled => enabled === false ? "Não" : "Sim";

export function sportsRows(event) {
  return modalityGroups(event).flatMap(modality =>
    (modality.categories.length ? modality.categories : [null]).flatMap(category =>
      (category?.proofs?.length ? category.proofs : [null]).map(proof => [
        modality.name, modality.classification, yesNo(modality.enabled), category?.name,
        category?.type, category?.gender, category?.birthYearStart, category?.birthYearEnd,
        category?.min, category?.max, category && yesNo(category.enabled), proof?.name,
        proof?.type, proof?.gender, proof?.slotsPerSchool, proof?.minAthletes, proof && yesNo(proof.enabled),
        proof?.minFemale, proof?.minMale,
      ]),
    ),
  );
}

export const exampleRows = [
  ["Futsal", "Coletiva", "Sim", "12 a 14 anos · Feminino", "Equipe", "Feminino", null, null, 5, 12, "Sim"],
  ["Atletismo", "Individual", "Sim", "12 a 14 anos · Masculino", "Individual", "Masculino", null, null, 1, 1, "Sim", "100 metros", "Individual", "Masculino", 2, 1, "Sim"],
];

function choice(value, options, fallback) {
  if (!value && fallback !== undefined) return fallback;
  const match = options.find(option => modalityKey(option) === modalityKey(value));
  if (!match) throw Error(`Use ${options.join(" ou ")}.`);
  return match;
}

function integer(value, min, max = 2147483647, fallback = null) {
  if (!value) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(number) || number < min || number > max) {
    throw Error(`Informe um número inteiro entre ${min} e ${max}.`);
  }
  return number;
}

export function parseSportsRows([header, ...rows]) {
  if (!header || ![legacyHeaderLength, headers.length].includes(header.length) || header.some((name, i) => modalityKey(name) !== modalityKey(headers[i]))) {
    throw Error("As colunas não correspondem ao modelo. Baixe o modelo e mantenha o cabeçalho.");
  }
  if (rows.length > 3000) throw Error("Use até 3.000 linhas por planilha.");
  const groups = new Map();
  const issues = [];
  function add(map, fields, children) {
    const key = modalityKey(fields.name);
    const previous = map.get(key);
    if (previous) {
      if (JSON.stringify(previous.fields) !== JSON.stringify(fields)) throw Error(`Dados diferentes para ${fields.name}. Confira as linhas repetidas.`);
      return previous;
    }
    const entry = {fields, children};
    map.set(key, entry);
    return entry;
  }
  for (const [index, row] of rows.entries()) {
    const values = row.map(value => String(value ?? "").trim());
    if (!values.some(Boolean)) continue;
    let field = "";
    let found = "";
    const check = (column, value, validate) => {
      field = column;
      found = value || "(vazio)";
      return validate();
    };
    try {
      const [name, classification, available, category, participation, gender, start, end, minimum, maximum,
        categoryAvailable, proof, proofType, proofGender, slots, proofMinimum, proofAvailable, female, male] = values;
      if (!name || name.length > 80 || category?.length > 80 || proof?.length > 100) throw Error("Confira os nomes da modalidade, categoria e prova.");
      const enabled = value => choice(value, ["Sim", "Não"], "Sim") === "Sim";
      const sex = value => {
        const selected = choice(value, ["Feminino", "Masculino", "Misto"], null);
        return selected === "Misto" ? null : selected;
      };
      const group = add(groups, {name, classification:check("Classificação", classification, ()=>choice(classification, ["Individual", "Coletiva"])), enabled:enabled(available)}, new Map());
      if (!category) {
        if (values.slice(4).some(Boolean)) throw Error("Informe a categoria para preencher os campos seguintes.");
        continue;
      }
      const type = check("Participação", participation, ()=>choice(participation, ["Individual", "Equipe"]));
      field = found = "";
      const min = check("Mínimo", minimum, ()=>integer(minimum, 1, 200, 1));
      const max = check("Máximo", maximum, ()=>integer(maximum, min, 200, 1));
      const birthYearStart = check("Ano inicial", start, ()=>integer(start, 1900, 2100));
      const birthYearEnd = check("Ano final", end, ()=>integer(end, 1900, 2100));
      if (max < min || (type === "Individual" && (min !== 1 || max !== 1))) throw Error("Confira o mínimo e o máximo de atletas. Em uma inscrição individual, ambos devem ser 1.");
      if ((birthYearStart === null) !== (birthYearEnd === null) || birthYearStart > birthYearEnd) throw Error("Preencha os dois anos de nascimento em ordem crescente ou deixe ambos vazios.");
      const division = add(group.children, {name:category,type,gender:check("Sexo da categoria", gender, ()=>sex(gender)),min,max,birthYearStart,birthYearEnd,enabled:enabled(categoryAvailable)}, new Map());
      field = found = "";
      if (!proof) {
        if (values.slice(12).some(Boolean)) throw Error("Informe o nome da prova para preencher seus campos.");
        continue;
      }
      const slotsPerSchool = check("Vagas por escola", slots, ()=>integer(slots, 0));
      const minAthletes = check("Mínimo da prova", proofMinimum, ()=>integer(proofMinimum, 0));
      if (slotsPerSchool !== null && minAthletes > slotsPerSchool) {
        field = "Vagas por escola e mínimo da prova";
        found = `${slotsPerSchool} vagas, mínimo ${minAthletes}`;
        throw Error("O mínimo da prova não pode exceder as vagas.");
      }
      const minFemale = check("Mínimo do feminino", female, () => integer(female, 0));
      const minMale = check("Mínimo do masculino", male, () => integer(male, 0));
      if ((minFemale !== null || minMale !== null) &&
        (division.fields.gender || sex(proofGender) || slotsPerSchool === null || (minFemale ?? 0) + (minMale ?? 0) > slotsPerSchool)) {
        throw Error("Informe mínimos por sexo apenas em provas mistas e confira as vagas.");
      }
      add(division.children, {name:proof,type:check("Tipo da prova", proofType, ()=>choice(proofType, ["Individual","Revezamento"])),gender:check("Sexo da prova", proofGender, ()=>sex(proofGender)),
        slotsPerSchool,minAthletes,minFemale,minMale,enabled:enabled(proofAvailable)});
    } catch (error) {
      issues.push({line:index + 2, field, found, message:error.message});
    }
  }
  if (issues.length) {
    const first = issues[0];
    throw Object.assign(Error(`Linha ${first.line}. ${first.message}`), {issues});
  }
  if (!groups.size) throw Error("A planilha não contém modalidades.");
  return groups;
}

export function planSportsImport(event, groups, newId = () => crypto.randomUUID()) {
  const modalities = (event.modalities || []).map(row=>({...row}));
  const categories = (event.categories || []).map(row=>({...row,proofs:[...(row.proofs || [])]}));
  const changes = {modalities:0,categories:0,proofs:0};
  const preview = [];
  for (const group of groups.values()) {
    let modality = modalities.find(row=>modalityKey(row.name)===modalityKey(group.fields.name));
    if (!modality) {
      modality = {...group.fields,id:newId()};
      modalities.push(modality);
      changes.modalities++;
      preview.push([modality.name,"—","—"]);
    } else if (modality.classification !== group.fields.classification) {
      throw Error(`${modality.name} já existe com outra classificação.`);
    }
    for (const division of group.children.values()) {
      let category = categories.find(row=>row.modalityId===modality.id && modalityKey(row.name)===modalityKey(division.fields.name));
      if (!category) {
        category = {...division.fields,id:newId(),modalityId:modality.id,modality:modality.name,classification:modality.classification,proofs:[]};
        categories.push(category);
        changes.categories++;
        preview.push([modality.name,category.name,"—"]);
      }
      for (const {fields} of division.children.values()) {
        if (category.proofs.some(proof=>modalityKey(proof.name)===modalityKey(fields.name))) continue;
        category.proofs.push({...fields,id:newId()});
        changes.proofs++;
        preview.push([modality.name,category.name,fields.name]);
      }
    }
  }
  return {event:{...event,modalities,categories},changes,preview};
}
