'use strict';

// Chromium talks to a loopback-only Supabase test double via the actual browser SDK.
// Auth and the HTTP adapter are simulated. SQL, count RPCs and browser storage are real.
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const {testDatabase, queryAs} = require('./test-db.cjs');

const base = path.join(__dirname, '..');
const owner = {sub: randomUUID(), email: 'owner@example.test', is_anonymous: false};
const member = {sub: randomUUID(), email: 'member@example.test', is_anonymous: false};
const legacy = {sub: randomUUID(), email: 'legacy@example.test', is_anonymous: false};
const planner = {sub: randomUUID(), email: 'planner@example.test', is_anonymous: false};
const organizer = {sub: randomUUID(), email: 'organizer@example.test', is_anonymous: false};
const guests = Array.from({length:24},() => ({sub: randomUUID(), email: '', is_anonymous: true}));
const identities = [owner,member,legacy,planner,organizer,...guests];
const metadata = new Map([[legacy.sub,{language:'vi'}]]);
const item = {id:'001-a', name:'Thuốc mẫu', code:'001', unit:'viên', lot:'01', shelf:'A',
  stock:null, pack:[{name:'Đơn vị lẻ',factor:1}]};
const errors = [], operations = [];
let db, origin, server, browser, guestIndex = 0, dropReceipt = false;
const files = new Set(['/guest-start.js','/count-queue.js','/calculator.js','/catalog-data.js','/catalog.js','/catalog-manager.js','/dashboard.js',
  '/group-codec.js','/group-plan.js','/group-sync.js','/groups.js','/storage.js','/nxt.js','/previous.js','/theme.css',
  '/rounds.js','/roster-sync.js','/roster-ui.js','/round-session.js','/round-ui.js','/round-ui.css']);
const as = (user,sql,params) => queryAs(db,user,sql,params).then(r=>r.rows);

async function handle(req,res) {
  const url = new URL(req.url,origin), route = url.pathname;
  if (route === '/') {
    const html = readFileSync(path.join(base,'index.html'),'utf8')
      .replace(/id="sbUrl" value="[^"]*"/,'id="sbUrl" value="'+origin+'"')
      .replace(/id="sbKey" value="[^"]*"/,'id="sbKey" value="local-test"');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(html);
  }
  if (files.has(route)) {
    res.setHeader('Content-Type',route.endsWith('.css')?'text/css':'application/javascript');
    return res.end(readFileSync(path.join(base,route)));
  }
  res.setHeader('Content-Type','application/json');
  const send = body => res.end(JSON.stringify(body,(_,v)=>typeof v==='bigint'?String(v):v));
  if (route==='/auth/v1/otp') return send({});
  if (route==='/auth/v1/signup') {
    const guest = guests[guestIndex++];
    return send({access_token:guest.sub,token_type:'bearer',refresh_token:randomUUID(),
      expires_in:3600,user:{id:guest.sub,is_anonymous:true,role:'authenticated'}});
  }
  const user = identities.find(g=>req.headers.authorization==='Bearer '+g.sub);
  if (!user) { res.statusCode=401; return send({message:'Test identity required'}); }
  let body='';
  for await (const part of req) body+=part;
  const args = JSON.parse(body||'{}');
  const query = (sql,params) => as(user,sql,params);
  // This test account uses an installation without the plan migration.
  if(user===legacy && ['/rest/v1/rpc/pc_read_group_plan','/rest/v1/rpc/pc_save_group_plan'].includes(route)){
    res.statusCode=404;
    return send({code:'PGRST202',message:'Could not find the function public.'+route.split('/').pop()});
  }
  switch (route) {
    case '/auth/v1/user': {
      if(req.method==='PUT'){
        const next={...metadata.get(user.sub)};
        for(const [key,value] of Object.entries(args.data)) {
          if(value===null)delete next[key];
          else next[key]=value;
        }
        metadata.set(user.sub,next);
      }
      return send({id:user.sub,email:user.email,is_anonymous:user.is_anonymous,role:'authenticated',
        user_metadata:metadata.get(user.sub)??{}});
    }
    case '/auth/v1/logout':
      res.statusCode=204;
      return res.end();
    case '/rest/v1/rpc/pc_read_group_plan':
      return send((await query('select pc_read_group_plan() result'))[0].result);
    case '/rest/v1/rpc/pc_save_group_plan':
      return send((await query('select pc_save_group_plan($1::int,$2::jsonb) result',
        [args.p_expected,JSON.stringify(args.p_plan)]))[0].result);
    case '/rest/v1/rpc/pc_list_inventory_runs':
      return send(await query('select * from pc_list_inventory_runs()'));
    case '/rest/v1/rpc/pc_count_history':
      return send(await query('select * from pc_count_history($1,$2::bigint)',[args.p_session,args.p_before]));
    case '/rest/v1/rpc/pc_share_inventory':
      return send((await query('select pc_share_inventory($1,$2) token',[args.p_session,args.p_enabled]))[0].token);
    case '/rest/v1/rpc/pc_join_inventory':
      return send((await query('select pc_join_inventory($1,$2) id',[args.p_token,args.p_name]))[0].id);
    case '/rest/v1/rpc/pc_create_session_with_previous':
      return send((await query('select pc_create_session_with_previous($1,$2::jsonb,$3::jsonb) result',
        [args.p_name,JSON.stringify(args.p_items),JSON.stringify(args.p_report)]))[0].result);
    case '/rest/v1/inventory_sessions': {
      if (req.method==='PATCH') {
        assert.equal(url.searchParams.get('closed_at'),'is.null');
        if(Object.hasOwn(args,'previous_report')){
          const expected=url.searchParams.get('previous_revision');
          assert.match(expected,/^(?:is\.null|eq\.[0-9a-f-]{36})$/i);
          assert.equal(url.searchParams.get('select'),'previous_revision');
          const rows=await query('update inventory_sessions set previous_report=$2::jsonb where id=$1 and closed_at is null '+
            'and previous_revision is not distinct from $3::uuid returning previous_revision',
            [url.searchParams.get('id').slice(3),args.previous_report===null?null:JSON.stringify(args.previous_report),
              expected==='is.null'?null:expected.slice(3)]);
          if(!rows.length){
            res.statusCode=406;
            return send({code:'PGRST116',message:'No matching run'});
          }
          return send(rows[0]);
        }
        const rows=await query('update inventory_sessions set count_stock=$2::jsonb where id=$1 and closed_at is null returning count_stock',
          [url.searchParams.get('id').slice(3),args.count_stock===null?null:JSON.stringify(args.count_stock)]);
        return send(rows[0]);
      }
      if(!url.searchParams.has('id')){
        const active=url.searchParams.get('closed_at')==='is.null';
        return send(await query('select id,name,created_at,closed_at from inventory_sessions '+
          (active?'where closed_at is null ':'')+'order by created_at desc'));
      }
      const rows = await query('select * from inventory_sessions where id=$1',[url.searchParams.get('id').slice(3)]);
      const columns=url.searchParams.get('select')||'*';
      if(columns!=='*'){
        const keys=new Set(columns.split(','));
        for(const row of rows)for(const key of Object.keys(row))if(!keys.has(key))delete row[key];
      }
      return send(req.headers.accept.includes('vnd.pgrst.object')?rows[0]:rows);
    }
    case '/rest/v1/inventory_items': {
      if(req.method==='POST'){
        await query("insert into inventory_items(session_id,id,drug) select session_id,id,drug from jsonb_to_recordset($1::jsonb) as rows(session_id uuid,id text,drug jsonb)",[JSON.stringify(args)]);
        res.statusCode=201;
        return res.end();
      }
      const params=url.searchParams,session=params.get('session_id').slice(3);
      const columns=params.get('select')==='id'?'id':'id,drug';
      const values=[session,Number(params.get('limit')||1000),Number(params.get('offset')||0)];
      let sql='select '+columns+' from inventory_items where session_id=$1';
      if(params.has('or')){
        assert.equal(params.get('or'),'(id.lt.pc-le:0,id.gt.pc-le:99999)');
        sql+=" and (id<'pc-le:0' or id>'pc-le:99999')";
      }
      for(const filter of params.getAll('id')){
        const [,op,value]=filter.match(/^(eq|gt|gte|lte)\.(.+)$/);
        sql+=' and id'+({eq:'=',gt:'>',gte:'>=',lte:'<='})[op]+'$'+values.push(value);
      }
      return send(await query(sql+' order by id limit $2 offset $3',values));
    }
    case '/rest/v1/inventory_counts': {
      const params=url.searchParams,filter=params.get('item_id');
      assert.equal(req.method,'GET');
      assert.equal(user.is_anonymous,false,'Guests must never request other people’s records');
      assert.deepEqual(params.get('select').split(',').sort(),['actual','counter_key','counter_name','id','item_id','users_email']);
      assert.match(params.get('session_id'),/^eq\./);
      assert.match(filter,/^in\.\(.+\)$/);
      assert.equal(params.get('order'),'id.desc');
      const ids=filter.slice(4,-1).split(',').map(v=>v.startsWith('"')?JSON.parse(v):v);
      const before=params.get('id');
      if(before)assert.match(before,/^lt\.\d+$/);
      return send(await query('select id,item_id,counter_key,counter_name,users_email,actual from inventory_counts '+
        'where session_id=$1 and item_id=any($2::text[]) and ($3::bigint is null or id<$3) order by id desc limit $4',
        [params.get('session_id').slice(3),ids,before?.slice(3)??null,Number(params.get('limit')||500)]));
    }
    case '/rest/v1/rpc/pc_inventory_count_snapshot':
      return send(await query(args.p_with_people?'select * from pc_inventory_count_snapshot($1,$2,$3,$4,true)':
        'select * from pc_inventory_count_snapshot($1,$2,$3,$4)',
        [args.p_session,args.p_offset,args.p_limit,args.p_item]));
    case '/rest/v1/rpc/pc_submit_count': {
      operations.push(args.p_operation);
      const [row] = await query('select pc_submit_count($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb) receipt',
        [args.p_session,args.p_item,args.p_expected,args.p_operation,args.p_values,args.p_note,args.p_expected_pack]);
      if (dropReceipt) return res.destroy();
      return send(row.receipt);
    }
    default: throw Error('Unexpected request '+route);
  }
}

test.before(async()=>{
  db=await testDatabase(identities);
  const create=async(user,name)=>(await as(user,'select pc_create_session($1,$2::jsonb) id',
    [name,[{...item,name:'Thuốc '+name}]]))[0].id;
  await create(member,'Kho A');
  const shared=await create(owner,'Kho B');
  await as(owner,'insert into inventory_members(session_id,email) values($1,$2)',[shared,member.email]);
  const closed=await create(member,'Kho C');
  await as(member,'select pc_finalize_session($1)',[closed]);
  await create(owner,'Kho riêng');
  server=createServer((req,res)=>handle(req,res).catch(error=>{
    errors.push(error.message);res.statusCode=500;res.end(JSON.stringify({message:error.message}));
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
});
test.after(async()=>{
  await browser?.close();
  server?.close();
  await db?.close();
  assert.deepEqual(errors,[]);
});

async function phone(width,params='',mobile=true,context=null) {
  const page=context?await context.newPage():await browser.newPage({viewport:{width,height:800},hasTouch:mobile,isMobile:mobile,locale:'vi-VN'});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',async d=>{
    if(d.type()==='alert'&&!d.message().includes('Chưa xác nhận')&&d.message()!=='Đã về chế độ cục bộ.')errors.push(d.message());
    await d.accept();
  });
  await page.route('https://**/*',route=>{
    const url=route.request().url();
    if(url.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'))
      return route.fulfill({path:path.join(base,'node_modules/@supabase/supabase-js/dist/umd/supabase.js'),contentType:'application/javascript'});
    // Excel tests supply synthetic workbooks locally. Never request a CDN.
    if(!url.includes('cdn.sheetjs.com'))errors.push('Unexpected outbound host: '+new URL(url).host);
    return route.fulfill({body:'',contentType:'application/javascript'});
  });
  await page.goto(origin+'/'+params);
  return page;
}
async function enterGuest(p,name){
  await p.fill('#guestName',name);
  await p.tap('#guestSubmit');
}
async function join(width,token,name,context=null){
  const p=await phone(width,'?guest='+token,true,context);
  await enterGuest(p,name);
  await p.tap('#results [data-i="0"]');
  return p;
}
async function checkCalculatorPosition(p){
  const card=p.locator('#editor .actual-card');
  const box=await card.boundingBox();
  const label=await card.locator('#actualLabel').boundingBox();
  const amount=await card.locator('#actual').boundingBox();
  const button=await card.locator('#openCalculator').boundingBox();
  assert.ok(button.width>=44 && button.height>=44);
  assert.ok(label.height>10 && amount.height>10);
  assert.ok(button.x>Math.max(label.x+label.width,amount.x+amount.width));
  assert.ok(button.x+button.width<=box.x+box.width && button.y>=box.y);
  assert.ok(button.y+button.height<=box.y+box.height);
  assert.ok(button.y<amount.y+amount.height && button.y+button.height>amount.y);
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth));
}
async function confirmAndReturn(p,origin='count'){
  await p.tap('#confirm');
  await p.locator('#editor').waitFor({state:'hidden'});
  await p.locator('#'+origin+'.active').waitFor();
  await p.locator('#countSaved').filter({hasText:'Đã lưu'}).waitFor();
}
async function save(p,value){
  await p.fill('#qty-0',String(value));
  await confirmAndReturn(p);
}
async function waitTotal(p,amount){
  const position=await p.locator('#roundEditor').innerText();
  if(/Trong nhà|Ngoài kệ/.test(position)&&await p.locator('#teamTotal .saved-rounds').count()){
    const key=position.includes('Ngoài kệ')?'outside':'inside';
    await p.locator('#teamTotal [data-round='+key+'] strong').filter({hasText:new RegExp('^'+amount+'$')}).waitFor();
  }else await p.locator('#teamTotal').filter({hasText:'cả nhóm: '+amount+' viên'}).waitFor();
}

async function checkCompactResults(p,delta,previous=null){
  const results=p.locator('#results');
  const expected=[delta&&'.stock-delta',previous&&'.stock-previous'].filter(Boolean);
  if(expected.length){
    // A guest row can be in the DOM before content-visibility:auto paints it
    // after a round switch. Wait for real text in the visible result.
    await results.locator('.item').scrollIntoViewIfNeeded();
    await p.waitForFunction(selectors=>selectors.every(selector=>{
      const el=document.querySelector('#results .stock-line '+selector);
      return el&&el.getBoundingClientRect().width>0&&el.innerText.trim().length>0;
    }),expected);
  }
  assert.equal(await results.locator('.saved-rounds,.previous-line,.round-people').count(),0);
  assert.doesNotMatch(await results.innerText(),/Tồn máy|Tồn cuối|Tổng đã lưu|Hôm nay/);
  const lines=results.locator('.stock-line');
  const differences=results.locator('.stock-delta');
  const prior=results.locator('.stock-previous');
  assert.equal(await lines.count(),expected.length?1:0);
  assert.equal(await differences.count(),delta?1:0);
  assert.equal(await prior.count(),previous?1:0);
  const today=delta?(await differences.innerText()).trim():'';
  if(delta)assert.match(today,delta);
  if(previous)assert.equal((await prior.innerText()).trim(),previous);
  else assert.doesNotMatch(await results.innerText(),/Hôm trước/);
  if(expected.length){
    const compact=text=>text.replace(/\s+/g,'');
    assert.equal(compact(await lines.innerText()),compact(today+(previous||'')));
  }
}

async function emailLogin(p,identity=member){
  assert.match(await p.innerText('#accountButton'),/Đăng nhập/);
  const box=await p.locator('#accountButton').boundingBox(), viewport=p.viewportSize();
  assert.ok(box && box.x>=0 && box.x+box.width<=viewport.width && box.y>=0 && box.y+box.height<=viewport.height);
  if(!new URL(p.url()).searchParams.has('join')){
    assert.equal(await p.isVisible('#runManager'),false);
    await p.click('#accountButton');
  }
  await p.locator('#runManager #ownerLoginForm').waitFor();
  assert.equal(await p.locator('#runList .run-entry').count(),0);
  await p.fill('#email',identity.email);
  const [request]=await Promise.all([p.waitForRequest(origin+'/auth/v1/otp*'),p.click('#login')]);
  assert.equal(request.postDataJSON().email,identity.email);
  await p.locator('#ownerLoginFeedback').filter({hasText:'Đã gửi'}).waitFor();
  // Simulate following the email link. The real SDK processes its fragment
  // and persists this synthetic session. No email or external service is used.
  const redirect=new URL(new URL(request.url()).searchParams.get('redirect_to'));
  assert.equal(redirect.origin,origin);
  redirect.hash=new URLSearchParams({access_token:identity.sub,refresh_token:randomUUID(),
    token_type:'bearer',expires_in:3600,type:'magiclink'}).toString();
  await p.goto('about:blank');
  await p.goto(redirect.href);
}
async function checkRuns(p,includeClosed=false){
  const entries=p.locator('#runManager #runList .run-entry');
  await entries.first().waitFor();
  assert.equal(await p.innerText('#runEmail'),member.email);
  assert.equal(await p.isVisible('#ownerLoginForm'),false);
  assert.equal(await entries.count(),includeClosed?3:2);
  for(const name of includeClosed?['Kho A','Kho B','Kho C']:['Kho A','Kho B']){
    assert.equal(await entries.filter({hasText:name}).count(),1,name);
  }
  assert.ok(await p.locator('#runManager').evaluate(el=>el.scrollWidth<=el.clientWidth));
}
async function chooseRun(p,name){
  await p.locator('#runList .run-entry').filter({hasText:name}).locator('button').click();
  await p.locator('#runManager').waitFor({state:'hidden'});
  await p.locator('#count.active #results .picker-title').filter({hasText:'Thuốc '+name}).waitFor();
  assert.equal(new URL(p.url()).searchParams.has('join'),false);
}

test('email login and a cold signed-in start offer active owned and invited runs without a code',async()=>{
  const p=await phone(320);
  await emailLogin(p);
  await checkRuns(p);
  await p.reload();
  await checkRuns(p);
  await chooseRun(p,'Kho B');
  assert.match(await p.innerText('#accountButton'),/Chọn đợt/);
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('pharmacount-v1'))?.source==='cloud');
  await p.reload();
  await p.locator('#count.active #results .picker-title, #runManager[open]').first().waitFor();
  assert.equal(await p.isVisible('#runManager'),false,'Reload resumes the selected run');
  assert.match(await p.innerText('#count.active #results'),/Thuốc Kho B/);
  await p.tap('#mobileManageRuns');
  await checkRuns(p,true);
  await chooseRun(p,'Kho A');
  await p.tap('#accountButton');
  await checkRuns(p);
  await p.tap('#runSignOut');
  await p.locator('#runManager').waitFor({state:'hidden'});
  assert.match(await p.innerText('#accountButton'),/Đăng nhập/);
  await p.tap('#accountButton');
  assert.ok(await p.isVisible('#ownerLoginForm'));
  assert.equal(await p.locator('#runList .run-entry').count(),0);
  assert.equal(await p.inputValue('#email'),'');
  await p.close();
});

test('an explicit invitation takes priority over the picker on email return',async()=>{
  const [{id}]=await as(member,"select id from inventory_sessions where name='Kho B'");
  const p=await phone(390,'?join='+id);
  await emailLogin(p);
  await p.locator('#count.active #results .picker-title').filter({hasText:'Thuốc Kho B'}).waitFor();
  assert.equal(await p.isVisible('#runManager'),false);
  assert.equal(new URL(p.url()).searchParams.has('join'),false);
  await p.close();
});

test('desktop login still lists permitted runs when the list RPC has not been installed',async()=>{
  const p=await phone(1280,'',false);
  await p.route(origin+'/rest/v1/rpc/pc_list_inventory_runs*',route=>route.fulfill({
    status:404,json:{code:'PGRST202',message:'Could not find the function public.pc_list_inventory_runs'}
  }));
  const fallback=p.waitForRequest(req=>new URL(req.url()).pathname==='/rest/v1/inventory_sessions' &&
    !new URL(req.url()).searchParams.has('id'));
  await Promise.all([fallback,emailLogin(p)]);
  await checkRuns(p);
  await chooseRun(p,'Kho B');
  await p.click('[data-tab=dashboard]');
  await p.click('#manageRuns');
  await checkRuns(p,true);
  await p.close();
});

test('expired login links prompt for a new email instead of opening a run',async()=>{
  const p=await phone(390,'#error=access_denied&error_code=otp_expired&error_description=Expired');
  await p.locator('#ownerLoginForm').waitFor();
  assert.match(await p.innerText('#ownerLoginFeedback'),/hết hạn/);
  assert.equal(await p.locator('#runList .run-entry').count(),0);
  assert.ok(await p.isEnabled('#login'));
  await p.close();
});

test('an unavailable run list can be retried and is distinct from an empty account',async()=>{
  const p=await phone(375);
  let requests=0;
  await p.route(origin+'/rest/v1/rpc/pc_list_inventory_runs*',route=>{
    requests++;
    if(requests===1)return route.fulfill({status:403,json:{code:'42501',message:'Denied'}});
    return route.fulfill({json:[]});
  });
  await emailLogin(p);
  await p.locator('#retryRuns').waitFor();
  assert.match(await p.innerText('#runMessage'),/Không tải được/);
  await p.tap('#retryRuns');
  await p.locator('#runMessage').filter({hasText:'Chưa có đợt'}).waitFor();
  assert.equal(requests,2);
  assert.ok(await p.isHidden('#retryRuns'));
  assert.equal(await p.locator('#runList .run-entry').count(),0);
  assert.ok(await p.isVisible('#allRuns'));
  await p.close();
});

test('new email authentication ignores a previously cached run and shows the picker', async()=>{
  const p=await phone(375);
  const [{id}]=await as(member,"select id from inventory_sessions where name='Kho A'");
  await p.evaluate(id=>localStorage.setItem('pharmacount-v1',JSON.stringify({
    name:'Đợt cũ',source:'cloud',sessionId:id,items:[],counts:{}
  })),id);
  await p.reload();
  assert.doesNotMatch(await p.innerText('#overviewName'),/Đợt cũ/);
  await emailLogin(p);
  await checkRuns(p);
  assert.doesNotMatch(await p.innerText('#runList'),/Đang xem/);
  await chooseRun(p,'Kho B');
  await p.close();
});

test('background polls stay quiet and a peer count preserves the open draft and other rows',async t=>{
  const other={...item,id:'002',code:'002',name:'Thuốc khác'};
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Đồng bộ nền',[item,other]]);
  await as(owner,'insert into inventory_members(session_id,email) values($1,$2)',[id,member.email]);
  const p=await phone(390,'?join='+id);
  t.after(()=>p.close());
  // Drive the real background callback without waiting twenty seconds per poll.
  await p.addInitScript(()=>{
    const interval=window.setInterval;
    window.setInterval=(fn,ms,...args)=>{
      if(ms===20000)window.pollCounts=fn;
      return interval(fn,ms,...args);
    };
  });
  await emailLogin(p);
  await p.tap('#results [data-i="0"]');
  await p.fill('#qty-0','17');
  await p.evaluate(()=>{
    window.originalRow=document.querySelector('#results [data-i="0"]');
    window.syncFlashes=0;
    new MutationObserver(()=>{
      if(document.querySelector('#countConnection').dataset.state==='syncing')window.syncFlashes++;
    }).observe(document.querySelector('#countConnection'),{attributes:true,attributeFilter:['data-state']});
  });
  const poll=()=>p.evaluate(()=>window.pollCounts());
  const progress=await p.locator('#progressPercent span').elementHandle();
  await poll();
  await poll();
  assert.ok(await progress.evaluate(el=>el.isConnected),'Unchanged polls must not redraw dashboard progress');
  await as(owner,'select pc_submit_count($1,$2,null,$3,$4::jsonb,$5,$6::jsonb)',
    [id,other.id,randomUUID(),[0],'',other.pack]);
  await poll();
  assert.equal(await p.getAttribute('#results [data-i="1"] .picker-state','data-state'),'done');
  assert.ok(await p.evaluate(()=>window.originalRow.isConnected));
  assert.equal(await p.evaluate(()=>window.syncFlashes),0);
  assert.equal(await p.evaluate(()=>document.activeElement.id),'qty-0');
  assert.equal(await p.inputValue('#qty-0'),'17');
});

async function confirmPending(p,count){
  const alerts=[];
  const onDialog=dialog=>{if(dialog.type()==='alert')alerts.push(dialog.message())};
  p.on('dialog',onDialog);
  try{
    await p.tap('#confirm');
    await p.locator('#editor').waitFor({state:'hidden'});
    const queue=p.locator('#syncQueue');
    await queue.filter({hasText:'Chờ đồng bộ'}).waitFor();
    assert.ok((await queue.innerText()).includes(String(count)));
    assert.doesNotMatch(await p.textContent('#countSaved'),/trên máy chủ/);
    assert.deepEqual(alerts,[]);
  }finally{p.off('dialog',onDialog)}
}

test('reconnect leaves unconfirmed input alone and a lost receipt replays once after reload',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Đợt thử',[item]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const history=()=>as(owner,'select * from pc_count_history($1,null)',[id]);
  const a=await join(360,token,'An'),b=await join(390,token,'Bình');
  t.after(()=>Promise.all([a.close(),b.close()]));
  assert.equal(await a.isVisible('#accountButton'),false,'Guest access skips account login');
  const draft=()=>b.evaluate(()=>JSON.parse(sessionStorage.getItem('pharmacount-pending-draft-v1')));
  await save(a,20);
  assert.match(await a.textContent('#countSaved'),/20 viên trên máy chủ/);
  await waitTotal(b,20);
  assert.equal(await b.inputValue('#qty-0'),'0');
  await b.context().setOffline(true);
  await b.locator('#countConnection[data-state=offline]').waitFor();
  await checkCalculatorPosition(b);
  await b.tap('#openCalculator');
  await b.keyboard.type('7x4+2');
  await b.keyboard.press('Enter');
  assert.equal(await b.inputValue('#qty-0'),'30');
  assert.deepEqual((await draft()).values,['30']);
  assert.equal((await history()).length,1);
  await a.tap('#results [data-i="0"]');
  await save(a,25);
  await b.context().setOffline(false);
  await waitTotal(b,25);
  assert.equal(await b.inputValue('#qty-0'),'30');
  assert.equal((await history()).length,2,'Reconnect must not submit an unconfirmed draft');

  // The database commits, but the phone receives no receipt. Reopening this run
  // must reuse the original operation ID, even after a fresh guest login.
  const beforeSubmit=operations.length;
  dropReceipt=true;
  try{await confirmPending(b,1)}finally{dropReceipt=false}
  const beforeRetry=operations.length;
  assert.ok(beforeRetry>beforeSubmit);
  assert.equal((await history()).length,3);
  await b.reload();
  const [replay]=await Promise.all([b.waitForResponse(origin+'/rest/v1/rpc/pc_submit_count'),enterGuest(b,' Bình ')]);
  assert.ok(replay.ok());
  await b.locator('#syncQueue').waitFor({state:'hidden'});
  assert.ok(operations.length>beforeRetry);
  assert.equal(new Set(operations.slice(beforeSubmit)).size,1);
  assert.equal(await draft(),null);
  assert.equal((await history()).length,3);
  await Promise.all([a,b].map(p=>p.tap('#results [data-i="0"]')));
  await Promise.all([waitTotal(a,55),waitTotal(b,55)]);
  assert.equal(await a.inputValue('#qty-0'),'25');
  assert.equal(await b.inputValue('#qty-0'),'30');
  assert.equal(await b.isDisabled('#confirm'),true);
});

test('an old receipt cannot report success over a newer correction from the same guest name',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Sửa trên máy khác',[item]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const a=await join(390,token,'Người A');
  t.after(()=>a.close());
  await a.fill('#qty-0','20');
  const start=operations.length;
  dropReceipt=true;
  try{
    await confirmPending(a,1);
    await a.context().setOffline(true);
  }finally{dropReceipt=false}
  assert.ok(operations.length>start);
  const b=await join(375,token,' người   A ');
  t.after(()=>b.close());
  assert.equal(await b.inputValue('#qty-0'),'20');
  await save(b,50);
  const beforeReplay=operations.length;
  await a.context().setOffline(false);
  await a.locator('#syncQueue').filter({hasText:'Cần kiểm tra'}).waitFor();
  assert.doesNotMatch(await a.textContent('#countSaved'),/Đã lưu 20/);
  assert.ok(operations.slice(beforeReplay).every(op=>op===operations[start]));
  const history=await as(owner,'select actual from pc_count_history($1,null) order by event_id::bigint',[id]);
  assert.deepEqual(history.map(r=>Number(r.actual)),[20,50]);
  const [latest]=await as(owner,'select actual from pc_inventory_count_snapshot($1,0,1,$2)',[id,item.id]);
  assert.equal(Number(latest.actual),50);
  await a.tap('#syncSummary');
  await a.tap('#syncRows button');
  await a.locator('#editor[open]').waitFor();
  assert.equal(await a.inputValue('#qty-0'),'50');
  assert.equal(await a.isDisabled('#confirm'),true);
  assert.equal(await a.isVisible('#syncQueue'),false);
});

test('two rounds confirmed offline sync automatically and exactly once per item',async t=>{
  const base=exampleRounds()[0],outside={...base,id:'pc-le:0',roundBase:base.id,
    roundWorker:'Người A',roundShelf:'Kệ 1',roundSize:1};
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',
    ['Mất mạng',[{...base,roundInside:true},outside]]);
  const history=()=>as(owner,'select item_id,actual from pc_count_history($1,null) order by item_id',[id]);
  const p=await phone(375,'?join='+id);
  t.after(()=>p.close());
  await emailLogin(p,owner);
  await chooseRound(p,'Inside');
  await p.context().setOffline(true);
  await p.locator('#countConnection[data-state=offline]').waitFor();
  const start=operations.length;
  await p.tap('#results .item');
  await p.fill('#qty-0','8');
  await confirmPending(p,1);
  await p.tap('#roundOutside');
  await p.tap('#results .item');
  await p.fill('#qty-0','2');
  await confirmPending(p,2);
  assert.deepEqual(await history(),[]);
  await p.context().setOffline(false);
  // Concurrent triggers must not duplicate either contribution.
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await p.locator('#syncQueue').waitFor({state:'hidden'});
  assert.deepEqual((await history()).map(r=>[r.item_id,Number(r.actual)]),[[base.id,8],[outside.id,2]]);
  assert.equal(new Set(operations.slice(start)).size,2);
  await p.tap('#results .item');
  await waitTotal(p,2);
  assert.equal(await p.inputValue('#qty-0'),'2');
  await p.tap('#closeCount');
  await p.tap('#roundInside');
  await p.tap('#results .item');
  await waitTotal(p,8);
  assert.equal(await p.inputValue('#qty-0'),'8');
});

test('guest tabs sharing a browser keep distinct identities and do not transfer drafts on rename',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Chung thiết bị',[item]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const context=await browser.newContext({viewport:{width:375,height:800},isMobile:true,hasTouch:true,locale:'vi-VN'});
  t.after(()=>context.close());
  const a=await join(375,token,'Người A',context);
  await a.fill('#qty-0','20');
  const b=await join(375,token,'Người B',context);
  await a.bringToFront();
  await confirmAndReturn(a);
  await b.bringToFront();
  await save(b,50);
  const history=await as(owner,'select person,actual from pc_count_history($1,null) order by person',[id]);
  assert.deepEqual(history.map(r=>[r.person,Number(r.actual)]),[['Người A',20],['Người B',50]]);
  await b.tap('#results .item');
  await b.fill('#qty-0','51');
  await b.reload();
  await enterGuest(b,'Người A');
  await b.locator('#results .item').waitFor();
  assert.ok(await b.isHidden('#draftRecovery'));
  await b.tap('#results .item');
  await waitTotal(b,70);
  assert.equal(await b.inputValue('#qty-0'),'20');
});

test('phone calculator replaces the selected pack and defaults to loose units on a new medicine',async()=>{
  const p=await phone(390);
  // Blisters appear before loose units on screen, but follow them in storage.
  const pack=[{name:'Hộp',factor:30},...item.pack,{name:'Vỉ',factor:10}];
  const items=[{...item,pack},{...item,pack,id:'002',code:'002',name:'Thuốc khác'}];
  const calculate=async expression=>{
    await p.tap('#openCalculator');
    await p.keyboard.type(expression);
    await p.tap('#applyCalculator');
  };
  const check=async(values,total)=>{
    assert.deepEqual(await Promise.all([0,1,2].map(i=>p.inputValue('#qty-'+i))),values.map(String));
    assert.equal(await p.textContent('#actual'),total+' viên');
  };
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'packs.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  await p.tap('#results [data-i="0"]');
  // The first enabled field already has focus. Tapping it still selects Hộp.
  await p.tap('#qty-0');
  await calculate('2+1');
  await check([3,0,0],90);
  await p.tap('#qty-1');
  await calculate('4+3');
  await check([3,7,0],97);
  await p.tap('#qty-2');
  await calculate('6/3');
  await check([3,7,2],117);
  await confirmAndReturn(p);
  await p.tap('#results [data-i="0"]');
  await calculate('3+1');
  await check([3,4,2],114);
  await p.tap('#qty-0');
  await calculate('3+2');
  await check([5,4,2],174);
  await confirmAndReturn(p);
  await p.tap('#results [data-i="1"]');
  // Neither the previous selection nor autofocus should redirect this result.
  await calculate('5+4');
  await check([0,9,0],9);
  await p.close();
});

test('phone calculator replaces selected loose units and leaves saving to the count confirmation',async()=>{
  const p=await phone(320);
  await p.setViewportSize({width:320,height:568});
  // The loose field appears last onscreen, although it is stored before blisters.
  const items=[{...item,pack:[{name:'Hộp',factor:100},...item.pack,{name:'Vỉ',factor:10}]},
    {...item,id:'002',code:'002',name:'Thuốc khác',unit:'lọ'}];
  const counts=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')).counts);
  const press=async keys=>{for(const key of keys)await p.tap('[data-calc="'+key+'"]');};
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'calculator.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  await p.tap('#results [data-i="0"]');
  await p.fill('#qty-0','2');
  await p.fill('#qty-2','3');
  await p.fill('#qty-1','9');
  await checkCalculatorPosition(p);
  await p.tap('#openCalculator');
  const fits=()=>p.locator('#countCalculator').evaluate(el=>
    el.open && el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight);
  assert.ok(await fits());
  assert.equal(await p.locator('[data-calc="."]').count(),0);
  assert.ok(await p.isDisabled('#applyCalculator'));
  await press('7*4*5');
  assert.equal(await p.textContent('#calcResult'),'140');
  await press('+');
  assert.ok(await p.isDisabled('#applyCalculator'));
  await press('12');
  assert.equal(await p.textContent('#calcExpression'),'7 × 4 × 5 + 12');
  assert.equal(await p.textContent('#calcResult'),'152');
  assert.equal(await p.inputValue('#qty-1'),'9');
  await p.setViewportSize({width:568,height:320});
  assert.ok(await fits(),'The live result and entry button must remain visible when rotated');
  await p.tap('#applyCalculator');
  await p.setViewportSize({width:320,height:568});
  assert.equal(await p.isVisible('#countCalculator'),false);
  assert.equal(await p.inputValue('#qty-1'),'152');
  assert.equal(await p.inputValue('#qty-0'),'2');
  assert.equal(await p.inputValue('#qty-2'),'3');
  assert.equal(await p.textContent('#actual'),'382 viên');
  assert.deepEqual(await counts(),{});
  await confirmAndReturn(p);
  assert.deepEqual((await counts())[item.id].values,[2,152,3]);
  await p.tap('#results [data-i="1"]');
  await p.tap('#openCalculator');
  assert.equal(await p.textContent('#calcResult'),'0');
  for(const expression of ['7/2', '1/3=', '1/0']){
    await press(expression);
    assert.ok(await p.isDisabled('#applyCalculator'),expression);
    assert.match(await p.textContent('#calcHint'),expression==='1/0'?/chia cho 0/:/số nguyên/);
    await press(['AC']);
  }
  await press('8-3');
  await p.tap('#closeCalculator');
  assert.equal(await p.inputValue('#qty-0'),'0');
  await p.tap('#openCalculator');
  await press('9*6+4*5*6');
  assert.equal(await p.textContent('#calcResult'),'174');
  await press('=');
  assert.equal(await p.inputValue('#qty-0'),'0');
  await press('*2');
  assert.equal(await p.textContent('#calcResult'),'348');
  await p.tap('#applyCalculator');
  assert.equal(await p.inputValue('#qty-0'),'348');
  assert.equal(await p.textContent('#actual'),'348 lọ');
  await p.setViewportSize({width:390,height:844});
  await p.fill('#qty-0','1234567890');
  await checkCalculatorPosition(p);
  assert.equal((await counts())['002'],undefined);
  await p.close();
});

test('signed counts and cleared fields save without sign buttons',async()=>{
  const p=await phone(320);
  const items=[{...item,pack:[{name:'Hộp',factor:100},...item.pack,{name:'Vỉ',factor:10}]},
    {...item,id:'002',code:'002',name:'Thuốc khác'}];
  const counts=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')).counts);
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'signed.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  await p.tap('#results [data-i="0"]');
  assert.equal(await p.locator('[data-sign]').count(),0);
  await p.fill('#qty-0','2');
  await p.fill('#qty-0','');
  assert.equal(await p.textContent('#actual'),'0 viên');
  await p.fill('#qty-2','-3');
  assert.equal(await p.inputValue('#qty-0'),'0');
  await p.tap('#qty-1');
  await p.tap('#openCalculator');
  await p.keyboard.type('2-9');
  await p.tap('#applyCalculator');
  assert.equal(await p.inputValue('#qty-1'),'-7');
  assert.equal(await p.textContent('#actual'),'-37 viên');
  await confirmAndReturn(p);
  assert.match(await p.textContent('#countSaved'),/-37 viên trên thiết bị/);
  const signed=(await counts())[item.id];
  assert.deepEqual(signed.values,[0,-7,-3]);
  assert.equal(signed.actual,-37);

  await p.tap('#results [data-i="1"]');
  assert.equal(await p.locator('[data-sign]').count(),0);
  await p.fill('#qty-0','');
  assert.equal(await p.textContent('#actual'),'0 viên');
  await confirmAndReturn(p);
  const zero=(await counts())['002'];
  assert.deepEqual(zero.values,[0]);
  assert.equal(zero.actual,0);
  await p.close();
});

test('saving returns to the scrolled group even when the pending filter removes the row',async()=>{
  const p=await phone(360);
  const items=Array.from({length:60},(_,i)=>({...item,id:'row-'+i,code:'C'+i,name:'Thuốc mẫu '+i,
    inventoryGroup:i%3?'4. Dịch':'Khác',shelf:'A'}));
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'shelf.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  await p.fill('#quickSearch','thuocmau');
  await p.selectOption('#groupFilter','Nhóm 4 · Dịch');
  const position=()=>p.locator('#results').evaluate(list=>list.scrollTop);
  for(const [filter,index] of [['',25],['pending',32]]){
    await p.selectOption('#statusFilter',filter);
    const row=p.locator('#results [data-i="'+index+'"]');
    await row.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const top=await position();
    assert.ok(top>0);
    await row.tap();
    await save(p,index);
    assert.equal(await p.inputValue('#quickSearch'),'thuocmau');
    assert.equal(await p.inputValue('#groupFilter'),'Nhóm 4 · Dịch');
    assert.equal(await p.inputValue('#statusFilter'),filter);
    if(filter)assert.equal(await row.count(),0);
    else assert.match(await row.innerText(),/Đã kiểm/);
    assert.ok(Math.abs(await position()-top)<=1,'Keep the scrolled list in place');
    assert.equal(await p.isVisible('#editor'),false,'Do not open the next drug');
  }
  await p.close();
});

test('phone search and upward swipes bring the finder to the top with the list above the dock',async t=>{
  const p=await phone(390);
  t.after(()=>p.close());
  const items=Array.from({length:40},(_,i)=>({...item,id:'m'+i,code:'C'+i,stock:115+i}));
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'long.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  await p.tap('#countStock');
  await p.locator('#countStock:checked:enabled').waitFor();
  const finder=p.locator('#countFinder'),list=p.locator('#results');
  await p.evaluate(()=>window.scrollTo(0,0));
  assert.ok((await finder.boundingBox()).y>50);
  await list.evaluate(el=>{
    const touch=(type,clientY)=>el.dispatchEvent(new TouchEvent(type,{touches:[
      new Touch({identifier:1,target:el,clientX:100,clientY})]}));
    touch('touchstart',510);
    touch('touchmove',470);
    el.dispatchEvent(new TouchEvent('touchend'));
  });
  assert.ok(Math.abs((await finder.boundingBox()).y)<=1);
  for(const [width,height] of [[320,568],[390,844],[430,932]]){
    await p.setViewportSize({width,height});
    await p.locator('#quickSearch').blur();
    await p.evaluate(()=>window.scrollTo(0,0));
    await p.tap('#quickSearch');
    assert.ok(Math.abs((await finder.boundingBox()).y)<=1);
    const box=await list.boundingBox(),dock=await p.locator('#workspaceDock').boundingBox();
    assert.ok(box.height>=height-300 && box.y+box.height<=dock.y && dock.y-box.y-box.height<32);
    assert.ok(await list.evaluate(el=>el.scrollHeight>el.clientHeight&&el.scrollWidth<=el.clientWidth));
    const first=list.locator('.item').first();
    const badge=await first.locator('.picker-state').boundingBox();
    const delta=await first.locator('.stock-delta').boundingBox();
    assert.ok(delta.x+delta.width<=badge.x && badge.y<delta.y+delta.height);
  }
});

test('mobile drug rows fit two lines, recover legacy details and show full text in the editor',async()=>{
  const p=await phone(320);
  const name='Thuốc mẫu tên rất dài để kiểm tra trên màn hình nhỏ';
  const ingredient='Hoạt chất A và hoạt chất B';
  const manufacturer='Công ty sản xuất thuốc mẫu';
  const items=[
    {...item,name,strength:'10 mg',lot:'0',expiry:'12/2028',raw:{'Hoạt chất':ingredient,'Hãng SX':manufacturer}},
    {...item,id:'002',code:'002',name:'Mẫu B',lot:'',strength:'Mẫu B',raw:{'Mã hoạt chất':'HC-02'}},
    {...item,id:'003',code:'003',catalog:{name:'Mẫu C 200mg',strength:'200 mg',ingredient:'Chất C',manufacturer:'Hãng C'}}
  ];
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'picker.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  await p.tap('[data-tab=count]');
  const rows=p.locator('#results .item'),first=rows.first();
  assert.equal(await first.locator('.picker-title').textContent(),name+' · viên');
  assert.equal(await first.locator('.picker-meta').textContent(),'001 · 10 mg · '+manufacturer+' · Lô 0 · HSD 12/2028');
  assert.equal(await rows.nth(1).locator('.picker-code').textContent(),'002');
  assert.equal(await rows.last().locator('.picker-title').textContent(),'Mẫu C 200mg · viên');
  assert.equal(await rows.last().locator('.picker-meta').textContent(),'003 · Hãng C · Lô 01');
  for(const width of [320,360,390,430]){
    await p.setViewportSize({width,height:800});
    assert.ok(await first.evaluate(row=>{
      const [title,meta,badge]=row.children;
      return row.scrollWidth<=row.clientWidth &&
        title.getBoundingClientRect().right<=badge.getBoundingClientRect().left &&
        meta.getBoundingClientRect().top>=badge.getBoundingClientRect().bottom &&
        [title,meta].every(el=>getComputedStyle(el).whiteSpace==='nowrap'&&el.scrollHeight<=el.clientHeight+1) &&
        [title.firstElementChild,meta.firstElementChild].every(el=>getComputedStyle(el).textOverflow==='ellipsis');
    }),'List row must stay compact at width '+width);
  }
  for(const query of ['hoat chat A','cong ty','10mg','2028','vien','thuoc mau 10mg']){
    await p.fill('#quickSearch',query);
    assert.equal(await rows.count(),0,query);
  }
  await p.fill('#quickSearch','  th Uocma u  ten  ');
  assert.equal(await rows.count(),1);
  await first.tap();
  assert.equal(await p.textContent('#drugManufacturer'),ingredient+' · '+manufacturer);
  assert.match(await p.textContent('#drugMeta'),/Lô 0 · HSD 12\/2028/);
  await p.close();
});

const savedComparison=/Hôm trước.*Thiếu -3.*Hôm nay.*Thừa \+2/s;
test('previous-day search and count editor show both days without changing today’s stock or counts',async t=>{
  const p=await phone(360);
  t.after(()=>p.close());
  const items=[{...item,stock:8},{...item,id:'002-b',code:'002',name:'Nước cất',stock:20},
    {...item,id:'003-c',code:'003',name:'Thiếu dữ liệu',stock:7},
    {...item,id:'004-d',code:'004',name:'Thuốc mới',stock:6}];
  const counts={[item.id]:{actual:10,values:[10]}};
  const saved=()=>p.evaluate(()=>{
    const {items,counts,countStock}=JSON.parse(localStorage.getItem('pharmacount-v1'));
    return {items,counts,countStock};
  });
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'today.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts}))});
  await p.tap('[data-tab=count]');
  await p.tap('#countStock');
  await p.locator('#countStock:checked:enabled').waitFor();
  const before=await saved();
  await p.evaluate(()=>{
    window.XLSX={read:()=>({SheetNames:['Tổng hợp'],Sheets:{'Tổng hợp':{}}}),utils:{sheet_to_json:()=>[
      ['STT','Mã dược','Tên thuốc, Vật tư, Hoá chất','Lệch'],[1,'','Nước cất',0],[2,'001','Thuốc mẫu',-3],
      [3,'003','Thiếu dữ liệu','']
    ]}};
  });
  await p.tap('[data-tab=review]');
  await p.setInputFiles('#previousFile',{name:'yesterday.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await p.tap('#previousImport');
  await p.fill('#previousSearch','thuoc mau');
  const results=await p.innerText('#previousResults');
  assert.match(results,/Thuốc mẫu/);
  assert.match(results,savedComparison);
  assert.doesNotMatch(results,/Nước cất/);
  assert.deepEqual(await saved(),before);

  await p.reload();
  await p.tap('[data-tab=count]');
  await p.fill('#quickSearch','thuoc moi');
  await checkCompactResults(p,/Thiếu -6/);
  await p.fill('#quickSearch','thieu du lieu');
  await checkCompactResults(p,/Thiếu -7/);
  await p.fill('#quickSearch','nuoc cat');
  await checkCompactResults(p,/Thiếu -20/,'Hôm trước 0');
  await p.tap('#results .item');
  assert.match(await p.innerText('#editor .previous-line'),/Hôm trước.*Khớp 0.*Hôm nay.*Tạm tính.*Thiếu -20/s);
  assert.match(await p.innerText('#editor .previous-line'),/Ghép theo tên/);
  await p.tap('#closeCount');
  await p.fill('#quickSearch','thuoc mau');
  const row=p.locator('#results .item');
  assert.equal(await row.count(),1);
  for(const width of [320,390]){
    await p.setViewportSize({width,height:800});
    await checkCompactResults(p,/Thừa \+2/,'Hôm trước -3');
    assert.ok(await row.evaluate(el=>{
      const line=el.querySelector('.stock-line');
      const today=line.querySelector('.stock-delta'),prior=line.querySelector('.stock-previous');
      const a=today.getBoundingClientRect(),b=prior.getBoundingClientRect();
      const badge=el.querySelector('.picker-state').getBoundingClientRect();
      const rgb=getComputedStyle(prior).color.match(/\d+/g).map(Number).slice(0,3);
      return Math.max(...rgb)-Math.min(...rgb)<=32&&
        Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<=2&&a.right<=b.left&&b.right<=badge.left+1&&
        [el.closest('#results'),line,today,prior].every(node=>node.scrollWidth<=node.clientWidth+1);
    }),'Today and yesterday must fit side by side at '+width+'px');
  }
  assert.equal((await row.innerText()).match(/Thừa \+2/g)?.length,1);
  await row.tap();
  assert.match(await p.innerText('#editor .previous-line'),savedComparison);
  assert.match(await p.innerText('#editor .previous-line'),/Thay đổi \+5/);
  assert.equal((await p.innerText('#editor')).match(/Thừa \+2/g)?.length,1);
  assert.equal(await p.inputValue('#qty-0'),'10');
  await p.fill('#qty-0','7');
  assert.match(await p.innerText('#editor .previous-line'),/Hôm trước.*Thiếu -3.*Hôm nay.*Thiếu -1/s);
  assert.match(await p.innerText('#editor .previous-line'),/Thay đổi dự tính \+2/);
  await p.tap('#closeCount');
  await p.tap('[data-tab=review]');
  await p.tap('#previousClear');
  await p.locator('#previousSearch').waitFor({state:'hidden'});
  await p.reload();
  await p.tap('[data-tab=count]');
  assert.equal(await p.locator('#results .previous-line,#results .stock-previous').count(),0);
  assert.deepEqual(await saved(),before);
});

test('with live stock off the list and editor show saved discrepancies only, even while typing',async t=>{
  const p=await phone(320);
  t.after(()=>p.close());
  const today={items:[{...item,stock:83}],counts:{[item.id]:{actual:85,values:[85]}},
    previousReport:{name:'prior.xlsx',sheet:'Kho',rows:[
      {code:item.code,name:item.name,strength:'',unit:item.unit,lot:item.lot,delta:-3}
    ]}};
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'saved.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(today))});
  await p.tap('[data-tab=count]');
  assert.ok(!await p.isChecked('#countStock'));
  await checkCompactResults(p,/Thừa \+2/,'Hôm trước -3');
  assert.doesNotMatch(await p.innerText('#results'),/\b83\b/);
  await p.tap('#results .item');
  assert.match(await p.innerText('#editor .previous-line'),savedComparison);
  assert.doesNotMatch(await p.innerText('#editor'),/\b83\b/);
  await p.fill('#qty-0','82');
  assert.match(await p.innerText('#editor .previous-line'),savedComparison);
  assert.doesNotMatch(await p.innerText('#editor'),/dự tính|Thiếu -1|\b83\b/);
  assert.ok(await p.locator('#editor').evaluate(el=>el.scrollWidth<=el.clientWidth));
});

async function importPrevious(p){
  await p.evaluate(()=>{
    window.XLSX={read:()=>({SheetNames:['Kho'],Sheets:{Kho:{}}}),utils:{sheet_to_json:()=>[
      ['Mã dược','Tên thuốc','Lệch'],['001','Mẫu tham chiếu',11],['099','Thuốc ngoài danh mục',0]
    ]}};
  });
  await p.tap('[data-tab=review]');
  await p.setInputFiles('#previousFile',{name:'reference.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await p.tap('#previousImport');
  await p.locator('#previousResults').filter({hasText:'Thừa +11'}).waitFor();
}

test('one owner upload updates member and guest phones in that run without replacing a draft',async t=>{
  const [{id}]=await as(owner,"select id from inventory_sessions where name='Kho B'");
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const a=await phone(390),b=await phone(375),guest=await join(360,token,'Minh');
  t.after(()=>Promise.all([a.close(),b.close(),guest.close()]));
  await Promise.all([emailLogin(a,owner),emailLogin(b,member)]);
  await Promise.all([chooseRun(a,'Kho B'),chooseRun(b,'Kho B')]);
  await b.tap('[data-tab=review]');
  assert.ok(await b.isHidden('#previousUpload'));
  await b.tap('[data-tab=count]');
  await guest.fill('#qty-0','7');
  assert.ok(await guest.isHidden('[data-tab=review]'));
  assert.ok(await guest.isHidden('#editor .previous-line'));

  await importPrevious(a);
  await b.tap('#refreshCount');
  const memberLine=b.locator('#editor .previous-line');
  async function checkMemberReference(){
    await b.locator('#count.active #results .item').waitFor();
    await checkCompactResults(b,null,'Hôm trước +11');
    await b.tap('#results .item');
    await memberLine.filter({hasText:'Thừa +11'}).waitFor();
    await b.tap('#closeCount');
  }
  const guestLine=guest.locator('#editor .previous-line');
  await checkMemberReference();
  await guestLine.filter({hasText:'Thừa +11'}).waitFor(); // Guest polling, editor still open.
  assert.equal(await guest.inputValue('#qty-0'),'7');
  for(const p of [a,b]){
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')).previousReport),undefined);
  }
  await b.reload();
  await checkMemberReference();
  await b.fill('#quickSearch','mau tham chieu');
  assert.match(await b.innerText('#results'),/Thuốc Kho B/);
  await b.tap('[data-tab=review]');
  assert.ok(await b.isHidden('#previousUpload'));
  assert.ok(await b.isHidden('#previousClear'));
  await b.fill('#previousSearch','ngoai danh muc');
  assert.match(await b.innerText('#previousResults'),/Thuốc ngoài danh mục/);
  assert.doesNotMatch(await b.innerText('#previousResults'),/Mẫu tham chiếu/);

  await b.tap('#accountButton');
  await chooseRun(b,'Kho A');
  await b.tap('#results .item');
  assert.equal(await memberLine.count(),0);
  await b.tap('#closeCount');
  await b.tap('[data-tab=review]');
  assert.ok(await b.isHidden('#previousLookup'));
  await b.tap('#accountButton');
  await chooseRun(b,'Kho B');
  await checkMemberReference();

  await a.tap('#previousClear');
  await a.locator('#previousLookup').waitFor({state:'hidden'});
  await b.tap('#refreshCount');
  await b.tap('#results .item');
  await memberLine.waitFor({state:'hidden'});
  await guestLine.waitFor({state:'hidden'});
  assert.equal(await guest.inputValue('#qty-0'),'7');
  assert.equal((await as(owner,'select * from pc_count_history($1,null)',[id])).length,0);
  assert.equal((await as(owner,'select previous_report from inventory_sessions where id=$1',[id]))[0].previous_report,null);
});

test('a local reference is included when creating a shared run from the guest-link button',async t=>{
  const p=await phone(390);
  t.after(()=>p.close());
  await emailLogin(p,owner);
  await p.tap('#runManager .run-heading button');
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'local.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:[{...item,stock:83}],counts:{}}))});
  await importPrevious(p);
  await p.tap('[data-tab=export]');
  const [request]=await Promise.all([
    p.waitForRequest(origin+'/rest/v1/rpc/pc_create_session_with_previous*'),p.tap('#copyGuestLink')
  ]);
  const {p_items,p_report}=request.postDataJSON();
  assert.equal(p_items.length,1);
  assert.equal(p_report.rows.length,2);
  await p.locator('#guestJoinLink').waitFor();
  const token=new URL(await p.inputValue('#guestJoinLink')).searchParams.get('guest');
  const guest=await join(360,token,'Mai');
  t.after(()=>guest.close());
  assert.match(await guest.innerText('#editor .previous-line'),/Thừa \+11/);
  await save(guest,81);
  const comparison=/Hôm trước.*Thừa \+11.*Hôm nay.*Thiếu -2/s;
  await checkCompactResults(guest,/Thiếu -2/,'Hôm trước +11');
  assert.doesNotMatch(await guest.innerText('#results'),/\b83\b/);
  await guest.tap('#results .item');
  await guest.fill('#qty-0','84');
  assert.match(await guest.innerText('#editor .previous-line'),comparison);
  assert.doesNotMatch(await guest.innerText('#editor'),/dự tính|Thừa \+1\b|\b83\b/);
});

test('NXT reopens the exact lot, handles multiple shelves, and preserves review filters',async()=>{
  const p=await phone(360);
  const items=[item,{...item,id:'001-b',shelf:'B'}, {...item,id:'001-c',lot:'02',shelf:'C'},
    {...item,id:'002-a',code:'002',name:'Mẫu khác'}, {...item,id:'002-b',code:'002',name:'Mẫu khác',lot:'03'}];
  const counts=Object.fromEntries(items.map(x=>[x.id,{actual:10,values:[10]}]));
  const rows=[['001','01',22],['001','02',9],['002','',21],['003','01',12]].map(
    ([code,lot,amount])=>({code,lot,unit:'vien',amount}));
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'synthetic.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts,nxtReport:{name:'NXT',rows}}))});
  await p.tap('[data-tab=review]');
  const result=p.locator('#nxtResults tr');
  assert.equal(await result.count(),4);
  assert.equal(await result.filter({hasText:'003'}).locator('button').count(),0);
  assert.equal(await p.locator('#nxtFile').isVisible(),false);
  await p.tap('#stockUpload summary');
  assert.equal(await p.locator('#nxtFile').isVisible(),true);
  await p.tap('#stockUpload summary');
  await p.tap('[data-tab=dashboard]');
  await p.tap('#metricDiff');
  assert.equal(await p.inputValue('#nxtFilter'),'diff');
  assert.equal(await result.count(),3);
  const extra=p.locator('#nxtQuick [data-result="Thừa"]');
  await extra.tap();
  assert.equal(await p.inputValue('#nxtFilter'),'Thừa');
  assert.equal(await extra.getAttribute('aria-pressed'),'true');
  assert.equal(await result.count(),1);
  await extra.tap();
  assert.equal(await p.inputValue('#nxtFilter'),'all');
  assert.equal(await result.count(),4);
  await result.filter({hasText:'002'}).locator('button').press('Enter');
  const choices=p.locator('#nxtChoices button');
  assert.equal(await choices.count(),2);
  assert.match(await choices.last().innerText(),/Lô 03/);
  await p.keyboard.press('Escape');
  await p.fill('#nxtSearch','001');
  assert.equal(await result.count(),2);
  await p.fill('#nxtSearch','thu ocma u');
  assert.equal(await result.count(),2);
  await p.selectOption('#nxtFilter','Thừa');
  await result.locator('td').nth(3).tap();
  assert.match(await p.innerText('#drugMeta'),/Lô 02.*Khu C/);
  await p.fill('#qty-0','9');
  await confirmAndReturn(p,'review');
  assert.equal(await p.inputValue('#nxtSearch'),'thu ocma u');
  assert.equal(await p.inputValue('#nxtFilter'),'Thừa');
  assert.match(await p.innerText('#nxtResults'),/Không có dòng/);
  await p.selectOption('#nxtFilter','Thiếu');
  await result.locator('button').tap();
  assert.equal(await choices.count(),2);
  await choices.last().tap();
  assert.match(await p.innerText('#drugMeta'),/Lô 01.*Khu B/);
  await p.fill('#qty-0','12');
  await confirmAndReturn(p,'review');
  const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')).counts);
  assert.deepEqual(items.map(x=>saved[x.id].actual),[10,12,9,10,10]);
  await p.tap('[data-tab=dashboard]');
  await p.tap('[data-nxt-mode=unresolved]');
  await p.locator('#dashboardNxtList button').filter({hasText:'003'}).tap();
  assert.equal(await p.inputValue('#nxtSearch'),'');
  assert.match(await p.locator('#nxtResults tr:focus').innerText(),/003/);
  await p.tap('[data-tab=dashboard]');
  await p.tap('[data-nxt-mode=difference]');
  await p.locator('#dashboardNxtList button').filter({hasText:'002'}).tap();
  assert.equal(await choices.count(),2);
  await choices.last().tap();
  assert.match(await p.innerText('#drugMeta'),/Mã 002.*Lô 03/);
  await p.fill('#qty-0','8');
  await confirmAndReturn(p,'dashboard');
  await p.locator('#dashboardNxtList button').filter({hasText:'002'}).tap();
  await choices.last().tap();
  assert.equal(await p.inputValue('#qty-0'),'8');
  await p.fill('#qty-0','7');
  await p.tap('#closeCount');
  await p.locator('#count.active').waitFor();
  await p.tap('[data-i="4"]');
  assert.equal(await p.inputValue('#qty-0'),'7','Closing with a draft must retain its original item');
  await p.close();
});

test('existing counts get shared details on a fresh phone without changing saved quantities',async()=>{
  const p=await phone(390);
  const previous={...item,code:'DUPHAT201',name:'Duphaston, 10mg, Hà Lan',expiry:'12/2030'};
  const counts={[previous.id]:{actual:2,values:[2]}};
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'old.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:[previous],counts}))});
  await p.tap('[data-tab=dashboard]');
  await p.fill('#dashboardSearchText','D u pha ston');
  await p.press('#dashboardSearchText','Enter');
  await p.locator('#count.active').waitFor();
  const row=p.locator('#results .item');
  assert.equal(await row.locator('.picker-title').textContent(),'Duphaston · Viên');
  assert.equal(await row.locator('.picker-meta').textContent(),'DUPHAT201 · 10mg · Abbott Biologicals B.V · Lô 01 · HSD 12/2030');
  await p.fill('#quickSearch','DUPHAT201');
  assert.equal(await row.count(),1);
  for(const query of ['10mg','Dydrogesteron','Abbott','Hà Lan']){
    await p.fill('#quickSearch',query);
    assert.equal(await row.count(),0,query);
  }
  await p.fill('#quickSearch','Duphaston');
  await row.tap();
  assert.match(await p.textContent('#packSummary'),/Hộp 1 vỉ x 20 viên/);
  assert.equal(await p.inputValue('#qty-0'),'2');
  assert.equal(await p.locator('#quantityInputs [data-n]').count(),1);
  assert.equal(await p.textContent('#actual'),'2 viên');
  await p.close();
});

test('live stock uses NXT across devices and replaces the counter’s prior amount once',async()=>{
  const [{id}]=await as(member,"select id from inventory_sessions where name='Kho A'");
  const [{token}]=await as(member,'select pc_share_inventory($1,true) token',[id]);
  const a=await phone(375);
  await emailLogin(a);
  await chooseRun(a,'Kho A');
  await a.evaluate(id=>localStorage.setItem('pharmacount-nxt:cloud:'+id, JSON.stringify({
    name:'local-only.xlsx',rows:[{code:'001',lot:'01',unit:'vien',amount:35},{code:'missing',lot:'',amount:17}]
  })),id);
  await a.tap('#results [data-i="0"]');
  assert.equal(await a.innerText('#comparison'),'');
  await a.tap('#closeCount');
  await a.tap('#countStock');
  await a.locator('#countStock:checked').waitFor();
  assert.deepEqual((await as(member,'select count_stock from inventory_sessions where id=$1',[id]))[0].count_stock,
    [{ids:[item.id],amount:35}]);
  await a.tap('#results [data-i="0"]');
  await save(a,20);
  const b=await join(320,token,'Sơn');
  assert.ok(await b.isHidden('#countStock'));
  assert.match(await b.innerText('#comparison'),/Thiếu -15/);
  await b.fill('#qty-0','15');
  assert.match(await b.innerText('#comparison'),/Khớp \(0\)/);
  await confirmAndReturn(b);
  await b.tap('#results [data-i="0"]');
  await b.fill('#qty-0','17');
  assert.match(await b.innerText('#comparison'),/Thừa \+2/);
  assert.match(await b.innerText('#comparison'),/dự tính\s+37/);
  assert.ok(await b.locator('#editor').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await a.tap('#countStock');
  await a.locator('#countStock:not(:checked)').waitFor();
  await b.waitForFunction(()=>document.getElementById('comparison').innerText==='');
  assert.equal(await b.inputValue('#qty-0'),'17');
  await a.close();await b.close();
});

test('local comparison distinguishes missing, zero, uncounted, and incomplete multi-shelf totals',async()=>{
  const p=await phone(360);
  const items=[{...item,stock:0},{...item,id:'b',code:'002'},{...item,id:'c',code:'002',shelf:'B'},
    {...item,id:'d',code:'003'}];
  const nxtReport={name:'local.xlsx',rows:[{code:'002',lot:'',amount:30,unit:'vien'}]};
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'counts.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{},nxtReport}))});
  await p.tap('[data-tab=count]');
  await p.tap('#countStock');
  await p.locator('#countStock:checked').waitFor();
  await p.reload();
  await p.tap('[data-tab=count]');
  assert.ok(await p.isChecked('#countStock'));
  await p.tap('#results [data-i="0"]');
  assert.match(await p.innerText('#comparison'),/Chưa kiểm/);
  await p.fill('#qty-0','0');
  assert.match(await p.innerText('#comparison'),/Khớp/);
  await p.fill('#qty-0','-');
  assert.match(await p.innerText('#comparison'),/Số chưa hợp lệ/);
  await p.tap('#closeCount');
  await p.tap('#results [data-i="1"]');
  await p.fill('#qty-0','20');
  assert.match(await p.innerText('#comparison'),/Tạm tính.*Thiếu -10/s);
  await confirmAndReturn(p);
  await p.tap('#results [data-i="2"]');
  await p.fill('#qty-0','8');
  assert.match(await p.innerText('#comparison'),/Thiếu -2/);
  await p.tap('#closeCount');
  await p.tap('#results [data-i="3"]');
  assert.match(await p.innerText('#comparison'),/Chưa có tồn máy/);
  await p.close();
});

test('one group filter beside status works across shelves on a small phone',async()=>{
  const p=await phone(320);
  const items=['MICHRT203','MICHRT203','HUTHAT213','unknown'].map((code,i)=>({
    ...item,id:'row'+i,code,name:'Dòng '+i,sourceSheet:'Kho thuốc',shelf:i?'B':'A',stock:10
  }));
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'groups.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items,counts:{}}))});
  const group='Kháng sinh 1.3';
  await p.tap('.area-orb[data-group="'+group+'"]');
  await p.tap('#results [data-i="0"]');
  await p.locator('#editor[open]').waitFor();
  assert.match(await p.innerText('#drugMeta'),/Khu Kho thuốc.*Kệ A.*Kháng sinh/);
  await p.tap('#closeCount');
  assert.equal(await p.inputValue('#groupFilter'),group);
  assert.equal(await p.locator('#results .item').count(),2);
  assert.equal(await p.locator('#countFinder select').count(),2);
  assert.equal(await p.locator('#shelfFilter').count(),0);
  const [search,groups,status]=await Promise.all(['#quickSearch','#groupFilter','#statusFilter'].map(s=>p.locator(s).boundingBox()));
  assert.ok(search.y+search.height<=groups.y && groups.y===status.y && groups.x+groups.width<=status.x);
  assert.equal(await p.locator('#groupFilter option:checked').textContent(),'Kháng sinh 1.3');
  await p.selectOption('#statusFilter','done');
  assert.equal(await p.locator('#results .item').count(),0);
  await p.selectOption('#statusFilter','pending');
  await p.selectOption('#groupFilter','Khác');
  assert.equal(await p.locator('#results .item').getAttribute('data-i'),'3');
  assert.ok(await p.locator('#countFinder').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.equal((await p.locator('#countStock').boundingBox()).height,24);
  await p.close();
});

test('mobile catalog changes survive reload and group deletion preserves the counted medicine',async t=>{
  const p=await phone(390);
  t.after(()=>p.close());
  const counted={...item,code:'TEST-OLD',name:'Thuốc đã kiểm',inventoryGroup:'Nhóm 2 · Tiêu hóa'};
  const counts={[counted.id]:{actual:8,values:[8],note:'Kệ đầu',by:'An',checkedAt:'2026-01-01T12:00:00Z'}};
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'catalog.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:[counted],counts}))});
  await p.tap('#manageCatalog');
  const manager=p.locator('#catalogManager[open]');
  const row=text=>manager.locator('.cm-row').filter({hasText:text});
  const action=(text,label)=>row(text).locator('button').filter({hasText:label}).tap();
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')));
  const waitGroup=(name,size)=>p.waitForFunction(({name,size})=>{
    const run=JSON.parse(localStorage.getItem('pharmacount-v1'));
    return run.items.filter(x=>pharmaGroups.forItem(x)===name).length===size;
  },{name,size});
  const group='Kệ riêng',renamed='Kệ trực đêm',added='Thuốc bổ sung';
  await manager.waitFor();
  await p.tap('#catGroups');
  await p.tap('#catAddGroup');
  await p.fill('#catGroupName',group);
  await p.tap('#catSave');
  await row(group).waitFor();
  await p.tap('#catMedicines');
  await p.tap('#catAddDrug');
  await p.fill('#catCode','TEST-NEW');
  await p.fill('#catName',added);
  await p.fill('#catUnit','viên');
  await p.selectOption('#catGroup',group);
  await p.tap('#catSave');
  await waitGroup(group,1);
  const created=(await saved()).items.find(x=>x.code==='TEST-NEW');
  assert.ok(created?.id && created.id!==counted.id);
  assert.equal(created.name,added);
  await p.fill('#catSearch',counted.name);
  await action(counted.name,'Đổi nhóm');
  await p.selectOption('#catGroup',group);
  await p.tap('#catSave');
  await waitGroup(group,2);
  await p.tap('#catGroups');
  await action(group,'Đổi tên');
  await p.fill('#catGroupName',renamed);
  await p.tap('#catSave');
  await waitGroup(renamed,2);
  await p.tap('#catClose');
  await p.reload();
  await p.tap('[data-tab=count]');
  await p.selectOption('#groupFilter',renamed);
  assert.equal(await p.locator('#results .item').count(),2);
  await p.selectOption('#statusFilter','done');
  assert.equal(await p.locator('#results .item').count(),1);
  assert.match(await p.innerText('#results'),/Thuốc đã kiểm/);
  assert.deepEqual((await saved()).counts,counts);

  await p.tap('[data-tab=dashboard]');
  await p.tap('#manageCatalog');
  await p.tap('#catGroups');
  let confirmations=0;
  p.on('dialog',d=>{if(d.type()==='confirm')confirmations++});
  await action(renamed,'Xóa');
  await waitGroup('Khác',2);
  assert.equal(confirmations,1);
  assert.deepEqual((await saved()).items.map(x=>x.id).sort(),[counted.id,created.id].sort());
  await p.tap('#catMedicines');
  await p.fill('#catSearch',added);
  await action(added,'Xóa');
  await waitGroup('Khác',1);
  assert.equal(confirmations,2);
  await p.reload();
  const final=await saved();
  assert.deepEqual(final.items.map(x=>x.id),[counted.id]);
  assert.deepEqual(final.counts,counts);
  await p.tap('[data-tab=count]');
  await p.selectOption('#groupFilter','Khác');
  assert.match(await p.innerText('#results'),/Thuốc đã kiểm/);
  assert.equal(await p.locator('#groupFilter option').filter({hasText:renamed}).count(),0);
});

test('desktop sidebar opens catalog management on the active local inventory',async t=>{
  const p=await phone(1440,'',false);
  t.after(()=>p.close());
  await p.click('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'desktop.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:[item],counts:{}}))});
  await p.locator('#dashboard.active').waitFor();
  await p.click('#sidebarManageCatalog');
  await p.locator('#catalogManager[open] .cm-row').filter({hasText:item.name}).first().waitFor();
  await p.click('#catClose');
  await p.locator('#catalogManager').waitFor({state:'hidden'});
});

const groupRow=(p,name)=>p.locator('#catalogManager[open] .cm-row').filter({hasText:name});
const synced=p=>p.locator('#catSyncStatus').filter({hasText:'Đã đồng bộ'}).waitFor();
async function openAccountGroups(p,identity){
  const prompts=[];
  const onDialog=d=>prompts.push(d.message());
  p.on('dialog',onDialog);
  try{
    await emailLogin(p,identity);
    await p.locator('#runManager[open] #runEmail').filter({hasText:identity.email}).waitFor();
    if(await p.isVisible('#runManageCatalog'))await p.tap('#runManageCatalog');
    else{
      await p.tap('#runManager .run-heading button');
      await p.tap('#manageCatalog');
    }
    await synced(p);
    await p.tap('#catGroups');
    await groupRow(p,'Khác').waitFor();
    assert.deepEqual(prompts,[],'Logging in with an empty device should not ask to replace a plan');
  }finally{p.off('dialog',onDialog)}
}
async function addSyncedGroup(p,name,path,method='POST'){
  await p.tap('#catAddGroup');
  await p.fill('#catGroupName',name);
  const [response]=await Promise.all([
    p.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()===method),
    p.tap('#catSave')
  ]);
  assert.ok(response.ok());
  await groupRow(p,name).waitFor();
  await synced(p);
}

test('account group plans load on a second phone and cannot leak through a shared device on logout',async t=>{
  const first=await phone(390),second=await phone(360);
  t.after(()=>Promise.all([first.close(),second.close()]));
  const name='Nhóm trực liên máy';
  await openAccountGroups(first,member);
  await addSyncedGroup(first,name,'/rest/v1/rpc/pc_save_group_plan');
  const read=async account=>(await as(account,'select pc_read_group_plan() result'))[0].result;
  const original=await read(member);
  assert.ok(original.revision>0);
  assert.ok(original.plan.custom.includes(name));
  await openAccountGroups(second,member);
  await groupRow(second,name).waitFor();
  await second.tap('#catClose');
  await second.tap('#accountButton');
  // SIGNED_OUT closes the picker before disconnect() finishes. Wait for
  // completion before observing dialogs from the next account's login.
  await Promise.all([
    second.waitForEvent('dialog',d=>d.type()==='alert' && d.message()==='Đã về chế độ cục bộ.'),
    second.tap('#runSignOut')
  ]);
  await second.waitForFunction(()=>!document.getElementById('disconnect').disabled);
  await second.locator('#runManager').waitFor({state:'hidden'});
  await second.locator('#accountButton').filter({hasText:'Đăng nhập'}).waitFor();
  await openAccountGroups(second,owner);
  assert.equal(await groupRow(second,name).count(),0);
  assert.equal((await read(owner)).plan,null);
  assert.deepEqual(await read(member),original);
});

test('account group plans use Auth metadata across phones when the plan RPCs are unavailable',async t=>{
  const first=await phone(390),second=await phone(375);
  t.after(()=>Promise.all([first.close(),second.close()]));
  const name='Nhóm dự phòng';
  await openAccountGroups(first,legacy);
  await addSyncedGroup(first,name,'/auth/v1/user','PUT');
  assert.equal(metadata.get(legacy.sub).language,'vi');
  await openAccountGroups(second,legacy);
  await groupRow(second,name).waitFor();
  assert.equal((await as(legacy,'select pc_read_group_plan() result'))[0].result.plan,null);
});

test('a device-only group and drug assignment transfer to another phone only after explicit account save',async t=>{
  const first=await phone(390),second=await phone(360);
  t.after(()=>Promise.all([first.close(),second.close()]));
  const name='Tủ trực riêng',code='DUPHAT215';
  const read=async()=>(await as(owner,'select pc_read_group_plan() result'))[0].result;
  const openDrug=async p=>{
    await p.tap('#catMedicines');
    await p.selectOption('#catScope','all');
    await p.fill('#catSearch',code);
    return groupRow(p,code);
  };
  await first.tap('#manageCatalog');
  await first.tap('#catGroups');
  await first.tap('#catAddGroup');
  await first.fill('#catGroupName',name);
  await first.tap('#catSave');
  await groupRow(first,name).waitFor();
  const row=await openDrug(first);
  await row.locator('button').filter({hasText:'Đổi nhóm'}).tap();
  await first.selectOption('#catGroup',name);
  await first.tap('#catSave');
  await row.locator('.cm-chip').filter({hasText:name}).waitFor();
  await first.tap('#catClose');
  await emailLogin(first,owner);
  await first.locator('#runSaveGroups').waitFor();
  assert.equal((await read()).plan,null);
  const [confirmation,response]=await Promise.all([
    first.waitForEvent('dialog'),
    first.waitForResponse(origin+'/rest/v1/rpc/pc_save_group_plan*'),
    first.tap('#runSaveGroups')
  ]);
  assert.equal(confirmation.type(),'confirm');
  assert.ok(confirmation.message().includes(owner.email));
  assert.ok(response.ok());
  await first.locator('#runSaveGroups').waitFor({state:'hidden'});
  assert.deepEqual((await read()).plan.assignments,[[code,name]]);
  await openAccountGroups(second,owner);
  await groupRow(second,name).waitFor();
  const remote=await openDrug(second);
  await remote.locator('.cm-chip').filter({hasText:name}).waitFor();
  await second.selectOption('#catScope','edited');
  assert.equal(await remote.count(),1);
});

// Mock just the XLSX boundary here. Physical rows, auth contexts, count RPCs
// and the read-after-write checks use the same paths as a real team run.
async function setupOutside(p,button='#roundOpenOutside') {
  await p.evaluate(()=>{
    window.XLSX={
      read:(_bytes,options)=>{if(String(options.sheets)!=='Sheet2')throw Error('Unexpected roster sheet');return {Sheets:{Sheet2:{}}}},
      utils:{sheet_to_json:()=>[['STT','Họ và tên','Tham gia kiểm'],[1,'Người A',' x '],[2,'Bỏ qua',''],[3,'Người B','X']]}
    };
  });
  await p.click(button);
  await p.setInputFiles('#roundRoster:enabled',{name:'nhan-su.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await p.locator('#roundSpecialA').waitFor();
  await p.locator('#roundWorkers input:checked').first().waitFor({state:'attached'});
  assert.equal(await p.inputValue('#roundMethod'),'sequential');
  assert.ok(await p.isDisabled('#roundConfirm'));
  assert.equal(await p.locator('#roundWorkers input:checked').count(),2);
  if((await p.innerText('#accountButton')).includes('Chọn đợt'))
    assert.equal(await p.isChecked('#roundWorkers input[value="Bỏ qua"]'),false);
  else assert.doesNotMatch(await p.innerText('#roundWorkers'),/Bỏ qua/);
  assert.equal(await p.locator('#roundGroups input:checked').count(),2);
  await p.locator('#roundGroups input[value="Khác"]').uncheck();
  assert.equal(await p.locator('#roundGroups input:checked').count(),1);
  assert.ok(await p.isHidden('#roundSeparate'));
  await p.locator('#roundConfirm:enabled').waitFor();
  await p.locator('#roundWorkers input').last().uncheck();
  await p.click('#roundConfirm');
  await p.locator('#roundDialog').waitFor({state:'hidden'});
}
const exampleRounds=()=>[{...item,stock:10,code:'TEST-A',id:'base-A',inventoryGroup:'Kháng sinh 1.1'},
  {...item,stock:4,code:'TEST-B',id:'base-B',name:'Thuốc riêng',inventoryGroup:'Khác'}];
async function loadLocalRounds(p){
  await p.tap('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'check.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:exampleRounds(),counts:{}}))});
}
async function chooseRound(p,phase){
  const dialog=p.locator('#roundChoice');
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.match(await dialog.locator('#chooseInside').innerText(),/Chẵn/);
  assert.match(await dialog.locator('#chooseOutside').innerText(),/Lẻ/);
  await p.tap('#choose'+phase);
  await dialog.waitFor({state:'hidden'});
  await p.locator('#count.active #round'+phase+'[aria-pressed="true"]').waitFor();
}
test('the roster fills two dedicated positions, replaces an unchecked worker and allows manual changes',async t=>{
  const p=await phone(390);t.after(()=>p.close());
  await loadLocalRounds(p);
  await p.evaluate(()=>{
    window.XLSX={read:()=>({Sheets:{Sheet2:{}}}),utils:{sheet_to_json:()=>[
      ['Họ và tên','Tham gia kiểm','Ưu tiên nhóm riêng'],['A','X',3],['B','X',2],['C','X',1],
      ['D','X',''],['E','',1]
    ]}};
  });
  await p.click('#roundOpenBoth');
  await p.setInputFiles('#roundRoster',{name:'priority.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await p.locator('#roundConfirm:enabled').waitFor();
  const pair=()=>Promise.all(['A','B'].map(k=>p.inputValue('#roundSpecial'+k)));
  assert.deepEqual(await pair(),['C','B']);
  await p.locator('#roundWorkers input[value="B"]').uncheck();
  assert.deepEqual(await pair(),['C','A']);
  assert.equal(await p.locator('#roundSpecialB option[value="E"]').count(),0);
  await p.selectOption('#roundSpecialB','D');
  assert.deepEqual(await pair(),['C','D']);
  await p.selectOption('#roundSpecialB','C');
  assert.ok(await p.isDisabled('#roundConfirm'));
});

async function newRosterDialog(p,identity) {
  await emailLogin(p,identity);
  await p.locator('#runManager[open] #runEmail').filter({hasText:identity.email}).waitFor();
  await p.tap('#runManager .run-heading button');
  await loadLocalRounds(p);
  await p.tap('#roundOpenBoth');
  await p.locator('#roundRoster:enabled').waitFor({state:'attached'});
}
async function saveRosterEdit(p,edit){
  const [write]=await Promise.all([
    p.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/user' &&
      r.request().method()==='PUT' && Object.hasOwn(r.request().postDataJSON().data,'pharmacount_roster_v1')),
    edit()
  ]);
  assert.ok(write.ok());
  await p.locator('#roundRosterStatus').filter({hasText:'Đã lưu'}).waitFor();
}
async function dashboardStaff(p) {
  const button=p.locator('#dashboard #manageRoster');
  assert.equal(await button.getAttribute('aria-label'),'Quản lý nhân sự');
  assert.equal(await button.innerText(),p.viewportSize().width>=800?'Nhân sự':'Quản lý nhân sự');
  await button.click();
  await p.locator('#roundDialog[open][data-mode="staff"]').waitFor();
  assert.equal(await p.innerText('#roundTitle'),'Quản lý nhân sự');
  await p.locator('#roundRoster:enabled').waitFor({state:'attached'});
  for(const id of ['roundConfirm','roundGroups','roundMethod','roundExport','roundPreview'])
    assert.ok(await p.isHidden('#'+id),id+' should not appear in staff management');
  assert.ok(await p.locator('#roundDialog .ru-body').evaluate(el=>el.scrollWidth<=el.clientWidth));
}
async function addWorker(p,name) {
  if(await p.isHidden('#roundRosterName'))await p.click('#roundRosterTools summary');
  await p.fill('#roundRosterName',name);
  await p.click('#roundAddWorker');
  await p.locator('#roundWorkers input[value="'+name+'"]').waitFor({state:'attached'});
}
test('desktop staff management can prepare a temporary roster before loading any inventory',async t=>{
  const p=await phone(1280,'',false);
  t.after(()=>p.close());
  assert.ok(await p.isHidden('#roundSetup'));
  await dashboardStaff(p);
  await addWorker(p,'Người tạm');
  await p.keyboard.press('Escape');
  await p.locator('#roundDialog').waitFor({state:'hidden'});
  await dashboardStaff(p);
  assert.ok(await p.isChecked('#roundWorkers input[value="Người tạm"]'));
  await p.click('#roundClose');
  assert.ok(await p.isHidden('#roundSetup'));
  assert.doesNotMatch(await p.evaluate(()=>localStorage.getItem('pharmacount-v1')||''),/Người tạm/);
});
test('dashboard staff edits before import supply both rounds on a second phone and never rewrite the opened run',async t=>{
  const a=await phone(320),b=await phone(390);
  t.after(()=>Promise.all([a.close(),b.close()]));
  const priorities=p=>Promise.all(['A','B','Backup'].map(k=>p.inputValue('#roundSpecial'+k)));
  await emailLogin(a,organizer);
  await a.locator('#runManager[open] #runEmail').filter({hasText:organizer.email}).waitFor();
  await a.tap('#runManager .run-heading button');
  assert.ok(await a.isHidden('#roundSetup'));
  await dashboardStaff(a);
  for(const name of ['NV 1','NV 2','NV 3','NV 4','NV 5'])await addWorker(a,name);
  if(await a.isHidden('#roundRosterRemoveName'))await a.tap('#roundRosterTools summary');
  await a.selectOption('#roundRosterRemoveName','NV 5');
  await a.tap('#roundRemoveWorker');
  await a.locator('#roundWorkers input[value="NV 4"]').uncheck();
  await a.selectOption('#roundSpecialA','NV 2');
  await a.selectOption('#roundSpecialB','NV 1');
  await a.selectOption('#roundSpecialBackup','NV 3');
  await a.selectOption('#roundSpecialA','NV 1');
  assert.deepEqual(await priorities(a),['NV 1','NV 2','NV 3']);
  await a.selectOption('#roundSpecialA','NV 2');
  assert.deepEqual(await priorities(a),['NV 2','NV 1','NV 3']);
  // Closing immediately must flush the last edit, even during the debounce window.
  await a.tap('#roundClose');
  await a.locator('#roundDialog').waitFor({state:'hidden'});
  assert.ok(await a.isHidden('#roundSetup'));
  assert.ok(metadata.get(organizer.sub)?.pharmacount_roster_v1);
  await newRosterDialog(b,organizer);
  assert.equal(await b.inputValue('#roundRoster'),'');
  assert.equal(await b.locator('#roundWorkers input').count(),4);
  assert.equal(await b.locator('#roundWorkers input:checked').count(),3);
  assert.equal(await b.isChecked('#roundWorkers input[value="NV 4"]'),false);
  assert.deepEqual(await priorities(b),['NV 2','NV 1','NV 3']);
  await b.tap('#roundConfirm');
  await b.locator('#roundDialog').waitFor({state:'hidden'});
  await b.tap('[data-tab=count]');
  await chooseRound(b,'Outside');
  await b.locator('#results .item').first().tap();
  await save(b,7);
  await b.tap('[data-tab=dashboard]');
  const snapshot=()=>b.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')));
  const original=await snapshot();
  assert.deepEqual(original.items.filter(row=>row.roundBase).map(row=>row.roundWorker),['NV 3','NV 2']);
  assert.equal(original.counts['pc-le:0'].actual,7);
  await dashboardStaff(b);
  await b.locator('#roundWorkers input[value="NV 2"]').uncheck();
  await b.tap('#roundClose');
  await b.locator('#roundDialog').waitFor({state:'hidden'});
  const after=await snapshot();
  assert.deepEqual(after.items,original.items);
  assert.deepEqual(after.counts,original.counts);
  await dashboardStaff(a);
  assert.equal(await a.isChecked('#roundWorkers input[value="NV 2"]'),false);
  assert.deepEqual(await priorities(a),['NV 1','NV 3','']);
});
test('staff, participation and priority are restored on a fresh phone and isolated on account change',async t=>{
  const a=await phone(390),b=await phone(320);
  t.after(()=>Promise.all([a.close(),b.close()]));
  const pair=p=>Promise.all(['A','B'].map(k=>p.inputValue('#roundSpecial'+k)));
  const checked=(p,name)=>p.isChecked('#roundWorkers input[value="'+name+'"]');
  const settings=structuredClone(metadata.get(legacy.sub));
  await newRosterDialog(a,legacy);
  await a.evaluate(()=>{
    window.XLSX={read:()=>({Sheets:{Sheet2:{}}}),utils:{sheet_to_json:()=>[
      ['Họ và tên','Tham gia kiểm','Ưu tiên nhóm riêng','Nội dung khác'],
      ['Người A','X',1,'private-column'],['Người B','x',2],['Người C','X',3],
      ['Người D','X',''],['Người E','','']
    ]}};
  });
  await saveRosterEdit(a,()=>a.setInputFiles('#roundRoster',{name:'roster.xlsx',
    mimeType:'application/octet-stream',buffer:Buffer.from('test')}));
  assert.deepEqual(await pair(a),['Người A','Người B']);
  assert.equal(await checked(a,'Người E'),false);
  assert.equal(await a.inputValue('#roundSpecialBackup'),'Người C');
  await saveRosterEdit(a,()=>a.locator('#roundWorkers input[value="Người B"]').uncheck());
  assert.deepEqual(await pair(a),['Người A','Người C']);
  await saveRosterEdit(a,()=>a.locator('#roundWorkers input[value="Người B"]').check());
  assert.deepEqual(await pair(a),['Người A','Người B']);
  await saveRosterEdit(a,()=>a.locator('#roundWorkers input[value="Người B"]').uncheck());
  await saveRosterEdit(a,()=>a.selectOption('#roundSpecialB','Người D'));
  if(await a.isHidden('#roundRosterName'))await a.tap('#roundRosterTools summary');
  await a.fill('#roundRosterName','Người F');
  await saveRosterEdit(a,()=>a.tap('#roundAddWorker'));
  await saveRosterEdit(a,()=>a.selectOption('#roundSpecialBackup','Người F'));
  const {pharmacount_roster_v1:packed,...rest}=metadata.get(legacy.sub);
  assert.ok(packed);
  assert.doesNotMatch(JSON.stringify(packed),/private-column/);
  assert.deepEqual(rest,settings);
  await a.tap('#roundConfirm');
  await a.locator('#roundDialog').waitFor({state:'hidden'});
  const snapshot=()=>a.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')));
  const initial=await snapshot();
  assert.doesNotMatch(JSON.stringify(initial),/Người [BE]|pharmacount_roster_v1/);

  await newRosterDialog(b,legacy);
  await b.locator('#roundWorkers input[value="Người F"]').waitFor({state:'attached'});
  assert.equal(await b.inputValue('#roundRoster'),'');
  assert.equal(await b.locator('#roundWorkers input').count(),6);
  assert.equal(await checked(b,'Người B'),false);
  assert.equal(await checked(b,'Người E'),false);
  assert.deepEqual(await pair(b),['Người A','Người D']);
  assert.equal(await b.inputValue('#roundSpecialBackup'),'Người F');
  assert.ok(await b.locator('#roundDialog .ru-body').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await saveRosterEdit(b,()=>b.locator('#roundWorkers input[value="Người E"]').check());
  await saveRosterEdit(b,()=>b.selectOption('#roundSpecialA','Người E'));
  assert.deepEqual(await pair(b),['Người E','Người D']);
  assert.equal(await b.inputValue('#roundSpecialBackup'),'Người F');
  if(await b.isHidden('#roundRosterRemoveName'))await b.tap('#roundRosterTools summary');
  await b.selectOption('#roundRosterRemoveName','Người B');
  await saveRosterEdit(b,()=>b.tap('#roundRemoveWorker'));
  await b.tap('#roundClose');
  await b.locator('#roundDialog').waitFor({state:'hidden'});
  await b.tap('#roundOpenBoth');
  await b.locator('#roundWorkers input[value="Người E"]').waitFor({state:'attached'});
  assert.equal(await b.locator('#roundWorkers input[value="Người B"]').count(),0);
  assert.deepEqual(await pair(b),['Người E','Người D']);
  assert.equal(await b.inputValue('#roundSpecialBackup'),'Người F');
  assert.deepEqual((await snapshot()).items,initial.items,'future roster edits never alter an opened round');
  await b.tap('#roundClose');
  await b.tap('#accountButton');
  await Promise.all([
    b.waitForEvent('dialog',d=>d.type()==='alert' && d.message()==='Đã về chế độ cục bộ.'),
    b.tap('#runSignOut')
  ]);
  await b.waitForFunction(()=>!document.getElementById('disconnect').disabled);
  await newRosterDialog(b,member);
  assert.equal(await b.locator('#roundWorkers input').count(),0);
  assert.doesNotMatch(await b.innerText('#roundDialog'),/Người [A-F]\b/);
  assert.equal(metadata.get(member.sub)?.pharmacount_roster_v1,undefined);
});

test('the owner can reuse an existing Lẻ assignment as a personal roster without Excel',async t=>{
  const cold={...item,id:'base-C',inventoryGroup:'Tủ lạnh',code:'TEST-C',name:'Thuốc lạnh'};
  const base=[...exampleRounds(),cold].map(row=>({...row,roundInside:true}));
  const extras=base.map(({roundInside,...row},i)=>({...row,id:'pc-le:'+i,roundBase:row.id,
    roundWorker:['Người X','Người Y','Người Z'][i],roundShelf:['Kệ 1','Trong nhà','Tủ lạnh'][i],roundSize:3}));
  const [{id}]=await as(planner,'select pc_create_session($1,$2::jsonb) id',['Đợt có phân công',[...base,...extras]]);
  await as(planner,'insert into inventory_members(session_id,email) values($1,$2)',[id,member.email]);
  const ownerPhone=await phone(390,'?join='+id),viewer=await phone(375,'?join='+id),fresh=await phone(375);
  t.after(()=>Promise.all([ownerPhone.close(),viewer.close(),fresh.close()]));
  await Promise.all([emailLogin(ownerPhone,planner),emailLogin(viewer,member)]);
  for(const p of [ownerPhone,viewer]){
    await chooseRound(p,'Inside');
    await p.tap('[data-tab=dashboard]');
    await p.tap('#roundAssignments');
    await p.locator('#roundPreview').filter({hasText:'Người X'}).waitFor();
  }
  assert.ok(await viewer.isHidden('#roundRosterCopy'));
  await saveRosterEdit(ownerPhone,()=>ownerPhone.tap('#roundRosterCopy'));
  assert.equal(metadata.get(member.sub)?.pharmacount_roster_v1,undefined);
  await newRosterDialog(fresh,planner);
  await fresh.locator('#roundWorkers input[value="Người X"]').waitFor({state:'attached'});
  assert.equal(await fresh.locator('#roundWorkers input:checked').count(),3);
  assert.equal(await fresh.inputValue('#roundSpecialA'),'Người Y');
  assert.equal(await fresh.inputValue('#roundSpecialB'),'Người Z');
});

test('a stale staff list warns before overwriting another phone and can reload the account version',async t=>{
  const a=await phone(390),b=await phone(360);
  t.after(()=>Promise.all([a.close(),b.close()]));
  await Promise.all([newRosterDialog(a,member),newRosterDialog(b,member)]);
  await a.fill('#roundRosterName','Người trực');
  await saveRosterEdit(a,()=>a.tap('#roundAddWorker'));
  const saved=structuredClone(metadata.get(member.sub));
  await b.fill('#roundRosterName','Người thay');
  await b.tap('#roundAddWorker');
  await b.locator('#roundRosterStatus').filter({hasText:'thay đổi trên máy khác'}).waitFor();
  assert.deepEqual(metadata.get(member.sub),saved);
  await b.tap('#roundRosterReload');
  await b.locator('#roundWorkers input[value="Người trực"]').waitFor({state:'attached'});
  assert.equal(await b.locator('#roundWorkers input[value="Người thay"]').count(),0);
  assert.deepEqual(metadata.get(member.sub),saved);
});
test('both rounds can start together and each keeps its own search, group and status filters',async t=>{
  const p=await phone(320);t.after(()=>p.close());
  await loadLocalRounds(p);
  await setupOutside(p,'#roundOpenBoth');
  await p.tap('[data-tab=count]');
  await chooseRound(p,'Inside');
  await p.fill('#quickSearch','riêng');
  await p.selectOption('#groupFilter','Khác');
  await p.selectOption('#statusFilter','pending');
  assert.match(await p.innerText('#results'),/Thuốc riêng/);
  await p.tap('#roundOutside');
  for(const id of ['quickSearch','groupFilter','statusFilter'])assert.equal(await p.inputValue('#'+id),'');
  await p.selectOption('#roundWorker','Người A');
  await p.selectOption('#roundShelf','Kệ 1');
  await p.fill('#quickSearch','mẫu');
  await p.tap('#results .item');
  assert.match(await p.innerText('#roundEditor'),/Ngoài kệ/);
  await save(p,2);
  assert.match(await p.innerText('#roundProgress'),/1\/1/);
  await p.tap('#roundInside');
  assert.ok(await p.isHidden('#roundWorker'));
  assert.equal(await p.inputValue('#quickSearch'),'riêng');
  assert.equal(await p.inputValue('#groupFilter'),'Khác');
  assert.equal(await p.inputValue('#statusFilter'),'pending');
  assert.match(await p.innerText('#results'),/Thuốc riêng/);
  assert.match(await p.innerText('#roundProgress'),/0\/2/);
  await p.tap('#roundOutside');
  assert.equal(await p.inputValue('#quickSearch'),'mẫu');
  assert.equal(await p.inputValue('#roundWorker'),'Người A');
  assert.equal(await p.inputValue('#roundShelf'),'Kệ 1');
  await p.tap('#results .item');
  assert.equal(await p.inputValue('#qty-0'),'2');
  // Reject leaving an unsaved outside edit. It must never become an inside entry.
  await p.fill('#qty-0','3');
  await p.tap('#closeCount');
  p.removeAllListeners('dialog');
  p.once('dialog',dialog=>dialog.dismiss());
  await p.tap('#roundInside');
  assert.equal(await p.getAttribute('#roundOutside','aria-pressed'),'true');
  await p.tap('#results .item');
  assert.equal(await p.inputValue('#qty-0'),'3');
  await confirmAndReturn(p);
  await p.tap('#roundInside');
  assert.match(await p.innerText('#roundProgress'),/0\/2/);
});
test('local Chẵn and Lẻ preserve the first count, distinguish zero, and total only assigned rows after reload',async t=>{
  const p=await phone(375);t.after(()=>p.close());
  await loadLocalRounds(p);
  await p.tap('#roundOpenInside');
  await p.locator('#roundOpenOutside').waitFor();
  await p.tap('[data-tab=count]');
  await p.tap('#results [data-i="0"]');
  assert.match(await p.innerText('#roundEditor'),/Trong nhà/);
  await save(p,8);
  await p.tap('[data-tab=dashboard]');
  await setupOutside(p);
  await p.tap('[data-tab=count]');
  assert.equal(await p.locator('#results .item').count(),1);
  assert.equal(await p.locator('#roundWorker option').count(),2);
  await p.selectOption('#roundWorker','Người A');
  await p.tap('#results .item');
  assert.match(await p.innerText('#roundEditor'),/Ngoài kệ.*Người A/);
  await save(p,0);
  const snapshot=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')));
  assert.equal((await snapshot()).counts['pc-le:0'].actual,0);
  await p.tap('#roundInside');
  await p.tap('[data-tab=review]');
  await p.tap('#reviewList [data-review]');
  const choices=p.locator('#nxtChoices button');
  assert.equal(await choices.count(),2);
  assert.match(await choices.first().innerText(),/Chẵn.*Trong nhà/);
  await choices.filter({hasText:/Lẻ.*Ngoài kệ/}).tap();
  assert.match(await p.innerText('#roundEditor'),/Ngoài kệ/);
  assert.equal(await p.inputValue('#qty-0'),'0');
  // A draft always belongs to its original round, even if the user chooses the other one.
  await p.fill('#qty-0','2');
  await p.reload();
  await p.tap('[data-tab=count]');
  await chooseRound(p,'Inside');
  assert.match(await p.innerText('#draftRecoveryText'),/Ngoài kệ/);
  await p.tap('#restoreDraft');
  assert.equal(await p.getAttribute('#roundOutside','aria-pressed'),'true');
  assert.match(await p.innerText('#roundEditor'),/Ngoài kệ/);
  assert.equal(await p.inputValue('#qty-0'),'2');
  await confirmAndReturn(p);
  await p.reload();
  await p.tap('[data-tab=count]');
  await chooseRound(p,'Outside');
  assert.equal(await p.locator('#results .item').count(),1);
  await p.tap('#roundInside');
  assert.equal(await p.locator('#results .item').count(),2);
  const {counts,items}=await snapshot();
  assert.equal(items.length,3);
  assert.equal(counts['base-A'].actual,8);
  assert.equal(counts['pc-le:0'].actual,2);
  assert.equal(counts['pc-le:0'].history.length,2);
  const rows=await p.evaluate(()=>{
    const run=inventoryStorage.validateBackup(JSON.parse(localStorage.getItem('pharmacount-v1')));
    return inventoryRoundSession.report(run.items,run.counts,item=>item).summary;
  });
  assert.equal(rows.length,2);
  assert.deepEqual(['Trong nhà','Ngoài kệ','Thực kiểm','Chênh lệch'].map(k=>rows[0][k]),[8,2,10,0]);
  assert.equal(rows[1]['Kiểm lẻ'],'Không áp dụng');
});
test('two phones keep independent rounds, save concurrently and compare their sum with the imported stock',async t=>{
  const catalog=exampleRounds().map(x=>({...x,roundInside:true,stock:99}));
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Hai đợt',catalog]);
  await as(owner,'insert into inventory_members(session_id,email) values($1,$2)',[id,member.email]);
  const a=await phone(390,'?join='+id),b=await phone(390,'?join='+id);
  t.after(async()=>{await a.close();await b.close()});
  await emailLogin(a,owner);await emailLogin(b,member);
  await a.locator('#count.active #roundInside').waitFor();
  await b.locator('#count.active #roundInside').waitFor();
  // Import a balance that differs from both the original catalogue and column I.
  await a.evaluate(()=>{
    window.XLSX={read:()=>({SheetNames:['Kho'],Sheets:{Kho:{}}}),utils:{sheet_to_json:()=>[
      ['','','STT','Mã dược','ĐVT','','','','Xuất','Tồn cuối'],
      [1,'TEST-A','Q1','Thuốc mẫu','viên','','','',30,10]
    ]}};
  });
  await a.tap('[data-tab=review]');
  await a.setInputFiles('#nxtFile',{name:'TON KHO MAU.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await a.tap('#nxtImport');
  await a.locator('#nxtStatus').filter({hasText:'Đã nhập'}).waitFor();
  await a.tap('[data-tab=count]');
  await a.locator('#countStock:checked:enabled').waitFor();
  assert.match(await a.innerText('#results'),/Thiếu -10/);
  assert.deepEqual((await as(owner,'select count_stock from inventory_sessions where id=$1',[id]))[0].count_stock,
    [{ids:['base-A'],amount:10}]);
  await b.tap('[data-tab=dashboard]');
  assert.ok(await b.isHidden('#roundOpenOutside'));
  await b.tap('[data-tab=count]');
  await b.fill('#quickSearch','riêng');
  await b.selectOption('#groupFilter','Khác');
  await a.tap('[data-tab=dashboard]');
  await setupOutside(a);
  await b.tap('#refreshCount');
  await b.locator('#roundOutside:enabled').waitFor();
  assert.ok(await b.isHidden('#roundChoice'));
  assert.equal(await b.getAttribute('#roundInside','aria-pressed'),'true');
  assert.equal(await b.inputValue('#quickSearch'),'riêng');
  assert.equal(await b.inputValue('#groupFilter'),'Khác');
  assert.match(await b.innerText('#results'),/Thuốc riêng/);
  await b.tap('#roundOutside');
  assert.match(await b.innerText('#results'),/Người A/);
  await Promise.all([a.reload(),b.reload()]);
  await Promise.all([chooseRound(a,'Inside'),chooseRound(b,'Outside')]);
  assert.equal(await a.locator('#results .item').count(),2);
  assert.equal(await b.locator('#results .item').count(),1);
  await Promise.all([a.tap('#results [data-i="0"]'),b.tap('#results .item')]);
  assert.match(await a.innerText('#roundEditor'),/Trong nhà/);
  assert.match(await b.innerText('#roundEditor'),/Ngoài kệ.*Người A/);
  await Promise.all([save(a,8),save(b,2)]);
  const data=await as(owner,'select item_id,actual from inventory_counts where session_id=$1 order by item_id',[id]);
  assert.deepEqual(data.map(row=>[row.item_id,Number(row.actual)]),[['base-A',8],['pc-le:0',2]]);
  await Promise.all([a,b].map(async p=>{
    await p.tap('#refreshCount');
    await p.locator('#roundTotals').filter({hasText:/1\/2.*1\/1/}).waitFor({state:'attached'});
    assert.match(await p.innerText('#roundProgress'),p===a?/1\/2/:/1\/1/);
    await p.locator('#results .item').first().tap();
    assert.equal(await p.inputValue('#qty-0'),p===a?'8':'2');
    assert.match(await p.innerText('#comparison'),/Khớp/);
    await p.tap('#closeCount');
    await p.tap('[data-tab=review]');
    const row=p.locator('#nxtResults tr').filter({hasText:'Thuốc mẫu'});
    assert.equal(await row.locator('[data-label="Tồn cuối"]').textContent(),'10');
    assert.equal(await row.locator('[data-label="Thực kiểm"]').textContent(),'10');
    assert.equal(await row.locator('[data-label="Chênh lệch"]').textContent(),'0');
    assert.equal(await p.locator('#reviewList [data-review]').count(),0);
  }));
});
test('two people can each count Amikacin in both rounds and replace only their own contribution',async t=>{
  const drug={...item,name:'Amikacin',code:'TEST-AMK',inventoryGroup:'Kháng sinh 1.2',stock:82};
  const outside={...drug,id:'pc-le:0',roundBase:drug.id,roundWorker:owner.email,roundShelf:'Kệ 1',roundSize:1};
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',
    ['Kiểm Amikacin',[{...drug,roundInside:true},outside]]);
  await as(owner,'insert into inventory_members(session_id,email) values($1,$2)',[id,member.email]);
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',
    [id,[{ids:[drug.id,outside.id],amount:82}]]);
  const a=await phone(390,'?join='+id),b=await phone(375,'?join='+id);
  t.after(async()=>{await a.close();await b.close()});
  await Promise.all([emailLogin(a,owner),emailLogin(b,member)]);
  const both=action=>Promise.all([a,b].map(action));
  const openDrug=p=>p.locator('#results .item').filter({hasText:'Amikacin'}).tap();
  await both(async p=>{
    await chooseRound(p,'Inside');
    await openDrug(p);
  });
  await Promise.all([save(a,20),save(b,50)]);
  await both(async p=>{
    await p.tap('#refreshCount');
    await openDrug(p);
    await waitTotal(p,70);
    assert.equal(await p.inputValue('#qty-0'),p===a?'20':'50');
    assert.match(await p.innerText('#comparison'),/Tạm tính.*Thiếu -12/s);
    await p.tap('#closeCount');
    await p.tap('#roundOutside');
    // The assignment is a filter. Both people can contribute to the same shelf.
    await p.selectOption('#roundWorker',owner.email);
    await openDrug(p);
    assert.equal(await p.inputValue('#qty-0'),'0');
  });
  await Promise.all([save(a,5),save(b,7)]);
  await both(async p=>{
    await p.tap('#refreshCount');
    await openDrug(p);
    await waitTotal(p,12);
    assert.equal(await p.inputValue('#qty-0'),p===a?'5':'7');
    assert.match(await p.innerText('#comparison'),/Khớp/);
    await p.tap('#closeCount');
    await p.tap('[data-tab=review]');
    const row=p.locator('#nxtResults tr').filter({hasText:'Amikacin'});
    assert.match(await row.innerText(),/Chẵn 70.*Lẻ 12/);
    assert.equal(await row.locator('[data-label="Tồn cuối"]').textContent(),'82');
    assert.equal(await row.locator('[data-label="Thực kiểm"]').textContent(),'82');
    assert.equal(await row.locator('[data-label="Chênh lệch"]').textContent(),'0');
  });
  await a.tap('[data-tab=count]');
  await a.tap('#roundInside');
  await openDrug(a);
  await save(a,25);
  await b.tap('[data-tab=count]');
  await b.tap('#roundInside');
  await b.tap('#refreshCount');
  await openDrug(b);
  await waitTotal(b,75);
  assert.equal(await b.inputValue('#qty-0'),'50');
  await b.tap('#closeCount');
  await b.tap('[data-tab=review]');
  const row=b.locator('#nxtResults tr').filter({hasText:'Amikacin'});
  assert.match(await row.innerText(),/Chẵn 75.*Lẻ 12/);
  assert.equal(await row.locator('[data-label="Thực kiểm"]').textContent(),'87');
  assert.equal(await row.locator('[data-label="Chênh lệch"]').textContent(),'+5');
});
test('a guest chooses a round before counting and can switch without exposing owner controls',async t=>{
  const base=exampleRounds()[0];
  const items=[{...base,roundInside:true},{...base,id:'pc-le:0',roundBase:base.id,
    roundWorker:'Người A',roundShelf:'Kệ 1',roundSize:1}];
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Kiểm song song',items]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const p=await phone(320,'?guest='+token);t.after(()=>p.close());
  await p.fill('#guestName','Người A');
  await p.tap('#guestSubmit');
  await p.locator('#roundChoice').waitFor();
  assert.equal(await p.locator('#results .item').count(),0,'Do not render an unused list behind the guest picker');
  await p.keyboard.press('Escape');
  await chooseRound(p,'Outside');
  assert.ok(await p.isHidden('#countStock'));
  assert.ok(await p.isHidden('[data-tab=review]'));
  await p.tap('#results .item');
  assert.match(await p.innerText('#roundEditor'),/Ngoài kệ/);
  await save(p,2);
  await p.tap('#roundInside');
  await p.tap('#results .item');
  assert.match(await p.innerText('#roundEditor'),/Trong nhà/);
  assert.equal(await p.inputValue('#qty-0'),'0');
  await save(p,8);
  await p.tap('#roundOutside');
  await p.tap('#results .item');
  assert.equal(await p.inputValue('#qty-0'),'2');
  assert.ok(await p.isHidden('#roundAssignments'));
  assert.ok(await p.isHidden('#manageRoster'));
  assert.ok(guests.every(g=>metadata.get(g.sub)?.pharmacount_roster_v1===undefined));
});

test('an unedited drug follows a newer personal count and remapped loose units without multiplying the quantity',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Cập nhật quy cách',[item]]);
  const p=await phone(390,'?join='+id);
  t.after(()=>p.close());
  await emailLogin(p,owner);
  const open=()=>p.tap('#results [data-i="0"]');
  await open();
  await save(p,10);
  const snapshot=async()=>(await as(owner,'select * from pc_inventory_count_snapshot($1,0,10,null)',[id]))[0];
  const prior=await snapshot();
  await as(owner,"select pc_submit_count($1,$2,$3,$4,$5::jsonb,'',$6::jsonb)",
    [id,item.id,prior.own_version,randomUUID(),[20],item.pack]);
  await p.tap('#refreshCount');
  await p.locator('#teamTotal').filter({hasText:'20 viên'}).waitFor({state:'attached'});
  await open();
  assert.equal(await p.inputValue('#qty-0'),'20');
  await p.tap('#closeCount');
  await as(owner,'select pc_set_pack_factor($1,$2,$3::jsonb,$4)',[id,item.id,item.pack,10]);
  await p.tap('#refreshCount');
  await p.locator('#qty-1').waitFor({state:'attached'});
  await open();
  assert.equal(await p.inputValue('#qty-0'),'0');
  assert.equal(await p.inputValue('#qty-1'),'20');
  assert.equal(await p.innerText('#actual'),'20 viên');
  await p.fill('#qty-1','21');
  await confirmAndReturn(p);
  assert.equal(Number((await snapshot()).actual),21);
});

test('a guest can enter their name before the SDK loads, submit once and start without waiting for Excel',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Vào đợt',[item]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const p=await browser.newPage({viewport:{width:375,height:800},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(8000);
  const sdk=Promise.withResolvers(),excel=Promise.withResolvers();
  t.after(async()=>{sdk.resolve();excel.resolve();await p.close()});
  let joins=0;
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',req=>{if(req.url().endsWith('/rpc/pc_join_inventory'))joins++});
  await p.route('https://**/*',async route=>{
    if(route.request().url().includes('cdn.jsdelivr.net')){
      await sdk.promise;
      return route.fulfill({path:path.join(base,'node_modules/@supabase/supabase-js/dist/umd/supabase.js'),contentType:'application/javascript'});
    }
    await excel.promise;
    return route.fulfill({body:'',contentType:'application/javascript'});
  });
  await p.goto(origin+'/?guest='+token,{waitUntil:'commit'});
  await enterGuest(p,'Đang tải');
  assert.equal(await p.isDisabled('#guestSubmit'),true);
  assert.equal(joins,0);
  sdk.resolve();
  await p.locator('#results .item').first().waitFor();
  assert.equal(joins,1);
  excel.resolve();
  await p.waitForLoadState();
});

test('a conflicting offline entry is retained for explicit review and cannot overwrite the server automatically',async t=>{
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Chờ đồng bộ',[item]]);
  const p=await phone(390,'?join='+id);
  t.after(()=>p.close());
  await emailLogin(p,owner);
  await p.tap('#results .item');
  await p.context().setOffline(true);
  await p.fill('#qty-0','27');
  await confirmPending(p,1);
  const warning=await p.evaluate(()=>{
    let message='';
    const original=window.alert;
    window.alert=value=>{message=value};
    document.querySelector('#finalizeRun').click();
    window.alert=original;
    return message;
  });
  assert.match(warning,/chưa đồng bộ/);
  await as(owner,"select pc_submit_count($1,$2,null,$3,$4::jsonb,'',$5::jsonb)",
   [id,item.id,randomUUID(),[45],item.pack]);
  await p.context().setOffline(false);
  await p.locator('#syncSummary').filter({hasText:'Cần kiểm tra'}).waitFor();
  await p.tap('#syncSummary');
  await p.tap('#syncRows button');
  await p.locator('#countConflict').waitFor();
  assert.equal(await p.inputValue('#qty-0'),'27');
  assert.equal(await p.isDisabled('#confirm'),true);
  await p.tap('#reloadCount');
  await p.locator('#countConflict').waitFor({state:'hidden'});
  assert.equal(await p.inputValue('#qty-0'),'45');
  const history=await as(owner,'select actual from pc_count_history($1,null)',[id]);
  assert.deepEqual(history.map(r=>Number(r.actual)),[45]);
});

test('a guest opens a large catalogue by ID cursor, then finds and counts the last drug',async t=>{
  const drugs=Array.from({length:1250},(_,i)=>{
    const key=String(i).padStart(4,'0');
    return {...item,id:'row:'+key,code:'X'+key,name:'Thuốc thử '+key};
  });
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Danh mục nhiều trang',[...drugs].reverse()]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const p=await phone(390,'?guest='+token);
  t.after(()=>p.close());
  const pages=[];
  p.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/rest/v1/inventory_items'&&url.searchParams.get('id')!=='eq.pc-le:0')pages.push(url.searchParams);
  });
  await enterGuest(p,'Người kiểm danh mục lớn');
  const rows=p.locator('#results .item');
  await rows.first().tap();
  assert.match(await p.innerText('#drugTitle'),/Thuốc thử 0000/);
  await p.tap('#closeCount');
  assert.ok(pages.length>=2);
  let offset=0;
  for(const page of pages){
    assert.equal(page.get('session_id'),'eq.'+id);
    assert.equal(page.get('order'),'id.asc');
    assert.equal(Number(page.get('offset')),0);
    assert.equal(page.get('id'),offset?'gt.'+drugs[offset-1].id:null);
    offset+=Number(page.get('limit'));
  }
  assert.deepEqual(await rows.locator('.picker-title b').allTextContents(),drugs.map(x=>x.name));
  const last=drugs.at(-1);
  await p.fill('#quickSearch',last.name);
  await rows.tap();
  await save(p,27);
  await p.fill('#quickSearch','');
  assert.equal(await rows.count(),drugs.length);
  assert.deepEqual(await p.locator('#results [data-state=done]').evaluateAll(nodes=>nodes.map(el=>el.closest('[data-i]').dataset.i)),
    [String(drugs.length-1)]);
  const saved=await as(owner,'select item_id,actual from inventory_counts where session_id=$1',[id]);
  assert.deepEqual(saved.map(row=>[row.item_id,Number(row.actual)]),[[last.id,27]]);
});

test('a guest can count either large round before the other arrives without losing a draft or showing a partial balance',async t=>{
  const drugs=Array.from({length:200},(_,i)=>({...item,id:'r'+i+'_m'+i+'_01_a',code:'M'+i,
    name:'Thuốc kiểm '+i,stock:62}));
  const inside=drugs.map(drug=>({...drug,roundInside:true}));
  const outside=drugs.map((drug,i)=>({...drug,id:'pc-le:'+i,roundBase:drug.id,
    roundWorker:'Long',roundShelf:'Kệ 1',roundSize:drugs.length}));
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Hai đợt lớn',[...inside,...outside]]);
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',
    [id,drugs.map(drug=>({ids:[drug.id],amount:drug.stock}))]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const prior=guests.at(-1);
  await as(prior,'select pc_join_inventory($1,$2)',[token,'Long']);
  for(const [person,amount] of [[prior,8],[owner,2]]){
    await as(person,"select pc_submit_count($1,$2,null,$3,$4::jsonb,'',$5::jsonb)",
      [id,outside[137].id,randomUUID(),[amount],item.pack]);
  }
  for(const phase of ['Inside','Outside']){
    const p=await phone(390,'?guest='+token),release=Promise.withResolvers();
    t.after(async()=>{release.resolve();await p.close()});
    const firstInside=phase==='Inside',other=firstInside?'#roundOutside':'#roundInside';
    const slow=url=>url.pathname==='/rest/v1/inventory_items'&&(firstInside
      ?url.searchParams.getAll('id').includes('gte.pc-le:0'):url.searchParams.has('or'));
    await p.route(slow,async route=>{await release.promise;await route.continue()});
    await enterGuest(p,'Long');
    await Promise.all([p.waitForRequest(request=>slow(new URL(request.url()))),chooseRound(p,phase)]);
    assert.equal(await p.locator('#results .item').count(),200);
    assert.ok(await p.isDisabled(other));
    const target=p.locator('#results .item').filter({hasText:'Thuốc kiểm 137'});
    await target.tap();
    assert.equal(await p.inputValue('#qty-0'),firstInside?'0':'8');
    if(!firstInside)await waitTotal(p,10);
    await p.fill('#qty-0',firstInside?'49':'11');
    assert.doesNotMatch(await p.innerText('#comparison'),/Thừa|Thiếu|Khớp|Tổng Chẵn/);
    if(firstInside)await confirmAndReturn(p);
    release.resolve();
    await p.locator(other+':enabled').waitFor();
    if(!firstInside){
      assert.ok(await p.locator('#qty-0').evaluate(input=>document.activeElement===input));
      assert.equal(await p.inputValue('#qty-0'),'11');
      assert.match(await p.innerText('#drugTitle'),/Thuốc kiểm 137/);
      assert.match(await p.innerText('#comparison'),/Khớp/);
      await confirmAndReturn(p);
    }
    await p.tap(other);
    await target.tap();
    assert.equal(await p.inputValue('#qty-0'),firstInside?'8':'49');
    if(!firstInside)assert.match(await p.innerText('#comparison'),/Khớp/);
  }
  const totals=await as(owner,'select item_id,actual from pc_inventory_count_snapshot($1,0,10,null)',[id]);
  assert.deepEqual(Object.fromEntries(totals.map(row=>[row.item_id,Number(row.actual)])),
    {[inside[137].id]:49,[outside[137].id]:13});
});

test('offscreen guest rows keep their height when a six-digit stock difference comes into view',async t=>{
  const rows=Array.from({length:120},(_,i)=>({...item,id:'m'+String(i).padStart(3,'0'),
    code:'C'+i,name:'Thuốc '+i,strength:'500 mg',roundInside:true,stock:123456}));
  const outside=rows.map(({roundInside,...row},i)=>({...row,id:'pc-le:'+i,roundBase:row.id,
    roundWorker:'Bạn 1',roundShelf:'Kệ 1',roundSize:rows.length}));
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Danh sách có tồn',[...rows,...outside]]);
  await as(owner,"select pc_submit_count($1,id,null,gen_random_uuid(),'[4]'::jsonb,'',drug->'pack') from inventory_items where session_id=$1 and id like 'm%'",[id]);
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',
    [id,rows.map(row=>({ids:[row.id],amount:row.stock}))]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const p=await phone(390,'?guest='+token);
  t.after(()=>p.close());
  await enterGuest(p,'Bạn 1');
  await chooseRound(p,'Inside');
  const shift=await p.locator('#results [data-i="80"]').evaluate(async row=>{
    const list=row.closest('#results');
    list.style.overflowAnchor='none';
    const offset=()=>row.getBoundingClientRect().top-list.getBoundingClientRect().top;
    row.scrollIntoView({block:'center',behavior:'instant'});
    const before=offset();
    for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
    return Math.abs(offset()-before);
  });
  assert.ok(shift<=1,'The medicine moved by '+shift+'px while the browser laid out its neighbours');
});

for(const guest of [true,false])test((guest?'guest':'owner')+' background updates keep the touched drug still, including when 17 earlier rows leave the pending filter',async t=>{
  const drugs=Array.from({length:100},(_,i)=>({...item,id:'scan-'+String(i).padStart(3,'0'),code:'A'+i,name:'Thuốc '+i}));
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Cuộn danh sách',drugs]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const p=await phone(390,guest?'?guest='+token:'?join='+id);
  t.after(()=>p.close());
  // Drive the actual background callback deterministically during the touch.
  const capturePoll=()=>{
    const interval=window.setInterval;
    window.setInterval=(fn,ms,...args)=>{
      if((ms===20000||ms>=5000&&ms<6500)&&String(fn).includes('refreshCloudCounts')){window.pollCounts=fn;return -1}
      return interval(fn,ms,...args);
    };
  };
  if(guest){
    await p.evaluate(capturePoll);
    await enterGuest(p,'Người đang cuộn');
  }else{
    await p.addInitScript(capturePoll);
    await emailLogin(p,owner);
  }
  await p.locator('#results .item').first().waitFor();
  const anchor=p.locator('#results [data-i="60"]');
  for(const filter of ['','pending']){
    await p.selectOption('#statusFilter',filter);
    await anchor.evaluate(el=>{
      const list=el.closest('#results');
      // Emulate browsers that cannot keep scroll anchors on their own.
      list.style.overflowAnchor='none';
      el.scrollIntoView({block:'center',behavior:'instant'});
      const finger=new Touch({identifier:1,target:list,clientX:185,clientY:440});
      list.dispatchEvent(new TouchEvent('touchstart',{touches:[finger]}));
      list.dispatchEvent(new TouchEvent('touchmove',{touches:[finger]}));
      list.scrollTop+=16;
      window.watchedDrug=el;
      window.changes=0;
      window.watcher=new MutationObserver(records=>window.changes+=records.length);
      window.watcher.observe(list,{childList:true,subtree:true,characterData:true,attributes:true});
    });
    const position=()=>anchor.evaluate(el=>el.getBoundingClientRect().top-el.closest('#results').getBoundingClientRect().top);
    const before=await position();
    const start=filter?1:0,stop=filter?18:1;
    for(const drug of drugs.slice(start,stop))
      await as(owner,"select pc_submit_count($1,$2,null,$3,$4::jsonb,'',$5::jsonb)",
        [id,drug.id,randomUUID(),[4],drug.pack]);
    await p.evaluate(()=>window.pollCounts());
    assert.equal(await p.evaluate(()=>window.changes),0,'Do not patch the results while a finger is down');
    assert.equal(await position(),before);
    await p.locator('#results').evaluate(list=>{
      window.watcher.disconnect();
      list.dispatchEvent(new TouchEvent('touchend'));
    });
    if(filter)await p.waitForFunction(()=>document.querySelectorAll('#results .item').length===82);
    else await p.locator('#results [data-i="0"] [data-state="done"]').waitFor();
    assert.ok(await anchor.evaluate(el=>el===window.watchedDrug),'Keep the button under the finger');
    assert.ok(Math.abs(await position()-before)<=1,'Keep its offset when rows above disappear');
    assert.equal(await p.inputValue('#statusFilter'),filter);
  }
});

test('count details show the latest amount per person in both rounds without disturbing a draft or leaking guest data',async t=>{
  const drug={...item,name:'Amikacin',code:'TEST-AMK',inventoryGroup:'Kháng sinh 1.2',stock:515};
  const outside={...drug,id:'pc-le:0',roundBase:drug.id,roundWorker:'Long',roundShelf:'Kệ 1',roundSize:1};
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',
    ['Chi tiết Amikacin',[{...drug,roundInside:true},outside]]);
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',
    [id,[{ids:[drug.id,outside.id],amount:515}]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const [long,giang,bich]=guests.slice(-3);
  for(const [person,name] of [[long,'Long'],[giang,'Giang'],[bich,'Bích']])
    await as(person,'select pc_join_inventory($1,$2)',[token,name]);
  async function submit(person,row,amount,version=null){
    const [{receipt}]=await as(person,"select pc_submit_count($1,$2,$3,$4,$5::jsonb,'',$6::jsonb) receipt",
      [id,row.id,version,randomUUID(),[amount],row.pack]);
    assert.equal(receipt.status,'saved');
    return receipt.version;
  }
  await submit(long,drug,200,await submit(long,drug,125));
  await submit(giang,drug,300);
  await submit(long,outside,5);
  const prior=await submit(bich,outside,10);

  const p=await phone(320,'?join='+id),g=await phone(375,'?guest='+token);
  t.after(async()=>{await p.close();await g.close()});
  const details='#countDetails',inside=details+' [data-place=inside]',shelf=details+' [data-place=outside]';
  const reads=[];
  p.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/rest/v1/inventory_counts')reads.push(url.searchParams);
  });
  await emailLogin(p,owner);
  await chooseRound(p,'Inside');
  assert.equal(reads.length,0,'Avoid extra reads on the way into a run');
  await p.tap('#results .count-more');
  await p.locator('#detailTotal').filter({hasText:'515'}).waitFor();
  await p.locator(inside+' li').filter({hasText:'Giang'}).waitFor();
  assert.equal(reads.length,1);
  assert.equal(reads[0].get('session_id'),'eq.'+id);
  assert.deepEqual(reads[0].get('item_id').replaceAll('"','').slice(4,-1).split(',').sort(),[drug.id,outside.id]);
  assert.ok(await p.isHidden('#editor'));
  assert.ok(await p.locator(details).evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.match(await p.innerText(inside+' header'),/Trong nhà.*500/s);
  assert.match(await p.innerText(shelf+' header'),/Ngoài kệ.*15/s);
  for(const [section,entries] of [[inside,[['Long',200],['Giang',300]]],[shelf,[['Long',5],['Bích',10]]]]){
    const rows=p.locator(section+' li');
    assert.equal(await rows.count(),entries.length);
    for(const [name,amount] of entries)
      assert.match(await rows.filter({hasText:name}).innerText(),new RegExp('\\b'+amount+'\\b'));
  }
  assert.doesNotMatch(await p.innerText(details),/125/);

  await enterGuest(g,'Long');
  await chooseRound(g,'Outside');
  await checkCompactResults(g,/Khớp/);
  assert.doesNotMatch(await g.innerText('#results'),/\b515\b|Giang|Bích/);
  await g.tap('#results .item');
  await g.tap('#editor .count-more');
  await g.locator('#detailTotal').filter({hasText:'515'}).waitFor();
  assert.match(await g.innerText(inside),/\b500\b.*\b200\b/s);
  assert.match(await g.innerText(shelf),/\b15\b.*\b5\b/s);
  assert.match(await g.innerText(details),/Giang.*300.*Bích.*10/s);
  assert.doesNotMatch(await g.innerText(details),/@example|125/);
  assert.match(await g.innerText('#teamTotal'),/Chẵn.*500.*Long.*200.*Giang.*300.*Lẻ.*15.*Bích.*10.*515/s);

  // A correction to zero is still a saved contribution, including for an open detail sheet.
  await submit(bich,outside,0,prior);
  await p.evaluate(()=>document.getElementById('refreshCount').onclick());
  await p.locator('#detailTotal').filter({hasText:'505'}).waitFor();
  await p.locator(shelf+' li').filter({hasText:'Bích'}).filter({hasText:/\b0\b/}).waitFor();
  await p.tap('#closeDetails');
  await p.tap('#results .item');
  await p.fill('#qty-0','99');
  await p.tap('#editor .count-more');
  await p.locator('#detailTotal').filter({hasText:'505'}).waitFor();
  assert.doesNotMatch(await p.innerText(details),/99/);
  await p.tap('#closeDetails');
  assert.equal(await p.inputValue('#qty-0'),'99');
  await p.tap('#closeCount');
  await p.tap('[data-tab=review]');
  await p.tap('#nxtResults .count-more');
  await p.locator('#detailTotal').filter({hasText:'505'}).waitFor();
  assert.ok(await p.isHidden('#nxtPicker'));
  await p.tap('#closeDetails');
  assert.ok(await p.isVisible('#review.active'));
  assert.equal(await p.innerText('#nxtResults [data-label="Thực kiểm"]'),'505');
});

test('a guest editing an unread drug must resolve a prior same-name count before saving',async t=>{
  const drugs=Array.from({length:200},(_,i)=>({...item,id:'r'+i+'_batch',code:'D'+i,name:'Thuốc chờ '+i}));
  const inside=drugs.map(drug=>({...drug,roundInside:true}));
  const outside=drugs.map((drug,i)=>({...drug,id:'pc-le:'+i,roundBase:drug.id,
    roundWorker:'Long',roundShelf:'Kệ 1',roundSize:drugs.length}));
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',['Chờ số cá nhân',[...inside,...outside]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  // All 65 outside counts sort before the requested inside row, beyond the initial 64.
  await as(owner,"select pc_submit_count($1,id,null,gen_random_uuid(),'[4]'::jsonb,'',drug->'pack') "+
    "from inventory_items where session_id=$1 and id like 'pc-le:%' order by id limit 65",[id]);
  const prior=guests.at(-1),target=inside[137];
  await as(prior,'select pc_join_inventory($1,$2)',[token,'Long']);
  await as(prior,"select pc_submit_count($1,$2,null,$3,$4::jsonb,'',$5::jsonb)",
    [id,target.id,randomUUID(),[23],target.pack]);

  const p=await phone(390,'?guest='+token),catalog=Promise.withResolvers(),direct=Promise.withResolvers();
  t.after(async()=>{catalog.resolve();direct.resolve();await p.close()});
  const other=url=>url.pathname==='/rest/v1/inventory_items'&&url.searchParams.getAll('id').includes('gte.pc-le:0');
  const snapshot=origin+'/rest/v1/rpc/pc_inventory_count_snapshot';
  const forTarget=req=>req.url()===snapshot&&req.postDataJSON().p_item===target.id;
  await p.route(other,async route=>{await catalog.promise;await route.continue()});
  await p.route(snapshot,async route=>{
    if(forTarget(route.request()))await direct.promise;
    await route.continue();
  });
  await enterGuest(p,'Long');
  await Promise.all([p.waitForRequest(req=>other(new URL(req.url()))),chooseRound(p,'Inside')]);
  const row=p.locator('#results .item').filter({hasText:target.name});
  assert.equal(await row.locator('.picker-state').getAttribute('data-state'),'loading');
  await Promise.all([p.waitForRequest(forTarget),row.tap()]);
  await p.fill('#qty-0','91');
  assert.ok(await p.isDisabled('#confirm'));
  direct.resolve();
  await p.locator('#countConflict').waitFor();
  await waitTotal(p,23);
  assert.ok(await p.isDisabled('#roundOutside'));
  catalog.resolve();
  await p.locator('#roundOutside:enabled').waitFor();
  assert.ok(await p.isVisible('#countConflict'));
  assert.equal(await p.inputValue('#qty-0'),'91');
  assert.ok(await p.isDisabled('#confirm'));
  await p.tap('#reloadCount');
  await p.locator('#countConflict').waitFor({state:'hidden'});
  assert.equal(await p.inputValue('#qty-0'),'23');
  const saved=await as(owner,'select actual from inventory_counts where session_id=$1 and item_id=$2',[id,target.id]);
  assert.deepEqual(saved.map(row=>Number(row.actual)),[23]);
});

test('an imported catalogue immediately shows a shortage of 50, without saving a zero',async t=>{
  const p=await phone(360);
  t.after(()=>p.close());
  await p.evaluate(()=>{
    window.XLSX={read:()=>({SheetNames:['Kho'],Sheets:{Kho:{}}}),utils:{sheet_to_json:()=>[
      ['Mã dược','Tên thuốc','ĐVT','Tồn máy'],
      ['LIVE-50','Thuốc thử 50','viên',50]
    ]}};
  });
  if(!await p.isVisible('#importBtn'))await p.tap('#catalogDetails > summary');
  await p.setInputFiles('#excel',{name:'kiem.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('test')});
  await p.click('#importBtn');
  const row=p.locator('#results .item').filter({hasText:'Thuốc thử 50'});
  await row.waitFor();
  assert.ok(await p.isChecked('#countStock'));
  assert.match(await row.innerText(),/Chưa kiểm/);
  await checkCompactResults(p,/Thiếu -50/);
  await p.selectOption('#statusFilter','diff');
  await row.tap();
  assert.match(await p.innerText('#comparison'),/Thiếu -50/);
  await p.fill('#qty-0','13');
  assert.match(await p.innerText('#comparison'),/Thiếu -37/);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('pharmacount-v1')).counts),{});
});

test('one guest sees the delta in the list and all four saved shares in either editor',async t=>{
  const medicine={...item,stock:650,code:'LIVE',name:'Thuốc mẫu kiểm chung'};
  const shelf={...medicine,id:'pc-le:0',roundBase:medicine.id,roundWorker:'Huy',roundShelf:'Kệ 1',roundSize:1};
  const [{id}]=await as(owner,'select pc_create_session($1,$2::jsonb) id',
    ['Tồn theo người',[{...medicine,roundInside:true},shelf]]);
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',
    [id,[{ids:[medicine.id],amount:650}]]);
  const [{token}]=await as(owner,'select pc_share_inventory($1,true) token',[id]);
  const examples=[['Long',400,medicine],['Trinh',200,medicine],['Huy',13,shelf],['Bích',25,shelf]];
  for(const [i,[name,amount,row]] of examples.entries()){
    const person=guests.at(-1-i);
    await as(person,'select pc_join_inventory($1,$2)',[token,name]);
    await as(person,"select pc_submit_count($1,$2,null,$3,$4::jsonb,'',$5::jsonb)",
      [id,row.id,randomUUID(),[amount],row.pack]);
  }
  const p=await phone(360,'?guest='+token);
  t.after(()=>p.close());
  await enterGuest(p,'Huy');
  await chooseRound(p,'Outside');
  const parts=/Chẵn.*600.*Long.*400.*Trinh.*200.*Lẻ.*38.*Huy.*13.*Bích.*25/s;
  for(const round of ['Outside','Inside']){
    if(round==='Inside')await p.tap('#roundInside');
    await checkCompactResults(p,/Thiếu -12/);
    assert.doesNotMatch(await p.innerText('#results'),/\b(650|638|600|38)\b|Long|Trinh|Bích/);
    await p.tap('#results .item');
    assert.match(await p.innerText('#teamTotal'),parts);
    assert.match(await p.innerText('#teamTotal'),/638/);
    const summary=p.locator('#teamTotal .saved-rounds');
    assert.match(await summary.locator('.round-sum').innerText(),/638/);
    assert.ok(await summary.evaluate(el=>{
      const total=el.querySelector('.round-sum').getBoundingClientRect();
      const positions=Array.from(el.querySelectorAll('.round-quantity'),r=>r.getBoundingClientRect());
      return positions.length===2&&total.width>0&&positions.every(pos=>pos.right<=total.left+1);
    }),'The saved total stays to the right of both position details');
    assert.ok(await p.locator('#editor').evaluate(element=>element.scrollWidth<=element.clientWidth));
    if(round==='Outside'){
      await p.fill('#qty-0','25');
      assert.match(await p.innerText('#comparison'),/Khớp/);
      assert.match(await p.innerText('#teamTotal'),/638/);
    }
    await p.tap('#closeCount');
  }
});

test('the manager theme follows navigation while handheld counting and guests keep the original UI',async t=>{
  const p=await phone(1280,'',false);
  t.after(()=>p.close());
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.click('#homeDark');
  const management=async expected=>{
    assert.equal(await p.locator('#homeDark').isVisible(),expected);
    assert.equal(await p.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--paper').trim()!==''),expected);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  };
  for(const tab of ['review','history','export','count']){
    await p.click('[data-tab='+tab+']');
    await p.locator('#'+tab+'.active').waitFor();
    await management(true);
    assert.equal(await p.getAttribute('#homeDark','aria-pressed'),'true');
  }
  await p.setViewportSize({width:390,height:844});
  await p.locator('#homeDark').waitFor({state:'hidden'});
  await management(false);
  await p.click('[data-tab=dashboard]');
  await management(true);
  assert.equal(await p.getAttribute('#homeDark','aria-pressed'),'true');
  const guest=await phone(390,'?guest='+randomUUID());
  t.after(()=>guest.close());
  await guest.locator('#guestForm').waitFor();
  assert.equal(await guest.locator('#homeDark').isVisible(),false);
  assert.equal(await guest.locator('body.pc-management').count(),0);
});

test('management shortcuts open the matching list and search only loaded history',async t=>{
  const p=await phone(1366,'',false);
  t.after(()=>p.close());
  await p.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await p.locator('[data-tab=count] .nav-tooltip').isVisible(),true);
  await p.click('#startCatalog');
  await p.click('#sampleBtn');
  await p.click('#results [data-i="0"]');
  await p.fill('#qty-0','5');
  await p.click('#confirm');
  await p.locator('#editor').waitFor({state:'hidden'});
  await p.fill('#quickSearch','abcxyz');
  for(const [metric,filter,count] of [['Done','done',1],['Left','pending',2],['All','',3]]){
    await p.click('[data-tab=dashboard]');
    await p.click('#metric'+metric);
    await p.locator('#count.active').waitFor();
    assert.equal(await p.inputValue('#statusFilter'),filter);
    assert.equal(await p.inputValue('#quickSearch'),'');
    assert.equal(await p.locator('#results [data-i]').count(),count);
    assert.equal(await p.isVisible('#clearFinder'),!!filter);
    if(filter){
      await p.click('#clearFinder');
      assert.equal(await p.inputValue('#statusFilter'),'');
      assert.equal(await p.locator('#results [data-i]').count(),3);
    }
  }
  await p.click('[data-tab=history]');
  await p.fill('#historyQuery','th001');
  assert.equal(await p.locator('#historyRows .item:visible').count(),1);
  await p.fill('#historyQuery','khong co');
  assert.equal(await p.locator('#historyRows .item:visible').count(),0);
  assert.match(await p.innerText('#historyMatches'),/0 \/ 1/);
  await p.fill('#historyQuery','');
  assert.equal(await p.locator('#historyRows .item:visible').count(),1);
  await p.click('[data-tab=dashboard]');
  await p.click('#metricDiff');
  await p.locator('#review.active #nxtFile').waitFor();
});

test('desktop navigation stays within the header with a wider system font',async t=>{
  const p=await phone(1366,'',false);
  t.after(()=>p.close());
  await p.addStyleTag({content:'body.pc-management .app-frame, body.pc-management .app-frame button {font-family:"DejaVu Sans",sans-serif!important}'});
  const dock=p.locator('.header-identity #workspaceDock');
  for(const width of [1920,1536,1366,1280,1260,1024,800]){
    await p.setViewportSize({width,height:840});
    const fits=await dock.evaluate(nav=>{
      const box=nav.getBoundingClientRect();
      return document.documentElement.scrollWidth<=innerWidth+1 && [...nav.querySelectorAll('button')].every(button=>{
        const r=button.getBoundingClientRect();
        return r.left>=box.left-1 && r.right<=box.right+1;
      });
    });
    assert.ok(fits,'Header width '+width);
  }
});

test('desktop header and both progress rows open the selected round without changing counts',async t=>{
  const p=await phone(1366,'',false);
  t.after(()=>p.close());
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.click('[data-tab=export]');
  await p.setInputFiles('#restore',{name:'check.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({items:exampleRounds(),counts:{'base-A':{actual:0,values:[0]}}}))});
  await setupOutside(p,'#roundOpenBoth');
  await p.locator('#otherPhase').waitFor();
  const snapshot=()=>p.evaluate(()=>localStorage.getItem('pharmacount-v1'));
  const before=await snapshot();
  for(const width of [1920,1536,1440,1366,1280,1260,1024,800]){
    await p.setViewportSize({width,height:840});
    const bounds=await p.locator('.header-identity #workspaceDock').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return {fit:el.scrollWidth<=el.clientWidth+1,top:r.top,bottom:r.bottom,
        x:r.x,right:r.right,brand:document.getElementById('brandHome').getBoundingClientRect().right,
        theme:document.getElementById('homeLight').getBoundingClientRect().left};
    });
    assert.ok(bounds.fit,JSON.stringify({width,bounds}));
    if(width>=1260)assert.ok(bounds.x>=bounds.brand && bounds.right<=bounds.theme);
  }
  const inside=p.locator('.phase-line[data-phase="inside"]');
  const outside=p.locator('.phase-line[data-phase="outside"]');
  assert.ok((await inside.boundingBox()).y<(await outside.boundingBox()).y);
  assert.equal(await inside.locator('#sDone').textContent(),'1');
  assert.equal(await outside.locator('#otherLeft').textContent(),'1');
  await p.click('#otherLeft');
  assert.equal(await p.getAttribute('#roundOutside','aria-pressed'),'true');
  assert.equal(await p.inputValue('#statusFilter'),'pending');
  assert.equal(await p.locator('#results [data-i]').count(),1);
  await p.click('[data-tab=dashboard]');
  assert.ok((await inside.boundingBox()).y<(await outside.boundingBox()).y);
  await p.click('#otherDone');
  assert.equal(await p.getAttribute('#roundInside','aria-pressed'),'true');
  assert.equal(await p.inputValue('#statusFilter'),'done');
  assert.equal(await p.locator('#results [data-i]').count(),1);
  await p.click('[data-tab=dashboard]');
  await p.click('#openCount');
  await p.click('#chooseOutside');
  assert.equal(await p.getAttribute('#roundOutside','aria-pressed'),'true');
  assert.equal(await snapshot(),before);
  await p.setViewportSize({width:390,height:844});
  await p.locator('#workspace > #workspaceDock').waitFor();
  assert.equal(await p.locator('#workspaceDock').count(),1);
});
