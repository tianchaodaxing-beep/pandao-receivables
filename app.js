(function(){
  "use strict";
  const U=Pandao,E=ToolEditor,P=Planning;
  const columns=[
    {label:"账单编号",key:"invoice"},
    {label:"客户",key:"customer"},
    {label:"到期日期",key:"due",type:"date"},
    {label:"账单金额",key:"amount",type:"number",default:0},
    {label:"已收金额",key:"paid",type:"number",default:0}
  ];
  const today=new Date();
  const examples=[
    {invoice:"DEMO-A001",customer:"演示客户甲",due:Business.dateString(today,-15),amount:12000,paid:4000},
    {invoice:"DEMO-A002",customer:"演示客户乙",due:Business.dateString(today,15),amount:5000,paid:0},
    {invoice:"DEMO-A003",customer:"演示客户甲",due:Business.dateString(today,-91),amount:6000,paid:1000}
  ];
  const lang=()=>(typeof PandaoLang!=="undefined"&&PandaoLang.language==="en"?"en":"zh");
  let reminderLang=lang();
  const filters=[{key:"",label:"全部"},{key:"overdue",label:"已逾期"},{key:"soon",label:"7天内到期"},{key:"settled",label:"已结清"}];
  const statusText=t=>t==="loss"?"逾期风险偏高":t==="thin"?"有逾期需跟进":"账龄健康";
  function exportRows(v,p){
    return v.details.map(r=>({统计日期:p.asof,币种:p.currency,账单编号:r.invoice,客户:r.customer,到期日期:r.due,账单金额:r.amount,已收金额:r.paid,未收金额:r.balance,逾期天数:r.days,账龄区间:r.bucket,状态:r.status,"7天内到期":r.dueSoon?"是":"否"}));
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
    const text=P.formatReminder(v,customer,{lang:reminderLang,style,currency:p.currency});
    return U.copyText(text).then(()=>U.notice(style==="firm"?"已复制逾期催款话术":"已复制礼貌提醒话术"));
  }
  function customerTable(v,p){
    const head=U.h("thead",{},U.h("tr",{},["客户","未收金额","逾期金额","最长逾期（天）","7天内到期","催款话术"].map(t=>U.h("th",{text:t}))));
    const body=U.h("tbody",{},v.customers.map(c=>U.h("tr",{},[
      U.h("td",{raw:true,text:c.customer}),
      U.h("td",{class:"numeric",text:U.money(c.balance)}),
      U.h("td",{class:"numeric"+(c.overdue>0?" tone-loss":""),text:U.money(c.overdue)}),
      U.h("td",{class:"numeric",text:String(c.maxDays)}),
      U.h("td",{class:"numeric",text:U.money(c.dueSoonAmount)}),
      U.h("td",{},U.h("div",{class:"row-actions"},[
        smallButton("礼貌提醒",()=>copyReminder(v,p,c.customer,"gentle")),
        smallButton("逾期催款",()=>copyReminder(v,p,c.customer,"firm"))
      ]))
    ])));
    return U.h("div",{class:"table-wrap"},U.h("table",{},[head,body]));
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
    filters,
    parameters:[["统计日期","asof",Business.dateString(today),"date"],["币种","currency","人民币"]],
    calculateLabel:"计算账龄",
    exportLabel:"导出账龄表",
    copyLabel:"复制账龄摘要",
    compute:(rows,p)=>P.agingAnalysis(rows,p.asof,7),
    export:exportRows,
    summary:(v,p)=>P.formatAgingSummary(v,{currency:p.currency,lang:lang()}),
    hero:(v,p)=>({
      eyebrow:"PANDAO // AI 账龄雷达",
      kpi:{label:"逾期未收金额",value:U.money(v.overdue),unit:p.currency,tone:v.tone},
      aux:[["未收总余额",U.money(v.outstanding),p.currency],["7天内到期",U.money(v.dueSoonAmount),String(v.dueSoonCount)]],
      status:{text:statusText(v.tone),tone:v.tone}
    }),
    view:(v,p,ctx)=>{
      const key=ctx.filter||"";
      const rows=v.details.filter(r=>{
        if(key==="overdue")return r.balance>0&&r.days>0;
        if(key==="soon")return r.dueSoon;
        if(key==="settled")return r.balance===0;
        return true;
      });
      return [
        E.card("账龄风险分布",[
          E.stackedBar(v.radar.map(s=>({label:s.label,value:s.amount,tone:s.key==="current"?"healthy":s.key==="d30"?"info":s.key==="d60"?"thin":"loss"}))),
          U.h("p",{class:"aux-line"},[
            U.h("span",{text:"逾期占比"}),
            U.h("strong",{text:v.overdueRate+"%"}),
            U.h("span",{text:" · "}),
            U.h("span",{text:"逾期超过60天"}),
            U.h("strong",{text:U.money(v.severeOverdue)})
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
        ]),
        E.card("账单明细",[
          E.table([
            {label:"账单编号",key:"invoice"},
            {label:"客户",key:"customer"},
            {label:"到期日期",key:"due"},
            {label:"未收金额",value:r=>U.money(r.balance),number:true},
            {label:"逾期天数",key:"days",number:true,tone:r=>r.balance>0&&r.days>60?"loss":r.balance>0&&r.days>0?"thin":""},
            {label:"状态",key:"status"}
          ],rows)
        ])
      ];
    }
  });
})();
