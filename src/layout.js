export const clamp=(n,lo,hi)=>Math.min(Math.max(n,lo),hi);
export function constrain(page,rect){
  const w=clamp(rect.w,Math.min(12,page.width),page.width),h=clamp(rect.h,Math.min(rect.type==='text'?1:8,page.height),page.height);
  return {x:clamp(rect.x,0,page.width-w),y:clamp(rect.y,0,page.height-h),w,h};
}
export function bindFrameDrag(element,frame,page,enabled,onChange,getSnapSize) {
  element.addEventListener('pointerdown',event=>{
    if(event.button!==0||!enabled())return;
    if(!event.target.closest('.move')&&!event.target.closest('.grip'))return;
    event.preventDefault();
    const sheet=element.closest('.sheet').getBoundingClientRect();
    const scale=page.width/sheet.width;
    const origin={type:frame.type,x:frame.x,y:frame.y,w:frame.w,h:frame.h};
    const startX=event.clientX,startY=event.clientY,resize=Boolean(event.target.closest('.grip'));
    const step=getSnapSize();
    const snap=n=>Number((Math.round(n/step)*step).toFixed(6));
    element.setPointerCapture(event.pointerId);
    const move=e=>{
      const dx=(e.clientX-startX)*scale,dy=(e.clientY-startY)*scale;
      const next=resize?{...origin,w:Math.min(page.width-origin.x,snap(origin.w+dx)),h:Math.min(page.height-origin.y,snap(origin.h+dy))}:{...origin,x:snap(origin.x+dx),y:snap(origin.y+dy)};
      Object.assign(frame,constrain(page,next));position(element,frame);
    };
    const stop=e=>{if(e.pointerId!==event.pointerId)return;element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',stop);element.removeEventListener('pointercancel',stop);onChange();};
    element.addEventListener('pointermove',move);element.addEventListener('pointerup',stop);element.addEventListener('pointercancel',stop);
  });
}
export function position(el,frame){Object.assign(el.style,{left:frame.x+'mm',top:frame.y+'mm',width:frame.w+'mm',height:frame.h+'mm'});}
export function setupPrint(pages){
  document.querySelector('#paper-rules').textContent=pages.map((p,i)=>'@page sheet'+i+' { size: '+p.width+'mm '+p.height+'mm; margin:0; }').join('\n');
}
