# kalang.space — Happy Birthday 家琅!

一本会自己站起来的立体书：**《月亮立体书 / The Moonlit Pop-up》**，献给家琅的三十一岁，发布在 **https://kalang.space**。

首屏是合着的布面精装书——午夜蓝布面、烫金书名、书脊压着月牙和「31」、一条垂下的朱红书签丝带；鼠标移上去书会微微歪头，书签跟着晃。点书签，封面绕书脊掀开，先露出星图环衬（藏书票「Ex Libris · 家琅」与星群「家琅!」），然后纸雕从书脊里弹起来：

0. **环衬 · 扉页** — 左页是星图环衬：星图环、连线的「家琅座」、藏书票「家琅特辑 · No. 31」；右页是扉页，月牙纸雕立起来，点「翻开第一页」。
1. **第一跨页 · 许愿** — 纸雕小山（三层）、大月亮、柏树、纸雕蛋糕与六支纸蜡烛从书脊里立起来；擦一根火柴逐支点亮；许愿；吹气（按钮 / 麦克风 / 空格）时火苗先向后倒再熄灭，升起六缕烟，页顶弹出一串纸星星。
2. **第二跨页 · 彩蛋** — 整页是一扇镂空纸窗：百叶窗扇向两侧打开，窗洞里的星尘（14,700 个油墨点）慢慢汇成威尼斯合照；手放上去拨一拨，星尘散开，又落回原位。
3. **第三跨页 · 终章** — 立体贺卡式花环（叶片、浆果、蝴蝶结）立起来，中间是手写祝福与「再翻一遍 ↺」。

## 技术

- 纯 CSS 3D 的立体书：`perspective` 舞台 → `preserve-3d` 书壳 → 封面 `rotateY(-180deg)` 绕书脊掀开 → 翻页纸 `rotateY(0 → -180deg)` 带卷起阴影与纸面高光扫过；合上时露出纸页侧边，打开时露出布面书壳。
- 纸雕：每层 `.pop` 以 `rotateX(86deg) scaleY(.06)` → `rotateX(0) scaleY(1)` 从折线立起（弹性缓动 + 分层延迟 + 投影），并随鼠标做 `--depth` 像素级错位（前后层视差）。
- 星尘照片复用 Canvas 2D 油墨点引擎（`src/photo.js`）：`memory.jpg` 采样 105×140 = 14,700 点、3 bit 分桶、弹簧复位与指针斥力，画在透明画布上叠进窗洞的夜空。
- 音效为 Web Audio 合成（擦火柴、点燃、吹气、翻纸），报头右侧可开关；空格 / 回车 = 主要动作，→ = 翻页。
- 字体按用字子集化：Ma Shan Zheng（标题）、LXGW WenKai 400/500（正文）、Fraunces Italic（英文小标）、Space Mono（小标签）。
- 无运行时依赖（`dependencies` 为空）。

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
index.html                 立体书骨架：封面、环衬、四个跨页、翻页纸、纸雕 SVG
src/style.css              全部样式：3D 书、翻页、纸雕层、纸纹、烫金、响应式
src/main.js                状态机：翻开 / 翻页 / 点蜡烛 / 许愿 / 吹灭 / 星尘 / 再翻一遍
src/photo.js               InkPhoto：油墨点照片（采样、分桶、弹簧、指针斥力）
src/sound.js               Sound：Web Audio 合成音效
public/assets/             照片与子集化字体
```

## 版本

- `v1` — 黑金电影感 · 英文终章（tag `v1`）
- `v2` — 可爱版 · 海盐蓝 + 奶油黄（tag `v2`）
- `v3` — 奇想绘本版 Whimsical Storybook Art（tag `v3`）
- `v4` — 《吹灭之前》Before the Blow 图解静物专题（tag `v4`）
- 当前 `main` — 《月亮立体书》The Moonlit Pop-up：午夜蓝 `#1b2a4a` / 奶油纸 `#f4e9d3` / 朱红 `#d9553f` / 金盏黄 `#f0b64a` / 鼠尾草 `#8fae8b`。
