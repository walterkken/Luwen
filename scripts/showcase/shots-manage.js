const { chromium } = require('playwright');
const OUT = process.argv[2] || '/tmp/scshots';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('http://localhost:5178'); await pg.waitForTimeout(1800);
  const main = await pg.evaluate(async () => { const { state } = await import('/js/store.js'); return state.lib.papers.find(p => p.annotated).id; });
  await pg.screenshot({ path: OUT + '/01-library.png' });
  await pg.evaluate(async () => { const { state, render } = await import('/js/store.js'); const pr = state.lib.projects.find(p => p.name === '读论文的方法'); localStorage.setItem('projectView','cards'); const { go } = await import('/js/store.js'); go({ view: 'project', id: pr.id }); });
  await pg.waitForTimeout(800);
  await pg.screenshot({ path: OUT + '/02-cards.png' });
  await pg.evaluate(async (id) => { const { openReader } = await import('/js/actions.js'); openReader(id); }, main);
  await pg.waitForTimeout(1800);
  await pg.click('#rSeg [data-m="en"]'); await pg.waitForTimeout(600);
  await pg.screenshot({ path: OUT + '/g1.png' });
  await pg.click('#rSeg [data-m="both"]'); await pg.waitForTimeout(800);
  await pg.screenshot({ path: OUT + '/03-bilingual.png' });
  await pg.click('#rSeg [data-m="zh"]'); await pg.waitForTimeout(500);
  await pg.screenshot({ path: OUT + '/04-chinese.png' });
  await pg.click('#rSeg [data-m="ann"]'); await pg.waitForTimeout(1800);
  { const f = pg.frames().find(f => f !== pg.mainFrame()); if (f) { await f.evaluate(() => { const h = [...document.querySelectorAll('h2,section')].find(e => /Introduction/.test(e.textContent)); if (h) h.scrollIntoView(); window.scrollBy(0, -70); }); await pg.waitForTimeout(500); } }
  await pg.screenshot({ path: OUT + '/05-annotated.png' });
  const fr = pg.frames().find(f => f !== pg.mainFrame());
  if (fr) { await fr.evaluate(() => { const s = document.querySelector('.overview, #overview, section:last-of-type'); if (s) s.scrollIntoView(); }); await pg.waitForTimeout(500); await pg.screenshot({ path: OUT + '/06-overview.png' }); }
  await pg.goto('http://localhost:5178'); await pg.waitForTimeout(1500);
  await pg.evaluate(async () => { const m = await import('/js/ai-ui.js'); m.maybeOnboardAi && m.maybeOnboardAi(true); }); await pg.waitForTimeout(800);
  await pg.screenshot({ path: OUT + '/07-ai-setup.png' });
  console.log(JSON.stringify(errs));
  await b.close();
})();
