import assert from 'node:assert/strict'
import test from 'node:test'
import { lockBackup, openBackup } from './backup.ts'
import { sampleData } from './sample.ts'

const data = sampleData('2026-12-23')

test('a backup opens with its password only, with every record and picture as it was', async () => {
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251)
  const file = await lockBackup(data, [{ key: 'k1', image: new Blob([bytes], { type: 'image/jpeg' }) }], 'correct horse')
  assert.ok(!file.includes('Kulkarni'))
  const back = await openBackup(file, 'correct horse')
  assert.deepEqual(back.data, data)
  assert.deepEqual([back.images[0].key, back.images[0].image.type], ['k1', 'image/jpeg'])
  assert.deepEqual(new Uint8Array(await back.images[0].image.arrayBuffer()), bytes)
  await assert.rejects(openBackup(file, 'wrong horse'), /password is wrong/)
})

test('a file from anywhere else is refused', async () => {
  for (const text of ['hello', '{}', 'null', '[]']) await assert.rejects(openBackup(text, 'x'), /not a backup file/)
  const broken = await lockBackup({ settings: data.settings } as typeof data, [], 'correct horse')
  await assert.rejects(openBackup(broken, 'correct horse'), /not complete/)
})
