export function check(ok, message = 'Invalid request') {
  if (!ok) throw Object.assign(new Error(message), { status: 400 })
}
export function number(n, min = 0, max = 1000000) {
  check(Number.isSafeInteger(n) && n >= min && n <= max, 'Expected a whole number from '+min+' to '+max)
  return n
}
export function label(s, limit = 80) {
  check(typeof s === 'string' && s.trim() && s.length <= limit && !/[\x00-\x1f]/.test(s), 'Enter valid text up to '+limit+' characters')
  return s.trim()
}
export function day(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}
