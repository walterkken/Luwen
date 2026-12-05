# python/ —— PDF 解析组件（AGPL-3.0）

这个文件夹里的脚本（extract.py、frontpage.py、pdftool.py、parse_mineru.py）调用 [PyMuPDF](https://github.com/pymupdf/PyMuPDF)，PyMuPDF 采用 AGPL-3.0 许可，所以**这个文件夹单独以 AGPL-3.0 发布**（见本目录 [LICENSE](LICENSE)）。

安装包里的 `pdftool/litreader-pdf` 就是用 PyInstaller 把这里的脚本和 PyMuPDF 打包成的独立程序。路文 Luwen 主程序只通过命令行调用它，二者是互相独立的程序。它的完整源码就是本文件夹，构建命令见仓库根目录 `package.json` 里的 `build:py`。

仓库其余部分（app/ 等）采用 PolyForm Noncommercial 1.0.0，见根目录 LICENSE。
