import { localized } from './domain'
import { locales, type CopyKey } from './i18n'
import type { Category, Locale } from './types'

// The API uses exact category IDs for rights, source matching and content.
// The initial server catalog and imported prototype catalog coexist; their
// overlapping labels must not suggest that choosing one grants access to both.
const coreIds = new Set(['ai', 'startups', 'science', 'robotics', 'space', 'climate', 'health', 'education', 'fintech', 'mobility', 'food', 'creative'])
const importedIds = new Set(['stem', 'edtech', 'cities', 'agri'])
const groupOrder = ['categoryCore', 'categoryImported', 'categoryEcosystem', 'categoryOther'] as const satisfies readonly CopyKey[]
type CategoryGroup = typeof groupOrder[number]

function categoryGroup(id: string): CategoryGroup {
  if (coreIds.has(id)) return 'categoryCore'
  if (importedIds.has(id)) return 'categoryImported'
  if (id.startsWith('eco-')) return 'categoryEcosystem'
  return 'categoryOther'
}

export function groupedCategoryChoices(items: Category[], locale: Locale) {
  const duplicateIds = new Set<string>()
  // Disambiguate in all locales if names collide in any locale, so changing
  // interface language never makes an existing permission appear to change.
  for (const language of locales) {
    const seen = new Map<string, string>()
    for (const item of items) {
      const name = localized(item.name, language).trim().toLocaleLowerCase()
      if (!name) continue
      const match = seen.get(name)
      if (match) { duplicateIds.add(match); duplicateIds.add(item.id) }
      else seen.set(name, item.id)
    }
  }
  const choices = items.map(item => {
    const name = localized(item.name, locale).trim()
    return {
      id: item.id,
      group: categoryGroup(item.id),
      label: name ? (duplicateIds.has(item.id) ? name + ' · ' + item.id : name) : item.id,
    }
  })
  return groupOrder.map(label => ({ label, choices: choices.filter(choice => choice.group === label) }))
    .filter(group => group.choices.length > 0)
}
