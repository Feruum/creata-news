export type ProfileMediaSlot = 'avatar' | 'banner'
export type ProfileImageIssue = 'invalid-type' | 'invalid-image' | 'file-too-large'

export class ProfileImageError extends Error {
  constructor(public readonly issue:ProfileImageIssue){super(issue);this.name='ProfileImageError'}
}

const formats=['image/jpeg','image/png','image/webp']
const maxUpload={avatar:2*1024*1024,banner:5*1024*1024}
export const profileImageAccept=formats.join(',')

export function validateProfileImage(file:Pick<File,'type'|'size'>){
  if(!formats.includes(file.type))throw new ProfileImageError('invalid-type')
  if(!file.size)throw new ProfileImageError('invalid-image')
  if(file.size>24*1024*1024)throw new ProfileImageError('file-too-large')
}

export function profileImageGeometry(slot:ProfileMediaSlot,width:number,height:number){
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||Math.max(width,height)>16384||width*height>40_000_000){
    throw new ProfileImageError('invalid-image')
  }
  if(slot==='avatar'){
    const side=Math.min(width,height),size=Math.min(640,side)
    return {sx:(width-side)/2,sy:(height-side)/2,sw:side,sh:side,width:size,height:size}
  }
  const scale=Math.min(1,1600/Math.max(width,height))
  return {sx:0,sy:0,sw:width,sh:height,width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}
}

/** Authenticated media must load directly in the browser rather than Next's image optimizer. */
export function profileMediaSrc(slot:ProfileMediaSlot,value:string|undefined,demo=false){
  if(!value)return undefined
  if(new RegExp(`^/api/creata/v1/account/profile-media/${slot}(?:\\?v=[a-zA-Z0-9_-]+)?$`).test(value))return value
  if(demo&&/^data:image\/(?:png|jpeg);base64,[a-z0-9+/]+={0,2}$/i.test(value))return value
  return undefined
}

async function decodeImage(file:File){
  if(typeof createImageBitmap==='function'){
    const bitmap=await createImageBitmap(file)
    return {source:bitmap,width:bitmap.width,height:bitmap.height,release:()=>bitmap.close()}
  }
  // Older browsers do not expose ImageBitmap decoding.
  const url=URL.createObjectURL(file),image=new Image()
  try{
    image.src=url
    await image.decode()
    return {source:image,width:image.naturalWidth,height:image.naturalHeight,release:()=>URL.revokeObjectURL(url)}
  }catch(error){URL.revokeObjectURL(url);throw error}
}

export async function prepareProfileImage(slot:ProfileMediaSlot,file:File,maxBytes=maxUpload[slot]):Promise<File>{
  validateProfileImage(file)
  let image:Awaited<ReturnType<typeof decodeImage>>
  try{image=await decodeImage(file)}catch{throw new ProfileImageError('invalid-image')}
  try{
    const {sx,sy,sw,sh,width,height}=profileImageGeometry(slot,image.width,image.height)
    const canvas=document.createElement('canvas')
    const context=canvas.getContext('2d')
    if(!context)throw new ProfileImageError('invalid-image')
    const limit=Math.min(maxBytes,maxUpload[slot])
    // Other form uploads can require a smaller encoded image. Try smaller
    // dimensions only for those callers; existing profile limits stay intact.
    for(const scale of limit<maxUpload[slot]?[1,.75,.5]:[1]){
      canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale))
      context.fillStyle='#ffffff'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(image.source,sx,sy,sw,sh,0,0,canvas.width,canvas.height)
      for(const quality of [.88,.74,.60]){
        const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality))
        if(blob?.size&&blob.type==='image/jpeg'&&blob.size<=limit)return new File([blob],`${slot}.jpg`,{type:blob.type})
      }
    }
    throw new ProfileImageError('file-too-large')
  }finally{image.release()}
}
