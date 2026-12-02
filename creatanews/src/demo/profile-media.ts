import { ApiError, type User } from '@creata/contracts'

export type ProfileMediaSlot='avatar'|'banner'
export function profileMediaSlot(value:string|undefined):ProfileMediaSlot {
 if(value!=='avatar'&&value!=='banner')throw new ApiError(404,'Profile image slot not found','demo_only')
 return value
}
const signature=(bytes:Uint8Array,expected:number[])=>expected.every((value,index)=>bytes[index]===value)
function imageSize(bytes:Uint8Array,mime:string):[number,number]|null {
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 if(mime==='image/png'){
  if(bytes.length<24||!signature(bytes,[137,80,78,71,13,10,26,10])||String.fromCharCode(...bytes.subarray(12,16))!=='IHDR')return null
  return [view.getUint32(16),view.getUint32(20)]
 }
 if(!signature(bytes,[255,216,255]))return null
 for(let offset=2;offset+4<bytes.length;){
  if(bytes[offset++]!==255)return null
  while(bytes[offset]===255)offset++
  const marker=bytes[offset++];if(marker===0xda||marker===0xd9||offset+2>bytes.length)return null
  if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue
  const length=view.getUint16(offset);if(length<2||offset+length>bytes.length)return null
  if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return length>=7?[view.getUint16(offset+5),view.getUint16(offset+3)]:null
  offset+=length
 }
 return null
}
export async function prepareProfileMedia(slot:ProfileMediaSlot,body:RequestInit['body']):Promise<string> {
 const file=body instanceof FormData?body.get('file'):null
 if(!(file instanceof File)||!['image/jpeg','image/png'].includes(file.type)||!file.size)throw new ApiError(400,'Choose a JPEG or PNG image','demo_only')
 const limit=(slot==='avatar'?2:5)*1024*1024
 if(file.size>limit)throw new ApiError(413,'Image is too large','demo_only')
 const bytes=new Uint8Array(await file.arrayBuffer())
 const size=imageSize(bytes,file.type),maxDimension=slot==='avatar'?2048:4096,maxPixels=slot==='avatar'?4194304:8388608
 if(!size||size.some(value=>value<1||value>maxDimension)||size[0]*size[1]>maxPixels)throw new ApiError(400,'Invalid or oversized image dimensions','demo_only')
 if(typeof createImageBitmap==='function'){
  try{const bitmap=await createImageBitmap(file);bitmap.close()}catch{throw new ApiError(400,'Invalid image','demo_only')}
 }
 let binary='';for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
 return `data:${file.type};base64,${btoa(binary)}`
}
export function updateProfileMedia(user:User,slot:ProfileMediaSlot,url?:string):User {
 const next={...user} as User&{avatarUrl?:string;bannerUrl?:string}
 const field=slot==='avatar'?'avatarUrl':'bannerUrl'
 if(url)next[field]=url
 else delete next[field]
 return next
}
