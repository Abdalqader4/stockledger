import {check,number,label,day} from './validation.mjs'

export function operations({get,run,all,move,product}) {
  function contact(id,kind){
    const person=get('SELECT * FROM contacts WHERE id=? AND kind=?',number(id,1),kind)
    check(person,'Select a valid '+kind)
    return person
  }
  function execute(action,b,now){
    const time=now.toISOString()
    if(action==='stocktake'){
      check(Array.isArray(b.items)&&b.items.length>0&&b.items.length<=100,'Count 1–100 products at a time')
      const seen=new Set()
      const reason='Stocktake · '+label(b.reason,60)
      for(const l of b.items){
        check(l&&!seen.has(l.id),'Invalid or repeated count')
        const p=product(l.id)
        check(p.stock===l.expected&&p.version===l.version,'Stock or product changed. Refresh and count again.')
        seen.add(l.id)
        move(l.id,number(l.actual)-p.stock,reason,time)
      }
      return {count:seen.size}
    }
    if(action==='contact'){
      check(['supplier','customer'].includes(b.kind))
      const phone=b.phone?label(b.phone,30):'', email=b.email?label(b.email,120):''
      check(!phone || /^[+()0-9. -]{5,30}$/.test(phone),'Check phone number')
      check(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Check email address')
      const values=[label(b.name),phone,email]
      if(b.id!==undefined){
        const person=contact(b.id,b.kind)
        check(b.version===person.version,'Contact changed. Refresh first.')
        run('UPDATE contacts SET name=?,phone=?,email=?,version=version+1 WHERE id=?',...values,b.id)
        return {id:b.id}
      }
      return {id:run('INSERT INTO contacts(name,phone,email,kind) VALUES(?,?,?,?)',...values,b.kind).lastInsertRowid}
    }
    if(action==='purchase'){
      contact(b.supplier,'supplier')
      const ref=label(b.reference,40)
      check(!get('SELECT id FROM purchases WHERE supplier=? AND reference=?',b.supplier,ref),'Supplier reference already used')
      check(Array.isArray(b.items)&&b.items.length&&b.items.length<=100,'Choose 1–100 order lines')
      const id=run("INSERT INTO purchases(supplier,reference,time,status) VALUES(?,?,?,'Open')",b.supplier,ref,time).lastInsertRowid
      const seen=new Set()
      for(const l of b.items){
        check(l&&!seen.has(l.id),'Repeated or invalid product')
        seen.add(l.id)
        product(l.id)
        run('INSERT INTO purchase_lines(purchase,product,cost,qty) VALUES(?,?,?,?)',id,l.id,number(l.cost,0,99999999),number(l.qty,1,10000))
      }
      return {id}
    }
    if(action==='cancel'||action==='receive'){
      const order=get('SELECT * FROM purchases WHERE id=?',number(b.id,1))
      check(order && ['Open','Partial'].includes(order.status),'Order is closed or missing')
      if(action==='cancel'){
        run("UPDATE purchases SET status='Cancelled' WHERE id=?",b.id)
        return {}
      }
      const line=get('SELECT * FROM purchase_lines WHERE purchase=? AND product=?',b.id,number(b.product,1))
      check(line&&line.received===b.previous,'Delivery changed. Refresh first.')
      const qty=number(b.qty,1,10000)
      check(qty<=line.qty-line.received,'Delivery exceeds outstanding quantity')
      move(b.product,qty,'Received PO #'+b.id,time)
      run('UPDATE products SET cost=?,version=version+1 WHERE id=?',line.cost,b.product)
      run('UPDATE purchase_lines SET received=received+? WHERE purchase=? AND product=?',qty,b.id,b.product)
      run('INSERT INTO deliveries(purchase,product,qty,time,day) VALUES(?,?,?,?,?)',b.id,b.product,qty,time,day(now))
      const pending=get('SELECT 1 FROM purchase_lines WHERE purchase=? AND received<qty',b.id)
      run('UPDATE purchases SET status=? WHERE id=?',pending?'Partial':'Received',b.id)
      return {}
    }
    if(action==='refund'){
      const key=label(b.key,64),reason=label(b.reason)
      check(!get('SELECT 1 FROM refunds WHERE token=?',key),'Return already recorded')
      const line=get('SELECT l.* FROM lines l JOIN sales s ON s.id=l.sale WHERE s.voided IS NULL AND l.sale=? AND l.product=?',number(b.id,1),number(b.product,1))
      check(line,'Receipt unavailable')
      const returned=get('SELECT COALESCE(SUM(qty),0) AS qty FROM refunds WHERE sale=? AND product=?',b.id,b.product).qty
      const qty=number(b.qty,1,10000)
      check(qty+returned<=line.qty,'Return exceeds quantity sold')
      move(b.product,qty,'Return · '+reason,time,b.id)
      const id=run('INSERT INTO refunds(sale,product,qty,time,day,reason,token) VALUES(?,?,?,?,?,?,?)',b.id,b.product,qty,time,day(now),reason,key).lastInsertRowid
      return {id,amount:qty*line.price}
    }
    check(false,'Unknown operation')
  }
  function read(){
    const purchases=all('SELECT * FROM purchases ORDER BY id DESC')
    const byId=new Map(purchases.map(p=>[p.id,Object.assign(p,{items:[],total:0,received:0})]))
    for(const l of all('SELECT * FROM purchase_lines')){
      const p=byId.get(l.purchase)
      p.items.push(l)
      p.total+=l.cost*l.qty
      p.received+=l.cost*l.received
    }
    return {purchases,contacts:all('SELECT * FROM contacts ORDER BY name COLLATE NOCASE'),
      deliveries:all('SELECT d.*,l.cost FROM deliveries d JOIN purchase_lines l USING(purchase,product) ORDER BY d.id DESC'),
      audit:all('SELECT * FROM audit ORDER BY id DESC LIMIT 200')}
  }
  return {contact,execute,read}
}

// Refunds are negative events on the return date, preserving the original receipt.
export function financialEvents(sales,refunds){
  const map=new Map(sales.map(s=>[s.id,s]))
  const events=sales.filter(s=>!s.voided).map(s=>({...s,type:'Sale'}))
  for(const r of refunds){
    const s=map.get(r.sale)
    const l=s.items.find(x=>x.product===r.product)
    l.returned=(l.returned||0)+r.qty
    s.refunded=(s.refunded||0)+l.price*r.qty
    events.push({id:s.id,day:r.day,time:r.time,type:'Return',payment:s.payment,customer:s.customer,
      total:-l.price*r.qty,profit:-(l.price-l.cost)*r.qty,items:[{...l,qty:-r.qty}]})
  }
  return events
}
