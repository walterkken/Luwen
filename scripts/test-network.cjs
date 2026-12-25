// 在仓库根目录运行 node scripts/test-network.cjs，需另装 Playwright 和 Chrome。只使用虚构条目。
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
try{
const pg=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'}),fail=[];
pg.on('pageerror',e=>{fail.push(e.message);console.error(e.message)});
await pg.route('**/*',route=>{
 const u=new URL(route.request().url());if(u.origin!=='http://localhost')return route.abort();
 const file=path.resolve('./app/ui','.'+u.pathname);if(!file.startsWith(path.resolve('./app/ui')+path.sep)||!fs.existsSync(file))return route.abort();return route.fulfill({path:file});
});
await pg.addInitScript(()=>{
 const papers=Array.from({length:38},(_,i)=>({id:'paper'+i,title:'演示论文 '+i,year:2020+i%6,authors:['演示作者'+i],keywords:['主题'+(i%6)],localReferences:i&&i<=30?[{id:'paper0',via:'DOI'}]:[],projects:[],tags:[],status:'new'}));
 window.lit={on:()=>{},state:async()=>({settings:{aiSetupDone:true},platform:'win32',library:{papers,areas:[],projects:[],tags:[],journals:{}}})}
});
await pg.goto('http://localhost/index.html');
pg.setDefaultTimeout(3500);
await pg.locator('[data-go="map"]').first().click();
await pg.click('[data-k="ref"]');await pg.waitForTimeout(1200);
console.log('network',await pg.locator('.rn-bar').innerText());
const pos=await pg.evaluate(async()=>{return document.querySelector('#rnCanvas').getBoundingClientRect().toJSON()});
assert(pos.width>100);
await pg.locator('.rn-entry').first().click();await pg.click('#rnFocus');await pg.waitForTimeout(800);
const result=await pg.evaluate(()=>[document.querySelector('.rn-bar').innerText,document.querySelector('#rnInfo h3').innerText,!!document.querySelector('#rnCanvas canvas')]);console.log(result);
assert.equal(result[1],'演示论文 0');assert.equal(result[2],true);
await pg.mouse.move(pos.x+pos.width/2,pos.y+pos.height/2);await pg.waitForTimeout(700);
const titles=pg.locator('.rn-caption');
await titles.first().waitFor();
assert.equal(await titles.count(),30);
const boxes=await pg.locator('.rn-caption, #rnTip').evaluateAll(items=>items.map(el=>el.getBoundingClientRect().toJSON()));
for(const [i,r] of boxes.entries()){
 for(const t of boxes.slice(0,i)){
  assert.ok(r.right<=t.left||t.right<=r.left||r.bottom<=t.top||t.bottom<=r.top,'关联论文标题重叠');
 }
}
await pg.mouse.move(20,20);
await titles.first().waitFor({state:'detached'});
await pg.click('#rnTree');await pg.click('#rnBack');await pg.waitForTimeout(750);assert(await pg.locator('#rnCanvas canvas').count());assert.deepEqual(fail,[]);console.log('PASS')
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
