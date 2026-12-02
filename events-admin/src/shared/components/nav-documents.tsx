import { useEffect, useState } from 'react'
import { Link, useMatchRoute } from '@tanstack/react-router'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/components/collapsible'
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/shared/ui/components/sidebar'
export function NavDocuments({items,label,openByDefault=true}:{openByDefault?:boolean;items:{name:string;url:string;icon:LucideIcon;external?:boolean}[];label:string}) {
 const matchRoute=useMatchRoute();const {setOpenMobile}=useSidebar()
 const active=items.some(item=>!item.external&&!!matchRoute({to:item.url,fuzzy:true}))
 const [open,setOpen]=useState(openByDefault||active)
 useEffect(()=>{if(active)setOpen(true)},[active])
 return <Collapsible open={open} onOpenChange={setOpen} className='group/collapsible'><SidebarGroup><SidebarGroupLabel asChild><CollapsibleTrigger className='flex w-full items-center justify-between'>{label}<ChevronRight className='size-4 transition-transform group-data-open/collapsible:rotate-90'/></CollapsibleTrigger></SidebarGroupLabel><CollapsibleContent><SidebarMenu>{items.map(item=><SidebarMenuItem key={item.url}><SidebarMenuButton asChild tooltip={item.name} isActive={!item.external&&!!matchRoute({to:item.url,fuzzy:true})}>{item.external?<a href={item.url}><item.icon/><span>{item.name}</span></a>:<Link to={item.url} onClick={()=>setOpenMobile(false)}><item.icon/><span>{item.name}</span></Link>}</SidebarMenuButton></SidebarMenuItem>)}</SidebarMenu></CollapsibleContent></SidebarGroup></Collapsible>
}
