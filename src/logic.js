export const blank = () => ({opening:null,incoming:0,returned:0,outgoing:null,actual:null,machine:null,reserve:null,basis:'direct',note:''});
const rnd = n => Math.round(n * 1000) / 1000;
export function result(d) {
  const available = d.opening == null ? null : rnd(d.opening + (d.incoming ?? 0) + (d.returned ?? 0));
  const expected = available == null || d.outgoing == null ? null : rnd(available - d.outgoing);
  const target = d.basis === 'sales' ? expected : d.basis === 'total' ? (d.machine == null || d.reserve == null ? null : rnd(d.machine - d.reserve)) : d.machine;
  const delta = d.actual == null || target == null ? null : rnd(d.actual - target);
  const flowDelta = d.actual == null || expected == null ? null : rnd(d.actual - expected);
  const invalid = (target != null && target < 0) || (expected != null && expected < 0);
  const status = invalid || (delta != null && delta !== 0) || (flowDelta != null && flowDelta !== 0) ? 'diff' : delta === 0 ? 'ok' : 'wait';
  return {available,expected,target,delta,flowDelta,invalid,status};
}
export function priorDay(day) {
  const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
export function validDay(day) {
  if(typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const d = new Date(day + 'T12:00:00Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10) === day;
}
