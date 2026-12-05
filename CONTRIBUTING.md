# 参与开发

欢迎提 issue 和 PR。提交前请跑 `npm test`。

## 约定

- 业务逻辑放 `app/lib/`，界面放 `app/ui/js/`；界面只通过 `api.js`（Electron 里是 `window.lit`）访问后端。新增后端接口时，三处一起改：`app/main.js`（handle）、`app/preload.js`（names）、`scripts/preview-server.js`（API）。
- 不提交任何密钥、个人路径、论文 PDF 或译文。测试和截图用 `scripts/demo-library.js` 生成的虚构数据。
- 注释和界面文字用中文；变量名用英文。

## 加一个新的 AI 工具

只改 `app/lib/ai/registry.js`：在 `TOOLS` 里加一项。

```js
{
  id: 'my-cli', name: 'My CLI', vendor: '某公司', kind: 'cli',
  bins: ['mycli'],                       // 在 PATH 里找的程序名
  extraPaths: [],                        // 额外的固定安装位置
  login: '在终端运行 mycli login',        // 测试失败时给用户的提示
  build: ({ system, prompt, model, tmp }) => ({ args: ['--print', '--json'], stdin: prompt }),
  parse: (stdout, job) => JSON.parse(stdout).text,
}
```

原则：调用工具**官方的非交互模式**；关掉它的文件/命令/联网工具；不读取它的登录凭据；提示词走标准输入。然后把 id 加进 `DEFAULT_ORDER`。

## 加一个翻译引擎

在 `app/lib/translate.js` 的 `ENGINES` 里加一个 `async (texts, opts) => string[]`，并在 `ENGINE_NAMES`、`app/ui/js/settings-view.js` 的 `ENGINES` 里登记。

## 加一个文献库视图

参考 `app/ui/js/mindmap.js`：导出 `xxxToolbar()`、`bindXxxToolbar(tb)`、`renderXxx(view)`，在 `main.js` 的 `renderLibrary()` 里按 `state.route.view` 分发，在 `sidebar.js` 里加入口。

## 许可与贡献

路文 Luwen 采用 PolyForm Noncommercial 1.0.0（个人/非商业免费，商用需付费授权，见 [COMMERCIAL.md](COMMERCIAL.md)）；`python/` 文件夹采用 AGPL-3.0。提交 Pull Request 即表示你同意：你的贡献按上述许可发布，并且作者可以把它包含在 路文 Luwen 的商业授权版本里。
