# kalang.space — Happy Birthday 家琅!

一片蔚蓝的夜空，一颗会跟着你走的星星：**《今晚，你有一颗星 / Tonight, You Have a Star》**，献给家琅的三十一岁，发布在 **https://kalang.space**。

打开只有一整片由深靛天顶过渡到明亮地平线的暮色蓝，和一颗带细长星芒的暖白星——鼠标（或手指）划过，它带着星屑跟过来；停久了，它自己慢慢飘回原位。点一下：

1. **夜空 · 一颗变三十一** — 一圈光扫过天空，一颗星绽成三十一颗，晃悠悠落成歪歪的星座「31」；最亮的那颗松手，变成流星坠向屏幕下方，金色闪光里交给下一个场景。
2. **蛋糕（第一版的黑金蛋糕）** — 星尘聚成黑金双层蛋糕，数字蜡烛「3」「1」和四支细蜡烛依次点亮；把光标靠近蛋糕，星尘会跟着你；深吸一口气（或轻点 / 空格）吹灭，火苗先向后倒、再冒烟，随后灯光暗下。
3. **金色威尼斯（第一版的粒子照片）** — 一点星火在照片里炸开，金色粒子慢慢汇成威尼斯的合照；终章时可以用手拨散，再落回原位。终章里照片微微上移收小，下面逐行写出祝福：「三十一岁，愿往后的每一年，你都比昨天更自由，更快乐。而我，还想和你一起，把这个世界慢慢看遍。HAPPY BIRTHDAY, 家琅」——诗行用金箔渐变 + 细碎星粒与闪烁星芒（`background-clip: text`），底部只留一个圆形回放图标按钮。
4. **回到夜空** — 祝福之后点「把星星放回夜空」，三十一颗星回到蔚蓝里排成「31」，留一句星尘金字的「今晚的星星，都记得你许的愿。」（霞鹜文楷 500 + 金箔渐变 + 奶糖般的星粒与四角小星 + 扫光与闪烁，两侧各一颗陪衬的小星）和带金色回转图标的「再点一次」。

## 技术

- **开场 `src/sky.js`**：Canvas 2D 手写场景——预渲染光晕 / 星芒（四根针状主芒 + 四根斜向小芒 + 白色星核）/ 星尘三张精灵图，另有 160 余颗远星与一条斜向星尘带；单星用弹簧（K=22, C=6.6）跟随指针、自动回巢；点击后 31 颗星按网格坐标（「3」19 颗 +「1」10 颗 + 2 颗飘星）沿二次贝塞尔弧线飞出、带回弹落位；流星沿三次贝塞尔坠落，落点触发 DOM 金色闪光并交给 WebGL。
- **蛋糕与金色威尼斯 `src/scene/`**：原样复用第一版的 Three.js 场景（`CakeWorld.js` 黑金蛋糕 + 六支蜡烛 + 星尘成形粒子，`MemoryScene.js` GPGPU 粒子照片），加上 `Backdrop.js`、`PostFX.js`（Bloom + 胶片颗粒）。`Experience.js` 是改写后的控制器：去掉第一版的 Prelude 星尘开场，改为 `begin()` 由流星落点触发；开场时 WebGL 隐藏，`?skip=wish|lit|blow|memory|forever` 可直达任一幕。
- **音效 `src/audio/`**：沿用第一版 `AudioEngine`（氛围和弦、烛光风铃、吹气、终章钟声）与 `BlowDetector`（麦克风吹气检测）；首次点击夜空时解锁音频，终章后可用右上角「声音 ON/OFF」开关。
- **字体**：按用字子集化——Noto Serif SC 300/400（蓝页标题、回信祝福、说明文字，象牙白渐变字）、LXGW WenKai 400/500（暗场提示与终章诗行）、Ma Shan Zheng（「家琅」与终章落款）、Cormorant Italic（左上角「to Kalang」报头）、Fraunces Italic（英文小标与「31」）、Space Mono（终章英文落款）。
- **依赖**：仅 `three@0.180`（运行时）。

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
index.html                 夜空层、WebGL 画布、报头、提示 / 麦克风、终章与回信、加载页
src/style.css              蔚蓝夜空、金色闪光、报头、提示、终章、响应式
src/main.js                启动：Experience + UI + Sky，?skip= 调试跳转
src/sky.js                 蔚蓝开场：单星跟随、绽放成 31、流星坠落、回到夜空
src/ui.js                  DOM 界面控制
src/scene/                 Experience（控制器）、CakeWorld、MemoryScene、Backdrop、PostFX、utils
src/audio/                 AudioEngine、BlowDetector
public/assets/             照片与子集化字体
```

## 版本

- `v1` — 黑金电影感 · 英文终章（tag `v1`）
- `v2` — 可爱版 · 海盐蓝 + 奶油黄（tag `v2`）
- `v3` — 奇想绘本版 Whimsical Storybook Art（tag `v3`）
- `v4` — 《吹灭之前》Before the Blow 图解静物专题（tag `v4`）
- `v5` — 《月亮立体书》The Moonlit Pop-up（tag `v5`）
- 当前 `main` — 《今晚，你有一颗星》：暮色蓝 `#031035 → #63aae8` / 象牙白 `#fbf6ea` / 金色 `#ffe3ad`、`#e8b76b`；开场与回信为 Canvas 2D（宋体细字 + 发丝线 + 细芒星），蛋糕与金色威尼斯复用 v1 的 Three.js 场景。
