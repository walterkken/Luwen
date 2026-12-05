"""LitReader 打包版的 PDF 解析入口（PyInstaller 冻结成单个可执行程序，用户不用装 Python）。

  litreader-pdf extract   <pdf> <outDir>   全文解析（同 extract.py）
  litreader-pdf frontpage <pdf> <outDir>   只扫首页（同 frontpage.py）
  litreader-pdf --version
"""
import json
import sys

import extract
import frontpage


def main(argv):
    if len(argv) >= 1 and argv[0] == '--version':
        import pymupdf
        print('litreader-pdf, PyMuPDF', pymupdf.VersionBind)
        return 0
    if len(argv) < 3 or argv[0] not in ('extract', 'frontpage'):
        print(__doc__)
        return 1
    cmd, pdf, out = argv[0], argv[1], argv[2]
    if cmd == 'extract':
        m = extract.extract(pdf, out)['meta']
        print(json.dumps({'ok': True, 'title': m['title'], 'doi': m['doi'], 'paras': m['n_para'],
                          'figs': m['n_fig'], 'tables': m['n_table']}, ensure_ascii=False))
    else:
        r = frontpage.main(pdf, out)
        print(json.dumps({'ok': True, 'title': r['meta']['title'], 'doi': r['meta']['doi']}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main(sys.argv[1:]))
