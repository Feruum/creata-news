import type {Category} from '@/lib/models'

// The catalogue contains legacy and current IDs for the same interest. Keep
// every original ID in the preference payload so older articles still match.
const aliases:Record<string,string>={science:'stem',food:'agri',education:'edtech',mobility:'cities'}
const order=['ai','startups','stem','robotics','space','climate','health','edtech','fintech','cities','agri','creative']
export const interestTopicLimit=12
export type InterestTopic=Category&{ids:string[]}

export function groupInterestTopics(categories:Category[]):InterestTopic[]{
  const grouped=new Map<string,InterestTopic>()
  for(const category of categories){
    const id=aliases[category.id]??category.id
    const previous=grouped.get(id)
    const preferred=category.id===id||!previous?category:previous
    const ids=[...new Set([...(previous?.ids??[]),category.id])].sort((a,b)=>a===id?-1:b===id?1:a.localeCompare(b))
    grouped.set(id,{...preferred,id,ids})
  }
  const position=(id:string)=>{const index=order.indexOf(id);return index<0?order.length:index}
  return [...grouped.values()].sort((a,b)=>position(a.id)-position(b.id))
}

export function selectInterestTopic(current:string[],topic:InterestTopic,selected:boolean):string[]{
  if(!selected)return current.filter(id=>!topic.ids.includes(id))
  const next=[...new Set([...current,...topic.ids])]
  return next.length>interestTopicLimit?current:next
}
