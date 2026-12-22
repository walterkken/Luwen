// 打包进 app/ui/vendor/graph-kit.js 的内容：Gephi 用的 ForceAtlas2 布局、Louvain 社群发现、防重叠（graphology 的 MIT 实现）。
// 改了依赖版本后运行 npm run build:vendor 重新生成。
export { UndirectedGraph } from 'graphology';
export { default as forceAtlas2 } from 'graphology-layout-forceatlas2';
export { default as noverlap } from 'graphology-layout-noverlap';
export { default as louvain } from 'graphology-communities-louvain';
