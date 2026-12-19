'use strict'
// 第 27 题 P1 导入验收：四份 V9.1 成品 + 自造混合测例 + 六种坏文件。
// 运行：node tests/导入验收.cjs [网址]
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('playwright')
const root=path.resolve(__dirname,'..')
const url=process.argv[2]||'file://'+root+'/index.html'
const v9=__dirname+'/V9.1/'
const fx=__dirname+'/导入测例/'
;(async()=>{
 const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:900}})
 const errs=[];page.on('pageerror',e=>errs.push(String(e)))
 const requests=[];page.on('request',r=>!/^(file|data|blob):/.test(r.url())&&requests.push(r.url()))
 page.on('dialog',d=>d.accept())
 await page.goto(url)
 const pick=async f=>{await page.setInputFiles('#file',f);await page.waitForSelector('#dlg[open]')}
 const builtIn=await page.evaluate(()=>({b:fill({rows:clone(SAMPLES.b.rows),t:['6']}),a:fill({rows:clone(SAMPLES.a.rows),t:['6']})}))
 let n=0
 for(const [dir,k,name,rows,total] of [['公网布局版-B-新品发布会','b','新品发布会',4,'6,530.00'],['Windows实景版-B-新品发布会','b','新品发布会',4,'6,530.00'],['公网布局版-A-室内读书交流会','a','室内读书交流会',7,'1,220.00'],['Windows实景版-A-室内读书交流会','a','室内读书交流会',7,'1,220.00']]){
  await page.evaluate(()=>{changed=false;load('gate')})
  await pick(v9+dir+'/03-物料清单与报价.xlsx')
  const text=await page.locator('#dlgBody').innerText()
  assert.ok(text.includes(name)&&text.includes(rows+' 行')&&text.includes(total)&&text.includes('27 独立复算 '+rows+' 行，全部与蜂鸟智布一致'),text)
  await page.getByRole('button',{name:'确认导入'}).click()
  const got=await page.evaluate(()=>({name:$('name').value,a,q,src:$('src').textContent}))
  assert.equal(got.name,name);assert.deepEqual(got.a,builtIn[k],dir+' 与内置样例逐格不一致');assert.deepEqual(got.q,builtIn[k])
  assert.ok(got.src.startsWith('导入自蜂鸟智布'))
  await page.getByRole('button',{name:'核对报价'}).click()
  assert.equal(await page.locator('#title').textContent(),'✓ 核对通过');n++;console.log('✓',dir,'与内置样例逐格一致，首次核对 0 问题')
 }
 // 混合测例：标题含斜杠和 &，自定义面积乘件数、长度、整项、宽 × 高
 await pick(fx+'ok-mix.xlsx');await page.locator('#dlgRate').fill('3');await page.getByRole('button',{name:'确认导入'}).click()
 const mix=await page.evaluate(()=>({name:$('name').value,a}))
 assert.equal(mix.name,'A/B 联合 & 发布')
 assert.deepEqual(mix.a.rows.map(r=>r.slice(2,10).join('|')),[
  'stage1|主舞台_1 · 模块地台|㎡|6|4|1|120.00|2880.00','wall1|合影墙_1 · 喷绘 & 桁架|㎡|3|2.5|1|66.60|499.50','mat1|地毯_1 · 拼接地毯|㎡|1.5|1.5|3|12.35|83.36',
  'rope1|隔离带_1 · 伸缩带|米|2.5||4|8.80|88.00','sound1|音响套装_1 · 租赁|项|||1|800.00|800.00','chair2|宴会椅_1 · 金属|把|||24|13.50|324.00'])
 assert.deepEqual(mix.a.t,['3','4674.86','140.25','4815.11','人民币肆仟捌佰壹拾伍元壹角壹分'])
 await page.getByRole('button',{name:'核对报价'}).click();assert.equal(await page.locator('#title').textContent(),'✓ 核对通过');n++;console.log('✓ 混合测例映射与 3% 税额正确')
 // 撤销回到导入前
 await page.getByRole('button',{name:'撤销'}).click()
 assert.equal(await page.evaluate(()=>q.t[1]),'1220.00');n++;console.log('✓ 撤销回到导入前')
 // 坏文件：全部拒收，当前工作不变
 for(const [f,word] of [['bad-deflate.xlsx','另存'],['bad-csv.xlsx','另存'],['bad-old.xlsx','旧版'],['bad-pending.xlsx','待询价'],['bad-cut.xlsx',''],['bad-amount.xlsx','不一致']]){
  const before=await page.evaluate(()=>JSON.stringify([a,q,$('name').value]))
  await pick(fx+f)
  const text=await page.locator('#dlgBody').innerText(),ok=await page.locator('#dlgOk').isHidden()
  await page.getByRole('button',{name:'取消'}).click()
  const after=await page.evaluate(()=>JSON.stringify([a,q,$('name').value]))
  const pass=ok&&text.includes('未能导入')&&text.includes(word)&&before===after
  pass&&n++;console.log(pass?'✓':'✗',f,text.replace(/\s+/g,' '))
 }
 // 取消正常文件也不改当前工作；税率非法不接收
 const before=await page.evaluate(()=>JSON.stringify([a,q]))
 await pick(v9+'公网布局版-B-新品发布会/03-物料清单与报价.xlsx');await page.locator('#dlgRate').fill('abc');await page.getByRole('button',{name:'确认导入'}).click()
 assert.ok(await page.locator('#dlg[open]').count());await page.getByRole('button',{name:'取消'}).click()
 assert.equal(await page.evaluate(()=>JSON.stringify([a,q])),before);n++;console.log('✓ 税率非法不接收，取消保留当前工作')
 console.log(`\n导入 ${n}/13`,errs.length?'页面错误 '+JSON.stringify(errs):'无页面错误',requests.length?'外部请求 '+JSON.stringify(requests):'无外部请求')
 await browser.close();process.exit(n===13&&!errs.length&&!requests.length?0:1)
})().catch(e=>{console.error(e);process.exit(1)})
