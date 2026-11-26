import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
import test from 'node:test';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const web=process.env.PROFILE_WEB_URL||'http://127.0.0.1:8192';
const tele=process.env.PROFILE_API_URL||'http://127.0.0.1:8191';
test('Real Web + Tele + PostgreSQL: all Tele roles recover, renew and revoke', {timeout:300_000},async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try{
 for(const role of ['admin','receptionist','doctor','patient']){
  const context=await browser.newContext({viewport:{width:1280,height:900}}),request=context.request;
  await context.addInitScript(()=>{window.importProfileModule=path=>{const absolute=new URL(path,location.origin).href;return import(performance.getEntriesByType('resource').map(e=>e.name).filter(u=>u.split('?')[0]===absolute).at(-1)||absolute);};});
  const csrfResponse=await request.get(web+'/api/auth/session/csrf/',{headers:{Origin:web}});
  assert.equal(csrfResponse.status(),200,await csrfResponse.text());
  const csrf=(await csrfResponse.json()).csrf_token;
  const login=await request.post(web+'/api/auth/login/',{headers:{Origin:web,'X-CSRFToken':csrf},data:{username:'profile01-'+role,password:'Profile01Test123!'}});
  assert.equal(login.status(),200,await login.text());const access=(await login.json()).access;
  const ticket=await request.post(web+'/api/v1/integrations/telemedicine/sso/tickets/',{headers:{Origin:web,Authorization:'Bearer '+access},data:{purpose:'booking',next:'/appointments'}});
  assert.equal(ticket.status(),201,await ticket.text());const url=(await ticket.json()).redirect_url;
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);await page.getByRole('button',{name:'Menu tài khoản'}).waitFor({timeout:30000});
  const module='/@fs/'+fileURLToPath(new URL('../../../packages/api-client/src/',import.meta.url)).replaceAll('\\','/');
  const snapshot=()=>page.evaluate(async m=>{const s=(await window.importProfileModule(m+'authStore.ts')).useAuthStore.getState();return {user:s.user,hydrated:s.hydrated,revision:s.revision};},module);
  let state=await snapshot();assert.equal(state.user.role,role);assert.equal(state.user.display_email,'profile01-'+role+'@example.test');
  await page.reload();await page.getByRole('button',{name:'Menu tài khoản'}).waitFor();state=await snapshot();const revision=state.revision;
  await page.evaluate(async({module,tele})=>{const m=await window.importProfileModule(module+'notificationSocket.ts');await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('WebSocket did not connect')),8000);window.profileSocket=m.connectNotificationSocket(tele.replace(/^http/,'ws'),()=>{},()=>{clearTimeout(timer);resolve();});});},{module,tele});
  const changed=await request.patch(web+'/api/auth/me/',{headers:{Authorization:'Bearer '+access},data:{first_name:'Tên mới '+role,last_name:''}});
  assert.equal(changed.status(),200,await changed.text());
  await page.evaluate(async m=>{await(await window.importProfileModule(m+'browserSession.ts')).renewTeleSession();},module);
  state=await snapshot();assert.equal(state.user.full_name,'Tên mới '+role);assert.equal(state.revision,revision);
  const direct=await context.newPage();await direct.goto(new URL('/appointments',url).href);await direct.getByRole('button',{name:'Menu tài khoản'}).waitFor();
  const newCsrf=await(await request.get(web+'/api/auth/session/csrf/',{headers:{Origin:web}})).json();
  const switchLogin=await request.post(web+'/api/auth/login/',{headers:{Origin:web,'X-CSRFToken':newCsrf.csrf_token},data:{username:'profile01-'+role+'-b',password:'Profile01Test123!'}});
  assert.equal(switchLogin.status(),200);const switchedAccess=(await switchLogin.json()).access;
  const switchTicket=await request.post(web+'/api/v1/integrations/telemedicine/sso/tickets/',{headers:{Origin:web,Authorization:'Bearer '+switchedAccess},data:{purpose:'booking',next:'/appointments'}});
  assert.equal(switchTicket.status(),201);
  const previousId=state.user.id;await page.goto((await switchTicket.json()).redirect_url);await page.getByRole('button',{name:'Menu tài khoản'}).waitFor();
  state=await snapshot();assert.notEqual(state.user.id,previousId);assert.equal(state.user.full_name,'Người mới '+role);assert.equal(state.user.display_email,'profile01-'+role+'-b@example.test');
  const activeToken=await page.evaluate(async m=>(await window.importProfileModule(m+'browserSession.ts')).getTeleRequestContext()?.token,module);
  const root=(await request.get(web+'/api/auth/session/',{headers:{Origin:web}}));assert.equal(root.status(),200);
  const rootBody=await root.json();
  const revoked=await request.post(web+'/api/auth/session/logout/',{headers:{Origin:web,'X-CSRFToken':rootBody.csrf_token},data:{session_id:rootBody.session_id}});assert.equal(revoked.status(),204,await revoked.text());
  const check=await request.get(tele+'/api/v1/auth/me',{headers:{Authorization:'Bearer '+activeToken}});
  assert.equal(check.status(),401);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.getByRole('button',{name:'Menu tài khoản'}).waitFor({state:'hidden',timeout:45000});assert.deepEqual(errors,[]);await context.close();
  console.log(role+': real SSO/reload/renew/profile-edit/direct-open/account-switch/revoke PASS');
 }
}finally{await browser.close();}
});
