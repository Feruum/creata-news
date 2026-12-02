import {expect,test} from 'bun:test'
import {groupNewsRegions,projectGlobePoint,rotateGlobe,regionCenter,interpolateGlobe} from './news-geography'

test('country labels and codes share one region; worldwide and unknown locations have no map pin',()=>{
 const stories=[{id:'1',region:'KZ'},{id:'2',region:'Қазақстан'},{id:'3',region:'uz'},{id:'4',region:'GLOBAL'},{id:'5',region:'Worldwide'},{id:'6',region:'Unknown place'},{id:'7',region:''}]
 const groups=groupNewsRegions(stories)
 expect(groups.map(group=>[group.key,group.stories.map(story=>story.id),!!group.center])).toEqual([
  ['KZ',['1','2'],true],['UZ',['3'],true],['WORLDWIDE',['4','5'],false],['Unknown place',['6'],false],['',['7'],false]
 ])
})
test('region aggregates are available in the list without inventing a location',()=>{
 const [group]=groupNewsRegions([{region:'central-asia'},{region:'Центральная Азия'}])
 expect(group.key).toBe('central-asia')
 expect(group.stories).toHaveLength(2)
 expect(group.center).toBeUndefined()
})
test('orthographic projection places the center at the origin and hides the back hemisphere',()=>{
 const center=regionCenter('KZ')!
 expect(projectGlobePoint(center,center)).toEqual({x:0,y:0,visible:true})
 expect(projectGlobePoint([180,0],[0,0]).visible).toBe(false)
 const east=projectGlobePoint([45,0],[0,0])
 expect(east.x).toBeCloseTo(Math.SQRT1_2)
 expect(east.y).toBe(0)
})
test('drag wraps longitude and clamps latitude',()=>{
 expect(rotateGlobe([175,74],-20,30)).toEqual([-165,75])
 expect(rotateGlobe([-175,-70],20,-30)).toEqual([165,-75])
})
test('unexpected region keys cannot resolve to inherited object properties',()=>{
 expect(groupNewsRegions([{region:'constructor'}])[0]?.center).toBeUndefined()
})

test('animated recenter crosses the dateline along the shortest arc and lands on the exact anchor',()=>{
 expect(interpolateGlobe([170,20],[-170,40],0)).toEqual([170,20])
 expect(interpolateGlobe([170,20],[-170,40],.5)).toEqual([-180,30])
 expect(interpolateGlobe([170,20],[-170,40],1)).toEqual([-170,40])
 expect(interpolateGlobe([-170,0],[170,60],.5)).toEqual([-180,30])
})
