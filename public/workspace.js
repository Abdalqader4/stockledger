
'use strict'
let counted=[], countRequest, actor,sessionKey='',pendingCsv='',returnKey,orderRows=0
const manager=()=>actor?.role==='manager'
const contactName=id=>esc(db.contacts.find(c=>c.id===id)?.name??'Walk-in')
const allowed=i=>manager()||[2,3,6].includes(i)
const credentials=()=>field('username','Username','','autocomplete="username" minlength="3" maxlength="32"')+
  field('password','Password · 10–128 characters','','type="password" minlength="10" maxlength="128" autocomplete="off"')
async function signIn(){
  actor=null
  db=null
  sessionKey=''
  cart=[]
  pendingCsv=''
  counted=[]
  countRequest=null
  token=crypto.randomUUID()
  start=end=undefined
  if(modal.open)modal.close()
  $('article').innerHTML=''
  $('nav').innerHTML=''
  $('.local').textContent='● Local workspace'
  main.innerHTML=''
  const {setup}=await api('session')
  const title=setup?'Create manager account':'Sign in'
  main.innerHTML=`<div class="welcome"><div><small>STOCKLEDGER &nbsp; / &nbsp; LOCAL EDITION</small><h1>Your shop, in one place.</h1><p>Receive deliveries, manage the sales counter and follow every change in stock.</p></div><section><h2>${title}</h2><p>${setup?'Save these credentials securely. There is no email recovery.':'Enter your local staff credentials.'}</p><form data-action="${setup?'setup':'login'}">${credentials()}<button class="primary">${title}</button></form></section></div>`
}
function options(type){
  return db.contacts.filter(c=>c.kind===type).map(c=>`<option value="${c.id}">${esc(c.name)} · #${c.id}</option>`).join('')
}
function paymentFields(){
  return `<label>Customer<select name="customer"><option value="">Walk-in</option>${options('customer')}</select></label>
    <label>Payment method<select name="payment"><option>Cash</option><option>Card</option><option>Transfer</option></select></label>`
}
function directory(){
  $('#view').innerHTML=`<section><div class="bar"><input id="person" type="search" placeholder="Find name, phone or email" aria-label="Find contact">${manager()?btn('supplier','＋ Supplier'):''}</div><div id="contacts"></div></section>`
  filterContacts()
}
function filterContacts(){
  const q=$('#person').value.trim().toLowerCase()
  const people=db.contacts.filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(q))
  $('#contacts').innerHTML=table('Contact|Type|Phone|Email|Activity|',people.map(c=>{
    const supplier=c.kind==='supplier'
    const amount=supplier?sum(db.purchases.filter(p=>p.supplier===c.id),p=>p.received):
      sum(db.sales.filter(s=>s.customer===c.id&&!s.voided),s=>s.total-(s.refunded||0))
    return [esc(c.name),badge(c.kind,supplier),esc(c.phone),esc(c.email),money(amount)+(supplier?' received':' spent'),btn('profile:'+c.id,'History')+(manager()?btn('person:'+c.id,'Edit'):'')]
  }),'No matches. Create a customer or supplier to track their activity.')
}
function editPerson(kind,c={}){
  show((c.id?'Edit ':'New ')+kind,`<input type="hidden" name="kind" value="${kind}">`+field('name','Name',c.name)+
    `<label>Phone (optional)<input name="phone" maxlength="30" type="tel" value="${esc(c.phone||'')}"></label>
     <label>Email (optional)<input name="email" maxlength="120" type="email" value="${esc(c.email||'')}"></label>`,'contact:'+(c.id||0),'Save contact')
}
const openOrder=p=>['Open','Partial'].includes(p.status)
function orderTable(orders){
  return table('Order|Supplier|Reference|Status|Ordered|Received|',orders.map(p=>['#'+p.id,contactName(p.supplier),esc(p.reference),badge(p.status,openOrder(p)),money(p.total),money(p.received),btn('order:'+p.id,'Details')]),'Create a supplier in Contacts, then place your first order.')
}
function purchasing(){
  const open=db.purchases.filter(openOrder)
  const inbound=new Map()
  for(const p of open)for(const l of p.items)inbound.set(l.product,(inbound.get(l.product)||0)+l.qty-l.received)
  $('#view').innerHTML=stats([['Open orders',open.length],['Awaiting delivery',money(sum(open,p=>p.total-p.received))],['Units inbound',sum([...inbound.values()],v=>v)],['Suppliers',db.contacts.filter(c=>c.kind==='supplier').length]])+
    panel('Purchase orders',`<div class="bar"><label><input id="pending" type="checkbox"> Outstanding only</label>${btn('pocsv','Export orders')}</div><div id="orders">${orderTable(db.purchases)}</div>`)+
    panel('Replenishment',table('Product|On hand|Minimum|Inbound|To reach minimum + 1',db.products.filter(low).map(p=>{
      const due=inbound.get(p.id)||0
      return [item(p),p.stock,p.minimum,due,Math.max(0,p.minimum+1-p.stock-due)]
    }),'All products above minimum.'))+
    panel('Delivery history',table('Date|Order|Product|Units|Value',db.deliveries.map(d=>[stamp(d.time),'#'+d.purchase,item(find(d.product)),d.qty,money(d.cost*d.qty)])))
}
function orderLine(){
  const i=orderRows++
  return `<fieldset><legend>Line ${i+1}</legend><label>Product<select required name="product${i}"><option value="">Select SKU</option>${db.products.map(p=>`<option value="${p.id}">${esc(p.sku)} · ${esc(p.name)}</option>`).join('')}</select></label>
  <div class="pair">${field('qty'+i,'Units',1,'type="number" min="1" max="10000"')}${field('cost'+i,'Unit cost ($)','','type="number" step="0.01" min="0" max="999999.99"')}</div></fieldset>`
}
function purchase(){
  if(!options('supplier'))return show('Supplier needed','<p>Add a supplier before placing an order.</p>'+btn('supplier','Add supplier'))
  if(!db.products.length)return show('Product needed',btn('new','Add product'))
  orderRows=0
  show('New purchase order',`<label>Supplier<select required name="supplier">${options('supplier')}</select></label>`+
    field('reference','Supplier reference','','maxlength="40"')+`<div id="lines">${orderLine()}</div>`+btn('more','＋ Add line')+btn('less','Remove last line','plain')+'<p id="estimate">Order total · $0.00</p>','purchase','Place order')
}
function estimate(){
  let total=0
  for(let i=0;i<orderRows;i++)total+=Number($('[name=qty'+i+']').value)*Math.round(Number($('[name=cost'+i+']').value)*100)
  $('#estimate').textContent='Order total · '+money(total)
}
function orderDetail(id){
  const p=db.purchases.find(x=>x.id===id)
  show('Purchase order #'+id,`<p>${contactName(p.supplier)} · ${esc(p.reference)} · ${p.status}</p><small>${stamp(p.time)}</small>`+
    table('Product|Cost|Received|',p.items.map(l=>[item(find(l.product)),money(l.cost),l.received+' / '+l.qty,openOrder(p)&&l.received<l.qty?btn('receive:'+id+':'+l.product,'Receive'):'']))+
    `<p>Received ${money(p.received)} of ${money(p.total)}</p>`+(openOrder(p)?btn('cancel:'+id,'Cancel outstanding units','danger'):''))
}
function stockHistory(){
  const q=$('#movement').value.toLowerCase()
  $('#movements').innerHTML=table('Date|Product|Change|Balance|Reason',db.moves.filter(m=>[m.name,m.sku,m.reason,m.sale].join(' ').toLowerCase().includes(q)).map(m=>[stamp(m.time),item(m),(m.delta>0?'+':'')+m.delta,m.balance,esc(m.reason)+(m.sale?' #'+m.sale:'')]))
}
function performance(events){
  const payments=[...new Set(events.map(s=>s.payment||'Legacy'))]
  const deliveries=db.deliveries.filter(d=>d.day>=start&&d.day<=end)
  const revenue=sum(events,s=>s.total),profit=sum(events,s=>s.profit)
  return stats([['Returned value',money(-sum(events.filter(s=>s.type==='Return'),s=>s.total)||0)],['Gross margin',revenue>0?(100*profit/revenue).toFixed(1)+'%':'—'],['Units received',sum(deliveries,d=>d.qty)],['Delivery cost',money(sum(deliveries,d=>d.qty*d.cost))]])+
    panel('Payment breakdown',table('Method|Sales|Returns|Net amount',payments.map(k=>{
      const group=events.filter(s=>(s.payment||'Legacy')===k)
      return [esc(k),group.filter(s=>s.type==='Sale').length,group.filter(s=>s.type==='Return').length,money(sum(group,s=>s.total))]
    })))
}
function settings(){
  $('#view').innerHTML=`<div class="grid">${panel('Catalog import','<p>Append new products from CSV. Check all rows before committing. Existing SKUs are protected.</p>'+btn('upload','Import catalog'))}
  ${panel('Staff access',table('Username|Role|',db.staff.map((s,i)=>[esc(s.username),s.role,s.role==='clerk'?btn('toggle:'+i,s.enabled?'Disable':'Enable'):'Owner']))+btn('staff','＋ Sales clerk'))}</div>`+
  panel('Local backups','<p>Stored in data/backups. Restore replaces business records, keeps current staff and creates a safety copy first.</p>'+table('Created|File|',db.backups.map((b,i)=>[stamp(b.time),esc(b.name),btn('restore:'+i,'Restore')])))+
  panel('Recent activity · latest 200 changes',table('Time|Staff|Action|Record',db.audit.map(a=>[stamp(a.time),esc(a.operator),esc(a.action),esc(a.target)])))
}

async function workspaceAction(a,id,product){
  const c=db.contacts.find(x=>x.id===id)
  switch(a){
    case 'password':show('Change password',field('current','Current password','','type="password" autocomplete="current-password" maxlength="128"')+field('next','New password · 10–128 characters','','type="password" minlength="10" maxlength="128" autocomplete="new-password"')+'<p>This signs you out on all tabs.</p>','password','Change password');break
    case 'count':{
      counted=matches()
      if(!counted.length||counted.length>100)return toast('Filter inventory to 1–100 products first')
      show('Physical stocktake','<p>Enter actual units on the shelf. Leave uncounted products blank.</p>'+field('reason','Count reference','','maxlength="60"')+
        table('Product|Expected|Counted',counted.map(p=>[item(p),p.stock,'<input aria-label="Actual units for '+esc(p.sku)+'" type="number" min="0" max="1000000" name="actual'+p.id+'">'])),'reviewCount','Review variance')
      break
    }
    case 'logout':await api('logout',{});await signIn();break
    case 'customer':case 'supplier':editPerson(a);break
    case 'person':editPerson(c.kind,c);break
    case 'profile':show(contactName(id),c.kind==='supplier'?orderTable(db.purchases.filter(p=>p.supplier===id)):salesTable(db.sales.filter(s=>s.customer===id)));break
    case 'purchase':purchase();break
    case 'more':if(orderRows<100)$('#lines').insertAdjacentHTML('beforeend',orderLine());break
    case 'less':if(orderRows>1){$('#lines').lastElementChild.remove();orderRows--;estimate()}break
    case 'order':orderDetail(id);break
    case 'receive':{
      const l=db.purchases.find(p=>p.id===id).items.find(l=>l.product===product)
      const left=l.qty-l.received
      show('Receive PO #'+id,item(find(product))+`<p>Updates current unit cost to ${money(l.cost)}. ${left} outstanding.</p>
        <input type="hidden" name="product" value="${product}"><input type="hidden" name="previous" value="${l.received}">`+
        field('qty','Received units',left,`type="number" min="1" max="${left}"`),'receive:'+id,'Receive stock')
      break
    }
    case 'cancel':show('Close PO #'+id,'<p>Previously received units stay in stock. No further deliveries will be allowed.</p>','cancel:'+id,'Cancel remaining units');break
    case 'refund':{
      const l=db.sales.find(s=>s.id===id).items.find(l=>l.product===product)
      returnKey=crypto.randomUUID()
      show('Return · receipt #'+id,item(l)+`<p>Restock sellable units at ${money(l.price)} refund per unit. Issue the refund separately.</p><input type="hidden" name="product" value="${product}">`+
        field('qty','Returned units',1,`type="number" min="1" max="${l.qty-(l.returned||0)}"`)+field('reason','Reason'),'refund:'+id,'Record return')
      break
    }
    case 'staff':show('Create sales clerk',credentials(),'staff','Create account');break
    case 'toggle':show('Update access',`<p>Change access for ${esc(db.staff[id].username)}? All clerks will be signed out on their next request.</p><input type="hidden" name="username" value="${esc(db.staff[id].username)}">`,'toggle','Confirm');break
    case 'restore':show('Restore business data',`<p>Replace business records with the backup from ${stamp(db.backups[id].time)}? This signs everyone out. A safety copy is created first.</p><input type="hidden" name="name" value="${db.backups[id].name}">`+field('confirm','Type RESTORE'),'restore','Restore backup');break
    case 'upload':show('Import new products','<p>UTF-8 CSV, up to 500 products. Use this header and dollar amounts with at most two decimals.</p><code>SKU,Product,Category,Stock,Minimum,Cost USD,Price USD</code><label>Catalog CSV<input type="file" name="file" accept=".csv" required></label>','preview','Validate and preview');break
    case 'pocsv':await exportCsv({kind:'purchases'});break
    case 'movecsv':await exportCsv({kind:'movements'});break
  }
}
function prepare(a,b,id){
  if(a==='contact'&&id)b.version=db.contacts.find(c=>c.id===id).version
  if(a==='sale')return {customer:b.customer?Number(b.customer):null,payment:b.payment,key:token,items:cart.map(({id,qty,version})=>({id,qty,version}))}
  if(a==='purchase')return {supplier:Number(b.supplier),reference:b.reference,items:Array.from({length:orderRows},(_,i)=>({id:Number(b['product'+i]),qty:Number(b['qty'+i]),cost:Math.round(Number(b['cost'+i])*100)}))}
  if(a==='receive'||a==='refund'){
    b.product=Number(b.product)
    b.qty=Number(b.qty)
    if(a==='receive')b.previous=Number(b.previous)
    else b.key=returnKey
  }
  if(a==='import')return {csv:pendingCsv}
  return b
}
function workspaceInput(t){
  if(t.id==='person')filterContacts()
  if(t.id==='movement')stockHistory()
  if(t.id==='pending')$('#orders').innerHTML=orderTable(db.purchases.filter(p=>!t.checked||openOrder(p)))
  if(t.form?.dataset.action==='purchase'){
    if(t.name.startsWith('product')&&t.value)$('[name=cost'+t.name.slice(7)+']').value=(find(Number(t.value)).cost/100).toFixed(2)
    estimate()
  }
}
