import {describe,expect,test} from 'bun:test'
import {profileMediaSrc,profileImageGeometry,validateProfileImage} from './profile-media'

describe('profile media',()=>{
  test('uses a centered square crop without upscaling a small avatar',()=>{
    expect(profileImageGeometry('avatar',100,200)).toEqual({sx:0,sy:50,sw:100,sh:100,width:100,height:100})
    expect(profileImageGeometry('avatar',4000,3000)).toEqual({sx:500,sy:0,sw:3000,sh:3000,width:640,height:640})
  })
  test('bounds wide banners while retaining their aspect ratio',()=>{
    expect(profileImageGeometry('banner',3200,1200)).toEqual({sx:0,sy:0,sw:3200,sh:1200,width:1600,height:600})
    expect(profileImageGeometry('banner',400,200)).toEqual({sx:0,sy:0,sw:400,sh:200,width:400,height:200})
  })
  test('rejects excessively large decoded images',()=>{
    expect(()=>profileImageGeometry('banner',12000,12000)).toThrow('invalid-image')
    expect(()=>profileImageGeometry('avatar',0,3000)).toThrow('invalid-image')
  })
  test('accepts only supported raster input and caps original upload size',()=>{
    expect(()=>validateProfileImage({type:'image/webp',size:2000})).not.toThrow()
    expect(()=>validateProfileImage({type:'image/gif',size:2000})).toThrow('invalid-type')
    expect(()=>validateProfileImage({type:'image/png',size:0})).toThrow('invalid-image')
    expect(()=>validateProfileImage({type:'image/jpeg',size:25*1024*1024})).toThrow('file-too-large')
  })
  test('accepts only authenticated media URLs or raster data in demo mode',()=>{
    const url='/api/creata/v1/account/profile-media/avatar?v=abc123'
    expect(profileMediaSrc('avatar',url)).toBe(url)
    expect(profileMediaSrc('banner',url)).toBeUndefined()
    expect(profileMediaSrc('avatar','//example.com/avatar.png')).toBeUndefined()
    expect(profileMediaSrc('avatar','https://example.com/avatar.png')).toBeUndefined()
    expect(profileMediaSrc('avatar','/api/creata/v1/account/profile-media/avatar/../../other')).toBeUndefined()
    expect(profileMediaSrc('avatar','data:image/svg+xml;base64,abc',true)).toBeUndefined()
    const demo='data:image/jpeg;base64,abc='
    expect(profileMediaSrc('avatar',demo,true)).toBe(demo)
    expect(profileMediaSrc('avatar',demo)).toBeUndefined()
  })
})
