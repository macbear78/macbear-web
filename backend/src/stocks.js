const DEFAULT_STOCK_PRICE_URL =
  "https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3";
const MAX_LOOKBACK_DAYS = 7;
const CACHE_TTL = 60 * 60 * 1000;
const koreaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });
const cache = new Map();
const pending = new Map();

class StockApiAuthError extends Error {}
class StockApiGoneError extends Error {}

function readStockResponse(raw) {
  if (raw.trimStart().startsWith("<")) {
    return {
      header: {
        resultCode: raw.match(/<(?:returnReasonCode|resultCode)>\s*(\d+)\s*<\//)?.[1],
        resultMsg: raw.match(/<(?:returnAuthMsg|resultMsg)>\s*([^<]+)</)?.[1],
      },
    };
  }

  const payload = JSON.parse(raw);
  const gateway = payload.OpenAPI_ServiceResponse;
  const error = gateway?.cmmMsgHeader ?? gateway;
  return payload.response ?? {
    header: {
      resultCode: error?.returnReasonCode ?? error?.resultCode,
      resultMsg: error?.returnAuthMsg ?? error?.resultMsg ?? error?.errMsg,
    },
  };
}

function quoteNumber(value) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function fetchStockPage(basDt, pageNo, key) {
  const url = new URL(process.env.STOCK_PRICE_URL?.trim() || DEFAULT_STOCK_PRICE_URL);
  url.search = new URLSearchParams({
    serviceKey: key,
    resultType: "json",
    numOfRows: "1000",
    pageNo: String(pageNo),
    basDt,
  });

  const res = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "error" });
  if (res.status === 401 || res.status === 403) throw new StockApiAuthError();

  const { header, body } = readStockResponse(await res.text());
  const code = quoteNumber(header?.resultCode);
  if (code === 12 || /NO_OPENAPI_SERVICE/i.test(header?.resultMsg ?? "")) throw new StockApiGoneError();
  if ([20, 30, 31, 32].includes(code) || /SERVICE_KEY|ACCESS_DENIED|UNREGISTERED_IP/i.test(header?.resultMsg ?? "")) {
    throw new StockApiAuthError();
  }
  if (!res.ok) throw new Error("Stock price request failed");
  if (code === 3) return { total: 0, items: [] };
  if (code !== 0) throw new Error("Stock price API returned an error");

  const total = quoteNumber(body?.totalCount);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid stock count");
  if (total === 0) return { total, items: [] };

  const item = body.items?.item;
  const items = Array.isArray(item) ? item : item ? [item] : [];
  if (!items.length || items.some((row) => String(row?.basDt) !== basDt)) {
    throw new Error("Invalid stock price page");
  }
  return { total, items };
}

async function fetchStocksForDate(basDt, key) {
  const { total, items } = await fetchStockPage(basDt, 1, key);
  if (total === 0) return null;

  const rows = [...items];
  for (let pageNo = 2; rows.length < total; pageNo += 1) {
    const page = await fetchStockPage(basDt, pageNo, key);
    if (page.total !== total) throw new Error("Stock count changed during pagination");
    rows.push(...page.items);
  }
  if (rows.length !== total || new Set(rows.map((row) => row.srtnCd)).size !== total) {
    throw new Error("Inconsistent stock price pages");
  }

  const stocks = rows.map((row) => ({
    code: String(row.srtnCd),
    name: row.itmsNm,
    market: row.mrktCtg,
    close: quoteNumber(row.clpr),
    change: quoteNumber(row.vs),
    changeRate: quoteNumber(row.fltRt),
    volume: quoteNumber(row.trqu),
    tradeValue: quoteNumber(row.trPrc),
    marketCap: quoteNumber(row.mrktTotAmt),
  }));
  if (stocks.some((stock) => !Number.isSafeInteger(stock.tradeValue))) {
    throw new Error("Invalid stock trading value");
  }
  return { basDt, stocks };
}

const MARKETS = new Set(["ALL", "KOSPI", "KOSDAQ", "KONEX"]);
// Rate rankings skip thinly traded names (under 1억 원) so a handful of trades can't top the list.
const MIN_TRADE_VALUE_FOR_RATE = 100_000_000;
const byTradeValue = (a, b) => b.tradeValue - a.tradeValue || a.code.localeCompare(b.code);
const SORTS = {
  tradeValue: { compare: byTradeValue },
  volume: { compare: (a, b) => (b.volume ?? -1) - (a.volume ?? -1) || byTradeValue(a, b) },
  marketCap: { compare: (a, b) => (b.marketCap ?? -1) - (a.marketCap ?? -1) || byTradeValue(a, b) },
  gainers: {
    filter: (s) => s.changeRate !== null && s.changeRate > 0 && s.tradeValue >= MIN_TRADE_VALUE_FOR_RATE,
    compare: (a, b) => b.changeRate - a.changeRate || byTradeValue(a, b),
  },
  losers: {
    filter: (s) => s.changeRate !== null && s.changeRate < 0 && s.tradeValue >= MIN_TRADE_VALUE_FOR_RATE,
    compare: (a, b) => a.changeRate - b.changeRate || byTradeValue(a, b),
  },
};

function summarize(stocks) {
  const summary = { total: stocks.length, rising: 0, falling: 0, flat: 0, tradeValue: 0 };
  for (const stock of stocks) {
    if (stock.change > 0) summary.rising += 1;
    else if (stock.change < 0) summary.falling += 1;
    else summary.flat += 1;
    summary.tradeValue += stock.tradeValue;
  }
  return summary;
}

function buildView({ basDt, stocks }, { sort, market, query, limit }) {
  const inMarket = market === "ALL" ? stocks : stocks.filter((stock) => stock.market === market);
  const rule = SORTS[sort];
  let items;
  if (query) {
    const needle = query.toLowerCase();
    items = inMarket
      .filter((stock) => stock.code.includes(needle) || String(stock.name).toLowerCase().includes(needle))
      .sort(byTradeValue);
  } else {
    items = (rule.filter ? inMarket.filter(rule.filter) : [...inMarket]).sort(rule.compare);
  }
  return {
    basDt,
    sort,
    market,
    query,
    summary: summarize(inMarket),
    items: items.slice(0, limit).map((stock, index) => ({ rank: index + 1, ...stock })),
  };
}

function stocksForDate(basDt, key) {
  const cached = cache.get(basDt);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  if (!pending.has(basDt)) {
    const request = fetchStocksForDate(basDt, key)
      .then((result) => {
        cache.set(basDt, { result, expiresAt: Date.now() + CACHE_TTL });
        return result;
      })
      .finally(() => pending.delete(basDt));
    pending.set(basDt, request);
  }
  return pending.get(basDt);
}

export function registerStockRoutes(api) {
  api.get("/stocks/top", async (req, res) => {
    const sort = String(req.query.sort ?? "tradeValue");
    const market = String(req.query.market ?? "ALL").toUpperCase();
    const query = String(req.query.q ?? "").trim().slice(0, 40);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    if (!Object.hasOwn(SORTS, sort) || !MARKETS.has(market)) {
      return res.status(400).json({ error: "invalid_stock_query", detail: "정렬 기준이나 시장 구분이 올바르지 않습니다." });
    }

    const key = process.env.DATA_GO_KR_KEY?.trim();
    if (!key) {
      return res.status(503).json({ error: "stocks_not_configured", detail: "시세 API 키가 설정되지 않았습니다" });
    }

    try {
      const today = new Date(`${koreaDate.format(new Date())}T00:00:00Z`);
      const dates = Array.from({ length: MAX_LOOKBACK_DAYS }, (_, index) =>
        new Date(today.getTime() - (index + 1) * 86400000).toISOString().slice(0, 10).replaceAll("-", "")
      );
      for (const date of cache.keys()) {
        if (date < dates.at(-1)) cache.delete(date);
      }
      for (const basDt of dates) {
        const result = await stocksForDate(basDt, key);
        if (result) return res.json(buildView(result, { sort, market, query, limit }));
      }
      return res.status(404).json({ error: "stock_prices_unavailable", detail: "최근 7일 이내에 발표된 주식시세가 없습니다." });
    } catch (error) {
      if (error instanceof StockApiGoneError) {
        return res.status(502).json({
          error: "stock_api_gone",
          detail: "시세 API 주소가 바뀌었거나 폐기되었습니다. STOCK_PRICE_URL 설정을 확인해 주세요.",
        });
      }
      if (error instanceof StockApiAuthError) {
        return res.status(502).json({
          error: "stock_api_auth_failed",
          detail: "시세 API 인증 대기 중이거나 키가 올바르지 않습니다",
        });
      }
      return res.status(502).json({ error: "stock_prices_failed", detail: "금융위원회 주식시세를 가져오지 못했습니다." });
    }
  });
}
