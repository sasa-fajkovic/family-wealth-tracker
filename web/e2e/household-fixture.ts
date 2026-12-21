import { expect, test as base, type APIRequestContext } from '@playwright/test'

export { expect }

async function archive(request: APIRequestContext) {
  const response = await request.get('/api/v1/export/household')
  await expect(response).toBeOK()
  return response.json()
}

export const test = base.extend<{ household: void }>({
  household: [async ({ request }, use) => {
    const data = await archive(request)
    await use()
    const preview = await request.post('/api/v1/import/household?preview=true', { data })
    await expect(preview).toBeOK()
    const { identical, revision } = await preview.json()
    if (identical) return
    const reset = await request.post('/api/v1/import/household', {
      data, headers: { 'If-Match': '"' + revision + '"' },
    })
    await expect(reset).toBeOK()
  }, { auto: true }],
})
