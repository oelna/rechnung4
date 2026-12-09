import {readProject,id} from './model.js';
const KEY='invoice-studio:projects:v1';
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
