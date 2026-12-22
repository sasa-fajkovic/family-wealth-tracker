import { test as setup, expect } from '@playwright/test'
import { storageState } from './target.mjs'

setup('create the account and a month with only income', async ({ request }) => {
  await expect(await request.post('/setup', { form: { username: 'visual', password: 'synthetic-password', confirm: 'synthetic-password' } })).toBeOK()
  await expect(await request.post('/api/v1/data-points', { data: { asset_id: 'lantern', year_month: '2023-07', value: 3200 } })).toBeOK()
  await request.storageState({ path: storageState })
})
