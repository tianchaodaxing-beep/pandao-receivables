(function (root) {
  "use strict";
  const U = root.Pandao;
  const V2 = root.ReceivablesV2;
  const SVGNS = "http://www.w3.org/2000/svg";
  const CHART_H = 300;

  function svg(tag, attrs, children) {
    const node = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {}))
      if (v !== false && v !== null && v !== undefined)
        node.setAttribute(k, String(v));
    for (const child of [].concat(children || []))
      if (child !== null && child !== undefined) node.append(child);
    return node;
  }

  function compact(n) {
    const v = Number(n) || 0;
    const a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(1) + "亿";
    if (a >= 1e4) return (v / 1e4).toFixed(1) + "万";
    return v.toFixed(0);
  }

  function niceCeil(v) {
    if (!(v > 0)) return 1;
    const exp = Math.pow(10, Math.floor(Math.log10(v)));
    const f = v / exp;
    const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (const step of steps) if (f <= step) return step * exp;
    return 10 * exp;
  }

  function pill(label, onClick, active) {
    return U.h("button", {
      type: "button",
      class: "btn pill" + (active ? " is-active" : ""),
      text: label,
      onclick: U.run(onClick),
    });
  }

  function ensureSlot(id, where) {
    let slot = document.getElementById(id);
    if (slot) return slot;
    const content = document.querySelector(".content");
    const workspace = content && content.querySelector(".workspace");
    slot = U.h("section", { id, class: "dv-slot" });
    if (!content) {
      document.body.append(slot);
      return slot;
    }
    if (where === "before" && workspace) content.insertBefore(slot, workspace);
    else if (workspace && workspace.nextSibling)
      content.insertBefore(slot, workspace.nextSibling);
    else content.append(slot);
    return slot;
  }

  function ensureNav() {
    const nav = document.querySelector(".sidebar .nav");
    if (!nav) return;
    if (!nav.querySelector('[href="#sec-dashboard"]')) {
      const link = (label, href) => U.h("a", { class: "nav-item", href, text: label });
      nav.prepend(link("回款核销", "#sec-deep"));
      nav.prepend(link("经营仪表盘", "#sec-dashboard"));
    }
    for (const item of nav.querySelectorAll(".nav-item"))
      item.classList.toggle("is-active", item.getAttribute("href") === "#sec-dashboard");
  }

  function measureWidth() {
    const slot = document.getElementById("sec-dashboard");
    const w = slot ? slot.clientWidth : 0;
    return Math.max(300, Math.min(1600, Math.round((w || 1140) - 40)));
  }

  function tipRow(label, value) {
    return U.h("p", { class: "dv-tip-row" }, [
      U.h("span", { text: label }),
      U.h("strong", { text: value }),
    ]);
  }

  function placeTip(ui, xRatio, W) {
    const bodyRect = ui.body.getBoundingClientRect();
    const tipW = ui.tip.offsetWidth || 210;
    const scale = bodyRect.width / W || 1;
    let left = xRatio * scale - tipW / 2;
    left = Math.max(8, Math.min(Math.max(8, bodyRect.width - tipW - 8), left));
    ui.tip.style.left = Math.round(left) + "px";
    ui.tip.style.top = "10px";
  }

  function dashboardHead(app) {
    const { value, params } = app;
    const panda = root.PandaoPanda && root.PandaoPanda.dataUri;
    return U.h("div", { class: "dv-head" }, [
      U.h("div", { class: "dv-head-main" }, [
        U.h("h2", { class: "dv-title", text: "应收回款经营仪表盘" }),
        U.h("p", {
          class: "dv-sub",
          text: "统计日期 " + value.asOf + " · 币种 " + params.currency,
        }),
      ]),
      panda
        ? U.h("img", {
            class: "dv-panda",
            src: panda,
            alt: "",
            role: "presentation",
          })
        : null,
    ]);
  }

  function kpiCard(def) {
    return U.h("article", { class: "dv-kpi tone-" + def.tone, "data-kpi": def.key }, [
      U.h("p", { class: "dv-kpi-label", text: def.label }),
      U.h("p", { class: "dv-kpi-value" }, [
        U.h("span", { text: def.value }),
        def.unit ? U.h("small", { text: def.unit }) : null,
      ]),
      U.h("p", { class: "dv-kpi-sub", text: def.sub }),
    ]);
  }

  function kpiRow(app) {
    const { value, params } = app;
    const k = value.kpi;
    const soon = value.soonDays;
    return U.h("div", { class: "dv-kpis" }, [
      kpiCard({
        key: "outstanding",
        label: "未收应收总额",
        value: U.money(k.outstanding),
        unit: params.currency,
        sub: "逾期占比 " + k.overdueRate + "% · 共 " + value.details.length + " 张账单",
        tone: k.outstanding === 0 ? "royal" : k.overdueRate >= 30 ? "loss" : k.overdue > 0 ? "thin" : "royal",
      }),
      kpiCard({
        key: "overdue",
        label: "已逾期金额",
        value: U.money(k.overdue),
        unit: params.currency,
        sub:
          "涉及 " +
          k.overdueCustomers +
          " 家客户 · 逾期超 60 天 " +
          U.money(k.severeOverdue),
        tone: k.overdue === 0 ? "royal" : k.severeOverdue > 0 ? "loss" : "thin",
      }),
      kpiCard({
        key: "duesoon",
        label: "近 " + soon + " 天即将到期",
        value: U.money(k.dueSoonAmount),
        unit: params.currency,
        sub: "预警 " + k.dueSoonCount + " 笔待回款",
        tone: k.dueSoonCount > 0 ? "amber" : "royal",
      }),
      kpiCard({
        key: "rate",
        label: "本期回款完成率",
        value: k.completionRate + "%",
        unit: "",
        sub:
          "已收 " +
          U.money(k.received) +
          " / 应收 " +
          U.money(k.billed) +
          " · 异常待核 " +
          k.anomalyCount +
          " 笔",
        tone: k.anomalyCount > 0 ? "amber" : "royal",
      }),
    ]);
  }

  function legendItem(cls, label) {
    return U.h("span", { class: "dv-legend-item" }, [
      U.h("span", { class: "dv-swatch " + cls }),
      U.h("span", { text: label }),
    ]);
  }

  function filterChip(app) {
    const f = app.state.filter;
    if (!f)
      return U.h("p", {
        class: "dv-hint",
        text: "点击图表节点或异常卡片，可直接筛选下方的账单与回款流水。",
      });
    return U.h("div", { class: "dv-chip", "data-filter": f.kind }, [
      U.h("span", { text: "当前筛选：" + (f.label || f.key || "") }),
      U.h("button", {
        type: "button",
        class: "btn small",
        text: "清除筛选",
        onclick: U.run(() => app.actions.setFilter(null)),
      }),
    ]);
  }

  function trendChart(app, W, H, ui) {
    const { value, state, params } = app;
    const trend = V2.buildTrend(value.details, {
      granularity: state.granularity,
      asof: value.asOf,
    });
    const periods = trend.periods;
    const node = svg("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "dv-svg",
      role: "img",
      tabindex: "0",
      "aria-label": "预计到期应收与实际回款累计趋势图",
      "data-chart": "trend",
    });
    const padL = 62;
    const padR = 48;
    const padT = 20;
    const padB = 36;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    node.append(
      svg("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "dv-plot" }),
    );
    if (!periods.length) {
      const empty = svg("text", {
        x: padL + plotW / 2,
        y: padT + plotH / 2,
        class: "dv-axis",
        "text-anchor": "middle",
      });
      empty.textContent = "暂无账单资料";
      node.append(empty);
      return node;
    }
    const top = niceCeil(
      Math.max(
        1,
        ...periods.map((p) => Math.max(p.cumulativeDue, p.cumulativeReceived)),
      ),
    );
    const x = (i) =>
      periods.length === 1 ? padL + plotW / 2 : padL + (i * plotW) / (periods.length - 1);
    const y = (v) => padT + (1 - v / top) * plotH;
    for (let i = 0; i <= 4; i++) {
      const v = (top * i) / 4;
      node.append(
        svg("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: "dv-grid" }),
      );
      const label = svg("text", {
        x: padL - 8,
        y: y(v) + 4,
        class: "dv-axis",
        "text-anchor": "end",
      });
      label.textContent = compact(v);
      node.append(label);
    }
    if (trend.totalDue > 0) {
      node.append(
        svg("line", {
          x1: padL,
          x2: W - padR,
          y1: y(trend.totalDue),
          y2: y(trend.totalDue),
          class: "dv-target",
        }),
      );
      const target = svg("text", {
        x: padL + 8,
        y: Math.max(padT + 12, y(trend.totalDue) - 6),
        class: "dv-axis dv-target-text",
        "text-anchor": "start",
      });
      target.textContent = "清零目标 " + compact(trend.totalDue);
      node.append(target);
    }
    const actual = periods
      .map((p, i) => ({ p, i }))
      .filter(
        (e) =>
          e.p.cumulativeReceivedPoint !== null &&
          e.p.cumulativeReceivedPoint !== undefined,
      );
    const lastActual = actual.length ? actual[actual.length - 1].p : null;
    const upper = actual.map((e) => x(e.i) + "," + y(e.p.cumulativeDue)).join(" ");
    const lower = actual
      .slice()
      .reverse()
      .map((e) => x(e.i) + "," + y(e.p.cumulativeReceivedPoint))
      .join(" ");
    if (actual.length > 1)
      node.append(svg("polygon", { points: upper + " " + lower, class: "dv-gap" }));
    node.append(
      svg("polyline", {
        points: periods.map((p, i) => x(i) + "," + y(p.cumulativeDue)).join(" "),
        class: "dv-line dv-line-due",
      }),
    );
    node.append(
      svg("polyline", {
        points: actual
          .map((e) => x(e.i) + "," + y(e.p.cumulativeReceivedPoint))
          .join(" "),
        class: "dv-line dv-line-recv",
      }),
    );
    const dotR = periods.length > 24 ? 2.5 : 3.5;
    periods.forEach((p, i) => {
      node.append(
        svg("circle", {
          cx: x(i),
          cy: y(p.cumulativeDue),
          r: dotR,
          class: "dv-dot dv-dot-due",
          "data-index": i,
        }),
      );
      if (p.cumulativeReceivedPoint !== null && p.cumulativeReceivedPoint !== undefined)
        node.append(
          svg("circle", {
            cx: x(i),
            cy: y(p.cumulativeReceivedPoint),
            r: dotR,
            class: "dv-dot dv-dot-recv",
            "data-index": i,
          }),
        );
      if (p.overdueCount > 0)
        node.append(
          svg("circle", {
            cx: x(i),
            cy: y(p.cumulativeDue),
            r: 5.5,
            class: "dv-dot dv-dot-overdue",
            "data-overdue": p.overdueCount,
          }),
        );
    });
    const step = Math.max(
      1,
      Math.ceil(periods.length / Math.max(2, Math.floor(plotW / 92))),
    );
    periods.forEach((p, i) => {
      if (i % step !== 0 && i !== periods.length - 1) return;
      const label = svg("text", {
        x: x(i),
        y: H - padB + 20,
        class: "dv-axis",
        "text-anchor": "middle",
      });
      label.textContent = p.label;
      node.append(label);
    });
    const cross = svg("line", {
      x1: padL,
      x2: padL,
      y1: padT,
      y2: padT + plotH,
      class: "dv-cross",
      visibility: "hidden",
    });
    node.append(cross);
    const overlay = svg("rect", {
      x: padL,
      y: padT,
      width: plotW,
      height: plotH,
      class: "dv-overlay",
    });
    node.append(overlay);
    let current = -1;
    function show(i) {
      const p = periods[i];
      if (!p) return;
      current = i;
      cross.setAttribute("x1", x(i));
      cross.setAttribute("x2", x(i));
      cross.setAttribute("visibility", "visible");
      const future =
        p.cumulativeReceivedPoint === null || p.cumulativeReceivedPoint === undefined;
      const asOfShort = String(value.asOf || "").slice(5);
      U.clear(ui.tip).append(
        U.h("p", {
          class: "dv-tip-title",
          text: p.label + " 到期 · " + params.currency,
        }),
        tipRow("当期到期额", U.money(p.due)),
        tipRow("累计到期应收", U.money(p.cumulativeDue)),
        future
          ? tipRow(
              "累计已回款",
              "未到统计期 / 截至 " +
                asOfShort +
                " 为 " +
                U.money(lastActual ? lastActual.cumulativeReceived : 0),
            )
          : tipRow("累计已回款", U.money(p.cumulativeReceived)),
        tipRow("净缺口", U.money(p.gap)),
        tipRow("逾期笔数", p.overdueCount + " 笔"),
      );
      ui.tip.hidden = false;
      placeTip(ui, x(i), W);
    }
    function hide() {
      current = -1;
      cross.setAttribute("visibility", "hidden");
      ui.tip.hidden = true;
    }
    function pick(i) {
      const p = periods[i];
      if (!p) return;
      app.actions.setFilter({
        kind: "period",
        key: p.key,
        granularity: trend.granularity,
        label: p.label + " 到期（" + p.invoices.length + " 张账单）",
      });
    }
    function indexFromEvent(e) {
      const rect = node.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / (rect.width || 1)) * W;
      if (periods.length === 1) return 0;
      const raw = ((px - padL) / plotW) * (periods.length - 1);
      return Math.max(0, Math.min(periods.length - 1, Math.round(raw)));
    }
    overlay.addEventListener("mousemove", (e) => show(indexFromEvent(e)));
    overlay.addEventListener("mouseleave", hide);
    overlay.addEventListener("click", (e) => pick(indexFromEvent(e)));
    node.addEventListener("focus", () => show(current < 0 ? 0 : current));
    node.addEventListener("blur", hide);
    node.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next = (current < 0 ? 0 : current) + (e.key === "ArrowRight" ? 1 : -1);
        show(Math.max(0, Math.min(periods.length - 1, next)));
      } else if ((e.key === "Enter" || e.key === " ") && current >= 0) {
        e.preventDefault();
        pick(current);
      }
    });
    return node;
  }

  function agingChart(app, W, H, ui) {
    const { value, params } = app;
    const buckets = value.agingStructure;
    const node = svg("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "dv-svg",
      role: "img",
      tabindex: "0",
      "aria-label": "账龄结构与回款风险走势",
      "data-chart": "aging",
    });
    const padL = 62;
    const padR = 52;
    const padT = 20;
    const padB = 36;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    node.append(
      svg("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "dv-plot" }),
    );
    const top = niceCeil(Math.max(1, ...buckets.map((b) => b.amount)));
    const slot = plotW / buckets.length;
    const barW = Math.min(92, slot * 0.46);
    const y = (v) => padT + (1 - v / top) * plotH;
    const yShare = (pct) => padT + (1 - pct / 100) * plotH;
    for (let i = 0; i <= 4; i++) {
      const v = (top * i) / 4;
      node.append(
        svg("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: "dv-grid" }),
      );
      const label = svg("text", {
        x: padL - 8,
        y: y(v) + 4,
        class: "dv-axis",
        "text-anchor": "end",
      });
      label.textContent = compact(v);
      node.append(label);
      const right = svg("text", {
        x: W - padR + 8,
        y: yShare(i * 25) + 4,
        class: "dv-axis",
      });
      right.textContent = i * 25 + "%";
      node.append(right);
    }
    const centers = buckets.map((b, i) => padL + slot * i + slot / 2);
    buckets.forEach((b, i) => {
      const height = Math.max(1, plotH - (y(b.amount) - padT));
      node.append(
        svg("rect", {
          x: centers[i] - barW / 2,
          y: y(b.amount),
          width: barW,
          height,
          class: "dv-bar" + (b.key === "90+" ? " is-severe" : b.key === "61-90" ? " is-warn" : ""),
          "data-bucket": b.key,
        }),
      );
      const label = svg("text", {
        x: centers[i],
        y: H - padB + 20,
        class: "dv-axis",
        "text-anchor": "middle",
      });
      label.textContent = b.label;
      node.append(label);
      const amount = svg("text", {
        x: centers[i],
        y: Math.max(padT + 12, y(b.amount) - 6),
        class: "dv-axis dv-bar-text",
        "text-anchor": "middle",
      });
      amount.textContent = compact(b.amount);
      node.append(amount);
    });
    node.append(
      svg("polyline", {
        points: buckets
          .map((b, i) => centers[i] + "," + yShare(b.cumulativeShare))
          .join(" "),
        class: "dv-line dv-line-risk",
      }),
    );
    buckets.forEach((b, i) => {
      node.append(
        svg("circle", {
          cx: centers[i],
          cy: yShare(b.cumulativeShare),
          r: 3.5,
          class: "dv-dot dv-dot-risk",
        }),
      );
    });
    const cross = svg("line", {
      x1: padL,
      x2: padL,
      y1: padT,
      y2: padT + plotH,
      class: "dv-cross",
      visibility: "hidden",
    });
    node.append(cross);
    let current = -1;
    function show(i) {
      const b = buckets[i];
      if (!b) return;
      current = i;
      cross.setAttribute("x1", centers[i]);
      cross.setAttribute("x2", centers[i]);
      cross.setAttribute("visibility", "visible");
      U.clear(ui.tip).append(
        U.h("p", { class: "dv-tip-title", text: "账龄 " + b.label + " · " + params.currency }),
        tipRow("未收金额", U.money(b.amount)),
        tipRow("账单笔数", b.count + " 笔"),
        tipRow("占未收比例", b.share + "%"),
        tipRow("累计占比", b.cumulativeShare + "%"),
      );
      ui.tip.hidden = false;
      placeTip(ui, centers[i], W);
    }
    function hide() {
      current = -1;
      cross.setAttribute("visibility", "hidden");
      ui.tip.hidden = true;
    }
    buckets.forEach((b, i) => {
      const zone = svg("rect", {
        x: padL + slot * i,
        y: padT,
        width: slot,
        height: plotH,
        class: "dv-overlay",
        "data-index": i,
      });
      zone.addEventListener("mousemove", () => show(i));
      zone.addEventListener("mouseleave", hide);
      zone.addEventListener("click", () =>
        app.actions.setFilter({
          kind: "bucket",
          key: b.key,
          label: "账龄 " + b.label + "（" + b.count + " 笔）",
        }),
      );
      node.append(zone);
    });
    node.addEventListener("focus", () => show(current < 0 ? 0 : current));
    node.addEventListener("blur", hide);
    node.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next = (current < 0 ? 0 : current) + (e.key === "ArrowRight" ? 1 : -1);
        show(Math.max(0, Math.min(buckets.length - 1, next)));
      } else if ((e.key === "Enter" || e.key === " ") && current >= 0) {
        e.preventDefault();
        const b = buckets[current];
        app.actions.setFilter({
          kind: "bucket",
          key: b.key,
          label: "账龄 " + b.label + "（" + b.count + " 笔）",
        });
      }
    });
    return node;
  }

  function customerChart(app, W, H, ui) {
    const { value, params } = app;
    const rows = value.customerProgress.slice(0, 8);
    const node = svg("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "dv-svg",
      role: "img",
      tabindex: "0",
      "aria-label": "客户回款进度",
      "data-chart": "customer",
    });
    const padL = Math.min(170, Math.max(96, Math.round(W * 0.17)));
    const padR = 132;
    const padT = 18;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    node.append(
      svg("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "dv-plot" }),
    );
    if (!rows.length) {
      const empty = svg("text", {
        x: padL + plotW / 2,
        y: padT + plotH / 2,
        class: "dv-axis",
        "text-anchor": "middle",
      });
      empty.textContent = "暂无客户资料";
      node.append(empty);
      return node;
    }
    const top = niceCeil(Math.max(1, ...rows.map((r) => r.billed)));
    const rowH = plotH / rows.length;
    const barH = Math.max(8, Math.min(26, rowH * 0.52));
    let current = -1;
    const zones = [];
    rows.forEach((r, i) => {
      const cy = padT + rowH * i + rowH / 2;
      const name = String(r.customer);
      const label = svg("text", {
        x: padL - 10,
        y: cy + 4,
        class: "dv-axis dv-cust-name",
        "text-anchor": "end",
      });
      label.textContent = name.length > 10 ? name.slice(0, 9) + "…" : name;
      node.append(label);
      const trackW = (r.billed / top) * plotW;
      const recvW = (r.received / top) * plotW;
      node.append(
        svg("rect", {
          x: padL,
          y: cy - barH / 2,
          width: Math.max(1, trackW),
          height: barH,
          class: "dv-track",
        }),
      );
      node.append(
        svg("rect", {
          x: padL,
          y: cy - barH / 2,
          width: Math.max(0, recvW),
          height: barH,
          class: "dv-bar",
        }),
      );
      const value = svg("text", {
        x: W - padR + 10,
        y: cy + 4,
        class: "dv-axis dv-cust-value",
      });
      value.textContent = U.money(r.balance) + " · " + r.rate + "%";
      node.append(value);
      const zone = svg("rect", {
        x: 0,
        y: padT + rowH * i,
        width: W,
        height: rowH,
        class: "dv-overlay",
        "data-index": i,
      });
      zones.push(zone);
      node.append(zone);
    });
    const axis = svg("text", {
      x: padL,
      y: H - padB + 16,
      class: "dv-axis",
    });
    axis.textContent = "蓝条为已回款，浅条为账单总额；右侧为未收金额与回款率";
    node.append(axis);
    function show(i) {
      const r = rows[i];
      if (!r) return;
      current = i;
      U.clear(ui.tip).append(
        U.h("p", { class: "dv-tip-title", text: r.customer + " · " + params.currency }),
        tipRow("账单金额", U.money(r.billed)),
        tipRow("已回款", U.money(r.received)),
        tipRow("未收金额", U.money(r.balance)),
        tipRow("回款率", r.rate + "%"),
        tipRow("逾期金额", U.money(r.overdue)),
      );
      ui.tip.hidden = false;
      placeTip(ui, padL + plotW / 2, W);
    }
    function hide() {
      current = -1;
      ui.tip.hidden = true;
    }
    zones.forEach((zone, i) => {
      zone.addEventListener("mousemove", () => show(i));
      zone.addEventListener("mouseleave", hide);
      zone.addEventListener("click", () =>
        app.actions.setFilter({
          kind: "customer",
          key: rows[i].customer,
          label: "客户 " + rows[i].customer + "（" + rows[i].count + " 张账单）",
        }),
      );
    });
    node.addEventListener("focus", () => show(current < 0 ? 0 : current));
    node.addEventListener("blur", hide);
    node.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = (current < 0 ? 0 : current) + (e.key === "ArrowDown" ? 1 : -1);
        show(Math.max(0, Math.min(rows.length - 1, next)));
      } else if ((e.key === "Enter" || e.key === " ") && current >= 0) {
        e.preventDefault();
        app.actions.setFilter({
          kind: "customer",
          key: rows[current].customer,
          label: "客户 " + rows[current].customer + "（" + rows[current].count + " 张账单）",
        });
      }
    });
    return node;
  }

  function chartCard(app) {
    const { state } = app;
    const W = measureWidth();
    const body = U.h("div", { class: "dv-chart-body" });
    const tip = U.h("div", { class: "dv-tip", hidden: true });
    const ui = { body, tip };
    let chart;
    let title;
    let note;
    let legend;
    if (state.chartView === "aging") {
      chart = agingChart(app, W, CHART_H, ui);
      title = "视角二 · 账龄结构与回款风险走势";
      note = "柱形为各账龄区间未收金额，折线为累计占比；点击柱形筛选该区间账单。";
      legend = [
        legendItem("dv-bar", "区间未收金额"),
        legendItem("dv-line-risk", "累计占比"),
      ];
    } else if (state.chartView === "customer") {
      chart = customerChart(app, W, CHART_H, ui);
      title = "视角二 · 客户回款进度";
      note = "按未收金额排序；点击客户行筛选该客户账单。";
      legend = [
        legendItem("dv-bar", "已回款"),
        legendItem("dv-track", "账单总额"),
      ];
    } else {
      chart = trendChart(app, W, CHART_H, ui);
      title = "预计到期应收与实际回款走势";
      note = "双折线按到期期次累计；点击节点筛选该期账单。";
      legend = [
        legendItem("dv-line-due", "累计到期应收"),
        legendItem("dv-line-recv", "累计实际回款"),
        legendItem("dv-target", "清零目标"),
        legendItem("dv-dot-overdue", "超期未收"),
      ];
    }
    body.append(chart, tip);
    const pills = [
      pill("趋势", () => app.actions.setChartView("trend"), state.chartView === "trend"),
      pill("账龄结构", () => app.actions.setChartView("aging"), state.chartView === "aging"),
      pill("客户进度", () => app.actions.setChartView("customer"), state.chartView === "customer"),
    ];
    if (state.chartView === "trend") {
      pills.push(
        U.h("span", { class: "dv-pill-gap" }),
        pill("按月", () => app.actions.setGranularity("month"), state.granularity === "month"),
        pill("按周", () => app.actions.setGranularity("week"), state.granularity === "week"),
      );
    }
    return U.h("section", { class: "dv-chart-card" }, [
      U.h("div", { class: "dv-chart-head" }, [
        U.h("div", { class: "dv-chart-title" }, [
          U.h("h3", { text: title }),
          U.h("p", { class: "dv-chart-note", text: note }),
        ]),
        U.h("div", { class: "dv-pills", role: "group", "aria-label": "图表视角" }, pills),
      ]),
      body,
      U.h("div", { class: "dv-chart-foot" }, [
        U.h("div", { class: "dv-legend" }, legend),
        filterChip(app),
      ]),
    ]);
  }

  function dashboard(app) {
    return [
      U.h("div", { class: "print-only dv-print-head" }, [
        U.h("p", { text: "应收账款核销对账单" }),
        U.h("p", {
          text:
            "统计日期 " +
            app.value.asOf +
            " · 币种 " +
            app.params.currency +
            " · 未收合计 " +
            U.money(app.value.kpi.outstanding),
        }),
      ]),
      dashboardHead(app),
      kpiRow(app),
      chartCard(app),
    ];
  }

  function anomalyFilter(item) {
    if (item.invoices && item.invoices.length)
      return { kind: "invoices", invoices: item.invoices, label: item.title };
    return { kind: "payments", payments: item.payments, label: item.title };
  }

  function anomalyCard(app) {
    const list = app.value.anomalies;
    return U.h("section", { class: "card dv-anomaly", id: "sec-anomaly" }, [
      U.h("h3", { text: "异常到账识别与核查区" }),
      U.h("p", { class: "aux-line" }, [
        U.h("span", { text: "自动识别" }),
        U.h("strong", { text: String(list.length) + " 项" }),
        U.h("span", { text: " · 覆盖溢收、重复流水、未知账单号、逾期 60 天以上高危回款与拖延风险" }),
      ]),
      list.length
        ? U.h(
            "div",
            { class: "dv-anomaly-grid" },
            list.map((item) =>
              U.h("article", {
                class: "dv-anomaly-item sev-" + item.severity,
                "data-type": item.type,
              }, [
                U.h("h4", { text: item.title }),
                U.h("p", { class: "dv-anomaly-detail", raw: true, text: item.detail }),
                U.h("p", { class: "dv-anomaly-advice" }, [
                  U.h("span", { text: "处理建议：" }),
                  U.h("span", { raw: true, text: item.advice }),
                ]),
                U.h("div", { class: "dv-anomaly-actions" }, [
                  U.h("button", {
                    type: "button",
                    class: "btn small",
                    text: item.invoices && item.invoices.length ? "筛选相关账单" : "筛选相关流水",
                    onclick: U.run(() => app.actions.setFilter(anomalyFilter(item))),
                  }),
                ]),
              ]),
            ),
          )
        : U.h("p", {
            class: "dv-empty",
            text: "当前没有异常到账：溢收、重复流水、未知账单号、逾期 60 天以上高危回款与拖延风险均为 0。",
          }),
    ]);
  }

  function ledgerTable(rows, app) {
    const head = U.h("thead", {}, U.h("tr", {}, ["账单编号", "收款日期", "金额", "收款方式", "流水号", "备注", "操作"].map((t) => U.h("th", { text: t }))));
    const body = U.h("tbody", {}, rows.map((r) => U.h("tr", {}, [
      U.h("td", { raw: true, text: r.invoice }),
      U.h("td", { raw: true, text: r.date }),
      U.h("td", { class: "numeric", raw: true, text: U.money(r.amount) }),
      U.h("td", { raw: true, text: r.method || "—" }),
      U.h("td", { raw: true, text: r.ref || "—" }),
      U.h("td", { class: "wrap", raw: true, text: r.note || "" }),
      U.h("td", {}, U.h("button", {
        type: "button",
        class: "btn small",
        text: "删除",
        onclick: U.run(() => app.actions.removePayment(r.id)),
      })),
    ])));
    return U.h("div", { class: "table-wrap" }, U.h("table", {}, [head, body]));
  }

  function ledgerCard(app) {
    const { state, value } = app;
    const draft = state.draft;
    const invoices = value.details.map((d) => d.invoice);
    const invoiceInput = U.h("input", {
      type: "text",
      list: "dv-invoice-list",
      value: draft.invoice,
      placeholder: "选择或输入账单编号",
      "aria-label": "账单编号",
    });
    invoiceInput.addEventListener("input", () => {
      draft.invoice = invoiceInput.value;
    });
    const invoiceField = U.h("label", { class: "field" }, [
      U.h("span", { text: "账单编号" }),
      invoiceInput,
    ]);
    const datalist = U.h("datalist", { id: "dv-invoice-list" }, invoices.map((i) => U.h("option", { value: i })));
    const fields = [
      ["date", U.field("收款日期", "dv-date", draft.date, "date")],
      ["amount", U.field("金额", "dv-amount", draft.amount, "number")],
      ["method", U.field("收款方式", "dv-method", draft.method, "text", V2.METHODS)],
      ["ref", U.field("流水号", "dv-ref", draft.ref, "text")],
      ["note", U.field("备注", "dv-note", draft.note, "text")],
    ];
    for (const [key, field] of fields)
      field.input.addEventListener("input", () => {
        draft[key] = field.input.value;
      });
    const submit = U.run(() => app.actions.addPayment());
    const form = U.h("form", {
      class: "dv-ledger-form",
      onsubmit: (e) => {
        e.preventDefault();
        submit();
      },
    }, [
      U.h("div", { class: "dv-form-grid" }, [
        invoiceField,
        fields[0][1].wrap,
        fields[1][1].wrap,
        fields[2][1].wrap,
        fields[3][1].wrap,
        fields[4][1].wrap,
      ]),
      datalist,
      U.h("div", { class: "actions" }, [
        U.h("button", { type: "submit", class: "btn primary", text: "登记回款" }),
        U.h("button", {
          type: "button",
          class: "btn",
          text: "撤销上一笔",
          disabled: state.ledgerUndo.length ? null : true,
          onclick: U.run(() => app.actions.undoPayment()),
        }),
        U.h("span", {
          class: "dv-form-hint",
          text: "累计分次回款不得超过账单金额，超出部分会自动标记为溢收异常待核。",
        }),
      ]),
    ]);
    const rows = value.ledger.list.filter((p) => V2.matchPaymentFilter(state.filter, p));
    const filtered = rows.length !== value.ledger.list.length;
    return U.h("section", { class: "card dv-ledger", id: "sec-ledger" }, [
      U.h("h3", { text: "分次回款核销流水" }),
      U.h("p", { class: "aux-line" }, [
        U.h("span", { text: "已登记" }),
        U.h("strong", { text: value.ledger.list.length + " 笔" }),
        U.h("span", { text: " · 流水合计 " }),
        U.h("strong", { text: U.money(value.ledger.list.reduce((s, p) => s + p.amount, 0)) }),
        U.h("span", { text: " · 涉及账单 " }),
        U.h("strong", { text: new Set(value.ledger.list.map((p) => p.invoice)).size + " 张" }),
        filtered
          ? U.h("span", { text: " · 当前筛选显示 " + rows.length + " 笔" })
          : null,
      ]),
      form,
      rows.length
        ? ledgerTable(rows, app)
        : U.h("p", {
            class: "dv-empty",
            text: "还没有回款流水。登记第一笔分次回款后，上方 KPI 与折线图会实时重算。",
          }),
    ]);
  }

  function billsTable(rows, flags) {
    const head = U.h("thead", {}, U.h("tr", {}, ["账单编号", "客户", "到期日期", "账单金额", "表格已收", "流水合计", "已收总额", "剩余未收", "逾期天数", "状态", "异常"].map((t) => U.h("th", { text: t }))));
    const body = U.h("tbody", {}, rows.map((r) => U.h("tr", {}, [
      U.h("td", { raw: true, text: r.invoice }),
      U.h("td", { raw: true, text: r.customer }),
      U.h("td", { raw: true, text: r.due }),
      U.h("td", { class: "numeric", raw: true, text: U.money(r.amount) }),
      U.h("td", { class: "numeric", raw: true, text: U.money(r.basePaid) }),
      U.h("td", { class: "numeric", raw: true, text: U.money(r.ledgerSum) }),
      U.h("td", { class: "numeric", raw: true, text: U.money(r.paid) }),
      U.h("td", { class: "numeric" + (r.balance > 0 && r.days > 60 ? " tone-loss" : r.balance > 0 && r.days > 0 ? " tone-thin" : ""), raw: true, text: U.money(r.balance) }),
      U.h("td", { class: "numeric", raw: true, text: String(r.days) }),
      U.h("td", { raw: true, text: r.status }),
      U.h("td", { raw: true, text: (flags.get(r.invoice) || []).join("、") || "—" }),
    ])));
    return U.h("div", { class: "table-wrap" }, U.h("table", {}, [head, body]));
  }

  function billsCard(app) {
    const { value, state, ctx } = app;
    const key = ctx.filter || "";
    const flags = new Map();
    for (const item of value.anomalies)
      for (const invoice of item.invoices || []) {
        const list = flags.get(invoice) || [];
        if (!list.includes(item.title)) list.push(item.title);
        flags.set(invoice, list);
      }
    const rows = value.details
      .filter((r) => {
        if (key === "overdue") return r.balance > 0 && r.days > 0;
        if (key === "soon") return r.dueSoon;
        if (key === "settled") return r.balance === 0;
        return true;
      })
      .filter((r) => V2.matchFilter(state.filter, r, { granularity: state.granularity }));
    return U.h("section", { class: "card dv-bills", id: "sec-bills" }, [
      U.h("h3", { text: "账单核销明细" }),
      U.h("div", { class: "filter-pills", role: "group", "aria-label": "账单状态筛选" }, [
        pill("全部", () => app.actions.setListFilter(""), key === ""),
        pill("已逾期", () => app.actions.setListFilter("overdue"), key === "overdue"),
        pill(value.soonDays + "天内到期", () => app.actions.setListFilter("soon"), key === "soon"),
        pill("已结清", () => app.actions.setListFilter("settled"), key === "settled"),
      ]),
      U.h("p", { class: "aux-line" }, [
        U.h("span", { text: "显示 " }),
        U.h("strong", { text: rows.length + " / " + value.details.length + " 张" }),
        U.h("span", { text: " · 未收合计 " }),
        U.h("strong", { text: U.money(rows.reduce((s, r) => s + r.balance, 0)) }),
      ]),
      rows.length
        ? billsTable(rows, flags)
        : U.h("p", { class: "dv-empty", text: "当前筛选条件下没有账单。可清除筛选或切换状态。" }),
    ]);
  }

  function packageCard(app) {
    return U.h("section", { class: "card dv-package", id: "sec-package" }, [
      U.h("h3", { text: "本机方案包（离线存档）" }),
      U.h("p", {
        class: "dv-sub",
        text: "导出整套账单与分次回款流水为本机 JSON 方案包；断网导入可 100% 还原全部状态。",
      }),
      U.h("div", { class: "actions" }, [
        U.button("导出 JSON 方案包", () => app.actions.exportPackage()),
        U.fileInput("导入 JSON 方案包", (file) => app.actions.importPackage(file), false, ".json,application/json"),
      ]),
    ]);
  }

  function render(app) {
    ensureNav();
    const dashboardSlot = ensureSlot("sec-dashboard", "before");
    const deepSlot = ensureSlot("sec-deep", "after");
    const problems = [];
    try {
      U.clear(dashboardSlot).append(...dashboard(app));
    } catch (e) {
      problems.push("仪表盘：" + e.message);
      U.clear(dashboardSlot).append(
        U.h("p", { class: "dv-error", text: "仪表盘渲染失败：" + e.message }),
      );
    }
    try {
      U.clear(deepSlot).append(
        anomalyCard(app),
        ledgerCard(app),
        billsCard(app),
        packageCard(app),
      );
    } catch (e) {
      problems.push("回款核销区：" + e.message);
      U.clear(deepSlot).append(
        U.h("p", { class: "dv-error", text: "回款核销区渲染失败：" + e.message }),
      );
    }
    if (problems.length)
      document.documentElement.setAttribute("data-dv-error", problems.join(" | "));
    else document.documentElement.removeAttribute("data-dv-error");
  }

  root.ReceivablesV2UI = { render, CHART_H };
})(globalThis);
