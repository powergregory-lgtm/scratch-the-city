// Keep the chosen date in local calendar terms; never convert it through UTC.
export const FIRST_YEAR=1900;
export const LAST_YEAR=9999;
export const WHEEL_ROW_HEIGHT=36;
export type CalendarMonth={year:number;month:number}; // month is 0-based
export type TimeWheelValue={hour:number;minute:number;period:'AM'|'PM'};

export function localCalendarKey(date:Date):string {
  return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function pickerMonth(date:string|null|undefined,today=new Date()):CalendarMonth {
  const match=/^(\d{4})-(\d{2})-\d{2}$/.exec(date??'');
  if(match){
    const year=Number(match[1]),month=Number(match[2])-1;
    if(year>=FIRST_YEAR&&year<=LAST_YEAR&&month>=0&&month<=11)return {year,month};
  }
  return {year:today.getFullYear(),month:today.getMonth()};
}
export function shiftPickerMonth({year,month}:CalendarMonth,direction:number):CalendarMonth {
  const date=new Date(year,month+direction,1,12);
  if(date.getFullYear()<FIRST_YEAR)return {year:FIRST_YEAR,month:0};
  if(date.getFullYear()>LAST_YEAR)return {year:LAST_YEAR,month:11};
  return {year:date.getFullYear(),month:date.getMonth()};
}
export function pickerCalendarCells({year,month}:CalendarMonth):(string|null)[] {
  const firstWeekday=new Date(year,month,1,12).getDay();
  const numberOfDays=new Date(year,month+1,0,12).getDate();
  return [...Array<null>(firstWeekday).fill(null),...Array.from({length:numberOfDays},(_,index)=>localCalendarKey(new Date(year,month,index+1,12)))];
}
export function initialTimeWheel(input:string|null|undefined):TimeWheelValue {
  const value=(input??'').trim();
  const match=/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(value);
  if(match){
    let hour=Number(match[1]);const minute=Number(match[2]);const period=match[3]?.toUpperCase();
    if(minute<=59&&hour<=(period?12:23)&&(!period||hour>=1)){
      if(period)hour=hour%12+(period==='PM'?12:0);
      return {hour:hour%12||12,minute,period:hour>=12?'PM':'AM'};
    }
  }
  return {hour:9,minute:0,period:'AM'};
}
export function timeWheelLabel({hour,minute,period}:TimeWheelValue):string {
  return `${hour}:${String(minute).padStart(2,'0')} ${period}`;
}
export function wheelIndex(offset:number,length:number):number {
  return Math.max(0,Math.min(length-1,Math.round(offset/WHEEL_ROW_HEIGHT)));
}
