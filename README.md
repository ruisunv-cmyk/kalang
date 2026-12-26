# kalang.space — Happy Birthday 家琅!

一页「成人手绘 · 现代设计杂志」风格的图解静物专题：**《吹灭之前 / Before the Blow》**，副题「一张桌子上的三十一岁，图解 5 件小事」，发布在 **https://kalang.space**。

整张页面就是一页杂志：上方报头（家琅特辑 / No. 31 / BEFORE THE BLOW / 2026 · 冬），左边 2/3 是一幅手绘水粉静物（蛋糕、火柴盒、六支蜡烛、玻璃杯、威尼斯明信片、窗外的月亮），右边 1/3 是编号 01–05 的图解注释栏，页脚是页码与幕名。**交互就是这本特辑的目录**：

0. **01 火柴** — 擦一根火柴，火柴走到每支蜡烛前逐一点燃；整页从冷调「日版」油墨切换成暖调「夜版」油墨（同一张画，两套墨色）。
1. **02 许愿** — 烛火亮起，画面左上角浮出一句手写旁注「好了吗？」，点「许好了」继续。
2. **03 吹灭** — 对着麦克风吹气（或点按钮、点烛火、按空格），火苗先被压弯再熄灭，升起六缕烟，星屑从桌面往上飘；随后明信片从桌面「抽出来」展开成整页跨页。
3. **04 明信片** — 跨页右侧是 14,700 个油墨点印成的照片（`memory.jpg`，威尼斯镜厅自拍）：油墨点先散开再自己走回原位，用手拨一拨会散开、停手后弹簧物理慢慢复原。
4. **05 尾注** — 封底是生日祝福与版权页式的「刊名 / 期号 / 印数 / 油墨 / 纸张」，以及「再看一遍 ↺」。

## 技术

- 静物插画为纯静态 SVG（`viewBox 0 0 900 620`），日/夜两套油墨由 CSS 变量驱动，`body.night` 整体换墨并有 0.9s 过渡；火焰闪烁、吹弯、烟雾（`stroke-dashoffset`）、星星闪烁、月光与暖光池（`mix-blend-mode: screen`）均为 CSS 动画。
- 照片为 Canvas 2D 油墨点：采样成 105×140 网格、每通道 3 bit 色阶分桶后 `fillRect` 绘制；弹簧物理（K=34, C=8.6）负责散开/复位，指针斥力负责「拨一拨」，DPR ≤ 2，尊重 `prefers-reduced-motion`。
- 音效为 Web Audio 合成（擦火柴、点燃、吹气、翻页），报头右侧可开关。
- 字体按用字子集化：Noto Serif SC（400/800）、Noto Sans SC（400/500）、Fraunces（500 + italic）、Space Mono（400/700）。
- 无运行时依赖（`dependencies` 为空），`vite build` 产出约 42 kB HTML + 22 kB CSS + 17 kB JS。

## 本地运行

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产物输出到 dist/
npm run preview
```

## 部署

推送到 `main` 分支后，`.github/workflows/deploy.yml` 会自动 `npm ci && npm run build`，并把 `dist/` 发布到 GitHub Pages；`public/CNAME` 会把站点绑定到自定义域名 `kalang.space`。

## 目录

```
index.html                 页面骨架：报头、静物 SVG、图解注释栏、跨页、封底
src/style.css              全部样式（日/夜油墨变量、版式、动画、响应式）
src/main.js                状态机：点火 / 许愿 / 吹灭 / 彩蛋 / 封底，麦克风检测，星屑
src/photo.js               InkPhoto：油墨点照片（采样、分桶、弹簧、指针斥力）
src/sound.js               Sound：Web Audio 合成音效
public/assets/             照片与子集化字体
```

## 版本

- `v1` — 黑金电影感 · 英文终章（tag `v1`）
- `v2` — 可爱版 · 海盐蓝 + 奶油黄（tag `v2`）
- `v3` — 奇想绘本版 Whimsical Storybook Art（tag `v3`）
- 当前 `main` — 《吹灭之前》Before the Blow：一页图解静物专题，手绘水粉 + 彩色铅笔颗粒 + 双色套印；配色为纸白 `#f4efe4` / 墨 `#1b1b1b` / 番茄红 `#e2542f` / 橄榄绿 `#6b7a4b` / 黄油 `#e3b23c`，夜版底 `#1b2622`。
