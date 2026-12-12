import { describe, expect, it } from "vitest";
import {
  apiPricingRules,
  parseBaiduApi,
  parseBaiduQianfanOfficial,
  parseBaichuanApi,
  parseDeepSeekApi,
  parseDoubaoApi,
  parseGlmApi,
  parseGrokApi,
  parseClaudeApi,
  parseGeminiApi,
  parseHuaweiMaaSApi,
  parseHunyuanApi,
  parseKimiApi,
  parseLongCatApi,
  parseMimoApi,
  parseMiniMaxApi,
  parseQwenApi,
  parseOpenAiApi,
  parseSiliconFlowApi,
  parseSparkApi,
  parseStepFunApi,
  parseTeleAiApi,
} from "@/lib/collectors/adapters/api-pricing/rules";
import {
  claudeFixture,
  geminiFixture,
  grokFixture,
  openAiFixture,
  type GlobalApiFixture,
} from "@/tests/fixtures/global-api-pricing";
import { hashContent } from "@/lib/collectors/http-client";
import type { RawCollectionResult } from "@/lib/collectors/types";

function raw(body: string): RawCollectionResult {
  return {
    body,
    status: 200,
    sourceUrl: "https://official.example/pricing",
    headers: {},
    contentHash: hashContent(body),
    observedAt: "2026-07-27T10:00:00.000Z",
  };
}

describe("maintainable API pricing rules", () => {
  it("rejects malformed or empty pages for every pricing rule", () => {
    for (const parse of Object.values(apiPricingRules)) {
      expect(parse(raw("<html><body>no pricing data</body></html>"))).toEqual(
        [],
      );
    }
  });

  it("adds model order and the three ranking price types", () => {
    const offers = parseDeepSeekApi(
      raw(`<table>
        <tr><th>模型</th><th>deepseek-v4-flash</th><th>deepseek-v4-pro</th></tr>
        <tr><td>模型版本</td><td>DeepSeek-V4-Flash</td><td>DeepSeek-V4-Pro</td></tr>
        <tr><td>百万tokens输入（缓存命中）</td><td>0.02元</td><td>0.025元</td></tr>
        <tr><td>百万tokens输入（缓存未命中）</td><td>1元</td><td>3元</td></tr>
        <tr><td>百万tokens输出</td><td>2元</td><td>6元</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(6);
    expect(new Set(offers.map((offer) => offer.priceType))).toEqual(
      new Set(["cached_input", "input", "output"]),
    );
    expect(offers.filter((offer) => offer.modelOrder === 0)).toHaveLength(3);
  });

  it("reads every row from Qwen-style model tables", () => {
    const offers = parseQwenApi(
      raw(`<h2>中国内地</h2><table>
        <tr><th>模型 ID（Model ID）</th><th>模式</th><th>输入单价（每百万Token）</th><th>输出单价（每百万Token）</th></tr>
        <tr><td>qwen3.7-max</td><td>标准</td><td>2元</td><td>8元</td></tr>
        <tr><td>qwen3.7-plus</td><td>标准</td><td>0.8元</td><td>3.2元</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(4);
    expect(offers.map((offer) => offer.modelName)).toContain("qwen3.7-plus");
    expect(offers.every((offer) => offer.unit === "/百万 tokens")).toBe(true);
  });

  it("handles duplicate Qwen columns, discounts and invalid rows", () => {
    const offers = parseQwenApi(
      raw(`<table>
        <tr><th>模型 ID</th><th>输入单价</th><th>输入单价</th></tr>
        <tr><td>qwen-discount</td><td>原价 10 元，当前 5 折</td><td>2元</td></tr>
        <tr><td>模型 ID</td><td>1元</td><td>2元</td></tr>
        <tr><td>qwen-no-price</td><td>免费</td><td>不可用</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(2);
    expect(offers.map((offer) => offer.displayPrice)).toEqual(["¥5", "¥2"]);
    expect(offers.map((offer) => offer.rawPlanName)).toEqual([
      expect.stringContaining("输入单价 1"),
      expect.stringContaining("输入单价 2"),
    ]);
  });

  it("expands rowspans and normalizes per-thousand token prices", () => {
    const offers = parseBaiduApi(
      raw(`<table>
        <tr><th>模型名称</th><th>版本</th><th>子项</th><th>在线推理</th></tr>
        <tr><td rowspan="2">ERNIE 5.1</td><td rowspan="2">ERNIE-5.1</td><td>输入</td><td>0.004</td></tr>
        <tr><td>输出</td><td>0.018</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(2);
    expect(offers.map((offer) => offer.amountMinor)).toEqual([400, 1800]);
    expect(offers[1].modelName).toBe("ERNIE 5.1");
  });

  it("preserves Baidu CNY per million, rate tiers and model versions", () => {
    const models = {
      "ERNIE-5.5-Flash-Preview": 6,
      "ERNIE-Light-DT-1.0": 3,
      "ERNIE-5.1": 4,
      "DeepSeek-V4.1-Flash-1017": 6,
      "DeepSeek-V4.1-Flash": 6,
      "DeepSeek-V4-Pro-0813": 6,
      "DeepSeek-V4-Pro）": 3,
      "MiniMax-M4": 3,
      "GLM-5.4": 3,
      "GLM-5.3-Flash": 3,
      "GLM-5.3": 3,
      "GLM-5.2-Fast": 3,
      "GLM-5.2": 3,
      "Qwen3.5-397B-A17B": 4,
      "Qwen3.5-122B-A10B": 4,
      "Qwen3.5-27B": 4,
      "Qwen3.5-35B-A3B": 4,
    };
    const rows = Object.entries(models).flatMap(([id, count]) =>
      Array.from(
        { length: count },
        (_, i) =>
          `<tr><td>展示名</td><td>${id}</td><td>推理服务</td><td>${["输入", "命中缓存", "输出"][i % 3]}（档${Math.floor(i / 3) + 1}）</td><td>活动价：1原价：2</td><td>-</td><td>元/百万tokens</td></tr>`,
      ),
    );
    const table = (body: string) =>
      `<table><tr><th>模型名称</th><th>版本名称</th><th>服务内容</th><th>子项</th><th>在线推理</th><th>批量推理</th><th>单位</th></tr>${body}</table>`;
    const html = table(rows.join(""));
    const offers = parseBaiduQianfanOfficial(raw(html + html));
    expect(offers).toHaveLength(68);
    expect(
      offers.every(
        (offer) => offer.amountMinor === 200 && offer.unit === "/百万 tokens",
      ),
    ).toBe(true);
    expect(offers.some((offer) => offer.modelName === "DeepSeek-V4-Pro")).toBe(
      true,
    );
    expect(
      parseBaiduQianfanOfficial(raw(table(rows.slice(1).join("")))),
    ).toEqual([]);
    expect(
      parseBaiduQianfanOfficial(
        raw(html + table(rows[0].replace("原价：2", "原价：3"))),
      ),
    ).toEqual([]);
    expect(
      parseBaiduQianfanOfficial(
        raw(html.replace("元/百万tokens", "元/千tokens")),
      ),
    ).toEqual([]);
  });

  it("keeps all Hunyuan and MiniMax model rows", () => {
    const hunyuan = parseHunyuanApi(
      raw(`<table>
        <tr><th>模型名称</th><th>条件</th><th>输入</th><th>输出</th><th>缓存</th></tr>
        <tr><td>Hy3</td><td>标准</td><td>1</td><td>4</td><td>0.25</td></tr>
        <tr><td>Hy3-preview</td><td>标准</td><td>2</td><td>8</td><td>0.5</td></tr>
      </table>`),
    );
    const minimax = parseMiniMaxApi(
      raw(`<table>
        <tr><th>模型</th><th>输入</th><th>输出</th><th>缓存读取</th><th>缓存写入</th></tr>
        <tr><td>MiniMax-M3</td><td>2</td><td>8</td><td>0.4</td><td>2.5</td></tr>
        <tr><td>MiniMax-M2.7</td><td>2.1</td><td>8.4</td><td>0.42</td><td>2.625</td></tr>
      </table>`),
    );
    expect(hunyuan).toHaveLength(6);
    expect(minimax).toHaveLength(8);
  });

  it("handles aligned Hunyuan prices and qualified MiniMax names", () => {
    const hunyuan = parseHunyuanApi(
      raw(`<table>
        <tr><th>模型</th><th>输入</th><th>输出</th></tr>
        <tr><td>Hy-Aligned</td><td>标准档</td><td>1</td><td>4</td></tr>
        <tr><td></td><td>1</td><td>4</td></tr>
      </table>`),
    );
    const minimax = parseMiniMaxApi(
      raw(`<table>
        <tr><th>模型</th><th>输入</th></tr>
        <tr><td>MiniMax-M4 高速档</td><td>2</td></tr>
        <tr><td></td><td>不可用</td></tr>
      </table>`),
    );
    expect(hunyuan).toHaveLength(2);
    expect(hunyuan[0].priceTier).toContain("标准档");
    expect(minimax).toHaveLength(1);
    expect(minimax[0].priceTier).toContain("高速档");
  });

  it("aligns Hunyuan service prices without treating token counts as prices", () => {
    const offers = parseHunyuanApi(
      raw(`<table>
        <tr><th>模型名称</th><th>生成功能</th><th>Token 单价</th><th>Token 用量</th><th>折合参考费用</th></tr>
        <tr><td>HY-World-2.1-scene</td><td>文 / 图生3D 场景</td><td>10元/百万 tokens</td><td></td><td>8,000,000 tokens/个</td><td>80 元/个</td></tr>
      </table>`),
    );

    expect(offers).toHaveLength(2);
    expect(offers.map((offer) => offer.amountMinor)).toEqual([1000, 8000]);
    expect(offers.map((offer) => offer.unit)).toEqual(["/百万 tokens", "/个"]);
    expect(
      offers.every((offer) => offer.parserVersion === "hunyuan-api-v5"),
    ).toBe(true);
  });

  it("reads all four CNY rates for the three Kimi official model cards", () => {
    const card = (name: string, values: number[]) =>
      `<a class="latest-models-link"><h3>${name}</h3><dl>${[
        "输入",
        "输出",
        "缓存写入",
        "缓存命中",
      ]
        .map(
          (label, idx) =>
            `<div><dt>${label}</dt><dd>¥${values[idx]} / MTok</dd></div>`,
        )
        .join("")}</dl></a>`;
    const pro = card("K3.1 Pro", [13, 68, 13, 1.3]);
    const highspeed = card("K3.1 Pro Highspeed", [26, 136, 26, 1.3]);
    const k3 = card("K3", [20, 100, 20, 2]);
    const offers = parseKimiApi(raw(pro + highspeed + k3));
    expect(offers).toHaveLength(12);
    expect(
      offers.find(
        (offer) =>
          offer.modelName === "kimi-k3.1-pro-highspeed" &&
          offer.priceType === "output",
      )?.amountMinor,
    ).toBe(13600);
    expect(parseKimiApi(raw(pro + k3))).toEqual([]);
    expect(
      parseKimiApi(
        raw(pro + highspeed + k3.replace("¥100 / MTok", "$100 / MTok")),
      ),
    ).toEqual([]);
    expect(parseKimiApi(raw(pro + pro + highspeed + k3))).toEqual([]);
  });

  it("classifies cache misses as uncached input", () => {
    const offers = parseLongCatApi(
      raw(`<table><tr><th>类型</th><th>原价</th><th>折扣</th></tr>
        <tr><td>缓存未命中输入</td><td>¥5</td><td>¥2</td></tr>
        <tr><td>缓存命中输入</td><td>¥0.1</td><td>¥0.04</td></tr>
        <tr><td>输出</td><td>¥20</td><td>¥8</td></tr></table>`),
    );
    expect(offers.map((offer) => offer.priceType)).toEqual([
      "input",
      "cached_input",
      "output",
    ]);
  });

  it("converts Spark points to prices", () => {
    const offers = parseSparkApi(
      raw(`<table>
        <tr><th>标准成员</th><th>100元</th><th>1000积分</th></tr>
      </table>
      <table>
        <tr><th>模型</th><th>输入积分/百万Token</th><th>输出积分/百万Token</th></tr>
        <tr><td>Spark-X</td><td>10</td><td>20</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(2);
    expect(offers.map((offer) => offer.amountMinor)).toEqual([100, 200]);
  });

  it("parses GLM and Doubao embedded price blocks", () => {
    const glm = parseGlmApi(
      raw('name:"glm-5" inPrice:["1元"] outPrice:["4元"] hit:["0.2元"]'),
    );
    const doubao = parseDoubaoApi(
      raw(`<section class="rank-item"><h4>Doubao-2</h4>
        <div class="rank-item__price-row">
          <span class="rank-item__price-label">输入</span>
          <span class="rank-item__price-value">1.2</span>
        </div>
        <div class="rank-item__price-row">
          <span class="rank-item__price-label">输出</span>
          <span class="rank-item__price-value">4.8</span>
        </div>
      </section>`),
    );
    expect(glm.map((offer) => offer.priceType)).toEqual([
      "input",
      "cached_input",
      "output",
    ]);
    expect(doubao).toHaveLength(2);
  });

  it("parses StepFun and MiMo tables", () => {
    const stepfun = parseStepFunApi(
      raw(`<table>
        <tr><th>模型</th><th>输入</th><th>输出</th></tr>
        <tr><td>step-4</td><td>¥1/百万 tokens</td><td>¥4/百万 tokens</td></tr>
      </table>`),
    );
    const mimo = parseMimoApi(
      raw(`<table>
        <tr><th>模型</th><th>输入单价</th><th>输出单价</th></tr>
        <tr><td>mimo-v3</td><td>1</td><td>5</td></tr>
        <tr><td>mimo-usd</td><td>$1</td><td>$5</td></tr>
      </table>`),
    );
    expect(stepfun).toHaveLength(2);
    expect(mimo).toHaveLength(2);
    expect(mimo.map((offer) => offer.priceType)).toEqual(["input", "output"]);
  });

  it("parses Baichuan explicit units and fallback price columns", () => {
    const offers = parseBaichuanApi(
      raw(`<table>
        <tr><th>模型</th><th>价格</th></tr>
        <tr><td>Baichuan-X</td><td>输入 0.01 元/千 tokens；输出 0.02 元/千 tokens</td></tr>
        <tr><td>Baichuan-Y</td><td>¥3/百万 tokens</td></tr>
      </table>`),
    );
    expect(offers).toHaveLength(3);
    expect(offers.map((offer) => offer.modelName)).toContain("Baichuan-Y");
  });

  it("parses SiliconFlow rows for text and media prices", () => {
    const offers = parseSiliconFlowApi(
      raw(`<div id="pricing-row-text-1">
        <a title="Qwen/Qwen-X">Qwen-X</a>
        <span>¥1</span><span>¥4</span><span>¥0.2</span>
      </div>
      <div id="pricing-row-image-2">
        <a title="Image-X">Image-X</a><span>¥0.1</span>
      </div>`),
    );
    expect(offers).toHaveLength(4);
    expect(offers.at(-1)).toMatchObject({
      modelName: "Image-X",
      unit: "按官方单位",
    });
  });

  it("handles two-column SiliconFlow and headerless Huawei prices", () => {
    const siliconflow = parseSiliconFlowApi(
      raw(`<div id="pricing-row-embedding-1">
        <a title="Embedding-X"></a><span>¥0.2</span><span>¥0.4</span>
      </div>
      <div id="pricing-row-text-2"><a title=""></a><span>not-a-price</span></div>`),
    );
    const huawei = parseHuaweiMaaSApi(
      raw(`<table>
        <tr><th>模型</th><th>计费项</th></tr>
        <tr><td>Pangu-Y</td><td>输出</td><td>0.02</td></tr>
      </table>`),
    );
    expect(siliconflow).toHaveLength(2);
    expect(huawei).toHaveLength(1);
    expect(huawei[0].unit).toBe("/百万 tokens");
  });

  it("parses Huawei MaaS and TeleAI prices", () => {
    const huawei = parseHuaweiMaaSApi(
      raw(`<table>
        <tr><th>模型</th><th>计费项</th><th>规格</th><th>单价/千Token</th></tr>
        <tr><td>Pangu-X</td><td>输入</td><td>标准</td><td>0.01</td></tr>
      </table>`),
    );
    const teleai = parseTeleAiApi(
      raw(
        '{"productName":"TeleChat-X","discountedPrice":"2.5","discountedUnit":"元/百万tokens"}',
      ),
    );
    expect(huawei).toHaveLength(1);
    expect(huawei[0]).toMatchObject({
      rawPlanName: expect.stringContaining("输入"),
      unit: "/百万 tokens",
    });
    expect(teleai).toHaveLength(1);
    expect(teleai[0].modelName).toBe("TeleChat-X");
    const unnamedTeleai = parseTeleAiApi(
      raw('{"discountedPrice":"1","discountedUnit":"元/千tokens"}'),
    );
    expect(unnamedTeleai[0].modelName).toBe("TeleAI 价格项 1");
  });

  it("does not mistake a Huawei MaaS data row for a nested header", () => {
    const huawei = parseHuaweiMaaSApi(
      raw(`<table>
        <tr><th>模型名称</th><th>计费项</th><th>单价/百万Token</th></tr>
        <tr><td>模型-Alpha</td><td>输入</td><td>1</td></tr>
        <tr><td>模型-Beta</td><td>输出</td><td>2</td></tr>
      </table>`),
    );

    expect(huawei).toHaveLength(2);
    expect(huawei).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelName: "模型-Alpha",
          priceType: "input",
          amountMinor: 100,
        }),
        expect.objectContaining({
          modelName: "模型-Beta",
          priceType: "output",
          amountMinor: 200,
        }),
      ]),
    );
  });

  it("parses Huawei MaaS nested price-type headers and token tiers", () => {
    const huawei = parseHuaweiMaaSApi(
      raw(`<table>
        <tr><th rowspan="2">模型名称</th><th rowspan="2">单次请求的Token数</th><th colspan="3">单价（元/百万Tokens）</th></tr>
        <tr><th>输入（缓存命中）</th><th>输入</th><th>输出</th></tr>
        <tr><td rowspan="2">openPangu-2.0-Pro</td><td>0≤Token&lt;32K</td><td>0.8</td><td>3.2</td><td>14.5</td></tr>
        <tr><td>Token≥32K</td><td>1.2</td><td>4.8</td><td>17.6</td></tr>
        <tr><td>GLM-5.2</td><td>-</td><td>-</td><td>8</td><td>28</td></tr>
        <tr><td>Qwen3-30B-A3B</td><td>-</td><td>-</td><td>0.75</td><td>思考模式：7.5 非思考模式：3</td></tr>
      </table>`),
    );

    expect(huawei).toHaveLength(11);
    expect(huawei).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelName: "openPangu-2.0-Pro",
          priceType: "cached_input",
          amountMinor: 80,
          unit: "/百万 tokens",
          priceTier: "0≤Token<32K",
        }),
        expect.objectContaining({
          modelName: "openPangu-2.0-Pro",
          priceType: "output",
          amountMinor: 1760,
          priceTier: "Token≥32K",
        }),
        expect.objectContaining({
          modelName: "GLM-5.2",
          priceType: "input",
          amountMinor: 800,
        }),
        expect.objectContaining({
          modelName: "Qwen3-30B-A3B",
          priceType: "output",
          amountMinor: 750,
          priceTier: expect.stringContaining("思考模式"),
        }),
        expect.objectContaining({
          modelName: "Qwen3-30B-A3B",
          priceType: "output",
          amountMinor: 300,
          priceTier: expect.stringContaining("非思考模式"),
        }),
      ]),
    );
    expect(
      huawei.every((offer) => offer.parserVersion === "huawei-maas-api-v7"),
    ).toBe(true);
  });

  describe.each([
    ["OpenAI", parseOpenAiApi, openAiFixture],
    ["Claude", parseClaudeApi, claudeFixture],
    ["Gemini", parseGeminiApi, geminiFixture],
    ["Grok", parseGrokApi, grokFixture],
  ] as Array<
    [
      string,
      (input: RawCollectionResult) => ReturnType<typeof parseOpenAiApi>,
      GlobalApiFixture,
    ]
  >)("%s global API pricing", (_name, parse, fixture) => {
    it("keeps official USD token prices and ranking eligibility", () => {
      const offers = parse(raw(fixture.normal));
      expect(offers.length).toBeGreaterThanOrEqual(3);
      expect(
        offers.every(
          (offer) =>
            offer.currency === "USD" &&
            offer.region === "全球" &&
            offer.unit === "/百万 tokens",
        ),
      ).toBe(true);
      const rankingTypes = new Set(
        offers
          .filter((offer) => offer.rankingEligible)
          .map((offer) => offer.priceType),
      );
      expect(rankingTypes.has("cached_input")).toBe(true);
      expect(rankingTypes.has("input")).toBe(true);
      expect(rankingTypes.has("output")).toBe(true);
    });

    it("rejects missing fields and abnormal currency or unit", () => {
      expect(parse(raw(fixture.missingField))).toEqual([]);
      expect(parse(raw(fixture.invalidCurrencyUnit))).toEqual([]);
    });

    it("tracks model additions and removals by source order", () => {
      const offers = parse(raw(fixture.modelChanges));
      expect(new Set(offers.map((offer) => offer.modelName)).size).toBe(2);
      expect(new Set(offers.map((offer) => offer.modelOrder))).toEqual(
        new Set([0, 1]),
      );
    });

    it("keeps discount tiers in details but out of ranking", () => {
      const offers = parse(raw(fixture.mixedTiers));
      expect(offers.some((offer) => offer.rankingEligible === true)).toBe(true);
      expect(offers.some((offer) => offer.rankingEligible === false)).toBe(
        true,
      );
    });
  });

  it("keeps Grok context capacity out of tier classification", () => {
    const offers = parseGrokApi(raw(grokFixture.normal)).filter(
      (offer) => offer.modelName === "grok-4.6",
    );

    expect(offers).toHaveLength(3);
    expect(offers.every((offer) => offer.rankingEligible === true)).toBe(true);
    expect(new Set(offers.map((offer) => offer.priceTier))).toEqual(
      new Set(["标准实时"]),
    );
  });

  it("keeps only current mainline models from each global API source", () => {
    const openAi = parseOpenAiApi(
      raw(`Prices per 1M tokens.
| Model | Input | Cached input | Output |
| --- | --- | --- | --- |
| gpt-6-astra | $10 | $1 | $50 |
| gpt-6-sol | $2 | $0.20 | $10 |
| gpt-6-luna | $0.10 | $0.01 | $0.50 |
| gpt-5.6-sol | $5 | $0.50 | $30 |
| gpt-5.5 | $5 | $0.50 | $30 |
| gpt-5.4 | $2.50 | $0.25 | $15 |`),
    );
    expect([...new Set(openAi.map((offer) => offer.modelName))]).toEqual([
      "gpt-6-astra",
      "gpt-6-sol",
      "gpt-6-luna",
    ]);

    const claude = parseClaudeApi(
      raw(`| Model | Base Input Tokens | Cache Hits & Refreshes | Output Tokens |
| --- | --- | --- | --- |
| Claude Fable 5 | $10 / MTok | $1 / MTok | $50 / MTok |
| Claude Sonnet 5through August 31, 2026 | $2 / MTok | $0.20 / MTok | $10 / MTok |
| Claude Sonnet 5starting September 1, 2026 | $3 / MTok | $0.30 / MTok | $15 / MTok |
| Claude Opus 5.1 | $8 / MTok | $0.80 / MTok | $40 / MTok |
| Claude Haiku 4.5.1 | $2 / MTok | $0.20 / MTok | $10 / MTok |
| Claude Opus 4.5 | $5 / MTok | $0.50 / MTok | $25 / MTok |`),
    );
    expect([...new Set(claude.map((offer) => offer.modelName))]).toEqual([
      "Claude Fable 5",
      "Claude Sonnet 5",
    ]);

    const gemini = parseGeminiApi(
      raw(`${geminiFixture.normal}<h2>Gemini 2.0 Flash</h2><h3>Standard</h3><table>
        <tr><th></th><th>Paid Tier, per 1M tokens in USD</th></tr>
        <tr><td>Input price</td><td>$0.10</td></tr>
        <tr><td>Output price</td><td>$0.40</td></tr>
      </table>`),
    );
    expect(new Set(gemini.map((offer) => offer.modelName))).toEqual(
      new Set(["Gemini 3.6 Flash"]),
    );

    const grok = parseGrokApi(
      raw(`| Model | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens |
| --- | --- | --- | --- |
| grok-4.6 | $2 | $0.50 | $6 |
| grok-4.5 | $2 | $0.30 | $6 |
| grok-4.3 | $1.25 | $0.20 | $2.50 |
| grok-build-0.1 | $1 | $0.20 | $2 |`),
    );
    expect([...new Set(grok.map((offer) => offer.modelName))]).toEqual([
      "grok-4.6",
      "grok-4.5",
      "grok-4.3",
    ]);
  });

  it("keeps short-context batch rows out of the standard ranking", () => {
    const offers = parseGrokApi(
      raw(`### Batch API Pricing
| Model | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens |
| --- | --- | --- | --- |
| grok-4.5 (< 200k prompt tokens) | $1.00 | $0.15 | $3.00 |`),
    );

    expect(offers).toHaveLength(3);
    expect(offers.every((offer) => offer.priceTier === "Batch")).toBe(true);
    expect(offers.every((offer) => offer.rankingEligible === false)).toBe(true);
  });

  it("separates OpenAI short- and long-context columns", () => {
    const offers = parseOpenAiApi(
      raw(`Prices per 1M tokens. Standard pricing data
| Model | Short context input | Short context cached input | Short context cache writes | Short context output | Long context input | Long context cached input | Long context cache writes | Long context output |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-6-sol | $2.00 | $0.20 | $2.50 | $10.00 | $4.00 | $0.40 | $5.00 | $15.00 |`),
    );

    expect(offers).toHaveLength(8);
    expect(offers.slice(0, 4).every((offer) => offer.rankingEligible)).toBe(
      true,
    );
    expect(
      offers.slice(0, 4).every((offer) => offer.priceTier === "标准实时"),
    ).toBe(true);
    expect(offers.slice(4).every((offer) => !offer.rankingEligible)).toBe(true);
    expect(
      offers.slice(4).every((offer) => offer.priceTier === "长上下文"),
    ).toBe(true);
  });

  it("keeps explicit OpenAI long-context columns out of ranking regardless of order", () => {
    const offers = parseOpenAiApi(
      raw(`Prices per 1M tokens. Standard pricing data
| Model | Long context input | Long context cached input | Long context output | Short context input | Short context cached input | Short context output |
| --- | --- | --- | --- | --- | --- | --- |
| gpt-6-sol | $4.00 | $0.40 | $15.00 | $2.00 | $0.20 | $10.00 |`),
    );

    expect(offers.slice(0, 3).every((offer) => !offer.rankingEligible)).toBe(
      true,
    );
    expect(
      offers.slice(0, 3).every((offer) => offer.priceTier === "长上下文"),
    ).toBe(true);
    expect(offers.slice(3).every((offer) => offer.rankingEligible)).toBe(true);
    expect(
      offers.slice(3).every((offer) => offer.priceTier === "标准实时"),
    ).toBe(true);
  });

  it("preserves Gemini long-context details and excludes storage charges", () => {
    const offers = parseGeminiApi(
      raw(`<h2>Gemini 3.6 Flash</h2><h3>Standard</h3><table>
        <tr><th></th><th>Paid Tier, per 1M tokens in USD</th></tr>
        <tr><td>Input price</td><td>1.25 美元 for prompts &lt;= 200k tokens; 2.50 USD for prompts &gt; 200k tokens</td></tr>
        <tr><td>Context caching storage price per hour</td><td>$4.50</td></tr>
      </table>`),
    );

    const inputOffers = offers.filter((offer) => offer.priceType === "input");
    expect(inputOffers.map((offer) => offer.displayPrice)).toEqual([
      "$1.25",
      "$2.5",
    ]);
    expect(inputOffers.map((offer) => offer.rankingEligible)).toEqual([
      true,
      false,
    ]);
    expect(inputOffers[1].priceTier).toBe("长上下文");

    const storage = offers.find((offer) => offer.priceTier === "存储费");
    expect(storage).toMatchObject({
      priceType: "cached_input",
      unit: "/百万 tokens /小时",
      rankingEligible: false,
    });
  });

  it("does not reuse token-unit evidence across unrelated tables", () => {
    const offers = parseOpenAiApi(
      raw(`## Token pricing
Prices per 1M tokens.
| Model | Input | Cached input | Output |
| --- | --- | --- | --- |
| gpt-6-sol | $2.00 | $0.20 | $10.00 |

## Per-request tools
Prices per request.
| Model | Input | Cached input | Output |
| --- | --- | --- | --- |
| gpt-6-luna | $0.01 | $0.01 | $0.02 |`),
    );

    expect(new Set(offers.map((offer) => offer.modelName))).toEqual(
      new Set(["gpt-6-sol"]),
    );
  });
});

it("requires complete AI Studio token tables and applies only effective rates", () => {
  const body = [
    "4 Carbon",
    "4 Hydrogen",
    "4 Neon",
    "4 Argon",
    "3.8 Flash",
    "3.6 Flash",
    "3.5 Flash-Lite",
    "3.1 Flash-Lite",
  ]
    .map(
      (name) =>
        "## Gemini " +
        name +
        "\n" +
        ["Standard", "Flex", "Priority", "Batch"]
          .map(
            (tier) => `{% tab title="${tier}" %}
{% table %}
* Feature
* Free Tier
* Paid Tier, per 1M tokens in USD
---
* Input price
* Free
* $0.75 through December 31, 2026.
$1.50 starting January 1, 2027.
---
* Output price
* Free
* $5
---
* Context caching price
* Free
* $0.15
$1 per hour
{% /table %}
{% /tab %}`,
          )
          .join("\n"),
    )
    .join("\n");
  const offers = parseGeminiApi(raw(body));
  expect(offers).toHaveLength(96);
  expect(offers.filter((o) => o.rankingEligible)).toHaveLength(24);
  expect(offers[0].displayPrice).toBe("$0.75");
  expect(
    parseGeminiApi({ ...raw(body), observedAt: "2027-01-01T00:00:00Z" })[0]
      .displayPrice,
  ).toBe("$1.5");
  for (const broken of [
    body.slice(0, -100),
    body.replace("$5", "$-5"),
    body.replace("in USD", "in EUR"),
    body.replace("4 Carbon", "4 Live"),
  ])
    expect(parseGeminiApi(raw(broken))).toEqual([]);
});

it("keeps Step Plan credit packages separate from recurring rates", () => {
  const body = `| 档位 | 月度 Credit | 月付 | 季付 | 年付 |
| - | - | - | - | - |
| Plus | 1,600M | ¥99 | ¥269 | ¥936 |
| Pro | 8,000M | ¥199 | ¥539 | ¥1,860 |
| Max | 20,000M | ¥399 | ¥1,129 | ¥4,266 |

| 加油包 | 价格 | Credit |
| - | - | - |
| 小油包 | ¥49 | 400M |
| 大油包 | ¥99 | 1600M |`;
  const offers = parseStepFunApi(raw(body));
  expect(offers).toHaveLength(11);
  expect(offers[5]).toMatchObject({
    billingPeriod: "year",
    amountMinor: 186000,
  });
  expect(offers[10]).toMatchObject({
    billingPeriod: "one_time",
    amountMinor: 9900,
  });
  for (const broken of [
    body.replace("¥49", "$49"),
    body.replace("¥99", "¥-99"),
    body.slice(0, -12),
    body.replace("Plus", "Mini"),
  ])
    expect(parseStepFunApi(raw(broken))).toEqual([]);
});
