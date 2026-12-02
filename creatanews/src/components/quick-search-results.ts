export type QuickSearchItem={title:string;detail:string;href:string}
export function quickSearchResults<T extends QuickSearchItem>(items:readonly T[],query:string):T[]{
 const words=query.normalize('NFKC').toLowerCase().trim().split(/\s+/u).filter(Boolean)
 return items.filter(item=>{
  const text=`${item.title} ${item.detail}`.normalize('NFKC').toLowerCase()
  return words.every(word=>text.includes(word))
 })
}
