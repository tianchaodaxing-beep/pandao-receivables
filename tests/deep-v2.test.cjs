const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const V2 = require("../deepv2.js");
const Business = require("../core.js");

const ASOF = "2026-12-30";
const rows = [
  { invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 10000, paid: 0 },
  { invoice: "INV-2", customer: "乙", due: "2026-12-20", amount: 5000, paid: 1000 },
];

function defaultExamples() {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const start = app.indexOf("const examples=[");
  assert.ok(start > 0, "app.js 里找不到默认样例");
  const end = app.indexOf("];", start);
  const body = app.slice(start, end + 2).replace("const examples=", "return ");
  return new Function("Business", "today", body)(Business, new Date(2026, 11, 30));
}

test("分次回款汇总驱动余额、账龄与结清状态", () => {
  const a = V2.analyze(
    rows,
    [{ id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000, method: "银行转账", ref: "TX-1", note: "首期" }],
    { asof: ASOF },
  );
  const d = a.details.find((x) => x.invoice === "INV-1");
  assert.equal(d.ledgerSum, 3000);
  assert.equal(d.ledgerCount, 1);
  assert.equal(d.receivedRaw, 3000);
  assert.equal(d.balance, 7000);
  assert.equal(d.status, "已逾期");
  assert.equal(a.kpi.outstanding, 11000);
  assert.equal(a.kpi.paymentCount, 1);
  assert.equal(a.kpi.received, 4000);
  const done = V2.analyze(
    rows,
    [
      { id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000 },
      { id: "p2", invoice: "INV-1", date: "2026-12-01", amount: 7000 },
    ],
    { asof: ASOF },
  );
  const settled = done.details.find((x) => x.invoice === "INV-1");
  assert.equal(settled.balance, 0);
  assert.equal(settled.status, "已结清");
  assert.equal(settled.days, 0);
  assert.equal(settled.ledgerCount, 2);
  assert.equal(done.kpi.outstanding, 4000);
});

test("溢收被标记为异常且不破坏账龄计算", () => {
  const a = V2.analyze(
    [{ invoice: "INV-9", customer: "甲", due: "2026-11-15", amount: 1000, paid: 0 }],
    [{ id: "p1", invoice: "INV-9", date: "2026-11-20", amount: 1200, ref: "TX-9" }],
    { asof: ASOF },
  );
  const d = a.details[0];
  assert.equal(d.balance, 0);
  assert.equal(d.paid, 1000);
  assert.equal(d.receivedRaw, 1200);
  assert.equal(d.overflow, 200);
  const hit = a.anomalies.find((x) => x.type === "overpay");
  assert.ok(hit);
  assert.equal(hit.amount, 200);
  assert.deepEqual(hit.invoices, ["INV-9"]);
  assert.equal(a.kpi.outstanding, 0);
  assert.equal(a.kpi.anomalyCount, a.anomalies.length);
});

test("重复流水号与疑似重复入账被识别", () => {
  const a = V2.analyze(
    [{ invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 1000, paid: 0 }],
    [
      { id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 100, ref: "TX-9" },
      { id: "p2", invoice: "INV-1", date: "2026-11-21", amount: 100, ref: "tx-9" },
      { id: "p3", invoice: "INV-1", date: "2026-11-20", amount: 100, ref: "" },
    ],
    { asof: ASOF },
  );
  const dup = a.anomalies.find((x) => x.type === "duplicate-ref");
  assert.ok(dup);
  assert.deepEqual(dup.payments.sort(), ["p1", "p2"]);
  const suspect = a.anomalies.find((x) => x.type === "suspected-duplicate");
  assert.ok(suspect);
  assert.deepEqual(suspect.payments.sort(), ["p1", "p3"]);
});

test("未知账单号无法匹配被识别且不影响账龄", () => {
  const a = V2.analyze(
    rows,
    [{ id: "p9", invoice: "INV-404", date: "2026-12-01", amount: 500, ref: "TX-404" }],
    { asof: ASOF },
  );
  const hit = a.anomalies.find((x) => x.type === "unknown-invoice");
  assert.ok(hit);
  assert.deepEqual(hit.invoices, []);
  assert.deepEqual(hit.payments, ["p9"]);
  assert.equal(a.details.length, 2);
  assert.equal(a.kpi.outstanding, 14000);
  assert.equal(V2.matchPaymentFilter({ kind: "payments", payments: ["p9"] }, a.ledger.list[0]), true);
});

test("逾期 60 天以上高危回款与拖延风险被识别", () => {
  const a = V2.analyze(
    [{ invoice: "INV-1", customer: "甲", due: "2026-09-01", amount: 10000, paid: 0 }],
    [{ id: "p1", invoice: "INV-1", date: "2026-12-20", amount: 500, ref: "TX-1" }],
    { asof: ASOF },
  );
  const severe = a.anomalies.find((x) => x.type === "severe-overdue");
  assert.ok(severe);
  assert.equal(severe.amount, 9500);
  const stall = a.anomalies.find((x) => x.type === "stall-risk");
  assert.ok(stall);
  assert.deepEqual(stall.payments, ["p1"]);
  const old = V2.analyze(
    [{ invoice: "INV-1", customer: "甲", due: "2026-09-01", amount: 10000, paid: 0 }],
    [{ id: "p1", invoice: "INV-1", date: "2026-06-01", amount: 500, ref: "TX-1" }],
    { asof: ASOF },
  );
  assert.equal(old.anomalies.some((x) => x.type === "stall-risk"), false);
  assert.equal(old.anomalies.some((x) => x.type === "severe-overdue"), true);
});

test("非法回款被拒绝：负数、零、非法日期、缺账单号", () => {
  assert.throws(() => V2.normalizePayment({ invoice: "INV-1", date: "2026-12-01", amount: -5 }, 0), /不能为负数/);
  assert.throws(() => V2.normalizePayment({ invoice: "INV-1", date: "2026-12-01", amount: 0 }, 0), /须大于0/);
  assert.throws(() => V2.normalizePayment({ invoice: "INV-1", date: "2026-02-30", amount: 5 }, 0), /有效日期/);
  assert.throws(() => V2.normalizePayment({ invoice: "", date: "2026-12-01", amount: 5 }, 0), /账单编号/);
  assert.throws(() => V2.normalizePayment({ invoice: "INV-1", date: "", amount: 5 }, 0), /请填写/);
  assert.throws(() => V2.normalizePayment({ invoice: "INV-1", date: "2026-12-01", amount: "abc" }, 0), /有效数字/);
  const ok = V2.normalizePayment({ invoice: " INV-1 ", date: "2026-12-01", amount: "1,200.50", method: "电汇", ref: " R1 ", note: " 备注 " }, 0);
  assert.equal(ok.invoice, "INV-1");
  assert.equal(ok.amount, 1200.5);
  assert.equal(ok.ref, "R1");
  assert.equal(ok.note, "备注");
});

test("趋势序列按月与按周的累计到期、累计回款与净缺口", () => {
  const source = [
    { invoice: "A", customer: "甲", due: "2026-11-15", amount: 1000, paid: 400 },
    { invoice: "B", customer: "甲", due: "2026-12-10", amount: 2000, paid: 0 },
    { invoice: "C", customer: "乙", due: "2026-12-20", amount: 500, paid: 500 },
  ];
  const a = V2.analyze(source, [], { asof: ASOF });
  const month = V2.buildTrend(a.details, { granularity: "month" });
  assert.deepEqual(month.periods.map((p) => p.key), ["2026-11", "2026-12"]);
  assert.deepEqual(month.periods.map((p) => p.cumulativeDue), [1000, 3500]);
  assert.deepEqual(month.periods.map((p) => p.cumulativeReceived), [400, 900]);
  assert.deepEqual(month.periods.map((p) => p.gap), [600, 2600]);
  assert.equal(month.totalDue, 3500);
  assert.equal(month.totalReceived, 900);
  assert.equal(month.gap, 2600);
  assert.equal(month.periods[0].overdueCount, 1);
  assert.equal(month.periods[1].overdueCount, 1);
  const week = V2.buildTrend(a.details, { granularity: "week" });
  assert.equal(week.periods.length, 3);
  assert.equal(week.totalDue, 3500);
  for (const p of week.periods)
    assert.equal(new Date(p.key + "T00:00:00Z").getUTCDay(), 1);
  assert.equal(V2.periodKey(Date.parse("2026-11-15T00:00:00Z"), "month"), "2026-11");
});

test("账龄结构四区间金额、笔数与累计占比", () => {
  const source = [
    { invoice: "A", customer: "甲", due: "2026-12-20", amount: 100, paid: 0 },
    { invoice: "B", customer: "甲", due: "2026-11-15", amount: 200, paid: 0 },
    { invoice: "C", customer: "甲", due: "2026-10-15", amount: 300, paid: 0 },
    { invoice: "D", customer: "甲", due: "2026-08-01", amount: 400, paid: 0 },
    { invoice: "E", customer: "甲", due: "2026-08-01", amount: 900, paid: 900 },
  ];
  const a = V2.analyze(source, [], { asof: ASOF });
  const s = a.agingStructure;
  assert.deepEqual(s.map((b) => b.key), ["0-30", "31-60", "61-90", "90+"]);
  assert.deepEqual(s.map((b) => b.amount), [100, 200, 300, 400]);
  assert.deepEqual(s.map((b) => b.count), [1, 1, 1, 1]);
  assert.deepEqual(s.map((b) => b.share), [10, 20, 30, 40]);
  assert.deepEqual(s.map((b) => b.cumulativeShare), [10, 30, 60, 100]);
});

test("客户回款进度按未收金额排序", () => {
  const a = V2.analyze(rows, [{ id: "p1", invoice: "INV-1", date: "2026-12-01", amount: 2500 }], { asof: ASOF });
  const p = a.customerProgress;
  assert.deepEqual(p.map((x) => x.customer), ["甲", "乙"]);
  assert.equal(p[0].billed, 10000);
  assert.equal(p[0].received, 2500);
  assert.equal(p[0].balance, 7500);
  assert.equal(p[0].rate, 25);
  assert.equal(p[1].balance, 4000);
  assert.equal(p[1].rate, 20);
});

test("方案包导出再导入 100% 还原全部状态", () => {
  const records = [
    { invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 10000, paid: 0 },
    { invoice: "INV-2", customer: "乙", due: "2026-12-20", amount: 5000, paid: 1000 },
  ];
  const payments = [
    { id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000, method: "银行转账", ref: "TX-1", note: "首期" },
    { id: "p2", invoice: "INV-2", date: "2026-12-05", amount: 400, method: "电汇", ref: "TX-2", note: "" },
  ];
  const pkg = V2.buildPackage({ records, payments, params: { asof: ASOF, currency: "CNY" } });
  assert.equal(pkg.format, V2.PACKAGE_FORMAT);
  const back = V2.parsePackage(JSON.stringify(pkg));
  assert.deepEqual(back.records, records);
  assert.deepEqual(back.params, { asof: ASOF, currency: "CNY" });
  assert.equal(back.payments.length, 2);
  const before = V2.analyze(records, payments, { asof: ASOF });
  const after = V2.analyze(back.records, back.payments, { asof: back.params.asof });
  const shape = (v) => v.details.map((d) => [d.invoice, d.customer, d.due, d.amount, d.paid, d.balance, d.days, d.status, d.ledgerSum]);
  assert.deepEqual(shape(after), shape(before));
  assert.deepEqual(after.kpi, before.kpi);
  assert.deepEqual(
    after.ledger.list.map((p) => [p.id, p.invoice, p.date, p.amount, p.method, p.ref, p.note]),
    before.ledger.list.map((p) => [p.id, p.invoice, p.date, p.amount, p.method, p.ref, p.note]),
  );
  assert.throws(() => V2.parsePackage("不是 JSON"), /JSON/);
  assert.throws(() => V2.parsePackage({ format: "other" }), /方案包/);
  assert.throws(() => V2.parsePackage({ format: V2.PACKAGE_FORMAT, records: [] }), /没有账单资料/);
});

test("带分次回款余额的催款话术不编造账户信息", () => {
  const a = V2.analyze(
    [
      { invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 10000, paid: 0 },
      { invoice: "INV-3", customer: "丙", due: "2027-02-01", amount: 100, paid: 0 },
    ],
    [{ id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000, ref: "TX-1" }],
    { asof: ASOF },
  );
  const text = V2.formatReminderV2(a, "甲", { lang: "zh", style: "gentle", currency: "CNY" });
  assert.match(text, /INV-1/);
  assert.match(text, /分次回款：1 笔，合计 3,000\.00 CNY/);
  assert.match(text, /未收合计：7,000\.00 CNY/);
  assert.match(text, /账单合计 10,000\.00 CNY · 已收 3,000\.00 CNY/);
  assert.equal(/(账号|账户|account number|계좌번호)/i.test(text), false);
  const firm = V2.formatReminderV2(a, "甲", { lang: "zh", style: "firm", currency: "CNY" });
  assert.match(firm, /INV-1/);
  assert.equal(/INV-3/.test(firm), false);
  assert.throws(() => V2.formatReminderV2(a, "丙", { style: "firm" }), /该客户没有逾期账单/);
  assert.throws(() => V2.formatReminderV2(a, "查无此人", { style: "gentle" }), /该客户没有未收账单/);
  assert.throws(() => V2.formatReminderV2(a, "", {}), /请填写客户名称/);
});

test("图表与异常筛选条件可精确匹配账单和流水", () => {
  const a = V2.analyze(rows, [{ id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000 }], { asof: ASOF });
  const d1 = a.details.find((x) => x.invoice === "INV-1");
  const d2 = a.details.find((x) => x.invoice === "INV-2");
  assert.equal(V2.matchFilter({ kind: "period", key: "2026-11", granularity: "month" }, d1), true);
  assert.equal(V2.matchFilter({ kind: "period", key: "2026-11", granularity: "month" }, d2), false);
  assert.equal(V2.matchFilter({ kind: "bucket", key: "31-60" }, d1), true);
  assert.equal(V2.matchFilter({ kind: "bucket", key: "90+" }, d1), false);
  assert.equal(V2.matchFilter({ kind: "customer", key: "乙" }, d2), true);
  assert.equal(V2.matchFilter({ kind: "invoices", invoices: ["INV-1"] }, d1), true);
  assert.equal(V2.matchFilter({ kind: "invoices", invoices: ["INV-1"] }, d2), false);
  assert.equal(V2.matchFilter(null, d1), true);
  assert.equal(V2.matchPaymentFilter({ kind: "payments", payments: ["p1"] }, a.ledger.list[0]), true);
  assert.equal(V2.matchPaymentFilter({ kind: "payments", payments: ["p1"] }, { id: "p2" }), false);
});

test("计算层不改动传入的账单资料", () => {
  const source = [{ invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 10000, paid: 0 }];
  const snapshot = JSON.stringify(source);
  V2.analyze(source, [{ id: "p1", invoice: "INV-1", date: "2026-11-20", amount: 3000 }], { asof: ASOF });
  assert.equal(JSON.stringify(source), snapshot);
});

test("默认首屏、异常核查区与分次回款流水不含 DEMO- 或 演示 字样", () => {
  const files = ["app.js", "deepv2.js", "deepv2-ui.js", "planning.js", "editor.js", "i18n.js"];
  for (const f of files) {
    const text = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.equal(/DEMO-/.test(text), false, f + " 仍含 DEMO-");
    assert.equal(/演示客户/.test(text), false, f + " 仍含 演示客户");
  }
  const examples = defaultExamples();
  assert.equal(examples.length, 8);
  assert.deepEqual(
    examples.map((r) => r.invoice),
    ["INV-2601", "INV-2602", "INV-2603", "INV-2604", "INV-2605", "INV-2606", "INV-2607", "INV-2608"],
  );
  for (const r of examples) {
    assert.equal(/DEMO-/.test(r.invoice), false);
    assert.equal(/演示/.test(r.customer), false);
  }
  const payments = [
    { id: "p1", invoice: "INV-2601", date: "2026-12-20", amount: 3000, method: "银行转账", ref: "TX-2026-0001", note: "首期回款" },
    { id: "p2", invoice: "INV-2603", date: "2026-12-18", amount: 200, method: "电汇", ref: "TX-2026-0002", note: "小额回款" },
    { id: "p3", invoice: "INV-2606", date: "2026-12-22", amount: 9900, method: "银行转账", ref: "TX-2026-0003", note: "一次性结清" },
    { id: "p4", invoice: "INV-9901", date: "2026-12-23", amount: 500, method: "平台结算", ref: "TX-2026-0004", note: "待查账单号" },
    { id: "p5", invoice: "INV-2602", date: "2026-12-24", amount: 800, method: "支票", ref: "TX-2026-0005", note: "首笔" },
    { id: "p6", invoice: "INV-2602", date: "2026-12-24", amount: 800, method: "支票", ref: "TX-2026-0005", note: "重复登记" },
  ];
  const a = V2.analyze(examples, payments, { asof: ASOF });
  const texts = [];
  for (const item of a.anomalies) texts.push(item.title, item.detail, item.advice);
  for (const p of a.ledger.list) texts.push(p.invoice, p.ref, p.note, p.method);
  for (const d of a.details) texts.push(d.invoice, d.customer);
  assert.ok(texts.length > 0);
  for (const t of texts) {
    assert.equal(/DEMO-/.test(t), false);
    assert.equal(/演示/.test(t), false);
  }
  assert.equal(a.anomalies.length, 6);
  assert.deepEqual(
    [...new Set(a.anomalies.map((x) => x.type))].sort(),
    ["duplicate-ref", "overpay", "severe-overdue", "stall-risk", "suspected-duplicate", "unknown-invoice"],
  );
});

test("统计日之后的未来月份实际回款点位为 null 不绘制", () => {
  const source = [
    { invoice: "INV-1", customer: "甲", due: "2026-11-15", amount: 1000, paid: 400 },
    { invoice: "INV-2", customer: "甲", due: "2026-12-10", amount: 2000, paid: 500 },
    { invoice: "INV-3", customer: "乙", due: "2027-01-10", amount: 3000, paid: 0 },
    { invoice: "INV-4", customer: "乙", due: "2027-02-10", amount: 4000, paid: 0 },
  ];
  const a = V2.analyze(source, [], { asof: ASOF });
  const trend = a.trend;
  assert.deepEqual(trend.periods.map((p) => p.key), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(trend.asOfKey, "2026-12");
  assert.deepEqual(trend.periods.map((p) => p.future), [false, false, true, true]);
  assert.deepEqual(trend.periods.map((p) => p.cumulativeReceivedPoint), [400, 900, null, null]);
  assert.deepEqual(trend.periods.map((p) => p.cumulativeDue), [1000, 3000, 6000, 10000]);
  const direct = V2.buildTrend(a.details, { granularity: "month", asof: ASOF });
  assert.equal(direct.periods[2].cumulativeReceivedPoint, null);
  assert.equal(direct.periods[3].cumulativeReceivedPoint, null);
  const legacy = V2.buildTrend(a.details, { granularity: "month" });
  assert.equal(legacy.periods[2].future, false);
  assert.equal(legacy.periods[2].cumulativeReceivedPoint, legacy.periods[2].cumulativeReceived);
  const week = V2.buildTrend(a.details, { granularity: "week", asof: ASOF });
  for (const p of week.periods)
    assert.equal(p.cumulativeReceivedPoint === null, p.key > week.asOfKey);
});
