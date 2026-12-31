// Starts the engine process from whichever version is running.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { borrowModules } from './modules.js'

const root = process.argv[3]
borrowModules(root)
await import(pathToFileURL(path.join(root, 'src', 'engine', 'index.js')).href)
