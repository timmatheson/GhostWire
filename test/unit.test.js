import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { parseLink } from '../src/engine/engine.js'
import { safeName, safeRelDir, shareProblem } from '../src/engine/util.js'

test('input hardening', () => {
  assert.equal(safeName('../../etc/passwd').includes('/'), false)
  assert.equal(safeName('..'), 'unnamed')
  assert.equal(safeName('CON.txt'), '_CON.txt')
  assert.equal(safeRelDir('../..//a/../b\\..\\c'), ['a', 'b', 'c'].join(path.sep))
  assert.ok(shareProblem(os.homedir()))
  assert.ok(shareProblem('/'))
  assert.ok(shareProblem(path.join(os.homedir(), '.ssh')))
  assert.equal(shareProblem(path.join(os.homedir(), 'Music', 'Stuff')), null)
  assert.equal(parseLink('https://x.y'), null)
  assert.equal(parseLink('ghostwire://file/zz?s=1'), null)
  assert.equal(parseLink('ghostwire://file/' + 'a'.repeat(64) + '?n=x.mp3&s=10').name, 'x.mp3')
})
