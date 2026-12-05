# 生成一篇很短的假论文 PDF，用来端到端测试（不含任何真实论文内容）
import sys, fitz
doc = fitz.open()
page = doc.new_page()
y = 72
ZH = len(sys.argv) > 2 and sys.argv[2] == 'zh'
def put(text, size=10, bold=False):
    global y, page
    font = 'china-s' if ZH else 'hebo' if bold else 'helv'
    rect = fitz.Rect(72, y, 540, y + 400)
    h = page.insert_textbox(rect, text, fontsize=size, fontname=font)
    used = 400 - h if h >= 0 else 400
    y += used + 8
    if y > 700:
        page = doc.new_page(); y = 72
if ZH:   # 假中文期刊论文（CNKI 式首页）
    put('基于深度学习的电力系统暂态稳定玩具评估', 16, True)
    put('张三1，李四2', 10)
    put('（1．示例大学 电气工程学院，北京 100000；2．样例研究院，上海 200000）', 8)
    put('摘要：本文研究电力系统暂态稳定评估。用一个小型网络预测故障后的功角轨迹，测试集准确率达到 99.1%。', 9)
    put('关键词：暂态稳定；深度学习；功角预测', 9)
    put('0 引言', 10, True)
    put('电力系统不确定性日益增加，在线运行需要快速的暂态稳定评估。传统时域仿真方法在大系统上速度较慢。', 10)
    put('1 方法', 10, True)
    put('我们在故障后功角轨迹上训练长短期记忆网络，输入窗口为 0.1 s，预测时长为 2 s。', 10)
    put('参考文献', 10, True)
    put('[1] 王五. 暂态稳定分析[J]. 电网技术, 2020, 44(1): 1-8.', 8)
    doc.save(sys.argv[1]); sys.exit(0)
put('A Toy Study of Transient Stability Assessment with Deep Learning', 16, True)
put('Alice Example, Bob Sample', 10)
put('Abstract—This paper studies transient stability assessment (TSA). A small network predicts the rotor angle trajectory after a fault. The accuracy reaches 99.1% on the test set of 2000 samples.', 9)
put('I. INTRODUCTION', 10, True)
put('Power systems face growing uncertainty. Fast transient stability assessment is needed for online operation. Earlier methods rely on time-domain simulation, which is slow for large systems with 39 buses.', 10)
put('II. METHOD', 10, True)
put('We train a long short-term memory network on post-fault rotor angle trajectories. The input window is 0.1 s and the prediction horizon is 2 s.', 10)
put('III. CONCLUSION', 10, True)
put('The toy model is fast. Future work will test larger systems.', 10)
doc.save(sys.argv[1])
