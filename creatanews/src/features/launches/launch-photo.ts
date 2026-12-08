import { prepareProfileImage, ProfileImageError } from '@/components/profile-media'

export const launchPhotoMaxBytes=768*1024

export function isUploadedLaunchPhoto(value:string|undefined):boolean {
  return !!value&&(/^\/api\/creata\/v1\/launch-media\/[a-f0-9]{32}\?v=[a-f0-9]{32}$/.test(value)||/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
}

/** Images are prepared before saving; the live draft and bytes are committed together. */
export async function prepareLaunchPhoto(file:File):Promise<string> {
  const prepared=await prepareProfileImage('banner',file,launchPhotoMaxBytes)
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new ProfileImageError('invalid-image'))
    reader.onerror=()=>reject(new ProfileImageError('invalid-image'))
    reader.onabort=()=>reject(new ProfileImageError('invalid-image'))
    reader.readAsDataURL(prepared)
  })
}
