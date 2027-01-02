// The server is authoritative. Never invent ranks for an incomplete or stale
// catalogue snapshot, and never include drafts, archived or Off the Grid rows.
export function parseCityOrder(value:unknown):string[]{
  if(!Array.isArray(value)||value.some(id=>typeof id!=='string'||!id.trim())||new Set(value).size!==value.length){
    throw new Error('The official city list order could not be verified.');
  }
  return [...value] as string[];
}
export function sameCityOrder(a:readonly string[],b:readonly string[]):boolean{
  return a.length===b.length&&a.every((id,index)=>id===b[index]);
}
export function orderedCityItems<T extends {id:string}>(items:readonly T[],ids:readonly string[]):T[]|null{
  const byId=new Map(items.map(item=>[item.id,item]));
  if(items.length!==ids.length||byId.size!==items.length||new Set(ids).size!==ids.length||ids.some(id=>!byId.has(id)))return null;
  return ids.map(id=>byId.get(id)!);
}
export function moveCityOrderItem(ids:readonly string[],from:number,to:number):string[]{
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=ids.length||to>=ids.length||from===to)return [...ids];
  const next=[...ids];
  const [id]=next.splice(from,1);
  next.splice(to,0,id);
  return next;
}
