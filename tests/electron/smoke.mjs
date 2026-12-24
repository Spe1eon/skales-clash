import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const userData = await mkdtemp(join(tmpdir(), 'koala-test-'))
const output = resolve('out/test-results')
await mkdir(output, { recursive: true })
const profile = process.argv.includes('--profile')
let app
let page
try {
  app = await electron.launch({
    args: ['tests/electron/main.cjs'],
    env: { ...process.env, KOALA_TEST_DIR: userData, KOALA_TRACE: profile ? '1' : '' }
  })
  page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  page.setDefaultTimeout(10000)
  await page.waitForURL(/index\.html/)
  await page.evaluate(() => {
    localStorage.setItem('language', 'en-US')
    localStorage.setItem('tourShown', 'true')
  })
  await page.reload()
  await page.locator('[data-guide="sidebar-home-button"]').waitFor()
  assert.ok(
    await page.evaluate(async () => (await document.fonts.load('16px twemoji', '🇸🇪')).length)
  )
  const zapret = page.getByRole('region', { name: 'Zapret' })
  const profileMenu = zapret.getByRole('combobox', { name: 'Profile' })
  await profileMenu.selectOption('general (ALT).bat')
  const zapretOff = zapret.getByRole('button', { name: 'Start Zapret', pressed: false })
  assert.equal(await zapretOff.getAttribute('data-variant'), 'destructive')
  await zapretOff.click()
  await zapret.getByText('Running', { exact: true }).waitFor()
  assert.equal(await profileMenu.inputValue(), 'general (ALT).bat')
  const zapretOn = zapret.getByRole('button', { name: 'Stop Zapret', pressed: true })
  assert.equal(await zapretOn.getAttribute('data-variant'), 'ghost')
  await profileMenu.selectOption('general.bat')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('select')].some((s) => s.value === 'general.bat' && !s.disabled)
  )
  await zapret.getByText('Running').waitFor()
  await zapret.getByRole('button', { name: 'Stop Zapret' }).click()
  await zapret.getByText('Off', { exact: false }).waitFor()
  await zapret.getByRole('button', { name: 'Profile check' }).click()
  const scanDialog = page.getByRole('dialog')
  await scanDialog.getByText(/Voice channel latency/).waitFor()
  await scanDialog.getByText(/Low latency does not guarantee/).waitFor()
  await scanDialog.getByText('45 ms').waitFor()
  await scanDialog.getByText('56 ms').waitFor()
  await scanDialog.getByText('Recommended', { exact: true }).waitFor()
  await scanDialog.getByText('Partial', { exact: true }).waitFor()
  assert.deepEqual(
    await scanDialog
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((button) => button.parentElement.textContent.trim())),
    ['general (ALT)', 'general', 'general (ALT2)', 'general (FAIL)']
  )
  assert.equal(await scanDialog.getByText('Gateway').count(), 0)
  await scanDialog.getByRole('radio', { name: 'general (ALT)' }).check()
  await page.keyboard.press('Escape')
  await zapret.getByRole('button', { name: 'Start Zapret' }).click()
  await zapret.getByText('Running', { exact: true }).waitFor()
  assert.equal(await profileMenu.inputValue(), 'general (ALT).bat')
  await page.reload()
  await zapret.getByRole('button', { name: 'Profile check' }).click()
  await scanDialog.getByText('56 ms').waitFor()
  await scanDialog.getByText(/Checked /).waitFor()
  assert.equal(await app.evaluate(() => globalThis.zapretScanCount), 1)
  await scanDialog.getByRole('radio', { name: 'general', exact: true }).check()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('select')].some((s) => s.value === 'general.bat' && !s.disabled)
  )
  await page.getByRole('button', { name: 'Logs', exact: true }).click()
  await page.getByText('No logs yet').waitFor()
  const sendLogs = (batch) =>
    app.evaluate(({ BrowserWindow }, lines) => {
      BrowserWindow.getAllWindows()[0].webContents.send('mihomoLogs', lines)
    }, batch)
  await sendLogs(Array.from({ length: 500 }, (_, i) => ({ type: 'info', payload: 'Entry ' + i })))
  await page.getByText('Entry 499', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await sendLogs([{ type: 'info', payload: 'After pause' }])
  await page.getByText('1 new log').waitFor()
  assert.equal(await page.getByText('After pause').count(), 0)
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await page.getByText('After pause').waitFor()
  await page.screenshot({ path: join(output, 'logs.png') })
  await page.getByRole('button', { name: 'Clear logs' }).click()
  await page.getByText('No logs yet').waitFor()
  await page.getByRole('button', { name: 'Connections', exact: true }).click()
  await page.getByText('Reader', { exact: true }).waitFor()
  await page.getByText('Writer', { exact: true }).click()
  await page.getByText('Writer.example', { exact: true }).waitFor()
  await page.screenshot({ path: join(output, 'connections.png') })
  await page.getByText('Writer.example', { exact: true }).click()
  const details = page.getByRole('dialog')
  await details.getByText('Writer.example', { exact: false }).first().waitFor()
  await details.getByRole('button', { name: 'Close', exact: true }).click()
  await details.waitFor({ state: 'hidden' })
  await page.getByTitle('Close all connections').click()
  // Wait for the IPC handler, which can run later than the click on a slow runner.
  const closed = await app.evaluate(async () => {
    for (let i = 0; i < 100 && !globalThis.closedIds.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return globalThis.closedIds
  })
  assert.deepEqual(closed, ['Writer'])
  const profiles = page.getByRole('button', { name: 'Profiles', exact: true })
  await profiles.dblclick()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Current runtime configuration').waitFor()
  await dialog
    .locator('.monaco-editor .view-lines')
    .getByText('rule', { exact: true })
    .first()
    .waitFor()
  await dialog.getByRole('switch').first().click()
  await dialog.locator('.monaco-diff-editor').waitFor()
  await dialog.getByText('direct', { exact: true }).first().waitFor()
  await page.screenshot({ path: join(output, 'editor.png') })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.locator('[data-guide="sidebar-home-button"]').click()
  const vpn = page.getByRole('region', { name: 'VPN' })
  const discord = vpn.getByRole('combobox', { name: 'Discord' })
  await discord.selectOption('🔓 Без VPN')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('select')].some((s) => s.value === '🔓 Без VPN' && !s.disabled)
  )
  assert.equal(await vpn.getByRole('combobox', { name: 'YouTube' }).inputValue(), '🛡️ VPN')
  const games = vpn.getByRole('combobox', { name: 'Games' })
  assert.equal(await games.inputValue(), '🔓 Без VPN')
  await games.selectOption('🛡️ VPN')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('label')].some((label) => {
      const select = label.querySelector('select')
      return label.firstChild?.textContent === 'Games' && select?.value === '🛡️ VPN' && !select.disabled
    })
  )
  assert.equal(await discord.inputValue(), '🔓 Без VPN')
  await page.locator('[data-guide="home-group-selector"]').getByText('🇸🇪 Sweden').waitFor()
  await page.locator('[data-guide="home-support-link"]').waitFor()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(720, 600)
  )
  await page.waitForFunction(() => innerWidth === 720 && innerHeight === 600)
  const power = await page.locator('[data-guide="home-power-toggle"]').boundingBox()
  const connection = await page.locator('[data-guide="home-connection"]').boundingBox()
  const controls = await zapret.boundingBox()
  assert.ok(power.y >= connection.y && power.y + power.height <= connection.y + connection.height)
  assert.ok(controls.y - connection.y - connection.height >= 20)
  assert.equal(await zapret.getByRole('combobox', { name: 'Discord' }).count(), 0)
  await vpn.getByText('Unlimited subscription', { exact: true }).waitFor()
  await vpn.getByText('Active subscription', { exact: true }).waitFor()
  assert.equal(await vpn.getByText('Never', { exact: true }).count(), 0)
  const vpnOff = vpn.getByRole('button', { name: 'Connect VPN', pressed: false })
  assert.equal(await vpnOff.getAttribute('data-variant'), 'destructive')
  await vpnOff.click()
  const vpnOn = vpn.getByRole('button', { name: 'Disconnect VPN', pressed: true })
  assert.equal(await vpnOn.getAttribute('data-variant'), 'ghost')
  await vpnOn.click()
  await vpnOff.waitFor()
  assert.ok(
    await page
      .locator('.content')
      .first()
      .evaluate((el) => el.scrollHeight === el.clientHeight)
  )
  await page.getByText('62 ms', {exact:true}).waitFor()
  await page.screenshot({ path: join(output, 'home.png') })
  await page.getByRole('button', {name:'Compact mode'}).click()
  await page.waitForFunction(() => innerWidth === 440 && innerHeight === 530)
  await zapret.getByRole('button', {name:'Stop Zapret'}).waitFor()
  await vpnOff.click()
  await vpnOn.waitFor()
  await page.locator('[data-guide="home-profile-announce"]').waitFor()
  await page.waitForFunction(() => {
    const content = document.querySelector('.content')
    const support = document.querySelector('[data-guide="home-support-link"]')
    return content && support &&
      content.scrollHeight === content.clientHeight &&
      support.getBoundingClientRect().bottom <= innerHeight &&
      getComputedStyle(content).scrollbarWidth === 'none'
  })
  await page.screenshot({ path: join(output, 'compact.png') })
  await vpnOn.click()
  await vpnOff.waitFor()
  await page.getByRole('button', {name:'Full mode'}).click()
  await page.waitForFunction(() => innerWidth === 720 && innerHeight === 600)
  await page.evaluate(() => {
    location.hash = '/settings/general'
  })
  const startup = page.locator('#sw-auto-start')
  await startup.click()
  await page.locator('#sw-auto-start[aria-checked=true]').waitFor()
  await page.locator('#sw-silent-start').click()
  await page.locator('#sw-silent-start[aria-checked=true]').waitFor()
  await startup.click()
  await page.locator('#sw-auto-start[aria-checked=false]').waitFor()
  await page.evaluate(() => {
    location.hash = '/settings/interface'
  })
  const motion = page.locator('#sw-animate-background')
  await motion.click()
  await page.locator('.skales-sky[data-moving="false"]').waitFor()
  assert.equal(
    await page
      .locator('.skales-sky svg')
      .first()
      .evaluate((el) => getComputedStyle(el).animationPlayState),
    'paused'
  )
  await page.getByText('Koala Clash', { exact: true }).click()
  await page.locator('.skales-sky').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.documentElement.dataset.palette === 'classic')
  await page.reload()
  await page.waitForFunction(() => document.documentElement.dataset.palette === 'classic')
  await page.getByText('Skales', { exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.palette === 'skales')
  await page.locator('#sw-animate-background[aria-checked=false]').waitFor()
  await motion.click()
  await page.locator('#sw-animate-background[aria-checked=true]').waitFor()
  await page.evaluate(() => {
    location.hash = '/settings/about'
  })
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click()
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.setWindowOpenHandler(({ url }) => {
      globalThis.downloadUrl = url
      return { action: 'deny' }
    })
  })
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  assert.equal(
    await app.evaluate(() => globalThis.downloadUrl),
    'https://github.com/Spe1eon/skales-clash/releases/download/v1.0.1/Skales-Clash-1.0.1-win-x64.zip'
  )
  await page.keyboard.press('Escape')
  await app.evaluate(({ ipcMain }) => {
    ipcMain.handle('downloadAndInstallUpdate', (event, version) => {
      event.sender.send('update-status', { downloading: true, progress: 35 })
      globalThis.requestedVersion = version
    })
    ipcMain.handle('cancelUpdate', (event) => {
      event.sender.send('update-status', { downloading: false, progress: 0 })
    })
  })
  await page.getByRole('button', { name: 'Download ZIP' }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Update', exact: true }).click()
  await page.getByText(/35%/).first().waitFor()
  assert.equal(await app.evaluate(() => globalThis.requestedVersion), '1.0.1')
  await page.getByRole('button', { name: 'Cancel download' }).click()
  await page.getByRole('button', { name: 'Update', exact: true }).waitFor()
  // The main Zapret action must not depend on a VPN subscription or global mode.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('getProfileConfig')
    ipcMain.handle('getProfileConfig', () => ({ items: [] }))
  })
  await page.locator('[data-guide="sidebar-home-button"]').click()
  await page.reload()
  await page.locator('[data-guide="home-add-profile-btn"]').waitFor()
  await zapret.getByRole('button', { name: 'Stop Zapret' }).click()
  await zapret.getByRole('button', { name: 'Start Zapret' }).click()
  await zapret.getByText('Running').waitFor()
  await page.locator('[data-guide="home-add-profile-btn"]').click()
  const importDialog = page.getByRole('dialog')
  await importDialog.getByRole('button', { name: 'Paste from clipboard' }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[placeholder="https://…"]')?.value ===
      'https://example.test/subscription'
  )
  await importDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await importDialog.waitFor({ state: 'hidden' })
  await profileMenu.waitFor()
  assert.equal(await zapret.getByRole('combobox').count(), 1)
  await app.evaluate(() => { globalThis.zapret.updateVersion = '2.0.1' })
  await page.reload()
  const zapretToast = page.getByText('Zapret 2.0.1 is available', { exact: true })
  await zapretToast.first().waitFor()
  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.getByText('Flowseal 2.0.0 installed', { exact: true }).last().waitFor()
  await page.getByRole('button', { name: 'Install 2.0.1' }).click()
  await page.getByText('Flowseal 2.0.1 installed', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Return to 2.0.0' }).click()
  await page.getByRole('button', { name: 'Install 2.0.1' }).waitFor()
  assert.deepEqual(errors, [])
  if (profile) {
    const commits = await page.evaluate(() =>
      performance
        .getEntriesByType('measure')
        .filter((e) => e.name.startsWith('Skales React '))
        .map((e) => e.duration)
    )
    assert.ok(commits.length, 'React profiling build did not record commits')
    console.log(
      'React commits',
      commits.length,
      'longest render (ms)',
      Math.max(...commits).toFixed(2)
    )
    const trace = await app.evaluate(
      ({ contentTracing }, file) => contentTracing.stopRecording(file),
      join(output, 'renderer.pftrace')
    )
    console.log('Perfetto trace', trace)
  }
  console.log('Electron renderer, logs and scoped connection actions passed')
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(0, 900))
    await page.screenshot({ path: join(output, 'failure.png') })
  }
  throw error
} finally {
  await app?.close()
  await rm(userData, { recursive: true, force: true, maxRetries: 3 })
}
