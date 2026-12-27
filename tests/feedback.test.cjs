const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','app.js'),'utf8');
function fixture(content){
 const nodes=new Map();
 function node(){const classes=new Set(['hidden']);return {value:'',dataset:{},disabled:false,textContent:'',classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},addEventListener(){},setAttribute(){},append(){},replaceChildren(){}}}
 function get(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
 get('weekselect').value='feedback/week09-2026-12-21.md';
 let writes=0,readError=false;
 const ctx=vm.createContext({window:{ERYRI_API_BASE:'https://example.test',addEventListener(){}},document:{getElementById:get,createElement:node,querySelectorAll:()=>[],addEventListener(){}},sessionStorage:{getItem:()=>''},location:{hash:''},history:{},confirm:()=>true,Date,Intl,URLSearchParams,console,setInterval(){},fetch:async(url,opts)=>{
  if(url.includes('/api/file?')){if(readError)return {ok:false,status:401,json:async()=>({error:'Unauthorized'})};return {ok:true,json:async()=>({sha:'abc',content})}}
  if(url.endsWith('/api/feedback')){const body=JSON.parse(opts.body);assert.equal(body.sha,'abc');assert.equal(body.path,get('weekselect').value);content=body.content;writes++;return {ok:true,json:async()=>({sha:'def'})}}
  throw new Error('Unexpected request '+url)
 }});
 vm.runInContext(source,ctx);vm.runInContext('renderSessions=async()=>{}',ctx);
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
