import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL,fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const base=process.env.STAFF_PROFILE_TEST_URL||'http://127.0.0.1:5187';
const modules='/@fs/'+fileURLToPath(new URL('../../../packages/api-client/src/',import.meta.url)).replaceAll('\\','/');
test('Verified RAM token feeds HTTP, WebSocket, image/PDF and a pending mutation during renew',{timeout:35_000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 try{
  const context=await browser.newContext(),page=await context.newPage();
  const u={id:'consumer-doctor',role:'doctor',email:'internal@dentai.local',full_name:'Doctor',display_email:'display@example.test',approval_status:'approved'};
  let serial=0,reached,release,postCount=0;const pending=new Promise(r=>reached=r),gate=new Promise(r=>release=r);
  const tokens=[],images=[],pdfs=[],sockets=[];
  const jwt=()=>`e30.${Buffer.from(JSON.stringify({sub:u.id,role:u.role,sid:'consumer-sid',exp:Math.floor(Date.now()/1000)+3600,serial})).toString('base64url')}.test`;
  await context.route('**/__consumers__',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><input id="draft" value="Đang nhập"><div id="root"></div>'}));
  await context.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;let body;
   if(path.endsWith('/test/pending')){postCount++;tokens.push(route.request().headers().authorization);reached();await gate;body={ok:true};}
   else if(path.endsWith('/session/grant/'))body={grant:'test',session_id:'consumer-sid'};
   else if(path.endsWith('/session/renew')){serial++;body={access_token:jwt(),user_id:u.id,role:u.role,session_id:'consumer-sid',user:u};}
   else if(path==='/api/auth/session/')body={session_id:'consumer-sid',role:u.role,csrf_token:'test',server_time:new Date().toISOString(),expires_at:new Date(Date.now()+3600_000).toISOString()};
   else throw Error(path);
   await route.fulfill({json:body});
  });
  await context.route(/\/test\/image\.svg(?:\?|$)/,r=>{images.push(r.request().headers().authorization);return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="blue"/></svg>'});});
  await context.route(/\/test\/report\.pdf(?:\?|$)/,r=>{pdfs.push(r.request().headers().authorization);return r.fulfill({contentType:'application/pdf',body:'%PDF-1.4\n%%EOF'});});
  await context.routeWebSocket('**/ws/notifications*',ws=>{sockets.push(new URL(ws.url()).searchParams.get('token'));});
  await page.goto(base+'/__consumers__');
  await page.evaluate(async({modules,base})=>{
   const refresh=(await import('/@react-refresh')).default;refresh.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
   const api=await import(modules+'index.ts');window.store=api.useAuthStore;
   window.client=api.createApiClient(base+'/api/v1',base+'/?login=1',{enabled:true,audience:'staff'});
   localStorage.setItem('access_token','unverified-legacy-token');localStorage.setItem('user','corrupt-legacy-hint');
   await api.bootstrapTeleSession();window.initialToken=api.getTeleRequestContext()?.token;window.initialRevision=store.getState().revision;
   const entry=await(await fetch('/src/main.tsx')).text();
   const react=(await import(entry.match(/from "([^"]*\/react\.js[^"]*)"/)[1])).default;
   const dom=(await import(entry.match(/from "([^"]*react-dom_client[^"]*)"/)[1])).default;
   const {AuthenticatedImage}=await import(modules.replace('api-client/src/','ui/src/')+'AuthenticatedImage.tsx');
   const {AuthenticatedPdf}=await import(modules.replace('api-client/src/','ui/src/')+'AuthenticatedPdf.tsx');
   const root = dom.createRoot(document.getElementById('root'));
   window.renderAssets = suffix => root.render(react.createElement(react.Fragment,null,
    react.createElement(AuthenticatedImage,{apiBaseUrl:base,src:'/test/image.svg'+suffix,alt:'Protected test'}),
    react.createElement(AuthenticatedPdf,{src:base+'/test/report.pdf'+suffix,title:'Protected report'})));
   window.renderAssets('');
   window.revoked=0;window.addEventListener('tele-session-revoked',()=>window.revoked++);
   window.wsConnections=0;window.socket=api.connectNotificationSocket(base.replace(/^http/,'ws'),()=>{},()=>window.wsConnections++);
   window.actionApplied=false;window.action=client.post('/test/pending',{intent:'test'}).then(r=>{
    if(store.getState().revision===window.initialRevision)window.actionApplied=r.data.ok;
   });
  },{modules,base});
  await pending;await page.waitForFunction(()=>window.wsConnections===1);
  await page.locator('img[alt="Protected test"]').waitFor();await page.waitForFunction(()=>document.querySelector('iframe')?.src.startsWith('blob:'));
  await page.evaluate(async modules=>{
   const entry=await(await fetch(modules+'index.ts')).text();
   const path=entry.match(/from "([^"]*browserSession\.ts[^"]*)"/)[1];await(await import(path)).renewTeleSession();
  },modules);
  await page.waitForFunction(()=>window.wsConnections===2);release();await page.evaluate(()=>window.action);
  await page.locator('img[alt="Protected test"]').waitFor();
  assert.equal(images.length,1,'a loaded image survives a JWT rotation');
  assert.equal(pdfs.length,1,'a loaded PDF survives a JWT rotation');
  const reloadedImage = page.waitForResponse(r=>r.url().endsWith('/test/image.svg?next=1'));
  const reloadedPdf = page.waitForResponse(r=>r.url().endsWith('/test/report.pdf?next=1'));
  await page.evaluate(()=>window.renderAssets('?next=1'));
  await Promise.all([reloadedImage,reloadedPdf]);
  const state=await page.evaluate(()=>({token:localStorage.getItem('access_token'),revision:store.getState().revision,original:initialRevision,revoked,applied:actionApplied,legacy:localStorage.getItem('access_token'),draft:document.querySelector('#draft').value}));
  assert.equal(state.revision,state.original);assert.equal(state.revoked,0);assert.equal(state.applied,true);assert.equal(state.draft,'Đang nhập');assert.equal(state.legacy,state.token);assert.equal(postCount,1);
  assert.equal(sockets.at(-1),state.token);assert.equal(images.at(-1),'Bearer '+state.token);assert.equal(pdfs.at(-1),'Bearer '+state.token);
  assert.equal(tokens[0],'Bearer '+sockets[0]);assert.notEqual(sockets[0],sockets[1]);
 }finally{await browser.close();}
});
