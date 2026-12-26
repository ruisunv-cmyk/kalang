# kalang.space — Happy Birthday 家琅!

一份「Whimsical Storybook Art」奇想绘本风格的沉浸式生日贺卡：夜靛蓝水粉夜空、奶油色纸页、手绘墨线与金色星星，发布在 **https://kalang.space**。

单画布 Three.js 场景，一条状态机串起“开场仪式 + 四幕”：

0. **开场** — 先是一小段黑暗，一道金色光线划过，星尘从四周聚拢；手写体 `Once upon a time…` 与毛笔字 `生日快乐呀` 逐字浮现，`家琅!` 先由粒子聚合成字再凝成实体（可被鼠标拨散再弹回）；随后星云缓慢流动、体积光束、呼吸的中央光源、镜头光斑与流星不时出现，鼠标移动带来真实视差。入口是一枚奶油纸页质感的圆形徽章，金色墨线沿边流动，悬停时扩散成光波，点击后整屏柔光爆开、镜头向前推进进入蛋糕场景。
1. **许愿** — 暗场里金色星尘向蛋糕汇聚，陶土色 + 奶油色的双层蛋糕与六支蜡烛（金色 3/1 数字蜡烛 + 四支细蜡烛）逐一点亮，光标靠近时星尘像被引力牵引一样绕着蛋糕旋转。
2. **此刻** — 对着麦克风轻轻吹气，火苗被吹弯、逐支熄灭并化作烟雾与金色微粒；没有麦克风时，轻点或按住任意处即可。
3. **回忆** — 黑暗里先亮起一粒金光，像瞳孔一样绽开，随后 36,864 个粒子（GPGPU 模拟）从那只眼睛向外铺开，把照片一点点“想”出来。
4. **永远** — 照片带着 2.5D 视差悬浮，手划过的地方粒子散开、露出底下的照片，停手后弹簧物理慢慢复原。

## 本地运行

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产物输出到 dist/
npm run preview
```

预览用的隐藏入口：`/?skip=wish | lit | blow | memory | forever`。

## 部署

推送到 `main` 分支后，`.github/workflows/deploy.yml` 会自动 `npm ci && npm run build`，并把 `dist/` 发布到 GitHub Pages；`public/CNAME` 会把站点绑定到自定义域名 `kalang.space`。

## 目录

```
index.html                 页面骨架（封面、HUD、提示、结局）
src/style.css              全部样式与中文字体声明
src/main.js                启动入口
src/ui.js                  DOM 层：提示、麦克风能量条、幕名、结局
src/audio/AudioEngine.js   程序化生成的背景音乐（Web Audio）
src/audio/BlowDetector.js  麦克风吹气检测（音量 + 频谱 + 持续时间）
src/experience/
  Experience.js            总控：状态机、相机、指针、各幕切换
  Prelude.js               开场仪式：星云/光束/核心光/星尘/流星/粒子成字/点击光爆
  CakeWorld.js             蛋糕、蜡烛、火焰/烟雾着色器、星尘与汇聚粒子
  MemoryScene.js           GPGPU 照片粒子、光种、照片底图与光边
  Backdrop.js              背景穹顶与环境光
  PostFX.js                辉光、胶片调色、暗角与颗粒
  utils.js                 数学工具与 GLSL 噪声
public/assets/             照片、字体（含按需子集化的中文字体）
```

## 版本

- `v1` — 黑金电影感 · 英文终章（tag `v1`）
- `v2` — 可爱版 · 海盐蓝 + 奶油黄（tag `v2`）
- 当前 `main` — 奇想绘本版 Whimsical Storybook Art：字体为 Ma Shan Zheng（标题/星群名）、LXGW WenKai（正文）、Fraunces（英文花体小标）；配色为夜靛蓝 `#17233b` + 纸页奶油 `#f6ead2` + 金 `#e8b55a` + 陶土 `#d9704a`。
