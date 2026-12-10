// Durations are stored as entered; billing uses minutes to avoid rounding hours.
export function parseDuration(value){
  if(typeof value!=='string')return null;
  const text=value.trim();
  let match=/^(\d+):([0-5]\d)\s*h?$/i.exec(text);
  if(match)return Number(match[1])*60+Number(match[2]);
  match=/^(\d+)\s*h(?:\s*(\d+)\s*m)?$/i.exec(text);
  if(match&&Number(match[2]||0)<60)return Number(match[1])*60+Number(match[2]||0);
  match=/^(\d+)\s*m$/i.exec(text);
  return match?Number(match[1]):null;
}
export function durationMinutes(value){
  if(typeof value==='number'&&Number.isFinite(value)&&value>=0){
    const minutes=value*60,rounded=Number(minutes.toFixed(4));
    if(Math.abs(minutes-rounded)<1e-8)return rounded;
  }
  const parsed=parseDuration(value);
  if(parsed!==null&&Number.isSafeInteger(parsed))return parsed;
  const text=String(value).trim().replace(',','.');
  if(/^\d+(?:\.\d{1,4})?$/.test(text)){
    const minutes=Number((Number(text)*60).toFixed(4));
    if(Number.isFinite(minutes))return minutes;
  }
  throw Error('Enter a duration such as 2h 45m, 2:45h, 45m, or decimal hours.');
}
export function formatDuration(minutes){
  const rounded=Math.round(minutes);
  return Math.floor(rounded/60)+'h '+rounded%60+'m';
}
