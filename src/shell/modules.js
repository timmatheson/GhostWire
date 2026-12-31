import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

/** Code from an update folder uses the packages inside the installed app. */
export function borrowModules (dir) {
  const home = pathToFileURL(dir).href + '/'
  registerHooks({
    resolve (name, context, next) {
      const inside = context.parentURL?.startsWith(home) && !/^(\.|\/|[a-z]+:)/i.test(name)
      return next(name, inside ? { ...context, parentURL: import.meta.url } : context)
    }
  })
}
