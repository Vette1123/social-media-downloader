import { describe, expect, it, vi } from 'vitest'
import { closeChrome } from './cdp.mjs'

describe('closeChrome', () => {
  it('kills Chrome and removes its profile', async () => {
    const child = { kill: vi.fn() }
    const remove = vi.fn()
    await closeChrome({ child, profile: 'cdp-x' }, remove)
    expect(child.kill).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledWith('cdp-x', expect.objectContaining({ recursive: true, force: true }))
  })

  it('does not throw when Windows still holds the folder', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const locked = () => {
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    }
    await expect(closeChrome({ child: { kill() {} }, profile: 'cdp-x' }, locked)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cdp-x'))
    warn.mockRestore()
  })
})
