#!/usr/bin/env node
// 界面代码不经过打包，直接以 ES 模块加载；第三方图算法先在这里打成一个文件，连同各自的许可证放进 app/ui/vendor/。
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..', '..');
const out = path.join(root, 'app', 'ui', 'vendor');
const r = esbuild.buildSync({
  entryPoints: [path.join(__dirname, 'graph-kit.mjs')], outfile: path.join(out, 'graph-kit.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2020', metafile: true, legalComments: 'none',
  banner: { js: '/* graphology 及 ForceAtlas2 / Louvain / noverlap，MIT 许可，全文见 graph-kit.LICENSES.txt。由 scripts/vendor/build.js 生成，不要手改。 */' },
});
const pkgs = [...new Set(Object.keys(r.metafile.inputs).map(f => (f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//) || [])[1]).filter(Boolean))].sort();
const text = pkgs.map(n => {
  const dir = path.join(root, 'node_modules', n);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const lic = fs.readdirSync(dir).find(f => /^licen[sc]e/i.test(f));
  if (!lic) throw new Error(n + ' 没有许可证文件');
  return `${pkg.name} ${pkg.version} (${pkg.license})\n${'-'.repeat(60)}\n${fs.readFileSync(path.join(dir, lic), 'utf8').trim()}\n`;
}).join('\n\n');
fs.writeFileSync(path.join(out, 'graph-kit.LICENSES.txt'), text);
console.log('graph-kit.js：', pkgs.join('、'));
