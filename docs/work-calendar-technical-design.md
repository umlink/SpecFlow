# 工时日历通用节日规则与日期计算方案

修订日期为 2026-12-04。本轮按用户最新要求，将方案收敛为与具体年份无关的 JSON 节日规则，由后端按日期范围计算结果。规则示例见 [work-calendar-rules.example.json](work-calendar-rules.example.json)。已按本方案实现范围接口、月视图与日报当天查询。运行时规则位于 `server/src/modules/timesheets/data/cn-work-calendar.rules.json`，示例保持相同内容。

## 1. 目标与边界

- JSON 保存可跨年复用的计算规则，公历日期、农历日期及节气分别使用明确类型，除夕按春节前一天表达。
- 后端接收界面实际显示的日期范围，计算对应节日日期与名称。月视图包含前后补齐的跨月日期，跨年范围也一次返回。
- 月历在节日本日直接显示特殊图标和节日名称，例如“清明节”。日期数字与节日文案统一使用节日红，悬停仍可按现有权限和日期规则填工时。
- 首期采用 CN 日历。calendarTimeZone 为节气和农历算法采用的中国民用日历时区，组织今天仍按已有 tenant timezone 确定。
- 交付结构采用规则文件和只读接口，规则修改通过 Git 与应用发布维护。规则文件不包含逐年日期清单。

通用规则能确定节日本日。连续休假区间及调休补班由具体安排决定，不能从节日本日自动推出。本示例仅定义节日日期与标注，不将其直接设为完整的放假排班来源。

## 2. 当前实现与复用点

| 位置                                                             | 当前情况                                   | 实施位置                                   |
| ---------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------ |
| server/prisma/schema.prisma 的 TenantSettings                    | 已有 timezone、workdays                    | 日期接口复用当前组织设置                   |
| server/src/modules/workspace/dto/workspace.dto.ts                | workdays 使用周一1至周日7，允许空数组      | 组织工作周判定保留同一数字约定             |
| web/src/features/timesheets/my-time-month-view.tsx               | 含跨月补齐日期，按服务端组织工作周判断警告 | 增加节日数据与图标，工作日规则仍有独立来源 |
| server/src/modules/timesheets/timesheets.service.ts 的 reportDay | 返回组织当天、工时快照与规则               | 共用节日服务返回当天 calendarDay           |
| web/public/skills/specflow/references/dailyrpt.md                     | 根据代码证据或手动输入填报                 | 采用平台返回的节日名称，复用现有提交规则   |

## 3. JSON 结构与规则解释

示例文件包含 schemaVersion、calendarCode、calendarTimeZone 和 rules。每条规则拥有唯一 id、展示 name 及 type。类型采用 Zod 可区分联合校验，各类型只接收对应字段。

| type       | 字段                                   | 计算含义                                              |
| ---------- | -------------------------------------- | ----------------------------------------------------- |
| gregorian  | month、day                             | 对查询涉及的每个公历年生成固定月日                    |
| lunar      | month、day、leapMonth、可选 offsetDays | 农历日期转换为公历，按自然日偏移；除夕为正月初一前1天 |
| solar_term | term                                   | 按节气算法计算中国民用日历日期，清明使用 qingming     |

规则包含元旦、除夕、春节、清明、劳动节、端午、中秋和国庆，以及元宵、龙抬头、七夕、重阳、寒衣和腊八，共14条。该文件用于节日标注，不表示这些日期之间存在连续假期。

算法集中使用 MIT 许可的 `lunar-typescript@1.8.7`，固定依赖版本。规则声明与算法版本分别维护，不在 JSON 中保存逐年结果。算法异常通过 festivalStatus=unavailable 明确表达，不能把它解释为没有节日。

## 4. 计算流程与跨年处理

1. 严格验证 startDate、endDate，范围最多42天，开始不晚于结束。
2. 遍历闭区间内每个公历日期，固定公历规则直接匹配月日，农历规则匹配当天的农历月日及闰月标记。
3. 除夕反向偏移1日后匹配非闰正月初一，因此腊月29与30均可处理；跨年无需调用方拆分。
4. 清明使用算法库中国民用日历的节气日期。
5. 同一天全部命中规则聚合为 festivals 数组，前端绘制一个图标、合并名称和一个农历标签。
6. 普通日期的 festivals 为空数组，仍提供农历日期；农历显示格式例如“正月十五”。转换失败返回 unavailable 与 null 农历。
7. 组织工作周独立计算 isWorkday，周日转换为7，空工作周保持为空；scheduleSource 固定为 tenant_workdays。

## 5. 接口与展示

已增加 GET `/api/tenants/{tenantId}/my-time/calendar`，复用当前账号及组织资格，startDate/endDate 为当前月历实际可见范围。

响应包含 dateRange、calendarCode、timezone 和完整 days。每项包含 date、festivals、lunarDateText、isWorkday、scheduleSource、festivalStatus。festivals 中每项为 id 和 name，festivalStatus 区分 calculated 与 unavailable。

- 月视图按日期建立 Map，当前可见范围最多42天，只增加一次日历查询。
- 节日本日直接显示 PartyPopper 图标和节日名称，例如“清明节”，名称来自 festivals，名称下方显示农历月日；通用 Tooltip 展示完整名称与农历。
- 节日日期数字、名称及节日图标统一使用项目红色语义色 text-destructive，兼容浅色与深色模式。日期红色优先于普通日期的默认色或未来日期灰色；补齐的跨月节日采用稍浅红色与常规字重。
- 同一天多个节日时保留全部名称，在同一个标注中展示，避免重复图标；窄格允许文案换行。节日名称与工时小时数分区展示，日期红色不覆盖工时状态色。
- 有工时的格子继续按8h阈值显示绿、黄数字和浅底色，日期高亮使用当前的直角黑色内描边。
- 节日图标不改变添加和明细入口。非未来日期仍可 hover 或键盘聚焦添加，未来日期仍沿用现有禁用规则。
- 日历加载或失败不阻塞工时查看与添加。失败使用统一 AlertDialog 和重试入口，失败不能当成没有节日。

日报当天查询新增 calendarDay，复用同一服务。Skill 展示当天节日及农历信息，保持已有记录核查、手动本笔/自动目标、来源排除与幂等提交。

### 未填警告口径

本次保持组织工作周作为排班来源，节日仅作标注，包含传统节日的工作日仍可显示未填警告。连续休假与调休补班不在本规则范围。

## 6. 文件与实施顺序

| 顺序 | 位置                                                                                | 内容                                           |
| ---- | ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1    | server/src/modules/timesheets/data/cn-work-calendar.rules.json                      | 采用已核对的通用规则文件                       |
| 2    | timesheets/work-calendar.service.ts、dto/work-calendar.dto.ts、timesheets.module.ts | 严格规则校验、日期转换、范围生成、同日节日合并 |
| 3    | timesheets.controller.ts、timesheets.service.ts、dto/time-reports.dto.ts            | 网页范围接口与日报当天节日属性                 |
| 4    | web/src/features/timesheets/api.ts、queries.ts、schemas.ts、my-time-month-view.tsx  | 日期范围读取、节日图标、Tooltip与原录入入口    |
| 5    | 相关正式文档、OpenAPI、前端生成类型                                                 | 当前规则范围与接口契约同步                     |
| 6    | Skill 分发源、指纹、版本和ZIP                                                       | 更新日历消费方式并升版；仅同步已安装副本       |

Nest 构建通过 compilerOptions.assets 复制规则 JSON，服务以 import.meta.url 的相对路径读取并严格校验，开发 watch 同步资源变化。

## 7. 验证边界

验证按受影响范围覆盖以下场景；各项是否通过以实际运行结果为准。

- 多个公历年的固定日期、农历跨年、闰月不重复标节、腊月29/30、清明节气日期、同日多节。
- 12月跨1月、跨春节、月历补齐日期和算法支持范围边界。
- 组织周日为7及空工作周，节日信息和排班来源各自准确。
- 节日名称常显，日期数字与文案同为节日红；普通日期、跨月浅色及深色模式各自正确。
- 节日Tooltip、同日多节名称、窄格换行、hover添加日期预填、未来限制、工时明细和日历失败重试。
- 网页与Skill返回相同节日结果；严格校验身份和组织。
- 改动文件 lint/格式、受影响类型、直接相关测试及契约同步；按实际资源加载配置变化运行必要构建。

目标为一份通用规则跨年复用、节日日期可解释且有验证依据、页面可以标注并按现有规则填工时。
