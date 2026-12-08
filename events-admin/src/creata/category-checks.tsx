import { groupedCategoryChoices } from './category-options'
import { useAdmin } from './hooks'
import type { Category } from './types'
import './workflow-recovery.css'

/** Native select choices use the same disambiguation as access checkboxes. */
export function CategorySelectOptions({ items }: { items: Category[] }) {
  const { locale, t } = useAdmin()
  return <>{groupedCategoryChoices(items, locale).map(group => <optgroup key={group.label} label={t(group.label)}>
    {group.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
  </optgroup>)}</>
}

export function CategoryChecks({ label, items, selectedIds, onToggle, disabled = false }: {
  label: string; items: Category[]; selectedIds: string[]; onToggle: (id: string) => void; disabled?: boolean
}) {
  const { locale, t } = useAdmin()
  return <div className='category-check-groups' role='group' aria-label={label}>
    {groupedCategoryChoices(items, locale).map(group => <fieldset className='category-check-group' key={group.label}>
      <legend>{t(group.label)}</legend>
      <div className='topic-checks'>{group.choices.map(choice => <label className='topic-check' key={choice.id}>
        <input type='checkbox' value={choice.id} checked={selectedIds.includes(choice.id)} disabled={disabled} onChange={() => onToggle(choice.id)}/>
        {choice.label}
      </label>)}</div>
    </fieldset>)}
  </div>
}
