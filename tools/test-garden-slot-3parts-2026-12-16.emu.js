/* 16.12.26 — משימה בשלושה חלקים (slot+p1+p2) נדחתה בגלל תקרת 1,000 הביטויים.
   דורש אמולטור Firestore על 127.0.0.1:8085 + @firebase/rules-unit-testing + firebase:
     npx firebase emulators:exec --only firestore --project demo-cba "node tools/test-garden-slot-3parts-2026-12-16.emu.js"
   על הכללים הישנים: "3 parts" נכשל לשלושת התפקידים. */
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const fs=require('fs');const {doc,updateDoc,setDoc,serverTimestamp,Timestamp}=require('firebase/firestore');
(async()=>{
const env=await initializeTestEnvironment({projectId:'demo-cba',firestore:{rules:fs.readFileSync(''+__dirname+'/../firestore.rules','utf8'),host:'127.0.0.1',port:8085}});
const P=(d,s,du,w,x)=>Object.assign({date:d,start:s,dur:du,who:w},x||{});
const three={...P("2026-11-29",660,180,["74:1"],{done:true,act:180}),p1:P("2026-12-07",870,180,["74:2"],{done:true,act:120}),p2:P("2026-12-08",870,180,["74:1","74:2"],{act:60})};
const base={week:"2026-11-29",openedBy:"גנן",createdAt:Timestamp.now(),notifyPending:false,notifyNote:"",id:"A",kind:"דיווח תושב",stage:"מתוכנן",photos:[],repId:"",notify:"",openedUid:"ext",title:"הרמת נוף",closure:"",flag:"",updatedAt:Timestamp.now(),x:0.5,y:0.5,desc:"",place:"",reporter:"x",year:"y",schema:1,order:0,category:"גיזום",area:"דרום",fkind:"",
 slot:{...P("2026-11-29",660,180,["74:1"]),p1:P("2026-12-07",870,180,["74:2"])}};
const seed=async()=>env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
 await setDoc(doc(db,'members/ext'),{active:true,perms:['גינון'],isExternal:true,familyId:'74',email:'g@x.com'});
 await setDoc(doc(db,'members/mgr'),{active:true,perms:['גינון'],isExternal:false,familyId:'1',email:'m@x.com'});
 await setDoc(doc(db,'members/sup'),{active:true,perms:['על'],isExternal:false,familyId:'2',email:'s@x.com'});
 await setDoc(doc(db,'members/res'),{active:true,perms:[],isExternal:false,familyId:'3',email:'r@x.com'});
 await setDoc(doc(db,'gardenTasks/A'),base);
 await setDoc(doc(db,'gardenTasks/C'),{...base,id:'C',closure:'בוצע',stage:'הושלם',slot:three});
 await setDoc(doc(db,'gardenTasks/T'),{...base,id:'T',slot:three});
});
await seed();
const ctx=(u,e)=>env.authenticatedContext(u,{email:e,email_verified:true,firebase:{sign_in_provider:'google.com'}}).firestore();
const U={ext:ctx('ext','g@x.com'),mgr:ctx('mgr','m@x.com'),sup:ctx('sup','s@x.com'),res:ctx('res','r@x.com')};
let fail=0;
async function t(name,u,id,patch,want){let ok;try{await updateDoc(doc(U[u],'gardenTasks/'+id),patch);ok=true;}catch(e){ok=false; if(want) console.log('   ',(e.message||'').replace(/\n/g,' ').slice(0,160));}
 const good=ok===want; if(!good) fail++; console.log(good?'PASS':'FAIL',name);}
const now=()=>serverTimestamp();
for(const u of ['ext','mgr','sup']){
 await t(u+' 3 parts',u,'A',{slot:three,updatedAt:now()},true);
 await t(u+' back to 1 part',u,'A',{slot:P("2026-12-08",600,60,["74:2"]),updatedAt:now()},true);
 await t(u+' remove slot',u,'A',{slot:null,updatedAt:now()},true);
 await t(u+' close task with 3-part slot',u,'T',{closure:'בוצע',stage:'הושלם',approvedBy:'x',approvedAt:now(),updatedAt:now(),note:'נעשה'},true);
 await seed();
}
await t('res slot denied','res','A',{slot:null,updatedAt:now()},false);
await t('ext slot on closed denied','ext','C',{slot:null,updatedAt:now()},false);
await t('ext slot+week denied','ext','A',{slot:null,week:'2026-12-13',updatedAt:new Date(2020,1,1)},false);
await t('ext old updatedAt denied','ext','A',{slot:null,updatedAt:new Date(2020,1,1)},false);
await t('ext bad start denied','ext','A',{slot:P("2026-12-08",100,60,[]),updatedAt:now()},false);
await t('ext extra key denied','ext','A',{slot:{...P("2026-12-08",600,60,[]),x:1},updatedAt:now()},false);
await t('ext bad p2 denied','ext','A',{slot:{...three,p2:{date:'x',start:600,dur:60}},updatedAt:now()},false);
await t('ext cancel closure denied','ext','A',{closure:'בוטל',updatedAt:now(),note:'x'},false);
await t('ext drag week ok','ext','A',{week:'2026-12-13',drags:1,firstWeek:'2026-11-29',updatedAt:now()},true);
await t('mgr edit title ok','mgr','A',{title:'חדש',updatedAt:now()},true);
console.log(fail?('FAILED '+fail):'ALL PASS');
await env.cleanup();process.exit(fail?1:0);
})();
