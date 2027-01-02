// Reuse the established explorer level rule; this is a read-only presentation.
export const EXPLORER_LEVEL_POINTS=250;
export function littleTravellerProgress(points:number){
  const total=Number.isFinite(points)?Math.max(0,Math.floor(points)):0;
  const within=total%EXPLORER_LEVEL_POINTS;
  return {total,level:Math.floor(total/EXPLORER_LEVEL_POINTS)+1,within,toNext:EXPLORER_LEVEL_POINTS-within,percent:within/EXPLORER_LEVEL_POINTS*100};
}
