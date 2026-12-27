"use strict";
const API=(window.ERYRI_API_BASE||"").replace(/\/$/,"");
const $=id=>document.getElementById(id);
const race=new Date("2027-05-15T12:00:00Z");
const state={token:sessionStorage.getItem("eryri_session")||"",files:[],feedback:[],current:null,sha:null,dirty:false,feedbackOriginal:"",feedbackRows:[],activities:[],activitiesFetched:false,activityError:"",sessionFeedback:{},feedbackOpen:{}};
const show=(id,on)=>$(id).classList.toggle("hidden",!on);
function status(message,error=false){$("status").textContent=message;$("status").classList.toggle("danger",error)}
function weeksToGo(date){const monday=new Date(date+"T12:00:00Z");return Math.max(0,Math.ceil((race-monday)/604800000))+" weeks to go"}
function dateFromFile(path){return path.match(/week\d+-(\d{4}-\d{2}-\d{2})\.md$/)?.[1]||null}
function humanDate(s){return new Date(s+"T12:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}
function el(tag,attrs={},text){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==="class")e.className=v;else e.setAttribute(k,v)}if(text!==undefined)e.textContent=text;return e}
async function api(path,options={}){if(!API)throw Error("API URL not configured. Follow portal/DEPLOY.md.");const res=await fetch(API+path,{...options,headers:{"Authorization":"Bearer "+state.token,...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})},cache:"no-store"});const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error||"Request failed ("+res.status+")");return data}
function showLastSync(value){
 const node=$("last-sync");
 if(!node)return;
 const time=new Date(value||"");
 if(!value||Number.isNaN(time.getTime())){node.textContent="Last activity sync: unknown";return}
 node.textContent="Last activity sync: "+time.toLocaleString("en-GB",{timeZone:"Europe/London",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hour12:false})+" (UK)";
}
async function loadActivities(){
 const start=dateFromFile($("weekselect").value);
 if(!start)return;
 const oldest=start,newest=new Date(new Date(start+"T12:00:00Z").getTime()+6*86400000).toISOString().slice(0,10);
 try{const r=await api("/api/file?path="+encodeURIComponent("data/portal-activities.json"));const snapshot=JSON.parse(r.content);showLastSync(snapshot.updated_at);state.activities=(snapshot.activities||[]).filter(a=>a.date>=oldest&&a.date<=newest);state.activitiesFetched=true;state.activityError="";}
 catch(e){state.activities=[];state.activitiesFetched=false;state.activityError=e.message;}
}
function activityDateKey(label,weekStart){
 const day=Number(label.match(/\b(\d{1,2})\b/)?.[1]);
 if(!day)return null;
 const start=new Date(weekStart+"T12:00:00Z");
 for(let i=0;i<7;i++){const date=new Date(start.getTime()+i*86400000);if(date.getUTCDate()===day)return date.toISOString().slice(0,10)}
 return null;
}
function activityCategory(activity){
 const type=String(activity.type||"").toLowerCase(),name=String(activity.name||"").toLowerCase();
 if(/^(run|trailrun|virtualrun|treadmill)$/.test(type))return "run";
 if(/strength|weight/.test(type))return "strength";
 if(/climb|boulder/.test(type)||type==="workout"&&(/cardio|climb|boulder/.test(name)||!name.trim()))return "bouldering";
 return "other";
}
function activitySummary(activity){
 const km=Number(activity.distance)>0?(Number(activity.distance)/1000).toFixed(2)+" km · ":"";
 const secs=Number(activity.moving_time||activity.elapsed_time)||0;
 return activity.name+" · "+km+Math.round(secs/60)+" min";
}
function sessionFeedbackPrefix(label,weekStart){
 const iso=activityDateKey(label,weekStart);
 if(!iso)return null;
 return new Date(iso+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"});
}
let modalSaving=false, modalLoadId=0;
function sessionRow(content,prefix){
 return parseFeedback(content).find(x=>x.section==="## Session comments"&&(x.label===prefix||x.label.startsWith(prefix+" — ")||x.label.startsWith(prefix+" – ")||x.label.startsWith(prefix+" - ")));
}
function parseSessionStatuses(content){
 const statuses=new Map(),lines=content.split("\n");
 let section="";
 for(const line of lines){
  if(/^##\s+/.test(line)){section=line.trim();continue}
  if(section!=="## Session status")continue;
  const m=line.match(/^- (\d{4}-\d{2}-\d{2} \| [a-z]+): (.+)$/);
  if(!m)continue;
  if(m[2]==="Not happening")statuses.set(m[1],{status:"Not happening",reason:"",comment:""});
  else try{const entry=JSON.parse(m[2]);if(entry.status==="Not happening")statuses.set(m[1],entry)}catch(e){}
 }
 return statuses;
}
function dailyStatusComments(statuses,iso){
 return Array.from(statuses.entries()).filter(([key,entry])=>key.startsWith(iso+" | ")&&typeof entry.comment==="string"&&entry.comment.trim())
  .map(([key,entry])=>({kind:key.split(" | ")[1],comment:entry.comment}));
}
function insertFeedbackRow(content,section,label,value){
 const lines=content.split("\n");
 let start=lines.findIndex(l=>l.trim()===section);
 if(start<0){
  if(lines[lines.length-1]!=="")lines.push("");
  lines.push(section,"");
  start=lines.length-2;
 }
 let end=lines.findIndex((l,i)=>i>start&&/^##\s+/.test(l));
 if(end<0)end=lines.length;
 while(end>start+1&&!lines[end-1].trim())end--;
 lines.splice(end,0,"- "+label+": "+(value||"**Not supplied**"));
 return lines.join("\n");
}
function updateFeedbackRow(content,section,label,value,row){
 if(!row)return value?insertFeedbackRow(content,section,label,value):content;
 const lines=content.split("\n");
 lines[row.index]="- "+row.label+": "+(value||"**Not supplied**");
 return lines.join("\n");
}
function sessionText(value){return value.replace(/\\n/g,"\n")}
function sessionValue(text){return text.trim().replace(/\r?\n/g,"\\n")}
function sessionSaveState(){
 const area=$("session-feedback-text");
 $("session-feedback-save").disabled=modalSaving||area.disabled||sessionValue(area.value)===sessionValue(area.dataset.original||"");
}
function closeSessionFeedback(){
 if(modalSaving)return;
 const area=$("session-feedback-text");
 if(!area.disabled&&sessionValue(area.value)!==sessionValue(area.dataset.original||"")&&!confirm("Discard unsaved session feedback?"))return;
 modalLoadId++;
 $("session-feedback-modal").classList.add("hidden");area.value="";area.dataset.original="";area.disabled=true;sessionSaveState();$("session-feedback-message").textContent="";
}
async function openSessionFeedback(date){
 const path=$("weekselect").value, prefix=sessionFeedbackPrefix(date,dateFromFile(path));
 if(!prefix||modalSaving)return;
 const id=++modalLoadId,modal=$("session-feedback-modal"),area=$("session-feedback-text");
 modal.classList.remove("hidden");$("session-feedback-title").textContent=date+" · Feedback";$("session-feedback-message").textContent="Loading saved feedback…";
 area.value="";area.dataset.original="";area.disabled=true;sessionSaveState();modal.dataset.path=path;modal.dataset.prefix=prefix;
 try{
  const r=await api("/api/file?path="+encodeURIComponent(path));
  if(id!==modalLoadId||modal.classList.contains("hidden"))return;
  const row=sessionRow(r.content,prefix);
  area.value=sessionText(row?.value||"");area.dataset.original=area.value;area.disabled=false;sessionSaveState();
  $("session-feedback-message").textContent=row?"Edit your comments, then tap Save.":"Enter your comments, then tap Save.";
 }catch(e){if(id===modalLoadId)$("session-feedback-message").textContent="Could not load feedback: "+e.message}
}
async function saveSessionFeedback(){
 const modal=$("session-feedback-modal"),area=$("session-feedback-text"),path=modal.dataset.path,prefix=modal.dataset.prefix;
 if(modalSaving||area.disabled||$("session-feedback-save").disabled)return;
 const original=sessionValue(area.dataset.original||""),next=sessionValue(area.value);
 modalSaving=true;area.disabled=true;sessionSaveState();$("session-feedback-close").disabled=true;$("session-feedback-message").textContent="Saving to GitHub…";
 try{
  const latest=await api("/api/file?path="+encodeURIComponent(path));
  const row=sessionRow(latest.content,prefix),savedValue=sessionValue(sessionText(row?.value||""));
  if(savedValue!==original&&savedValue!==next)throw Error("Feedback was changed on another device. Copy your text before reopening this session.");
  const content=updateFeedbackRow(latest.content,"## Session comments",prefix,next,row);
  if(content!==latest.content)await api("/api/feedback",{method:"PUT",body:JSON.stringify({path,content,sha:latest.sha})});
  area.dataset.original=area.value;$("session-feedback-message").textContent="Saved to GitHub.";
  if($("weekselect").value===path&&!state.dirty)await loadFeedback(path);
  if($("weekselect").value===path)await renderSessions(path);
  modal.classList.add("hidden");
 }catch(e){$("session-feedback-message").textContent="Not saved: "+e.message}
 finally{modalSaving=false;area.disabled=false;sessionSaveState();$("session-feedback-close").disabled=false}
}
$("session-feedback-text").addEventListener("input",sessionSaveState);
$("session-feedback-save").onclick=saveSessionFeedback;
$("session-feedback-close").onclick=closeSessionFeedback;
$("session-feedback-modal").addEventListener("click",e=>{if(e.target===$("session-feedback-modal"))closeSessionFeedback()});
function tab(name){for(const id of ["week","plan"])show(id,id===name);document.querySelectorAll("[data-tab]").forEach(b=>b.className=b.dataset.tab===name?"primary":"secondary")}
function populateSelect(select,paths){select.replaceChildren();for(const path of paths){const d=dateFromFile(path);if(!d)continue;const o=el("option",{value:path},weeksToGo(d)+" · "+humanDate(d));select.append(o)}}
function setWeek(path){state.current=path}
const cancellationReasons=["Minor injury","Significant injury","Illness","Fatigue / recovery","Calendar conflict","Weather / conditions","Change of training plan","Other"];
async function setSessionCancelled(path,iso,kind,cancelled,reason="",comment=""){
 const latest=await api("/api/file?path="+encodeURIComponent(path));
 const lines=latest.content.split("\n"),key=iso+" | "+kind,heading="## Session status";
 let start=lines.findIndex(l=>l.trim()===heading);
 if(start<0){lines.push("",heading);start=lines.length-1}
 let end=lines.findIndex((l,i)=>i>start&&/^## /.test(l));if(end<0)end=lines.length;
 const existing=lines.findIndex((l,i)=>i>start&&i<end&&l.startsWith("- "+key+":"));
 if(existing>=0){lines.splice(existing,1);end--}
 if(cancelled){if(!cancellationReasons.includes(reason))throw Error("Choose a reason");lines.splice(end,0,"- "+key+": "+JSON.stringify({status:"Not happening",reason,comment:comment.trim()}))}
 await api("/api/feedback",{method:"PUT",body:JSON.stringify({path,content:lines.join("\n"),sha:latest.sha})});
 await renderSessions(path);
}
let sessionsRenderId=0;
function workoutWeekId(date){const first=new Date("2026-10-26T12:00:00Z");const day=new Date(date+"T12:00:00Z");return String(Math.round((day-first)/604800000)+1).padStart(2,"0")}
function formatStepEnd(step){
 const kind=step.endCondition?.conditionTypeKey;
 const value=Number(step.endConditionValue);
 if(kind==="time")return value%60===0?(value/60)+" min":value+" sec";
 if(kind==="distance")return value>=1000?(value/1000)+" km":value+" m";
 if(kind==="lap.button")return "until LAP";
 return kind==="iterations"?value+" repeats":kind||"";
}
function cleanInstruction(value){return String(value||"").replace(/\\bRPE\\s*\\d+(?:\\s*[-–]\\s*\\d+)?[;,.]?\\s*/gi,"").trim()}
async function weeklyWorkoutData(date){
 const id=workoutWeekId(date);
 const get=async kind=>{try{const r=await api("/api/file?path="+encodeURIComponent("automation/"+kind+"/week"+id+".json"));return JSON.parse(r.content)}catch(e){return null}};
 const [garmin,strength]=await Promise.all([get("garmin"),get("strength")]);
 return {garmin,strength};
}
function findGarminWorkout(data,date,title){
 if(!data?.workouts)return null;
 const day=date.slice(0,3);
 const lookup={"2026-11-09":{Mon:"EASY20",Tue:"ROLL35",Thu:"COAST10T80",Sat:"EASY30"},"2026-11-16":{Mon:"EASY20",Tue:"ROLL30",Thu:"COAST8T60",Sat:"PARKRUN5K"}};
 const key=lookup[data.week===3?"2026-11-09":data.week===4?"2026-11-16":""]?.[day];
 if(key)return data.workouts[key]||null;
 const candidates=Object.entries(data.workouts);
 const match=candidates.filter(([k,w])=>day==="Mon"?/easy/i.test(k):day==="Tue"?/roll|hill/i.test(k):day==="Thu"?/coast|long/i.test(k):day==="Sat"?/park|5k/i.test(k):false);
 return match.length===1?match[0][1]:null;
}
async function renderSessions(path){
 const renderId=++sessionsRenderId;
 const root=$("sessions");root.replaceChildren();if(!path)return;
 const d=dateFromFile(path);

 try{
   const workoutData=await weeklyWorkoutData(d);
   const schedule=workoutData.strength?.schedule;
   if(!Array.isArray(schedule)||workoutData.strength.start_date!==d){
     root.append(el("div",{class:"card"},"No approved dated workout schedule is available for this week in GitHub. See Full plan for the master instructions."));
     return;
   }
   // Read saved comments once per week, without exposing them in the public page source.
   let savedFeedback="",sessionStatuses=new Map();
   try{
     const saved=await api("/api/file?path="+encodeURIComponent(path));
     savedFeedback=saved.content;
     sessionStatuses=parseSessionStatuses(savedFeedback);
   }catch(e){root.append(el("p",{class:"muted"},"Feedback could not be loaded: "+e.message))}
   if(renderId!==sessionsRenderId)return;
   const makeCard=(date,title,details,pack,session={})=>{
     const card=el("article",{class:"card"});
     card.append(el("h3",{},date+" · "+title));
     if(session.kind==="rest"||title==="Rest day"){
       card.append(el("p",{class:"muted"},"No workout planned"));
       if(details&&!/^no (?:scheduled activity|scheduled workout|structured exercise|workout planned)[.!]?$/i.test(details.trim()))card.append(el("p",{class:"muted"},details));
     }else{
     const planFold=el("details",{class:"session-plan-fold"});
     if(state.feedbackOpen[path+"|plan|"+date])planFold.open=true;
     planFold.append(el("summary",{},"Workout details"));
     const garmin=session.kind==="run"&&session.workout_key?workoutData.garmin?.workouts?.[session.workout_key]:null;
     const strength=session.kind==="strength"?workoutData.strength?.sessions?.[session.strength_key||date]:null;
     if(garmin){
       planFold.append(el("p",{class:"muted"},"Garmin workout: "+garmin.workoutName));
       const steps=el("ol",{class:"workout-steps"});
       for(const segment of garmin.workoutSegments||[]){
         for(const step of segment.workoutSteps||[]){
           const name=step.stepType?.stepTypeKey||"Step";
           const duration=formatStepEnd(step);
           const item=el("li",{});
           item.append(el("strong",{},name.charAt(0).toUpperCase()+name.slice(1)+(duration?" · "+duration:"")));
           if(step.description)item.append(el("p",{},cleanInstruction(step.description)));
           steps.append(item);
         }
       }
       planFold.append(steps);
     }else if(strength){
       planFold.append(el("p",{class:"muted"},strength.name+" · "+strength.duration));
       const steps=el("ol",{class:"workout-steps"});
       for(const step of strength.steps||[]){const item=el("li",{});item.append(el("strong",{},step.name),el("p",{},step.instruction));steps.append(item)}
       planFold.append(steps);
       if(strength.note)planFold.append(el("p",{class:"muted"},strength.note));
     }else planFold.append(el("p",{},details));
     if(pack&&pack!=="Not applicable")planFold.append(el("p",{class:"muted"},"Pack: "+pack));
     planFold.addEventListener("toggle",()=>{state.feedbackOpen[path+"|plan|"+date]=planFold.open});
     card.append(planFold);
     }
     if(state.activitiesFetched){
       const dayKey=activityDateKey(date,d);
       const same=state.activities.filter(a=>a.date===dayKey);
       const expected=session.kind==="run"?"run":session.kind==="strength"?"strength":session.kind==="other"&&/boulder/i.test(title)?"bouldering":null;
       const matching=expected?same.filter(a=>activityCategory(a)===expected):[];
       if(matching.length){
         for(const activity of matching){
           const fold=el("details",{class:"session-activity-fold"});
           const key=path+"|activity|"+date+"|"+activity.id;
           if(state.feedbackOpen[key])fold.open=true;
           fold.append(el("summary",{},"✓ Completed"+(matching.length>1?" · "+activity.name:"")));
           fold.append(el("p",{class:"muted"},activitySummary(activity)));
           fold.addEventListener("toggle",()=>{state.feedbackOpen[key]=fold.open});
           card.append(fold);
         }
       }else if(expected){
         const statusKey=dayKey+" | "+expected,savedStatus=sessionStatuses.get(statusKey),cancelled=!!savedStatus;
         card.append(el("p",{class:"muted"},cancelled?"⊘ Not happening"+(savedStatus.reason?" · "+savedStatus.reason:""):"○ Awaiting "+(expected==="run"?"planned run":expected==="strength"?"strength session":"bouldering activity")));
         const workoutFold=card.querySelector(".session-plan-fold");
         if(workoutFold){
           const button=el("button",{class:"secondary",type:"button"},cancelled?"Restore planned session":"Mark as not happening");
           workoutFold.append(button);
           if(cancelled){
             button.onclick=async()=>{button.disabled=true;button.textContent="Saving…";try{await setSessionCancelled(path,dayKey,expected,false)}catch(e){button.disabled=false;button.textContent="Restore planned session";alert("Could not save status: "+e.message)}};
           }else{
             const form=el("div",{class:"session-status-form hidden"}),label=el("label",{},"Reason for not happening"),select=el("select",{});
             select.append(el("option",{value:""},"Choose a reason"));
             for(const reason of cancellationReasons)select.append(el("option",{value:reason},reason));
             const commentLabel=el("label",{},"Additional comments (optional)"),comment=el("textarea",{rows:"2",placeholder:"Why was this session missed?"});
             const save=el("button",{class:"secondary",type:"button"},"Save"),cancel=el("button",{class:"secondary",type:"button"},"Cancel");
             form.append(label,select,commentLabel,comment,save,cancel);workoutFold.append(form);
             button.onclick=()=>{form.classList.remove("hidden");button.classList.add("hidden")};
             cancel.onclick=()=>{form.classList.add("hidden");button.classList.remove("hidden")};
             save.onclick=async()=>{if(!select.value){alert("Please choose a reason.");return}save.disabled=true;save.textContent="Saving…";try{await setSessionCancelled(path,dayKey,expected,true,select.value,comment.value)}catch(e){save.disabled=false;save.textContent="Save";alert("Could not save status: "+e.message)}};
           }
         }
       }
       for(const activity of same){
         if(expected&&activityCategory(activity)===expected)continue;
         const category=activityCategory(activity);
         // Show each additional activity once, on the day's first scheduled card.
         if(!session.firstForDay)continue;
         const fold=el("details",{class:"session-activity-fold"});
         const key=path+"|extra|"+activity.id;
         if(state.feedbackOpen[key])fold.open=true;
         fold.append(el("summary",{},"✓ Additional activity · "+(category==="bouldering"?"Bouldering":category==="run"?"Running":category==="strength"?"Strength training":activity.name)));
         fold.append(el("p",{class:"muted"},activitySummary(activity)));
         fold.addEventListener("toggle",()=>{state.feedbackOpen[key]=fold.open});
         card.append(fold);
       }
     }

     const prefix=sessionFeedbackPrefix(date,d);
     if(prefix){
       // The editor and display share exactly the same date/section lookup.
       const feedback=sessionRow(savedFeedback,prefix)?.value||"";
       const statusComments=dailyStatusComments(sessionStatuses,activityDateKey(date,d));
       const hasFeedback=!!feedback||statusComments.length>0;
       const details=el("details",{class:"session-feedback-fold"});
       const foldKey=path+"|"+date;
       details.open=state.feedbackOpen[foldKey]??hasFeedback;
       details.append(el("summary",{},hasFeedback?"View feedback":"No feedback yet"));
       if(feedback)details.append(el("p",{class:"session-feedback-copy"},sessionText(feedback)));
       for(const note of statusComments){
         const kind=note.kind.charAt(0).toUpperCase()+note.kind.slice(1);
         details.append(el("p",{class:"muted"},kind+" · Not happening comment"));
         details.append(el("p",{class:"session-feedback-copy"},note.comment));
       }
       if(!hasFeedback)details.append(el("p",{class:"session-feedback-copy"},"No feedback recorded for this session."));
       const button=el("button",{class:"secondary",type:"button"},feedback?"Edit feedback":"Enter feedback");
       button.onclick=()=>openSessionFeedback(date);
       details.append(button);
       details.addEventListener("toggle",()=>{state.feedbackOpen[foldKey]=details.open});
       card.append(details);
     }
     root.append(card);
   };
   const sessions=schedule.map(s=>{
     const dt=new Date(s.date+"T12:00:00Z");
     const label=dt.toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
     return {...s,date:label,details:s.details||"",pack:s.pack||""};
   });
   const dayOrder={Mon:0,Tue:1,Wed:2,Thu:3,Fri:4,Sat:5,Sun:6};
   // Show every calendar day, including days without a scheduled workout.
   const weekStart=new Date(d+"T12:00:00Z");
   const dayNames=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
   for(let offset=0;offset<7;offset++){
     const day=new Date(weekStart.getTime()+offset*86400000);
     const label=dayNames[day.getUTCDay()]+" "+day.getUTCDate()+" "+day.toLocaleDateString("en-GB",{month:"short",timeZone:"UTC"});
     if(!sessions.some(session=>session.date===label)){
       sessions.push({date:label,title:"Rest day",kind:"rest",details:"No scheduled activity.",pack:""});
     }
   }
   sessions.sort((a,b)=>(dayOrder[a.date.slice(0,3)]??7)-(dayOrder[b.date.slice(0,3)]??7));
   const seenDays=new Set();
   for(const session of sessions){
     session.firstForDay=!seenDays.has(session.date);
     seenDays.add(session.date);
     makeCard(session.date,session.title,session.details,session.pack,session);
   }
   // Explicitly verify the final Sunday card is present for this dated week.
   const sunday=new Date(weekStart.getTime()+6*86400000);
   const sundayLabel="Sun "+sunday.getUTCDate()+" "+sunday.toLocaleDateString("en-GB",{month:"short",timeZone:"UTC"});
   if(!Array.from(root.querySelectorAll("h3")).some(h=>h.textContent.startsWith(sundayLabel+" · "))){makeCard(sundayLabel,"Rest day","","");}
   if(state.activityError)root.append(el("p",{class:"muted"},"Activity sync unavailable: "+state.activityError));
   if(workoutData.strength.week_note)root.append(el("p",{class:"muted"},workoutData.strength.week_note));
 }catch(e){root.append(el("p",{class:"danger"},"Could not load approved workout schedule: "+e.message))}
}

// Keep the existing Markdown structure and modify only the user's selected lines.
function parseFeedback(content){
 const lines=content.split("\n"), rows=[];
 for(let i=0;i<lines.length;i++){
  const m=lines[i].match(/^- (.+?)(?::\s*)(.*)$/);
  if(!m)continue;
  const section=(lines.slice(0,i).reverse().find(l=>/^##\s+/.test(l))||"").trim();
  if(/^##\s+(Session comments|Weekly observations)$/i.test(section)){
   rows.push({index:i,label:m[1],value:/^\*\*Not supplied\*\*$/.test(m[2])?"":m[2],section});
  }
 }
 return rows;
}
function renderFeedbackForm(content){
 const root=$("feedbackfields");root.replaceChildren();
 state.feedbackRows=parseFeedback(content).filter(row=>row.section==="## Weekly observations");
 const defaults=[
  ["Recovery and energy",/^(Recovery and energy|Energy\/recovery)$/i],
  ["Soreness or pain",/^(Soreness or pain|Pain\/soreness)$/i],
  ["Bouldering",/^Bouldering$/i],
  ["Kit and fuel",/^Kit(?: and fuel|, pack, fuel and fluid observations)$/i]
 ];
 for(const [label,alias] of defaults){
  if(!state.feedbackRows.some(row=>alias.test(row.label)))state.feedbackRows.push({label,section:"## Weekly observations",value:""});
 }
 let last="";
 for(const row of state.feedbackRows){
  if(row.section!==last){root.append(el("h3",{},row.section.replace(/^## /,"")));last=row.section}
  const wrap=el("div",{class:"feedback-field"}),label=el("label",{},/^(Soreness or pain|Pain\/soreness)$/i.test(row.label)?"Soreness, pain or discomfort?":row.label),area=el("textarea",{rows:"3",placeholder:"Add your comments (optional)",spellcheck:"true"});
  area.value=row.value;row.area=area;
  area.addEventListener("input",()=>{state.dirty=true;$("savestatus").textContent="Unsaved changes";});
  wrap.append(label,area);root.append(wrap);
 }
}
function mergeWeeklyFeedback(content,rows){
 for(const row of rows){
  const next=row.area.value.trim().replace(/\r?\n/g,"; ");
  if(next===row.value.trim())continue;
  const current=parseFeedback(content).find(x=>x.label===row.label&&x.section===row.section);
  if((current?.value||"")!==row.value&&(current?.value||"")!==next)throw Error("A weekly observation changed on another device. Reload before saving.");
  content=updateFeedbackRow(content,row.section,row.label,next,current);
 }
 return content;
}
async function loadFeedback(path){if(state.dirty&&!confirm("Discard unsaved feedback edits?"))return false;try{const r=await api("/api/file?path="+encodeURIComponent(path));state.feedbackOriginal=r.content;renderFeedbackForm(r.content);state.sha=r.sha;state.dirty=false;$("savestatus").textContent="";return true}catch(e){$("savestatus").textContent=e.message;return false}}
function ukWeekStart(now=new Date()){
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const date=new Date(today+"T12:00:00Z");
 date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
 return date.toISOString().slice(0,10);
}
let checkedMonday, currentWeekAvailable=false, checkingWeek=false;
function indexWeeks(files){
 state.files=files;
 state.feedback=files.filter(path=>/^feedback\/week\d+-\d{4}-\d{2}-\d{2}\.md$/.test(path))
  .sort((a,b)=>dateFromFile(b).localeCompare(dateFromFile(a)));
}
function weekMessage(message){
 $("week-availability").textContent=message;
 show("week-availability",Boolean(message));
}
function canRefreshWeek(){
 return state.token&&!state.dirty&&!$("weekselect").disabled&&$("session-feedback-modal").classList.contains("hidden");
}
async function refreshCurrentWeek(initial=false){
 const monday=ukWeekStart();
 if(checkingWeek||!canRefreshWeek()||(!initial&&checkedMonday===undefined))return;
 if(checkedMonday===monday&&currentWeekAvailable)return;
 checkingWeek=true;
 const select=$("weekselect");
 try{
  if(!initial){
   const index=await api("/api/index");
   if(!canRefreshWeek())return;
   indexWeeks(index.files||[]);
  }
  if(ukWeekStart()!==monday)return;
  const target=state.feedback.find(path=>dateFromFile(path)===monday);
  const published=target&&state.files.includes("automation/strength/week"+workoutWeekId(monday)+".json");
  if(!published&&checkedMonday===monday)return;
  select.disabled=true;
  populateSelect(select,state.feedback);
  checkedMonday=monday;
  currentWeekAvailable=false;
  setWeek(null);
  ++sessionsRenderId;
  $("sessions").replaceChildren();
  show("weekly-observations",false);
  if(published&&await loadFeedback(target)){
   currentWeekAvailable=true;
   select.value=target;
   setWeek(target);
   weekMessage("");
   show("weekly-observations",true);
   await loadActivities();
   await renderSessions(target);
   return;
  }
  const pending=el("option",{value:""},"This week · "+humanDate(monday));
  pending.disabled=true;
  select.prepend(pending);
  select.value="";
  weekMessage(published?"Could not load this week's feedback. The app will retry."
   :"This week's approved plan hasn't been published yet. You can choose an earlier week above.");
 }catch(e){
  if(initial)throw e;
  weekMessage("Could not check for this week's plan. "+e.message);
 }finally{
  select.disabled=false;
  checkingWeek=false;
 }
}
async function loadIndex(){
 const r=await api("/api/index");
 indexWeeks(r.files||[]);
 const documents=$("documents");
 documents.replaceChildren();

const schedule=el("div",{class:"card"});const scheduleTitle=el("h3",{},"Eryri 56K · training programme");const scheduleSelect=el("select",{});const scheduleDetails=el("div",{});schedule.append(scheduleTitle,scheduleSelect,scheduleDetails);documents.append(schedule);
try{const result=await api("/api/file?path="+encodeURIComponent("plans/approved-29-week-summary-2026-10-26.md"));const rows=result.content.split("\n").filter(line=>/^\d+\|\d{4}-\d\d-\d\d\|/.test(line)).map(line=>line.split("|"));for(const r of rows){const option=el("option",{},"Week "+r[0]+" · "+r[1]+" · "+r[2]);option.value=r[0];scheduleSelect.append(option)}
scheduleSelect.value="4";const render=()=>{const r=rows.find(x=>x[0]===scheduleSelect.value);if(!r)return;scheduleDetails.replaceChildren();scheduleDetails.append(el("p",{},r[0]==="4"?"Phase: Cutback · 4 runs plus Wednesday leg strength · Thursday capped at 8 km or 60 minutes":"Phase: "+r[2]+" · "+r[3]+" runs · approximately "+r[4]+" hours · estimated "+r[5]+"–"+r[6]+" km"));let sessions=[["Monday",r[9]==="0"?"Rest":r[9]+" min easy"],["Tuesday",r[10]+" (original approved workout reference)"],["Thursday",r[7]==="0"?"Race-week easy run: see approved plan":r[7]+" km or "+r[8]+" min, whichever first"],["Saturday",r[11]==="0"?"Rest":r[11]+" min"]];if(r[0]==="3"){sessions=[["Monday 9 Nov","Easy 20 min, conversational"],["Tuesday 10 Nov","Gentle hills 35 min (5 min warm-up, 25 min hills, 5 min cool-down)"],["Wednesday 11 Nov","Introductory leg strength 15–20 min; optional easy bouldering"],["Thursday 12 Nov","Coastal trail: stop at 10 km or 80 elapsed min, whichever comes first; light pack"],["Friday 13 Nov","Optional easy solo bouldering"],["Saturday 14 Nov","Parkrun 5 km, aim under 30 min if recovered; 40 min including warm-up and cool-down"]];scheduleDetails.append(el("p",{class:"muted"},"Approved Week 3 amendments (8 Nov), with subsequently approved Garmin changes. Running maximum 175 min. Use perceived effort rather than HR targets; heart rate remains recorded."))}if(r[0]==="4"){sessions=[["Monday 16 Nov","Easy conversational run · 20 minutes"],["Tuesday 17 Nov","Rolling hills · 30 minutes, controlled effort"],["Wednesday 18 Nov","Light leg-strength workout · 15–20 minutes; focus on correct technique"],["Thursday 19 Nov","Coastal run · stop at 8 km or 60 minutes, whichever comes first"],["Friday 20 Nov","Optional easy bouldering"],["Saturday 21 Nov","Parkrun · 5 km, no programmed warm-up or cool-down; controlled, with sub-30-minute aim if recovered"],["Sunday 22 Nov","Rest day"]];scheduleDetails.append(el("p",{class:"muted"},"Approved Week 4 cutback schedule (16–22 November), including Wednesday leg strength. This view does not schedule Garmin workouts."))}for(const [day,workout] of sessions){const line=el("p",{},day+": "+workout);scheduleDetails.append(line)}scheduleDetails.append(el("p",{class:"muted"},r[0]==="3"?"Current approved Week 3 schedule. This view does not change Garmin workouts.":r[0]==="4"?"Current approved Week 4 schedule. This view does not change Garmin workouts.":"Draft planning view: original 26 October baseline. Later changes have not yet been incorporated for this week; this view does not schedule workouts."))};scheduleSelect.onchange=render;render()}catch(e){scheduleDetails.append(el("p",{class:"danger"},"Could not load the programme: "+e.message))}
const allowed=state.files.filter(x=>x==="TRAINING_MASTER.md"||x==="WEEKLY_WORKFLOW.md");
const labels={"TRAINING_MASTER.md":"Master training instructions","WEEKLY_WORKFLOW.md":"Weekly review and planning workflow","plans/week03-approved-amendments-2026-11-08.md":"27 weeks to go · approved workout amendments"};
for(const path of allowed){
 const card=el("article",{class:"card plan-document"});
 card.append(el("h3",{},labels[path]||path.split("/").pop().replace(/[-_]/g," ")));
 const b=el("button",{class:"secondary",type:"button"},"Show document");
 const content=el("div",{class:"plan-content hidden"});
 b.onclick=async()=>{if(!content.classList.contains("hidden")){content.classList.add("hidden");b.textContent="Show document";return}
 b.disabled=true;b.textContent="Loading…";
 try{const r=await api("/api/file?path="+encodeURIComponent(path));content.replaceChildren();
 for(const line of r.content.split("\n")){if(!line.trim())continue;
 if(/^#{1,4}\s/.test(line)){content.append(el("h4",{},line.replace(/^#+\s*/,"")));continue}
 content.append(el("p",{},line.replace(/\*\*/g,"").replace(/^[-*]\s/,"• ")))}
 content.classList.remove("hidden");b.textContent="Hide document"
 }catch(e){content.replaceChildren(el("p",{class:"danger"},e.message));content.classList.remove("hidden");b.textContent="Retry"}finally{b.disabled=false}};
 card.append(b,content);documents.append(card);
}
 await refreshCurrentWeek(true);
 show("main",true);show("signout",true);show("signin",false);status("");
}
async function begin(){if(!API){status("API not configured yet; see deployment guide.",true);return}location.href=API+"/auth/start"}
async function exchangeTicket(){const fragment=new URLSearchParams(location.hash.slice(1));const ticket=fragment.get("ticket");if(!ticket)return;history.replaceState(null,"",location.pathname+location.search);const r=await fetch(API+"/auth/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ticket})});const data=await r.json();if(!r.ok)throw Error(data.error||"Sign-in failed");state.token=data.session;sessionStorage.setItem("eryri_session",state.token)}
$("refresh").onclick=async()=>{
 const button=$("refresh");
 if(button.disabled)return;
 button.disabled=true;
 const original=button.title;
 button.title="Syncing activities from Intervals.icu…";
 try{
   const before=await api("/api/file?path="+encodeURIComponent("data/portal-activities.json"));
   const previous=JSON.parse(before.content).updated_at||"";
   await api("/api/sync-activities",{method:"POST",body:"{}"});
   status("Activity sync requested. Waiting for GitHub Actions…");
   let synced=false;
   for(let attempt=0;attempt<24;attempt++){
     await new Promise(resolve=>setTimeout(resolve,5000));
     const latest=await api("/api/file?path="+encodeURIComponent("data/portal-activities.json"));
     const updated=JSON.parse(latest.content).updated_at||"";
     if(updated&&updated!==previous){synced=true;break}
   }
   await loadActivities();
   await renderSessions(state.current);
   status(synced?"":"Sync is still running. Try Refresh again shortly.");
 }catch(e){status("Activity sync could not start: "+e.message,true)}
 finally{button.disabled=false;button.title=original}
};
$("signin").onclick=begin;$("signout").onclick=()=>{const token=state.token;state.token="";sessionStorage.removeItem("eryri_session");apiLogout(token);show("main",false);show("signin",true);show("signout",false);status("Signed out.")};
async function apiLogout(token){if(API&&token)try{await fetch(API+"/auth/logout",{method:"POST",headers:{"Authorization":"Bearer "+token}})}catch{}}
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>tab(b.dataset.tab));
$("weekselect").onchange=async e=>{
 const select=e.target,path=select.value,previous=state.current;
 select.disabled=true;
 try{
  if(!await loadFeedback(path)){select.value=previous||"";return}
  setWeek(path);
  show("weekly-observations",true);
  await loadActivities();
  await renderSessions(path);
 }finally{select.disabled=false}
};
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshCurrentWeek()});
window.addEventListener("pageshow",()=>{if(!document.hidden)void refreshCurrentWeek()});
setInterval(()=>{if(!document.hidden)void refreshCurrentWeek()},60000);
$("reload").onclick=()=>loadFeedback($("weekselect").value);
$("save").onclick=async()=>{
 const button=$("save"),select=$("weekselect"),reload=$("reload");
 if(button.disabled||select.disabled)return;
 const path=select.value,rows=state.feedbackRows;
 button.disabled=true;select.disabled=true;reload.disabled=true;
 for(const row of rows)row.area.disabled=true;
 $("savestatus").textContent="Saving…";
 try{
  const latest=await api("/api/file?path="+encodeURIComponent(path));
  const content=mergeWeeklyFeedback(latest.content,rows);
  const r=content===latest.content?latest:await api("/api/feedback",{method:"PUT",body:JSON.stringify({path,content,sha:latest.sha})});
  state.sha=r.sha;state.feedbackOriginal=content;renderFeedbackForm(content);state.dirty=false;
  $("savestatus").textContent="Saved to GitHub · "+new Date().toLocaleTimeString("en-GB");
  await renderSessions(path);
 }catch(e){$("savestatus").textContent="Not saved: "+e.message}
 finally{button.disabled=false;select.disabled=false;reload.disabled=false;for(const row of state.feedbackRows)row.area.disabled=false}
};
window.addEventListener("beforeunload",e=>{if(state.dirty){e.preventDefault();e.returnValue=""}});
(async()=>{try{await exchangeTicket();if(state.token)await loadIndex();else status(API?"Sign in to view your private training plan.":"API not configured yet; see portal/DEPLOY.md.")}catch(e){status(e.message,true);if(e.message.includes("Unauthorized")||e.message.includes("session")){state.token="";sessionStorage.removeItem("eryri_session")}}})();
