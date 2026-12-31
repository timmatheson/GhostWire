// Where a profile lives, and making sure only one program uses it at a time.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const expand = p => path.resolve(p.replace(/^~(?=$|\/)/, os.homedir()))
export const defaultDir = () => path.join(os.homedir(), '.ghostwire-tty')
export const guiDir = () => process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Ghostwire', 'engine')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || '', 'Ghostwire', 'engine')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Ghostwire', 'engine')

const alive = pid => { try { process.kill(pid, 0); return true } catch (err) { return err.code === 'EPERM' } }

/** Two programs on one profile would overwrite each other's files and fight over one identity. */
export function lock (dir) {
  // Chromium keeps a "host-pid" link next to the desktop app's profile while it runs.
  try {
    const m = /^(.*)-(\d+)$/.exec(fs.readlinkSync(path.join(dir, '..', 'SingletonLock')))
    if (m && m[1] === os.hostname() && alive(Number(m[2]))) throw new Error('The Ghostwire desktop app is using this profile. Quit it first.')
  } catch (err) { if (!['ENOENT', 'EINVAL', 'UNKNOWN'].includes(err.code)) throw err }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'tty.lock')
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 }); break } catch (err) {
      if (err.code !== 'EEXIST' || i) throw err
      const pid = Number(fs.readFileSync(file, 'utf8'))
      if (pid && pid !== process.pid && alive(pid)) throw new Error(`ghostwire-tty is already using this profile (process ${pid}).`)
      fs.rmSync(file, { force: true })
    }
  }
  return () => fs.rmSync(file, { force: true })
}

/** Resolve links first: the engine judges a folder by its name, so a link to / would slip past. */
export function realFolder (p) {
  const real = fs.realpathSync(expand(p))
  if (!fs.statSync(real).isDirectory()) throw new Error('That is a file. Share the folder it is in.')
  return real
}
