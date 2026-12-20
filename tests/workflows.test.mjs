import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync,mkdirSync,mkdtempSync,readdirSync} from 'node:fs'
import {gateway} from '../lib/accounts.mjs'
import {openStore,day} from '../server.mjs'

const root=fileURLToPath(new URL('../work/',import.meta.url))
mkdirSync(root,{recursive:true})
const directory=()=>mkdtempSync(resolve(root,'flow-'))
const product={name:'Lamp',category:'Lighting',sku:'L-01',stock:4,cost:820,price:1400,minimum:1}
function create(t){
  const dir=directory()
  const store=openStore(dir)
  t.after(()=>store.close())
  store.write('product',product)
  store.write('contact',{name:'Wholesale',kind:'supplier'})
  store.write('contact',{name:'Retail',kind:'customer'})
  return {...store,dir}
}
const po={supplier:1,reference:'INV-01',items:[{id:1,cost:910,qty:6}]}
const delivery={id:1,product:1,qty:2,previous:0}
const sale={key:'one',customer:2,payment:'Card',items:[{id:1,qty:3,version:1}]}
const refund={key:'return',id:1,product:1,qty:1,reason:'Unused'}
test('partial deliveries, stale retries, cost history, closing an order and exports',t=>{
  const s=create(t)
  s.write('sale',sale)
  s.write('purchase',po)
  assert.equal(s.state().products[0].stock,1)
  assert.throws(()=>s.write('purchase',po),/already/)
  assert.throws(()=>s.write('purchase',{...po,supplier:2}),/supplier/)
  s.write('receive',delivery)
  const a=s.state()
  assert.equal(a.products[0].stock,3)
  assert.equal(a.products[0].cost,910)
  assert.equal(a.sales[0].items[0].cost,820)
  assert.equal(a.purchases[0].status,'Partial')
  assert.equal(a.purchases[0].received,1820)
  assert.throws(()=>s.write('receive',delivery),/changed/)
  assert.throws(()=>s.write('receive',{...delivery,previous:2,qty:5}),/exceeds/)
  s.write('receive',{...delivery,previous:2,qty:4})
  assert.equal(s.state().purchases[0].status,'Received')
  assert.throws(()=>s.write('cancel',{id:1}))
  for(const kind of ['movements','purchases']){
    const csv=readFileSync(resolve(s.dir,'exports',s.exportCsv({kind}).name),'utf8')
    assert.match(csv,kind==='movements'?/Received PO #1/:/INV-01/)
  }
})
test('multi-product order allows cancelling the remainder without losing receipts',t=>{
  const s=create(t)
  s.write('product',{...product,sku:'B'})
  s.write('purchase',{...po,items:[...po.items,{id:2,cost:40,qty:3}]})
  s.write('receive',delivery)
  s.write('cancel',{id:1})
  assert.throws(()=>s.write('receive',{...delivery,product:2}))
  assert.equal(s.state().purchases[0].received,1820)
  assert.equal(s.state().products.find(p=>p.id===1).stock,6)
})
test('partial return posts negative revenue and cost, protects against duplicates and over-refunds',t=>{
  const s=create(t)
  assert.throws(()=>s.write('sale',{...sale,customer:1}))
  assert.throws(()=>s.write('sale',{...sale,payment:'Other'}))
  s.write('sale',sale,'clerk')
  assert.equal(s.write('refund',refund).amount,1400)
  assert.throws(()=>s.write('refund',refund),/already/)
  assert.throws(()=>s.write('refund',{...refund,key:'x',qty:3}),/exceeds/)
  assert.throws(()=>s.write('void',{id:1,reason:'x'}),/returns/)
  const a=s.state()
  assert.equal(a.products[0].stock,2)
  assert.equal(a.sales[0].operator,'clerk')
  assert.equal(a.sales[0].items[0].returned,1)
  assert.equal(a.events.reduce((v,r)=>v+r.total,0),2800)
  assert.equal(a.events.reduce((v,r)=>v+r.profit,0),1160)
  const csv=s.exportCsv({kind:'sales',start:day(),end:day()})
  assert.match(readFileSync(resolve(s.dir,'exports',csv.name),'utf8'),/"Return","Card".*"-14"/)
  s.write('refund',{...refund,key:'y',qty:2})
  assert.equal(s.state().products[0].stock,4)
})
test('CSV preview rolls back, quoted names parse, bad final rows reject the batch',t=>{
  const s=create(t)
  const csv='SKU,Product,Category,Stock,Minimum,Cost USD,Price USD\r\nX,"Box, ""small""",Boxes,2,1,4.20,6'
  const preview=s.write('preview',{csv})
  assert.equal(preview.rows[0].name,'Box, "small"')
  assert.equal(s.state().products.length,1)
  for(const row of ['L-01,B,C,0,1,0,1','Z,B,C,2,3,2.001,4','"broken']){
    assert.throws(()=>s.write('import',{csv:csv+'\n'+row}))
    assert.equal(s.state().products.length,1)
  }
  s.write('import',{csv})
  assert.equal(s.state().moves.length,2)
  assert.equal(s.state().products.find(p=>p.sku==='X').cost,420)
})
test('migration preserves version 1 product, movement, receipt and original database snapshot',t=>{
  const dir=directory()
  const db=new DatabaseSync(resolve(dir,'ledger.sqlite'))
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'))
  db.exec(`INSERT INTO products VALUES(1,'P','Pen','Office',10,20,2,1,1);
    INSERT INTO movements VALUES(1,1,2,2,'Opening','2025-03-01',NULL);
    INSERT INTO sales VALUES(1,'2025-03-02','2025-03-02','old',NULL,NULL);
    INSERT INTO lines VALUES(1,1,'P','Pen',10,20,1);
    INSERT INTO movements VALUES(2,1,-1,1,'Sale','2025-03-02',1);`)
  db.close()
  const s=openStore(dir)
  t.after(()=>s.close())
  assert.equal(s.state().sales[0].profit,10)
  assert.equal(s.state().products[0].stock,1)
  assert.equal(s.state().moves.length,2)
  assert.ok(readdirSync(dir).some(n=>n.startsWith('before-upgrade-')))
})
test('role enforcement, stale clerk session revocation and no password material in state',async t=>{
  const s=create(t), request=gateway(s)
  const admin={username:'owner',password:crypto.randomUUID()}
  const clerk={username:'cashier',password:crypto.randomUUID()}
  const {key}=await request('setup',admin)
  await assert.rejects(request('setup',admin))
  await assert.rejects(request('login',{...admin,password:crypto.randomUUID()}))
  await request('staff',clerk,key)
  const session=await request('login',clerk)
  const state=await request('state',{},session.key)
  assert.equal(state.products[0].cost,undefined)
  assert.equal(state.contacts.length,1)
  assert.equal(state.staff,undefined)
  assert.equal((await request('state',{},key)).staff[0].digest,undefined)
  for(const action of ['restore','backup','refund','export','adjust','product','staff','purchase','import'])
    await assert.rejects(request(action,{},session.key),{status:403})
  await request('sale',sale,session.key)
  assert.equal(s.state().sales[0].operator,'cashier')
  await request('toggle',{username:clerk.username},key)
  await assert.rejects(request('state',{},session.key),{status:401})
  await assert.rejects(request('login',clerk))
})
test('restore reconciles quantities, keeps staff, signs out and creates a reversible safety snapshot',async t=>{
  const s=create(t),request=gateway(s)
  const admin={username:'owner',password:crypto.randomUUID()}
  const {key}=await request('setup',admin)
  s.write('purchase',po)
  s.write('receive',delivery)
  s.write('sale',{...sale,items:[{id:1,version:2,qty:2}]})
  s.write('refund',refund)
  const {name}=s.snapshot()
  await request('staff',{username:'cashier',password:crypto.randomUUID()},key)
  s.write('adjust',{id:1,delta:2,reason:'Count'})
  assert.throws(()=>s.restore({name,confirm:'NO'},'owner'))
  assert.throws(()=>s.restore({name:'../bad',confirm:'RESTORE'},'owner'))
  const {safety}=await request('restore',{name,confirm:'RESTORE'},key)
  await assert.rejects(request('state',{},key),{status:401})
  assert.equal(s.state().products[0].stock,5)
  assert.equal(s.accounts.list().length,2)
  assert.equal(s.state().refunds.length,1)
  s.restore({name:safety,confirm:'RESTORE'},'owner')
  assert.equal(s.state().products[0].stock,7)
})
test('inconsistent backup fails without changing live stock',t=>{
  const s=create(t)
  const {name}=s.snapshot()
  const bad=new DatabaseSync(resolve(s.dir,'backups',name))
  bad.exec('UPDATE products SET stock=99')
  bad.close()
  assert.throws(()=>s.restore({name,confirm:'RESTORE'},'owner'),/reconciliation/)
  assert.equal(s.state().products[0].stock,4)
})
test('batch stocktake rejects stale balances and keeps the earlier rows unchanged',t=>{
  const s=create(t)
  s.write('product',{...product,sku:'OTHER'})
  const items=[{id:1,version:1,expected:4,actual:2},{id:2,version:1,expected:3,actual:0}]
  assert.throws(()=>s.write('stocktake',{items,reason:'Weekly'}),/changed/)
  assert.equal(s.state().moves.length,2)
  items[1].expected=4
  s.write('stocktake',{items,reason:'Weekly'})
  assert.equal(s.state().moves.length,4)
  assert.equal(s.state().products.reduce((sum,p)=>sum+p.stock,0),2)
})
test('changing a password invalidates prior sessions and old credentials',async t=>{
  const s=create(t),request=gateway(s)
  const user={username:'owner',password:crypto.randomUUID()}
  const {key}=await request('setup',user)
  const second=await request('login',user)
  const next=crypto.randomUUID()
  await request('password',{current:user.password,next},key)
  for(const token of [key,second.key])await assert.rejects(request('state',{},token),{status:401})
  await assert.rejects(request('login',user))
  assert.ok((await request('login',{...user,password:next})).key)
})
