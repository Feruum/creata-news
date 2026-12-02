import {centralAsiaRegion,matchesArticleRegion,regionLabel} from '@/lib/topics'
import type {Locale} from '@/lib/models'

/** Longitude, latitude in degrees. Editorial anchors, not administrative boundaries. */
export type GlobePoint=readonly [longitude:number,latitude:number]
const centers:Record<string,GlobePoint>={
 KZ:[67,48],UZ:[64,41],KG:[75,41.5],TJ:[71,38.8],TM:[59,39],
 RU:[96,62],CN:[104,35],JP:[138,36],IN:[79,22],KR:[128,36],HK:[114.2,22.3],
 KE:[38,0],NG:[8,9.6],ZA:[25,-29],BR:[-52,-10],US:[-100,38],CA:[-106,57],
 GB:[-2,54],DE:[10,51],FR:[2,46],NL:[5.3,52],AE:[54,24],
}
const known=[...Object.keys(centers),'WORLDWIDE','ONLINE']
const locales:Locale[]=['ru','kk','en']

export function regionCenter(key:string):GlobePoint|undefined {return Object.hasOwn(centers,key)?centers[key]:undefined}
function regionKey(raw:string){
 const value=raw.trim()
 if(!value)return ''
 // Exact Central Asia aggregate rather than merging it with its member countries.
 if(locales.some(locale=>regionLabel(centralAsiaRegion,locale).toLowerCase()===value.toLowerCase())||value.toLowerCase()===centralAsiaRegion)return centralAsiaRegion
 if(value.toUpperCase()==='GLOBAL')return 'WORLDWIDE'
 return known.find(key=>key.toLowerCase()===value.toLowerCase()||
   locales.some(locale=>regionLabel(key,locale).toLowerCase()===value.toLowerCase())||
   (Object.hasOwn(centers,key) && matchesArticleRegion(value,key)))??value
}

export function groupNewsRegions<T extends {region:string}>(stories:readonly T[]){
 const groups=new Map<string,{key:string;center?:GlobePoint;stories:T[]}>()
 for(const story of stories){
  const key=regionKey(story.region??'')
  let group=groups.get(key)
  if(!group){group={key,center:regionCenter(key),stories:[]};groups.set(key,group)}
  group.stories.push(story)
 }
 return [...groups.values()]
}

const radians=Math.PI/180
export function projectGlobePoint([longitude,latitude]:GlobePoint,[centerLongitude,centerLatitude]:GlobePoint){
 const lon=(longitude-centerLongitude)*radians,lat=latitude*radians,center=centerLatitude*radians
 const x=Math.cos(lat)*Math.sin(lon)
 const y=Math.cos(center)*Math.sin(lat)-Math.sin(center)*Math.cos(lat)*Math.cos(lon)
 const z=Math.sin(center)*Math.sin(lat)+Math.cos(center)*Math.cos(lat)*Math.cos(lon)
 return {x:Math.abs(x)<1e-12?0:x,y:Math.abs(y)<1e-12?0:y,visible:z>=0}
}
export function rotateGlobe([longitude,latitude]:GlobePoint,deltaX:number,deltaY:number):GlobePoint {
 return [((longitude-deltaX+180)%360+360)%360-180,Math.max(-75,Math.min(75,latitude+deltaY))]
}

/** Interpolate the visible orientation without taking the long way around the dateline. */
export function interpolateGlobe(from:GlobePoint,to:GlobePoint,progress:number):GlobePoint{
 if(progress<=0)return from
 if(progress>=1)return to
 const delta=((to[0]-from[0]+180)%360+360)%360-180
 const lon=((from[0]+delta*progress+180)%360+360)%360-180
 return [lon,from[1]+(to[1]-from[1])*progress]
}
