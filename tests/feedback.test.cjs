const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','app.js'),'utf8');
function fixture(content,{render=false,activitiesFetched=false}={}){
 const nodes=new Map();
 function node(tag=""){
  const classes=new Set(['hidden']);
  const result={tag,children:[],value:'',dataset:{},disabled:false,textContent:'',className:'',open:false,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},addEventListener(){},setAttribute(){},append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},
   querySelectorAll(selector){const matches=n=>selector.startsWith(".")?n.className?.split(" ").includes(selector.slice(1)):n.tag===selector;return this.children.flatMap(n=>[...(matches(n)?[n]:[]),...(n.querySelectorAll?.(selector)||[])])},
   querySelector(selector){return this.querySelectorAll(selector)[0]||null}
  };
  return result;
 }
 function get(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
 get('weekselect').value='feedback/week09-2026-12-21.md';
 let writes=0,readError=false;
 const ctx=vm.createContext({window:{ERYRI_API_BASE:'https://example.test',addEventListener(){}},document:{getElementById:get,createElement:node,querySelectorAll:()=>[],addEventListener(){}},sessionStorage:{getItem:()=>''},location:{hash:''},history:{},confirm:()=>true,Date,Intl,URLSearchParams,console,setInterval(){},fetch:async(url,opts)=>{
  if(url.includes('/api/file?')){if(readError)return {ok:false,status:401,json:async()=>({error:'Unauthorized'})};return {ok:true,json:async()=>({sha:'abc',content})}}
  if(url.endsWith('/api/feedback')){const body=JSON.parse(opts.body);assert.equal(body.sha,'abc');assert.equal(body.path,get('weekselect').value);content=body.content;writes++;return {ok:true,json:async()=>({sha:'def'})}}
  throw new Error('Unexpected request '+url)
 }});
 vm.runInContext(source,ctx);
 if(render){
  vm.runInContext('weeklyWorkoutData=async()=>({strength:{start_date:"2026-12-21",schedule:[{date:"2026-12-22",title:"Easy run",kind:"run"},{date:"2026-12-24",title:"Easy run",kind:"run"},{date:"2026-12-26",title:"Easy run",kind:"run"}]}});state.activitiesFetched='+activitiesFetched,ctx);
 }else vm.runInContext('renderSessions=async()=>{}',ctx);
 return {get,run:s=>vm.runInContext(s,ctx),get content(){return content},set content(v){content=v},get writes(){return writes},fail(){readError=true}};
}
const base='# Eryri test\n\n## Session comments\n- Tuesday 22 December — Easy run: Existing\n- Thursday 24 December — Run: **Not supplied**\n\n## Weekly observations\n- Recovery and energy: Existing energy\n\n## Session status\n- 2026-12-24 | run: Not happening\n';
test('create Sunday feedback and edit it, while retaining other sections',async()=>{
 const f=fixture(base),area=f.get('session-feedback-text'),save=f.get('session-feedback-save');
 await f.run('openSessionFeedback("Sun 27 Dec")');assert.equal(area.disabled,false);assert.equal(area.value,'');assert.equal(save.disabled,true);
 area.value='Rested\nFelt good';f.run('sessionSaveState()');assert.equal(save.disabled,false);await f.run('saveSessionFeedback()');
 assert.equal(f.writes,1);assert.match(f.content,/- Sunday 27 December: Rested\\nFelt good/);assert.match(f.content,/Thursday 24 December — Run: \*\*Not supplied\*\*/);assert.ok(f.content.endsWith('## Session status\n- 2026-12-24 | run: Not happening\n'));
 await f.run('openSessionFeedback("Sun 27 Dec")');assert.equal(area.value,'Rested\nFelt good');area.value='Edited';f.run('sessionSaveState()');await f.run('saveSessionFeedback()');assert.equal((f.content.match(/- Sunday 27 December:/g)||[]).length,1);assert.match(f.content,/Sunday 27 December: Edited/);
});
test('existing feedback loads and changes without duplicate',async()=>{
 const f=fixture(base);await f.run('openSessionFeedback("Tue 22 Dec")');assert.equal(f.get('session-feedback-text').value,'Existing');f.get('session-feedback-text').value='New';f.run('sessionSaveState()');await f.run('saveSessionFeedback()');assert.match(f.content,/Tuesday 22 December — Easy run: New/);
});
test('all seven days can open, including missing unscheduled days',async()=>{
 const f=fixture(base);for(const day of ['Mon 21 Dec','Tue 22 Dec','Wed 23 Dec','Thu 24 Dec','Fri 25 Dec','Sat 26 Dec','Sun 27 Dec']){await f.run('openSessionFeedback('+JSON.stringify(day)+')');assert.equal(f.get('session-feedback-text').disabled,false)}
});
test('missing whole section is created without changing unrelated content',async()=>{
 const f=fixture('# Eryri test\n\n## Notes\n- Keep me\n');await f.run('openSessionFeedback("Sun 27 Dec")');f.get('session-feedback-text').value='New';f.run('sessionSaveState()');await f.run('saveSessionFeedback()');assert.match(f.content,/## Notes\n- Keep me/);assert.match(f.content,/## Session comments\n- Sunday 27 December: New/);
});
test('concurrent new entry is not overwritten',async()=>{
 const f=fixture(base);await f.run('openSessionFeedback("Sun 27 Dec")');f.get('session-feedback-text').value='Mine';f.run('sessionSaveState()');f.content=base.replace('## Weekly observations','- Sunday 27 December: Other device\n\n## Weekly observations');await f.run('saveSessionFeedback()');assert.equal(f.writes,0);assert.match(f.get('session-feedback-message').textContent,/changed on another device/);
});
test('request error keeps editor disabled',async()=>{
 const f=fixture(base);f.fail();await f.run('openSessionFeedback("Sun 27 Dec")');assert.equal(f.get('session-feedback-text').disabled,true);assert.equal(f.get('session-feedback-save').disabled,true);
});
test('weekly form supplies missing fields and saves only changed values',async()=>{
 const f=fixture(base);await f.run('loadFeedback($("weekselect").value)');assert.equal(f.run('state.feedbackRows.length'),4);f.run('state.feedbackRows.find(r=>r.label==="Bouldering").area.value="New note"');f.content=base.replace('Existing energy','Other device');await f.run('$("save").onclick()');assert.match(f.content,/Recovery and energy: Other device/);assert.match(f.content,/- Bouldering: New note/);assert.doesNotMatch(f.content,/- Kit and fuel:/);
});
test('weekly missing section created; concurrent edit rejected',async()=>{
 const f=fixture('# Eryri test\n\n## Notes\nKeep me\n');await f.run('loadFeedback($("weekselect").value)');f.run('state.feedbackRows[0].area.value="Fresh"');await f.run('$("save").onclick()');assert.match(f.content,/## Weekly observations\n- Recovery and energy: Fresh/);assert.match(f.content,/## Notes\nKeep me/);
 f.run('state.feedbackRows[0].area.value="Mine"');f.content=f.content.replace('Fresh','Other device');await f.run('$("save").onclick()');assert.equal(f.writes,1);assert.match(f.get('savestatus').textContent,/changed on another device/);
});

test('rendered cards show saved daily and cancellation comments even when collapsed plan or unavailable sync',async()=>{
 const content=base.replace('- 2026-12-24 | run: Not happening','- 2026-12-24 | run: {"status":"Not happening","reason":"Calendar conflict","comment":"Thursday cancellation note"}\n- 2026-12-26 | run: {"status":"Not happening","reason":"Calendar conflict","comment":"Saturday cancellation note"}');
 for(const activitiesFetched of [false,true]){
  const f=fixture(content,{render:true,activitiesFetched});
  await f.run('renderSessions($("weekselect").value)');
  const cards=f.get('sessions').children;
  for(const [day,note] of [['Tue 22 Dec','Existing'],['Thu 24 Dec','Thursday cancellation note'],['Sat 26 Dec','Saturday cancellation note']]){
   const card=cards.find(c=>c.querySelector('h3')?.textContent.startsWith(day));assert.ok(card,day);
   const fold=card.querySelector('.session-feedback-fold');assert.ok(fold,day);
   assert.equal(fold.open,true,day);
   assert.equal(fold.querySelector('summary').textContent,'View feedback');
   assert.ok(fold.querySelectorAll('.session-feedback-copy').some(n=>n.textContent===note),day);
   assert.ok(!fold.querySelectorAll('.session-feedback-copy').some(n=>n.textContent==='No feedback recorded for this session.'),day);
  }
  const sunday=cards.find(c=>c.querySelector('h3')?.textContent.startsWith('Sun 27 Dec'));
  assert.equal(sunday.querySelector('.session-feedback-fold').querySelector('summary').textContent,'No feedback yet');
  assert.equal(f.writes,0);
 }
});
test('new date-only feedback appears immediately on the card after saving',async()=>{
 const f=fixture(base,{render:true});
 await f.run('openSessionFeedback("Sun 27 Dec")');
 f.get('session-feedback-text').value='New Sunday note';f.run('sessionSaveState()');await f.run('saveSessionFeedback()');
 const sunday=f.get('sessions').children.find(c=>c.querySelector('h3')?.textContent.startsWith('Sun 27 Dec'));
 assert.equal(sunday.querySelector('.session-feedback-fold').querySelector('.session-feedback-copy').textContent,'New Sunday note');
});

test('discomfort label displays while preserving the existing stored field',async()=>{
 const f=fixture(base.replace('- Recovery and energy: Existing energy','- Recovery and energy: Existing energy\n- Soreness or pain: Existing observation'));
 await f.run('loadFeedback($("weekselect").value)');
 assert.ok(f.get('feedbackfields').querySelectorAll('label').some(n=>n.textContent==='Soreness, pain or discomfort?'));
 assert.equal(f.run('state.feedbackRows.find(r=>r.label==="Soreness or pain").area.value'),'Existing observation');
 f.run('state.feedbackRows.find(r=>r.label==="Soreness or pain").area.value="Updated observation"');
 await f.run('$("save").onclick()');
 assert.match(f.content,/- Soreness or pain: Updated observation/);
 assert.doesNotMatch(f.content,/- Soreness, pain or discomfort\?:/);
});

test('rest and recovery days show no workout planned rather than workout details',async()=>{
 const f=fixture(base,{render:true});
 f.run('weeklyWorkoutData=async()=>({strength:{start_date:"2026-12-21",schedule:[{date:"2026-12-21",kind:"rest",title:"Rest and recovery",details:"Monitor recovery."},{date:"2026-12-22",kind:"run",title:"Easy run"},{date:"2026-12-25",kind:"rest",title:"Christmas Day – rest"}]}})');
 await f.run('renderSessions($("weekselect").value)');
 const cards=f.get('sessions').children;
 for(const day of ['Mon 21 Dec','Fri 25 Dec','Sun 27 Dec']){
  const card=cards.find(c=>c.querySelector('h3')?.textContent.startsWith(day));
  assert.ok(card,day);
  assert.ok(card.querySelectorAll('p').some(n=>n.textContent==='No workout planned'),day);
  assert.equal(card.querySelector('.session-plan-fold'),null,day);
  assert.ok(card.querySelector('.session-feedback-fold'),day);
 }
 const monday=cards.find(c=>c.querySelector('h3')?.textContent.startsWith('Mon 21 Dec'));
 assert.ok(monday.querySelectorAll('p').some(n=>n.textContent==='Monitor recovery.'));
 const tuesday=cards.find(c=>c.querySelector('h3')?.textContent.startsWith('Tue 22 Dec'));
 assert.equal(tuesday.querySelector('.session-plan-fold').querySelector('summary').textContent,'Workout details');
});

test('rest cards suppress duplicate no-workout wording but retain meaningful recovery notes',async()=>{
 const f=fixture(base,{render:true});
 f.run('weeklyWorkoutData=async()=>({strength:{start_date:"2026-12-21",schedule:[{date:"2026-12-21",kind:"rest",title:"Rest and recovery",details:"No structured exercise."},{date:"2026-12-23",kind:"rest",title:"Rest and recovery",details:"Monitor recovery."}]}})');
 await f.run('renderSessions($("weekselect").value)');
 const cards=f.get('sessions').children;
 const monday=cards.find(c=>c.querySelector('h3')?.textContent.startsWith('Mon 21 Dec'));
 assert.equal(monday.querySelectorAll('p').filter(n=>n.textContent==='No workout planned').length,1);
 assert.ok(!monday.querySelectorAll('p').some(n=>n.textContent==='No structured exercise.'));
 const wednesday=cards.find(c=>c.querySelector('h3')?.textContent.startsWith('Wed 23 Dec'));
 assert.ok(wednesday.querySelectorAll('p').some(n=>n.textContent==='Monitor recovery.'));
});
