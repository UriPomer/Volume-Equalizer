<!-- agent-config:guidelines:start -->
## 项目工作入口

开始工作先核对目标与已确认限制，沿现有 README 和导航读取相关说明。编写或调整文档遵循[文档规范](docs/AGENTS.md)和项目已有语言约定；根指令只留常驻规则和短路由。

项目意图（目标、范围、验收）按[项目意图](docs/AGENTS.md#项目意图)的位置与规则维护，只在用户确认后修改。

当前行为、以后要做的事（含待学习的文章）与决策理由（都在 Agent Notes）、故障和可重复的方法各归其负责位置，按[文档职责](docs/AGENTS.md#每项事实只有一个归属)链接；补全真实内容与验证，不为目录齐全创建空文件。开发、测试和 UI 使用全局约定与已部署 Skill。

测试先读项目自己的政策与运行说明，按[测试分工](docs/AGENTS.md#测试政策与执行入口)区分政策、命令和设施机制；项目导航链接实际架构与测试政策。

需求完成、交付前按[需求结束归档](docs/AGENTS.md#需求结束归档)判断要更新什么，没有内容就不写；项目记忆先查 `.agents/memory/INDEX.md`，只读命中条目；代码事实以当前源码或结构化代码工具为准。

交付前用 project-guidelines Skill 的 check_docs 检查文档，用 doc_tree 生成并展示文件夹树。每次创建、更新或移动文档都要展示：标明位置与职责，移动标明前后路径，并提供文件链接。这是用户交付要求。

项目自己的根规则写在本区块之外；区块内容归 project-guidelines 所有，会随 Skill 更新被替换。
<!-- agent-config:guidelines:end -->

- 改产品行为前核对[项目意图与验收](docs/intent.md)。
- 改音频链路、页面策略或设置时先读[架构](docs/architecture.md)，按[测试政策](docs/testing.md)选择验证。
