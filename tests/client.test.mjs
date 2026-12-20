import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,mkdirSync} from 'node:fs'
import {openStore,serverFor} from '../server.mjs'

// Exercise the actual event handlers and HTTP API using a small DOM substitute.
// This does not measure browser layout, native form behavior or print output.
test('client and server handle setup, purchase, receiving, checkout, return and sign-out',async t=>{
  const work=fileURLToPath(new URL('../work/',import.meta.url))
  mkdirSync(work,{recursive:true})
  const store=openStore(mkdtempSync(work+'client-'))
  const server=serverFor(store)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();store.close()})
  const url='http://127.0.0.1:'+server.address().port
  const handlers={},nodes={}
  const node=k=>nodes[k]??={value:'',innerHTML:'',textContent:'',showModal(){this.open=true},close(){this.open=false}}
  const document={querySelector:node,addEventListener:(k,f)=>handlers[k]=f}
  const ctx=vm.createContext({document,crypto,fetch:(path,opts)=>fetch(url+path,opts),
    setTimeout:()=>0,clearTimeout:()=>{},FormData:class{constructor(form){return Object.entries(form.fields)}}})
  for(const path of ['/workspace.js','/app.js']){
    const response=await fetch(url+path)
    assert.equal(response.status,200)
    await vm.runInContext(await response.text(),ctx)
  }
  const submit=async(action,fields)=>{
    await handlers.submit({target:{dataset:{action},fields},preventDefault(){}})
    assert.equal(node('[role=alert]').textContent,'')
  }
  const click=act=>handlers.click({target:{dataset:{act}}})
  assert.match(node('main').innerHTML,/Create manager account/)
  await submit('setup',{username:'tester',password:crypto.randomUUID()})
  await click('new')
  await submit('product:0',{name:'Notebook',category:'Paper',sku:'NB',cost:'2.20',price:'5',stock:'0',minimum:'2'})
  await click('supplier')
  await submit('contact:0',{kind:'supplier',name:'Supply'})
  await click('customer')
  await submit('contact:0',{kind:'customer',name:'Buyer'})
  await click('page:5')
  await click('purchase')
  await submit('purchase',{supplier:'1',reference:'INV1',product0:'1',qty0:'5',cost0:'2.50'})
  await click('receive:1:1')
  await submit('receive:1',{product:'1',previous:'0',qty:'5'})
  await click('close')
  await click('page:2')
  await click('add:1')
  await click('add:1')
  await click('pay')
  await submit('sale',{customer:'2',payment:'Card'})
  assert.match(node('article').innerHTML,/Buyer/)
  assert.match(node('article').innerHTML,/\$10.00/)
  await click('refund:1:1')
  await submit('refund:1',{product:'1',qty:'1',reason:'Unused'})
  assert.match(node('article').innerHTML,/Net \$5.00/)
  await click('close')
  await click('page:4')
  assert.match(node('#summary').innerHTML,/\$2.50/)
  assert.equal(store.state().products[0].stock,4)
  await click('logout')
  assert.match(node('main').innerHTML,/Sign in/)
})
