# ChooTrace

**把 Mermaid 图变成一条会跑的小铁路。** 每个服务是一座车站，每条消息是一趟列车。

[**在线试用 →**](https://mingtat.github.io/chootrace/) · [English](README.md) · [外卖配送示例](https://mingtat.github.io/chootrace/#example=delivery)

[![浏览器请求未命中缓存，API 查询数据库，写入缓存并返回结果。点击可编辑。](examples/cache.svg)](https://mingtat.github.io/chootrace/#example=cache)

上图是一个独立的 SVG 文件。它不需要播放器、外部字体或脚本。你可以用它讲解一次缓存未命中、一次 AI 工具调用，或一条从提交代码到上线的流水线。

## 放进自己的 README

1. [打开编辑器](https://mingtat.github.io/chootrace/)，粘贴下方代码。按方向键逐步查看，或按空格播放和暂停。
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

编辑器在浏览器内绘图，无需登录。点击「分享路线」会生成含原文的链接，任何拿到链接的人都可以阅读和修改副本。分享前请删去内部地址、密钥等敏感信息。导出的 SVG 也会保留图中消息的完整文字。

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
- 暂不支持并行、条件块、循环、便签和自定义样式。请选一条实际执行路径，把重试逐条写出。列车速度仅供演示。
- 关闭动画的环境可以查看静态画面。若文档软件过滤 SVG，请导出 PNG。

[更多示例](examples) · [反馈问题](https://github.com/MingTAT/chootrace/issues) · [MIT 开源许可](LICENSE)
