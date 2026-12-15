import {readProject,id} from './model.js';
const KEY='invoice-studio:projects:v1';
const SETTINGS_KEY='invoice-studio:settings:v1';
export const defaultSettings={gridSize:5,snapSize:1,marginTop:45,marginBottom:25,marginLeft:20,marginRight:20};
export const spacingLimits=name=>({min:name.startsWith('margin')?0:0.1,max:1000});

export function loadSettings(){
  const settings={...defaultSettings};
  try{
    const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY));
    for(const key of Object.keys(defaultSettings)){
      const value=saved?.[key];
      const {min,max}=spacingLimits(key);
      if(Number.isFinite(value)&&value>=min&&value<=max)settings[key]=value;
    }
  }catch{ /* Unavailable storage or invalid JSON leaves the defaults in effect. */ }
  return settings;
}
export function saveSettings(settings){localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}
export function loadProjects(){
  const raw=localStorage.getItem(KEY);
  if(raw===null)return [];
  const projects=JSON.parse(raw);
  if(!Array.isArray(projects))throw Error('Saved library is invalid.');
  return projects.map(data=>readProject(JSON.stringify(data)));
}
export function saveProjects(projects){localStorage.setItem(KEY,JSON.stringify(projects));}
export function importProject(text,existing){const p=readProject(text);if(existing.some(x=>x.id===p.id)){p.id=id();p.name+=' (imported copy)';}return p;}
export function download(name,data,type){
  const href=URL.createObjectURL(new Blob([data],{type}));
  const link=document.createElement('a');link.href=href;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(href),3000);
}
