import {landDots} from './globe-land'
import {projectGlobePoint,type GlobePoint} from './news-geography'

export const globeSize=400,globeMid=globeSize/2,globeRadius=176
export function globeCoordinates(point:GlobePoint,center:GlobePoint){
 const result=projectGlobePoint(point,center)
 return {...result,x:globeMid+result.x*globeRadius,y:globeMid-result.y*globeRadius}
}
const gridLines:GlobePoint[][]=[
 ...Array.from({length:11},(_,i)=>Array.from({length:73},(_,j)=>[-180+j*5,-75+i*15] as const)),
 ...Array.from({length:12},(_,i)=>Array.from({length:37},(_,j)=>[-180+i*30,-90+j*5] as const)),
]
export function globePaths(center:GlobePoint){
 const dots=landDots.map(point=>globeCoordinates(point,center)).filter(point=>point.visible)
  .map(point=>`M${point.x.toFixed(1)} ${point.y.toFixed(1)}h.01`).join('')
 const grid=gridLines.map(line=>{
  let path='',drawing=false
  for(const point of line){
   const p=globeCoordinates(point,center)
   if(!p.visible){drawing=false;continue}
   path+=`${drawing?'L':'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;drawing=true
  }
  return path
 }).join('')
 return {dots,grid}
}

type ScreenPoint = {x: number; y: number}

/** Keep nearby touch targets apart while keeping the selected pin at its anchor. */
export function spreadGlobePins(anchors: readonly ScreenPoint[], gap: number, selected: number): ScreenPoint[] {
  const pins = anchors.map(point => ({...point}))
  const inset = gap / 2 + 2
  const clamp = (value: number) => Math.max(inset, Math.min(globeSize - inset, value))

  for (let pass = 0; pass < 4; pass++) {
    for (let a = 0; a < pins.length; a++) {
      for (let b = a + 1; b < pins.length; b++) {
        const first = pins[a], second = pins[b]
        const dx = second.x - first.x, dy = second.y - first.y
        const distance = Math.hypot(dx, dy)
        if (distance >= gap) continue
        const directionX = distance > 0 ? dx / distance : 1
        const directionY = distance > 0 ? dy / distance : 0
        const separation = gap - distance
        if (a !== selected) {
          const amount = b === selected ? separation : separation / 2
          first.x = clamp(first.x - amount * directionX)
          first.y = clamp(first.y - amount * directionY)
        }
        if (b !== selected) {
          const amount = a === selected ? separation : separation / 2
          second.x = clamp(second.x + amount * directionX)
          second.y = clamp(second.y + amount * directionY)
        }
      }
    }
  }

  return pins
}
