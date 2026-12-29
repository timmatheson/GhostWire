// Runs every test file in parallel. Usage: npm test
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
const files = fs.readdirSync('test').filter(f => f.endsWith('.test.js')).map(f => 'test/' + f)
process.exit(spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-concurrency=4', '--test-timeout=50000', ...files], { stdio: 'inherit' }).status)
