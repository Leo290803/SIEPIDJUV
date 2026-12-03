import test from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "read-excel-file/node";
import { createReportXlsx } from "../src/reports/exportXlsx.js";
import { exampleRows, headers, parseSportsRows, planSportsImport, sportsRows } from "../src/eventSportsSpreadsheet.js";

test("modelo Excel gera modalidades, categorias e provas e pode ser exportado novamente", async () => {
  async function readWorkbook(rows) {
    const blob = await createReportXlsx({columns:headers.map((label,key)=>({label,key})),rows:rows.map(cells=>({cells}))});
    return parseSportsRows(await readSheet(Buffer.from(await blob.arrayBuffer()),1));
  }
  const empty = {modalities:[],categories:[]};
  const plan = planSportsImport(empty,await readWorkbook(exampleRows));
  assert.deepEqual(plan.changes,{modalities:2,categories:2,proofs:1});
  assert.deepEqual(empty,{modalities:[],categories:[]});
  const repeat = planSportsImport(plan.event,await readWorkbook(sportsRows(plan.event)));
  assert.deepEqual(repeat.changes,{modalities:0,categories:0,proofs:0});
  assert.deepEqual(repeat.event,plan.event);
});

test("planilha identifica valores inválidos antes da confirmação", () => {
  const row = [...exampleRows[1]];
  row[15] = 3;
  assert.throws(()=>parseSportsRows([headers,row]),/Linha 2.*mínimo da prova/);
});

test("importação reúne erros de linhas diferentes e mostra os valores encontrados", () => {
  const relay = [...exampleRows[1]];
  relay[4] = "Revezamento";
  const mixed = [...exampleRows[1]];
  mixed[5] = "Inválido";
  assert.throws(()=>parseSportsRows([headers,relay,mixed]), error => {
    assert.deepEqual(error.issues.map(({line,field,found})=>({line,field,found})),[
      {line:2,field:"Participação",found:"Revezamento"},
      {line:3,field:"Sexo da categoria",found:"Inválido"},
    ]);
    return true;
  });
});

test("Misto aceita ambos os sexos na categoria e na prova", () => {
  const row = [...exampleRows[1]];
  row[5] = "Misto";
  row[13] = "Misto";
  const {event} = planSportsImport({},parseSportsRows([headers,row]));
  assert.equal(event.categories[0].gender,null);
  assert.equal(event.categories[0].proofs[0].gender,null);
});
