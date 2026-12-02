import {expect,test} from 'bun:test'
import {onboardingNameValid,onboardingPreferences} from './profile-onboarding-preferences'

test('first-run identity and interests are saved together, with a trimmed name',()=>{
 expect(onboardingPreferences({name:'  Aida  ',locale:'kk'},{topics:['ai'],stage:'building'},false)).toEqual({name:'Aida',locale:'kk',topics:['ai'],stage:'building',interestsOnboarded:true})
})
test('skipping optional interests preserves identity without overwriting saved interests',()=>{
 expect(onboardingPreferences({name:'Aida',locale:'ru'},{topics:[],stage:'exploring'},true)).toEqual({name:'Aida',locale:'ru',interestsOnboarded:true})
 expect(onboardingPreferences({name:'  ',locale:'en'},{topics:[],stage:'exploring'},true)).toEqual({locale:'en',interestsOnboarded:true})
})
test('editing interests never rewrites identity',()=>{
 expect(onboardingPreferences(undefined,{topics:['ai'],stage:'trying'},false)).toEqual({topics:['ai'],stage:'trying',interestsOnboarded:true})
})
test('name validity follows form and server byte limits',()=>{
 expect(onboardingNameValid('  ')).toBe(false)
 expect(onboardingNameValid('Aida')).toBe(true)
 expect(onboardingNameValid('Ә'.repeat(101))).toBe(false)
 expect(onboardingNameValid('a'.repeat(121))).toBe(false)
})
