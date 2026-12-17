import {readProject,id} from './model.js';
const KEY='invoice-studio:projects:v1';
const SETTINGS_KEY='invoice-studio:settings:v1';
export const defaultSettings = {
	gridSize: 5,
	snapSize: 1,
	marginTop: 45,
	marginBottom: 25,
	marginLeft: 20,
	marginRight: 20,
	columnCount: 1,
	columnGap: 5
};

export function spacingLimits(name) {
	if (name === 'columnCount') return { min: 1, max: 1000, step: 1 };
	const allowZero = name.startsWith('margin') || name === 'columnGap';
	return { min: allowZero ? 0 : 0.1, max: 1000 };
}

export function loadSettings() {
	const settings = { ...defaultSettings };
	try {
		const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
		for (const key of Object.keys(defaultSettings)) {
			const value = saved?.[key];
			const { min, max, step } = spacingLimits(key);
			if (step === 1 && !Number.isInteger(value)) continue;
			if (Number.isFinite(value) && value >= min && value <= max) settings[key] = value;
		}
	} catch {
		// Keep defaults when storage is unavailable or invalid.
	}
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
