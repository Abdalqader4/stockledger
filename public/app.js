
'use strict'
const $=s=>document.querySelector(s), main=$('main'), modal=$('dialog')
const pages=['Overview','Inventory','Checkout','Sales','Reports','Purchasing','Contacts','Settings']
let db, page=0, cart=[], token=crypto.randomUUID(), start, end, busy=false, timer
const esc=v=>String(v).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`)
const money=v=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100)
const stamp=v=>new Date(v).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0)
const btn=(a,t,k='')=>`<button type="button" class="${k}" data-act="${a}">${t}</button>`
const panel=(title,content)=>`<section><h2>${title}</h2>${content}</section>`
const stats=rows=>`<div class="stats">${rows.map(([l,v])=>`<section><small>${l}</small><b>${v}</b></section>`).join('')}</div>`
const table=(head,rows,empty='No records yet')=>rows.length?`<div class="scroll"><table><thead><tr>${head.split('|').map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="empty">${empty}</p>`
const item=p=>`<strong>${esc(p.name)}</strong><small>${esc(p.sku)}</small>`
const badge=(s,w)=>`<span class="badge ${w?'warn':''}">${s}</span>`
const low=p=>p.stock<=p.minimum
const find=id=>db.products.find(p=>p.id===id)
function toast(s){
  $('#toast').textContent=s
  clearTimeout(timer)
  timer=setTimeout(()=>$('#toast').textContent='',4400)
}
async function api(action='state',data){
  const r=await fetch('/api/'+action,{method:data?'POST':'GET',headers:{'X-Ledger':'1','X-Session':sessionKey,'Content-Type':'application/json'},body:JSON.stringify(data)})
  const json=await r.json()
  if(r.status===401)await signIn()
  if(!r.ok)throw Error(json.error)
  return json
}
async function refresh(){
  db=await api()
  start??=db.today.slice(0,8)+'01'
  end??=db.today
  render()
}
function render(){
  $('.local').innerHTML=esc(actor.username)+' · '+actor.role+' '+btn('password','Password','plain')+btn('logout','Sign out','plain')
  $('nav').innerHTML=pages.map((n,i)=>!allowed(i)?'':btn('page:'+i,n,i===page?'active':'')).join('')
  main.innerHTML=`<div class="bar"><div><small>SHOP MANAGEMENT &nbsp; / &nbsp; USD</small><h1>${pages[page]}</h1></div><div>${btn('refresh','Refresh','plain')} ${[btn('page:2','＋ New sale','primary'),btn('new','＋ Add product','primary'),'',btn('page:2','＋ New sale','primary'),btn('backup','Create backup','primary'),btn('purchase','＋ Purchase order','primary'),btn('customer','＋ Customer','primary'),btn('backup','Create backup','primary')][page]}</div></div><div id="view"></div>`
  ;[overview,inventory,checkout,salesHistory,reports,purchasing,directory,settings][page]()
}
function salesTable(a){
  return table('Receipt|Customer|Date|Status|Net|',a.map(s=>['#'+s.id,contactName(s.customer),stamp(s.time),badge(s.voided?'Voided':s.refunded?'Returned':'Paid',s.voided||s.refunded),money(s.voided?0:s.total-(s.refunded||0)),btn('receipt:'+s.id,'View')]),'Completed checkouts will appear here.')
}
function overview(){
  const a=db.events.filter(s=>s.day===db.today&&!s.voided), alerts=db.products.filter(low)
  const days=Array.from({length:7},(_,i)=>{
    const d=new Date(db.today+'T12:00:00Z')
    d.setUTCDate(d.getUTCDate()+i-6)
    return [d.toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'}),sum(db.events.filter(s=>!s.voided&&s.day===d.toISOString().slice(0,10)),s=>s.total)]
  })
  const peak=Math.max(1,...days.map(d=>Math.abs(d[1])))
  $('#view').innerHTML=(!db.products.length?`<section class="intro"><h2>Start with your first product</h2><p>Enter a selling price, unit cost and opening count to start tracking your shop.</p>${btn('new','＋ Add product','primary')}</section>`:'')+
    stats([['Revenue today',money(sum(a,s=>s.total))],['Gross profit today',money(sum(a,s=>s.profit))],['Sales today',a.filter(s=>s.type==='Sale').length],['Low stock',alerts.length]])+
    `<div class="grid">${panel('Revenue · last 7 days',`<div class="chart">${days.map(([d,v])=>`<div><small>${money(v)}</small><svg viewBox="0 0 40 100" preserveAspectRatio="none"><rect class="${v<0?'negative':'positive'}" x="4" width="32" y="${99-98*Math.abs(v)/peak}" height="${1+98*Math.abs(v)/peak}" rx="3"/></svg>${d}</div>`).join('')}</div>`)}
    ${panel('Reorder list',alerts.slice(0,5).map(p=>`<div class="row">${item(p)} ${btn('adjust:'+p.id,p.stock+' left')}</div>`).join('')||'<p class="empty">No products at or below minimum.</p>')}</div>`+
    panel('Purchasing',db.purchases.filter(openOrder).length+' orders awaiting delivery &nbsp; '+btn('page:5','View orders'))+
    panel('Recent sales',salesTable(db.sales.slice(0,5)))
}
const search=`<input id="query" type="search" aria-label="Search products" placeholder="Search name, SKU or category">`
function inventory(){
  $('#view').innerHTML=`<section><div class="bar">${search}<label><input type="checkbox" id="low"> Low stock only</label>${btn('count','Stocktake')} ${btn('stockcsv','Export CSV')}</div><div id="list"></div></section>`+
  panel('Stock movements','<div class="bar"><input id="movement" type="search" placeholder="Filter SKU, reason or receipt" aria-label="Filter movements">'+btn('movecsv','Export all movements')+'</div><div id="movements"></div>')
  stockHistory()
  list()
}
function matches(){
  return db.products.filter(p=>[p.name,p.sku,p.category].join(' ').toLowerCase().includes($('#query').value.trim().toLowerCase())&&(!$('#low')?.checked||low(p)))
}
function list(){
  $('#list').innerHTML=page===1?table('Product|Category|Cost|Price|Stock / min|Actions',matches().map(p=>[item(p),esc(p.category),money(p.cost),money(p.price),badge(p.stock+' / '+p.minimum,low(p)),btn('edit:'+p.id,'Edit')+' '+btn('adjust:'+p.id,'Adjust')]),'No matching products. Use Add product to create one.'):
  matches().map(p=>`<div class="row"><div>${item(p)}</div><small>${p.stock} left</small>${p.stock?btn('add:'+p.id,'＋ '+money(p.price)):'Sold out'}</div>`).join('')||'<p class="empty">No matching products. Add products in Inventory.</p>'
}
function checkout(){
  $('#view').innerHTML=`<div class="grid">${panel('Products',search+'<div id="list"></div>')}${panel('Current sale','<div id="cart"></div>')}</div>`
  list()
  basket()
}
function basket(){
  const stale=cart.some(l=>l.version!==find(l.id)?.version||l.qty>find(l.id).stock)
  $('#cart').innerHTML=cart.length?cart.map(l=>`<div class="row"><div>${item(l)}${money(l.price*l.qty)}</div><div>${btn('minus:'+l.id,'−')} ${l.qty} ${btn('add:'+l.id,'＋')}</div></div>`).join('')+
  `<h2 class="bar">Total <span>${money(sum(cart,l=>l.price*l.qty))}</span></h2>`+(stale?'<p>Stock or price changed. Clear and rebuild this sale.</p>':btn('pay','Review sale','primary'))+btn('clear','Clear cart','plain'):'<p class="empty">Select a product to add it here.</p>'
}
function salesHistory(){
  $('#view').innerHTML=panel('All receipts','<input id="receipt" type="search" placeholder="Receipt number or product" aria-label="Find receipt"><div id="results">'+salesTable(db.sales)+'</div>')
}
function reportData(){
  return db.events.filter(s=>!s.voided&&s.day>=start&&s.day<=end)
}
function reports(){
  $('#view').innerHTML=`<section class="bar"><label>From <input id="from" type="date" value="${start}"></label><label>Through <input id="to" type="date" value="${end}"></label>${btn('range','Apply dates')} ${btn('csv','Export sales CSV')}</section><div id="summary"></div>`
  summary()
}
function summary(){
  const a=reportData(), map=new Map()
  for(const l of a.flatMap(s=>s.items)){
    const r=map.get(l.product)||{...l,units:0,total:0,profit:0}
    r.units+=l.qty
    r.total+=l.price*l.qty
    r.profit+=(l.price-l.cost)*l.qty
    map.set(l.product,r)
  }
  $('#summary').innerHTML=`<p>Net sales and returns · ${start} through ${end} · Voids excluded</p>`+
  stats([['Revenue',money(sum(a,s=>s.total))],['Gross profit',money(sum(a,s=>s.profit))],['Sales',a.filter(s=>s.type==='Sale').length],['Current stock at cost',money(sum(db.products,p=>p.cost*p.stock))]])+
  performance(a)+
  panel('Product performance',table('Product|Units|Revenue|Gross profit',[...map.values()].sort((x,y)=>y.total-x.total).map(p=>[item(p),p.units,money(p.total),money(p.profit)]),'No paid sales in this period.'))+
  '<p>Gross profit uses unit cost at checkout. Operating expenses and taxes are excluded.</p>'
}
async function exportCsv(filters){
  const result=await api('export',filters)
  toast('Saved in data/exports/'+result.name)
}
function show(title,html,action,submit){
  $('article').innerHTML=`<div class="bar"><h2>${title}</h2>${btn('close','Close','plain')}</div>`+(action?`<form data-action="${action}">${html}<button class="primary">${submit}</button></form>`:html)
  $('[role=alert]').textContent=''
  if(!modal.open)modal.showModal()
}
function field(name,title,value='',attrs='maxlength="80"'){
  return `<label>${title}<input name="${name}" value="${esc(value)}" required ${attrs}></label>`
}
const count='type="number" min="0" max="1000000" step="1"'
function edit(p={}){
  const price='type="number" step="0.01" max="999999.99" min='
  show(p.id?'Edit product':'Add product',field('name','Product name',p.name)+
    field('sku','SKU',p.sku,'maxlength="24"')+field('category','Category',p.category,'maxlength="40"')+
    `<div class="pair">${field('cost','Unit cost ($)',p.id?(p.cost/100).toFixed(2):'',price+'0')}${field('price','Selling price ($)',p.id?(p.price/100).toFixed(2):'',price+'0.01')}</div>`+
    (p.id?'':field('stock','Opening count',0,count))+field('minimum','Low stock threshold',p.minimum??5,count),'product:'+(p.id||0),'Save product')
}
function receipt(id){
  const s=db.sales.find(x=>x.id===id)
  const rows=s.items.map(l=>[item(l),l.qty,money(l.price),money(l.price*l.qty),
    manager()&&!s.voided&&l.qty>(l.returned||0)?btn('refund:'+id+':'+l.product,'Return'):''])
  const refunds=db.refunds.filter(r=>r.sale===id).map(r=>'<p>'+stamp(r.time)+' · '+r.qty+' × '+esc(s.items.find(l=>l.product===r.product).sku)+' returned · '+esc(r.reason)+'</p>').join('')
  show('Receipt #'+id,'<p>'+stamp(s.time)+' · '+contactName(s.customer)+' · '+esc(s.payment||'Legacy')+'</p>'+
    table('Product|Qty|Price|Amount|',rows)+'<h2>Total '+money(s.total)+'</h2>'+refunds+
    (s.refunded?'<p>Refunded '+money(s.refunded)+' · Net '+money(s.total-s.refunded)+'</p>':'')+
    (s.voided?'<p>Voided '+stamp(s.voided)+' · '+esc(s.reason)+'</p>':manager()&&!s.refunded?btn('void:'+id,'Void sale','danger'):'')+btn('print','Print receipt'))
}

function fail(e){
  if(modal.open)$('[role=alert]').textContent=e.message
  else toast(e.message)
}
document.addEventListener('input',e=>{
  workspaceInput(e.target)
  if(['query','low'].includes(e.target.id))list()
  if(e.target.id==='receipt'){
    const q=e.target.value.trim().toLowerCase()
    $('#results').innerHTML=salesTable(db.sales.filter(s=>String(s.id).includes(q)||s.items.some(l=>(l.name+' '+l.sku).toLowerCase().includes(q))))
  }
})
document.addEventListener('click',async e=>{
  if(!e.target.dataset.act||busy)return
  const [a,n,extra]=e.target.dataset.act.split(':'), id=Number(n), p=db&&find(id), l=cart.find(x=>x.id===id)
  try{
    switch(a){
      case 'page':if(!allowed(id))break;page=id;render();break
      case 'refresh':await refresh();toast('Ledger refreshed');break
      case 'new':case 'edit':edit(p);break
      case 'close':modal.close();break
      case 'print':window.print();break
      case 'adjust':show('Adjust stock',item(p)+`<p>${p.stock} currently on hand</p>`+field('delta','Units to add (+) or remove (−)','',count.replace('min="0"','min="-1000000"'))+field('reason','Reason'),'adjust:'+id,'Save adjustment');break
      case 'add':
        if((l?.qty||0)>=Math.min(10000,p.stock))return toast('Quantity limit reached')
        if(l)l.qty++
        else cart.push({...p,qty:1})
        basket();break
      case 'minus':if(--l.qty===0)cart=cart.filter(x=>x!==l);basket();break
      case 'clear':cart=[];token=crypto.randomUUID();basket();break
      case 'pay':show('Confirm payment',paymentFields()+table('Product|Qty|Amount',cart.map(x=>[item(x),x.qty,money(x.price*x.qty)]))+`<h2>Total ${money(sum(cart,x=>x.price*x.qty))}</h2><p>Collect payment separately before recording this sale.</p>`,'sale','Record paid sale');break
      case 'receipt':receipt(id);break
      case 'void':show('Void receipt #'+id,'<p>This restores every item and removes the sale from reports. This cannot be undone.</p>'+field('reason','Reason'),'void:'+id,'Confirm void');break
      case 'range':
        if(!$('#from').value||!$('#to').value||$('#from').value>$('#to').value)return toast('Select a valid date range')
        start=$('#from').value;end=$('#to').value;summary();break
      case 'backup':toast('Saved in data/backups/'+(await api('backup',{})).name);await refresh();break
      case 'stockcsv':await exportCsv({kind:'inventory',query:$('#query').value,low:$('#low').checked});break
      case 'csv':await exportCsv({kind:'sales',start,end});break
      default:await workspaceAction(a,id,Number(extra))
    }
  }catch(err){fail(err)}
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  if(busy)return
  busy=true
  const [a,n]=e.target.dataset.action.split(':'),id=Number(n)
  let b=Object.fromEntries(new FormData(e.target))
  if(id)b.id=id
  if(a==='product'){
    for(const k of ['cost','price'])b[k]=Math.round(Number(b[k])*100)
    b.minimum=Number(b.minimum)
    if(id)b.version=find(id).version
    else b.stock=Number(b.stock)
  }
  if(a==='adjust')b.delta=Number(b.delta)
  try{
    if(a==='login'||a==='setup'){
      const result=await api(a,b)
      actor=result.user
      sessionKey=result.key
      page=manager()?0:2
      await refresh()
      return
    }
    if(a==='reviewCount'){
      const items=counted.filter(p=>b['actual'+p.id]!=='').map(p=>({id:p.id,version:p.version,expected:p.stock,actual:Number(b['actual'+p.id])}))
      if(!items.length)throw Error('Enter at least one count')
      countRequest={reason:b.reason,items}
      show('Confirm stocktake',table('Product|Expected|Actual|Change',items.map(l=>[item(find(l.id)),l.expected,l.actual,l.actual-l.expected]))+
        '<p>Change in stock value: '+money(sum(items,l=>(l.actual-l.expected)*find(l.id).cost))+'</p>','stocktake','Apply counts')
      return
    }
    if(a==='stocktake')b=countRequest
    if(a==='preview'){
      if(b.file.size>400000)throw Error('File too large')
      pendingCsv=await b.file.text()
      const result=await api('preview',{csv:pendingCsv})
      show('Confirm '+result.count+' products','<p>First five rows · no changes saved yet.</p>'+table('Product|Stock|Cost|Price',result.rows.map(p=>[item(p),p.stock,money(p.cost),money(p.price)])),'import','Import all products')
      return
    }
    b=prepare(a,b,id)
    const result=await api(a,b)
    if(a==='password'){await signIn();toast('Password changed. Sign in again.');return}
    if(a==='restore'){await signIn();toast('Restored. Safety copy: '+result.safety);return}
    if(a==='import')pendingCsv=''
    if(a==='sale'){cart=[];token=crypto.randomUUID()}
    modal.close()
    try{await refresh()}catch{return toast('Saved. Reload before continuing.')}
    if(a==='sale')receipt(result.id)
    else if(a==='refund'){receipt(id);toast('Recorded refund of '+money(result.amount))}
    else if(a==='receive')orderDetail(id)
    else toast('Changes saved')
  }catch(err){fail(err)}finally{busy=false}
})
signIn().catch(()=>main.textContent='Cannot open ledger. Check the server and reload.')
