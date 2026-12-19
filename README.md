# RuriRuri · 现代桌面表情包管理器

基于 Electron + React 的本地表情包管理工具：导入、整理、AI 自动打标、检索、一键复制粘贴到聊天软件。支持本地图片导入、内置梗图工坊以及 QQ 自定义表情库直接读取。

- 应用名：**RuriRuri**
- 平台：Windows（x64），提供 NSIS 安装包与便携版
- 技术栈：Electron 44 · electron-vite · React 19 · TypeScript · Tailwind CSS 4 · lucide-react · motion
- 介绍视频：https://www.bilibili.com/video/BV1sHJR6LEg7

## 功能特性

### 表情管理

- **本地文件导入**：点击或拖放多选 GIF / PNG / JPG / WebP，图片复制到用户数据目录持久保存，重启不丢失。
- **梗图工坊**：内置多套 SVG 模板（卡皮巴拉等），可编辑文案、色调、静图/动图，快速自制表情。
- **QQ 表情库读取**：直接打开 QQ 的 `CustomFace.db`（OLE Compound File，只读访问），分页浏览、按图片类型筛选、跨页多选、批量导入；缩略图自动品红透明键控还原。
- **瀑布流浏览**：双列/多列瀑布流、图片懒加载、增量渲染、按类型（GIF/静图）筛选。
- **一键复制**：悬停卡片一键复制，同时写入剪贴板的文件与图片数据，可直接在微信 / QQ / 飞书 / Slack 中 Ctrl+V 发送，或粘贴到文件夹保存。
- **全屏灯箱预览**：卡片放大按钮打开全屏预览，支持 Esc / 点遮罩关闭、灯箱内直接复制。
- **详情编辑**：单击卡片编辑标题、标签、金句；支持复制图片与 Markdown 引用。
- **重复检测**：导入时自动进行 SHA-256 精确查重和 dHash 感知哈希相似图检查，避免重复入库。

### 分类与标签

- **分类系统**：侧边栏分类（全部 / 收藏 / 最近使用 / GIF 等系统视图 + 自建分类），支持内联重命名、空分类删除保护。
- **最近使用**：复制表情后自动按 LRU 记录最近 100 个，删除表情时同步清理，启动时自动过滤失效条目。
- **多维筛选**：分类 + 多标签组合过滤，顶部搜索框支持名称搜索，输入 `#标签` 实时补全标签。
- **标签联想**：所有标签输入框聚焦即展示库中已有标签，输入文字实时模糊匹配（忽略大小写），下拉框脱离弹窗浮动显示。
- **批量管理**：多选表情后批量追加标签、批量移动分类、批量删除。

### AI 视觉打标

- 导入暂存图片后自动调用视觉大模型生成标题建议与标签，支持并发队列、失败自动重试。
- 标签自动对齐已有词表，模型一次返回多个标签时自动拆分（支持中英文逗号、顿号、分号）。
- 详情页根据**标签共现频次 + 标题命中 + 热度**综合打分推荐标签。
- 内置默认中文表情词表（摸鱼、猫猫、破防等 50+），可自定义扩充。
- 支持多种服务提供方（OpenAI 兼容接口）：

| 提供方 | 默认地址 | 默认模型 | 需要 API Key |
| --- | --- | --- | --- |
| 本地 LM Studio | `http://127.0.0.1:1234/v1` | 本地已加载模型 | 否 |
| 通义千问 VL（阿里云 DashScope） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-vl-max-latest` | 是 |
| 智谱 GLM-4V | `https://open.bigmodel.cn/api/paas/v4` | `glm-4v-plus` | 是 |
| 自定义 OpenAI 兼容接口 | 自行填写 | 自行填写 | 视服务而定 |

## 环境要求

- **Node.js** ≥ 20（含 npm）
- Windows 10 / 11 x64
- AI 打标为可选项：
  - 使用本地模型需自行安装并启动 [LM Studio](https://lmstudio.ai/)，加载一个支持视觉的模型并开启本地服务器；
  - 使用云服务需准备对应平台的 API Key；
  - 不配置 AI 也可以正常手动管理标签。

## 开发运行

```bash
# 1. 安装依赖
npm install

# 2. 以开发模式启动 Electron（带 HMR）
npm run dev
```

说明：

- renderer（React 页面）改动热更新即时生效；
- **main / preload 进程改动必须重启 Electron**（Ctrl+C 后重新 `npm run dev`）。

也可以纯浏览器模式运行前端（无桌面 IPC，数据存 localStorage，AI/QQ/文件复制等桌面能力不可用）：

```bash
npm run dev:web   # http://localhost:3000
```

## 构建与打包

```bash
# 仅类型检查
npm run lint

# 编译到 out/（不产出安装包）
npm run build

# 编译并打包 Windows 安装包 / 便携版到 release/
npm run dist:win

# 清理构建产物
npm run clean
```

打包产物（`release/` 目录）：

- `RuriRuri-Setup-<版本>.exe`：NSIS 安装版，可选择安装目录；
- `RuriRuri-Portable-<版本>.exe`：单文件便携版。

## 应用配置

### AI 标签设置

在应用内点击顶部工具栏的「智能标签设置」：

1. 勾选启用 AI 识别；
2. 选择提供方（本地 LM Studio / 通义千问 VL / 智谱 GLM-4V / 自定义）；
3. 填写接口地址、模型名与 API Key（本地模型无需 Key）；
4. 可设置：
   - 导入后是否自动分析；
   - 每张图最多标签数；
   - 识别并发数（显存紧张或遇到 500 错误时建议调为 1）；
   - 自定义标签词表（识别结果会优先向词表收敛）；
5. 使用「连接测试」验证接口与视觉能力。

设置保存在用户数据目录的 `tagger-settings.json`，API Key 仅存于本机。

### QQ 表情库配置

1. 打开「导入与制作新表情 → QQ 表情库」；
2. 点击「选择文件…」，选择 QQ 数据目录下的 `CustomFace.db`
   （通常在「文档\Tencent Files\<QQ号>\CustomFace.db」，文件选择对话框默认定位到「文档\Tencent Files」）；
3. 选中后自动扫描分页，可按全部 / JPG / GIF / PNG 筛选，勾选后暂存、AI 识别并导入；
4. 所选路径会记住在本应用的 localStorage（key：`ruriruri_qq_db_path`），下次打开自动恢复。

数据库以只读方式打开，不会修改 QQ 数据。

## 数据存储位置

所有桌面端数据位于用户数据目录：

```
%APPDATA%\RuriRuri\
├── library.json        # 表情与分类数据（含最近使用 recentIds）
├── image-index.json    # SHA-256 / dHash 查重索引
├── tagger-settings.json# AI 打标设置（含 API Key）
├── memes\              # 正式导入的图片
└── staging\            # 导入暂存图片（取消导入会自动清理）
```

浏览器模式（`dev:web`）下数据存于 localStorage，key 前缀为 `ruriruri_`。

应用内图片通过自定义协议 `memefile://image/<文件名>` 与 `memefile://staging/<文件名>` 加载。

## 常用快捷键 / 操作

| 操作 | 效果 |
| --- | --- |
| 悬停卡片 → 复制按钮 | 复制表情到剪贴板，直接粘贴发送 |
| 单击卡片 | 打开详情编辑面板 |
| 卡片放大按钮 | 全屏灯箱预览（Esc 关闭） |
| Ctrl / ⌘ + K | 全局快速搜索，输入 `#` 补全标签 |
| 点击卡片上的 `#标签` | 按标签快速筛选 |
| 多选 + 批量操作条 | 批量加标签 / 移动分类 / 删除 |
| 标签输入框 | 聚焦显示全部标签，输入模糊匹配，回车添加 |

## 项目结构

```
electron/
├── main/
│   ├── index.ts        # 窗口、协议注册、IPC 总入口
│   ├── tagger.ts       # AI 视觉识别调用、重试、标签解析
│   ├── qqFaces.ts      # QQ CustomFace.db 分页/暂存 IPC
│   ├── oleCompound.ts  # OLE Compound File 只读解析器
│   └── imageIndex.ts   # SHA-256 / dHash 查重
└── preload/index.ts    # contextBridge 暴露 window.memeAPI
shared/                 # main 与 renderer 共享的类型（QQ、tagger）
src/
├── App.tsx             # 全局状态、分类/标签/最近使用/弹窗编排
├── components/         # UI 组件（侧边栏、瀑布流、弹窗、灯箱等）
├── lib/storage.ts      # 桌面/浏览器双端存储与图片工具
├── types/              # 领域类型与全局 API 声明
└── data/mockMemes.ts   # 初始示例数据与默认分类
resources/              # 应用图标等资源
build/                  # electron-builder 图标（icon.ico）
```

## 备注

- Windows 任务栏 / 资源管理器可能缓存旧图标，更换图标后可重启资源管理器或清理图标缓存。
- QQ 表情缩略图原生分辨率仅 53×53，放大后会模糊；导入的是原始大图。
- 打包体积优化：React、Vite、Tailwind 等均为开发依赖并由 Vite 打入渲染层，生产依赖仅保留原生剪贴板模块 `electron-clipboard-ex`。

### 离线网页预览

安装前端依赖后，在本分支根目录运行 `node Build-Preview.mjs`，生成可直接打开的 `dist/RuriRuri-Preview.html`。网页使用独立的浏览器存储和演示图库。
