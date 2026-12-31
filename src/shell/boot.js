import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Versions } from './versions.js'
import { borrowModules } from './modules.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const BUILT = path.join(HERE, '..', '..')
const SLOW = 60000 // a new version that shows nothing for this long has failed

// GHOSTWIRE_DATA runs a second, fully separate instance (used by the tests).
if (process.env.GHOSTWIRE_DATA) app.setPath('userData', path.resolve(process.env.GHOSTWIRE_DATA))
app.setName('Ghostwire')

function relaunch () {
  // An AppImage runs from a temporary folder that is gone once it quits.
  app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE, args: process.argv.slice(1) } : undefined)
}

// Opening the app twice must not count as a second try of a new version.
if (!app.requestSingleInstanceLock()) app.exit(0)
else {
  const { version } = JSON.parse(fs.readFileSync(path.join(BUILT, 'package.json'), 'utf8'))
  let shell = ''
  try { shell = JSON.parse(fs.readFileSync(path.join(BUILT, 'dist-ui', 'shell.json'), 'utf8')).shell } catch {}
  const versions = new Versions(path.join(app.getPath('userData'), 'updates'), { version, shell })
  let dir = null
  if (app.isPackaged || process.env.GHOSTWIRE_UPDATES) { try { dir = versions.choose() } catch (err) { console.error('[boot]', err) } }
  const fallBack = why => { console.error('[boot] going back to the last working version:', why); versions.fail(); relaunch(); app.exit(1) }
  let timer
  if (dir) {
    borrowModules(dir)
    if (versions.state.next) timer = setTimeout(() => fallBack('it did not open'), SLOW)
  }
  globalThis.ghostwire = {
    versions, relaunch, version: versions.running || version, engine: path.join(HERE, 'engine.js'), root: dir || BUILT,
    works: () => { clearTimeout(timer); versions.confirm() }
  }
  try { await import(pathToFileURL(path.join(dir || BUILT, 'src', 'main', 'main.js')).href) } catch (err) { if (!dir) throw err; fallBack(err) }
}
