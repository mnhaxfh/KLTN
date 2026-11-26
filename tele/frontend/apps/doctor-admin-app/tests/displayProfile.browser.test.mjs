import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
const modules = '/@fs/' + fileURLToPath(new URL('../../../packages/api-client/src/',import.meta.url)).replaceAll('\\','/');

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const staff = process.env.STAFF_PROFILE_TEST_URL || 'http://127.0.0.1:5187';
const patient = process.env.PATIENT_PROFILE_TEST_URL || 'http://127.0.0.1:5188';
const jwt = (user, sid, minutes = 60) => `e30.${Buffer.from(JSON.stringify({sub:user.id,role:user.role,sid,exp:Math.floor(Date.now()/1000)+minutes*60})).toString('base64url')}.test`;
const account = (role, suffix = 'a') => ({id:`profile-${role}-${suffix}`,role,email:`dentai_user_${role}_${suffix}@dentai.local`,
  full_name:`Nguyễn Minh ${suffix.toUpperCase()}`,display_email:`profile-${suffix}@example.test`,approval_status:role === 'doctor' ? 'approved' : null});

async function mockBackend(context, state) {
  await context.addInitScript(()=>{
    window.importProfileModule=path=>{
      const absolute=new URL(path,location.origin).href;
      const loaded=performance.getEntriesByType('resource').map(entry=>entry.name).filter(url=>url.split('?')[0]===absolute).at(-1);
      return import(loaded||absolute);
    };
  });
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const stamp = new Date().toISOString().replace('Z', '000+00:00');
    const user = { ...state.user, profile_observed_at: state.profileVersion || stamp };
    const sid = state.sid || `session-${user.id}`;
    let body = [];
    if (path === '/api/auth/session/') {
      state.rootChecks=(state.rootChecks||0)+1;
      if (state.revoked) return route.fulfill({status:401,json:{detail:'revoked test session'}});
      if (state.unavailable) return route.fulfill({status:503,json:{detail:'test outage'}});
      body = {session_id:sid,user_id:1,role:user.role,csrf_token:'test',server_time:new Date().toISOString(),
        expires_at:new Date(Date.now()+6*3600_000).toISOString()};
    } else if (path.endsWith('/session/grant/')) body = {grant:'test-grant',session_id:sid};
    else if (path.endsWith('/session/renew')) {
      state.renewals++;
      if (state.beforeRenew) await state.beforeRenew(route);
      body = {access_token:jwt(user,sid),session_id:sid,user_id:user.id,role:user.role,user};
      if (state.pendingRenew) {state.renewReached();await state.pendingRenew;}
    } else if (path.endsWith('/sso/consume')) {if (state.beforeSso) await state.beforeSso();body = {access_token:jwt(user,sid),session_id:sid,user,
      purpose:'booking',target_url:user.role === 'admin' || user.role === 'receptionist' ? '/receptionist/schedules' : '/appointments'};}
    else if (path.endsWith('/auth/me')) body = user;
    else if (path.includes('notifications')) body = {results:[],unread_count:0};
    await route.fulfill({status:200,json:body});
  });
}

test('Denied IndexedDB does not block bootstrap, renewal or in-tab display updates', {timeout:60000}, async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    const context = await browser.newContext({viewport:{width:1280,height:900}});
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        get() { throw new DOMException('Blocked by test', 'SecurityError'); },
      });
    });
    const state = {user:account('doctor'),renewals:0};
    await mockBackend(context,state);
    const page = await context.newPage();
    await page.goto(staff+'/appointments', {waitUntil:'domcontentloaded'});
    await menu(page,state.user.full_name,state.user.display_email);
    const before = await canonical(page);
    state.user = {...state.user,full_name:'Tên từ backend khi IndexedDB bị chặn'};
    await renew(page,state);
    await menu(page,state.user.full_name,state.user.display_email);
    const after = await canonical(page);
    assert.equal(after.hydrated,true);
    assert.equal(after.isAuthenticated,true);
    assert.equal(after.revision,before.revision);
  } finally { await browser.close(); }
});

async function menu(page, name, email) {
  const trigger = page.getByRole('button',{name:'Menu tài khoản'});
  await trigger.waitFor();
  await trigger.focus(); await trigger.press('Enter');
  const popup = page.locator('#tele-account-menu');
  await popup.waitFor({state:'visible'});
  await popup.getByText(name,{exact:true}).waitFor();
  if (email) await popup.getByText(email,{exact:true}).waitFor();
  assert.equal((await popup.innerText()).includes('@dentai.local'),false);
  const bounds = await trigger.boundingBox();
  assert.ok(bounds.height >= 44 && bounds.width >= 44);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
  await page.keyboard.press('Escape');
  await popup.waitFor({state:'hidden'});
  assert.equal(await trigger.evaluate(node=>document.activeElement===node),true);
}

async function renew(page, state) {
  const count = state.renewals;
  await page.evaluate(async path=>{await (await window.importProfileModule(path+'browserSession.ts')).renewTeleSession();},modules);
  assert.ok(state.renewals>count,'The actual renewal handler must run');
}
async function canonical(page) {
  return page.evaluate(async path => (await window.importProfileModule(path+'authStore.ts')).useAuthStore.getState(), modules);
}

for (const role of ['admin','receptionist','doctor','patient']) {
  for (const width of [375,768,1280]) {
    test(`${role} ${width}px: SSO, reload, changed/missing profile, outage and account switch`,{timeout:60_000},async()=>{
      const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
      try {
        const context = await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
        const state = {user:account(role),renewals:0,unavailable:false};
        await mockBackend(context,state);
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        const base = role === 'patient' ? patient : staff;
        await page.goto(`${base}/sso/consume?ticket=profile-test&role=${role}`, {waitUntil:'domcontentloaded',timeout:40000});
        await menu(page,state.user.full_name,state.user.display_email);
        await page.reload({waitUntil:'domcontentloaded',timeout:40000});
        await menu(page,state.user.full_name,state.user.display_email);
        state.user = {...state.user,full_name:'Tên hồ sơ vừa cập nhật',display_email:'changed@example.test'};
        await renew(page,state);
        await menu(page,state.user.full_name,state.user.display_email);
        state.user = {...state.user,full_name:null,display_email:null};
        await renew(page,state);
        await menu(page,'Tên hồ sơ vừa cập nhật','changed@example.test');
        state.unavailable=true;
        await page.evaluate(()=>window.dispatchEvent(new Event('online')));
        await page.getByRole('status').filter({hasText:'Tạm chưa xác minh được phiên'}).waitFor();
        await menu(page,'Tên hồ sơ vừa cập nhật','changed@example.test');
        assert.ok((await canonical(page)).isAuthenticated);
        state.unavailable=false; state.user=account(role,'b');
        await page.goto(`${base}/sso/consume?ticket=profile-next&role=${role}`, {waitUntil:'domcontentloaded',timeout:40000});
        await menu(page,state.user.full_name,state.user.display_email);
        assert.equal((await canonical(page)).user.id,state.user.id);
        if (process.env.PROFILE_SCREENSHOT_DIR) {
          await mkdir(process.env.PROFILE_SCREENSHOT_DIR,{recursive:true});
          await page.getByRole('button',{name:'Menu tài khoản'}).click();
          await page.locator('#tele-account-menu').waitFor({state:'visible'});
          await page.evaluate(()=>document.fonts.ready);
          await page.screenshot({path:`${process.env.PROFILE_SCREENSHOT_DIR}/${role}-${width}.png`,animations:'disabled'});
        }
        assert.deepEqual(errors,[]);
        await context.close();
      } finally {await browser.close();}
    });
  }
  test(`${role}: direct open has safe guidance when display fields are unavailable`,{timeout:30_000},async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
    try {
      const context=await browser.newContext({viewport:{width:375,height:812}});
      const state={user:{...account(role),full_name:null,display_email:null},renewals:0};
      await mockBackend(context,state);
      const page=await context.newPage();
      await page.goto(`${role === 'patient' ? patient : staff}/appointments`, {waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Menu tài khoản'}).click();
      await page.getByText('Chưa có thông tin hồ sơ. Mở hồ sơ dentAI để kiểm tra.',{exact:true}).waitFor();
      assert.equal((await page.locator('#tele-account-menu').innerText()).includes('@dentai.local'),false);
    } finally {await browser.close();}
  });
}
