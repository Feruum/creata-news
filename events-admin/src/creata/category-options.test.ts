import { expect, test } from 'bun:test'
import { groupedCategoryChoices } from './category-options'
import type { Category, Locale } from './types'

const categories: Category[] = [
  { id: 'food', slug: 'food', name: { ru: 'AgriTech и еда', kk: 'AgriTech және тағам', en: 'AgriTech & food' } },
  { id: 'agri', slug: 'agri', name: { ru: 'AgriTech и еда', kk: 'Ауыл шаруашылығы', en: 'AgriTech & food' } },
  { id: 'science', slug: 'science', name: { ru: 'Наука и STEM', kk: 'Ғылым және STEM', en: 'Science & STEM' } },
  { id: 'stem', slug: 'stem', name: { ru: 'Наука и STEM', kk: 'Ғылым және STEM', en: 'Science & STEM' } },
  { id: 'eco-group', slug: 'eco-group', name: { ru: 'Creata Group', kk: 'Creata Group', en: 'Creata Group' } },
  { id: 'custom-a', slug: 'custom-a', name: { ru: 'Тема', kk: '', en: '' } },
  { id: 'custom-b', slug: 'custom-b', name: { ru: 'Тема', kk: '', en: '' } },
]
test('overlapping core/imported labels retain distinct IDs and stay distinct after language changes', () => {
  for (const locale of ['ru', 'kk', 'en'] as Locale[]) {
    const groups = groupedCategoryChoices(categories, locale)
    expect(groups.map(group => [group.label, group.choices.map(choice => choice.id)])).toEqual([
      ['categoryCore', ['food', 'science']],
      ['categoryImported', ['agri', 'stem']],
      ['categoryEcosystem', ['eco-group']],
      ['categoryOther', ['custom-a', 'custom-b']],
    ])
    const labels = groups.flatMap(group => group.choices.map(choice => choice.label))
    expect(new Set(labels).size).toBe(categories.length)
    expect(labels.some(label => label.endsWith(' · food'))).toBe(true)
    expect(labels.some(label => label.endsWith(' · agri'))).toBe(true)
  }
})
