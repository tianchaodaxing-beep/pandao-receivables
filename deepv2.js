(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ReceivablesV2 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  const P =
    (root && root.Planning) ||
    (typeof require === "function" ? require("./planning.js") : null);
  const DAY = 86400000;
  const PACKAGE_FORMAT = "pandao-receivables-package";
  const METHODS = ["银行转账", "电汇", "支票", "信用卡", "平台结算", "现金", "其他"];
  const BUCKETS = [
    { key: "0-30", label: "0-30 天", min: 0, max: 30 },
    { key: "31-60", label: "31-60 天", min: 31, max: 60 },
    { key: "61-90", label: "61-90 天", min: 61, max: 90 },
    { key: "90+", label: "90 天以上", min: 91, max: Infinity },
  ];
  const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

  function checked(n) {
    if (!Number.isSafeInteger(n)) throw Error("合计数值超出可计算范围");
    return n;
  }
  const money = (cents) => cents / 100;
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

  function toCents(value, label, min) {
    const floor = min === undefined ? 0 : min;
    if (value === null || value === undefined || String(value).trim() === "")
      throw Error("请填写" + label);
    const text = String(value).trim();
    if (
      !/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(
        text,
      )
    )
      throw Error(label + "须为有效数字");
    const n = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(n)) throw Error(label + "须为有效数字");
    if (n < floor) throw Error(label + (floor === 0 ? "不能为负数" : "超出允许范围"));
    if (n > Number.MAX_SAFE_INTEGER / 100) throw Error(label + "超出允许范围");
    const [mantissa, exponent = "0"] = String(Math.abs(n)).split("e");
    const cents =
      (n < 0 ? -1 : 1) * Math.round(Number(mantissa + "e" + (Number(exponent) + 2)));
    if (!Number.isSafeInteger(cents)) throw Error(label + "超出可计算范围");
    return cents;
  }

  function normalizePayment(raw, index) {
    const label = "第" + (index + 1) + "笔回款";
    if (!raw || typeof raw !== "object") throw Error(label + "格式不正确");
    const invoice = String(raw.invoice ?? "").trim();
    if (!invoice) throw Error("请填写" + label + "的账单编号");
    if (invoice.length > 200) throw Error(label + "的账单编号最多200个字符");
    const dateMs = P.date(raw.date, label + "收款日期");
    const cents = toCents(raw.amount, label + "金额");
    if (cents <= 0) throw Error(label + "金额须大于0");
    const method = String(raw.method ?? "").trim().slice(0, 60);
    const ref = String(raw.ref ?? "").trim().slice(0, 120);
    const note = String(raw.note ?? "").trim().slice(0, 300);
    const id =
      String(raw.id ?? "").trim() || "pay-" + (index + 1) + "-" + dateMs + "-" + cents;
    return {
      id,
      invoice,
      date: isoDate(dateMs),
      dateMs,
      amount: money(cents),
      cents,
      method,
      ref,
      note,
    };
  }

  function normalizeLedger(payments) {
    const source = Array.isArray(payments) ? payments : [];
    const list = source.map((p, i) => normalizePayment(p, i));
    const byInvoice = new Map();
    for (const p of list) {
      const group = byInvoice.get(p.invoice) || [];
      group.push(p);
      byInvoice.set(p.invoice, group);
    }
    return { list, byInvoice };
  }

  function periodKey(ms, granularity) {
    if (granularity === "week") {
      const day = (new Date(ms).getUTCDay() + 6) % 7;
      return isoDate(ms - day * DAY);
    }
    return new Date(ms).toISOString().slice(0, 7);
  }

  function periodLabel(key, granularity) {
    if (granularity === "week") return key.slice(5).replace("-", "/") + " 周";
    return key;
  }

  function asOfPeriodKey(asof, granularity) {
    const text = String(asof ?? "").trim();
    if (!text) return null;
    try {
      return periodKey(P.date(text, "统计日期"), granularity);
    } catch (e) {
      return null;
    }
  }

  function buildTrend(details, options) {
    const opts = options || {};
    const granularity = opts.granularity === "week" ? "week" : "month";
    const asOfKey = asOfPeriodKey(opts.asof, granularity);
    const map = new Map();
    for (const d of details || []) {
      const dueMs = P.date(d.due, d.invoice + "到期日期");
      const key = periodKey(dueMs, granularity);
      const bucket = map.get(key) || {
        key,
        label: periodLabel(key, granularity),
        dueCents: 0,
        receivedCents: 0,
        overdueCents: 0,
        overdueCount: 0,
        invoices: [],
      };
      const amount = toCents(d.amount, d.invoice + "账单金额");
      const received = toCents(d.paid, d.invoice + "已收金额");
      const balance = toCents(d.balance, d.invoice + "未收金额");
      bucket.dueCents = checked(bucket.dueCents + amount);
      bucket.receivedCents = checked(bucket.receivedCents + received);
      if (balance > 0 && Number(d.days) > 0) {
        bucket.overdueCents = checked(bucket.overdueCents + balance);
        bucket.overdueCount++;
      }
      bucket.invoices.push(d.invoice);
      map.set(key, bucket);
    }
    const periods = [...map.values()].sort((a, b) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
    );
    let dueCum = 0;
    let receivedCum = 0;
    for (const p of periods) {
      dueCum = checked(dueCum + p.dueCents);
      receivedCum = checked(receivedCum + p.receivedCents);
      p.due = money(p.dueCents);
      p.received = money(p.receivedCents);
      p.overdue = money(p.overdueCents);
      p.cumulativeDue = money(dueCum);
      p.cumulativeReceived = money(receivedCum);
      p.gap = money(checked(dueCum - receivedCum));
      p.future = asOfKey !== null && p.key > asOfKey;
      p.cumulativeReceivedPoint = p.future ? null : p.cumulativeReceived;
    }
    return {
      granularity,
      asOfKey,
      periods,
      totalDue: money(dueCum),
      totalReceived: money(receivedCum),
      gap: money(checked(dueCum - receivedCum)),
    };
  }

  function agingStructure(details) {
    const buckets = BUCKETS.map((b) => ({
      key: b.key,
      label: b.label,
      cents: 0,
      count: 0,
      invoices: [],
    }));
    for (const d of details || []) {
      const balance = toCents(d.balance, d.invoice + "未收金额");
      if (balance <= 0) continue;
      const days = Number(d.days) || 0;
      const index = BUCKETS.findIndex((b) => days >= b.min && days <= b.max);
      if (index < 0) continue;
      buckets[index].cents = checked(buckets[index].cents + balance);
      buckets[index].count++;
      buckets[index].invoices.push(d.invoice);
    }
    const total = buckets.reduce((s, b) => checked(s + b.cents), 0);
    let running = 0;
    return buckets.map((b) => {
      running = checked(running + b.cents);
      return {
        key: b.key,
        label: b.label,
        amount: money(b.cents),
        count: b.count,
        invoices: b.invoices,
        share: total ? round2((b.cents / total) * 100) : 0,
        cumulativeShare: total ? round2((running / total) * 100) : 0,
      };
    });
  }

  function customerProgress(details) {
    const map = new Map();
    for (const d of details || []) {
      const group = map.get(d.customer) || {
        customer: d.customer,
        billedCents: 0,
        receivedCents: 0,
        balanceCents: 0,
        overdueCents: 0,
        count: 0,
        invoices: [],
      };
      const amount = toCents(d.amount, d.invoice + "账单金额");
      const received = toCents(d.paid, d.invoice + "已收金额");
      const balance = toCents(d.balance, d.invoice + "未收金额");
      group.billedCents = checked(group.billedCents + amount);
      group.receivedCents = checked(group.receivedCents + received);
      group.balanceCents = checked(group.balanceCents + balance);
      if (balance > 0 && Number(d.days) > 0)
        group.overdueCents = checked(group.overdueCents + balance);
      group.count++;
      group.invoices.push(d.invoice);
      map.set(d.customer, group);
    }
    return [...map.values()]
      .map((g) => ({
        customer: g.customer,
        billed: money(g.billedCents),
        received: money(g.receivedCents),
        balance: money(g.balanceCents),
        overdue: money(g.overdueCents),
        count: g.count,
        invoices: g.invoices,
        rate: g.billedCents
          ? round2((g.receivedCents / g.billedCents) * 100)
          : 0,
      }))
      .sort(
        (a, b) =>
          b.balance - a.balance || String(a.customer).localeCompare(String(b.customer)),
      );
  }

  function detectAnomalies(input) {
    const source = input || {};
    const details = Array.isArray(source.details) ? source.details : [];
    const payments = normalizeLedger(source.payments).list;
    const asofMs = P.date(source.asof, "统计日期");
    const known = new Set(details.map((d) => d.invoice));
    const list = [];
    for (const d of details) {
      if (!(Number(d.overflow) > 0)) continue;
      list.push({
        type: "overpay",
        severity: "high",
        key: "overpay:" + d.invoice,
        title: "超额收款（溢收）",
        detail:
          d.invoice +
          " · " +
          d.customer +
          " · 账单 " +
          P.fmt(d.amount) +
          " · 已收 " +
          P.fmt(d.receivedRaw) +
          " · 溢收 " +
          P.fmt(d.overflow),
        amount: Number(d.overflow),
        invoices: [d.invoice],
        payments: (d.payments || []).map((p) => p.id),
        advice:
          "核对是否重复入账或客户多付；确认后退款或抵扣下期账单。",
      });
    }
    const refMap = new Map();
    for (const p of payments) {
      const key = String(p.ref || "").trim().toLowerCase();
      if (!key) continue;
      const group = refMap.get(key) || [];
      group.push(p);
      refMap.set(key, group);
    }
    for (const [key, group] of refMap) {
      if (group.length < 2) continue;
      const total = round2(group.reduce((s, p) => s + p.amount, 0));
      list.push({
        type: "duplicate-ref",
        severity: "high",
        key: "duplicate-ref:" + key,
        title: "重复流水号（疑似重复入账）",
        detail:
          "流水号 " +
          group[0].ref +
          " 出现 " +
          group.length +
          " 次 · 合计 " +
          P.fmt(total),
        amount: total,
        invoices: [...new Set(group.map((p) => p.invoice))],
        payments: group.map((p) => p.id),
        advice:
          "对照银行回单确认；重复则删除多余流水，只保留一笔。",
      });
    }
    const sigMap = new Map();
    for (const p of payments) {
      const key = [p.invoice, p.date, p.cents].join("|");
      const group = sigMap.get(key) || [];
      group.push(p);
      sigMap.set(key, group);
    }
    for (const [key, group] of sigMap) {
      if (group.length < 2) continue;
      const total = round2(group.reduce((s, p) => s + p.amount, 0));
      list.push({
        type: "suspected-duplicate",
        severity: "medium",
        key: "suspected-duplicate:" + key,
        title: "疑似重复入账（同账单同日期同金额）",
        detail:
          group[0].invoice +
          " · " +
          group[0].date +
          " · " +
          P.fmt(group[0].amount) +
          " × " +
          group.length +
          " 笔",
        amount: total,
        invoices: [group[0].invoice],
        payments: group.map((p) => p.id),
        advice:
          "同账单同日期同金额多笔，核对回单后只保留一笔。",
      });
    }
    const unknown = new Map();
    for (const p of payments) {
      if (known.has(p.invoice)) continue;
      const group = unknown.get(p.invoice) || [];
      group.push(p);
      unknown.set(p.invoice, group);
    }
    for (const [invoice, group] of unknown) {
      const total = round2(group.reduce((s, p) => s + p.amount, 0));
      list.push({
        type: "unknown-invoice",
        severity: "medium",
        key: "unknown-invoice:" + invoice,
        title: "未知账单号无法匹配",
        detail:
          "账单号 " + invoice + " · " + group.length + " 笔 · 合计 " + P.fmt(total),
        amount: total,
        invoices: [],
        payments: group.map((p) => p.id),
        advice:
          "账单资料里没有该编号，补录账单或改正编号后再核销。",
      });
    }
    for (const d of details) {
      const balance = Number(d.balance) || 0;
      const days = Number(d.days) || 0;
      if (!(balance > 0 && days > 60)) continue;
      const entries = Array.isArray(d.payments) ? d.payments : [];
      list.push({
        type: "severe-overdue",
        severity: "high",
        key: "severe-overdue:" + d.invoice,
        title: "逾期 60 天以上高危回款",
        detail:
          d.invoice +
          " · " +
          d.customer +
          " · 逾期 " +
          days +
          " 天 · 未收 " +
          P.fmt(balance) +
          (entries.length
            ? " · 已回款 " + P.fmt(d.ledgerSum) + "（" + entries.length + " 笔）"
            : " · 尚无回款记录"),
        amount: balance,
        invoices: [d.invoice],
        payments: entries.map((p) => p.id),
        advice:
          "列入本周催收清单，升级到负责人并确认付款计划。",
      });
      const recent = entries.filter((p) => {
        const ms = p.dateMs === undefined ? P.date(p.date, "回款日期") : p.dateMs;
        return ms <= asofMs && asofMs - ms <= 30 * DAY;
      });
      const amount = Number(d.amount) || 0;
      const ledgerSum = Number(d.ledgerSum) || 0;
      if (recent.length && amount > 0 && ledgerSum < amount * 0.5) {
        const recentTotal = round2(recent.reduce((s, p) => s + p.amount, 0));
        list.push({
          type: "stall-risk",
          severity: "medium",
          key: "stall-risk:" + d.invoice,
          title: "拖延风险（近期小额部分回款）",
          detail:
            d.invoice +
            " · " +
            d.customer +
            " · 近 30 天回款 " +
            P.fmt(recentTotal) +
            " · 流水合计仅占账单 " +
            round2((ledgerSum / amount) * 100) +
            "%",
          amount: balance,
          invoices: [d.invoice],
          payments: recent.map((p) => p.id),
          advice:
            "书面确认剩余款项付款日期，要求一次结清或签署分期计划。",
        });
      }
    }
    return list.sort(
      (a, b) =>
        (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
        String(a.key).localeCompare(String(b.key)),
    );
  }

  function matchFilter(filter, detail, options) {
    if (!filter || !detail) return true;
    const opts = options || {};
    const granularity =
      filter.granularity || (opts.granularity === "week" ? "week" : "month");
    if (filter.kind === "invoices")
      return Array.isArray(filter.invoices) && filter.invoices.includes(detail.invoice);
    if (filter.kind === "customer")
      return String(detail.customer) === String(filter.key);
    if (filter.kind === "period") {
      const dueMs = P.date(detail.due, detail.invoice + "到期日期");
      return periodKey(dueMs, granularity) === filter.key;
    }
    if (filter.kind === "bucket") {
      if (!(Number(detail.balance) > 0)) return false;
      const days = Number(detail.days) || 0;
      const bucket = BUCKETS.find((b) => days >= b.min && days <= b.max);
      return Boolean(bucket && bucket.key === filter.key);
    }
    return true;
  }

  function matchPaymentFilter(filter, payment) {
    if (!filter || filter.kind !== "payments") return true;
    return Array.isArray(filter.payments) && filter.payments.includes(payment.id);
  }

  function analyze(records, payments, options) {
    const opts = options || {};
    const soonDays = opts.soonDays === undefined ? 7 : opts.soonDays;
    const rows = Array.isArray(records) ? records : [];
    const ledger = normalizeLedger(payments);
    const derived = [];
    const meta = new Map();
    for (const r of rows) {
      const invoice = String((r && r.invoice) ?? "").trim();
      const entries = ledger.byInvoice.get(invoice) || [];
      if (!entries.length) {
        derived.push(r);
        continue;
      }
      const amount = toCents(r.amount, invoice + "账单金额");
      const base =
        String((r && r.paid) ?? "").trim() === ""
          ? 0
          : toCents(r.paid, invoice + "已收金额");
      const sum = checked(entries.reduce((s, e) => checked(s + e.cents), 0));
      const raw = checked(base + sum);
      const capped = Math.min(amount, raw);
      derived.push(Object.assign({}, r, { paid: money(capped) }));
      meta.set(invoice, {
        baseCents: base,
        ledgerCents: sum,
        rawCents: raw,
        overflowCents: Math.max(0, checked(raw - amount)),
        payments: entries,
      });
    }
    const aging = P.agingAnalysis(derived, opts.asof, soonDays);
    const details = aging.details.map((d) => {
      const m = meta.get(d.invoice);
      return Object.assign({}, d, {
        basePaid: m ? money(m.baseCents) : d.paid,
        ledgerSum: m ? money(m.ledgerCents) : 0,
        ledgerCount: m ? m.payments.length : 0,
        receivedRaw: m ? money(m.rawCents) : d.paid,
        overflow: m ? money(m.overflowCents) : 0,
        payments: m ? m.payments : [],
      });
    });
    const anomalies = detectAnomalies({
      details,
      payments: ledger.list,
      asof: opts.asof,
    });
    const trend = buildTrend(details, {
      granularity: opts.granularity === "week" ? "week" : "month",
      asof: opts.asof,
    });
    const structure = agingStructure(details);
    const progress = customerProgress(details);
    const overdueCustomers = aging.customers.filter((c) => c.overdue > 0).length;
    const kpi = {
      billed: aging.billed,
      received: aging.paid,
      outstanding: aging.outstanding,
      overdue: aging.overdue,
      overdueRate: aging.overdueRate,
      overdueCustomers,
      dueSoonAmount: aging.dueSoonAmount,
      dueSoonCount: aging.dueSoonCount,
      severeOverdue: aging.severeOverdue,
      severeCount: aging.severeCount,
      completionRate:
        aging.billed > 0 ? round2((aging.paid / aging.billed) * 100) : 0,
      anomalyCount: anomalies.length,
      paymentCount: ledger.list.length,
    };
    return Object.assign({}, aging, {
      details,
      ledger,
      anomalies,
      trend,
      agingStructure: structure,
      customerProgress: progress,
      kpi,
    });
  }

  function buildPackage(state) {
    const source = state || {};
    const records = (source.records || []).map((r) => ({
      invoice: String((r && r.invoice) ?? "").trim(),
      customer: String((r && r.customer) ?? "").trim(),
      due: String((r && r.due) ?? "").trim(),
      amount: (r && r.amount) ?? 0,
      paid: (r && r.paid) ?? 0,
    }));
    const payments = normalizeLedger(source.payments).list.map((p) => ({
      id: p.id,
      invoice: p.invoice,
      date: p.date,
      amount: p.amount,
      method: p.method,
      ref: p.ref,
      note: p.note,
    }));
    const params = source.params || {};
    return {
      format: PACKAGE_FORMAT,
      version: 2,
      tool: "pandao-receivables",
      exportedAt: source.exportedAt || new Date().toISOString(),
      params: {
        asof: String(params.asof ?? "").trim(),
        currency: String(params.currency ?? "").trim(),
      },
      records,
      payments,
    };
  }

  function parsePackage(input) {
    let data = input;
    if (typeof input === "string") {
      try {
        data = JSON.parse(input);
      } catch (e) {
        throw Error("方案包不是有效的 JSON 文件");
      }
    }
    if (!data || typeof data !== "object") throw Error("方案包内容为空");
    if (data.format !== PACKAGE_FORMAT) throw Error("这不是应收账款方案包文件");
    if (!Array.isArray(data.records) || !data.records.length)
      throw Error("方案包没有账单资料");
    if (data.records.length > 20000) throw Error("方案包账单超过 20,000 行");
    const seen = new Set();
    const records = data.records.map((r, i) => {
      const label = "方案包第" + (i + 1) + "行";
      if (!r || typeof r !== "object") throw Error(label + "格式不正确");
      const invoice = String(r.invoice ?? "").trim();
      const customer = String(r.customer ?? "").trim();
      if (!invoice) throw Error(label + "缺少账单编号");
      if (!customer) throw Error(label + "缺少客户");
      if (seen.has(invoice)) throw Error("方案包账单编号重复：" + invoice);
      seen.add(invoice);
      const due = String(r.due ?? "").trim();
      P.date(due, label + "到期日期");
      const amount = r.amount ?? 0;
      const paid = r.paid ?? 0;
      toCents(amount, label + "账单金额");
      toCents(paid, label + "已收金额");
      return { invoice, customer, due, amount, paid };
    });
    const payments = Array.isArray(data.payments)
      ? data.payments.map((p, i) => normalizePayment(p, i))
      : [];
    const params = data.params && typeof data.params === "object" ? data.params : {};
    return {
      records,
      payments,
      params: {
        asof: String(params.asof ?? "").trim(),
        currency: String(params.currency ?? "").trim(),
      },
    };
  }

  function formatReminderV2(analysis, customer, options) {
    const opts = options || {};
    const target = String(customer ?? "").trim();
    if (!target) throw Error("请填写客户名称");
    const lang = opts.lang === "en" ? "en" : opts.lang === "ko" ? "ko" : "zh";
    const style = opts.style === "firm" ? "firm" : "gentle";
    const currency = String(opts.currency ?? "").trim();
    const suffix = currency ? " " + currency : "";
    const list = Array.isArray(analysis && analysis.details) ? analysis.details : [];
    const unpaid = list.filter(
      (r) => r.customer === target && Number(r.balance) > 0,
    );
    const picked = style === "firm" ? unpaid.filter((r) => Number(r.days) > 0) : unpaid;
    if (!picked.length)
      throw Error(style === "firm" ? "该客户没有逾期账单" : "该客户没有未收账单");
    const sorted = picked
      .slice()
      .sort(
        (a, b) =>
          Number(b.days) - Number(a.days) || String(a.due).localeCompare(String(b.due)),
      );
    const total = round2(sorted.reduce((sum, r) => sum + Number(r.balance), 0));
    const totalBilled = round2(sorted.reduce((sum, r) => sum + Number(r.amount), 0));
    const totalReceived = round2(sorted.reduce((sum, r) => sum + Number(r.paid), 0));
    const lines = [];
    for (const r of sorted) {
      const days = Number(r.days) || 0;
      const tail =
        days > 0
          ? lang === "en"
            ? " · overdue " + days + "d"
            : lang === "ko"
              ? " · 연체 " + days + "일"
              : " · 逾期 " + days + " 天"
          : "";
      lines.push(
        "· " +
          r.invoice +
          " · " +
          r.due +
          " · " +
          (lang === "en"
            ? "billed "
            : lang === "ko"
              ? "청구 "
              : "账单 ") +
          P.fmt(r.amount) +
          suffix +
          " · " +
          (lang === "en" ? "received " : lang === "ko" ? "수령 " : "已收 ") +
          P.fmt(r.paid) +
          suffix +
          " · " +
          (lang === "en" ? "balance " : lang === "ko" ? "미수 " : "未收 ") +
          P.fmt(r.balance) +
          suffix +
          tail,
      );
      if (Number(r.ledgerCount) > 0) {
        lines.push(
          "  " +
            (lang === "en"
              ? "partial payments: "
              : lang === "ko"
                ? "분할 입금: "
                : "分次回款：") +
            r.ledgerCount +
            (lang === "en" ? " entries, " : lang === "ko" ? "건, " : " 笔，合计 ") +
            P.fmt(r.ledgerSum) +
            suffix,
        );
      }
    }
    const head =
      lang === "en"
        ? "Hello " + target + ":"
        : lang === "ko"
          ? target + " 님, 안녕하세요."
          : "您好，" + target + "：";
    const intro =
      lang === "en"
        ? style === "firm"
          ? "The following invoices are past their due date. Please arrange payment at your earliest convenience."
          : "The following invoices are still open. Could you please confirm and arrange payment?"
        : lang === "ko"
          ? style === "firm"
            ? "아래 청구서는 지급 기한이 지났습니다. 조속히 지급을 부탁드립니다."
            : "아래 청구서의 입금이 아직 확인되지 않았습니다. 확인 후 지급을 부탁드립니다."
          : style === "firm"
            ? "以下账单已超过约定付款日期，烦请尽快安排付款。"
            : "以下账单尚未收到款项，烦请协助核对并安排付款。";
    const totalLine =
      lang === "en"
        ? "Total outstanding: " + P.fmt(total) + suffix
        : lang === "ko"
          ? "미수 합계: " + P.fmt(total) + suffix
          : "未收合计：" + P.fmt(total) + suffix;
    const progressLine =
      lang === "en"
        ? "Billed " +
          P.fmt(totalBilled) +
          suffix +
          " · received " +
          P.fmt(totalReceived) +
          suffix
        : lang === "ko"
          ? "청구 " +
            P.fmt(totalBilled) +
            suffix +
            " · 수령 " +
            P.fmt(totalReceived) +
            suffix
          : "账单合计 " +
            P.fmt(totalBilled) +
            suffix +
            " · 已收 " +
            P.fmt(totalReceived) +
            suffix;
    const closing =
      lang === "en"
        ? style === "firm"
          ? "Please reply with your payment plan within 3 business days so we can keep the account in good standing."
          : "If payment has already been sent, please disregard this note and let us know the payment date."
        : lang === "ko"
          ? style === "firm"
            ? "원활한 거래 유지를 위해 3영업일 이내에 지급 일정을 회신해 주시기 바랍니다."
            : "이미 지급하셨다면 본 메시지는 무시하시고 지급 일자를 알려 주세요."
          : style === "firm"
            ? "为保持双方合作顺畅，烦请于 3 个工作日内回复付款计划。"
            : "如已付款请忽略本条信息，并回复告知付款日期。";
    const method =
      lang === "en"
        ? "Payment method: as agreed in the original contract."
        : lang === "ko"
          ? "지급 방법: 기존 계약에 따릅니다."
          : "付款方式：请按原合同约定执行。";
    const thanks = lang === "en" ? "Thank you." : lang === "ko" ? "감사합니다." : "谢谢！";
    return [
      head,
      intro,
      "",
      ...lines,
      "",
      totalLine,
      progressLine,
      "",
      closing,
      method,
      thanks,
    ].join("\n");
  }

  return {
    PACKAGE_FORMAT,
    METHODS,
    BUCKETS,
    toCents,
    normalizePayment,
    normalizeLedger,
    periodKey,
    periodLabel,
    asOfPeriodKey,
    buildTrend,
    agingStructure,
    customerProgress,
    detectAnomalies,
    matchFilter,
    matchPaymentFilter,
    analyze,
    buildPackage,
    parsePackage,
    formatReminderV2,
  };
});
