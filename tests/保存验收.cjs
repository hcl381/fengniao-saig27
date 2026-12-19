'use strict'
// 第 27 题本机保存验收：编辑、核对结果和撤销记录刷新后仍在；清除后恢复默认；不同浏览器互不可见；不发外部请求。
// 运行：node tests/保存验收.cjs [网址]，默认打开仓库根目录 index.html。
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('playwright')
const url=process.argv[2]||'file://'+path.resolve(__dirname,'../index.html')

;(async()=>{
 const browser=await chromium.launch(),ctx=await browser.newContext({viewport:{width:1440,height:900}}),page=await ctx.newPage()
 const errs=[],requests=[],host=url.startsWith('http')?new URL(url).host:''
 page.on('pageerror',e=>errs.push(e.message))
 page.on('request',r=>{let u=r.url();if(!u.startsWith('file:')&&!u.startsWith('data:')&&!(host&&new URL(u).host===host))requests.push(u)})
 page.on('dialog',d=>d.accept())
 let pass=0,total=0
 const t=async(name,fn)=>{total++;try{await fn();pass++;console.log('✓',name)}catch(e){console.log('✗',name,e.message)}}
 const state=()=>page.evaluate(()=>({name:$('name').value,title:$('title').textContent,badge:$('badge').textContent,undo:!$('undo').disabled,p1:q.rows[0][8],rows:q.rows.length,saved:$('saved').textContent,kind}))

 await page.goto(url);await page.evaluate(()=>localStorage.clear());await page.reload()
 const tag='保存验收 '+Date.now().toString(36)
 await t('首次打开为默认 B 场，页脚说明只存本机',async()=>{let s=await state();assert.equal(s.kind,'b');assert.match(s.saved,/已自动保存在本机浏览器 .*不上传/)})
 await t('模拟五处并核对后刷新，结果仍是 5 处主要问题，撤销可用',async()=>{
  await page.fill('#name',tag);await page.getByText('◇ 模拟五处错漏').click()
  let s=await state();assert.equal(s.title,'核对结果 · 5 处主要问题')
  await page.reload();s=await state()
  assert.equal(s.name,tag);assert.equal(s.title,'核对结果 · 5 处主要问题');assert.equal(s.badge,'发现差异');assert.ok(s.undo)
  assert.equal(await page.locator('.bad').count(),4)})
 await t('手改单价刷新后仍在',async()=>{
  await page.fill('#r0-8','166.00');await page.reload();let s=await state();assert.equal(s.p1,'166.00');assert.equal(s.badge,'待重核')})
 await t('刷新后仍可连续撤销到模拟前',async()=>{
  await page.click('#undo');await page.reload();assert.equal((await state()).p1,'150.00')
  await page.click('#undo');let s=await state();assert.equal(s.rows,4);assert.equal(s.p1,'160.00')})
 await t('另一个浏览器看不到这份报价',async()=>{
  let c2=await browser.newContext(),p2=await c2.newPage();await p2.goto(url)
  assert.notEqual(await p2.evaluate(()=>$('name').value),tag);await c2.close()})
 await t('清除本机记录后恢复默认样例，刷新不再出现',async()=>{
  await page.getByText('清除本机记录').click();await page.reload();let s=await state()
  assert.notEqual(s.name,tag);assert.equal(s.kind,'b');assert.equal(s.title,'核对结果');assert.ok(!s.undo)})
 await browser.close()
 console.log(`\n保存 ${pass}/${total}`,errs.length?'页面错误 '+JSON.stringify(errs):'无页面错误',requests.length?'外部请求 '+JSON.stringify(requests):'无外部请求')
 process.exit(pass===total&&!errs.length&&!requests.length?0:1)
})()
