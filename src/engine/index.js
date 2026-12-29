// Entry point of the engine process. Talks to Electron's main process over parentPort.
import { Engine } from './engine.js'

const port = process.parentPort
const opts = JSON.parse(process.argv[2])
const engine = new Engine(opts)

engine.on('push', (name, data) => port.postMessage({ push: name, data }))

port.on('message', async ({ data: { id, method, args, internal } }) => {
  if (method === '$stop') { await engine.stop(); port.postMessage({ stopped: true }); return }
  const table = internal ? engine.internal : engine.api
  try {
    if (!Object.hasOwn(table, method)) throw new Error('Unknown method')
    port.postMessage({ id, value: await table[method](...args) })
  } catch (err) { port.postMessage({ id, error: err.message }) }
})

// One bad socket must not take every transfer down with it.
process.on('uncaughtException', err => console.error('[engine]', err))
process.on('unhandledRejection', err => console.error('[engine]', err))

engine.start().catch(err => { console.error('[engine]', err); port.postMessage({ push: 'notice', data: { level: 'error', text: 'Network failed to start: ' + err.message } }) })
port.postMessage({ ready: true })
