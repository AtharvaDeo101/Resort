import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isStray, type Press } from './pressGuard.ts'

const button = {}
const other = {}
const press = (at: number, target: unknown = button, x = 100, y = 100, byKey = false): Press => ({ at, x, y, target, byKey })
const never = -Infinity

test('a second press on the same spot is dropped when records were saved in between', () => {
  assert.equal(isStray(press(0), press(90), 20), true)
  assert.equal(isStray(press(0), press(450), 300), true)
})

test('a second press on the same spot is dropped when something else stands there now', () => {
  assert.equal(isStray(press(0), press(90, other), never), true)
})

test('a quick second press on the same button is kept when nothing was saved, as for a plus button', () => {
  assert.equal(isStray(press(0), press(90), never), false)
})

test('a press somewhere else is kept, even straight after a save', () => {
  assert.equal(isStray(press(0), press(200, other, 100, 300), 50), false)
})

test('a slower second press is dropped too, until the changed page has been on the screen for a second', () => {
  assert.equal(isStray(press(0), press(600, other), 50), true)
  assert.equal(isStray(press(0), press(1040, other), 50), true)
  assert.equal(isStray(press(0), press(1060, other), 50), false)
  // On a slow computer the page may change long after the first press
  assert.equal(isStray(press(0), press(2100, other), 1500), true)
})

test('a press made while a save is not on the screen yet is dropped, however late', () => {
  assert.equal(isStray(press(0), press(1800), Infinity), true)
  assert.equal(isStray(null, press(1800, button, 0, 0, true), Infinity), true)
  assert.equal(isStray(press(0), press(1800, other, 100, 300), Infinity), false)
})

test('with nothing saved, a press after half a second is kept', () => {
  assert.equal(isStray(press(0), press(600, other), never), false)
  assert.equal(isStray(null, press(600), never), false)
})

test('Enter or Space is dropped only straight after a save', () => {
  assert.equal(isStray(press(0), press(90, other, 0, 0, true), 20), true)
  assert.equal(isStray(press(0), press(90, other, 0, 0, true), never), false)
  assert.equal(isStray(null, press(900, button, 0, 0, true), 20), false)
})
