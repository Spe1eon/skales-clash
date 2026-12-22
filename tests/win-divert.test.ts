import { it, expect } from 'vitest'
import { ownsDriver } from '../src/main/sys/winDivert'

const drivers = ['runtime', 'data'].map(
  (dir) => 'C:\\Клиент VPN\\' + dir + String.raw`\flowseal-2.0.0\bin\WinDivert64.sys`
)

it('recognizes only our runtime and legacy driver paths', () => {
  for (const driver of drivers) {
    expect(ownsDriver(driver, drivers)).toBe(true)
    expect(ownsDriver('\\??\\' + driver.toUpperCase() + '\r\n', drivers)).toBe(true)
    expect(ownsDriver('"' + driver + '"', drivers)).toBe(true)
    expect(ownsDriver('\\\\?\\' + driver, drivers)).toBe(true)
  }
  expect(ownsDriver('', drivers)).toBe(false)
  expect(ownsDriver('C:\\Other\\bin\\WinDivert64.sys', drivers)).toBe(false)
  expect(ownsDriver(drivers[0] + '.bak', drivers)).toBe(false)
})
