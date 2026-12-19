'use strict'
// 第 27 题 V3 核对引擎验收：方案 3.5 节情形矩阵 + Gemini 兜底边界 + V1 样例回归。
// 运行：node tests/核对验收.cjs [网址]，默认打开仓库根目录 index.html。
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('playwright')
const url=process.argv[2]||'file://'+path.resolve(__dirname,'../index.html')

// 每个情形：样例、在待审报价 q 上的改法（在页面里执行的函数体）、期望的主要问题与连带金额（标题+定位格）
const cases=[
 ['原样单','b','',[],[]],
 ['只改单据税率 6 → 3','b',"q.t[0]='3'",['税率不符@t0'],['税额@t2']],
 ['只改大写一个字','b',"q.t[4]=q.t[4].replace('捌角','玖角')",['大小写不符@t4'],[]],
 ['只改含税小写为 6921.90','b',"q.t[3]='6921.90'",['含税合计不符@t3'],['人民币大写@t4']],
 ['大小写一起改成 6921.90','b',"q.t[3]='6921.90';q.t[4]=cn(692190n)",['含税合计不符@t3'],[]],
 ['只改 P01 行金额为 3480','b',"q.rows[0][9]='3480.00'",['行金额算错@r0-9'],['未税合计@t1']],
 ['只改未税合计为 6350','b',"q.t[1]='6350.00'",['未税合计不符@t1'],['税额@t2','含税合计@t3']],
 ['只改 P03 数量为 50','b',"q.rows[2][7]='50'",['数量不符@r2-7'],['行金额@r2-9']],
 ['只改 P03 编码为 chair1','b',"q.rows[2][2]='chair1'",['编码不符@r2-2'],[]],
 ['删除 P04','b',"q.rows.pop()",['漏项@'],['未税合计@t1']],
 ['复制 P04','b',"q.rows.push(clone(q.rows[3]))",['重复@r4-0'],['未税合计@t1']],
 ['五处','b',"q.rows.pop();q.rows[2][7]='50';q.rows[1][5]='5';q.rows[0][8]='150.00';q.t[0]='3'",
  ['未税单价不符@r0-8','宽不符@r1-5','数量不符@r2-7','漏项@','税率不符@t0'],['行金额@r0-9','行金额@r1-9','行金额@r2-9','未税合计@t1','税额@t2']],
 ['五处后点重算金额','b',"q.rows.pop();q.rows[2][7]='50';q.rows[1][5]='5';q.rows[0][8]='150.00';q.t[0]='3';fill(q)",
  ['未税单价不符@r0-8','宽不符@r1-5','数量不符@r2-7','漏项@','税率不符@t0'],[]],
 ['删 P04 再把未税改成 6180','b',"q.rows.pop();q.t[1]='6180.00'",['漏项@'],['税额@t2','含税合计@t3']],
 ['改 P01 单价再把行金额改成 3700','b',"q.rows[0][8]='150.00';q.rows[0][9]='3700.00'",['未税单价不符@r0-8','行金额算错@r0-9'],['未税合计@t1']],
 ['A 场：删 P06，复制 P07','a',"q.rows.splice(5,1);q.rows.push(clone(q.rows[5]))",['漏项@','重复@r6-0'],[]],
 // Gemini 兜底边界
 ['行金额清空','b',"q.rows[1][9]=''",['行金额缺失@r1-9'],[]],
 ['行金额非法且未税也清空','b',"q.rows[1][9]='abc';q.t[1]=''",['行金额无效@r1-9','未税合计缺失@t1'],[]],
 ['税额与含税同时清空','b',"q.t[2]='';q.t[3]=''",['税额缺失@t2','含税合计缺失@t3'],[]],
 ['含税与大写同时清空','b',"q.t[3]='';q.t[4]=''",['含税合计缺失@t3','人民币大写缺失@t4'],[]],
 ['只清空大写','b',"q.t[4]=''",['人民币大写缺失@t4'],[]],
 ['未知点位且金额自相矛盾','b',"q.rows.push(['P09','加项','x','x','张','','','1','10.00','99.00'])",['未知点位@r4-0','行金额算错@r4-9'],['未税合计@t1']],
 ['数量清空（不再重复报无法计价）','b',"q.rows[2][7]=''",['数量不符@r2-7'],[]],
 ['税率非法只报一条','b',"q.t[0]='abc'",['税率无效@t0'],[]],
 ['P01 单位 ㎡ 改成把（不多报宽高）','b',"q.rows[0][4]='把';q.rows[0][5]='';q.rows[0][6]=''",['计价单位不符@r0-4'],['行金额@r0-9']],
 ['删光全部行','b',"q.rows=[]",['漏项@','漏项@','漏项@','漏项@'],['未税合计@t1']],
 ['未税写千分位 6,530.00 视为相符','b',"q.t[1]='6,530.00'",[],[]],
 ['未税填 abc 报无效','b',"q.t[1]='abc'",['未税合计无效@t1'],[]],
 ['改点位号（已知报两条）','b',"q.rows[3][0]='P05'",['漏项@','未知点位@r3-0'],[]],
]
const demos=[
 ['B 场模拟五处','b','模拟五处错漏',5,5],
 ['A 场模拟一漏一重','a','模拟一漏一重',2,0],
 ['书友会模拟五处（V1 回归）','book','模拟五处错漏',5,4],
 ['双入口一漏一重（V1 回归）','gate','模拟一漏一重',2,0],
]
const tag=e=>e.title+'@'+(e.title==='漏项'?'':e.id||'')
;(async()=>{
 const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:900}})
 const errs=[];page.on('pageerror',e=>errs.push(String(e)));page.on('console',m=>m.type()==='error'&&errs.push(m.text()))
 const requests=[];page.on('request',r=>!r.url().startsWith('file:')&&!r.url().startsWith('data:')&&requests.push(r.url()))
 page.on('dialog',d=>d.accept())
 await page.goto(url)
 // 默认样例与金额
 const head=await page.evaluate(()=>({kind,name:$('name').value,t:q.t,rows:q.rows.map(r=>r[9])}))
 assert.equal(head.kind,'b');assert.equal(head.name,'新品发布会')
 assert.deepEqual(head.t,['6','6530.00','391.80','6921.80','人民币陆仟玖佰贰拾壹元捌角整'])
 assert.deepEqual(head.rows,['3840.00','1440.00','900.00','350.00'])
 let pass=0
 for(const [name,k,mut,wantMain,wantTie] of cases){
  const got=await page.evaluate(([k,mut])=>{changed=false;load(k);if(mut)new Function(mut)();review();return errors.map(e=>({...e}))},[k,mut])
  const m=got.filter(e=>!e.tie).map(tag),t=got.filter(e=>e.tie).map(tag)
  try{assert.deepEqual(m.slice().sort(),wantMain.slice().sort());assert.deepEqual(t.slice().sort(),wantTie.slice().sort());pass++;console.log('✓',name,'主要',m.length,'连带',t.length)}
  catch(e){console.log('✗',name,'\n  主要',JSON.stringify(got.filter(e=>!e.tie).map(e=>tag(e)+' '+e.msg)),'\n  连带',JSON.stringify(got.filter(e=>e.tie).map(e=>tag(e)+' '+e.msg)))}
 }
 // 模拟按钮：通过界面点击，检查标题、结论句和红框数量
 for(const [name,k,label,m,t] of demos){
  await page.evaluate(k=>{changed=false;load(k)},k)
  await page.getByRole('button',{name:'◇ '+label}).click()
  const r=await page.evaluate(()=>({m:errors.filter(e=>!e.tie).length,t:errors.filter(e=>e.tie).length,title:$('title').textContent,lead:document.querySelector('.lead')?.textContent,bad:document.querySelectorAll('.bad').length}))
  const ok=r.m===m&&r.t===t&&r.title==='核对结果 · '+m+' 处主要问题'
  ok&&pass++;console.log(ok?'✓':'✗',name,JSON.stringify(r))
 }
 // B 场五处的结论句与金额卡
 await page.evaluate(()=>{changed=false;load('b');demo()})
 const lead=await page.locator('.lead').textContent()
 assert.equal(lead,'5 处主要问题 · 另有 5 处金额未随之更新 · 按明细重算较应报少 1,205.30 元')
 const cards=await page.locator('.card .money').allTextContents()
 assert.deepEqual(cards,['¥ 6,921.80','¥ 5,716.50','¥ 6,921.80'])
 // 撤销栈带上样例标识；修复后复核通过；改约定税率 3%
 await page.getByRole('button',{name:'按依据修复'}).click()
 await page.getByRole('button',{name:'核对报价'}).click()
 assert.equal(await page.locator('#title').textContent(),'✓ 核对通过')
 await page.evaluate(()=>{load('a')});await page.evaluate(()=>{save();kind='';back()})
 assert.equal(await page.evaluate(()=>kind),'a')
 const r3=await page.evaluate(()=>{changed=false;load('b');switchTo(true);a.t[0]='3';generate();return q.t})
 assert.deepEqual(r3,['3','6530.00','195.90','6725.90','人民币陆仟柒佰贰拾伍元玖角整'])
 const ra=await page.evaluate(()=>{changed=false;load('a');return q.t})
 assert.deepEqual(ra,['6','1220.00','73.20','1293.20','人民币壹仟贰佰玖拾叁元贰角整'])
 // 从空白开始：依据残缺时不误判连带
 const blank=await page.evaluate(()=>{changed=false;load('new');switchTo(false);q.t=['6','','','','']; review();return errors.map(e=>(e.tie?'连带 ':'')+e.title)})
 assert.ok(blank.length&&blank.every(x=>!x.startsWith('连带')),JSON.stringify(blank))
 // 单位补齐
 assert.ok(await page.evaluate(()=>['座','面','台'].every(u=>units.includes(u))))
 // 改了依据点位后模拟按钮隐藏
 const hidden=await page.evaluate(()=>{changed=false;load('b');a.rows[0][0]='X1';render();return !document.body.innerText.includes('模拟五处错漏')})
 assert.ok(hidden)
 const total=cases.length+demos.length
 console.log(`\n情形 ${pass}/${total}`,errs.length?'页面错误 '+JSON.stringify(errs):'无页面错误',requests.length?'外部请求 '+JSON.stringify(requests):'无外部请求')
 await browser.close()
 process.exit(pass===total&&!errs.length?0:1)
})().catch(e=>{console.error(e);process.exit(1)})
