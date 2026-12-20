export const clone=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function prompts(p){if(!p||!Array.isArray(p.prompts))throw Error('该预设没有可识别的 prompts 数组');const seen=new Set();return p.prompts.filter(x=>x&&typeof x.identifier==='string'&&x.identifier).map(x=>{if(seen.has(x.identifier))throw Error('预设包含重复条目标识，请先整理');seen.add(x.identifier);return x;});}
const norm=s=>String(s??'').trim().replace(/\s+/g,' ').toLowerCase();
function groups(p){if(!Array.isArray(p.prompt_order))return [];const seen=new Set();for(const g of p.prompt_order){if(!g||g.character_id==null||!Array.isArray(g.order)||seen.has(String(g.character_id)))throw Error('预设顺序组不兼容或重复');seen.add(String(g.character_id));const ids=new Set();for(const o of g.order){if(!o||typeof o.identifier!=='string'||ids.has(o.identifier))throw Error('预设顺序条目不兼容或重复');ids.add(o.identifier);}}return p.prompt_order;}
export function makePatch(source,ids){const all=prompts(source),chosen=new Set(ids),names=new Map(all.map(p=>[p.identifier,p.name])),counts=new Map();for(const p of all){const n=norm(p.name);counts.set(n,(counts.get(n)||0)+1);}const anchor=o=>({id:o.identifier,name:counts.get(norm(names.get(o.identifier)))===1?String(names.get(o.identifier)??''):''});const order=groups(source).map(g=>({character_id:g.character_id,order:g.order.filter(o=>chosen.has(o.identifier)),anchors:g.order.flatMap((o,i)=>chosen.has(o.identifier)?[{id:o.identifier,left:g.order.slice(0,i).reverse().filter(x=>!chosen.has(x.identifier)).slice(0,4).map(anchor),right:g.order.slice(i+1).filter(x=>!chosen.has(x.identifier)).slice(0,4).map(anchor)}]:[])}));return {format:2,entries:clone(all.filter(p=>chosen.has(p.identifier))),order:clone(order)};}
export function diffIds(original,personal){const map=new Map(prompts(original).map(p=>[p.identifier,p]));const order=(p,id)=>groups(p).map(g=>[g.character_id,g.order.find(x=>x.identifier===id)?.enabled??null]);return prompts(personal).filter(p=>!map.has(p.identifier)||!same(map.get(p.identifier),p)||!same(order(original,p.identifier),order(personal,p.identifier))).map(p=>p.identifier);}
// A plan is an isolated draft. The target is never mutated. Pending rows are not silently appended.
export function planMerge(target,patch,decisions={},mode='anchor'){
 const out=clone(target),base=prompts(out),gs=groups(out);if(!gs.length)throw Error('目标预设没有可识别的提示词顺序组');
 const map=new Map(base.map(p=>[p.identifier,p])),entries=prompts({prompts:patch.entries}),accepted=[],skipped=[];
 for(const e of entries){const exists=map.has(e.identifier);if(decisions[e.identifier]==='skip'||exists&&decisions[e.identifier]!=='replace'){skipped.push(e.identifier);continue;}if(exists)out.prompts[out.prompts.findIndex(p=>p?.identifier===e.identifier)]=clone(e);else out.prompts.push(clone(e));accepted.push(e.identifier);}
 const chosen=new Set(accepted), sourceGroups=Array.isArray(patch.order)?patch.order:[], plans=[],placed=new Set();
 const targetNames=new Map(base.map(p=>[p.identifier,norm(p.name)])), nameIds=new Map();for(const [id,n] of targetNames){if(!n)continue;if(!nameIds.has(n))nameIds.set(n,[]);nameIds.get(n).push(id);}
 for(const g of gs){const exact=sourceGroups.find(s=>String(s.character_id)===String(g.character_id));const fallback=!exact&&gs.length===1&&sourceGroups.length===1?sourceGroups[0]:null;const src=exact||fallback;const relevant=(src?.order||[]).filter(o=>chosen.has(o.identifier));const moving=new Set(relevant.map(o=>o.identifier));const order=clone(g.order.filter(o=>!moving.has(o.identifier))),pending=[],notes=Object.create(null);const stable=new Set(order.map(o=>o.identifier));const after=new Map();
  const stableOrder=order.map(o=>o.identifier),stableRank=new Map(stableOrder.map((id,i)=>[id,i]));
  const label=id=>base.find(p=>p.identifier===id)?.name||id;
  // Distance comes before match type: a nearby unique name beats a remote ID.
  function resolve(list){for(const [distance,a] of (list||[]).entries()){
   const byName=(nameIds.get(norm(a.name))||[]).filter(id=>stable.has(id));const idMatch=stable.has(a.id),nameMatch=!!a.name&&byName.length===1;
   if(idMatch&&nameMatch&&byName[0]!==a.id)return {ambiguous:true,distance};
   if(idMatch)return {id:a.id,kind:'ID',distance};
   if(nameMatch)return {id:byName[0],kind:'名称',distance};
  }return null;}
  for(const o of relevant){placed.add(o.identifier);const a=src.anchors?.find(x=>x.id===o.identifier),l=resolve(a?.left),r=resolve(a?.right);const li=l?.id==null?-1:stableRank.get(l.id),ri=r?.id==null?-1:stableRank.get(r.id);
   const context=a?`原位置：${a.left?.[0]?.name||a.left?.[0]?.id||'组首'} → 个人条目 → ${a.right?.[0]?.name||a.right?.[0]?.id||'组尾'}`:'';
   let reason=mode==='manual'?'自由缝制：请选择位置':fallback?'顺序组已变化，请确认位置':!a?'旧补丁未记录位置':l?.ambiguous||r?.ambiguous?'锚点 ID 与名称指向不同条目':!l&&!r?'未找到可靠锚点':l&&r&&li>=ri?'前后锚点顺序冲突':null;
   let side=null;
   if(!reason){
    if(l?.distance===0&&r?.distance===0){if(ri===li+1)side='left';else reason='新版在两个原始邻居之间新增或移动了条目，无法确定插入点';}
    else if(l?.distance===0)side='left';
    else if(r?.distance===0)side='right';
    else reason='最近邻居均未找到，仅匹配到远处锚点';
   }
   if(!reason&&side==='left'&&!a.right?.length&&li!==stableOrder.length-1)reason='原组尾位置发生变化，请确认';
   if(!reason&&side==='right'&&!a.left?.length&&ri!==0)reason='原组首位置发生变化，请确认';
   if(reason){pending.push({row:clone(o),reason:reason+(context?' · '+context:'')});continue;}
   const anchor=side==='left'?l.id:r.id;const pos=side==='left'?order.findIndex(x=>x.identifier===(after.get(anchor)||anchor))+1:order.findIndex(x=>x.identifier===anchor);
   if(pos<0||(r?.id&&pos>order.findIndex(x=>x.identifier===r.id))){pending.push({row:clone(o),reason:'与前一条迁移位置冲突 · '+context});continue;}
   order.splice(pos,0,clone(o));if(side==='left')after.set(anchor,o.identifier);notes[o.identifier]=`自动定位 · ${side==='left'?'紧跟':'位于'}「${label(anchor)}」${side==='right'?'之前':''}（${side==='left'?l.kind:r.kind}匹配） · ${context}`;
  }
  for(const o of order)if(chosen.has(o.identifier))placed.add(o.identifier);
  plans.push({group:g.character_id,order,pending,notes});
 }
 // Entries not represented by a compatible source group need an explicit destination and enabled state.
 const unassigned=accepted.filter(id=>!placed.has(id)).map(id=>({row:{identifier:id,enabled:false},reason:'来源没有匹配的顺序组；请选择目标组与位置（默认关闭）'}));
 return {out,plans,unassigned,accepted,skipped};
}
export function finishPlan(plan){if(plan.unassigned.length||plan.plans.some(g=>g.pending.length))throw Error('请先确认全部待定位条目的位置');const out=clone(plan.out);for(const g of plan.plans){const target=out.prompt_order.find(x=>String(x.character_id)===String(g.group));target.order=clone(g.order);}groups(out);return out;}
export function moveRow(group,id,before=null){const i=group.order.findIndex(o=>o.identifier===id);if(i<0)throw Error('找不到条目');if(before===id)return;const [o]=group.order.splice(i,1);const j=before===null?group.order.length:group.order.findIndex(x=>x.identifier===before);if(j<0){group.order.splice(i,0,o);throw Error('目标位置已变化');}group.order.splice(j,0,o);group.notes[id]='手动定位';}
export function placePending(group,item,before=null){if(group.order.some(x=>x.identifier===item.row.identifier))throw Error('该组已存在此条目');const j=before===null?group.order.length:group.order.findIndex(x=>x.identifier===before);if(j<0)throw Error('目标位置已变化');group.order.splice(j,0,clone(item.row));group.notes[item.row.identifier]='手动定位';}
