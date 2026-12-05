const { chromium } = require('playwright');
const OUT = '/tmp/scshots';
const PORT = process.argv[2] || '5178', MODE = process.argv[3] || 'main';
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('http://localhost:' + PORT); await pg.waitForTimeout(1800);
  if (MODE === 'import') {
    const id = await pg.evaluate(async () => { const { state } = await import('/js/store.js'); return state.lib.papers[0].id; });
    await pg.evaluate(async (id) => { const { openReader } = await import('/js/actions.js'); openReader(id); }, id);
    await pg.waitForTimeout(1500);
    await pg.screenshot({ path: OUT + '/m-import.png' });
    console.log(JSON.stringify(errs)); await b.close(); return;
  }
  await pg.evaluate(async () => { const { go } = await import('/js/store.js'); go({ view: 'map' }); });
  await pg.waitForTimeout(1500);
  await pg.screenshot({ path: OUT + '/m-map.png' });
  await pg.evaluate(async () => { const { state, go } = await import('/js/store.js'); const pr = state.lib.projects.find(p => p.name === '读论文的方法'); localStorage.setItem('projectView', 'cards'); go({ view: 'project', id: pr.id }); });
  await pg.waitForTimeout(900);
  const cards = await pg.$$('.card'); if (cards[1]) { await cards[1].click(); await pg.waitForTimeout(900); }
  await pg.screenshot({ path: OUT + '/m-cardflip.png' });
  const main = await pg.evaluate(async () => { const { state } = await import('/js/store.js'); return state.lib.papers.find(p => p.annotated).id; });
  await pg.evaluate(async (id) => { const { openReader } = await import('/js/actions.js'); openReader(id); }, main);
  await pg.waitForTimeout(1500);
  await pg.click('#rSeg [data-m="en"]'); await pg.waitForTimeout(800);
  const fr = pg.frames().find(f => f !== pg.mainFrame());
  const select = (phrase) => fr.evaluate((phrase) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) { const i = n.data.indexOf(phrase); if (i >= 0 && n.parentElement.offsetParent) {
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + phrase.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      n.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return true; } }
    return false; }, phrase);
  async function mark(phrase, penSel, note) {
    if (!(await select(phrase))) { console.log('no phrase', phrase); return; }
    await pg.waitForTimeout(300);
    const bar = await fr.$('.lm-bar ' + penSel); if (!bar) { console.log('no bar'); return; }
    await bar.click(); await pg.waitForTimeout(500);
    if (note) {
      const inp = await pg.$('input:focus, textarea:focus') || await pg.$('.modal input, .modal textarea, .dlg input, .dlg textarea');
      if (inp) { await inp.fill(note); await pg.keyboard.press('Enter'); await pg.waitForTimeout(600); } else console.log('no prompt');
    }
  }
  await mark('two puzzles at once', '[data-pen="circle"]');
  await mark('Small errors in a key sentence can quietly change the meaning of a result', '[data-pen="note"]', '关键！我的课题也要防这个');
  await mark('side by side let readers move faster without losing accuracy', '[data-pen="hl"]');
  await mark('Machine translation removes the second puzzle', '[data-pen="wave"]');
  await fr.evaluate(() => { const h = [...document.querySelectorAll('h2')].find(e => /Introduction|INTRODUCTION/.test(e.textContent)); if (h) h.scrollIntoView(); window.scrollBy(0, -60); });
  await pg.waitForTimeout(500);
  await select('readers can no longer see what the authors actually wrote');
  await pg.waitForTimeout(400);
  await pg.screenshot({ path: OUT + '/m-marks.png' });
  await fr.evaluate(() => { getSelection().removeAllRanges(); document.querySelectorAll('.lm-bar').forEach(b => b.remove()); });
  await pg.click('#rCite'); await pg.waitForTimeout(700);
  await pg.screenshot({ path: OUT + '/m-cite.png' });
  console.log(JSON.stringify(errs)); await b.close();
})();
