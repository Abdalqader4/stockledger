import {check} from './validation.mjs'

// Parse the same seven columns produced by the inventory export.
export function parseCatalog(input){
  check(typeof input==='string'&&input.length<=200000,'Maximum CSV size is 200,000 characters')
  const lines=input.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/)
  check(lines.length>1 && lines.length<=501,'Provide a header and 1–500 products')
  function fields(row){
    const cells=[]
    let i=0
    while(i<=row.length){
      let value=''
      if(row[i]==='"'){
        i++
        while(i<row.length){
          if(row[i]==='"'){
            if(row[i+1]!=='"')break
            i++
          }
          value+=row[i++]
        }
        check(row[i++]==='"'&&(i===row.length||row[i]===','),'Invalid quoted CSV field')
      }else{
        while(i<row.length&&row[i]!==','){
          check(row[i]!=='"','Unexpected quote')
          value+=row[i++]
        }
      }
      cells.push(value.trim())
      i++
    }
    check(cells.length===7,'Expected seven CSV columns')
    return cells
  }
  check(fields(lines.shift()).join(',')==='SKU,Product,Category,Stock,Minimum,Cost USD,Price USD','Use the inventory CSV header')
  return lines.map((row,index)=>{
    const [sku,name,category,stock,minimum,cost,price]=fields(row)
    check([stock,minimum].every(v=>/^\d+$/.test(v))&&[cost,price].every(v=>/^\d+(\.\d{1,2})?$/.test(v)),'Invalid count or money on row '+(index+2))
    return {sku,name,category,stock:Number(stock),minimum:Number(minimum),cost:Math.round(Number(cost)*100),price:Math.round(Number(price)*100)}
  })
}
