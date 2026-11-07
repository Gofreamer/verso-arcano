import assert from "node:assert/strict";
import test from "node:test";
import { database, initialTier } from "../lib/firebase/data";
import type { Document, Writer } from "../lib/firebase/firestore";
import { campaignCommand } from "../lib/firebase/workflow";
import { pantheon } from "../lib/pantheon";

test("campanha: aprovações, isolamento, juramentos, histórico e maestria", async () => {
  const tables=new Map<string,Map<string,Document>>();
  const table=(key:string)=>{
    if(!tables.has(key)) tables.set(key,new Map());
    return tables.get(key)!;
  };
  const db:Writer={
    async get(collection,id){return table(collection).get(id) ?? null;},
    async list(collection,filter) {
      return [...table(collection).values()].filter(row=>!filter || row[filter.field]===filter.value);
    },
    put(collection,id,value){table(collection).set(id,structuredClone({...value,id}));},
    delete(collection,id){table(collection).delete(id);},
  };
  for(const uid of ["player","stranger","master"]) db.put("profiles",uid,{role:uid==="master"?"master":"player"});
  const run=(actor:string,action:string,input:Record<string,string>,ai=false)=>campaignCommand(db,actor,action,input,ai);
  const player=database({id:"player",master:false},db);
  const stranger=database({id:"stranger",master:false},db);
  const {id:character}=await run("player","character",{name:"Iara",level:"99",owner_id:"stranger"});
  assert.equal((await db.get("characters",character))?.level,undefined);
  assert.equal((await db.get("characters",character))?.xp,undefined);
  await assert.rejects(run("player","character_capacity",{character,carry_capacity:"80"}),/reservada/);
  await assert.rejects(run("master","character_capacity",{character,carry_capacity:"0"}),/maior que zero/);
  await run("master","character_capacity",{character,carry_capacity:"75.5"});
  await run("player","character",{id:character,name:"Iara",fears:"Perder a voz",phobias:"Alturas",
    strengths:"Persistência",personality:"",carry_capacity:"9999"});
  assert.equal((await db.get("characters",character))?.carry_capacity,75.5);
  assert.equal((await db.get("characters",character))?.fears,"Perder a voz");
  assert.equal((await db.get("characters",character))?.phobias,"Alturas");
  assert.equal((await db.get("characters",character))?.strengths,"Persistência");
  assert.equal((await stranger.from("characters").eq("id",character).maybeSingle()).data,null);
  await assert.rejects(run("stranger","character",{id:character,name:"Falso"}),/indisponível/);
  await assert.rejects(run("player","progress",{character,level:"99"}),/reservada/);
  await assert.rejects(run("player","attribute_def",{name:"Furtividade"}),/reservada/);
  const skill=await run("master","attribute_def",{
    name:"Furtividade",minimum:"0",maximum:"5",baseline:"1",description:"Mover-se sem chamar atenção.",
  });
  assert.deepEqual((await player.from("attributes").eq("character_id",character)).data,[]);
  assert.deepEqual((await player.from("attribute_defs")).data,[]);
  await assert.rejects(run("player","attribute",{character,id:skill.id,value:"5"}),/reservada/);
  await run("master","attribute",{character,id:skill.id,value:"3"});
  assert.equal((await player.from("attributes").eq("character_id",character).single()).data?.value,3);
  assert.equal((await player.from("attribute_defs").eq("id",skill.id).single()).data?.description,"Mover-se sem chamar atenção.");
  const secondCharacter=await run("player","character",{name:"Lia"});
  assert.deepEqual((await player.from("attributes").eq("character_id",secondCharacter.id)).data,[]);
  await run("master","attribute",{character:secondCharacter.id,id:skill.id,value:"2"});
  const assignment=character+"_"+skill.id;
  const localEdit={character,id:assignment,name:"Passos Silenciosos",minimum:"0",maximum:"10",value:"6",description:"Detalhe de Iara."};
  await assert.rejects(run("player","attribute_edit",localEdit),/reservada/);
  await run("master","attribute_edit",localEdit);
  assert.equal((await db.get("attributes",assignment))?.snapshot.name,"Passos Silenciosos");
  assert.equal((await db.get("attributes",secondCharacter.id+"_"+skill.id))?.snapshot.name,"Furtividade");
  assert.equal((await db.get("attributes",secondCharacter.id+"_"+skill.id))?.value,2);
  await run("master","attribute_remove",{character:secondCharacter.id,id:secondCharacter.id+"_"+skill.id});
  assert.equal(await db.get("attributes",secondCharacter.id+"_"+skill.id),null);
  assert.ok(await db.get("attributes",assignment));
  await assert.rejects(run("player","role",{id:"player",role:"master"}),/reservada/);
  const {id:oath}=await run("player","oath",{character,formula:"Juro guardar a chama",ritual_date:"2026-11-06",object:"Lâmina",category:"Espada"});
  const [item]=await db.list("items");
  assert.equal(item.quantity,0);
  await assert.rejects(run("stranger","oath",{id:oath,character}),/novo registro/);
  assert.equal((await stranger.from("oaths").select("*")).data?.length,0);
  await run("master","oath_decide",{character,id:oath,decision:"confirmed",notes:"Somente mestre"});
  assert.equal((await db.get("items",item.id))?.quantity,1);
  assert.deepEqual((await player.from("audit")).data,[]);

  const formula="Da brasa guardo o clarão,\nDa noite desfaço o grilhão.";
  const proposal={character,item:item.id,name:"Brasa",formula,intention:"Iluminar um passo",
    image_url:"https://example.com/brasa.gif",category:"Técnica",proposed_cost:"20",proposed_damage:"2d6"};
  await assert.rejects(run("player","submit",{...proposal,image_url:"javascript:alert(1)"}),/URL HTTPS/);
  await assert.rejects(run("player","submit",{...proposal,proposed_cost:"-1"}),/Valor numérico/);
  const pending=await run("player","submit",{...proposal,status:"approved"});
  const spell=pending.id;
  const privateResult={mestre:{observacao:"Alerta privado"},imersiva:{manifestacao:"Rascunho da IA"}};
  db.put("ai_analyses",pending.review!,{review_id:pending.review,result:privateResult});
  assert.deepEqual((await player.from("ai_analyses").eq("id",pending.review!)).data,[]);
  assert.deepEqual((await database({id:"master",master:true},db).from("ai_analyses").single()).data?.result,privateResult);
  assert.equal((await player.from("spell_reviews").eq("id",pending.review!).single()).data?.immersive,undefined);
  await assert.rejects(run("player","submit",{...proposal,id:spell}),/revisão/);
  await assert.rejects(run("player","review",{id:spell,decision:"approved"}),/reservada/);
  const {id:advanced}=await run("master","tier",{name:"Elevado",rank:"1",limits:"Campanha",max_range:"100",max_duration:"10",max_cost:"20"});
  const approval={id:spell,review_id:pending.review!,decision:"approved",tier:initialTier.id,effect:"Ilumina um passo",
    limitations:"Escuridão comum",range:"2",duration:"1",cost:"1",cooldown:"Uma rodada",damage:"1d4",
    immersive_name:"Luz da Brasa",manifestation:"O carvão se acende.",immersive_description:"A luz morna ilumina um passo.",consequence:"Não publicar na aprovação."};
  await assert.rejects(run("master","review",{...approval,tier:advanced}),/Tier acima/);
  await assert.rejects(run("master","review",{...approval,range:"999"}),/limites/);
  await run("master","review",approval);
  assert.equal((await player.from("spells").eq("id",spell).single()).data?.status,"approved");
  const savedSpell=(await player.from("spells").eq("id",spell).single()).data;
  const approved=(await player.from("spell_reviews").eq("id",pending.review!).single()).data;
  assert.equal(savedSpell?.formula,formula);
  assert.equal(savedSpell?.image_url,proposal.image_url);
  assert.equal(savedSpell?.category,proposal.category);
  assert.equal(savedSpell?.proposal.cost,20);
  assert.equal(approved?.cost,1);
  assert.equal(approved?.damage,"1d4");
  assert.equal(approved?.effect,approval.effect);
  assert.equal(approved?.consequence,"");
  assert.deepEqual(approved?.immersive,{
    name:approval.immersive_name,manifestation:approval.manifestation,description:approval.immersive_description,
  });
  assert.doesNotMatch(JSON.stringify(approved),/Alerta privado|Rascunho da IA/);
  assert.deepEqual((await player.from("ai_analyses")).data,[]);
  assert.deepEqual((await stranger.from("spell_reviews").eq("spell_id",spell)).data,[]);

  const masteryRequest=await run("player","submit",{...proposal,kind:"mastery",parent:spell,formula:"Da brasa, faz-se o clarão."},true);
  const mastery=masteryRequest.id;
  await run("master","manual",{id:mastery});
  await run("master","review",{...approval,id:mastery,review_id:masteryRequest.review!,range:"999",damage:"99d6",cooldown:"Nenhuma",immersive_description:"Outro efeito"});
  const masteryApproval=await db.get("spell_reviews",masteryRequest.review!);
  assert.equal(masteryApproval?.range_m,2);
  assert.equal(masteryApproval?.damage,"1d4");
  assert.equal(masteryApproval?.cooldown,"Uma rodada");
  assert.equal(masteryApproval?.immersive.description,approval.immersive_description);

  const first=await run("player","submit",{...proposal,kind:"revision",parent:spell});
  const revision=first.id;
  await run("master","review",{id:revision,review_id:first.review!,decision:"changes",feedback:"Explique a origem da luz."});
  const second=await run("player","submit",{...proposal,id:revision,formula:"No carvão floresce o clarão,\nContra o escuro se estende a mão."});
  await assert.rejects(run("master","review",{id:revision,review_id:first.review!,decision:"rejected",feedback:"Teste"}),/mudou/);
  await run("master","review",{id:revision,review_id:second.review!,decision:"rejected",feedback:"A fonte já se apagou.",consequence:"A cinza esfria entre seus dedos."});
  assert.equal((await player.from("spell_reviews").eq("id",second.review!).single()).data?.immersive,undefined);
  assert.equal((await player.from("spell_reviews").eq("id",second.review!).single()).data?.consequence,"A cinza esfria entre seus dedos.");
  assert.deepEqual(await db.list("spell_versions"),[]);

  const grant={character,name:"Passo de Névoa",category:"Técnica",cost:"7",
    duration_label:"Instantânea",damage:"1d6",effect:"Atravessa uma cortina de névoa."};
  await assert.rejects(run("player","grant_spell",grant),/reservada/);
  const gifted=await run("master","grant_spell",grant);
  const grantedSpell=(await player.from("spells").eq("id",gifted.id).single()).data;
  const grantedReview=(await player.from("spell_reviews").eq("id",gifted.review!).single()).data;
  assert.equal(grantedSpell?.status,"approved");
  assert.equal(grantedSpell?.formula,"");
  assert.equal(grantedReview?.cost,7);
  assert.equal(grantedReview?.duration_label,"Instantânea");
  assert.deepEqual((await stranger.from("spells").eq("id",gifted.id)).data,[]);
  const skillEdit={id:gifted.id,review_id:gifted.review!,name:"Passo Brumoso",category:"Técnica",
    cost:"5",duration_label:"Uma rodada",effect:"A névoa esconde seus passos."};
  await assert.rejects(run("player","spell_edit",skillEdit),/reservada/);
  await run("master","spell_edit",skillEdit);
  assert.equal((await db.get("spells",gifted.id))?.name,"Passo Brumoso");
  assert.equal((await db.get("spell_reviews",gifted.review!))?.cost,5);
  const resources={character,revision:"0",energy:"3",energy_max:"4",mana:"12",mana_max:"12",state:"Ferido"};
  await assert.rejects(run("player","combat_resources",resources),/reservada/);
  await run("master","combat_resources",resources);
  await assert.rejects(run("stranger","combat_action",{character,revision:"1"}),/indisponível/);
  await run("player","combat_cast",{id:gifted.id,review_id:gifted.review!,revision:"1",cost:"0"});
  assert.equal((await db.get("characters",character))?.energy,2);
  assert.equal((await db.get("characters",character))?.mana,7);
  await assert.rejects(run("player","combat_cast",{id:gifted.id,review_id:gifted.review!,revision:"1"}),/recursos mudaram/);
  await run("player","combat_action",{character,revision:"2"});
  assert.equal((await db.get("characters",character))?.energy,1);
  assert.equal((await db.get("characters",character))?.mana,7);
  await run("player","combat_cast",{id:gifted.id,review_id:gifted.review!,revision:"3"});
  assert.equal((await db.get("characters",character))?.mana,2);
  await assert.rejects(run("player","combat_action",{character,revision:"4"}),/Energia insuficiente/);
  await run("master","combat_resources",{...resources,revision:"4",mana:"2"});
  await assert.rejects(run("player","combat_cast",{id:gifted.id,review_id:gifted.review!,revision:"5"}),/Mana insuficiente/);
  assert.equal((await db.get("characters",character))?.energy,3);
  await assert.rejects(run("master","combat_resources",{...resources,revision:"5",energy:"5"}),/limites/);
  await assert.rejects(run("player","character_tier",{character,max_tier:advanced}),/reservada/);
  await run("master","character_tier",{character,max_tier:advanced});
  assert.equal((await db.get("characters",character))?.max_tier,advanced);

  const [bond]=await db.list("bonds");
  await run("master","bond_end",{character,id:bond.id});
  assert.equal((await db.get("items",item.id))?.quantity,0);
  const {id:lore}=await run("master","lore",{title:"Segredo",body:"Somente mestre"});
  const publicArchive=database(undefined,db);
  assert.deepEqual((await publicArchive.from("lore")).data,[]);
  await run("master","lore",{id:lore,title:"Revelação",body:"Publicado",published:"true"});
  assert.equal((await publicArchive.from("lore").single()).data?.title,"Revelação");
  assert.deepEqual((await publicArchive.from("spells")).data,[]);

  const potion={name:"Elixir",category:"Poção",rarity:"Raro",weight:"0.25",stackable:"on",consumable:"on"};
  await assert.rejects(run("player","catalog_create",potion),/reservada/);
  const template=await run("master","catalog_create",potion);
  assert.deepEqual((await player.from("item_catalog")).data,[]);
  await assert.rejects(run("player","catalog_grant",{id:template.id,character,quantity:"1"}),/reservada/);
  await run("master","catalog_grant",{id:template.id,character,quantity:"3"});
  const potions=(await db.list("items")).filter(row=>row.catalog_id===template.id);
  assert.deepEqual(potions.map(row=>row.quantity),[3]);
  const stack=potions[0];
  await assert.rejects(run("stranger","item_consume",{character,id:stack.id}),/indisponível/);
  await run("player","item_consume",{character,id:stack.id});
  assert.equal((await db.get("items",stack.id))?.quantity,2);
  await run("player","item_consume",{character,id:stack.id});
  await run("player","item_consume",{character,id:stack.id});
  assert.equal(await db.get("items",stack.id),null);
  assert.equal((await db.get("item_catalog",template.id))?.name,"Elixir");
  await run("master","catalog_grant",{id:template.id,character,quantity:"1"});
  assert.equal((await db.list("items")).find(row=>row.catalog_id===template.id)?.quantity,1);
  await run("master","catalog_grant",{id:template.id,character,quantity:"1000000000000"});
  await run("master","catalog_grant",{id:template.id,character,quantity:"1000000000000"});
  assert.equal((await db.list("items")).find(row=>row.catalog_id===template.id)?.quantity,2000000000001);
  await assert.rejects(run("master","catalog_grant",{id:template.id,character,quantity:"9007199254740993"}),/numérico/);

  const sword=await run("master","catalog_create",{name:"Espada",category:"Arma",rarity:"Comum",weight:"2",equippable:"on",slot_main:"on"});
  await run("master","catalog_grant",{id:sword.id,character,quantity:"2"});
  let weapons=(await db.list("items")).filter(row=>row.catalog_id===sword.id);
  await assert.rejects(run("player","item_equip",{character,id:weapons[0].id,slot:"head"}),/posição/);
  await run("player","item_equip",{character,id:weapons[0].id,slot:"main"});
  weapons=(await db.list("items")).filter(row=>row.catalog_id===sword.id);
  await assert.rejects(run("player","item_equip",{character,id:weapons[1].id,slot:"main"}),/ocupada/);
  await assert.rejects(run("player","item_consume",{character,id:weapons[0].id}),/consumível/);
  await run("player","item_unequip",{character,id:weapons[0].id});
  await run("player","item_equip",{character,id:weapons[1].id,slot:"main"});
  const edit={character,id:weapons[1].id,name:"Espada da guarda",category:"Arma",rarity:"Raro",weight:"2.5",quantity:"1"};
  await assert.rejects(run("player","item_edit",edit),/reservada/);
  await assert.rejects(run("player","item_delete",edit),/reservada/);
  await run("master","item_edit",edit);
  assert.equal((await db.get("items",edit.id))?.name,edit.name);
  assert.equal((await db.get("items",edit.id))?.equipped_slot,"main");
  await run("master","catalog_edit",{...edit,id:sword.id,name:"Espada do catálogo",equippable:"on",slot_main:"on"});
  assert.equal((await db.get("item_catalog",sword.id))?.name,"Espada do catálogo");
  await assert.rejects(run("master","catalog_delete",{id:sword.id}),/cópias/);
  for(const weapon of weapons) await run("master","item_delete",{character,id:weapon.id});
  assert.equal(await db.get("items",edit.id),null);
  await run("master","catalog_delete",{id:sword.id});
  assert.equal(await db.get("item_catalog",sword.id),null);
  const blessing={character,kind:"blessing",name:"Luz protetora",effect:"Um brilho protege a mão ferida.",duration:"Até o amanhecer",source:"Ritual"};
  await assert.rejects(run("player","condition_save",blessing),/reservada/);
  const condition=await run("master","condition_save",blessing);
  assert.equal((await player.from("conditions").eq("id",condition.id).single()).data?.name,blessing.name);
  assert.deepEqual((await stranger.from("conditions").eq("id",condition.id)).data,[]);
  await assert.rejects(run("master","condition_save",{...blessing,character:secondCharacter.id,id:condition.id,revision:"1"}),/nesta ficha/);
  await run("master","condition_save",{...blessing,id:condition.id,revision:"1",effect:"Nova descrição do efeito."});
  await assert.rejects(run("master","condition_end",{character,id:condition.id,revision:"1"}),/mudou/);
  await assert.rejects(run("player","condition_end",{character,id:condition.id,revision:"2"}),/reservada/);
  await run("master","condition_end",{character,id:condition.id,revision:"2"});
  assert.equal((await db.get("conditions",condition.id))?.status,"ended");
  assert.equal((await player.from("conditions").eq("character_id",character).eq("status","active")).data?.length,0);
  const injury=await run("master","condition_save",{...blessing,kind:"injury",name:"Corte na mão"});
  await assert.rejects(run("player","condition_delete",{character,id:injury.id,revision:"1"}),/reservada/);
  await run("master","condition_delete",{character,id:injury.id,revision:"1"});
  assert.equal(await db.get("conditions",injury.id),null);
  assert.equal((await player.from("pantheon")).data?.length,10);
  const elven=pantheon.filter(god=>god.tradition==="elven");
  assert.equal(elven.length,3);
  assert.ok(elven.every(god=>!god.myth && !god.myth_title));
  const elvenInput={...Object.fromEntries(Object.entries(elven[0]).map(([key,value])=>[key,String(value)])),published:"on",myth:"Mito não autorizado",myth_title:"Teste"};
  await run("master","pantheon_save",elvenInput);
  assert.equal((await db.get("pantheon",elven[0].id))?.myth,"");
  const god=pantheon[0];
  const godInput={...Object.fromEntries(Object.entries(god).map(([key,value])=>[key,String(value)])),published:""};
  await assert.rejects(run("player","pantheon_save",godInput),/reservada/);
  await run("master","pantheon_save",godInput);
  assert.equal((await player.from("pantheon").eq("id",god.id)).data?.length,0);
  assert.equal((await database({id:"master",master:true},db).from("pantheon").eq("id",god.id)).data?.length,1);
  await run("master","pantheon_save",{...godInput,published:"on"});
  assert.equal((await player.from("pantheon").eq("id",god.id)).data?.length,1);
  for(let index=0;index<30;index++) db.put("audit","old-"+index,{
    action:"old",created_at:"2020-01-01T00:00:00.000Z",
  });
  db.put("audit","old-ritual",{action:"oath_decide",target_id:"legacy-ritual",
    details:{notes:"Anotação permanente"},created_at:"2019-01-01T00:00:00.000Z"});
  await run("master","character_tier",{character,max_tier:initialTier.id});
  assert.equal((await db.list("audit")).length,25);
  assert.equal((await db.list("audit")).some(entry=>entry.id.startsWith("old-")),false);
  assert.equal((await db.get("oath_notes","legacy-ritual"))?.notes,"Anotação permanente");
  assert.deepEqual((await player.from("oath_notes")).data,[]);
  assert.equal((await db.get("conditions",condition.id))?.name,blessing.name);
});
