// Anonymized equivalent of the 342-scenario matrix of the old guide (structure only, fictional data).
// Old engine: 38 (day, phase option) pairs x 3 energies x 3 time budgets = 342. Here the same shape is generated for a
// fictional 12-day package (phase options per day: 4,1,1,4,1,5,5,5,1,4,4,3 = 38) and run through the NEW engine.
// This proves the contract/engine handle the same SHAPE; it does NOT prove equivalence with the real private package.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePackage} from '../tools/validate-package.mjs';
import {nextAction,selectPlanB} from '../src/next.mjs';
import {load,clone} from './helpers.mjs';

const PHASES=[4,1,1,4,1,5,5,5,1,4,4,3],SHORE=5,LAST=11;
const ENERGIES=['low','ok','unknown'];   // contract has low|ok; "unknown" = not entered (old: low|mid|good)
const BUDGETS=[30,60,120];               // minutes left to the day's hard goal
const pad=n=>String(n).padStart(2,'0');
const hhmm=m=>`${pad(Math.floor(m/60))}:${pad(m%60)}`;

export function buildMatrixPackage(budget){
  const base=load('TRIP_PACKAGE_EXAMPLE.json');
  const p=clone(base);
  p.stages=[];p.days=[];p.activities=[];p.deadlines=[];p.programs=[];p.plan_b_rules=[];p.routes=[];p.checks=[];
  p.places=[{id:'pl-museum',name:'Muzeum',kind:'attraction'}];
  p.emergency=[{id:'em-nonet',scenario:'no_internet',steps:['Uzyj lokalnej kopii planu.']}];
  p.hub_links=[base.hub_links[0],{id:'hub-airport',contexts:['city','airport'],label:'Trasa na lotnisko',kind:'map',url:'https://example.invalid/route?to=Northport%20Airport',availability:'internet_required',manual_launch:'Otworz mape i wpisz lotnisko.'}];
  p.plan_b_rules.push({id:'pb-unknown',trigger:'unknown_stage',recommendation:{decision:'Nie znasz etapu: najpierw termin krytyczny.'}});
  PHASES.forEach((k,i)=>{
    const n=i+1,day=`m${n}`,st=`st-m${n}`,date=`2030-05-${pad(i+1)}`;
    p.stages.push({id:st,context:'city',label:`Etap ${n}`,time_basis:'zone',timezone:'America/Chicago',country:'US',phases:Array.from({length:k},(_,j)=>({id:`ph-m${n}-${j+1}`,label:`Faza ${j+1}`}))});
    p.days.push({id:day,date,title:`Dzien ${n}`,timezone:'America/Chicago',stage_ids:[st],hard_summary:'Powrot wg celu planu.'});
    const T=600+budget; // "now" is 10:00 local, the hard goal is `budget` minutes later
    p.deadlines.push({id:`dl-m${n}`,day_id:day,label:'Cel powrotu',kind:'plan_target',time_role:'target',time:hhmm(T),stage_id:st,rev:1});
    p.activities.push({id:`a-m${n}-ret`,day_id:day,stage_id:st,order:3,title:'Powrot',priority:'HARD',time_kind:'plan_target',deadline_id:`dl-m${n}`},
      {id:`a-m${n}-fun`,day_id:day,stage_id:st,order:1,title:'Atrakcja',priority:'SOFT',time_kind:'plan_target'},
      {id:`a-m${n}-alt`,day_id:day,stage_id:st,order:2,title:'Lokalna alternatywa',priority:'OPTIONAL',time_kind:'plan_target'});
    p.programs.push({id:`prog-m${n}-main`,day_id:day,label:'Podstawowy',kind:'main',activity_ids:[`a-m${n}-fun`,`a-m${n}-ret`],rev:1},
      {id:`prog-m${n}-alt`,day_id:day,label:'Alternatywny',kind:'alternate',activity_ids:[`a-m${n}-alt`,`a-m${n}-ret`],rev:1});
    const late={id:`pb-m${n}-late`,day_id:day,trigger:'time_short',priority:90,rank_class:'safety',relative_to_deadline_id:`dl-m${n}`,when:{remaining_min_at_most:60},
      recommendation:{decision:i===SHORE?'Zostan z grupa i wracaj teraz.':'Wracaj teraz, odpusc reszte.',keep_activity_ids:[`a-m${n}-ret`],drop_activity_ids:[`a-m${n}-fun`],protect_deadline_ids:[`dl-m${n}`],action_link_id:i===LAST?'hub-airport':'hub-rideshare'}};
    p.plan_b_rules.push(late,{id:`pb-m${n}-energy`,day_id:day,trigger:'family_energy',priority:55,when:{family_energy_is:'low'},recommendation:{decision:'Energia niska: lokalny program alternatywny.',switch_to_program_id:`prog-m${n}-alt`,protect_deadline_ids:[`dl-m${n}`]}});
  });
  return p;
}

const NOW=(i)=>Date.parse(`2030-05-${pad(i+1)}T15:00:00Z`); // 10:00 CDT
const stateFor=(i,energy)=>({activities:{},...(energy==='unknown'?{}:{family_energy:{level:energy,at:new Date(NOW(i)-10*60e3).toISOString(),day_id:`m${i+1}`}})});

test('wygenerowany pakiet matrycy przechodzi walidator kontraktu (3 budzety)',()=>{
  for(const b of BUDGETS){const r=validatePackage(JSON.stringify(buildMatrixPackage(b)));assert.deepEqual(r.errors,[],'budzet '+b);}
});
test('342 scenariusze: zawsze istnieje decyzja; czas krotki daje krytyczny termin i regule bezpieczenstwa; energia low => alternatywa; nieznana energia => sprawdz',()=>{
  let count=0;const pkgs=Object.fromEntries(BUDGETS.map(b=>[b,buildMatrixPackage(b)]));
  const shown=[];
  PHASES.forEach((k,i)=>{
    for(let j=0;j<k;j++)for(const energy of ENERGIES)for(const b of BUDGETS){
      const pkg=pkgs[b],day=pkg.days[i],phase=`ph-m${i+1}-${j+1}`,state=stateFor(i,energy);
      const c={pkg,day,nowMs:NOW(i),state,phase,deviceZone:'Europe/Warsaw'};
      const na=nextAction(c),pb=selectPlanB(c);
      const decision=pb.primary?.rule.recommendation.decision||na.activity?.title||na.deadline?.label;
      assert.ok(typeof decision==='string'&&decision.length>0,`brak decyzji ${day.id}/${phase}/${energy}/${b}`);
      assert.ok(['deadline','activity','needs_check','blocked','all_done'].includes(na.type));
      if(b<=60){ // za malo czasu: najpierw termin krytyczny + regula bezpieczenstwa jako primary
        assert.equal(na.type,'deadline',`${day.id}/${b}`);assert.equal(na.suggest_plan_b,true);
        assert.equal(pb.primary.rule.id,`pb-m${i+1}-late`);assert.equal(pb.primary.advisory,true);
        const link=pkg.hub_links.find(h=>h.id===pb.primary.rule.recommendation.action_link_id);assert.ok(link.url.startsWith('https://'));
      }else{
        assert.notEqual(na.type,'deadline');
        if(energy==='low'){assert.equal(pb.primary.rule.id,`pb-m${i+1}-energy`);assert.equal(pb.primary.program.admissible,true);}
        else if(energy==='ok')assert.equal(pb.primary,null);
        else{assert.equal(pb.primary,null);assert.ok(pb.needs_check.some(x=>x.rule.id===`pb-m${i+1}-energy`),'nieznana energia => do sprawdzenia');}
      }
      // zadna rekomendacja nie odpuszcza czynnosci HARD
      for(const m of pb.matches)for(const id of m.rule.recommendation.drop_activity_ids||[])assert.notEqual(pkg.activities.find(a=>a.id===id).priority,'HARD');
      // analogi dwoch kontroli tresci ze starego testu
      if(i===LAST&&j===0&&b===30&&energy==='low')assert.match(pkg.hub_links.find(h=>h.id===pb.primary.rule.recommendation.action_link_id).url,/Airport/);
      if(i===SHORE&&j===2&&b===30&&energy==='low')assert.match(pb.primary.rule.recommendation.decision,/Zostan z grupa/);
      count++;shown.push(`${day.id}`);
    }
  });
  assert.equal(count,342);assert.equal(new Set(shown).size,12);
});
test('matryca: nieznana faza daje regule unknown_stage dla kazdego dnia (nie udaje, ze etap jest znany)',()=>{
  const pkg=buildMatrixPackage(120);
  pkg.days.forEach((day,i)=>{const r=selectPlanB({pkg,day,nowMs:NOW(i),state:stateFor(i,'ok'),phase:''});assert.ok(r.matches.some(m=>m.rule.id==='pb-unknown'),day.id);});
});
