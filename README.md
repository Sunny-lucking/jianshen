# 每日健身打卡（fitness）

> 每天动一动，把健身变成习惯。练了就记一笔，看看全站的人今天都练了什么。

面向公开多用户产品的响应式 Web / H5 应用，**沿用培歌行（lvyouxianmu）的珊瑚红主题与统一 SSO 登录**。

- 前端：Vue 3 + Vite + TypeScript + Pinia + Vue Router（手写设计系统，主题令牌来自 `lvyouxianmu/web/src/styles/global.css`）
- 后端：Node.js + Express（ESM）+ mysql2
- 登录：复用 `@peigexing/auth-kit`（`D:\study\shared-auth`）——共享 `p_session` Cookie + 主站 `:8787/api/auth/verify` 内网验票，不自建账号体系
- 数据库：与主站共用 MySQL `peigexing` 库，本项目只建 `fit_*` 前缀表，**不建独立库**
- 部署：与主站同域同站子路径 `https://<主站域名>/fit/`，后端端口 `8792`

## 功能

| 模块 | 说明 |
| --- | --- |
| 首页 | 游客：落地介绍 + 只读「大家的打卡」；登录后：今日打卡卡（连续天数、日期 + **日历快捷入口**、本周 7 天条、**周小计「本周正式打卡 N 天 · 累计 X 分钟 · 约等于 N 个半小时」**、完成打卡 / 快速打卡 / 撤销打卡）+ **今日小贴士**卡片 + 动态流；桌面端右侧迷你月历 / 补卡券 / 成就 |
| 大家的打卡 | 全站公开的正式打卡（`is_makeup=0 AND is_public=1 AND feed_visible=1`），按提交时间倒序、游标分页每页 20 条；点赞 / 取消赞（幂等）、举报、**快捷回应**（4 个预设标签：👏 太棒了 / 💪 继续保持 / 🙋 今天我也练了 / 🧘 记得拉伸，点一下切换并显示计数，游客点击弹登录）；自己的动态带「我」标记；**跟练同款**：他人卡片底部「跟练同款」按钮一键用对方的类型（含「其他」的自定义项目名）与时长预填打卡弹层，确认后提交即可跟练，游客点击先弹登录 |
| 快速打卡 | 首页今日打卡卡主按钮下方，若本机记得上次正式打卡记录，显示「▶ 快速打卡（力量 · 22 分钟）」：一键沿用上次的**全部运动项目与合计时长**（多项运动时文案为「快速打卡（有氧 等 2 项 · 55 分钟）」），默认公开提交（可随时撤销）；打卡弹层默认运动项目与时长也沿用上次 |
| 打卡弹层 | **多项运动（v5.0）**：一次打卡可添加 **1–6 项运动**，每项各自选择类型、自定义项目名（「其他」时 ≤12 字）与时长（每项 1–600 分钟、合计 1–600 分钟），可删除任意一项；消耗合计按「每项时长 × 强度系数」分别估算后相加（各系数见下）；保存时 `type` / `duration_min` / `calories` 写汇总（第一项类型、合计时长、合计估算消耗），明细存 `fit_checkins.exercises` JSON；老记录与旧客户端单项目提交自动按一项处理。类型（默认沿用上次；**选「其他」时出现输入框，可选填具体项目（≤12 字，如 游泳 / 瑜伽 / 爬山），会作为类型展示名显示在打卡结果、动态流、日历与统计里，未填仍显示「其他」**）/ **常用运动快捷标签**（跑步 30′ / 快走 30′ / 骑行 45′ / 跳绳 15′ / 力量训练 45′ / 居家徒手 20′ / 瑜伽 30′ / 游泳 40′ / 拉伸放松 10′，点一下填好类型、自定义项目名与建议时长：初始尚未改动时**替换**默认空行，已有内容时**追加**为一项（最多 6 项），可继续手动微调、逐项删除）/ 消耗（未填按「每项时长 × 强度系数」估算并写出各类型系数，如「有氧 8、力量 6 千卡/分钟」；可展开「查看常见运动消耗参考」：跳绳 10 / 跑步 9 / 游泳 8 / 骑行 7 / 力量训练 6 / 快走 4.5 / 瑜伽 3 千卡/分钟，按 60kg 成人粗略估算，以手填为准）/ 备注（≤500 字，公开前敏感词校验）/ **定位（选填，类微信朋友圈「所在位置」：点「添加定位」弹出地点选择器 → 附近地点列表 / 搜索地点 / 自定义名称，选中后回填，可重新定位 / 移除）** / **照片（选填，最多 3 张：浏览器端压缩→上传→缩略图可删）** / 公开到首页开关；弹层三段式（头部固定 / 内容滚动 / 底部按钮固定） |
| 打卡定位（地点选择器） | 选填；点「添加定位」打开选择器：① 正常浏览器：定位成功 → `GET /fit/api/geo/places?lng=&lat=` 高德周边搜索（2km、按距离排序，显示名称/区域地址/距离）；② 顶部搜索框输入关键词 → `GET /fit/api/geo/places?keyword=&lng=&lat=` 高德文本搜索（有坐标按直线距离排序），始终有「使用「关键词」」自定义选项；③ App 内置 WebView 定位不可用 → `GET /fit/api/geo/ip` 按网络 IP 估算到城市级（如 `广东省深圳市`），提供「使用当前城市」选项并用该城市限定关键词搜索；IP 也算不出时直接搜索/输入自定义名称。选中后回填地点名，随打卡保存；首页动态流卡片与日历详情显示定位行；补卡也可带定位但不进公开动态流；经纬度不落库，只保存地点名称（≤120 字） |
| 打卡照片 | 动态流卡片与日历详情展示 1–3 张照片网格（`PhotoGrid`），点击可灯箱预览（Esc 关闭）；补卡也可带照片但不进公开动态流；撤销打卡时服务端同步删除照片文件 |
| 打卡反馈与庆祝 | 打卡成功后已打卡卡片轻量弹入动效；命中**连续里程碑**（7 / 14 / 30 / 50 / 100 / 200 / 365 天）或**解锁新成就**时弹 `CelebrateDialog` 庆祝弹窗：大数字连续天数 + 庆祝文案 + 新解锁徽章列表（名称与说明）+「复制分享文案」/「保存分享图」（Canvas 720×960 PNG 下载）/「继续加油」；普通打卡只弹 toast |
| 今日小贴士 | 轻量内容卡片（`DailyTip.vue` + `lib/tips.ts` 24 条运动/恢复/营养常识）：按日期确定性轮换，同一天全局同一条；「换一条」可在本机顺延并显示序号；展示在首页（游客与登录都可见）与统计页底部 |
| 日历 | 月历标记（正式 / 补卡 / 未打卡 / 今天）；点日期看详情；当天正式打卡可撤销；过去 7 天内漏打可用补卡券补卡（不计连续、不计成就、不公开） |
| 统计 | 周 / 月 KPI 3 张卡（正式打卡次数、训练总时长、当前连续；手机端三列一行）、**本周 vs 上周对比**（`+N 次` / `±N 分` / `与上周持平`，切到月隐藏）、每日时长柱状图、类型分布（按每项运动各自的类型与时长分别累计次数、分钟与占比）、体重体脂记录与折线趋势（同日覆盖）、**运动足迹热力图**（近 13 周 90 天，每格 1 天，5 档颜色按当天训练时长，只统计正式打卡，显示打卡天数与合计分钟）、**今日小贴士**；**本周战报**（统计页右上角按钮 → 弹层：本周打卡天数/分钟、连续与累计、类型分布、超过同榜 X% → 「复制战报文案」/「保存战报图片」用 Canvas 生成 720×960 PNG 下载，可直接分享） |
| 排行榜 | 周榜（本周正式打卡次数，相同比本周时长）/ 连续榜（当前连续天数，断签不上榜）/ 总榜（累计正式打卡天数）/ **同目标榜**（和「我」健身目标相同的用户的本周榜）/ **新星榜**（注册 30 天内的用户累计正式打卡天数，给新人可上榜的榜）；前 50 名 + 我的排名（未上榜也给引导文案）；**「超过同榜 X% 的人 · 共 N 人上榜」**；并列同名次、下一名跳号；全站统一按北京时间；只统计正式打卡；**同目标榜**顶部展示「你的健身目标是「X」」说明 + 「去改目标」（→ 我的）；**新星榜**顶部说明当前是否还在注册 30 天内的「新星期」（不在则提示注册日期并提供「看周榜」快捷）；**前三名领奖台**（第 1 名居中：金色皇冠 + 金色台座，第 2 / 3 名两侧银 / 铜台座，展示头像、昵称、成绩，前三名不再在下方列表重复）；5 个榜单 Tab **吸顶横向滑动**；**手机端「我的排名」吸底条**（名次徽章 + 名次/成绩/差距 + 去打卡，滚动时始终可见；关闭公开上榜时显示「去开启」） |
| 我的 | SSO 昵称头像（只读，去主站修改）、健身资料（身高 / 体重 / 目标体重 / 目标；不提供时区选择）、每日提醒（到点且未打卡时提醒：页面打开期间生效，授权浏览器通知后弹系统通知，每天只提醒一次）、公开上榜 / 公开我的打卡到首页开关、统计与补卡入口、意见反馈（内容 1–500 字 + 联系方式选填，写入 `fit_feedback`，后台可查看处理）、**目标体重进度**（同时填了体重与目标体重时显示「当前 X kg → 目标 Y kg：还差 Z kg 减/增到目标」或「已达到目标体重」）、成就墙（**100 枚 / 10 类**：累计打卡 18、连续打卡 14、训练时长 11、周期坚持 7、训练类型 16、习惯时刻 11、影像记录 8、足迹打卡 7、记录达人 5、多面手 3；顶部总进度条 + 分类筛选胶囊（各带已解锁/总数）+ 按分类分组 3 列徽章网格；解锁后永久保留，补卡不计入）、协议入口、退出登录；**v4.2 个人主页化**：头部个人卡（64px 头像 + 头像下方**连续天数火焰徽章** + 健身目标标签 + 连续打卡宣言 + 连续 / 累计 / 最长 / 总时长四项速览，点击进统计）；**目标体重进度条**（起点取最早一条体重记录 → 当前体重 → 目标体重，显示百分比与「还差 X kg」，达成时变绿；未填写或记录不足时给出引导）；**成就墙 3 列徽章网格**（已解锁 = 彩色卡片 + 已解锁标记，未解锁 = 灰态卡片 + 迷你进度条 + `当前/目标`，顶部有总解锁进度条，徽章按语义配线性图标）；手机端「设置 / 协议 / 退出登录」位于页面最底部 |
| 举报与管理后台 | 动态流每条可举报（同一用户对同一动态只保留一条举报，重复提交视为更新）；`/fit/admin` 口令页可查看举报（作者/内容/照片/定位/举报人/原因）并「下架该动态 / 忽略举报 / 恢复显示」，查看与处理意见反馈，以及「运营数据」Tab（12 个指标卡：累计用户 / 近 7 天新用户 / 今日打卡人数次数 / 近 7 天打卡与活跃 / 累计正式打卡 / 补卡 / 公开动态 / 点赞 / 快捷回应 / 待处理举报 / 新反馈 + 最近 7 天每日打卡条形）；被下架动态不出现在公开动态流、不可再被点赞/举报，作者自己的记录不受影响 |
| 协议 | 用户协议、隐私政策与健康免责声明（游客可访问） |

> **v5.0 打卡支持多项运动（已上线）**：一次打卡可记录 1–6 项运动（如 有氧 20 分钟 + 力量 44 分钟 + 爬山 25 分钟），每项独立选类型 / 自定义名 / 时长，消耗按每项系数分别估算后相加；汇总展示为「有氧 等 3 项 · 89 分钟 · 约 549 千卡」，动态流卡片列出每个类型标签与「有氧 20′ + 力量 44′ + 爬山 25′ · 共 89 分钟」，日历详情逐项列出；统计类型分布与成就（各类型次数、多面手 / 全能类）改按每项运动分别累计；快速打卡、上次记忆与动态流「跟练同款」保留全部项目；老数据与旧单项目提交完全兼容（`fit_checkins` 新增 `exercises JSON NULL`，老库启动自动补列）。
>
> **v4.7 左上角换成培歌行标识（已上线）**：参考「黄金矿工 / 来找茬」——共享头部左侧品牌改为字标「健」+「**培歌行**」+ 副标题「每日健身打卡 · FITNESS」，整块品牌可点击回培歌行主站（`https://123.249.108.2`，aria-label「培歌行首页」）；右侧「任意门 / 登录或头像」、桌面导航胶囊（今日 / 日历 / 排行 / 统计）与手机底部 4 列 Tab 均保持不变；`@peigexing/auth-kit/vue` 的 `AppHeader` 组件本身未改，仅 fitness 传入的 `brand` 配置对齐黄金矿工。
>
> **v4.6 成就墙扩到 100 枚（已上线）**：徽章从 13 枚扩到 **100 枚**，分 10 类：累计打卡 18（首次 + 累计 3/5/7/10/14/20/30/50/60/75/100/150/200/300/365/500/1000 天）、连续打卡 14（2/3/5/7/14/21/30/50/60/100/150/200/365/500 天）、训练时长 11（正式打卡累计 30 分钟 → 500 小时）、周期坚持 7（本周 3/5 练、一周全勤、本月 10/15/20/25 练）、训练类型 16（力量/有氧 10–100 次、拉伸 5–50 次、其他 3–50 次）、习惯时刻 11（早起 1–100 次、周末 5–50 天）、影像记录 8（带照片 1–100 次）、足迹打卡 7（带定位 1–50 次）、记录达人 5（带备注 1–50 次）、多面手 3（尝试 2/3/4 种训练类型）；原有 13 枚的 code / title / desc 不变，老用户已解锁记录继续有效；`GET /fit/api/achievements` 返回 `categories`（10 类顺序）与每枚徽章的 `category` / `icon` / `progress`，并在读取时「懒补发」当前已达成但未发放的徽章（老用户打开成就墙立刻看到应得的新徽章）；成就墙改为 **分类筛选胶囊（全部 + 10 类，各带 已解锁/总数）+ 按分类分组 3 列徽章网格**，已解锁彩色 + 扫光、未解锁灰态 + 进度条 + `当前/目标`；庆祝弹窗一次解锁过多时最多展示 4 枚并提示「还有 N 枚已一起点亮」。
>
> **v4.5 修复：目标体重进度条不动（已上线）**：原因是进度条拿「健身资料体重」当现在值，而统计页记录体重从不回写资料、起点又依赖体重记录 ⇒ 记多少条都停在 0%。修复：① `fit_user_profiles` 新增 `start_weight_kg`（起点体重，老库启动自动补列；已有体重记录的老用户回填为「起点=最早一条、当前体重=最新一条」）；② `POST /fit/api/body-records` 带体重时自动把「当前体重」同步为最新一条记录（按日期），第一次记录前的资料体重记为起点（例：资料填 79 → 统计记 78.5，起点=79，进度条立刻 6%），同日覆盖、连续记录都会推动进度；`DELETE /fit/api/body-records/:id` 删除体重记录时当前体重回退到剩余最新一条，全删则清空起点回到引导态；③ 手动改健身资料「体重」也参与进度（无起点时把旧体重记为起点、起点一旦确定不再变化）；④ 进度条底部显示「起点 X kg」，达成目标 100% 绿色；`/me`、`PUT /me/profile` 返回值新增 `startWeightKg`。
>
> **v4.4 头部换成与「小账本」同款的共享头部（已上线）**：顶栏改为 `@peigexing/auth-kit/vue` 的共享 `AppHeader`（从 `D:\study\shared-auth` 构建，与小账本同源）——左侧方形字标（珊瑚红渐变，每 11 秒轻翻一次）+「每日健身打卡」+ 副标题「每天动一动，把健身变成习惯」；右侧改为「任意门 · 探索更多」面板（玩游戏 / 看资讯 / 用工具分组宫格，含小账本、每日健身打卡、听文等，手机为底部抽屉、桌面在顶栏右侧展开）+ 游客「登录」文字 / 已登录头像（→ `/me`），不再在头部显示共享 AuthButton（昵称与退出；退出登录仍在「我的」）；桌面端（≥900px）保留 今日 / 日历 / 排行 / 统计 导航胶囊，顺手修正 `/stats` 时「统计」不点亮的问题；手机端导航仍由底部 4 列 Tab 承担。
>
> **v4.3 动效体验增强（已上线）**：① 高频反馈：按钮按下水波（`.btn` 全局 ripple）、点赞爱心弹跳 + 6 颗粒子、回应 chip 弹跳 + 计数翻滚、照片灯箱缩放淡入；② 数字与图表：连续天数 / 统计 KPI / 我的四项成绩 / 目标进度百分比数字滚动（`CountUp.vue`）、柱状图错峰生长、体重折线描边 + 数据点弹出、热力图逐格淡入 + 悬停放大；③ 荣誉与成就：前三名领奖台升起 + 皇冠落下再浮动、已解锁徽章扫光、未解锁进度条填充、吸底「我的排名」条滑入 + 名次变化 `↑N` / `↓N` 提示；④ 转场与细节：底部弹层上滑入 / 下滑出（桌面缩放淡出）、打卡弹层收起 ~200ms 后再弹庆祝、成就/徽章错峰弹入、骨架屏 shimmer、顶栏滚动阴影、底部 Tab 图标弹跳（Tab 修正为 4 列）、动态流卡片错峰 `fade-up`、表单错误抖动、Toast 弹性进出、页面路由淡入；⑤ 全站 `prefers-reduced-motion: reduce` 降级（加载圈除外），统一动效时长（150 / 220 / 320ms）与缓动。
>
> **v4.2 排行榜与「我的」页面视觉升级（已上线）**：① 排行榜：前三名领奖台（第 1 名居中金色皇冠 + 最高台座，2 / 3 名两侧）、5 个榜单 Tab 吸顶横向滑动、手机端「我的排名」吸底条（名次 + 成绩 + 差距 + 去打卡，关闭上榜时提示去开启）；② 我的：个人主页化头部（大头像 + 连续天数火焰徽章 + 目标标签 + 打卡宣言 + 四项成绩速览）、目标体重进度条（起点 → 当前 → 目标，百分比 + 还差 X kg）、成就墙 3 列徽章网格（已解锁彩色 / 未解锁灰态 + 进度条 + current/target + 顶部总进度）；③ `/achievements` 返回每枚徽章 `progress`。
>
> **v4.1 页面交互与轻量内容优化（已上线）**：① 首页：打卡卡新增周小计与日历入口、更短的「▶ 快速打卡（类型 · 时长）」按钮、今日小贴士卡片；② 打卡弹层：常用运动快捷标签 9 个、消耗估算写出当前类型系数并可展开常见运动消耗参考；③ 打卡成功：卡片弹入动效 + 连续里程碑（7/14/30/50/100/200/365 天）/ 新成就庆祝弹窗（含分享文案与分享图）；④ 动态流「跟练同款」预填打卡弹层；⑤ 统计页：手机端 3 张 KPI 一行、本周对比上周、近 13 周运动足迹热力图、今日小贴士；⑥ 排行榜：同目标榜展示当前目标并可去改、新星榜说明是否在新星期。
>
> **v4.0 起「计划」板块已整体下线**：导航（桌面顶栏 / 手机底部 Tab）不再有「计划」；首页无今日任务 / 换计划；打卡弹层无「完成动作」勾选；统计无「计划日完成率」；新用户引导（选目标 → 选计划）已移除；`/plans` 访问会重定向回首页；后端 `/fit/api/plans*`、`/fit/api/plan-templates` 返回 404。历史计划数据保留在库中（`fit_plans`、`fit_plan_items`、`fit_checkins.plan_id` / `items`）仅作归档，不再读写。

## 目录结构

```
fitness/
├── .env                 本地环境（已配置 MYSQL_* 与 AUTH_VERIFY_URL，与主站共用 peigexing 库）
├── .env.example         环境变量说明
├── package.json         npm workspaces：server + web
├── server/
│   └── src/
│       ├── config.js    端口 8792 / MySQL / 主站验票地址
│       ├── mysql.js     连接池（连接 peigexing，不建库）+ fit_* 建表
│       ├── index.js     Express 入口：/fit/api 路由 + /fit/uploads 照片静态 + 同域子路径 /fit/ 静态托管
│       ├── lib/         auth（共享验票中间件）、calc（连续/成就/消耗估算）、exercises（多项运动校验/解析/汇总与消耗估算）、date、sensitive、users、uploads（照片校验/清理）、location（高德地点搜索 / 逆地理编码 / IP 城市兜底）、admin-page（管理后台页面）
│       ├── uploads/     用户上传的打卡照片（运行时自动创建；线上为 /opt/fitness/server/uploads）
│       └── routes/      me、checkins、feed、stats、leaderboard、admin
└── web/
    └── src/
        ├── api/client.ts        业务接口封装（前缀 /fit/api，401 自动弹登录窗）
        ├── components/          MobileTabBar、TodayCard、FeedCard、PhotoGrid（照片网格+灯箱）、CheckinSheet、**CelebrateDialog（打卡成功 / 里程碑庆祝弹窗）**、**DailyTip（今日小贴士）**、ConfirmDialog、ReportDialog、UserAvatar、AppIcon、ToastStack
        ├── views/               HomeView、CalendarView、StatsView、LeaderboardView、MeView、TermsView
        ├── router/              路由 + 需登录页面自动弹共享 LoginSheet
        ├── lib/format.ts        日期 / 相对时间工具
        ├── lib/image.ts         照片压缩（canvas，最长边 1600px / JPEG 0.85）
        ├── lib/reminder.ts      每日提醒（到点检查、浏览器通知权限与系统通知）
        ├── lib/lastCheckin.ts   上次打卡记录（本地记忆，含多项运动 exercises 列表，用于弹层预填与快速打卡）
        ├── lib/tips.ts          今日小贴士内容库（24 条，按日期确定性轮换）
        ├── lib/motion.ts        全局按钮水波动效（installRipple，pointerdown 委托 + 600ms 自动清理）
        ├── 共享头部：由 @peigexing/auth-kit/vue 的 AppHeader 提供（shared-auth/src/vue/AppHeader.vue、HeaderActions.vue、ExploreMenu.vue、SharedIcon.vue、UserAvatar.vue、channels.ts），本仓库不再保留 components/AppHeader.vue
        ├── components/CountUp.vue  数字滚动组件（rAF + easeOutCubic，支持 reduced-motion 直出）
        └── styles/global.css    设计系统（培歌行主题令牌）
```

## 本地开发

前置条件：

1. MySQL 运行中，主站 `peigexing` 库存在（`.env` 里的 `MYSQL_*` 与主站一致）
2. 主站 `lvyouxianmu` 后端运行在 `http://127.0.0.1:8787`（提供 `/api/auth/*` 登录与内网验票 `/api/auth/verify`）
3. `D:\study\shared-auth` 已构建（`dist/` 存在，`@peigexing/auth-kit` 通过 `file:../../shared-auth` 软链引用）

```bash
cd D:\study\fitness
npm install          # 安装 server + web 依赖，并创建 @peigexing/auth-kit 软链
npm run dev          # 同时启动：后端 http://localhost:8792 + 前端 http://localhost:5175
```

也可以分开启动：`npm run dev:server` / `npm run dev:web`。

- 打开 <http://localhost:5175>，点「登录」弹出共享登录弹窗（与主站 / 游戏同一套，邮箱验证码，未配 SMTP 时为演示模式直接显示验证码）。
- 后端启动时会自动 `CREATE TABLE IF NOT EXISTS fit_*`（10 张表，均在 `peigexing` 库内，不改动主站表结构；v4.0 起新建库不再创建已下线的 `fit_plans` / `fit_plan_items`，老库里的历史表保持原样不删）。
- 前端 Vite 代理：`/api/auth`、`/uploads` → `127.0.0.1:8787`（主站）；`/fit/api`、`/fit/uploads` → `127.0.0.1:8792`（本项目后端）。
- 类型检查 / 构建：`npm run typecheck`、`npm run build`。

## 环境变量（.env）

| 变量 | 说明 |
| --- | --- |
| `PORT` | 后端端口，默认 `8792` |
| `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE` / `MYSQL_POOL_LIMIT` | 与主站一致，共用 `peigexing` 库 |
| `AUTH_VERIFY_URL` | 主站内网验票地址，默认 `http://127.0.0.1:8787/api/auth/verify` |
| `AUTH_INTERNAL_SECRET` | 仅当主站启用了 `x-internal-token` 校验时填写，保持一致 |
| `AMAP_WEB_SERVICE_KEY` | 高德地图 Web 服务 Key（与主站共用同一个；打卡定位把经纬度逆地理编码成地点名称）。线上由 `deploy.py` 自动从 `/opt/peigexing/.env` 复制；未配置时「添加定位」返回 503 提示定位服务暂不可用，其余打卡功能不受影响 |
| `FIT_ADMIN_TOKEN` | 管理后台口令（`/fit/admin` 页面 + `/fit/api/admin/*` 接口，请求头 `x-admin-token`）。本地写在 `fitness/.env`，`deploy.py` 部署时写入 `/opt/fitness/.env`；未配置时后台接口返回 503 `ADMIN_DISABLED` |
| `VITE_PORT` / `VITE_AUTH_TARGET` / `VITE_API_TARGET` | 前端开发端口（5175）与代理目标 |
| `VITE_BASE` | 线上构建时设为 `/fit/` |

## 线上部署（与主站同域）

> 当前线上：**https://123.249.108.2/fit/**（`/opt/fitness`，systemd 服务 `fitness.service`，端口 `8792`；同机端口占用：8787 主站、8788 谁是卧底、8789 来查查、8790 黄金矿工、8791 资讯）。
> 一键部署（本地已构建 `VITE_BASE=/fit/` 的 `web/dist`）：`set SSH_PASSWORD=... && python scripts/deploy.py`（依赖 paramiko：`pip install paramiko` 或设置 `PYTHONPATH` 指向已装好的 `pylib`）。脚本会打包上传 server + web/dist、从 `/opt/peigexing/.env` 复用 MySQL 配置生成 `/opt/fitness/.env`、安装生产依赖、写入并启动 `fitness.service`、备份后在 Nginx 443 站点插入 `/fit/` 反代并重载。

1. 服务器上把 `fitness` 目录放到与 `shared-auth` 同级（如 `/opt/fitness` 与 `/opt/shared-auth`），`npm install` 会自动建立 `@peigexing/auth-kit` 软链。
2. 配置 `/opt/fitness/.env`：`PORT=8792`、`MYSQL_*` 与主站一致、`AUTH_VERIFY_URL=http://127.0.0.1:8787/api/auth/verify`（如主站启用 `AUTH_INTERNAL_SECRET` 则同步填写）。
3. 构建前端（Git Bash 下需加 `MSYS_NO_PATHCONV=1` 防止 `/fit/` 被转成 Windows 路径）：

   ```bash
   cd /opt/fitness
   MSYS_NO_PATHCONV=1 VITE_BASE=/fit/ npm run build
   ```

4. 注册 systemd 服务（示例 `fitness.service`）：`WorkingDirectory=/opt/fitness/server`，`ExecStart=/usr/bin/node src/index.js`（或 `npm --workspace server run start`）。
5. Nginx 在主站 443 server 块中加一段（其余规则不变，`/api/auth` 仍由主站处理）：

   ```nginx
   location /fit/ {
     proxy_pass http://127.0.0.1:8792;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-Proto $scheme;
     proxy_set_header X-Real-IP $remote_addr;
   }
   ```

   前端静态产物与 `/fit/api/*` 都由 fitness 服务托管（同域子路径，`p_session` Cookie `Path=/` 自动带到 `/fit/*` 与 `/api/auth/*`）。
6. 验证：`https://<主站域名>/fit/` 200、`/fit/api/health` 正常、主站登录后打开 `/fit/` 自动识别登录态。

## 接口一览（统一前缀 `/fit/api`）

| 方法 | 路径 | 登录 | 说明 |
| --- | --- | --- | --- |
| GET | `/health` | 否 | 健康检查（含 DB 与验票地址） |
| GET | `/me` | 否 | `{ user, profile, settings, stats, today, goals }`；未登录 `user: null` |
| PUT | `/me/profile` | 是 | 身高 / 体重 / 目标体重 / 目标；不接收前端传的时区等其它字段（传了也会忽略）；「今天」统一按 `Asia/Shanghai` 计算 |
| PUT | `/me/settings` | 是 | 提醒开关与时间、`leaderboardVisible`、`feedVisible` |
| GET | `/achievements` | 是 | 成就徽章（共 100 枚，`categories` 返回 10 个分类）与每枚的 `category` / `icon` / `unlocked` / `progress: { current, target }`；进度指标：有效连续、累计正式打卡天数、本周/本月打卡、周末天数、早起次数、带照片/带定位/带备注次数、各训练类型次数（按每项运动分别累计）、尝试过的训练类型数（只算正式打卡，多项运动按各自类型去重）；读取时会先补发已达成但未发放的徽章（懒补发） |
| GET | `/today` | 是 | 今天日期与星期、是否已打卡、今日打卡记录、本周 7 天条、补卡券（v4.0 起不再返回计划 / 任务 / 总时长 / 休息日） |
| POST | `/uploads` | 是 | 打卡照片上传（`multipart/form-data`，字段名 `photos`，单次最多 3 张、单张 ≤5MB、仅 JPG/PNG/WebP）；返回 `{ urls: ['/fit/uploads/fitimg_xxx.jpg'] }` |
| POST | `/feedback` | 是 | 意见反馈：`{ content（1–500 字）, contact?（≤80 字）, page?（≤120 字） }`；同一用户 30 秒内只能提交一次（429 `TOO_FREQUENT`）；写入 `fit_feedback` |
| GET | `/admin/reports?status=pending\|all` | 口令 | 举报列表（`x-admin-token`）：含举报人/作者/原因/补充说明/打卡日期/类型/时长/备注/定位/照片/状态 + 待处理与总数 `counts` |
| POST | `/admin/reports/:id/action` | 口令 | `{ action: 'hide' }` 下架动态（`fit_checkins.admin_hidden=1`，该动态所有待处理举报标记 `hidden`）/ `'dismiss'` 忽略 / `'restore'` 恢复显示 |
| GET | `/admin/feedback?status=new\|all` | 口令 | 意见反馈列表（含用户昵称、内容、联系方式、页面、状态） |
| POST | `/admin/feedback/:id/action` | 口令 | `{ action: 'done' }` 标记已处理 / `'reopen'` 重新打开 |
| GET | `/admin/stats` | 口令 | 运营数据看板：`totals`（13 项：用户、近 7 天新用户、今日/近 7 天打卡人数与次数、累计正式/补卡、公开动态、点赞、回应、待处理举报、新反馈）、`series`（最近 7 天每日打卡人数/次数） |
| GET | `/geo/reverse?lng=&lat=` | 是 | 定位逆地理编码：经纬度 → `{ name: '广东省深圳市南山区·上文山湖' }`（高德 regeo；坐标非法 400 `BAD_COORD`，未配置 503 `GEO_UNAVAILABLE`，查询失败 502 `GEO_FAILED`；同坐标缓存 24 小时，按 140ms 间隔串行调用） |
| GET | `/geo/ip` | 是 | 浏览器定位不可用时的兜底：按访问 IP（`X-Real-IP`，内网 IP 跳过）估算到城市级，返回 `{ name: '广东省深圳市', city: '深圳市' }`（`city` 用于高德搜索限定城市）；查不到时两者为空串。先查高德 `v3/ip`（CUQPS 限流自动退避重试 2 次，部分 IP 返回空），空则用百度开放数据 IP 定位兜底；按 IP 缓存 12 小时 |
| GET | `/geo/places?lng=&lat=&keyword=&city=` | 是 | 地点选择器：不传 `keyword` + 传坐标 → 高德 `v3/place/around`（2km，按距离排序）；传 `keyword` → 高德 `v3/place/text`（有坐标按直线距离排序并返回 `distance`，无坐标用 `city`+`citylimit` 限定城市）；返回 `{ places: [{ name, address, district, city, distance }] }`，最多 20 条，过滤公共厕所 / 停车场等琐碎 POI；坐标与关键词都没有 400 `BAD_PLACE_QUERY`，未配置 503 `GEO_UNAVAILABLE`，高德失败 502 `GEO_FAILED` |
| POST | `/checkins` | 是 | 正式打卡（可带 `isPublic`、`location` 地点名称文本、`photos` 地址数组最多 3 张）或补卡 `{ date, useMakeup: true, location?, photos? }`；**v5.0 起可选传 `exercises: [{ type, typeCustom?, durationMin }]`（1–6 项，每项类型合法、时长 1–600 分钟、合计 ≤600 分钟；不传则按旧的单个 `type/typeCustom/durationMin` 生成 1 项）**；`location` 去控制字符、压空白、截断到 120 字；`type='other'` 时可选传 `typeCustom`（去控制字符、压空白、≤12 字，作为 `typeLabel` 展示；其它类型忽略）；公开时备注、定位与所有自定义运动名一起做敏感词校验；返回记录（含 `exercises` 列表，多项时 `typeLabel` 为「有氧 等 2 项」）+ stats + 新解锁徽章 + 补卡券余额 |
| GET | `/checkins?month=YYYY-MM` | 是 | 月历数据（每日含 `exercises` 列表与汇总 `typeLabel`） |
| GET | `/checkins/:date` | 是 | 某日详情 |
| DELETE | `/checkins/:id` | 是 | 撤销（仅当天创建的正式打卡；动态与点赞一并删除，记录上的照片文件同步从磁盘清理） |
| GET | `/feed?cursor=&limit=20` | 否 | 首页「大家的打卡」动态流（公开只读，游标分页） |
| POST / DELETE | `/checkins/:id/like` | 是 | 点赞 / 取消赞（幂等） |
| POST | `/checkins/:id/reactions` | 是 | 快捷回应（切换）：`{ code: 'awesome' \| 'keep' \| 'me_too' \| 'stretch' }`；已回应则取消、否则加上；返回该动态最新 4 个预设回应 `{ reactions: [{ code, count, mine }] }`；动态不可见 404，code 非法 400 `BAD_REACTION` |
| POST | `/checkins/:id/report` | 是 | 举报动态（原因 + 补充说明） |
| GET | `/leaderboard?board=goal` | 是 | 同目标榜：与当前用户 `goal` 相同的用户的本周榜（规则同周榜）；`period.label` 带目标名（如「同目标「减脂」本周」）；额外返回 `goal: { code, label }`（当前用户目标，供前端展示与「去改目标」引导） |
| GET | `/leaderboard?board=rookie` | 是 | 新星榜：`users.created_at` 在最近 30 天内的用户累计正式打卡天数（相同比累计时长）；额外返回 `rookie: { eligible, since, createdAt }`（我是否还在 30 天新星期内、窗口起始日、我的注册日） |
| GET | `/stats/summary` | 是 | 连续 / 累计 / 本周次数与时长 / **上周 `lastWeek`（start, end, count, minutes，本周 vs 上周对比用）** / 本月（v4.0 起无本周完成率） |
| GET | `/stats/trend?range=week\|month\|90d` | 是 | 每日时长序列 + 类型分布（只统计正式打卡；多项运动按每项各自的类型与时长累计次数 / 分钟，占比按各项合计分钟计算） |
| GET/POST | `/body-records`；DELETE `/body-records/:id` | 是 | 体重体脂记录（同日覆盖） |
| GET | `/leaderboard?board=week\|streak\|total\|goal\|rookie&limit=50` | 是 | 榜单列表 + 我的排名（并列同名次、下一名跳号）；`me.percent` = 超过同榜多少比例的人；公开上榜但未进榜时 `me.rank=null` 并带引导文案 `gapText` |

认证接口 `/api/auth/code`、`/login`、`/logout`、`/me` 全部由主站提供，本项目不重复实现。

## 数据表（peigexing 库内，全部 fit_ 前缀）

`fit_user_profiles`、`fit_checkins`（`UNIQUE(user_id, checkin_date)`，含 `exercises` JSON 多项运动明细（v5.0，`[{ type, typeCustom, durationMin }]`，老库启动自动补列；为空时回退单个 `type/type_custom/duration_min`）/ `type_custom` VARCHAR(20)「其他」类型的自定义项目名 / `is_makeup` / `is_public` / `admin_hidden` 后台下架标记 / `location` VARCHAR(120) 定位地点名称 / `photos` JSON 照片地址数组；老库启动时自动补 `location`、`admin_hidden`、`type_custom` 列）、`fit_checkin_likes`、`fit_checkin_reactions`（快捷回应：`checkin_id` + `user_id` + `code` 主键、`created_at`）、`fit_reports`（含 `status` pending/dismissed/hidden/restored、`handled_at`，唯一键 `(checkin_id, reporter_id)` 老库去重后自动补建）、`fit_feedback`（意见反馈：`content` / `contact` / `page` / `status` new/done / `handled_at`）、`fit_body_records`、`fit_achievements`、`fit_user_settings`、`fit_user_stats`。

- 历史表说明：`fit_plans`、`fit_plan_items` 及 `fit_checkins.plan_id` / `items` 为计划功能下线前的归档数据，代码不再读写；新建库不创建这两张计划表，新打卡 `plan_id` 恒为 NULL。
- 主站 `users`、`sessions` 只读不写；账号资料修改与注销都回主站。
- 首次访问自动补档（profile / settings / stats）并按自然月惰性发放补卡券（上限 3 张）。
- 打卡 / 撤销 / 补卡后按 `fit_checkins` 全量重算 `fit_user_stats`（连续、最长连续、累计、总时长）。

## 打卡定位（类微信朋友圈「选择位置」）

- 入口：打卡弹层「定位（选填）」→ 虚线按钮「添加定位」→ 内联地点选择器（搜索框 + 提示 + 地点列表）。选中后显示已选地点行（定位图标 + 地点名 + 「重新定位」+ 移除 ×），提交时作为 `location` 字段随打卡保存。补卡弹层同样支持（补卡不进公开动态流）。需 HTTPS 或 localhost 才能调用浏览器定位。
- 正常浏览器（有精确定位）：`navigator.geolocation.getCurrentPosition`（6 秒超时、允许 60 秒缓存）→ `GET /fit/api/geo/places?lng=&lat=` 高德周边搜索（2km，按距离由近到远，最多 20 条，过滤公共厕所 / 停车场等），列表项显示名称、区域地址、距离（m/km），点选即回填。
- 搜索：搜索框输入关键词 350ms 防抖 → `GET /fit/api/geo/places?keyword=&lng=&lat=` 高德文本搜索（有坐标时按直线距离排序并显示距离）；列表第一项固定为「使用「关键词」」自定义选项，可直接用输入的名称作为地点；远程搜索失败时只显示自定义选项 + 错误提示。
- App 内置 WebView（`navigator.geolocation` 被禁用/拒绝/超时）：自动调 `GET /fit/api/geo/ip` 按网络 IP 估算到城市级 → 提示「当前环境无法精确定位，已按网络估算到「广东省深圳市」，可搜索或直接输入地点名称」，列表提供「使用当前城市」选项，搜索时用该城市（`city=深圳市`+`citylimit=true`）限定范围；IP 也算不出（内网 / 查不到）→ 提示「当前环境无法自动定位，可搜索或直接输入地点名称」并自动聚焦搜索框。任何情况下都不阻断提交。
- 展示：首页动态流卡片（备注下方，定位图标 + 地点名）与日历日期详情（「定位」一行）；月度列表不返回。
- 隐私：只保存地点名称文本（≤120 字），不保存经纬度与 IP；只有用户主动点击「添加定位」才请求位置/网络估算；公开到首页时会随动态展示地点名（隐私政策已说明会调用高德地图做地点选择与按 IP 粗略估算到城市级）。
- 保留接口：`GET /fit/api/geo/reverse?lng=&lat=`（经纬度 →「省市区·最近地点」文本，当前前端未使用，可作备用）。
- 依赖配置：`AMAP_WEB_SERVICE_KEY`（与主站共用同一个高德 Web 服务 Key）。本地写在 `fitness/.env`；线上 `deploy.py` 从 `/opt/peigexing/.env` 复制到 `/opt/fitness/.env`。

## 每日提醒 / 举报处理 / 意见反馈（v2.0）

- **每日提醒**：`fit_user_settings.remind_enabled / remind_time` 已有；前端 `web/src/lib/reminder.ts` + `HomeView` 在页面打开期间每 30 秒（及页面重新可见时）检查：到了提醒时间且今天还没打卡 → 弹系统通知（用户已授权浏览器通知时）＋ 站内 toast（含当前连续天数），同一用户同一天只提醒一次（`localStorage: fit:remind:<userId>:<YYYY-MM-DD>`）。我的页开启提醒时先申请浏览器通知权限：授权成功提示"到点会弹系统通知（需页面保持打开或后台运行）"，未授权提示"将在你打开页面时到点提醒"（如实说明，不再"说一套做一套"）。
- **壳 App 本地通知（后台/关闭 App 也能提醒）**：培歌行壳 1.2（`lvyouxianmu/app-shell`）注入了 JS 桥 `window.PeigexingShell.setReminder(enabled, time, checkedToday, streak)`，首页/我的页在加载和改设置时同步提醒设置；壳存 `SharedPreferences(fit_remind)` 并用 `AlarmManager.setAndAllowWhileIdle` 每天到点触发 `ReminderReceiver`：若今天还没打卡（壳里记录的 `checkedDate` ≠ 今天）就发本地通知"今天还没打卡，连续 N 天别断了～"（点击打开 App），随后排下一天；`BootReceiver` 开机后重排；Android 13+ 启动时一并申请 `POST_NOTIFICATIONS`。
- **举报处理**：同一用户对同一条动态只保留一条举报（`UNIQUE(checkin_id, reporter_id)`，重复提交更新原因/说明）；`/fit/admin` 是口令保护的管理页（`FIT_ADMIN_TOKEN`）：举报列表 → 下架（`fit_checkins.admin_hidden=1`，动态从公开流消失、不能再被点赞/举报，作者自己的日历/统计不受影响）/ 忽略 / 恢复显示；`GET /fit/api/admin/*` 未带口令返回 401，未配置口令返回 503。
- **意见反馈**：我的 → 设置卡底部「意见反馈」→ 弹层填写内容（1–500 字，带字数统计）与联系方式（选填）→ `POST /fit/api/feedback`（30 秒限一次）→ 后台「意见反馈」Tab 查看并标记已处理/重新打开；隐私政策已补充反馈信息条目。
- **公开提示**：打卡弹层「公开到首页」说明文案已补全为"昵称头像、类型时长、备注、照片与定位地点"。

## 照片存储

- 上传：`POST /fit/api/uploads`（需登录）→ 存在 `server/uploads/`（线上 `/opt/fitness/server/uploads`），随机文件名 `fitimg_<时间戳><随机>.jpg|png|webp`；单张上限 5MB、仅 JPG/PNG/WebP；前端会先用 canvas 压缩（最长边 1600px，JPEG 0.85），实测手机截图约 120KB/张。
- 访问：`/fit/uploads/<文件名>` 由 fitness 服务静态托管（Nginx 的 `/fit/` 反代已覆盖），`max-age=30d`；文件名随机不可枚举，仅用于打卡照片展示。
- 校验：打卡保存时 `photos` 只接受符合 `/fit/uploads/fitimg_<字母数字>.jpg|jpeg|png|webp` 的地址且最多 3 个；撤销打卡后服务端删除对应文件。
- 孤儿照片清理：上传了但没保存进任何打卡的文件（用户取消/关闭弹层）由服务端定时清理（启动时 + 每 6 小时，仅删除超过 7 天且未被任何 `fit_checkins.photos` 引用的 `fitimg_*` 文件）。
- 部署：`scripts/deploy.py` 只覆盖代码与 `web/dist`，不会动线上的 `server/uploads/`（备份包也不含用户照片，如需一并备份请单独备份该目录）。
