import type {Locale,User} from '@/lib/models'

type Identity={name:string;locale:Locale}
type Interests=Pick<User,'topics'|'stage'>
export type OnboardingPreferences=Partial<Pick<User,'name'|'locale'|'stage'|'topics'>>&{interestsOnboarded:true}

// Account PATCH limits names to 200 UTF-8 bytes; use the same 120-character
// input limit as the existing profile editor.
export function onboardingNameValid(value:string){
 const name=value.trim()
 return name.length>0&&name.length<=120&&new TextEncoder().encode(name).length<=200
}

export function onboardingPreferences(identity:Identity|undefined,interests:Interests,skip:boolean):OnboardingPreferences{
 return {
  ...(identity?{locale:identity.locale,...(onboardingNameValid(identity.name)?{name:identity.name.trim()}:{})}:{}),
  ...(skip?{}:interests),interestsOnboarded:true,
 }
}
