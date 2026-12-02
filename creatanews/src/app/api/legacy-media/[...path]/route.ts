import {apiOrigin} from '@/lib/api'
import {demoMode} from '@/demo/config'
async function serve(request:Request,{params}:{params:Promise<{path:string[]}>}){
 const{path}=await params
 const encoded=path.map(encodeURIComponent).join('/')
 if(demoMode)return new Response(null,{status:307,headers:{Location:'/demo-media/'+encoded}})
 const headers=new Headers()
 const range=request.headers.get('range');if(range)headers.set('range',range)
 const res=await fetch(`${apiOrigin()}/legacy-media/${encoded}`,{method:request.method,headers,cache:'no-store',redirect:'manual'})
 if(res.status===307&&res.headers.get('location'))return new Response(null,{status:307,headers:{Location:res.headers.get('location')!,'Cache-Control':'no-store'}})
 if([200,206,416].includes(res.status)){
  const outgoing=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
  for(const name of ['content-type','content-length','content-range','accept-ranges']){const value=res.headers.get(name);if(value)outgoing.set(name,value)}
  return new Response(request.method==='HEAD'?null:res.body,{status:res.status,headers:outgoing})
 }
 return Response.json({error:'Media unavailable'},{status:res.status===404?404:503,headers:{'Cache-Control':'no-store'}})
}
export const GET=serve
export const HEAD=serve
