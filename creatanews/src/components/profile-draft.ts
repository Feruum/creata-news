import type {User} from '@/lib/models'

type Preferences=Pick<User,'name'|'locale'|'stage'|'topics'|'frequency'|'paused'>
export type ProfileDraft={userId:string;values:Partial<Preferences>}

/** Media uploads, Telegram linking, and auth revalidation must not overwrite form edits. */
export function resolveProfileDraft(user:User|null,edits:ProfileDraft|null):User|null{
  if(!user)return null
  return edits?.userId===user.id?{...user,...edits.values}:user
}

export function editProfileDraft(previous:ProfileDraft|null,user:User,values:Partial<Preferences>):ProfileDraft{
  return {userId:user.id,values:{...(previous?.userId===user.id?previous.values:{}),...values}}
}
