# ChooTrace

**让 Mermaid 时序图跑起来。切换分支、模拟重试、检查消息次数，再把选中的路径导出成一张小火车动画。**

[**打开中文版**](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry-zh&lang=zh) · [English](README.md) · [试试邮件审批](https://mingtat.github.io/chootrace/?v=1.1.1#example=approval-zh&lang=zh&choices=1)

手机上只点了一碗拉面，厨房怎么收到了两单？第一单已经送到厨房，手机没等到确认就重试了。接下来要看接口怎么处理同一个单号。

[![第 9 步，重复的下单消息送到厨房。点击打开中文版。](examples/retry.svg)](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry-zh&lang=zh&choices=1,0&step=9)

| 同样重试一次 | 厨房收到的消息 | 检查结果 |
| --- | ---: | --- |
| [每次都新建订单](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry-zh&lang=zh&choices=1,0&step=9) | 2 次 | 第 9 步超出上限 |
| [复用原单号](https://mingtat.github.io/chootrace/?v=1.1.1#example=retry-zh&lang=zh&choices=1,1) | 1 次 | 通过 |

两种结果来自[同一个文件](examples/retry-zh.mmd)。点「＋」增加重试次数，再切换处理方式。点红色的检查结果，就会停在第一次多发消息的位置。

## 检查自己的图

点网页里的 **Mermaid** 粘贴源码，或打开一个本地文件。点「添加规则」选择箭头和允许次数，网页会自动加入一行注释。

```mermaid
sequenceDiagram
  %% expect 接口->>厨房 <= 1
  手机->>接口: 下单
  接口->>厨房: 做一碗面
  opt 手机重试
    手机->>接口: 再试一次
    接口->>厨房: 再做一碗
  end
```

- 切换 `alt / else` 分支，启用或跳过 `opt`，调整 `loop` 次数。标签只作说明，循环默认执行一次，每次沿用同一组选择。
- 规则使用参与者 ID。用 `->>` 表示实线、`-->>` 表示虚线，支持 `<=`、`==`、`>=`。统计整条路径中相同起点、终点和线型的消息，不区分消息文字。分支内的规则只在走到该分支时生效。
- [邮件审批示例](examples/approval-zh.mmd)要求同意后只发一封，退回修改时一封也不能发。点「复制检查报告」就能把各条路径的结果贴进代码评审。检查范围限于图中写明的消息，无法验证真实系统行为。
- 点「保存」可在当前浏览器的「我的路线」中保留多个副本。清理网站数据会删除记录，重要图表请另存 `.mmd` 文件。暂停后分享可以让对方打开同一步骤。

## 放进自己的 README

1. [打开编辑器](https://mingtat.github.io/chootrace/?v=1.1.1)，粘贴下方代码。按方向键逐步查看，或按空格播放和暂停。
2. 选好场景，点击「下载 SVG」，把文件放在 README 同一目录。
3. 在 README 加入 `![一次查询如何经过缓存和数据库](./chootrace.svg)`。

```mermaid
sequenceDiagram
  用户->>API: 查询订单
  API->>缓存: 查找订单
  缓存-->>API: 未命中
  API->>数据库: 读取订单
  数据库-->>API: 已发货
  API->>缓存: 保存查询结果
  API-->>用户: 已发货
```

编辑器在浏览器内绘图，无需登录。点击「分享」会生成含完整原文的链接，包括未选中的分支，任何拿到链接的人都可以阅读和修改副本。分享前请删去内部地址、密钥等敏感信息。导出的 SVG 也会保留图中消息的完整文字。

## 命令行

安装 Node.js 18 或更高版本和 Git 后，可以从 GitHub 直接运行。

```sh
npx --package=github:MingTAT/chootrace -- chootrace route.mmd -o route.svg
```

也可以克隆后离线运行，无需安装依赖。

```sh
git clone https://github.com/MingTAT/chootrace.git
cd chootrace
node cli.js examples/delivery.mmd --theme sakura -o delivery.svg
node cli.js examples/cache.mmd --still 3 -o slide.svg
```

- `--theme` 支持山谷 `alpine`、樱花 `sakura` 和月夜 `midnight`。
- `--seconds` 设置每步时长，范围是 0.5 至 20 秒。
- `--still 3` 导出第 3 步的静态图。网页也能导出双倍分辨率的 PNG。
- `-o` 会覆盖已有的同名文件。

### 每次提交代码时检查路径

```sh
node cli.js examples/retry-zh.mmd --choices 3,1 --check
node cli.js examples/approval-zh.mmd --all
node cli.js examples/approval-zh.mmd --all --json -o review.json
node cli.js examples/retry-zh.mmd --choices 1,1 -o fixed.svg
```

`--choices` 按每个块的开始顺序传整数。`alt` 从 0 开始编号，`opt` 用 0 跳过、1 开启，`loop` 取 0 至 10 次。第一个例子的 `3,1` 表示重试三次，选择第二个分支。

`--check` 检查当前路径，`--all` 在给定循环次数下检查所有可达的条件和可选分支。默认输出 Markdown，`--json` 的步骤下标从 0 开始。规则失败、路径没有启用任何规则、图表无效或超出限制时返回非零退出码，方便加入 CI。重复下单示例故意保留了一条失败路径。

## 交给编程助手

可选的 [Skill](skills/chootrace/SKILL.md) 让助手从代码中找出真实的调用过程。支持该格式的客户端可使用以下命令安装。

```sh
npx skills add MingTAT/chootrace --skill chootrace
```

> 用 ChooTrace 画出这个项目里一次真实的登录请求，从入口追踪到存储和响应。把每一站的代码出处列给我，把 Mermaid 原文和动画放在 docs 目录。

## 支持范围

- 支持常见的 `sequenceDiagram` 消息、`participant A as 名称`、`actor`、单行 `%%` 注释、激活标记及单个 Mermaid 代码块。实线为金色，虚线为薄荷绿。自己调用自己时，火车留在站台。
- 简单流程图可写成 `flowchart LR`，下一行写 `A[用户] -->|查询| B(API) --> C`。列车按书写顺序行进，车站自动排布。
- 每张图最多 8 个站、40 条消息，每行写一条语句。站名最多 36 个字符，消息最多 160 个字符。过长的文字会在图中缩写。
- 支持最多 24 个分支及循环块、16 条规则，展开后最多 120 步，一次比较最多 64 条路径。暂不支持并行、便签和自定义样式。列车速度仅供演示。
- 关闭动画的环境可以查看静态画面。若文档软件过滤 SVG，请导出 PNG。

[更多示例](examples) · [反馈问题](https://github.com/MingTAT/chootrace/issues) · [MIT 开源许可](LICENSE)
