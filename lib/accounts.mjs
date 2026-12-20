import {scryptSync,randomBytes,timingSafeEqual,randomUUID} from 'node:crypto'
import {check,label} from './validation.mjs'

export function accounts({get,run,all}){
  const list=()=>all('SELECT username,role,enabled FROM staff ORDER BY username')
  function create(b,first=false){
    const name=label(b.username,32)
    check(/^[A-Za-z0-9._-]{3,32}$/.test(name),'Use 3–32 letters, digits, periods, underscores or hyphens')
    check(!get('SELECT 1 FROM staff WHERE username=?',name),'Username already in use')
    check(typeof b.password==='string'&&b.password.trim().length>=10&&b.password.length<=128,'Use a password of 10–128 characters')
    const salt=randomBytes(16).toString('hex')
    const digest=scryptSync(b.password,salt,64).toString('hex')
    run('INSERT INTO staff(username,role,salt,digest) VALUES(?,?,?,?)',name,first?'manager':'clerk',salt,digest)
    return {username:name,role:first?'manager':'clerk'}
  }
  function login(b){
    const user=get('SELECT * FROM staff WHERE username=? AND enabled=1',label(b.username,32))
    check(typeof b.password==='string'&&b.password.length<=128)
    const hash=scryptSync(b.password,user?.salt||'invalid',64)
    check(user&&timingSafeEqual(hash,Buffer.from(user.digest,'hex')),'Incorrect login or account disabled')
    return {username:user.username,role:user.role}
  }
  function toggle(b){
    check(run("UPDATE staff SET enabled=1-enabled WHERE username=? AND role='clerk'",label(b.username,32)).changes,'Clerk unavailable')
    return {}
  }
  function change(b,username){
    login({username,password:b.current})
    check(typeof b.next==='string'&&b.next.trim().length>=10&&b.next.length<=128&&b.next!==b.current,'Use a different password of 10–128 characters')
    const salt=randomBytes(16).toString('hex')
    const hash=scryptSync(b.next,salt,64).toString('hex')
    run('UPDATE staff SET salt=?,digest=? WHERE username=?',salt,hash,username)
    return {}
  }
  return {list,login,create,toggle,change}
}

export function gateway(store){
  const sessions=new Map()
  let failures=[]
  function userFor(token){
    const session=sessions.get(token)
    if(!session||session.expires<Date.now()){sessions.delete(token);return null}
    session.expires=Date.now()+30*60*1000
    return session.user
  }
  return async function dispatch(action,b,token){
    for(const [key,s] of sessions)if(s.expires<Date.now())sessions.delete(key)
    const user=userFor(token)
    const setup=store.accounts.list().length===0
    if(action==='session')return {user,setup}
    check(b && typeof b==='object')
    if(action==='login'||action==='setup'){
      check(setup===(action==='setup'),'Refresh and sign in again')
      failures=failures.filter(t=>t>Date.now()-60000)
      check(failures.length<6,'Too many attempts. Wait one minute.')
      failures.push(Date.now())
      const actor=setup?store.accounts.create(b,true):store.accounts.login(b)
      failures=[]
      const key=randomUUID()
      sessions.set(key,{user:actor,expires:Date.now()+30*60*1000})
      return {user:actor,key}
    }
    if(!user)throw Object.assign(Error('Sign in again'),{status:401})
    if(action==='logout'){sessions.delete(token);return {}}
    const manager=user.role==='manager'
    if(action==='state'){
      const state=store.state()
      if(manager)return {...state,staff:store.accounts.list(),backups:store.backups()}
      return {today:state.today,contacts:state.contacts.filter(c=>c.kind==='customer'),
        products:state.products.map(({cost,...p})=>p),
        sales:state.sales.map(({profit,...s})=>({...s,items:s.items.map(({cost,...l})=>l)})),
        refunds:state.refunds}
    }
    if(action==='password'){
      const result=store.write(action,{current:b.current,next:b.next},user.username)
      for(const [key,s] of sessions)if(s.user.username===user.username)sessions.delete(key)
      return result
    }
    if(!manager && action!=='sale' && !(action==='contact'&&b.kind==='customer'&&b.id===undefined))
      throw Object.assign(Error('Manager permission required'),{status:403})
    if(action==='backup')return store.snapshot()
    if(action==='export')return store.exportCsv(b)
    if(action==='restore'){
      const result=store.restore(b,user.username)
      sessions.clear()
      return result
    }
    const result=store.write(action,b,user.username)
    if(action==='toggle')for(const [key,s] of sessions)if(s.user.role==='clerk')sessions.delete(key)
    return result
  }
}
