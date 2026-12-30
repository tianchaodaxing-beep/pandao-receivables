const test=require('node:test');const assert=require('node:assert/strict');const P=require('../planning.js');
const row={invoice:'A',customer:'甲',due:'2026-09-01',amount:100,paid:20};
test("部分收款与客户余额独立核对",()=>{const r=P.aging([row,{...row,invoice:'B',due:'2026-10-01',amount:50,paid:0}],'2026-09-30');assert.deepEqual([r.billed,r.paid,r.outstanding,r.overdue],[150,20,130,80]);assert.equal(r.customers[0].balance,130);assert.equal(r.buckets.reduce((s,b)=>s+b.amount,0),130);});
test("当天到期未计逾期",()=>{const r=P.aging([{...row,due:'2026-09-30'}],'2026-09-30');assert.equal(r.overdue,0);assert.equal(r.details[0].status,'今天到期');});
test("已结清旧账不占账龄",()=>{const r=P.aging([{...row,paid:100}],'2026-09-30');assert.equal(r.details[0].days,0);assert.equal(r.details[0].bucket,'已结清');assert.equal(r.buckets.reduce((s,b)=>s+b.count,0),0);});
test("账龄区间分界独立核对",()=>{const dates=['2026-09-30','2026-09-29','2026-08-31','2026-08-30','2026-08-01','2026-07-31','2026-07-02','2026-07-01','2026-04-03','2026-04-02'];const r=P.aging(dates.map((due,i)=>({...row,invoice:String(i),due})),'2026-09-30');assert.deepEqual(r.details.map(x=>x.days),[0,1,30,31,60,61,90,91,180,181]);assert.deepEqual(r.buckets.map(x=>x.count),[1,2,2,2,2,1]);});
test("重复账单阻止重复计款",()=>{assert.throws(()=>P.aging([row,row],'2026-09-30'),/重复/);});
test("已收超过账单被拒绝",()=>{assert.throws(()=>P.aging([{...row,paid:101}],'2026-09-30'),/不能大于/);});
test("不存在的日期被拒绝",()=>{assert.throws(()=>P.aging([{...row,due:'2026-02-30'}],'2026-09-30'),/有效日期/);});
test("闰日账龄核对",()=>{assert.equal(P.aging([{...row,due:'2024-02-29'}],'2024-03-01').details[0].days,1);});
test("半分金额舍入不丢一分钱",()=>{assert.equal(P.aging([{...row,amount:10.075,paid:0}],'2026-09-30').outstanding,10.08);});
test("缺失金额不能当成零",()=>{assert.throws(()=>P.aging([{...row,paid:''}],'2026-09-30'),/请填写/);});
test("负账单金额被拒绝",()=>{assert.throws(()=>P.aging([{...row,amount:-1}],'2026-09-30'));});
test("金额合计超过安全范围被拒绝",()=>{assert.throws(()=>P.aging([{...row,amount:60000000000000},{...row,invoice:'B',amount:60000000000000}],'2026-09-30'),/超出/);});
test("空表给出填写方向",()=>{assert.throws(()=>P.aging([],'2026-09-30'),/至少/);});

test("v1.1.0 七天内到期预警窗口",()=>{
  const a=P.agingAnalysis([
    {invoice:'S1',customer:'甲',due:'2027-01-05',amount:1000,paid:0},
    {invoice:'S2',customer:'甲',due:'2027-01-10',amount:500,paid:0},
    {invoice:'S3',customer:'甲',due:'2027-01-05',amount:800,paid:800}
  ],'2026-12-30',7);
  assert.equal(a.soonDays,7);
  assert.equal(a.dueSoonCount,1);
  assert.equal(a.dueSoonAmount,1000);
  assert.deepEqual(a.dueSoonInvoices.map(x=>x.invoice),['S1']);
  assert.equal(a.details.find(x=>x.invoice==='S1').dueSoon,true);
  assert.equal(a.details.find(x=>x.invoice==='S2').dueSoon,false);
  assert.equal(a.details.find(x=>x.invoice==='S3').dueSoon,false);
  assert.equal(a.details.find(x=>x.invoice==='S3').daysUntilDue,null);
});
test("v1.1.0 严重逾期与客户按逾期金额排序",()=>{
  const a=P.agingAnalysis([
    {invoice:'A1',customer:'甲',due:'2026-10-01',amount:900,paid:0},
    {invoice:'A2',customer:'甲',due:'2026-12-20',amount:300,paid:0},
    {invoice:'B1',customer:'乙',due:'2026-12-28',amount:200,paid:0},
    {invoice:'B2',customer:'乙',due:'2027-02-01',amount:400,paid:0}
  ],'2026-12-30',7);
  assert.equal(a.severeOverdue,900);
  assert.equal(a.severeCount,1);
  assert.equal(a.outstanding,1800);
  assert.equal(a.overdue,1400);
  assert.equal(a.overdueRate,77.78);
  assert.equal(a.tone,'loss');
  assert.equal(a.customers[0].customer,'甲');
  assert.equal(a.customers[0].overdue,1200);
  assert.equal(a.customers[0].maxDays,90);
  assert.deepEqual(a.customers[0].overdueInvoices.map(x=>x.invoice),['A1','A2']);
  assert.equal(a.customers[1].customer,'乙');
  assert.equal(a.customers[1].overdue,200);
  assert.equal(a.customers[1].maxDays,2);
  assert.deepEqual(a.customers[1].overdueInvoices.map(x=>x.invoice),['B1']);
  assert.equal(a.radar.length,4);
  assert.equal(a.radar[3].label,'逾期61天以上');
  assert.equal(a.radar[3].amount,900);
});
test("v1.1.0 全部结清时逾期占比为0",()=>{
  const a=P.agingAnalysis([{invoice:'X',customer:'甲',due:'2026-01-01',amount:100,paid:100}],'2026-12-30',7);
  assert.equal(a.outstanding,0);
  assert.equal(a.overdue,0);
  assert.equal(a.overdueRate,0);
  assert.equal(a.severeOverdue,0);
  assert.equal(a.tone,'healthy');
  assert.equal(a.dueSoonAmount,0);
});
test("v1.1.0 催款话术只含该客户未收或逾期账单",()=>{
  const a=P.agingAnalysis([
    {invoice:'R1',customer:'甲',due:'2026-12-01',amount:1000,paid:200},
    {invoice:'R2',customer:'甲',due:'2027-02-01',amount:500,paid:0},
    {invoice:'R3',customer:'甲',due:'2026-11-01',amount:300,paid:300},
    {invoice:'R4',customer:'乙',due:'2026-12-01',amount:700,paid:0},
    {invoice:'R5',customer:'丙',due:'2026-11-01',amount:300,paid:300},
    {invoice:'R6',customer:'丁',due:'2027-02-01',amount:100,paid:0}
  ],'2026-12-30',7);
  const gentle=P.formatReminder(a,'甲',{lang:'zh',style:'gentle',currency:'CNY'});
  assert.match(gentle,/R1/);
  assert.match(gentle,/R2/);
  assert.equal(/R3/.test(gentle),false);
  assert.equal(/R4/.test(gentle),false);
  assert.match(gentle,/800\.00/);
  assert.match(gentle,/500\.00/);
  assert.match(gentle,/1,300\.00/);
  const firm=P.formatReminder(a,'甲',{lang:'zh',style:'firm',currency:'CNY'});
  assert.match(firm,/R1/);
  assert.equal(/R2/.test(firm),false);
  assert.match(firm,/800\.00/);
  const en=P.formatReminder(a,'甲',{lang:'en',style:'gentle',currency:'CNY'});
  assert.match(en,/R1/);
  assert.match(en,/Total outstanding/);
  const ko=P.formatReminder(a,'甲',{lang:'ko',style:'gentle',currency:'CNY'});
  assert.match(ko,/R1/);
  assert.match(ko,/미수 합계/);
  for(const text of [gentle,firm,en,ko])assert.equal(/(账号|账户|account number|계좌번호)/i.test(text),false);
  assert.throws(()=>P.formatReminder(a,'丁',{style:'firm'}),/该客户没有逾期账单/);
  assert.throws(()=>P.formatReminder(a,'丙',{style:'gentle'}),/该客户没有未收账单/);
  assert.throws(()=>P.formatReminder(a,'',{}),/请填写客户名称/);
});
test("v1.1.0 三套跨市场预设可计算且克隆不污染来源",()=>{
  assert.equal(P.presets.receivables.length,3);
  for(const p of P.presets.receivables){
    const a=P.agingAnalysis(p.rows,p.params.asof,7);
    assert.ok(a.details.length>=5);
    assert.ok(a.outstanding>0);
    assert.equal(a.asOf,p.params.asof);
  }
  const before=JSON.stringify(P.presets.receivables[0]);
  const clone=P.clonePreset(P.presets.receivables[0]);
  clone.rows[0].amount=1;
  clone.params.currency='XXX';
  assert.equal(JSON.stringify(P.presets.receivables[0]),before);
});
test("v1.1.0 账龄摘要无 undefined/NaN",()=>{
  const a=P.agingAnalysis(P.presets.receivables[0].rows,P.presets.receivables[0].params.asof,7);
  for(const lang of ['zh','en']){
    const text=P.formatAgingSummary(a,{currency:'USD',lang});
    assert.equal(/undefined|NaN/.test(text),false);
    assert.match(text,/2026-12-30/);
  }
});
