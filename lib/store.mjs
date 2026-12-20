import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {check,number,label,day} from './validation.mjs'
import {operations,financialEvents} from './operations.mjs'
import {recovery} from './recovery.mjs'
import {accounts} from './accounts.mjs'
import {parseCatalog} from './csv.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
export function openStore(dir = resolve(root,'data')) {
  mkdirSync(dir,{recursive:true})
  const existing=existsSync(resolve(dir,'ledger.sqlite'))
  const db = new DatabaseSync(resolve(dir,'ledger.sqlite'))
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL;')
  db.exec('PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF')
  const version=db.prepare('PRAGMA user_version').get().user_version
  check(version===0||version===2,'Unknown database version')
  if(existing&&version===0){
    const path=resolve(dir,'before-upgrade-'+randomUUID()+'.sqlite')
    db.prepare('VACUUM INTO ?').run(path)
  }
  try{
    db.exec('BEGIN IMMEDIATE')
    db.exec(readFileSync(resolve(root,'schema.sql'),'utf8'))
    db.exec(readFileSync(resolve(root,'operations.sql'),'utf8'))
    db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');db.close();throw e}
  const run = (q,...a) => db.prepare(q).run(...a)
  const all = (q,...a) => db.prepare(q).all(...a)
  const get = (q,...a) => db.prepare(q).get(...a)
  const product = id => {
    const p = get('SELECT * FROM products WHERE id=?',number(id,1,Number.MAX_SAFE_INTEGER))
    check(p,'Product not found')
    return p
  }
  function move(id,delta,reason,time,sale=null) {
    const balance = product(id).stock + delta
    check(balance >= 0 && balance <= 1000000,'Stock would fall outside 0–1,000,000. Refresh and check quantities.')
    run('UPDATE products SET stock=? WHERE id=?',balance,id)
    run('INSERT INTO movements(product,delta,balance,reason,time,sale) VALUES(?,?,?,?,?,?)',id,delta,balance,reason,time,sale)
  }
  const sql={db,get,all,run,product,move}
  const ops=operations(sql), users=accounts(sql)
  function mutate(action,b,operator) {
    check(b && typeof b === 'object')
    const now = new Date(), time = now.toISOString()
    if(action==='password')return users.change(b,operator)
    if(action==='staff')return users.create(b)
    if(action==='toggle')return users.toggle(b)
    if(action==='import'||action==='preview'){
      const rows=parseCatalog(b.csv)
      rows.forEach((row,i)=>{
        try{mutate('product',row,operator)}
        catch(err){if(err.status)err.message='Row '+(i+2)+': '+err.message;throw err}
      })
      return {count:rows.length,rows:rows.slice(0,5)}
    }
    if (action === 'product') {
      const sku = label(b.sku,24).toUpperCase()
      check(/^[A-Z0-9][A-Z0-9._-]*$/.test(sku),'Use letters, digits, dots, hyphens or underscores for SKU. Start with a letter or digit.')
      check(!get('SELECT id FROM products WHERE sku=? AND id<>?',sku,b.id===undefined?0:number(b.id,1)),'SKU already exists')
      const fields = [sku,label(b.name),label(b.category,40),number(b.cost,0,99999999),number(b.price,1,99999999),number(b.minimum)]
      if (b.id !== undefined) {
        const p = product(b.id)
        check(p.version===b.version,'Product changed. Refresh before editing.')
        run('UPDATE products SET sku=?,name=?,category=?,cost=?,price=?,minimum=?,version=version+1 WHERE id=?',...fields,p.id)
      } else {
        const id = run('INSERT INTO products(sku,name,category,cost,price,minimum) VALUES(?,?,?,?,?,?)',...fields).lastInsertRowid
        move(id,number(b.stock),'Opening count',time)
      }
    } else if (action === 'adjust') {
      check(number(b.delta,-1000000)!==0,'Enter a nonzero adjustment')
      move(b.id,b.delta,label(b.reason),time)
    } else if (action === 'sale') {
      check(Array.isArray(b.items) && b.items.length && b.items.length<=100,'Add 1–100 products')
      const key = label(b.key,64)
      check(!get('SELECT id FROM sales WHERE token=?',key),'Sale already recorded. Check sales history.')
      const id = run('INSERT INTO sales(time,day,token) VALUES(?,?,?)',time,day(now),key).lastInsertRowid
      if(b.customer!=null)ops.contact(b.customer,'customer')
      const payment=b.payment??'Cash'
      check(['Cash','Card','Transfer'].includes(payment),'Invalid payment method')
      run('INSERT INTO details VALUES(?,?,?,?)',id,b.customer??null,payment,operator)
      const seen = new Set()
      for (const item of b.items) {
        check(item && !seen.has(item.id),'Duplicate or invalid line')
        seen.add(item.id)
        const p = product(item.id), qty = number(item.qty,1,10000)
        check(p.version===item.version,'Catalog changed. Refresh and rebuild the cart.')
        move(p.id,-qty,'Sale',time,id)
        run('INSERT INTO lines VALUES(?,?,?,?,?,?,?)',id,p.id,p.sku,p.name,p.cost,p.price,qty)
      }
      return {id}
    } else if (action === 'void') {
      check(!get('SELECT 1 FROM refunds WHERE sale=?',number(b.id,1)),'Cannot void a sale with returns')
      const reason = label(b.reason)
      check(run('UPDATE sales SET voided=?,reason=? WHERE id=? AND voided IS NULL',time,reason,number(b.id,1,Number.MAX_SAFE_INTEGER)).changes,'Sale missing or already voided')
      for (const line of all('SELECT * FROM lines WHERE sale=?',b.id))
        move(line.product,line.qty,'Void · '+reason,time,b.id)
    } else return ops.execute(action,b,now)
    return {}
  }
  function write(action,b,operator='local') {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = mutate(action,b,operator)
      if(action==='preview'){db.exec('ROLLBACK');return result}
      const target=String(result.id??b.id??result.username??b.username??b.sku??result.count??'')
      run('INSERT INTO audit(time,operator,action,target) VALUES(?,?,?,?)',new Date().toISOString(),operator,action,target)
      db.exec('COMMIT')
      return result
    } catch(e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function state() {
    const sales = all('SELECT s.id,s.time,s.day,s.voided,s.reason,d.customer,d.payment,d.operator FROM sales s LEFT JOIN details d ON s.id=d.sale ORDER BY s.id DESC')
    const index = new Map(sales.map(s=>[s.id,Object.assign(s,{items:[],total:0,profit:0})]))
    for (const l of all('SELECT * FROM lines')) {
      const s = index.get(l.sale)
      s.items.push(l)
      s.total += l.qty*l.price
      s.profit += l.qty*(l.price-l.cost)
    }
    const refunds=all('SELECT id,sale,product,qty,time,day,reason FROM refunds ORDER BY id DESC')
    const events=financialEvents(sales,refunds)
    return {...ops.read(),events,refunds,today:day(),products:all('SELECT * FROM products ORDER BY name COLLATE NOCASE'),sales,
      moves:all('SELECT m.*,p.name,p.sku FROM movements m JOIN products p ON p.id=m.product ORDER BY m.id DESC')}
  }
  function exportCsv({kind,query='',low=false,start,end}={}) {
    const {products,events,moves,purchases,contacts}=state()
    let rows
    if(kind==='movements'){
      rows=[['Time UTC','SKU','Product','Change','Balance','Reason','Receipt'],...moves.map(m=>[m.time,m.sku,m.name,m.delta,m.balance,m.reason,m.sale??''])]
    }else if(kind==='purchases'){
      rows=[['PO','Supplier','Reference','Status','Order USD','Received USD'],...purchases.map(p=>[p.id,contacts.find(c=>c.id===p.supplier).name,p.reference,p.status,p.total/100,p.received/100])]
    }else if(kind==='inventory'){
      check(typeof query==='string' && typeof low==='boolean')
      const matches=products.filter(p=>[p.name,p.sku,p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase())&&(!low||p.stock<=p.minimum))
      rows=[['SKU','Product','Category','Stock','Minimum','Cost USD','Price USD'],
        ...matches.map(x=>[x.sku,x.name,x.category,x.stock,x.minimum,x.cost/100,x.price/100])]
    }else{
      check(kind==='sales' && [start,end].every(v=>typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v)) && start<=end)
      const paid=events.filter(s=>!s.voided&&s.day>=start&&s.day<=end)
      rows=[['Receipt','Date','Event','Payment','SKU','Product','Qty','Unit cost USD','Unit price USD','Revenue USD','Gross profit USD'],
        ...paid.flatMap(s=>s.items.map(x=>[s.id,s.day,s.type,s.payment??"Legacy",x.sku,x.name,x.qty,x.cost/100,x.price/100,x.qty*x.price/100,x.qty*(x.price-x.cost)/100]))]
    }
    const cell=v=>{
      const prefix=typeof v==='string' && /^\s*[=+@-]/.test(v)?"'":''
      return '"'+prefix+String(v).replaceAll('"','""')+'"'
    }
    const csv=rows.map(row=>row.map(cell).join(',')).join('\r\n')
    const name=kind+'-'+Date.now()+'-'+randomUUID().slice(0,6)+'.csv'
    mkdirSync(resolve(dir,'exports'),{recursive:true})
    writeFileSync(resolve(dir,'exports',name),'\ufeff'+csv,{flag:'wx'})
    return {name}
  }
  return {write,state,exportCsv,accounts:users,...recovery(sql,dir),close:()=>db.close()}
}
