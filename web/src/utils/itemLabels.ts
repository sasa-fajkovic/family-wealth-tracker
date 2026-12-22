import type { ItemRole } from '../../../server/src/shared/itemRoles'
import { tr } from '../i18n'

export const itemLabels: Record<ItemRole, string> = {
  name: tr('name'),
  property: tr('propertyLabel'),
  account: tr('accountLabel'),
  employer: tr('employerLabel'),
  client: tr('clientLabel'),
  loan: tr('loanLabel'),
}
