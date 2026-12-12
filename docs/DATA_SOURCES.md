# 数据源与采集

## 可信度顺序

1. 官方公开定价页或官方公开 JSON。
2. Apple App Store storefront 页面。
3. 官方帮助中心或官方文档。
4. 登录后的官方会员页面。
5. 管理员人工录入并附官方证据。

第三方媒体和聚合站只用于发现线索，不作为订阅与品牌价格来源。API 价格排行榜是
唯一明确例外，见下节。

## 公开栏目快照来源与发布

`/channels`（卡网报价）和 `/api-transit`（API 中转站）使用独立的公开快照数据集，
不改变官方订阅/API 价格来源的口径，也不把第三方聚合站自动升级为可信价格证据。每个
快照来源必须先经过人工审核，核对公开性、访问条款及拟展示的事实字段范围，并记录
来源说明；不得使用需要登录、绕过访问控制、用户任意提交的 URL 或含凭据的接口。

原站直采现支持 `PUBLIC_TRANSIT_DIRECT_SOURCES=sub-callai-one,wawazz`；卡网直采已停用，
`PUBLIC_CHANNELS_DIRECT_SOURCES` 必须留空。历史范围、频率及价格单位见
[`PUBLIC_DATA_SOURCE_REVIEW.md`](PUBLIC_DATA_SOURCE_REVIEW.md)。同一领域直采与快照
URL/file 互斥。可先执行 `npm run collect:public -- --domain=all --dry-run`，不需要
数据库且不写库。选定中转来源任一失败保留整批旧快照；商家和中转分别处理。

- GitHub Actions 运行 `npm run collect:public -- --trigger=scheduled --domain=all`，
  通过 `PUBLIC_CHANNELS_SNAPSHOT_URL` 和/或 `PUBLIC_TRANSIT_SNAPSHOT_URL` 指定已审核
  的来源，或配置 DIRECT_SOURCES 原站 ID。至少配置一个来源；只配置一个域时，另一域明确跳过；全部缺少或
  `PUBLIC_DATA_DATABASE_URL` 缺少时，任务在采集前失败。
- 采集器在 GitHub runner 上顺序请求（并发上限 1），仅允许 HTTPS，拒绝凭据、私有主机、
  重定向和超大响应，并使用固定超时；不使用 VPS 的 WARP/代理、SMTP、`DATA_SYNC` 或
  旧的官方 `collect` 入口。连接串和完整 URL 不写入日志。
- 每个 payload 先做版本化 schema 校验，再以 `generation_id` 和领域事务原子发布到独立
  的 `PUBLIC_DATA_DATABASE_URL`。空结果、结构变化或写入失败不会清空上一有效 generation；
  本轮失败由下一次定时运行或人工 `workflow_dispatch` 重试。
- 首次启用前必须由受控发布流程完成公开表的 migration、备份和回滚准备；定时 workflow
  不执行 `db:migrate`。迁移实际使用 `DIRECT_DATABASE_URL` / `DATABASE_URL`，远端目标
  映射按 `VPS_OPERATIONS.md` 执行；PUBLIC_DATA_* 变量不改变 Drizzle 的迁移目标，
  迁移账号不能作为定时采集凭据。
- VPS 继续运行官方价格 collector 和既有 timer；网页及公开栏目页面只读已发布 generation，
  请求期间不访问上游，也不因上游慢或失败增加 VPS 负载。
- `PUBLIC_DATA_INDEXING_ENABLED` 是 Web 侧 SEO 门禁；公开表 migration、首轮健康快照和
  数据质量检查完成前保持 `false`，此时栏目可供人工查看但 metadata 为 `noindex, follow`，
  sitemap 不列出栏目。

## models.dev API 价格排行榜数据源

- 榜单与模型详情的唯一读取源为 `anomalyco/models.dev`，每 4 小时先解析 `dev`
  当前 commit SHA，再下载该固定提交的 TOML 快照。
- canonical model、lab、provider 和 provider offering 独立入库；完整执行
  `base_model`、相同 ID、provider-scoped ID、继承、覆盖和 `base_model_omit` 规则。
- 输入/输出价格单位固定为 USD / 百万 tokens。排行榜最低价只在有效 Provider 的
  非零报价中分别计算，`alpha`、`deprecated` 和零价不参与最低价；详情仍保留状态、
  零价与全部价格层级。若仅有零价，默认筛选会隐藏该模型，取消筛选后价格显示 `—`。
- `lib/data/model-catalog-overlay.json` 可增加本站 provider/model/offering。冲突必须显式
  `override: true` 并填写原因，offering 还必须提供 canonical ID、来源 URL 与更新时间。
- 导入按内容哈希做差异比较，单事务发布。数量坍缩或 schema 失败时保留上一有效快照；
  仅变化模型失效并主动预热 ISR 页面。
- 成功 import 持久化待失效模型 ID，只有 revalidate 与预热全部成功后才标记完成；
  下轮遇到相同快照但上轮下游失败时会重放失效。历史快照重新出现时会作为新 import
  恢复其内容，而不是被历史哈希短路。
- 抓取、校验或持久化失败作为 `community_catalog` 来源写入统一错误生命周期；只有连续
  两次 scheduled 失败或开放 8 小时才升级告警，成功导入会解决开放错误。
- models.dev 使用 MIT License，见
  `https://github.com/anomalyco/models.dev/blob/dev/LICENSE`。数据按原样提供，页面保留
  固定 commit 证据与 `models.dev` / `local overlay` 来源标识。

## 采集适配器类型

| 类型              | 适用来源               | 策略                                |
| ----------------- | ---------------------- | ----------------------------------- |
| `static_html`     | 官方文档、公开定价页   | HTTP + ETag + HTML fixture          |
| `json_endpoint`   | 页面公开加载的 JSON    | Schema 校验 + 版本记录              |
| `dynamic_page`    | 公开但由 JS 渲染的页面 | 发现版本化公开 JS，禁止绕过登录保护 |
| `app_store`       | Apple storefront       | 按 App ID 和 storefront 采集        |
| `manual_official` | 询价或无法稳定采集     | 管理员录入 + 官方链接 + 证据        |

## 海外四个平台

| 产品    | 主数据源             | 备注                |
| ------- | -------------------- | ------------------- |
| ChatGPT | App Store storefront | App ID `6448311069` |
| Gemini  | App Store storefront | App ID `6477489729` |
| Claude  | App Store storefront | App ID `6473753684` |
| Grok    | App Store storefront | App ID `6670324846` |

当前固定采集 46 个 storefront，覆盖北美、欧洲、东亚、东南亚、南亚、中东、
拉美、非洲和大洋洲，并包含菲律宾、巴基斯坦、越南、印度尼西亚、埃及等常见低价区。
每个应用与 storefront 是独立来源，单区失败不会阻断其他地区。官方页面返回 404
时记为“此区未上架”，不计作解析故障；后续按可验证性继续扩展。

Apple 公开页面通常只显示本地化项目名称和价格，不保证暴露 StoreKit `productId`。内部套餐映射以人工维护的 canonical plan 为准，无法确认时保持独立。

App Store 的公开 IAP 清单可能在月付、年付或不同容量套餐集合之间切换。采集器按
canonical plan 保存多次响应的并集，不把单次清单变短视为整个来源失效；同一套餐的新
价格仍按正常变更处理。

公共价格历史另做账期可比性筛选：App Store 前后金额均为正、最大金额达到最小金额
六倍或以上，且任一原始套餐名称在同产品的 App Store 记录中曾对应其他账期时，
暂不公开该事件。证据可以来自其他 storefront，不跨产品或跨渠道推断；不根据
名称正则猜测各国语言中的账期；只对同名比较统一大小写和首尾空白，不作语义模糊匹配。六倍阈值与
采集器在同批同名 IAP 中推断年付价格的阈值一致；跨批次仅出现其中一档时，原有
月付默认值不足以证明账期一致。筛选使用两条 observation 的 `raw_plan_name`，
不使用可能更新的套餐展示名称；数据库记录保留供复核，不据此断言官方没有改价。
非 App Store、零价变化、没有同名多账期记录的大幅变动不受此规则影响。
历史记录可能包含推断错误，因此筛选仍可能暂缓真实调价；未发现歧义记录也不是
账期正确的保证。该规则同时应用于
产品历史、价格变化页及 RSS/CSV/JSON；当前报价采集仍需单独核对账期歧义。

## 国内订阅来源（15）

| 排名 | 产品                       | 已采集价格                          | 官方入口                                                               |
| ---: | -------------------------- | ----------------------------------- | ---------------------------------------------------------------------- |
|    1 | 智谱 GLM 资源包            | 限量 Token 资源包                   | `https://bigmodel.cn/activity`                                         |
|    2 | 智谱 GLM Coding Plan       | Lite / Pro / Max 月、季、年付       | `https://www.bigmodel.cn/claude-code`                                  |
|    3 | Kimi                       | Plus、Pro、Max、Ultra 月付          | `https://www.kimi.ai/zh-hans/help/membership/membership-pricing`       |
|    4 | 阶跃星辰                   | 周卡与四档月卡                      | `https://chat.stepfun.com/subscription`                                |
|    5 | MiniMax                    | 全球 M Plan 月付、年付（USD）       | `https://www.minimax.io/m-plan`                                        |
|    6 | 通义千问                   | 个人 Token Plan                     | `https://help.aliyun.com/zh/model-studio/token-plan-personal-overview` |
|    7 | 百度千帆                   | Token 福利包                        | `https://cloud.baidu.com/doc/qianfan/s/Smoghsq3g`                      |
|    8 | 讯飞星火                   | Token Plan                          | `https://www.xfyun.cn/doc/spark/TokenPlan.html`                        |
|    9 | 百度文心快码 Comate        | 免费、专业、旗舰版                  | `https://cloud.baidu.com/doc/COMATE/s/rlnvnio4a`                       |
|   10 | 阿里 Qoder CN              | Free / Pro / Pro+                   | `https://help.aliyun.com/zh/lingma/billing-description`                |
|   11 | TRAE                       | 全球 Free / Pro / Pro+ / Ultra 月付 | `https://www.trae.ai/pricing`                                          |
|   12 | 腾讯 CodeBuddy / WorkBuddy | 体验版和三档连续包月                | `https://www.codebuddy.cn/docs/ide/Account/pricing`                    |
|   13 | Xiaomi MiMo Token Plan     | 四档月付与年付                      | `https://mimo.mi.com/docs/zh-CN/price/token-plan`                      |
|   14 | 华为云 MaaS Token Plan     | 四档月付                            | `https://support.huaweicloud.com/price-maas/price-maas-0035.html`      |
|   15 | 商汤 SenseNova Token Plan  | Free 公测；付费档未发布             | `https://www.sensenova.cn/token-plan`                                  |

智谱 GLM 资源包固定置顶。所有来源均从无需登录的官方页面或页面公开加载的版本化
JavaScript 中解析；登录后才能看到且没有公开价目表的会员不发布价格。

Kimi 会员按公开表头定位月付列，兼容人民币地区页和 `kimi.ai` 中文国际页的 USD 月付；
原币金额保持 USD，并沿用 FX 快照生成参考价；价格变化只与同币种历史基线比较，地区页
从 CNY 迁移到 USD 时不会产生伪降价事件。TRAE 只使用公开价格页暴露的免登录数据；
当前读取 `trae.ai` 全球官网定价页自身调用的公开免登录
`ug-normal.trae.ai/trae/api/v1/pay/sellable_product_list` 产品清单，限定月付 USD；2026-09-17
官网只公开 Free、Pro、Pro+、Ultra 四档月付，Lite 不再出现在公开清单中，不使用受区域限制的中国站；
VPS 的页面 SSR 返回 `isProductListFallback=true`，不可采用其中的旧价；若官方产品清单
无法返回完整四档月付报价，也拒绝写入并保留最后有效报价。VPS 与其他地区可能得到
不同金额，不能混作同一轮价格；若官方公开入口不再提供可验证的价格载荷，采集失败。

华为云 MaaS 按 2026-12-10 官方文本生成表核验。结合退役公告排除贵阳一区已下线的两款 openPangu-2.0；保留 6 个型号、8 个时段或默认档、22 个公开单价。GLM-5.2 缓存列未公开，不记为零；不采用示例计算或不同区域的价格。生产仍需能读取同一官方页面。

2026-12-12 核验：CodeBuddy 使用官方帮助中心个人会员表，排除旧青春版、老用户 ¥58 过渡续费以及企业/积分报价。GLM 读取官方路由依赖，九个套餐账期身份齐全才接收；新版空价格表不回退为旧资产报价。

百度千帆 2026-12-11 版计费文档使用人民币／百万 Token。只读取有核验模型 ID 的标准在线推理报价；区分版本、上下文、峰谷和促销，忽略 OCR/批量，避免将旧文档千 Token 倍率套到新版。已退役 Kimi-K2.6 按官方退役公告排除。MiniMax 按量采用国际站新价表，保留 M3 服务和上下文各档，同时区分视频分辨率、时长和实际金额；第三方托管以及老用户专属音乐报价不并入新用户公开比价。

当前阶跃星辰 AI 会员官网只可确认权益，无法核验金额，天翼 AI 当前公开文档也未确认货币报价；采集失败时保留历史并标为过期，不用 Step Plan、旧 TeleMM 或示例价格代替。

## 保留的国内官方 API 采集（16）

| 排名 | 产品                 | 采集范围                                      | 官方入口                                                          |
| ---: | -------------------- | --------------------------------------------- | ----------------------------------------------------------------- |
|    1 | DeepSeek             | 官网全部模型的输入、缓存与输出                | `https://api-docs.deepseek.com/zh-cn/quick_start/pricing/`        |
|    2 | 豆包 / 火山方舟      | 公开价格卡中的全部模型与计费项                | `https://www.volcengine.com/product/ark`                          |
|    3 | 通义千问 / 百炼      | 中国内地人民币模型表的全部行与阶梯            | `https://help.aliyun.com/zh/model-studio/model-pricing`           |
|    4 | Kimi / Moonshot      | 中国站三款当前模型与四类 CNY Token 价         | `https://platform.kimi.com/`                                      |
|    5 | 腾讯混元             | 语言、多模态、图片、视频、向量及批量任务表    | `https://cloud.tencent.com/document/product/1823/130055`          |
|    6 | 文心 / 百度千帆      | 标准在线推理价，保留版本、上下文和时段        | `https://cloud.baidu.com/doc/qianfan/s/wmh4sv6ya`                 |
|    7 | 智谱 / BigModel      | 公开 JavaScript 中全部 GLM 模型价格组         | `https://bigmodel.cn/pricing`                                     |
|    8 | MiniMax              | 全球语言、语音、视频、音乐等按量价目表（USD） | `https://platform.minimax.io/docs/pricing/overview.md`            |
|    9 | 阶跃星辰             | Step Plan 主套餐和加购项                      | `https://platform.stepfun.com/docs/zh/step-plan/pricing`          |
|   10 | 讯飞星火             | 全部模型积分消耗，按标准成员公开比例折算      | `https://www.xfyun.cn/doc/spark/TokenPlan.html`                   |
|   11 | Xiaomi MiMo          | 人民币区的文本、语音及联网服务表              | `https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go`              |
|   12 | 百川智能             | 主模型、向量、文件存储与助手等公开计费项      | `https://platform.baichuan-ai.com/prices`                         |
|   13 | 美团 LongCat         | LongCat-2.0 全部限时折扣项                    | `https://longcat.chat/platform/docs/zh/pricing/long-cat-2.0`      |
|   14 | 硅基流动 SiliconFlow | 公开价格卡中的全部模型及输入、缓存、输出      | `https://siliconflow.cn/pricing`                                  |
|   15 | 华为云 MaaS          | 官网表内全部模型与计费项                      | `https://support.huaweicloud.com/price-maas/price-maas-0002.html` |
|   16 | 中国电信 TeleAI      | 公开产品数据中的全部金额与 QPS 单位           | `https://www.teleai.com.cn/product/Multimodal`                    |

讯飞未公开统一按量后付费价，因此页面明确展示“标准成员折算”，不描述为按量价。
TeleAI 当前公开的是 QPS 产品价，不伪装成 Token 单价。

MiniMax 中国站 `platform.minimax.cn` 在 VPS 出站路径持续返回 WAF 拦截页，因此从
2026-09-15 起改采无需登录且可直接读取的官方全球文档 `platform.minimax.io`。来源 ID
保持不变，原币切换为 USD；Token Plan 只接受明确标注月付或年付的公开价格，按量价继续
保留各模型和计费档位。旧 `platform.minimaxi.com` 同样不能作为成功报价。

## 保留的海外官方 API 采集（4）

| 排名 | 产品       | 采集范围                                          | 官方入口                                                   |
| ---: | ---------- | ------------------------------------------------- | ---------------------------------------------------------- |
|   17 | OpenAI API | 标准实时、短上下文的输入、缓存输入与输出 Token 价 | `https://developers.openai.com/api/docs/pricing`           |
|   18 | Claude API | Base Input、Cache Hits 与 Output Token 价         | `https://platform.claude.com/docs/en/about-claude/pricing` |
|   19 | Gemini API | Paid Tier 的 Standard 输入、缓存与输出 Token 价   | `https://ai.google.dev/gemini-api/docs/pricing`            |
|   20 | xAI Grok   | Text API 的短上下文输入、缓存与输出 Token 价      | `https://docs.x.ai/developers/pricing`                     |

这些官方 collector 继续服务品牌落地页与历史价格观察，但新的 API 价格排行榜和
模型详情不读取这些报价，也不再产生旧 API 排名事件。Batch、Flex、Priority、长上下文、
免费层、退役或限量模型，以及图片、音频、工具调用等非 Token 项目不进入旧历史口径。
为避免历史型号淹没当前价格，采集阶段只保留官网仍在售的最新主力系列：OpenAI
保留 GPT-6 Astra、Sol 与 Luna，Claude、Gemini 和 Grok 保留各自当前主力型号；
海外平台参与排行榜的模型上限为 10 个，国内平台仍为 2 个。

xAI Grok API 当前主力型号包含 Grok 4.6；其公开短上下文标准价按每百万 tokens
缓存输入 $0.50、输入 $2、输出 $6 采集，规则版本为 `grok-api-v4`。官方页面仍是
价格依据，模型版本和可用性变化时必须同步更新规则、fixture 与目录回退数据。

### API 规则维护

- 平台入口与调度仍在 `lib/collectors/adapters/official-pages.ts`。
- 20 个平台各自的规则集中在
  `lib/collectors/adapters/api-pricing/rules.ts`，每个平台只有一个具名函数；官网
  列名、DOM 选择器或公开 JavaScript 结构变化时，只修改对应函数。
- `lib/collectors/adapters/api-pricing/shared.ts` 只负责跨平台通用能力：展开
  `rowspan`、读取表格、识别输入/缓存/输出、单位换算和去重。平台例外不得塞进
  通用函数。
- 每次规则变更同时升级该来源的 `parserVersion`，并补充成功、缺字段、增删行
  fixture。版本升级会重置条数坍缩基线，但不会删除最后一次有效报价。
- 排行只使用明确规范化为 `/百万 tokens` 的报价；QPS、图片、小时、积分和订阅
  套餐仍在平台完整价目中展示，但不参加 Token 单价排行。

## 已调研但暂不接入

- 商汤 SenseNova API 价格页当前返回 404，不能作为稳定来源。
- 360 官方价目页当前显示“暂无数据”。
- WPS AI、豆包专业会员、腾讯元宝没有无需登录且精确到套餐金额的稳定公开表。
- 01.AI 有产品入口但没有稳定公开价目路由。
- Gitee AI 模型广场对当前服务端采集返回空模型集合，暂不发布。

这些平台只有在官方公开页能稳定、重复地得到明确金额后才接入。媒体报道、搜索摘要和
第三方聚合站只用于发现线索，不作为报价证据。

## 标准输出

```ts
type NormalizedOffer = {
  providerSlug: string;
  productSlug: string;
  canonicalPlanSlug: string | null;
  rawPlanName: string;
  mode: "subscription" | "api";
  channel: "app_store" | "official_web" | "official_api";
  region: string | null;
  storefront: string | null;
  currency: string;
  amountMinor: number | null;
  status: "verified" | "unpublished";
  billingPeriod:
    "week" | "month" | "quarter" | "year" | "one_time" | "usage" | null;
  unit: string | null;
  taxIncluded: boolean | null;
  sourceUrl: string;
  observedAt: string;
  parserVersion: string;
  modelName?: string;
  modelSlug?: string;
  modelOrder?: number; // 官网表格顺序，0 为最靠前
  priceType?: "cached_input" | "input" | "output" | "cache_write" | "other";
  priceTier?: string;
  tierOrder?: number;
  category?: string;
  rankingEligible?: boolean; // 缺省为可排行
};
```

`amountMinor` 在数据库中使用高精度 decimal，可保存
`¥0.025 / 百万 tokens` 这类低于一分钱的 API 单价。只有“未上架”记录允许为
`null`。

外币报价在同轮使用 Frankfurter v2 的人民币基准汇率转换，数据库同时保存原币价、
人民币值、换算率和汇率日期。汇率服务失败时使用最近一次成功快照；没有实时或历史
汇率时整轮停止，不发布缺失人民币参考的新数据。

## 失效检测

任一条件触发 `stale`：

- HTTP 非 2xx。
- 预期价格表或套餐标题消失。
- 币种为空或金额不能解析。
- 国内官方价格表较上一轮下降超过 30%，且至少少 2 条。
- 同一价格跳变超过 50%。
- 页面结构 hash 变化且解析器没有对应 fixture。
- App Store 页面进入验证码或访问限制。

HTTP 404 仅在 App Store storefront 明确代表“该区未上架”时视为正常状态。

连续三次失败升级管理员告警。最后有效价格继续展示，同时标注“数据可能已过期”。
解析器版本升级会重置该来源的条数基线；如确认某个非 App Store 官方页面确实下架了
多档套餐，可用精确来源 ID 单次接受新基线：

```bash
npx tsx scripts/collect-prices.ts --source=<adapter-id> --accept-plan-count-change
```

## 刷新计划

- 官方订阅与 API 价格：VPS `ai-price-collect.timer` 每 4 小时。
- 公开栏目快照：GitHub Actions 每 4 小时；至少配置一个已审核快照 URL 或 DIRECT_SOURCES 原站 ID。
- 汇率：与价格任务同轮更新。
- 官方价格失败重试：15 分钟、1 小时、6 小时。
- 每周人工抽查四个海外产品和三个国内来源。

公开快照 workflow 不自动重试整轮；失败时保留上一有效 generation，并由下一次 schedule
或人工 dispatch 触发重试。若公开表 migration 尚未完成，应先关闭该 schedule，避免产生
预期之外的失败告警。

## Fixture 规则

每个自动适配器必须有脱敏 fixture：

- 一份成功响应。
- 一份关键字段缺失响应。
- 一份套餐新增或删除响应。
- 一份币种或周期异常响应。

解析器未达到测试要求不得加入生产调度。

## API 中转站链接目录

`/api-transit` 与 `/en/api-transit` 仅展示 `transit_directory_entries` 中已发布的网站标题和
中英文一句话介绍，按 `rank` 从小到大排序，整行可点击且不显示原始网址。当前仅保留用户指定的
`https://ai.lowpriceradar.com/`。CallAI 与 WAWA ZZ API 已于 2026-10-08 按用户要求从公开
目录逻辑停用，迁移保留原记录以便审计和回滚，不影响中转报价采集历史。
页面不读取报价数据库，不抓取或列出模型，不提供比价、筛选和可用性统计。
该人工维护目录始终读取管理员写入目标，避免数据库读写目标分离时出现后台已保存但公开页未更新；
它不加入公开报价快照镜像。
既有中转数据 API、详情路由和采集历史保留兼容；目录链接不构成报价或服务质量核验。

收录申请先向 `POST /api/transit/submissions/verification` 提交 `email` 和 `locale` 获取
6 位邮箱验证码，再以 `PUT` 向同一路径提交 `email`、`verificationId` 和 `code` 完成验证。
验证码 10 分钟内有效，最多校验 5 次；验证成功后，最终向 `POST /api/transit/submissions`
提交 `email`、`verificationId`、`url` 和 `description`（一句话介绍）。服务端校验网址后，
通过现有 SMTP 向 `ADMIN_EMAIL`（未配置时使用 `CONTACT_EMAIL`）发送纯文本通知。管理员在
`/admin/transit-submissions` 中审核；通过时可修改标题、链接、中英文介绍、排序和公开状态。
用户输入不会自动抓取或直接公开。

`/channels` 与 `/en/channels` 在没有获准来源时展示“暂无卡网报价”，并复用同一套邮箱
验证和限流基础设施，通过 `/api/channels/submissions` 接收卡网网站及简介。卡网申请使用
独立去重命名空间，管理员通知会明确标注“卡网报价”；它不会被 API 中转目录审核动作误发布。
停用前的卡网快照只保留作审计历史，页面和定时采集均不再使用。

接口限制 8 KiB 请求体、2048 字符网址和 160 字符单行介绍。验证码发送按同一 IP 每 15 分钟
5 次、同一邮箱每 15 分钟 3 次限制，内存键设置 10000 项硬上限并在到期或达到上限时回收。
最终提交按同一 IP 每 5 分钟最多 5 次限制；尝试记录持久化到 PostgreSQL 并按全局 5 分钟
保留期清理。限流和邮箱标识使用服务器密钥 HMAC，不保存原始 IP；验证码只保存密钥 HMAC。

网站按规范化域名去重，忽略 `http/https`、`www`、DNS 尾点和页面路径。申请记录持久化网站、
简介和通知状态；管理员通知成功前暂存加密的申请邮箱并保持可恢复的 outbox 状态，送达后清除
加密邮箱。发送失败或进程
中断后，后续通过验证的同站申请会继续尝试完成原通知；通知成功后返回“已有提交”并提示等待或
联系 `CONTACT_EMAIL`。邮件投递审计中的申请邮箱同样使用服务器密钥 HMAC。数据库迁移新增
`transit_submission_verifications`、`transit_submissions` 和 `transit_submission_attempts`
及相关通知字段和索引。后续迁移新增 `transit_directory_entries` 及申请审核状态；无需新增环境变量。
代码回滚可保留这些表，不得未经授权删除申请数据。

开发环境允许相同协议和端口的 localhost、127.0.0.1、IPv6 loopback 等价来源；生产仍严格
校验配置的来源。生产限流只读取由 Nginx 覆盖的 `X-Real-IP`；Nginx 依赖 Cloudflare-only
防火墙边界，以 `CF-Connecting-IP` 替换上游的 `X-Real-IP` 和 `X-Forwarded-For`，不信任
请求原有的 forwarding header。

## 2026-12-11 来源变更

- models.dev 的 schema 2 在省略更新时间时使用发布日期。能力取自 capabilities，MIME 类型合并为模态。只把成对的文本 Token 单价写入排行榜，保留其他计费明细。社区目录新增服务商不等于已核验其官网价格。
- Kimi 国际站以 USD 标记月付，Plus、Pro、Max、Ultra 分别为 19、39、99、199 美元。新名称使用独立标识，历史套餐不按金额推断对应关系。
- Gemini 从 [AI Studio 官方 Markdown](https://aistudio.google.com/docs/pricing.md) 读取 Gemini 4 Carbon、Neon、Hydrogen、Argon、3.8 和 3.6 Flash、3.5 和 3.1 Flash-Lite。每款要求 Standard、Batch、Flex、Priority 四组完整的美元每百万 Token 输入、输出、缓存价。只有 Standard 参与排行。按观察日期选择 2027 年 1 月 1 日起生效的价格，排除按小时计费的缓存存储。
- Step Plan 由概述页迁到官方计费页。Mini 停止新购，保留历史记录。按月、季、年采集 Plus、Pro、Max，两个加油包按一次性付款记录，合计 11 条。
