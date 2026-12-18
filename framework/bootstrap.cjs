'use strict'
// Loaded directly from BetterBili.Core.dll by the host shim. All framework
// modules and UI resources are read from the DLL; no external JS files exist.
module.exports = function bootstrap(core, host) {
  if (!core || typeof core.resource !== 'function') throw Error('BetterBili.Core 不可用')
  if (typeof core.abi === 'function' && core.abi() !== 2) throw Error('BetterBili.Core ABI 不兼容')
  if (typeof core.verifyResources === 'function') {
    const check = core.verifyResources()
    if (!check || !check.ok) throw Error('内嵌资源完整性校验失败: ' + String(check && check.errors || ''))
  }

  const paths = host.require('path').posix
  const resources = new Set(core.resourceNames())
  const cache = Object.create(null)
  function text(name) {
    const value = core.resource(name)
    if (typeof value !== 'string' || !value.length) throw Error('缺少框架资源: ' + name)
    return value
  }
  function load(name) {
    if (cache[name]) return cache[name].exports
    const module = { exports: {} }
    cache[name] = module
    const localRequire = id => {
      if (!id.startsWith('.')) return host.require(id)
      const mapped = paths.join(paths.dirname(name), id)
      if (!resources.has(mapped) || !mapped.endsWith('.cjs')) throw Error('缺少内嵌模块: ' + mapped)
      return load(mapped)
    }
    const factory = host.vm.runInThisContext(
      '(function(require,module,exports,__filename,__dirname){' + text(name) + '\n})',
      { filename: 'BetterBili.Core:' + name }
    )
    factory(localRequire, module, module.exports, name, paths.dirname(name))
    return module.exports
  }

  const loader = load('framework/loader.cjs')
  const started = loader.start({
    core,
    electron: host.electron,
    argv: host.argv,
    root: host.root,
    log: host.log,
    resources: { text, names: () => core.resourceNames() }
  })
  if (!started) throw Error('BetterBili 框架未启动')
  return { ok: true, version: core.version(), abi: core.abi(), resources: core.resourceNames().length }
}
