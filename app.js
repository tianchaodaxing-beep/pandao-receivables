(function(){
  "use strict";
  const U=Pandao,E=ToolEditor,P=Planning,V2=ReceivablesV2,UI=ReceivablesV2UI;
  const columns=[
    {label:"账单编号",key:"invoice"},
    {label:"客户",key:"customer"},
    {label:"到期日期",key:"due",type:"date"},
    {label:"账单金额",key:"amount",type:"number",default:0},
    {label:"已收金额",key:"paid",type:"number",default:0}
  ];
  const today=new Date();
  const examples=[
    {invoice:"INV-2601",customer:"星河贸易",due:Business.dateString(today,-15),amount:12000,paid:4000},
    {invoice:"INV-2602",customer:"青禾服饰",due:Business.dateString(today,15),amount:5000,paid:0},
    {invoice:"INV-2603",customer:"星河贸易",due:Business.dateString(today,-91),amount:6000,paid:1000},
    {invoice:"INV-2604",customer:"远景家居",due:Business.dateString(today,5),amount:8600,paid:0},
    {invoice:"INV-2605",customer:"远景家居",due:Business.dateString(today,-40),amount:3200,paid:1200},
    {invoice:"INV-2606",customer:"明朗电子",due:Business.dateString(today,-75),amount:9800,paid:2000},
    {invoice:"INV-2607",customer:"青禾服饰",due:Business.dateString(today,-20),amount:2400,paid:2400},
    {invoice:"INV-2608",customer:"云帆物流",due:Business.dateString(today,45),amount:15000,paid:0}
  ];
  const lang=()=>(typeof PandaoLang!=="undefined"&&PandaoLang.language==="en"?"en":"zh");
  let reminderLang=lang();
  const statusText=t=>t==="loss"?"逾期风险偏高":t==="thin"?"有逾期需跟进":"账龄健康";
  const state={
    payments:[],
    draft:{invoice:"",date:Business.dateString(today),amount:"",method:"银行转账",ref:"",note:""},
    filter:null,
    chartView:"trend",
    granularity:"month",
    ledgerUndo:[],
    seq:0
  };
  let last=null;
  let renderedWidth=0;
  function exportRows(v,p){
    return v.details.map(r=>({
      统计日期:p.asof,
      币种:p.currency,
      账单编号:r.invoice,
      客户:r.customer,
      到期日期:r.due,
      账单金额:r.amount,
      表格已收金额:r.basePaid,
      分次流水合计:r.ledgerSum,
      已收金额:r.paid,
      未收金额:r.balance,
      逾期天数:r.days,
      账龄区间:r.bucket,
      状态:r.status,
      "7天内到期":r.dueSoon?"是":"否",
      异常标记:v.anomalies.filter(a=>(a.invoices||[]).includes(r.invoice)).map(a=>a.title).join("、")
    }));
  }
  function smallButton(text,fn){
    const b=U.button(text,fn);
    b.className="btn small";
    return b;
  }
  function pill(label,onClick,active){
    return U.h("button",{type:"button",raw:true,class:"btn pill"+(active?" is-active":""),text:label,onclick:U.run(onClick)});
  }
  function copyReminder(v,p,customer,style){
    const text=V2.formatReminderV2(v,customer,{lang:reminderLang,style,currency:p.currency});
    return U.copyText(text).then(()=>U.notice(style==="firm"?"已复制逾期催款话术":"已复制礼貌提醒话术"));
  }
  function customerTable(v,p){
    const progress=new Map(v.customerProgress.map(x=>[x.customer,x]));
    const severe=new Map();
    for(const d of v.details)if(d.balance>0&&d.days>60)severe.set(d.customer,(severe.get(d.customer)||0)+d.balance);
    const head=U.h("thead",{},U.h("tr",{},["客户","未收金额","逾期金额","严重逾期额","回款率","催款话术"].map(t=>U.h("th",{text:t}))));
    const body=U.h("tbody",{},v.customers.map(c=>{
      const prog=progress.get(c.customer)||{billed:0,received:0,rate:0};
      return U.h("tr",{},[
        U.h("td",{raw:true,text:c.customer}),
        U.h("td",{class:"numeric",text:U.money(c.balance)}),
        U.h("td",{class:"numeric"+(c.overdue>0?" tone-loss":""),text:U.money(c.overdue)}),
        U.h("td",{class:"numeric"+((severe.get(c.customer)||0)>0?" tone-loss":""),text:U.money(severe.get(c.customer)||0)}),
        U.h("td",{class:"numeric",text:prog.rate+"%"}),
        U.h("td",{},U.h("div",{class:"row-actions"},[
          smallButton("礼貌提醒",()=>copyReminder(v,p,c.customer,"gentle")),
          smallButton("逾期催款",()=>copyReminder(v,p,c.customer,"firm"))
        ]))
      ]);
    }));
    return U.h("div",{class:"table-wrap"},U.h("table",{},[head,body]));
  }
  function makeActions(ctx,p){
    return {
      setFilter(f){state.filter=f;ctx.recalc();},
      setListFilter(k){ctx.setFilter(k);ctx.recalc();},
      setChartView(v){state.chartView=v;ctx.recalc();},
      setGranularity(g){state.granularity=g;ctx.recalc();},
      addPayment(){
        const d=state.draft;
        const entry=V2.normalizePayment({
          id:"pay-"+(++state.seq)+"-"+Date.now(),
          invoice:d.invoice,
          date:d.date,
          amount:d.amount,
          method:d.method,
          ref:d.ref,
          note:d.note
        },state.payments.length);
        state.ledgerUndo.push(state.payments.slice());
        state.payments=state.payments.concat([entry]);
        state.draft=Object.assign({},d,{amount:"",ref:"",note:""});
        ctx.recalc();
        U.notice("已登记回款："+entry.invoice+" "+U.money(entry.amount));
      },
      removePayment(id){
        const next=state.payments.filter(x=>x.id!==id);
        if(next.length===state.payments.length)return;
        state.ledgerUndo.push(state.payments.slice());
        state.payments=next;
        ctx.recalc();
        U.notice("已删除一笔回款流水");
      },
      undoPayment(){
        if(!state.ledgerUndo.length)throw Error("没有可撤销的回款操作");
        state.payments=state.ledgerUndo.pop();
        ctx.recalc();
        U.notice("已撤销上一笔回款操作");
      },
      exportPackage(){
        const pkg=V2.buildPackage({records:ctx.records,payments:state.payments,params:{asof:p.asof,currency:p.currency}});
        U.download("应收账款方案包_"+p.asof+".json",JSON.stringify(pkg,null,2),"application/json;charset=utf-8");
        U.notice("已导出方案包："+pkg.records.length+" 张账单、"+pkg.payments.length+" 笔回款");
      },
      async importPackage(file){
        if(!file)throw Error("请选择方案包文件");
        if(file.size>10*1024*1024)throw Error("方案包文件不能超过 10 MB");
        const pkg=V2.parsePackage(await file.text());
        ctx.snapshot("package:"+Date.now());
        const records=ctx.records;
        records.length=0;
        for(const r of pkg.records)records.push({invoice:r.invoice,customer:r.customer,due:r.due,amount:r.amount,paid:r.paid});
        state.payments=pkg.payments;
        state.ledgerUndo=[];
        state.filter=null;
        if(pkg.params.asof)ctx.setParams({asof:pkg.params.asof});
        if(pkg.params.currency)ctx.setParams({currency:pkg.params.currency});
        ctx.markEdited();
        ctx.render();
        ctx.recalc();
        U.notice("已还原方案包："+pkg.records.length+" 张账单、"+pkg.payments.length+" 笔回款");
      }
    };
  }
  E.workbench({
    key:"receivables",
    title:"应收账款账龄助手",
    icon:"◷",
    category:"收款管理",
    description:"按统计日期查看未收金额、逾期账龄和客户余额。",
    repo:"https://github.com/tianchaodaxing-beep/pandao-receivables",
    inputTitle:"账单资料",
    outputTitle:"应收账款",
    presetsKey:"receivables",
    columns,
    examples,
    parameters:[["统计日期","asof",Business.dateString(today),"date"],["币种","currency","人民币"]],
    calculateLabel:"计算账龄",
    exportLabel:"导出账龄表",
    copyLabel:"复制账龄摘要",
    compute:(rows,p)=>V2.analyze(rows,state.payments,{asof:p.asof,soonDays:7}),
    export:exportRows,
    summary:(v,p)=>P.formatAgingSummary(v,{currency:p.currency,lang:lang()}),
    view:(v,p,ctx)=>{
      const actions=makeActions(ctx,p);
      last={value:v,params:p,ctx};
      UI.render({state,value:v,params:p,ctx,actions});
      const slot=document.getElementById("sec-dashboard");
      renderedWidth=slot?slot.clientWidth:0;
      return [
        E.card("账龄风险分布",[
          E.stackedBar(v.radar.map(s=>({label:s.label,value:s.amount,tone:s.key==="current"?"healthy":s.key==="d30"?"info":s.key==="d60"?"thin":"loss"}))),
          U.h("p",{class:"aux-line"},[
            U.h("span",{text:"逾期占比"}),
            U.h("strong",{text:v.overdueRate+"%"}),
            U.h("span",{text:" · "}),
            U.h("span",{text:"逾期超过60天"}),
            U.h("strong",{text:U.money(v.severeOverdue)}),
            U.h("span",{text:" · "}),
            U.h("span",{text:"本期状态"}),
            U.h("strong",{text:statusText(v.tone)})
          ])
        ]),
        E.card("客户余额与催款",[
          U.h("div",{class:"filter-pills"},[
            U.h("span",{class:"aux-label",text:"催款话术语言"}),
            pill("中文",()=>{reminderLang="zh";ctx.recalc();},reminderLang==="zh"),
            pill("English",()=>{reminderLang="en";ctx.recalc();},reminderLang==="en"),
            pill("한국어",()=>{reminderLang="ko";ctx.recalc();},reminderLang==="ko")
          ]),
          customerTable(v,p)
        ])
      ];
    }
  });
  let resizeTimer=null;
  window.addEventListener("resize",()=>{
    const slot=document.getElementById("sec-dashboard");
    const width=slot?slot.clientWidth:0;
    if(!last||Math.abs(width-renderedWidth)<8)return;
    if(resizeTimer)clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{
      resizeTimer=null;
      renderedWidth=width;
      UI.render({state,value:last.value,params:last.params,ctx:last.ctx,actions:makeActions(last.ctx,last.params)});
    },160);
  });
})();
