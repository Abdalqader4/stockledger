import {mkdirSync,readdirSync,statSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {check} from './validation.mjs'

const tables=['products','sales','lines','movements','contacts','details','purchases','purchase_lines','deliveries','refunds','audit']
export function recovery({db,get,run,all},dir){
  const folder=resolve(dir,'backups')
  mkdirSync(folder,{recursive:true})
  const backups=()=>readdirSync(folder).filter(name=>/^backup-[a-f0-9-]{36}\.sqlite$/.test(name)&&lstatSync(resolve(folder,name)).isFile())
    .map(name=>({name,time:statSync(resolve(folder,name)).mtime.toISOString()})).sort((a,b)=>b.time.localeCompare(a.time))
  function snapshot(){
    const name='backup-'+randomUUID()+'.sqlite'
    run('VACUUM INTO ?',resolve(folder,name))
    return {name}
  }
  function restore(b,operator){
    check(b.confirm==='RESTORE'&&backups().some(x=>x.name===b.name),'Select a local backup and type RESTORE')
    const safety=snapshot()
    run('ATTACH DATABASE ? AS saved',resolve(folder,b.name))
    try{
      check(get('PRAGMA saved.user_version').user_version===2,'Expected a version 2 backup')
      check(get('PRAGMA saved.integrity_check').integrity_check==='ok'&&!all('PRAGMA saved.foreign_key_check').length,'Backup failed integrity checks')
      for(const name of tables){
        const source=get("SELECT sql FROM saved.sqlite_master WHERE type='table' AND name=?",name)
        check(source?.sql===get("SELECT sql FROM main.sqlite_master WHERE name=?",name).sql,'Incompatible backup structure')
      }
      db.exec('BEGIN IMMEDIATE')
      try{
        for(const table of [...tables].reverse())db.exec('DELETE FROM main.'+table)
        for(const table of tables)db.exec('INSERT INTO main.'+table+' SELECT * FROM saved.'+table)
        check(!get('SELECT 1 FROM products p WHERE p.stock<>(SELECT COALESCE(SUM(delta),0) FROM movements WHERE product=p.id)'),'Stock reconciliation failed')
        run('INSERT INTO audit(time,operator,action,target) VALUES(?,?,?,?)',new Date().toISOString(),operator,'restore',b.name)
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
    }finally{db.exec('DETACH DATABASE saved')}
    return {safety:safety.name}
  }
  return {backups,snapshot,restore}
}
